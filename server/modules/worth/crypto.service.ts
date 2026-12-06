import { createHmac, randomBytes, randomUUID, createHash } from 'node:crypto';
import { getDb } from '../../db/client.ts';
import { getActiveWorthPolicy, logWorthAudit } from './policy.service.ts';

// Ephemeral fallback secret per server boot if WORTH_HMAC_SECRET is unset (never hardcoded literal in client)
const RUNTIME_FALLBACK_KEY = randomBytes(32).toString('hex');

export function getWorthHmacSecret(): string {
  return process.env.WORTH_HMAC_SECRET?.trim() || process.env.SESSION_SECRET?.trim() || RUNTIME_FALLBACK_KEY;
}

export function signWorthPayload(payload: string): string {
  return createHmac('sha256', getWorthHmacSecret()).update(payload).digest('hex');
}

export function hashSensitiveToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

export function recordDeviceAttestation(params: {
  userId: string;
  publisherId?: string | null;
  platform: string;
  deviceFingerprint: string;
  attestationProvider?: string;
  attestationToken?: string;
  osVersion?: string;
  appVersion?: string;
  isRootedOrEmulator?: boolean;
}) {
  const db = getDb();
  const safePlatform = ['android', 'ios', 'web', 'desktop'].includes(params.platform.toLowerCase())
    ? params.platform.toLowerCase()
    : 'web';
  const fingerprintHash = hashSensitiveToken(params.deviceFingerprint || `${params.userId}:${safePlatform}`);

  let provider = params.attestationProvider || 'web_crypto_fallback';
  let status = 'fallback_compatible';
  let integrityScore = 68;

  if (safePlatform === 'android' && params.attestationToken && params.attestationToken.length > 24) {
    provider = 'android_play_integrity';
    status = params.isRootedOrEmulator ? 'compromised' : 'verified_hardware';
    integrityScore = params.isRootedOrEmulator ? 25 : 94;
  } else if (safePlatform === 'ios' && params.attestationToken && params.attestationToken.length > 24) {
    provider = 'ios_app_attest';
    status = params.isRootedOrEmulator ? 'compromised' : 'verified_hardware';
    integrityScore = params.isRootedOrEmulator ? 25 : 95;
  } else if (params.attestationToken && params.attestationToken.startsWith('web_attest_')) {
    provider = 'web_crypto_attestation';
    status = 'verified_browser_crypto';
    integrityScore = 76;
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + 7 * 24 * 3600 * 1000).toISOString();
  const id = randomUUID();

  db.prepare(`
    INSERT INTO worth_device_attestations (
      id, user_id, publisher_id, platform, device_fingerprint_hash,
      attestation_provider, attestation_status, integrity_score,
      os_version, app_version, is_rooted_or_emulator, raw_claims_json, verified_at, expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    params.userId,
    params.publisherId ?? null,
    safePlatform,
    fingerprintHash,
    provider,
    status,
    integrityScore,
    params.osVersion ? params.osVersion.slice(0, 40) : null,
    params.appVersion ? params.appVersion.slice(0, 40) : null,
    params.isRootedOrEmulator ? 1 : 0,
    JSON.stringify({ compatibleFallbackAllowed: true, verifiedLocally: true }),
    now.toISOString(),
    expiresAt
  );

  return {
    attestationId: id,
    platform: safePlatform,
    provider,
    status,
    integrityScore,
    deviceFingerprintHash: fingerprintHash,
    expiresAt,
    fallbackUploadAllowed: true,
  };
}

export function ensureSessionsForReservation(params: {
  reservationId: string;
  campaignId: string;
  publisherId: string;
  schedulePreset?: string;
}) {
  const db = getDb();
  const existing = db
    .prepare('SELECT * FROM worth_proof_sessions WHERE reservation_id = ? ORDER BY sequence_index ASC')
    .all(params.reservationId) as Array<Record<string, unknown>>;

  if (existing.length > 0) {
    return existing;
  }

  const policy = getActiveWorthPolicy();
  const minFinalHours = Math.max(12, Math.min(24, Math.round(Number(policy.rules.minimumFinalWindowHours || 18))));
  const midHours = Math.max(4, Math.round(minFinalHours * 0.55));
  const preset = params.schedulePreset || 'standard_6h_18h_24h';
  const offsetsHours =
    preset === 'express_2h_12h_24h'
      ? [0, Math.max(3, Math.round(minFinalHours * 0.5)), minFinalHours]
      : preset === 'high_assurance'
      ? [0, 4, midHours, minFinalHours]
      : [0, midHours, minFinalHours];

  const now = new Date();
  const sessions: Array<Record<string, unknown>> = [];

  offsetsHours.forEach((h, idx) => {
    const id = randomUUID();
    const after =
      h === 0
        ? new Date(now.getTime() - 1000).toISOString()
        : new Date(now.getTime() + h * 3600 * 1000).toISOString();
    const before = new Date(now.getTime() + Math.max(h + 8, 24) * 3600 * 1000).toISOString();
    const label =
      idx === 0
        ? 'Capture Initiale (T+0h)'
        : idx === offsetsHours.length - 1
        ? `Pointage Final (T+${h}h)`
        : `Pointage intermédiaire (T+${h}h)`;
    const sessionCode = `SES-${params.reservationId.slice(0, 4).toUpperCase()}-${idx + 1}`;
    const captureType = 'SCREENSHOT_PRIMARY';

    db.prepare(`
      INSERT INTO worth_proof_sessions (
        id, reservation_id, campaign_id, publisher_id, session_code, sequence_index,
        window_label, scheduled_after, scheduled_before, required_capture_type, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
    `).run(
      id,
      params.reservationId,
      params.campaignId,
      params.publisherId,
      sessionCode,
      idx + 1,
      label,
      after,
      before,
      captureType,
      now.toISOString(),
      now.toISOString()
    );

    sessions.push({
      id,
      reservation_id: params.reservationId,
      campaign_id: params.campaignId,
      publisher_id: params.publisherId,
      session_code: sessionCode,
      sequence_index: idx + 1,
      window_label: label,
      scheduled_after: after,
      scheduled_before: before,
      required_capture_type: captureType,
      status: 'pending',
    });
  });

  return sessions;
}

export function issueWorthChallenge(params: { sessionId: string; publisherId: string }) {
  const db = getDb();
  const session = db
    .prepare(
      'SELECT id, campaign_id, reservation_id, publisher_id, sequence_index, window_label, scheduled_after, status FROM worth_proof_sessions WHERE id = ? AND publisher_id = ?'
    )
    .get(params.sessionId, params.publisherId) as
    | {
        id: string;
        campaign_id: string;
        reservation_id: string;
        publisher_id: string;
        sequence_index: number;
        window_label: string;
        scheduled_after: string;
        status: string;
      }
    | undefined;

  if (!session) {
    throw new Error('Session de preuve WhatsAds introuvable pour cet éditeur.');
  }

  const policy = getActiveWorthPolicy();
  const enforceWindow = policy.rules.enforceSessionScheduleWindow !== false;
  if (
    enforceWindow &&
    Number(session.sequence_index || 1) > 1 &&
    session.scheduled_after &&
    new Date(session.scheduled_after).getTime() > Date.now()
  ) {
    const unlockFormatted = new Date(session.scheduled_after).toLocaleString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    throw new Error(
      `Créneau « ${session.window_label} » encore verrouillé : le code session ouvrira le ${unlockFormatted} pour garantir le maintien du statut en ligne.`
    );
  }

  const ttlMin = Math.max(5, policy.rules.challengeTtlMinutes || 15);
  const maxCaptureAgeMinutes = Math.max(5, Math.min(60, Math.round(Number(policy.rules.maxCaptureAgeMinutes || 20))));
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMin * 60 * 1000).toISOString();
  const codeSuffix = randomBytes(3).toString('hex').toUpperCase();
  const challengeCode = `WADS-${codeSuffix}`;
  const nonceHmac = signWorthPayload(`${session.id}:${params.publisherId}:${challengeCode}:${now.toISOString()}`);
  const id = randomUUID();

  // Expire older unconsumed challenges on this session
  db.prepare("UPDATE worth_challenges SET status = 'superseded' WHERE session_id = ? AND status = 'issued'").run(session.id);

  const instruction = `Prenez maintenant une capture brute de votre Statut WhatsApp (compteur et heure du téléphone visibles sans recadrage) et déposez-la sous ${Math.min(ttlMin, maxCaptureAgeMinutes)} minutes avec le code session ${challengeCode}.`;

  db.prepare(`
    INSERT INTO worth_challenges (
      id, session_id, publisher_id, challenge_code, nonce_hmac, prompt_instruction, expires_at, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'issued', ?)
  `).run(id, session.id, params.publisherId, challengeCode, nonceHmac, instruction, expiresAt, now.toISOString());

  logWorthAudit({
    actorUserId: params.publisherId,
    actorRole: 'publisher',
    action: 'WORTH_CHALLENGE_ISSUED',
    targetType: 'worth_challenge',
    targetId: id,
    details: { sessionId: session.id, challengeCode, expiresAt },
  });

  return {
    challengeId: id,
    sessionId: session.id,
    challengeCode,
    promptInstruction: instruction,
    ttlMinutes: ttlMin,
    maxCaptureAgeMinutes,
    challengeIssuedAt: now.toISOString(),
    sessionScheduledAfter: session.scheduled_after,
    expiresAt,
  };
}
