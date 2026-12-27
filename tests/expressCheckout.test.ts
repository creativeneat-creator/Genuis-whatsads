import './testEnvSetup.ts';
import assert from 'node:assert';
import { randomUUID } from 'node:crypto';
import { runMigrations } from '../server/db/migrations.ts';
import { getDb } from '../server/db/client.ts';
import {
  computeExpressTotals,
  createDefaultExpressCheckoutConfig,
  resolveExpressUnitPriceMinor,
} from '../shared/expressCheckout.ts';
import {
  buildExpressCheckoutPageHtml,
  buildOrderReceiptPageHtml,
  createExpressHold,
  getPublicExpressCheckoutByTrackingCode,
  getPublicReceiptByCode,
  handleExpressStockDecrementOnOrderConfirmed,
  listUserExpressProductTemplates,
  sanitizeExpressCheckoutConfig,
  submitExpressOrder,
  submitExpressRestockAlert,
  syncCampaignExpressProduct,
} from '../server/modules/local-commerce/expressCheckout.service.ts';

function main() {
  runMigrations();
  const db = getDb();
  const now = new Date().toISOString();

  // 1. Unit math: bundle tiers, free delivery threshold, pickup, upsells
  const unitPriceMinor = resolveExpressUnitPriceMinor(
    10000,
    [
      {
        groupLabel: 'Taille',
        choices: [
          { label: 'M', priceMinor: null },
          { label: 'XL', priceMinor: 12000 },
        ],
      },
    ],
    { Taille: 'XL' }
  );
  const t1 = computeExpressTotals({
    unitPriceMinor,
    quantity: 2,
    upsellSubtotalMinor: 2000,
    bundleTiers: [{ minQty: 2, discountPercent: 10, freeDelivery: true }],
    fulfillmentMode: 'delivery',
    deliveryFeeMinor: 2500,
    deliveryFreeThresholdMinor: 50000,
  });
  assert.strictEqual(t1.unitPriceMinor, 12000, 'Variant price override must apply');
  assert.strictEqual(t1.baseSubtotalMinor, 24000);
  assert.strictEqual(t1.discountPercent, 10);
  assert.strictEqual(t1.discountAmountMinor, 2400);
  assert.strictEqual(t1.deliveryFeeMinor, 0, 'Bundle freeDelivery must waive shipping');
  assert.strictEqual(t1.upsellSubtotalMinor, 2000);
  assert.strictEqual(t1.totalMinor, 23600);

  const tPickup = computeExpressTotals({
    unitPriceMinor: 10000,
    quantity: 1,
    fulfillmentMode: 'pickup',
    deliveryFeeMinor: 3000,
  });
  assert.strictEqual(tPickup.deliveryFeeMinor, 0, 'Pickup must waive shipping');
  assert.strictEqual(tPickup.totalMinor, 10000);

  // 2. Seed isolated advertiser, campaign, and tracking link
  const userId = `exp_usr_${randomUUID().slice(0, 8)}`;
  const campId = `exp_cmp_${randomUUID().slice(0, 8)}`;
  const trackCode = `exp${randomUUID().slice(0, 6)}`;

  db.prepare(`
    INSERT INTO users (id, email, password_hash, full_name, role, country_code, email_verified, phone_verified, status, created_at, updated_at)
    VALUES (?, ?, 'hash', 'Boutique Test Express', 'advertiser', 'FR', 1, 1, 'active', ?, ?)
  `).run(userId, `${userId}@example.test`, now, now);

  const rawCfg = {
    ...createDefaultExpressCheckoutConfig('EUR'),
    enabled: true,
    mode: 'hybrid' as const,
    title: 'Veste Imperméable Nord',
    description: 'Edition internationale respirante',
    priceMinor: 50,
    comparePriceMinor: 80,
    imageUrl: 'https://cdn.example.test/veste.jpg',
    whatsappNumber: '+33 6 11 22 33 44',
    externalBuyUrl: 'https://shop.example.test/veste',
    passParamsToExternal: true,
    destinationChannel: 'both' as const,
    trackStock: true,
    stockQty: 2,
    autoDisableStockOnZero: false,
    allowRestockAlert: true,
    reservationMinutes: 15,
    deliveryMode: 'both' as const,
    deliveryFeeMinor: 5,
    deliveryFreeThresholdMinor: 120,
    paymentMethods: ['card_online', 'cod', 'mobile_money', 'bank_transfer', 'pickup'] as const,
    variants: [
      {
        groupLabel: 'Taille',
        choices: [
          { label: 'M', stockQty: 1 },
          { label: 'L', priceMinor: 55, stockQty: 1 },
        ],
      },
    ],
  };

  const sanitized = sanitizeExpressCheckoutConfig(rawCfg, 'EUR')!;
  assert.ok(sanitized && sanitized.enabled && sanitized.mode === 'hybrid');

  db.prepare(`
    INSERT INTO campaigns (
      id, advertiser_user_id, title, mode, objective, billing_model, channel_type, currency,
      budget_total_minor, unit_price_minor, commission_bps, country_code, targeting_json, targeting_summary,
      creative_json, status, moderation_status, created_at, updated_at
    ) VALUES (?, ?, ?, 'auto', 'sales', 'CPC', 'whatsapp_status', 'EUR', 1000, 10, 1000, 'FR', '{}', 'Tout public FR', ?, 'active', 'approved', ?, ?)
  `).run(campId, userId, 'Campagne Express Test', JSON.stringify({ headline: 'Veste Nord', expressCheckout: sanitized }), now, now);

  const synced = syncCampaignExpressProduct({
    campaignId: campId,
    advertiserUserId: userId,
    express: sanitized,
    brandName: 'Nordic Co',
    currency: 'EUR',
    countryCode: 'FR',
  });
  sanitized.linkedBusinessId = synced.businessId;
  sanitized.linkedProductId = synced.productId;
  db.prepare('UPDATE campaigns SET creative_json = ? WHERE id = ?').run(
    JSON.stringify({ headline: 'Veste Nord', expressCheckout: sanitized }),
    campId
  );

  db.prepare(`
    INSERT INTO tracking_links (id, code, campaign_id, destination_url, utm_params, created_at)
    VALUES (?, ?, ?, 'https://shop.example.test/veste', '{}', ?)
  `).run(randomUUID(), trackCode, campId, now);

  // 3. Public payload & HTML rendering
  const pub = getPublicExpressCheckoutByTrackingCode(trackCode);
  assert.ok(pub, 'Public express payload must resolve');
  assert.strictEqual(pub.stockQty, 2);
  assert.strictEqual(pub.sameNameAsCampaign, false, 'sameNameAsCampaign must default to false');
  const pageHtml = buildExpressCheckoutPageHtml(pub, 'https://whatsads.example.test');
  assert.ok(pageHtml.includes('Veste Imperméable Nord'));
  assert.ok(
    pageHtml.includes('Campagne Express Test') &&
      pageHtml.indexOf('Campagne Express Test') < pageHtml.indexOf('id="prod-title"'),
    'Distinct campaign title must appear subtly above product title on public checkout page'
  );
  assert.ok(pageHtml.includes(trackCode), 'HTML must include trackingCode payload');
  assert.ok(pageHtml.includes('/t/\'+encodeURIComponent(D.trackingCode)+\'/go'), 'HTML must fire click handshake');

  // 4. 15-min reservation hold reduces live available stock
  const hold = createExpressHold({
    trackingCode: trackCode,
    sessionKey: 'sess_buyer_1',
    selectedOptions: { Taille: 'L' },
    qty: 1,
  });
  assert.strictEqual(hold.held, true);
  assert.ok(hold.expiresAtMs && hold.expiresAtMs > Date.now());

  // 5. Submit express order (international address + card_online + variant override L=55 + delivery=5 => 60)
  const ord = submitExpressOrder({
    trackingCode: trackCode,
    baseUrl: 'https://whatsads.example.test',
    sessionKey: 'sess_buyer_1',
    quantity: 1,
    selectedOptions: { Taille: 'L' },
    fulfillmentMode: 'delivery',
    paymentMethod: 'card_online',
    customerName: 'Claire Martin',
    customerPhone: '+33699887766',
    shippingCountry: 'France',
    shippingCity: 'Lyon',
    shippingPostalCode: '69002',
    shippingAddress: '12 Rue de la République',
    lang: 'fr',
  });
  assert.ok(/^WA-[A-Z0-9]+$/.test(ord.verificationCode), 'Order must have WA-XXXX verification code');
  assert.strictEqual(ord.totals.totalMinor, 60, 'Server must compute authoritative total (55 + 5)');
  assert.ok(ord.whatsappUrl && ord.whatsappUrl.includes('wa.me/33611223344'));
  assert.ok(ord.externalRedirectUrl && ord.externalRedirectUrl.includes(`wa_code=${ord.verificationCode}`));

  // 6. Certified receipt masks contact
  const receipt = getPublicReceiptByCode(ord.verificationCode);
  assert.ok(receipt, 'Receipt must resolve');
  assert.ok(!receipt.customerContactMasked.includes('699887766'), 'Full phone must be masked on public receipt');
  const receiptHtml = buildOrderReceiptPageHtml(receipt);
  assert.ok(receiptHtml.includes(ord.verificationCode));

  // 7. Confirm sale -> stock hits 1, then second order hits 0 -> campaign MUST stay 'active' + notification sent!
  handleExpressStockDecrementOnOrderConfirmed(ord.orderId);
  const prodAfter1 = db.prepare('SELECT stock_qty, track_stock FROM business_products WHERE id = ?').get(synced.productId) as {
    stock_qty: number;
    track_stock: number;
  };
  assert.strictEqual(prodAfter1.stock_qty, 1);

  const ord2 = submitExpressOrder({
    trackingCode: trackCode,
    baseUrl: 'https://whatsads.example.test',
    quantity: 1,
    selectedOptions: { Taille: 'M' },
    fulfillmentMode: 'pickup',
    paymentMethod: 'pickup',
    customerName: 'John Doe',
    customerPhone: '+447700900123',
    shippingCountry: 'United Kingdom',
    shippingCity: 'London',
    lang: 'en',
  });
  handleExpressStockDecrementOnOrderConfirmed(ord2.orderId);

  const campAfterZero = db.prepare('SELECT status FROM campaigns WHERE id = ?').get(campId) as { status: string };
  assert.strictEqual(
    campAfterZero.status,
    'active',
    'Campaign must NOT be auto-paused when stock reaches 0!'
  );

  const notifCount = db
    .prepare('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ?')
    .get(userId) as { c: number };
  assert.ok(notifCount.c >= 1, 'Advertiser must receive notification when stock reaches 0');

  // 8. Restock alert subscription
  const alertRes = submitExpressRestockAlert({
    trackingCode: trackCode,
    contact: '+14155550199',
    channel: 'whatsapp',
    variantLabel: 'L',
  });
  assert.strictEqual(alertRes.subscribed, true);
  assert.strictEqual(alertRes.waitlistCount, 1);

  // 9. autoDisableStockOnZero turns track_stock off cleanly when stock hits 0
  db.prepare(
    'UPDATE business_products SET stock_qty = 1, track_stock = 1, auto_disable_stock_on_zero = 1, options_json = ? WHERE id = ?'
  ).run(JSON.stringify([{ groupLabel: 'Taille', choices: [{ label: 'M', stockQty: 1 }] }]), synced.productId);
  const ord3 = submitExpressOrder({
    trackingCode: trackCode,
    baseUrl: 'https://whatsads.example.test',
    quantity: 1,
    selectedOptions: { Taille: 'M' },
    fulfillmentMode: 'pickup',
    paymentMethod: 'cod',
    customerName: 'Test Auto',
    customerPhone: '+2290199001122',
  });
  handleExpressStockDecrementOnOrderConfirmed(ord3.orderId);
  const prodAuto = db.prepare('SELECT stock_qty, track_stock FROM business_products WHERE id = ?').get(synced.productId) as {
    stock_qty: number;
    track_stock: number;
  };
  assert.strictEqual(prodAuto.stock_qty, 0);
  assert.strictEqual(prodAuto.track_stock, 0, 'autoDisableStockOnZero must disable stock tracking at 0');

  // 10. Agency multi-client isolation: separate storefronts & filtered templates
  const agencyUserId = randomUUID();
  const orgId = randomUUID();
  const clientAId = randomUUID();
  const clientBId = randomUUID();
  db.prepare(`
    INSERT INTO users (id, email, password_hash, role, full_name, country_code, email_verified, status, created_at, updated_at)
    VALUES (?, ?, 'hash', 'agency', 'Agency Test', 'FR', 1, 'active', ?, ?)
  `).run(agencyUserId, `agency-${agencyUserId.slice(0, 6)}@test.local`, now, now);
  db.prepare(`
    INSERT INTO organizations (id, owner_user_id, name, org_type, country_code, default_currency, created_at)
    VALUES (?, ?, 'Agency Org', 'agency', 'FR', 'EUR', ?)
  `).run(orgId, agencyUserId, now);
  db.prepare(`
    INSERT INTO agency_clients (id, owner_user_id, organization_id, name, country_code, currency, share_token, created_at, updated_at)
    VALUES (?, ?, ?, 'Client Alpha', 'FR', 'EUR', ?, ?, ?)
  `).run(clientAId, agencyUserId, orgId, `tok-a-${clientAId.slice(0, 6)}`, now, now);
  db.prepare(`
    INSERT INTO agency_clients (id, owner_user_id, organization_id, name, country_code, currency, share_token, created_at, updated_at)
    VALUES (?, ?, ?, 'Client Beta', 'BJ', 'XOF', ?, ?, ?)
  `).run(clientBId, agencyUserId, orgId, `tok-b-${clientBId.slice(0, 6)}`, now, now);

  const campAId = randomUUID();
  const campBId = randomUUID();
  db.prepare(`
    INSERT INTO campaigns (
      id, advertiser_user_id, client_id, organization_id, title, mode, objective, billing_model, channel_type, currency,
      budget_total_minor, unit_price_minor, commission_bps, country_code, targeting_json, targeting_summary,
      creative_json, status, moderation_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'Campagne Alpha', 'auto', 'sales', 'CPC', 'whatsapp_status', 'EUR', 1000, 10, 1000, 'FR', '{}', 'FR', '{}', 'active', 'approved', ?, ?)
  `).run(campAId, agencyUserId, clientAId, orgId, now, now);
  db.prepare(`
    INSERT INTO campaigns (
      id, advertiser_user_id, client_id, organization_id, title, mode, objective, billing_model, channel_type, currency,
      budget_total_minor, unit_price_minor, commission_bps, country_code, targeting_json, targeting_summary,
      creative_json, status, moderation_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'Campagne Beta', 'auto', 'sales', 'CPC', 'whatsapp_status', 'XOF', 10000, 50, 1000, 'BJ', '{}', 'BJ', '{}', 'active', 'approved', ?, ?)
  `).run(campBId, agencyUserId, clientBId, orgId, now, now);

  const cfgA = sanitizeExpressCheckoutConfig(
    {
      ...createDefaultExpressCheckoutConfig('EUR'),
      enabled: true,
      mode: 'instant_product',
      title: 'Produit Alpha',
      priceMinor: 25,
      syncToStorefront: true,
    },
    'EUR'
  )!;
  const cfgB = sanitizeExpressCheckoutConfig(
    {
      ...createDefaultExpressCheckoutConfig('XOF'),
      enabled: true,
      mode: 'instant_product',
      title: 'Produit Beta',
      priceMinor: 10000,
      syncToStorefront: true,
    },
    'XOF'
  )!;

  const syncA = syncCampaignExpressProduct({
    campaignId: campAId,
    advertiserUserId: agencyUserId,
    express: cfgA,
    brandName: 'Client Alpha',
    currency: 'EUR',
    countryCode: 'FR',
    clientId: clientAId,
    organizationId: orgId,
  });
  const syncB = syncCampaignExpressProduct({
    campaignId: campBId,
    advertiserUserId: agencyUserId,
    express: cfgB,
    brandName: 'Client Beta',
    currency: 'XOF',
    countryCode: 'BJ',
    clientId: clientBId,
    organizationId: orgId,
  });

  assert.notStrictEqual(
    syncA.businessId,
    syncB.businessId,
    'Agency clients A and B must have strictly separate Express storefronts'
  );
  const listA = listUserExpressProductTemplates(agencyUserId, clientAId);
  assert.strictEqual(listA.length, 1, 'Template list for Client A must contain only Client A products');
  assert.strictEqual(listA[0].title, 'Produit Alpha');
  const listB = listUserExpressProductTemplates(agencyUserId, clientBId);
  assert.strictEqual(listB.length, 1, 'Template list for Client B must contain only Client B products');
  assert.strictEqual(listB[0].title, 'Produit Beta');

  // 11. Inactive (paused/cancelled) campaign blocks public Express Checkout load & order submission
  db.prepare(`UPDATE campaigns SET status = 'paused' WHERE id = ?`).run(campId);
  const pausedPayload = getPublicExpressCheckoutByTrackingCode(trackCode);
  assert.strictEqual(pausedPayload, null, 'Paused campaign must return null for Express Checkout');
  assert.throws(
    () =>
      submitExpressOrder({
        trackingCode: trackCode,
        baseUrl: 'https://whatsads.example.test',
        quantity: 1,
        fulfillmentMode: 'pickup',
        paymentMethod: 'cod',
      }),
    /plus active/i,
    'Paused campaign must reject Express order submission'
  );
  db.prepare(`UPDATE campaigns SET status = 'active' WHERE id = ?`).run(campId);

  // 12. Organization active members also receive stock-zero alerts when stock depletes
  const memberUserId = randomUUID();
  db.prepare(`
    INSERT INTO users (id, email, password_hash, role, full_name, country_code, email_verified, status, created_at, updated_at)
    VALUES (?, ?, 'hash', 'agency', 'Team Buyer', 'FR', 1, 'active', ?, ?)
  `).run(memberUserId, `member-${memberUserId.slice(0, 6)}@test.local`, now, now);
  db.prepare(`
    INSERT INTO organization_members (id, organization_id, user_id, member_role, status, created_at)
    VALUES (?, ?, ?, 'media_buyer', 'active', ?)
  `).run(randomUUID(), orgId, memberUserId, now);
  const orgTrackCode = `EXORG${randomUUID().slice(0, 6).toUpperCase()}`;
  const campAWithCreative = {
    headline: 'Produit Alpha',
    bodyText: 'Test',
    destinationUrl: 'https://shop-alpha.example.test',
    expressCheckout: { ...cfgA, linkedBusinessId: syncA.businessId, linkedProductId: syncA.productId },
  };
  db.prepare(`UPDATE campaigns SET creative_json = ? WHERE id = ?`).run(JSON.stringify(campAWithCreative), campAId);
  db.prepare(`
    INSERT INTO tracking_links (id, code, campaign_id, destination_url, utm_params, created_at)
    VALUES (?, ?, ?, 'https://shop-alpha.example.test', '{}', ?)
  `).run(randomUUID(), orgTrackCode, campAId, now);
  db.prepare(
    `UPDATE business_products SET track_stock = 1, stock_qty = 1, express_config_json = '{}' WHERE id = ?`
  ).run(syncA.productId);
  const orgOrder = submitExpressOrder({
    trackingCode: orgTrackCode,
    baseUrl: 'https://whatsads.example.test',
    quantity: 1,
    fulfillmentMode: 'pickup',
    paymentMethod: 'cod',
    customerName: 'Org Buyer',
    customerPhone: '+33600000000',
  });
  const orgDec = handleExpressStockDecrementOnOrderConfirmed(orgOrder.orderId);
  assert.strictEqual(orgDec.stockDepleted, true);
  const memberNotif = db
    .prepare(`SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND title LIKE '%Stock épuisé%'`)
    .get(memberUserId) as { c: number };
  assert.strictEqual(memberNotif.c, 1, 'Active organization member must also receive stock-zero notification');

  console.log('ALL expressCheckout tests PASSED');
}

main();
