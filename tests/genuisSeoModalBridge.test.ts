import './testEnvSetup.ts';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import http from 'node:http';
import express from 'express';
import { getDb } from '../server/db/client.ts';
import { runMigrations } from '../server/db/migrations.ts';
import { seedReferenceData } from '../server/db/seed.ts';
import {
  GENIIS_ALLOWED_ORIGINS,
  GENIIS_ALLOWED_REDIRECT_URIS,
  GENIIS_BRIDGE_CLIENT_ID,
  consumeBridgeSsoTicket,
  ensureGeniisBridgeClientSeeded,
  getBridgeClientById,
  getGeniisAllowedOrigins,
  isBridgeClientSecretValid,
  issueBridgeSsoTicket,
  issueBridgeTokenPair,
  resolveEnvWebhookSecret,
  resolveValidatedPostMessageOrigin,
  resolveWebhookSigningSecret,
  rotateGeniisBridgeCredentials,
  sanitizeBridgeSsoTargetPath,
  updateGeniisBridgeRedirectUris,
} from '../server/modules/bridge/geniisBridge.service.ts';
import { bridgeRouter } from '../server/routes/bridge.routes.ts';

async function runTests() {
  process.env.OAUTH_BRIDGE_JWT_SECRET = 'unit-test-bridge-modal-secret-999999';
  runMigrations();
  seedReferenceData();

  const db = getDb();
  const now = new Date().toISOString();
  const userId = randomUUID();
  const otherUserId = randomUUID();
  const email = `bridge-modal-${userId.slice(0, 8)}@example.test`;
  const otherEmail = `bridge-other-${otherUserId.slice(0, 8)}@example.test`;

  db.prepare(`
    INSERT INTO users (id, email, password_hash, role, full_name, country_code, preferred_language, email_verified, kyc_status, status, created_at, updated_at)
    VALUES (?, ?, 'scrypt:test', 'advertiser', 'Bridge Modal Tester', 'BJ', 'fr', 1, 'verified', 'active', ?, ?)
  `).run(userId, email, now, now);
  db.prepare(`
    INSERT INTO users (id, email, password_hash, role, full_name, country_code, preferred_language, email_verified, kyc_status, status, created_at, updated_at)
    VALUES (?, ?, 'scrypt:test', 'advertiser', 'Other User', 'BJ', 'fr', 1, 'verified', 'active', ?, ?)
  `).run(otherUserId, otherEmail, now, now);

  // 1) Open-redirect sanitizer tests
  assert.equal(sanitizeBridgeSsoTargetPath('/?tab=overview&campaignId=abc'), '/?tab=overview&campaignId=abc');
  assert.equal(sanitizeBridgeSsoTargetPath('https://evil.example/steal'), '/');
  assert.equal(sanitizeBridgeSsoTargetPath('//evil.example/steal'), '/');
  assert.equal(sanitizeBridgeSsoTargetPath('/\\evil.example'), '/');
  assert.equal(sanitizeBridgeSsoTargetPath('/admin/../wallet'), '/');
  assert.equal(sanitizeBridgeSsoTargetPath('/ok\r\nSet-Cookie: evil=1'), '/');
  assert.equal(sanitizeBridgeSsoTargetPath(''), '/');

  // 2) Unified webhook secret resolution (WHATSADS_WEBHOOK_SECRET || GENIIS_WEBHOOK_SECRET)
  delete process.env.WHATSADS_WEBHOOK_SECRET;
  process.env.GENIIS_WEBHOOK_SECRET = 'legacy-geniis-whsec-test';
  assert.equal(resolveEnvWebhookSecret(), 'legacy-geniis-whsec-test');
  process.env.WHATSADS_WEBHOOK_SECRET = 'primary-whatsads-whsec-test';
  assert.equal(resolveEnvWebhookSecret(), 'primary-whatsads-whsec-test');

  // 3) Rotation survival test (env secrets must NOT overwrite rotated DB secrets)
  process.env.GENIIS_OAUTH_CLIENT_SECRET = 'stale-env-client-secret-123';
  db.prepare('DELETE FROM system_settings WHERE key = ?').run('bridge_geniis_env_override');
  ensureGeniisBridgeClientSeeded();
  const rotated = rotateGeniisBridgeCredentials({
    rotateClientSecret: true,
    rotateWebhookSecret: true,
  });
  assert.ok(rotated.clientSecret && rotated.webhookSecret);

  const reloadedClient = getBridgeClientById(GENIIS_BRIDGE_CLIENT_ID)!;
  assert.equal(
    isBridgeClientSecretValid(rotated.clientSecret, reloadedClient),
    true,
    'Rotated client secret must remain valid after ensureGeniisBridgeClientSeeded'
  );
  assert.equal(
    isBridgeClientSecretValid('stale-env-client-secret-123', reloadedClient),
    false,
    'Old .env client secret must be rejected after explicit rotation'
  );
  assert.equal(
    resolveWebhookSigningSecret(GENIIS_BRIDGE_CLIENT_ID),
    rotated.webhookSecret,
    'Rotated webhook secret must take precedence over stale .env secret'
  );

  // 4) Manual Redirect URI management prevents deleted .env URI from being re-injected
  process.env.GENIIS_REDIRECT_URIS = 'https://stale-old-origin.example/auth/whatsads/callback';
  const customUri = GENIIS_ALLOWED_REDIRECT_URIS[0];
  const updatedUris = updateGeniisBridgeRedirectUris([customUri]);
  assert.deepEqual(updatedUris, [customUri]);
  ensureGeniisBridgeClientSeeded();
  const afterReseed = getBridgeClientById(GENIIS_BRIDGE_CLIENT_ID)!;
  assert.deepEqual(
    afterReseed.redirectUris,
    [customUri],
    'Manually saved redirect URIs must not be re-polluted by stale .env URIs'
  );
  delete process.env.GENIIS_REDIRECT_URIS;

  // 5) postMessage origin allowlist rejects arbitrary WordPress / third-party domains
  const validOrigin = GENIIS_ALLOWED_ORIGINS[0];
  assert.equal(resolveValidatedPostMessageOrigin(`${validOrigin}/auth/whatsads/callback`), validOrigin);
  assert.equal(resolveValidatedPostMessageOrigin('https://random-wordpress-site.example/wp-admin/'), null);
  assert.equal(resolveValidatedPostMessageOrigin('javascript:alert(1)'), null);

  // 6) Single-use SSO ticket lifecycle (unit)
  const issued = issueBridgeSsoTicket({
    userId,
    clientId: GENIIS_BRIDGE_CLIENT_ID,
    targetPath: '/?tab=overview&campaignId=camp_123',
    ttlSeconds: 60,
  });
  const firstUse = consumeBridgeSsoTicket({
    rawTicket: issued.ticket,
    deviceLabel: 'Unit Test Browser',
    ipAddress: '127.0.0.1',
  });
  assert.equal(firstUse.ok, true);
  if (firstUse.ok) {
    assert.equal(firstUse.ticketId, issued.ticketId);
    assert.equal(firstUse.userId, userId);
    assert.equal(firstUse.targetPath, '/?tab=overview&campaignId=camp_123');
    assert.ok(firstUse.rawSessionToken.length >= 32);
  }
  const secondUse = consumeBridgeSsoTicket({ rawTicket: issued.ticket });
  assert.equal(secondUse.ok, false);
  if (!secondUse.ok) assert.equal(secondUse.reason, 'used');

  // Expired ticket rejected
  const expiredIssued = issueBridgeSsoTicket({ userId, targetPath: '/' });
  db.prepare('UPDATE bridge_sso_tickets SET expires_at = ? WHERE id = ?').run(
    new Date(Date.now() - 10_000).toISOString(),
    expiredIssued.ticketId
  );
  const expiredUse = consumeBridgeSsoTicket({ rawTicket: expiredIssued.ticket });
  assert.equal(expiredUse.ok, false);
  if (!expiredUse.ok) assert.equal(expiredUse.reason, 'expired');

  // 7) HTTP integration tests for /sso-ticket, /sso/consume, /workspace/*, /authorize/decision, and CSP
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    if (req.path.startsWith('/bridge/')) {
      res.setHeader(
        'Content-Security-Policy',
        `frame-ancestors 'self' ${getGeniisAllowedOrigins().join(' ')}`
      );
    }
    next();
  });
  app.get('/bridge/workspace', (_req, res) => {
    res.send('workspace-ok');
  });
  app.use('/api/v1/bridge', bridgeRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // CSP frame-ancestors header present on /bridge/workspace and excludes wildcard
    const cspRes = await fetch(`${baseUrl}/bridge/workspace`);
    const cspHeader = cspRes.headers.get('content-security-policy') || '';
    assert.ok(cspHeader.includes('frame-ancestors'));
    assert.ok(cspHeader.includes(validOrigin));
    assert.ok(!cspHeader.includes('frame-ancestors *'));

    // Unauthenticated workspace context returns authenticated:false + allowedOrigins
    const wsUnauth = await fetch(`${baseUrl}/api/v1/bridge/workspace/context`);
    assert.equal(wsUnauth.status, 200);
    const wsJson = (await wsUnauth.json()) as { authenticated: boolean; allowedOrigins: string[] };
    assert.equal(wsJson.authenticated, false);
    assert.ok(Array.isArray(wsJson.allowedOrigins) && wsJson.allowedOrigins.length > 0);

    // Bearer-authenticated SSO ticket creation
    const pair = issueBridgeTokenPair({
      clientId: GENIIS_BRIDGE_CLIENT_ID,
      userId,
      scopes: ['campaigns:read', 'analytics:read'],
    });
    const ticketRes = await fetch(`${baseUrl}/api/v1/bridge/sso-ticket`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pair.access_token}`,
      },
      body: JSON.stringify({ targetPath: '/?tab=overview&campaignId=http_test' }),
    });
    assert.equal(ticketRes.status, 201);
    const ticketBody = (await ticketRes.json()) as { ssoUrl: string; targetPath: string };
    assert.equal(ticketBody.targetPath, '/?tab=overview&campaignId=http_test');
    const consumePath = new URL(ticketBody.ssoUrl).pathname + new URL(ticketBody.ssoUrl).search;

    // First consume sets HttpOnly cookie & redirects to targetPath
    const consumeRes = await fetch(`${baseUrl}${consumePath}`, { redirect: 'manual' });
    assert.equal(consumeRes.status, 302);
    assert.equal(consumeRes.headers.get('location'), '/?tab=overview&campaignId=http_test');
    const setCookie = consumeRes.headers.get('set-cookie') || '';
    assert.ok(setCookie.includes('whatsads_session=') && setCookie.includes('HttpOnly'));

    // Verify audit logs used ticketId consistently
    const issuedAudit = db
      .prepare(
        "SELECT target_id FROM audit_logs WHERE action = 'BRIDGE_SSO_TICKET_ISSUED' ORDER BY created_at DESC LIMIT 1"
      )
      .get() as { target_id: string } | undefined;
    const consumedAudit = db
      .prepare(
        "SELECT target_id FROM audit_logs WHERE action = 'BRIDGE_SSO_TICKET_CONSUMED' ORDER BY created_at DESC LIMIT 1"
      )
      .get() as { target_id: string } | undefined;
    assert.ok(issuedAudit?.target_id && consumedAudit?.target_id);
    assert.equal(consumedAudit.target_id, issuedAudit.target_id);

    // Second consume (replay) is rejected cleanly
    const replayRes = await fetch(`${baseUrl}${consumePath}`, { redirect: 'manual' });
    assert.equal(replayRes.status, 302);
    assert.equal(replayRes.headers.get('location'), '/?sso=invalid');

    // Cookie-authenticated /workspace/context returns authenticated:true
    const cookieHeader = setCookie.split(';')[0];
    const wsAuth = await fetch(`${baseUrl}/api/v1/bridge/workspace/context`, {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(wsAuth.status, 200);
    const wsAuthJson = (await wsAuth.json()) as { authenticated: boolean; user: { id: string } };
    assert.equal(wsAuthJson.authenticated, true);
    assert.equal(wsAuthJson.user.id, userId);

    // Cookie-authenticated /workspace/sso-ticket blocks missing CSRF origin/header (403)
    const wsTicketBlocked = await fetch(`${baseUrl}/api/v1/bridge/workspace/sso-ticket`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ targetPath: '/?tab=wallet' }),
    });
    assert.equal(wsTicketBlocked.status, 403);

    // Cookie-authenticated /workspace/sso-ticket works for CHIPS partitioned cookie handoff
    const spaCookieHeaders = {
      'Content-Type': 'application/json',
      Cookie: cookieHeader,
      Origin: baseUrl,
      'X-Requested-With': 'WhatsAds-SPA',
    };
    const wsTicketRes = await fetch(`${baseUrl}/api/v1/bridge/workspace/sso-ticket`, {
      method: 'POST',
      headers: spaCookieHeaders,
      body: JSON.stringify({ targetPath: '/?tab=wallet' }),
    });
    assert.equal(wsTicketRes.status, 201);
    const wsTicketJson = (await wsTicketRes.json()) as { ssoUrl: string; targetPath: string };
    assert.equal(wsTicketJson.targetPath, '/?tab=wallet');
    assert.ok(wsTicketJson.ssoUrl.includes('/api/v1/bridge/sso/consume?ticket='));

    // /workspace/autopilot/:proposalId/decide rejects unauthenticated and unknown proposal
    const apUnauth = await fetch(`${baseUrl}/api/v1/bridge/workspace/autopilot/fake_prop/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    });
    assert.equal(apUnauth.status, 401);

    const apMissing = await fetch(`${baseUrl}/api/v1/bridge/workspace/autopilot/fake_prop/decide`, {
      method: 'POST',
      headers: spaCookieHeaders,
      body: JSON.stringify({ decision: 'approve' }),
    });
    assert.equal(apMissing.status, 400);

    // POST /authorize/decision with display=popup returns postMessageOrigin + state + code
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const state = `st_${randomBytes(8).toString('hex')}`;
    const authRes = await fetch(`${baseUrl}/api/v1/bridge/authorize/decision`, {
      method: 'POST',
      headers: spaCookieHeaders,
      body: JSON.stringify({
        client_id: GENIIS_BRIDGE_CLIENT_ID,
        redirect_uri: customUri,
        response_type: 'code',
        scope: 'campaigns:read analytics:read',
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        display: 'popup',
        decision: 'approve',
      }),
    });
    assert.equal(authRes.status, 200);
    const authJson = (await authRes.json()) as {
      approved: boolean;
      postMessageOrigin?: string;
      state?: string;
      code?: string;
    };
    assert.equal(authJson.approved, true);
    assert.equal(authJson.postMessageOrigin, new URL(customUri).origin);
    assert.equal(authJson.state, state);
    assert.ok(authJson.code && authJson.code.startsWith('wac_'));

    // Reject unauthorized WordPress redirect_uri
    const badAuthRes = await fetch(`${baseUrl}/api/v1/bridge/authorize/decision`, {
      method: 'POST',
      headers: spaCookieHeaders,
      body: JSON.stringify({
        client_id: GENIIS_BRIDGE_CLIENT_ID,
        redirect_uri: 'https://random-wordpress-site.example/callback',
        response_type: 'code',
        scope: 'campaigns:read',
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        display: 'popup',
        decision: 'approve',
      }),
    });
    assert.equal(badAuthRes.status, 400);

    // Verify audit logs used ticketId consistently (and POST /workspace/sso-ticket also logs BRIDGE_SSO_TICKET_ISSUED)
    const wsIssuedAudit = db
      .prepare(
        "SELECT target_id FROM audit_logs WHERE action = 'BRIDGE_SSO_TICKET_ISSUED' AND details_json LIKE '%workspace_modal%' ORDER BY created_at DESC LIMIT 1"
      )
      .get() as { target_id: string } | undefined;
    assert.ok(wsIssuedAudit?.target_id, 'POST /workspace/sso-ticket must log BRIDGE_SSO_TICKET_ISSUED');

    // Cross-user isolation & orgId LEFT JOIN (direct modal campaign stays visible; other org hidden)
    const directCampId = `camp_direct_${randomUUID().slice(0, 8)}`;
    const orgAlphaCampId = `camp_alpha_${randomUUID().slice(0, 8)}`;
    const orgBetaCampId = `camp_beta_${randomUUID().slice(0, 8)}`;
    const insertCamp = db.prepare(`
      INSERT INTO campaigns (
        id, advertiser_user_id, title, mode, objective, billing_model, channel_type,
        currency, budget_total_minor, unit_price_minor, country_code, targeting_json,
        targeting_summary, creative_json, status, created_at, updated_at
      ) VALUES (?, ?, ?, 'express', 'traffic', 'cpv', 'whatsapp_status', 'XOF', 10000, 100, 'BJ', '{}', 'Bénin', '{}', 'active', ?, ?)
    `);
    insertCamp.run(directCampId, userId, 'Direct Modal Camp', now, now);
    insertCamp.run(orgAlphaCampId, userId, 'Org Alpha Camp', now, now);
    insertCamp.run(orgBetaCampId, userId, 'Org Beta Camp', now, now);

    const draftAlphaId = `draft_a_${randomUUID().slice(0, 8)}`;
    const draftBetaId = `draft_b_${randomUUID().slice(0, 8)}`;
    db.prepare(
      "INSERT INTO campaign_drafts (id, user_id, mode, current_step, payload_json, updated_at) VALUES (?, ?, 'express', 1, '{}', ?)"
    ).run(draftAlphaId, userId, now);
    db.prepare(
      "INSERT INTO campaign_drafts (id, user_id, mode, current_step, payload_json, updated_at) VALUES (?, ?, 'express', 1, '{}', ?)"
    ).run(draftBetaId, userId, now);
    const expIso = new Date(Date.now() + 3600_000).toISOString();
    db.prepare(`
      INSERT INTO bridge_checkout_intents (
        id, client_id, user_id, draft_id, campaign_id, geniis_organization_id,
        title, objective, channel_type, billing_model, estimated_cost_minor, expires_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'traffic', 'whatsapp_status', 'cpv', 10000, ?, ?, ?)
    `).run(randomUUID(), GENIIS_BRIDGE_CLIENT_ID, userId, draftAlphaId, orgAlphaCampId, 'org_alpha', 'Org Alpha Camp', expIso, now, now);
    db.prepare(`
      INSERT INTO bridge_checkout_intents (
        id, client_id, user_id, draft_id, campaign_id, geniis_organization_id,
        title, objective, channel_type, billing_model, estimated_cost_minor, expires_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'traffic', 'whatsapp_status', 'cpv', 10000, ?, ?, ?)
    `).run(randomUUID(), GENIIS_BRIDGE_CLIENT_ID, userId, draftBetaId, orgBetaCampId, 'org_beta', 'Org Beta Camp', expIso, now, now);

    const wsOrgAlpha = await fetch(`${baseUrl}/api/v1/bridge/workspace/context?orgId=org_alpha`, {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(wsOrgAlpha.status, 200);
    const wsOrgAlphaJson = (await wsOrgAlpha.json()) as { campaigns: Array<{ id: string }> };
    const visibleIds = wsOrgAlphaJson.campaigns.map((c) => c.id);
    assert.ok(visibleIds.includes(orgAlphaCampId), 'org_alpha campaign must be visible');
    assert.ok(visibleIds.includes(directCampId), 'Direct campaign created in modal must stay visible');
    assert.ok(!visibleIds.includes(orgBetaCampId), 'org_beta campaign must be hidden for org_alpha');

    // Cross-user isolation: otherUserId sees none of userId's campaigns
    const otherSso = issueBridgeSsoTicket({ userId: otherUserId, targetPath: '/' });
    const otherConsume = await fetch(
      `${baseUrl}/api/v1/bridge/sso/consume?ticket=${encodeURIComponent(otherSso.ticket)}`,
      { redirect: 'manual' }
    );
    const otherCookie = (otherConsume.headers.get('set-cookie') || '').split(';')[0];
    const wsOther = await fetch(`${baseUrl}/api/v1/bridge/workspace/context`, {
      headers: { Cookie: otherCookie },
    });
    const wsOtherJson = (await wsOther.json()) as { campaigns: Array<{ id: string }> };
    assert.equal(wsOtherJson.campaigns.length, 0, 'Other user must not see another advertiser campaigns');

    // Unverified account receives verificationRequired:true and empty campaigns/wallet
    const unverifiedUserId = randomUUID();
    db.prepare(`
      INSERT INTO users (id, email, password_hash, role, full_name, country_code, preferred_language, email_verified, phone_verified, kyc_status, status, created_at, updated_at)
      VALUES (?, ?, 'scrypt:test', 'advertiser', 'Unverified User', 'BJ', 'fr', 0, 0, 'pending', 'active', ?, ?)
    `).run(unverifiedUserId, `unv-${unverifiedUserId.slice(0, 8)}@example.test`, now, now);
    const unvTicket = issueBridgeSsoTicket({ userId: unverifiedUserId, targetPath: '/' });
    const unvConsume = await fetch(
      `${baseUrl}/api/v1/bridge/sso/consume?ticket=${encodeURIComponent(unvTicket.ticket)}`,
      { redirect: 'manual' }
    );
    const unvCookie = (unvConsume.headers.get('set-cookie') || '').split(';')[0];
    const wsUnv = await fetch(`${baseUrl}/api/v1/bridge/workspace/context`, {
      headers: { Cookie: unvCookie },
    });
    const wsUnvJson = (await wsUnv.json()) as {
      authenticated: boolean;
      verificationRequired?: boolean;
      wallet: unknown;
      campaigns: unknown[];
    };
    assert.equal(wsUnvJson.authenticated, true);
    assert.equal(wsUnvJson.verificationRequired, true);
    assert.equal(wsUnvJson.wallet, null);
    assert.equal(wsUnvJson.campaigns.length, 0);

    // MFA-enabled account must NOT bypass MFA on SSO consume (session inserted with mfa_verified = 0)
    const mfaUserId = randomUUID();
    db.prepare(`
      INSERT INTO users (id, email, password_hash, role, full_name, country_code, preferred_language, email_verified, mfa_enabled, kyc_status, status, created_at, updated_at)
      VALUES (?, ?, 'scrypt:test', 'advertiser', 'MFA User', 'BJ', 'fr', 1, 1, 'verified', 'active', ?, ?)
    `).run(mfaUserId, `mfa-${mfaUserId.slice(0, 8)}@example.test`, now, now);
    const mfaTicket = issueBridgeSsoTicket({ userId: mfaUserId, targetPath: '/' });
    const mfaConsumed = consumeBridgeSsoTicket({ rawTicket: mfaTicket.ticket });
    assert.equal(mfaConsumed.ok, true);
    if (mfaConsumed.ok) {
      const mfaSess = db
        .prepare('SELECT mfa_verified FROM sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1')
        .get(mfaUserId) as { mfa_verified: number };
      assert.equal(mfaSess.mfa_verified, 0, 'SSO consume must keep mfa_verified=0 for MFA-enabled accounts');
    }

    // GET /authorize/context?display=popup returns validated postMessageOrigin
    const ctxQs = new URLSearchParams({
      client_id: GENIIS_BRIDGE_CLIENT_ID,
      redirect_uri: customUri,
      response_type: 'code',
      scope: 'campaigns:read',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      display: 'popup',
    });
    const authCtxRes = await fetch(`${baseUrl}/api/v1/bridge/authorize/context?${ctxQs.toString()}`);
    assert.equal(authCtxRes.status, 200);
    const authCtxJson = (await authCtxRes.json()) as { postMessageOrigin?: string | null };
    assert.equal(authCtxJson.postMessageOrigin, new URL(customUri).origin);

    // Independent webhook-only rotation preserves existing rotated client secret
    const webhookOnly = rotateGeniisBridgeCredentials({
      rotateClientSecret: false,
      rotateWebhookSecret: true,
    });
    assert.equal(webhookOnly.clientSecret, null);
    assert.ok(webhookOnly.webhookSecret && webhookOnly.webhookSecret !== rotated.webhookSecret);
    const afterWebhookOnlyClient = getBridgeClientById(GENIIS_BRIDGE_CLIENT_ID)!;
    assert.equal(isBridgeClientSecretValid(rotated.clientSecret!, afterWebhookOnlyClient), true);

    // Unsafe targetPath gets neutralized to '/'
    const evilTicketRes = await fetch(`${baseUrl}/api/v1/bridge/sso-ticket`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pair.access_token}`,
      },
      body: JSON.stringify({ targetPath: 'https://attacker.example/phish' }),
    });
    assert.equal(evilTicketRes.status, 201);
    const evilTicketBody = (await evilTicketRes.json()) as { targetPath: string };
    assert.equal(evilTicketBody.targetPath, '/');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  console.log('✅ genuisSeoModalBridge.test.ts: all assertions passed');
}

runTests().catch((err) => {
  console.error('❌ genuisSeoModalBridge.test.ts failed:', err);
  process.exit(1);
});
