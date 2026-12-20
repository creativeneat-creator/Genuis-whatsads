import './testEnvSetup.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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

const ledgerCheck = verifyLedgerIntegrity();
assert.equal(ledgerCheck.balanced, true, 'Ledger must remain balanced after Web Ads tests');
console.log('🎉 All Web Ads & SEO tests passed!');

