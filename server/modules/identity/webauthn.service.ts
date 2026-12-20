import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
  type AuthenticationResponseJSON,
} from '@simplewebauthn/server';
import { getDb } from '../../db/client.ts';
import { deleteRemotePostgresRow } from '../../db/sync.service.ts';

interface PendingChallenge {
  challenge: string;
  userId?: string;
  rpID: string;
  origin: string;
  expiresAt: number;
}

function translateWebAuthnServerError(err: unknown, fallback: string): Error {
  const raw = err instanceof Error ? err.message : String(err || '');
  const lower = raw.toLowerCase();
  if (lower.includes('unexpected') && lower.includes('origin')) {
    return new Error('Origine du navigateur incompatible avec la vérification Passkey.');
  }
  if (lower.includes('unexpected rp id') || lower.includes('rpid')) {
    return new Error('Domaine de sécurité incompatible avec la clé Passkey.');
  }
  if (lower.includes('challenge')) {
    return new Error('Défi Passkey expiré ou invalide. Veuillez réessayer.');
  }
  if (lower.includes('user verification')) {
    return new Error('Vérification biométrique ou PIN utilisateur requise sur votre appareil.');
  }
  if (lower.includes('counter')) {
    return new Error('Compteur de sécurité de la clé Passkey incohérent. Clé refusée par sécurité.');
  }
  if (/[àâäéèêëîïôöùûüç’]/i.test(raw)) {
    return new Error(raw);
  }
  return new Error(fallback);
}

function cleanupExpiredChallenges() {
  try {
    const db = getDb();
    const now = Date.now();
    const expired = db
      .prepare('SELECT token FROM webauthn_challenges WHERE expires_at < ?')
      .all(now) as Array<{ token: string }>;
    if (expired.length > 0) {
      db.prepare('DELETE FROM webauthn_challenges WHERE expires_at < ?').run(now);
      for (const row of expired) {
        if (row.token) {
          void deleteRemotePostgresRow('webauthn_challenges', row.token).catch(() => {});
        }
      }
    }
  } catch {
    // non-blocking cleanup
  }
}

function savePendingChallenge(token: string, entry: PendingChallenge): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO webauthn_challenges (token, challenge, user_id, rp_id, origin, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(token, entry.challenge, entry.userId ?? null, entry.rpID, entry.origin, entry.expiresAt, new Date().toISOString());
}

function consumePendingChallenge(token: string, expectedUserId?: string): PendingChallenge | null {
  const db = getDb();
  const row = db
    .prepare('SELECT token, challenge, user_id, rp_id, origin, expires_at FROM webauthn_challenges WHERE token = ?')
    .get(token) as
    | {
        token: string;
        challenge: string;
        user_id: string | null;
        rp_id: string;
        origin: string;
        expires_at: number;
      }
    | undefined;
  if (!row) return null;
  if (expectedUserId && row.user_id !== expectedUserId) return null;
  db.prepare('DELETE FROM webauthn_challenges WHERE token = ?').run(token);
  if (Number(row.expires_at) < Date.now()) {
    void deleteRemotePostgresRow('webauthn_challenges', token).catch(() => {});
    return null;
  }
  return {
    challenge: row.challenge,
    userId: row.user_id ?? undefined,
    rpID: row.rp_id,
    origin: row.origin,
    expiresAt: Number(row.expires_at),
  };
}

export function resolveWebAuthnContext(req: Request): { rpID: string; origin: string; rpName: string } {
  const originHeader = String(req.headers.origin || '').trim();
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000').split(',')[0].trim();
  const protoHeader = String(req.headers['x-forwarded-proto'] || (req.secure ? 'https' : 'http')).split(',')[0].trim();

  let origin = originHeader;
  if (!origin) {
    origin = `${protoHeader}://${hostHeader}`;
  }

  let rpID = 'localhost';
  try {
    const parsed = new URL(origin);
    rpID = parsed.hostname;
  } catch {
    rpID = hostHeader.split(':')[0] || 'localhost';
  }

  return {
    rpID,
    origin,
    rpName: 'WhatsAds Security',
  };
}

export function listUserPasskeys(userId: string) {
  const db = getDb();
  return db
    .prepare(`
      SELECT id, credential_id, device_label, aaguid, last_used_at, created_at
      FROM webauthn_credentials
      WHERE user_id = ?
      ORDER BY created_at DESC
    `)
    .all(userId) as Array<{
    id: string;
    credential_id: string;
    device_label: string | null;
    aaguid: string | null;
    last_used_at: string | null;
    created_at: string;
  }>;
}

export async function createPasskeyRegistrationOptions(params: {
  req: Request;
  userId: string;
  email: string;
  fullName: string;
}) {
  cleanupExpiredChallenges();
  const db = getDb();
  const { rpID, origin, rpName } = resolveWebAuthnContext(params.req);

  const existing = db
    .prepare('SELECT credential_id, transports_json FROM webauthn_credentials WHERE user_id = ?')
    .all(params.userId) as Array<{ credential_id: string; transports_json: string | null }>;

  const options = await generateRegistrationOptions({
    rpName,
    rpID,
    userName: params.email,
    userDisplayName: params.fullName || params.email,
    attestationType: 'none',
    excludeCredentials: existing.map((cred) => ({
      id: cred.credential_id,
      transports: cred.transports_json ? (JSON.parse(cred.transports_json) as AuthenticatorTransport[]) : undefined,
    })),
    authenticatorSelection: {
      residentKey: 'preferred',
      userVerification: 'preferred',
    },
  }).catch((err: unknown) => {
    throw translateWebAuthnServerError(err, 'Impossible de générer les options d’enregistrement Passkey.');
  });

  const challengeToken = randomUUID();
  savePendingChallenge(challengeToken, {
    challenge: options.challenge,
    userId: params.userId,
    rpID,
    origin,
    expiresAt: Date.now() + 5 * 60 * 1000,
  });

  return { challengeToken, options };
}

export async function verifyAndSavePasskeyRegistration(params: {
  userId: string;
  challengeToken: string;
  response: RegistrationResponseJSON;
  deviceLabel?: string;
}) {
  cleanupExpiredChallenges();
  const pending = consumePendingChallenge(params.challengeToken, params.userId);
  if (!pending) {
    throw new Error('Challenge WebAuthn expiré ou invalide.');
  }

  let verification: Awaited<ReturnType<typeof verifyRegistrationResponse>>;
  try {
    verification = await verifyRegistrationResponse({
      response: params.response,
      expectedChallenge: pending.challenge,
      expectedOrigin: pending.origin,
      expectedRPID: pending.rpID,
      requireUserVerification: false,
    });
  } catch (err: unknown) {
    throw translateWebAuthnServerError(err, 'La vérification biométrique/Passkey a échoué.');
  }

  if (!verification.verified || !verification.registrationInfo) {
    throw new Error('La vérification biométrique/Passkey a échoué.');
  }

  const { credential, aaguid } = verification.registrationInfo;
  const publicKeyB64 = Buffer.from(credential.publicKey).toString('base64url');
  const now = new Date().toISOString();
  const db = getDb();
  const id = randomUUID();

  db.prepare(`
    INSERT INTO webauthn_credentials (
      id, user_id, credential_id, public_key_b64, counter, transports_json, device_label, aaguid, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    params.userId,
    credential.id,
    publicKeyB64,
    credential.counter,
    JSON.stringify(credential.transports || []),
    (params.deviceLabel || 'Passkey / Clé FIDO2').slice(0, 100),
    aaguid || null,
    now
  );

  return {
    id,
    credentialId: credential.id,
    deviceLabel: params.deviceLabel || 'Passkey / Clé FIDO2',
    createdAt: now,
  };
}

export async function createPasskeyAuthenticationOptions(params: { req: Request; email?: string }) {
  cleanupExpiredChallenges();
  const db = getDb();
  const { rpID, origin } = resolveWebAuthnContext(params.req);

  let allowCredentials: Array<{ id: string; transports?: AuthenticatorTransport[] }> | undefined;
  let targetUserId: string | undefined;

  if (params.email) {
    const user = db.prepare('SELECT id FROM users WHERE email = ?').get(params.email.toLowerCase().trim()) as
      | { id: string }
      | undefined;
    if (!user) {
      throw new Error('Aucun compte associé à cet email.');
    }
    targetUserId = user.id;
    const creds = db
      .prepare('SELECT credential_id, transports_json FROM webauthn_credentials WHERE user_id = ?')
      .all(user.id) as Array<{ credential_id: string; transports_json: string | null }>;
    if (creds.length === 0) {
      throw new Error('Aucune clé de sécurité Passkey enregistrée sur ce compte.');
    }
    allowCredentials = creds.map((c) => ({
      id: c.credential_id,
      transports: c.transports_json ? (JSON.parse(c.transports_json) as AuthenticatorTransport[]) : undefined,
    }));
  }

  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: 'preferred',
    allowCredentials,
  }).catch((err: unknown) => {
    throw translateWebAuthnServerError(err, 'Impossible d’initialiser l’authentification Passkey.');
  });

  const challengeToken = randomUUID();
  savePendingChallenge(challengeToken, {
    challenge: options.challenge,
    userId: targetUserId,
    rpID,
    origin,
    expiresAt: Date.now() + 5 * 60 * 1000,
  });

  return { challengeToken, options };
}

export async function verifyPasskeyAuthentication(params: {
  challengeToken: string;
  response: AuthenticationResponseJSON;
}) {
  cleanupExpiredChallenges();
  const pending = consumePendingChallenge(params.challengeToken);
  if (!pending) {
    throw new Error('Challenge WebAuthn expiré ou invalide.');
  }

  const db = getDb();
  const cred = db
    .prepare('SELECT * FROM webauthn_credentials WHERE credential_id = ?')
    .get(params.response.id) as
    | {
        id: string;
        user_id: string;
        credential_id: string;
        public_key_b64: string;
        counter: number;
        transports_json: string | null;
      }
    | undefined;

  if (!cred) {
    throw new Error('Clé de sécurité introuvable.');
  }
  if (pending.userId && cred.user_id !== pending.userId) {
    throw new Error('Cette clé ne correspond pas au compte demandé.');
  }

  let verification: Awaited<ReturnType<typeof verifyAuthenticationResponse>>;
  try {
    verification = await verifyAuthenticationResponse({
      response: params.response,
      expectedChallenge: pending.challenge,
      expectedOrigin: pending.origin,
      expectedRPID: pending.rpID,
      requireUserVerification: false,
      credential: {
        id: cred.credential_id,
        publicKey: new Uint8Array(Buffer.from(cred.public_key_b64, 'base64url')),
        counter: Number(cred.counter || 0),
        transports: cred.transports_json ? (JSON.parse(cred.transports_json) as AuthenticatorTransport[]) : undefined,
      },
    });
  } catch (err: unknown) {
    throw translateWebAuthnServerError(err, 'Authentification Passkey refusée.');
  }

  if (!verification.verified) {
    throw new Error('Authentification Passkey refusée.');
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE webauthn_credentials SET counter = ?, last_used_at = ? WHERE id = ?').run(
    verification.authenticationInfo.newCounter,
    now,
    cred.id
  );

  return {
    userId: cred.user_id,
    credentialId: cred.id,
  };
}
