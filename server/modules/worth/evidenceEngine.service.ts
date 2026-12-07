import { randomUUID } from 'node:crypto';
import { getDb, withTransaction } from '../../db/client.ts';
import { getActiveWorthPolicy, logWorthAudit } from './policy.service.ts';
import { hashSensitiveToken } from './crypto.service.ts';
import { dhashSimilarity } from './pngForensics.ts';
import { analyzeProofMedia } from './vision.service.ts';
import {
  getCampaignEscrowBreakdown,
  holdWorthReservationGains,
  settleWorthDocumentedViews,
} from '../finance/ledger.service.ts';
import { sendNotification } from '../notifications/notifications.service.ts';
import { dispatchForensicsSignal } from './signalBus.service.ts';
import {
  checkAndAutoCloseCampaignIfGoalReached,
  getCampaignCollectiveGoalState,
  reconcileStoppedCampaignEscrow,
} from '../campaigns/collectiveGoal.service.ts';
import {
  computeWeightedViewsSettlement,
  extractTargetCountriesFromCampaign,
  resolveMultiCountryRateSchedule,
  resolvePublisherRealityProfile,
} from '../finance/multiCountryPricing.service.ts';
import { recordForensicIncident } from '../security/forensicDossier.service.ts';
import type { WorthDecisionCode, WorthProofLevel } from '../../../src/types/whatsads.ts';

function upsertFraudRelation(
  entityAType: string,
  entityAId: string,
  entityBType: string,
  entityBId: string,
  relationType: string
) {
  if (!entityAId || !entityBId) return;
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO worth_fraud_relations (
      id, entity_a_type, entity_a_id, entity_b_type, entity_b_id, relation_type, weight, first_seen_at, last_seen_at
    ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
    ON CONFLICT(entity_a_type, entity_a_id, entity_b_type, entity_b_id, relation_type)
    DO UPDATE SET weight = weight + 1, last_seen_at = excluded.last_seen_at
  `).run(randomUUID(), entityAType, entityAId, entityBType, entityBId, relationType, now, now);
}

export async function submitAndEvaluateWorthProof(params: {
  publisherUserId: string;
  publisherId: string;
  campaignId: string;
  reservationId: string;
  sessionId?: string | null;
  challengeCode?: string | null;
  captureType: 'NATIVE_VIDEO' | 'SCREENSHOT_PRIMARY' | 'MANUAL_OBSERVED';
  declaredViewsCount: number;
  mediaBuffer: Buffer;
  fileName?: string;
  mimeType?: string;
  proofMediaUrl?: string | null;
  mediaAssetId?: string | null;
  clientSha256?: string | null;
  clientFileLastModifiedMs?: number | null;
  clientTimezoneOffsetMinutes?: number | null;
  ipAddress?: string;
  deviceFingerprint?: string;
  clientEdgeHints?: {
    sharpness?: number;
    creativeHistogramMatch?: number;
    detectedBottomCounterBand?: boolean;
    viewportAspectRatio?: number;
  } | null;
}) {
  const db = getDb();
  const policy = getActiveWorthPolicy();
  const now = new Date().toISOString();

  // 1. Validate campaign & reservation ownership
  const resRow = db
    .prepare(`
      SELECT r.id, r.campaign_id, r.publisher_id, r.allocated_budget_minor, r.reported_views, r.verified_views, r.status, r.created_at as reservation_created_at,
             c.advertiser_user_id, c.title as campaign_title, c.billing_model, c.channel_type, c.currency,
             c.country_code, c.creative_json, c.targeting_json, c.country_rates_json,
             c.unit_price_minor, c.commission_bps, c.budget_total_minor, c.budget_spent_minor, c.is_admin_sponsored
      FROM reservations r
      JOIN campaigns c ON c.id = r.campaign_id
      WHERE r.id = ? AND r.campaign_id = ? AND r.publisher_id = ?
    `)
    .get(params.reservationId, params.campaignId, params.publisherId) as
    | {
        id: string;
        campaign_id: string;
        publisher_id: string;
        allocated_budget_minor: number;
        reported_views: number;
        verified_views: number;
        status: string;
        reservation_created_at: string;
        advertiser_user_id: string;
        campaign_title: string;
        billing_model: string;
        channel_type: string;
        currency: string;
        country_code: string;
        creative_json: string | null;
        targeting_json: string | null;
        country_rates_json: string | null;
        unit_price_minor: number;
        commission_bps: number;
        budget_total_minor: number;
        budget_spent_minor: number;
        is_admin_sponsored: number;
      }
    | undefined;

  if (!resRow) {
    throw new Error('Réservation introuvable pour cet éditeur et cette campagne.');
  }

  const worthProfile = db
    .prepare('SELECT * FROM worth_campaign_profiles WHERE campaign_id = ?')
    .get(params.campaignId) as
    | {
        max_billable_views_cap: number | null;
        min_authenticity_score: number;
        required_proof_level: string;
        escrow_hold_hours: number;
      }
    | undefined;

  // 2. Single-use anti-replay Challenge check + Scheduled Window Persistence Lock
  let challengeRow:
    | { id: string; session_id: string; challenge_code: string; expires_at: string; status: string; created_at: string }
    | undefined;
  let challengeValid = false;
  if (params.challengeCode) {
    challengeRow = db
      .prepare('SELECT id, session_id, challenge_code, expires_at, status, created_at FROM worth_challenges WHERE challenge_code = ? AND publisher_id = ?')
      .get(params.challengeCode.trim(), params.publisherId) as
      | { id: string; session_id: string; challenge_code: string; expires_at: string; status: string; created_at: string }
      | undefined;

    if (challengeRow) {
      const notExpired = new Date(challengeRow.expires_at).getTime() >= Date.now();
      if (challengeRow.status === 'issued' && notExpired) {
        challengeValid = true;
      }
    }
  }

  const targetSessionId = params.sessionId || challengeRow?.session_id || null;
  if (targetSessionId && policy.rules.enforceSessionScheduleWindow !== false) {
    const sessRow = db
      .prepare('SELECT sequence_index, window_label, scheduled_after FROM worth_proof_sessions WHERE id = ? AND publisher_id = ?')
      .get(targetSessionId, params.publisherId) as
      | { sequence_index: number; window_label: string; scheduled_after: string }
      | undefined;
    if (
      sessRow &&
      Number(sessRow.sequence_index || 1) > 1 &&
      sessRow.scheduled_after &&
      new Date(sessRow.scheduled_after).getTime() > Date.now()
    ) {
      const unlockFormatted = new Date(sessRow.scheduled_after).toLocaleString('fr-FR', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
      throw new Error(
        `Créneau « ${sessRow.window_label} » encore verrouillé : le dépôt ouvrira le ${unlockFormatted} pour vérifier le maintien du statut en ligne.`
      );
    }
  }

  // 3. Retrieve publisher variant & watermark if generated
  const variant = db
    .prepare('SELECT watermark_id, dhash_hex FROM worth_media_variants WHERE campaign_id = ? AND publisher_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(params.campaignId, params.publisherId) as { watermark_id: string; dhash_hex: string } | undefined;

  // 4. Execute $0 Local Vision + Binary Forensics Pipeline
  const analysis = await analyzeProofMedia({
    buffer: params.mediaBuffer,
    declaredFileName: params.fileName,
    declaredMimeType: params.mimeType,
    clientSha256: params.clientSha256,
    declaredViewsCount: params.declaredViewsCount,
    expectedWatermarkCode: variant?.watermark_id ?? null,
    variantDhashHex: variant?.dhash_hex ?? null,
    challengeCode: challengeValid ? params.challengeCode : null,
    challengeIssuedAt: challengeRow?.created_at ?? null,
    clientFileLastModifiedMs: params.clientFileLastModifiedMs ?? null,
    clientTimezoneOffsetMinutes: params.clientTimezoneOffsetMinutes ?? null,
    clientEdgeHints: params.clientEdgeHints,
  });

  // 5. Fraud Graph & Multi-Signal Anomaly Detection (never flag on a single isolated signal)
  const ipHash = params.ipAddress ? hashSensitiveToken(params.ipAddress) : 'unknown_ip';
  const deviceHash = params.deviceFingerprint ? hashSensitiveToken(params.deviceFingerprint) : 'unknown_device';

  upsertFraudRelation('publisher', params.publisherId, 'device', deviceHash, 'USES_DEVICE');
  upsertFraudRelation('publisher', params.publisherId, 'ip_hash', ipHash, 'SUBMITS_FROM_IP');
  upsertFraudRelation('publisher', params.publisherId, 'sha256', analysis.serverSha256, 'SUBMITTED_FILE');
  if (analysis.dhashHex) {
    upsertFraudRelation('publisher', params.publisherId, 'dhash', analysis.dhashHex, 'SUBMITTED_DHASH');
  }

  const riskSignals: Array<{ code: string; severity: 'low' | 'medium' | 'high' | 'critical'; weight: number; description: string }> = [];

  // Signal A: Exact SHA-256 duplicate across OTHER publishers or OTHER campaigns (replay attack)
  const exactDuplicate = db
    .prepare('SELECT id, publisher_id, campaign_id FROM worth_proofs WHERE server_sha256 = ? AND (publisher_id != ? OR campaign_id != ?) LIMIT 1')
    .get(analysis.serverSha256, params.publisherId, params.campaignId) as
    | { id: string; publisher_id: string; campaign_id: string }
    | undefined;
  if (exactDuplicate) {
    riskSignals.push({
      code: 'EXACT_HASH_REPLAY_CROSS_CAMPAIGN',
      severity: 'critical',
      weight: 55,
      description: 'Fichier binaire identique (SHA-256) déjà soumis sur une autre campagne ou par un autre compte.',
    });
  }

  // Signal B: Near-duplicate perceptual dHash across other publishers
  if (analysis.dhashHex) {
    const recentOtherProofs = db
      .prepare('SELECT id, publisher_id, dhash_hex FROM worth_proofs WHERE publisher_id != ? AND dhash_hex IS NOT NULL ORDER BY submitted_at DESC LIMIT 120')
      .all(params.publisherId) as Array<{ id: string; publisher_id: string; dhash_hex: string }>;
    for (const op of recentOtherProofs) {
      if (dhashSimilarity(analysis.dhashHex, op.dhash_hex) >= 0.94) {
        riskSignals.push({
          code: 'PERCEPTUAL_NEAR_DUPLICATE_CROSS_PUBLISHER',
          severity: 'high',
          weight: 42,
          description: 'Capture visuellement quasi-identique détectée chez un autre éditeur.',
        });
        break;
      }
    }
  }

  // Signal C: Editing software signature, AI synthesis, ELA splice, or Deep Forensics manipulation
  if (analysis.tamperSoftwareDetected) {
    riskSignals.push({
      code: 'EDITING_SOFTWARE_TAG_DETECTED',
      severity: 'critical',
      weight: 50,
      description: `Signature logicielle de retouche détectée dans le fichier brut (${analysis.tamperSoftwareDetected}).`,
    });
  }

  if (analysis.tamperVerdict === 'AI_SYNTHESIS_DETECTED') {
    riskSignals.push({
      code: 'AI_SYNTHESIS_OR_GENERATIVE_MEDIA',
      severity: 'critical',
      weight: 62,
      description: 'Marqueur ou motif synthétique d’image générée par IA détecté dans la capture.',
    });
  } else if (analysis.tamperVerdict === 'CONFIRMED_MANIPULATION' && !analysis.tamperSoftwareDetected) {
    riskSignals.push({
      code: 'DEEP_FORENSICS_TAMPER_CONFIRMED',
      severity: 'critical',
      weight: 55,
      description: `Altération numérique détectée par analyse Forensics (${analysis.manipulationScore}/100 : ${analysis.forensicsFlags.join(', ')}).`,
    });
  } else if (analysis.tamperVerdict === 'SUSPECT_EDIT') {
    riskSignals.push({
      code: 'DEEP_FORENSICS_SUSPECT_EDIT',
      severity: 'high',
      weight: 28,
      description: `Anomalie suspecte détectée sur la capture (${analysis.manipulationScore}/100 : ${analysis.forensicsFlags.join(', ')}).`,
    });
  }

  if (analysis.forensicsFlags.includes('OCR_DECLARED_VIEWS_MISMATCH')) {
    const severeMismatch =
      analysis.ocrViewsExtracted !== null &&
      params.declaredViewsCount > analysis.ocrViewsExtracted * 2 + 25;
    riskSignals.push({
      code: 'OCR_DECLARED_VIEWS_MISMATCH',
      severity: severeMismatch ? 'critical' : 'high',
      weight: severeMismatch ? 52 : 30,
      description: `Écart critique entre vues lues par OCR local (${analysis.ocrViewsExtracted}) et vues déclarées (${params.declaredViewsCount}).`,
    });
  }

  // Signal D: Challenge replay or expiration
  if (params.challengeCode && !challengeValid) {
    riskSignals.push({
      code: 'CHALLENGE_EXPIRED_OR_REPLAYED',
      severity: 'medium',
      weight: 18,
      description: 'Code session de capture expiré ou déjà utilisé.',
    });
  }

  // Signal E: Monotonicity check on reservation counter observations
  const prevObs = db
    .prepare('SELECT MAX(observed_count) as max_obs FROM worth_counter_observations WHERE reservation_id = ?')
    .get(params.reservationId) as { max_obs: number | null } | undefined;
  const previousCount = Math.max(Number(prevObs?.max_obs || 0), Number(resRow.verified_views || 0));
  const observedCount = analysis.ocrViewsExtracted ?? params.declaredViewsCount;
  const rawDelta = Math.max(0, observedCount - previousCount);
  const monotonyValid = observedCount >= previousCount;
  if (!monotonyValid) {
    riskSignals.push({
      code: 'NON_MONOTONIC_COUNTER_REGRESSION',
      severity: 'high',
      weight: 28,
      description: `Compteur observé (${observedCount}) inférieur au relevé précédent (${previousCount}).`,
    });
  }

  const billingUpperPre = String(resRow.billing_model || '').toUpperCase();
  const isViewSettlementModel = billingUpperPre === 'CPV' || billingUpperPre === 'CPM';
  const ocrUnreadableForBilling =
    analysis.ocrViewsExtracted === null && isViewSettlementModel && params.declaredViewsCount > 0;
  if (ocrUnreadableForBilling) {
    riskSignals.push({
      code: 'OCR_VIEW_COUNT_UNREADABLE',
      severity: 'medium',
      weight: 16,
      description: 'Le compteur de vues n’a pas pu être lu automatiquement par OCR ; validation manuelle requise avant règlement.',
    });
  }

  // Signal F: Real verified interactions coherence + Sonde GPS temporal persistence
  const interactionsRow = db
    .prepare(`
      SELECT COUNT(*) as cnt,
             MIN(created_at) as first_click_at,
             MAX(created_at) as last_click_at
      FROM tracking_events
      WHERE campaign_id = ? AND publisher_id = ? AND status = 'validated' AND event_type IN ('click', 'lead', 'conversion')
    `)
    .get(params.campaignId, params.publisherId) as {
    cnt: number;
    first_click_at: string | null;
    last_click_at: string | null;
  };
  const verifiedInteractionsCount = Number(interactionsRow?.cnt || 0);
  const ratioViewsPerClick = verifiedInteractionsCount > 0 ? observedCount / verifiedInteractionsCount : observedCount;
  if (observedCount > 2500 && verifiedInteractionsCount === 0 && ratioViewsPerClick > policy.rules.maxViewsToClicksRatioAnomaly) {
    riskSignals.push({
      code: 'VIEWS_TO_INTERACTION_IMBALANCE',
      severity: 'medium',
      weight: 14,
      description: 'Volume de vues élevé sans aucune interaction Tracking WhatsAds corrélée (signal faible non bloquant seul).',
    });
  }

  // Signal G: Shared device cluster across > 3 distinct publishers
  const sharedDevicePubs = db
    .prepare("SELECT COUNT(DISTINCT entity_a_id) as cnt FROM worth_fraud_relations WHERE entity_b_type = 'device' AND entity_b_id = ?")
    .get(deviceHash) as { cnt: number };
  if (deviceHash !== 'unknown_device' && Number(sharedDevicePubs?.cnt || 0) >= 4) {
    riskSignals.push({
      code: 'SHARED_DEVICE_CLUSTER',
      severity: 'medium',
      weight: 18,
      description: 'Appareil partagé entre au moins 4 comptes éditeurs distincts.',
    });
  }

  // Signal H: Sonde GPS Temporal Persistence — burst clicks concentrated at launch followed by long silence
  if (
    policy.rules.enableTemporalPersistenceProbe !== false &&
    verifiedInteractionsCount >= 3 &&
    observedCount >= 300 &&
    interactionsRow.first_click_at &&
    interactionsRow.last_click_at
  ) {
    const firstClickMs = Date.parse(interactionsRow.first_click_at);
    const lastClickMs = Date.parse(interactionsRow.last_click_at);
    if (Number.isFinite(firstClickMs) && Number.isFinite(lastClickMs)) {
      const clickSpanMs = Math.max(0, lastClickMs - firstClickMs);
      const silenceSinceLastClickMs = Date.now() - lastClickMs;
      const reservationAgeMs = resRow.reservation_created_at
        ? Date.now() - Date.parse(resRow.reservation_created_at)
        : silenceSinceLastClickMs;
      if (
        clickSpanMs <= 20 * 60_000 &&
        silenceSinceLastClickMs >= 10 * 3600_000 &&
        reservationAgeMs >= 10 * 3600_000
      ) {
        riskSignals.push({
          code: 'SHORT_LIVED_CLICK_BURST',
          severity: 'high',
          weight: 30,
          description:
            '100 % des clics Sonde GPS concentrés en moins de 20 min suivis de plus de 10 h de silence complet (suspicion de suppression anticipée du statut).',
        });
      }
    }
  }

  // Signal I: Capture freshness & phone clock coherence
  if (analysis.forensicsFlags.includes('CAPTURE_OLDER_THAN_CHALLENGE')) {
    riskSignals.push({
      code: 'CAPTURE_OLDER_THAN_CHALLENGE',
      severity: 'high',
      weight: 32,
      description: 'Capture horodatée avant la génération du code session éphémère (suspicion de capture prise tôt avant suppression).',
    });
  } else if (analysis.forensicsFlags.includes('CAPTURE_CLOCK_MISMATCH')) {
    riskSignals.push({
      code: 'CAPTURE_CLOCK_MISMATCH',
      severity: 'high',
      weight: 28,
      description: 'L’heure affichée en barre d’état de la capture ne concorde pas avec l’heure locale du dépôt.',
    });
  } else if (analysis.forensicsFlags.includes('CAPTURE_STALE_AGE_EXCEEDED')) {
    riskSignals.push({
      code: 'CAPTURE_STALE_AGE_EXCEEDED',
      severity: 'high',
      weight: 26,
      description: `Capture plus ancienne que le délai maximal autorisé (${policy.rules.maxCaptureAgeMinutes || 20} min).`,
    });
  }

  // 6. Compute the 3 SEPARATED WORTH scores
  const totalRiskPenalty = riskSignals.reduce((s, sig) => s + sig.weight, 0);

  let authenticityScore = 62;
  if (analysis.magicBytesValid) authenticityScore += 14;
  if (analysis.clientSha256Matched) authenticityScore += 6;
  if (!analysis.tamperSoftwareDetected) authenticityScore += 10;
  if (challengeValid) authenticityScore += 6;
  if (analysis.watermarkMatchedVariant) authenticityScore += 12;
  else if (resRow.channel_type === 'tiktok' || resRow.channel_type === 'youtube') authenticityScore += 6;
  else if (analysis.creativeSimilarityScore >= policy.rules.minCreativeSimilarity) authenticityScore += 6;
  if (params.captureType === 'NATIVE_VIDEO') authenticityScore += 6;
  authenticityScore = Math.max(0, Math.min(100, authenticityScore - Math.round(totalRiskPenalty * 0.85)));

  const pubProfile = db
    .prepare('SELECT trust_score FROM publisher_profiles WHERE id = ?')
    .get(params.publisherId) as { trust_score: number } | undefined;
  let reliabilityScore = Number(pubProfile?.trust_score || 55);
  if (verifiedInteractionsCount > 0) reliabilityScore = Math.min(100, reliabilityScore + 8);
  if (totalRiskPenalty >= 40) reliabilityScore = Math.max(10, reliabilityScore - 18);

  let viewsDocScore = 50;
  if (analysis.ocrViewsExtracted !== null && observedCount > 0) viewsDocScore += 22;
  if (monotonyValid) viewsDocScore += 12;
  if (analysis.sharpnessScore >= policy.rules.minSharpnessScore) viewsDocScore += 10;
  if (challengeValid) viewsDocScore += 6;
  if (params.captureType === 'MANUAL_OBSERVED') viewsDocScore = Math.min(viewsDocScore, 52);
  viewsDocScore = Math.max(0, Math.min(100, viewsDocScore - Math.round(totalRiskPenalty * 0.6)));

  // 7. Determine Decision A / B / C / D / E & Proof Level P1 / P2 / P3 / P4
  const criticalCount = riskSignals.filter((s) => s.severity === 'critical').length;
  const highCount = riskSignals.filter((s) => s.severity === 'high').length;
  const hasTemporalHoldSignal = riskSignals.some((s) =>
    ['SHORT_LIVED_CLICK_BURST', 'CAPTURE_OLDER_THAN_CHALLENGE', 'CAPTURE_CLOCK_MISMATCH', 'CAPTURE_STALE_AGE_EXCEEDED'].includes(s.code)
  );
  const minAuth = worthProfile?.min_authenticity_score || policy.rules.minAuthenticityDecisionA;

  let decisionCode: WorthDecisionCode = 'C';
  let proofLevel: WorthProofLevel = 'P2';
  let publicReason = 'Preuve en cours d’examen complémentaire.';
  let internalReason = `Auth=${authenticityScore}, ViewsDoc=${viewsDocScore}, Manip=${analysis.manipulationScore}, Penalty=${totalRiskPenalty}`;
  let billableViews = 0;

  if (
    criticalCount > 0 ||
    !analysis.magicBytesValid ||
    authenticityScore < 42 ||
    analysis.tamperVerdict === 'CONFIRMED_MANIPULATION' ||
    analysis.tamperVerdict === 'AI_SYNTHESIS_DETECTED' ||
    analysis.manipulationScore >= 58
  ) {
    decisionCode = 'E';
    proofLevel = 'P1';
    publicReason = 'Preuve non retenue : capture altérée, non originale ou écart de compteur détecté.';
    internalReason = `Decision E: critical=${criticalCount}, tamper=${analysis.tamperVerdict}(${analysis.manipulationScore}), auth=${authenticityScore}`;
  } else if (
    highCount >= 2 ||
    hasTemporalHoldSignal ||
    (highCount === 1 && authenticityScore < policy.rules.minAuthenticityDecisionC)
  ) {
    decisionCode = 'D';
    proofLevel = 'P1';
    publicReason = 'Preuve placée en vérification complémentaire (droit de recours ouvert).';
    internalReason = `Decision D hold: high=${highCount}, temporal=${hasTemporalHoldSignal}, auth=${authenticityScore}, signals=${riskSignals.map((s) => s.code).join(',')}`;
  } else {
    const alreadyVerifiedViews = Number(resRow.verified_views || 0);
    const candidateViewsA = monotonyValid ? Math.max(0, observedCount - alreadyVerifiedViews) : rawDelta;
    const candidateViewsB = monotonyValid
      ? Math.max(0, Math.floor(observedCount * 0.85) - alreadyVerifiedViews)
      : Math.floor(rawDelta * 0.85);

    if (
      !ocrUnreadableForBilling &&
      authenticityScore >= Math.min(minAuth, policy.rules.minAuthenticityDecisionA) &&
      viewsDocScore >= policy.rules.minViewsDocDecisionA &&
      params.captureType !== 'MANUAL_OBSERVED'
    ) {
      decisionCode = 'A';
      proofLevel = verifiedInteractionsCount > 0 ? 'P4' : 'P3';
      billableViews = candidateViewsA;
      publicReason =
        verifiedInteractionsCount > 0
          ? 'Affichage documenté validé (P3) avec interactions Tracking WhatsAds vérifiées (P4).'
          : 'Affichage documenté validé par WhatsAds Proof Intelligence (P3).';
    } else if (
      !ocrUnreadableForBilling &&
      authenticityScore >= policy.rules.minAuthenticityDecisionB &&
      viewsDocScore >= policy.rules.minViewsDocDecisionB &&
      params.captureType !== 'MANUAL_OBSERVED'
    ) {
      decisionCode = 'B';
      proofLevel = 'P3';
      // Conservative cap on Decision B (85% of observed total net of prior verified views)
      billableViews = candidateViewsB;
      publicReason = 'Affichage documenté validé avec plafonnement prudent (Décision B — P3).';
    } else {
      decisionCode = 'C';
      proofLevel = 'P2';
      publicReason =
        'Capture recevable au niveau P2 mais insuffisante pour facturer les vues : soumettez une nouvelle capture nette avec compteur visible.';
    }
  }

  // Apply collective campaign goal & temporary multi-publisher solidarity share across ALL channels
  const collectiveState = getCampaignCollectiveGoalState(params.campaignId, params.publisherId);
  const canSettleStoppingReservation =
    collectiveState?.status === 'stopping' &&
    ['accepted', 'published_declared', 'disputed'].includes(resRow.status);
  if (collectiveState && collectiveState.status !== 'active' && !canSettleStoppingReservation && (decisionCode === 'A' || decisionCode === 'B')) {
    billableViews = 0;
    publicReason = 'Campagne déjà clôturée ou arrêtée.';
  } else if (collectiveState && billableViews > 0) {
    if (collectiveState.maxBillableViewsNowForPublisher !== null && billableViews > collectiveState.maxBillableViewsNowForPublisher) {
      billableViews = collectiveState.maxBillableViewsNowForPublisher;
      if (collectiveState.solidarityHoldActive) {
        publicReason = `${publicReason} Partage équitable multi-éditeurs actif (${Math.round(collectiveState.solidarityRatio * 100)}% temporaire pendant encore ${collectiveState.graceHoursRemaining}h) : le solde restant pourra compléter jusqu’à la clôture à ${collectiveState.targetViews.toLocaleString('fr-FR')} vues.`;
      } else if (collectiveState.remainingViews !== null && collectiveState.remainingViews <= billableViews) {
        publicReason = `${publicReason} Objectif collectif de ${collectiveState.targetViews.toLocaleString('fr-FR')} vues atteint : clôture automatique de la campagne.`;
      }
    }
  } else if (worthProfile?.max_billable_views_cap && billableViews > 0) {
    const remainingCap = Math.max(0, worthProfile.max_billable_views_cap - Number(resRow.verified_views || 0));
    billableViews = Math.min(billableViews, remainingCap);
  }

  // 8. Calculate Settlement on CPV or CPM across all supported channels
  const billingUpper = String(resRow.billing_model || '').toUpperCase();
  const supportsViewBilling = billingUpper === 'CPV' || billingUpper === 'CPM';

  let grossSettlementMinor = 0;
  let publisherNetMinor = 0;
  let commissionMinor = 0;
  let financialEventType = 'WORTH_PROOF_SUBMITTED';
  let financialTxId: string | null = null;

  const proofId = randomUUID();
  const purgeAfter = new Date(Date.now() + policy.rules.rawProofRetentionDays * 24 * 3600 * 1000).toISOString();

  let outOfTargetOrganicViews = 0;
  let weightedBreakdownPayload: ReturnType<typeof computeWeightedViewsSettlement> | null = null;
  let realityProfileUsed: ReturnType<typeof resolvePublisherRealityProfile> | null = null;

  if ((decisionCode === 'A' || decisionCode === 'B') && supportsViewBilling && billableViews > 0) {
    const unitPrice = Math.max(1, Number(resRow.unit_price_minor || (billingUpper === 'CPV' ? 1 : 1000)));
    const targetCountries = extractTargetCountriesFromCampaign({
      countryCode: resRow.country_code,
      creativeJson: resRow.creative_json,
      targetingJson: resRow.targeting_json,
    });
    const unitRateByCountry = resolveMultiCountryRateSchedule({
      targetCountries,
      channelType: resRow.channel_type || 'whatsapp_status',
      billingModel: billingUpper,
      campaignCurrency: resRow.currency || 'XOF',
      campaignUnitPriceMinor: unitPrice,
      countryRatesJson: resRow.country_rates_json,
    });
    realityProfileUsed = resolvePublisherRealityProfile(params.publisherId, {
      campaignId: params.campaignId,
    });
    weightedBreakdownPayload = computeWeightedViewsSettlement({
      totalVerifiedViews: billableViews,
      billingModel: billingUpper,
      targetCountries,
      unitRateByCountry,
      publisherCountryWeights: realityProfileUsed.effectiveWeights,
      fallbackUnitPriceMinor: unitPrice,
    });

    outOfTargetOrganicViews = weightedBreakdownPayload.outOfTargetOrganicViews;
    const rawGross = weightedBreakdownPayload.grossSettlementMinor;
    billableViews = weightedBreakdownPayload.billableTargetedViews;

    const escrowSnapshot = getCampaignEscrowBreakdown(params.campaignId);
    const campRemaining = escrowSnapshot
      ? escrowSnapshot.escrowRemainingMinor
      : Math.max(0, Number(resRow.budget_total_minor || 0) - Number(resRow.budget_spent_minor || 0));
    const collectiveBudgetCap = collectiveState
      ? collectiveState.maxBillableBudgetNowForPublisherMinor
      : campRemaining;
    const stoppingResCap =
      collectiveState?.status === 'stopping' && escrowSnapshot
        ? Math.max(0, Number(escrowSnapshot.reservationsLockedCaps[params.reservationId] ?? 0))
        : campRemaining;
    grossSettlementMinor =
      Number(resRow.is_admin_sponsored || 0) === 1
        ? rawGross
        : Math.min(rawGross, campRemaining, collectiveBudgetCap, stoppingResCap);

    const effectiveRate = Math.max(0.5, weightedBreakdownPayload.effectiveBlendedRateMinor || unitPrice);
    if (grossSettlementMinor < rawGross && Number(resRow.is_admin_sponsored || 0) !== 1 && billableViews > 0) {
      billableViews =
        billingUpper === 'CPV'
          ? Math.max(0, Math.floor(grossSettlementMinor / effectiveRate))
          : Math.max(0, Math.floor((grossSettlementMinor * 1000) / effectiveRate));
    }

    if (grossSettlementMinor > 0) {
      const settled = settleWorthDocumentedViews({
        proofId,
        campaignId: params.campaignId,
        reservationId: params.reservationId,
        advertiserUserId: resRow.advertiser_user_id,
        publisherUserId: params.publisherUserId,
        currency: resRow.currency || 'XOF',
        grossSpendMinor: grossSettlementMinor,
        commissionBps: Number(resRow.commission_bps || 1500),
        isAdminSponsored: Number(resRow.is_admin_sponsored || 0) === 1,
      });
      financialTxId = settled.transactionId || null;
      publisherNetMinor = settled.publisherNetMinor;
      commissionMinor = settled.commissionMinor;
      financialEventType = 'WORTH_PROOF_ACCEPTED';
    } else {
      financialEventType = 'WORTH_PROOF_ACCEPTED';
    }
  } else if (decisionCode === 'A' || decisionCode === 'B') {
    financialEventType = 'WORTH_PROOF_ACCEPTED';
  } else if (decisionCode === 'C') {
    financialEventType = 'WORTH_REVIEW_REQUIRED';
  } else if (decisionCode === 'D') {
    financialEventType = 'WORTH_GAINS_HOLD_REQUESTED';
  } else {
    financialEventType = 'WORTH_PROOF_REJECTED';
  }

  // 9. Persist all WORTH tables atomically inside a transaction
  let createdCaseId: string | null = null;
  withTransaction((database) => {
    database
      .prepare(`
        INSERT INTO worth_proofs (
          id, campaign_id, reservation_id, publisher_id, channel_type, session_id, challenge_id,
          media_asset_id, proof_media_url, capture_type, declared_views_count, validated_billable_views,
          client_sha256, server_sha256, dhash_hex, mime_type, file_size_bytes, width, height,
          ip_hash, device_fingerprint_hash, proof_level, decision_code, purge_after, submitted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        proofId,
        params.campaignId,
        params.reservationId,
        params.publisherId,
        resRow.channel_type || 'whatsapp_status',
        params.sessionId ?? null,
        challengeRow?.id ?? null,
        params.mediaAssetId ?? null,
        params.proofMediaUrl ?? null,
        params.captureType,
        params.declaredViewsCount,
        billableViews,
        params.clientSha256 ?? null,
        analysis.serverSha256,
        analysis.dhashHex,
        params.mimeType ?? 'image/png',
        params.mediaBuffer.byteLength,
        analysis.width,
        analysis.height,
        ipHash,
        deviceHash,
        proofLevel,
        decisionCode,
        purgeAfter,
        now
      );

    database
      .prepare(`
        INSERT INTO worth_proof_analysis (
          id, proof_id, engine_mode, external_api_cost_usd, magic_bytes_valid,
          os_capture_profile, tamper_software_detected, sharpness_score, creative_similarity_score,
          watermark_detected, watermark_matched_variant, extracted_watermark_code, challenge_detected,
          ocr_views_extracted, ocr_confidence, manipulation_score, tamper_verdict,
          forensics_flags_json, raw_analysis_json, analyzed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        randomUUID(),
        proofId,
        analysis.engineMode,
        analysis.externalApiCostUsd,
        analysis.magicBytesValid ? 1 : 0,
        analysis.osCaptureProfile,
        analysis.tamperSoftwareDetected,
        analysis.sharpnessScore,
        analysis.creativeSimilarityScore,
        analysis.watermarkDetected ? 1 : 0,
        analysis.watermarkMatchedVariant ? 1 : 0,
        analysis.extractedWatermarkCode,
        analysis.challengeDetected ? 1 : 0,
        analysis.ocrViewsExtracted,
        analysis.ocrConfidence,
        analysis.manipulationScore,
        analysis.tamperVerdict,
        JSON.stringify(analysis.forensicsFlags),
        JSON.stringify(analysis.rawSummary),
        now
      );

    const obsSource =
      analysis.ocrMethod === 'tesseract_roi_zero_ai'
        ? 'TESSERACT_ROI_ZERO_AI'
        : analysis.ocrMethod === 'hybrid_gemini'
        ? 'HYBRID_VISION_OCR'
        : 'LOCAL_ROI_DECLARED_CROSSCHECK';

    database
      .prepare(`
        INSERT INTO worth_counter_observations (
          id, proof_id, reservation_id, campaign_id, publisher_id,
          observed_count, previous_count, delta_count, billable_delta_count,
          observation_source, monotony_valid, coherence_with_clicks, observed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        randomUUID(),
        proofId,
        params.reservationId,
        params.campaignId,
        params.publisherId,
        observedCount,
        previousCount,
        rawDelta,
        billableViews,
        obsSource,
        monotonyValid ? 1 : 0,
        verifiedInteractionsCount > 0 ? Number((verifiedInteractionsCount / Math.max(1, observedCount)).toFixed(4)) : 0,
        now
      );

    for (const sig of riskSignals) {
      database
        .prepare(`
          INSERT INTO worth_risk_signals (
            id, proof_id, publisher_id, campaign_id, signal_code, severity, weight, description, evidence_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(randomUUID(), proofId, params.publisherId, params.campaignId, sig.code, sig.severity, sig.weight, sig.description, '{}', now);
    }

    const finalConfidence = authenticityScore >= 82 ? 'high' : authenticityScore >= 62 ? 'medium' : 'low';
    database
      .prepare(`
        INSERT INTO worth_evidence_scores (
          id, proof_id, authenticity_score, reliability_score, views_doc_score,
          verified_interactions_count, risk_penalty, final_confidence, scoring_version, computed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        randomUUID(),
        proofId,
        authenticityScore,
        reliabilityScore,
        viewsDocScore,
        verifiedInteractionsCount,
        totalRiskPenalty,
        finalConfidence,
        policy.versionCode,
        now
      );

    database
      .prepare(`
        INSERT INTO worth_decisions (
          id, proof_id, decision_code, proof_level, public_reason, internal_reason,
          billable_views, gross_settlement_minor, publisher_net_minor, commission_minor,
          financial_event_type, financial_tx_id, decided_by, decided_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'worth_engine', ?)
      `)
      .run(
        randomUUID(),
        proofId,
        decisionCode,
        proofLevel,
        publicReason,
        internalReason,
        billableViews,
        grossSettlementMinor,
        publisherNetMinor,
        commissionMinor,
        financialEventType,
        financialTxId,
        now
      );

    if (challengeRow && challengeValid) {
      database.prepare("UPDATE worth_challenges SET status = 'used', used_at = ? WHERE id = ?").run(now, challengeRow.id);
    }
    if (params.sessionId) {
      const nextSessStatus = decisionCode === 'A' || decisionCode === 'B' ? 'validated' : decisionCode === 'C' ? 'needs_retry' : 'flagged';
      database.prepare('UPDATE worth_proof_sessions SET status = ?, updated_at = ? WHERE id = ?').run(nextSessStatus, now, params.sessionId);
    }

    // Update reservation views aggregates safely
    const nextReported = Math.max(Number(resRow.reported_views || 0), observedCount);
    const nextVerified = Number(resRow.verified_views || 0) + billableViews;
    const nextResStatus = resRow.status === 'accepted' ? 'published_declared' : resRow.status;
    const nextVerifStatus =
      decisionCode === 'A' || decisionCode === 'B'
        ? 'worth_p3_verified'
        : decisionCode === 'C'
        ? 'worth_p2_review'
        : 'worth_flagged';

    database
      .prepare(`
        UPDATE reservations
        SET status = ?,
            published_declared_at = COALESCE(published_declared_at, ?),
            reported_views = ?,
            verified_views = ?,
            views_proof_url = COALESCE(?, views_proof_url),
            views_reported_at = ?,
            views_verification_status = ?,
            updated_at = ?
        WHERE id = ?
      `)
      .run(
        nextResStatus,
        now,
        nextReported,
        nextVerified,
        params.proofMediaUrl ?? null,
        now,
        nextVerifStatus,
        now,
        params.reservationId
      );

    // Open Worth Case on Decision D or E
    if (decisionCode === 'D' || decisionCode === 'E') {
      createdCaseId = randomUUID();
      const suggestedHold =
        billingUpper === 'CPV'
          ? Math.round(rawDelta * Number(resRow.unit_price_minor || 1) * 0.5)
          : Math.round(Number(resRow.allocated_budget_minor || 0) * 0.25);

      database
        .prepare(`
          INSERT INTO worth_cases (
            id, proof_id, campaign_id, reservation_id, publisher_id, channel_type,
            case_type, severity, status, held_amount_minor, currency, summary, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?)
        `)
        .run(
          createdCaseId,
          proofId,
          params.campaignId,
          params.reservationId,
          params.publisherId,
          resRow.channel_type || 'whatsapp_status',
          decisionCode === 'E' ? 'TAMPER_OR_REPLAY_REJECTED' : 'ANOMALY_HOLD_REVIEW',
          decisionCode === 'E' ? 'critical' : 'high',
          suggestedHold,
          resRow.currency || 'XOF',
          `${publicReason} · Signaux : ${riskSignals.map((s) => s.code).join(', ') || 'AUCUN'}`,
          now,
          now
        );

      database
        .prepare(`
          INSERT INTO fraud_alerts (id, severity, alert_type, campaign_id, user_id, details_json, status, created_at)
          VALUES (?, ?, ?, ?, ?, ?, 'open', ?)
        `)
        .run(
          randomUUID(),
          decisionCode === 'E' ? 'critical' : 'high',
          `WORTH_${decisionCode}_ALERT`,
          params.campaignId,
          params.publisherUserId,
          JSON.stringify({ proofId, caseId: createdCaseId, signals: riskSignals.map((s) => s.code) }),
          now
        );
    }
  });

  // 10. Optional Targeted Gains Hold on Decision D (never freezes unrelated funds)
  if (decisionCode === 'D' && createdCaseId) {
    const caseRow = db.prepare('SELECT held_amount_minor, currency FROM worth_cases WHERE id = ?').get(createdCaseId) as
      | { held_amount_minor: number; currency: string }
      | undefined;
    if (caseRow && caseRow.held_amount_minor > 0) {
      try {
        holdWorthReservationGains({
          caseId: createdCaseId,
          publisherUserId: params.publisherUserId,
          currency: caseRow.currency,
          amountMinor: caseRow.held_amount_minor,
        });
      } catch {}
    }
  }

  logWorthAudit({
    actorUserId: params.publisherUserId,
    actorRole: 'publisher',
    action: financialEventType,
    targetType: 'worth_proof',
    targetId: proofId,
    details: {
      campaignId: params.campaignId,
      decisionCode,
      proofLevel,
      billableViews,
      grossSettlementMinor,
      externalApiCostUsd: analysis.externalApiCostUsd,
    },
  });

  sendNotification({
    userId: resRow.advertiser_user_id,
    title:
      decisionCode === 'A' || decisionCode === 'B'
        ? `Preuve WhatsAds ${proofLevel} validée sur « ${resRow.campaign_title} »`
        : `Suivi preuve WhatsAds sur « ${resRow.campaign_title} »`,
    body:
      decisionCode === 'A' || decisionCode === 'B'
        ? `Compteur documenté : ${observedCount.toLocaleString('fr-FR')} vues (delta facturable validé : +${billableViews.toLocaleString('fr-FR')}).`
        : publicReason,
    channel: 'in_app',
    linkView: 'advertiser',
  });

  // 11. Inter-Engine Signal Bus Dispatch (Reputation + Meritocratic Badge + Fraud Graph + Auto-Sanctions)
  try {
    if (
      decisionCode === 'E' ||
      analysis.tamperVerdict !== 'CLEAN' ||
      analysis.manipulationScore >= 24
    ) {
      dispatchForensicsSignal({
        type: 'TAMPER_OR_FRAUD_DETECTED',
        proofId,
        publisherId: params.publisherId,
        publisherUserId: params.publisherUserId,
        campaignId: params.campaignId,
        tamperVerdict: analysis.tamperVerdict,
        manipulationScore: analysis.manipulationScore,
        flags: analysis.forensicsFlags,
        ocrViewsExtracted: analysis.ocrViewsExtracted,
        declaredViewsCount: params.declaredViewsCount,
      });
    } else if (decisionCode === 'A' || decisionCode === 'B') {
      dispatchForensicsSignal({
        type: 'PROOF_VERIFIED_CLEAN',
        proofId,
        publisherId: params.publisherId,
        publisherUserId: params.publisherUserId,
        campaignId: params.campaignId,
      });
    }
  } catch {}

  if (decisionCode === 'D' || decisionCode === 'E' || riskSignals.length > 0) {
    const primarySig = riskSignals[0];
    recordForensicIncident({
      occurredAt: now,
      userId: params.publisherUserId,
      userRole: 'publisher',
      actorType: 'publisher',
      campaignId: params.campaignId,
      campaignTitle: resRow.campaign_title,
      reservationId: params.reservationId,
      channelType: resRow.channel_type || 'whatsapp_status',
      sourceModule: 'worth_evidence_engine',
      incidentCategory: 'proof_verification',
      methodCode: primarySig?.code || (decisionCode === 'E' ? 'WORTH_PROOF_REJECTED' : 'WORTH_ANOMALY_SIGNAL'),
      severity: decisionCode === 'E' ? 'critical' : decisionCode === 'D' ? 'high' : primarySig?.severity || 'medium',
      actionTaken:
        decisionCode === 'E'
          ? 'proof_rejected_and_sanction'
          : decisionCode === 'D'
          ? 'gains_held_under_review'
          : 'risk_signal_recorded',
      cause: primarySig?.description || internalReason,
      reason: publicReason,
      financialImpactMinor:
        decisionCode === 'E' || decisionCode === 'D'
          ? Math.max(0, Math.round(rawDelta * Number(resRow.unit_price_minor || 1)))
          : 0,
      currency: resRow.currency || 'XOF',
      ipAddress: params.ipAddress || null,
      ipHash,
      deviceFingerprint: deviceHash,
      requestPath: '/api/v1/worth/proofs',
      httpStatus: 201,
      rawEvidence: {
        proofId,
        caseId: createdCaseId,
        decisionCode,
        authenticityScore,
        viewsDocScore,
        manipulationScore: analysis.manipulationScore,
        tamperVerdict: analysis.tamperVerdict,
        flags: analysis.forensicsFlags,
        riskSignals,
        ocrViewsExtracted: analysis.ocrViewsExtracted,
        declaredViewsCount: params.declaredViewsCount,
      },
    });
  }

  const autoClose = checkAndAutoCloseCampaignIfGoalReached(params.campaignId);

  if (collectiveState?.status === 'stopping' && (decisionCode === 'A' || decisionCode === 'B')) {
    try {
      const remainingOpenSessions = db
        .prepare(`
          SELECT COUNT(*) as cnt
          FROM worth_proof_sessions
          WHERE reservation_id = ? AND status IN ('pending', 'locked', 'needs_retry')
        `)
        .get(params.reservationId) as { cnt: number } | undefined;
      const postProofEscrow = getCampaignEscrowBreakdown(params.campaignId);
      const resCapLeft = Number(postProofEscrow?.reservationsLockedCaps[params.reservationId] ?? 0);
      if (Number(remainingOpenSessions?.cnt || 0) === 0 || resCapLeft <= 0) {
        db.prepare("UPDATE reservations SET status = 'completed', updated_at = ? WHERE id = ? AND status IN ('accepted', 'published_declared')")
          .run(new Date().toISOString(), params.reservationId);
      }
      reconcileStoppedCampaignEscrow(params.campaignId);
    } catch {}
  }

  // Return strictly sanitized summary (NO internal weights/thresholds/risk rules exposed to publisher)
  return {
    proofId,
    campaignId: params.campaignId,
    reservationId: params.reservationId,
    proofLevel,
    decisionCode,
    publicReason,
    observedViewsCount: observedCount,
    validatedBillableViews: billableViews,
    outOfTargetOrganicViews,
    weightedCountryBreakdown: weightedBreakdownPayload?.countryBreakdown || null,
    audienceRealityMode: realityProfileUsed?.realityMode || null,
    gpsProbeCountries: realityProfileUsed?.campaignSondeCounts || null,
    verifiedInteractionsCount,
    grossSettlementMinor,
    publisherNetMinor,
    currency: resRow.currency,
    caseOpened: Boolean(createdCaseId),
    campaignAutoClosed: autoClose.closed,
    collectiveProgress: autoClose.state
      ? {
          targetViews: autoClose.state.targetViews,
          totalVerifiedViews: autoClose.state.totalVerifiedViews,
          remainingViews: autoClose.state.remainingViews,
          progressPercent: autoClose.state.progressPercent,
          solidarityHoldActive: autoClose.state.solidarityHoldActive,
        }
      : null,
    submittedAt: now,
  };
}
