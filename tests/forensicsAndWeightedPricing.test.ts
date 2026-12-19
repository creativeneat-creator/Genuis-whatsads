import './testEnvSetup.ts';
import assert from 'node:assert';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { runMigrations } from '../server/db/migrations.ts';
import { getDb } from '../server/db/client.ts';
import {
  computeWeightedViewsSettlement,
  resolvePublisherRealityProfile,
} from '../server/modules/finance/multiCountryPricing.service.ts';
import {
  registerCalibrationVisit,
  renderCalibrationPageHtml,
} from '../server/modules/targeting/audienceLearning.service.ts';
import { buildStatusTestCopy } from '../src/lib/culturalLocalization.ts';
import { createTrackingLink, recordTrackingEvent } from '../server/modules/tracking/tracking.service.ts';
import {
  getUserLegalDossierDetail,
  judgeLegalIncidentOrDossier,
  listLegalForensicOverview,
  recordForensicIncident,
} from '../server/modules/security/forensicDossier.service.ts';
import { workspaceRouter } from '../server/routes/workspace.routes.ts';
import { worthRouter } from '../server/routes/worth.routes.ts';
import { hashToken } from '../server/modules/identity/auth.service.ts';
import { ensureSessionsForReservation, issueWorthChallenge } from '../server/modules/worth/crypto.service.ts';
import { parseClockAndStatusAgeFromOcrText, terminateOcrWorker } from '../server/modules/worth/ocrEngine.service.ts';
import { analyzeProofMedia, evaluateTemporalFreshnessAndClock } from '../server/modules/worth/vision.service.ts';
import { buildPngChunk, encodePngRgb } from '../server/modules/worth/pngForensics.ts';
import { submitAndEvaluateWorthProof } from '../server/modules/worth/evidenceEngine.service.ts';
import { ALL_TABLES_ORDER } from '../server/db/sync.service.ts';
import { ensureUserWallet } from '../server/modules/identity/auth.service.ts';
import {
  CANONICAL_TEST_ACCOUNT_IDS,
  purgeAutomatedTestArtifacts,
  seedTemporaryTestAccounts,
} from '../server/modules/identity/testAccounts.seed.ts';
import { verifyLedgerIntegrity } from '../server/modules/finance/ledger.service.ts';

console.log('🧪 Starting Multi-Country Weighted Pricing, Anti-VPN & Legal Forensics Tests...');

runMigrations();
const db = getDb();

// Ensure 127 enterprise tables parity
assert.strictEqual(ALL_TABLES_ORDER.length, 127, `Expected 127 tables, got ${ALL_TABLES_ORDER.length}`);

// Seed isolated test accounts + publisher profile + wallets
const suffix = Date.now();
const now = new Date().toISOString();
const pastHour = new Date(Date.now() - 3600 * 1000).toISOString();

const adminId = randomUUID();
const advId = randomUUID();
const pubUserId = randomUUID();
const pubId = randomUUID();
const campId = randomUUID();
const resId = randomUUID();

db.prepare(`
  INSERT INTO users (id, email, password_hash, role, full_name, country_code, email_verified, phone_verified, status, created_at, updated_at)
  VALUES (?, ?, 'hash', 'super_admin', 'Admin Legal Test', 'TG', 1, 1, 'active', ?, ?)
`).run(adminId, `admin-forensic-${suffix}@whatsads.test`, now, now);

db.prepare(`
  INSERT INTO users (id, email, password_hash, role, full_name, country_code, email_verified, phone_verified, status, created_at, updated_at)
  VALUES (?, ?, 'hash', 'advertiser', 'Annonceur MultiPays Test', 'TG', 1, 1, 'active', ?, ?)
`).run(advId, `adv-multipays-${suffix}@whatsads.test`, now, now);

db.prepare(`
  INSERT INTO users (id, email, password_hash, role, full_name, country_code, email_verified, phone_verified, status, created_at, updated_at)
  VALUES (?, ?, 'hash', 'publisher', 'Éditeur Mixte Lomé-Paris', 'TG', 1, 1, 'active', ?, ?)
`).run(pubUserId, `pub-mix-${suffix}@whatsads.test`, now, now);

db.prepare(`
  INSERT INTO wallets (id, owner_type, owner_id, currency, available_minor, pending_minor, reserved_minor, spent_minor, updated_at)
  VALUES (?, 'platform', 'whatsads_platform', 'XOF', 0, 0, 0, 500000, ?)
  ON CONFLICT(owner_type, owner_id, currency) DO UPDATE SET spent_minor = spent_minor + 500000
`).run(randomUUID(), now);

db.prepare(`
  INSERT INTO wallets (id, owner_type, owner_id, currency, available_minor, pending_minor, reserved_minor, updated_at)
  VALUES (?, 'advertiser', ?, 'XOF', 500000, 0, 200000, ?)
`).run(randomUUID(), advId, now);

db.prepare(`
  INSERT INTO wallets (id, owner_type, owner_id, currency, available_minor, pending_minor, reserved_minor, updated_at)
  VALUES (?, 'publisher', ?, 'XOF', 0, 0, 0, ?)
`).run(randomUUID(), pubUserId, now);

db.prepare(`
  INSERT INTO publisher_profiles (
    id, user_id, public_name, country_code, declared_audience_size, trust_score, verification_status,
    audience_country_weights_json, measured_geo_json, created_at, updated_at
  ) VALUES (?, ?, 'Koffi Diaspora Mix', 'TG', 1000, 88, 'verified', ?, ?, ?, ?)
`).run(
  pubId,
  pubUserId,
  JSON.stringify({ TG: 55, FR: 35, DE: 10 }),
  JSON.stringify({ TG: { pct: 55, count: 550 }, FR: { pct: 35, count: 350 }, DE: { pct: 10, count: 100 } }),
  now,
  now
);

// 1. Test Multi-Country Weighted CPV Settlement ("Mix d'Audience Pondéré" + 0 F out-of-target organic bonus)
const weighted = computeWeightedViewsSettlement({
  totalVerifiedViews: 100,
  billingModel: 'CPV',
  targetCountries: ['TG', 'FR'],
  unitRateByCountry: { TG: 15, FR: 100 },
  publisherCountryWeights: { TG: 55, FR: 35, DE: 10 },
  fallbackUnitPriceMinor: 15,
});

assert.strictEqual(weighted.billableTargetedViews, 90, 'TG (55) + FR (35) = 90 billable views');
assert.strictEqual(weighted.outOfTargetOrganicViews, 10, 'DE (10) = 10 out-of-target free organic bonus views');
assert.strictEqual(weighted.grossSettlementMinor, 55 * 15 + 35 * 100, '55*15 + 35*100 = 4325 FCFA');
const deSlice = weighted.countryBreakdown.find((c) => c.countryCode === 'DE');
assert.ok(deSlice && deSlice.isTargeted === false && deSlice.grossMinor === 0, 'DE must bill 0 FCFA');
console.log('✅ Test 1 Passed: Multi-Country Weighted Settlement bills TG (15 F) + FR (100 F) & DE = 0 F bonus.');

// 2. Test Multi-Country Tracking Clicks & Out-of-Target Clicks
db.prepare(`
  INSERT INTO campaigns (
    id, advertiser_user_id, title, mode, objective, billing_model, channel_type, currency,
    budget_total_minor, budget_spent_minor, unit_price_minor, commission_bps,
    country_code, targeting_json, targeting_summary, creative_json, country_rates_json,
    status, moderation_status, created_at, updated_at
  ) VALUES (?, ?, 'Campagne CPC TG+FR', 'express', 'traffic', 'CPC', 'whatsapp_status', 'XOF', 100000, 0, 20, 1500, 'TG', ?, 'TG + FR', ?, ?, 'active', 'approved', ?, ?)
`).run(
  campId,
  advId,
  JSON.stringify({ conditions: [{ field: 'country', operator: 'IN', value: ['TG', 'FR'] }] }),
  JSON.stringify({ targetCountries: ['TG', 'FR'] }),
  JSON.stringify({ TG: 20, FR: 100 }),
  pastHour,
  now
);

db.prepare(`
  INSERT INTO reservations (id, campaign_id, publisher_id, channel_type, allocated_budget_minor, status, created_at, updated_at)
  VALUES (?, ?, ?, 'whatsapp_status', 100000, 'accepted', ?, ?)
`).run(resId, campId, pubId, pastHour, pastHour);

const link = await createTrackingLink({
  campaignId: campId,
  reservationId: resId,
  publisherId: pubId,
  destinationUrl: 'https://example.org/offer',
  appBaseUrl: 'http://localhost:3000',
});

// Valid French click (timezone Europe/Paris + normal RTT) -> billed FR rate (100 F)
const frClick = recordTrackingEvent({
  trackingCode: link.code,
  eventType: 'click',
  ip: '82.64.10.22',
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
  headers: {
    'cf-ipcountry': 'FR',
    'x-wa-tz': 'Europe/Paris',
    'x-wa-lang': 'fr-FR',
    'x-wa-rtt': '42',
  },
});
assert.strictEqual(frClick.status, 'validated', 'Legitimate FR visitor click must validate');
assert.strictEqual(frClick.grossSpendMinor, 100, 'FR visitor click must bill FR rate (100 F)');
assert.strictEqual(frClick.outOfTargetFreeBonus, false);

// Valid German click (targeted only TG+FR) -> validated but 0 F surcharge ("bonus organique gratuit")
const deClick = recordTrackingEvent({
  trackingCode: link.code,
  eventType: 'click',
  ip: '91.18.42.10',
  userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36',
  headers: {
    'cf-ipcountry': 'DE',
    'x-wa-tz': 'Europe/Berlin',
    'x-wa-lang': 'de-DE',
    'x-wa-rtt': '48',
  },
});
assert.strictEqual(deClick.status, 'validated', 'Legitimate DE visitor click must validate as free organic bonus');
assert.strictEqual(deClick.grossSpendMinor, 0, 'Out-of-target DE click must cost advertiser 0 F');
assert.strictEqual(deClick.outOfTargetFreeBonus, true);
console.log('✅ Test 2 Passed: Multi-Country CPC bills FR at 100 F and sets non-targeted DE click to 0 F bonus.');

// 3. Test Silent Anti-VPN Shield (Timezone mismatch + High Latency + WebRTC leak) -> 0 F & SHA-256 Forensic Incident
const vpnClick = recordTrackingEvent({
  trackingCode: link.code,
  eventType: 'click',
  ip: '185.220.101.45',
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124.0.0.0 Safari/537.36',
  headers: {
    'cf-ipcountry': 'FR',
    'x-wa-tz': 'Africa/Lome',
    'x-wa-rtt': '340',
    'x-wa-webrtc-leak': '1',
    'x-asn': 'AS24940 Hetzner Online GmbH VPN',
  },
  metadata: {
    browserTimezone: 'Africa/Lome',
    latencyMs: 340,
    webrtcLeak: true,
    subscriberRef: '+22890112233',
  },
});
assert.strictEqual(vpnClick.status, 'rejected', 'VPN/Latency/Timezone spoof click must be silently rejected');
assert.strictEqual(vpnClick.grossSpendMinor, 0, 'Spoofed VPN click must cost 0 F');

// Also record a direct subscriber forensic event so both publisher & subscriber evidence appear
const directIncId = recordForensicIncident({
  userId: pubUserId,
  actorType: 'subscriber',
  subscriberRef: '+22890112233',
  campaignId: campId,
  channelType: 'whatsapp_status',
  sourceModule: 'tracking_shield',
  incidentCategory: 'vpn_spoofing',
  methodCode: 'WEBRTC_IP_LEAK',
  severity: 'critical',
  actionTaken: 'blocked_silent',
  cause: 'Fuite WebRTC + décalage fuseau Africa/Lome sous IP FR',
  reason: 'Tentative de captation du tarif France via tunnel VPN.',
  financialImpactMinor: 100,
  currency: 'XOF',
  ipAddress: '185.220.101.45',
  countryClaimed: 'FR',
  countryDetected: 'TG',
  browserTimezone: 'Africa/Lome',
  latencyMs: 340,
  webrtcLeak: true,
});
assert.ok(directIncId, 'Forensic incident ID must be generated');
console.log('✅ Test 3 Passed: Anti-VPN silently rejects spoofed click at 0 F & seals forensic proof.');

// 4. Test Legal Forensics Overview, Compiled User Dossier, Judgment & RBAC HTTP enforcement
const overview = listLegalForensicOverview({ q: 'Africa/Lome' });
assert.ok(overview.incidents.length >= 2, 'Forensic incidents timeline must contain the recorded VPN incidents');
const userDossierRow = overview.dossiers.find((d) => d.userId === pubUserId);
assert.ok(userDossierRow, 'Compiled user dossier must aggregate publisher & subscriber incidents');
assert.ok(userDossierRow.subscriberIncidentsCount >= 1, 'Must track subscriber-originated acts inside publisher dossier');

const detail = getUserLegalDossierDetail(pubUserId);
assert.ok(detail.dossier.dossierSha256.length === 64, 'Dossier SHA-256 digest must be 64 hex chars');
assert.ok(detail.chronologicalTimeline.length >= 2, 'Timeline must include all chronological incidents');

const verdict = judgeLegalIncidentOrDossier({
  actorUserId: adminId,
  actorEmail: 'admin-legal@whatsads.test',
  userId: pubUserId,
  legalStatus: 'confirmed_offense',
  legalRiskLevel: 'critical',
  accountAction: 'suspend',
  legalNote: 'Récidive VPN + fuite WebRTC confirmée sur dossier.',
});
assert.strictEqual(verdict.updated, true);

const suspendedUser = db.prepare('SELECT status FROM users WHERE id = ?').get(pubUserId) as { status: string };
assert.strictEqual(suspendedUser.status, 'suspended', 'Legal verdict with suspend must suspend account');

const auditRow = db
  .prepare("SELECT action, target_id FROM audit_logs WHERE action = 'LEGAL_FORENSIC_JUDGMENT' AND target_id = ?")
  .get(pubUserId) as { action: string; target_id: string } | undefined;
assert.ok(auditRow, 'Audit log LEGAL_FORENSIC_JUDGMENT must be persisted');

// Express HTTP RBAC check for /api/v1/admin/legal-forensics
const app = express();
app.use(express.json());
app.use('/api/v1', workspaceRouter);

const adminToken = `adm_tok_${randomUUID()}`;
const advToken = `adv_tok_${randomUUID()}`;
const exp = new Date(Date.now() + 3600 * 1000).toISOString();
db.prepare(
  'INSERT INTO sessions (id, user_id, token_hash, device_label, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)'
).run(randomUUID(), adminId, hashToken(adminToken), 'test-suite-admin', exp, now);
db.prepare(
  'INSERT INTO sessions (id, user_id, token_hash, device_label, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)'
).run(randomUUID(), advId, hashToken(advToken), 'test-suite-adv', exp, now);

const server = await new Promise<import('node:http').Server>((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
try {
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

  const resAdv = await fetch(`${baseUrl}/admin/legal-forensics`, {
    headers: { Authorization: `Bearer ${advToken}` },
  });
  assert.strictEqual(resAdv.status, 403, 'Non-admin role must receive 403 on legal forensics endpoint');

  const resAdmin = await fetch(`${baseUrl}/admin/legal-forensics`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.strictEqual(resAdmin.status, 200, 'Admin role must receive 200 on legal forensics endpoint');
  const body = (await resAdmin.json()) as { kpis: { totalIncidents: number }; dossiers: Array<{ userId: string }> };
  assert.ok(body.kpis.totalIncidents >= 2);
  assert.ok(body.dossiers.some((d) => d.userId === pubUserId));
} finally {
  server.close();
}

console.log('✅ Test 4 Passed: Legal Forensics Overview, Judgment + Account Suspension & HTTP 403/200 RBAC verified.');

// 5. Test "Loi de Réalité" + In-Campaign "Sonde GPS"
const pubRealUserId = randomUUID();
const pubRealId = randomUUID();
const realToken = `cal_real_${suffix}`;
db.prepare(`
  INSERT INTO users (id, email, password_hash, role, full_name, country_code, email_verified, phone_verified, status, created_at, updated_at)
  VALUES (?, ?, 'hash', 'publisher', 'Éditeur Réalité Test', 'TG', 1, 1, 'active', ?, ?)
`).run(pubRealUserId, `pub-real-${suffix}@whatsads.test`, now, now);

db.prepare(`
  INSERT INTO publisher_profiles (
    id, user_id, public_name, country_code, declared_audience_size, trust_score, verification_status,
    audience_country_weights_json, measured_geo_json, calibration_token, calibration_clicks, created_at, updated_at
  ) VALUES (?, ?, 'Réalité TG-FR', 'TG', 500, 75, 'verified', ?, '{}', ?, 0, ?, ?)
`).run(pubRealId, pubRealUserId, JSON.stringify({ TG: 40, FR: 60 }), realToken, now, now);

const unverifiedProfile = resolvePublisherRealityProfile(pubRealId);
assert.strictEqual(unverifiedProfile.realityMode, 'unverified_vcf_capped', 'Unverified .vcf profile must enter unverified_vcf_capped');
assert.ok(
  (unverifiedProfile.effectiveWeights.FR || 0) <= 25,
  `Unverified diaspora FR must be capped <= 25%, got ${unverifiedProfile.effectiveWeights.FR}`
);

// Inject 8 live Sonde GPS clicks (4 FR, 4 TG) on a CPV campaign
const cpvCampId = randomUUID();
const cpvResId = randomUUID();
db.prepare(`
  INSERT INTO campaigns (
    id, advertiser_user_id, title, mode, objective, billing_model, channel_type, currency,
    budget_total_minor, budget_spent_minor, unit_price_minor, commission_bps,
    country_code, targeting_json, targeting_summary, creative_json, country_rates_json,
    status, moderation_status, created_at, updated_at
  ) VALUES (?, ?, 'Campagne CPV Sonde GPS', 'express', 'awareness', 'CPV', 'whatsapp_status', 'XOF', 100000, 0, 15, 1500, 'TG', ?, 'TG + FR', ?, ?, 'active', 'approved', ?, ?)
`).run(
  cpvCampId,
  advId,
  JSON.stringify({ conditions: [{ field: 'country', operator: 'IN', value: ['TG', 'FR'] }] }),
  JSON.stringify({ targetCountries: ['TG', 'FR'] }),
  JSON.stringify({ TG: 15, FR: 100 }),
  pastHour,
  now
);
db.prepare(`
  INSERT INTO reservations (id, campaign_id, publisher_id, channel_type, allocated_budget_minor, status, created_at, updated_at)
  VALUES (?, ?, ?, 'whatsapp_status', 100000, 'accepted', ?, ?)
`).run(cpvResId, cpvCampId, pubRealId, pastHour, pastHour);
const cpvLink = await createTrackingLink({
  campaignId: cpvCampId,
  reservationId: cpvResId,
  publisherId: pubRealId,
  destinationUrl: 'https://example.org',
  appBaseUrl: 'http://localhost:3000',
});
const cpvLinkId = cpvLink.id;

for (let i = 0; i < 4; i += 1) {
  db.prepare(`
    INSERT INTO tracking_events (id, idempotency_key, tracking_link_id, campaign_id, publisher_id, event_type, status, is_bot_flagged, country_code, created_at)
    VALUES (?, ?, ?, ?, ?, 'click', 'validated', 0, 'FR', ?)
  `).run(randomUUID(), `sonde_fr_${suffix}_${i}`, cpvLinkId, cpvCampId, pubRealId, now);
  db.prepare(`
    INSERT INTO tracking_events (id, idempotency_key, tracking_link_id, campaign_id, publisher_id, event_type, status, is_bot_flagged, country_code, created_at)
    VALUES (?, ?, ?, ?, ?, 'click', 'validated', 0, 'TG', ?)
  `).run(randomUUID(), `sonde_tg_${suffix}_${i}`, cpvLinkId, cpvCampId, pubRealId, now);
}

const verifiedReality = resolvePublisherRealityProfile(pubRealId, { campaignId: cpvCampId });
assert.strictEqual(verifiedReality.realityMode, 'telemetry_authoritative', 'Live Sonde GPS clicks unlock authoritative reality');
assert.strictEqual(verifiedReality.effectiveWeights.FR, 50, '4 FR + 4 TG Sonde clicks -> 50% FR');
assert.strictEqual(verifiedReality.effectiveWeights.TG, 50, '4 FR + 4 TG Sonde clicks -> 50% TG');
console.log('✅ Test 5 Passed: Loi de Réalité caps unverified .vcf diaspora and unlocks via live Sonde GPS clicks.');

// 6. Test Calibration Silent Anti-VPN & Cross-Publisher Visitor IP Anti-Collusion
registerCalibrationVisit({
  token: realToken,
  ip: '185.220.101.99',
  userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/124.0',
  detectedCountry: 'FR',
  headers: {
    'cf-ipcountry': 'FR',
    'x-wa-tz': 'Africa/Lome',
    'x-wa-rtt': '320',
  },
});
const afterVpnCal = db
  .prepare('SELECT calibration_clicks FROM publisher_profiles WHERE id = ?')
  .get(pubRealId) as { calibration_clicks: number };
assert.strictEqual(afterVpnCal.calibration_clicks, 0, 'VPN hit on /c/:token must NOT increment calibration_clicks');

const sharedVisitorIp = `193.252.12.${Math.floor((suffix % 200) + 10)}`;
const ringPubIds: string[] = [];
for (let idx = 0; idx < 3; idx += 1) {
  const uId = randomUUID();
  const pId = randomUUID();
  const tok = `cal_ring_${idx}_${suffix}`;
  db.prepare(`
    INSERT INTO users (id, email, password_hash, role, full_name, country_code, email_verified, phone_verified, status, created_at, updated_at)
    VALUES (?, ?, 'hash', 'publisher', ?, 'TG', 1, 1, 'active', ?, ?)
  `).run(uId, `ring-${idx}-${suffix}@whatsads.test`, `Ring Pub ${idx}`, now, now);
  db.prepare(`
    INSERT INTO publisher_profiles (
      id, user_id, public_name, country_code, declared_audience_size, trust_score, verification_status,
      calibration_token, calibration_clicks, created_at, updated_at
    ) VALUES (?, ?, ?, 'TG', 400, 70, 'verified', ?, 0, ?, ?)
  `).run(pId, uId, `Ring Pub ${idx}`, tok, now, now);

  registerCalibrationVisit({
    token: tok,
    ip: sharedVisitorIp,
    userAgent: `Mozilla/5.0 Mobile Device-${idx}`,
    detectedCountry: 'FR',
    headers: {
      'cf-ipcountry': 'FR',
      'x-wa-tz': 'Europe/Paris',
      'x-wa-rtt': '38',
    },
  });
  ringPubIds.push(pId);
}

const thirdRingPub = db
  .prepare('SELECT calibration_clicks FROM publisher_profiles WHERE id = ?')
  .get(ringPubIds[2]) as { calibration_clicks: number };
assert.strictEqual(
  thirdRingPub.calibration_clicks,
  0,
  'Cross-publisher foreign IP calibrating >= 3 publishers must be silently blocked'
);
const collusionInc = db
  .prepare("SELECT method_code FROM legal_forensic_incidents WHERE method_code = 'CALIBRATION_CROSS_PUBLISHER_IP_COLLUSION' LIMIT 1")
  .get() as { method_code: string } | undefined;
assert.ok(collusionInc, 'CALIBRATION_CROSS_PUBLISHER_IP_COLLUSION must be recorded in legal_forensic_incidents');
console.log('✅ Test 6 Passed: Calibration Silent Anti-VPN & Cross-Publisher IP Anti-Collusion verified.');

// 7. Test Temporal Session Window Lock (T+0h allowed immediately, T+18h blocked until scheduled_after)
const pubPersUserId = randomUUID();
const pubPersId = randomUUID();
const persCampId = randomUUID();
const persResId = randomUUID();
const twelveHoursAgoIso = new Date(Date.now() - 12 * 3600 * 1000).toISOString();

const persPhoneDigits = `22890${String(suffix).slice(-6)}`;
db.prepare(`
  INSERT INTO users (id, email, password_hash, role, full_name, phone, country_code, email_verified, phone_verified, status, created_at, updated_at)
  VALUES (?, ?, 'hash', 'publisher', 'Éditeur Persistance 24h', ?, 'TG', 1, 1, 'active', ?, ?)
`).run(pubPersUserId, `pub-pers-${suffix}@whatsads.test`, `+${persPhoneDigits}`, now, now);

db.prepare(`
  INSERT INTO wallets (id, owner_type, owner_id, currency, available_minor, pending_minor, reserved_minor, updated_at)
  VALUES (?, 'publisher', ?, 'XOF', 0, 0, 0, ?)
`).run(randomUUID(), pubPersUserId, now);

db.prepare(`
  INSERT INTO publisher_profiles (
    id, user_id, public_name, country_code, declared_audience_size, trust_score, verification_status, created_at, updated_at
  ) VALUES (?, ?, 'Éditeur Persistance 24h', 'TG', 800, 82, 'verified', ?, ?)
`).run(pubPersId, pubPersUserId, now, now);

db.prepare(`
  INSERT INTO campaigns (
    id, advertiser_user_id, title, mode, objective, billing_model, channel_type, currency,
    budget_total_minor, budget_spent_minor, unit_price_minor, commission_bps,
    country_code, targeting_json, targeting_summary, creative_json,
    status, moderation_status, created_at, updated_at
  ) VALUES (?, ?, 'Campagne Persistance CPV', 'express', 'awareness', 'CPV', 'whatsapp_status', 'XOF', 100000, 0, 15, 1500, 'TG', '{}', 'TG', '{}', 'active', 'approved', ?, ?)
`).run(persCampId, advId, twelveHoursAgoIso, now);

db.prepare(`
  INSERT INTO reservations (id, campaign_id, publisher_id, channel_type, allocated_budget_minor, status, created_at, updated_at)
  VALUES (?, ?, ?, 'whatsapp_status', 100000, 'accepted', ?, ?)
`).run(persResId, persCampId, pubPersId, twelveHoursAgoIso, twelveHoursAgoIso);

const createdSessions = ensureSessionsForReservation({
  reservationId: persResId,
  campaignId: persCampId,
  publisherId: pubPersId,
  schedulePreset: 'standard_6h_18h_24h',
});
assert.strictEqual(createdSessions.length, 3, 'Must create 3 adaptive temporal sessions');
const initialSess = createdSessions[0] as { id: string; sequence_index: number };
const finalSess = createdSessions[2] as { id: string; sequence_index: number };

const initialChallenge = issueWorthChallenge({ sessionId: initialSess.id, publisherId: pubPersId });
assert.ok(initialChallenge.challengeCode.startsWith('WADS-'), 'Initial T+0h session must unlock immediately');

assert.throws(
  () => issueWorthChallenge({ sessionId: finalSess.id, publisherId: pubPersId }),
  /verrouillé/i,
  'Premature challenge request on future Pointage Final session must be rejected'
);

// Helper to create a clean photographic-gradient PNG (100x120 RGB, continuous tone so zero splice artifact)
const imgW = 100;
const imgH = 120;
const imgPix = new Uint8Array(imgW * imgH * 3);
for (let y = 0; y < imgH; y++) {
  for (let x = 0; x < imgW; x++) {
    const i = (y * imgW + x) * 3;
    imgPix[i] = Math.round(145 + 35 * Math.sin(x / 8) * Math.cos(y / 9));
    imgPix[i + 1] = Math.round(150 + 30 * Math.cos(x / 10));
    imgPix[i + 2] = Math.round(155 + 25 * Math.sin(y / 7));
  }
}
const cleanPngBuf = encodePngRgb(imgW, imgH, imgPix, 3);

await assert.rejects(
  () =>
    submitAndEvaluateWorthProof({
      publisherUserId: pubPersUserId,
      publisherId: pubPersId,
      campaignId: persCampId,
      reservationId: persResId,
      sessionId: finalSess.id,
      captureType: 'SCREENSHOT_PRIMARY',
      declaredViewsCount: 450,
      mediaBuffer: cleanPngBuf,
      fileName: 'premature_final.png',
      mimeType: 'image/png',
    }),
  /verrouillé/i,
  'Direct proof submission on locked future session must also be rejected'
);
console.log('✅ Test 7 Passed: T+0h session unlocked immediately while premature T+18h pointage is locked.');

// 8. Test Phone Top-Bar Clock OCR Parser & PNG tIME / File Freshness (non-penalizing if unreadable)
const parsedClock1 = parseClockAndStatusAgeFromOcrText('4G 85% 18:42 Mon statut Aujourd’hui');
assert.strictEqual(parsedClock1.clockText, '18:42');
assert.strictEqual(parsedClock1.clockMinutesOfDay, 18 * 60 + 42);
assert.strictEqual(parsedClock1.statusAgeLabel, "aujourd'hui");

const parsedClock2 = parseClockAndStatusAgeFromOcrText('Mon statut · Il y a 19 h · 09h15');
assert.strictEqual(parsedClock2.clockText, '09:15');
assert.strictEqual(parsedClock2.statusElapsedHoursEstimate, 19);

// Zero penalty when top-bar clock is unreadable
const unreadableCheck = evaluateTemporalFreshnessAndClock({
  clientFileLastModifiedMs: Date.now(),
  clientTimezoneOffsetMinutes: 0,
  challengeIssuedAt: new Date(Date.now() - 60_000).toISOString(),
  maxCaptureAgeMinutes: 20,
  enableTopClockOcrCheck: true,
  topClock: { clockText: null, clockMinutesOfDay: null, statusAgeLabel: null },
});
assert.strictEqual(unreadableCheck.flags.length, 0, 'Unreadable clock must incur 0 penalty');

// Mismatch flagged when readable clock differs by > 45 min from current local hour
const nowUtc = new Date();
const wrongClockMin = ((nowUtc.getUTCHours() + 6) % 24) * 60 + nowUtc.getUTCMinutes();
const mismatchCheck = evaluateTemporalFreshnessAndClock({
  clientFileLastModifiedMs: Date.now(),
  clientTimezoneOffsetMinutes: 0,
  challengeIssuedAt: new Date(Date.now() - 60_000).toISOString(),
  maxCaptureAgeMinutes: 20,
  enableTopClockOcrCheck: true,
  topClock: { clockText: '00:00', clockMinutesOfDay: wrongClockMin, statusAgeLabel: "aujourd'hui" },
});
assert.ok(mismatchCheck.flags.includes('CAPTURE_CLOCK_MISMATCH'), 'Strong clock skew must flag CAPTURE_CLOCK_MISMATCH');

// Build PNG with stale tIME chunk (2 hours before challenge) and verify analyzeProofMedia flags CAPTURE_OLDER_THAN_CHALLENGE
const staleTimeDate = new Date(Date.now() - 2 * 3600 * 1000);
const tImeData = Buffer.alloc(7);
tImeData.writeUInt16BE(staleTimeDate.getUTCFullYear(), 0);
tImeData[2] = staleTimeDate.getUTCMonth() + 1;
tImeData[3] = staleTimeDate.getUTCDate();
tImeData[4] = staleTimeDate.getUTCHours();
tImeData[5] = staleTimeDate.getUTCMinutes();
tImeData[6] = staleTimeDate.getUTCSeconds();
const tImeChunk = buildPngChunk('tIME', tImeData);
// Splice tIME right before IEND (last 12 bytes)
const stalePngWithTime = Buffer.concat([
  cleanPngBuf.subarray(0, cleanPngBuf.length - 12),
  tImeChunk,
  cleanPngBuf.subarray(cleanPngBuf.length - 12),
]);
const staleAnalysis = await analyzeProofMedia({
  buffer: stalePngWithTime,
  declaredFileName: 'stale_capture.png',
  declaredMimeType: 'image/png',
  declaredViewsCount: 250,
  challengeCode: initialChallenge.challengeCode,
  challengeIssuedAt: initialChallenge.challengeIssuedAt,
});
assert.ok(
  staleAnalysis.forensicsFlags.includes('CAPTURE_OLDER_THAN_CHALLENGE'),
  `Expected CAPTURE_OLDER_THAN_CHALLENGE in ${staleAnalysis.forensicsFlags.join(',')}`
);
console.log('✅ Test 8 Passed: Top-bar clock OCR parser, non-penalizing unreadable fallback, and PNG tIME freshness verified.');

// 9. Test Sonde GPS Temporal Persistence (SHORT_LIVED_CLICK_BURST -> Decision D) & Admin Sentinel Audit Action
const persLink = await createTrackingLink({
  campaignId: persCampId,
  reservationId: persResId,
  publisherId: pubPersId,
  destinationUrl: 'https://example.org/pers',
  appBaseUrl: 'http://localhost:3000',
});
// Insert 4 clicks clustered within 4 minutes 11 hours ago, followed by 11h silence
const elevenHoursAgoMs = Date.now() - 11 * 3600 * 1000;
for (let k = 0; k < 4; k++) {
  db.prepare(`
    INSERT INTO tracking_events (id, idempotency_key, tracking_link_id, campaign_id, publisher_id, event_type, status, is_bot_flagged, country_code, created_at)
    VALUES (?, ?, ?, ?, ?, 'click', 'validated', 0, 'TG', ?)
  `).run(
    randomUUID(),
    `burst_tg_${suffix}_${k}`,
    persLink.id,
    persCampId,
    pubPersId,
    new Date(elevenHoursAgoMs + k * 60_000).toISOString()
  );
}

const burstEval = await submitAndEvaluateWorthProof({
  publisherUserId: pubPersUserId,
  publisherId: pubPersId,
  campaignId: persCampId,
  reservationId: persResId,
  sessionId: initialSess.id,
  challengeCode: initialChallenge.challengeCode,
  captureType: 'SCREENSHOT_PRIMARY',
  declaredViewsCount: 450,
  mediaBuffer: cleanPngBuf,
  fileName: 'burst_proof.png',
  mimeType: 'image/png',
  clientFileLastModifiedMs: Date.now(),
  clientTimezoneOffsetMinutes: 0,
});
assert.strictEqual(burstEval.decisionCode, 'D', 'Short-lived Sonde click burst + 11h silence must route proof to Decision D');
assert.strictEqual(burstEval.caseOpened, true, 'Decision D must open a review case');

const burstSigRow = db
  .prepare("SELECT signal_code FROM worth_risk_signals WHERE proof_id = ? AND signal_code = 'SHORT_LIVED_CLICK_BURST'")
  .get(burstEval.proofId) as { signal_code: string } | undefined;
assert.ok(burstSigRow, 'SHORT_LIVED_CLICK_BURST risk signal must be recorded');

const openedCase = db
  .prepare('SELECT id FROM worth_cases WHERE proof_id = ? LIMIT 1')
  .get(burstEval.proofId) as { id: string } | undefined;
assert.ok(openedCase, 'Worth case must exist for sentinel audit');

// Test Sentinel Surprise Audit route on Express
const worthApp = express();
worthApp.use(express.json());
worthApp.use('/api/v1/worth', worthRouter);
const worthSrv = await new Promise<import('node:http').Server>((resolve) => {
  const s = worthApp.listen(0, '127.0.0.1', () => resolve(s));
});
try {
  const wAddr = worthSrv.address() as { port: number };
  const auditResp = await fetch(`http://127.0.0.1:${wAddr.port}/api/v1/worth/admin/cases/${openedCase.id}/actions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${adminToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ action: 'sentinel_surprise_audit' }),
  });
  assert.strictEqual(auditResp.status, 200, 'Admin Sentinel audit action must return 200');
  const auditJson = (await auditResp.json()) as {
    updated: boolean;
    publisherContact?: { phone: string; waUrl: string };
  };
  assert.strictEqual(auditJson.updated, true);
  assert.ok(auditJson.publisherContact?.waUrl?.startsWith(`https://wa.me/${persPhoneDigits}`), 'Sentinel action must provide wa.me URL');
} finally {
  worthSrv.close();
}

console.log('✅ Test 9 Passed: Sonde GPS click burst triggers Decision D and Admin Sentinel Audit exposes WhatsApp verification link.');

// 10. Test Cultural Localization for Status Test (Gabon, China, legacy name cleanup)
const gaCopy = buildStatusTestCopy({ countryCode: 'GA', publicName: 'Mon Audience', calibrationUrl: 'https://whatsads.com/c/ga1' });
assert.strictEqual(gaCopy.activeCity, 'Libreville', 'Gabon publisher must resolve flagship city Libreville');
assert.ok(gaCopy.displayCreatorName.includes('Kévin Ondo'), `Expected Gabonese persona name, got ${gaCopy.displayCreatorName}`);
assert.ok(gaCopy.shareText.includes('Libreville') && !/bons plans/i.test(gaCopy.shareText), 'Gabon shareText must be professional and culturally adapted');

const cnCopy = buildStatusTestCopy({ countryCode: 'CN', publicName: 'Amina Bons Plans Cotonou', calibrationUrl: 'https://whatsads.com/c/cn1' });
assert.strictEqual(cnCopy.activeCity, 'Shanghai', 'China publisher must resolve flagship city Shanghai');
assert.ok(cnCopy.displayCreatorName.includes('Wei Chen'), `Expected Chinese persona name, got ${cnCopy.displayCreatorName}`);
assert.ok(!/bons plans/i.test(cnCopy.displayCreatorName) && !/amina/i.test(cnCopy.displayCreatorName), 'Legacy name must be sanitized to local cultural persona');

const gaHtml = renderCalibrationPageHtml({
  token: 'cal_ga_demo',
  publicName: 'Amina Bons Plans Cotonou',
  city: null,
  publisherCountryCode: 'GA',
  defaultCountryCode: 'GA',
});
assert.ok(gaHtml.includes('Kévin Ondo') && gaHtml.includes('Libreville') && !/Bons Plans/i.test(gaHtml), 'Public calibration page must localize name/city without Bons Plans');
console.log('✅ Test 10 Passed: Dynamic cultural localization (Gabon, China, legacy cleanup) verified.');

// 11. Test African Mobile CGNAT Deduplication & Anti-Burst Protection
const cgnatAdvUserId = randomUUID();
const cgnatPubUserId = randomUUID();
const cgnatPubId = randomUUID();
const cgnatCampId = randomUUID();
const cgnatResId = randomUUID();

db.prepare(`
  INSERT INTO users (id, email, password_hash, role, full_name, country_code, email_verified, phone_verified, status, created_at, updated_at)
  VALUES (?, ?, 'hash', 'advertiser', 'Annonceur CGNAT BJ', 'BJ', 1, 1, 'active', ?, ?)
`).run(cgnatAdvUserId, `adv-cgnat-${suffix}@whatsads.test`, now, now);
ensureUserWallet('advertiser', cgnatAdvUserId, 'XOF');
db.prepare("UPDATE wallets SET available_minor = 50000, reserved_minor = 20000 WHERE owner_id = ?").run(cgnatAdvUserId);

db.prepare(`
  INSERT INTO users (id, email, password_hash, role, full_name, country_code, email_verified, phone_verified, status, created_at, updated_at)
  VALUES (?, ?, 'hash', 'publisher', 'Éditeur CGNAT MTN', 'BJ', 1, 1, 'active', ?, ?)
`).run(cgnatPubUserId, `pub-cgnat-${suffix}@whatsads.test`, now, now);
ensureUserWallet('publisher', cgnatPubUserId, 'XOF');
db.prepare(`
  INSERT INTO publisher_profiles (
    id, user_id, public_name, country_code, declared_audience_size, trust_score, verification_status, created_at, updated_at
  ) VALUES (?, ?, 'Éditeur CGNAT MTN', 'BJ', 1200, 88, 'verified', ?, ?)
`).run(cgnatPubId, cgnatPubUserId, now, now);

db.prepare(`
  INSERT INTO campaigns (
    id, advertiser_user_id, title, mode, objective, billing_model, channel_type, currency,
    budget_total_minor, budget_spent_minor, unit_price_minor, commission_bps,
    country_code, targeting_json, targeting_summary, creative_json,
    status, moderation_status, created_at, updated_at
  ) VALUES (?, ?, 'Campagne CPC CGNAT MTN', 'express', 'traffic', 'CPC', 'whatsapp_status', 'XOF', 20000, 0, 50, 1500, 'BJ', '{}', 'BJ', '{}', 'active', 'approved', ?, ?)
`).run(cgnatCampId, cgnatAdvUserId, now, now);

db.prepare(`
  INSERT INTO reservations (id, campaign_id, publisher_id, channel_type, allocated_budget_minor, status, created_at, updated_at)
  VALUES (?, ?, ?, 'whatsapp_status', 20000, 'accepted', ?, ?)
`).run(cgnatResId, cgnatCampId, cgnatPubId, now, now);

const cgnatLink = await createTrackingLink({
  campaignId: cgnatCampId,
  reservationId: cgnatResId,
  publisherId: cgnatPubId,
  destinationUrl: 'https://example.org/cgnat',
  appBaseUrl: 'http://localhost:3000',
});

const sharedMtnIp = '197.234.221.45';
const genericWaUa = 'Mozilla/5.0 (Linux; Android 13; TECNO CK6) AppleWebKit/537.36 WhatsApp/2.24.18';
const mtnHeaders = {
  'cf-ipcountry': 'BJ',
  'x-isp-org': 'MTN Benin',
};

const hitA1 = await recordTrackingEvent({
  trackingCode: cgnatLink.code,
  eventType: 'click',
  ip: sharedMtnIp,
  userAgent: genericWaUa,
  headers: mtnHeaders,
  countryCode: 'BJ',
  visitorToken: `vid_mtn_a_${suffix}`,
  deviceSig: 'sig_tecno_a',
});
assert.strictEqual(hitA1.status, 'validated');
assert.strictEqual(hitA1.deduplicated, false);

// Second real subscriber behind same MTN CGNAT IP + identical phone model UA
const hitB1 = await recordTrackingEvent({
  trackingCode: cgnatLink.code,
  eventType: 'click',
  ip: sharedMtnIp,
  userAgent: genericWaUa,
  headers: mtnHeaders,
  countryCode: 'BJ',
  visitorToken: `vid_mtn_b_${suffix}`,
  deviceSig: 'sig_tecno_b',
});
assert.strictEqual(hitB1.status, 'validated', 'Distinct CGNAT subscriber must validate');
assert.strictEqual(hitB1.deduplicated, false, 'Distinct CGNAT subscriber must NOT be wrongly deduplicated');

// 9 additional distinct subscribers behind the same MTN CGNAT IP should ALL validate (CGNAT ceiling is 60, not 8)
for (let i = 0; i < 9; i++) {
  const res = await recordTrackingEvent({
    trackingCode: cgnatLink.code,
    eventType: 'click',
    ip: sharedMtnIp,
    userAgent: genericWaUa,
    headers: mtnHeaders,
    countryCode: 'BJ',
    visitorToken: `vid_mtn_crowd_${i}_${suffix}`,
    deviceSig: `sig_tecno_crowd_${i}`,
  });
  assert.strictEqual(res.status, 'validated', `Distinct CGNAT subscriber #${i} must pass CGNAT ceiling`);
}

// Same single phone spoofing fresh cookies (same deviceSigHash without visitorToken) hitting > 8 times must trigger BURST_CLUSTER_FLOOD
let spamRejected = false;
for (let k = 0; k < 10; k++) {
  const spamRes = await recordTrackingEvent({
    trackingCode: cgnatLink.code,
    eventType: 'click',
    ip: sharedMtnIp,
    userAgent: genericWaUa,
    headers: mtnHeaders,
    countryCode: 'BJ',
    deviceSig: 'sig_spam_single_device',
    idempotencyKey: `spam_cookie_reset_${suffix}_${k}`,
  });
  if (spamRes.status === 'rejected') {
    spamRejected = true;
  }
}
assert.strictEqual(spamRejected, true, 'Single device exceeding 8 clicks/10min on CGNAT must still trigger burst block');
console.log('✅ Test 11 Passed: CGNAT mobile deduplication & per-device burst protection verified.');

// 12. Test Low-Severity Hash-Chained Forensic Proof Grouping
const hitA2 = await recordTrackingEvent({
  trackingCode: cgnatLink.code,
  eventType: 'click',
  ip: sharedMtnIp,
  userAgent: genericWaUa,
  headers: mtnHeaders,
  countryCode: 'BJ',
  visitorToken: `vid_mtn_a_${suffix}`,
  deviceSig: 'sig_tecno_a',
});
const hitA3 = await recordTrackingEvent({
  trackingCode: cgnatLink.code,
  eventType: 'click',
  ip: sharedMtnIp,
  userAgent: genericWaUa,
  headers: mtnHeaders,
  countryCode: 'BJ',
  visitorToken: `vid_mtn_a_${suffix}`,
  deviceSig: 'sig_tecno_a',
});
assert.strictEqual(hitA2.deduplicated, true);
assert.strictEqual(hitA3.deduplicated, true);

const groupedLowRows = db
  .prepare(
    `SELECT id, severity, method_code, group_key, occurrence_count, replay_trail_json, evidence_sha256
     FROM legal_forensic_incidents
     WHERE campaign_id = ? AND method_code = 'DUPLICATE_REPLAY_IGNORED'`
  )
  .all(cgnatCampId) as Array<{
  id: string;
  severity: string;
  method_code: string;
  group_key: string | null;
  occurrence_count: number;
  replay_trail_json: string;
  evidence_sha256: string;
}>;
assert.strictEqual(groupedLowRows.length, 1, 'Low-severity duplicate replays in same hour must compact into 1 grouped legal row');
assert.strictEqual(groupedLowRows[0].occurrence_count, 2, 'Grouped incident must count every replay occurrence');
const trailArr = JSON.parse(groupedLowRows[0].replay_trail_json || '[]') as Array<{ ts: string }>;
assert.strictEqual(trailArr.length, 2, 'Replay trail JSON must retain timestamps of all occurrences');
assert.strictEqual(groupedLowRows[0].evidence_sha256.length, 64, 'Chained SHA-256 digest must be stored');
console.log('✅ Test 12 Passed: Low-severity forensic proof grouping + hash-chaining verified.');

// 13. Test purgeAutomatedTestArtifacts preserves 4 canonical @whatsads.test demo accounts while cleaning test pollution
seedTemporaryTestAccounts();
const pollutedUserId = randomUUID();
const pollutedPubId = randomUUID();
db.prepare(`
  INSERT INTO users (id, email, password_hash, role, full_name, country_code, email_verified, phone_verified, status, created_at, updated_at)
  VALUES (?, ?, 'hash', 'publisher', 'Editeur pub_mix_polluted', 'BJ', 1, 1, 'active', ?, ?)
`).run(pollutedUserId, `polluted-${suffix}@whatsads.local`, now, now);
ensureUserWallet('publisher', pollutedUserId, 'XOF');
db.prepare(`
  INSERT INTO publisher_profiles (
    id, user_id, public_name, country_code, declared_audience_size, trust_score, verification_status, created_at, updated_at
  ) VALUES (?, ?, 'Editeur pub_mix_polluted', 'BJ', 900, 85, 'verified', ?, ?)
`).run(pollutedPubId, pollutedUserId, now, now);

const purgeRes = purgeAutomatedTestArtifacts();
assert.ok(purgeRes.deletedUsers >= 1, 'Purge must remove polluted test accounts');
assert.ok(purgeRes.deletedPublishers >= 1, 'Purge must remove polluted Editeur pub_mix_* profiles');

const stillPolluted = db.prepare('SELECT id FROM users WHERE id = ?').get(pollutedUserId);
assert.strictEqual(stillPolluted, undefined, 'Polluted user must no longer exist');

for (const canonicalId of CANONICAL_TEST_ACCOUNT_IDS) {
  const kept = db.prepare('SELECT id FROM users WHERE id = ?').get(canonicalId);
  assert.ok(kept, `Canonical demo account ${canonicalId} must be preserved`);
}
const ledgerCheck = verifyLedgerIntegrity();
assert.strictEqual(ledgerCheck.balanced, true, 'Double-entry ledger must stay balanced after automated test artifact purge');
console.log('✅ Test 13 Passed: Automated test artifact purge cleans pollution while preserving the 4 demo accounts and ledger balance.');

console.log('🎉 ALL FORENSICS & WEIGHTED PRICING TESTS PASSED!');
await terminateOcrWorker();
process.exit(0);
