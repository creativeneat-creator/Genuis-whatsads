import assert from 'node:assert';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { runMigrations } from '../server/db/migrations.ts';
import { getDb } from '../server/db/client.ts';
import { computeWeightedViewsSettlement } from '../server/modules/finance/multiCountryPricing.service.ts';
import { createTrackingLink, recordTrackingEvent } from '../server/modules/tracking/tracking.service.ts';
import {
  getUserLegalDossierDetail,
  judgeLegalIncidentOrDossier,
  listLegalForensicOverview,
  recordForensicIncident,
} from '../server/modules/security/forensicDossier.service.ts';
import { workspaceRouter } from '../server/routes/workspace.routes.ts';
import { hashToken } from '../server/modules/identity/auth.service.ts';
import { ALL_TABLES_ORDER } from '../server/db/sync.service.ts';

console.log('🧪 Starting Multi-Country Weighted Pricing, Anti-VPN & Legal Forensics Tests...');

runMigrations();
const db = getDb();

// Ensure 89 enterprise tables parity
assert.strictEqual(ALL_TABLES_ORDER.length, 89, `Expected 89 tables, got ${ALL_TABLES_ORDER.length}`);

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
console.log('🎉 ALL FORENSICS & WEIGHTED PRICING TESTS PASSED!');
