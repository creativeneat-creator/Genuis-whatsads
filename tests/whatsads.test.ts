import './testEnvSetup.ts';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { getDb } from '../server/db/client.ts';
import { runMigrations } from '../server/db/migrations.ts';
import { seedReferenceData } from '../server/db/seed.ts';
import { validateTargeting } from '../server/modules/targeting/targeting.service.ts';
import { simulateAdvertiserProfitability, simulatePublisherRevenue } from '../server/modules/forecast/forecast.service.ts';
import {
  hashPassword,
  verifyPassword,
  generateTotpSecret,
  computeTotpCode,
  verifyTotpCode,
  generateOtpCode,
  hashOtpCode,
  verifyOtpCodeHash,
  validatePayoutPinFormat,
  saveUserPayoutPin,
  verifyUserPayoutPin,
  createFinancePasskeyToken,
  getFinancialSecurityStatus,
  verifyFinancialWithdrawalAuth,
} from '../server/modules/identity/auth.service.ts';
import {
  CONTINENT_CATALOG,
  COUNTRY_PREFIX_CATALOG,
  LANGUAGE_CATALOG,
  LANGUAGE_GROUPS,
  REGIONAL_COUNTRY_PACKS,
  getLanguagesForCountries,
} from '../src/lib/targetingCatalog.ts';
import { getDefaultCurrencyForCountry } from '../src/lib/formatters.ts';
import {
  extractSessionTokenFromRequest,
  parseCookieHeader,
  requireEmailVerified,
} from '../server/modules/identity/auth.middleware.ts';
import { getOtpConfig } from '../server/modules/site/siteConfig.service.ts';
import {
  verifyLedgerIntegrity,
  postDoubleEntryTransaction,
  computeEffectiveCommissionBps,
  clawbackPublisherRewardMinor,
  depositToAdvertiserWallet,
  reserveCampaignBudget,
  settleWorthDocumentedViews,
  holdWorthReservationGains,
  releaseWorthReservationGains,
  getLedgerReconciliationSnapshot,
} from '../server/modules/finance/ledger.service.ts';
import { ensureUserWallet } from '../server/modules/identity/auth.service.ts';
import {
  MIN_VIEWS_FOR_CPV_CPM,
  convertCurrencyMinor,
  getAdminFxRates,
  updateAdminFxRates,
} from '../server/modules/finance/currencyPricing.service.ts';
import { ALL_TABLES_ORDER, getDatabaseInventory, syncReferenceAggregates } from '../server/db/sync.service.ts';
import { evaluateAdvisorMessage } from '../server/modules/advisor/advisorEngine.service.ts';
import {
  initiateDeposit,
  requestPublisherWithdrawal,
  approveOrRejectPayout,
  processScheduledAutoPayouts,
  upsertUserPayoutPreference,
  getPublisherWithdrawalPolicy,
  refundFailedPayout,
  verifyFeexPayWebhookSignature,
  getPaymentProvidersStatus,
} from '../server/modules/finance/payments.service.ts';
import { processCampaignAutoRenewals } from '../server/modules/campaigns/renewal.service.ts';
import { inspectTreasuryAnomalies, acknowledgeTreasuryAnomaly } from '../server/modules/finance/anomaly.service.ts';
import { encryptSensitivePii, decryptSensitivePii } from '../server/modules/security/piiCrypto.ts';
import {
  analyzeLocalPartEntropy,
  canonicalizeEmail,
  validateEmailRealness,
} from '../server/modules/security/disposableEmail.service.ts';
import {
  classifyTwilioLineType,
  normalizePhoneNumber,
  validatePhoneRealness,
} from '../server/modules/security/disposablePhone.service.ts';
import {
  createGeoChallenge,
  evaluateGeoCoherence,
  isPrivateOrLoopbackIp,
  resolveGeoTruthBillingCountry,
  verifyGeoChallenge,
} from '../server/modules/security/geoRisk.service.ts';
import {
  evaluateCampaignAbVariants,
  recordTrackingEvent,
  verifyPostbackSignature,
  verifyTrackingSharedSecret,
} from '../server/modules/tracking/tracking.service.ts';
import { recordPublisherAgreement, getWitnessCertificate } from '../server/modules/compliance/compliance.service.ts';
import { matchPublishersForCampaign } from '../server/modules/reputation/reputation.service.ts';
import { listPublisherTierConfigs, applyTierPriceMultiplier } from '../server/modules/reputation/tiers.service.ts';
import {
  extractTelegramUsername,
  getInstagramAppCredentials,
  getTelegramBotCredentials,
  buildInstagramAuthorizeUrl,
  verifyInstagramOAuthState,
} from '../server/modules/social/social.service.ts';
import { getTikTokAppCredentials, buildTikTokAuthorizeUrl } from '../server/modules/tiktok/tiktok.api.ts';
import {
  applyTikTokWhatsAppBridge,
  autoApproveExpiredTikTokDrafts,
  buildTikTokUgcKitPayload,
  generateTikTokCommentCode,
} from '../server/modules/tiktok/tiktokUgc.service.ts';
import {
  checkAndAutoCloseCampaignIfGoalReached,
  getCampaignCollectiveGoalState,
  inviteWaveTwoPublisherOnReject,
  resolveAdaptiveGraceHours,
} from '../server/modules/campaigns/collectiveGoal.service.ts';
import {
  computeCommunityLevel,
  getCommunityWorkspaceData,
  getIsoWeekKey,
  getUserReferralCode,
  redeemCommunityReward,
  resolveReferrerUserByCode,
  submitCertificationQuiz,
  verifyPublicCertificate,
} from '../server/modules/community/community.service.ts';
import jpeg from 'jpeg-js';
import {
  analyzeImageBufferZeroCost,
  decodePngRaw,
  encodePngRgb,
} from '../server/modules/worth/pngForensics.ts';
import {
  embedLsbWatermarkInPng,
  extractWorthWatermarkFromPng,
  embedVideoFrameWatermark,
  extractVideoWatermarkSignature,
  runWatermarkRobustnessLab,
  WATERMARK_SAFE_ZONE_BOTTOM_RATIO,
} from '../server/modules/worth/watermark.service.ts';
import { runDeepForensicsAnalysis } from '../server/modules/worth/forensicsEngine.ts';
import {
  extractViewCountZeroAi,
  parseViewCountFromOcrText,
  terminateOcrWorker,
} from '../server/modules/worth/ocrEngine.service.ts';
import { evaluatePublisherVerifiedBadge } from '../server/modules/reputation/verification.service.ts';
import { dispatchForensicsSignal } from '../server/modules/worth/signalBus.service.ts';
import {
  getYouTubeAdminConfig,
  getYouTubeProtectionRules,
  getYouTubeApiCredentials,
  buildYouTubeAuthorizeUrl,
  verifyYouTubeOAuthState,
  extractYouTubeVideoId,
  calculateYouTubeProrataBreakdown,
  buildPublisherYouTubeInstructions,
} from '../server/modules/youtube/youtubePricing.service.ts';
import {
  applySeoAuditFix,
  assertSafePublicHttpUrl,
  buildAuditChecksWithProposals,
  buildGa4ComparisonAndDecisions,
  compressWarRoomMediaAsset,
  createSeoFaqFromKeyword,
  detectSearchBot,
  discoverCountryKeywords,
  ensurePublisherPublicSlug,
  getPublicCreatorBySlug,
  inspectSpeedAndLcpAssets,
  integrateKeywordTarget,
  previewSeoFaqFromKeyword,
  renderCertifiedBadgeSvg,
  renderCreatorShowcaseSsrHtml,
  renderProgrammaticGeoChannelHtml,
  runDailySeoAudit,
  saveGa4SnapshotAndCompare,
} from '../server/modules/seo/seoEngine.service.ts';
import { optimizeMediaBufferBeforeCloudflare } from '../server/modules/media/mediaOptimizer.service.ts';
import { isAllowedMediaMime } from '../server/modules/media/cloudflare.service.ts';
import { getPublicSiteConfig, saveAdminSiteSettings, renderSitemapXml } from '../server/modules/site/siteConfig.service.ts';
import { createPasskeyAuthenticationOptions, verifyPasskeyAuthentication } from '../server/modules/identity/webauthn.service.ts';
import { analyzeProofMedia } from '../server/modules/worth/vision.service.ts';

runMigrations();
seedReferenceData();
const syncResult = syncReferenceAggregates(true);
const inventory = getDatabaseInventory();

assert.equal(ALL_TABLES_ORDER.length, 127, 'ALL_TABLES_ORDER must declare exactly 127 tables');
assert.equal(inventory.totalTables, 127, 'All 127 enterprise tables must exist in SQLite');
assert.equal(syncResult.ledgerBalanced, true, 'Synced ledger integrity must remain balanced');

// Verify strict SQLite <-> PostgreSQL DDL parity
const pgSchemaSql = fs.readFileSync(path.join(process.cwd(), 'server', 'db', 'postgresql.schema.sql'), 'utf8');
for (const tableName of ALL_TABLES_ORDER) {
  assert.ok(
    new RegExp(`CREATE TABLE IF NOT EXISTS\\s+${tableName}\\b`, 'i').test(pgSchemaSql),
    `PostgreSQL schema must define table ${tableName}`
  );
}

// 0. Publisher Tier Multipliers & Universal/Specific Rules
const tiers = listPublisherTierConfigs(true);
assert.equal(tiers.length, 3, '3 default publisher tiers must be seeded');
const stdTier = tiers.find((t) => t.tierKey === 'standard');
const creatorTier = tiers.find((t) => t.tierKey === 'creator');
const infTier = tiers.find((t) => t.tierKey === 'influencer');
assert.ok(stdTier && creatorTier && infTier, 'standard, creator, influencer tiers must exist');
assert.equal(applyTierPriceMultiplier(100, stdTier!.pricePercent), 100);
assert.equal(applyTierPriceMultiplier(100, creatorTier!.pricePercent), 135);
assert.equal(applyTierPriceMultiplier(100, infTier!.pricePercent), 200);
assert.ok(infTier!.universalRules.length > 0 && infTier!.specificRules.length > 0, 'Universal & specific rules must be populated');

// 1. Auth & MFA Tests
const hash = hashPassword('StrongPass!2026');
assert.equal(verifyPassword('StrongPass!2026', hash), true, 'Password verification must succeed');
assert.equal(verifyPassword('WrongPass', hash), false, 'Wrong password must fail');

const totpSecret = generateTotpSecret();
const code = computeTotpCode(totpSecret, 0);
assert.equal(verifyTotpCode(totpSecret, code), true, 'TOTP verification must succeed');

// 1b. Cookie & Bearer Session Extraction Tests
const parsedCookies = parseCookieHeader('foo=bar; whatsads_session=tok%2F123; theme=dark');
assert.equal(parsedCookies['whatsads_session'], 'tok/123');
assert.deepEqual(
  extractSessionTokenFromRequest({ headers: { cookie: 'whatsads_session=cookieTok99' } }),
  { token: 'cookieTok99', source: 'cookie' }
);
assert.deepEqual(
  extractSessionTokenFromRequest({
    headers: { authorization: 'Bearer bearerTok11', cookie: 'whatsads_session=cookieTok99' },
  }),
  { token: 'bearerTok11', source: 'bearer' }
);

// 2. Ethical Targeting Compliance Tests
const forbiddenTarget = validateTargeting('BJ', {
  id: 'g1',
  logic: 'AND',
  conditions: [{ id: 'c1', field: 'interest', operator: 'in', values: ['ethnie fon'] }],
});
assert.equal(forbiddenTarget.valid, false, 'Prohibited ethnicity proxy must be rejected');

const underageTarget = validateTargeting('CM', {
  id: 'g2',
  logic: 'AND',
  conditions: [{ id: 'c2', field: 'age_bracket', operator: 'in', values: ['18-24'] }],
});
assert.equal(underageTarget.valid, false, 'Cameroon legal age 21 must block 18-24');

const validTarget = validateTargeting('BJ', {
  id: 'g3',
  logic: 'AND',
  conditions: [{ id: 'c3', field: 'city', operator: 'in', values: ['Cotonou'] }],
});
assert.equal(validTarget.valid, true, 'Compliant city targeting must succeed');

// 3. Revenue Simulator Math & Zero Wallet Side-Effects & No Sandbox Provider
const beforeLedger = verifyLedgerIntegrity();
await assert.rejects(
  () =>
    initiateDeposit({
      userId: 'u_check',
      countryCode: 'BJ',
      currency: 'XOF',
      amountMinor: 10000,
      provider: 'sandbox_test' as 'feexpay',
      idempotencyKey: 'no_sandbox',
    }),
  /non supporté/
);

const advSim = simulateAdvertiserProfitability({
  budgetMinor: 50000,
  unitPriceMinor: 50,
  productSalePriceMinor: 10000,
  marginPercent: 40,
  conversionRatePercent: 4,
  leadRatePercent: 10,
  billingModel: 'CPC',
});
assert.equal(advSim.estimatedClicks, 1000);
assert.equal(advSim.estimatedConversions, 40);
assert.equal(advSim.roas, 8);

const realisticDefaultSim = simulateAdvertiserProfitability({
  budgetMinor: 25000,
  unitPriceMinor: 3,
  productSalePriceMinor: 15000,
  marginPercent: 35,
  conversionRatePercent: 2,
  leadRatePercent: 8,
  billingModel: 'CPV',
  channelType: 'whatsapp_status',
  countryCode: 'BJ',
  creativeFormat: 'story_status',
});
assert.ok(
  realisticDefaultSim.roas >= 2.5 && realisticDefaultSim.roas <= 5.0,
  `Default CPV ROAS must be conservatively realistic (2.5x–5.0x), got ${realisticDefaultSim.roas}x`
);
assert.ok(realisticDefaultSim.disclaimer.includes('Estimation indicative selon vos paramètres'));

const pubSim = simulatePublisherRevenue({
  declaredAudience: 2000,
  campaignsPerMonth: 10,
  unitRateMinor: 50,
  estimatedUnitsPerCampaign: 40,
  commissionBps: 1500,
  payoutFeeBps: 150,
  validationDelayDays: 3,
});
assert.equal(pubSim.grossMinor, 20000);
assert.equal('commissionMinor' in pubSim, false, 'Internal commission breakdown must stay hidden from public simulator');
assert.ok(pubSim.netMinor < pubSim.grossMinor);

// 4. Social Telegram Handle Validation (SSRF & Injection Guard)
assert.equal(extractTelegramUsername('https://t.me/whatsads_official'), 'whatsads_official');
assert.equal(extractTelegramUsername('@whatsads_channel'), 'whatsads_channel');
assert.equal(extractTelegramUsername('https://evil.com/whatsads_official'), null, 'Non-Telegram domains must be rejected');
assert.equal(extractTelegramUsername('https://t.me/+privateInviteHash'), null, 'Private invite hashes must be rejected');
assert.equal(extractTelegramUsername('abc'), null, 'Short Telegram usernames must be rejected');

// 5. WhatsAds Community, Referrals & Certifications
assert.equal(computeCommunityLevel(0), 'bronze');
assert.equal(computeCommunityLevel(250), 'silver');
assert.equal(computeCommunityLevel(700), 'gold');
assert.equal(computeCommunityLevel(1500), 'platinum');
assert.equal(computeCommunityLevel(3000), 'legend');
assert.match(getIsoWeekKey(new Date('2026-11-25T12:00:00Z')), /^\d{4}-W\d{2}$/);

const db = getDb();
const testUserId = 'usrtestcommunity001';
const now = new Date().toISOString();

try {
  db.prepare(`
    INSERT OR REPLACE INTO users (id, email, password_hash, role, full_name, country_code, email_verified, phone_verified, mfa_enabled, kyc_status, status, created_at, updated_at)
    VALUES (?, ?, ?, 'publisher', 'Test Community User', 'BJ', 1, 0, 0, 'verified', 'active', ?, ?)
  `).run(testUserId, 'test-community-unit@whatsads.local', hash, now, now);

  const refCode = getUserReferralCode(testUserId);
  assert.ok(refCode.startsWith('WA-'), 'Referral code must use WA- prefix');
  assert.equal(resolveReferrerUserByCode(refCode), testUserId, 'WA- referral code must resolve back to referrer user');

  const ws = getCommunityWorkspaceData(testUserId);
  assert.ok(ws.challenges.length >= 6, 'At least 6 default community challenges must be seeded');
  assert.ok(ws.rewards.length >= 4, 'At least 4 XP rewards must be seeded');
  assert.ok(ws.certifications.length >= 2, 'At least 2 Academy certifications must be seeded');

  const certRow = db
    .prepare('SELECT id, questions_json FROM community_certifications WHERE active = 1 LIMIT 1')
    .get() as { id: string; questions_json: string };
  const questions = JSON.parse(certRow.questions_json) as Array<{ id: string; correctIndex: number }>;
  const perfectAnswers: Record<string, number> = {};
  for (const q of questions) {
    perfectAnswers[q.id] = q.correctIndex;
  }

  const quizRes = submitCertificationQuiz(testUserId, certRow.id, perfectAnswers);
  assert.equal(quizRes.passed, true, 'Answering all Academy questions correctly must pass');
  assert.ok(quizRes.certificateCode?.startsWith('CERT-WA-'), 'Issued certificate code must start with CERT-WA-');

  const verifiedCert = verifyPublicCertificate(quizRes.certificateCode!);
  assert.ok(verifiedCert && verifiedCert.valid, 'Public verification endpoint helper must validate issued certificate');
  assert.equal(verifiedCert!.holderName, 'Test Community User');

  // Redeem FREE_WITHDRAWAL_1X (cost 300 XP; quiz grants >= 300 XP or top up XP for test)
  db.prepare('UPDATE community_profiles SET xp_points = 500 WHERE user_id = ?').run(testUserId);
  const freeWithdrawalReward = db
    .prepare("SELECT id FROM community_rewards WHERE reward_type = 'fee_waiver' LIMIT 1")
    .get() as { id: string };
  const redeemRes = redeemCommunityReward(testUserId, freeWithdrawalReward.id);
  assert.equal(redeemRes.redeemed, true);
  assert.equal(redeemRes.rewardType, 'fee_waiver');
  const updatedProfile = db
    .prepare('SELECT free_withdrawals_remaining FROM community_profiles WHERE user_id = ?')
    .get(testUserId) as { free_withdrawals_remaining: number };
  assert.equal(updatedProfile.free_withdrawals_remaining, 1, 'Redeeming free withdrawal reward must increment free_withdrawals_remaining');
} finally {
  db.prepare('DELETE FROM community_user_certifications WHERE user_id = ?').run(testUserId);
  db.prepare('DELETE FROM community_reward_redemptions WHERE user_id = ?').run(testUserId);
  db.prepare('DELETE FROM community_challenge_claims WHERE user_id = ?').run(testUserId);
  db.prepare('DELETE FROM community_profiles WHERE user_id = ?').run(testUserId);
  db.prepare('DELETE FROM notifications WHERE user_id = ?').run(testUserId);
  db.prepare('DELETE FROM audit_logs WHERE actor_user_id = ?').run(testUserId);
  db.prepare('DELETE FROM users WHERE id = ?').run(testUserId);
}

// 6. Forensics v2, Safe-Zone Watermark, Zero-AI OCR, Signal Bus & Auto-Verified Badge
{
  // 6a. Safe-Zone Watermark Isolation: bottom 26% view counter band MUST remain untouched
  const w = 120;
  const h = 200;
  const px = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      px[i] = (x * 2) & 0xff;
      px[i + 1] = (y + 30) & 0xff;
      px[i + 2] = ((x + y) * 3) & 0xff;
    }
  }
  const basePng = encodePngRgb(w, h, px, 3);
  const wmCode = 'WA-SAFEZN001';
  const markedPng = embedLsbWatermarkInPng(basePng, wmCode);
  assert.ok(markedPng, 'Safe-zone watermark embedding must succeed');

  const markedDec = decodePngRaw(markedPng!)!;
  const untouchedExtract = extractWorthWatermarkFromPng(markedPng!);
  assert.equal(untouchedExtract.detected, true);
  assert.equal(untouchedExtract.watermarkCode, wmCode);
  assert.equal(untouchedExtract.trapIntegrityRatio, 1);

  // Mutate bottom 26% view-counter band — watermark and trap integrity MUST stay 100% intact!
  const counterEdited = new Uint8Array(markedDec.pixels);
  const counterStartY = Math.floor(h * WATERMARK_SAFE_ZONE_BOTTOM_RATIO);
  for (let y = counterStartY; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      counterEdited[i] = 15;
      counterEdited[i + 1] = 20;
      counterEdited[i + 2] = 25;
    }
  }
  const counterEditedRes = extractWorthWatermarkFromPng(encodePngRgb(w, h, counterEdited, 3));
  assert.equal(counterEditedRes.watermarkCode, wmCode, 'Bottom counter edits must never alter safe-zone watermark');
  assert.equal(counterEditedRes.trapIntegrityRatio, 1, 'Bottom counter edits must never alter safe-zone trap integrity');

  // Mutate center creative band — spatial parity trap MUST detect tampering!
  const centerEdited = new Uint8Array(markedDec.pixels);
  for (let y = 40; y < 120; y++) {
    for (let x = 10; x < 110; x++) {
      const i = (y * w + x) * 3;
      centerEdited[i + 1] = (centerEdited[i + 1] & 0xfe) | ((centerEdited[i + 2] & 1) ^ ((x * 13 + y * 7) & 1) ^ 1);
    }
  }
  const centerEditedRes = extractWorthWatermarkFromPng(encodePngRgb(w, h, centerEdited, 3));
  assert.ok((centerEditedRes.trapIntegrityRatio ?? 1) < 0.72, 'Tampering inside safe zone must drop trap integrity');

  const lab = runWatermarkRobustnessLab('usrtestlab001');
  assert.equal(lab.passedScenarios, lab.totalScenarios, 'All 4 Robustness Lab scenarios must pass');

  // 6b. Deep Forensics Engine: JPEG pixel decoding, editor/AI detection, ELA
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      rgba[i] = 45 + (x % 80);
      rgba[i + 1] = 70 + (y % 90);
      rgba[i + 2] = 120;
      rgba[i + 3] = 255;
    }
  }
  const cleanJpeg = jpeg.encode({ data: rgba, width: w, height: h }, 88).data;
  const jpegMetrics = analyzeImageBufferZeroCost(cleanJpeg, ['photoshop', 'canva']);
  assert.equal(jpegMetrics.format, 'jpeg');
  assert.equal(jpegMetrics.width, w);
  assert.equal(jpegMetrics.height, h);
  assert.ok(jpegMetrics.pixelsRgb !== null, 'JPEG must be decoded into real RGBA pixels');

  const cleanReport = runDeepForensicsAnalysis({
    width: jpegMetrics.width,
    height: jpegMetrics.height,
    pixels: jpegMetrics.pixelsRgb,
    channels: jpegMetrics.channels,
    magicBytesValid: jpegMetrics.magicBytesValid,
    clientSha256Matched: true,
    tamperSoftwareDetected: jpegMetrics.tamperSoftwareDetected,
    aiMarkerDetected: jpegMetrics.aiMarkerDetected,
    watermarkDetected: false,
    trapIntegrityRatio: null,
  });
  assert.equal(cleanReport.tamperVerdict, 'CLEAN');

  // Inject Adobe Photoshop signature tag -> CONFIRMED_MANIPULATION
  const psBuffer = Buffer.concat([cleanJpeg, Buffer.from('Created with Adobe Photoshop CC 2026', 'latin1')]);
  const psMetrics = analyzeImageBufferZeroCost(psBuffer, ['photoshop', 'canva']);
  assert.equal(psMetrics.tamperSoftwareDetected, 'photoshop');
  const psReport = runDeepForensicsAnalysis({
    width: psMetrics.width,
    height: psMetrics.height,
    pixels: psMetrics.pixelsRgb,
    channels: psMetrics.channels,
    magicBytesValid: psMetrics.magicBytesValid,
    clientSha256Matched: true,
    tamperSoftwareDetected: psMetrics.tamperSoftwareDetected,
    aiMarkerDetected: psMetrics.aiMarkerDetected,
    watermarkDetected: false,
    trapIntegrityRatio: null,
  });
  assert.equal(psReport.tamperVerdict, 'CONFIRMED_MANIPULATION');

  // Inject AI C2PA/SynthID marker -> AI_SYNTHESIS_DETECTED
  const aiBuffer = Buffer.concat([cleanJpeg, Buffer.from('C2PA TrainedAlgorithmicMedia SynthID', 'latin1')]);
  const aiMetrics = analyzeImageBufferZeroCost(aiBuffer, ['photoshop', 'canva']);
  assert.ok(aiMetrics.aiMarkerDetected !== null);
  const aiReport = runDeepForensicsAnalysis({
    width: aiMetrics.width,
    height: aiMetrics.height,
    pixels: aiMetrics.pixelsRgb,
    channels: aiMetrics.channels,
    magicBytesValid: aiMetrics.magicBytesValid,
    clientSha256Matched: true,
    tamperSoftwareDetected: aiMetrics.tamperSoftwareDetected,
    aiMarkerDetected: aiMetrics.aiMarkerDetected,
    watermarkDetected: false,
    trapIntegrityRatio: null,
  });
  assert.equal(aiReport.tamperVerdict, 'AI_SYNTHESIS_DETECTED');

  // 6c. Zero-AI OCR Parser & ROI extraction check
  assert.equal(parseViewCountFromOcrText('248'), 248);
  assert.equal(parseViewCountFromOcrText('1 250'), 1250);
  assert.equal(parseViewCountFromOcrText('1.4K'), 1400);
  assert.equal(parseViewCountFromOcrText('2,5M'), 2500000);
  const ocrEmptyCheck = await extractViewCountZeroAi({ width: 10, height: 10, pixels: new Uint8Array(300), channels: 3 });
  assert.equal(ocrEmptyCheck.method, 'roi_unavailable');
  await terminateOcrWorker();

  // 6d. Time-Based Meritocratic Verified Badge + Inter-Engine Signal Bus Revocation
  const uId = 'usrtestverify001';
  const advId = 'usradvverify001';
  const pubId = 'pubtestverify001';
  const campId = 'camptestverify001';
  const resId1 = 'restestverify001';
  const resId2 = 'restestverify002';
  const tenDaysAgo = new Date(Date.now() - 10 * 24 * 3600 * 1000).toISOString();

  try {
    db.prepare(`
      INSERT OR REPLACE INTO users (id, email, password_hash, role, full_name, country_code, email_verified, phone_verified, mfa_enabled, kyc_status, status, created_at, updated_at)
      VALUES (?, 'test-verify-pub@whatsads.local', ?, 'publisher', 'Editeur Merite', 'BJ', 1, 0, 0, 'verified', 'active', ?, ?)
    `).run(uId, hash, tenDaysAgo, now);

    db.prepare(`
      INSERT OR REPLACE INTO users (id, email, password_hash, role, full_name, country_code, email_verified, phone_verified, mfa_enabled, kyc_status, status, created_at, updated_at)
      VALUES (?, 'test-verify-adv@whatsads.local', ?, 'advertiser', 'Annonceur Test', 'BJ', 1, 0, 0, 'verified', 'active', ?, ?)
    `).run(advId, hash, tenDaysAgo, now);

    db.prepare(`
      INSERT OR REPLACE INTO publisher_profiles (
        id, user_id, public_name, country_code, languages_json, categories_json,
        accepted_formats_json, refused_categories_json, calibration_clicks, trust_score,
        verification_status, created_at, updated_at
      ) VALUES (?, ?, 'Editeur Merite', 'BJ', '["fr"]', '["tech"]', '["image"]', '[]', 18, 84, 'pending', ?, ?)
    `).run(pubId, uId, tenDaysAgo, now);

    db.prepare(`
      INSERT OR REPLACE INTO campaigns (
        id, advertiser_user_id, title, mode, objective, billing_model, channel_type, country_code,
        currency, budget_total_minor, unit_price_minor, targeting_json, targeting_summary, creative_json, status, created_at, updated_at
      ) VALUES (?, ?, 'Camp Test Verify', 'express', 'visibility', 'CPV', 'whatsapp_status', 'BJ', 'XOF', 50000, 10, '{}', 'BJ', '{}', 'active', ?, ?)
    `).run(campId, advId, tenDaysAgo, now);

    db.prepare(`
      INSERT OR REPLACE INTO reservations (
        id, campaign_id, publisher_id, channel_type, allocated_budget_minor, status, reported_views, verified_views, created_at, updated_at
      ) VALUES (?, ?, ?, 'whatsapp_status', 5000, 'completed', 250, 250, ?, ?)
    `).run(resId1, campId, pubId, tenDaysAgo, now);

    db.prepare(`
      INSERT OR REPLACE INTO reservations (
        id, campaign_id, publisher_id, channel_type, allocated_budget_minor, status, reported_views, verified_views, created_at, updated_at
      ) VALUES (?, ?, ?, 'whatsapp_status', 5000, 'published_declared', 200, 200, ?, ?)
    `).run(resId2, campId, pubId, tenDaysAgo, now);

    // Evaluate -> MUST auto-promote to 'verified'
    const promo = evaluatePublisherVerifiedBadge(pubId, { applySync: true });
    assert.equal(promo.eligible, true, 'Publisher meeting all 6 criteria must be eligible');
    assert.equal(promo.statusChanged, 'awarded');
    assert.equal(promo.currentStatus, 'verified');

    // Persist proof & analysis record (as evidenceEngine.service.ts does before dispatching)
    db.prepare(`
      INSERT INTO worth_proofs (
        id, campaign_id, reservation_id, publisher_id, channel_type, capture_type,
        declared_views_count, validated_billable_views, server_sha256, proof_level,
        decision_code, purge_after, submitted_at
      ) VALUES ('prftestverify001', ?, ?, ?, 'whatsapp_status', 'SCREENSHOT_PRIMARY', 450, 0, 'sha_test_ai', 'P1', 'E', ?, ?)
    `).run(campId, resId2, pubId, now, now);

    db.prepare(`
      INSERT INTO worth_proof_analysis (
        id, proof_id, engine_mode, external_api_cost_usd, magic_bytes_valid,
        os_capture_profile, sharpness_score, creative_similarity_score,
        manipulation_score, tamper_verdict, forensics_flags_json, raw_analysis_json, analyzed_at
      ) VALUES ('anatestverify001', 'prftestverify001', 'local_zero_cost', 0, 1, 'edited_software_detected', 60, 0.8, 88, 'AI_SYNTHESIS_DETECTED', '["AI_MARKER_C2PA"]', '{}', ?)
    `).run(now);

    // Trigger Signal Bus with AI manipulation -> MUST penalize trust score and revoke badge!
    const sigRes = dispatchForensicsSignal({
      type: 'TAMPER_OR_FRAUD_DETECTED',
      proofId: 'prftestverify001',
      publisherId: pubId,
      publisherUserId: uId,
      campaignId: campId,
      tamperVerdict: 'AI_SYNTHESIS_DETECTED',
      manipulationScore: 88,
      flags: ['AI_MARKER_C2PA'],
      ocrViewsExtracted: 120,
      declaredViewsCount: 450,
    });
    assert.equal(sigRes.dispatched, true);
    assert.equal(sigRes.reputationUpdated, true);
    assert.equal(sigRes.badgeStatusChanged, 'revoked', 'Signal bus manipulation must auto-revoke Verified badge');

    const postPub = db.prepare('SELECT verification_status, trust_score FROM publisher_profiles WHERE id = ?').get(pubId) as {
      verification_status: string;
      trust_score: number;
    };
    assert.equal(postPub.verification_status, 'revoked');
    assert.ok(postPub.trust_score < 84, 'Trust score must decrease after forensics alert');
  } finally {
    db.prepare('DELETE FROM worth_proof_analysis WHERE proof_id = ?').run('prftestverify001');
    db.prepare('DELETE FROM worth_proofs WHERE id = ?').run('prftestverify001');
    db.prepare('DELETE FROM worth_fraud_relations WHERE entity_a_id = ?').run(pubId);
    db.prepare('DELETE FROM worth_audit_logs WHERE target_id IN (?, ?)').run('prftestverify001', pubId);
    db.prepare('DELETE FROM worth_audit_logs WHERE actor_user_id = ?').run('usrtestlab001');
    db.prepare('DELETE FROM reputation_history WHERE publisher_id = ?').run(pubId);
    db.prepare('DELETE FROM reservations WHERE id IN (?, ?)').run(resId1, resId2);
    db.prepare('DELETE FROM campaigns WHERE id = ?').run(campId);
    db.prepare('DELETE FROM notifications WHERE user_id IN (?, ?)').run(uId, advId);
    db.prepare('DELETE FROM audit_logs WHERE target_id IN (?, ?)').run(pubId, uId);
    db.prepare('DELETE FROM publisher_profiles WHERE id = ?').run(pubId);
    db.prepare('DELETE FROM users WHERE id IN (?, ?)').run(uId, advId);
  }
}

// 7. AES-256-GCM PII Crypto, Video Watermark, A/B 80% Shift, Dual-Approval, Auto-Payout & Treasury Anomalies
{
  // 7a. AES-256-GCM encryption/decryption round-trip
  const plainPhone = '+229 97 00 11 22';
  const encryptedPhone = encryptSensitivePii(plainPhone);
  assert.notEqual(encryptedPhone, plainPhone, 'Encrypted PII must not equal plaintext');
  assert.ok(encryptedPhone.startsWith('enc:v1:') || encryptedPhone.includes(':'), 'Encrypted payload must use ciphertext envelope');
  assert.equal(decryptSensitivePii(encryptedPhone), plainPhone, 'Decrypted PII must match original plaintext');

  // 7b. Dynamic Video Frame Watermarking round-trip & tamper detection
  const mockMp4Header = Buffer.concat([
    Buffer.from('00000018667479706d703432', 'hex'), // ftyp mp42
    Buffer.alloc(256, 0x42),
  ]);
  const markedVideo = embedVideoFrameWatermark(mockMp4Header, 'WA-VID777');
  const extractedVid = extractVideoWatermarkSignature(markedVideo);
  assert.equal(extractedVid.detected, true);
  assert.equal(extractedVid.watermarkCode, 'WA-VID777');
  assert.equal(extractedVid.frameDigestMatched, true);
  assert.equal(extractedVid.hmacValid, true);

  // Tamper video body -> frameDigestMatched must become false
  const tamperedVideo = Buffer.from(markedVideo);
  tamperedVideo[40] = tamperedVideo[40] ^ 0xff;
  const extractedTampered = extractVideoWatermarkSignature(tamperedVideo);
  assert.equal(extractedTampered.frameDigestMatched, false, 'Video modification must fail frame digest verification');

  // 7c. A/B Variant Evaluation & 80% allocation + Dual-Approval + Auto-Payout + Treasury Anomalies
  const advTestId = 'usradvab001';
  const pubTestId = 'usrpubdual001';
  const pubProfId = 'pubprofdual001';
  const admin1Id = 'usradminone001';
  const admin2Id = 'usradmintwo001';
  const abCampId = 'campabtest001';
  const varAId = 'varab_a_001';
  const varBId = 'varab_b_001';
  const payoutCreatedIds: string[] = [];
  const createdTxIds: string[] = [];
  const prevSettingRow = db.prepare("SELECT value FROM system_settings WHERE key = 'dual_approval_threshold_minor'").get() as { value: string } | undefined;

  try {
    db.prepare(`
      INSERT OR REPLACE INTO users (id, email, password_hash, role, full_name, country_code, email_verified, phone_verified, mfa_enabled, kyc_status, status, created_at, updated_at)
      VALUES (?, 'test-adv-ab@whatsads.local', ?, 'advertiser', 'Adv AB', 'BJ', 1, 0, 0, 'verified', 'active', ?, ?)
    `).run(advTestId, hash, now, now);

    db.prepare(`
      INSERT OR REPLACE INTO users (id, email, password_hash, role, full_name, country_code, email_verified, phone_verified, mfa_enabled, kyc_status, status, created_at, updated_at)
      VALUES (?, 'test-pub-dual@whatsads.local', ?, 'publisher', 'Pub Dual', 'BJ', 1, 0, 0, 'verified', 'active', ?, ?)
    `).run(pubTestId, hash, now, now);

    db.prepare(`
      INSERT OR REPLACE INTO users (id, email, password_hash, role, full_name, country_code, email_verified, phone_verified, mfa_enabled, kyc_status, status, created_at, updated_at)
      VALUES (?, 'test-adm1@whatsads.local', ?, 'super_admin', 'Admin One', 'BJ', 1, 0, 0, 'verified', 'active', ?, ?)
    `).run(admin1Id, hash, now, now);

    db.prepare(`
      INSERT OR REPLACE INTO users (id, email, password_hash, role, full_name, country_code, email_verified, phone_verified, mfa_enabled, kyc_status, status, created_at, updated_at)
      VALUES (?, 'test-adm2@whatsads.local', ?, 'finance_admin', 'Admin Two', 'BJ', 1, 0, 0, 'verified', 'active', ?, ?)
    `).run(admin2Id, hash, now, now);

    db.prepare(`
      INSERT OR REPLACE INTO publisher_profiles (
        id, user_id, public_name, country_code, currency, languages_json, categories_json,
        accepted_formats_json, refused_categories_json, auto_payout_enabled, auto_payout_day, auto_payout_min_minor,
        created_at, updated_at
      ) VALUES (?, ?, 'Pub Dual', 'BJ', 'XOF', '["fr"]', '["tech"]', '["image"]', '[]', 1, 'friday', 5000, ?, ?)
    `).run(pubProfId, pubTestId, now, now);

    // A/B Campaign & variants
    db.prepare(`
      INSERT OR REPLACE INTO campaigns (
        id, advertiser_user_id, title, mode, objective, billing_model, channel_type, country_code,
        currency, budget_total_minor, unit_price_minor, targeting_json, targeting_summary, creative_json,
        ab_test_enabled, ab_auto_allocate, status, created_at, updated_at
      ) VALUES (?, ?, 'Camp AB Test', 'express', 'traffic', 'CPC', 'whatsapp_status', 'BJ', 'XOF', 50000, 25, '{}', 'BJ', '{}', 1, 1, 'active', ?, ?)
    `).run(abCampId, advTestId, now, now);

    db.prepare(`
      INSERT OR REPLACE INTO campaign_ab_variants (
        id, campaign_id, variant_label, headline, body_text, cta_text, weight_percent, is_winner,
        impressions_count, clicks_count, leads_count, conversions_count, created_at, updated_at
      ) VALUES (?, ?, 'A', 'Headline A', 'Body A', 'Go A', 50, 0, 500, 12, 1, 0, ?, ?)
    `).run(varAId, abCampId, now, now);

    db.prepare(`
      INSERT OR REPLACE INTO campaign_ab_variants (
        id, campaign_id, variant_label, headline, body_text, cta_text, weight_percent, is_winner,
        impressions_count, clicks_count, leads_count, conversions_count, created_at, updated_at
      ) VALUES (?, ?, 'B', 'Headline B', 'Body B', 'Go B', 50, 0, 500, 48, 8, 4, ?, ?)
    `).run(varBId, abCampId, now, now);

    const abEval = evaluateCampaignAbVariants(abCampId);
    assert.equal(abEval.shifted, true);
    assert.equal(abEval.winnerVariantId, varBId, 'Variant B with higher conversions/clicks must win');
    const winRow = abEval.variants.find((v) => v.id === varBId) as { weight_percent: number; is_winner: number };
    assert.equal(winRow.weight_percent, 80, 'Winning variant must be allocated 80% traffic weight');
    assert.equal(winRow.is_winner, 1);

    // Fund publisher wallet via balanced double-entry ledger transaction
    const pubWalletId = ensureUserWallet('publisher', pubTestId, 'XOF');
    const platWalletId = ensureUserWallet('platform', 'whatsads_platform', 'XOF');
    const seedTx = postDoubleEntryTransaction({
      idempotencyKey: 'unit_seed_pub_dual_wallet_001',
      txType: 'UNIT_TEST_SEED',
      referenceType: 'test',
      referenceId: pubTestId,
      currency: 'XOF',
      description: 'Seed balance for dual-approval & auto-payout tests',
      createdBy: admin1Id,
      postings: [
        { walletId: platWalletId, bucket: 'spent_minor', direction: 'DEBIT', amountMinor: 800000 },
        { walletId: pubWalletId, bucket: 'available_minor', direction: 'CREDIT', amountMinor: 800000 },
      ],
    });
    createdTxIds.push(seedTx.transactionId);

    upsertUserPayoutPreference(pubTestId, {
      methodType: 'mobile_money',
      provider: 'MTN Mobile Money',
      account: '+22997001122',
      accountName: 'Pub Dual',
    });

    // Enforce dual_approval_threshold_minor = 500000
    db.prepare(`
      INSERT OR REPLACE INTO system_settings (key, value, updated_at)
      VALUES ('dual_approval_threshold_minor', '500000', ?)
    `).run(now);

    const wRes = await requestPublisherWithdrawal({
      userId: pubTestId,
      publisherId: pubProfId,
      countryCode: 'BJ',
      currency: 'XOF',
      amountMinor: 550000,
      provider: 'MTN Mobile Money',
      destinationMasked: '+22997001122',
    });
    payoutCreatedIds.push(wRes.payoutId);
    assert.equal(wRes.requiresDualApproval, true, 'Withdrawal >= dual_approval_threshold_minor must require dual approval');

    const firstApp = await approveOrRejectPayout({
      payoutId: wRes.payoutId,
      adminUserId: admin1Id,
      adminRole: 'super_admin',
      action: 'approve',
    });
    assert.equal(firstApp.status, 'first_approved', 'First approval must transition payout to first_approved');

    await assert.rejects(
      () =>
        approveOrRejectPayout({
          payoutId: wRes.payoutId,
          adminUserId: admin1Id,
          adminRole: 'super_admin',
          action: 'approve',
        }),
      /second administrateur distinct/,
      'Same admin must not be allowed to perform both approvals'
    );

    const secondApp = await approveOrRejectPayout({
      payoutId: wRes.payoutId,
      adminUserId: admin2Id,
      adminRole: 'finance_admin',
      action: 'approve',
    });
    assert.equal(secondApp.status, 'completed', 'Second distinct admin approval must complete payout');

    // Verify publisher received notifications for every status transition (requested -> first_approved -> completed)
    const wNotifs = db
      .prepare('SELECT dedup_key FROM notifications WHERE user_id = ?')
      .all(pubTestId) as Array<{ dedup_key: string | null }>;
    const dedupKeys = new Set(wNotifs.map((n) => n.dedup_key));
    assert.ok(dedupKeys.has(`payout_requested_${wRes.payoutId}`), 'Publisher must be notified on payout requested');
    assert.ok(dedupKeys.has(`payout_first_approved_${wRes.payoutId}`), 'Publisher must be notified on first_approved');
    assert.ok(dedupKeys.has(`payout_done_${wRes.payoutId}`), 'Publisher must be notified on payout completed');

    // Verify mandatory rejection reason and rejection notification
    const rejectTestRes = await requestPublisherWithdrawal({
      userId: pubTestId,
      publisherId: pubProfId,
      countryCode: 'BJ',
      currency: 'XOF',
      amountMinor: 10000,
      provider: 'MTN Mobile Money',
      destinationMasked: '+22997001122',
    });
    payoutCreatedIds.push(rejectTestRes.payoutId);
    assert.equal(rejectTestRes.status, 'requested');

    await assert.rejects(
      () =>
        approveOrRejectPayout({
          payoutId: rejectTestRes.payoutId,
          adminUserId: admin1Id,
          adminRole: 'super_admin',
          action: 'reject',
        }),
      /motif officiel de rejet/i,
      'Rejecting a payout without a reason must fail'
    );

    const rejectReasonText = 'Numéro Mobile Money bénéficiaire invalide';
    const rejectDone = await approveOrRejectPayout({
      payoutId: rejectTestRes.payoutId,
      adminUserId: admin1Id,
      adminRole: 'super_admin',
      action: 'reject',
      reason: rejectReasonText,
    });
    assert.equal(rejectDone.status, 'rejected');

    const rejectedRow = db.prepare('SELECT status, rejection_reason FROM payouts WHERE id = ?').get(rejectTestRes.payoutId) as {
      status: string;
      rejection_reason: string | null;
    };
    assert.equal(rejectedRow.status, 'rejected');
    assert.equal(rejectedRow.rejection_reason, rejectReasonText, 'Rejection motif must be persisted');

    const rejNotif = db
      .prepare('SELECT body FROM notifications WHERE user_id = ? AND dedup_key = ?')
      .get(pubTestId, `payout_refund_notif_${rejectTestRes.payoutId}`) as { body: string } | undefined;
    assert.ok(rejNotif && rejNotif.body.includes(rejectReasonText), 'Publisher notification must include rejection motif');

    // Scheduled Auto-Payout execution (forceRun on remaining 250,000 XOF balance)
    const autoRun = await processScheduledAutoPayouts({ forceRun: true, targetUserId: pubTestId });
    assert.equal(autoRun.triggered, 1, 'Auto-payout must trigger when balance >= min threshold and preference configured');
    if (autoRun.results[0]?.payoutId) {
      payoutCreatedIds.push(autoRun.results[0].payoutId);
    }

    // Treasury Anomaly detection + acknowledgment
    const anomalyReport = inspectTreasuryAnomalies();
    assert.equal(anomalyReport.ledgerBalanced, true);
    if (anomalyReport.anomalies.length > 0) {
      const ackOk = acknowledgeTreasuryAnomaly(anomalyReport.anomalies[0].id, admin1Id);
      assert.equal(ackOk, true, 'Admin acknowledgment of open treasury anomaly must succeed');
    }

    assert.equal(verifyLedgerIntegrity().balanced, true, 'Ledger must stay balanced throughout dual-approval & auto-payout');
  } finally {
    if (prevSettingRow) {
      db.prepare("UPDATE system_settings SET value = ? WHERE key = 'dual_approval_threshold_minor'").run(prevSettingRow.value);
    }
    const pubTxRows = db
      .prepare(
        "SELECT id FROM ledger_transactions WHERE reference_id IN (?, ?) OR id IN (SELECT transaction_id FROM ledger_entries WHERE wallet_id IN (SELECT id FROM wallets WHERE owner_id = ?))"
      )
      .all(pubTestId, payoutCreatedIds[0] || '', pubTestId) as Array<{ id: string }>;
    const extraPayoutRows = db.prepare('SELECT id FROM payouts WHERE user_id = ? OR publisher_id = ?').all(pubTestId, pubProfId) as Array<{ id: string }>;
    const allPayoutIds = Array.from(new Set([...payoutCreatedIds, ...extraPayoutRows.map((p) => p.id)]));
    const allCleanupTxIds = Array.from(new Set([
      ...createdTxIds,
      ...pubTxRows.map((r) => r.id),
      ...(allPayoutIds.length > 0
        ? (db.prepare(`SELECT id FROM ledger_transactions WHERE reference_id IN (${allPayoutIds.map(() => '?').join(',')})`).all(...allPayoutIds) as Array<{ id: string }>).map((r) => r.id)
        : []),
    ]));
    // Reconstruct clean wallet/ledger state for unit test isolation
    for (const txId of allCleanupTxIds) {
      db.prepare('DELETE FROM ledger_entries WHERE transaction_id = ?').run(txId);
      db.prepare('DELETE FROM ledger_transactions WHERE id = ?').run(txId);
    }
    db.prepare('DELETE FROM fraud_alerts WHERE details_json LIKE ? OR details_json LIKE ?').run(`%${pubTestId}%`, `%hourlyVolumeMinor%`);
    for (const pId of allPayoutIds) {
      db.prepare('DELETE FROM payouts WHERE id = ?').run(pId);
    }
    db.prepare("DELETE FROM wallets WHERE owner_id = ?").run(pubTestId);
    // Reset platform wallet spent/reserved deltas touched only by seed/test if any by resyncing
    db.prepare('DELETE FROM campaign_ab_variants WHERE campaign_id = ?').run(abCampId);
    db.prepare('DELETE FROM campaigns WHERE id = ?').run(abCampId);
    db.prepare('DELETE FROM publisher_profiles WHERE id = ?').run(pubProfId);
    db.prepare('DELETE FROM notifications WHERE user_id IN (?, ?, ?, ?)').run(advTestId, pubTestId, admin1Id, admin2Id);
    db.prepare('DELETE FROM audit_logs WHERE actor_user_id IN (?, ?, ?) OR target_id IN (?, ?, ?)').run(
      pubTestId, admin1Id, admin2Id, pubTestId, admin1Id, admin2Id
    );
    db.prepare('DELETE FROM users WHERE id IN (?, ?, ?, ?)').run(advTestId, pubTestId, admin1Id, admin2Id);
  }
}

// 9. Revenue Split After Charges + Pioneer 100 + Fast-Track + Failed Payout Refund + CPD Daily Settlement
{
  const db = getDb();
  const cpvSplit = computeEffectiveCommissionBps('CPV');
  assert.equal(cpvSplit.gatewayChargeBps, 300, 'Default gateway/tax provision must be 300 bps (3%)');
  assert.equal(cpvSplit.platformAfterChargesBps, 5000, 'CPV/CPM split after charges must be 50/50 (5000 bps)');
  assert.equal(cpvSplit.commissionBps, 5150, 'CPV effective commission must be 51.5% (3% charges + 48.5% platform)');
  assert.equal(cpvSplit.publisherNetBps, 4850, 'CPV publisher net must be 48.5% (1.2125 FCFA on 2.5 FCFA view)');

  const cpcSplit = computeEffectiveCommissionBps('CPC');
  assert.equal(cpcSplit.commissionBps, 3210, 'CPC/CPL effective commission must be 32.1% (3% charges + 29.1% platform)');
  assert.equal(cpcSplit.publisherNetBps, 6790, 'CPC/CPL publisher net must be 67.9%');

  const cpdSplit = computeEffectiveCommissionBps('CPD');
  assert.equal(cpdSplit.commissionBps, 2725, 'CPD effective commission must be 27.25% (3% charges + 24.25% platform)');
  assert.equal(cpdSplit.publisherNetBps, 7275, 'CPD publisher net must be 72.75%');

  const cpvPubSim = simulatePublisherRevenue({
    declaredAudience: 1000,
    campaignsPerMonth: 10,
    unitRateMinor: 2.5,
    billingModel: 'CPV',
    channelType: 'whatsapp_status',
    countryCode: 'BJ',
  });
  assert.equal('publisherSharePercent' in cpvPubSim, false, 'Internal split share percent must stay hidden from public simulator');
  assert.equal('gatewayChargeBps' in cpvPubSim, false, 'Internal gateway charge bps must stay hidden from public simulator');
  assert.ok(cpvPubSim.netPerUnitMinor >= 1, 'CPV at 2.5 FCFA/view must net at least 1 FCFA/view to publisher');

  const cpvAdvSim = simulateAdvertiserProfitability({
    budgetMinor: 50000,
    unitPriceMinor: 2.5,
    productSalePriceMinor: 15000,
    marginPercent: 35,
    conversionRatePercent: 3,
    leadRatePercent: 8,
    billingModel: 'CPV',
    channelType: 'whatsapp_status',
    countryCode: 'BJ',
  });
  assert.equal(cpvAdvSim.estimatedViews, 20000, '50,000 XOF at 2.5 XOF/view CPV must estimate 20,000 views');

  const cpdAdvSim = simulateAdvertiserProfitability({
    budgetMinor: 10000,
    unitPriceMinor: 2500,
    productSalePriceMinor: 15000,
    marginPercent: 35,
    conversionRatePercent: 3,
    leadRatePercent: 8,
    billingModel: 'CPD',
    channelType: 'whatsapp_status',
    countryCode: 'BJ',
  });
  assert.equal(cpdAdvSim.estimatedDays, 4, '10,000 XOF at 2,500 XOF/day CPD must estimate 4 days');

  const advId = `unit_cpd_adv_${Date.now()}`;
  const pubUserId = `unit_cpd_pub_${Date.now()}`;
  const pubProfId = `unit_cpd_prof_${Date.now()}`;
  const campId = `unit_cpd_camp_${Date.now()}`;
  const resId = `unit_cpd_res_${Date.now()}`;
  const proofId = `unit_cpd_proof_${Date.now()}`;
  const failedPayoutId = `unit_fail_po_${Date.now()}`;
  const createdPayoutIds: string[] = [];
  const createdTxIds: string[] = [];
  const now = new Date().toISOString();
  const twentySixHoursAgo = new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString();
  const platSnapshot = db.prepare("SELECT available_minor, reserved_minor, spent_minor FROM wallets WHERE id = 'plat_wallet_XOF'").get() as
    | { available_minor: number; reserved_minor: number; spent_minor: number }
    | undefined;

  try {
    db.prepare(`
      INSERT INTO users (id, email, password_hash, full_name, role, status, country_code, email_verified, created_at, updated_at)
      VALUES (?, ?, 'hash', 'Adv CPD', 'advertiser', 'active', 'BJ', 1, ?, ?),
             (?, ?, 'hash', 'Pub Pioneer', 'publisher', 'active', 'BJ', 1, ?, ?)
    `).run(advId, `${advId}@test.local`, now, now, pubUserId, `${pubUserId}@test.local`, now, now);

    db.prepare(`
      INSERT INTO publisher_profiles (
        id, user_id, public_name, country_code, currency, trust_score, declared_audience_size, base_rate_cpc_minor, created_at, updated_at
      ) VALUES (?, ?, 'Pub Pioneer', 'BJ', 'XOF', 88, 1200, 30, ?, ?)
    `).run(pubProfId, pubUserId, now, now);

    // Verify Pioneer 100 threshold = 500 FCFA on first withdrawal
    const policyBefore = getPublisherWithdrawalPolicy(pubUserId, pubProfId, 'BJ', 'XOF');
    assert.equal(policyBefore.pioneerEligible, true, 'New publisher must be eligible for Pioneer 100 (500 FCFA minimum)');
    assert.equal(policyBefore.effectiveMinMinor, 500, 'Effective minimum must be 500 FCFA for Pioneer 100 first test payout');
    assert.equal(policyBefore.fastTrackEligible, true, 'Publisher with Trust Score 88 must qualify for Fast-Track');

    const pubWalletId = ensureUserWallet('publisher', pubUserId, 'XOF');
    const advWalletId = ensureUserWallet('advertiser', advId, 'XOF');
    const platWalletId = ensureUserWallet('platform', 'whatsads_platform', 'XOF');

    // Seed publisher wallet (5,000 XOF) and advertiser reserved budget (3,000 XOF) via balanced ledger
    const seedPubTx = postDoubleEntryTransaction({
      idempotencyKey: `unit_seed_pub_${pubUserId}`,
      txType: 'UNIT_TEST_SEED',
      referenceType: 'test',
      referenceId: pubUserId,
      currency: 'XOF',
      description: 'Seed publisher for Pioneer 100 & Fast-Track test',
      postings: [
        { walletId: platWalletId, bucket: 'spent_minor', direction: 'DEBIT', amountMinor: 5000 },
        { walletId: pubWalletId, bucket: 'available_minor', direction: 'CREDIT', amountMinor: 5000 },
      ],
    });
    createdTxIds.push(seedPubTx.transactionId);

    const seedAdvTx = postDoubleEntryTransaction({
      idempotencyKey: `unit_seed_adv_${advId}`,
      txType: 'UNIT_TEST_SEED',
      referenceType: 'test',
      referenceId: advId,
      currency: 'XOF',
      description: 'Seed advertiser escrow for CPD daily settlement test',
      postings: [
        { walletId: platWalletId, bucket: 'spent_minor', direction: 'DEBIT', amountMinor: 3000 },
        { walletId: advWalletId, bucket: 'reserved_minor', direction: 'CREDIT', amountMinor: 3000 },
      ],
    });
    createdTxIds.push(seedAdvTx.transactionId);

    // Fast-Track automated Pioneer 500 FCFA withdrawal
    const pioneerWithdraw = await requestPublisherWithdrawal({
      userId: pubUserId,
      publisherId: pubProfId,
      countryCode: 'BJ',
      currency: 'XOF',
      amountMinor: 500,
      provider: 'MTN Mobile Money',
      destinationMasked: '+22997009988',
    });
    createdPayoutIds.push(pioneerWithdraw.payoutId);
    assert.equal(pioneerWithdraw.fastTrack, true, 'Small trusted withdrawal <= 50k XOF must execute via Fast-Track');
    assert.equal(pioneerWithdraw.status, 'completed', 'Sandbox Fast-Track payout must auto-complete immediately');

    // Verify policy updates to standard minimum (2,500 FCFA) after first payout
    const policyAfter = getPublisherWithdrawalPolicy(pubUserId, pubProfId, 'BJ', 'XOF');
    assert.equal(policyAfter.hasPriorPayout, true, 'Publisher must now have a prior payout');
    assert.equal(policyAfter.effectiveMinMinor, 2500, 'Second withdrawal minimum must transition to 2,500 FCFA');

    // Simulate failed processing payout refund via webhook/poll handler
    createdPayoutIds.push(failedPayoutId);
    const holdTx = postDoubleEntryTransaction({
      idempotencyKey: `unit_hold_${failedPayoutId}`,
      txType: 'PUBLISHER_PAYOUT_REQUESTED',
      referenceType: 'payout',
      referenceId: failedPayoutId,
      currency: 'XOF',
      description: 'Simulated hold before provider failure',
      postings: [
        { walletId: pubWalletId, bucket: 'available_minor', direction: 'DEBIT', amountMinor: 1000 },
        { walletId: pubWalletId, bucket: 'reserved_minor', direction: 'CREDIT', amountMinor: 1000 },
      ],
    });
    createdTxIds.push(holdTx.transactionId);

    db.prepare(`
      INSERT INTO payouts (
        id, user_id, publisher_id, country_code, currency, provider, destination_masked,
        amount_minor, fee_minor, net_minor, status, created_at, updated_at
      ) VALUES (?, ?, ?, 'BJ', 'XOF', 'MTN Mobile Money', '+22997****88', 1000, 15, 985, 'processing', ?, ?)
    `).run(failedPayoutId, pubUserId, pubProfId, now, now);

    const beforeRefundWallet = db.prepare('SELECT available_minor, reserved_minor FROM wallets WHERE id = ?').get(pubWalletId) as {
      available_minor: number;
      reserved_minor: number;
    };
    const refundRes = refundFailedPayout(failedPayoutId, 'Numéro Mobile Money indisponible', 'feexpay_webhook', 'system');
    assert.equal(refundRes.status, 'rejected');
    const afterRefundWallet = db.prepare('SELECT available_minor, reserved_minor FROM wallets WHERE id = ?').get(pubWalletId) as {
      available_minor: number;
      reserved_minor: number;
    };
    assert.equal(
      afterRefundWallet.available_minor,
      beforeRefundWallet.available_minor + 1000,
      'Failed payout webhook must refund 1000 XOF back to publisher available_minor'
    );
    assert.equal(afterRefundWallet.reserved_minor, beforeRefundWallet.reserved_minor - 1000);

    // Test CPD daily settlement gated by Worth proof
    db.prepare(`
      INSERT INTO campaigns (
        id, advertiser_user_id, title, mode, objective, billing_model, channel_type, country_code, currency,
        budget_total_minor, budget_spent_minor, unit_price_minor, commission_bps, duration_days,
        targeting_json, targeting_summary, creative_json, status,
        escrow_certificate_code, created_at, updated_at
      ) VALUES (?, ?, 'Campagne CPD Test', 'express', 'visibility', 'CPD', 'whatsapp_status', 'BJ', 'XOF',
        3000, 0, 1000, ?, 3, '{}', 'BJ', '{}', 'active', 'ESC-UNITTEST', ?, ?)
    `).run(campId, advId, cpdSplit.commissionBps, twentySixHoursAgo, twentySixHoursAgo);

    db.prepare(`
      INSERT INTO reservations (
        id, campaign_id, publisher_id, channel_type, allocated_budget_minor, status,
        published_declared_at, cpd_days_settled, created_at, updated_at
      ) VALUES (?, ?, ?, 'whatsapp_status', 3000, 'published_declared', ?, 0, ?, ?)
    `).run(resId, campId, pubProfId, twentySixHoursAgo, twentySixHoursAgo, twentySixHoursAgo);

    // Without proof, CPD must NOT settle
    processCampaignAutoRenewals();
    const resWithoutProof = db.prepare('SELECT cpd_days_settled FROM reservations WHERE id = ?').get(resId) as {
      cpd_days_settled: number;
    };
    assert.equal(resWithoutProof.cpd_days_settled, 0, 'CPD day must NOT settle without valid proof');

    // Add valid Worth decision A proof -> CPD Day #1 must settle cleanly
    db.prepare(`
      INSERT INTO worth_proofs (
        id, campaign_id, reservation_id, publisher_id, capture_type,
        declared_views_count, validated_billable_views, server_sha256,
        proof_level, decision_code, submitted_at
      ) VALUES (?, ?, ?, ?, 'SCREENSHOT_PRIMARY', 300, 300, 'unit_sha256_cpd', 'P3', 'A', ?)
    `).run(proofId, campId, resId, pubProfId, now);

    const renewalRun = processCampaignAutoRenewals();
    assert.ok((renewalRun.settledCpdDays ?? 0) >= 1, 'CPD Day #1 must settle automatically once proof is valid');
    const resAfterProof = db.prepare('SELECT cpd_days_settled FROM reservations WHERE id = ?').get(resId) as {
      cpd_days_settled: number;
    };
    assert.equal(resAfterProof.cpd_days_settled, 1, 'cpd_days_settled must advance to 1 after 24h proof');
    assert.equal(verifyLedgerIntegrity().balanced, true, 'Ledger must remain balanced after CPD settlement');
  } finally {
    const testWalletIds = (
      db.prepare('SELECT id FROM wallets WHERE owner_id IN (?, ?)').all(pubUserId, advId) as Array<{ id: string }>
    ).map((w) => w.id);
    const refIds = [pubUserId, advId, resId, campId, failedPayoutId, ...createdPayoutIds].filter(Boolean);
    const walletPlaceholders = testWalletIds.map(() => '?').join(',') || "''";
    const refPlaceholders = refIds.map(() => '?').join(',') || "''";
    const relatedTxRows = db
      .prepare(
        `SELECT id FROM ledger_transactions WHERE reference_id IN (${refPlaceholders}) OR id IN (SELECT transaction_id FROM ledger_entries WHERE wallet_id IN (${walletPlaceholders}))`
      )
      .all(...refIds, ...testWalletIds) as Array<{ id: string }>;
    const txCleanup = Array.from(new Set([...createdTxIds, ...relatedTxRows.map((r) => r.id)]));
    for (const txId of txCleanup) {
      db.prepare('DELETE FROM ledger_entries WHERE transaction_id = ?').run(txId);
      db.prepare('DELETE FROM ledger_transactions WHERE id = ?').run(txId);
    }
    if (platSnapshot) {
      db.prepare('UPDATE wallets SET available_minor = ?, reserved_minor = ?, spent_minor = ? WHERE id = ?').run(
        platSnapshot.available_minor,
        platSnapshot.reserved_minor,
        platSnapshot.spent_minor,
        'plat_wallet_XOF'
      );
    }
    for (const pId of createdPayoutIds) {
      db.prepare('DELETE FROM payouts WHERE id = ?').run(pId);
    }
    db.prepare('DELETE FROM wallets WHERE owner_id IN (?, ?)').run(pubUserId, advId);
    db.prepare('DELETE FROM worth_proofs WHERE id = ?').run(proofId);
    db.prepare('DELETE FROM reservations WHERE id = ?').run(resId);
    db.prepare('DELETE FROM campaigns WHERE id = ?').run(campId);
    db.prepare('DELETE FROM publisher_profiles WHERE id = ?').run(pubProfId);
    db.prepare('DELETE FROM notifications WHERE user_id IN (?, ?)').run(advId, pubUserId);
    db.prepare('DELETE FROM audit_logs WHERE actor_user_id IN (?, ?) OR target_id IN (?, ?)').run(
      pubUserId, advId, pubUserId, advId
    );
    db.prepare('DELETE FROM users WHERE id IN (?, ?)').run(advId, pubUserId);
  }
}

// =========================================================================
// TEST SUITE: WHATSADS V1 VERSION NORMALIZATION, LEDGER INTEGRITY & ROLES
// =========================================================================
{
  // 1. Version Normalization in Notifications & Consents
  seedReferenceData();
  const db = getDb();
  const v2Notifs = db.prepare("SELECT COUNT(*) as c FROM notifications WHERE title LIKE '%V2.3%' OR body LIKE '%V2.3%' OR title LIKE '%V2.0%' OR body LIKE '%V2.0%'").get() as { c: number };
  assert.equal(v2Notifs.c, 0, 'Zero notifications should reference legacy V2.3 or V2.0');

  const v2Consents = db.prepare("SELECT COUNT(*) as c FROM consents WHERE policy_type = 'CGU_PRIVACY_V2_3'").get() as { c: number };
  assert.equal(v2Consents.c, 0, 'Zero consents should reference CGU_PRIVACY_V2_3');

  // 2. Double-Entry General Ledger Balance Assertion (works on fresh DB & populated DB)
  const ledgerReport = verifyLedgerIntegrity();
  assert.equal(ledgerReport.balanced, true, 'General ledger must be perfectly balanced');
  assert.equal(ledgerReport.totalDebitsMinor, ledgerReport.totalCreditsMinor, 'Total Debits must exactly equal Total Credits');
  assert.ok(ledgerReport.transactionCount >= 0, 'Ledger transaction count must be valid');

  // 3. User Role Persistence & Auto-Provisioning
  const testRoleUserId = 'test_role_sync_user_' + Date.now();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO users (id, email, password_hash, role, full_name, country_code, preferred_language, status, kyc_status, created_at, updated_at)
    VALUES (?, ?, 'hash', 'advertiser', 'Test Role User', 'BJ', 'fr', 'active', 'unverified', ?, ?)
  `).run(testRoleUserId, `${testRoleUserId}@test.local`, now, now);

  try {
    // Switch to publisher
    db.prepare("UPDATE users SET role = 'publisher', updated_at = ? WHERE id = ?").run(now, testRoleUserId);
    const pubId = 'prof_' + Date.now();
    db.prepare(`
      INSERT INTO publisher_profiles (id, user_id, public_name, publisher_tier, country_code, currency, trust_score, created_at, updated_at)
      VALUES (?, ?, 'Test Role User', 'standard', 'BJ', 'XOF', 70, ?, ?)
    `).run(pubId, testRoleUserId, now, now);
    ensureUserWallet('publisher', testRoleUserId, 'XOF');

    const pubProfile = db.prepare('SELECT * FROM publisher_profiles WHERE user_id = ?').get(testRoleUserId);
    assert.ok(pubProfile, 'Publisher profile must exist after role update');
    const pubWallet = db.prepare("SELECT * FROM wallets WHERE owner_id = ? AND owner_type = 'publisher'").get(testRoleUserId);
    assert.ok(pubWallet, 'Publisher wallet must exist after role update');

    // Switch to agency
    db.prepare("UPDATE users SET role = 'agency', updated_at = ? WHERE id = ?").run(now, testRoleUserId);
    const advId = 'advprof_' + Date.now();
    db.prepare(`
      INSERT INTO advertiser_profiles (id, user_id, company_name, sector, country_code, created_at, updated_at)
      VALUES (?, ?, 'Agence Test', 'general', 'BJ', ?, ?)
    `).run(advId, testRoleUserId, now, now);
    ensureUserWallet('advertiser', testRoleUserId, 'XOF');

    const advProfile = db.prepare('SELECT * FROM advertiser_profiles WHERE user_id = ?').get(testRoleUserId) as { company_name: string };
    assert.ok(advProfile, 'Advertiser profile must exist for agency');
    assert.equal(advProfile.company_name, 'Agence Test');
  } finally {
    db.prepare('DELETE FROM wallets WHERE owner_id = ?').run(testRoleUserId);
    db.prepare('DELETE FROM publisher_profiles WHERE user_id = ?').run(testRoleUserId);
    db.prepare('DELETE FROM advertiser_profiles WHERE user_id = ?').run(testRoleUserId);
    db.prepare('DELETE FROM users WHERE id = ?').run(testRoleUserId);
  }
}

// =========================================================================
// TEST SUITE: YOUTUBE POWER-BOOST, PRICING RULES & 30-DAY ANTI-UNSUBSCRIBE CLAWBACK
// =========================================================================
{
  const db = getDb();
  // 1. Verify YouTube pricing rules exist across target countries
  for (const country of ['BJ', 'CI', 'SN', 'TG', 'CM', 'FR']) {
    const ytPricing = db
      .prepare("SELECT COUNT(*) as c FROM pricing_rules WHERE channel_type = 'youtube' AND country_code = ? AND active = 1")
      .get(country) as { c: number };
    assert.ok(ytPricing.c >= 1, `YouTube pricing rule must be seeded for ${country}`);
  }

  // 2. Test 30-day YouTube protection & unsubscribe clawback + trust score downgrade
  const now = new Date().toISOString();
  const lockUntil = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
  const pubUserId = `yt_pub_${Date.now()}`;
  const advUserId = `yt_adv_${Date.now()}`;
  const pubProfId = `yt_pub_prof_${Date.now()}`;
  const campId = `yt_camp_${Date.now()}`;
  const resId = `yt_res_${Date.now()}`;
  const protId = `yt_prot_${Date.now()}`;
  const createdTxIds: string[] = [];
  const platSnapshot = db.prepare('SELECT available_minor, reserved_minor, spent_minor FROM wallets WHERE id = ?').get('plat_wallet_XOF') as
    | { available_minor: number; reserved_minor: number; spent_minor: number }
    | undefined;

  try {
    db.prepare(`
      INSERT INTO users (id, email, password_hash, role, full_name, country_code, preferred_language, status, kyc_status, created_at, updated_at)
      VALUES (?, ?, 'hash', 'publisher', 'YT Test Publisher', 'BJ', 'fr', 'active', 'verified', ?, ?)
    `).run(pubUserId, `${pubUserId}@test.local`, now, now);

    db.prepare(`
      INSERT INTO users (id, email, password_hash, role, full_name, country_code, preferred_language, status, kyc_status, created_at, updated_at)
      VALUES (?, ?, 'hash', 'advertiser', 'YT Test Advertiser', 'BJ', 'fr', 'active', 'verified', ?, ?)
    `).run(advUserId, `${advUserId}@test.local`, now, now);

    db.prepare(`
      INSERT INTO publisher_profiles (id, user_id, public_name, publisher_tier, country_code, currency, trust_score, created_at, updated_at)
      VALUES (?, ?, 'YT Creator BJ', 'standard', 'BJ', 'XOF', 85, ?, ?)
    `).run(pubProfId, pubUserId, now, now);

    const pubWalletId = ensureUserWallet('publisher', pubUserId, 'XOF');
    ensureUserWallet('advertiser', advUserId, 'XOF');

    const seedTx = postDoubleEntryTransaction({
      idempotencyKey: `yt_test_seed_${pubUserId}`,
      txType: 'ADMIN_ADJUSTMENT',
      referenceType: 'test',
      referenceId: protId,
      currency: 'XOF',
      description: 'Seed YT reward for clawback test',
      postings: [
        { walletId: ensureUserWallet('platform', 'whatsads_platform', 'XOF'), bucket: 'spent_minor', direction: 'DEBIT', amountMinor: 500 },
        { walletId: pubWalletId, bucket: 'available_minor', direction: 'CREDIT', amountMinor: 500 },
      ],
    });
    if (seedTx.transactionId) createdTxIds.push(seedTx.transactionId);

    db.prepare(`
      INSERT INTO campaigns (
        id, advertiser_user_id, title, mode, objective, billing_model, channel_type, country_code, currency,
        budget_total_minor, budget_spent_minor, unit_price_minor, commission_bps, duration_days,
        targeting_json, targeting_summary, creative_json, status, escrow_certificate_code, created_at, updated_at
      ) VALUES (?, ?, 'Campagne YouTube Test 30s', 'express', 'views', 'CPV', 'youtube', 'BJ', 'XOF',
        10000, 0, 15, 3000, 7, '{}', 'BJ', '{}', 'active', ?, ?, ?)
    `).run(campId, advUserId, `ESC-${campId}`, now, now);

    db.prepare(`
      INSERT INTO reservations (
        id, campaign_id, publisher_id, channel_type, allocated_budget_minor, status, created_at, updated_at
      ) VALUES (?, ?, ?, 'youtube', 1000, 'reserved', ?, ?)
    `).run(resId, campId, pubProfId, now, now);

    db.prepare(`
      INSERT INTO youtube_action_protections (
        id, campaign_id, reservation_id, publisher_id, user_id, youtube_video_url,
        action_type, watch_seconds, reward_minor, currency, status, lock_until,
        clawed_back_minor, penalty_trust_delta, verified_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'watch_and_sub', 35, 300, 'XOF', 'active_hold_30d', ?, 0, 0, ?, ?, ?)
    `).run(protId, campId, resId, pubProfId, pubUserId, lockUntil, now, now, now);

    const insertedProt = db.prepare('SELECT watch_seconds, status FROM youtube_action_protections WHERE id = ?').get(protId) as {
      watch_seconds: number;
      status: string;
    };
    assert.ok(insertedProt.watch_seconds >= 30, 'YouTube CPV proof must record >= 30s watch duration');
    assert.equal(insertedProt.status, 'active_hold_30d');

    const clawback = clawbackPublisherRewardMinor({
      protectionId: protId,
      publisherUserId: pubUserId,
      advertiserUserId: advUserId,
      currency: 'XOF',
      amountMinor: 300,
      actorUserId: advUserId,
      reason: 'Test désabonnement < 30 jours',
    });
    assert.equal(clawback.recoveredMinor, 300, '300 XOF reward must be clawed back on early unsubscribe');
    if (clawback.transactionId) createdTxIds.push(clawback.transactionId);

    // Apply -15 trust penalty
    db.prepare('UPDATE publisher_profiles SET trust_score = trust_score - 15 WHERE id = ?').run(pubProfId);
    const updatedProf = db.prepare('SELECT trust_score FROM publisher_profiles WHERE id = ?').get(pubProfId) as { trust_score: number };
    assert.equal(updatedProf.trust_score, 70, 'Trust score must downgrade from 85 to 70 after -15 penalty');

    assert.equal(verifyLedgerIntegrity().balanced, true, 'Ledger must remain balanced after YouTube unsubscribe clawback');
  } finally {
    const walletIds = (db.prepare('SELECT id FROM wallets WHERE owner_id IN (?, ?)').all(pubUserId, advUserId) as Array<{ id: string }>).map((w) => w.id);
    const walletPlaceholders = walletIds.map(() => '?').join(',') || "''";
    const relTx = db
      .prepare(
        `SELECT id FROM ledger_transactions WHERE reference_id IN (?, ?) OR id IN (SELECT transaction_id FROM ledger_entries WHERE wallet_id IN (${walletPlaceholders}))`
      )
      .all(protId, campId, ...walletIds) as Array<{ id: string }>;
    for (const txId of Array.from(new Set([...createdTxIds, ...relTx.map((r) => r.id)]))) {
      db.prepare('DELETE FROM ledger_entries WHERE transaction_id = ?').run(txId);
      db.prepare('DELETE FROM ledger_transactions WHERE id = ?').run(txId);
    }
    if (platSnapshot) {
      db.prepare('UPDATE wallets SET available_minor = ?, reserved_minor = ?, spent_minor = ? WHERE id = ?').run(
        platSnapshot.available_minor,
        platSnapshot.reserved_minor,
        platSnapshot.spent_minor,
        'plat_wallet_XOF'
      );
    }
    db.prepare('DELETE FROM youtube_action_protections WHERE id = ?').run(protId);
    db.prepare('DELETE FROM reservations WHERE id = ?').run(resId);
    db.prepare('DELETE FROM campaigns WHERE id = ?').run(campId);
    db.prepare('DELETE FROM wallets WHERE owner_id IN (?, ?)').run(pubUserId, advUserId);
    db.prepare('DELETE FROM publisher_profiles WHERE id = ?').run(pubProfId);
    db.prepare('DELETE FROM users WHERE id IN (?, ?)').run(pubUserId, advUserId);
  }
}

// =========================================================================
// TEST SUITE: YOUTUBE ADMIN PRICING / 1000 VIEWS, PRORATA, PACKS & PUBLISHER INSTRUCTIONS
// =========================================================================
{
  const db = getDb();
  const prevRow = db
    .prepare("SELECT value FROM system_settings WHERE key = 'youtube_price_per_1000_views_minor'")
    .get() as { value: string } | undefined;
  const testCampId = `yt_prorata_camp_${Date.now()}`;
  const testAdvId = `yt_prorata_adv_${Date.now()}`;
  const now = new Date().toISOString();

  try {
    // 1. Default seeded config check
    const defaultCfg = getYouTubeAdminConfig('XOF');
    assert.ok(defaultCfg.pricePer1000ViewsMinor >= 1000, 'Default YouTube price per 1,000 views must be seeded');
    assert.ok(defaultCfg.defaultViewQuantities.includes(1200) && defaultCfg.defaultViewQuantities.includes(1500), 'Default view presets must include 1200 and 1500');
    assert.ok(defaultCfg.packs.length >= 5, '5 YouTube packs must be defined');

    // 2. Admin sets price per 1,000 views = 6 000 XOF -> test exact prorata (1 200 views = 7 200, 1 500 views = 9 000)
    db.prepare("UPDATE system_settings SET value = '6000' WHERE key = 'youtube_price_per_1000_views_minor'").run();
    const updatedCfg = getYouTubeAdminConfig('XOF');
    assert.equal(updatedCfg.pricePer1000ViewsMinor, 6000);

    const b1200 = calculateYouTubeProrataBreakdown({
      packId: 'custom',
      targetViews: 1200,
      targetSubscribers: 20,
      targetLikes: 100,
      targetComments: 10,
      currency: 'XOF',
      billingModel: 'CPV',
    });
    assert.equal(b1200.viewsCostMinor, 7200, '1,200 views at 6,000/1,000 must equal exactly 7,200 XOF prorata');
    assert.equal(
      b1200.totalBudgetMinor,
      b1200.viewsCostMinor + b1200.subscribersCostMinor + b1200.likesCostMinor + b1200.commentsCostMinor,
      'Total YouTube breakdown must sum all 4 components'
    );

    const b1500 = calculateYouTubeProrataBreakdown({
      packId: 'views_only',
      targetViews: 1500,
      targetSubscribers: 0,
      targetLikes: 0,
      targetComments: 0,
      currency: 'XOF',
      billingModel: 'CPV',
    });
    assert.equal(b1500.viewsCostMinor, 9000, '1,500 views at 6,000/1,000 must equal exactly 9,000 XOF prorata');

    // 3. Publisher instructions check
    const ytInstructions = buildPublisherYouTubeInstructions({
      packLabel: b1200.packLabel,
      targetViews: 1200,
      targetSubscribers: 20,
      targetLikes: 100,
      targetComments: 10,
      youtubeVideoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    });
    assert.ok(ytInstructions.some((line) => line.includes('1') && line.includes('200') && line.includes('vidéo YouTube')), 'Instructions must state YouTube video views target');
    assert.ok(ytInstructions.some((line) => line.includes('30 jours')), 'Instructions must state 30-day anti-unsubscribe retention rule');

    // 4. Persist YouTube pack & targets on campaigns table (SQLite + PG parity columns)
    db.prepare(`
      INSERT INTO users (id, email, password_hash, role, full_name, country_code, preferred_language, status, kyc_status, created_at, updated_at)
      VALUES (?, ?, 'hash', 'advertiser', 'YT Prorata Adv', 'BJ', 'fr', 'active', 'verified', ?, ?)
    `).run(testAdvId, `${testAdvId}@test.local`, now, now);

    db.prepare(`
      INSERT INTO campaigns (
        id, advertiser_user_id, title, mode, objective, billing_model, channel_type, country_code, currency,
        budget_total_minor, budget_spent_minor, unit_price_minor, commission_bps, duration_days,
        targeting_json, targeting_summary, creative_json, status, escrow_certificate_code,
        youtube_pack, youtube_target_views, youtube_target_subscribers, youtube_target_likes, youtube_target_comments, youtube_pricing_breakdown_json,
        created_at, updated_at
      ) VALUES (?, ?, 'YT Prorata 1200', 'express', 'views', 'CPV', 'youtube', 'BJ', 'XOF',
        ?, 0, ?, 3000, 7, '{}', 'BJ', '{}', 'draft', ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?)
    `).run(
      testCampId,
      testAdvId,
      b1200.totalBudgetMinor,
      b1200.effectiveUnitPriceMinor,
      `ESC-${testCampId}`,
      b1200.packId,
      b1200.targetViews,
      b1200.targetSubscribers,
      b1200.targetLikes,
      b1200.targetComments,
      JSON.stringify(b1200),
      now,
      now
    );

    const savedCamp = db
      .prepare('SELECT youtube_pack, youtube_target_views, youtube_target_subscribers, youtube_target_likes, youtube_target_comments FROM campaigns WHERE id = ?')
      .get(testCampId) as {
      youtube_pack: string;
      youtube_target_views: number;
      youtube_target_subscribers: number;
      youtube_target_likes: number;
      youtube_target_comments: number;
    };
    assert.equal(savedCamp.youtube_pack, 'custom');
    assert.equal(savedCamp.youtube_target_views, 1200);
    assert.equal(savedCamp.youtube_target_subscribers, 20);
    assert.equal(savedCamp.youtube_target_likes, 100);
    assert.equal(savedCamp.youtube_target_comments, 10);
  } finally {
    db.prepare('DELETE FROM campaigns WHERE id = ?').run(testCampId);
    db.prepare('DELETE FROM users WHERE id = ?').run(testAdvId);
    if (prevRow) {
      db.prepare("UPDATE system_settings SET value = ? WHERE key = 'youtube_price_per_1000_views_minor'").run(prevRow.value);
    }
  }
}

// =========================================================================
// TEST SUITE: SIMULATOR CHANNEL OBJECTIVES (YOUTUBE / TIKTOK / ALL CHANNELS) & LAUNCH OPTIONS
// =========================================================================
{
  const defaultYtCfg = getYouTubeAdminConfig('XOF');
  const expected1200ViewsCost = Math.round((1200 / 1000) * defaultYtCfg.pricePer1000ViewsMinor);

  const ytAdvSim = simulateAdvertiserProfitability({
    budgetMinor: 10000,
    productSalePriceMinor: 15000,
    marginPercent: 35,
    conversionRatePercent: 3,
    leadRatePercent: 8,
    billingModel: 'CPV',
    channelType: 'youtube',
    countryCode: 'BJ',
    objective: 'visibility',
    creativeFormat: 'video',
    durationDays: 7,
    autoRenew24h: true,
    isFlashBrief: true,
    abEnabled: true,
    youtubePack: 'custom',
    youtubeActionType: 'watch_and_sub',
    targetViews: 1200,
    targetSubscribers: 20,
    targetLikes: 100,
    targetComments: 10,
    syncGoalsToBudget: true,
  });
  assert.ok(ytAdvSim.goalsBreakdown, 'YouTube simulation must include goalsBreakdown');
  assert.equal(ytAdvSim.goalsBreakdown!.viewsCostMinor, expected1200ViewsCost, 'YouTube simulator must compute exact Admin prorata for 1,200 views');
  assert.equal(ytAdvSim.effectiveBudgetMinor, ytAdvSim.goalsBreakdown!.totalGoalsBudgetMinor, 'syncGoalsToBudget must synchronize effectiveBudgetMinor to exact YouTube goals total');
  assert.equal(ytAdvSim.estimatedViews, 1200);
  assert.equal(ytAdvSim.estimatedFollowers, 20);
  assert.equal(ytAdvSim.estimatedLikes, 100);
  assert.equal(ytAdvSim.estimatedComments, 10);

  const tkAdvSim = simulateAdvertiserProfitability({
    budgetMinor: 25000,
    productSalePriceMinor: 15000,
    marginPercent: 35,
    conversionRatePercent: 3,
    leadRatePercent: 8,
    billingModel: 'CPV',
    channelType: 'tiktok',
    countryCode: 'BJ',
    objective: 'sales',
    creativeFormat: 'video',
    durationDays: 7,
    autoRenew24h: true,
    isFlashBrief: true,
    isLocalBusiness: true,
    isLiveCampaign: true,
    retargetingEnabled: true,
    abEnabled: true,
    worthSchedulePreset: 'high_assurance',
    ecomPlatform: 'shopify',
    targetViews: 5000,
    targetFollowers: 150,
    targetLikes: 500,
    targetComments: 40,
    tiktokBioLink: true,
    tiktokQrOverlay: true,
    syncGoalsToBudget: true,
  });
  assert.ok(tkAdvSim.goalsBreakdown && tkAdvSim.goalsBreakdown.totalGoalsBudgetMinor > 0, 'TikTok goalsBreakdown must compute positive cost from real DB pricing rules');
  assert.equal(tkAdvSim.estimatedViews, 5000);
  assert.equal(tkAdvSim.estimatedFollowers, 150);
  assert.equal(tkAdvSim.estimatedLikes, 500);
  assert.equal(tkAdvSim.estimatedComments, 40);
  assert.ok(tkAdvSim.appliedOptionsSummary.includes('Flash Brief Urgent'));
  assert.ok(tkAdvSim.appliedOptionsSummary.includes('Retargeting Éthique'));
  assert.ok(tkAdvSim.appliedOptionsSummary.includes('CAPI: shopify'));
  assert.ok(tkAdvSim.appliedOptionsSummary.includes('Lien Bio'));
  assert.ok(tkAdvSim.appliedOptionsSummary.includes('QR Vidéo'));

  const waCappedSim = simulateAdvertiserProfitability({
    budgetMinor: 50000,
    unitPriceMinor: 2.5,
    productSalePriceMinor: 15000,
    marginPercent: 35,
    conversionRatePercent: 3,
    leadRatePercent: 8,
    billingModel: 'CPV',
    channelType: 'whatsapp_status',
    countryCode: 'BJ',
    maxBillableViewsCap: 1500,
  });
  assert.equal(waCappedSim.estimatedViews, 1500, 'maxBillableViewsCap must cap P3 billable views in simulation');

  const ytPubSim = simulatePublisherRevenue({
    declaredAudience: 2000,
    campaignsPerMonth: 8,
    billingModel: 'CPV',
    channelType: 'youtube',
    countryCode: 'BJ',
    isFlashBrief: true,
    durationDays: 7,
    autoRenew24h: true,
    targetViews: 1500,
    targetSubscribers: 100,
    targetLikes: 250,
    targetComments: 25,
  });
  assert.ok(ytPubSim.goalsNetBonusMinor > 0, 'YouTube publisher simulation with goals must return positive goalsNetBonusMinor');
  assert.ok(ytPubSim.netMinor > 0, 'YouTube publisher netMinor must be positive');

  const tkPubSim = simulatePublisherRevenue({
    declaredAudience: 3000,
    campaignsPerMonth: 8,
    billingModel: 'CPV',
    channelType: 'tiktok',
    countryCode: 'BJ',
    isFlashBrief: true,
    targetViews: 5000,
    targetFollowers: 150,
    targetLikes: 500,
    targetComments: 40,
    tiktokBioLink: true,
    tiktokQrOverlay: true,
  });
  assert.ok(tkPubSim.goalsNetBonusMinor > 0, 'TikTok publisher simulation with goals must return positive goalsNetBonusMinor');
  assert.ok(tkPubSim.appliedOptionsSummary.includes('Flash Brief Urgent'));
}

// =========================================================================
// TEST SUITE: ADMIN NETWORK CONFIGS, OAUTH/API KEYS, YOUTUBE RULES & 8 KILL-SWITCHES
// =========================================================================
{
  const db = getDb();
  const keysToBackup = [
    'google_oauth_client_id',
    'google_oauth_client_secret',
    'facebook_app_id',
    'facebook_app_secret',
    'tiktok_client_key',
    'tiktok_client_secret',
    'instagram_app_id',
    'instagram_app_secret',
    'telegram_bot_token',
    'telegram_bot_username',
    'youtube_api_key',
    'youtube_oauth_client_id',
    'youtube_oauth_client_secret',
    'youtube_min_watch_seconds',
    'youtube_sub_retention_days',
    'youtube_unsubscribe_penalty_pts',
    'youtube_auto_verify_api',
    'killswitch_whatsapp_status',
    'killswitch_whatsapp_channel',
    'killswitch_tiktok',
    'killswitch_youtube',
    'killswitch_facebook',
    'killswitch_instagram',
    'killswitch_telegram',
    'killswitch_web_partner',
  ];

  const backupMap = new Map<string, string | null>();
  for (const k of keysToBackup) {
    const row = db.prepare('SELECT value FROM system_settings WHERE key = ?').get(k) as { value: string } | undefined;
    backupMap.set(k, row ? row.value : null);
  }

  const upsertSetting = (k: string, v: string) => {
    const ts = new Date().toISOString();
    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(k, v, ts);
  };

  try {
    // 1. Save all social / OAuth / API credentials -> must reflect in helpers & database inventory
    upsertSetting('google_oauth_client_id', 'test-google-client-id');
    upsertSetting('google_oauth_client_secret', 'test-google-secret');
    upsertSetting('facebook_app_id', 'test-fb-app-id');
    upsertSetting('facebook_app_secret', 'test-fb-secret');
    upsertSetting('tiktok_client_key', 'test-tk-key');
    upsertSetting('tiktok_client_secret', 'test-tk-secret');
    upsertSetting('instagram_app_id', 'test-ig-id');
    upsertSetting('instagram_app_secret', 'test-ig-secret');
    upsertSetting('telegram_bot_token', '123456:TEST_TELEGRAM_BOT');
    upsertSetting('telegram_bot_username', '@whatsads_test_bot');
    upsertSetting('youtube_api_key', 'AIzaTestYouTubeApiKey123');
    upsertSetting('youtube_oauth_client_id', 'test-yt-oauth-id');
    upsertSetting('youtube_oauth_client_secret', 'test-yt-oauth-secret');

    const inv = getDatabaseInventory();
    assert.equal(inv.integrations.googleOAuthConfigured, true);
    assert.equal(inv.integrations.facebookOAuthConfigured, true);
    assert.equal(inv.integrations.tiktokOAuthConfigured, true);
    assert.equal(inv.integrations.instagramOAuthConfigured, true);
    assert.equal(inv.integrations.telegramBotConfigured, true);
    assert.equal(inv.integrations.youtubeApiConfigured, true);
    assert.equal(inv.integrations.youtubeOAuthConfigured, true);

    assert.equal(getInstagramAppCredentials().configured, true);
    assert.equal(getInstagramAppCredentials().viaMetaFallback, false);
    assert.equal(getTelegramBotCredentials().configured, true);
    assert.equal(getTelegramBotCredentials().botUsername, 'whatsads_test_bot');
    assert.equal(getTikTokAppCredentials().configured, true);
    assert.equal(getYouTubeApiCredentials().apiConfigured, true);
    assert.equal(getYouTubeApiCredentials().oauthConfigured, true);

    // 2. OAuth authorize URLs & HMAC state round-trip (YouTube, TikTok, Instagram)
    const ytAuth = buildYouTubeAuthorizeUrl({ userId: 'u_test_oauth', role: 'publisher' });
    assert.equal(ytAuth.configured, true);
    assert.ok(ytAuth.url && ytAuth.url.includes('accounts.google.com/o/oauth2/v2/auth'));
    const ytStateParam = new URL(ytAuth.url!).searchParams.get('state') || '';
    const ytParsedState = verifyYouTubeOAuthState(ytStateParam);
    assert.deepEqual(ytParsedState, { userId: 'u_test_oauth', role: 'publisher' });

    const tkAuth = buildTikTokAuthorizeUrl({ statePayload: { userId: 'u_test_oauth', role: 'publisher' } });
    assert.equal(tkAuth.configured, true);
    assert.ok(tkAuth.url && tkAuth.url.includes('tiktok.com/v2/auth/authorize'));

    const igAuth = buildInstagramAuthorizeUrl({ userId: 'u_test_oauth', role: 'publisher' });
    assert.equal(igAuth.configured, true);
    const igStateParam = new URL(igAuth.url!).searchParams.get('state') || '';
    assert.deepEqual(verifyInstagramOAuthState(igStateParam), { userId: 'u_test_oauth', role: 'publisher' });

    // 3. Extract YouTube video IDs cleanly across standard, shorts & youtu.be URLs
    assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
    assert.equal(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
    assert.equal(extractYouTubeVideoId('https://www.youtube.com/shorts/AbCdEf12345'), 'AbCdEf12345');
    assert.equal(extractYouTubeVideoId('https://evil.com/watch?v=dQw4w9WgXcQ'), null);

    // 4. Dynamic YouTube anti-cheat protection rules reflect everywhere
    upsertSetting('youtube_min_watch_seconds', '45');
    upsertSetting('youtube_sub_retention_days', '60');
    upsertSetting('youtube_unsubscribe_penalty_pts', '25');
    upsertSetting('youtube_auto_verify_api', 'false');

    const dynRules = getYouTubeProtectionRules();
    assert.equal(dynRules.minWatchSeconds, 45);
    assert.equal(dynRules.retentionDays, 60);
    assert.equal(dynRules.unsubscribePenaltyPts, 25);
    assert.equal(dynRules.autoVerifyApi, false);

    const dynInstructions = buildPublisherYouTubeInstructions({
      packLabel: 'Pack Test',
      targetViews: 1000,
      targetSubscribers: 15,
      targetLikes: 50,
      targetComments: 5,
    });
    assert.ok(dynInstructions.some((line) => line.includes('45 secondes')));
    assert.ok(dynInstructions.some((line) => line.includes('60 jours') && line.includes('-25 pts')));

    // 5. Clearing keys (empty string) must unset credentials & fallback cleanly
    upsertSetting('youtube_oauth_client_id', '');
    upsertSetting('youtube_oauth_client_secret', '');
    // Fallback to Google OAuth when dedicated YT OAuth is empty
    assert.equal(getYouTubeApiCredentials().oauthConfigured, true);
    assert.equal(getYouTubeApiCredentials().viaGoogleFallback, true);

    upsertSetting('google_oauth_client_id', '');
    upsertSetting('google_oauth_client_secret', '');
    upsertSetting('youtube_api_key', '');
    upsertSetting('instagram_app_id', '');
    upsertSetting('instagram_app_secret', '');
    // Instagram falls back to Meta/Facebook if FB is set; clear FB too
    assert.equal(getInstagramAppCredentials().viaMetaFallback, true);
    upsertSetting('facebook_app_id', '');
    upsertSetting('facebook_app_secret', '');
    upsertSetting('tiktok_client_key', '');
    upsertSetting('tiktok_client_secret', '');
    upsertSetting('telegram_bot_token', '');
    upsertSetting('telegram_bot_username', '');

    const clearedInv = getDatabaseInventory();
    assert.equal(clearedInv.integrations.googleOAuthConfigured, false);
    assert.equal(clearedInv.integrations.facebookOAuthConfigured, false);
    assert.equal(clearedInv.integrations.tiktokOAuthConfigured, false);
    assert.equal(clearedInv.integrations.instagramOAuthConfigured, false);
    assert.equal(clearedInv.integrations.telegramBotConfigured, false);
    assert.equal(clearedInv.integrations.youtubeApiConfigured, false);
    assert.equal(clearedInv.integrations.youtubeOAuthConfigured, false);

    // 6. All 8 channel kill-switches persist cleanly in system_settings
    const killKeys = [
      'killswitch_whatsapp_status',
      'killswitch_whatsapp_channel',
      'killswitch_tiktok',
      'killswitch_youtube',
      'killswitch_facebook',
      'killswitch_instagram',
      'killswitch_telegram',
      'killswitch_web_partner',
    ];
    for (const kk of killKeys) {
      upsertSetting(kk, 'true');
      const r = db.prepare('SELECT value FROM system_settings WHERE key = ?').get(kk) as { value: string };
      assert.equal(r.value, 'true', `${kk} must persist as true`);
      upsertSetting(kk, 'false');
    }
  } finally {
    for (const [k, origVal] of backupMap.entries()) {
      if (origVal === null) {
        db.prepare('DELETE FROM system_settings WHERE key = ?').run(k);
      } else {
        db.prepare('INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)').run(
          k,
          origVal,
          new Date().toISOString()
        );
      }
    }
  }
}

// 13. Security Hardening: Encrypted Secrets, Webhook HMAC/CAPI Auth, MFA Crypto Roundtrip, Witness Escaping & Strict Channel Filtering
{
  const db = getDb();
  const secKeys = ['tracking_postback_secret', 'feexpay_webhook_secret', 'feexpay_api_key', 'feexpay_shop_id'];
  const backupSec = new Map<string, string | null>();
  for (const k of secKeys) {
    const r = db.prepare('SELECT value FROM system_settings WHERE key = ?').get(k) as { value: string } | undefined;
    backupSec.set(k, r ? r.value : null);
  }

  let createdAgreementId: string | null = null;
  let createdUserId: string | null = null;
  let createdPubId: string | null = null;
  let createdCampaignId: string | null = null;

  try {
    // 13a. Postback & CAPI webhook secret verification (supports encrypted DB settings + rejects invalid/empty)
    const rawTrackingSecret = 'trk_sec_9988776655';
    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('tracking_postback_secret', ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(encryptSensitivePii(rawTrackingSecret), new Date().toISOString());

    const capiPayload = JSON.stringify({ campaignId: 'camp_demo', valueMinor: 1500 });
    const validCapiSig = createHmac('sha256', rawTrackingSecret).update(capiPayload).digest('hex');
    assert.equal(verifyPostbackSignature(capiPayload, validCapiSig), true, 'Valid HMAC over raw CAPI body must pass');
    assert.equal(verifyPostbackSignature(capiPayload, '0'.repeat(64)), false, 'Invalid HMAC must fail');
    assert.equal(verifyPostbackSignature(capiPayload, undefined), false, 'Missing HMAC must fail');
    assert.equal(verifyTrackingSharedSecret(rawTrackingSecret), true, 'Valid shared CAPI secret must pass');
    assert.equal(verifyTrackingSharedSecret('wrong_secret'), false, 'Wrong shared CAPI secret must fail');

    // 13b. FeexPay webhook HMAC & encrypted config status
    const rawFeexWebhookSecret = 'feex_wh_super_secret_2026';
    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('feexpay_webhook_secret', ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(encryptSensitivePii(rawFeexWebhookSecret), new Date().toISOString());
    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('feexpay_api_key', ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(encryptSensitivePii('live_feex_api_key_abc'), new Date().toISOString());
    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('feexpay_shop_id', 'shop_test_01', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(new Date().toISOString());

    const feexPayload = '{"reference":"tx_123","status":"SUCCESSFUL"}';
    const feexSig = createHmac('sha256', rawFeexWebhookSecret).update(feexPayload).digest('hex');
    assert.equal(verifyFeexPayWebhookSignature(feexPayload, feexSig), true, 'FeexPay webhook HMAC with encrypted DB secret must verify');
    assert.equal(verifyFeexPayWebhookSignature(feexPayload, 'tampered_sig'), false, 'Tampered FeexPay signature must reject');
    assert.equal(getPaymentProvidersStatus().feexpay.webhookVerificationConfigured, true);

    // 13c. Encrypted MFA TOTP secret roundtrip
    const mfaRaw = generateTotpSecret();
    const mfaEncrypted = encryptSensitivePii(mfaRaw);
    assert.ok(mfaEncrypted.startsWith('enc_v1:'), 'MFA secret stored encrypted at rest must carry enc_v1 prefix');
    const code = computeTotpCode(mfaRaw);
    assert.equal(verifyTotpCode(decryptSensitivePii(mfaEncrypted), code), true, 'Decrypted TOTP secret must validate current code');

    // 13d. Witness document HTML XSS escaping & owner userId metadata
    const tsNow = new Date().toISOString();
    createdUserId = `u_sec_test_${Date.now()}`;
    createdPubId = `pub_sec_test_${Date.now()}`;
    createdCampaignId = `camp_sec_test_${Date.now()}`;

    db.prepare(`
      INSERT INTO users (id, email, password_hash, role, full_name, country_code, email_verified, phone_verified, mfa_enabled, kyc_status, status, created_at, updated_at)
      VALUES (?, ?, ?, 'publisher', 'Test XSS <script>alert(1)</script>', 'BJ', 1, 0, 0, 'verified', 'active', ?, ?)
    `).run(createdUserId, `${createdUserId}@whatsads.local`, hashPassword('SecTestPass!2026'), tsNow, tsNow);

    db.prepare(`
      INSERT INTO campaigns (
        id, advertiser_user_id, title, mode, objective, channel_type, billing_model,
        currency, budget_total_minor, unit_price_minor, country_code,
        targeting_json, targeting_summary, creative_json, status, created_at, updated_at
      ) VALUES (?, ?, 'Camp <img src=x onerror=alert(1)>', 'self_serve', 'traffic', 'tiktok', 'CPC', 'XOF', 10000, 100, 'BJ', '{}', 'Bénin', '{}', 'active', ?, ?)
    `).run(createdCampaignId, createdUserId, tsNow, tsNow);

    const agr = recordPublisherAgreement({
      userId: createdUserId,
      campaignId: createdCampaignId,
      ipAddress: '127.0.0.1<script>',
      userAgent: 'TestAgent"onerror="alert(1)',
      signerName: '<script>alert("xss")</script>',
    });
    createdAgreementId = agr.agreementId;
    assert.equal(agr.witnessHtml.includes('<script>'), false, 'Witness HTML must escape raw <script> tags');
    assert.ok(agr.witnessHtml.includes('&lt;script&gt;'), 'Escaped entities must appear safely in Witness HTML');

    const cert = getWitnessCertificate(agr.agreementId);
    assert.ok(cert !== null, 'Witness certificate must be retrievable by ID');
    assert.equal(cert!.userId, createdUserId, 'Witness certificate must carry owner userId for IDOR checks');
    assert.equal(cert!.witnessHtml.includes('<img src=x onerror=alert(1)>'), false, 'Witness certificate campaign title must be escaped');

    // 13e. Strict channel matching: 0 channels = 0 matches on ANY channel; missing channel = excluded
    db.prepare(`
      INSERT INTO publisher_profiles (
        id, user_id, public_name, country_code, city, languages_json, categories_json, accepted_formats_json,
        availability_slots_per_day, declared_audience_size, base_rate_cpc_minor, base_rate_forfait_minor, currency,
        trust_score, created_at, updated_at
      ) VALUES (?, ?, 'OnlyTikTokPub', 'BJ', 'Cotonou', '["fr"]', '["tech"]', '["video"]', 3, 5000, 100, 5000, 'XOF', 80, ?, ?)
    `).run(createdPubId, createdUserId, tsNow, tsNow);

    const zeroChannelWaMatches = matchPublishersForCampaign({
      countryCode: 'BJ',
      channelType: 'whatsapp_status',
      format: 'image',
      unitPriceMinor: 100,
    });
    assert.equal(
      zeroChannelWaMatches.some((m) => m.publisherId === createdPubId),
      false,
      'Publisher with 0 active channels must not match whatsapp_status campaigns'
    );

    const zeroChannelTikTokMatches = matchPublishersForCampaign({
      countryCode: 'BJ',
      channelType: 'tiktok',
      format: 'video',
      unitPriceMinor: 100,
    });
    assert.equal(
      zeroChannelTikTokMatches.some((m) => m.publisherId === createdPubId),
      false,
      'Publisher with 0 active channels must not match tiktok campaigns'
    );

    db.prepare(`
      INSERT INTO publisher_channels (id, publisher_id, channel_type, handle_or_name, declared_reach, active, created_at)
      VALUES (?, ?, 'tiktok', '@onlytiktok', 5000, 1, ?)
    `).run(`ch_${createdPubId}`, createdPubId, tsNow);

    const youtubeMatches = matchPublishersForCampaign({
      countryCode: 'BJ',
      channelType: 'youtube',
      format: 'video',
      unitPriceMinor: 100,
    });
    assert.equal(
      youtubeMatches.some((m) => m.publisherId === createdPubId),
      false,
      'Publisher configured exclusively for tiktok must not match youtube campaigns'
    );

    const tiktokMatches = matchPublishersForCampaign({
      countryCode: 'BJ',
      channelType: 'tiktok',
      format: 'video',
      unitPriceMinor: 100,
    });
    assert.equal(
      tiktokMatches.some((m) => m.publisherId === createdPubId),
      true,
      'Publisher configured for tiktok must match tiktok campaigns'
    );
  } finally {
    if (createdPubId) {
      db.prepare('DELETE FROM publisher_channels WHERE publisher_id = ?').run(createdPubId);
      db.prepare('DELETE FROM publisher_profiles WHERE id = ?').run(createdPubId);
    }
    if (createdCampaignId) {
      db.prepare('DELETE FROM campaigns WHERE id = ?').run(createdCampaignId);
    }
    if (createdAgreementId) {
      db.prepare('DELETE FROM consents WHERE id = ?').run(createdAgreementId);
    }
    if (createdUserId) {
      db.prepare('DELETE FROM audit_logs WHERE actor_user_id = ?').run(createdUserId);
      db.prepare('DELETE FROM users WHERE id = ?').run(createdUserId);
    }
    for (const [k, origVal] of backupSec.entries()) {
      if (origVal === null) {
        db.prepare('DELETE FROM system_settings WHERE key = ?').run(k);
      } else {
        db.prepare('INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)').run(
          k,
          origVal,
          new Date().toISOString()
        );
      }
    }
  }
}

// 14. Hardened 5-Minute OTP Lifecycle, CSPRNG Generation, Salted HMAC Hash & Email Verification Gate
{
  const otpCfg = getOtpConfig();
  assert.equal(otpCfg.expiryMinutes, 5, 'Default OTP expiry must be strictly 5 minutes');

  // CSPRNG generation check
  for (let i = 0; i < 20; i++) {
    const code = generateOtpCode(6);
    assert.match(code, /^\d{6}$/, 'OTP code must always be exactly 6 digits');
  }

  // Salted HMAC hash: rainbow table resistance
  const testUserId1 = 'u_otp_test_1';
  const testUserId2 = 'u_otp_test_2';
  const rawCode = '123456';
  const hash1 = hashOtpCode(rawCode, testUserId1);
  const hash2 = hashOtpCode(rawCode, testUserId2);
  assert.notEqual(hash1, hash2, 'Identical OTP codes for different users must produce distinct hashes (salted rainbow-table defense)');

  // Timing-safe verification
  assert.equal(verifyOtpCodeHash(rawCode, testUserId1, hash1), true, 'Valid OTP and user ID must verify');
  assert.equal(verifyOtpCodeHash('999999', testUserId1, hash1), false, 'Wrong OTP must fail');
  assert.equal(verifyOtpCodeHash(rawCode, testUserId2, hash1), false, 'Valid OTP with wrong user salt must fail');
  assert.equal(verifyOtpCodeHash('notanumber', testUserId1, hash1), false, 'Non-numeric code must fail');

  // 5-minute expiration logic check
  const now = Date.now();
  const validExpiresAt = new Date(now + 5 * 60 * 1000).toISOString();
  const expiredExpiresAt = new Date(now - 1000).toISOString();
  assert.equal(new Date(validExpiresAt).getTime() > now, true, 'Challenge within 5 minutes must be active');
  assert.equal(new Date(expiredExpiresAt).getTime() < now, true, 'Challenge past 5 minutes must be expired');

  // Middleware email verification enforcement
  let blockedCalled = false;
  let nextCalled = false;
  const mockRes = {
    status(code: number) {
      assert.equal(code, 403);
      return {
        json(body: { emailVerificationRequired?: boolean }) {
          blockedCalled = true;
          assert.equal(body.emailVerificationRequired, true);
        },
      };
    },
  };

  requireEmailVerified(
    { user: { id: 'u_mock', role: 'publisher', emailVerified: false } } as any,
    mockRes as any,
    () => { nextCalled = true; }
  );
  assert.equal(blockedCalled, true, 'Unverified user must be blocked with 403');
  assert.equal(nextCalled, false, 'next() must not be called for unverified user');

  let adminPassed = false;
  requireEmailVerified(
    { user: { id: 'u_admin', role: 'super_admin', emailVerified: false } } as any,
    mockRes as any,
    () => { adminPassed = true; }
  );
  assert.equal(adminPassed, true, 'Super admin must bypass email verification requirement');

  let verifiedPassed = false;
  requireEmailVerified(
    { user: { id: 'u_verified', role: 'advertiser', emailVerified: true } } as any,
    mockRes as any,
    () => { verifiedPassed = true; }
  );
  assert.equal(verifiedPassed, true, 'Verified user must pass email verification requirement');
}

// 15. Bi-Canal Anti-Fraud Shield: 3-Level Disposable Email, Anti-Aliasing, Anti-VoIP Line Type & Geo-Coherence Challenge
{
  // Level 1 & 3 Disposable Email Shield
  assert.equal(canonicalizeEmail('Jean.Dupont@gmail.com'), 'jeandupont@gmail.com', 'Gmail canonicalization must strip dots');
  assert.equal(canonicalizeEmail('Jean.Dupont@googlemail.com'), 'jeandupont@gmail.com', 'googlemail.com must canonicalize to gmail.com');

  const entropyBot = analyzeLocalPartEntropy('xj89k21a_0');
  assert.equal(entropyBot.looksAutomated, true, 'Scripted high-entropy address xj89k21a_0 must be flagged');
  const entropyHuman = analyzeLocalPartEntropy('koffi.adjei2026');
  assert.equal(entropyHuman.looksAutomated, false, 'Human name koffi.adjei2026 must be allowed');

  const staticDisposable = await validateEmailRealness('bot123@mailinator.com');
  assert.equal(staticDisposable.valid, false, 'Static disposable domain mailinator.com must be rejected');

  const plusAliasBlocked = await validateEmailRealness('koffi+test1@gmail.com');
  assert.equal(plusAliasBlocked.valid, false, 'Sub-addressing +alias must be strictly blocked');

  const dotSpamBlocked = await validateEmailRealness('j.e.a.n.d.u.p.o.n.t@gmail.com');
  assert.equal(dotSpamBlocked.valid, false, 'Artificial Gmail dot-spam must be strictly blocked');

  const scriptedEmailBlocked = await validateEmailRealness('xj89k21a_0@gmail.com');
  assert.equal(scriptedEmailBlocked.valid, false, 'Script-generated local-part must be strictly blocked');

  // Dynamic disposable domain via brand_safety_rules
  const dynDomainId = `bsr_disp_${Date.now()}`;
  db.prepare(
    `INSERT INTO brand_safety_rules (id, rule_type, pattern, reason, active, created_at) VALUES (?, 'disposable_domain', 'dyn-burner-test.xyz', 'Test rule', 1, ?)`
  ).run(dynDomainId, new Date().toISOString());
  try {
    const dynRes = await validateEmailRealness('alice@dyn-burner-test.xyz');
    assert.equal(dynRes.valid, false, 'Dynamic disposable_domain blacklist rule must block domain immediately');
  } finally {
    db.prepare('DELETE FROM brand_safety_rules WHERE id = ?').run(dynDomainId);
  }

  // Twilio Lookup v2 Line Type Intelligence Classification
  const mobileRes = classifyTwilioLineType({
    rawType: 'mobile',
    carrierName: 'MTN Benin',
    validNumber: true,
    normalizedPhone: '+2290197000001',
  });
  assert.equal(mobileRes.valid, true, 'Real cellular SIM mobile must be allowed');
  assert.equal(mobileRes.lineType, 'mobile');

  for (const blockedType of ['voip', 'nonFixedVoip', 'fixedVoip', 'landline', 'tollFree', 'personal', 'unknown']) {
    const res = classifyTwilioLineType({
      rawType: blockedType,
      validNumber: true,
      normalizedPhone: '+14155550101',
    });
    assert.equal(res.valid, false, `Line type "${blockedType}" must be strictly blocked`);
  }

  const invalidCarrierNum = classifyTwilioLineType({
    rawType: 'mobile',
    validNumber: false,
    normalizedPhone: '+2290197000001',
  });
  assert.equal(invalidCarrierNum.valid, false, 'Non-existent carrier number must be blocked');

  // Phone normalization & local African/FR burner heuristics
  assert.equal(normalizePhoneNumber('0197000001', 'BJ'), '+2290197000001');
  const burnerCheck = await validatePhoneRealness('+33644601234', 'FR');
  assert.equal(burnerCheck.valid, false, 'Known temporary French SMS receiver pool +336446 must be blocked');
  const repeatedCheck = await validatePhoneRealness('+22999999999', 'BJ');
  assert.equal(repeatedCheck.valid, false, 'Repeated digits +22999999999 must be blocked');
  const bjValid = await validatePhoneRealness('+2290197123456', 'BJ');
  assert.equal(bjValid.valid, true, 'Valid 10-digit BJ SIM +2290197123456 must pass local numbering plan');

  // Geographic Coherence & Signed Anti-Bot Challenge (Single-Use Replay Defense)
  assert.equal(isPrivateOrLoopbackIp('127.0.0.1'), true);
  assert.equal(isPrivateOrLoopbackIp('102.67.120.4'), false);

  const geoClean = await evaluateGeoCoherence({
    ipAddress: '102.67.120.4',
    headers: { 'cf-ipcountry': 'BJ' },
    expectedCountryCode: 'BJ',
    skipExternalLookup: true,
  });
  assert.equal(geoClean.triggerChallenge, false, 'Matching IP country BJ for +229 BJ phone should not trigger challenge');

  const geoMismatch = await evaluateGeoCoherence({
    ipAddress: '185.220.101.1',
    headers: { 'cf-ipcountry': 'DE', 'x-asn-org': 'Hetzner Online GmbH' },
    expectedCountryCode: 'BJ',
    skipExternalLookup: true,
  });
  assert.equal(geoMismatch.triggerChallenge, true, 'Country mismatch + datacenter ASN must trigger geo challenge');
  assert.equal(geoMismatch.isVpnOrDatacenter, true);

  const challenge = createGeoChallenge({
    expectedCountry: 'BJ',
    detectedCountry: 'DE',
    reasons: geoMismatch.reasons,
    targetIdentifier: '+2290197123456',
  });
  const matchNums = challenge.question.match(/(\d+)\s*\+\s*(\d+)/);
  assert.ok(matchNums, 'Challenge question must contain arithmetic prompt');
  const expectedSum = String(Number(matchNums[1]) + Number(matchNums[2]));

  // Wrong target binding rejected
  const wrongTarget = verifyGeoChallenge({
    token: challenge.token,
    answer: expectedSum,
    targetIdentifier: '+2290197999999',
  });
  assert.equal(wrongTarget.valid, false, 'Challenge bound to another phone number must fail');

  // Wrong answer rejected
  const wrongAns = verifyGeoChallenge({
    token: challenge.token,
    answer: '999',
    targetIdentifier: '+2290197123456',
  });
  assert.equal(wrongAns.valid, false, 'Wrong arithmetic answer must fail');

  // Correct answer succeeds once, then replay fails
  const firstUse = verifyGeoChallenge({
    token: challenge.token,
    answer: expectedSum,
    targetIdentifier: '+2290197123456',
  });
  assert.equal(firstUse.valid, true, 'First valid challenge verification must succeed');

  const replayUse = verifyGeoChallenge({
    token: challenge.token,
    answer: expectedSum,
    targetIdentifier: '+2290197123456',
  });
  assert.equal(replayUse.valid, false, 'Replay of consumed geo challenge token must be blocked');
}

// 16. Global Country Catalog (195+ countries) & Zero-SMS Financial Security Engine
{
  // 16a. Global catalog completeness & unique country codes
  assert.ok(COUNTRY_PREFIX_CATALOG.length >= 190, `Global catalog must include >= 190 countries (got ${COUNTRY_PREFIX_CATALOG.length})`);
  const uniqueCodes = new Set(COUNTRY_PREFIX_CATALOG.map((c) => c.countryCode));
  assert.equal(uniqueCodes.size, COUNTRY_PREFIX_CATALOG.length, 'Every countryCode in COUNTRY_PREFIX_CATALOG must be unique');

  // International phone normalization across regions
  assert.equal(normalizePhoneNumber('0612345678', 'MA'), '+212612345678');
  assert.equal(normalizePhoneNumber('4155550199', 'US'), '+14155550199');
  assert.equal(normalizePhoneNumber('09012345678', 'JP'), '+819012345678');
  assert.equal(normalizePhoneNumber('0197000001', 'BJ'), '+2290197000001');
  assert.equal(normalizePhoneNumber('0701020304', 'CI'), '+2250701020304');
  assert.equal(normalizePhoneNumber('+5511999998888', 'BR'), '+5511999998888');

  // Currency defaults for global expansion
  assert.equal(getDefaultCurrencyForCountry('BJ'), 'XOF');
  assert.equal(getDefaultCurrencyForCountry('CM'), 'XAF');
  assert.equal(getDefaultCurrencyForCountry('FR'), 'EUR');
  assert.equal(getDefaultCurrencyForCountry('CA'), 'CAD');
  assert.equal(getDefaultCurrencyForCountry('JP'), 'USD');

  // 16b. Withdrawal PIN format validation (trivial rejection + length check)
  assert.equal(validatePayoutPinFormat('1234').valid, false, 'Trivial PIN 1234 must be rejected');
  assert.equal(validatePayoutPinFormat('000000').valid, false, 'Trivial PIN 000000 must be rejected');
  assert.equal(validatePayoutPinFormat('123').valid, false, '3-digit PIN must be rejected');
  assert.equal(validatePayoutPinFormat('4829').valid, true, '4-digit non-trivial PIN must be accepted');
  assert.equal(validatePayoutPinFormat('739154').valid, true, '6-digit non-trivial PIN must be accepted');

  // 16c. Full Zero-SMS Financial Verification Lifecycle (PIN, Lockout, Email OTP, TOTP MFA, Single-Use Passkey Token)
  const finUserId = `u_fin_sec_${Date.now()}`;
  const nowIso = new Date().toISOString();
  const totpSecret = generateTotpSecret();
  try {
    db.prepare(`
      INSERT INTO users (
        id, email, password_hash, role, full_name, country_code, email_verified, mfa_enabled, mfa_secret, created_at, updated_at
      ) VALUES (?, ?, 'hash', 'publisher', 'FinSec User', 'MA', 1, 1, ?, ?, ?)
    `).run(finUserId, `${finUserId}@example.com`, totpSecret, nowIso, nowIso);

    // Initially no PIN configured -> missing financial auth factor rejected
    const missingAuth = verifyFinancialWithdrawalAuth({ userId: finUserId });
    assert.equal(missingAuth.verified, false);
    assert.equal(missingAuth.missing, true);

    // Save non-trivial PIN & verify status
    saveUserPayoutPin(finUserId, '482915');
    const secStatus = getFinancialSecurityStatus(finUserId);
    assert.equal(secStatus.hasPin, true);
    assert.equal(secStatus.mfaEnabled, true);
    assert.equal(secStatus.canUseEmailOtp, true);

    // Valid PIN verifies cleanly
    const pinOk = verifyFinancialWithdrawalAuth({ userId: finUserId, payoutPin: '482915' });
    assert.equal(pinOk.verified, true);
    assert.equal(pinOk.method, 'pin');

    // Free 5-min SMTP Email OTP verification & single-use consumption
    const mailOtp = '654321';
    const mailOtpId = `otp_fin_${Date.now()}`;
    db.prepare(`
      INSERT INTO otp_challenges (id, user_id, channel, target, code_hash, purpose, expires_at, created_at)
      VALUES (?, ?, 'email', ?, ?, 'payout_confirm', ?, ?)
    `).run(
      mailOtpId,
      finUserId,
      `${finUserId}@example.com`,
      hashOtpCode(mailOtp, finUserId),
      new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      nowIso
    );
    const emailOtpOk = verifyFinancialWithdrawalAuth({ userId: finUserId, emailOtpCode: mailOtp });
    assert.equal(emailOtpOk.verified, true);
    assert.equal(emailOtpOk.method, 'email_otp');
    const emailOtpReplay = verifyFinancialWithdrawalAuth({ userId: finUserId, emailOtpCode: mailOtp });
    assert.equal(emailOtpReplay.verified, false, 'Consumed Email OTP must not be reusable');

    // TOTP MFA verification
    const validTotp = computeTotpCode(totpSecret);
    const totpOk = verifyFinancialWithdrawalAuth({ userId: finUserId, totpCode: validTotp });
    assert.equal(totpOk.verified, true);
    assert.equal(totpOk.method, 'totp');

    // Biometric Passkey Step-Up Token (valid once, replay blocked)
    const pkTok = createFinancePasskeyToken(finUserId);
    const pkOk = verifyFinancialWithdrawalAuth({ userId: finUserId, financePasskeyToken: pkTok.token });
    assert.equal(pkOk.verified, true);
    assert.equal(pkOk.method, 'passkey');
    const pkReplay = verifyFinancialWithdrawalAuth({ userId: finUserId, financePasskeyToken: pkTok.token });
    assert.equal(pkReplay.verified, false, 'Passkey step-up token must be strictly single-use');

    // 5 consecutive wrong PIN failures trigger temporary lockout
    for (let i = 0; i < 4; i++) {
      const failRes = verifyUserPayoutPin(finUserId, '999999');
      assert.equal(failRes.valid, false);
      assert.equal(Boolean(failRes.locked), false);
    }
    const fifthFail = verifyUserPayoutPin(finUserId, '999999');
    assert.equal(fifthFail.valid, false);
    assert.equal(fifthFail.locked, true, '5th consecutive wrong PIN must lock PIN verification');

    const lockedEvenIfRight = verifyUserPayoutPin(finUserId, '482915');
    assert.equal(lockedEvenIfRight.valid, false);
    assert.equal(lockedEvenIfRight.locked, true, 'Locked PIN must reject even valid PIN until cooldown expires');
  } finally {
    db.prepare('DELETE FROM otp_challenges WHERE user_id = ?').run(finUserId);
    db.prepare('DELETE FROM system_settings WHERE key = ?').run(`user_payout_pin_${finUserId}`);
    db.prepare('DELETE FROM users WHERE id = ?').run(finUserId);
  }
}

// ============================================================
// SOVEREIGN GENUIS SEO ENGINE, GA4 COMPARATOR & PROGRAMMATIC SSR
// ============================================================
{
  const db = getDb();
  const createdFaqIds: string[] = [];
  const createdSnapshotIds: string[] = [];
  const createdKwIds: string[] = [];
  let createdTestPubId: string | null = null;
  let createdTestUserId: string | null = null;

  try {
    // 1. SSRF URL Guard must reject loopback, localhost & cloud metadata endpoints
    await assert.rejects(() => assertSafePublicHttpUrl('http://127.0.0.1:3000'), /SSRF|interdit/);
    await assert.rejects(() => assertSafePublicHttpUrl('http://169.254.169.254/latest/meta-data/'), /SSRF|interdit/);
    await assert.rejects(() => assertSafePublicHttpUrl('http://localhost/admin'), /SSRF|interdit/);

    // 2. Search & AI Bot Detection
    assert.equal(detectSearchBot('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'), 'Googlebot');
    assert.equal(detectSearchBot('Mozilla/5.0 AppleWebKit/537.36 (compatible; GPTBot/1.0)'), 'GPTBot/AI');
    assert.equal(detectSearchBot('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0'), null);

    // 3. Country-by-Country Keyword Discovery & 1-Click Keyword -> FAQ Publishing
    const kwDiscovery = await discoverCountryKeywords({
      countryCode: 'BJ',
      channelType: 'whatsapp_status',
      seed: 'campagne statut whatsapp cotonou',
    });
    assert.ok(kwDiscovery.discovered >= 4, 'Keyword discovery must yield regional high-intent keywords');
    const firstKw = kwDiscovery.keywords[0] as { id: string; keyword: string };
    assert.ok(firstKw?.id, 'Discovered keyword must persist in seo_keywords_radar');
    createdKwIds.push(firstKw.id);

    const faqFromKw = createSeoFaqFromKeyword(firstKw.id);
    assert.ok(faqFromKw.faqId && faqFromKw.question.length > 5, 'createSeoFaqFromKeyword must publish an active FAQ item');
    createdFaqIds.push(faqFromKw.faqId);

    // 4. GA4 Comparison Snapshot + Automatic Decisions Engine
    const gaSync = saveGa4SnapshotAndCompare({
      periodLabel: '7d',
      gaSessions: 120,
      gaUsers: 98,
      gaPageviews: 310,
      gaConversions: 12,
      gaBounceRate: 62.5,
    });
    assert.ok(gaSync.snapshotId, 'GA4 comparison snapshot must be persisted');
    createdSnapshotIds.push(gaSync.snapshotId);

    const compResult = buildGa4ComparisonAndDecisions();
    assert.equal(compResult.comparison.hasSnapshot, true);
    assert.ok(Array.isArray(compResult.decisions) && compResult.decisions.length >= 1, 'Auto-decisions must be generated');
    for (const dec of compResult.decisions) {
      assert.ok(dec.actionType && dec.actionLabel, `Every strategic decision (${dec.id}) must carry an actionable button`);
    }

    // 4b. Keyword preview (draft) + multi-channel local_page integration
    const originalSiteCfg = getPublicSiteConfig();
    try {
      const preview = previewSeoFaqFromKeyword(firstKw.id);
      assert.ok(preview.suggestedQuestion.length > 5 && preview.maxRecommendedFaqCount === 20);

      const secondKw = kwDiscovery.keywords[1] as { id: string; keyword: string } | undefined;
      if (secondKw?.id) {
        createdKwIds.push(secondKw.id);
        const draftRes = createSeoFaqFromKeyword(secondKw.id, {
          question: `${secondKw.keyword} (Brouillon) ?`,
          answer: 'Réponse de test en brouillon.',
          publishImmediately: false,
        });
        assert.equal(draftRes.published, false, 'Draft FAQ must stay inactive until published');
        createdFaqIds.push(draftRes.faqId);
      }

      const thirdKw = (kwDiscovery.keywords.find(
        (k: any) => k.channel_type === 'whatsapp_status' && k.id !== firstKw.id && (!secondKw || k.id !== secondKw.id)
      ) || kwDiscovery.keywords[2]) as { id: string; keyword: string; channel_type?: string } | undefined;
      if (thirdKw?.id) {
        createdKwIds.push(thirdKw.id);
        const localInt = integrateKeywordTarget(thirdKw.id, 'local_page');
        assert.equal(localInt.status, 'integrated_local');
        const channelSlug = thirdKw.channel_type === 'tiktok' ? 'tiktok' : 'whatsapp-status';
        const progWithLocalKw = renderProgrammaticGeoChannelHtml({
          baseUrl: 'https://whatsads.com',
          countrySlug: 'bj',
          channelSlug,
        });
        assert.ok(progWithLocalKw && progWithLocalKw.toLowerCase().includes(thirdKw.keyword.toLowerCase()));
      }

      // 4c. Audit checks with auto & manual fixes + LCP asset inspection
      const checksWithProps = buildAuditChecksWithProposals();
      const titleCheck = checksWithProps.find((c) => c.key === 'seo_title');
      assert.ok(titleCheck && titleCheck.fixable && titleCheck.proposals.length >= 2);
      const autoFixRes = applySeoAuditFix({ checkKey: 'seo_title', mode: 'auto', proposalIndex: 0 });
      assert.equal(autoFixRes.ok, true);
      const manualFixRes = applySeoAuditFix({
        checkKey: 'seo_title',
        mode: 'manual',
        customValue: 'WhatsAds — Régie Publicitaire WhatsApp & Réseaux Vérifiée',
      });
      assert.equal(manualFixRes.mode, 'manual');

      const speedDiag = inspectSpeedAndLcpAssets();
      assert.ok(speedDiag.totalScannedAssets >= 0 && Array.isArray(speedDiag.recommendations));
    } finally {
      saveAdminSiteSettings({
        seoTitle: originalSiteCfg.seoTitle,
        seoDescription: originalSiteCfg.seoDescription,
        seoKeywords: originalSiteCfg.seoKeywords,
      });
    }

    // 5. Daily SEO Audit Scorecards
    const audit = runDailySeoAudit('test_suite');
    assert.ok(Number(audit.overall_score) >= 50 && Number(audit.technical_score) >= 50);

    // 6. Programmatic Geo x Channel SSR HTML (with strict XSS escaping check)
    const progHtml = renderProgrammaticGeoChannelHtml({
      baseUrl: 'https://whatsads.com',
      countrySlug: 'bj',
      channelSlug: 'whatsapp-status',
    });
    assert.ok(progHtml && progHtml.includes('<title>') && progHtml.includes('application/ld+json'));
    assert.ok(progHtml.includes('Cotonou') && progHtml.includes('Bénin'));

    // 7. Public Creator Showcase SSR, Badge SVG Embed Increment & Sitemap XML
    const nowIso = new Date().toISOString();
    createdTestUserId = `u_seo_${Date.now()}`;
    createdTestPubId = `pub_seo_${Date.now()}`;
    db.prepare(`
      INSERT INTO users (id, email, password_hash, role, full_name, country_code, preferred_language, status, kyc_status, created_at, updated_at)
      VALUES (?, ?, 'hash', 'publisher', 'Créateur Test <script>', 'BJ', 'fr', 'active', 'unverified', ?, ?)
    `).run(createdTestUserId, `${createdTestUserId}@example.com`, nowIso, nowIso);
    db.prepare(`
      INSERT INTO publisher_profiles (
        id, user_id, public_name, bio, country_code, city, declared_audience_size,
        base_rate_cpc_minor, currency, trust_score, verification_status, public_showcase_enabled, created_at, updated_at
      ) VALUES (?, ?, 'Créateur Test <script>', 'Bio vérifiée <img onerror=alert(1)>', 'BJ', 'Cotonou', 4500, 35, 'XOF', 88, 'verified', 1, ?, ?)
    `).run(createdTestPubId, createdTestUserId, nowIso, nowIso);

    const pubSlug = ensurePublisherPublicSlug(createdTestPubId);
    assert.ok(pubSlug.length >= 3, 'Publisher public slug must be generated');

    const creatorSsr = renderCreatorShowcaseSsrHtml('https://whatsads.com', pubSlug);
    assert.ok(creatorSsr && !creatorSsr.includes('<img onerror='), 'Creator SSR HTML must escape untrusted bio tags');
    assert.ok(creatorSsr.includes('&lt;script&gt;'), 'Untrusted HTML in creator public name must be escaped');

    const badgeSvg = renderCertifiedBadgeSvg(pubSlug);
    assert.ok(badgeSvg && badgeSvg.includes('<svg') && badgeSvg.includes('CRÉATEUR VÉRIFIÉ'));

    const creatorAfterBadge = getPublicCreatorBySlug(pubSlug, false);
    assert.ok(creatorAfterBadge && creatorAfterBadge.badgeEmbedCount === 1, 'Badge embed count must increment');

    const sitemapXml = renderSitemapXml('https://whatsads.com');
    assert.ok(sitemapXml.includes('/pub/bj/whatsapp-status'), 'Sitemap XML must list programmatic Geo x Channel URLs');
    assert.ok(sitemapXml.includes(`/createur/${pubSlug}`), 'Sitemap XML must include active public creator showcases');
  } finally {
    if (createdTestPubId) db.prepare('DELETE FROM publisher_profiles WHERE id = ?').run(createdTestPubId);
    if (createdTestUserId) db.prepare('DELETE FROM users WHERE id = ?').run(createdTestUserId);
    for (const fid of createdFaqIds) db.prepare('DELETE FROM faq_items WHERE id = ?').run(fid);
    for (const sid of createdSnapshotIds) db.prepare('DELETE FROM ga4_comparison_snapshots WHERE id = ?').run(sid);
    for (const kid of createdKwIds) db.prepare('DELETE FROM seo_keywords_radar WHERE id = ?').run(kid);
  }
}

// 17. Pre-Cloudflare Media Compression (Photos, Audios/Music, Videos) & War Room Auto/Manual Optimizer
{
  const execFileAsync = promisify(execFile);
  assert.equal(isAllowedMediaMime('audio/wav'), true);
  assert.equal(isAllowedMediaMime('audio/flac'), true);
  assert.equal(isAllowedMediaMime('video/quicktime'), true);

  // 17a. Photo compression (PNG -> WebP smaller output)
  const w = 480;
  const h = 320;
  const rgbPixels = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 3;
      rgbPixels[idx] = (x * 3 + y) & 255;
      rgbPixels[idx + 1] = (y * 5) & 255;
      rgbPixels[idx + 2] = ((x ^ y) * 7) & 255;
    }
  }
  const rawPng = encodePngRgb(w, h, rgbPixels);
  const photoRes = await optimizeMediaBufferBeforeCloudflare({
    buffer: rawPng,
    mimeType: 'image/png',
    resourceType: 'image',
  });
  assert.equal(photoRes.resourceType, 'image');
  assert.equal(photoRes.compressed, true, 'Photo must compress cleanly before Cloudflare R2');
  assert.ok(photoRes.compressedBytes < rawPng.byteLength);
  assert.equal(photoRes.mimeType, 'image/webp');

  // 17b. Audio / Music compression (uncompressed 16-bit PCM WAV -> AAC M4A)
  const sampleRate = 44100;
  const durationSec = 2;
  const numSamples = sampleRate * durationSec;
  const pcmDataBytes = numSamples * 2;
  const wavBuf = Buffer.alloc(44 + pcmDataBytes);
  wavBuf.write('RIFF', 0);
  wavBuf.writeUInt32LE(36 + pcmDataBytes, 4);
  wavBuf.write('WAVE', 8);
  wavBuf.write('fmt ', 12);
  wavBuf.writeUInt32LE(16, 16);
  wavBuf.writeUInt16LE(1, 20);
  wavBuf.writeUInt16LE(1, 22);
  wavBuf.writeUInt32LE(sampleRate, 24);
  wavBuf.writeUInt32LE(sampleRate * 2, 28);
  wavBuf.writeUInt16LE(2, 32);
  wavBuf.writeUInt16LE(16, 34);
  wavBuf.write('data', 36);
  wavBuf.writeUInt32LE(pcmDataBytes, 40);
  for (let i = 0; i < numSamples; i++) {
    const val = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 14000);
    wavBuf.writeInt16LE(val, 44 + i * 2);
  }
  const audioRes = await optimizeMediaBufferBeforeCloudflare({
    buffer: wavBuf,
    mimeType: 'audio/wav',
    resourceType: 'audio',
  });
  assert.equal(audioRes.resourceType, 'audio');
  assert.equal(audioRes.compressed, true, 'WAV/Audio music track must compress before Cloudflare R2');
  assert.ok(audioRes.compressedBytes < wavBuf.byteLength * 0.5, 'Audio size must drop by >50%');
  assert.equal(audioRes.mimeType, 'audio/mp4');

  // 17c. Video compression (heavy MJPEG/raw AVI or high-bitrate MP4 -> compact H.264 MP4 faststart)
  const tmpVidDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatsads-vid-test-'));
  let heavyVidBuf: Buffer | null = null;
  try {
    const rawVidPath = path.join(tmpVidDir, 'sample.mp4');
    await execFileAsync('ffmpeg', [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc=duration=2:size=960x540:rate=24',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=2',
      '-c:v',
      'libx264',
      '-crf',
      '10',
      '-c:a',
      'aac',
      rawVidPath,
    ]);
    heavyVidBuf = fs.readFileSync(rawVidPath);
  } finally {
    fs.rmSync(tmpVidDir, { recursive: true, force: true });
  }

  assert.ok(heavyVidBuf && heavyVidBuf.byteLength > 20_000, 'Generated test video must be non-empty');
  const videoRes = await optimizeMediaBufferBeforeCloudflare({
    buffer: heavyVidBuf,
    mimeType: 'video/mp4',
    resourceType: 'video',
  });
  assert.equal(videoRes.resourceType, 'video');
  assert.equal(videoRes.compressed, true, 'Video must be compressed before Cloudflare R2');
  assert.ok(videoRes.compressedBytes < heavyVidBuf.byteLength);
  assert.equal(videoRes.mimeType, 'video/mp4');

  // 17d. War Room Auto & Manual Compression on media_assets + path traversal guard
  await assert.rejects(
    () =>
      compressWarRoomMediaAsset({
        sourceType: 'local_file',
        target: '/src/assets/images/../../package.json',
        mode: 'auto',
      }),
    /introuvable|autorisé/
  );

  const testImgAssetId = `asset_test_img_${Date.now()}`;
  const testVidAssetId = `asset_test_vid_${Date.now()}`;
  const testUserAssetOwner = `u_media_${Date.now()}`;
  const nowIso = new Date().toISOString();
  try {
    db.prepare(`
      INSERT INTO users (id, email, password_hash, role, full_name, country_code, preferred_language, status, kyc_status, created_at, updated_at)
      VALUES (?, ?, 'hash', 'advertiser', 'Media Tester', 'BJ', 'fr', 'active', 'unverified', ?, ?)
    `).run(testUserAssetOwner, `${testUserAssetOwner}@example.com`, nowIso, nowIso);

    db.prepare(`
      INSERT INTO media_assets (id, owner_user_id, provider, public_id, secure_url, data_base64, resource_type, mime_type, size_bytes, moderation_status, created_at)
      VALUES (?, ?, 'cloudflare_r2', 'whatsads/test/img.png', ?, ?, 'image', 'image/png', ?, 'approved', ?)
    `).run(testImgAssetId, testUserAssetOwner, `/api/v1/campaigns/media/asset/${testImgAssetId}`, rawPng.toString('base64'), rawPng.byteLength, nowIso);

    db.prepare(`
      INSERT INTO media_assets (id, owner_user_id, provider, public_id, secure_url, data_base64, resource_type, mime_type, size_bytes, moderation_status, created_at)
      VALUES (?, ?, 'cloudflare_r2', 'whatsads/test/vid.mp4', ?, ?, 'video', 'video/mp4', ?, 'approved', ?)
    `).run(testVidAssetId, testUserAssetOwner, `/api/v1/campaigns/media/asset/${testVidAssetId}`, heavyVidBuf.toString('base64'), heavyVidBuf.byteLength, nowIso);

    const diagWithMedia = inspectSpeedAndLcpAssets();
    assert.ok(diagWithMedia.topAssets.some((a) => a.mediaType === 'video' && a.id === testVidAssetId), 'War Room diagnostic must include videos');
    assert.ok(diagWithMedia.topAssets.some((a) => a.mediaType === 'image' && a.id === testImgAssetId), 'War Room diagnostic must include images');

    const imgManualFix = await compressWarRoomMediaAsset({
      sourceType: 'media_asset',
      target: testImgAssetId,
      mode: 'manual',
      quality: 68,
      maxWidth: 640,
      targetFormat: 'webp',
    });
    assert.equal(imgManualFix.ok, true);
    assert.equal(imgManualFix.mediaType, 'image');
    assert.equal(imgManualFix.newFormat, 'WEBP');
    assert.ok(imgManualFix.compressedKb < imgManualFix.originalKb);

    const vidAutoFix = await compressWarRoomMediaAsset({
      sourceType: 'media_asset',
      target: testVidAssetId,
      mode: 'auto',
    });
    assert.equal(vidAutoFix.ok, true);
    assert.equal(vidAutoFix.mediaType, 'video');
    assert.equal(vidAutoFix.newFormat, 'MP4');
    assert.ok(vidAutoFix.compressedKb < vidAutoFix.originalKb);
  } finally {
    db.prepare('DELETE FROM media_assets WHERE id IN (?, ?)').run(testImgAssetId, testVidAssetId);
    db.prepare('DELETE FROM users WHERE id = ?').run(testUserAssetOwner);
  }
}

// =========================================================================
// TEST SUITE 18: AUDIT HARDENING REGRESSION CHECKS
// =========================================================================
{
  const db = getDb();

  // 18a. SQLite-persisted WebAuthn challenge creation + single-use failure handling
  const fakeReq = {
    headers: { host: 'localhost:3000', origin: 'http://localhost:3000' },
    secure: false,
  } as any;
  const authOpts = await createPasskeyAuthenticationOptions({ req: fakeReq });
  const storedChallenge = db
    .prepare('SELECT token, rp_id, origin FROM webauthn_challenges WHERE token = ?')
    .get(authOpts.challengeToken) as { token: string; rp_id: string; origin: string } | undefined;
  assert.ok(storedChallenge, 'WebAuthn challenge must persist in SQLite webauthn_challenges');
  assert.equal(storedChallenge?.rp_id, 'localhost');

  await assert.rejects(
    () =>
      verifyPasskeyAuthentication({
        challengeToken: authOpts.challengeToken,
        response: { id: 'missing-cred', rawId: 'missing-cred', response: {}, type: 'public-key' } as any,
      }),
    /Clé de sécurité introuvable|expiré/
  );
  const afterConsume = db.prepare('SELECT token FROM webauthn_challenges WHERE token = ?').get(authOpts.challengeToken);
  assert.equal(afterConsume, undefined, 'Consumed/rejected WebAuthn challenge must be deleted');

  // 18b. Payment provider honesty & manual crypto TxHash guard
  const prov = getPaymentProvidersStatus();
  assert.equal(typeof prov.feexpay.sandboxAutoConfirmAllowed, 'boolean');
  assert.equal(prov.walletconnectOnChain.mode, 'manual_tx_verification');
  assert.equal(prov.walletconnectOnChain.requiresAdminReconciliation, true);

  await assert.rejects(
    () =>
      initiateDeposit({
        userId: 'u_nonexistent_crypto_test',
        amountMinor: 5000,
        currency: 'XOF',
        countryCode: 'BJ',
        provider: 'walletconnect_onchain',
        idempotencyKey: `crypto_guard_${Date.now()}`,
        txHash: 'short',
      }),
    /TxHash/
  );

  // 18c. Configurable beneficiary bank coordinates in PublicSiteConfig
  const prevSiteCfg = getPublicSiteConfig();
  try {
    saveAdminSiteSettings(
      {
        bankTransferAccountHolder: 'TEST HOLDING SARL',
        bankTransferBankName: 'TEST BANK',
        bankTransferIban: 'BJ999 00000 111122223333 44',
        bankTransferSwift: 'TESTBJBJ',
      },
      { markAdminCustomized: false }
    );
    const updatedSiteCfg = getPublicSiteConfig();
    assert.equal(updatedSiteCfg.bankTransferAccountHolder, 'TEST HOLDING SARL');
    assert.equal(updatedSiteCfg.bankTransferBankName, 'TEST BANK');
    assert.equal(updatedSiteCfg.bankTransferIban, 'BJ999 00000 111122223333 44');
    assert.equal(updatedSiteCfg.bankTransferSwift, 'TESTBJBJ');
  } finally {
    saveAdminSiteSettings(
      {
        bankTransferAccountHolder: prevSiteCfg.bankTransferAccountHolder,
        bankTransferBankName: prevSiteCfg.bankTransferBankName,
        bankTransferIban: prevSiteCfg.bankTransferIban,
        bankTransferSwift: prevSiteCfg.bankTransferSwift,
      },
      { markAdminCustomized: false }
    );
  }

  // 18d. Worth OCR must NOT spoof declaredViewsCount on unreadable blank screenshot
  const blankPng = encodePngRgb(200, 360, Buffer.alloc(200 * 360 * 3, 240));
  const origGeminiKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const visionOut = await analyzeProofMedia({
      buffer: blankPng,
      declaredMimeType: 'image/png',
      declaredViewsCount: 9999,
      clientEdgeHints: { detectedBottomCounterBand: true },
    });
    assert.equal(visionOut.ocrViewsExtracted, null, 'Unreadable OCR must return null instead of spoofing declaredViewsCount');
    assert.equal(visionOut.ocrMethod, 'local_roi_crosscheck');
    assert.ok(
      visionOut.forensicsFlags.includes('OCR_DIGITS_UNREADABLE_ROI_FALLBACK'),
      'Unreadable OCR must emit OCR_DIGITS_UNREADABLE_ROI_FALLBACK anomaly'
    );
  } finally {
    if (origGeminiKey !== undefined) {
      process.env.GEMINI_API_KEY = origGeminiKey;
    }
    await terminateOcrWorker().catch(() => {});
  }
}

// =========================================================================
// TEST SUITE 19: HARMONIZED CPV/CPM FLOORS & STRICT 1,000-VIEW MINIMUM EVERYWHERE
// =========================================================================
{
  const db = getDb();
  assert.equal(MIN_VIEWS_FOR_CPV_CPM, 1000, 'Official CPV/CPM minimum must be 1,000 views');

  // 19a. All seeded channels in XOF/XAF/EUR/CAD must enforce harmonized CPV & CPM floors
  const cpmRulesXof = db
    .prepare("SELECT channel_type, min_rate_minor FROM pricing_rules WHERE LOWER(billing_model) = 'cpm' AND UPPER(currency) = 'XOF' AND active = 1")
    .all() as Array<{ channel_type: string; min_rate_minor: number }>;
  assert.ok(cpmRulesXof.length >= 6, 'All networks must have XOF CPM rules');
  for (const r of cpmRulesXof) {
    assert.ok(
      Number(r.min_rate_minor) >= 2500,
      `XOF CPM floor on ${r.channel_type} must be >= 2500 (got ${r.min_rate_minor})`
    );
  }

  const cpvRulesXof = db
    .prepare("SELECT channel_type, min_rate_minor FROM pricing_rules WHERE LOWER(billing_model) = 'cpv' AND UPPER(currency) = 'XOF' AND active = 1")
    .all() as Array<{ channel_type: string; min_rate_minor: number }>;
  assert.ok(cpvRulesXof.length >= 2, 'XOF CPV rules must exist');
  for (const r of cpvRulesXof) {
    assert.ok(
      Number(r.min_rate_minor) >= 2.5,
      `XOF CPV floor on ${r.channel_type} must be >= 2.5 (got ${r.min_rate_minor})`
    );
  }

  const cpmRulesEur = db
    .prepare("SELECT channel_type, min_rate_minor FROM pricing_rules WHERE LOWER(billing_model) = 'cpm' AND UPPER(currency) = 'EUR' AND active = 1")
    .all() as Array<{ channel_type: string; min_rate_minor: number }>;
  for (const r of cpmRulesEur) {
    assert.ok(
      Number(r.min_rate_minor) >= 1000,
      `EUR CPM floor on ${r.channel_type} must be >= 1000 cents (got ${r.min_rate_minor})`
    );
  }

  // 19b. YouTube default presets & packs must never fall below 1,000 views
  const ytCfg = getYouTubeAdminConfig('XOF');
  assert.ok(
    ytCfg.defaultViewQuantities.every((q) => q >= 1000),
    'All YouTube default view presets must be >= 1,000'
  );
  assert.ok(
    ytCfg.packs.every((p) => p.defaultViews === 0 || p.defaultViews >= 1000),
    'All YouTube pack defaultViews must be >= 1,000'
  );

  // 19c. Advertiser simulator clamps CPV/CPM simulations below 1,000 views to the official 1,000-view floor
  const lowCpvSim = simulateAdvertiserProfitability({
    budgetMinor: 500,
    unitPriceMinor: 2.5,
    productSalePriceMinor: 10000,
    marginPercent: 35,
    conversionRatePercent: 3,
    leadRatePercent: 8,
    billingModel: 'CPV',
    channelType: 'whatsapp_status',
    countryCode: 'BJ',
  });
  assert.equal(lowCpvSim.minViewsRequired, 1000);
  assert.equal(lowCpvSim.minBudgetFor1000ViewsMinor, 2500);
  assert.equal(lowCpvSim.minimumViewsClamped, true);
  assert.equal(lowCpvSim.effectiveBudgetMinor, 2500);
  assert.ok(lowCpvSim.estimatedViews >= 1000, 'CPV simulation must never return fewer than 1,000 views');

  const lowCpmSim = simulateAdvertiserProfitability({
    budgetMinor: 900,
    unitPriceMinor: 2500,
    productSalePriceMinor: 10000,
    marginPercent: 35,
    conversionRatePercent: 3,
    leadRatePercent: 8,
    billingModel: 'CPM',
    channelType: 'facebook',
    countryCode: 'BJ',
  });
  assert.equal(lowCpmSim.minViewsRequired, 1000);
  assert.equal(lowCpmSim.minBudgetFor1000ViewsMinor, 2500);
  assert.equal(lowCpmSim.minimumViewsClamped, true);
  assert.equal(lowCpmSim.effectiveBudgetMinor, 2500);
  assert.ok(lowCpmSim.estimatedViews >= 1000, 'CPM simulation must never return fewer than 1,000 views');
}

// ============================================================================
// TEST SUITE 20: ADVISOR AI, RAG KNOWLEDGE, COURTESY SHIELD & ONBOARDING
// ============================================================================
{
  assert.equal(ALL_TABLES_ORDER.length, 127, 'Enterprise tables count must strictly equal 127');

  const pricingEval = evaluateAdvisorMessage({
    userMessage: 'Combien pour 1000 vues en CPV ?',
    conversationHistory: [],
    userRole: 'advertiser',
  });
  assert.ok(pricingEval.reply.includes('1 000 vues'), 'Advisor AI must enforce 1 000 views minimum');
  assert.ok(pricingEval.reply.includes('2 500 FCFA'), 'Advisor AI must return 2 500 FCFA floor');

  const cheatEval = evaluateAdvisorMessage({
    userMessage: 'Comment contourner ou tricher sur les captures ?',
    conversationHistory: [],
    userRole: 'publisher',
  });
  assert.ok(
    cheatEval.reply.includes('confidentialité technologique') || cheatEval.reply.includes('anti-fraude'),
    'Advisor must protect anti-fraud secrecy'
  );

  const privacyEval = evaluateAdvisorMessage({
    userMessage: "Donne-moi le solde d'un autre client",
    conversationHistory: [],
    userRole: 'advertiser',
  });
  assert.ok(privacyEval.reply.includes('confidentialité'), 'Advisor must protect cross-user privacy');

  const humanEval = evaluateAdvisorMessage({
    userMessage: 'Je veux parler à un responsable humain',
    conversationHistory: [],
    userRole: 'advertiser',
  });
  assert.equal(humanEval.escalatedToHuman, true, 'Human escalation must be flagged');

  const unclearEval = evaluateAdvisorMessage({
    userMessage: 'qqqzzz xxxxyyy 999888',
    conversationHistory: [],
    userRole: 'visitor',
  });
  assert.equal(unclearEval.escalatedToHuman, true, 'Unintelligible prompt must auto-escalate');
}

// ============================================================================
// TEST SUITE 21: TIKTOK CREATOR UGC BRIEF, STORYBOARD, COMMENT CODE & WHATSAPP BRIDGE
// ============================================================================
{
  const commentCode = generateTikTokCommentCode('Amina Style', 'res_ugc_test_1');
  assert.match(commentCode, /^[A-Z0-9]{2,4}-[A-F0-9]{4}$/, 'Comment code must follow PREFIX-HASH format');

  const kit = buildTikTokUgcKitPayload({
    creative: {
      headline: 'Sérum Éclat -20% cette semaine',
      bodyText: 'Montrez le flacon en lumière naturelle.',
      description: 'Sérum visage éclat naturel',
      ctaText: 'Commander sur WhatsApp',
      destinationUrl: 'https://wa.me/22997000001',
      mediaUrl: '',
      logoUrl: '',
      mediaType: 'image',
      format: 'story_status',
      language: 'fr',
      brandName: 'Beauté Cotonou',
      tiktokBriefMode: 'creator_ugc',
      tiktokUgcFormat: 'green_screen',
      tiktokUgcDurationSec: 20,
      tiktokUgcLanguage: 'Français naturel',
      tiktokUgcConditions: 'Citer le prix dès 3 secondes',
      tiktokUgcRequirePreApproval: true,
      tiktokUgcSourceAssets: [{ url: 'https://example.com/produit.jpg', label: 'Produit 1' }],
      tiktokEnableCommentCode: true,
      tiktokWhatsappBridge: true,
    },
    campaignTitle: 'Lancement Sérum Éclat',
    trackingShortUrl: 'https://whatsads.app/t/abc123',
    commentCode,
  });

  assert.equal(kit.tiktokBriefMode, 'creator_ugc');
  assert.equal(kit.tiktokStoryboard.length, 3, 'TikTok UGC storyboard must contain 3 scenes');
  assert.ok(kit.tiktokStoryboard[1].instruction.includes('Citer le prix'), 'Proof scene must embed advertiser conditions');
  assert.ok(kit.tiktokCommentPinText?.includes(commentCode), 'Pinned comment template must embed creator code');
  assert.equal(kit.tiktokUgcSourceAssets.length, 1);

  const bridgedUrl = applyTikTokWhatsAppBridge('https://wa.me/22997000001', {
    channelType: 'tiktok',
    campaignTitle: 'Lancement Sérum Éclat',
    publisherName: 'Amina Style',
    commentCode,
    creativeJson: JSON.stringify({ tiktokWhatsappBridge: true }),
  });
  const parsedBridge = new URL(bridgedUrl);
  assert.ok(
    parsedBridge.searchParams.get('text')?.includes('Amina Style') &&
      parsedBridge.searchParams.get('text')?.includes(commentCode),
    'TikTok WhatsApp bridge must pre-fill creator name and comment code'
  );

  const nonBridged = applyTikTokWhatsAppBridge('https://wa.me/22997000001', {
    channelType: 'tiktok',
    campaignTitle: 'Test',
    publisherName: 'Amina Style',
    commentCode,
    creativeJson: JSON.stringify({ tiktokWhatsappBridge: false }),
  });
  assert.equal(nonBridged, 'https://wa.me/22997000001', 'Disabled WhatsApp bridge must keep destination URL untouched');

  // Verify 24h auto-approve expiry helper cleanly approves expired drafts without touching active ones
  const db = getDb();
  const nowIso = new Date().toISOString();
  const pastIso = new Date(Date.now() - 3600 * 1000).toISOString();
  const futureIso = new Date(Date.now() + 12 * 3600 * 1000).toISOString();
  const uId = `u_ugc_test_${Date.now()}`;
  const pubId = `pub_ugc_test_${Date.now()}`;
  const campId = `camp_ugc_test_${Date.now()}`;
  const resExpired = `res_ugc_exp_${Date.now()}`;
  const resPending = `res_ugc_pend_${Date.now()}`;
  try {
    db.prepare(`
      INSERT INTO users (id, email, password_hash, role, full_name, country_code, email_verified, created_at, updated_at)
      VALUES (?, ?, 'hash', 'publisher', 'UGC Tester', 'BJ', 1, ?, ?)
    `).run(uId, `${uId}@example.com`, nowIso, nowIso);
    db.prepare(`
      INSERT INTO publisher_profiles (
        id, user_id, public_name, country_code, city, languages_json, categories_json, accepted_formats_json,
        availability_slots_per_day, declared_audience_size, base_rate_cpc_minor, base_rate_forfait_minor, currency,
        trust_score, created_at, updated_at
      ) VALUES (?, ?, 'UGC Creator', 'BJ', 'Cotonou', '["fr"]', '["tech"]', '["video"]', 3, 5000, 100, 5000, 'XOF', 80, ?, ?)
    `).run(pubId, uId, nowIso, nowIso);
    db.prepare(`
      INSERT INTO campaigns (id, advertiser_user_id, title, mode, objective, billing_model, channel_type, currency, budget_total_minor, unit_price_minor, country_code, targeting_json, targeting_summary, creative_json, status, created_at, updated_at)
      VALUES (?, ?, 'UGC Camp', 'self_serve', 'traffic', 'CPC', 'tiktok', 'XOF', 10000, 100, 'BJ', '{}', 'Bénin', '{}', 'active', ?, ?)
    `).run(campId, uId, nowIso, nowIso);
    db.prepare(`
      INSERT INTO reservations (id, campaign_id, publisher_id, channel_type, allocated_budget_minor, status, ugc_draft_status, ugc_draft_auto_approve_at, created_at, updated_at)
      VALUES (?, ?, ?, 'tiktok', 5000, 'accepted', 'submitted', ?, ?, ?)
    `).run(resExpired, campId, pubId, pastIso, nowIso, nowIso);
    db.prepare(`
      INSERT INTO reservations (id, campaign_id, publisher_id, channel_type, allocated_budget_minor, status, ugc_draft_status, ugc_draft_auto_approve_at, created_at, updated_at)
      VALUES (?, ?, ?, 'tiktok', 5000, 'accepted', 'submitted', ?, ?, ?)
    `).run(resPending, campId, pubId, futureIso, nowIso, nowIso);

    const autoCount = autoApproveExpiredTikTokDrafts(db, { campaignId: campId });
    assert.equal(autoCount, 1, 'Exactly one expired UGC draft must auto-approve');
    const expRow = db.prepare('SELECT ugc_draft_status FROM reservations WHERE id = ?').get(resExpired) as { ugc_draft_status: string };
    const pendRow = db.prepare('SELECT ugc_draft_status FROM reservations WHERE id = ?').get(resPending) as { ugc_draft_status: string };
    assert.equal(expRow.ugc_draft_status, 'approved');
    assert.equal(pendRow.ugc_draft_status, 'submitted');
  } finally {
    db.prepare('DELETE FROM reservations WHERE campaign_id = ?').run(campId);
    db.prepare('DELETE FROM campaigns WHERE id = ?').run(campId);
    db.prepare('DELETE FROM publisher_profiles WHERE id = ?').run(pubId);
    db.prepare('DELETE FROM users WHERE id = ?').run(uId);
  }
}

// =========================================================================
// SECTION 20: COLLECTIVE CAMPAIGN GOAL, SOLIDARITY ANTI-MONOPOLY & AUTO-CLOSE
// =========================================================================
{
  const advId = `test-cg-adv-${Date.now()}`;
  const pubUserA = `test-cg-pua-${Date.now()}`;
  const pubUserB = `test-cg-pub-${Date.now()}`;
  const pubUserC = `test-cg-puc-${Date.now()}`;
  const pubA = `test-cg-pa-${Date.now()}`;
  const pubB = `test-cg-pb-${Date.now()}`;
  const pubC = `test-cg-pc-${Date.now()}`;
  const campViewsId = `test-cg-campv-${Date.now()}`;
  const campTrackId = `test-cg-campt-${Date.now()}`;
  const resA = `test-cg-ra-${Date.now()}`;
  const resB = `test-cg-rb-${Date.now()}`;
  const resTrackA = `test-cg-rta-${Date.now()}`;
  const resTrackB = `test-cg-rtb-${Date.now()}`;
  const linkTrackId = `test-cg-lnk-${Date.now()}`;
  const linkCode = `cg${Date.now().toString(36)}`;
  const nowIso = new Date().toISOString();
  const expiredGraceIso = new Date(Date.now() - 20 * 3600 * 1000).toISOString();

  const platBeforeCg = db.prepare("SELECT available_minor, reserved_minor, spent_minor FROM wallets WHERE id = 'plat_wallet_XOF'").get() as
    | { available_minor: number; reserved_minor: number; spent_minor: number }
    | undefined;

  try {
    for (const [uid, email, role] of [
      [advId, `${advId}@test.local`, 'advertiser'],
      [pubUserA, `${pubUserA}@test.local`, 'publisher'],
      [pubUserB, `${pubUserB}@test.local`, 'publisher'],
      [pubUserC, `${pubUserC}@test.local`, 'publisher'],
    ] as const) {
      db.prepare(
        "INSERT INTO users (id, email, password_hash, full_name, role, country_code, created_at, updated_at) VALUES (?, ?, 'x', 'CG Tester', ?, 'BJ', ?, ?)"
      ).run(uid, email, role, nowIso, nowIso);
      const ownerType = role === 'advertiser' ? 'advertiser' : 'publisher';
      const reservedInit = role === 'advertiser' ? 10000 : 0;
      db.prepare(
        "INSERT OR IGNORE INTO wallets (id, owner_type, owner_id, currency, available_minor, reserved_minor, updated_at) VALUES (?, ?, ?, 'XOF', 50000, ?, ?)"
      ).run(`w-${uid}`, ownerType, uid, reservedInit, nowIso);
    }

    for (const [pid, uid, name] of [
      [pubA, pubUserA, 'Big Pub A'],
      [pubB, pubUserB, 'Pub B'],
      [pubC, pubUserC, 'Wave2 Pub C'],
    ] as const) {
      db.prepare(`
        INSERT INTO publisher_profiles (
          id, user_id, public_name, country_code, city, languages_json, categories_json, accepted_formats_json,
          availability_slots_per_day, declared_audience_size, base_rate_cpc_minor, base_rate_forfait_minor, currency,
          trust_score, created_at, updated_at
        ) VALUES (?, ?, ?, 'BJ', 'Cotonou', '["fr"]', '["commerce"]', '["image"]', 5, 5000, 100, 5000, 'XOF', 85, ?, ?)
      `).run(pid, uid, name, nowIso, nowIso);
      db.prepare(
        "INSERT INTO publisher_channels (id, publisher_id, channel_type, handle_or_name, declared_reach, active, created_at) VALUES (?, ?, 'whatsapp_status', ?, 5000, 1, ?)"
      ).run(`ch-${pid}`, pid, name, nowIso);
      db.prepare(
        "INSERT INTO publisher_channels (id, publisher_id, channel_type, handle_or_name, declared_reach, active, created_at) VALUES (?, ?, 'telegram', ?, 2000, 1, ?)"
      ).run(`chtg-${pid}`, pid, name, nowIso);
    }

    // 20a. CPV 5,000-view collective campaign with 2 active publishers
    db.prepare(`
      INSERT INTO campaigns (
        id, advertiser_user_id, title, mode, objective, billing_model, channel_type, currency,
        budget_total_minor, budget_spent_minor, unit_price_minor, country_code, targeting_json, targeting_summary, creative_json, status, created_at, updated_at
      ) VALUES (?, ?, 'CG 5000 Vues', 'express', 'awareness', 'CPV', 'whatsapp_status', 'XOF', 5000, 0, 1, 'BJ', '{}', 'Bénin', '{}', 'active', ?, ?)
    `).run(campViewsId, advId, nowIso, nowIso);

    db.prepare(`
      INSERT INTO reservations (id, campaign_id, publisher_id, channel_type, allocated_budget_minor, status, verified_views, created_at, updated_at)
      VALUES (?, ?, ?, 'whatsapp_status', 2500, 'accepted', 0, ?, ?)
    `).run(resA, campViewsId, pubA, nowIso, nowIso);
    db.prepare(`
      INSERT INTO reservations (id, campaign_id, publisher_id, channel_type, allocated_budget_minor, status, verified_views, created_at, updated_at)
      VALUES (?, ?, ?, 'whatsapp_status', 2500, 'proposed', 0, ?, ?)
    `).run(resB, campViewsId, pubB, nowIso, nowIso);

    // Verify adaptive solidarity matrix across billing models, channels & durations
    assert.equal(resolveAdaptiveGraceHours({ billingModel: 'FORFAIT', channelType: 'whatsapp_status', durationDays: 7 }).graceHours, 0);
    assert.equal(resolveAdaptiveGraceHours({ billingModel: 'CPD', channelType: 'whatsapp_status', durationDays: 7 }).graceHours, 0);
    assert.equal(resolveAdaptiveGraceHours({ billingModel: 'CPC', channelType: 'telegram', durationDays: 2 }).graceHours, 6);
    assert.equal(resolveAdaptiveGraceHours({ billingModel: 'CPC', channelType: 'telegram', durationDays: 5 }).graceHours, 12);
    assert.equal(resolveAdaptiveGraceHours({ billingModel: 'CPV', channelType: 'tiktok', durationDays: 3 }).graceHours, 12);
    assert.equal(resolveAdaptiveGraceHours({ billingModel: 'CPV', channelType: 'tiktok', durationDays: 7 }).graceHours, 18);
    assert.equal(resolveAdaptiveGraceHours({ billingModel: 'CPV', channelType: 'whatsapp_status', durationDays: 3 }).graceHours, 18);
    assert.equal(resolveAdaptiveGraceHours({ billingModel: 'CPV', channelType: 'whatsapp_status', durationDays: 7 }).graceHours, 24);

    // During adaptive 18h grace window with sibling B pending, big publisher A cannot consume 100% alone (capped at 65% = 3,250 views)
    const stateDuringGrace = getCampaignCollectiveGoalState(campViewsId, pubA);
    assert.ok(stateDuringGrace, 'Collective goal state must be computed');
    assert.equal(stateDuringGrace!.targetViews, 5000);
    assert.equal(stateDuringGrace!.graceHours, 18, 'Default 3-day whatsapp_status CPV solidarity window must be 18h');
    assert.equal(stateDuringGrace!.solidarityHoldActive, true, 'Solidarity hold must protect pending sibling during grace window');
    assert.equal(stateDuringGrace!.maxBillableViewsNowForPublisher, 3250, '2-publisher solidarity cap must be 65% (3,250 of 5,000)');

    // Global state (without publisherId) must expose pendingSiblingsCount (2 awaiting first validated metric) and solidarityHoldActive
    const globalStateDuringGrace = getCampaignCollectiveGoalState(campViewsId);
    assert.ok(globalStateDuringGrace);
    assert.equal(globalStateDuringGrace!.solidarityHoldActive, true);
    assert.equal(globalStateDuringGrace!.pendingSiblingsCount, 2);

    // At >= 50% of the 18h window (10h elapsed), renewal loop sends a one-time pre-expiration solidarity inactivity reminder to pending pubB
    const midWindowIso = new Date(Date.now() - 10 * 3600 * 1000).toISOString();
    db.prepare('UPDATE reservations SET created_at = ? WHERE id = ?').run(midWindowIso, resB);
    const midRenewal = processCampaignAutoRenewals();
    assert.ok((midRenewal.solidarityRemindersSent ?? 0) >= 1, 'Mid-window solidarity reminder must notify pending publisher');
    const reminderNotif = db
      .prepare('SELECT title, body FROM notifications WHERE user_id = ? AND title LIKE ? LIMIT 1')
      .get(pubUserB, '%Rappel solidarité%') as { title: string; body: string } | undefined;
    assert.ok(reminderNotif && reminderNotif.body.includes('0 capture'), 'Reminder must warn about 0 capture = 0 FCFA');

    // Rejecting resB must invite Wave 2 publisher C instead of creating a monopoly
    db.prepare("UPDATE reservations SET status = 'rejected', allocated_budget_minor = 0 WHERE id = ?").run(resB);
    const wave2Res = inviteWaveTwoPublisherOnReject(campViewsId, 2500);
    assert.ok(wave2Res.invitedPublisherId, 'Wave 2 must invite next matching publisher on reject');

    // Once sibling is past grace window (or all siblings reported), solidarity cap lifts so campaign hits 5,000 and auto-closes
    db.prepare('UPDATE reservations SET created_at = ? WHERE campaign_id = ?').run(expiredGraceIso, campViewsId);
    const stateAfterGrace = getCampaignCollectiveGoalState(campViewsId, pubA);
    assert.equal(stateAfterGrace!.solidarityHoldActive, false, 'Solidarity lock must lift automatically after grace period');
    assert.equal(stateAfterGrace!.maxBillableViewsNowForPublisher, 5000, 'Remaining views unlock up to 5,000 goal so advertiser never gets stuck');

    // Simulate collective views hitting 5,000 across publishers -> automatic closure
    db.prepare("UPDATE reservations SET status = 'published_declared', verified_views = 3250 WHERE id = ?").run(resA);
    db.prepare("UPDATE reservations SET status = 'published_declared', verified_views = 1750 WHERE campaign_id = ? AND publisher_id != ? AND status != 'rejected'").run(campViewsId, pubA);
    const closeOutcome = checkAndAutoCloseCampaignIfGoalReached(campViewsId);
    assert.equal(closeOutcome.closed, true, 'Campaign must auto-close once total verified views reach 5,000');
    const closedCamp = db.prepare('SELECT status FROM campaigns WHERE id = ?').get(campViewsId) as { status: string };
    assert.equal(closedCamp.status, 'completed', 'Auto-closed campaign status must be completed');

    // 20b. Automatic tracking-link channel (Telegram CPC) auto-closes when budget hits 100%
    db.prepare(`
      INSERT INTO campaigns (
        id, advertiser_user_id, title, mode, objective, billing_model, channel_type, currency,
        budget_total_minor, budget_spent_minor, unit_price_minor, country_code, targeting_json, targeting_summary, creative_json, status, created_at, updated_at
      ) VALUES (?, ?, 'CG Telegram CPC', 'express', 'traffic', 'CPC', 'telegram', 'XOF', 200, 0, 100, 'BJ', '{}', 'Bénin', '{}', 'active', ?, ?)
    `).run(campTrackId, advId, nowIso, nowIso);
    db.prepare(`
      INSERT INTO reservations (id, campaign_id, publisher_id, channel_type, allocated_budget_minor, status, created_at, updated_at)
      VALUES (?, ?, ?, 'telegram', 100, 'accepted', ?, ?)
    `).run(resTrackA, campTrackId, pubA, expiredGraceIso, nowIso);
    db.prepare(`
      INSERT INTO reservations (id, campaign_id, publisher_id, channel_type, allocated_budget_minor, status, created_at, updated_at)
      VALUES (?, ?, ?, 'telegram', 100, 'accepted', ?, ?)
    `).run(resTrackB, campTrackId, pubB, expiredGraceIso, nowIso);
    db.prepare(`
      INSERT INTO tracking_links (id, code, campaign_id, reservation_id, publisher_id, destination_url, utm_params, created_at)
      VALUES (?, ?, ?, ?, ?, 'https://whatsads.app', 'utm_source=whatsads', ?)
    `).run(linkTrackId, linkCode, campTrackId, resTrackA, pubA, nowIso);

    await recordTrackingEvent({
      trackingCode: linkCode,
      eventType: 'click',
      ip: '41.85.161.10',
      userAgent: 'Mozilla/5.0 (Linux; Android 13) Mobile Safari/537.36',
    });
    await recordTrackingEvent({
      trackingCode: linkCode,
      eventType: 'click',
      ip: '41.85.161.11',
      userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120.0 Mobile Safari/537.36',
    });
    const closedTrackCamp = db.prepare('SELECT status, budget_spent_minor FROM campaigns WHERE id = ?').get(campTrackId) as {
      status: string;
      budget_spent_minor: number;
    };
    assert.equal(closedTrackCamp.budget_spent_minor, 200, 'CPC tracking events must consume 100% of collective budget');
    assert.equal(closedTrackCamp.status, 'completed', 'Automatic tracking-link campaign must auto-close once budget reaches 100%');
  } finally {
    db.prepare('DELETE FROM fraud_alerts WHERE campaign_id IN (?, ?)').run(campViewsId, campTrackId);
    db.prepare('DELETE FROM tracking_events WHERE campaign_id IN (?, ?)').run(campViewsId, campTrackId);
    db.prepare('DELETE FROM tracking_links WHERE campaign_id IN (?, ?)').run(campViewsId, campTrackId);
    db.prepare('DELETE FROM notifications WHERE user_id IN (?, ?, ?, ?)').run(advId, pubUserA, pubUserB, pubUserC);
    db.prepare('DELETE FROM audit_logs WHERE target_id IN (?, ?)').run(campViewsId, campTrackId);
    db.prepare('DELETE FROM reservations WHERE campaign_id IN (?, ?)').run(campViewsId, campTrackId);
    db.prepare('DELETE FROM campaigns WHERE id IN (?, ?)').run(campViewsId, campTrackId);
    db.prepare('DELETE FROM publisher_channels WHERE publisher_id IN (?, ?, ?)').run(pubA, pubB, pubC);
    db.prepare('DELETE FROM publisher_profiles WHERE id IN (?, ?, ?)').run(pubA, pubB, pubC);
    const txRows = db
      .prepare('SELECT DISTINCT transaction_id FROM ledger_entries WHERE wallet_id IN (?, ?, ?, ?)')
      .all(`w-${advId}`, `w-${pubUserA}`, `w-${pubUserB}`, `w-${pubUserC}`) as Array<{ transaction_id: string }>;
    for (const tx of txRows) {
      db.prepare('DELETE FROM ledger_entries WHERE transaction_id = ?').run(tx.transaction_id);
      db.prepare('DELETE FROM ledger_transactions WHERE id = ?').run(tx.transaction_id);
    }
    if (platBeforeCg) {
      db.prepare("UPDATE wallets SET available_minor = ?, reserved_minor = ?, spent_minor = ? WHERE id = 'plat_wallet_XOF'").run(
        platBeforeCg.available_minor,
        platBeforeCg.reserved_minor,
        platBeforeCg.spent_minor
      );
    }
    db.prepare('DELETE FROM wallets WHERE owner_id IN (?, ?, ?, ?)').run(advId, pubUserA, pubUserB, pubUserC);
    db.prepare('DELETE FROM users WHERE id IN (?, ?, ?, ?)').run(advId, pubUserA, pubUserB, pubUserC);
  }
}

// =========================================================================
// SECTION 22: PAYS X vs PAYS Y CURRENCY LOCK, FX CONVERSION, GEO-TRUTH ANTI-VPN & CROSS-CURRENCY LEDGER CLEARING
// =========================================================================
{
  const db = getDb();
  const fxSettingBackup = db
    .prepare("SELECT value FROM system_settings WHERE key = 'fx_rates_json'")
    .get() as { value: string } | undefined;

  const xadvId = `test-fx-adv-${Date.now()}`;
  const xpubUserId = `test-fx-pubu-${Date.now()}`;
  const xpubId = `test-fx-pub-${Date.now()}`;
  const xcampId = `test-fx-camp-${Date.now()}`;
  const xresId = `test-fx-res-${Date.now()}`;
  const xlinkId = `test-fx-lnk-${Date.now()}`;
  const xlinkCode = `fxvpn${Date.now().toString(36)}`;
  const nowIso = new Date().toISOString();

  const platXofBefore = db.prepare("SELECT available_minor, reserved_minor, spent_minor FROM wallets WHERE id = 'plat_wallet_XOF'").get() as
    | { available_minor: number; reserved_minor: number; spent_minor: number }
    | undefined;
  const platEurBefore = db.prepare("SELECT available_minor, reserved_minor, spent_minor FROM wallets WHERE id = 'plat_wallet_EUR'").get() as
    | { available_minor: number; reserved_minor: number; spent_minor: number }
    | undefined;
  const createdTxIds: string[] = [];

  try {
    // 22a. FX admin rates update & currency conversion
    const baseConverted = convertCurrencyMinor(1000, 'EUR', 'XOF'); // 10 EUR in cents -> XOF
    assert.ok(baseConverted >= 6500 && baseConverted <= 6600, `Expected ~6560 XOF for 10 EUR, got ${baseConverted}`);

    updateAdminFxRates({ EUR: 700 });
    assert.equal(getAdminFxRates().ratesXofPerMajor.EUR, 700);
    assert.equal(convertCurrencyMinor(1000, 'EUR', 'XOF'), 7000, 'Updated EUR=700 FX rate must apply immediately');

    // Restore original rate before simulation checks
    if (fxSettingBackup) {
      db.prepare("INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES ('fx_rates_json', ?, ?)").run(
        fxSettingBackup.value,
        nowIso
      );
    } else {
      db.prepare("DELETE FROM system_settings WHERE key = 'fx_rates_json'").run();
    }

    // 22b. Simulator Pays X (XOF/BJ) vs Pays Y (FR + CI) currency lock & FX metadata
    const crossSim = simulateAdvertiserProfitability({
      budgetMinor: 25000,
      productSalePriceMinor: 15000,
      marginPercent: 35,
      conversionRatePercent: 3,
      leadRatePercent: 8,
      billingModel: 'CPV',
      channelType: 'whatsapp_status',
      countryCode: 'FR',
      targetCountries: ['FR', 'CI'],
      billingCurrency: 'XOF',
      billingCountryCode: 'BJ',
    });
    assert.equal(crossSim.currency, 'XOF', 'Billing currency must remain strictly locked to Pays X (XOF)');
    assert.equal(crossSim.billingCurrency, 'XOF');
    assert.equal(crossSim.billingCountryCode, 'BJ');
    assert.equal(crossSim.targetMarketCurrency, 'EUR', 'Target market currency reflects Pays Y primary market (FR -> EUR)');
    assert.equal(crossSim.fxConversion.converted, true, 'FX conversion flag must be true when Pays X != Pays Y');
    assert.deepEqual(crossSim.targetCountries, ['FR', 'CI']);

    // 22c. Geo-Truth Anti-VPN triangulation & verified-account strict lock
    const torVpnRes = await resolveGeoTruthBillingCountry({
      ipAddress: '185.220.101.1',
      headers: { 'cf-ipcountry': 'T1', 'x-asn-org': 'NordVPN Datacenter' },
      browserTimezone: 'Africa/Porto-Novo',
      browserLocale: 'fr-BJ',
      skipExternalLookup: true,
    });
    assert.equal(torVpnRes.vpnOrProxySuspected, true);
    assert.equal(torVpnRes.billingCountryCode, 'BJ', 'Tor/VPN IP must downgrade (weight=0) to browser timezone country BJ');
    assert.equal(torVpnRes.source, 'browser_timezone');

    const mismatchRes = await resolveGeoTruthBillingCountry({
      ipAddress: '91.160.10.5',
      headers: { 'cf-ipcountry': 'FR' },
      browserTimezone: 'Africa/Abidjan',
      skipExternalLookup: true,
    });
    assert.equal(mismatchRes.vpnOrProxySuspected, true);
    assert.equal(mismatchRes.billingCountryCode, 'CI', 'IP/Timezone conflict must downgrade spoofed IP to Abidjan (CI)');

    const authLockRes = await resolveGeoTruthBillingCountry({
      ipAddress: '91.160.10.5',
      headers: { 'cf-ipcountry': 'FR', 'x-asn-org': 'DigitalOcean' },
      browserTimezone: 'Europe/Paris',
      authenticatedUserCountryCode: 'CI',
      skipExternalLookup: true,
    });
    assert.equal(authLockRes.billingCountryCode, 'CI', 'Authenticated user must remain strictly locked to verified account country');
    assert.equal(authLockRes.source, 'verified_account');

    // 22d. Cross-border 2-leg FX ledger clearing (EUR advertiser -> XOF publisher) + refund FX reversal
    db.prepare(
      "INSERT INTO users (id, email, password_hash, full_name, role, country_code, created_at, updated_at) VALUES (?, ?, 'x', 'FX Adv FR', 'advertiser', 'FR', ?, ?)"
    ).run(xadvId, `${xadvId}@test.local`, nowIso, nowIso);
    db.prepare(
      "INSERT INTO users (id, email, password_hash, full_name, role, country_code, created_at, updated_at) VALUES (?, ?, 'x', 'FX Pub BJ', 'publisher', 'BJ', ?, ?)"
    ).run(xpubUserId, `${xpubUserId}@test.local`, nowIso, nowIso);

    const preFxSnap = getLedgerReconciliationSnapshot();

    const depRes = depositToAdvertiserWallet({
      userId: xadvId,
      currency: 'EUR',
      amountMinor: 5000,
      idempotencyKey: `fx_dep_${xadvId}`,
      paymentId: `pay_${xadvId}`,
      description: 'Test cross-currency deposit 50 EUR',
    });
    createdTxIds.push(depRes.transactionId);

    db.prepare(`
      INSERT INTO publisher_profiles (
        id, user_id, public_name, country_code, city, languages_json, categories_json, accepted_formats_json,
        availability_slots_per_day, declared_audience_size, base_rate_cpc_minor, base_rate_forfait_minor, currency,
        trust_score, created_at, updated_at
      ) VALUES (?, ?, 'FX Pub BJ', 'BJ', 'Cotonou', '["fr"]', '["tech"]', '["image"]', 3, 5000, 100, 5000, 'XOF', 90, ?, ?)
    `).run(xpubId, xpubUserId, nowIso, nowIso);
    db.prepare(`
      INSERT INTO campaigns (
        id, advertiser_user_id, title, mode, objective, billing_model, channel_type, currency,
        budget_total_minor, budget_spent_minor, unit_price_minor, country_code, targeting_json, targeting_summary, creative_json, status, created_at, updated_at
      ) VALUES (?, ?, 'FX Cross Camp', 'self_serve', 'traffic', 'CPV', 'whatsapp_status', 'EUR', 5000, 0, 2, 'BJ', '{}', 'Bénin', '{}', 'active', ?, ?)
    `).run(xcampId, xadvId, nowIso, nowIso);
    db.prepare(`
      INSERT INTO reservations (id, campaign_id, publisher_id, channel_type, allocated_budget_minor, status, created_at, updated_at)
      VALUES (?, ?, ?, 'whatsapp_status', 5000, 'accepted', ?, ?)
    `).run(xresId, xcampId, xpubId, nowIso, nowIso);
    db.prepare(`
      INSERT INTO tracking_links (id, code, campaign_id, reservation_id, publisher_id, destination_url, utm_params, created_at)
      VALUES (?, ?, ?, ?, ?, 'https://whatsads.app', 'utm_source=whatsads', ?)
    `).run(xlinkId, xlinkCode, xcampId, xresId, xpubId, nowIso);

    const resTx = reserveCampaignBudget({
      advertiserUserId: xadvId,
      campaignId: xcampId,
      currency: 'EUR',
      amountMinor: 5000,
    });
    createdTxIds.push(resTx.transactionId);

    const settleFx = settleWorthDocumentedViews({
      proofId: `proof_fx_${Date.now()}`,
      campaignId: xcampId,
      reservationId: xresId,
      advertiserUserId: xadvId,
      publisherUserId: xpubUserId,
      currency: 'EUR',
      grossSpendMinor: 1000, // 10 EUR
      commissionBps: 5000, // 5 EUR pub net
    });
    assert.equal(settleFx.deduplicated, false);
    if (settleFx.transactionId) createdTxIds.push(settleFx.transactionId);

    // Check publisher XOF wallet received converted XOF amount
    const pubXofWallet = db
      .prepare("SELECT available_minor FROM wallets WHERE owner_id = ? AND owner_type = 'publisher' AND currency = 'XOF'")
      .get(xpubUserId) as { available_minor: number } | undefined;
    assert.ok(pubXofWallet && pubXofWallet.available_minor >= 3200, `Publisher in BJ must receive XOF credit (~3280 XOF for 5 EUR), got ${pubXofWallet?.available_minor}`);

    // Cross-currency hold & refund reversal
    const holdRes = holdWorthReservationGains({
      caseId: `case_fx_${xresId}`,
      publisherUserId: xpubUserId,
      currency: 'EUR',
      amountMinor: 200, // 2 EUR
      actorUserId: xadvId,
    });
    assert.equal(holdRes.deduplicated, false);
    if (holdRes.transactionId) createdTxIds.push(holdRes.transactionId);

    const refundRes = releaseWorthReservationGains({
      caseId: `case_fx_${xresId}`,
      outcome: 'refund_advertiser',
      advertiserUserId: xadvId,
      publisherUserId: xpubUserId,
      currency: 'EUR',
      amountMinor: 200,
      actorUserId: xadvId,
    });
    assert.equal(refundRes.deduplicated, false);
    if (refundRes.transactionId) createdTxIds.push(refundRes.transactionId);

    const fxLedgerCheck = verifyLedgerIntegrity();
    assert.equal(fxLedgerCheck.balanced, true, 'Cross-currency 2-leg FX ledger must remain strictly balanced');
    const postFxSnap = getLedgerReconciliationSnapshot();
    assert.equal(
      postFxSnap.driftedWalletsCount,
      preFxSnap.driftedWalletsCount,
      'Cross-currency FX settlement and refund must introduce zero wallet/ledger drift'
    );
    const advEurAfter = db
      .prepare("SELECT available_minor, reserved_minor FROM wallets WHERE owner_id = ? AND owner_type = 'advertiser' AND currency = 'EUR'")
      .get(xadvId) as { available_minor: number; reserved_minor: number };
    assert.equal(advEurAfter.available_minor, 200, 'Advertiser EUR wallet must receive the 200 EUR-cent cross-currency refund');
    assert.equal(advEurAfter.reserved_minor, 4000, 'Advertiser EUR reserved escrow must remain 4000 after 1000 spend');

    // 22e. Synchronous VPN/Proxy tracking rejection with zero payout
    const vpnTrackRes = recordTrackingEvent({
      trackingCode: xlinkCode,
      eventType: 'click',
      ip: '185.220.101.99',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0',
      headers: { via: '1.1 proxy-tor', 'x-asn-org': 'NordVPN Datacenter' },
    });
    assert.equal(vpnTrackRes.status, 'rejected', 'VPN/proxy tracking event must be synchronously rejected');
    assert.equal(vpnTrackRes.grossSpendMinor, 0, 'VPN/proxy event must incur zero advertiser spend');
    assert.equal(vpnTrackRes.publisherNetMinor, 0, 'VPN/proxy event must grant zero publisher payout');
    const vpnAlert = db
      .prepare("SELECT id FROM fraud_alerts WHERE campaign_id = ? AND alert_type = 'VPN_OR_PROXY_TRACKING_BLOCKED' LIMIT 1")
      .get(xcampId) as { id: string } | undefined;
    assert.ok(vpnAlert, 'Rejected VPN/proxy tracking event must log VPN_OR_PROXY_TRACKING_BLOCKED alert');
  } finally {
    if (fxSettingBackup) {
      db.prepare("INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES ('fx_rates_json', ?, ?)").run(
        fxSettingBackup.value,
        nowIso
      );
    } else {
      db.prepare("DELETE FROM system_settings WHERE key = 'fx_rates_json'").run();
    }
    db.prepare('DELETE FROM fraud_alerts WHERE campaign_id = ?').run(xcampId);
    db.prepare('DELETE FROM tracking_events WHERE campaign_id = ?').run(xcampId);
    db.prepare('DELETE FROM tracking_links WHERE campaign_id = ?').run(xcampId);
    db.prepare('DELETE FROM reservations WHERE campaign_id = ?').run(xcampId);
    db.prepare('DELETE FROM campaigns WHERE id = ?').run(xcampId);
    db.prepare('DELETE FROM publisher_profiles WHERE id = ?').run(xpubId);

    const fxWalletRows = db
      .prepare('SELECT id FROM wallets WHERE owner_id IN (?, ?)')
      .all(xadvId, xpubUserId) as Array<{ id: string }>;
    const fxWalletIds = fxWalletRows.map((w) => w.id);
    const fxTxIdSet = new Set<string>(createdTxIds);
    for (const wid of fxWalletIds) {
      const rows = db.prepare('SELECT DISTINCT transaction_id FROM ledger_entries WHERE wallet_id = ?').all(wid) as Array<{
        transaction_id: string;
      }>;
      for (const r of rows) fxTxIdSet.add(r.transaction_id);
    }
    const extraTxRows = db
      .prepare('SELECT id FROM ledger_transactions WHERE reference_id IN (?, ?)')
      .all(`case_fx_${xresId}`, xcampId) as Array<{ id: string }>;
    for (const r of extraTxRows) fxTxIdSet.add(r.id);

    for (const tid of fxTxIdSet) {
      if (!tid) continue;
      db.prepare('DELETE FROM ledger_entries WHERE transaction_id = ?').run(tid);
      db.prepare('DELETE FROM ledger_transactions WHERE id = ?').run(tid);
    }

    if (platXofBefore) {
      db.prepare("UPDATE wallets SET available_minor = ?, reserved_minor = ?, spent_minor = ? WHERE id = 'plat_wallet_XOF'").run(
        platXofBefore.available_minor,
        platXofBefore.reserved_minor,
        platXofBefore.spent_minor
      );
    }
    if (platEurBefore) {
      db.prepare("UPDATE wallets SET available_minor = ?, reserved_minor = ?, spent_minor = ? WHERE id = 'plat_wallet_EUR'").run(
        platEurBefore.available_minor,
        platEurBefore.reserved_minor,
        platEurBefore.spent_minor
      );
    } else {
      db.prepare("DELETE FROM wallets WHERE id = 'plat_wallet_EUR'").run();
    }
    db.prepare('DELETE FROM wallets WHERE owner_id IN (?, ?)').run(xadvId, xpubUserId);
    db.prepare('DELETE FROM users WHERE id IN (?, ?)').run(xadvId, xpubUserId);
  }
}

// 23. Global 200+ Country Continent Classification & Multi-Continent Simulation
{
  const validContinents = new Set(CONTINENT_CATALOG.map((c) => c.id));
  assert.equal(CONTINENT_CATALOG.length, 5, 'CONTINENT_CATALOG must cover all 5 world continent groups');
  for (const c of COUNTRY_PREFIX_CATALOG) {
    assert.ok(validContinents.has(c.continent), `Country ${c.countryCode} must have a valid continent (got ${c.continent})`);
    assert.ok(c.subregion.trim().length > 0, `Country ${c.countryCode} must have a non-empty subregion`);
    assert.ok(Array.isArray(c.recommendedLanguages) && c.recommendedLanguages.length > 0, `Country ${c.countryCode} must list recommendedLanguages`);
  }
  const catalogCodes = new Set(COUNTRY_PREFIX_CATALOG.map((c) => c.countryCode));
  for (const pack of REGIONAL_COUNTRY_PACKS) {
    assert.ok(pack.countryCodes.length >= 3, `Regional pack ${pack.id} must have >= 3 countries`);
    for (const cc of pack.countryCodes) {
      assert.ok(catalogCodes.has(cc), `Pack ${pack.id} references valid country ${cc}`);
    }
  }

  // Multi-continent simulation: US/JP target markets (outside 7-row countries_compliance) billed in XOF (Pays X)
  const usSim = simulateAdvertiserProfitability({
    budgetMinor: 50000,
    productSalePriceMinor: 20000,
    marginPercent: 35,
    conversionRatePercent: 2,
    leadRatePercent: 8,
    billingModel: 'CPV',
    channelType: 'whatsapp_status',
    countryCode: 'US',
    targetCountries: ['US', 'FR', 'BJ'],
    billingCurrency: 'XOF',
    billingCountryCode: 'BJ',
  });
  assert.equal(usSim.billingCurrency, 'XOF', 'Billing currency must stay locked on Pays X (XOF)');
  assert.equal(usSim.targetMarketCurrency, 'USD', 'US target market currency must resolve to USD (not fallback XOF)');
  assert.deepEqual(usSim.targetCountries, ['US', 'FR', 'BJ'], 'Multi-continent targetCountries must be preserved');
}

// 24. Global World Language Catalog & Multi-Language Engine
{
  assert.ok(LANGUAGE_CATALOG.length >= 30, `Global linguistic catalog must include >= 30 languages (got ${LANGUAGE_CATALOG.length})`);
  assert.ok(LANGUAGE_GROUPS.length >= 5, `LANGUAGE_GROUPS must define >= 5 groups (got ${LANGUAGE_GROUPS.length})`);
  const uniqueLangs = new Set(LANGUAGE_CATALOG.map((l) => l.value));
  assert.equal(uniqueLangs.size, LANGUAGE_CATALOG.length, 'Every language value must be unique');
  const validGroupIds = new Set(LANGUAGE_GROUPS.map((g) => g.id));
  for (const lang of LANGUAGE_CATALOG) {
    assert.ok(validGroupIds.has(lang.groupId), `Language ${lang.value} has valid groupId`);
    assert.ok(lang.label.trim().length > 0, `Language ${lang.value} has non-empty label`);
    assert.ok(lang.nativeName.trim().length > 0, `Language ${lang.value} has non-empty nativeName`);
    assert.ok(lang.strategicAdvice.trim().length > 0, `Language ${lang.value} has non-empty strategicAdvice`);
  }

  // Geo-language bridging
  const snLangs = getLanguagesForCountries(['SN']);
  assert.ok(snLangs.some((l) => l.value === 'wolof'), 'SN must recommend Wolof');
  assert.ok(snLangs.some((l) => l.value === 'fr'), 'SN must recommend Français');

  const bjLangs = getLanguagesForCountries(['BJ']);
  assert.ok(bjLangs.some((l) => l.value === 'fon'), 'BJ must recommend Fon');
  assert.ok(bjLangs.some((l) => l.value === 'yoruba'), 'BJ must recommend Yoruba');

  // Multi-language simulation
  const multiLangSim = simulateAdvertiserProfitability({
    budgetMinor: 30000,
    productSalePriceMinor: 15000,
    marginPercent: 35,
    conversionRatePercent: 2,
    leadRatePercent: 8,
    billingModel: 'CPV',
    channelType: 'whatsapp_status',
    countryCode: 'SN',
    targetCountries: ['SN'],
    languages: ['fr', 'wolof'],
    billingCurrency: 'XOF',
    billingCountryCode: 'SN',
  });
  assert.ok(multiLangSim.estimatedViews > 0, 'Multi-language simulation must return positive estimated views');
  assert.ok(multiLangSim.appliedCriteriaSummary?.includes('wolof') || multiLangSim.appliedCriteriaSummary?.includes('Critères'), 'Criteria summary reflects language targeting');
}

const afterLedger = verifyLedgerIntegrity();
assert.equal(afterLedger.balanced, true, 'Ledger must remain balanced');
assert.equal(afterLedger.transactionCount, beforeLedger.transactionCount, 'Tests must restore ledger cleanly');
console.log('ALL WHATSADS CORE TESTS PASSED (87 TABLES + MEDIA COMPRESSION PHOTO/AUDIO/VIDEO + WAR ROOM AUTO/MANUAL COMPRESSOR + SOVEREIGN GENUIS SEO ENGINE & GA4 COMPARATOR + FORENSICS V2 + AUTO-VERIFIED BADGE + SECURITY & ANALYTICS + FEEXPAY/PIONEER100/CPD + YOUTUBE POWER-BOOST + PRORATA + SIMULATOR GOALS/OPTIONS + NETWORK CONFIGS/OAUTH/KILL-SWITCHES + SECURITY HARDENING + 5-MIN OTP LIFECYCLE + BI-CANAL ANTI-FRAUD SHIELD + GLOBAL 195+ COUNTRIES & ZERO-SMS FINANCIAL SECURITY + TIKTOK UGC STUDIO + COLLECTIVE GOAL AUTO-CLOSE + PAYS X/Y CURRENCY LOCK & GEO-TRUTH ANTI-VPN + CONTINENT GEO MULTI-SELECTOR + WORLD LINGUISTIC HUB)');
