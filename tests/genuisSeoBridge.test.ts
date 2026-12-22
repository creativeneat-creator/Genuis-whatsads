import './testEnvSetup.ts';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import http from 'node:http';
import express from 'express';
import { getDb } from '../server/db/client.ts';
import { runMigrations } from '../server/db/migrations.ts';
import { seedReferenceData } from '../server/db/seed.ts';
import {
  GENIIS_BRIDGE_CLIENT_ID,
  resolveGenuisSeoBaseUrl,
  signGenuisSeoHandshakeToken,
  verifyGenuisSeoHandshakeToken,
  verifyInboundGeniisHmacSignature,
} from '../server/modules/bridge/geniisBridge.service.ts';
import {
  getCanonicalAssetByIdOrSiteId,
  isTrackableExternalWebUrl,
  recordInboundSeoEvent,
  registerOrUpdateCanonicalAsset,
} from '../server/modules/asset-registry/assetRegistry.service.ts';
import {
  listUserBusinesses,
  upsertBusiness,
} from '../server/modules/local-commerce/localCommerce.service.ts';
import {
  listPublisherWebsites,
  registerPublisherWebsite,
} from '../server/modules/web-ads/webAds.service.ts';
import { v2BridgeAssetsRouter } from '../server/routes/v2Core.routes.ts';

function signBody(body: string, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(body, 'utf8').digest('hex')}`;
}

async function runTests() {
  const testSecret = 'unit-test-geniis-webhook-secret-9999';
  process.env.GENIIS_WEBHOOK_SECRET = testSecret;
  process.env.OAUTH_BRIDGE_JWT_SECRET = 'unit-test-bridge-jwt-secret-888888';

  runMigrations();
  seedReferenceData();
  const db = getDb();

  // Create test user
  const userId = randomUUID();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO users (id, email, password_hash, role, full_name, country_code, email_verified, created_at, updated_at)
    VALUES (?, ?, 'hash', 'advertiser', 'Marchand Test SEO', 'BJ', 1, ?, ?)
  `).run(userId, `seo-${userId.slice(0, 6)}@whatsads.test`, now, now);

  // 1. Fail-closed HMAC verification
  const payloadStr = JSON.stringify({ event_type: 'seo.audit.completed' });
  assert.equal(
    verifyInboundGeniisHmacSignature({
      rawBody: payloadStr,
      signatureHeader: undefined,
      clientId: GENIIS_BRIDGE_CLIENT_ID,
      requireSignature: true,
    }),
    false,
    'Missing signature must fail closed when requireSignature is true'
  );
  assert.equal(
    verifyInboundGeniisHmacSignature({
      rawBody: payloadStr,
      signatureHeader: 'sha256=deadbeef',
      clientId: GENIIS_BRIDGE_CLIENT_ID,
      requireSignature: true,
    }),
    false,
    'Malformed signature must be rejected'
  );
  assert.equal(
    verifyInboundGeniisHmacSignature({
      rawBody: payloadStr,
      signatureHeader: signBody(payloadStr, 'wrong-secret'),
      clientId: GENIIS_BRIDGE_CLIENT_ID,
      requireSignature: true,
    }),
    false,
    'Wrong HMAC secret must be rejected'
  );
  assert.equal(
    verifyInboundGeniisHmacSignature({
      rawBody: payloadStr,
      signatureHeader: signBody(payloadStr, testSecret),
      clientId: GENIIS_BRIDGE_CLIENT_ID,
      requireSignature: true,
    }),
    true,
    'Valid HMAC signature must pass'
  );

  // 2. Trackable external URL filter
  assert.equal(isTrackableExternalWebUrl('https://maboutique-benin.com/promo', 'https://whatsads.onrender.com'), true);
  assert.equal(isTrackableExternalWebUrl('https://wa.me/22997000000', 'https://whatsads.onrender.com'), false);
  assert.equal(isTrackableExternalWebUrl('https://api.whatsapp.com/send?phone=22997', 'https://whatsads.onrender.com'), false);
  assert.equal(isTrackableExternalWebUrl('https://t.me/moncanal', 'https://whatsads.onrender.com'), false);
  assert.equal(isTrackableExternalWebUrl('https://whatsads.onrender.com/vitrine/ma-boutique', 'https://whatsads.onrender.com'), false);
  assert.equal(isTrackableExternalWebUrl('https://example.com', 'https://whatsads.onrender.com'), false);
  assert.equal(isTrackableExternalWebUrl('javascript:alert(1)', 'https://whatsads.onrender.com'), false);

  // 3. Local store auto-registration + inbound SEO snapshot enrichment
  const biz = upsertBusiness({
    ownerUserId: userId,
    businessName: 'Atelier Kente Cotonou',
    category: 'Mode',
    city: 'Cotonou',
    countryCode: 'BJ',
    whatsappPhone: '+22997112233',
    status: 'published',
    publicBaseUrl: 'https://whatsads.onrender.com',
  });
  assert.ok(biz.canonicalAssetId, 'Storefront must have a canonical asset ID');
  const bizAsset = getCanonicalAssetByIdOrSiteId(biz.canonicalAssetId!);
  assert.ok(bizAsset, 'Canonical asset row must exist for storefront');
  assert.equal(bizAsset!.metadata.whatsappPhone, '+22997112233', 'Public business whatsappPhone should be synced in metadata');

  const auditRes = recordInboundSeoEvent({
    eventType: 'seo.audit.completed',
    canonicalAssetIdOrSiteId: bizAsset!.canonicalSiteId,
    idempotencyKey: 'idem-audit-store-1',
    payload: {
      overall_score: 120, // should clamp to 100
      page_speed_score: 88,
      mobile_friendly: true,
      indexed_pages: 14,
      critical_issues: 1,
      warning_issues: 2,
      top_keywords: ['kente cotonou', 'pagne benin', ''],
      genuis_dashboard_url: 'javascript:alert(1)', // must be sanitized to null
    },
  });
  assert.equal(auditRes.seoSyncStatus, 'synced');
  assert.equal(auditRes.seoSnapshot?.overallScore, 100);
  assert.equal(auditRes.seoSnapshot?.pageSpeedScore, 88);
  assert.equal(auditRes.seoSnapshot?.mobileFriendly, true);
  assert.equal(auditRes.seoSnapshot?.indexedPages, 14);
  assert.equal(auditRes.seoSnapshot?.issuesCount, 3);
  assert.deepEqual(auditRes.seoSnapshot?.topKeywords, ['kente cotonou', 'pagne benin']);
  assert.equal(auditRes.seoSnapshot?.genuisDashboardUrl, null, 'Unsafe dashboard URL must be rejected');

  // Idempotency check
  const dupRes = recordInboundSeoEvent({
    eventType: 'seo.audit.completed',
    canonicalAssetIdOrSiteId: bizAsset!.canonicalSiteId,
    idempotencyKey: 'idem-audit-store-1',
    payload: { overall_score: 91 },
  });
  assert.equal(dupRes.eventId, auditRes.eventId, 'Duplicate idempotency key must reuse event ID');

  // Verify issue & recommendation increment counts
  const recRes = recordInboundSeoEvent({
    eventType: 'seo.recommendation.created',
    canonicalAssetIdOrSiteId: bizAsset!.id, // internal ID resolution
    payload: {
      title: 'Ajouter balises alt aux photos produits',
      genuis_dashboard_url: 'https://seo.genuis.app/sites/wa_store_1',
    },
  });
  assert.equal(recRes.seoSnapshot?.recommendationsCount, 1);
  assert.equal(recRes.seoSnapshot?.genuisDashboardUrl, 'https://seo.genuis.app/sites/wa_store_1');

  const userBusinesses = listUserBusinesses(userId);
  assert.equal(userBusinesses.length, 1);
  assert.equal(userBusinesses[0].canonicalSiteId, bizAsset!.canonicalSiteId);
  assert.equal(userBusinesses[0].seoSyncStatus, 'synced');
  assert.equal(userBusinesses[0].seoSnapshot?.overallScore, 91);

  // 4. Publisher website enrichment
  const site = registerPublisherWebsite({
    publisherUserId: userId,
    domain: 'actus-benin-seo-test.com',
    siteName: 'Actus Bénin Test',
    category: 'Média & Actualités',
    countryCode: 'BJ',
  });
  recordInboundSeoEvent({
    eventType: 'seo.audit.completed',
    canonicalAssetIdOrSiteId: site.canonicalAssetId!,
    payload: {
      overall_score: 76,
      page_speed_score: 81,
      top_keywords: ['actualite benin'],
    },
  });
  const pubList = listPublisherWebsites(userId);
  const enrichedSite = pubList.sites.find((s) => s.id === site.id);
  assert.ok(enrichedSite);
  assert.equal(enrichedSite!.seoSyncStatus, 'synced');
  assert.equal(enrichedSite!.seoSnapshot?.overallScore, 76);

  // 5. SSO handshake token round-trip + tamper + env URL validation
  delete process.env.GENUIS_SEO_APP_URL;
  delete process.env.GENIIS_SEO_APP_URL;
  assert.equal(resolveGenuisSeoBaseUrl(), null);
  process.env.GENUIS_SEO_APP_URL = 'http://evil-unencrypted.example';
  assert.equal(resolveGenuisSeoBaseUrl(), null);
  process.env.GENUIS_SEO_APP_URL = 'https://seo.genuis.app/some/path';
  assert.equal(resolveGenuisSeoBaseUrl(), 'https://seo.genuis.app');

  const signed = signGenuisSeoHandshakeToken({
    userId,
    role: 'advertiser',
    email: 'marchand@whatsads.test',
    fullName: 'Marchand Test SEO',
    countryCode: 'BJ',
    canonicalSiteId: bizAsset!.canonicalSiteId,
    assetKind: 'local_store',
    url: bizAsset!.url,
    label: bizAsset!.label,
    domain: bizAsset!.domain,
    ttlSeconds: 300,
  });
  const verified = verifyGenuisSeoHandshakeToken(signed.token);
  assert.ok(verified);
  assert.equal(verified!.sub, userId);
  assert.equal(verified!.canonicalSiteId, bizAsset!.canonicalSiteId);
  assert.equal(verifyGenuisSeoHandshakeToken(`${signed.token}tamper`), null);

  // 6. Landing page asset registration check
  const lpAsset = registerOrUpdateCanonicalAsset({
    canonicalSiteId: 'wa_lp_web_test01',
    assetKind: 'landing_page',
    ownerUserId: userId,
    label: 'Campagne Promo Noël',
    url: 'https://maboutique-benin.com/noel',
    countryCode: 'BJ',
    verificationStatus: 'pending',
    metadata: { source: 'web_campaign' },
  });
  assert.equal(lpAsset.assetKind, 'landing_page');

  // 7. HTTP test of v2BridgeAssetsRouter fail-closed HMAC routes
  const app = express();
  app.use(
    express.json({
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );
  app.use('/api/v1/bridge', v2BridgeAssetsRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // Missing HMAC must return 401
    const r1 = await fetch(`${baseUrl}/api/v1/bridge/assets/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event_type: 'seo.audit.completed', canonical_site_id: lpAsset.canonicalSiteId, payload: { overall_score: 64 } }),
    });
    assert.equal(r1.status, 401, 'POST /assets/events without HMAC must return 401');

    // Valid HMAC must update asset and return 200
    const evBody = JSON.stringify({
      event_type: 'seo.audit.completed',
      canonical_site_id: lpAsset.canonicalSiteId,
      payload: { overall_score: 64, indexed_pages: 3 },
    });
    const r2 = await fetch(`${baseUrl}/api/v1/bridge/assets/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-geniis-signature': signBody(evBody, testSecret),
      },
      body: evBody,
    });
    assert.equal(r2.status, 200);
    const r2Json = (await r2.json()) as { ok: boolean; seo_sync_status: string; seo_snapshot: { overallScore: number } };
    assert.equal(r2Json.ok, true);
    assert.equal(r2Json.seo_sync_status, 'synced');
    assert.equal(r2Json.seo_snapshot.overallScore, 64);

    // Handshake verify without HMAC must return 401
    const verifyBody = JSON.stringify({ token: signed.token });
    const r3 = await fetch(`${baseUrl}/api/v1/bridge/seo-handshake/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: verifyBody,
    });
    assert.equal(r3.status, 401, 'POST /seo-handshake/verify without HMAC must return 401');

    // Handshake verify with valid HMAC + valid token must return 200
    const r4 = await fetch(`${baseUrl}/api/v1/bridge/seo-handshake/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-geniis-signature': signBody(verifyBody, testSecret),
      },
      body: verifyBody,
    });
    assert.equal(r4.status, 200);
    const r4Json = (await r4.json()) as { valid: boolean; claims: { sub: string; canonicalSiteId: string } };
    assert.equal(r4Json.valid, true);
    assert.equal(r4Json.claims.sub, userId);
    assert.equal(r4Json.claims.canonicalSiteId, bizAsset!.canonicalSiteId);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  console.log('✅ genuisSeoBridge.test.ts: all assertions passed');
}

runTests().catch((err) => {
  console.error('❌ genuisSeoBridge.test.ts failed:', err);
  process.exit(1);
});
