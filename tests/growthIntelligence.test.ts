import './testEnvSetup.ts';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import http from 'node:http';
import express from 'express';
import { getDb } from '../server/db/client.ts';
import { runMigrations } from '../server/db/migrations.ts';
import { seedReferenceData } from '../server/db/seed.ts';
import {
  analyzeLandingPagePreLaunch,
  buildAiIntelligenceDiagnostics,
  classifyTrafficChannel,
  evaluatePrudentVisitRisk,
  getAdvertiserComparisonMatrix,
  getGrowthHubOverview,
  getTrafficIntelligenceSummary,
  getUnifiedRevenueIntelligence,
  recordGrowthHubTaskAction,
  reportSuspiciousTrafficIncident,
} from '../server/modules/growth-intelligence/growthIntelligence.service.ts';
import { registerOrUpdateCanonicalAsset } from '../server/modules/asset-registry/assetRegistry.service.ts';
import { registerPublisherWebsite } from '../server/modules/web-ads/webAds.service.ts';
import { webBridgeIntelRouter } from '../server/routes/webIntelligence.routes.ts';

function signEmptyGet(secret: string, requestPath: string): { timestamp: string; signature: string } {
  const timestamp = String(Date.now());
  const canonical = `${timestamp}:GET:${requestPath}`;
  return {
    timestamp,
    signature: `sha256=${createHmac('sha256', secret).update(canonical, 'utf8').digest('hex')}`,
  };
}

async function runTests() {
  const testSecret = 'unit-test-growth-intel-secret-7777';
  process.env.GENIIS_WEBHOOK_SECRET = testSecret;
  process.env.OAUTH_BRIDGE_JWT_SECRET = 'unit-test-growth-jwt-secret-6666';

  runMigrations();
  seedReferenceData();
  const db = getDb();
  const now = new Date().toISOString();

  // 1. Traffic channel taxonomy (all 9 canonical channels)
  assert.equal(classifyTrafficChannel({ referrerHost: 'google.com' }).channel, 'organic');
  assert.equal(classifyTrafficChannel({ referrerHost: 'chatgpt.com' }).channel, 'ai_engine');
  assert.equal(classifyTrafficChannel({ referrerHost: 'perplexity.ai' }).channel, 'ai_engine');
  assert.equal(classifyTrafficChannel({ pageUrl: 'https://site.com/?utm_source=claude' }).channel, 'ai_engine');
  assert.equal(classifyTrafficChannel({ hasPaidCampaignId: true }).channel, 'paid');
  assert.equal(classifyTrafficChannel({ pageUrl: 'https://site.com/?utm_source=whatsads' }).channel, 'paid');
  assert.equal(classifyTrafficChannel({ pageUrl: 'https://site.com/?utm_source=newsletter&utm_medium=email' }).channel, 'external_campaign');
  assert.equal(classifyTrafficChannel({ referrerHost: 'tiktok.com' }).channel, 'social');
  assert.equal(classifyTrafficChannel({ referrerHost: 'blog-partenaire.bj' }).channel, 'referral');
  assert.equal(classifyTrafficChannel({ sourceModule: 'sdk_app' }).channel, 'app');
  assert.equal(classifyTrafficChannel({}).channel, 'direct');
  assert.equal(classifyTrafficChannel({ qualityStatus: 'blocked' }).channel, 'suspicious');
  assert.equal(classifyTrafficChannel({ isBotFlagged: 1 }).channel, 'suspicious');

  // 2. Prudent explainable risk rule: fast bounce ALONE must stay normal
  const fastBounce = evaluatePrudentVisitRisk({ dwellMs: 2200 });
  assert.equal(fastBounce.riskLevel, 'normal', 'A fast bounce alone must NEVER be flagged as fraud/bot');
  assert.equal(fastBounce.isFastBounceOnly, true);

  const singleSignal = evaluatePrudentVisitRisk({ dwellMs: 2000, vpnRiskScore: 80 });
  assert.equal(singleSignal.riskLevel, 'watch', 'A single signal must only watch, never auto-block');

  const multiSignal = evaluatePrudentVisitRisk({
    knownBotUa: true,
    vpnRiskScore: 85,
    referrerMismatch: true,
    repeatClicksInMinute: 10,
  });
  assert.equal(multiSignal.riskLevel, 'high_risk');
  assert.ok(multiSignal.signalCount >= 3);

  // 3. SSRF protection on pre-launch Landing Page Intelligence
  await assert.rejects(() => analyzeLandingPagePreLaunch({ url: 'http://127.0.0.1:3000/admin' }));
  await assert.rejects(() => analyzeLandingPagePreLaunch({ url: 'http://169.254.169.254/latest/meta-data/' }));
  await assert.rejects(() => analyzeLandingPagePreLaunch({ url: 'javascript:alert(1)' }));

  // 4. Seed realistic test user, website, events, and canonical asset
  const userId = randomUUID();
  db.prepare(`
    INSERT INTO users (id, email, password_hash, role, full_name, country_code, email_verified, created_at, updated_at)
    VALUES (?, ?, 'hash', 'publisher', 'Éditeur Growth Test', 'BJ', 1, ?, ?)
  `).run(userId, `growth-${userId.slice(0, 6)}@whatsads.test`, now, now);

  const site = registerPublisherWebsite({
    publisherUserId: userId,
    domain: 'growth-portal-bj.com',
    siteName: 'Growth Portal BJ',
    category: 'Business',
    countryCode: 'BJ',
  });
  const placementId = randomUUID();
  db.prepare(`
    INSERT INTO web_placements (
      id, website_id, publisher_user_id, placement_key, name, format, width, height,
      is_responsive, allowed_devices, deal_type, floor_cpm_minor, currency, active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'Bannière Top', 'banner', 728, 90, 1, 'all', 'open', 400, 'XOF', 1, ?, ?)
  `).run(placementId, site.id, userId, `pk_${placementId.slice(0, 8)}`, now, now);

  const insertEvent = db.prepare(`
    INSERT INTO web_ad_events (
      id, request_id, web_campaign_id, placement_id, website_id, event_type,
      is_billable, is_preview, quality_status, quality_reason, country_code, device_type,
      cost_minor, publisher_earning_minor, platform_fee_minor, referrer_host, created_at
    ) VALUES (?, ?, NULL, ?, ?, ?, ?, 0, ?, ?, 'BJ', 'mobile', ?, ?, ?, ?, ?)
  `);
  insertEvent.run(randomUUID(), randomUUID(), placementId, site.id, 'web_ad_impression', 1, 'green', null, 500, 375, 125, 'chatgpt.com', now);
  insertEvent.run(randomUUID(), randomUUID(), placementId, site.id, 'web_ad_click', 1, 'yellow', 'observation', 200, 150, 50, 'google.com', now);
  insertEvent.run(randomUUID(), randomUUID(), placementId, site.id, 'web_ad_click', 0, 'blocked', 'bot_ua', 100, 75, 25, 'spam-bot.invalid', now);

  registerOrUpdateCanonicalAsset({
    canonicalSiteId: `wa_gh_test_${userId.slice(0, 6)}`,
    assetKind: 'website',
    ownerUserId: userId,
    label: 'Growth Portal BJ',
    url: 'https://growth-portal-bj.com',
    countryCode: 'BJ',
    verificationStatus: 'verified',
  });

  // 5. Traffic Intelligence summary + suspicious report
  const traffic = getTrafficIntelligenceSummary({ userId, isAdmin: false, role: 'publisher', days: 30 });
  assert.equal(traffic.aiEngineVisits, 1, 'Must detect ChatGPT referral as AI engine visit');
  assert.equal(traffic.qualityBreakdown.green, 1);
  assert.equal(traffic.qualityBreakdown.yellow, 1);
  assert.equal(traffic.qualityBreakdown.blocked, 1);

  const report = reportSuspiciousTrafficIncident({
    userId,
    userEmail: 'editeur@whatsads.test',
    userName: 'Éditeur Growth Test',
    userRole: 'publisher',
    websiteId: site.id,
    description: 'Pic inhabituel de clics répétitifs observé entre 2h et 3h.',
  });
  assert.ok(report.incidentId, 'User suspicious traffic report must persist into forensic incidents');

  // 6. Unified 4-State Revenue Intelligence
  const rev = getUnifiedRevenueIntelligence({ userId, isAdmin: false, role: 'publisher', days: 30 });
  assert.equal(rev.states.confirmedMinor, 375);
  assert.equal(rev.states.pendingMinor, 150);
  assert.equal(rev.states.invalidatedMinor, 75);

  // 7. Advertiser matrix & 8-question AI diagnostics
  const matrix = getAdvertiserComparisonMatrix({ userId, isAdmin: true, days: 30 });
  assert.ok(matrix.publishers.length >= 1);
  assert.ok(matrix.placements.length >= 1);

  const diag = buildAiIntelligenceDiagnostics({ userId, isAdmin: false, role: 'publisher', days: 30 });
  assert.equal(diag.answers.length, 8, 'Must return all 8 structured AI diagnostic answers');

  // 8. Genuis Growth Hub & zero-table task persistence
  const hub1 = getGrowthHubOverview({ userId, isAdmin: false, role: 'publisher' });
  assert.ok(hub1.overallGrowthScore >= 0 && hub1.overallGrowthScore <= 100);
  assert.ok(hub1.opportunities.length >= 1);

  const firstOppId = hub1.opportunities[0].id;
  const markRes = recordGrowthHubTaskAction({ userId, isAdmin: false, taskId: firstOppId, status: 'done' });
  assert.equal(markRes.persisted, true);

  const hub2 = getGrowthHubOverview({ userId, isAdmin: false, role: 'publisher' });
  assert.equal(hub2.impactSummary.completedActions, 1);

  // 9. Bridge diagnostics endpoint fail-closed HMAC HTTP test
  const app = express();
  app.use('/api/v1/bridge', webBridgeIntelRouter);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const rUnauth = await fetch(`${baseUrl}/api/v1/bridge/intelligence/diagnostics`);
    assert.equal(rUnauth.status, 401, 'Unauthenticated bridge diagnostics request must return 401');

    const rBadHmac = await fetch(`${baseUrl}/api/v1/bridge/intelligence/diagnostics`, {
      headers: { 'x-geniis-signature': 'sha256=deadbeef' },
    });
    assert.equal(rBadHmac.status, 401, 'Bad HMAC on bridge diagnostics must return 401');

    const signedGet = signEmptyGet(testSecret, '/api/v1/bridge/intelligence/diagnostics');
    const rMissingTs = await fetch(`${baseUrl}/api/v1/bridge/intelligence/diagnostics`, {
      headers: { 'x-geniis-signature': signedGet.signature },
    });
    assert.equal(rMissingTs.status, 401, 'GET without x-geniis-timestamp must return 401');

    const rOk = await fetch(`${baseUrl}/api/v1/bridge/intelligence/diagnostics`, {
      headers: {
        'x-geniis-timestamp': signedGet.timestamp,
        'x-geniis-signature': signedGet.signature,
      },
    });
    assert.equal(rOk.status, 200);
    const json = (await rOk.json()) as { answers: unknown[] };
    assert.equal(json.answers.length, 8);

    // 10. Regression: bridge JWT for a publisher must preserve publisher role (not hardcode advertiser)
    const { issueBridgeTokenPair, GENIIS_BRIDGE_CLIENT_ID } = await import('../server/modules/bridge/geniisBridge.service.ts');
    const pubTok = issueBridgeTokenPair({
      clientId: GENIIS_BRIDGE_CLIENT_ID,
      userId,
      scopes: ['campaigns:read'],
    });
    const rJwt = await fetch(`${baseUrl}/api/v1/bridge/intelligence/diagnostics`, {
      headers: { Authorization: `Bearer ${pubTok.access_token}` },
    });
    assert.equal(rJwt.status, 200);
    const jwtJson = (await rJwt.json()) as { sourceMetrics: { revenueTrend: { currentPeriodMinor: number } }; answers: unknown[] };
    assert.equal(jwtJson.answers.length, 8);
    assert.equal(jwtJson.sourceMetrics.revenueTrend.currentPeriodMinor, 375, 'Publisher bridge JWT must compute publisher_earning_minor (375), not cost_minor (500)');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  // 11. Regression: advertiser adSpend MUST be separated from storefront salesRevenue
  const advId = randomUUID();
  const agencyId = randomUUID();
  const clientId = randomUUID();
  db.prepare(`
    INSERT INTO users (id, email, password_hash, role, full_name, country_code, email_verified, created_at, updated_at)
    VALUES (?, ?, 'hash', 'advertiser', 'Annonceur Test', 'BJ', 1, ?, ?)
  `).run(advId, `adv-${advId.slice(0, 6)}@whatsads.test`, now, now);
  db.prepare(`
    INSERT INTO users (id, email, password_hash, role, full_name, country_code, email_verified, created_at, updated_at)
    VALUES (?, ?, 'hash', 'agency', 'Agence Test', 'BJ', 1, ?, ?)
  `).run(agencyId, `ag-${agencyId.slice(0, 6)}@whatsads.test`, now, now);
  db.prepare(`
    INSERT INTO agency_clients (id, owner_user_id, name, email, country_code, share_token, created_at, updated_at)
    VALUES (?, ?, 'Client Agence Growth', 'client@test.bj', 'BJ', ?, ?, ?)
  `).run(clientId, agencyId, `tok_${clientId.slice(0, 12)}`, now, now);

  const webCampId = randomUUID();
  db.prepare(`
    INSERT INTO web_campaigns (
      id, advertiser_user_id, client_id, title, destination_url,
      billing_model, bid_minor, budget_total_minor, currency, status, created_at, updated_at
    ) VALUES (?, ?, ?, 'Campagne Agence Test', 'https://example.com', 'CPM', 500, 10000, 'XOF', 'active', ?, ?)
  `).run(webCampId, advId, clientId, now, now);
  db.prepare(`
    INSERT INTO web_ad_events (
      id, request_id, web_campaign_id, placement_id, website_id, event_type,
      is_billable, is_preview, quality_status, quality_reason, country_code, device_type,
      cost_minor, publisher_earning_minor, platform_fee_minor, referrer_host, created_at
    ) VALUES (?, ?, ?, ?, ?, 'web_ad_impression', 1, 0, 'green', NULL, 'BJ', 'mobile', 1200, 900, 300, 'google.com', ?)
  `).run(randomUUID(), randomUUID(), webCampId, placementId, site.id, now);

  const advRev = getUnifiedRevenueIntelligence({ userId: advId, isAdmin: false, role: 'advertiser', days: 30 });
  assert.equal(advRev.states.confirmedMinor, 0, 'Advertiser ad spend must NOT be added to storefront sales revenue');
  assert.equal(advRev.adSpend?.confirmedMinor, 1200, 'Advertiser ad spend must be exposed separately');

  const agencyRev = getUnifiedRevenueIntelligence({ userId: agencyId, isAdmin: false, role: 'agency', days: 30 });
  assert.equal(agencyRev.adSpend?.confirmedMinor, 1200, 'Agency must see adSpend from campaigns linked via agency_clients');

  // 12. Regression: persisted:false when user has no canonical asset
  const noAssetRes = recordGrowthHubTaskAction({ userId: advId, isAdmin: false, taskId: 'test_task', status: 'done' });
  assert.equal(noAssetRes.persisted, false);

  // 13. Regression: unreachable URL must have readyToLaunch === false
  const unreachable = await analyzeLandingPagePreLaunch({ url: 'https://nonexistent-domain-whatsads-audit-99999.invalid' });
  assert.equal(unreachable.fetchSucceeded, false);
  assert.equal(unreachable.readyToLaunch, false, 'Unreachable page must NEVER be readyToLaunch=true');

  console.log('✅ growthIntelligence.test.ts: all assertions passed');
}

runTests().catch((err) => {
  console.error('❌ growthIntelligence.test.ts failed:', err);
  process.exit(1);
});
