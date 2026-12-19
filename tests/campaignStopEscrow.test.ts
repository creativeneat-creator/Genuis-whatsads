import './testEnvSetup.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { getDb } from '../server/db/client.ts';
import { runMigrations } from '../server/db/migrations.ts';
import { seedReferenceData } from '../server/db/seed.ts';
import { hashToken } from '../server/modules/identity/auth.service.ts';
import {
  depositToAdvertiserWallet,
  getCampaignEscrowBreakdown,
  reserveCampaignBudget,
  settleBillableTrackingEvent,
  verifyLedgerIntegrity,
} from '../server/modules/finance/ledger.service.ts';
import {
  checkAndAutoCloseCampaignIfGoalReached,
  reconcileStoppedCampaignEscrow,
  stopCampaignWithEscrowProtection,
} from '../server/modules/campaigns/collectiveGoal.service.ts';
import { ensureSessionsForReservation, issueWorthChallenge } from '../server/modules/worth/crypto.service.ts';
import { encodePngRgb } from '../server/modules/worth/pngForensics.ts';
import { submitAndEvaluateWorthProof } from '../server/modules/worth/evidenceEngine.service.ts';
import { associateTikTokVideo, recordTikTokSnapshotAndEvaluate } from '../server/modules/tiktok/tiktok.proof.service.ts';
import { terminateOcrWorker } from '../server/modules/worth/ocrEngine.service.ts';
import { campaignsRouter } from '../server/routes/campaigns.routes.ts';
import { publishersRouter } from '../server/routes/publishers.routes.ts';
import { worthRouter } from '../server/routes/worth.routes.ts';
import { workspaceRouter } from '../server/routes/workspace.routes.ts';

console.log('🛡️ Starting Campaign Stop & Strict Escrow Protection Tests...');

runMigrations();
seedReferenceData();
const db = getDb();
const initialLedger = verifyLedgerIntegrity();
assert.equal(initialLedger.balanced, true, 'Ledger must be balanced before escrow stop tests');

const now = new Date().toISOString();
const exp = new Date(Date.now() + 3600 * 1000).toISOString();
const pastIso = new Date(Date.now() - 4 * 3600 * 1000).toISOString();
const suffix = Date.now();

// Helper clean PNG buffer with crisp '500' view counter digits in the WhatsApp Status footer ROI (74%..97%)
function createCleanPngBufferWithViews500(): Buffer {
  const w = 220;
  const h = 260;
  const pix = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      pix[i] = Math.round(70 + 18 * Math.sin(x / 18) * Math.cos(y / 18));
      pix[i + 1] = Math.round(74 + 16 * Math.cos(x / 20));
      pix[i + 2] = Math.round(78 + 14 * Math.sin(y / 16));
    }
  }
  const font5x7: Record<string, string[]> = {
    '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
    '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  };
  const digits = ['5', '0', '0'];
  const scale = 3;
  const startX = 82;
  const startY = 212; // 81.5% height (inside 74%..97% ROI)
  digits.forEach((ch, idx) => {
    const rows = font5x7[ch];
    const gx = startX + idx * (5 * scale + 6);
    for (let ry = 0; ry < 7; ry++) {
      for (let rx = 0; rx < 5; rx++) {
        if (rows[ry][rx] !== '1') continue;
        for (let dy = 0; dy < scale; dy++) {
          for (let dx = 0; dx < scale; dx++) {
            const px = gx + rx * scale + dx;
            const py = startY + ry * scale + dy;
            if (px < w && py < h) {
              const i = (py * w + px) * 3;
              pix[i] = 248;
              pix[i + 1] = 248;
              pix[i + 2] = 248;
            }
          }
        }
      }
    }
  });
  return encodePngRgb(w, h, pix, 3);
}
const cleanPngBuf = createCleanPngBufferWithViews500();

function createTestUser(role: string, tag: string): { userId: string; token: string } {
  const userId = randomUUID();
  const token = `tok_${tag}_${randomUUID()}`;
  db.prepare(`
    INSERT INTO users (id, email, password_hash, role, full_name, country_code, email_verified, phone_verified, status, created_at, updated_at)
    VALUES (?, ?, 'hash', ?, ?, 'BJ', 1, 1, 'active', ?, ?)
  `).run(userId, `${tag}-${suffix}@whatsads.test`, role, `User ${tag}`, now, now);
  db.prepare(`
    INSERT INTO sessions (id, user_id, token_hash, device_label, expires_at, created_at)
    VALUES (?, ?, ?, 'test-suite', ?, ?)
  `).run(randomUUID(), userId, hashToken(token), exp, now);
  return { userId, token };
}

function createPublisher(tag: string): { userId: string; pubId: string; token: string } {
  const { userId, token } = createTestUser('publisher', tag);
  const pubId = randomUUID();
  db.prepare(`
    INSERT INTO publisher_profiles (
      id, user_id, public_name, country_code, declared_audience_size, availability_slots_per_day,
      trust_score, verification_status, created_at, updated_at
    ) VALUES (?, ?, ?, 'BJ', 1000, 5, 85, 'verified', ?, ?)
  `).run(pubId, userId, `Editeur ${tag}`, now, now);
  return { userId, pubId, token };
}

function getAdvWallet(advId: string): { available_minor: number; reserved_minor: number; spent_minor: number } {
  const row = db
    .prepare("SELECT available_minor, reserved_minor, spent_minor FROM wallets WHERE owner_type = 'advertiser' AND owner_id = ? AND currency = 'XOF'")
    .get(advId) as { available_minor: number; reserved_minor: number; spent_minor: number } | undefined;
  return row ?? { available_minor: 0, reserved_minor: 0, spent_minor: 0 };
}

function getPubWallet(pubUserId: string): { available_minor: number } {
  const row = db
    .prepare("SELECT available_minor FROM wallets WHERE owner_type = 'publisher' AND owner_id = ? AND currency = 'XOF'")
    .get(pubUserId) as { available_minor: number } | undefined;
  return row ?? { available_minor: 0 };
}

function getPlatformSpent(): number {
  const row = db
    .prepare("SELECT COALESCE(spent_minor, 0) as spent_minor FROM wallets WHERE owner_type = 'platform' AND owner_id = 'whatsads_platform' AND currency = 'XOF'")
    .get() as { spent_minor: number } | undefined;
  return Number(row?.spent_minor || 0);
}

const admin = createTestUser('super_admin', `adm_${suffix}`);
const app = express();
app.use(express.json());
app.use('/api/v1/campaigns', campaignsRouter);
app.use('/api/v1/publishers', publishersRouter);
app.use('/api/v1/worth', worthRouter);
app.use('/api/v1', workspaceRouter);

const srv = await new Promise<import('node:http').Server>((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});

try {
  const port = (srv.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}/api/v1`;

  // =========================================================================
  // SCENARIO 1: Stop campaign with ONLY proposed reservations -> immediate 100% release & cancelled
  // =========================================================================
  {
    const adv = createTestUser('advertiser', `adv_prop_${suffix}`);
    const pub1 = createPublisher(`pub_prop1_${suffix}`);
    const campId = randomUUID();
    const resId = randomUUID();

    depositToAdvertiserWallet({
      userId: adv.userId,
      currency: 'XOF',
      amountMinor: 50000,
      idempotencyKey: `dep_prop_key_${suffix}`,
      paymentId: `dep_prop_${suffix}`,
      description: 'Test seed deposit prop',
    });
    reserveCampaignBudget({
      advertiserUserId: adv.userId,
      campaignId: campId,
      currency: 'XOF',
      amountMinor: 20000,
    });

    db.prepare(`
      INSERT INTO campaigns (
        id, advertiser_user_id, title, mode, objective, billing_model, channel_type, currency,
        budget_total_minor, budget_spent_minor, unit_price_minor, commission_bps,
        country_code, targeting_json, targeting_summary, creative_json,
        status, moderation_status, created_at, updated_at
      ) VALUES (?, ?, 'Campagne Proposed Only', 'express', 'awareness', 'CPV', 'whatsapp_status', 'XOF', 20000, 0, 10, 5150, 'BJ', '{}', 'BJ', '{}', 'active', 'approved', ?, ?)
    `).run(campId, adv.userId, pastIso, now);

    db.prepare(`
      INSERT INTO reservations (id, campaign_id, publisher_id, channel_type, allocated_budget_minor, status, created_at, updated_at)
      VALUES (?, ?, ?, 'whatsapp_status', 20000, 'proposed', ?, ?)
    `).run(resId, campId, pub1.pubId, pastIso, pastIso);

    const statusRes = await fetch(`${baseUrl}/campaigns/${campId}/escrow-status`, {
      headers: { Authorization: `Bearer ${adv.token}` },
    });
    assert.equal(statusRes.status, 200);
    const breakdownBefore = (await statusRes.json()) as {
      escrowRemainingMinor: number;
      lockedCommitmentMinor: number;
      releasableNowMinor: number;
      proposedReservationsCount: number;
    };
    assert.equal(breakdownBefore.escrowRemainingMinor, 20000);
    assert.equal(breakdownBefore.lockedCommitmentMinor, 0);
    assert.equal(breakdownBefore.releasableNowMinor, 20000);
    assert.equal(breakdownBefore.proposedReservationsCount, 1);

    const stopResp = await fetch(`${baseUrl}/campaigns/${campId}/stop`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adv.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Test arrêt immédiat' }),
    });
    assert.equal(stopResp.status, 200);
    const stopBody = (await stopResp.json()) as {
      finalStatus: string;
      releasedMinor: number;
      lockedCommitmentMinor: number;
      cancelledProposedCount: number;
    };
    assert.equal(stopBody.finalStatus, 'cancelled');
    assert.equal(stopBody.releasedMinor, 20000);
    assert.equal(stopBody.lockedCommitmentMinor, 0);
    assert.equal(stopBody.cancelledProposedCount, 1);

    const w = getAdvWallet(adv.userId);
    assert.equal(w.available_minor, 50000, 'Advertiser must recover full 20,000 F -> 50,000 F available');
    assert.equal(w.reserved_minor, 0, 'Campaign reserved_minor must drop to 0');

    // Double-stop idempotency check
    const stopTwice = stopCampaignWithEscrowProtection({
      campaignId: campId,
      actorUserId: adv.userId,
      actorRole: 'advertiser',
    });
    assert.equal(stopTwice.alreadyStopped, true);
    assert.equal(stopTwice.releasedMinor, 0, 'Second stop must never release again');
    assert.equal(getAdvWallet(adv.userId).available_minor, 50000);

    // Reactivating cancelled campaign must be rejected with 409
    const reactivateResp = await fetch(`${baseUrl}/campaigns/${campId}/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adv.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'active' }),
    });
    assert.equal(reactivateResp.status, 409, 'Stopped campaign cannot be reactivated after escrow release');
    console.log('✅ Scenario 1 Passed: Proposed-only campaign releases 100% escrow immediately & blocks double-stop / reactivation.');
  }

  // =========================================================================
  // SCENARIO 2: Mixed proposed + accepted reservations -> Lock accepted share, settle WORTH views from escrow, auto-reconcile remainder
  // =========================================================================
  {
    const adv = createTestUser('advertiser', `adv_mix_${suffix}`);
    const pubProposed = createPublisher(`pub_mix_prop_${suffix}`);
    const pubAccepted = createPublisher(`pub_mix_acc_${suffix}`);
    const campId = randomUUID();
    const resPropId = randomUUID();
    const resAccId = randomUUID();

    depositToAdvertiserWallet({
      userId: adv.userId,
      currency: 'XOF',
      amountMinor: 30000,
      idempotencyKey: `dep_mix_key_${suffix}`,
      paymentId: `dep_mix_${suffix}`,
      description: 'Test seed deposit mix',
    });
    reserveCampaignBudget({
      advertiserUserId: adv.userId,
      campaignId: campId,
      currency: 'XOF',
      amountMinor: 25000,
    });

    db.prepare(`
      INSERT INTO campaigns (
        id, advertiser_user_id, title, mode, objective, billing_model, channel_type, currency,
        budget_total_minor, budget_spent_minor, unit_price_minor, commission_bps,
        country_code, targeting_json, targeting_summary, creative_json,
        status, moderation_status, created_at, updated_at
      ) VALUES (?, ?, 'Campagne Mixte CPV', 'express', 'awareness', 'CPV', 'whatsapp_status', 'XOF', 25000, 0, 10, 5150, 'BJ', '{}', 'BJ', '{}', 'active', 'approved', ?, ?)
    `).run(campId, adv.userId, pastIso, now);

    // 10,000 F proposed (not accepted) + 15,000 F accepted (already in flight)
    db.prepare(`
      INSERT INTO reservations (id, campaign_id, publisher_id, channel_type, allocated_budget_minor, status, created_at, updated_at)
      VALUES (?, ?, ?, 'whatsapp_status', 10000, 'proposed', ?, ?)
    `).run(resPropId, campId, pubProposed.pubId, pastIso, pastIso);

    db.prepare(`
      INSERT INTO reservations (id, campaign_id, publisher_id, channel_type, allocated_budget_minor, status, created_at, updated_at)
      VALUES (?, ?, ?, 'whatsapp_status', 15000, 'accepted', ?, ?)
    `).run(resAccId, campId, pubAccepted.pubId, pastIso, pastIso);

    const stopMix = stopCampaignWithEscrowProtection({
      campaignId: campId,
      actorUserId: adv.userId,
      actorRole: 'advertiser',
    });
    assert.equal(stopMix.finalStatus, 'stopping', 'Campaign with accepted reservation must stay in stopping state');
    assert.equal(stopMix.cancelledProposedCount, 1, 'Proposed reservation must be cancelled');
    assert.equal(stopMix.releasedMinor, 10000, 'Only unaccepted 10,000 F can be released immediately');
    assert.equal(stopMix.lockedCommitmentMinor, 15000, 'Accepted 15,000 F must stay strictly locked under escrow');

    const advAfterStop = getAdvWallet(adv.userId);
    assert.equal(advAfterStop.available_minor, 15000, '5,000 base + 10,000 released = 15,000 F');
    assert.equal(advAfterStop.reserved_minor, 15000, '15,000 F still locked for pubAccepted');

    // Second stop attempt while stopping must release 0 F
    const stopSecond = stopCampaignWithEscrowProtection({
      campaignId: campId,
      actorUserId: adv.userId,
      actorRole: 'advertiser',
    });
    assert.equal(stopSecond.releasedMinor, 0, 'Repeated stop while locked must release 0 F');

    // Another publisher tries to accept a proposed reservation on stopping campaign -> 409 blocked
    const latePropResId = randomUUID();
    const pubLate = createPublisher(`pub_late_${suffix}`);
    db.prepare(`
      INSERT INTO reservations (id, campaign_id, publisher_id, channel_type, allocated_budget_minor, status, created_at, updated_at)
      VALUES (?, ?, ?, 'whatsapp_status', 5000, 'proposed', ?, ?)
    `).run(latePropResId, campId, pubLate.pubId, pastIso, pastIso);

    const lateAcceptResp = await fetch(`${baseUrl}/publishers/reservations/${latePropResId}/respond`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${pubLate.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'accept' }),
    });
    assert.equal(lateAcceptResp.status, 409, 'Accepting a stopping campaign must be blocked with 409');
    db.prepare("DELETE FROM reservations WHERE id = ?").run(latePropResId);

    // Accepted publisher submits screenshot proof AND reports 500 views, then admin verifies views on stopping campaign
    const repResp = await fetch(`${baseUrl}/publishers/reservations/${resAccId}/report-views`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${pubAccepted.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reportedViews: 500,
        proofNote: '500 vues WhatsApp avant arrêt',
      }),
    });
    assert.equal(repResp.status, 200, 'Publisher already accepted before Stop can report obtained views');

    // Re-running Stop while 500 reported views are pending must still hold lockedCommitmentMinor (at least 5,000 F / 15,000 F cap)
    const reStop = stopCampaignWithEscrowProtection({
      campaignId: campId,
      actorUserId: adv.userId,
      actorRole: 'advertiser',
    });
    assert.equal(reStop.finalStatus, 'stopping');
    assert.equal(reStop.releasedMinor, 0);

    const platSpentBefore = getPlatformSpent();

    const verifyResp = await fetch(`${baseUrl}/admin/reservations/${resAccId}/verify-views`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${admin.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'verify', verifiedViews: 500 }),
    });
    assert.equal(verifyResp.status, 200, 'Admin view verification on stopping reservation must succeed');

    const pubWAfter = getPubWallet(pubAccepted.userId);
    assert.ok(pubWAfter.available_minor > 0, 'Publisher must receive earned payout from locked advertiser escrow');

    const campAfterProof = db.prepare('SELECT status, budget_spent_minor FROM campaigns WHERE id = ?').get(campId) as {
      status: string;
      budget_spent_minor: number;
    };
    assert.equal(campAfterProof.budget_spent_minor, 5000);
    assert.equal(campAfterProof.status, 'cancelled', 'Campaign must auto-transition stopping -> cancelled once accepted reservation completes');

    const advFinal = getAdvWallet(adv.userId);
    assert.equal(advFinal.reserved_minor, 0, 'Remaining 10,000 F unused escrow must auto-release to available');
    assert.equal(advFinal.spent_minor, 5000);
    assert.equal(advFinal.available_minor, 25000, '30,000 deposited - 5,000 spent = 25,000 F');

    // Verify WhatsAds treasury did NOT pay out of pocket!
    const platSpentAfter = getPlatformSpent();
    assert.equal(
      platSpentAfter - platSpentBefore,
      -5000,
      'WhatsAds platform clearing spent_minor decreases by grossSpend (debited 5,000, matching advertiser reserved->spent)'
    );
    console.log('✅ Scenario 2 Passed: Accepted reservation settles from locked escrow & unused 10,000 F auto-reconciles back to advertiser.');
  }

  // =========================================================================
  // SCENARIO 3: Open WORTH Case (Decision D) + Over-declared Cap Protection -> Lock until Admin resolves, then reconcile
  // =========================================================================
  {
    const adv = createTestUser('advertiser', `adv_case_${suffix}`);
    const pub = createPublisher(`pub_case_${suffix}`);
    const campId = randomUUID();
    const resId = randomUUID();
    const proofId = randomUUID();
    const caseId = randomUUID();

    depositToAdvertiserWallet({
      userId: adv.userId,
      currency: 'XOF',
      amountMinor: 12000,
      idempotencyKey: `dep_case_key_${suffix}`,
      paymentId: `dep_case_${suffix}`,
      description: 'Test seed deposit case',
    });
    reserveCampaignBudget({
      advertiserUserId: adv.userId,
      campaignId: campId,
      currency: 'XOF',
      amountMinor: 12000,
    });

    db.prepare(`
      INSERT INTO campaigns (
        id, advertiser_user_id, title, mode, objective, billing_model, channel_type, currency,
        budget_total_minor, budget_spent_minor, unit_price_minor, commission_bps,
        country_code, targeting_json, targeting_summary, creative_json,
        status, moderation_status, created_at, updated_at
      ) VALUES (?, ?, 'Campagne Litige Ouvert', 'express', 'awareness', 'CPV', 'whatsapp_status', 'XOF', 12000, 0, 10, 5150, 'BJ', '{}', 'BJ', '{}', 'active', 'approved', ?, ?)
    `).run(campId, adv.userId, pastIso, now);

    // Reservation marked completed, BUT has an open WORTH Decision D proof worth 4,000 F (400 views * 10 F)
    db.prepare(`
      INSERT INTO reservations (id, campaign_id, publisher_id, channel_type, allocated_budget_minor, status, created_at, updated_at)
      VALUES (?, ?, ?, 'whatsapp_status', 12000, 'completed', ?, ?)
    `).run(resId, campId, pub.pubId, pastIso, pastIso);

    db.prepare(`
      INSERT INTO worth_proofs (
        id, campaign_id, reservation_id, publisher_id, channel_type, capture_type,
        declared_views_count, validated_billable_views, server_sha256, proof_level,
        decision_code, purge_after, submitted_at
      ) VALUES (?, ?, ?, ?, 'whatsapp_status', 'SCREENSHOT_PRIMARY', 400, 0, 'sha_case_open', 'P2', 'D', ?, ?)
    `).run(proofId, campId, resId, pub.pubId, now, now);

    db.prepare(`
      INSERT INTO worth_cases (
        id, proof_id, campaign_id, reservation_id, publisher_id, channel_type,
        case_type, severity, status, held_amount_minor, currency, summary, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'whatsapp_status', 'ANOMALY_HOLD_REVIEW', 'high', 'open', 4000, 'XOF', 'Contrôle preuve en cours avant arrêt', ?, ?)
    `).run(caseId, proofId, campId, resId, pub.pubId, now, now);

    // Advertiser clicks Stop while worth_case is open -> 8,000 F released immediately, 4,000 F MUST stay locked!
    const stopCase = stopCampaignWithEscrowProtection({
      campaignId: campId,
      actorUserId: adv.userId,
      actorRole: 'advertiser',
    });
    assert.equal(stopCase.finalStatus, 'stopping', 'Open worth_case must hold campaign in stopping state');
    assert.equal(stopCase.lockedCommitmentMinor, 4000, '4,000 F dispute exposure must stay locked');
    assert.equal(stopCase.releasedMinor, 8000, 'Excess 8,000 F not covered by case is released immediately');
    assert.equal(getAdvWallet(adv.userId).reserved_minor, 4000);

    // Admin rejects the suspicious proof -> locked 4,000 F automatically reconciles to advertiser available_minor & status -> cancelled
    const caseActionResp = await fetch(`${baseUrl}/worth/admin/cases/${caseId}/actions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${admin.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'reject_refund_advertiser', reason: 'Preuve rejetée en contrôle admin' }),
    });
    assert.equal(caseActionResp.status, 200);

    const campAfterReject = db.prepare('SELECT status FROM campaigns WHERE id = ?').get(campId) as { status: string };
    assert.equal(campAfterReject.status, 'cancelled', 'Resolving last open worth_case must transition stopping -> cancelled');
    const advAfterReject = getAdvWallet(adv.userId);
    assert.equal(advAfterReject.reserved_minor, 0);
    assert.equal(advAfterReject.available_minor, 12000, 'Full 12,000 F restored to advertiser when dispute is rejected');

    // Check getCampaignEscrowBreakdown reflects full reconciliation
    const finalEb = getCampaignEscrowBreakdown(campId);
    assert.ok(finalEb);
    assert.equal(finalEb.alreadyReleasedMinor, 12000);
    assert.equal(finalEb.escrowRemainingMinor, 0);
    console.log('✅ Scenario 3 Passed: Open WORTH case locks exact 4,000 F on Stop & reconciles to 12,000 F when rejected.');
  }

  // =========================================================================
  // SCENARIO 4: Publisher rejects accepted/proposed mission on stopping campaign -> reconciles & releases escrow
  // =========================================================================
  {
    const adv = createTestUser('advertiser', `adv_rej_${suffix}`);
    const pub = createPublisher(`pub_rej_${suffix}`);
    const campId = randomUUID();
    const resId = randomUUID();

    depositToAdvertiserWallet({
      userId: adv.userId,
      currency: 'XOF',
      amountMinor: 15000,
      idempotencyKey: `dep_rej_key_${suffix}`,
      paymentId: `dep_rej_${suffix}`,
      description: 'Test seed deposit rej',
    });
    reserveCampaignBudget({
      advertiserUserId: adv.userId,
      campaignId: campId,
      currency: 'XOF',
      amountMinor: 15000,
    });

    db.prepare(`
      INSERT INTO campaigns (
        id, advertiser_user_id, title, mode, objective, billing_model, channel_type, currency,
        budget_total_minor, budget_spent_minor, unit_price_minor, commission_bps,
        country_code, targeting_json, targeting_summary, creative_json,
        status, moderation_status, created_at, updated_at
      ) VALUES (?, ?, 'Campagne Desistement', 'express', 'awareness', 'CPV', 'whatsapp_status', 'XOF', 15000, 0, 10, 5150, 'BJ', '{}', 'BJ', '{}', 'active', 'approved', ?, ?)
    `).run(campId, adv.userId, pastIso, now);

    db.prepare(`
      INSERT INTO reservations (id, campaign_id, publisher_id, channel_type, allocated_budget_minor, status, created_at, updated_at)
      VALUES (?, ?, ?, 'whatsapp_status', 15000, 'accepted', ?, ?)
    `).run(resId, campId, pub.pubId, pastIso, pastIso);

    const stopRej = stopCampaignWithEscrowProtection({
      campaignId: campId,
      actorUserId: adv.userId,
      actorRole: 'advertiser',
    });
    assert.equal(stopRej.finalStatus, 'stopping');
    assert.equal(stopRej.releasedMinor, 0);
    assert.equal(getAdvWallet(adv.userId).reserved_minor, 15000);

    // Publisher cancels/rejects their own accepted reservation -> escrow must release and NOT invite Wave 2
    const rejResp = await fetch(`${baseUrl}/publishers/reservations/${resId}/respond`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${pub.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'reject' }),
    });
    assert.equal(rejResp.status, 200);

    const waveCount = (db.prepare('SELECT COUNT(*) as c FROM reservations WHERE campaign_id = ?').get(campId) as { c: number }).c;
    assert.equal(waveCount, 1, 'Stopping campaign must NOT invite Wave 2 publisher on reject');

    const campAfterRej = db.prepare('SELECT status FROM campaigns WHERE id = ?').get(campId) as { status: string };
    assert.equal(campAfterRej.status, 'cancelled');
    assert.equal(getAdvWallet(adv.userId).available_minor, 15000);
    assert.equal(getAdvWallet(adv.userId).reserved_minor, 0);

    // Manual reconcile call is safe no-op
    const recNoop = reconcileStoppedCampaignEscrow(campId);
    assert.equal(recNoop.releasedMinor, 0);
    console.log('✅ Scenario 4 Passed: Publisher rejection on stopping campaign skips Wave 2 & releases 100% escrow.');
  }

  // =========================================================================
  // SCENARIO 5: Multi-campaign wallet isolation + TikTok P3 over-cap settling on stopping campaign
  // =========================================================================
  {
    const adv = createTestUser('advertiser', `adv_tt_${suffix}`);
    const pub = createPublisher(`pub_tt_${suffix}`);
    const camp1Id = randomUUID();
    const camp2Id = randomUUID();
    const res1Id = randomUUID();

    depositToAdvertiserWallet({
      userId: adv.userId,
      currency: 'XOF',
      amountMinor: 20000,
      idempotencyKey: `dep_tt_key_${suffix}`,
      paymentId: `dep_tt_${suffix}`,
      description: 'Test seed TikTok multi-camp',
    });
    // Reserve 10,000 F for Camp 1 and 10,000 F for Camp 2 (total reserved_minor = 20,000 F)
    reserveCampaignBudget({
      advertiserUserId: adv.userId,
      campaignId: camp1Id,
      currency: 'XOF',
      amountMinor: 10000,
    });
    reserveCampaignBudget({
      advertiserUserId: adv.userId,
      campaignId: camp2Id,
      currency: 'XOF',
      amountMinor: 10000,
    });

    db.prepare(`
      INSERT INTO campaigns (
        id, advertiser_user_id, title, mode, objective, billing_model, channel_type, currency,
        budget_total_minor, budget_spent_minor, unit_price_minor, commission_bps,
        country_code, targeting_json, targeting_summary, creative_json,
        status, moderation_status, created_at, updated_at
      ) VALUES (?, ?, 'Campagne TikTok 1', 'express', 'awareness', 'CPV', 'tiktok', 'XOF', 10000, 0, 10, 5150, 'BJ', '{}', 'BJ', '{}', 'active', 'approved', ?, ?),
               (?, ?, 'Campagne Active 2', 'express', 'awareness', 'CPV', 'whatsapp_status', 'XOF', 10000, 0, 10, 5150, 'BJ', '{}', 'BJ', '{}', 'active', 'approved', ?, ?)
    `).run(camp1Id, adv.userId, pastIso, now, camp2Id, adv.userId, pastIso, now);

    db.prepare(`
      INSERT INTO reservations (id, campaign_id, publisher_id, channel_type, allocated_budget_minor, status, created_at, updated_at)
      VALUES (?, ?, ?, 'tiktok', 10000, 'published_declared', ?, ?)
    `).run(res1Id, camp1Id, pub.pubId, pastIso, pastIso);

    const assoc = associateTikTokVideo({
      callerUserId: pub.userId,
      callerRole: 'publisher',
      reservationId: res1Id,
      videoUrl: `https://www.tiktok.com/@pub/video/73990000${String(suffix).slice(-8)}`,
    });

    // Stop Campaign 1 while Camp 2 stays active!
    const stopCamp1 = stopCampaignWithEscrowProtection({
      campaignId: camp1Id,
      actorUserId: adv.userId,
      actorRole: 'advertiser',
    });
    assert.equal(stopCamp1.finalStatus, 'stopping');
    assert.equal(stopCamp1.lockedCommitmentMinor, 10000, 'Camp 1 locks ONLY its own 10,000 F');
    assert.equal(stopCamp1.releasedMinor, 0);
    assert.equal(getAdvWallet(adv.userId).reserved_minor, 20000, 'Both Camp 1 (10k) and Camp 2 (10k) remain intact');

    // Now publisher reports 3,000 TikTok views (= 30,000 F raw!) at T+24h -> must strictly cap at Camp 1's 10,000 F and NEVER dip into Camp 2's 10,000 F!
    const snapRes = await recordTikTokSnapshotAndEvaluate({
      associationId: String(assoc.id),
      callerUserId: pub.userId,
      callerRole: 'publisher',
      snapshotWindow: 'T+24h',
      manualCounts: {
        viewCount: 3000,
        likeCount: 150,
        commentCount: 25,
        shareCount: 12,
        followerCount: 1500,
      },
    });
    assert.ok(snapRes.decisionCode === 'A' || snapRes.decisionCode === 'B', `Expected Decision A or B, got ${snapRes.decisionCode}`);
    assert.equal(snapRes.grossSettlementMinor, 10000, 'Settlement on stopping Camp 1 must strictly cap at 10,000 F (never spill into Camp 2)');

    const wMulti = getAdvWallet(adv.userId);
    assert.equal(wMulti.spent_minor, 10000);
    assert.equal(wMulti.reserved_minor, 10000, 'Camp 2 escrow (10,000 F) must stay 100% untouched!');

    const c1Final = db.prepare('SELECT status FROM campaigns WHERE id = ?').get(camp1Id) as { status: string };
    assert.equal(c1Final.status, 'cancelled', 'Camp 1 transitions stopping -> cancelled on T+24h snapshot completion');
    console.log('✅ Scenario 5 Passed: TikTok P3 stopping settlement caps at Camp 1 escrow & preserves Camp 2 wallet isolation.');
  }

  // =========================================================================
  // SCENARIO 6: Collective-goal auto-close unlocks micro-remainder escrow & Admin rejection refunds escrow
  // =========================================================================
  {
    const adv = createTestUser('advertiser', `adv_goal_rel_${suffix}`);
    const pubGoal = createPublisher(`pub_goal_rel_${suffix}`);
    const campGoalId = randomUUID();
    depositToAdvertiserWallet({
      userId: adv.userId,
      currency: 'XOF',
      amountMinor: 1000,
      idempotencyKey: `dep_goal_rel_${suffix}`,
      paymentId: `dep_goal_rel_${suffix}`,
      description: 'Test collective goal micro-remainder unlock',
    });
    reserveCampaignBudget({
      advertiserUserId: adv.userId,
      campaignId: campGoalId,
      currency: 'XOF',
      amountMinor: 1000,
    });
    // CPV unitPrice 300, budget 1000 -> spent 900 leaves 100 F unspendable remainder!
    db.prepare(`
      INSERT INTO campaigns (
        id, advertiser_user_id, title, mode, objective, billing_model, channel_type, currency,
        budget_total_minor, budget_spent_minor, unit_price_minor, commission_bps,
        country_code, targeting_json, targeting_summary, creative_json,
        status, moderation_status, created_at, updated_at
      ) VALUES (?, ?, 'Campagne Micro Remainder', 'express', 'awareness', 'CPV', 'whatsapp_status', 'XOF', 1000, 900, 300, 5150, 'BJ', '{}', 'BJ', '{}', 'active', 'approved', ?, ?)
    `).run(campGoalId, adv.userId, pastIso, now);

    // Settle 900 XOF through double-entry ledger (available=0, reserved=100, spent=900)
    settleBillableTrackingEvent({
      eventId: `ev_goal_rel_${suffix}`,
      advertiserUserId: adv.userId,
      publisherUserId: pubGoal.userId,
      currency: 'XOF',
      grossSpendMinor: 900,
      commissionMinor: 225,
      publisherNetMinor: 675,
    });

    const closed = checkAndAutoCloseCampaignIfGoalReached(campGoalId);
    assert.equal(closed.closed, true, 'Campaign with remaining < unitPrice must auto-close');
    const wGoal = getAdvWallet(adv.userId);
    assert.equal(wGoal.reserved_minor, 0, 'Micro-remainder 100 XOF must unlock on auto-close');
    assert.equal(wGoal.available_minor, 100, 'Advertiser must recover unspendable 100 XOF');

    // Admin rejection on active Social campaign must cancel reservations & release escrow
    const advMod = createTestUser('advertiser', `adv_mod_rej_${suffix}`);
    const campModId = randomUUID();
    depositToAdvertiserWallet({
      userId: advMod.userId,
      currency: 'XOF',
      amountMinor: 5000,
      idempotencyKey: `dep_mod_rej_${suffix}`,
      paymentId: `dep_mod_rej_${suffix}`,
      description: 'Test admin moderation reject refund',
    });
    reserveCampaignBudget({
      advertiserUserId: advMod.userId,
      campaignId: campModId,
      currency: 'XOF',
      amountMinor: 5000,
    });
    db.prepare(`
      INSERT INTO campaigns (
        id, advertiser_user_id, title, mode, objective, billing_model, channel_type, currency,
        budget_total_minor, budget_spent_minor, unit_price_minor, commission_bps,
        country_code, targeting_json, targeting_summary, creative_json,
        status, moderation_status, created_at, updated_at
      ) VALUES (?, ?, 'Campagne Social A Rejeter', 'express', 'awareness', 'CPC', 'facebook', 'XOF', 5000, 0, 100, 2500, 'BJ', '{}', 'BJ', '{}', 'active', 'pending_review', ?, ?)
    `).run(campModId, advMod.userId, pastIso, now);

    const modResp = await fetch(`${baseUrl}/admin/campaigns/${campModId}/moderate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${admin.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ moderationStatus: 'rejected', note: 'Non conforme' }),
    });
    assert.equal(modResp.status, 200);
    const modBody = (await modResp.json()) as { releasedMinor: number; nextStatus: string };
    assert.equal(modBody.nextStatus, 'cancelled');
    assert.equal(modBody.releasedMinor, 5000);
    assert.equal(getAdvWallet(advMod.userId).available_minor, 5000);
    assert.equal(getAdvWallet(advMod.userId).reserved_minor, 0);
    console.log('✅ Scenario 6 Passed: Auto-close unlocks micro-remainder & admin moderation rejection refunds escrow.');
  }
} finally {
  srv.close();
}

const finalLedger = verifyLedgerIntegrity();
assert.equal(finalLedger.balanced, true, 'Double-entry ledger must stay strictly balanced (DEBIT === CREDIT)');
console.log('🎉 ALL CAMPAIGN STOP & ESCROW PROTECTION TESTS PASSED!');
await terminateOcrWorker();
process.exit(0);
