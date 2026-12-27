import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { getDb } from '../db/client.ts';
import { schedulePostgresTablesSync } from '../db/sync.service.ts';
import {
  ensureDynamicConfigFreshFromSupabase,
  ensureOperationalTablesFreshFromSupabase,
  invalidateDynamicConfigCache,
  invalidatePublicTrustCache,
} from '../db/supabaseCache.service.ts';
import { authenticateSession, requireRoles, ADMIN_ROLES, type AuthRequest } from '../modules/identity/auth.middleware.ts';
import {
  createWorthPolicyVersion,
  getActiveWorthPolicy,
  listWorthPolicies,
  logWorthAudit,
  rollbackWorthPolicyVersion,
} from '../modules/worth/policy.service.ts';
import {
  ensureSessionsForReservation,
  issueWorthChallenge,
  recordDeviceAttestation,
} from '../modules/worth/crypto.service.ts';
import { generateOrGetPublisherMediaVariant, runWatermarkRobustnessLab } from '../modules/worth/watermark.service.ts';
import { submitAndEvaluateWorthProof } from '../modules/worth/evidenceEngine.service.ts';
import {
  getCampaignEscrowBreakdown,
  releaseWorthReservationGains,
  settleWorthDocumentedViews,
} from '../modules/finance/ledger.service.ts';
import { isAllowedMediaMime, uploadBufferToCloudflareR2 } from '../modules/media/cloudflare.service.ts';
import {
  compressImageBuffer,
  compressPngLosslessForWatermark,
  compressVideoBuffer,
} from '../modules/media/mediaOptimizer.service.ts';
import { sendNotification } from '../modules/notifications/notifications.service.ts';
import { runAutoVerifiedBadgeSweep } from '../modules/reputation/verification.service.ts';
import {
  checkAndAutoCloseCampaignIfGoalReached,
  getCampaignCollectiveGoalState,
  reconcileStoppedCampaignEscrow,
} from '../modules/campaigns/collectiveGoal.service.ts';
import { getPublicSiteConfig, saveAdminSiteSettings } from '../modules/site/siteConfig.service.ts';

export const worthRouter = Router();

const WORTH_CONSENT_POLICY_TYPE = 'worth_views_validation_policy';
const WORTH_CONSENT_VERSION = 'V1.0';

// 0. Publisher explicit consent for WORTH Views Validation Policy (10 contractual clauses)
worthRouter.get('/consent/status', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('worth_consents', ['consents'], 15_000);
    const db = getDb();
    const row = db
      .prepare(
        `SELECT policy_version, accepted, recorded_at
         FROM consents
         WHERE user_id = ? AND policy_type = ? AND accepted = 1
         ORDER BY recorded_at DESC LIMIT 1`
      )
      .get(req.user!.id, WORTH_CONSENT_POLICY_TYPE) as
      | { policy_version: string; accepted: number; recorded_at: string }
      | undefined;

    res.json({
      accepted: Boolean(row && row.accepted === 1),
      policyVersion: row?.policy_version || WORTH_CONSENT_VERSION,
      recordedAt: row?.recorded_at || null,
    });
  } catch (err: unknown) {
    res.status(500).json({ error: 'Erreur statut consentement.' });
  }
});

worthRouter.post('/consent', authenticateSession, (req: AuthRequest, res) => {
  const { accepted } = req.body ?? {};
  if (!accepted) {
    res.status(400).json({ error: 'Vous devez accepter explicitement les 10 clauses de validation des vues WhatsAds.' });
    return;
  }
  const db = getDb();
  const now = new Date().toISOString();
  const id = randomUUID();
  db.prepare(`
    INSERT INTO consents (id, user_id, policy_type, policy_version, accepted, ip_address, recorded_at)
    VALUES (?, ?, ?, ?, 1, ?, ?)
  `).run(id, req.user!.id, WORTH_CONSENT_POLICY_TYPE, WORTH_CONSENT_VERSION, req.ip || null, now);

  logWorthAudit({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    action: 'WORTH_PUBLISHER_CONSENT_ACCEPTED',
    targetType: 'consent',
    targetId: id,
    details: { policyVersion: WORTH_CONSENT_VERSION },
  });

  schedulePostgresTablesSync(['consents', 'worth_audit_logs'], 200);
  res.status(201).json({ accepted: true, policyVersion: WORTH_CONSENT_VERSION, recordedAt: now });
});

// 1. Initialize WORTH Campaign Profile
worthRouter.post('/campaigns/:id/initialize', authenticateSession, requireRoles('advertiser', 'agency', ...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase(
      'worth_init_campaign',
      ['campaigns', 'worth_policy_versions', 'worth_campaign_profiles'],
      10_000
    );
    const db = getDb();
    const camp = db
      .prepare('SELECT id, advertiser_user_id, billing_model, channel_type FROM campaigns WHERE id = ?')
      .get(req.params.id) as { id: string; advertiser_user_id: string; billing_model: string; channel_type: string } | undefined;

    if (!camp || (camp.advertiser_user_id !== req.user!.id && !ADMIN_ROLES.includes(req.user!.role))) {
      res.status(404).json({ error: 'Campagne introuvable ou accès refusé.' });
      return;
    }

    const b = req.body ?? {};
    const proofMode = b.proofMode || (['CPV', 'CPM'].includes(camp.billing_model.toUpperCase()) ? 'WHATSADS_P3_ESCROW' : 'WHATSADS_HYBRID');
    const requiredProofLevel = b.requiredProofLevel || (['CPV', 'CPM'].includes(camp.billing_model.toUpperCase()) ? 'P3' : 'P4');
    const schedulePreset = b.schedulePreset || 'standard_6h_18h_24h';
    const maxBillableViewsCap = b.maxBillableViewsCap ? Math.max(10, Math.round(Number(b.maxBillableViewsCap))) : null;
    const activePolicy = getActiveWorthPolicy();
    const now = new Date().toISOString();
    const id = randomUUID();

    db.prepare(`
      INSERT INTO worth_campaign_profiles (
        id, campaign_id, proof_mode, required_proof_level, schedule_preset,
        max_billable_views_cap, min_authenticity_score, policy_version, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
      ON CONFLICT(campaign_id) DO UPDATE SET
        proof_mode = excluded.proof_mode,
        required_proof_level = excluded.required_proof_level,
        schedule_preset = excluded.schedule_preset,
        max_billable_views_cap = excluded.max_billable_views_cap,
        updated_at = excluded.updated_at
    `).run(
      id,
      camp.id,
      proofMode,
      requiredProofLevel,
      schedulePreset,
      maxBillableViewsCap,
      activePolicy.rules.minAuthenticityDecisionA,
      activePolicy.versionCode,
      now,
      now
    );

    schedulePostgresTablesSync(['worth_campaign_profiles', 'worth_policy_versions'], 200);
    res.status(201).json({
      initialized: true,
      campaignId: camp.id,
      proofMode,
      requiredProofLevel,
      schedulePreset,
    });
  } catch (err: unknown) {
    res.status(500).json({ error: 'Erreur initialisation Worth.' });
  }
});

// 2. Generate / Retrieve WhatsAds Marked Media Variant for Publisher (persisted in Cloudflare R2)
worthRouter.post('/campaigns/:id/media-variants', authenticateSession, requireRoles('publisher', ...ADMIN_ROLES), async (req: AuthRequest, res) => {
  const db = getDb();
  const profile = db
    .prepare('SELECT id FROM publisher_profiles WHERE user_id = ?')
    .get(req.user!.id) as { id: string } | undefined;

  if (!profile) {
    res.status(404).json({ error: 'Profil éditeur introuvable.' });
    return;
  }

  const camp = db
    .prepare('SELECT id, creative_json FROM campaigns WHERE id = ?')
    .get(req.params.id) as { id: string; creative_json: string } | undefined;
  if (!camp) {
    res.status(404).json({ error: 'Campagne introuvable.' });
    return;
  }

  const creative = JSON.parse(camp.creative_json || '{}') as { mediaUrl?: string };
  const reservation = db
    .prepare('SELECT id FROM reservations WHERE campaign_id = ? AND publisher_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(camp.id, profile.id) as { id: string } | undefined;

  let basePngBuffer: Buffer | null = null;
  if (typeof req.body?.basePngBase64 === 'string' && req.body.basePngBase64.length > 32) {
    try {
      const clean = req.body.basePngBase64.includes(',') ? req.body.basePngBase64.split(',')[1] : req.body.basePngBase64;
      const buf = Buffer.from(clean, 'base64');
      if (buf.byteLength > 0 && buf.byteLength <= 10 * 1024 * 1024) {
        basePngBuffer = buf;
      }
    } catch {}
  }

  const variant = generateOrGetPublisherMediaVariant({
    campaignId: camp.id,
    publisherId: profile.id,
    reservationId: reservation?.id ?? null,
    baseMediaUrl: creative.mediaUrl || null,
    basePngBuffer,
  });

  let finalVariantUrl = variant.variantMediaUrl;
  const watermarkedB64 = (variant as { watermarkedPngBase64?: string | null }).watermarkedPngBase64 ?? null;
  const needsAssetPersist = Boolean((variant as { needsAssetPersist?: boolean }).needsAssetPersist);
  if (watermarkedB64 && needsAssetPersist) {
    const rawVariantBuf = Buffer.from(watermarkedB64, 'base64');
    const losslessVariant = await compressPngLosslessForWatermark(rawVariantBuf);
    const assetId = randomUUID();
    const objectKey = `whatsads/variants/${camp.id}/${variant.variantId}.png`;
    let r2Upload: Awaited<ReturnType<typeof uploadBufferToCloudflareR2>>;
    try {
      r2Upload = await uploadBufferToCloudflareR2({
        key: objectKey,
        buffer: losslessVariant.buffer,
        contentType: 'image/png',
      });
    } catch (storageErr: unknown) {
      res.status(503).json({
        error: storageErr instanceof Error ? storageErr.message : 'Stockage Backblaze B2 indisponible.',
        code: 'STORAGE_UNAVAILABLE',
      });
      return;
    }

    const fallbackUrl = `/api/v1/campaigns/media/asset/${assetId}`;
    const secureUrl = r2Upload.uploaded && r2Upload.publicUrl ? r2Upload.publicUrl : fallbackUrl;
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO media_assets (
        id, owner_user_id, provider, public_id, secure_url, thumbnail_url,
        data_base64, resource_type, mime_type, size_bytes, moderation_status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, NULL, 'image', 'image/png', ?, 'approved', ?)
    `).run(assetId, req.user!.id, r2Upload.provider, objectKey, secureUrl, secureUrl, losslessVariant.buffer.byteLength, now);

    db.prepare('UPDATE worth_media_variants SET variant_media_url = ? WHERE id = ?').run(secureUrl, variant.variantId);
    finalVariantUrl = secureUrl;
  }

  schedulePostgresTablesSync(['worth_media_variants', 'worth_watermark_registry', 'media_assets'], 200);

  // Never reveal internal HMAC or embedding algorithm to publisher
  res.json({
    variantId: variant.variantId,
    variantReferenceCode: variant.watermarkCode,
    variantMediaUrl: finalVariantUrl,
    watermarkedPngBase64: watermarkedB64,
    dhashHex: variant.dhashHex,
    createdAt: variant.createdAt,
  });
});

// 3. Device Integrity Attestation (with tolerant web/non-PlayIntegrity fallback)
worthRouter.post('/device/attest', authenticateSession, (req: AuthRequest, res) => {
  const db = getDb();
  const pub = db.prepare('SELECT id FROM publisher_profiles WHERE user_id = ?').get(req.user!.id) as { id: string } | undefined;
  const b = req.body ?? {};
  const result = recordDeviceAttestation({
    userId: req.user!.id,
    publisherId: pub?.id ?? null,
    platform: String(b.platform || 'web'),
    deviceFingerprint: String(b.deviceFingerprint || `${req.user!.id}:${req.headers['user-agent'] || 'browser'}`),
    attestationProvider: b.attestationProvider ? String(b.attestationProvider) : undefined,
    attestationToken: b.attestationToken ? String(b.attestationToken) : undefined,
    osVersion: b.osVersion ? String(b.osVersion) : undefined,
    appVersion: b.appVersion ? String(b.appVersion) : undefined,
    isRootedOrEmulator: Boolean(b.isRootedOrEmulator),
  });
  schedulePostgresTablesSync(['worth_device_attestations'], 200);
  res.json(result);
});

// 4. Ensure / Create Adaptive Proof Sessions for a Reservation
worthRouter.post('/sessions', authenticateSession, requireRoles('publisher', ...ADMIN_ROLES), (req: AuthRequest, res) => {
  const db = getDb();
  const reservationId = String(req.body?.reservationId || '').trim();
  if (!reservationId) {
    res.status(400).json({ error: 'reservationId requis.' });
    return;
  }

  const pub = db.prepare('SELECT id FROM publisher_profiles WHERE user_id = ?').get(req.user!.id) as { id: string } | undefined;
  if (!pub) {
    res.status(404).json({ error: 'Profil éditeur introuvable.' });
    return;
  }

  const reservation = db
    .prepare('SELECT id, campaign_id, publisher_id FROM reservations WHERE id = ? AND publisher_id = ?')
    .get(reservationId, pub.id) as { id: string; campaign_id: string; publisher_id: string } | undefined;

  if (!reservation) {
    res.status(404).json({ error: 'Réservation introuvable.' });
    return;
  }

  const profileRow = db
    .prepare('SELECT schedule_preset FROM worth_campaign_profiles WHERE campaign_id = ?')
    .get(reservation.campaign_id) as { schedule_preset: string } | undefined;

  const sessions = ensureSessionsForReservation({
    reservationId: reservation.id,
    campaignId: reservation.campaign_id,
    publisherId: pub.id,
    schedulePreset: profileRow?.schedule_preset,
  });

  schedulePostgresTablesSync(['worth_proof_sessions'], 200);
  res.json({ sessions });
});

// 5. Issue single-use Cryptographic Challenge
worthRouter.post('/challenges', authenticateSession, requireRoles('publisher'), (req: AuthRequest, res) => {
  try {
    const db = getDb();
    const pub = db.prepare('SELECT id FROM publisher_profiles WHERE user_id = ?').get(req.user!.id) as { id: string } | undefined;
    if (!pub) {
      res.status(404).json({ error: 'Profil éditeur introuvable.' });
      return;
    }
    const sessionId = String(req.body?.sessionId || '').trim();
    if (!sessionId) {
      res.status(400).json({ error: 'sessionId requis.' });
      return;
    }
    const challenge = issueWorthChallenge({ sessionId, publisherId: pub.id });
    schedulePostgresTablesSync(['worth_challenges', 'worth_proof_sessions'], 200);
    res.status(201).json(challenge);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur génération challenge.' });
  }
});

// 6. Submit Proof Capture & Execute Zero-Cost WORTH Pipeline + Ledger Settlement
worthRouter.post('/proofs', authenticateSession, requireRoles('publisher'), async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase(
      'worth_submit_proof',
      ['publisher_profiles', 'consents', 'campaigns', 'reservations', 'worth_campaign_profiles', 'worth_proof_sessions', 'worth_challenges'],
      10_000
    );
    const db = getDb();
    const pub = db.prepare('SELECT id FROM publisher_profiles WHERE user_id = ?').get(req.user!.id) as { id: string } | undefined;
    if (!pub) {
      res.status(404).json({ error: 'Profil éditeur introuvable.' });
      return;
    }

    // Verify explicit 10-clause consent before accepting WhatsAds P3 proofs
    const consent = db
      .prepare('SELECT id FROM consents WHERE user_id = ? AND policy_type = ? AND accepted = 1 LIMIT 1')
      .get(req.user!.id, WORTH_CONSENT_POLICY_TYPE);
    if (!consent) {
      res.status(403).json({
        error: 'Consentement requis : veuillez accepter la Politique de Validation des Vues WhatsAds (10 clauses) avant de soumettre une preuve.',
        code: 'WORTH_CONSENT_REQUIRED',
      });
      return;
    }

    const b = req.body ?? {};
    const campaignId = String(b.campaignId || '').trim();
    const reservationId = String(b.reservationId || '').trim();
    const declaredViewsCount = Math.max(0, Math.round(Number(b.declaredViewsCount || 0)));
    const captureType = ['NATIVE_VIDEO', 'SCREENSHOT_PRIMARY', 'MANUAL_OBSERVED'].includes(String(b.captureType))
      ? (String(b.captureType) as 'NATIVE_VIDEO' | 'SCREENSHOT_PRIMARY' | 'MANUAL_OBSERVED')
      : 'SCREENSHOT_PRIMARY';

    if (!campaignId || !reservationId || declaredViewsCount <= 0) {
      res.status(400).json({ error: 'campaignId, reservationId et nombre de vues observées (> 0) requis.' });
      return;
    }

    if (typeof b.dataBase64 !== 'string' || b.dataBase64.length < 32) {
      res.status(400).json({ error: 'Capture justificative brute obligatoire.' });
      return;
    }

    const safeMime = String(b.mimeType || 'image/png').toLowerCase().trim().slice(0, 100);
    if (!isAllowedMediaMime(safeMime)) {
      res.status(400).json({ error: 'Format de capture non autorisé (utilisez PNG brut, JPG ou MP4 natif).' });
      return;
    }

    const cleanBase64 = b.dataBase64.includes(',') ? b.dataBase64.split(',')[1] : b.dataBase64;
    const mediaBuffer = Buffer.from(cleanBase64, 'base64');
    if (mediaBuffer.byteLength === 0 || mediaBuffer.byteLength > 15 * 1024 * 1024) {
      res.status(400).json({ error: 'Fichier capture vide ou supérieur à 15 Mo.' });
      return;
    }

    // Keep raw mediaBuffer intact for forensic analysis; compress the copy uploaded to Backblaze B2
    const isVideoProof = safeMime.startsWith('video/');
    const compressedProof = isVideoProof
      ? await compressVideoBuffer(mediaBuffer, safeMime)
      : await compressImageBuffer(mediaBuffer, safeMime, {
          targetFormat: 'keep',
          maxWidth: 1600,
          quality: 82,
        });
    const assetId = randomUUID();
    const rawSafeName = String(b.fileName || 'whatsads_capture').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
    const stem = rawSafeName.replace(/\.[a-zA-Z0-9]{1,6}$/, '') || 'whatsads_capture';
    const storedFileName = `${stem}.${compressedProof.extension}`;
    const objectKey = `whatsads/proofs/${req.user!.id}/${assetId}_${storedFileName}`;
    let r2Upload: Awaited<ReturnType<typeof uploadBufferToCloudflareR2>>;
    try {
      r2Upload = await uploadBufferToCloudflareR2({
        key: objectKey,
        buffer: compressedProof.buffer,
        contentType: compressedProof.mimeType,
      });
    } catch (storageErr: unknown) {
      res.status(503).json({
        error: storageErr instanceof Error ? storageErr.message : 'Stockage Backblaze B2 indisponible.',
        code: 'STORAGE_UNAVAILABLE',
      });
      return;
    }
    const fallbackUrl = `/api/v1/campaigns/media/asset/${assetId}`;
    const secureUrl = r2Upload.uploaded && r2Upload.publicUrl ? r2Upload.publicUrl : fallbackUrl;
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO media_assets (
        id, owner_user_id, provider, public_id, secure_url, thumbnail_url,
        data_base64, resource_type, mime_type, size_bytes, moderation_status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, 'approved', ?)
    `).run(
      assetId,
      req.user!.id,
      r2Upload.provider,
      objectKey,
      secureUrl,
      isVideoProof ? null : secureUrl,
      isVideoProof ? 'video' : 'image',
      compressedProof.mimeType,
      compressedProof.buffer.byteLength,
      now
    );

    const evaluation = await submitAndEvaluateWorthProof({
      publisherUserId: req.user!.id,
      publisherId: pub.id,
      campaignId,
      reservationId,
      sessionId: b.sessionId ? String(b.sessionId) : null,
      challengeCode: b.challengeCode ? String(b.challengeCode) : null,
      captureType,
      declaredViewsCount,
      mediaBuffer,
      fileName: rawSafeName,
      mimeType: safeMime,
      proofMediaUrl: secureUrl,
      mediaAssetId: assetId,
      clientSha256: b.clientSha256 ? String(b.clientSha256) : null,
      clientFileLastModifiedMs:
        b.clientFileLastModifiedMs !== undefined &&
        b.clientFileLastModifiedMs !== null &&
        Number.isFinite(Number(b.clientFileLastModifiedMs))
          ? Number(b.clientFileLastModifiedMs)
          : null,
      clientTimezoneOffsetMinutes:
        b.clientTimezoneOffsetMinutes !== undefined &&
        b.clientTimezoneOffsetMinutes !== null &&
        Number.isFinite(Number(b.clientTimezoneOffsetMinutes))
          ? Number(b.clientTimezoneOffsetMinutes)
          : null,
      ipAddress: req.ip,
      deviceFingerprint: b.deviceFingerprint ? String(b.deviceFingerprint) : String(req.headers['user-agent'] || 'browser'),
      clientEdgeHints: b.clientEdgeHints && typeof b.clientEdgeHints === 'object' ? b.clientEdgeHints : null,
    });

    schedulePostgresTablesSync(
      [
        'media_assets',
        'worth_proofs',
        'worth_proof_analysis',
        'worth_evidence_scores',
        'worth_decisions',
        'worth_counter_observations',
        'worth_risk_signals',
        'worth_fraud_relations',
        'worth_cases',
        'worth_audit_logs',
        'worth_proof_sessions',
        'worth_challenges',
        'reservations',
        'campaigns',
        'publisher_profiles',
        'reputation_history',
        'wallets',
        'ledger_transactions',
        'ledger_entries',
        'notifications',
      ],
      200
    );
    invalidatePublicTrustCache();
    res.status(201).json(evaluation);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur lors du traitement de la preuve WhatsAds.' });
  }
});

// 7. Get Proof Status (Sanitized for Publisher/Advertiser — Rule 15 Confidentiality)
worthRouter.get('/proofs/:id', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'worth_proof_detail',
      ['worth_proofs', 'worth_decisions', 'worth_evidence_scores', 'campaigns', 'publisher_profiles'],
      15_000
    );
    const db = getDb();
    const row = db
      .prepare(`
        SELECT p.id, p.campaign_id, p.reservation_id, p.publisher_id, p.capture_type,
               p.declared_views_count, p.validated_billable_views, p.proof_level, p.decision_code,
               p.appeal_status, p.appeal_reason, p.submitted_at,
               d.public_reason, d.gross_settlement_minor, d.publisher_net_minor,
               s.verified_interactions_count,
               c.advertiser_user_id, pp.user_id as publisher_user_id, c.currency
        FROM worth_proofs p
        LEFT JOIN worth_decisions d ON d.proof_id = p.id
        LEFT JOIN worth_evidence_scores s ON s.proof_id = p.id
        JOIN campaigns c ON c.id = p.campaign_id
        JOIN publisher_profiles pp ON pp.id = p.publisher_id
        WHERE p.id = ?
      `)
      .get(req.params.id) as Record<string, unknown> | undefined;

    if (!row) {
      res.status(404).json({ error: 'Preuve WhatsAds introuvable.' });
      return;
    }

    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    const isOwnerPub = String(row.publisher_user_id) === req.user!.id;
    const isOwnerAdv = String(row.advertiser_user_id) === req.user!.id;
    if (!isAdmin && !isOwnerPub && !isOwnerAdv) {
      res.status(403).json({ error: 'Accès confidentiel refusé.' });
      return;
    }

    // Strictly omit raw scores, exact weights, thresholds, hashes, or private screenshots for non-admins
    res.json({
      id: row.id,
      campaignId: row.campaign_id,
      reservationId: row.reservation_id,
      captureType: row.capture_type,
      proofLevel: row.proof_level,
      decisionCode: row.decision_code,
      publicReason: row.public_reason,
      observedViewsCount: Number(row.declared_views_count || 0),
      validatedBillableViews: Number(row.validated_billable_views || 0),
      verifiedInteractionsCount: Number(row.verified_interactions_count || 0),
      publisherNetMinor: isOwnerPub || isAdmin ? Number(row.publisher_net_minor || 0) : undefined,
      grossSettlementMinor: isOwnerAdv || isAdmin ? Number(row.gross_settlement_minor || 0) : undefined,
      currency: row.currency,
      appealStatus: row.appeal_status,
      submittedAt: row.submitted_at,
    });
  } catch (err: unknown) {
    res.status(500).json({ error: 'Erreur lecture preuve.' });
  }
});

// 8. Publisher Appeal against Decision D / E / C
worthRouter.post('/proofs/:id/appeal', authenticateSession, requireRoles('publisher'), (req: AuthRequest, res) => {
  const reason = String(req.body?.reason || '').trim();
  if (reason.length < 10) {
    res.status(400).json({ error: 'Veuillez détailler votre motif de contestation (min. 10 caractères).' });
    return;
  }

  const db = getDb();
  const pub = db.prepare('SELECT id, public_name FROM publisher_profiles WHERE user_id = ?').get(req.user!.id) as
    | { id: string; public_name: string }
    | undefined;
  if (!pub) {
    res.status(404).json({ error: 'Profil éditeur introuvable.' });
    return;
  }

  const proof = db
    .prepare('SELECT id, campaign_id, reservation_id, publisher_id, decision_code FROM worth_proofs WHERE id = ? AND publisher_id = ?')
    .get(req.params.id, pub.id) as
    | { id: string; campaign_id: string; reservation_id: string; publisher_id: string; decision_code: string }
    | undefined;
  if (!proof) {
    res.status(404).json({ error: 'Preuve introuvable.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare("UPDATE worth_proofs SET appeal_status = 'appealed', appeal_reason = ?, appealed_at = ? WHERE id = ?").run(
    reason.slice(0, 1000),
    now,
    proof.id
  );

  const existingCase = db.prepare('SELECT id FROM worth_cases WHERE proof_id = ? LIMIT 1').get(proof.id) as
    | { id: string }
    | undefined;
  let caseId = existingCase?.id;
  if (caseId) {
    db.prepare("UPDATE worth_cases SET status = 'appealed', summary = ?, updated_at = ? WHERE id = ?").run(
      `Recours éditeur (${pub.public_name}) : ${reason.slice(0, 400)}`,
      now,
      caseId
    );
  } else {
    caseId = randomUUID();
    db.prepare(`
      INSERT INTO worth_cases (
        id, proof_id, campaign_id, reservation_id, publisher_id,
        case_type, severity, status, held_amount_minor, currency, summary, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'PUBLISHER_APPEAL', 'medium', 'appealed', 0, 'XOF', ?, ?, ?)
    `).run(
      caseId,
      proof.id,
      proof.campaign_id,
      proof.reservation_id,
      proof.publisher_id,
      `Recours éditeur (${pub.public_name}) : ${reason.slice(0, 400)}`,
      now,
      now
    );
  }

  const admins = db
    .prepare("SELECT id FROM users WHERE status = 'active' AND role IN ('super_admin', 'ops_admin', 'compliance_officer', 'superviseur')")
    .all() as Array<{ id: string }>;
  for (const adm of admins) {
    sendNotification({
      userId: adm.id,
      title: 'Nouveau recours preuve WhatsAds',
      body: `L’éditeur « ${pub.public_name} » conteste une décision (${proof.decision_code}) et demande une revue humaine.`,
      channel: 'in_app',
      linkView: 'admin',
    });
  }

  logWorthAudit({
    actorUserId: req.user!.id,
    actorRole: 'publisher',
    action: 'WORTH_PROOF_APPEALED',
    targetType: 'worth_proof',
    targetId: proof.id,
    details: { caseId, reason: reason.slice(0, 200) },
  });

  schedulePostgresTablesSync(['worth_proofs', 'worth_cases', 'worth_audit_logs', 'notifications'], 200);
  res.status(201).json({ appealed: true, caseId, status: 'appealed', appealedAt: now });
});

// 9. Publisher Schedule & Proofs Overview
worthRouter.get('/publisher/schedule', authenticateSession, requireRoles('publisher'), async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase(
      'worth_publisher_schedule',
      [
        'publisher_profiles',
        'consents',
        'worth_proof_sessions',
        'campaigns',
        'reservations',
        'worth_proofs',
        'worth_decisions',
        'worth_policy_versions',
      ],
      15_000
    );
    const db = getDb();
    const pub = db.prepare('SELECT id FROM publisher_profiles WHERE user_id = ?').get(req.user!.id) as { id: string } | undefined;
    if (!pub) {
      res.status(404).json({ error: 'Profil éditeur introuvable.' });
      return;
    }

    const consent = db
      .prepare('SELECT policy_version, recorded_at FROM consents WHERE user_id = ? AND policy_type = ? AND accepted = 1 ORDER BY recorded_at DESC LIMIT 1')
      .get(req.user!.id, WORTH_CONSENT_POLICY_TYPE) as { policy_version: string; recorded_at: string } | undefined;

    const sessions = db
      .prepare(`
        SELECT s.*, c.title as campaign_title, c.billing_model, c.channel_type, c.unit_price_minor, c.currency,
               r.reported_views, r.verified_views, r.views_verification_status
        FROM worth_proof_sessions s
        JOIN campaigns c ON c.id = s.campaign_id
        JOIN reservations r ON r.id = s.reservation_id
        WHERE s.publisher_id = ? AND r.status IN ('accepted', 'published_declared', 'completed')
        ORDER BY s.scheduled_after ASC
      `)
      .all(pub.id);

    const proofs = db
      .prepare(`
        SELECT p.id, p.campaign_id, p.reservation_id, p.capture_type, p.declared_views_count, p.validated_billable_views,
               p.proof_level, p.decision_code, p.appeal_status, p.submitted_at,
               d.public_reason, d.publisher_net_minor, c.title as campaign_title, c.currency
        FROM worth_proofs p
        LEFT JOIN worth_decisions d ON d.proof_id = p.id
        JOIN campaigns c ON c.id = p.campaign_id
        WHERE p.publisher_id = ?
        ORDER BY p.submitted_at DESC LIMIT 40
      `)
      .all(pub.id);

    const publicSite = getPublicSiteConfig();
    const activePolicy = getActiveWorthPolicy();

    res.json({
      consentAccepted: Boolean(consent),
      consentVersion: consent?.policy_version || WORTH_CONSENT_VERSION,
      officialWhatsappNumber: publicSite.contactWhatsapp || '',
      policyPersistence: {
        enforceSessionScheduleWindow: activePolicy.rules.enforceSessionScheduleWindow !== false,
        minimumFinalWindowHours: activePolicy.rules.minimumFinalWindowHours || 18,
        maxCaptureAgeMinutes: activePolicy.rules.maxCaptureAgeMinutes || 20,
      },
      sessions,
      proofs,
    });
  } catch (err: unknown) {
    res.status(500).json({ error: 'Erreur planning preuves.' });
  }
});

// 10. Advertiser / Agency Sanitized WORTH Campaign Synthesis (Rule 15 & 16: P1-P4 strictly separated, zero fraud secrets)
worthRouter.get('/campaigns/:id/summary', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'worth_campaign_summary',
      ['campaigns', 'worth_campaign_profiles', 'worth_proofs', 'worth_decisions', 'tracking_events', 'reservations'],
      15_000
    );
    const db = getDb();
    const camp = db
      .prepare('SELECT id, advertiser_user_id, title, billing_model, channel_type, currency, budget_total_minor, budget_spent_minor FROM campaigns WHERE id = ?')
      .get(req.params.id) as
      | {
          id: string;
          advertiser_user_id: string;
          title: string;
          billing_model: string;
          channel_type: string;
          currency: string;
          budget_total_minor: number;
          budget_spent_minor: number;
        }
      | undefined;

    if (!camp || (camp.advertiser_user_id !== req.user!.id && !ADMIN_ROLES.includes(req.user!.role))) {
      res.status(404).json({ error: 'Campagne introuvable ou accès refusé.' });
      return;
    }

  const worthProfile = db.prepare('SELECT proof_mode, required_proof_level, schedule_preset, max_billable_views_cap FROM worth_campaign_profiles WHERE campaign_id = ?').get(camp.id);

  const agg = db
    .prepare(`
      SELECT
        COUNT(*) as total_proofs,
        SUM(CASE WHEN p.decision_code IN ('A', 'B') THEN 1 ELSE 0 END) as accepted_proofs,
        SUM(CASE WHEN p.decision_code = 'C' THEN 1 ELSE 0 END) as review_proofs,
        SUM(CASE WHEN p.decision_code IN ('D', 'E') THEN 1 ELSE 0 END) as flagged_or_rejected_proofs,
        COALESCE(SUM(CASE WHEN p.decision_code IN ('A', 'B') THEN p.validated_billable_views ELSE 0 END), 0) as total_documented_billable_views,
        COALESCE(MAX(p.declared_views_count), 0) as peak_observed_views
      FROM worth_proofs p
      WHERE p.campaign_id = ?
    `)
    .get(camp.id) as {
    total_proofs: number;
    accepted_proofs: number;
    review_proofs: number;
    flagged_or_rejected_proofs: number;
    total_documented_billable_views: number;
    peak_observed_views: number;
  };

  const p4Row = db
    .prepare(`
      SELECT
        SUM(CASE WHEN event_type = 'click' AND status = 'validated' THEN 1 ELSE 0 END) as clicks,
        SUM(CASE WHEN event_type = 'lead' AND status = 'validated' THEN 1 ELSE 0 END) as leads,
        SUM(CASE WHEN event_type = 'conversion' AND status = 'validated' THEN 1 ELSE 0 END) as conversions
      FROM tracking_events WHERE campaign_id = ?
    `)
    .get(camp.id) as { clicks: number; leads: number; conversions: number };

  const resAgg = db
    .prepare(`
      SELECT COUNT(*) as total_res,
             SUM(CASE WHEN status IN ('published_declared', 'completed') THEN 1 ELSE 0 END) as p1_declared_count,
             COALESCE(SUM(reported_views), 0) as sum_observed_views,
             COALESCE(SUM(verified_views), 0) as sum_p3_verified_views
      FROM reservations WHERE campaign_id = ?
    `)
    .get(camp.id) as { total_res: number; p1_declared_count: number; sum_observed_views: number; sum_p3_verified_views: number };

  // Sanitized general decision summaries without private screenshots or confidential thresholds
  const generalReasons = db
    .prepare(`
      SELECT p.proof_level, p.decision_code, d.public_reason, p.validated_billable_views, p.submitted_at
      FROM worth_proofs p
      JOIN worth_decisions d ON d.proof_id = p.id
      WHERE p.campaign_id = ?
      ORDER BY p.submitted_at DESC LIMIT 20
    `)
    .all(camp.id);

  res.json({
    campaignId: camp.id,
    title: camp.title,
    billingModel: camp.billing_model,
    channelType: camp.channel_type,
    currency: camp.currency,
    worthProfile: worthProfile || null,
    vocabularyPolicy: 'P1_P4_SEPARATED_NO_CERTIFIED_VIEWS_CLAIM',
    levels: {
      p1DeclaredPublications: Number(resAgg?.p1_declared_count || 0),
      p2MediaAuthenticityChecked: Number(agg?.total_proofs || 0),
      p3DocumentedDisplayViews: Number(resAgg?.sum_p3_verified_views || agg?.total_documented_billable_views || 0),
      p3ObservedViewsRaw: Number(resAgg?.sum_observed_views || 0),
      p4VerifiedInteractions: {
        clicks: Number(p4Row?.clicks || 0),
        leads: Number(p4Row?.leads || 0),
        conversions: Number(p4Row?.conversions || 0),
      },
    },
    proofSummary: {
      totalProofs: Number(agg?.total_proofs || 0),
      acceptedProofs: Number(agg?.accepted_proofs || 0),
      reviewProofs: Number(agg?.review_proofs || 0),
      flaggedOrRejectedProofs: Number(agg?.flagged_or_rejected_proofs || 0),
    },
    generalDecisions: generalReasons,
  });
  } catch (err: unknown) {
    res.status(500).json({ error: 'Erreur synthèse campagne Worth.' });
  }
});

// =========================================================================
// ADMIN WORTH CONTROL ROOM (Confidential — ADMIN_ROLES only)
// =========================================================================

worthRouter.get('/admin/control-room/overview', authenticateSession, requireRoles(...ADMIN_ROLES), async (req, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'worth_admin_overview',
      ['worth_proofs', 'worth_proof_analysis', 'worth_cases', 'worth_policy_versions'],
      15_000
    );
    const db = getDb();
  const activePolicy = getActiveWorthPolicy();
  const since24h = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const channelFilter = ['whatsapp_status', 'tiktok', 'youtube'].includes(String(req.query.channel || ''))
    ? String(req.query.channel)
    : null;

  const stats = db
    .prepare(`
      SELECT
        COUNT(*) as total_proofs,
        SUM(CASE WHEN submitted_at >= ? THEN 1 ELSE 0 END) as proofs_24h,
        SUM(CASE WHEN decision_code = 'A' THEN 1 ELSE 0 END) as dec_a,
        SUM(CASE WHEN decision_code = 'B' THEN 1 ELSE 0 END) as dec_b,
        SUM(CASE WHEN decision_code = 'C' THEN 1 ELSE 0 END) as dec_c,
        SUM(CASE WHEN decision_code = 'D' THEN 1 ELSE 0 END) as dec_d,
        SUM(CASE WHEN decision_code = 'E' THEN 1 ELSE 0 END) as dec_e,
        COALESCE(SUM(validated_billable_views), 0) as settled_views
      FROM worth_proofs
      ${channelFilter ? "WHERE COALESCE(channel_type, 'whatsapp_status') = ?" : ''}
    `)
    .get(...(channelFilter ? [since24h, channelFilter] : [since24h])) as Record<string, number>;

  const costRow = db
    .prepare(`
      SELECT
        COALESCE(SUM(pa.external_api_cost_usd), 0) as total_cost_usd,
        COUNT(*) as analyzed_total,
        SUM(CASE WHEN pa.engine_mode = 'local_zero_cost' THEN 1 ELSE 0 END) as local_count,
        SUM(CASE WHEN pa.tamper_verdict IN ('CONFIRMED_MANIPULATION', 'AI_SYNTHESIS_DETECTED') THEN 1 ELSE 0 END) as tamper_alerts_count
      FROM worth_proof_analysis pa
      JOIN worth_proofs p ON p.id = pa.proof_id
      ${channelFilter ? "WHERE COALESCE(p.channel_type, 'whatsapp_status') = ?" : ''}
    `)
    .get(...(channelFilter ? [channelFilter] : [])) as {
    total_cost_usd: number;
    analyzed_total: number;
    local_count: number;
    tamper_alerts_count: number;
  };

  const caseRow = db
    .prepare(`
      SELECT COUNT(*) as open_cases, COALESCE(SUM(held_amount_minor), 0) as held_minor
      FROM worth_cases
      WHERE status IN ('open', 'investigating', 'appealed')
      ${channelFilter ? "AND COALESCE(channel_type, 'whatsapp_status') = ?" : ''}
    `)
    .get(...(channelFilter ? [channelFilter] : [])) as { open_cases: number; held_minor: number };

  const totalProofs = Number(stats.total_proofs || 0);
  const accepted = Number(stats.dec_a || 0) + Number(stats.dec_b || 0);
  const analyzedTotal = Number(costRow?.analyzed_total || 0);
  const localCount = Number(costRow?.local_count || 0);

  res.json({
    channelFilter: channelFilter || 'all',
    totalProofs,
    proofsLast24h: Number(stats.proofs_24h || 0),
    acceptanceRatePercent: totalProofs > 0 ? Math.round((accepted / totalProofs) * 100) : 100,
    openCasesCount: Number(caseRow?.open_cases || 0),
    heldAmountMinor: Number(caseRow?.held_minor || 0),
    settledViewsCount: Number(stats.settled_views || 0),
    tamperAlertsCount: Number(costRow?.tamper_alerts_count || 0),
    totalExternalApiCostUsd: Number((costRow?.total_cost_usd || 0).toFixed(4)),
    localEngineCoveragePercent: analyzedTotal > 0 ? Math.round((localCount / analyzedTotal) * 100) : 100,
    activePolicyVersion: activePolicy.versionCode,
    decisionBreakdown: {
      A: Number(stats.dec_a || 0),
      B: Number(stats.dec_b || 0),
      C: Number(stats.dec_c || 0),
      D: Number(stats.dec_d || 0),
      E: Number(stats.dec_e || 0),
    },
  });
  } catch (err: unknown) {
    res.status(500).json({ error: 'Erreur control room Worth.' });
  }
});

worthRouter.get('/admin/proofs', authenticateSession, requireRoles(...ADMIN_ROLES), async (req, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'worth_admin_proofs',
      ['worth_proofs', 'campaigns', 'publisher_profiles', 'worth_evidence_scores', 'worth_proof_analysis'],
      15_000
    );
    const db = getDb();
    const decision = req.query.decision ? String(req.query.decision).toUpperCase() : null;
    const channelFilter = ['whatsapp_status', 'tiktok', 'youtube'].includes(String(req.query.channel || ''))
      ? String(req.query.channel)
      : null;
    const conditions: string[] = [];
    const params: Array<string> = [];
    if (decision) {
      conditions.push('p.decision_code = ?');
      params.push(decision);
    }
    if (channelFilter) {
      conditions.push("COALESCE(p.channel_type, 'whatsapp_status') = ?");
      params.push(channelFilter);
    }
    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db
      .prepare(`
        SELECT p.*, c.title as campaign_title, c.billing_model, c.currency,
               pp.public_name as publisher_name,
               es.authenticity_score, es.reliability_score, es.views_doc_score, es.verified_interactions_count,
               pa.engine_mode, pa.external_api_cost_usd, pa.tamper_software_detected, pa.watermark_matched_variant,
               pa.manipulation_score, pa.tamper_verdict, pa.ocr_views_extracted, pa.ocr_confidence
        FROM worth_proofs p
        JOIN campaigns c ON c.id = p.campaign_id
        JOIN publisher_profiles pp ON pp.id = p.publisher_id
        LEFT JOIN worth_evidence_scores es ON es.proof_id = p.id
        LEFT JOIN worth_proof_analysis pa ON pa.proof_id = p.id
        ${whereSql}
        ORDER BY p.submitted_at DESC LIMIT 80
      `)
      .all(...params);

    res.json({ proofs: rows });
  } catch (err: unknown) {
    res.status(500).json({ error: 'Erreur liste preuves Worth.' });
  }
});

worthRouter.get('/admin/proofs/:id', authenticateSession, requireRoles(...ADMIN_ROLES), async (req, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'worth_admin_proof_detail',
      [
        'worth_proofs',
        'campaigns',
        'publisher_profiles',
        'worth_proof_analysis',
        'worth_evidence_scores',
        'worth_decisions',
        'worth_counter_observations',
        'worth_risk_signals',
        'worth_fraud_relations',
        'worth_audit_logs',
      ],
      10_000
    );
    const db = getDb();
    const proof = db
      .prepare(`
        SELECT p.*, c.title as campaign_title, c.billing_model, c.currency, pp.public_name as publisher_name
        FROM worth_proofs p
        JOIN campaigns c ON c.id = p.campaign_id
        JOIN publisher_profiles pp ON pp.id = p.publisher_id
        WHERE p.id = ?
      `)
      .get(req.params.id) as Record<string, unknown> | undefined;

    if (!proof) {
      res.status(404).json({ error: 'Preuve WhatsAds introuvable.' });
      return;
    }

    const proofId = String(proof.id);
    const publisherId = String(proof.publisher_id);
    const analysis = db.prepare('SELECT * FROM worth_proof_analysis WHERE proof_id = ?').get(proofId);
    const scores = db.prepare('SELECT * FROM worth_evidence_scores WHERE proof_id = ?').get(proofId);
    const decision = db.prepare('SELECT * FROM worth_decisions WHERE proof_id = ?').get(proofId);
    const observation = db.prepare('SELECT * FROM worth_counter_observations WHERE proof_id = ?').get(proofId);
    const riskSignals = db.prepare('SELECT * FROM worth_risk_signals WHERE proof_id = ?').all(proofId);
    const relations = db
      .prepare('SELECT * FROM worth_fraud_relations WHERE entity_a_id = ? ORDER BY last_seen_at DESC LIMIT 20')
      .all(publisherId);
    const auditLogs = db
      .prepare('SELECT * FROM worth_audit_logs WHERE target_id = ? ORDER BY created_at DESC LIMIT 25')
      .all(proofId);

    res.json({
      proof,
      analysis,
      scores,
      decision,
      observation,
      riskSignals,
      fraudGraphRelations: relations,
      auditLogs,
    });
  } catch (err: unknown) {
    res.status(500).json({ error: 'Erreur détail preuve Worth.' });
  }
});

worthRouter.get('/admin/cases', authenticateSession, requireRoles(...ADMIN_ROLES), async (req, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'worth_admin_cases',
      ['worth_cases', 'campaigns', 'publisher_profiles', 'worth_proofs'],
      15_000
    );
    const db = getDb();
    const status = req.query.status ? String(req.query.status) : null;
    const channelFilter = ['whatsapp_status', 'tiktok', 'youtube'].includes(String(req.query.channel || ''))
      ? String(req.query.channel)
      : null;
    const conditions: string[] = [];
    const params: Array<string> = [];
    if (status) {
      conditions.push('wc.status = ?');
      params.push(status);
    }
    if (channelFilter) {
      conditions.push("COALESCE(wc.channel_type, 'whatsapp_status') = ?");
      params.push(channelFilter);
    }
    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db
      .prepare(`
        SELECT wc.*, c.title as campaign_title, pp.public_name as publisher_name,
               p.decision_code, p.proof_level, p.declared_views_count, p.proof_media_url
        FROM worth_cases wc
        JOIN campaigns c ON c.id = wc.campaign_id
        JOIN publisher_profiles pp ON pp.id = wc.publisher_id
        LEFT JOIN worth_proofs p ON p.id = wc.proof_id
        ${whereSql}
        ORDER BY wc.created_at DESC LIMIT 80
      `)
      .all(...params);

    res.json({ cases: rows });
  } catch (err: unknown) {
    res.status(500).json({ error: 'Erreur dossiers Worth.' });
  }
});

worthRouter.get('/admin/tiktok/overview', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'worth_admin_tiktok',
      [
        'tiktok_connected_accounts',
        'users',
        'agency_clients',
        'tiktok_video_associations',
        'campaigns',
        'publisher_profiles',
        'tiktok_metric_snapshots',
        'worth_decisions',
        'tiktok_fraud_signals',
        'tiktok_attribution_events',
      ],
      15_000
    );
    const db = getDb();
    const accounts = db
      .prepare(`
        SELECT t.id, t.user_id, t.owner_role, t.authorized_client_id, ac.name as authorized_client_name,
               t.tiktok_open_id, t.username, t.display_name, t.scopes_granted,
               t.follower_count, t.video_count, t.token_expires_at, t.status, t.last_synced_at,
               u.full_name as user_full_name, u.email as user_email
        FROM tiktok_connected_accounts t
        JOIN users u ON u.id = t.user_id
        LEFT JOIN agency_clients ac ON ac.id = t.authorized_client_id
        ORDER BY t.updated_at DESC LIMIT 60
      `)
      .all();

    const associations = db
      .prepare(`
        SELECT a.id, a.campaign_id, a.reservation_id, a.publisher_id, a.tiktok_video_id,
               a.video_url, a.title, a.mark_code, a.status, a.created_at,
               c.title as campaign_title, c.billing_model, c.currency,
               pp.public_name as publisher_name,
               (SELECT view_count FROM tiktok_metric_snapshots s WHERE s.association_id = a.id ORDER BY s.captured_at DESC LIMIT 1) as latest_views,
               (SELECT SUM(billable_delta_views) FROM tiktok_metric_snapshots s WHERE s.association_id = a.id) as total_billable_views
        FROM tiktok_video_associations a
        JOIN campaigns c ON c.id = a.campaign_id
        JOIN publisher_profiles pp ON pp.id = a.publisher_id
        ORDER BY a.created_at DESC LIMIT 60
      `)
      .all();

    const snapshots = db
      .prepare(`
        SELECT s.id, s.association_id, s.campaign_id, s.snapshot_window, s.source_type,
               s.view_count, s.like_count, s.comment_count, s.share_count, s.follower_count,
               s.delta_views, s.delta_followers, s.billable_delta_views, s.captured_at,
               c.title as campaign_title, pp.public_name as publisher_name,
               wd.decision_code, wd.proof_level
        FROM tiktok_metric_snapshots s
        JOIN campaigns c ON c.id = s.campaign_id
        JOIN publisher_profiles pp ON pp.id = s.publisher_id
        LEFT JOIN worth_decisions wd ON wd.proof_id = s.proof_id
        ORDER BY s.captured_at DESC LIMIT 60
      `)
      .all();

    const fraudSignals = db
      .prepare(`
        SELECT f.*, c.title as campaign_title, pp.public_name as publisher_name
        FROM tiktok_fraud_signals f
        LEFT JOIN campaigns c ON c.id = f.campaign_id
        LEFT JOIN publisher_profiles pp ON pp.id = f.publisher_id
        ORDER BY f.created_at DESC LIMIT 50
      `)
      .all();

    const attributionEvents = db
      .prepare(`
        SELECT e.*, c.title as campaign_title
        FROM tiktok_attribution_events e
        JOIN campaigns c ON c.id = e.campaign_id
        ORDER BY e.created_at DESC LIMIT 50
      `)
      .all();

    res.json({
      accounts,
      associations,
      snapshots,
      fraudSignals,
      attributionEvents,
    });
  } catch (err: unknown) {
    res.status(500).json({ error: 'Erreur vue admin TikTok.' });
  }
});

worthRouter.post('/admin/cases/:id/actions', authenticateSession, requireRoles(...ADMIN_ROLES), (req: AuthRequest, res) => {
  const { action, note } = req.body ?? {};
  const db = getDb();
  const wc = db
    .prepare(`
      SELECT wc.*, c.advertiser_user_id, c.title as campaign_title, c.billing_model, c.unit_price_minor, c.commission_bps, c.is_admin_sponsored,
             pp.user_id as publisher_user_id, pp.public_name as publisher_name,
             u.phone as publisher_phone, u.email as publisher_email,
             p.declared_views_count
      FROM worth_cases wc
      JOIN campaigns c ON c.id = wc.campaign_id
      JOIN publisher_profiles pp ON pp.id = wc.publisher_id
      JOIN users u ON u.id = pp.user_id
      LEFT JOIN worth_proofs p ON p.id = wc.proof_id
      WHERE wc.id = ?
    `)
    .get(req.params.id) as Record<string, unknown> | undefined;

  if (!wc) {
    res.status(404).json({ error: 'Dossier WhatsAds introuvable.' });
    return;
  }

  const now = new Date().toISOString();
  const safeNote = note ? String(note).slice(0, 500) : '';

  const caseId = String(wc.id);
  const caseProofId = wc.proof_id ? String(wc.proof_id) : null;
  let sentinelPayload: { name: string; phone: string | null; email: string | null; waUrl: string | null } | undefined;

  if (action === 'assign') {
    db.prepare("UPDATE worth_cases SET assigned_admin_id = ?, status = 'investigating', updated_at = ? WHERE id = ?").run(
      req.user!.id,
      now,
      caseId
    );
  } else if (action === 'sentinel_surprise_audit') {
    const rawPhone = wc.publisher_phone ? String(wc.publisher_phone) : '';
    const digits = rawPhone.replace(/[^\d]/g, '');
    const auditText = `Bonjour ${String(wc.publisher_name || '')}, contrôle surprise Sentinelle WhatsAds sur la campagne « ${String(wc.campaign_title || '')} » : veuillez partager une capture immédiate de votre statut en ligne.`;
    const waUrl = digits ? `https://wa.me/${digits}?text=${encodeURIComponent(auditText)}` : null;

    db.prepare("UPDATE worth_cases SET assigned_admin_id = COALESCE(assigned_admin_id, ?), status = 'investigating', resolution_note = ?, updated_at = ? WHERE id = ?").run(
      req.user!.id,
      safeNote || 'Audit Surprise Sentinelle déclenché par l’administration (vérification présence statut en ligne).',
      now,
      caseId
    );

    sentinelPayload = {
      name: String(wc.publisher_name || 'Éditeur'),
      phone: rawPhone || null,
      email: wc.publisher_email ? String(wc.publisher_email) : null,
      waUrl,
    };
  } else if (action === 'request_new_proof') {
    db.prepare("UPDATE worth_cases SET status = 'investigating', resolution_note = ?, updated_at = ? WHERE id = ?").run(
      safeNote || 'Nouvelle capture brute demandée à l’éditeur.',
      now,
      caseId
    );
    sendNotification({
      userId: String(wc.publisher_user_id),
      title: 'Nouvelle capture demandée (WhatsAds)',
      body: safeNote || 'Merci de soumettre une nouvelle capture originale de votre statut avec code session.',
      channel: 'in_app',
      linkView: 'publisher',
    });
  } else if (action === 'validate_release_publisher' || action === 'mark_false_positive') {
    const nextStatus = action === 'mark_false_positive' ? 'false_positive' : 'resolved_valid';
    if (Number(wc.held_amount_minor || 0) > 0) {
      try {
        releaseWorthReservationGains({
          caseId,
          outcome: 'release_publisher',
          advertiserUserId: String(wc.advertiser_user_id),
          publisherUserId: String(wc.publisher_user_id),
          currency: String(wc.currency || 'XOF'),
          amountMinor: Number(wc.held_amount_minor),
          actorUserId: req.user!.id,
        });
      } catch {}
    }

    if (caseProofId) {
      db.prepare("UPDATE worth_proofs SET decision_code = 'A', proof_level = 'P3' WHERE id = ?").run(caseProofId);
      db.prepare("UPDATE worth_decisions SET decision_code = 'A', proof_level = 'P3', public_reason = ?, decided_by = ?, decided_at = ? WHERE proof_id = ?").run(
        'Validé après revue humaine WhatsAds.',
        req.user!.id,
        now,
        caseProofId
      );

      // If CPV/CPM proof had 0 settled so far, settle incrementally respecting collective cap
      const viewsCount = Number(wc.declared_views_count || 0);
      const bm = String(wc.billing_model || '').toUpperCase();
      if ((bm === 'CPV' || bm === 'CPM') && viewsCount > 0 && wc.reservation_id) {
        const collectiveState = getCampaignCollectiveGoalState(
          String(wc.campaign_id),
          wc.publisher_id ? String(wc.publisher_id) : undefined
        );
        const cappedViews =
          collectiveState && collectiveState.maxBillableViewsNowForPublisher !== null
            ? Math.min(viewsCount, collectiveState.maxBillableViewsNowForPublisher)
            : viewsCount;
        const unitP = Math.max(1, Number(wc.unit_price_minor || (bm === 'CPV' ? 1 : 1000)));
        const rawGross = bm === 'CPV' ? cappedViews * unitP : Math.round((cappedViews * unitP) / 1000);
        const escrowSnap = getCampaignEscrowBreakdown(String(wc.campaign_id));
        const escrowMax = escrowSnap ? escrowSnap.escrowRemainingMinor : rawGross;
        const capByCollective = collectiveState
          ? Math.min(rawGross, collectiveState.maxBillableBudgetNowForPublisherMinor)
          : rawGross;
        const gross = Number(wc.is_admin_sponsored || 0) === 1 ? rawGross : Math.min(capByCollective, escrowMax);
        if (gross > 0) {
          try {
            settleWorthDocumentedViews({
              proofId: `${caseProofId}_manual_release`,
              campaignId: String(wc.campaign_id),
              reservationId: String(wc.reservation_id),
              advertiserUserId: String(wc.advertiser_user_id),
              publisherUserId: String(wc.publisher_user_id),
              currency: String(wc.currency || 'XOF'),
              grossSpendMinor: gross,
              commissionBps: Number(wc.commission_bps || 1500),
              isAdminSponsored: Number(wc.is_admin_sponsored || 0) === 1,
            });
            checkAndAutoCloseCampaignIfGoalReached(String(wc.campaign_id));
          } catch {}
        }
      }
    }

    db.prepare('UPDATE worth_cases SET status = ?, resolution_note = ?, resolved_at = ?, updated_at = ? WHERE id = ?').run(
      nextStatus,
      safeNote || 'Faux positif / preuve validée après revue humaine.',
      now,
      now,
      caseId
    );
    try {
      reconcileStoppedCampaignEscrow(String(wc.campaign_id));
    } catch {}
  } else if (action === 'reject_refund_advertiser') {
    if (Number(wc.held_amount_minor || 0) > 0) {
      try {
        releaseWorthReservationGains({
          caseId,
          outcome: 'refund_advertiser',
          advertiserUserId: String(wc.advertiser_user_id),
          publisherUserId: String(wc.publisher_user_id),
          currency: String(wc.currency || 'XOF'),
          amountMinor: Number(wc.held_amount_minor),
          actorUserId: req.user!.id,
        });
      } catch {}
    }
    if (caseProofId) {
      db.prepare("UPDATE worth_proofs SET decision_code = 'E', proof_level = 'P1' WHERE id = ?").run(caseProofId);
      db.prepare("UPDATE worth_decisions SET decision_code = 'E', proof_level = 'P1', public_reason = ?, decided_by = ?, decided_at = ? WHERE proof_id = ?").run(
        safeNote || 'Preuve définitivement rejetée après revue conformité WhatsAds.',
        req.user!.id,
        now,
        caseProofId
      );
    }
    db.prepare("UPDATE worth_cases SET status = 'resolved_rejected', resolution_note = ?, resolved_at = ?, updated_at = ? WHERE id = ?").run(
      safeNote || 'Rejet confirmé · fonds protégés restitués.',
      now,
      now,
      caseId
    );
    try {
      reconcileStoppedCampaignEscrow(String(wc.campaign_id));
    } catch {}
  } else {
    res.status(400).json({ error: 'Action dossier WhatsAds inconnue.' });
    return;
  }

  logWorthAudit({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    action: `WORTH_CASE_${String(action).toUpperCase()}`,
    targetType: 'worth_case',
    targetId: String(wc.id),
    details: { note: safeNote },
  });

  schedulePostgresTablesSync(
    [
      'worth_cases',
      'worth_proofs',
      'worth_decisions',
      'worth_audit_logs',
      'reservations',
      'campaigns',
      'wallets',
      'ledger_transactions',
      'ledger_entries',
      'notifications',
    ],
    200
  );
  invalidatePublicTrustCache();
  res.json({ updated: true, caseId: wc.id, action, ...(sentinelPayload ? { publisherContact: sentinelPayload } : {}) });
});

worthRouter.get('/admin/policies', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase('worth_policies', ['worth_policy_versions'], 15_000);
    res.json({
      activePolicy: getActiveWorthPolicy(),
      versions: listWorthPolicies(),
      officialWhatsappNumber: getPublicSiteConfig().contactWhatsapp || '',
    });
  } catch (err: unknown) {
    res.status(500).json({ error: 'Erreur chargement politiques Worth.' });
  }
});

worthRouter.post('/admin/sentinel-number', authenticateSession, requireRoles(...ADMIN_ROLES), (req: AuthRequest, res) => {
  try {
    const rawNumber = String(req.body?.officialWhatsappNumber ?? req.body?.sentinelWhatsappNumber ?? '').trim();
    if (rawNumber) {
      saveAdminSiteSettings({ contactWhatsapp: rawNumber });
      invalidateDynamicConfigCache(['system_settings']);
    }
    const updated = getPublicSiteConfig();
    logWorthAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'SENTINEL_WHATSAPP_NUMBER_UPDATED',
      targetType: 'system_settings',
      details: { officialWhatsappNumber: updated.contactWhatsapp },
    });
    schedulePostgresTablesSync(['system_settings', 'worth_audit_logs'], 200);
    res.json({ ok: true, officialWhatsappNumber: updated.contactWhatsapp });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur mise à jour numéro Sentinelle.' });
  }
});

worthRouter.post('/admin/policies', authenticateSession, requireRoles(...ADMIN_ROLES), (req: AuthRequest, res) => {
  try {
    const { title, rules, activate, officialWhatsappNumber, sentinelWhatsappNumber } = req.body ?? {};
    const candidateNumber = officialWhatsappNumber ?? sentinelWhatsappNumber;
    if (typeof candidateNumber === 'string' && candidateNumber.trim()) {
      saveAdminSiteSettings({ contactWhatsapp: candidateNumber.trim() });
      invalidateDynamicConfigCache(['system_settings']);
    }
    const created = createWorthPolicyVersion({
      title: String(title || 'Politique WhatsAds personnalisée'),
      rules: (rules && typeof rules === 'object' ? rules : {}) as Record<string, unknown>,
      actorUserId: req.user!.id,
      activate: activate !== false,
    });
    schedulePostgresTablesSync(['worth_policy_versions', 'system_settings', 'worth_audit_logs'], 200);
    res.status(201).json({
      ...created,
      officialWhatsappNumber: getPublicSiteConfig().contactWhatsapp || '',
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur création politique WhatsAds.' });
  }
});

worthRouter.post('/admin/policies/:version/rollback', authenticateSession, requireRoles(...ADMIN_ROLES), (req: AuthRequest, res) => {
  try {
    const rolled = rollbackWorthPolicyVersion(req.params.version, req.user!.id);
    schedulePostgresTablesSync(['worth_policy_versions', 'worth_audit_logs'], 200);
    res.json({ rolledBack: true, activePolicy: rolled });
  } catch (err: unknown) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Version introuvable.' });
  }
});

worthRouter.post('/admin/robustness-lab', authenticateSession, requireRoles(...ADMIN_ROLES), (req: AuthRequest, res) => {
  const report = runWatermarkRobustnessLab(req.user!.id);
  schedulePostgresTablesSync(['worth_audit_logs'], 200);
  res.json(report);
});

worthRouter.post('/admin/verification-sweep', authenticateSession, requireRoles(...ADMIN_ROLES), (req: AuthRequest, res) => {
  const result = runAutoVerifiedBadgeSweep();
  logWorthAudit({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    action: 'AUTO_VERIFICATION_SWEEP_EXECUTED',
    targetType: 'publisher_profiles',
    details: result as unknown as Record<string, unknown>,
  });
  schedulePostgresTablesSync(['publisher_profiles', 'worth_audit_logs'], 200);
  invalidatePublicTrustCache();
  res.json(result);
});

worthRouter.get('/admin/audit-logs', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('worth_audit_logs', ['worth_audit_logs'], 15_000);
    const db = getDb();
    const logs = db
      .prepare('SELECT * FROM worth_audit_logs ORDER BY created_at DESC LIMIT 100')
      .all();
    res.json({ logs });
  } catch (err: unknown) {
    res.status(500).json({ error: 'Erreur journaux audit Worth.' });
  }
});
