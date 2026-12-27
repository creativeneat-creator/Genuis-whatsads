import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { getDb, withTransaction } from '../db/client.ts';
import { authenticateSession, requireCapability, requireRoles, ADMIN_ROLES, type AuthRequest } from '../modules/identity/auth.middleware.ts';
import { ensureUserWallet, verifyFinancialWithdrawalAuth } from '../modules/identity/auth.service.ts';
import {
  lockTargetedDisputeAmount,
  resolveTargetedDispute,
  verifyLedgerIntegrity,
  depositToAdvertiserWallet,
  reconcileWalletsWithLedger,
  getLedgerReconciliationSnapshot,
} from '../modules/finance/ledger.service.ts';
import { schedulePostgresTablesSync } from '../db/sync.service.ts';
import {
  ensureDynamicConfigFreshFromSupabase,
  ensureOperationalTablesFreshFromSupabase,
  sendJsonWithEtag,
} from '../db/supabaseCache.service.ts';
import {
  approveOrRejectPayout,
  type PayoutDelayCause,
  buildPayoutTimelineSteps,
  checkFeexPayPaymentStatus,
  checkFeexPayPayoutStatus,
  confirmDepositPayment,
  finalizeProcessingPayout,
  getPaymentProvidersStatus,
  getPublisherWithdrawalPolicy,
  getUserPayoutPreference,
  initiateDeposit,
  listActiveAdvertiserPaymentMethods,
  processScheduledAutoPayouts,
  refundFailedPayout,
  requestPublisherWithdrawal,
  upsertUserPayoutPreference,
  verifyFeexPayWebhookSignature,
} from '../modules/finance/payments.service.ts';
import {
  getAdminFinancialOverview,
  getPublisherFinancialOverview,
  type FinancialPeriod,
} from '../modules/finance/analytics.service.ts';
import { acknowledgeTreasuryAnomaly, inspectTreasuryAnomalies } from '../modules/finance/anomaly.service.ts';
import { sendNotification } from '../modules/notifications/notifications.service.ts';

export const financeRouter = Router();

// Full Admin Financial Management & Turnover Analysis
financeRouter.get('/admin/overview', authenticateSession, requireRoles(...ADMIN_ROLES), async (req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase(
      'finance_admin_overview',
      [
        'wallets',
        'ledger_transactions',
        'ledger_entries',
        'payments',
        'payouts',
        'campaigns',
        'reservations',
        'disputes',
        'users',
        'publisher_profiles',
        'advertiser_profiles',
      ],
      15_000
    );
    const period = (req.query.period as FinancialPeriod) || '30d';
    res.json(getAdminFinancialOverview(period));
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur vue finance admin.' });
  }
});

// Full Publisher Financial Statement & Earnings Analysis
financeRouter.get('/publisher/overview', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'finance_publisher_overview',
      ['wallets', 'ledger_transactions', 'ledger_entries', 'payouts', 'reservations', 'campaigns', 'publisher_profiles'],
      15_000
    );
    const period = (req.query.period as FinancialPeriod) || '30d';
    res.json(getPublisherFinancialOverview(req.user!.id, period));
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur vue finance éditeur.' });
  }
});

// Provider readiness status
financeRouter.get('/providers', authenticateSession, async (_req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    res.json(getPaymentProvidersStatus());
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur statut prestataires.' });
  }
});

// Active Admin-configured payment methods for advertisers
financeRouter.get('/payment-methods', authenticateSession, async (req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const countryCode = req.query.countryCode ? String(req.query.countryCode) : undefined;
    const currency = req.query.currency ? String(req.query.currency) : undefined;
    const allActive = listActiveAdvertiserPaymentMethods();
    const filtered =
      countryCode || currency ? listActiveAdvertiserPaymentMethods(countryCode, currency) : allActive;
    const resultList = filtered.length > 0 ? filtered : allActive;
    sendJsonWithEtag(req, res, {
      paymentMethods: resultList,
      methods: resultList,
      allActiveCount: allActive.length,
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur méthodes de paiement.' });
  }
});

// Update any authenticated user's preferred payout / withdrawal method
financeRouter.put('/payout-preference', authenticateSession, (req: AuthRequest, res) => {
  try {
    const { methodType, provider, account, accountName } = req.body ?? {};
    const saved = upsertUserPayoutPreference(req.user!.id, {
      methodType,
      provider,
      account,
      accountName,
    });
    schedulePostgresTablesSync(['users'], 200);
    res.json({ updated: true, payoutPreference: saved });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur mise à jour mode de retrait.' });
  }
});

// Own wallet + ledger entries + payouts + disputes + payoutPreference
financeRouter.get('/wallet', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase(
      'finance_wallet',
      ['wallets', 'ledger_entries', 'ledger_transactions', 'payments', 'payouts', 'publisher_profiles', 'users'],
      15_000
    );
    const db = getDb();
    const ownerType = req.user!.role === 'publisher' ? 'publisher' : 'advertiser';
    const country = db.prepare('SELECT currency FROM countries_compliance WHERE country_code = ?').get(req.user!.countryCode) as
      | { currency: string }
      | undefined;
    const requestedCurrencyRaw =
      typeof req.query.currency === 'string' ? req.query.currency.trim().toUpperCase() : '';
    const allowedCurrencies = new Set(['XOF', 'XAF', 'GNF', 'NGN', 'GHS', 'KES', 'MAD', 'TND', 'EUR', 'USD', 'GBP', 'CAD', 'ZAR']);
    const currency =
      requestedCurrencyRaw && allowedCurrencies.has(requestedCurrencyRaw)
        ? requestedCurrencyRaw
        : (country?.currency ?? 'XOF');
    const walletId = ensureUserWallet(ownerType, req.user!.id, currency);

    const wallet = db.prepare('SELECT * FROM wallets WHERE id = ?').get(walletId);
    const entries = db
      .prepare(`
        SELECT le.*, lt.tx_type, lt.description, lt.reference_type, lt.reference_id
        FROM ledger_entries le
        JOIN ledger_transactions lt ON lt.id = le.transaction_id
        WHERE le.wallet_id = ?
        ORDER BY le.created_at DESC LIMIT 50
      `)
      .all(walletId);

    const payments = db
      .prepare('SELECT id, provider, payment_method_id, payment_method_name, currency, amount_minor, status, created_at, confirmed_at FROM payments WHERE user_id = ? ORDER BY created_at DESC LIMIT 20')
      .all(req.user!.id);

    const payouts = db
      .prepare('SELECT * FROM payouts WHERE user_id = ? ORDER BY created_at DESC LIMIT 20')
      .all(req.user!.id) as Array<Record<string, unknown>>;

    const enrichedPayouts = payouts.map(({ provider_payload_json: _hidden, ...p }) => ({
      ...p,
      timelineSteps: buildPayoutTimelineSteps({
        status: String(p.status || 'requested'),
        provider: p.provider ? String(p.provider) : null,
        fast_track: Number(p.fast_track || 0),
        created_at: p.created_at ? String(p.created_at) : null,
        processing_started_at: p.processing_started_at ? String(p.processing_started_at) : null,
        completed_at: p.completed_at ? String(p.completed_at) : null,
        updated_at: p.updated_at ? String(p.updated_at) : null,
        batch_wave_label: p.batch_wave_label ? String(p.batch_wave_label) : null,
        rejection_reason: p.rejection_reason ? String(p.rejection_reason) : null,
      }),
    }));

    const pubProfile = db
      .prepare('SELECT id, country_code, currency FROM publisher_profiles WHERE user_id = ?')
      .get(req.user!.id) as { id: string; country_code: string; currency: string } | undefined;

    const withdrawalPolicy = pubProfile
      ? getPublisherWithdrawalPolicy(req.user!.id, pubProfile.id, pubProfile.country_code, pubProfile.currency || currency)
      : null;

    const payoutPreference = getUserPayoutPreference(req.user!.id);

    res.json({ wallet, entries, payments, payouts: enrichedPayouts, payoutPreference, withdrawalPolicy });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement portefeuille.' });
  }
});

// Initiate wallet deposit (Admin-configured Payment Method / FeexPay v2 / Bank Transfer)
financeRouter.post('/deposit', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const {
      amountMinor,
      currency,
      provider,
      paymentMode,
      paymentMethodId,
      operator,
      phoneNumber,
      fullName,
      email,
      cardHolder,
      cardNumber,
      cardLast4,
      cardBrand,
      cardExpiry,
      cardCvv,
      bankName,
      accountHolder,
      transferReference,
      transferDate,
      campaignId,
      idempotencyKey,
      txHash,
      chainId,
      autoConfirmInSandbox,
    } = req.body ?? {};

    const db = getDb();
    const ksFeexpay = db.prepare("SELECT value FROM system_settings WHERE key = 'killswitch_feexpay'").get() as { value: string } | undefined;
    if (ksFeexpay?.value === 'true' && !ADMIN_ROLES.includes(req.user!.role)) {
      res.status(503).json({ error: 'Les dépôts de fonds sont temporairement suspendus pour maintenance planifiée de la passerelle.' });
      return;
    }

    const result = await initiateDeposit({
      userId: req.user!.id,
      countryCode: req.user!.countryCode,
      currency: String(currency || 'XOF').toUpperCase(),
      amountMinor: Math.round(Number(amountMinor || 0)),
      provider: provider ? String(provider) : undefined,
      paymentMode: paymentMode ? (String(paymentMode) as 'mobile_money' | 'card' | 'bank_transfer' | 'walletconnect_onchain') : undefined,
      paymentMethodId: paymentMethodId ? String(paymentMethodId) : undefined,
      operator: operator ? String(operator) : undefined,
      phoneNumber: phoneNumber ? String(phoneNumber) : undefined,
      fullName: fullName ? String(fullName) : undefined,
      email: email ? String(email) : undefined,
      cardHolder: cardHolder ? String(cardHolder) : undefined,
      cardNumber: cardNumber ? String(cardNumber) : undefined,
      cardLast4: cardLast4 ? String(cardLast4) : undefined,
      cardBrand: cardBrand ? String(cardBrand) : undefined,
      cardExpiry: cardExpiry ? String(cardExpiry) : undefined,
      cardCvv: cardCvv ? String(cardCvv) : undefined,
      bankName: bankName ? String(bankName) : undefined,
      accountHolder: accountHolder ? String(accountHolder) : undefined,
      transferReference: transferReference ? String(transferReference) : undefined,
      transferDate: transferDate ? String(transferDate) : undefined,
      campaignId: campaignId ? String(campaignId) : undefined,
      idempotencyKey: String(idempotencyKey || randomUUID()),
      txHash: txHash ? String(txHash) : undefined,
      chainId: chainId ? Number(chainId) : undefined,
      autoConfirmInSandbox: Boolean(autoConfirmInSandbox),
    });
    schedulePostgresTablesSync(['payments', 'wallets', 'ledger_transactions', 'ledger_entries', 'notifications'], 200);
    res.status(201).json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur dépôt.' });
  }
});

// Check payment status or query FeexPay REST API v2
financeRouter.get('/payments/:id/feexpay-status', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase('finance_payment_status', ['payments'], 10_000);
    const db = getDb();
    const row = db.prepare('SELECT user_id FROM payments WHERE id = ?').get(req.params.id) as { user_id: string } | undefined;
    if (!row) {
      res.status(404).json({ error: 'Paiement introuvable.' });
      return;
    }
    if (row.user_id !== req.user!.id && !ADMIN_ROLES.includes(req.user!.role)) {
      res.status(403).json({ error: 'Accès refusé.' });
      return;
    }
    const result = await checkFeexPayPaymentStatus(req.params.id);
    schedulePostgresTablesSync(['payments', 'wallets', 'ledger_transactions', 'ledger_entries', 'notifications'], 250);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible de vérifier le statut FeexPay.' });
  }
});

// Confirm payment (Authorized finance administrator / reconciliation only)
financeRouter.post(
  '/payments/:id/confirm',
  authenticateSession,
  requireCapability('approve_payouts', 'super_admin', 'finance_admin', 'financier'),
  (req: AuthRequest, res) => {
    try {
      const result = confirmDepositPayment(req.params.id);
      schedulePostgresTablesSync(['payments', 'wallets', 'ledger_transactions', 'ledger_entries', 'notifications'], 200);
      res.json(result);
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur validation paiement.' });
    }
  }
);

// Check FeexPay outbound payout status
financeRouter.get('/payouts/:id/feexpay-status', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase('finance_payout_status', ['payouts'], 10_000);
    const db = getDb();
    const row = db.prepare('SELECT user_id FROM payouts WHERE id = ?').get(req.params.id) as { user_id: string } | undefined;
    if (!row) {
      res.status(404).json({ error: 'Retrait introuvable.' });
      return;
    }
    if (row.user_id !== req.user!.id && !ADMIN_ROLES.includes(req.user!.role)) {
      res.status(403).json({ error: 'Accès refusé.' });
      return;
    }
    const result = await checkFeexPayPayoutStatus(req.params.id);
    schedulePostgresTablesSync(['payouts', 'wallets', 'ledger_transactions', 'ledger_entries', 'notifications'], 250);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible de vérifier le statut du transfert.' });
  }
});

const invalidFeexPayLogThrottle = new Map<string, number>();

function shouldLogInvalidFeexPayWebhook(ip: string): boolean {
  const nowMs = Date.now();
  const last = invalidFeexPayLogThrottle.get(ip) || 0;
  if (nowMs - last < 60_000) return false;
  if (invalidFeexPayLogThrottle.size > 1000) {
    for (const [k, ts] of invalidFeexPayLogThrottle.entries()) {
      if (nowMs - ts >= 60_000) invalidFeexPayLogThrottle.delete(k);
    }
  }
  invalidFeexPayLogThrottle.set(ip, nowMs);
  return true;
}

// Signed FeexPay Webhook endpoint (handles BOTH advertiser deposits & outbound publisher payouts)
financeRouter.post('/webhooks/feexpay', async (req, res, next) => {
  try {
  await ensureDynamicConfigFreshFromSupabase().catch(() => {});
  await ensureOperationalTablesFreshFromSupabase('feexpay_webhook', ['payments', 'payouts', 'wallets'], 5_000).catch(() => {});
  const sig = req.headers['x-feexpay-signature'] as string | undefined;
  const rawBody = (req as unknown as { rawBody?: string }).rawBody || JSON.stringify(req.body ?? {});
  const db = getDb();
  const now = new Date().toISOString();
  const webhookId = randomUUID();
  const sigValid = verifyFeexPayWebhookSignature(rawBody, sig);

  const body = req.body ?? {};
  const externalRefOrId = String(
    body.paymentId || body.payoutId || body.custom_id || body.reference || body.ref || ''
  ).trim();
  const normalizedEventType =
    body.payoutId || String(body.event || '').toLowerCase().includes('payout')
      ? 'payout_update'
      : 'payment_update';

  if (!sigValid) {
    if (shouldLogInvalidFeexPayWebhook(req.ip || 'unknown')) {
      const compactRejectedPayload = JSON.stringify({
        rejected: true,
        reason: 'invalid_signature',
        bytes: rawBody.length,
        event: normalizedEventType,
      });
      db.prepare(`
        INSERT INTO webhook_events (id, provider, event_type, external_id, signature_valid, payload_json, processed_status, received_at)
        VALUES (?, 'feexpay', ?, ?, 0, ?, 'rejected', ?)
      `).run(webhookId, normalizedEventType, externalRefOrId || null, compactRejectedPayload, now);
      schedulePostgresTablesSync(['webhook_events'], 500);
    }
    res.status(401).json({ error: 'Signature webhook FeexPay invalide ou secret non configuré.' });
    return;
  }

  const storedPayload = rawBody.slice(0, 16_384);
  db.prepare(`
    INSERT INTO webhook_events (id, provider, event_type, external_id, signature_valid, payload_json, processed_status, received_at)
    VALUES (?, 'feexpay', ?, ?, 1, ?, 'received', ?)
  `).run(
    webhookId,
    normalizedEventType,
    externalRefOrId || null,
    storedPayload,
    now
  );

  const st = String(body.status || '').toUpperCase();
  const eventLower = String(body.event || '').toLowerCase();

  // 1) Check if webhook targets an outbound publisher payout (by payoutId, custom_id, or external_ref)
  const payoutCandidateId = String(body.payoutId || body.custom_id || '').trim();
  const payoutRef = String(body.reference || body.ref || '').trim();
  const payout = (payoutCandidateId
    ? db.prepare('SELECT id, user_id, net_minor, currency, status, provider_status FROM payouts WHERE id = ?').get(payoutCandidateId)
    : payoutRef
    ? db.prepare('SELECT id, user_id, net_minor, currency, status, provider_status FROM payouts WHERE external_ref = ?').get(payoutRef)
    : undefined) as
    | { id: string; user_id: string; net_minor: number; currency: string; status: string; provider_status: string | null }
    | undefined;

  if (payout && (normalizedEventType === 'payout_update' || !body.paymentId)) {
    if (['completed', 'paid', 'rejected', 'cancelled'].includes(payout.status)) {
      db.prepare("UPDATE webhook_events SET processed_status = 'processed', processed_at = ? WHERE id = ?").run(
        new Date().toISOString(),
        webhookId
      );
      schedulePostgresTablesSync(['webhook_events'], 200);
      res.json({ received: true, deduplicated: true, type: 'payout' });
      return;
    }

    if (st === 'SUCCESSFUL' || st === 'SUCCESS' || st === 'COMPLETED' || eventLower === 'payout.successful') {
      finalizeProcessingPayout(payout.id, 'feexpay_webhook', 'system');
    } else if (st === 'FAILED' || st === 'REJECTED' || st === 'CANCELLED' || st === 'ERROR' || eventLower === 'payout.failed') {
      refundFailedPayout(
        payout.id,
        String(body.message || body.reason || 'Échec du transfert signalé par le prestataire Mobile Money'),
        'feexpay_webhook',
        'system'
      );
    } else if (st) {
      db.prepare('UPDATE payouts SET provider_status = ?, updated_at = ? WHERE id = ?').run(st, now, payout.id);
      if (st !== (payout.provider_status || '').toUpperCase()) {
        sendNotification({
          userId: payout.user_id,
          title: `Suivi retrait : mise à jour opérateur (${st})`,
          body: `Votre retrait de ${payout.net_minor} ${payout.currency} net vient de passer au statut « ${st} » chez le prestataire Mobile Money.`,
          channel: 'in_app',
          dedupKey: `payout_provider_${payout.id}_${st}`,
          linkView: 'wallet',
        });
      }
    }

    db.prepare("UPDATE webhook_events SET processed_status = 'processed', processed_at = ? WHERE id = ?").run(
      new Date().toISOString(),
      webhookId
    );
    schedulePostgresTablesSync(
      ['webhook_events', 'payouts', 'wallets', 'ledger_transactions', 'ledger_entries', 'notifications'],
      200
    );
    res.json({ received: true, type: 'payout', payoutId: payout.id });
    return;
  }

  // 2) Otherwise treat as advertiser deposit payment
  const { paymentId } = body;
  const payment = (paymentId
    ? db.prepare('SELECT * FROM payments WHERE id = ?').get(String(paymentId))
    : payoutRef
    ? db.prepare('SELECT * FROM payments WHERE external_ref = ?').get(payoutRef)
    : undefined) as
    | { id: string; user_id: string; currency: string; amount_minor: number; status: string }
    | undefined;

  if (!payment) {
    db.prepare("UPDATE webhook_events SET processed_status = 'failed', error_message = ?, processed_at = ? WHERE id = ?").run(
      'Paiement ou retrait introuvable',
      new Date().toISOString(),
      webhookId
    );
    schedulePostgresTablesSync(['webhook_events'], 200);
    res.status(404).json({ error: 'Paiement ou retrait introuvable.' });
    return;
  }
  if (payment.status === 'confirmed') {
    db.prepare("UPDATE webhook_events SET processed_status = 'processed', processed_at = ? WHERE id = ?").run(
      new Date().toISOString(),
      webhookId
    );
    schedulePostgresTablesSync(['webhook_events'], 200);
    res.json({ received: true, deduplicated: true });
    return;
  }

  if (st === 'SUCCESSFUL' || st === 'SUCCESS' || st === 'PAID') {
    const confirmedAt = new Date().toISOString();
    withTransaction((database) => {
      const upd = database
        .prepare("UPDATE payments SET status = 'confirmed', confirmed_at = ? WHERE id = ? AND status != 'confirmed'")
        .run(confirmedAt, payment.id);
      if (upd.changes === 1) {
        depositToAdvertiserWallet({
          userId: payment.user_id,
          currency: payment.currency,
          amountMinor: payment.amount_minor,
          idempotencyKey: `webhook_feexpay_${payment.id}`,
          paymentId: payment.id,
          description: `Confirmation FeexPay ${payment.id}`,
        });
      }
    });
  }

  db.prepare("UPDATE webhook_events SET processed_status = 'processed', processed_at = ? WHERE id = ?").run(
    new Date().toISOString(),
    webhookId
  );

  schedulePostgresTablesSync(
    ['webhook_events', 'payments', 'wallets', 'ledger_transactions', 'ledger_entries', 'notifications'],
    200
  );
  res.json({ received: true, type: 'payment', paymentId: payment.id });
  } catch (err) {
    next(err);
  }
});

// Request Publisher Withdrawal (protected by Zero-SMS Financial Security: PIN / Passkey / MFA TOTP / SMTP Email OTP)
financeRouter.post('/withdraw', authenticateSession, requireRoles('publisher'), async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase(
      'finance_withdraw_user',
      ['users', 'publisher_profiles', 'wallets', 'payouts', 'reservations', 'otp_challenges'],
      5_000
    );
    const {
      amountMinor,
      currency,
      provider,
      destinationMasked,
      payoutMethodType,
      accountName,
      saveAsDefaultPayout,
      payoutPin,
      totpCode,
      emailOtpCode,
      financePasskeyToken,
    } = req.body ?? {};
    const db = getDb();
    const ksPayouts = db.prepare("SELECT value FROM system_settings WHERE key = 'killswitch_payouts'").get() as { value: string } | undefined;
    if (ksPayouts?.value === 'true' && !ADMIN_ROLES.includes(req.user!.role)) {
      res.status(503).json({ error: 'Les demandes de retrait sont temporairement suspendues pour audit de sécurité planifié.' });
      return;
    }

    if (!ADMIN_ROLES.includes(req.user!.role)) {
      const secCheck = verifyFinancialWithdrawalAuth({
        userId: req.user!.id,
        payoutPin: typeof payoutPin === 'string' ? payoutPin : undefined,
        totpCode: typeof totpCode === 'string' ? totpCode : undefined,
        emailOtpCode: typeof emailOtpCode === 'string' ? emailOtpCode : undefined,
        financePasskeyToken: typeof financePasskeyToken === 'string' ? financePasskeyToken : undefined,
      });
      if (!secCheck.verified) {
        const statusCode = secCheck.locked ? 429 : secCheck.missing ? 403 : 401;
        res.status(statusCode).json({
          error:
            secCheck.reason ||
            'Confirmation financière requise (Code PIN, Biométrie Passkey, MFA ou OTP E-mail gratuit).',
          financialAuthRequired: true,
          methods: secCheck.methods,
        });
        return;
      }
    }

    const pub = db.prepare('SELECT id FROM publisher_profiles WHERE user_id = ?').get(req.user!.id) as
      | { id: string }
      | undefined;
    if (!pub) {
      res.status(404).json({ error: 'Profil éditeur introuvable.' });
      return;
    }
    const result = await requestPublisherWithdrawal({
      userId: req.user!.id,
      publisherId: pub.id,
      countryCode: req.user!.countryCode,
      currency: String(currency || 'XOF').toUpperCase(),
      amountMinor: Math.round(Number(amountMinor || 0)),
      provider: provider ? String(provider) : '',
      destinationMasked: destinationMasked ? String(destinationMasked) : '',
      payoutMethodType: payoutMethodType ? String(payoutMethodType) : undefined,
      accountName: accountName ? String(accountName) : undefined,
      saveAsDefaultPayout: saveAsDefaultPayout !== false,
    });
    schedulePostgresTablesSync(
      ['payouts', 'wallets', 'ledger_transactions', 'ledger_entries', 'users', 'notifications', 'otp_challenges'],
      200
    );
    res.status(201).json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur demande de retrait.' });
  }
});

// Targeted Dispute (blocks ONLY the disputed amount, never freezes the entire account)
financeRouter.get('/disputes', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('finance_disputes', ['disputes', 'campaigns', 'publisher_profiles'], 15_000);
    const db = getDb();
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    const rows = isAdmin
      ? db.prepare('SELECT * FROM disputes ORDER BY created_at DESC LIMIT 100').all()
      : db
          .prepare(`
            SELECT d.* FROM disputes d
            LEFT JOIN campaigns c ON c.id = d.campaign_id
            LEFT JOIN publisher_profiles pp ON pp.id = d.publisher_id
            WHERE d.opened_by_user_id = ? OR c.advertiser_user_id = ? OR pp.user_id = ?
            ORDER BY d.created_at DESC
          `)
          .all(req.user!.id, req.user!.id, req.user!.id);

    res.json({ disputes: rows });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement litiges.' });
  }
});

financeRouter.post('/disputes', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('open_dispute', ['campaigns', 'reservations', 'agency_clients', 'publisher_profiles', 'wallets'], 5_000);
    const { campaignId, reservationId, publisherId, disputedAmountMinor, reason, evidenceNote } = req.body ?? {};
    const amount = Math.round(Number(disputedAmountMinor || 0));
    if (!campaignId || !reason || amount <= 0 || !Number.isFinite(amount)) {
      res.status(400).json({ error: 'Campagne, motif et montant contesté positif requis.' });
      return;
    }

    const db = getDb();
    const camp = db
      .prepare('SELECT id, advertiser_user_id, client_id, currency, budget_total_minor FROM campaigns WHERE id = ?')
      .get(String(campaignId)) as
      | { id: string; advertiser_user_id: string; client_id?: string | null; currency: string; budget_total_minor: number }
      | undefined;
    if (!camp) {
      res.status(404).json({ error: 'Campagne introuvable.' });
      return;
    }

    const isAdminActor = ADMIN_ROLES.includes(req.user!.role);
    let hasAccess = isAdminActor || camp.advertiser_user_id === req.user!.id;
    if (!hasAccess && camp.client_id) {
      const clientRow = db
        .prepare('SELECT owner_user_id FROM agency_clients WHERE id = ?')
        .get(camp.client_id) as { owner_user_id: string } | undefined;
      if (clientRow && clientRow.owner_user_id === req.user!.id) {
        hasAccess = true;
      }
    }
    if (!hasAccess) {
      res.status(403).json({ error: 'Accès refusé : seul le propriétaire de la campagne ou un administrateur peut ouvrir un litige.' });
      return;
    }

    let resolvedPublisherUserId: string | null = null;
    if (publisherId) {
      const pubReservation = reservationId
        ? (db
            .prepare(`
              SELECT r.id, r.allocated_budget_minor, pp.user_id
              FROM reservations r
              JOIN publisher_profiles pp ON pp.id = r.publisher_id
              WHERE r.id = ? AND r.campaign_id = ? AND r.publisher_id = ?
              LIMIT 1
            `)
            .get(String(reservationId), camp.id, String(publisherId)) as
            | { id: string; allocated_budget_minor: number; user_id: string }
            | undefined)
        : (db
            .prepare(`
              SELECT r.id, r.allocated_budget_minor, pp.user_id
              FROM reservations r
              JOIN publisher_profiles pp ON pp.id = r.publisher_id
              WHERE r.campaign_id = ? AND r.publisher_id = ?
              LIMIT 1
            `)
            .get(camp.id, String(publisherId)) as
            | { id: string; allocated_budget_minor: number; user_id: string }
            | undefined);

      if (!pubReservation) {
        res.status(400).json({ error: 'Cet éditeur n’est pas rattaché à cette campagne.' });
        return;
      }
      if (!isAdminActor && Number(camp.budget_total_minor || 0) > 0 && amount > Number(camp.budget_total_minor)) {
        res.status(400).json({ error: 'Le montant contesté ne peut pas dépasser le budget total de la campagne.' });
        return;
      }
      resolvedPublisherUserId = pubReservation.user_id;
    }

    const disputeCurrency = camp.currency || 'XOF';
    const disputeId = randomUUID();
    const now = new Date().toISOString();

    withTransaction((database) => {
      if (resolvedPublisherUserId) {
        lockTargetedDisputeAmount({
          disputeId,
          publisherUserId: resolvedPublisherUserId,
          currency: disputeCurrency,
          amountMinor: amount,
          actorUserId: req.user!.id,
        });
      }

      database.prepare(`
        INSERT INTO disputes (id, opened_by_user_id, campaign_id, reservation_id, publisher_id, currency, disputed_amount_minor, reason, evidence_note, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
      `).run(
        disputeId,
        req.user!.id,
        camp.id,
        reservationId ? String(reservationId) : null,
        publisherId ? String(publisherId) : null,
        disputeCurrency,
        amount,
        String(reason).slice(0, 500),
        evidenceNote ? String(evidenceNote).slice(0, 2000) : null,
        now
      );
    });

    schedulePostgresTablesSync(['disputes', 'wallets', 'ledger_transactions', 'ledger_entries'], 200);
    res.status(201).json({ disputeId, status: 'open', targetedLockApplied: Boolean(resolvedPublisherUserId) });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible d’ouvrir le litige.' });
  }
});

// Admin financial reconciliation & payout approval & dispute resolution
financeRouter.get('/admin/reconciliation', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'finance_reconciliation',
      ['wallets', 'ledger_transactions', 'ledger_entries', 'payments', 'payouts'],
      15_000
    );
    res.json(getLedgerReconciliationSnapshot());
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur réconciliation.' });
  }
});

financeRouter.post(
  '/admin/reconcile-wallets',
  authenticateSession,
  requireCapability('view_treasury', 'super_admin', 'finance_admin'),
  (_req, res) => {
    try {
      const result = reconcileWalletsWithLedger();
      schedulePostgresTablesSync(['wallets', 'ledger_transactions', 'ledger_entries'], 200);
      res.json({ ...result, snapshot: getLedgerReconciliationSnapshot() });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur réconciliation Grand Livre.' });
    }
  }
);

financeRouter.get(
  '/admin/payouts',
  authenticateSession,
  requireCapability('approve_payouts', 'super_admin', 'finance_admin', 'financier'),
  async (req, res) => {
    try {
      await ensureOperationalTablesFreshFromSupabase(
        'finance_admin_payouts',
        ['payouts', 'users', 'publisher_profiles', 'reservations', 'campaigns', 'disputes', 'fraud_alerts', 'youtube_action_protections'],
        15_000
      );
      const db = getDb();
    const statusFilter = String(req.query.status || 'all').toLowerCase().trim();
    const searchQuery = String(req.query.q || '').toLowerCase().trim();

    const rows = db
      .prepare(`
        SELECT p.*,
               u.full_name as user_full_name,
               u.email as user_email,
               u.phone as user_phone,
               u.kyc_status,
               u.payout_method_type as user_payout_method_type,
               u.payout_provider as user_payout_provider,
               u.payout_account_name as user_payout_account_name,
               pp.id as publisher_id,
               COALESCE(pp.trust_score, 50) as trust_score,
               COALESCE(pp.publisher_tier, 'standard') as publisher_tier,
               COALESCE((SELECT COUNT(*) FROM reservations r JOIN campaigns c ON c.id = r.campaign_id WHERE r.publisher_id = pp.id AND (r.status = 'completed' OR c.status = 'completed')), 0) as completed_campaigns_count,
               COALESCE((SELECT COUNT(*) FROM disputes d WHERE d.publisher_id = pp.id AND d.status = 'open'), 0) as active_disputes_count,
               COALESCE((SELECT COUNT(*) FROM fraud_alerts fa WHERE fa.user_id = p.user_id AND fa.status = 'open'), 0) as fraud_alerts_count,
               COALESCE((SELECT COUNT(*) FROM youtube_action_protections yap WHERE yap.user_id = p.user_id AND yap.status IN ('unsubscribed_penalized', 'clawed_back')), 0) as youtube_penalties_count
        FROM payouts p
        JOIN users u ON u.id = p.user_id
        LEFT JOIN publisher_profiles pp ON pp.user_id = p.user_id
        ORDER BY p.created_at DESC
        LIMIT 300
      `)
      .all() as Array<Record<string, unknown>>;

    const nowMs = Date.now();
    const enriched = rows.map((r) => {
      const status = String(r.status || 'requested').toLowerCase();
      const createdAt = String(r.created_at || '');
      const createdMs = createdAt ? new Date(createdAt).getTime() : nowMs;
      const completedAt = r.completed_at ? String(r.completed_at) : null;
      const endMs = completedAt ? new Date(completedAt).getTime() : nowMs;
      const elapsedHours = Math.max(0, Number(((endMs - createdMs) / 3600000).toFixed(1)));
      const providerStatus = r.provider_status ? String(r.provider_status) : null;
      const activeDisputesCount = Number(r.active_disputes_count || 0);
      const fraudAlertsCount = Number(r.fraud_alerts_count || 0);
      const youtubePenaltiesCount = Number(r.youtube_penalties_count || 0);
      const slaOverdue = ['requested', 'first_approved', 'processing'].includes(status) && elapsedHours >= 24;
      const providerFailed = Boolean(providerStatus && ['FAILED', 'ERROR', 'REJECTED'].includes(providerStatus.toUpperCase()));
      const hasIssue =
        status === 'rejected' ||
        status === 'cancelled' ||
        status === 'failed' ||
        providerFailed ||
        slaOverdue ||
        activeDisputesCount > 0 ||
        fraudAlertsCount > 0 ||
        youtubePenaltiesCount > 0;

      let category: 'requested' | 'received' | 'completed' | 'cancelled' | 'issue' = 'requested';
      if (status === 'completed' || status === 'paid') {
        category = 'completed';
      } else if (status === 'cancelled' || status === 'rejected') {
        category = 'cancelled';
      } else if (status === 'first_approved' || status === 'processing') {
        category = 'received';
      } else if (status === 'failed') {
        category = 'issue';
      }

      const issueReasons: string[] = [];
      if (slaOverdue) issueReasons.push(`SLA 24h dépassé (${elapsedHours}h)`);
      if (providerFailed) issueReasons.push(`Échec passerelle (${providerStatus})`);
      if (activeDisputesCount > 0) issueReasons.push(`${activeDisputesCount} litige(s) actif(s)`);
      if (fraudAlertsCount > 0) issueReasons.push(`${fraudAlertsCount} alerte(s) anti-fraude`);
      if (youtubePenaltiesCount > 0) issueReasons.push(`${youtubePenaltiesCount} pénalité(s) désabonnement YouTube`);
      if (status === 'rejected' && r.rejection_reason) issueReasons.push(`Rejet : ${String(r.rejection_reason)}`);
      if (status === 'cancelled') issueReasons.push('Demande annulée');

      return {
        id: String(r.id),
        userId: String(r.user_id),
        publisherId: r.publisher_id ? String(r.publisher_id) : null,
        userFullName: String(r.user_full_name || 'Éditeur'),
        userEmail: String(r.user_email || ''),
        userPhone: r.user_phone ? String(r.user_phone) : null,
        kycStatus: String(r.kyc_status || 'pending'),
        trustScore: Number(r.trust_score || 50),
        publisherTier: String(r.publisher_tier || 'standard'),
        completedCampaignsCount: Number(r.completed_campaigns_count || 0),
        activeDisputesCount,
        fraudAlertsCount,
        youtubePenaltiesCount,
        provider: String(r.provider || r.user_payout_provider || 'Mobile Money'),
        methodType: String(r.user_payout_method_type || 'mobile_money'),
        accountName: r.user_payout_account_name ? String(r.user_payout_account_name) : null,
        destinationMasked: String(r.destination_masked || ''),
        amountMinor: Number(r.amount_minor || 0),
        feeMinor: Number(r.fee_minor || 0),
        netMinor: Number(r.net_minor || 0),
        currency: String(r.currency || 'XOF'),
        status,
        category,
        requiresDualApproval: Number(r.requires_dual_approval || 0) === 1,
        firstApprovedBy: r.first_approved_by ? String(r.first_approved_by) : null,
        secondApprovedBy: r.second_approved_by ? String(r.second_approved_by) : null,
        fastTrack: Number(r.fast_track || 0) === 1,
        slaLateWaiverApplied: Number(r.sla_late_waiver_applied || 0) === 1,
        slaDelayCause: r.sla_delay_cause ? String(r.sla_delay_cause) : null,
        batchWaveLabel: r.batch_wave_label ? String(r.batch_wave_label) : null,
        externalRef: r.external_ref ? String(r.external_ref) : null,
        providerStatus,
        rejectionReason: r.rejection_reason ? String(r.rejection_reason) : null,
        elapsedHours,
        slaOverdue,
        hasIssue,
        issueReasons,
        createdAt,
        updatedAt: String(r.updated_at || createdAt),
        processingStartedAt: r.processing_started_at ? String(r.processing_started_at) : null,
        completedAt,
      };
    });

    const summary = {
      all: enriched.length,
      requested: enriched.filter((p) => p.category === 'requested').length,
      received: enriched.filter((p) => p.category === 'received').length,
      completed: enriched.filter((p) => p.category === 'completed').length,
      cancelled: enriched.filter((p) => p.category === 'cancelled').length,
      issue: enriched.filter((p) => p.hasIssue).length,
      totalRequestedAmountMinor: enriched
        .filter((p) => p.category === 'requested' || p.category === 'received')
        .reduce((s, p) => s + p.netMinor, 0),
      totalCompletedAmountMinor: enriched
        .filter((p) => p.category === 'completed')
        .reduce((s, p) => s + p.netMinor, 0),
    };

    const filtered = enriched.filter((p) => {
      if (statusFilter === 'requested' && p.category !== 'requested') return false;
      if (statusFilter === 'received' && p.category !== 'received') return false;
      if (statusFilter === 'completed' && p.category !== 'completed') return false;
      if (statusFilter === 'cancelled' && p.category !== 'cancelled') return false;
      if (statusFilter === 'issue' && !p.hasIssue) return false;
      if (searchQuery) {
        const hay = `${p.id} ${p.userFullName} ${p.userEmail} ${p.provider} ${p.destinationMasked} ${p.externalRef || ''} ${p.issueReasons.join(' ')}`.toLowerCase();
        if (!hay.includes(searchQuery)) return false;
      }
      return true;
    });

      res.json({ payouts: filtered, summary });
    } catch (err: unknown) {
      console.error("[WhatsAds API 500]", err);
      res.status(500).json({ error: 'Erreur chargement retraits admin.' });
    }
  }
);

financeRouter.post('/admin/payouts/:payoutId/decide', authenticateSession, requireCapability('approve_payouts', 'super_admin', 'finance_admin', 'financier'), async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('admin_payout_decide', ['payouts', 'wallets', 'users'], 5_000);
    const { action, reason, delayCause } = req.body ?? {};
    const normalizedAction = action === 'reject' ? 'reject' : 'approve';
    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (normalizedAction === 'reject' && trimmedReason.length < 3) {
      res.status(400).json({ error: 'Un motif officiel de rejet (minimum 3 caractères) est obligatoire.' });
      return;
    }
    const result = await approveOrRejectPayout({
      payoutId: req.params.payoutId,
      adminUserId: req.user!.id,
      adminRole: req.user!.role,
      action: normalizedAction,
      reason: trimmedReason || undefined,
      delayCause: delayCause as PayoutDelayCause | undefined,
    });
    schedulePostgresTablesSync(['payouts', 'wallets', 'ledger_transactions', 'ledger_entries', 'notifications'], 200);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur traitement retrait.' });
  }
});

financeRouter.post('/admin/disputes/:disputeId/resolve', authenticateSession, requireCapability('resolve_disputes', 'super_admin', 'finance_admin', 'financier', 'superviseur', 'compliance_officer'), async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('admin_dispute_resolve', ['disputes', 'wallets', 'campaigns', 'publisher_profiles'], 5_000);
    const { outcome, resolutionNote } = req.body ?? {};
    if (!['resolved_publisher', 'resolved_advertiser'].includes(outcome)) {
      res.status(400).json({ error: 'Décision invalide.' });
      return;
    }

    const db = getDb();
    const dispute = db
      .prepare(`
        SELECT d.*, c.advertiser_user_id, pp.user_id as publisher_user_id
        FROM disputes d
        JOIN campaigns c ON c.id = d.campaign_id
        LEFT JOIN publisher_profiles pp ON pp.id = d.publisher_id
        WHERE d.id = ?
      `)
      .get(req.params.disputeId) as
      | {
          id: string;
          status: string;
          currency: string;
          disputed_amount_minor: number;
          advertiser_user_id: string;
          publisher_user_id: string | null;
        }
      | undefined;

    if (!dispute || dispute.status !== 'open') {
      res.status(404).json({ error: 'Litige introuvable ou déjà clos.' });
      return;
    }

    if (dispute.publisher_user_id) {
      resolveTargetedDispute({
        disputeId: dispute.id,
        outcome,
        advertiserUserId: dispute.advertiser_user_id,
        publisherUserId: dispute.publisher_user_id,
        currency: dispute.currency,
        amountMinor: dispute.disputed_amount_minor,
        adminUserId: req.user!.id,
      });
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE disputes SET status = ?, resolution_note = ?, resolved_by = ?, resolved_at = ? WHERE id = ?').run(
      outcome,
      String(resolutionNote || 'Décision administrative'),
      req.user!.id,
      now,
      dispute.id
    );

    schedulePostgresTablesSync(['disputes', 'wallets', 'ledger_transactions', 'ledger_entries'], 200);
    res.json({ resolved: true, outcome });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur résolution litige.' });
  }
});

financeRouter.get('/admin/anomalies', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'finance_anomalies',
      ['fraud_alerts', 'wallets', 'ledger_transactions', 'ledger_entries', 'payouts'],
      15_000
    );
    res.json(inspectTreasuryAnomalies());
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur anomalies trésorerie.' });
  }
});

financeRouter.post('/admin/anomalies/:id/acknowledge', authenticateSession, requireRoles(...ADMIN_ROLES), (req: AuthRequest, res) => {
  const ok = acknowledgeTreasuryAnomaly(req.params.id, req.user!.id);
  if (!ok) {
    res.status(404).json({ error: 'Alerte introuvable.' });
    return;
  }
  schedulePostgresTablesSync(['fraud_alerts'], 200);
  res.json({ acknowledged: true });
});

financeRouter.post('/publisher/auto-payout/run', authenticateSession, requireRoles('publisher', 'super_admin'), async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const isAdmin = req.user!.role === 'super_admin';
    const result = await processScheduledAutoPayouts({
      forceRun: true,
      targetUserId: isAdmin && req.body?.all ? undefined : req.user!.id,
    });
    schedulePostgresTablesSync(['payouts', 'wallets', 'ledger_transactions', 'ledger_entries', 'notifications'], 200);
    res.json(result);
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur déclenchement auto-payout.' });
  }
});
