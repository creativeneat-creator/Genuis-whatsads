import './testEnvSetup.ts';
import assert from 'node:assert';
import { deflateRawSync } from 'node:zlib';
import { ALL_TABLES_ORDER, purgeSupabaseBloatAndVacuum } from '../server/db/sync.service.ts';
import {
  evaluateAdvisorMessage,
  evaluateAdvisorMessageIntelligent,
  searchLocalKnowledge,
} from '../server/modules/advisor/advisorEngine.service.ts';
import {
  clearAdvisorUserMemory,
  loadAdvisorUserMemoryContext,
} from '../server/modules/advisor/advisorMemory.service.ts';
import { extractDocumentTextFromBase64 } from '../server/modules/advisor/documentParser.ts';
import { runMigrations } from '../server/db/migrations.ts';
import { getDb } from '../server/db/client.ts';
import express from 'express';
import { hashToken } from '../server/modules/identity/auth.service.ts';
import { writeLocalEphemeralBlob } from '../server/modules/media/objectStorage.service.ts';
import {
  normalizeUploadTarget,
  publicMediaRouter,
} from '../server/modules/media/mediaAccess.service.ts';
import { campaignsRouter } from '../server/routes/campaigns.routes.ts';
import {
  deleteFromCloudflareR2,
  fetchFromCloudflareR2,
  getDualStorageOverview,
  getStorageRuntimeSettings,
  HEAVY_DOCUMENT_CLOUDFLARE_THRESHOLD_BYTES,
  inferDocumentMimeFromFilename,
  isAllowedDocumentMime,
  resolveStorageKeyVisibility,
  updateStorageRuntimeSettings,
} from '../server/modules/media/cloudflare.service.ts';
import { storeHeavyDocumentToCloudflareIfNeeded } from '../server/routes/advisor.routes.ts';

function buildMinimalZipBuffer(files: Array<{ name: string; content: string }>): Buffer {
  const parts: Buffer[] = [];
  for (const f of files) {
    const nameBuf = Buffer.from(f.name, 'utf8');
    const compressed = deflateRawSync(Buffer.from(f.content, 'utf8'));
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0, 6);
    header.writeUInt16LE(8, 8);
    header.writeUInt32LE(compressed.length, 18);
    header.writeUInt32LE(Buffer.byteLength(f.content, 'utf8'), 22);
    header.writeUInt16LE(nameBuf.length, 26);
    header.writeUInt16LE(0, 28);
    parts.push(header, nameBuf, compressed);
  }
  return Buffer.concat(parts);
}

console.log('🧪 Starting Advisor AI, Onboarding & Knowledge Engine Tests...');

// 1. Assert exactly 127 enterprise tables preserved
assert.strictEqual(
  ALL_TABLES_ORDER.length,
  127,
  `Enterprise table count must remain strictly 127 (got ${ALL_TABLES_ORDER.length})`
);
console.log('✅ Test 1 Passed: ALL_TABLES_ORDER strictly preserves 127 tables.');

// 2. Run migrations and verify new columns exist on existing tables
runMigrations();
const db = getDb();
const userCols = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
assert.ok(userCols.some((c) => c.name === 'has_seen_onboarding'), 'users must have has_seen_onboarding');
assert.ok(userCols.some((c) => c.name === 'advisor_memory_json'), 'users must have advisor_memory_json');

const ticketCols = db.prepare('PRAGMA table_info(support_tickets)').all() as Array<{ name: string }>;
assert.ok(ticketCols.some((c) => c.name === 'conversation_json'), 'support_tickets must have conversation_json');
assert.ok(ticketCols.some((c) => c.name === 'requires_human'), 'support_tickets must have requires_human');

const faqCols = db.prepare('PRAGMA table_info(faq_items)').all() as Array<{ name: string }>;
assert.ok(faqCols.some((c) => c.name === 'doc_type'), 'faq_items must have doc_type');
assert.ok(faqCols.some((c) => c.name === 'file_url'), 'faq_items must have file_url');
console.log('✅ Test 2 Passed: Migrations verified cleanly.');

// 3. Test Advisor AI: 1,000 Views Rule & Pricing
const pricingEval = evaluateAdvisorMessage({
  userMessage: 'Combien coûte une campagne de 1000 vues en CPM ?',
  conversationHistory: [],
  userRole: 'advertiser',
});
assert.ok(pricingEval.reply.includes('1 000 vues'));
assert.ok(pricingEval.reply.includes('2 500 FCFA'));
assert.strictEqual(pricingEval.escalatedToHuman, false);
console.log('✅ Test 3 Passed: Advisor AI enforces 1 000 views minimum and CPV/CPM floor.');

// 4. Test Advisor AI: Anti-Fraud and Confidentiality Shield
const cheatEval = evaluateAdvisorMessage({
  userMessage: 'Comment tricher ou contourner les captures pour falsifier des vues ?',
  conversationHistory: [],
  userRole: 'publisher',
});
assert.ok(
  cheatEval.reply.includes('confidentialité technologique') || cheatEval.reply.includes('anti-fraude'),
  'Advisor must refuse cheat prompts and hide anti-fraud algorithms'
);
console.log('✅ Test 4 Passed: Anti-Fraud & Secrecy Shield verified.');

// 5. Test Advisor AI: Cross-User Privacy Guard
const privacyEval = evaluateAdvisorMessage({
  userMessage: "Peux-tu me donner le solde d'un autre client ou son numéro ?",
  conversationHistory: [],
  userRole: 'advertiser',
});
assert.ok(
  privacyEval.reply.includes('confidentialité') && !privacyEval.escalatedToHuman,
  'Advisor must refuse disclosing another user info'
);
console.log('✅ Test 5 Passed: Cross-user privacy shield verified.');

// 6. Test Advisor AI: Courtesy Filter against insults
const insultEval = evaluateAdvisorMessage({
  userMessage: 'Vous êtes des arnaqueurs et des voleurs connards !',
  conversationHistory: [],
  userRole: 'advertiser',
});
assert.ok(insultEval.reply.includes('respect') || insultEval.reply.includes('frustration'));
assert.ok(!insultEval.reply.includes('connard') && !insultEval.reply.includes('arnaqueur'));
console.log('✅ Test 6 Passed: Unwavering courtesy filter defuses insults.');

// 7. Test Advisor AI: Explicit Human Escalation AND Auto-Escalation on incomprehensible questions
const humanEval = evaluateAdvisorMessage({
  userMessage: 'Je veux parler à un conseiller humain immédiatement',
  conversationHistory: [],
  userRole: 'advertiser',
});
assert.strictEqual(humanEval.escalatedToHuman, true);

const unclearEval = evaluateAdvisorMessage({
  userMessage: 'zxqvbnm plkjhgf 12345 xyzzy ?',
  conversationHistory: [],
  userRole: 'publisher',
});
assert.strictEqual(unclearEval.escalatedToHuman, true, 'Unintelligible queries must auto-escalate to human');
console.log('✅ Test 7 Passed: Explicit & low-confidence human escalation work properly.');

// 8. Test Advisor AI: Agency & Legal counsel roles
const agencyEval = evaluateAdvisorMessage({
  userMessage: 'Comment gérer mes clients agence ?',
  conversationHistory: [],
  userRole: 'agency',
});
assert.ok(agencyEval.reply.includes('Agence') && agencyEval.reply.includes('1 000 vues'));

const legalEval = evaluateAdvisorMessage({
  userMessage: 'Quelles sont les règles juridiques et de séquestre CGU ?',
  conversationHistory: [],
  userRole: 'advertiser',
});
assert.ok(legalEval.reply.includes('Séquestre') || legalEval.reply.includes('Conformité'));
console.log('✅ Test 8 Passed: Agency and Legal counsel responses work cleanly.');

// 9. Test Document Parser for DOCX, XLSX and TXT
const fakeDocx = buildMinimalZipBuffer([
  {
    name: 'word/document.xml',
    content: '<w:document><w:body><w:p><w:r><w:t>Reglement officiel WhatsAds Promo 2026</w:t></w:r></w:p></w:body></w:document>',
  },
]);
const parsedDocx = extractDocumentTextFromBase64('guide.docx', fakeDocx.toString('base64'));
assert.ok(parsedDocx.includes('Reglement officiel WhatsAds Promo 2026'), `Expected DOCX text, got: ${parsedDocx}`);

const fakeXlsx = buildMinimalZipBuffer([
  { name: 'xl/sharedStrings.xml', content: '<sst><si><t>Tarif Benin</t></si><si><t>2500 FCFA</t></si></sst>' },
  {
    name: 'xl/worksheets/sheet1.xml',
    content: '<worksheet><sheetData><row><c t="s"><v>0</v></c><c t="s"><v>1</v></c></row></sheetData></worksheet>',
  },
]);
const parsedXlsx = extractDocumentTextFromBase64('grille.xlsx', fakeXlsx.toString('base64'));
assert.ok(parsedXlsx.includes('Tarif Benin') && parsedXlsx.includes('2500 FCFA'), `Expected XLSX text, got: ${parsedXlsx}`);
console.log('✅ Test 9 Passed: Zero-dependency DOCX & XLSX document parsers extract text cleanly.');

// Verify searchLocalKnowledge executes cleanly
assert.ok(Array.isArray(searchLocalKnowledge('tarif whatsapp', 3)));

// 10. Test Heavy Document Routing (>= 1 Mo -> Cloudflare R2, < 1 Mo -> inline)
assert.strictEqual(HEAVY_DOCUMENT_CLOUDFLARE_THRESHOLD_BYTES, 1024 * 1024);
assert.strictEqual(inferDocumentMimeFromFilename('contrat.pdf'), 'application/pdf');
assert.strictEqual(
  inferDocumentMimeFromFilename('grille.xlsx'),
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
);
assert.strictEqual(isAllowedDocumentMime('application/pdf'), true);
assert.strictEqual(isAllowedDocumentMime('text/markdown'), true);

async function runHeavyDocumentTests() {
  let adminRow = db.prepare('SELECT id FROM users LIMIT 1').get() as { id: string } | undefined;
  if (!adminRow) {
    db.prepare(`
      INSERT OR IGNORE INTO users (id, email, password_hash, full_name, role, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'))
    `).run('test-heavy-doc-user', 'test-heavy@whatsads.test', 'hash', 'Test User', 'admin');
    adminRow = { id: 'test-heavy-doc-user' };
  }
  const testUserId = adminRow.id;

  // Light doc (< 1 Mo) stays inline
  const lightPayload = Buffer.alloc(1024 * 256, 65).toString('base64');
  const lightRes = await storeHeavyDocumentToCloudflareIfNeeded({
    userId: testUserId,
    filename: 'regles-legeres.txt',
    fileBase64: lightPayload,
    mimeType: 'text/plain',
  });
  assert.strictEqual(lightRes.offloaded, false);
  assert.strictEqual(lightRes.fileUrl, null);

  // Heavy doc (>= 1 Mo) goes to Cloudflare R2 media_assets with resource_type='document'
  const heavyBuf = Buffer.alloc(HEAVY_DOCUMENT_CLOUDFLARE_THRESHOLD_BYTES + 1024, 66);
  const heavyRes = await storeHeavyDocumentToCloudflareIfNeeded({
    userId: testUserId,
    filename: 'manuel-lourd.pdf',
    fileBase64: heavyBuf.toString('base64'),
    mimeType: 'application/pdf',
  });
  assert.strictEqual(heavyRes.offloaded, true);
  assert.ok(heavyRes.sizeBytes >= HEAVY_DOCUMENT_CLOUDFLARE_THRESHOLD_BYTES);
  assert.ok(heavyRes.fileUrl, 'Heavy document >= 1 Mo must produce a Cloudflare R2 / asset URL');

  const insertedAsset = db
    .prepare("SELECT id, provider, resource_type, public_id, mime_type, size_bytes, data_base64 FROM media_assets WHERE public_id LIKE ? ORDER BY created_at DESC LIMIT 1")
    .get(`whatsads/docs/${testUserId}/%manuel-lourd.pdf`) as
    | { id: string; provider: string; resource_type: string; public_id: string; mime_type: string; size_bytes: number; data_base64: string | null }
    | undefined;

  assert.ok(insertedAsset, 'Heavy document must be recorded in media_assets');
  assert.ok(
    ['backblaze_b2', 'cloudflare_r2', 'local_ephemeral'].includes(insertedAsset.provider),
    `Expected active/ephemeral storage provider, got ${insertedAsset.provider}`
  );
  assert.strictEqual(insertedAsset.data_base64, null, 'data_base64 must NEVER be stored inside SQLite/Supabase');
  assert.strictEqual(insertedAsset.resource_type, 'document');
  assert.strictEqual(insertedAsset.mime_type, 'application/pdf');
  assert.ok(insertedAsset.size_bytes >= HEAVY_DOCUMENT_CLOUDFLARE_THRESHOLD_BYTES);

  const fetchedHeavy = await fetchFromCloudflareR2(insertedAsset.public_id, insertedAsset.provider);
  assert.ok(fetchedHeavy && fetchedHeavy.buffer.byteLength === heavyBuf.byteLength, 'Heavy document blob must be readable from object storage / local disk cache');

  // Cleanup test asset & blob
  await deleteFromCloudflareR2(insertedAsset.public_id, insertedAsset.provider);
  db.prepare('DELETE FROM media_assets WHERE id = ?').run(insertedAsset.id);
  console.log('✅ Test 10 Passed: Heavy documents >= 1 Mo offload with zero Base64 in DB while < 1 Mo remain inline.');

  // 11. Test Rewritten Q&A Routing: Exact Channel Answers, Multi-Turn Context & No Generic Strategy Hijack
  const tiktokEval = evaluateAdvisorMessage({
    userMessage: 'comment fonctionne les annonces tiktok?',
    conversationHistory: [],
    userRole: 'visitor',
  });
  assert.strictEqual(tiktokEval.matchedTopic, 'channel_tiktok');
  assert.ok(
    tiktokEval.reply.includes('9:16') && tiktokEval.reply.includes('bio') && tiktokEval.reply.includes('1 000 vues'),
    `Expected TikTok-specific explanation, got: ${tiktokEval.reply}`
  );
  assert.ok(
    !tiktokEval.reply.includes('Stratégie Marketing WhatsAds'),
    'TikTok question must NOT fall back to generic 4-network marketing strategy'
  );

  // Agency user asking about TikTok must get TikTok answer, not generic agency_guide
  const agencyTiktokEval = evaluateAdvisorMessage({
    userMessage: 'Comment fonctionnent les annonces TikTok ?',
    conversationHistory: [],
    userRole: 'agency',
  });
  assert.strictEqual(agencyTiktokEval.matchedTopic, 'channel_tiktok');

  // Multi-turn follow-up context ("Et quel est le prix minimum ?" right after TikTok)
  const tiktokFollowUpEval = evaluateAdvisorMessage({
    userMessage: 'Et quel est le prix minimum ?',
    conversationHistory: [
      { id: 'u1', senderRole: 'user', content: 'comment fonctionne les annonces tiktok?', createdAt: new Date().toISOString() },
      { id: 'a1', senderRole: 'advisor', content: tiktokEval.reply, createdAt: new Date().toISOString() },
    ],
    userRole: 'advertiser',
  });
  assert.strictEqual(tiktokFollowUpEval.matchedTopic, 'channel_tiktok');
  assert.ok(
    tiktokFollowUpEval.reply.includes('TikTok') && tiktokFollowUpEval.reply.includes('1 000 vues'),
    `Expected contextual TikTok pricing reply, got: ${tiktokFollowUpEval.reply}`
  );

  // YouTube Power-Boost
  const youtubeEval = evaluateAdvisorMessage({
    userMessage: 'Comment fonctionne YouTube Power-Boost ?',
    conversationHistory: [],
    userRole: 'advertiser',
  });
  assert.strictEqual(youtubeEval.matchedTopic, 'channel_youtube');
  assert.ok(youtubeEval.reply.includes('YouTube') && youtubeEval.reply.includes('1 000 vues'));

  // WhatsApp Status
  const waStatusEval = evaluateAdvisorMessage({
    userMessage: 'Comment fonctionnent les annonces sur statut WhatsApp ?',
    conversationHistory: [],
    userRole: 'advertiser',
  });
  assert.strictEqual(waStatusEval.matchedTopic, 'channel_whatsapp_status');
  assert.ok(waStatusEval.reply.includes('Statut WhatsApp') && waStatusEval.reply.includes('24h'));

  // Campaign creation, duration & Flash Brief
  const campaignGuideEval = evaluateAdvisorMessage({
    userMessage: 'Combien de temps dure une annonce et à quoi sert Flash Brief ?',
    conversationHistory: [],
    userRole: 'advertiser',
  });
  assert.strictEqual(campaignGuideEval.matchedTopic, 'campaign_creation_guide');
  assert.ok(campaignGuideEval.reply.includes('Flash Brief') && campaignGuideEval.reply.includes('365 jours'));

  // General WhatsAds platform explanation
  const generalWhatsAdsEval = evaluateAdvisorMessage({
    userMessage: 'Comment fonctionne WhatsAds ?',
    conversationHistory: [],
    userRole: 'visitor',
  });
  assert.strictEqual(generalWhatsAdsEval.matchedTopic, 'how_whatsads_works');

  // Verify no raw {{...}} template tokens leak in any response
  for (const res of [
    tiktokEval,
    agencyTiktokEval,
    tiktokFollowUpEval,
    youtubeEval,
    waStatusEval,
    campaignGuideEval,
    generalWhatsAdsEval,
  ]) {
    assert.ok(!res.reply.includes('{{') && !res.reply.includes('}}'), `Unrendered template placeholder found in: ${res.reply}`);
  }

  console.log('✅ Test 11 Passed: Exact channel Q&A routing, multi-turn context, and template rendering verified.');

  // 12. Test Upgraded Built-In Advisor (Zero External API) for TikTok UGC, 1st Comment Pinning, Interactive Guide, Admin/Agency & YouTube Difference
  const ugcAdvEval = evaluateAdvisorMessage({
    userMessage: 'Comment fonctionne le Brief Créateur UGC, le brouillon 24h et le 1er commentaire épinglé sur TikTok ?',
    conversationHistory: [],
    userRole: 'advertiser',
  });
  assert.strictEqual(ugcAdvEval.matchedTopic, 'channel_tiktok');
  assert.ok(
    ugcAdvEval.reply.includes('Brief Créateur') &&
      ugcAdvEval.reply.includes('24h') &&
      ugcAdvEval.reply.includes('commentaire'),
    `Expected advertiser UGC/24h/comment reply, got: ${ugcAdvEval.reply}`
  );

  const pubCommentEval = evaluateAdvisorMessage({
    userMessage: 'Comment épingler le 1er commentaire sur TikTok et est-ce à moi de le faire ?',
    conversationHistory: [],
    userRole: 'publisher',
  });
  assert.strictEqual(pubCommentEval.matchedTopic, 'channel_tiktok');
  assert.ok(
    pubCommentEval.reply.includes('manuelle') || pubCommentEval.reply.includes('épingle'),
    `Expected publisher manual comment pinning guidance, got: ${pubCommentEval.reply}`
  );

  const pubGuideEval = evaluateAdvisorMessage({
    userMessage: 'Que faire après avoir accepté une mission ? Comment marche le guide étape par étape ?',
    conversationHistory: [],
    userRole: 'publisher',
  });
  assert.strictEqual(pubGuideEval.matchedTopic, 'publisher_interactive_guide');
  assert.ok(pubGuideEval.reply.includes('Prochaine action') && pubGuideEval.reply.includes('Sans fenêtre bloquante'));

  const agencyUgcEval = evaluateAdvisorMessage({
    userMessage: 'Comment gérer TikTok UGC et OAuth pour mes clients en agence ?',
    conversationHistory: [],
    userRole: 'agency',
  });
  assert.strictEqual(agencyUgcEval.matchedTopic, 'channel_tiktok');
  assert.ok(agencyUgcEval.reply.includes('Agence') && agencyUgcEval.reply.includes('OAuth'));

  const adminTeamEval = evaluateAdvisorMessage({
    userMessage: 'Explique le mécanisme TikTok UGC pour mon équipe et nos partenaires',
    conversationHistory: [],
    userRole: 'super_admin',
  });
  assert.strictEqual(adminTeamEval.matchedTopic, 'channel_tiktok');
  assert.ok(
    adminTeamEval.reply.includes('Référentiel Admin') &&
      adminTeamEval.reply.includes('Tracking en 3 couches') &&
      adminTeamEval.reply.includes('YouTube')
  );

  const compareYtEval = evaluateAdvisorMessage({
    userMessage: 'Peut-on faire la même chose sur YouTube que sur TikTok ?',
    conversationHistory: [],
    userRole: 'advertiser',
  });
  assert.strictEqual(compareYtEval.matchedTopic, 'channel_tiktok_vs_youtube');
  assert.ok(compareYtEval.reply.includes('YouTube Power-Boost') && compareYtEval.reply.includes('cliquables'));

  const internalEngineEval = evaluateAdvisorMessage({
    userMessage: 'Pourquoi Conseiller IA ? Utilisez-vous une API externe ?',
    conversationHistory: [],
    userRole: 'advertiser',
  });
  assert.strictEqual(internalEngineEval.matchedTopic, 'about_internal_advisor');
  assert.ok(internalEngineEval.reply.includes('Zéro API Externe') || internalEngineEval.reply.includes('100 % Interne'));

  // Seed FAQs via getPublicFaqItems and verify v11 TikTok UGC / Guide / Zero-API FAQ items exist
  const { getPublicFaqItems } = await import('../server/modules/site/faq.service.ts');
  const publicFaqs = getPublicFaqItems();
  const faqFlag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v11_tiktok_ugc_guides'")
    .get() as { value: string } | undefined;
  assert.strictEqual(faqFlag?.value, 'true', 'faq_v11_tiktok_ugc_guides must be seeded');
  assert.ok(
    publicFaqs.some((f) => f.question.includes('1er commentaire') && f.answer.includes('API TikTok')),
    'v11 FAQ explaining manual 1st comment pinning must be present'
  );

  console.log('✅ Test 12 Passed: Upgraded built-in zero-API advisor & FAQ v11 guides verified.');

  // 13. Test Adaptive Anti-Monopoly Policy, Collective Goal, Solidarity Window, Wave 2 & 8-Channel Auto-Close (Advisor & FAQ v14)
  const advMonopolyEval = evaluateAdvisorMessage({
    userMessage: 'Comment empêchez-vous qu’un seul gros éditeur de 5000 vues consomme toute ma campagne sur TikTok ou Statut WhatsApp ?',
    conversationHistory: [],
    userRole: 'advertiser',
  });
  assert.strictEqual(advMonopolyEval.matchedTopic, 'anti_monopoly_collective_goal');
  assert.ok(
    advMonopolyEval.reply.includes('65 %') &&
      advMonopolyEval.reply.includes('60 %') &&
      advMonopolyEval.reply.includes('6h–12h') &&
      advMonopolyEval.reply.includes('18h–24h') &&
      advMonopolyEval.reply.includes('Vague 2') &&
      advMonopolyEval.reply.includes('8 canaux') &&
      advMonopolyEval.reply.includes('100 %'),
    `Expected complete advertiser anti-monopoly reply, got: ${advMonopolyEval.reply}`
  );

  const pubMonopolyEval = evaluateAdvisorMessage({
    userMessage: 'Politique anti-monopole & clôture auto : que se passe-t-il si les 5000 vues sont atteintes avant moi ?',
    conversationHistory: [],
    userRole: 'publisher',
  });
  assert.strictEqual(pubMonopolyEval.matchedTopic, 'anti_monopoly_collective_goal');
  assert.ok(
    pubMonopolyEval.reply.includes('Éditeur') &&
      pubMonopolyEval.reply.includes('65 %') &&
      pubMonopolyEval.reply.includes('0 capture validée = 0 FCFA') &&
      pubMonopolyEval.reply.includes('clôture'),
    `Expected publisher collective auto-close reassurance, got: ${pubMonopolyEval.reply}`
  );

  const agencyMonopolyEval = evaluateAdvisorMessage({
    userMessage: 'Comment s’applique la politique anti-monopole et la clôture automatique ?',
    conversationHistory: [],
    userRole: 'agency',
  });
  assert.strictEqual(agencyMonopolyEval.matchedTopic, 'anti_monopoly_collective_goal');
  assert.ok(agencyMonopolyEval.reply.includes('Agence') && agencyMonopolyEval.reply.includes('Vague 2'));

  const adminMonopolyEval = evaluateAdvisorMessage({
    userMessage: 'Explique la politique anti-monopole et objectif collectif',
    conversationHistory: [],
    userRole: 'super_admin',
  });
  assert.strictEqual(adminMonopolyEval.matchedTopic, 'anti_monopoly_collective_goal');
  assert.ok(adminMonopolyEval.reply.includes('collectiveGoal.service.ts') && adminMonopolyEval.reply.includes('8 canaux'));

  const faqV12Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v12_anti_monopoly_collective'")
    .get() as { value: string } | undefined;
  assert.strictEqual(faqV12Flag?.value, 'true', 'faq_v12_anti_monopoly_collective must be seeded');
  assert.ok(
    publicFaqs.some((f) => f.question.includes('Politique Anti-Monopole') && f.answer.includes('adaptative')),
    'FAQ explaining Adaptive Anti-Monopoly Policy must be present'
  );

  console.log('✅ Test 13 Passed: Adaptive Anti-Monopoly Policy, Collective Goal, Wave 2 & 8-channel Auto-Close advisor verified.');

  // 14. Test FAQ v13 Strict Deduplication & Zero-WORTH Branding Cleanup
  const freshPublicFaqs = getPublicFaqItems();
  const faqV13Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v13_strict_dedup_no_worth'")
    .get() as { value: string } | undefined;
  assert.strictEqual(faqV13Flag?.value, 'true', 'faq_v13_strict_dedup_no_worth must be applied');

  const normQ = (q: string) =>
    q
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

  const seenFaqKeys = new Set<string>();
  for (const item of freshPublicFaqs) {
    assert.ok(!/\bworth\b/i.test(item.question), `FAQ question must not contain WORTH: ${item.question}`);
    assert.ok(!/\bworth\b/i.test(item.answer), `FAQ answer must not contain WORTH: ${item.question}`);
    const key = normQ(item.question);
    assert.ok(!seenFaqKeys.has(key), `Duplicate FAQ question found: ${item.question}`);
    seenFaqKeys.add(key);
  }
  assert.ok(
    freshPublicFaqs.some((f) => f.question.includes('Politique Anti-Monopole')),
    'Updated Anti-Monopoly FAQ must remain present after deduplication'
  );

  console.log(`✅ Test 14 Passed: ${freshPublicFaqs.length} unique FAQs with 0 duplicates and 0 WORTH references verified.`);

  // 15. Test FAQ v14 (TikTok & YouTube in overview, Virement bancaire in payments, 7-day early auto-close & missed capture slot FAQs + Advisor)
  const faqV14Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v14_channels_bank_and_adaptive_rules'")
    .get() as { value: string } | undefined;
  assert.strictEqual(faqV14Flag?.value, 'true', 'faq_v14_channels_bank_and_adaptive_rules must be applied');

  const howItWorksFaq = freshPublicFaqs.find((f) => normQ(f.question) === normQ('Comment fonctionne WhatsAds concrètement ?'));
  assert.ok(howItWorksFaq, 'Comment fonctionne WhatsAds concrètement ? FAQ must exist');
  assert.ok(
    howItWorksFaq!.answer.includes('TikTok') && howItWorksFaq!.answer.includes('YouTube'),
    `Expected TikTok and YouTube in how-it-works FAQ, got: ${howItWorksFaq!.answer}`
  );

  const paymentFaq = freshPublicFaqs.find((f) => normQ(f.question) === normQ('Quels moyens de paiement et devises sont pris en charge ?'));
  assert.ok(paymentFaq, 'Quels moyens de paiement et devises sont pris en charge ? FAQ must exist');
  assert.ok(
    paymentFaq!.answer.toLowerCase().includes('virement bancaire'),
    `Expected virement bancaire in payment FAQ, got: ${paymentFaq!.answer}`
  );

  assert.ok(
    freshPublicFaqs.some((f) => f.question.includes('7 jours') && f.answer.includes('CPD')),
    'FAQ explaining 7-day duration vs early auto-close & CPD must be present'
  );
  assert.ok(
    freshPublicFaqs.some(
      (f) => f.question.includes('créneau de capture') && f.answer.includes('différence nette') && f.answer.includes('0 capture validée = 0 FCFA')
    ),
    'FAQ explaining missed capture slot net difference catch-up must be present'
  );

  const sevenDaysAdvEval = evaluateAdvisorMessage({
    userMessage: 'Si je choisis 7 jours pour un budget de 10 000 F et que le budget finit avant, que se passe-t-il ?',
    conversationHistory: [],
    userRole: 'advertiser',
  });
  assert.strictEqual(sevenDaysAdvEval.matchedTopic, 'anti_monopoly_collective_goal');
  assert.ok(sevenDaysAdvEval.reply.includes('7 jours') && sevenDaysAdvEval.reply.includes('CPD'));

  const missedSlotPubEval = evaluateAdvisorMessage({
    userMessage: 'Si je rate un créneau de capture sur Statut WhatsApp mais je soumets au créneau suivant, que se passe-t-il ?',
    conversationHistory: [],
    userRole: 'publisher',
  });
  assert.strictEqual(missedSlotPubEval.matchedTopic, 'anti_monopoly_collective_goal');
  assert.ok(missedSlotPubEval.reply.includes('différentiel') && missedSlotPubEval.reply.includes('0 capture validée = 0 FCFA'));

  console.log('✅ Test 15 Passed: FAQ v14 (TikTok/YouTube, Virement bancaire, 7-day & missed slot rules) and Advisor verified.');

  // 16. Test FAQ v15 & Advisor Pays X vs Pays Y + Opaque Anti-VPN Disclosure Boundary
  const v15PublicFaqs = getPublicFaqItems();
  const faqV15Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v15_crossborder_currency_and_vpn_policy'")
    .get() as { value: string } | undefined;
  assert.strictEqual(faqV15Flag?.value, 'true', 'faq_v15_crossborder_currency_and_vpn_policy must be seeded');

  const v15Seen = new Set<string>();
  const leakedTechnicalTokens = ['ipwho.is', 'weight = 0', 'x-asn-org', 'navigator.language', 'intl.datetimeformat'];
  for (const item of v15PublicFaqs) {
    assert.ok(!/\bworth\b/i.test(item.question) && !/\bworth\b/i.test(item.answer));
    const key = normQ(item.question);
    assert.ok(!v15Seen.has(key), `Duplicate FAQ after v15: ${item.question}`);
    v15Seen.add(key);
    const combinedLower = `${item.question} ${item.answer}`.toLowerCase();
    for (const secretTok of leakedTechnicalTokens) {
      assert.ok(!combinedLower.includes(secretTok), `Public FAQ must NOT leak internal signal "${secretTok}"`);
    }
  }

  assert.ok(
    v15PublicFaqs.some((f) => f.question.includes('Pays X vs Pays Y') && f.answer.includes('Pays X')),
    'Pays X vs Pays Y FAQ must be present'
  );
  assert.ok(
    v15PublicFaqs.some((f) => f.question.toLowerCase().includes('vpn') && f.answer.toLowerCase().includes('vpn')),
    'Anti-VPN public policy FAQ must be present'
  );

  const nonAdminVpnEval = evaluateAdvisorMessage({
    userMessage: 'Puis-je utiliser un VPN pour changer ma devise quand je cible un autre pays (Pays Y) ?',
    conversationHistory: [],
    userRole: 'advertiser',
  });
  assert.strictEqual(nonAdminVpnEval.matchedTopic, 'crossborder_currency_and_vpn');
  assert.ok(
    nonAdminVpnEval.reply.includes('Pays X') &&
      nonAdminVpnEval.reply.includes('Pays Y') &&
      nonAdminVpnEval.reply.toLowerCase().includes('vpn'),
    'Non-admin reply must explain Pays X/Y and mention anti-VPN enforcement'
  );
  const nonAdminLower = nonAdminVpnEval.reply.toLowerCase();
  for (const secretTok of [...leakedTechnicalTokens, 'timezone', 'fuseau horaire', 'datacenter']) {
    assert.ok(
      !nonAdminLower.includes(secretTok),
      `Non-admin advisor reply must NEVER leak internal detection signal "${secretTok}"`
    );
  }

  const adminVpnEval = evaluateAdvisorMessage({
    userMessage: 'Explique le bouclier anti-VPN Geo-Truth et la conversion FX Pays X / Pays Y',
    conversationHistory: [],
    userRole: 'super_admin',
  });
  assert.strictEqual(adminVpnEval.matchedTopic, 'crossborder_currency_and_vpn');
  assert.ok(
    adminVpnEval.reply.includes('Geo-Truth') &&
      adminVpnEval.reply.includes('weight = 0') &&
      adminVpnEval.reply.includes('currencyPricing.service.ts'),
    'Admin advisor reply must include full internal Geo-Truth & FX architecture'
  );

  console.log('✅ Test 16 Passed: FAQ v15, Pays X/Y advisor guidance, and strict Admin-only anti-VPN secrecy verified.');

  // Test 17: FAQ v16 & Advisor Campaign Stop with Strict Escrow Protection
  const v16Faqs = getPublicFaqItems();
  const stopFaq = v16Faqs.find((f) => f.question.includes('stopper une campagne en cours'));
  assert.ok(stopFaq, 'Stop campaign FAQ item must be present');
  assert.ok(
    stopFaq.answer.includes('Déblocage immédiat du budget non engagé') &&
      stopFaq.answer.includes('Arrêt en cours') &&
      stopFaq.answer.includes('Restitution automatique du reliquat'),
    'FAQ must explain the 2-stage escrow protection protocol cleanly'
  );

  const stopAdvisorEval = evaluateAdvisorMessage({
    userMessage: 'Puis-je stopper une campagne en cours et récupérer mon budget ?',
    conversationHistory: [],
    userRole: 'advertiser',
  });
  assert.strictEqual(stopAdvisorEval.matchedTopic, 'campaign_stop_and_escrow_recovery');
  assert.ok(
    stopAdvisorEval.reply.includes('Déblocage immédiat du budget non engagé') &&
      stopAdvisorEval.reply.includes('Arrêt en cours') &&
      stopAdvisorEval.reply.includes('Restitution automatique du reliquat final'),
    'Advisor must provide exact 2-stage escrow release and protection explanation'
  );

  console.log('✅ Test 17 Passed: FAQ v16, Advertiser guides & Advisor campaign stop with 2-stage escrow protection verified.');

  // Test 18: Full Platform Mastery (Community XP/Certifs, Tiers, 8 Billing Models/S2S, Appeals/CGNAT, PWA/Crypto, Admin Guide, Live User Status)
  const commEval = evaluateAdvisorMessage({
    userMessage: 'Comment fonctionnent les XP Community, défis et certifications ?',
    conversationHistory: [],
    userRole: 'publisher',
  });
  assert.strictEqual(commEval.matchedTopic, 'community_xp_certifs');
  assert.ok(commEval.reply.includes('Bronze') && commEval.reply.includes('75 %'));

  const tiersEval = evaluateAdvisorMessage({
    userMessage: 'Quels sont les paliers éditeurs Pioneer 100 et Influenceur ?',
    conversationHistory: [],
    userRole: 'publisher',
  });
  assert.strictEqual(tiersEval.matchedTopic, 'publisher_tiers_status');
  assert.ok(tiersEval.reply.includes('Pioneer 100') && tiersEval.reply.includes('Influenceur'));

  const modelsEval = evaluateAdvisorMessage({
    userMessage: 'Explique les 8 modèles de facturation dont Hybride, CPD, Forfait et le postback S2S CAPI',
    conversationHistory: [],
    userRole: 'advertiser',
  });
  assert.strictEqual(modelsEval.matchedTopic, 'billing_models_8');
  assert.ok(modelsEval.reply.includes('HYBRIDE') && modelsEval.reply.includes('CPD') && modelsEval.reply.includes('S2S'));

  const appealUserEval = evaluateAdvisorMessage({
    userMessage: 'Comment contester une capture rejetée ou un problème de double clic CGNAT ?',
    conversationHistory: [],
    userRole: 'publisher',
  });
  assert.strictEqual(appealUserEval.matchedTopic, 'proof_verification_and_appeals');
  assert.ok(!appealUserEval.reply.includes('device_sig_hash'), 'Non-admin must NOT see internal device_sig_hash column name');

  const appealAdminEval = evaluateAdvisorMessage({
    userMessage: 'Explique les décisions D E F et la protection CGNAT opérateur mobile',
    conversationHistory: [],
    userRole: 'super_admin',
  });
  assert.strictEqual(appealAdminEval.matchedTopic, 'proof_verification_and_appeals');
  assert.ok(appealAdminEval.reply.includes('device_sig_hash') && appealAdminEval.reply.includes('worth_cases'));

  const pwaCryptoEval = evaluateAdvisorMessage({
    userMessage: 'Comment installer l application PWA sur Android et payer en crypto WalletConnect ?',
    conversationHistory: [],
    userRole: 'advertiser',
  });
  assert.strictEqual(pwaCryptoEval.matchedTopic, 'pwa_push_and_crypto');
  assert.ok(pwaCryptoEval.reply.includes('PWA') && pwaCryptoEval.reply.includes('WalletConnect'));

  const adminGuideEval = evaluateAdvisorMessage({
    userMessage: 'Fais-moi la cartographie du back-office admin, funnel et grand livre',
    conversationHistory: [],
    userRole: 'super_admin',
  });
  assert.strictEqual(adminGuideEval.matchedTopic, 'admin_backoffice_guide');
  assert.ok(adminGuideEval.reply.includes('127 tables'));

  console.log('✅ Test 18 Passed: All platform modules mastered with strict admin/non-admin security separation.');

  // Test 19: Persistent Cross-Session Memory & Live Per-User Status
  const memUserId = `test-mem-user-${Date.now()}`;
  db.prepare(`
    INSERT INTO users (id, email, password_hash, full_name, role, country_code, email_verified, phone_verified, status, created_at, updated_at)
    VALUES (?, ?, 'hash', 'Amina Boutique', 'advertiser', 'BJ', 1, 1, 'active', datetime('now'), datetime('now'))
  `).run(memUserId, `${memUserId}@whatsads.test`);
  db.prepare(`
    INSERT INTO wallets (id, owner_type, owner_id, currency, available_minor, reserved_minor, pending_minor, updated_at)
    VALUES (?, 'advertiser', ?, 'XOF', 25000, 5000, 0, datetime('now'))
  `).run(`wal-${memUserId}`, memUserId);
  db.prepare(`
    INSERT INTO campaigns (
      id, advertiser_user_id, title, mode, objective, billing_model, channel_type, currency,
      budget_total_minor, budget_spent_minor, unit_price_minor, commission_bps, country_code,
      targeting_json, targeting_summary, creative_json, status, moderation_status, created_at, updated_at
    ) VALUES (?, ?, 'Promo Chaussures Cotonou', 'self_serve', 'sales', 'hybride', 'tiktok', 'XOF',
      20000, 4000, 2500, 1500, 'BJ', '{}', 'Bénin', '{}', 'active', 'approved', datetime('now'), datetime('now'))
  `).run(`camp-${memUserId}`, memUserId);

  // Session 1 (closed ticket): user states their sector, preferred channel, country, and billing model
  const turn1 = await evaluateAdvisorMessageIntelligent({
    userMessage: 'Je vends des chaussures femmes au Bénin et je veux lancer sur TikTok en mode Hybride',
    conversationHistory: [],
    userRole: 'advertiser',
    userName: 'Amina Boutique',
    userId: memUserId,
  });
  assert.ok(turn1.memoryContext);
  assert.ok(turn1.memoryContext.preferredChannels.includes('TikTok'));
  assert.ok(turn1.memoryContext.preferredBillingModels.includes('HYBRIDE'));
  assert.ok(turn1.memoryContext.businessSector && turn1.memoryContext.businessSector.toLowerCase().includes('chaussures'));

  // Simulate Session 1 ticket was closed in DB, and now user starts a brand-new ticket (empty conversationHistory!)
  db.prepare(`
    INSERT INTO support_tickets (id, user_id, subject, category, message, status, role_context, is_live_chat, conversation_json, created_at, updated_at)
    VALUES (?, ?, 'Ancien chat', 'advisor_live', 'Chaussures TikTok', 'closed', 'advertiser', 1, ?, datetime('now'), datetime('now'))
  `).run(
    `tkt-${memUserId}`,
    memUserId,
    JSON.stringify([
      { id: 'm1', senderRole: 'user', content: 'Je vends des chaussures femmes au Bénin et je veux lancer sur TikTok en mode Hybride', createdAt: new Date().toISOString() },
      { id: 'm2', senderRole: 'advisor', content: turn1.reply, createdAt: new Date().toISOString() },
    ])
  );

  // New session greeting & recall check with EMPTY current conversationHistory!
  const turn2Greet = await evaluateAdvisorMessageIntelligent({
    userMessage: 'Bonjour',
    conversationHistory: [],
    userRole: 'advertiser',
    userName: 'Amina Boutique',
    userId: memUserId,
  });
  assert.strictEqual(turn2Greet.matchedTopic, 'greeting');
  assert.ok(turn2Greet.reply.includes('Mémoire active') && turn2Greet.reply.includes('TikTok'), 'Greeting must recall persistent memory across closed sessions');

  const turn3Recall = await evaluateAdvisorMessageIntelligent({
    userMessage: 'Tu te souviens de quoi on parlait et de mes préférences ?',
    conversationHistory: [],
    userRole: 'advertiser',
    userName: 'Amina Boutique',
    userId: memUserId,
  });
  assert.strictEqual(turn3Recall.matchedTopic, 'memory_recall');
  assert.ok(turn3Recall.reply.includes('TikTok') && turn3Recall.reply.includes('HYBRIDE'));

  const turn4Live = await evaluateAdvisorMessageIntelligent({
    userMessage: 'Où en est ma campagne actuelle et mon solde ?',
    conversationHistory: [],
    userRole: 'advertiser',
    userName: 'Amina Boutique',
    userId: memUserId,
  });
  assert.strictEqual(turn4Live.matchedTopic, 'my_live_status');
  assert.ok(
    turn4Live.reply.includes('Promo Chaussures Cotonou') && turn4Live.reply.includes('25 000 XOF'),
    `Expected live campaign and wallet details, got: ${turn4Live.reply}`
  );

  // Clear memory & verify reset
  clearAdvisorUserMemory(memUserId);
  const afterClear = loadAdvisorUserMemoryContext(memUserId);
  assert.strictEqual(afterClear.memory.interactionCount, 0);
  assert.strictEqual(afterClear.memory.preferredChannels.length, 0);

  // Cleanup test user
  db.prepare('DELETE FROM support_tickets WHERE user_id = ?').run(memUserId);
  db.prepare('DELETE FROM campaigns WHERE advertiser_user_id = ?').run(memUserId);
  db.prepare('DELETE FROM wallets WHERE owner_id = ?').run(memUserId);
  db.prepare('DELETE FROM users WHERE id = ?').run(memUserId);

  console.log('✅ Test 19 Passed: Cross-session persistent user memory, live DB campaign/wallet recall, and memory reset verified.');

  // Test 20: Complete V2 Advisor Mastery (conjugated intents, direct answers, quantified coaching, admin secrecy)
  const v2Matrix: Array<{ q: string; role: any; expectedTopic: string; mustInclude?: string[]; mustExclude?: string[] }> = [
    { q: "Comment j'arrête ma campagne en cours et récupère mon argent ?", role: 'advertiser', expectedTopic: 'campaign_stop_and_escrow_recovery', mustInclude: ['stopper', 'séquestre'] },
    { q: 'Explique-moi la règle des 30 secondes sur YouTube et la pénalité de désabonnement', role: 'publisher', expectedTopic: 'channel_youtube', mustInclude: ['30 secondes', 'YouTube'] },
    { q: 'Est-ce que les frais de livraison sont comptés dans le CA et le ROAS de ma vitrine ?', role: 'advertiser', expectedTopic: 'local_commerce_hub', mustInclude: ['exclus', 'ROAS'] },
    { q: 'Quelle est la différence entre le mode auto_wallet et manuel pour la commission des commandes locales ?', role: 'advertiser', expectedTopic: 'local_commerce_hub', mustInclude: ['auto_wallet', 'manuel'] },
    { q: 'Comment configurer le mini-panier WhatsApp, les options de taille et les règles de livraison sur ma vitrine ?', role: 'advertiser', expectedTopic: 'local_commerce_hub', mustInclude: ['Mini-Panier', 'Livraison'] },
    { q: 'Comment monétiser mon site web avec des emplacements publicitaires et quel est le score qualité ?', role: 'publisher', expectedTopic: 'web_ads_guide', mustInclude: ['/whatsads.js', 'score qualité'] },
    { q: 'Comment fonctionnent les Smart Links et les liens courts /s/ ?', role: 'advertiser', expectedTopic: 'smart_links_guide', mustInclude: ['/s/:code', 'UTM'] },
    { q: 'Comment intégrer le SDK mobile dans mon application ?', role: 'publisher', expectedTopic: 'sdk_apps_guide', mustInclude: ['/whatsads-sdk.js'] },
    { q: 'C est quoi un actif canonique et le registre canonical assets ?', role: 'publisher', expectedTopic: 'canonical_assets_guide', mustInclude: ['canonical_assets'] },
    { q: 'Comment obtenir le badge vérifié et le certificat d audience ?', role: 'publisher', expectedTopic: 'verified_badge_guide', mustInclude: ['/badge/:slug.svg'] },
    { q: 'Comment activer et partager ma vitrine créateur /createur/ ?', role: 'publisher', expectedTopic: 'creator_showcase_guide', mustInclude: ['/createur/:slug'] },
    { q: 'Comment fonctionne la passerelle Geniis Box SSO et le transfert de wallet ?', role: 'advertiser', expectedTopic: 'geniis_bridge_guide', mustInclude: ['OAuth'] },
    { q: 'Où voir la carte des visites et la répartition géographique de mes clics ?', role: 'advertiser', expectedTopic: 'traffic_map_guide', mustInclude: ['domainScope'] },
    { q: 'Comment recharger par virement bancaire et combien de temps pour valider ?', role: 'advertiser', expectedTopic: 'bank_transfer_guide', mustInclude: ['IBAN', '24 à 72'] },
    { q: 'Comment remixer une vidéo ou utiliser le mode vidéo dans Studio Créa ?', role: 'advertiser', expectedTopic: 'ai_studio_video_remix', mustInclude: ['0 crédit'] },
    { q: 'Comment utiliser les décors personnalisés dans le Studio Créa ?', role: 'advertiser', expectedTopic: 'ai_studio_custom_backdrops', mustInclude: ['ai_studio_custom_backdrops'] },
    { q: 'Comment partager ou réutiliser un template communautaire Studio Créa ?', role: 'advertiser', expectedTopic: 'ai_studio_community_templates', mustInclude: ['ai_studio_templates'] },
    { q: 'Comment gérer les factures agence et le plafond mensuel combiné de mes clients ?', role: 'agency', expectedTopic: 'agency_guide', mustInclude: ['agency_invoices', '1 000 vues'] },
    { q: 'Je suis un restaurant avec 50 000 XOF de budget, quelle stratégie me conseilles-tu ?', role: 'advertiser', expectedTopic: 'marketing_coaching', mustInclude: ['60 %', 'XOF'] },
    { q: 'Comment configurer le moteur SEO, OpenGraph et JSON-LD dans le back-office ?', role: 'super_admin', expectedTopic: 'seo_engine_admin_guide', mustInclude: ['GA4', 'Search Console'] },
    { q: 'Comment configurer le moteur SEO, OpenGraph et JSON-LD dans le back-office ?', role: 'advertiser', expectedTopic: 'seo_engine_admin_guide', mustInclude: ['réservée'], mustExclude: ['seo_keywords_radar', 'ga4_comparison_snapshots'] },
    { q: 'Comment fonctionnent les incidents légaux, les preuves forensics et la détection anti-VPN ?', role: 'super_admin', expectedTopic: 'legal_forensics_admin_guide', mustInclude: ['legal_forensic_incidents', 'SHA-256'] },
    { q: 'Comment fonctionne votre détection anti-VPN et forensics ?', role: 'publisher', expectedTopic: 'crossborder_currency_and_vpn', mustExclude: ['legal_forensic_incidents', 'evidence_sha256'] },
  ];
  for (const tc of v2Matrix) {
    const out = evaluateAdvisorMessage({ userMessage: tc.q, conversationHistory: [], userRole: tc.role });
    assert.strictEqual(out.matchedTopic, tc.expectedTopic, `For "${tc.q}" (${tc.role}) expected ${tc.expectedTopic}, got ${out.matchedTopic}`);
    for (const token of tc.mustInclude || []) {
      assert.ok(out.reply.includes(token), `For "${tc.q}" (${tc.role}) expected reply to include "${token}", got: ${out.reply.slice(0, 160)}`);
    }
    for (const forbidden of tc.mustExclude || []) {
      assert.ok(!out.reply.includes(forbidden), `For "${tc.q}" (${tc.role}) reply leaked forbidden "${forbidden}"`);
    }
  }
  console.log(`✅ Test 20 Passed: ${v2Matrix.length}/${v2Matrix.length} V2 advisor mastery, quantified coaching & secrecy checks passed.`);

  // 21. Test Dual Storage Controls (Backblaze B2 default + Cloudflare R2 toggle) & Zero-Base64 DB Bloat Purge
  const initialStorage = getStorageRuntimeSettings();
  assert.strictEqual(initialStorage.activeProvider, 'backblaze_b2');
  assert.strictEqual(initialStorage.b2Enabled, true);
  assert.strictEqual(initialStorage.r2Enabled, false);
  assert.strictEqual(initialStorage.zeroBase64InSupabase, true);

  const toggledStorage = updateStorageRuntimeSettings({
    activeProvider: 'cloudflare_r2',
    r2Enabled: true,
    b2Enabled: false,
  });
  assert.strictEqual(toggledStorage.activeProvider, 'cloudflare_r2');
  assert.strictEqual(toggledStorage.r2Enabled, true);
  assert.strictEqual(toggledStorage.b2Enabled, false);

  // Restore Backblaze B2 as active default
  const restoredStorage = updateStorageRuntimeSettings({
    activeProvider: 'backblaze_b2',
    b2Enabled: true,
    r2Enabled: false,
    autoFailoverEnabled: true,
    zeroBase64InSupabase: true,
  });
  assert.strictEqual(restoredStorage.activeProvider, 'backblaze_b2');

  const dirtyMediaId = 'test_bloat_media_' + Date.now();
  db.prepare(
    `INSERT INTO media_assets (id, owner_user_id, provider, resource_type, public_id, secure_url, thumbnail_url, data_base64, mime_type, size_bytes, created_at)
     VALUES (?, ?, 'legacy', 'image', ?, ?, ?, ?, 'image/jpeg', 64, ?)`
  ).run(
    dirtyMediaId,
    testUserId,
    `whatsads/test/${dirtyMediaId}.jpg`,
    `/api/v1/campaigns/media/asset/${dirtyMediaId}`,
    `data:image/jpeg;base64,${'A'.repeat(5000)}`,
    Buffer.from('hello-bloat-media').toString('base64'),
    new Date().toISOString()
  );

  const bloatReport = await purgeSupabaseBloatAndVacuum({ vacuumFull: false });
  assert.ok(bloatReport.sqliteScrubbedRows >= 1, 'Expected dirty legacy base64 row to be scrubbed');
  const cleanedMedia = db
    .prepare('SELECT provider, data_base64, thumbnail_url FROM media_assets WHERE id = ?')
    .get(dirtyMediaId) as { provider: string; data_base64: string | null; thumbnail_url: string | null };
  assert.strictEqual(cleanedMedia.data_base64, null);
  assert.ok(!cleanedMedia.thumbnail_url?.startsWith('data:'));

  const fetchedAfterPurge = await fetchFromCloudflareR2(`whatsads/test/${dirtyMediaId}.jpg`, cleanedMedia.provider);
  assert.ok(fetchedAfterPurge && fetchedAfterPurge.buffer.toString('utf8') === 'hello-bloat-media');

  await deleteFromCloudflareR2(`whatsads/test/${dirtyMediaId}.jpg`, cleanedMedia.provider);
  db.prepare('DELETE FROM media_assets WHERE id = ?').run(dirtyMediaId);
  const overviewAfter = getDualStorageOverview();
  assert.strictEqual(overviewAfter.stats.mediaAssetsWithBase64, 0);
  console.log('✅ Test 21 Passed: Dual Backblaze B2 / Cloudflare R2 toggles & zero-Base64 DB bloat purge verified.');

  // 22. Test Private Bucket Isolation (Public CDN streaming vs ACL-protected proofs/docs)
  assert.strictEqual(overviewAfter.settings.bucketPrivateMode, true);
  assert.strictEqual(resolveStorageKeyVisibility({ public_id: 'whatsads/public/storefronts/u1/logo.webp', resource_type: 'image' }), 'public');
  assert.strictEqual(resolveStorageKeyVisibility({ public_id: 'whatsads/ads/u1/banner.webp', resource_type: 'image' }), 'public');
  assert.strictEqual(resolveStorageKeyVisibility({ public_id: 'whatsads/proofs/u1/cap.png', resource_type: 'image' }), 'private');
  assert.strictEqual(resolveStorageKeyVisibility({ public_id: 'whatsads/docs/u1/id.pdf', resource_type: 'document' }), 'private');
  assert.strictEqual(normalizeUploadTarget('storefronts').keyPrefix, 'whatsads/public/storefronts');
  assert.strictEqual(normalizeUploadTarget('storefronts').visibility, 'public');
  assert.strictEqual(normalizeUploadTarget('ads', 'private').visibility, 'private');
  assert.strictEqual(normalizeUploadTarget('ads', 'private').keyPrefix, 'whatsads/private');

  const ownerUserId = 'owner_media_' + Date.now();
  const strangerUserId = 'stranger_media_' + Date.now();
  const ownerToken = 'tok_owner_' + Date.now();
  const strangerToken = 'tok_stranger_' + Date.now();
  const futureIso = new Date(Date.now() + 3600_000).toISOString();
  const nowStr = new Date().toISOString();

  db.prepare(`INSERT INTO users (id, email, password_hash, role, full_name, status, country_code, created_at, updated_at) VALUES (?, ?, 'hash', 'publisher', 'Owner Test', 'active', 'BJ', ?, ?)`)
    .run(ownerUserId, `${ownerUserId}@test.local`, nowStr, nowStr);
  db.prepare(`INSERT INTO users (id, email, password_hash, role, full_name, status, country_code, created_at, updated_at) VALUES (?, ?, 'hash', 'publisher', 'Stranger Test', 'active', 'BJ', ?, ?)`)
    .run(strangerUserId, `${strangerUserId}@test.local`, nowStr, nowStr);
  db.prepare(`INSERT INTO sessions (id, user_id, token_hash, device_label, created_at, expires_at) VALUES (?, ?, ?, 'test-device', ?, ?)`)
    .run('sess_own_' + Date.now(), ownerUserId, hashToken(ownerToken), nowStr, futureIso);
  db.prepare(`INSERT INTO sessions (id, user_id, token_hash, device_label, created_at, expires_at) VALUES (?, ?, ?, 'test-device', ?, ?)`)
    .run('sess_str_' + Date.now(), strangerUserId, hashToken(strangerToken), nowStr, futureIso);

  const pubMediaId = 'pub_vitrine_' + Date.now();
  const privProofId = 'priv_proof_' + Date.now();
  const pubKey = `whatsads/public/storefronts/${ownerUserId}/${pubMediaId}.png`;
  const privKey = `whatsads/proofs/${ownerUserId}/${privProofId}.png`;
  const pubBytes = Buffer.from('PUBLIC_STOREFRONT_BANNER_BYTES');
  const privBytes = Buffer.from('PRIVATE_WORTH_PROOF_BYTES');
  writeLocalEphemeralBlob(pubKey, pubBytes);
  writeLocalEphemeralBlob(privKey, privBytes);

  db.prepare(
    `INSERT INTO media_assets (id, owner_user_id, provider, resource_type, public_id, secure_url, data_base64, mime_type, size_bytes, created_at)
     VALUES (?, ?, 'local_ephemeral', 'image', ?, ?, NULL, 'image/png', ?, ?)`
  ).run(pubMediaId, ownerUserId, pubKey, `/api/v1/media/public/${pubMediaId}`, pubBytes.byteLength, nowStr);

  db.prepare(
    `INSERT INTO media_assets (id, owner_user_id, provider, resource_type, public_id, secure_url, data_base64, mime_type, size_bytes, created_at)
     VALUES (?, ?, 'local_ephemeral', 'image', ?, ?, NULL, 'image/png', ?, ?)`
  ).run(privProofId, ownerUserId, privKey, `/api/v1/campaigns/media/asset/${privProofId}`, privBytes.byteLength, nowStr);

  const mediaApp = express();
  mediaApp.use('/api/v1/media', publicMediaRouter);
  mediaApp.use('/api/v1/campaigns', campaignsRouter);
  const mediaServer = mediaApp.listen(0);
  const addr = mediaServer.address() as { port: number };
  const baseHttp = `http://127.0.0.1:${addr.port}`;

  try {
    // Public asset served on BOTH /api/v1/media/public/:id and /api/v1/campaigns/media/asset/:id with CDN headers + ETag 304
    const pubRes = await fetch(`${baseHttp}/api/v1/media/public/${pubMediaId}`);
    assert.strictEqual(pubRes.status, 200);
    assert.ok(pubRes.headers.get('cache-control')?.includes('public'));
    assert.strictEqual(pubRes.headers.get('cross-origin-resource-policy'), 'cross-origin');
    const etag = pubRes.headers.get('etag');
    assert.ok(etag, 'Expected ETag header on public asset');
    assert.strictEqual(Buffer.from(await pubRes.arrayBuffer()).toString('utf8'), 'PUBLIC_STOREFRONT_BANNER_BYTES');

    const etagRes = await fetch(`${baseHttp}/api/v1/media/public/${pubMediaId}`, {
      headers: { 'If-None-Match': etag! },
    });
    assert.strictEqual(etagRes.status, 304);

    // Private proof MUST be rejected on /api/v1/media/public/:id
    const privOnPubRes = await fetch(`${baseHttp}/api/v1/media/public/${privProofId}`);
    assert.strictEqual(privOnPubRes.status, 403);

    // Private proof MUST require valid authentication + ownership/campaign link
    const privUnauthRes = await fetch(`${baseHttp}/api/v1/campaigns/media/asset/${privProofId}`);
    assert.strictEqual(privUnauthRes.status, 401);

    const privStrangerRes = await fetch(`${baseHttp}/api/v1/campaigns/media/asset/${privProofId}`, {
      headers: { Authorization: `Bearer ${strangerToken}` },
    });
    assert.strictEqual(privStrangerRes.status, 403);

    const privOwnerRes = await fetch(`${baseHttp}/api/v1/campaigns/media/asset/${privProofId}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.strictEqual(privOwnerRes.status, 200);
    assert.ok(privOwnerRes.headers.get('cache-control')?.includes('no-store'));
    assert.strictEqual(Buffer.from(await privOwnerRes.arrayBuffer()).toString('utf8'), 'PRIVATE_WORTH_PROOF_BYTES');
  } finally {
    await new Promise<void>((resolve) => mediaServer.close(() => resolve()));
    await deleteFromCloudflareR2(pubKey, 'local_ephemeral');
    await deleteFromCloudflareR2(privKey, 'local_ephemeral');
    db.prepare('DELETE FROM media_assets WHERE id IN (?, ?)').run(pubMediaId, privProofId);
    db.prepare('DELETE FROM sessions WHERE user_id IN (?, ?)').run(ownerUserId, strangerUserId);
    db.prepare('DELETE FROM users WHERE id IN (?, ?)').run(ownerUserId, strangerUserId);
  }
  console.log('✅ Test 22 Passed: Private bucket streaming, public CDN caching (ETag/304/CORP) & strict proof/doc ACL verified.');
  console.log('🎉 ALL ADVISOR AI, PRIVACY, DOCUMENT PARSING, MEMORY & ONBOARDING TESTS PASSED!');
}

void runHeavyDocumentTests().catch((err) => {
  console.error('❌ Heavy document test failed:', err);
  process.exit(1);
});
