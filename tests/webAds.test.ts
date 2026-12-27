import './testEnvSetup.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import express from 'express';
import { getDb } from '../server/db/client.ts';
import { runMigrations } from '../server/db/migrations.ts';
import { seedReferenceData } from '../server/db/seed.ts';
import { depositToAdvertiserWallet, verifyLedgerIntegrity } from '../server/modules/finance/ledger.service.ts';
import {
  WebAdsInsufficientWalletError,
  adminUpdateWebCampaign,
  computeWebCampaignForecast,
  createWebCampaign,
  processWebCampaignLifecycle,
  recordWebAdEvent,
  setWebCampaignStatus,
} from '../server/modules/web-ads/webAds.service.ts';
import {
  buildStructuredSeoBundle,
  renderProgrammaticGeoChannelHtml,
} from '../server/modules/seo/seoEngine.service.ts';
import { getWorldTrafficAnalytics } from '../server/modules/tracking/telemetry.service.ts';
import { createTrackingLink } from '../server/modules/tracking/tracking.service.ts';
import {
  getUserLegalDossierDetail,
  judgeLegalIncidentOrDossier,
  listLegalForensicOverview,
} from '../server/modules/security/forensicDossier.service.ts';
import { getSanctionedWebsitesQueue } from '../server/modules/compliance/compliance.service.ts';
import { getUserCommunityMetrics } from '../server/modules/community/community.service.ts';
import {
  addBusinessProduct,
  adminUpdateBusinessAffiliateConfig,
  buildPublisherAffiliateRef,
  createBusinessOrderOrLead,
  getBusinessAffiliateSummary,
  getBusinessRoasSummary,
  getComplementaryLocalBusinesses,
  getGhostSeoExplorerClusters,
  getPublicAffiliateStorefronts,
  getPublisherAffiliateDashboard,
  listAllBusinessesForAdmin,
  listUserBusinesses,
  recordBusinessEvent,
  recordBusinessFallbackImpression,
  renderLocalExplorerHtml,
  renderLocalStorefrontHtml,
  searchPublicLocalCommerce,
  settleBusinessOrderAffiliatePayout,
  updateBusinessOrderStatus,
  updateBusinessProduct,
  upsertBusiness,
} from '../server/modules/local-commerce/localCommerce.service.ts';
import { evaluateAdvisorMessage } from '../server/modules/advisor/advisorEngine.service.ts';
import { generateSessionToken } from '../server/modules/identity/auth.service.ts';
import {
  GENIIS_BRIDGE_CLIENT_ID,
  ensureGeniisBridgeClientSeeded,
  issueBridgeTokenPair,
} from '../server/modules/bridge/geniisBridge.service.ts';
import { bridgeRouter } from '../server/routes/bridge.routes.ts';

console.log('🌐 Starting Web Ads, Lifecycle, RBAC & SEO Tests...');

runMigrations();
seedReferenceData();
const db = getDb();

const now = new Date().toISOString();
const suffix = Date.now();

function createTestUser(role: string, tag: string): string {
  const userId = randomUUID();
  db.prepare(`
    INSERT INTO users (id, email, password_hash, role, full_name, country_code, email_verified, phone_verified, status, created_at, updated_at)
    VALUES (?, ?, 'hash', ?, ?, 'BJ', 1, 1, 'active', ?, ?)
  `).run(userId, `${tag}-${suffix}@whatsads.test`, role, `User ${tag}`, now, now);
  return userId;
}

function getAdvWallet(advId: string, currency = 'XOF'): { available_minor: number; reserved_minor: number; spent_minor: number } {
  const row = db
    .prepare("SELECT available_minor, reserved_minor, spent_minor FROM wallets WHERE owner_type = 'advertiser' AND owner_id = ? AND currency = ?")
    .get(advId, currency) as { available_minor: number; reserved_minor: number; spent_minor: number } | undefined;
  return row ?? { available_minor: 0, reserved_minor: 0, spent_minor: 0 };
}

const advId = createTestUser('advertiser', 'web_adv');
const otherAdvId = createTestUser('advertiser', 'web_other_adv');
const pubId = createTestUser('publisher', 'web_pub');
const agencyId = createTestUser('agency', 'web_agency');
const adminId = createTestUser('super_admin', 'web_admin');

// Create an active website + placement for tracking & direct deal tests
const websiteId = randomUUID();
db.prepare(`
  INSERT INTO websites (
    id, publisher_user_id, domain, site_name, category, country_code,
    language, verification_token, verification_status, quality_score, revenue_share_bps, status, created_at, updated_at
  ) VALUES (?, ?, ?, 'Site Test WebAds', 'news', 'BJ', 'fr', ?, 'verified', 80, 7500, 'active', ?, ?)
`).run(websiteId, pubId, `test-${suffix}.example.com`, `tok_ver_${suffix}`, now, now);

const placementId = randomUUID();
const placementKey = `pl_test_${suffix}`;
db.prepare(`
  INSERT INTO web_placements (
    id, website_id, publisher_user_id, placement_key, name, format,
    width, height, is_responsive, deal_type, floor_cpm_minor,
    direct_deal_price_minor, direct_deal_duration_days, currency, active, created_at, updated_at
  ) VALUES (?, ?, ?, ?, 'Banner Top', 'banner', 728, 90, 1, 'direct_deal', 200, 20000, 7, 'XOF', 1, ?, ?)
`).run(placementId, websiteId, pubId, placementKey, now, now);

// 1. Insufficient wallet balance -> throws WebAdsInsufficientWalletError (402)
assert.throws(
  () => {
    createWebCampaign({
      advertiserUserId: advId,
      title: 'Campagne Sans Solde',
      destinationUrl: 'https://example.com/offer',
      budgetTotalMinor: 10000,
      budgetDailyMinor: 2000,
      currency: 'XOF',
      headline: 'Promo',
    });
  },
  (err: unknown) =>
    err instanceof WebAdsInsufficientWalletError &&
    err.code === 'INSUFFICIENT_WALLET_BALANCE' &&
    err.requiredAmountMinor === 10000 &&
    err.availableMinor === 0
);
console.log('✅ 1. createWebCampaign throws WebAdsInsufficientWalletError when unfunded');

// Fund advertiser wallet
depositToAdvertiserWallet({
  userId: advId,
  amountMinor: 100000,
  currency: 'XOF',
  idempotencyKey: `web_dep_${suffix}`,
  paymentId: `pay_web_dep_${suffix}`,
  description: 'Test deposit Web Ads',
});

// 2. Unauthorized parent campaignId ownership check
const otherParentCampaignId = randomUUID();
db.prepare(`
  INSERT INTO campaigns (
    id, advertiser_user_id, title, mode, objective, billing_model, unit_price_minor, commission_bps,
    budget_total_minor, budget_spent_minor, currency, country_code, channel_type, targeting_json, targeting_summary, creative_json,
    status, moderation_status, created_at, updated_at
  ) VALUES (?, ?, 'Other Camp', 'simple', 'traffic', 'CPV', 10, 1000, 10000, 0, 'XOF', 'BJ', 'whatsapp_status', '{}', 'BJ · Tout public', '{}', 'active', 'approved', ?, ?)
`).run(otherParentCampaignId, otherAdvId, now, now);

assert.throws(
  () => {
    createWebCampaign({
      advertiserUserId: advId,
      campaignId: otherParentCampaignId,
      title: 'Hijack Attempt',
      destinationUrl: 'https://example.com/offer',
      budgetTotalMinor: 5000,
      headline: 'Promo',
    });
  },
  /Accès refusé à la campagne parente/i
);
console.log('✅ 2. createWebCampaign rejects unauthorized parent campaignId');

// 3. Direct deal minimum price validation
assert.throws(
  () => {
    createWebCampaign({
      advertiserUserId: advId,
      title: 'Underfunded Direct Deal',
      destinationUrl: 'https://example.com/offer',
      targetPlacementId: placementId,
      dealKind: 'direct_deal',
      budgetTotalMinor: 5000,
      headline: 'Direct',
    });
  },
  /minimum requis/i
);
console.log('✅ 3. createWebCampaign enforces direct_deal_price_minor minimum');

// 4. Funded Direct Deal reserves escrow & creates web_deals row
const camp = createWebCampaign({
  advertiserUserId: advId,
  title: 'Campagne Web Direct Deal',
  destinationUrl: 'https://example.com/promo',
  billingModel: 'CPC',
  bidMinor: 1000,
  budgetTotalMinor: 25000,
  budgetDailyMinor: 1000,
  currency: 'XOF',
  targetPlacementId: placementId,
  dealKind: 'direct_deal',
  headline: 'Super Promo Web',
});
assert.equal(camp.status, 'active');
const wAfterCreate = getAdvWallet(advId);
assert.equal(wAfterCreate.reserved_minor, 25000, 'Expected 25,000 XOF reserved in escrow');
assert.equal(wAfterCreate.available_minor, 75000, 'Expected 75,000 XOF remaining available');
const dealRow = db
  .prepare('SELECT status FROM web_deals WHERE web_campaign_id = ?')
  .get(camp.id) as { status?: string } | undefined;
assert.equal(dealRow?.status, 'active', 'Expected linked web_deals row to be active');
console.log('✅ 4. createWebCampaign reserves escrow and activates linked web_deals');

// 5. Daily budget cap enforced in recordWebAdEvent
const cleanUa = 'Mozilla/5.0 (Linux; Android 13; SM-A525F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
const ev1 = recordWebAdEvent({
  requestId: `req_1_${suffix}`,
  placementKey,
  webCampaignId: camp.id,
  eventType: 'web_ad_click',
  ip: '197.234.219.10',
  userAgent: cleanUa,
  countryCode: 'BJ',
});
assert.equal(ev1.accepted, true);
assert.equal(ev1.isBillable, true);

const ev2 = recordWebAdEvent({
  requestId: `req_2_${suffix}`,
  placementKey,
  webCampaignId: camp.id,
  eventType: 'web_ad_click',
  ip: '197.234.219.11',
  userAgent: cleanUa,
  countryCode: 'BJ',
});
assert.equal(ev2.isBillable, false, 'Second click must hit daily_budget_cap_reached');
assert.equal(ev2.reason, 'daily_budget_cap_reached');
console.log('✅ 5. recordWebAdEvent enforces budget_daily_minor cap');

// 6. Paused campaign refuses to bill delayed/replayed SDK events
const paused = setWebCampaignStatus(camp.id, advId, 'paused');
assert.equal(paused.status, 'paused');
const dealPaused = db
  .prepare('SELECT status FROM web_deals WHERE web_campaign_id = ?')
  .get(camp.id) as { status?: string } | undefined;
assert.equal(dealPaused?.status, 'paused');

const evPaused = recordWebAdEvent({
  requestId: `req_paused_${suffix}`,
  placementKey,
  webCampaignId: camp.id,
  eventType: 'web_ad_click',
  ip: '197.234.219.12',
  userAgent: cleanUa,
  countryCode: 'BJ',
});
assert.equal(evPaused.isBillable, false);
assert.equal(evPaused.reason, 'campaign_not_active');
console.log('✅ 6. recordWebAdEvent refuses to bill paused campaign and syncs web_deals');

// 7. Unauthorized user cannot stop someone else's campaign; admin CAN cancel & release unused escrow
assert.throws(
  () => setWebCampaignStatus(camp.id, otherAdvId, 'cancelled'),
  /introuvable/i
);
const cancelled = setWebCampaignStatus(camp.id, adminId, 'cancelled', { isAdmin: true });
assert.equal(cancelled.status, 'cancelled');
const dealCancelled = db
  .prepare('SELECT status FROM web_deals WHERE web_campaign_id = ?')
  .get(camp.id) as { status?: string } | undefined;
assert.equal(dealCancelled?.status, 'cancelled');
const wAfterCancel = getAdvWallet(advId);
assert.equal(wAfterCancel.reserved_minor, 0, 'Expected unused escrow to be fully released');
assert.equal(wAfterCancel.available_minor, 99000, 'Expected 99,000 XOF available after 1,000 XOF spent');
console.log('✅ 7. setWebCampaignStatus enforces RBAC, cancels web_deals, and releases unused escrow');

// 8. Agency owner can link Web campaign directly via clientId and enforce agency client monthly cap
const agencyClientId = randomUUID();
db.prepare(`
  INSERT INTO agency_clients (id, owner_user_id, name, country_code, currency, budget_cap_minor, share_token, status, created_at, updated_at)
  VALUES (?, ?, 'Client Test Agency', 'BJ', 'XOF', 100000, ?, 'active', ?, ?)
`).run(agencyClientId, agencyId, `tok_cli_${suffix}`, now, now);

const agencyParentCampId = randomUUID();
db.prepare(`
  INSERT INTO campaigns (
    id, advertiser_user_id, client_id, title, mode, objective, billing_model, unit_price_minor, commission_bps,
    budget_total_minor, budget_spent_minor, currency, country_code, channel_type, targeting_json, targeting_summary, creative_json,
    status, moderation_status, created_at, updated_at
  ) VALUES (?, ?, ?, 'Agency Parent', 'simple', 'traffic', 'CPV', 10, 1000, 10000, 0, 'XOF', 'BJ', 'whatsapp_status', '{}', 'BJ · Tout public', '{}', 'active', 'approved', ?, ?)
`).run(agencyParentCampId, otherAdvId, agencyClientId, now, now);

depositToAdvertiserWallet({
  userId: agencyId,
  amountMinor: 200000,
  currency: 'XOF',
  idempotencyKey: `web_ag_dep_${suffix}`,
  paymentId: `pay_web_ag_${suffix}`,
  description: 'Agency deposit',
});
const agWebCamp = createWebCampaign({
  advertiserUserId: agencyId,
  campaignId: agencyParentCampId,
  title: 'Agency Linked Web Camp',
  destinationUrl: 'https://example.com/agency',
  budgetTotalMinor: 5000,
  headline: 'Agency Offer',
});
assert.equal(agWebCamp.status, 'active');
assert.equal(agWebCamp.clientId, agencyClientId);
const agPaused = setWebCampaignStatus(agWebCamp.id, agencyId, 'paused');
assert.equal(agPaused.status, 'paused');

// Direct clientId without parent Social campaign also enforces monthly budget_cap_minor (100,000 XOF total across Social + Web)
assert.throws(
  () => {
    createWebCampaign({
      advertiserUserId: agencyId,
      clientId: agencyClientId,
      title: 'Over Cap Direct Web Camp',
      destinationUrl: 'https://example.com/agency-over',
      budgetTotalMinor: 90000,
      headline: 'Over Cap',
    });
  },
  /Plafond mensuel dépassé/i
);
console.log('✅ 8. Agency clientId linking & combined Social+Web monthly budget cap enforced');

// 9. Forecast returns scenarios in requested currency
const fc = computeWebCampaignForecast({
  budgetTotalMinor: 50000,
  budgetDailyMinor: 5000,
  billingModel: 'CPC',
  bidMinor: 100,
  currency: 'EUR',
  countryCodes: ['BJ', 'CI'],
});
assert.equal(fc.currency, 'EUR');
assert.ok(fc.scenarios.prudent.clicks > 0);
assert.ok(fc.scenarios.central.clicks >= fc.scenarios.prudent.clicks);
assert.ok(fc.scenarios.favorable.clicks >= fc.scenarios.central.clicks);
console.log('✅ 9. computeWebCampaignForecast returns ordered scenarios in requested currency');

// 10. SEO FAQPage JSON-LD & query page canonicals/titles + /pub/bj/whatsapp-status OG/Twitter/hreflang
const seoBundle = buildStructuredSeoBundle('https://whatsads.example.com', '/');
const faqJsonStr = JSON.stringify(seoBundle.faqSchema || {});
assert.equal(faqJsonStr.includes('{{site_name}}'), false, 'FAQPage JSON-LD must not contain raw {{site_name}}');
assert.equal(faqJsonStr.includes('**'), false, 'FAQPage JSON-LD must not contain raw Markdown **');

const aboutBundle = buildStructuredSeoBundle('https://whatsads.example.com', '/?page=about');
assert.equal(aboutBundle.canonical, 'https://whatsads.example.com/?page=about');
assert.ok(aboutBundle.pageTitle.includes('À propos'), 'About page must receive distinct SSR title');

const pubHtml = renderProgrammaticGeoChannelHtml({
  baseUrl: 'https://whatsads.example.com',
  countrySlug: 'bj',
  channelSlug: 'whatsapp-status',
});
assert.ok(pubHtml, 'Programmatic HTML should render for /pub/bj/whatsapp-status');
assert.ok(pubHtml.includes('property="og:image"'), 'Missing og:image on /pub/:country/:channel');
assert.ok(pubHtml.includes('name="twitter:card"'), 'Missing twitter:card on /pub/:country/:channel');
assert.ok(pubHtml.includes('hreflang="fr"'), 'Missing hreflang="fr" on /pub/:country/:channel');
assert.ok(pubHtml.includes('intent=launch_campaign'), 'Geo landing CTA must route to campaign launch');
assert.equal(pubHtml.includes('{{site_name}}'), false, 'Programmatic HTML must not contain raw {{site_name}}');
console.log('✅ 10. SEO structured data, query canonicals, and programmatic pages are clean');

// 11. CPD billing bills on valid delivery hit (capped once daily bid reached) & lifecycle cron expires + unlocks remainder
const cpdCamp = createWebCampaign({
  advertiserUserId: advId,
  title: 'Campagne Web CPD Test',
  destinationUrl: 'https://example.com/cpd',
  billingModel: 'CPD',
  bidMinor: 1500,
  budgetTotalMinor: 4500,
  budgetDailyMinor: 1500,
  currency: 'XOF',
  endsAt: new Date(Date.now() - 60_000).toISOString(),
  headline: 'CPD Daily',
});
const cpdEv1 = recordWebAdEvent({
  requestId: `req_cpd_1_${suffix}`,
  placementKey,
  webCampaignId: cpdCamp.id,
  eventType: 'web_ad_impression',
  ip: '197.234.219.50',
  userAgent: cleanUa,
  countryCode: 'BJ',
});
assert.equal(cpdEv1.isBillable, true);
const cpdSpentAfter1 = (
  db.prepare('SELECT budget_spent_minor FROM web_campaigns WHERE id = ?').get(cpdCamp.id) as { budget_spent_minor: number }
).budget_spent_minor;
assert.equal(cpdSpentAfter1, 1500, 'First CPD impression of day must settle daily bid 1,500 XOF');

const cpdEv2 = recordWebAdEvent({
  requestId: `req_cpd_2_${suffix}`,
  placementKey,
  webCampaignId: cpdCamp.id,
  eventType: 'web_ad_impression',
  ip: '197.234.219.51',
  userAgent: cleanUa,
  countryCode: 'BJ',
});
assert.equal(cpdEv2.isBillable, false, 'Second impression on same CPD day must not double-bill');

const lifecycleRes = processWebCampaignLifecycle();
assert.ok(lifecycleRes.expiredCampaigns >= 1, 'Expired CPD web campaign must be closed by lifecycle processor');
const cpdAfterExp = db.prepare('SELECT status, budget_spent_minor FROM web_campaigns WHERE id = ?').get(cpdCamp.id) as {
  status: string;
  budget_spent_minor: number;
};
assert.equal(cpdAfterExp.status, 'completed');
assert.equal(cpdAfterExp.budget_spent_minor, 1500);
assert.equal(getAdvWallet(advId).reserved_minor, 0, 'Remaining 3,000 XOF escrow on expired CPD campaign must unlock');
console.log('✅ 11. CPD daily Web billing and processWebCampaignLifecycle expiration/unlock verified');

// 12. Admin rejection refunds unused escrow and closed campaign cannot be reopened
const modCamp = createWebCampaign({
  advertiserUserId: advId,
  title: 'Campagne Web Moderation Reject',
  destinationUrl: 'https://example.com/reject-me',
  billingModel: 'CPC',
  bidMinor: 500,
  budgetTotalMinor: 10000,
  budgetDailyMinor: 2000,
  currency: 'XOF',
  headline: 'Mod Test',
});
const rejectedAdmin = adminUpdateWebCampaign(modCamp.id, {
  moderationStatus: 'rejected',
  moderationNote: 'Contenu non conforme',
});
assert.equal(rejectedAdmin.moderationStatus, 'rejected');
assert.equal(rejectedAdmin.status, 'cancelled');
assert.equal(getAdvWallet(advId).reserved_minor, 0, 'Admin rejection must refund unused Web escrow');

assert.throws(
  () => adminUpdateWebCampaign(modCamp.id, { status: 'active' }),
  /clôturée|terminée|annulée/i
);
console.log('✅ 12. Admin Web rejection refunds escrow and blocks reopening terminal campaigns');

// 13. WorldTrafficMap analytics: campaign type (social vs web_ads), network filter, website filter & strict clientId isolation across all 4 roles
const pubProfileId = randomUUID();
db.prepare(`
  INSERT INTO publisher_profiles (
    id, user_id, public_name, country_code, declared_audience_size, trust_score, verification_status,
    audience_country_weights_json, measured_geo_json, created_at, updated_at
  ) VALUES (?, ?, 'Pub Map Test', 'BJ', 5000, 85, 'verified', '{"BJ":100}', '{}', ?, ?)
`).run(pubProfileId, pubId, now, now);

const agencyResId = randomUUID();
db.prepare(`
  INSERT INTO reservations (id, campaign_id, publisher_id, channel_type, allocated_budget_minor, status, created_at, updated_at)
  VALUES (?, ?, ?, 'whatsapp_status', 10000, 'accepted', ?, ?)
`).run(agencyResId, agencyParentCampId, pubProfileId, now, now);
const waTrackLink = await createTrackingLink({
  campaignId: agencyParentCampId,
  reservationId: agencyResId,
  publisherId: pubProfileId,
  destinationUrl: 'https://example.com/wa-social',
  appBaseUrl: 'http://localhost:3000',
});
db.prepare(`
  INSERT INTO tracking_events (id, idempotency_key, tracking_link_id, campaign_id, publisher_id, event_type, status, is_bot_flagged, country_code, traffic_source, created_at)
  VALUES (?, ?, ?, ?, ?, 'click', 'validated', 0, 'BJ', 'whatsapp_status', ?)
`).run(randomUUID(), `map_wa_${suffix}`, waTrackLink.id, agencyParentCampId, pubProfileId, now);

// Second agency client with a TikTok campaign and a dedicated Web campaign (to test strict client isolation on Web + Social)
const agencyClient2Id = randomUUID();
db.prepare(`
  INSERT INTO agency_clients (id, owner_user_id, name, country_code, currency, budget_cap_minor, share_token, status, created_at, updated_at)
  VALUES (?, ?, 'Client Deux Map', 'BJ', 'XOF', 100000, ?, 'active', ?, ?)
`).run(agencyClient2Id, agencyId, `tok_cli2_${suffix}`, now, now);

const ttCampId = randomUUID();
db.prepare(`
  INSERT INTO campaigns (
    id, advertiser_user_id, client_id, title, mode, objective, billing_model, unit_price_minor, commission_bps,
    budget_total_minor, budget_spent_minor, currency, country_code, channel_type, targeting_json, targeting_summary, creative_json,
    status, moderation_status, created_at, updated_at
  ) VALUES (?, ?, ?, 'Agency TikTok Camp', 'simple', 'traffic', 'CPV', 10, 1000, 10000, 0, 'XOF', 'BJ', 'tiktok', '{}', 'BJ · Tout public', '{}', 'active', 'approved', ?, ?)
`).run(ttCampId, agencyId, agencyClient2Id, now, now);
const ttResId = randomUUID();
db.prepare(`
  INSERT INTO reservations (id, campaign_id, publisher_id, channel_type, allocated_budget_minor, status, created_at, updated_at)
  VALUES (?, ?, ?, 'tiktok', 10000, 'accepted', ?, ?)
`).run(ttResId, ttCampId, pubProfileId, now, now);
const ttTrackLink = await createTrackingLink({
  campaignId: ttCampId,
  reservationId: ttResId,
  publisherId: pubProfileId,
  destinationUrl: 'https://example.com/tt-social',
  appBaseUrl: 'http://localhost:3000',
});
db.prepare(`
  INSERT INTO tracking_events (id, idempotency_key, tracking_link_id, campaign_id, publisher_id, event_type, status, is_bot_flagged, country_code, traffic_source, created_at)
  VALUES (?, ?, ?, ?, ?, 'click', 'validated', 0, 'BJ', 'tiktok', ?)
`).run(randomUUID(), `map_tt_${suffix}`, ttTrackLink.id, ttCampId, pubProfileId, now);

const agWebCamp2 = createWebCampaign({
  advertiserUserId: agencyId,
  clientId: agencyClient2Id,
  title: 'Client2 Web Camp',
  destinationUrl: 'https://example.com/client2-web',
  billingModel: 'CPC',
  bidMinor: 100,
  budgetTotalMinor: 5000,
  budgetDailyMinor: 2000,
  currency: 'XOF',
  headline: 'Web Client 2',
});
recordWebAdEvent({
  requestId: `req_map_web_c2_${suffix}`,
  placementKey,
  webCampaignId: agWebCamp2.id,
  eventType: 'web_ad_click',
  ip: '197.234.219.60',
  userAgent: cleanUa,
  countryCode: 'BJ',
});

// Agency full view: sees both Social (whatsapp_status + tiktok) & Web Ads + websites[] + enriched campaigns
const agAll = getWorldTrafficAnalytics({ userId: agencyId, role: 'agency', domainScope: 'all' });
assert.ok((agAll.domainSummary?.social ?? 0) >= 2, 'Agency map domainSummary.social must count social events');
assert.ok((agAll.domainSummary?.web_ads ?? 0) >= 1, 'Agency map domainSummary.web_ads must count web events');
assert.ok((agAll.domainSummary?.bySource?.tiktok ?? 0) >= 1, 'Agency map bySource must include tiktok count');
assert.ok(agAll.campaigns.some((c) => c.id === agWebCamp2.id && c.client_id === agencyClient2Id && c.campaign_domain === 'web_ads'), 'Agency web campaign must preserve client_id and campaign_domain');

// Agency clientId isolation on Web Ads: filtering for agencyClientId must NOT leak agencyClient2Id web event
const agClient1Web = getWorldTrafficAnalytics({ userId: agencyId, role: 'agency', domainScope: 'web_ads', clientId: agencyClientId });
assert.equal(agClient1Web.liveEvents.some((e) => e.campaignId === agWebCamp2.id), false, 'Client 1 web map filter must not include Client 2 web events');

const agClient2Web = getWorldTrafficAnalytics({ userId: agencyId, role: 'agency', domainScope: 'web_ads', clientId: agencyClient2Id });
assert.ok(agClient2Web.liveEvents.some((e) => e.campaignId === agWebCamp2.id), 'Client 2 web map filter must show Client 2 web event');

// Network filter: TikTok only
const agTikTok = getWorldTrafficAnalytics({ userId: agencyId, role: 'agency', domainScope: 'social', trafficSource: 'tiktok' });
assert.ok(agTikTok.liveEvents.length >= 1 && agTikTok.liveEvents.every((e) => e.trafficSource === 'tiktok'), 'TikTok filter must strictly return tiktok events');

// Publisher view: sees websites[] AND web_campaigns[] in addition to social campaigns
const pubWeb = getWorldTrafficAnalytics({ userId: pubId, role: 'publisher', domainScope: 'web_ads', websiteId });
assert.ok((pubWeb.websites || []).some((w) => w.id === websiteId), 'Publisher map must list owned websites');
assert.ok(pubWeb.campaigns.some((c) => c.id === agWebCamp2.id && c.campaign_domain === 'web_ads'), 'Publisher map must list web campaigns delivered on their site');
assert.ok(pubWeb.liveEvents.length >= 1 && pubWeb.liveEvents.every((e) => e.trafficSource === 'web_ads'), 'Publisher website filter must show web_ads events on that site');

// Advertiser & Admin views: both receive domainSummary and websites
const advMap = getWorldTrafficAnalytics({ userId: advId, role: 'advertiser', domainScope: 'web_ads' });
assert.ok((advMap.domainSummary?.web_ads ?? 0) >= 1, 'Advertiser map domainSummary.web_ads must reflect web events');
const admMap = getWorldTrafficAnalytics({ userId: adminId, role: 'super_admin', domainScope: 'all' });
assert.ok((admMap.websites || []).some((w) => w.id === websiteId) && (admMap.domainSummary?.social ?? 0) >= 2 && (admMap.domainSummary?.web_ads ?? 0) >= 1, 'Admin map must expose global social + web + websites');
console.log('✅ 13. WorldTrafficMap domainScope (Social vs Web), network, website, and client isolation verified for all 4 roles');

// 14. Legal Forensics Web integration, Sanctioned Websites Queue & Community Web Metrics
recordWebAdEvent({
  requestId: `req_spoof_${suffix}`,
  placementKey,
  webCampaignId: agWebCamp2.id,
  eventType: 'web_ad_click',
  ip: '197.234.219.77',
  userAgent: cleanUa,
  countryCode: 'BJ',
  metadata: { pageUrl: 'https://evil-spoof-domain.example/fake' },
});

const legalOverview = listLegalForensicOverview();
assert.ok(
  legalOverview.incidents.some((i) => i.methodCode === 'WEB_DOMAIN_SPOOFING' && i.campaignId === agWebCamp2.id),
  'Legal Forensics must record WEB_DOMAIN_SPOOFING with resolved web_campaigns title/id'
);
assert.ok(
  legalOverview.facets.campaigns.some((c) => c.id === agWebCamp2.id && c.title.startsWith('[Web]')),
  'Legal Forensics campaign facets must include [Web] campaigns'
);
assert.ok(
  legalOverview.spectatorEvents.some((t) => t.sourceKind === 'web_ad_event' && t.channelType === 'web_ads'),
  'Legal Forensics spectatorEvents must include web_ad_event rows'
);

const pubDossier = getUserLegalDossierDetail(pubId);
assert.ok(
  pubDossier.spectatorTimeline.some((t) => t.sourceKind === 'web_ad_event'),
  'Publisher legal dossier detail must include their web_ad_events'
);

judgeLegalIncidentOrDossier({
  actorUserId: adminId,
  actorEmail: 'admin@whatsads.test',
  userId: pubId,
  legalStatus: 'confirmed_offense',
  legalRiskLevel: 'critical',
  legalNote: 'Test suspension synced to websites',
  accountAction: 'suspend',
});
const suspendedSite = db
  .prepare('SELECT status, sanction_status FROM websites WHERE id = ?')
  .get(websiteId) as { status: string; sanction_status: string };
assert.equal(suspendedSite.status, 'suspended', 'Suspend verdict must suspend owned websites');
assert.equal(suspendedSite.sanction_status, 'suspended', 'Suspend verdict must set websites.sanction_status = suspended');

const sanctionedQueue = getSanctionedWebsitesQueue(50);
assert.ok(
  sanctionedQueue.some((item) => item.id === websiteId && item.sanctionStatus === 'suspended'),
  'getSanctionedWebsitesQueue must include suspended website'
);

judgeLegalIncidentOrDossier({
  actorUserId: adminId,
  actorEmail: 'admin@whatsads.test',
  userId: pubId,
  legalStatus: 'dismissed',
  legalRiskLevel: 'low',
  legalNote: 'Test reactivation synced to websites',
  accountAction: 'reactivate',
});
const reactivatedSite = db
  .prepare('SELECT status, sanction_status FROM websites WHERE id = ?')
  .get(websiteId) as { status: string; sanction_status: string };
assert.equal(reactivatedSite.status, 'active', 'Reactivate verdict must restore owned websites to active');
assert.equal(reactivatedSite.sanction_status, 'none', 'Reactivate verdict must clear websites.sanction_status');

const pubCommunityMetrics = getUserCommunityMetrics(pubId);
assert.ok(pubCommunityMetrics.verified_websites >= 1, 'Community metrics must count verified_websites');
assert.ok(pubCommunityMetrics.web_events_valid >= 1, 'Community metrics must count web_events_valid');
assert.ok(pubCommunityMetrics.web_deals_count >= 1, 'Community metrics must count web_deals_count');
const advCommunityMetrics = getUserCommunityMetrics(advId);
assert.ok(advCommunityMetrics.web_campaigns_launched >= 1, 'Community metrics must count web_campaigns_launched');
assert.ok(
  advCommunityMetrics.campaigns_launched >= advCommunityMetrics.web_campaigns_launched,
  'Community campaigns_launched must include web_campaigns_launched'
);
console.log('✅ 14. Legal Forensics Web sync, Sanctioned Websites Queue, and Community Web metrics verified');

// 15. Local Commerce Hub: Agency clientId, Affiliation Locale, ROAS [WA-XXXX], Fallback Web & Advisor sync
const lcOwnerId = createTestUser('agency', 'lc_owner');
const lcClientId = `client-${suffix}`;
assert.throws(
  () =>
    upsertBusiness({
      ownerUserId: lcOwnerId,
      clientId: lcClientId,
      businessName: `Boutique Non Autorisee ${suffix}`,
      city: 'Cotonou',
      countryCode: 'BJ',
      whatsappPhone: '+22997000001',
    }),
  /Client agence introuvable/
);
db.prepare(
  'INSERT INTO agency_clients (id, owner_user_id, name, company_name, country_code, city, currency, share_token, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
).run(lcClientId, lcOwnerId, 'Client Test LC', `Client Test LC ${suffix}`, 'BJ', 'Cotonou', 'XOF', `share-${suffix}`, 'active', now, now);
const biz = upsertBusiness({
  ownerUserId: lcOwnerId,
  clientId: lcClientId,
  businessName: `Boutique Test ${suffix}`,
  city: 'Cotonou',
  countryCode: 'BJ',
  whatsappPhone: '+22997000001',
  currency: 'XOF',
  status: 'published',
  affiliateEnabled: true,
  affiliateDefaultBps: 1500, // 15%
});
assert.equal(biz.clientId, lcClientId, 'Storefront must preserve Agency clientId');
assert.equal(biz.affiliateEnabled, true, 'Storefront must enable local affiliation');
assert.equal(biz.affiliateDefaultBps, 1500, 'Storefront must store affiliateDefaultBps');

const scopedList = listUserBusinesses(lcOwnerId, lcClientId);
assert.equal(scopedList.length, 1, 'Agency client filter must return the linked storefront');

const prod = addBusinessProduct({
  businessId: biz.id,
  ownerUserId: lcOwnerId,
  title: 'Sneakers Pro',
  priceMinor: 20000,
  currency: 'XOF',
  affiliateCommissionBps: 1000, // 10% override
});

const affOffers = getPublicAffiliateStorefronts('BJ', 20);
assert.ok(
  affOffers.some((s) => s.id === biz.id),
  'Public affiliate discovery must expose published affiliate-enabled storefronts'
);

recordBusinessFallbackImpression(biz.id);
recordBusinessFallbackImpression(biz.id);
const bizAfterFallback = listUserBusinesses(lcOwnerId, lcClientId)[0];
assert.equal(
  bizAfterFallback.fallbackImpressionsCount,
  2,
  'recordBusinessFallbackImpression must increment fallback_impressions_count'
);

const { order, whatsappUrl } = createBusinessOrderOrLead({
  slug: biz.slug,
  productId: prod.id,
  customerName: 'Jean Test',
  quantity: 2,
  sourceCampaignId: camp.id,
  affiliateRef: 'PUB-TEST99',
});
assert.ok(order.verificationCode.startsWith('WA-'), 'Order must generate a [WA-XXXX] verification code');
assert.ok(whatsappUrl && whatsappUrl.includes('PUB-TEST99'), 'WhatsApp URL must include partner affiliate ref');
assert.equal(order.affiliateCommissionMinor, 4000, '10% override on 40000 must equal 4000');

const confirmed = updateBusinessOrderStatus({
  orderId: order.id,
  ownerUserId: lcOwnerId,
  status: 'confirmed_sale',
  confirmedAmountMinor: 50000,
});
assert.equal(confirmed.affiliateCommissionMinor, 5000, 'Confirmed amount 50000 at 10% override must recompute commission to 5000');

const affSummary = getBusinessAffiliateSummary(biz.id);
assert.equal(affSummary.confirmedOrders, 1, 'Affiliate summary must count confirmed order');
assert.equal(affSummary.totalCommissionMinor, 5000, 'Affiliate summary must total confirmed commission');

const roas = getBusinessRoasSummary(biz.id);
assert.equal(roas.totalConfirmedOrders, 1, 'ROAS summary must count confirmed sale');
assert.equal(roas.totalConfirmedRevenueMinor, 50000, 'ROAS summary must sum confirmed revenue');
assert.ok(roas.byCampaign.some((c) => c.campaignId === camp.id), 'ROAS must attribute order to source web campaign');

const advisorReply = evaluateAdvisorMessage({
  userMessage: 'Explique-moi le rôle de Local Commerce et s’il est en concurrence avec les campagnes Social ou Sites Web',
  conversationHistory: [],
  userRole: 'agency',
  userId: lcOwnerId,
});
assert.equal(advisorReply.matchedTopic, 'local_commerce_hub', 'Advisor must route Local Commerce questions to local_commerce_hub');
assert.ok(
  advisorReply.reply.includes('WA-XXXX') && advisorReply.reply.includes('50'),
  'Advisor must explain [WA-XXXX] ROAS and recall live confirmed revenue from DB'
);
assert.ok(
  advisorReply.reply.includes('2 vue(s) bonus Fallback Web'),
  'Advisor must recall live Fallback Web bonus views from DB'
);
console.log('✅ 15. Local Commerce Hub (Agency clientId, Affiliation, Fallback Web, ROAS, Advisor live recall) verified');

// 16. Payout modes (manual & auto_wallet), Admin override, Public HTML commission privacy, Publisher Hub & Map domainScope
const lcPubUserId = createTestUser('publisher', 'lc_aff_pub');
const lcPubRef = buildPublisherAffiliateRef(lcPubUserId);
const lcPubOtherId = createTestUser('publisher', 'lc_aff_other');
depositToAdvertiserWallet({
  userId: lcOwnerId,
  currency: 'XOF',
  amountMinor: 100000,
  idempotencyKey: `lc_aff_fund_${suffix}`,
  paymentId: `pay_${suffix}`,
  description: 'Fund owner wallet for auto affiliate payout test',
});

// Public HTML must NEVER display commission rate / affiliate note
const pubStoreHtml = renderLocalStorefrontHtml('https://whatsads.test', biz.slug) || '';
assert.ok(pubStoreHtml.includes(biz.businessName), 'Public storefront HTML must render business name');
assert.ok(!/commission/i.test(pubStoreHtml), 'Public storefront HTML must NEVER leak affiliate commission info');

// Manual payout flow on Test 15 confirmed order
assert.equal(confirmed.affiliatePayoutStatus, 'pending_manual', 'Default manual mode must mark confirmed commission pending_manual');
const paidManual = settleBusinessOrderAffiliatePayout({
  orderId: order.id,
  actorUserId: lcOwnerId,
  mode: 'manual',
});
assert.equal(paidManual.affiliatePayoutStatus, 'paid_manual', 'Manual payout must mark order paid_manual');

// Admin switches storefront to auto_wallet + attributionDays + note
const adminList = listAllBusinessesForAdmin(100);
assert.ok(adminList.some((r) => r.id === biz.id), 'Admin list must expose all storefronts');
const switchedBiz = adminUpdateBusinessAffiliateConfig({
  businessId: biz.id,
  affiliatePayoutMode: 'auto_wallet',
  affiliateAttributionDays: 14,
  affiliateNote: 'Livraison Cotonou uniquement',
});
assert.equal(switchedBiz.affiliatePayoutMode, 'auto_wallet', 'Admin override must switch payout mode to auto_wallet');
assert.equal(switchedBiz.affiliateAttributionDays, 14, 'Admin override must update attribution days');

// Track affiliate storefront view & confirm auto-wallet order
recordBusinessEvent({
  businessId: biz.id,
  eventType: 'local_store_view',
  affiliateRef: lcPubRef,
  countryCode: 'BJ',
  city: 'Cotonou',
});
const { order: autoOrder } = createBusinessOrderOrLead({
  slug: biz.slug,
  productId: prod.id,
  customerName: 'Marie Auto',
  quantity: 1,
  affiliateRef: lcPubRef,
});
const autoConfirmed = updateBusinessOrderStatus({
  orderId: autoOrder.id,
  ownerUserId: lcOwnerId,
  status: 'confirmed_sale',
  confirmedAmountMinor: 20000,
});
assert.equal(autoConfirmed.affiliateCommissionMinor, 2000, '10% override on 20000 must equal 2000');
assert.equal(autoConfirmed.affiliatePayoutStatus, 'paid_wallet', 'auto_wallet mode must settle commission directly via wallet');
assert.ok(autoConfirmed.affiliatePaidAt, 'auto_wallet payout must stamp affiliatePaidAt');
assert.ok(autoConfirmed.affiliatePayoutTxId, 'auto_wallet payout must link ledger transaction ID');

// Verify Publisher Affiliate Dashboard exposes commission % + productRates + exact KPIs
const pubDash = getPublisherAffiliateDashboard(lcPubUserId, 'BJ');
assert.equal(pubDash.refCode, lcPubRef);
const myOffer = pubDash.offers.find((o) => o.id === biz.id);
assert.ok(myOffer, 'Publisher dashboard must include storefront');
assert.equal(myOffer.commissionPercent, 15, 'Publisher card must show default 15% commission');
assert.equal(myOffer.payoutMode, 'auto_wallet', 'Publisher card must show auto_wallet mode');
assert.equal(myOffer.attributionDays, 14, 'Publisher card must show attributionDays');
assert.equal(myOffer.affiliateNote, 'Livraison Cotonou uniquement', 'Publisher card must show partner note');
assert.equal(myOffer.productRates.length, 1, 'Publisher card must show custom per-product rate');
assert.equal(myOffer.productRates[0].commissionPercent, 10, 'Publisher card must show exact 10% custom rate');
assert.equal(myOffer.myPaidCommissionMinor, 2000, 'Publisher card must show 2000 XOF paid commission');
assert.ok(myOffer.myViews >= 1, 'Publisher card must count attributed views');
assert.equal(pubDash.totals.confirmedSales, 1, 'Publisher dashboard totals must count confirmed sale');

// WorldTrafficMap domainScope: 'local_commerce' scoping by role
const ownerMap = getWorldTrafficAnalytics({
  userId: lcOwnerId,
  role: 'agency',
  domainScope: 'local_commerce',
  clientId: lcClientId,
});
assert.ok(
  (ownerMap.domainSummary?.local_commerce ?? 0) >= 3,
  'Agency map must show local_commerce events for linked clientId'
);
assert.ok(ownerMap.liveEvents.some((e) => e.campaignId === biz.id), 'Agency map must list storefront events');

const pubMap = getWorldTrafficAnalytics({
  userId: lcPubUserId,
  role: 'publisher',
  domainScope: 'local_commerce',
});
assert.ok((pubMap.domainSummary?.local_commerce ?? 0) >= 1, 'Publisher map must show own attributed affiliate events');

const otherPubMap = getWorldTrafficAnalytics({
  userId: lcPubOtherId,
  role: 'publisher',
  domainScope: 'local_commerce',
});
assert.equal(
  otherPubMap.domainSummary?.local_commerce ?? 0,
  0,
  'Other publisher must NOT see another publisher affiliate traffic on map'
);
console.log('✅ 16. Payout modes (manual + auto_wallet), Admin override, commission privacy, Publisher Hub & Map local_commerce scoping verified');

// 17. Delivery & Pickup config, Quick initialProducts with options, hybrid HTML + WhatsApp Mini-Cart + threshold
const quickBiz = upsertBusiness({
  ownerUserId: lcOwnerId,
  businessName: 'Boutique Express Cotonou',
  category: 'Mode & Chaussures',
  city: 'Cotonou',
  countryCode: 'BJ',
  currency: 'XOF',
  whatsappPhone: '+2290197001122',
  deliveryMode: 'both',
  deliveryFeeMinor: 1000,
  deliveryFreeThresholdMinor: 25000,
  deliveryDelayLabel: '30-45 min',
  deliveryZonesText: 'Cotonou & Calavi',
  pickupAddressNote: 'Retrait gratuit Ganhi',
  affiliateEnabled: true,
  affiliateDefaultBps: 1000,
  initialProducts: [
    {
      title: 'Sneakers Urban',
      description: 'Semelle confortable',
      priceMinor: 15000,
      comparePriceMinor: 19000,
      options: [{ name: 'Taille', choices: ['M', 'L'] }],
      deliveryNote: 'Livré en 30 min',
      isFeatured: true,
    },
    {
      title: 'Sac Cuir Atelier',
      description: 'Cuir véritable cousu main',
      priceMinor: 12000,
      options: [{ name: 'Couleur', choices: ['Noir', 'Marron'] }],
      deliveryNote: 'Dispo aujourd’hui',
      isFeatured: true,
    },
    {
      title: 'Casquette Classique',
      priceMinor: 5000,
      isFeatured: false,
    },
    {
      title: 'Ceinture Tressée',
      priceMinor: 4500,
      isFeatured: false,
    },
    {
      title: 'T-Shirt Coton',
      priceMinor: 6000,
      isFeatured: false,
    },
  ],
});
assert.equal(quickBiz.deliveryMode, 'both');
assert.equal(quickBiz.deliveryFeeMinor, 1000);
assert.equal(quickBiz.deliveryFreeThresholdMinor, 25000);

const quickProds = listUserBusinesses(lcOwnerId).find((b) => b.id === quickBiz.id);
assert.ok(quickProds, 'Quick business must be listed for owner');
// Fetch products via addBusinessProduct / listBusinessProducts? Let's verify via rendered HTML & orders using DB query
const quickProductRows = db
  .prepare('SELECT id, title, price_minor, is_featured FROM business_products WHERE business_id = ? ORDER BY sort_order ASC')
  .all(quickBiz.id) as Array<{ id: string; title: string; price_minor: number; is_featured: number }>;
assert.equal(quickProductRows.length, 5, 'All 5 initialProducts must be persisted on business creation');

const pSneakers = quickProductRows.find((r) => r.title === 'Sneakers Urban')!;
const pSac = quickProductRows.find((r) => r.title === 'Sac Cuir Atelier')!;
const pCap = quickProductRows.find((r) => r.title === 'Casquette Classique')!;

// Update product featured flag
const toggled = updateBusinessProduct({
  productId: pCap.id,
  ownerUserId: lcOwnerId,
  isFeatured: true,
});
assert.ok(toggled && toggled.isFeatured === true, 'updateBusinessProduct must toggle isFeatured');

// Single-product delivery order (< 25000 free threshold => +1000 delivery fee)
const singleDelivery = createBusinessOrderOrLead({
  slug: quickBiz.slug,
  productId: pSneakers.id,
  selectedOptions: { Taille: 'L' },
  fulfillmentMode: 'delivery',
  deliveryAddress: 'Haie Vive',
  quantity: 1,
});
assert.equal(singleDelivery.order.declaredAmountMinor, 16000, '15000 item + 1000 delivery fee must equal 16000');
assert.ok(singleDelivery.whatsappUrl?.includes('Taille'), 'Single WhatsApp link must include selected option');

// Multi-item mini-cart order (15000 + 12000 = 27000 >= 25000 => free delivery!) + affiliateRef
const cartOrder = createBusinessOrderOrLead({
  slug: quickBiz.slug,
  items: [
    { productId: pSneakers.id, quantity: 1, selectedOptions: { Taille: 'M' } },
    { productId: pSac.id, quantity: 1, selectedOptions: { Couleur: 'Noir' } },
  ],
  fulfillmentMode: 'delivery',
  deliveryAddress: 'Akpakpa',
  affiliateRef: lcPubRef,
});
assert.equal(cartOrder.order.declaredAmountMinor, 27000, 'Mini-cart >= 25000 threshold must apply 0 delivery fee');
assert.equal(cartOrder.order.affiliateCommissionMinor, 2700, '10% commission on 27000 subtotal must equal 2700');
assert.ok(
  cartOrder.whatsappUrl?.includes('Sneakers') && cartOrder.whatsappUrl?.includes('Sac') && cartOrder.whatsappUrl?.includes(cartOrder.order.verificationCode),
  'Multi-item WhatsApp URL must contain both products and verification code'
);

// Public HTML checks: hybrid direct strip, delivery pills, option buttons, checkout cart btn, AND zero commission leakage
const hybridHtml = renderLocalStorefrontHtml('https://whatsads.test', quickBiz.slug) || '';
assert.ok(hybridHtml.includes('Sélection en direct'), 'Hybrid storefront with >4 products must render direct featured strip');
assert.ok(hybridHtml.includes('data-opt-name="Taille"'), 'Public HTML must render interactive option buttons');
assert.ok(hybridHtml.includes('checkout-cart-btn'), 'Public HTML must include WhatsApp mini-cart checkout button');
assert.ok(hybridHtml.includes('Offerte dès'), 'Public HTML must show free delivery threshold banner');
assert.ok(!/commission/i.test(hybridHtml), 'Hybrid storefront HTML must NEVER leak commission text');
console.log('✅ 17. Quick initialProducts, options, delivery/pickup rules, hybrid HTML & WhatsApp mini-cart verified');

// 18. Audit Regression Checks: Full Product Edit, Uppercase AffiliateRef, Commission Excludes Delivery Fee on Amount Adjustment, LocalStorage Attribution & Product View Tracking
const fullEdited = updateBusinessProduct({
  productId: pCap.id,
  ownerUserId: lcOwnerId,
  itemType: 'offer',
  title: 'Casquette Collector Edition',
  description: 'Broderie premium Cotonou',
  priceMinor: 7500,
  comparePriceMinor: 9500,
  options: [{ name: 'Couleur', choices: ['Noir', 'Vert'] }],
  deliveryNote: 'Retrait express',
  affiliateCommissionBps: 2000,
  isFeatured: true,
});
assert.ok(fullEdited, 'Full updateBusinessProduct must return updated product');
assert.equal(fullEdited.title, 'Casquette Collector Edition');
assert.equal(fullEdited.priceMinor, 7500);
assert.equal(fullEdited.comparePriceMinor, 9500);
assert.equal(fullEdited.affiliateCommissionBps, 2000);
assert.equal(fullEdited.deliveryNote, 'Retrait express');
assert.equal(fullEdited.options?.[0]?.name, 'Couleur');

const lowerRefOrder = createBusinessOrderOrLead({
  slug: quickBiz.slug,
  productId: pSneakers.id,
  fulfillmentMode: 'delivery',
  deliveryAddress: 'Fidjrossè',
  quantity: 1,
  affiliateRef: '  pub-lower99 ',
});
assert.equal(lowerRefOrder.order.affiliateRef, 'PUB-LOWER99', 'affiliateRef must normalize to uppercase');
assert.equal(lowerRefOrder.order.declaredAmountMinor, 16000, '15000 item + 1000 delivery fee = 16000');

// Merchant adjusts confirmed total to 21000 (20000 goods + 1000 delivery fee) -> 10% commission = 2000 (NOT 2100!)
const adjustedConfirmed = updateBusinessOrderStatus({
  orderId: lowerRefOrder.order.id,
  ownerUserId: lcOwnerId,
  status: 'confirmed_sale',
  confirmedAmountMinor: 21000,
});
assert.equal(adjustedConfirmed.declaredAmountMinor, 21000);
assert.equal(
  adjustedConfirmed.affiliateCommissionMinor,
  2000,
  'Commission must be calculated on goods subtotal excluding deliveryFeeAppliedMinor (21000 - 1000 = 20000 * 10% = 2000)'
);

const auditHtml = renderLocalStorefrontHtml('https://whatsads.test', quickBiz.slug) || '';
assert.ok(auditHtml.includes('wa_aff_'), 'Public storefront HTML must persist ?ref= in localStorage');
assert.ok(auditHtml.includes('local_product_view'), 'Public storefront HTML must emit local_product_view on product interactions');
assert.ok(!/commission/i.test(auditHtml), 'Public storefront HTML must NEVER leak commission text');
console.log('✅ 18. Full product update, uppercase affiliateRef, delivery-fee-excluded commission, and localStorage attribution verified');

// 19. Mini-Google Explorer (/explorer), natural-language search, privacy, Ghost SEO clusters, cross-discovery & conversational chat
const expSearch = searchPublicLocalCommerce({ q: 'casquette promo', limit: 10 });
assert.ok(expSearch.products.some((p) => p.title.includes('Casquette Collector Edition')), 'Explorer search must find matching product by keyword + promo intent');
assert.ok(expSearch.parsedIntent.wantsPromo === true, 'Natural-language query must parse wantsPromo');
const serializedExp = JSON.stringify(expSearch);
assert.ok(!/affiliateDefaultBps|affiliate_default_bps|commissionPercent|affiliateCommissionBps/i.test(serializedExp), 'Public search MUST NEVER leak affiliate commission rates');

const sparseSearch = searchPublicLocalCommerce({ q: 'introuvable_xyz_9999', country: 'BJ', limit: 6 });
assert.equal(sparseSearch.businesses.length, 0);
assert.equal(sparseSearch.isSparseLocalResult, true, 'Sparse query must set isSparseLocalResult');
assert.ok(Array.isArray(sparseSearch.fallbackBusinesses), 'Sparse query must include fallbackBusinesses array');

const compBiz = getComplementaryLocalBusinesses(quickBiz.id, quickBiz.countryCode, quickBiz.city, quickBiz.category, 3);
assert.ok(
  compBiz.every((c) => c.id !== quickBiz.id && c.category.toLowerCase() !== quickBiz.category.toLowerCase()),
  'Complementary cross-discovery must NEVER show direct competitors or self'
);

const ghostClusters = getGhostSeoExplorerClusters(3);
assert.ok(ghostClusters.every((cl) => cl.count >= 3), 'Ghost SEO clusters must strictly enforce >= 3 published businesses');

const explorerHtml = renderLocalExplorerHtml({ baseUrl: 'https://whatsads.test', q: 'casquette' });
assert.ok(explorerHtml.includes('CollectionPage') && explorerHtml.includes('ItemList'), 'Explorer SSR HTML must expose Schema.org CollectionPage + ItemList');
assert.ok(explorerHtml.includes('Casquette Collector Edition'), 'Explorer SSR HTML must pre-render matching product');
assert.ok(!/affiliate_default_bps|commissionPercent/i.test(explorerHtml), 'Explorer SSR HTML must NEVER leak affiliate rates');

const chatExplorerEval = evaluateAdvisorMessage({
  userMessage: 'Je cherche une casquette promo à Cotonou',
  conversationHistory: [],
  userRole: 'visitor',
});
assert.equal(chatExplorerEval.matchedTopic, 'local_explorer_search', 'Chat advisor must route discovery queries to local_explorer_search');
assert.ok(chatExplorerEval.reply.includes('/explorer?q='), 'Chat advisor reply must link to /explorer');
console.log('✅ 19. Mini-Google /explorer search, zero affiliate leakage, anti-empty-city fallback, cross-discovery, Ghost SEO & chat integration verified');

// 20. Geniis ↔ WhatsAds Local Storefronts Bridge (Prepare -> Hosted Modal Submit -> Sync GET -> 1-Click Boost)
ensureGeniisBridgeClientSeeded();
const bridgeApp = express();
bridgeApp.use(express.json({ limit: '1mb' }));
bridgeApp.use('/api/v1/bridge', bridgeRouter);

const bridgeServer = http.createServer(bridgeApp);
await new Promise<void>((resolve) => bridgeServer.listen(0, '127.0.0.1', () => resolve()));

try {
  const addr = bridgeServer.address() as { port: number };
  const bridgeBase = `http://127.0.0.1:${addr.port}/api/v1/bridge`;
  const bridgeUserId = createTestUser('advertiser', 'geniis-store-owner');

  const { rawToken: sessionRaw, tokenHash: sessionHash } = generateSessionToken();
  db.prepare(`
    INSERT INTO sessions (id, user_id, token_hash, device_label, mfa_verified, expires_at, created_at)
    VALUES (?, ?, ?, 'Bridge Test Runner', 1, ?, ?)
  `).run(randomUUID(), bridgeUserId, sessionHash, new Date(Date.now() + 86_400_000).toISOString(), now);

  const limitedToken = issueBridgeTokenPair({
    clientId: GENIIS_BRIDGE_CLIENT_ID,
    userId: bridgeUserId,
    scopes: ['campaigns:read'],
  });
  const deniedPrepareRes = await fetch(`${bridgeBase}/geniis/storefronts/prepare`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${limitedToken.access_token}`,
    },
    body: JSON.stringify({ businessName: 'Boutique Refusée' }),
  });
  assert.equal(deniedPrepareRes.status, 403, 'Token without storefronts:write scope must be rejected with 403');

  const fullToken = issueBridgeTokenPair({
    clientId: GENIIS_BRIDGE_CLIENT_ID,
    userId: bridgeUserId,
    scopes: ['storefronts:read', 'storefronts:write', 'campaigns:read', 'campaigns:write'],
  });

  const extBizId = `geniis_biz_${suffix}`;
  const prepareRes = await fetch(`${bridgeBase}/geniis/storefronts/prepare`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${fullToken.access_token}`,
    },
    body: JSON.stringify({
      externalBusinessId: extBizId,
      geniisOrganizationId: 'org_geniis_demo',
      businessName: 'Atelier Kofi Couture',
      category: 'Mode & Beauté',
      city: 'Cotonou',
      countryCode: 'BJ',
      whatsappPhone: '+2290197001122',
      tagline: 'Tenues sur mesure en 48h',
      initialProducts: [
        { title: 'Ensemble Bazin Royal', priceMinor: 35000, itemType: 'product' },
      ],
    }),
  });
  assert.equal(prepareRes.status, 201, 'POST /geniis/storefronts/prepare must return 201');
  const prepared = (await prepareRes.json()) as {
    intentId: string;
    storefrontPopupUrl: string;
    existingBusinessId: string | null;
  };
  assert.ok(prepared.intentId, 'prepare must return intentId');
  assert.equal(prepared.existingBusinessId, null);
  assert.ok(
    prepared.storefrontPopupUrl.includes(`/bridge/storefront/new?intent=${prepared.intentId}`),
    'prepare must return /bridge/storefront/new?intent= URL'
  );

  const intentGetRes = await fetch(`${bridgeBase}/storefront/intents/${prepared.intentId}`, {
    headers: { Authorization: `Bearer ${sessionRaw}` },
  });
  assert.equal(intentGetRes.status, 200, 'GET /storefront/intents/:intentId must succeed for owning user');
  const intentDetail = (await intentGetRes.json()) as {
    intent: { status: string; payload: { businessName: string; externalBusinessId: string } };
    existingBusiness: unknown;
  };
  assert.equal(intentDetail.intent.status, 'pending_storefront');
  assert.equal(intentDetail.intent.payload.businessName, 'Atelier Kofi Couture');
  assert.equal(intentDetail.intent.payload.externalBusinessId, extBizId);
  assert.equal(intentDetail.existingBusiness, null);

  const submitStoreRes = await fetch(`${bridgeBase}/storefront/intents/${prepared.intentId}/submit`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${sessionRaw}`,
    },
    body: JSON.stringify({
      businessName: 'Atelier Kofi Couture Cotonou',
      category: 'Mode & Beauté',
      city: 'Cotonou',
      countryCode: 'BJ',
      whatsappPhone: '+2290197001122',
      deliveryMode: 'both',
      deliveryFeeMinor: 1000,
      initialProducts: [
        { title: 'Ensemble Bazin Royal', priceMinor: 35000, itemType: 'product', isFeatured: true },
      ],
    }),
  });
  assert.equal(submitStoreRes.status, 201, 'POST /storefront/intents/:intentId/submit must create business with 201');
  const submitted = (await submitStoreRes.json()) as {
    business: { id: string; slug: string; businessName: string; socialLinks: Record<string, string> };
    products: Array<{ id: string; title: string }>;
    publicUrl: string;
    externalBusinessId: string;
    intentStatus: string;
  };
  assert.equal(submitted.intentStatus, 'submitted');
  assert.equal(submitted.externalBusinessId, extBizId);
  assert.equal(submitted.business.socialLinks.geniis_business_id, extBizId);
  assert.ok(submitted.publicUrl.includes(`/vitrine/${submitted.business.slug}`));
  assert.equal(submitted.products.length, 1);

  // Repeat prepare with same externalBusinessId -> detects existingBusinessId (no duplicates)
  const repeatPrepareRes = await fetch(`${bridgeBase}/geniis/storefronts/prepare`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${fullToken.access_token}`,
    },
    body: JSON.stringify({
      externalBusinessId: extBizId,
      businessName: 'Atelier Kofi Couture',
    }),
  });
  assert.equal(repeatPrepareRes.status, 201);
  const repeatPrepared = (await repeatPrepareRes.json()) as { existingBusinessId: string | null; existingSlug: string | null };
  assert.equal(repeatPrepared.existingBusinessId, submitted.business.id, 'Repeat prepare must link existing storefront');
  assert.equal(repeatPrepared.existingSlug, submitted.business.slug);

  // List storefronts from Geniis
  const listStoresRes = await fetch(
    `${bridgeBase}/geniis/storefronts?externalBusinessId=${encodeURIComponent(extBizId)}`,
    { headers: { Authorization: `Bearer ${fullToken.access_token}` } }
  );
  assert.equal(listStoresRes.status, 200);
  const listStoresData = (await listStoresRes.json()) as {
    storefronts: Array<{
      id: string;
      slug: string;
      productCount: number;
      stats30d: { views: number; clicks: number; ordersConfirmed: number; revenueMinor: number };
      roas: { totalConfirmedOrders: number };
    }>;
  };
  assert.equal(listStoresData.storefronts.length, 1);
  assert.equal(listStoresData.storefronts[0].id, submitted.business.id);
  assert.equal(listStoresData.storefronts[0].productCount, 1);
  assert.equal(typeof listStoresData.storefronts[0].stats30d.views, 'number');
  assert.equal(typeof listStoresData.storefronts[0].stats30d.clicks, 'number');

  // Boost storefront directly from Geniis via prepare-campaign + storefrontSlug
  const boostRes = await fetch(`${bridgeBase}/geniis/prepare-campaign`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${fullToken.access_token}`,
    },
    body: JSON.stringify({
      title: 'Boost Atelier Kofi Couture',
      channelType: 'whatsapp_status',
      billingModel: 'CPV',
      storefrontSlug: submitted.business.slug,
      targetCountries: ['BJ'],
      geniisOrganizationId: 'org_geniis_demo',
    }),
  });
  assert.equal(boostRes.status, 201, 'prepare-campaign with storefrontSlug must return 201');
  const boostPrepared = (await boostRes.json()) as { intentId: string; checkoutUrl: string };
  assert.ok(boostPrepared.checkoutUrl.includes(`/bridge/checkout?intent=${boostPrepared.intentId}`));
  const boostIntentRow = db
    .prepare('SELECT payload_json FROM bridge_checkout_intents WHERE id = ?')
    .get(boostPrepared.intentId) as { payload_json: string };
  const boostPayload = JSON.parse(boostIntentRow.payload_json) as {
    creative: { destinationUrl: string; ctaText: string };
  };
  assert.ok(
    boostPayload.creative.destinationUrl.includes(`/vitrine/${submitted.business.slug}`),
    'Boost campaign creative destinationUrl must point to /vitrine/:slug'
  );
  assert.equal(boostPayload.creative.ctaText, 'Commander sur WhatsApp');
  console.log('✅ 20. Geniis ↔ WhatsAds Local Storefronts Bridge (Prepare, Modal Submit, Sync GET & 1-Click Boost) verified');
} finally {
  await new Promise<void>((resolve) => bridgeServer.close(() => resolve()));
}

const ledgerCheck = verifyLedgerIntegrity();
assert.equal(ledgerCheck.balanced, true, 'Ledger must remain balanced after Web Ads tests');
console.log('🎉 All Web Ads & SEO tests passed!');



