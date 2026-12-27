import { Router, type Request, type Response } from 'express';
import { safeInlineJson } from '../../utils/safeHtml.ts';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { getDb, withTransaction } from '../../db/client.ts';
import {
  ensureDynamicConfigFreshFromSupabase,
  ensureOperationalTablesFreshFromSupabase,
  ensureUserByIdentifierFreshFromSupabase,
  ensureUserSessionFreshFromSupabase,
  invalidateDynamicConfigCache,
  invalidatePublicTrustCache,
  invalidateSessionCache,
} from '../../db/supabaseCache.service.ts';
import {
  deleteRemotePostgresRow,
  schedulePostgresTablesSync,
  syncTablesToPostgresNow,
} from '../../db/sync.service.ts';
import {
  createFinancePasskeyToken,
  ensureUserWallet,
  generateOtpCode,
  generateSessionToken,
  generateTotpSecret,
  getFinancialSecurityStatus,
  hashOtpCode,
  hashPassword,
  hashToken,
  saveUserPayoutPin,
  verifyOtpCodeHash,
  verifyPassword,
  verifyTotpCode,
  verifyUserPayoutPin,
} from './auth.service.ts';
import { ADMIN_ROLES, authenticateSession, extractSessionTokenFromRequest, type AuthRequest } from './auth.middleware.ts';
import { decryptSensitivePii, encryptSensitivePii } from '../security/piiCrypto.ts';
import { getEffectiveRoleCapabilities } from './roleCapabilities.ts';
import { logAudit } from '../audit/audit.service.ts';
import { sendNotification } from '../notifications/notifications.service.ts';
import { getActiveTemporaryTestAccounts } from './testAccounts.seed.ts';
import { getDefaultPrefixForCountry } from '../../../src/lib/targetingCatalog.ts';
import { getDefaultCurrencyForCountry } from '../../../src/lib/formatters.ts';
import { getOtpConfig, getSmtpRuntimeConfig, resolvePublicBaseUrl, sendSmtpEmail } from '../site/siteConfig.service.ts';
import { resolveReferrerUserByCode } from '../community/community.service.ts';
import { canonicalizeEmail, validateEmailRealness } from '../security/disposableEmail.service.ts';
import { getTwilioRuntimeConfig, validatePhoneRealness, normalizePhoneNumber } from '../security/disposablePhone.service.ts';
import { recordForensicIncident } from '../security/forensicDossier.service.ts';
import {
  createGeoChallenge,
  evaluateGeoCoherence,
  extractClientIp,
  verifyGeoChallenge,
} from '../security/geoRisk.service.ts';
import { sendTwilioOtpSms } from '../notifications/twilioSms.service.ts';
import {
  createPasskeyAuthenticationOptions,
  createPasskeyRegistrationOptions,
  listUserPasskeys,
  verifyAndSavePasskeyRegistration,
  verifyPasskeyAuthentication,
} from './webauthn.service.ts';
import type { UserRole } from '../../../src/types/whatsads.ts';

function findUserByEmailOrCanonical(db: ReturnType<typeof getDb>, rawEmail: string): { id: string; email: string } | undefined {
  const normalized = String(rawEmail || '').trim().toLowerCase();
  const exact = db.prepare('SELECT id, email FROM users WHERE LOWER(email) = ?').get(normalized) as
    | { id: string; email: string }
    | undefined;
  if (exact) return exact;

  const targetCanonical = canonicalizeEmail(normalized);
  if (targetCanonical.endsWith('@gmail.com')) {
    const gmailRows = db
      .prepare("SELECT id, email FROM users WHERE LOWER(email) LIKE '%@gmail.com' OR LOWER(email) LIKE '%@googlemail.com'")
      .all() as Array<{ id: string; email: string }>;
    for (const row of gmailRows) {
      if (canonicalizeEmail(row.email) === targetCanonical) {
        return row;
      }
    }
  }
  return undefined;
}

function checkOtpAntiTollFraudLimit(
  db: ReturnType<typeof getDb>,
  userId: string,
  target: string,
  channel: 'email' | 'sms'
): { allowed: boolean; reason?: string } {
  const since15m = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const count15m = db
    .prepare(
      'SELECT COUNT(*) as cnt FROM otp_challenges WHERE (user_id = ? OR target = ?) AND channel = ? AND created_at >= ?'
    )
    .get(userId, target, channel, since15m) as { cnt: number };
  if (Number(count15m?.cnt || 0) >= 5) {
    return {
      allowed: false,
      reason: 'Limite de sécurité atteinte (trop de codes demandés en 15 minutes). Veuillez patienter avant de réessayer.',
    };
  }
  const count24h = db
    .prepare(
      'SELECT COUNT(*) as cnt FROM otp_challenges WHERE (user_id = ? OR target = ?) AND channel = ? AND created_at >= ?'
    )
    .get(userId, target, channel, since24h) as { cnt: number };
  if (Number(count24h?.cnt || 0) >= 12) {
    return {
      allowed: false,
      reason: 'Quota quotidien de codes de vérification atteint pour des raisons de sécurité. Réessayez dans 24h.',
    };
  }
  return { allowed: true };
}

interface AuthFailureEntry {
  count: number;
  resetAt: number;
}
const AUTH_FAILURE_BUCKETS = new Map<string, AuthFailureEntry>();
const MAX_AUTH_FAILURE_BUCKETS = 5000;

function pruneAuthFailureBuckets(now: number): void {
  if (AUTH_FAILURE_BUCKETS.size < MAX_AUTH_FAILURE_BUCKETS) return;
  for (const [k, v] of AUTH_FAILURE_BUCKETS.entries()) {
    if (v.resetAt <= now) AUTH_FAILURE_BUCKETS.delete(k);
  }
  while (AUTH_FAILURE_BUCKETS.size >= MAX_AUTH_FAILURE_BUCKETS) {
    const oldest = AUTH_FAILURE_BUCKETS.keys().next().value;
    if (!oldest) break;
    AUTH_FAILURE_BUCKETS.delete(oldest);
  }
}

function isAuthFailureLocked(key: string, maxFailures: number): boolean {
  const now = Date.now();
  const entry = AUTH_FAILURE_BUCKETS.get(key);
  if (!entry) return false;
  if (entry.resetAt <= now) {
    AUTH_FAILURE_BUCKETS.delete(key);
    return false;
  }
  return entry.count >= maxFailures;
}

function recordAuthFailure(key: string, windowMs: number): void {
  const now = Date.now();
  pruneAuthFailureBuckets(now);
  const existing = AUTH_FAILURE_BUCKETS.get(key);
  if (!existing || existing.resetAt <= now) {
    AUTH_FAILURE_BUCKETS.delete(key);
    AUTH_FAILURE_BUCKETS.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  existing.count += 1;
  AUTH_FAILURE_BUCKETS.delete(key);
  AUTH_FAILURE_BUCKETS.set(key, existing);
}

function clearAuthFailures(key: string): void {
  AUTH_FAILURE_BUCKETS.delete(key);
}

function safeEqualHex(aRaw: string, bRaw: string): boolean {
  const a = Buffer.from(aRaw);
  const b = Buffer.from(bRaw);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export const authRouter = Router();

const SESSION_COOKIE_NAME = 'whatsads_session';
const SESSION_MAX_AGE_SEC = 7 * 24 * 60 * 60;

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (forwardedProto === 'https') return true;
  const origin = String(req.headers.origin || '').toLowerCase();
  return origin.startsWith('https://');
}

function setSessionCookie(req: Request, res: Response, rawToken: string): void {
  const attrs = isHttpsRequest(req)
    ? `Path=/; Max-Age=${SESSION_MAX_AGE_SEC}; HttpOnly; Secure; SameSite=None; Partitioned`
    : `Path=/; Max-Age=${SESSION_MAX_AGE_SEC}; HttpOnly; SameSite=Lax`;
  res.setHeader('Set-Cookie', `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; ${attrs}`);
}

function clearSessionCookie(req: Request, res: Response): void {
  const attrs = isHttpsRequest(req)
    ? 'Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=None; Partitioned'
    : 'Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE_NAME}=; ${attrs}`);
}

// Check whether an initial super_admin has been claimed or configured via env
authRouter.get('/bootstrap-status', async (_req, res) => {
  await ensureOperationalTablesFreshFromSupabase('auth_bootstrap', ['users'], 10_000);
  const db = getDb();
  const adminRow = db
    .prepare("SELECT id FROM users WHERE role = 'super_admin' LIMIT 1")
    .get() as { id: string } | undefined;
  const hasEnvPasscode = Boolean(process.env.ADMIN_BOOTSTRAP_PASSCODE && process.env.ADMIN_BOOTSTRAP_PASSCODE.trim().length > 0);

  res.json({
    adminClaimed: Boolean(adminRow),
    envPasscodeConfigured: hasEnvPasscode,
    bootstrapAllowedInCurrentEnv: process.env.NODE_ENV !== 'production' || hasEnvPasscode,
  });
});

// One-time atomic first-run Super Admin setup / claim
authRouter.post('/bootstrap-admin', async (req, res) => {
  const { email, fullName, password, passcode } = req.body ?? {};
  const envPasscode = process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim();

  if (process.env.NODE_ENV === 'production' && !envPasscode) {
    res.status(403).json({
      error: 'Initialisation administrateur bloquée : la variable serveur ADMIN_BOOTSTRAP_PASSCODE doit être configurée en production.',
    });
    return;
  }

  if (envPasscode) {
    const provided = Buffer.from(typeof passcode === 'string' ? passcode : '', 'utf8');
    const expected = Buffer.from(envPasscode, 'utf8');
    if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
      res.status(403).json({ error: 'Code secret d’initialisation administrateur invalide.' });
      return;
    }
  }

  if (!email || !password || typeof password !== 'string' || password.length < 8) {
    res.status(400).json({ error: 'Email valide et mot de passe (min. 8 caractères) requis.' });
    return;
  }

  await ensureOperationalTablesFreshFromSupabase('auth_bootstrap', ['users'], 0);
  const now = new Date().toISOString();
  const userId = randomUUID();
  const passwordHash = hashPassword(password);
  const { rawToken, tokenHash } = generateSessionToken();
  const sessionId = randomUUID();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  try {
    withTransaction((database) => {
      const existingAdmin = database.prepare("SELECT id FROM users WHERE role = 'super_admin' LIMIT 1").get();
      if (existingAdmin) {
        const conflictErr = new Error('ADMIN_ALREADY_CLAIMED');
        conflictErr.name = 'AdminAlreadyClaimedError';
        throw conflictErr;
      }

      database
        .prepare(`
          INSERT INTO users (id, email, password_hash, role, full_name, country_code, preferred_language, email_verified, kyc_status, status, created_at, updated_at)
          VALUES (?, ?, ?, 'super_admin', ?, 'BJ', 'fr', 1, 'verified', 'active', ?, ?)
        `)
        .run(userId, String(email).toLowerCase().trim(), passwordHash, String(fullName || 'Super Admin WhatsAds').trim(), now, now);

      database
        .prepare(`
          INSERT INTO sessions (id, user_id, token_hash, device_label, ip_address, mfa_verified, expires_at, created_at)
          VALUES (?, ?, ?, ?, ?, 1, ?, ?)
        `)
        .run(sessionId, userId, tokenHash, req.headers['user-agent']?.slice(0, 120) || 'Admin Browser', req.ip || null, expiresAt, now);

      database
        .prepare(`INSERT INTO notification_preferences (user_id, updated_at) VALUES (?, ?)`)
        .run(userId, now);
    });

    logAudit({
      actorUserId: userId,
      actorRole: 'super_admin',
      action: 'ADMIN_BOOTSTRAP_CLAIMED',
      targetType: 'user',
      targetId: userId,
      ipAddress: req.ip || null,
    });

    await syncTablesToPostgresNow(['users', 'sessions', 'notification_preferences']);
    setSessionCookie(req, res, rawToken);
    res.status(201).json({
      token: rawToken,
      user: {
        id: userId,
        email: String(email).toLowerCase().trim(),
        role: 'super_admin',
        fullName: String(fullName || 'Super Admin WhatsAds').trim(),
        countryCode: 'BJ',
        emailVerified: true,
        mfaEnabled: false,
        capabilities: getEffectiveRoleCapabilities('super_admin'),
      },
    });
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AdminAlreadyClaimedError') {
      res.status(409).json({ error: 'Le compte Super Administrateur initial a déjà été configuré.' });
      return;
    }
    const message = err instanceof Error && err.message.includes('UNIQUE') ? 'Cet email existe déjà.' : 'Impossible de créer le compte administrateur.';
    res.status(400).json({ error: message });
  }
});

// Public Registration (Advertiser, Publisher, or Agency via Email OR Mobile Phone)
authRouter.post('/register', async (req, res) => {
  const {
    authMethod = 'email', // 'email' | 'phone'
    email,
    phone,
    password,
    fullName,
    role,
    countryCode,
    preferredLanguage,
    companyName,
    publicName,
    acceptTerms,
    referralCode,
    geoChallengeToken,
    geoChallengeAnswer,
  } = req.body ?? {};

  const allowedPublicRoles: UserRole[] = ['advertiser', 'publisher', 'agency'];
  const selectedRole: UserRole = allowedPublicRoles.includes(role) ? role : 'advertiser';

  if (!password || typeof password !== 'string' || password.length < 8) {
    res.status(400).json({ error: 'Le mot de passe doit contenir au moins 8 caractères.' });
    return;
  }
  if (!fullName || typeof fullName !== 'string' || fullName.trim().length < 2) {
    res.status(400).json({ error: 'Nom complet requis.' });
    return;
  }
  if (!acceptTerms) {
    res.status(400).json({ error: 'Vous devez accepter les conditions générales et la politique de confidentialité.' });
    return;
  }

  await ensureDynamicConfigFreshFromSupabase();
  const db = getDb();
  const country = typeof countryCode === 'string' && countryCode.length === 2 ? countryCode.toUpperCase() : 'BJ';

  let cleanEmail = '';
  let cleanPhone: string | null = null;
  let verificationChannel: 'email' | 'sms' = 'email';
  let verificationTarget = '';

  const isPhonePrimary = authMethod === 'phone' || (!email && Boolean(phone));

  if (isPhonePrimary) {
    // 1. Strict anti-VoIP, anti-disposable phone verification (Twilio Lookup v2 + Numbering Plan)
    if (!phone || typeof phone !== 'string') {
      res.status(400).json({ error: 'Numéro de téléphone mobile requis pour l’inscription par téléphone.' });
      return;
    }

    const phoneCheck = await validatePhoneRealness(phone, country);
    if (!phoneCheck.valid) {
      recordForensicIncident({
        userRole: selectedRole || 'visitor',
        actorType: selectedRole === 'advertiser' ? 'advertiser' : selectedRole === 'agency' ? 'agency' : 'publisher',
        channelType: 'auth_identity',
        sourceModule: 'auth_phone_validation',
        incidentCategory: 'disposable_identity',
        methodCode: 'VOIP_OR_DISPOSABLE_PHONE',
        severity: 'high',
        actionTaken: 'signup_blocked',
        cause: phoneCheck.reason || 'Numéro VoIP ou jetable refusé',
        reason: `Tentative d'inscription avec numéro refusé (${country}).`,
        ipAddress: extractClientIp(req),
        countryClaimed: country,
        userAgent: req.headers['user-agent'] || null,
        requestPath: '/api/v1/auth/register',
        httpStatus: 400,
        headers: req.headers,
      });
      res.status(400).json({ error: phoneCheck.reason || 'Numéro de téléphone invalide ou refusé.' });
      return;
    }

    cleanPhone = phoneCheck.normalizedPhone;
    await ensureUserByIdentifierFreshFromSupabase({ phone: cleanPhone });
    const existingPhone = db.prepare('SELECT id FROM users WHERE phone = ?').get(cleanPhone);
    if (existingPhone) {
      res.status(409).json({ error: 'Un compte existe déjà avec ce numéro de téléphone.' });
      return;
    }

    // Geographic coherence & anti-VPN/Datacenter check BEFORE dispatching any SMS
    const geoCheck = await evaluateGeoCoherence({
      ipAddress: extractClientIp(req),
      headers: req.headers,
      expectedCountryCode: country,
    });
    if (geoCheck.triggerChallenge) {
      if (geoChallengeToken && geoChallengeAnswer) {
        const challengeVerif = verifyGeoChallenge({
          token: String(geoChallengeToken),
          answer: String(geoChallengeAnswer),
          targetIdentifier: cleanPhone,
        });
        if (!challengeVerif.valid) {
          const freshChallenge = createGeoChallenge({
            expectedCountry: geoCheck.expectedCountry,
            detectedCountry: geoCheck.detectedCountry,
            reasons: geoCheck.reasons,
            targetIdentifier: cleanPhone,
          });
          res.status(403).json({
            error: challengeVerif.reason || 'Contrôle de sécurité géographique refusé.',
            geoChallengeRequired: true,
            geoChallenge: freshChallenge,
          });
          return;
        }
      } else {
        const challenge = createGeoChallenge({
          expectedCountry: geoCheck.expectedCountry,
          detectedCountry: geoCheck.detectedCountry,
          reasons: geoCheck.reasons,
          targetIdentifier: cleanPhone,
        });
        recordForensicIncident({
          userRole: selectedRole || 'visitor',
          actorType: selectedRole === 'advertiser' ? 'advertiser' : selectedRole === 'agency' ? 'agency' : 'publisher',
          channelType: 'auth_identity',
          sourceModule: 'auth_geo_coherence',
          incidentCategory: 'anti_vpn_shield',
          methodCode: geoCheck.isVpnOrDatacenter ? 'VPN_DATACENTER_SIGNUP' : 'GEO_MISMATCH_SIGNUP',
          severity: geoCheck.isVpnOrDatacenter ? 'high' : 'medium',
          actionTaken: 'geo_challenge_triggered',
          cause: geoCheck.reasons[0] || 'Incohérence géographique ou VPN à l’inscription',
          reason: geoCheck.reasons.join(' | ') || 'Défi anti-robot/géographique déclenché.',
          ipAddress: geoCheck.ipAddress,
          countryClaimed: geoCheck.expectedCountry,
          countryDetected: geoCheck.detectedCountry,
          ispOrAsn: geoCheck.ispOrOrg,
          userAgent: req.headers['user-agent'] || null,
          requestPath: '/api/v1/auth/register',
          httpStatus: 403,
          headers: req.headers,
        });
        res.status(403).json({
          error:
            geoCheck.reasons[0] ||
            'Vérification de sécurité requise suite à une incohérence géographique ou connexion VPN.',
          geoChallengeRequired: true,
          geoChallenge: challenge,
        });
        return;
      }
    }

    // Optional email provided during phone signup
    if (email && typeof email === 'string' && email.trim().length > 0) {
      const emailCheck = await validateEmailRealness(email);
      if (!emailCheck.valid) {
        res.status(400).json({ error: emailCheck.reason || 'Adresse e-mail refusée.' });
        return;
      }
      await ensureUserByIdentifierFreshFromSupabase({ email: emailCheck.normalizedEmail });
      const existingEmail = findUserByEmailOrCanonical(db, emailCheck.normalizedEmail);
      if (existingEmail) {
        res.status(409).json({ error: 'Un compte existe déjà avec cet e-mail.' });
        return;
      }
      cleanEmail = emailCheck.normalizedEmail;
    } else {
      // Deterministic unique placeholder complying with NOT NULL SQLite user schema
      cleanEmail = `${cleanPhone.replace(/[^0-9]/g, '')}@mobile.whatsads.com`;
    }

    verificationChannel = 'sms';
    verificationTarget = cleanPhone;
  } else {
    // 2. Strict 3-level anti-disposable, DNS MX & anti-aliasing email verification
    if (!email || typeof email !== 'string' || !email.includes('@')) {
      res.status(400).json({ error: 'Adresse e-mail valide requise.' });
      return;
    }

    const emailCheck = await validateEmailRealness(email);
    if (!emailCheck.valid) {
      recordForensicIncident({
        userEmail: String(email).slice(0, 120),
        userRole: selectedRole || 'visitor',
        actorType: selectedRole === 'advertiser' ? 'advertiser' : selectedRole === 'agency' ? 'agency' : 'publisher',
        channelType: 'auth_identity',
        sourceModule: 'auth_email_validation',
        incidentCategory: 'disposable_identity',
        methodCode: 'DISPOSABLE_OR_INVALID_EMAIL',
        severity: 'medium',
        actionTaken: 'signup_blocked',
        cause: emailCheck.reason || 'Adresse e-mail jetable ou sans MX',
        reason: `Inscription bloquée pour e-mail non conforme (${emailCheck.reason || 'MX/jetable'}).`,
        ipAddress: extractClientIp(req),
        countryClaimed: country,
        userAgent: req.headers['user-agent'] || null,
        requestPath: '/api/v1/auth/register',
        httpStatus: 400,
        headers: req.headers,
      });
      res.status(400).json({ error: emailCheck.reason || 'Adresse e-mail refusée (domaine jetable ou MX manquant).' });
      return;
    }

    cleanEmail = emailCheck.normalizedEmail;
    await ensureUserByIdentifierFreshFromSupabase({ email: cleanEmail });
    const existingEmail = findUserByEmailOrCanonical(db, cleanEmail);
    if (existingEmail) {
      res.status(409).json({ error: 'Un compte existe déjà avec cette adresse e-mail.' });
      return;
    }

    // Optional phone validation during email signup
    if (phone && typeof phone === 'string' && phone.trim().length > 0) {
      const phoneCheck = await validatePhoneRealness(phone, country);
      if (!phoneCheck.valid) {
        res.status(400).json({ error: phoneCheck.reason || 'Numéro de téléphone non conforme.' });
        return;
      }
      cleanPhone = phoneCheck.normalizedPhone;
      await ensureUserByIdentifierFreshFromSupabase({ phone: cleanPhone });
      const existingPhone = db.prepare('SELECT id FROM users WHERE phone = ?').get(cleanPhone);
      if (existingPhone) {
        res.status(409).json({ error: 'Ce numéro de téléphone est déjà associé à un autre compte.' });
        return;
      }
    }

    verificationChannel = 'email';
    verificationTarget = cleanEmail;
  }

  const countryRow = db
    .prepare('SELECT currency FROM countries_compliance WHERE country_code = ?')
    .get(country) as { currency: string } | undefined;
  const currency = countryRow?.currency ?? getDefaultCurrencyForCountry(country);

  const now = new Date().toISOString();
  const userId = randomUUID();
  const passwordHash = hashPassword(password);
  const { rawToken, tokenHash } = generateSessionToken();
  const sessionId = randomUUID();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const otpConfig = getOtpConfig();
  const otpCode = generateOtpCode(otpConfig.length);
  const otpExpiryMinutes = 5;
  const otpExpiresAt = new Date(Date.now() + otpExpiryMinutes * 60 * 1000).toISOString();
  const otpId = randomUUID();
  const codeHash = hashOtpCode(otpCode, userId);

  withTransaction((database) => {
    database
      .prepare(`
        INSERT INTO users (id, email, phone, password_hash, role, full_name, country_code, preferred_language, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(userId, cleanEmail, cleanPhone, passwordHash, selectedRole, fullName.trim(), country, preferredLanguage || 'fr', now, now);

    // Record versioned consent
    database
      .prepare(`
        INSERT INTO consents (id, user_id, policy_type, policy_version, accepted, ip_address, recorded_at)
        VALUES (?, ?, 'CGU_PRIVACY_V1', '2026.1', 1, ?, ?)
      `)
      .run(randomUUID(), userId, req.ip || null, now);

    database
      .prepare(`INSERT INTO notification_preferences (user_id, updated_at) VALUES (?, ?)`)
      .run(userId, now);

    if (selectedRole === 'advertiser') {
      database
        .prepare(`
          INSERT INTO advertiser_profiles (id, user_id, company_name, sector, country_code, created_at, updated_at)
          VALUES (?, ?, ?, 'commerce', ?, ?, ?)
        `)
        .run(randomUUID(), userId, String(companyName || fullName).trim(), country, now, now);
      ensureUserWallet('advertiser', userId, currency);
    } else if (selectedRole === 'publisher') {
      const pubId = randomUUID();
      const defaultPrefixes = JSON.stringify([getDefaultPrefixForCountry(country)]);
      const defaultWeights = JSON.stringify({ [country]: 100 });
      const calibrationToken = `cal_${randomBytes(6).toString('hex')}`;
      database
        .prepare(`
          INSERT INTO publisher_profiles (
            id, user_id, public_name, country_code, contact_country_prefixes_json,
            audience_country_weights_json, calibration_token, currency, onboarding_completed, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
        `)
        .run(pubId, userId, String(publicName || fullName).trim(), country, defaultPrefixes, defaultWeights, calibrationToken, currency, now, now);
      ensureUserWallet('publisher', userId, currency);
    } else if (selectedRole === 'agency') {
      const orgId = randomUUID();
      database
        .prepare(`
          INSERT INTO organizations (id, name, org_type, owner_user_id, country_code, legal_rep_name, default_currency, created_at)
          VALUES (?, ?, 'agency', ?, ?, ?, ?, ?)
        `)
        .run(orgId, String(companyName || `${fullName} Agency`).trim(), userId, country, fullName, currency, now);
      database
        .prepare(`
          INSERT INTO organization_members (id, organization_id, user_id, member_role, created_at)
          VALUES (?, ?, ?, 'owner', ?)
        `)
        .run(randomUUID(), orgId, userId, now);
      ensureUserWallet('advertiser', userId, currency);
    }

    // Create OTP verification challenge with strictly 5-minute validity
    database
      .prepare(`
        INSERT INTO otp_challenges (id, user_id, channel, target, code_hash, purpose, expires_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        otpId,
        userId,
        verificationChannel,
        verificationTarget,
        codeHash,
        verificationChannel === 'sms' ? 'verify_phone' : 'verify_email',
        otpExpiresAt,
        now
      );

    // Anti-self-referral check (supports WA-XXXX or user ID prefix)
    if (referralCode && typeof referralCode === 'string' && referralCode.trim().length > 3) {
      const refUserId = resolveReferrerUserByCode(referralCode);
      if (refUserId && refUserId !== userId) {
        database
          .prepare(`
            INSERT INTO referrals (id, referrer_user_id, referred_user_id, referral_code, currency, status, created_at)
            VALUES (?, ?, ?, ?, ?, 'pending', ?)
          `)
          .run(randomUUID(), refUserId, userId, referralCode.trim().toUpperCase(), currency, now);
      }
    }

    database
      .prepare(`
        INSERT INTO sessions (id, user_id, token_hash, device_label, ip_address, mfa_verified, expires_at, created_at)
        VALUES (?, ?, ?, ?, ?, 0, ?, ?)
      `)
      .run(sessionId, userId, tokenHash, req.headers['user-agent']?.slice(0, 120) || 'Web Browser', req.ip || null, expiresAt, now);
  });

  sendNotification({
    userId,
    title: 'Bienvenue sur WhatsAds V1',
    body:
      verificationChannel === 'sms'
        ? `Votre compte a été créé. Un code de sécurité SMS a été émis pour le ${cleanPhone} (valable 5 minutes).`
        : `Votre compte a été créé. Un code de sécurité e-mail a été émis (valable 5 minutes).`,
    channel: 'in_app',
    dedupKey: `welcome_${userId}`,
  });

  // Dispatch OTP according to chosen channel and report real delivery outcome
  let otpDelivered = false;
  let otpDeliveryError: string | null = null;
  if (verificationChannel === 'sms' && cleanPhone) {
    const smsRes = await sendTwilioOtpSms({
      to: cleanPhone,
      code: otpCode,
      expiryMinutes: otpExpiryMinutes,
    });
    otpDelivered = smsRes.sent;
    if (!smsRes.sent) {
      otpDeliveryError = smsRes.error || 'Service SMS (Twilio) non activé ou indisponible.';
    }
  } else if (verificationChannel === 'email') {
    if (!otpConfig.sendViaEmail) {
      otpDeliveryError = "L'envoi des codes OTP par e-mail est désactivé dans la configuration système.";
    } else {
      const mailRes = await sendSmtpEmail({
        to: cleanEmail,
        subject: 'Votre code de vérification WhatsAds',
        text: `Bonjour ${fullName.trim()},\n\nVotre code de vérification OTP WhatsAds est : ${otpCode}\nIl est valable pendant ${otpExpiryMinutes} minutes.\n\nL'équipe WhatsAds`,
      });
      otpDelivered = mailRes.sent;
      if (!mailRes.sent) {
        otpDeliveryError = mailRes.reason || "Serveur d'envoi d'e-mails (SMTP) non activé ou indisponible.";
      }
    }
  }

  if (!otpDelivered) {
    const admins = db
      .prepare("SELECT id FROM users WHERE role IN ('super_admin', 'support') AND status = 'active'")
      .all() as Array<{ id: string }>;
    for (const admin of admins) {
      sendNotification({
        userId: admin.id,
        title: `Échec envoi OTP inscription (${verificationChannel.toUpperCase()})`,
        body: `L'utilisateur ${fullName.trim()} (${verificationTarget}) s'est inscrit mais la livraison OTP a échoué : ${otpDeliveryError}`,
        channel: 'in_app',
        dedupKey: `otp_fail_reg_${userId}_${admin.id}`,
      });
    }
  }

  logAudit({
    actorUserId: userId,
    actorRole: selectedRole,
    action: 'USER_REGISTERED',
    targetType: 'user',
    targetId: userId,
    details: { authMethod, channel: verificationChannel, target: verificationTarget, otpDelivered, otpDeliveryError },
    ipAddress: req.ip || null,
  });

  schedulePostgresTablesSync(
    [
      'users',
      'consents',
      'notification_preferences',
      'advertiser_profiles',
      'publisher_profiles',
      'organizations',
      'organization_members',
      'wallets',
      'otp_challenges',
      'referrals',
      'sessions',
      'notifications',
    ],
    200
  );
  invalidatePublicTrustCache();
  setSessionCookie(req, res, rawToken);
  res.status(201).json({
    token: rawToken,
    otpChallengeId: otpId,
    otpExpiresAt,
    otpExpiryMinutes,
    verificationChannel,
    verificationTarget,
    otpDelivered,
    otpDeliveryError,
    requiresVerification: true,
    requiresEmailVerification: verificationChannel === 'email',
    requiresPhoneVerification: verificationChannel === 'sms',
    user: {
      id: userId,
      email: cleanEmail,
      phone: cleanPhone,
      role: selectedRole,
      fullName: fullName.trim(),
      countryCode: country,
      currency,
      emailVerified: false,
      phoneVerified: false,
      hasSeenOnboarding: false,
      verificationChannel,
      verificationTarget,
      otpExpiresAt,
      otpDelivered,
      otpDeliveryError,
      mfaEnabled: false,
    },
  });
});

// Login (supports Email OR Mobile Phone identifier)
authRouter.post('/login', async (req, res) => {
  const { identifier, email, phone, password, totpCode } = req.body ?? {};
  const loginInput = String(identifier || email || phone || '').trim();

  if (!loginInput || !password) {
    res.status(400).json({ error: 'Identifiant (email ou numéro de téléphone) et mot de passe requis.' });
    return;
  }

  await ensureDynamicConfigFreshFromSupabase();
  const db = getDb();
  let user:
    | {
        id: string;
        email: string;
        phone: string | null;
        password_hash: string;
        role: UserRole;
        full_name: string;
        country_code: string;
        preferred_language: string;
        email_verified: number;
        phone_verified: number;
        mfa_enabled: number;
        mfa_secret: string | null;
        status: string;
      }
    | undefined;

  if (loginInput.includes('@')) {
    await ensureUserByIdentifierFreshFromSupabase({ email: loginInput });
    const canonEmail = canonicalizeEmail(loginInput);
    if (canonEmail !== loginInput.toLowerCase()) {
      await ensureUserByIdentifierFreshFromSupabase({ email: canonEmail });
    }
    const matched = findUserByEmailOrCanonical(db, loginInput);
    if (matched) {
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(matched.id) as typeof user;
    }
  } else {
    const normalized = normalizePhoneNumber(loginInput);
    await ensureUserByIdentifierFreshFromSupabase({ phone: normalized });
    if (normalized !== loginInput) {
      await ensureUserByIdentifierFreshFromSupabase({ phone: loginInput });
    }
    user = db
      .prepare('SELECT * FROM users WHERE phone = ? OR phone = ?')
      .get(loginInput, normalized) as typeof user;
  }

  const loginLockKey = `login:${loginInput.toLowerCase().slice(0, 160)}`;
  if (isAuthFailureLocked(loginLockKey, 8)) {
    res.status(429).json({
      error: 'Trop de tentatives de connexion échouées pour ce compte. Veuillez patienter 5 minutes avant de réessayer.',
    });
    return;
  }

  if (!user || !verifyPassword(String(password), user.password_hash)) {
    recordAuthFailure(loginLockKey, 5 * 60_000);
    res.status(401).json({ error: 'Identifiants incorrects.' });
    return;
  }

  if (user.status !== 'active') {
    res.status(403).json({ error: 'Ce compte est suspendu ou désactivé.' });
    return;
  }

  const mfaLoginLockKey = `mfa_login:${user.id}`;
  if (user.mfa_enabled === 1 && user.mfa_secret) {
    if (!totpCode) {
      res.status(403).json({ error: 'Code MFA requis.', mfaRequired: true });
      return;
    }
    if (isAuthFailureLocked(mfaLoginLockKey, 5)) {
      res.status(429).json({
        error: 'Trop de codes MFA incorrects. Veuillez patienter 15 minutes avant de réessayer.',
      });
      return;
    }
    const decryptedMfaSecret = decryptSensitivePii(user.mfa_secret);
    if (!verifyTotpCode(decryptedMfaSecret, String(totpCode))) {
      recordAuthFailure(mfaLoginLockKey, 15 * 60_000);
      res.status(401).json({ error: 'Code MFA invalide.' });
      return;
    }
    clearAuthFailures(mfaLoginLockKey);
  }
  clearAuthFailures(loginLockKey);

  const { rawToken, tokenHash } = generateSessionToken();
  const sessionId = randomUUID();
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  db.prepare(`
    INSERT INTO sessions (id, user_id, token_hash, device_label, ip_address, mfa_verified, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    sessionId,
    user.id,
    tokenHash,
    req.headers['user-agent']?.slice(0, 120) || 'Web Browser',
    req.ip || null,
    user.mfa_enabled,
    expiresAt,
    now
  );

  logAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'USER_LOGIN',
    targetType: 'session',
    targetId: sessionId,
    ipAddress: req.ip || null,
  });

  let loginOtpExpiresAt: string | undefined;
  let verificationChannel: 'email' | 'sms' = 'email';
  let verificationTarget = user.email;
  let otpDelivered = true;
  let otpDeliveryError: string | null = null;

  const isAccountVerified = user.email_verified === 1 || user.phone_verified === 1;
  const isUnverifiedNormalUser = !isAccountVerified && !ADMIN_ROLES.includes(user.role);

  if (isUnverifiedNormalUser) {
    const isMobileUser = Boolean(user.phone && user.email.endsWith('@mobile.whatsads.com'));
    verificationChannel = isMobileUser ? 'sms' : 'email';
    verificationTarget = (isMobileUser && user.phone) ? user.phone : user.email;

    const activeChallenge = db
      .prepare(`
        SELECT id, channel, target, expires_at FROM otp_challenges
        WHERE user_id = ? AND verified_at IS NULL AND datetime(expires_at) > datetime('now')
        ORDER BY created_at DESC LIMIT 1
      `)
      .get(user.id) as { id: string; channel: 'email' | 'sms'; target: string; expires_at: string } | undefined;

    if (activeChallenge) {
      loginOtpExpiresAt = activeChallenge.expires_at;
      verificationChannel = activeChallenge.channel;
      verificationTarget = activeChallenge.target;
      if (verificationChannel === 'sms') {
        const twilio = getTwilioRuntimeConfig();
        otpDelivered = Boolean(twilio.enabled && twilio.accountSid && twilio.authToken);
        if (!otpDelivered) {
          otpDeliveryError = 'Service SMS (Twilio) non activé ou indisponible.';
        }
      } else {
        const otpConfig = getOtpConfig();
        const smtp = getSmtpRuntimeConfig();
        otpDelivered = Boolean(otpConfig.sendViaEmail && smtp.enabled && smtp.host && smtp.fromEmail);
        if (!otpDelivered) {
          otpDeliveryError = "Serveur d'envoi d'e-mails (SMTP) non activé ou indisponible.";
        }
      }
    } else {
      const otpConfig = getOtpConfig();
      const otpCode = generateOtpCode(otpConfig.length);
      const otpId = randomUUID();
      const expiryMinutes = 5;
      loginOtpExpiresAt = new Date(Date.now() + expiryMinutes * 60 * 1000).toISOString();
      const codeHash = hashOtpCode(otpCode, user.id);

      db.prepare(`
        INSERT INTO otp_challenges (id, user_id, channel, target, code_hash, purpose, expires_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        otpId,
        user.id,
        verificationChannel,
        verificationTarget,
        codeHash,
        verificationChannel === 'sms' ? 'verify_phone' : 'verify_email',
        loginOtpExpiresAt,
        now
      );

      if (verificationChannel === 'sms' && user.phone) {
        const smsRes = await sendTwilioOtpSms({
          to: user.phone,
          code: otpCode,
          expiryMinutes,
        });
        otpDelivered = smsRes.sent;
        if (!smsRes.sent) {
          otpDeliveryError = smsRes.error || 'Service SMS (Twilio) non activé ou indisponible.';
        }
      } else if (verificationChannel === 'email') {
        if (!otpConfig.sendViaEmail) {
          otpDelivered = false;
          otpDeliveryError = "L'envoi des codes OTP par e-mail est désactivé dans la configuration système.";
        } else {
          const mailRes = await sendSmtpEmail({
            to: user.email,
            subject: 'Votre code de vérification WhatsAds',
            text: `Bonjour ${user.full_name},\n\nVotre code de vérification OTP WhatsAds est : ${otpCode}\nIl est valable pendant ${expiryMinutes} minutes.\n\nL'équipe WhatsAds`,
          });
          otpDelivered = mailRes.sent;
          if (!mailRes.sent) {
            otpDeliveryError = mailRes.reason || "Serveur d'envoi d'e-mails (SMTP) non activé ou indisponible.";
          }
        }
      }
    }
  }

  schedulePostgresTablesSync(['sessions', 'otp_challenges'], 200);
  setSessionCookie(req, res, rawToken);
  res.json({
    token: rawToken,
    requiresVerification: isUnverifiedNormalUser,
    requiresEmailVerification: isUnverifiedNormalUser && verificationChannel === 'email',
    requiresPhoneVerification: isUnverifiedNormalUser && verificationChannel === 'sms',
    verificationChannel,
    verificationTarget,
    otpExpiresAt: loginOtpExpiresAt,
    otpDelivered: isUnverifiedNormalUser ? otpDelivered : true,
    otpDeliveryError: isUnverifiedNormalUser ? otpDeliveryError : null,
    user: {
      id: user.id,
      email: user.email,
      phone: user.phone,
      role: user.role,
      fullName: user.full_name,
      countryCode: user.country_code,
      preferredLanguage: user.preferred_language,
      emailVerified: user.email_verified === 1,
      phoneVerified: user.phone_verified === 1,
      hasSeenOnboarding: Boolean((user as unknown as { has_seen_onboarding?: number }).has_seen_onboarding),
      verificationChannel,
      verificationTarget,
      otpExpiresAt: loginOtpExpiresAt,
      otpDelivered: isUnverifiedNormalUser ? otpDelivered : true,
      otpDeliveryError: isUnverifiedNormalUser ? otpDeliveryError : null,
      mfaEnabled: user.mfa_enabled === 1,
      ...(ADMIN_ROLES.includes(user.role)
        ? { capabilities: getEffectiveRoleCapabilities(user.role) }
        : {}),
    },
  });
});

// Verify OTP (Email or SMS, 5-minute expiration & anti-bruteforce lock)
authRouter.post('/verify-otp', authenticateSession, async (req: AuthRequest, res) => {
  const { code } = req.body ?? {};
  if (!code || typeof code !== 'string') {
    res.status(400).json({ error: 'Code OTP requis.' });
    return;
  }

  await ensureDynamicConfigFreshFromSupabase();
  await ensureOperationalTablesFreshFromSupabase(`otp_${req.user!.id}`, ['otp_challenges'], 2_000);
  const db = getDb();
  const challenge = db
    .prepare(`
      SELECT * FROM otp_challenges
      WHERE user_id = ? AND verified_at IS NULL
      ORDER BY created_at DESC LIMIT 1
    `)
    .get(req.user!.id) as
    | { id: string; channel: string; target: string; purpose: string; code_hash: string; expires_at: string; attempts: number }
    | undefined;

  if (!challenge) {
    res.status(404).json({ error: 'Aucun défi OTP actif. Veuillez cliquer sur Renvoyer un code.' });
    return;
  }
  const otpConfig = getOtpConfig();
  if (new Date(challenge.expires_at).getTime() < Date.now()) {
    res.status(400).json({
      error: 'Code OTP expiré (délai de 5 minutes dépassé). Veuillez en demander un nouveau.',
      expired: true,
    });
    return;
  }

  // Atomically reserve one verification attempt to prevent parallel brute-force races
  const attemptClaim = db
    .prepare('UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ? AND verified_at IS NULL AND attempts < ?')
    .run(challenge.id, otpConfig.maxAttempts);
  if (attemptClaim.changes !== 1) {
    res.status(429).json({
      error: 'Trop de tentatives erronées (code verrouillé par mesure de sécurité). Veuillez demander un nouveau code.',
      locked: true,
    });
    return;
  }

  const trimmedCode = code.trim();
  const valid =
    verifyOtpCodeHash(trimmedCode, req.user!.id, challenge.code_hash) ||
    safeEqualHex(hashToken(trimmedCode), challenge.code_hash);

  if (!valid) {
    schedulePostgresTablesSync(['otp_challenges'], 250);
    const remaining = Math.max(0, otpConfig.maxAttempts - (challenge.attempts + 1));
    res.status(400).json({
      error: remaining > 0
        ? `Code OTP incorrect. ${remaining} tentative(s) restante(s).`
        : 'Code OTP incorrect. Nombre maximal de tentatives atteint, veuillez demander un nouveau code.',
      attemptsRemaining: remaining,
    });
    return;
  }

  const now = new Date().toISOString();
  withTransaction((database) => {
    database.prepare('UPDATE otp_challenges SET verified_at = ? WHERE id = ?').run(now, challenge.id);
    if (challenge.purpose === 'verify_phone' || challenge.channel === 'sms') {
      database.prepare('UPDATE users SET phone_verified = 1, updated_at = ? WHERE id = ?').run(now, req.user!.id);
      if (req.user!.email.endsWith('@mobile.whatsads.com')) {
        database.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(req.user!.id);
      }
    } else {
      database.prepare('UPDATE users SET email_verified = 1, updated_at = ? WHERE id = ?').run(now, req.user!.id);
    }
  });

  invalidateSessionCache(undefined, req.user!.id);
  schedulePostgresTablesSync(['otp_challenges', 'users'], 200);

  logAudit({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    action: challenge.channel === 'sms' ? 'USER_PHONE_VERIFIED' : 'USER_EMAIL_VERIFIED',
    targetType: 'user',
    targetId: req.user!.id,
    ipAddress: req.ip || null,
  });

  const refreshed = db
    .prepare('SELECT email_verified, phone_verified FROM users WHERE id = ?')
    .get(req.user!.id) as { email_verified: number; phone_verified: number } | undefined;

  res.json({
    verified: true,
    emailVerified: refreshed ? refreshed.email_verified === 1 : challenge.channel !== 'sms',
    phoneVerified: refreshed ? refreshed.phone_verified === 1 : challenge.channel === 'sms',
    message: 'Vérification réussie ! Accès complet au tableau de bord débloqué.',
  });
});

// Request new OTP (Email or SMS, 60s cooldown + anti-toll-fraud rate limit + fresh 5-minute challenge)
authRouter.post('/resend-otp', authenticateSession, async (req: AuthRequest, res) => {
  await ensureDynamicConfigFreshFromSupabase();
  await ensureOperationalTablesFreshFromSupabase(`otp_${req.user!.id}`, ['otp_challenges'], 2_000);
  const db = getDb();

  // Enforce 60-second cooldown between resends
  const recent = db
    .prepare(`
      SELECT created_at, channel, target FROM otp_challenges
      WHERE user_id = ? AND purpose IN ('verify_email', 'verify_phone', 'certify_phone')
      ORDER BY created_at DESC LIMIT 1
    `)
    .get(req.user!.id) as { created_at: string; channel: 'email' | 'sms'; target: string } | undefined;

  if (recent) {
    const elapsedSec = (Date.now() - new Date(recent.created_at).getTime()) / 1000;
    if (elapsedSec < 60) {
      const waitSec = Math.ceil(60 - elapsedSec);
      res.status(429).json({
        error: `Veuillez patienter ${waitSec} seconde(s) avant de demander un nouveau code.`,
        cooldownRemaining: waitSec,
      });
      return;
    }
  }

  const channel = recent?.channel || (req.user!.email.endsWith('@mobile.whatsads.com') ? 'sms' : 'email');
  const target = channel === 'sms' ? (recent?.target || req.user!.phone || '') : req.user!.email;

  const otpConfig = getOtpConfig();
  if (channel === 'sms') {
    const twilio = getTwilioRuntimeConfig();
    if (!target || !twilio.enabled || !twilio.accountSid || !twilio.authToken) {
      res.status(503).json({
        error:
          "L'envoi de codes OTP par SMS (Twilio) n'est pas encore activé sur le serveur. Contactez le support WhatsAds pour valider votre compte.",
        deliveryConfigured: false,
      });
      return;
    }
  } else {
    const smtp = getSmtpRuntimeConfig();
    if (!otpConfig.sendViaEmail || !smtp.enabled || !smtp.host || !smtp.fromEmail) {
      res.status(503).json({
        error:
          "L'envoi de codes OTP par e-mail (SMTP) n'est pas encore activé sur le serveur. Contactez le support WhatsAds pour valider votre compte.",
        deliveryConfigured: false,
      });
      return;
    }
  }

  const limitCheck = checkOtpAntiTollFraudLimit(db, req.user!.id, target, channel);
  if (!limitCheck.allowed) {
    res.status(429).json({ error: limitCheck.reason });
    return;
  }

  const now = new Date().toISOString();
  // Invalidate any older unverified challenges
  db.prepare(`UPDATE otp_challenges SET expires_at = ? WHERE user_id = ? AND verified_at IS NULL`).run(now, req.user!.id);

  const otpCode = generateOtpCode(otpConfig.length);
  const otpId = randomUUID();
  const expiryMinutes = 5;
  const otpExpiresAt = new Date(Date.now() + expiryMinutes * 60 * 1000).toISOString();
  const codeHash = hashOtpCode(otpCode, req.user!.id);

  db.prepare(`
    INSERT INTO otp_challenges (id, user_id, channel, target, code_hash, purpose, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(otpId, req.user!.id, channel, target, codeHash, channel === 'sms' ? 'verify_phone' : 'verify_email', otpExpiresAt, now);

  if (channel === 'sms' && target) {
    const smsRes = await sendTwilioOtpSms({
      to: target,
      code: otpCode,
      expiryMinutes,
    });
    if (!smsRes.sent) {
      schedulePostgresTablesSync(['otp_challenges'], 250);
      res.status(502).json({
        error: smsRes.error || "Échec de l'envoi du SMS OTP via Twilio.",
        deliveryFailed: true,
      });
      return;
    }
  } else if (channel === 'email') {
    const mailRes = await sendSmtpEmail({
      to: target,
      subject: 'Nouveau code OTP WhatsAds',
      text: `Votre code de vérification WhatsAds est : ${otpCode}\nValable pendant ${expiryMinutes} minutes.\n\nL'équipe WhatsAds`,
    });
    if (!mailRes.sent) {
      schedulePostgresTablesSync(['otp_challenges'], 250);
      res.status(502).json({
        error: mailRes.reason || "Échec de l'envoi de l'e-mail OTP via SMTP.",
        deliveryFailed: true,
      });
      return;
    }
  }

  sendNotification({
    userId: req.user!.id,
    title: 'Nouveau code de vérification OTP',
    body: `Un nouveau code de vérification à usage unique a été envoyé (valable ${expiryMinutes} minutes).`,
    channel: 'in_app',
  });

  schedulePostgresTablesSync(['otp_challenges', 'notifications'], 200);
  res.json({
    sent: true,
    expiresAt: otpExpiresAt,
    expiryMinutes,
    cooldownSeconds: 60,
    verificationChannel: channel,
    verificationTarget: target,
    message: `Nouveau code OTP envoyé via ${channel === 'sms' ? 'SMS Twilio' : 'e-mail'} (valable 5 minutes).`,
  });
});

// Financial Golden Rule: Self-service Mobile Phone Certification via 5-min SMS OTP (required before withdrawals or campaign launches)
authRouter.post('/phone/request-verification', authenticateSession, async (req: AuthRequest, res) => {
  const { phone, countryCode, geoChallengeToken, geoChallengeAnswer } = req.body ?? {};
  const country = typeof countryCode === 'string' && countryCode.length === 2 ? countryCode.toUpperCase() : req.user!.countryCode || 'BJ';

  if (!phone || typeof phone !== 'string') {
    res.status(400).json({ error: 'Numéro de téléphone mobile requis.' });
    return;
  }

  const phoneCheck = await validatePhoneRealness(phone, country);
  if (!phoneCheck.valid) {
    recordForensicIncident({
      userId: req.user!.id,
      userRole: req.user!.role,
      channelType: 'auth_identity',
      sourceModule: 'phone_certification',
      incidentCategory: 'disposable_identity',
      methodCode: 'VOIP_OR_DISPOSABLE_PHONE',
      severity: 'high',
      actionTaken: 'phone_certification_blocked',
      cause: phoneCheck.reason || 'Numéro virtuel ou VoIP détecté lors de la certification mobile',
      reason: phoneCheck.reason || 'Numéro mobile invalide ou virtuel (VoIP interdit).',
      ipAddress: extractClientIp(req),
      countryClaimed: country,
      userAgent: req.headers['user-agent'] || null,
      requestPath: '/api/v1/auth/phone/request-verification',
      httpStatus: 400,
      headers: req.headers,
    });
    res.status(400).json({ error: phoneCheck.reason || 'Numéro mobile invalide ou virtuel (VoIP interdit).' });
    return;
  }

  await ensureDynamicConfigFreshFromSupabase();
  const cleanPhone = phoneCheck.normalizedPhone;
  await ensureUserByIdentifierFreshFromSupabase({ phone: cleanPhone });
  await ensureOperationalTablesFreshFromSupabase(`otp_${req.user!.id}`, ['otp_challenges'], 2_000);
  const db = getDb();

  const existingOther = db
    .prepare('SELECT id FROM users WHERE phone = ? AND id != ?')
    .get(cleanPhone, req.user!.id) as { id: string } | undefined;
  if (existingOther) {
    res.status(409).json({ error: 'Ce numéro de téléphone est déjà certifié sur un autre compte WhatsAds.' });
    return;
  }

  // Geographic coherence & VPN/Datacenter guard before sending any SMS
  const geoCheck = await evaluateGeoCoherence({
    ipAddress: extractClientIp(req),
    headers: req.headers,
    expectedCountryCode: country,
  });
  if (geoCheck.triggerChallenge) {
    if (geoChallengeToken && geoChallengeAnswer) {
      const challengeVerif = verifyGeoChallenge({
        token: String(geoChallengeToken),
        answer: String(geoChallengeAnswer),
        targetIdentifier: cleanPhone,
      });
      if (!challengeVerif.valid) {
        const freshChallenge = createGeoChallenge({
          expectedCountry: geoCheck.expectedCountry,
          detectedCountry: geoCheck.detectedCountry,
          reasons: geoCheck.reasons,
          targetIdentifier: cleanPhone,
        });
        res.status(403).json({
          error: challengeVerif.reason || 'Contrôle de sécurité géographique refusé.',
          geoChallengeRequired: true,
          geoChallenge: freshChallenge,
        });
        return;
      }
    } else {
      const challenge = createGeoChallenge({
        expectedCountry: geoCheck.expectedCountry,
        detectedCountry: geoCheck.detectedCountry,
        reasons: geoCheck.reasons,
        targetIdentifier: cleanPhone,
      });
      res.status(403).json({
        error:
          geoCheck.reasons[0] ||
          'Contrôle de sécurité requis suite à une incohérence géographique ou connexion VPN.',
        geoChallengeRequired: true,
        geoChallenge: challenge,
      });
      return;
    }
  }

  // Cooldown 60s
  const recent = db
    .prepare(`
      SELECT created_at FROM otp_challenges
      WHERE user_id = ? AND channel = 'sms' AND purpose IN ('certify_phone', 'verify_phone')
      ORDER BY created_at DESC LIMIT 1
    `)
    .get(req.user!.id) as { created_at: string } | undefined;
  if (recent) {
    const elapsedSec = (Date.now() - new Date(recent.created_at).getTime()) / 1000;
    if (elapsedSec < 60) {
      const waitSec = Math.ceil(60 - elapsedSec);
      res.status(429).json({
        error: `Veuillez patienter ${waitSec} seconde(s) avant de demander un nouveau SMS.`,
        cooldownRemaining: waitSec,
      });
      return;
    }
  }

  const limitCheck = checkOtpAntiTollFraudLimit(db, req.user!.id, cleanPhone, 'sms');
  if (!limitCheck.allowed) {
    res.status(429).json({ error: limitCheck.reason });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(`UPDATE otp_challenges SET expires_at = ? WHERE user_id = ? AND channel = 'sms' AND verified_at IS NULL`).run(
    now,
    req.user!.id
  );

  const otpConfig = getOtpConfig();
  const otpCode = generateOtpCode(otpConfig.length);
  const otpId = randomUUID();
  const expiryMinutes = 5;
  const otpExpiresAt = new Date(Date.now() + expiryMinutes * 60 * 1000).toISOString();
  const codeHash = hashOtpCode(otpCode, req.user!.id);

  db.prepare(`
    INSERT INTO otp_challenges (id, user_id, channel, target, code_hash, purpose, expires_at, created_at)
    VALUES (?, ?, 'sms', ?, ?, 'certify_phone', ?, ?)
  `).run(otpId, req.user!.id, cleanPhone, codeHash, otpExpiresAt, now);

  sendNotification({
    userId: req.user!.id,
    title: 'Certification Téléphone Mobile (OTP 5 min)',
    body: `Code de certification envoyé vers ${cleanPhone} (valable 5 minutes).`,
    channel: 'in_app',
  });

  const smsRes = await sendTwilioOtpSms({
    to: cleanPhone,
    code: otpCode,
    expiryMinutes,
  });

  schedulePostgresTablesSync(['otp_challenges', 'notifications'], 200);
  res.json({
    sent: true,
    normalizedPhone: cleanPhone,
    carrier: phoneCheck.carrier || null,
    smsDispatched: smsRes.sent,
    expiresAt: otpExpiresAt,
    expiryMinutes,
    cooldownSeconds: 60,
    message: `Code OTP SMS généré pour ${cleanPhone} (valable 5 minutes).`,
  });
});

authRouter.post('/phone/verify', authenticateSession, async (req: AuthRequest, res) => {
  const { code } = req.body ?? {};
  if (!code || typeof code !== 'string') {
    res.status(400).json({ error: 'Code OTP SMS requis.' });
    return;
  }

  await ensureDynamicConfigFreshFromSupabase();
  await ensureOperationalTablesFreshFromSupabase(`otp_${req.user!.id}`, ['otp_challenges'], 2_000);
  const db = getDb();
  const challenge = db
    .prepare(`
      SELECT * FROM otp_challenges
      WHERE user_id = ? AND channel = 'sms' AND purpose IN ('certify_phone', 'verify_phone') AND verified_at IS NULL
      ORDER BY created_at DESC LIMIT 1
    `)
    .get(req.user!.id) as
    | { id: string; target: string; code_hash: string; expires_at: string; attempts: number }
    | undefined;

  if (!challenge) {
    res.status(404).json({ error: 'Aucune demande de certification SMS active. Veuillez demander un code.' });
    return;
  }

  const otpConfig = getOtpConfig();
  if (new Date(challenge.expires_at).getTime() < Date.now()) {
    res.status(400).json({
      error: 'Code OTP SMS expiré (délai de 5 minutes dépassé). Demandez un nouveau code.',
      expired: true,
    });
    return;
  }

  // Atomically reserve one verification attempt to prevent parallel brute-force races
  const attemptClaim = db
    .prepare('UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ? AND verified_at IS NULL AND attempts < ?')
    .run(challenge.id, otpConfig.maxAttempts);
  if (attemptClaim.changes !== 1) {
    res.status(429).json({
      error: 'Trop de tentatives erronées. Veuillez demander un nouveau code SMS.',
      locked: true,
    });
    return;
  }

  if (!verifyOtpCodeHash(code.trim(), req.user!.id, challenge.code_hash)) {
    schedulePostgresTablesSync(['otp_challenges'], 250);
    const remaining = Math.max(0, otpConfig.maxAttempts - (challenge.attempts + 1));
    res.status(400).json({
      error: remaining > 0 ? `Code SMS incorrect. ${remaining} tentative(s) restante(s).` : 'Code SMS incorrect. Limite de tentatives atteinte.',
      attemptsRemaining: remaining,
    });
    return;
  }

  await ensureUserByIdentifierFreshFromSupabase({ phone: challenge.target });
  const conflict = db
    .prepare('SELECT id FROM users WHERE phone = ? AND id != ?')
    .get(challenge.target, req.user!.id) as { id: string } | undefined;
  if (conflict) {
    res.status(409).json({ error: 'Ce numéro de téléphone est déjà certifié sur un autre compte.' });
    return;
  }

  const now = new Date().toISOString();
  withTransaction((database) => {
    database.prepare('UPDATE otp_challenges SET verified_at = ? WHERE id = ?').run(now, challenge.id);
    database
      .prepare('UPDATE users SET phone = ?, phone_verified = 1, updated_at = ? WHERE id = ?')
      .run(challenge.target, now, req.user!.id);
  });

  invalidateSessionCache(undefined, req.user!.id);
  schedulePostgresTablesSync(['otp_challenges', 'users'], 200);

  logAudit({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    action: 'USER_PHONE_CERTIFIED',
    targetType: 'user',
    targetId: req.user!.id,
    details: { phone: challenge.target },
    ipAddress: req.ip || null,
  });

  res.json({
    verified: true,
    phone: challenge.target,
    phoneVerified: true,
    emailVerified: req.user!.emailVerified,
    message: 'Numéro de téléphone mobile certifié avec succès !',
  });
});

// Zero-SMS Financial Security Status (Withdrawal PIN, TOTP MFA, WebAuthn Passkeys, Free Email OTP)
authRouter.get('/financial-security', authenticateSession, async (req: AuthRequest, res) => {
  await ensureDynamicConfigFreshFromSupabase();
  await ensureOperationalTablesFreshFromSupabase(`sec_${req.user!.id}`, ['users', 'webauthn_credentials'], 5_000);
  res.json(getFinancialSecurityStatus(req.user!.id));
});

// Create or Update 4–6 digit Financial Withdrawal PIN (0 SMS cost, salted scrypt hash)
authRouter.post('/payout-pin', authenticateSession, async (req: AuthRequest, res) => {
  await ensureDynamicConfigFreshFromSupabase();
  await ensureUserByIdentifierFreshFromSupabase({ id: req.user!.id });
  const { payoutPin, currentPin, currentPassword } = req.body ?? {};
  const db = getDb();
  const status = getFinancialSecurityStatus(req.user!.id);

  if (status.hasPin) {
    // Updating an existing PIN requires either currentPin or currentPassword
    if (currentPin) {
      const check = verifyUserPayoutPin(req.user!.id, String(currentPin));
      if (!check.valid) {
        res.status(check.locked ? 429 : 401).json({ error: check.reason || 'Code PIN actuel incorrect.' });
        return;
      }
    } else if (currentPassword) {
      const u = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user!.id) as
        | { password_hash: string }
        | undefined;
      if (!u || !verifyPassword(String(currentPassword), u.password_hash)) {
        res.status(401).json({ error: 'Mot de passe actuel incorrect.' });
        return;
      }
    } else {
      res.status(400).json({ error: 'Renseignez votre Code PIN actuel ou votre mot de passe pour modifier votre PIN.' });
      return;
    }
  } else {
    // Setting PIN for the first time: verify password if provided (and allow smooth onboarding when signed in via active verified session)
    if (currentPassword) {
      const u = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user!.id) as
        | { password_hash: string }
        | undefined;
      if (!u || !verifyPassword(String(currentPassword), u.password_hash)) {
        res.status(401).json({ error: 'Mot de passe actuel incorrect.' });
        return;
      }
    }
  }

  try {
    const saved = saveUserPayoutPin(req.user!.id, String(payoutPin || ''));
    invalidateDynamicConfigCache(['system_settings']);
    await syncTablesToPostgresNow(['system_settings']);
    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: status.hasPin ? 'PAYOUT_PIN_UPDATED' : 'PAYOUT_PIN_CREATED',
      targetType: 'user',
      targetId: req.user!.id,
      ipAddress: req.ip || null,
    });
    res.json({
      configured: true,
      updatedAt: saved.updatedAt,
      message: 'Code PIN financier enregistré avec succès. Vos retraits sont protégés sans aucun SMS.',
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Code PIN invalide.' });
  }
});

// Request a Free 5-min Email OTP (SMTP) specifically to authorize a withdrawal (0 SMS)
authRouter.post('/finance/request-email-otp', authenticateSession, async (req: AuthRequest, res) => {
  await ensureDynamicConfigFreshFromSupabase();
  await ensureOperationalTablesFreshFromSupabase(`otp_${req.user!.id}`, ['otp_challenges'], 2_000);
  const db = getDb();
  const status = getFinancialSecurityStatus(req.user!.id);
  if (!status.canUseEmailOtp || !status.email) {
    res.status(400).json({
      error: 'Aucune adresse e-mail personnelle vérifiée sur ce compte. Utilisez votre Code PIN financier, MFA ou Passkey.',
    });
    return;
  }

  const recent = db
    .prepare(`
      SELECT created_at FROM otp_challenges
      WHERE user_id = ? AND channel = 'email' AND purpose = 'payout_confirm'
      ORDER BY created_at DESC LIMIT 1
    `)
    .get(req.user!.id) as { created_at: string } | undefined;

  if (recent) {
    const elapsedSec = (Date.now() - new Date(recent.created_at).getTime()) / 1000;
    if (elapsedSec < 60) {
      const waitSec = Math.ceil(60 - elapsedSec);
      res.status(429).json({
        error: `Veuillez patienter ${waitSec} seconde(s) avant de demander un nouveau code e-mail.`,
        cooldownRemaining: waitSec,
      });
      return;
    }
  }

  const now = new Date().toISOString();
  db.prepare(`UPDATE otp_challenges SET expires_at = ? WHERE user_id = ? AND purpose = 'payout_confirm' AND verified_at IS NULL`).run(
    now,
    req.user!.id
  );

  const otpConfig = getOtpConfig();
  const otpCode = generateOtpCode(otpConfig.length);
  const otpId = randomUUID();
  const expiryMinutes = 5;
  const otpExpiresAt = new Date(Date.now() + expiryMinutes * 60 * 1000).toISOString();
  const codeHash = hashOtpCode(otpCode, req.user!.id);

  db.prepare(`
    INSERT INTO otp_challenges (id, user_id, channel, target, code_hash, purpose, expires_at, created_at)
    VALUES (?, ?, 'email', ?, ?, 'payout_confirm', ?, ?)
  `).run(otpId, req.user!.id, status.email, codeHash, otpExpiresAt, now);

  schedulePostgresTablesSync(['otp_challenges'], 200);

  void sendSmtpEmail({
    to: status.email,
    subject: 'Code de confirmation de retrait WhatsAds (validité 5 min)',
    text: `Bonjour ${req.user!.fullName},\n\nVotre code à usage unique pour confirmer votre demande de retrait WhatsAds est : ${otpCode}\nIl expire dans ${expiryMinutes} minutes.\n\nSi vous n’avez pas initié ce retrait, changez immédiatement votre mot de passe.`,
  });

  res.json({
    sent: true,
    email: status.email,
    expiresAt: otpExpiresAt,
    expiryMinutes,
    cooldownSeconds: 60,
    message: `Code de confirmation envoyé gratuitement par e-mail à ${status.email} (valable 5 minutes).`,
  });
});

// Forgot Password — request OTP reset code via email (non-enumerating public response)
authRouter.post('/forgot-password', async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.toLowerCase().trim() : '';
  if (!email || !email.includes('@')) {
    res.status(400).json({ error: 'Adresse email invalide.' });
    return;
  }

  await ensureDynamicConfigFreshFromSupabase();
  const smtp = getSmtpRuntimeConfig();
  if (!smtp.enabled || !smtp.host || !smtp.fromEmail) {
    res.status(503).json({
      error:
        "Le service d'envoi d'e-mails (SMTP) n'est pas encore activé sur le serveur. Contactez un administrateur WhatsAds pour réinitialiser votre mot de passe.",
      smtpConfigured: false,
    });
    return;
  }

  await ensureUserByIdentifierFreshFromSupabase({ email });
  const db = getDb();
  const user = db
    .prepare("SELECT id, email, full_name, status FROM users WHERE email = ? AND status = 'active'")
    .get(email) as { id: string; email: string; full_name: string; status: string } | undefined;

  if (user) {
    const limitCheck = checkOtpAntiTollFraudLimit(db, user.id, user.email, 'email');
    if (!limitCheck.allowed) {
      logAudit({
        actorUserId: user.id,
        action: 'PASSWORD_RESET_OTP_RATE_LIMITED',
        targetType: 'user',
        targetId: user.id,
        details: { reason: limitCheck.reason || 'rate_limited' },
        ipAddress: req.ip || null,
      });
    } else {
      const otpConfig = getOtpConfig();
      const otpCode = generateOtpCode(otpConfig.length);
      const otpId = randomUUID();
      const now = new Date().toISOString();
      const otpExpiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

      db.prepare(`
        INSERT INTO otp_challenges (id, user_id, channel, target, code_hash, purpose, expires_at, created_at)
        VALUES (?, ?, 'email', ?, ?, 'password_reset', ?, ?)
      `).run(otpId, user.id, user.email, hashOtpCode(otpCode, user.id), otpExpiresAt, now);

      schedulePostgresTablesSync(['otp_challenges'], 200);

      const mailRes = await sendSmtpEmail({
        to: user.email,
        subject: 'Réinitialisation de votre mot de passe WhatsAds',
        text: `Bonjour ${user.full_name},\n\nVotre code de réinitialisation WhatsAds est : ${otpCode}\nIl est valable pendant 5 minutes.\n\nSi vous n’êtes pas à l’origine de cette demande, ignorez cet email.`,
      });

      logAudit({
        actorUserId: user.id,
        action: 'PASSWORD_RESET_OTP_REQUESTED',
        targetType: 'user',
        targetId: user.id,
        details: { sent: mailRes.sent, error: mailRes.reason || null },
        ipAddress: req.ip || null,
      });

      if (!mailRes.sent) {
        console.warn('[auth/forgot-password] SMTP delivery failed for user', user.id, mailRes.reason || 'unknown');
      }
    }
  }

  res.json({
    sent: true,
    message:
      'Si un compte actif correspond à cette adresse email, un code de réinitialisation vient d’être envoyé par email.',
  });
});

// Reset Password — verify OTP code and revoke old sessions
authRouter.post('/reset-password', async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.toLowerCase().trim() : '';
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  if (!email || !email.includes('@')) {
    res.status(400).json({ error: 'Adresse email invalide.' });
    return;
  }
  if (!code) {
    res.status(400).json({ error: 'Code de réinitialisation requis.' });
    return;
  }
  if (newPassword.length < 8) {
    res.status(400).json({ error: 'Le nouveau mot de passe doit contenir au moins 8 caractères.' });
    return;
  }

  await ensureDynamicConfigFreshFromSupabase();
  await ensureUserByIdentifierFreshFromSupabase({ email });
  const db = getDb();
  const user = db.prepare("SELECT id, status FROM users WHERE email = ? AND status = 'active'").get(email) as
    | { id: string; status: string }
    | undefined;
  if (!user) {
    res.status(400).json({ error: 'Code invalide ou expiré.' });
    return;
  }

  await ensureOperationalTablesFreshFromSupabase(`reset_${user.id}`, ['otp_challenges'], 2_000);
  const challenge = db
    .prepare(`
      SELECT id, code_hash, expires_at, attempts
      FROM otp_challenges
      WHERE user_id = ? AND purpose = 'password_reset' AND verified_at IS NULL
      ORDER BY created_at DESC LIMIT 1
    `)
    .get(user.id) as { id: string; code_hash: string; expires_at: string; attempts: number } | undefined;

  if (!challenge) {
    res.status(400).json({ error: 'Aucune demande de réinitialisation active.' });
    return;
  }

  const otpConfig = getOtpConfig();
  if (new Date(challenge.expires_at).getTime() < Date.now()) {
    res.status(400).json({ error: 'Code de réinitialisation expiré.' });
    return;
  }

  // Atomically reserve one verification attempt to prevent parallel brute-force races
  const attemptClaim = db
    .prepare('UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ? AND verified_at IS NULL AND attempts < ?')
    .run(challenge.id, otpConfig.maxAttempts);
  if (attemptClaim.changes !== 1) {
    res.status(429).json({ error: 'Trop de tentatives. Demandez un nouveau code.' });
    return;
  }

  if (!verifyOtpCodeHash(code, user.id, challenge.code_hash)) {
    schedulePostgresTablesSync(['otp_challenges'], 250);
    res.status(400).json({ error: 'Code de réinitialisation incorrect.' });
    return;
  }

  const now = new Date().toISOString();
  const nextHash = hashPassword(newPassword);

  withTransaction((database) => {
    database.prepare('UPDATE otp_challenges SET verified_at = ? WHERE id = ?').run(now, challenge.id);
    database.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(nextHash, now, user.id);
    database.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(now, user.id);
  });

  invalidateSessionCache(undefined, user.id);
  await syncTablesToPostgresNow(['otp_challenges', 'users', 'sessions']);

  logAudit({
    actorUserId: user.id,
    action: 'PASSWORD_RESET_COMPLETED',
    targetType: 'user',
    targetId: user.id,
    ipAddress: req.ip || null,
  });

  clearSessionCookie(req, res);
  res.json({ reset: true, message: 'Mot de passe mis à jour avec succès. Vous pouvez maintenant vous connecter.' });
});

// Setup MFA (TOTP)
authRouter.post('/mfa/setup', authenticateSession, (req: AuthRequest, res) => {
  const secret = generateTotpSecret();
  const encryptedSecret = encryptSensitivePii(secret);
  const db = getDb();
  db.prepare('UPDATE users SET mfa_secret = ?, updated_at = ? WHERE id = ?').run(
    encryptedSecret,
    new Date().toISOString(),
    req.user!.id
  );
  invalidateSessionCache(undefined, req.user!.id);
  schedulePostgresTablesSync(['users'], 200);
  res.json({
    secret,
    otpauthUrl: `otpauth://totp/WhatsAds:${encodeURIComponent(req.user!.email)}?secret=${secret}&issuer=WhatsAds`,
  });
});

authRouter.post('/mfa/enable', authenticateSession, async (req: AuthRequest, res) => {
  const { code } = req.body ?? {};
  await ensureUserByIdentifierFreshFromSupabase({ id: req.user!.id });
  const db = getDb();
  const user = db.prepare('SELECT mfa_secret FROM users WHERE id = ?').get(req.user!.id) as { mfa_secret: string | null } | undefined;
  if (!user?.mfa_secret) {
    res.status(400).json({ error: 'Initialisez d’abord la configuration MFA.' });
    return;
  }
  const mfaEnableLockKey = `mfa_enable:${req.user!.id}`;
  if (isAuthFailureLocked(mfaEnableLockKey, 5)) {
    res.status(429).json({
      error: 'Trop de tentatives TOTP incorrectes. Veuillez patienter 15 minutes avant de réessayer.',
    });
    return;
  }
  const decryptedSecret = decryptSensitivePii(user.mfa_secret);
  if (!verifyTotpCode(decryptedSecret, String(code || ''))) {
    recordAuthFailure(mfaEnableLockKey, 15 * 60_000);
    res.status(400).json({ error: 'Code TOTP invalide.' });
    return;
  }
  clearAuthFailures(mfaEnableLockKey);
  const now = new Date().toISOString();
  db.prepare('UPDATE users SET mfa_enabled = 1, updated_at = ? WHERE id = ?').run(now, req.user!.id);
  db.prepare('UPDATE sessions SET mfa_verified = 1 WHERE id = ?').run(req.user!.sessionId);
  invalidateSessionCache(undefined, req.user!.id);
  schedulePostgresTablesSync(['users', 'sessions'], 200);
  logAudit({ actorUserId: req.user!.id, actorRole: req.user!.role, action: 'MFA_ENABLED', targetType: 'user', targetId: req.user!.id });
  res.json({ mfaEnabled: true });
});

// Verify TOTP challenge to finalize a pending MFA session (e.g., after OAuth login)
authRouter.post('/mfa/challenge', async (req, res) => {
  const { totpCode, token: bodyToken } = req.body ?? {};
  const extracted = extractSessionTokenFromRequest(req);
  const rawToken = (typeof bodyToken === 'string' && bodyToken.trim()) || extracted.token;
  if (!rawToken) {
    res.status(401).json({ error: 'Session MFA introuvable.' });
    return;
  }
  if (!totpCode || typeof totpCode !== 'string') {
    res.status(400).json({ error: 'Code MFA requis.' });
    return;
  }

  const tokenHash = hashToken(rawToken);
  await ensureUserSessionFreshFromSupabase(tokenHash);
  await ensureDynamicConfigFreshFromSupabase();

  const db = getDb();
  const row = db
    .prepare(`
      SELECT s.id as session_id, s.expires_at, s.revoked_at,
             u.id, u.email, u.phone, u.role, u.full_name, u.country_code,
             u.preferred_language, u.email_verified, u.mfa_enabled, u.mfa_secret, u.status
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `)
    .get(tokenHash) as
    | {
        session_id: string;
        expires_at: string;
        revoked_at: string | null;
        id: string;
        email: string;
        phone: string | null;
        role: UserRole;
        full_name: string;
        country_code: string;
        preferred_language: string;
        email_verified: number;
        mfa_enabled: number;
        mfa_secret: string | null;
        status: string;
      }
    | undefined;

  if (!row || row.revoked_at || new Date(row.expires_at).getTime() < Date.now() || row.status !== 'active') {
    res.status(401).json({ error: 'Session expirée ou révoquée.' });
    return;
  }

  const mfaChallengeLockKey = `mfa_challenge:${row.session_id}`;
  if (isAuthFailureLocked(mfaChallengeLockKey, 5)) {
    res.status(429).json({
      error: 'Trop de codes MFA incorrects pour cette session. Veuillez patienter 15 minutes ou vous reconnecter.',
    });
    return;
  }
  const decryptedSecret = decryptSensitivePii(row.mfa_secret);
  if (!row.mfa_enabled || !decryptedSecret || !verifyTotpCode(decryptedSecret, totpCode.trim())) {
    recordAuthFailure(mfaChallengeLockKey, 15 * 60_000);
    res.status(401).json({ error: 'Code MFA invalide.' });
    return;
  }
  clearAuthFailures(mfaChallengeLockKey);

  db.prepare('UPDATE sessions SET mfa_verified = 1 WHERE id = ?').run(row.session_id);
  invalidateSessionCache(tokenHash, row.id);
  schedulePostgresTablesSync(['sessions'], 200);
  logAudit({
    actorUserId: row.id,
    actorRole: row.role,
    action: 'MFA_CHALLENGE_VERIFIED',
    targetType: 'session',
    targetId: row.session_id,
    ipAddress: req.ip || null,
  });

  setSessionCookie(req, res, rawToken);
  res.json({
    verified: true,
    token: rawToken,
    user: {
      id: row.id,
      email: row.email,
      phone: row.phone,
      role: row.role,
      fullName: row.full_name,
      countryCode: row.country_code,
      preferredLanguage: row.preferred_language,
      emailVerified: row.email_verified === 1,
      mfaEnabled: row.mfa_enabled === 1,
      ...(ADMIN_ROLES.includes(row.role)
        ? { capabilities: getEffectiveRoleCapabilities(row.role) }
        : {}),
    },
  });
});

// Current profile + sessions
authRouter.get('/me', authenticateSession, async (req: AuthRequest, res) => {
  await ensureDynamicConfigFreshFromSupabase();
  await ensureOperationalTablesFreshFromSupabase(
    `me_${req.user!.id}`,
    ['sessions', 'consents', 'otp_challenges'],
    5_000
  );
  const db = getDb();
  const sessions = db
    .prepare('SELECT id, device_label, ip_address, created_at, expires_at, revoked_at FROM sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 10')
    .all(req.user!.id);
  const consents = db
    .prepare('SELECT policy_type, policy_version, accepted, recorded_at FROM consents WHERE user_id = ? ORDER BY recorded_at DESC')
    .all(req.user!.id);

  const isAccountVerified = req.user!.emailVerified || req.user!.phoneVerified;
  let userPayload = { ...req.user };

  if (!isAccountVerified && !ADMIN_ROLES.includes(req.user!.role)) {
    const isMobileUser = Boolean(req.user!.phone && req.user!.email.endsWith('@mobile.whatsads.com'));
    let channel: 'email' | 'sms' = isMobileUser ? 'sms' : 'email';
    let target = isMobileUser && req.user!.phone ? req.user!.phone : req.user!.email;
    let expiresAt: string | undefined;

    const activeChallenge = db
      .prepare(`
        SELECT channel, target, expires_at FROM otp_challenges
        WHERE user_id = ? AND verified_at IS NULL AND datetime(expires_at) > datetime('now')
        ORDER BY created_at DESC LIMIT 1
      `)
      .get(req.user!.id) as { channel: 'email' | 'sms'; target: string; expires_at: string } | undefined;

    if (activeChallenge) {
      channel = activeChallenge.channel;
      target = activeChallenge.target;
      expiresAt = activeChallenge.expires_at;
    }

    let otpDelivered = true;
    let otpDeliveryError: string | null = null;
    if (channel === 'sms') {
      const twilio = getTwilioRuntimeConfig();
      otpDelivered = Boolean(twilio.enabled && twilio.accountSid && twilio.authToken);
      if (!otpDelivered) {
        otpDeliveryError = 'Service SMS (Twilio) non activé ou indisponible.';
      }
    } else {
      const otpConfig = getOtpConfig();
      const smtp = getSmtpRuntimeConfig();
      otpDelivered = Boolean(otpConfig.sendViaEmail && smtp.enabled && smtp.host && smtp.fromEmail);
      if (!otpDelivered) {
        otpDeliveryError = "Serveur d'envoi d'e-mails (SMTP) non activé ou indisponible.";
      }
    }

    userPayload = {
      ...userPayload,
      verificationChannel: channel,
      verificationTarget: target,
      otpExpiresAt: expiresAt,
      otpDelivered,
      otpDeliveryError,
    };
  }

  res.json({
    user: userPayload,
    sessions,
    consents,
  });
});

// Remote revoke session
authRouter.delete('/sessions/:sessionId', authenticateSession, async (req: AuthRequest, res) => {
  await ensureOperationalTablesFreshFromSupabase(`sessions_${req.user!.id}`, ['sessions'], 2_000);
  const db = getDb();
  const target = db.prepare('SELECT id, user_id FROM sessions WHERE id = ?').get(req.params.sessionId) as { id: string; user_id: string } | undefined;
  if (!target || target.user_id !== req.user!.id) {
    res.status(404).json({ error: 'Session introuvable.' });
    return;
  }
  db.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ?').run(new Date().toISOString(), target.id);
  invalidateSessionCache(undefined, req.user!.id);
  await syncTablesToPostgresNow(['sessions']);
  res.json({ revoked: true });
});

// GDPR / Compliance Data Export
authRouter.get('/export-data', authenticateSession, async (req: AuthRequest, res) => {
  const userId = req.user!.id;
  await ensureOperationalTablesFreshFromSupabase(
    `export_${userId}`,
    ['users', 'consents', 'campaigns', 'publisher_profiles'],
    5_000
  );
  const db = getDb();
  const userRow = db.prepare('SELECT id, email, phone, role, full_name, country_code, preferred_language, created_at FROM users WHERE id = ?').get(userId);
  const consents = db.prepare('SELECT policy_type, policy_version, accepted, recorded_at FROM consents WHERE user_id = ?').all(userId);
  const campaigns = db.prepare('SELECT id, title, mode, objective, status, created_at FROM campaigns WHERE advertiser_user_id = ?').all(userId);
  const publisher = db
    .prepare(`
      SELECT id, public_name, bio, country_code, region, city, district,
             availability_slots_per_day, declared_audience_size, publisher_tier,
             trust_score, verification_status, payout_method_type, payout_provider,
             payout_account_name, created_at
      FROM publisher_profiles WHERE user_id = ?
    `)
    .get(userId);

  logAudit({ actorUserId: userId, actorRole: req.user!.role, action: 'USER_DATA_EXPORTED', targetType: 'user', targetId: userId });

  res.json({
    exportedAt: new Date().toISOString(),
    user: userRow,
    consents,
    campaigns,
    publisherProfile: publisher ?? null,
  });
});

// Account deletion request
authRouter.post('/request-deletion', authenticateSession, (req: AuthRequest, res) => {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare('UPDATE users SET deletion_requested_at = ?, updated_at = ? WHERE id = ?').run(now, now, req.user!.id);
  schedulePostgresTablesSync(['users'], 200);
  logAudit({ actorUserId: req.user!.id, actorRole: req.user!.role, action: 'ACCOUNT_DELETION_REQUESTED', targetType: 'user', targetId: req.user!.id });
  res.json({ requestedAt: now, message: 'Demande de suppression enregistrée pour traitement conforme.' });
});

authRouter.post('/logout', authenticateSession, (req: AuthRequest, res) => {
  const db = getDb();
  db.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ?').run(new Date().toISOString(), req.user!.sessionId);
  invalidateSessionCache(undefined, req.user!.id);
  schedulePostgresTablesSync(['sessions'], 200);
  clearSessionCookie(req, res);
  res.json({ loggedOut: true });
});

authRouter.post('/onboarding-complete', authenticateSession, (req: AuthRequest, res) => {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare('UPDATE users SET has_seen_onboarding = 1, updated_at = ? WHERE id = ?').run(now, req.user!.id);
  invalidateSessionCache(undefined, req.user!.id);
  schedulePostgresTablesSync(['users'], 200);
  res.json({ ok: true, hasSeenOnboarding: true });
});

// ---------------------------------------------------------------------------
// Google & Facebook OAuth 2.0 Popup Flow (AI Studio iframe-compatible)
// ---------------------------------------------------------------------------
let cachedOAuthStateSecret: string | null = null;

function getOAuthStateSecret(): string {
  const envSecret = process.env.OAUTH_STATE_SECRET?.trim();
  if (envSecret) return envSecret;
  if (cachedOAuthStateSecret) return cachedOAuthStateSecret;
  try {
    const db = getDb();
    const row = db
      .prepare("SELECT value FROM system_settings WHERE key = 'oauth_state_secret'")
      .get() as { value: string } | undefined;
    const stored = decryptSensitivePii(row?.value);
    if (stored) {
      cachedOAuthStateSecret = stored;
      return stored;
    }
    const generated = randomBytes(32).toString('hex');
    db.prepare(`INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES ('oauth_state_secret', ?, ?)`).run(
      encryptSensitivePii(generated),
      new Date().toISOString()
    );
    invalidateDynamicConfigCache(['system_settings']);
    schedulePostgresTablesSync(['system_settings'], 250);
    cachedOAuthStateSecret = generated;
    return generated;
  } catch {
    if (!cachedOAuthStateSecret) {
      cachedOAuthStateSecret = randomBytes(32).toString('hex');
    }
    return cachedOAuthStateSecret;
  }
}

function getAppBaseUrl(req?: Request): string {
  return resolvePublicBaseUrl(req);
}

function getOAuthRedirectUri(provider: 'google' | 'facebook', req?: Request): string {
  return `${getAppBaseUrl(req)}/api/v1/auth/oauth/${provider}/callback`;
}

function signOAuthState(payload: { provider: 'google' | 'facebook'; role: UserRole; countryCode: string }): string {
  const data = Buffer.from(
    JSON.stringify({
      ...payload,
      nonce: randomBytes(12).toString('hex'),
      ts: Date.now(),
    })
  ).toString('base64url');
  const sig = createHmac('sha256', getOAuthStateSecret()).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyOAuthState(
  stateRaw: string,
  expectedProvider: 'google' | 'facebook'
): { role: UserRole; countryCode: string } | null {
  const parts = stateRaw.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expectedSig = createHmac('sha256', getOAuthStateSecret()).update(data).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as {
      provider?: string;
      role?: UserRole;
      countryCode?: string;
      ts?: number;
    };
    if (parsed.provider !== expectedProvider) return null;
    if (!parsed.ts || Date.now() - parsed.ts > 10 * 60 * 1000) return null;
    const allowedRoles: UserRole[] = ['advertiser', 'publisher', 'agency'];
    const role: UserRole = parsed.role && allowedRoles.includes(parsed.role) ? parsed.role : 'advertiser';
    const countryCode =
      typeof parsed.countryCode === 'string' && parsed.countryCode.length === 2
        ? parsed.countryCode.toUpperCase()
        : 'BJ';
    return { role, countryCode };
  } catch {
    return null;
  }
}

function escapeHtml(input: string): string {
  return input.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

function getOAuthCredential(settingKey: string, envFallbackKey: string): string {
  try {
    const db = getDb();
    const row = db.prepare('SELECT value FROM system_settings WHERE key = ?').get(settingKey) as { value: string } | undefined;
    if (row && typeof row.value === 'string' && row.value.trim().length > 0) {
      return /(secret|token|password|pass|api_key|private_key)/i.test(settingKey)
        ? decryptSensitivePii(row.value)
        : row.value.trim();
    }
  } catch {
    // fallback if table is momentarily busy
  }
  return process.env[envFallbackKey]?.trim() || '';
}

authRouter.get('/oauth/providers', async (req, res) => {
  await ensureDynamicConfigFreshFromSupabase();
  const googleClientId = getOAuthCredential('google_oauth_client_id', 'GOOGLE_OAUTH_CLIENT_ID');
  const googleClientSecret = getOAuthCredential('google_oauth_client_secret', 'GOOGLE_OAUTH_CLIENT_SECRET');
  const facebookAppId = getOAuthCredential('facebook_app_id', 'FACEBOOK_APP_ID');
  const facebookAppSecret = getOAuthCredential('facebook_app_secret', 'FACEBOOK_APP_SECRET');

  const googleConfigured = Boolean(googleClientId && googleClientSecret);
  const facebookConfigured = Boolean(facebookAppId && facebookAppSecret);
  res.json({
    googleConfigured,
    facebookConfigured,
    callbackUrls: {
      google: getOAuthRedirectUri('google', req),
      facebook: getOAuthRedirectUri('facebook', req),
    },
  });
});

authRouter.get('/oauth/:provider/url', async (req, res) => {
  await ensureDynamicConfigFreshFromSupabase();
  const provider = req.params.provider === 'google' || req.params.provider === 'facebook' ? req.params.provider : null;
  if (!provider) {
    res.status(400).json({ error: 'Fournisseur OAuth non pris en charge.' });
    return;
  }

  const allowedRoles: UserRole[] = ['advertiser', 'publisher', 'agency'];
  const requestedRole = String(req.query.role || 'advertiser') as UserRole;
  const role: UserRole = allowedRoles.includes(requestedRole) ? requestedRole : 'advertiser';
  const countryCode = String(req.query.countryCode || 'BJ').slice(0, 2).toUpperCase();
  const redirectUri = getOAuthRedirectUri(provider, req);
  const state = signOAuthState({ provider, role, countryCode });

  if (provider === 'google') {
    const clientId = getOAuthCredential('google_oauth_client_id', 'GOOGLE_OAUTH_CLIENT_ID');
    const clientSecret = getOAuthCredential('google_oauth_client_secret', 'GOOGLE_OAUTH_CLIENT_SECRET');
    if (!clientId || !clientSecret) {
      res.status(400).json({
        configured: false,
        provider: 'google',
        callbackUrl: redirectUri,
        error:
          'Connexion Google en attente de configuration (renseignez le Client ID et Client Secret dans le Back-Office Admin).',
      });
      return;
    }

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      access_type: 'online',
      prompt: 'select_account',
      state,
    });
    res.json({ configured: true, url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` });
    return;
  }

  const appId = getOAuthCredential('facebook_app_id', 'FACEBOOK_APP_ID');
  const appSecret = getOAuthCredential('facebook_app_secret', 'FACEBOOK_APP_SECRET');
  if (!appId || !appSecret) {
    res.status(400).json({
      configured: false,
      provider: 'facebook',
      callbackUrl: redirectUri,
      error:
        'Connexion Facebook en attente de configuration (renseignez l’App ID et App Secret dans le Back-Office Admin).',
    });
    return;
  }

  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'email,public_profile',
    state,
  });
  res.json({ configured: true, url: `https://www.facebook.com/v21.0/dialog/oauth?${params.toString()}` });
});

authRouter.get(['/oauth/:provider/callback', '/oauth/:provider/callback/'], async (req, res) => {
  const provider = req.params.provider === 'google' || req.params.provider === 'facebook' ? req.params.provider : null;
  const sendPopupError = (message: string) => {
    const safeMsg = escapeHtml(message);
    res.status(400).send(`<!doctype html><html><body style="font-family:sans-serif;padding:24px;">
      <p style="color:#be123c;font-weight:600;">${safeMsg}</p>
      <script>
        if (window.opener) {
          window.opener.postMessage({ type: 'WHATSADS_OAUTH_ERROR', error: ${safeInlineJson(message)} }, window.location.origin);
          setTimeout(() => window.close(), 1500);
        }
      </script>
    </body></html>`);
  };

  if (!provider) {
    sendPopupError('Fournisseur OAuth invalide.');
    return;
  }

  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const stateRaw = typeof req.query.state === 'string' ? req.query.state : '';
  const state = verifyOAuthState(stateRaw, provider);
  if (!code || !state) {
    sendPopupError('Autorisation expirée ou annulée.');
    return;
  }

  try {
    await ensureDynamicConfigFreshFromSupabase();
    let providerUserId = '';
    let email = '';
    let fullName = '';
    const redirectUri = getOAuthRedirectUri(provider, req);

    if (provider === 'google') {
      const clientId = getOAuthCredential('google_oauth_client_id', 'GOOGLE_OAUTH_CLIENT_ID');
      const clientSecret = getOAuthCredential('google_oauth_client_secret', 'GOOGLE_OAUTH_CLIENT_SECRET');
      const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        signal: AbortSignal.timeout(12_000),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      });
      const tokenData = (await tokenResp.json()) as { access_token?: string; error_description?: string };
      if (!tokenResp.ok || !tokenData.access_token) {
        sendPopupError('Échec de vérification de la connexion Google. Veuillez réessayer.');
        return;
      }

      const profileResp = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
        signal: AbortSignal.timeout(12_000),
      });
      const profile = (await profileResp.json()) as { sub?: string; email?: string; name?: string };
      if (!profileResp.ok || !profile.sub || !profile.email) {
        sendPopupError('Impossible de lire le profil Google.');
        return;
      }
      providerUserId = profile.sub;
      email = profile.email.toLowerCase().trim();
      fullName = profile.name?.trim() || email.split('@')[0];
    } else {
      const appId = getOAuthCredential('facebook_app_id', 'FACEBOOK_APP_ID');
      const appSecret = getOAuthCredential('facebook_app_secret', 'FACEBOOK_APP_SECRET');
      const tokenParams = new URLSearchParams({
        client_id: appId,
        client_secret: appSecret,
        redirect_uri: redirectUri,
        code,
      });
      const tokenResp = await fetch(`https://graph.facebook.com/v21.0/oauth/access_token?${tokenParams.toString()}`, {
        signal: AbortSignal.timeout(12_000),
      });
      const tokenData = (await tokenResp.json()) as { access_token?: string; error?: { message?: string } };
      if (!tokenResp.ok || !tokenData.access_token) {
        sendPopupError('Échec de vérification de la connexion Facebook. Veuillez réessayer.');
        return;
      }

      const profileParams = new URLSearchParams({
        fields: 'id,name,email',
        access_token: tokenData.access_token,
      });
      const profileResp = await fetch(`https://graph.facebook.com/v21.0/me?${profileParams.toString()}`, {
        signal: AbortSignal.timeout(12_000),
      });
      const profile = (await profileResp.json()) as { id?: string; name?: string; email?: string };
      if (!profileResp.ok || !profile.id) {
        sendPopupError('Impossible de lire le profil Facebook.');
        return;
      }
      providerUserId = profile.id;
      email = (profile.email || `fb_${profile.id}@facebook.whatsads.local`).toLowerCase().trim();
      fullName = profile.name?.trim() || 'Utilisateur Facebook';
    }

    await ensureUserByIdentifierFreshFromSupabase({ email });
    await ensureOperationalTablesFreshFromSupabase(`oauth_${provider}`, ['oauth_accounts', 'users'], 2_000);
    const db = getDb();
    const now = new Date().toISOString();
    const { rawToken, tokenHash } = generateSessionToken();
    const sessionId = randomUUID();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    let sessionUser!: {
      id: string;
      email: string;
      role: UserRole;
      fullName: string;
      countryCode: string;
      emailVerified: boolean;
      mfaEnabled: boolean;
    };

    withTransaction((database) => {
      const linked = database
        .prepare('SELECT user_id FROM oauth_accounts WHERE provider = ? AND provider_user_id = ?')
        .get(provider, providerUserId) as { user_id: string } | undefined;

      let existingUser = linked
        ? (database
            .prepare('SELECT id, email, role, full_name, country_code, email_verified, mfa_enabled, status FROM users WHERE id = ?')
            .get(linked.user_id) as
            | {
                id: string;
                email: string;
                role: UserRole;
                full_name: string;
                country_code: string;
                email_verified: number;
                mfa_enabled: number;
                status: string;
              }
            | undefined)
        : (database
            .prepare('SELECT id, email, role, full_name, country_code, email_verified, mfa_enabled, status FROM users WHERE email = ?')
            .get(email) as
            | {
                id: string;
                email: string;
                role: UserRole;
                full_name: string;
                country_code: string;
                email_verified: number;
                mfa_enabled: number;
                status: string;
              }
            | undefined);

      if (existingUser) {
        if (existingUser.status !== 'active') {
          throw new Error('Ce compte est suspendu ou désactivé.');
        }
        if (!linked) {
          database
            .prepare('INSERT OR IGNORE INTO oauth_accounts (id, user_id, provider, provider_user_id, email, created_at) VALUES (?, ?, ?, ?, ?, ?)')
            .run(randomUUID(), existingUser.id, provider, providerUserId, email, now);
        }
        sessionUser = {
          id: existingUser.id,
          email: existingUser.email,
          role: existingUser.role,
          fullName: existingUser.full_name,
          countryCode: existingUser.country_code,
          emailVerified: existingUser.email_verified === 1,
          mfaEnabled: existingUser.mfa_enabled === 1,
        };
      } else {
        const userId = randomUUID();
        const countryRow = database
          .prepare('SELECT currency FROM countries_compliance WHERE country_code = ?')
          .get(state.countryCode) as { currency: string } | undefined;
        const currency = countryRow?.currency ?? getDefaultCurrencyForCountry(state.countryCode);
        const unguessablePasswordHash = hashPassword(randomBytes(32).toString('hex'));

        database
          .prepare(`
            INSERT INTO users (id, email, password_hash, role, full_name, country_code, preferred_language, email_verified, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, 'fr', 1, ?, ?)
          `)
          .run(userId, email, unguessablePasswordHash, state.role, fullName, state.countryCode, now, now);

        database
          .prepare('INSERT INTO oauth_accounts (id, user_id, provider, provider_user_id, email, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .run(randomUUID(), userId, provider, providerUserId, email, now);

        database
          .prepare(`
            INSERT INTO consents (id, user_id, policy_type, policy_version, accepted, ip_address, recorded_at)
            VALUES (?, ?, 'CGU_PRIVACY_V1', '2026.1', 1, ?, ?)
          `)
          .run(randomUUID(), userId, req.ip || null, now);

        database
          .prepare('INSERT INTO notification_preferences (user_id, updated_at) VALUES (?, ?)')
          .run(userId, now);

        if (state.role === 'advertiser') {
          database
            .prepare(`
              INSERT INTO advertiser_profiles (id, user_id, company_name, sector, country_code, created_at, updated_at)
              VALUES (?, ?, ?, 'commerce', ?, ?, ?)
            `)
            .run(randomUUID(), userId, fullName, state.countryCode, now, now);
          ensureUserWallet('advertiser', userId, currency);
        } else if (state.role === 'publisher') {
          const defaultPrefixes = JSON.stringify([getDefaultPrefixForCountry(state.countryCode)]);
          database
            .prepare(`
              INSERT INTO publisher_profiles (
                id, user_id, public_name, country_code, contact_country_prefixes_json, currency, onboarding_completed, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
            `)
            .run(randomUUID(), userId, fullName, state.countryCode, defaultPrefixes, currency, now, now);
          ensureUserWallet('publisher', userId, currency);
        } else if (state.role === 'agency') {
          const orgId = randomUUID();
          database
            .prepare(`
              INSERT INTO organizations (id, name, org_type, owner_user_id, country_code, legal_rep_name, default_currency, created_at)
              VALUES (?, ?, 'agency', ?, ?, ?, ?, ?)
            `)
            .run(orgId, `${fullName} Agency`, userId, state.countryCode, fullName, currency, now);
          database
            .prepare(`
              INSERT INTO organization_members (id, organization_id, user_id, member_role, created_at)
              VALUES (?, ?, ?, 'owner', ?)
            `)
            .run(randomUUID(), orgId, userId, now);
          ensureUserWallet('advertiser', userId, currency);
        }

        sessionUser = {
          id: userId,
          email,
          role: state.role,
          fullName,
          countryCode: state.countryCode,
          emailVerified: true,
          mfaEnabled: false,
        };
      }

      database
        .prepare(`
          INSERT INTO sessions (id, user_id, token_hash, device_label, ip_address, mfa_verified, expires_at, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          sessionId,
          sessionUser.id,
          tokenHash,
          `${provider.toUpperCase()} OAuth`,
          req.ip || null,
          sessionUser.mfaEnabled ? 0 : 1,
          expiresAt,
          now
        );
    });

    logAudit({
      actorUserId: sessionUser.id,
      actorRole: sessionUser.role,
      action: `USER_OAUTH_${provider.toUpperCase()}`,
      targetType: 'session',
      targetId: sessionId,
      ipAddress: req.ip || null,
    });

    await syncTablesToPostgresNow([
      'users',
      'oauth_accounts',
      'consents',
      'notification_preferences',
      'advertiser_profiles',
      'publisher_profiles',
      'organizations',
      'organization_members',
      'wallets',
      'sessions',
    ]);
    invalidatePublicTrustCache();

    if (sessionUser.mfaEnabled) {
      res.send(`<!doctype html><html><body style="font-family:sans-serif;padding:24px;text-align:center;">
        <p style="color:#0f172a;font-weight:600;">Validation MFA requise dans l’onglet principal...</p>
        <script>
          if (window.opener) {
            window.opener.postMessage({
              type: 'WHATSADS_OAUTH_MFA_REQUIRED',
              token: ${safeInlineJson(rawToken)}
            }, window.location.origin);
            window.close();
          } else {
            window.location.href = '/';
          }
        </script>
      </body></html>`);
      return;
    }

    setSessionCookie(req, res, rawToken);
    res.send(`<!doctype html><html><body style="font-family:sans-serif;padding:24px;text-align:center;">
      <p style="color:#065f46;font-weight:600;">Connexion réussie. Fermeture en cours...</p>
      <script>
        if (window.opener) {
          window.opener.postMessage({
            type: 'WHATSADS_OAUTH_SUCCESS',
            token: ${safeInlineJson(rawToken)},
            user: ${safeInlineJson(sessionUser)}
          }, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      </script>
    </body></html>`);
  } catch (err: unknown) {
    const raw = err instanceof Error ? err.message : '';
    const msg = /[àâäéèêëîïôöùûüç’]/i.test(raw) ? raw : 'Erreur lors de la connexion sociale.';
    sendPopupError(msg);
  }
});

// List active temporary test credentials (disabled when purged or DISABLE_TEST_ACCOUNTS=true)
authRouter.get('/test-accounts', async (_req, res) => {
  await ensureOperationalTablesFreshFromSupabase('auth_test_accounts', ['users'], 15_000);
  res.json({ accounts: getActiveTemporaryTestAccounts() });
});

// WebAuthn / FIDO2 Passkeys (Biometric & Hardware Security Keys)
authRouter.get('/webauthn/credentials', authenticateSession, async (req: AuthRequest, res) => {
  await ensureOperationalTablesFreshFromSupabase(`webauthn_${req.user!.id}`, ['webauthn_credentials'], 5_000);
  res.json({ credentials: listUserPasskeys(req.user!.id) });
});

authRouter.post('/webauthn/register/options', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureUserByIdentifierFreshFromSupabase({ id: req.user!.id });
    const db = getDb();
    const user = db.prepare('SELECT email, full_name FROM users WHERE id = ?').get(req.user!.id) as
      | { email: string; full_name: string }
      | undefined;
    if (!user) {
      res.status(404).json({ error: 'Utilisateur introuvable.' });
      return;
    }
    const data = await createPasskeyRegistrationOptions({
      req,
      userId: req.user!.id,
      email: user.email,
      fullName: user.full_name,
    });
    schedulePostgresTablesSync(['webauthn_challenges'], 150);
    res.json(data);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur génération options Passkey.' });
  }
});

authRouter.post('/webauthn/register/verify', authenticateSession, async (req: AuthRequest, res) => {
  try {
    const { challengeToken, response, deviceLabel } = req.body ?? {};
    if (!challengeToken || !response) {
      res.status(400).json({ error: 'Données WebAuthn incomplètes.' });
      return;
    }
    await ensureOperationalTablesFreshFromSupabase(`webauthn_chal_${req.user!.id}`, ['webauthn_challenges'], 0);
    const created = await verifyAndSavePasskeyRegistration({
      userId: req.user!.id,
      challengeToken: String(challengeToken),
      response,
      deviceLabel: deviceLabel ? String(deviceLabel) : undefined,
    });
    schedulePostgresTablesSync(['webauthn_credentials'], 200);
    void deleteRemotePostgresRow('webauthn_challenges', String(challengeToken));
    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'WEBAUTHN_PASSKEY_REGISTERED',
      targetType: 'webauthn_credential',
      targetId: created.id,
      ipAddress: req.ip || null,
    });
    res.status(201).json(created);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Échec validation Passkey.' });
  }
});

authRouter.post('/webauthn/login/options', async (req, res) => {
  try {
    const { email } = req.body ?? {};
    if (email) {
      await ensureUserByIdentifierFreshFromSupabase({ email: String(email) });
      await ensureOperationalTablesFreshFromSupabase('webauthn_login_opts', ['webauthn_credentials'], 5_000);
    }
    const data = await createPasskeyAuthenticationOptions({
      req,
      email: email ? String(email) : undefined,
    });
    schedulePostgresTablesSync(['webauthn_challenges'], 150);
    res.json(data);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible d’initialiser la connexion Passkey.' });
  }
});

authRouter.post('/webauthn/login/verify', async (req, res) => {
  try {
    const { challengeToken, response } = req.body ?? {};
    if (!challengeToken || !response) {
      res.status(400).json({ error: 'Réponse Passkey manquante.' });
      return;
    }
    await ensureOperationalTablesFreshFromSupabase('webauthn_login', ['webauthn_challenges', 'webauthn_credentials'], 0);
    const verified = await verifyPasskeyAuthentication({
      challengeToken: String(challengeToken),
      response,
    });

    await ensureUserByIdentifierFreshFromSupabase({ id: verified.userId });
    await ensureDynamicConfigFreshFromSupabase();
    const db = getDb();
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(verified.userId) as
      | {
          id: string;
          email: string;
          role: UserRole;
          full_name: string;
          country_code: string;
          email_verified: number;
          mfa_enabled: number;
          status: string;
        }
      | undefined;

    if (!user || user.status !== 'active') {
      res.status(403).json({ error: 'Compte introuvable ou suspendu.' });
      return;
    }

    const now = new Date().toISOString();
    const { rawToken, tokenHash } = generateSessionToken();
    const sessionId = randomUUID();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    db.prepare(`
      INSERT INTO sessions (id, user_id, token_hash, device_label, ip_address, mfa_verified, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, 1, ?, ?)
    `).run(sessionId, user.id, tokenHash, 'WebAuthn FIDO2 Passkey', req.ip || null, expiresAt, now);

    schedulePostgresTablesSync(['webauthn_credentials', 'sessions'], 200);
    void deleteRemotePostgresRow('webauthn_challenges', String(challengeToken));

    logAudit({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'WEBAUTHN_PASSKEY_LOGIN',
      targetType: 'session',
      targetId: sessionId,
      ipAddress: req.ip || null,
    });

    setSessionCookie(req, res, rawToken);
    res.json({
      token: rawToken,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        fullName: user.full_name,
        countryCode: user.country_code,
        emailVerified: user.email_verified === 1,
        mfaEnabled: user.mfa_enabled === 1,
        capabilities: getEffectiveRoleCapabilities(user.role),
      },
    });
  } catch (err: unknown) {
    res.status(401).json({ error: err instanceof Error ? err.message : 'Connexion Passkey refusée.' });
  }
});

authRouter.delete('/webauthn/credentials/:id', authenticateSession, async (req: AuthRequest, res) => {
  const db = getDb();
  const result = db
    .prepare('DELETE FROM webauthn_credentials WHERE id = ? AND user_id = ?')
    .run(req.params.id, req.user!.id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Clé introuvable.' });
    return;
  }
  await deleteRemotePostgresRow('webauthn_credentials', String(req.params.id));
  res.json({ deleted: true });
});

// Biometric Passkey Step-Up Assertion for Withdrawals (0 SMS cost)
authRouter.post('/webauthn/finance/options', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureUserByIdentifierFreshFromSupabase({ id: req.user!.id });
    await ensureOperationalTablesFreshFromSupabase(`webauthn_${req.user!.id}`, ['webauthn_credentials'], 5_000);
    const db = getDb();
    const user = db.prepare('SELECT email FROM users WHERE id = ?').get(req.user!.id) as { email: string } | undefined;
    if (!user) {
      res.status(404).json({ error: 'Utilisateur introuvable.' });
      return;
    }
    const data = await createPasskeyAuthenticationOptions({
      req,
      email: user.email,
    });
    schedulePostgresTablesSync(['webauthn_challenges'], 150);
    res.json(data);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Aucune Passkey configurée sur ce compte.' });
  }
});

authRouter.post('/webauthn/finance/verify', authenticateSession, async (req: AuthRequest, res) => {
  try {
    const { challengeToken, response } = req.body ?? {};
    if (!challengeToken || !response) {
      res.status(400).json({ error: 'Réponse biométrique Passkey manquante.' });
      return;
    }
    await ensureOperationalTablesFreshFromSupabase(
      `webauthn_fin_${req.user!.id}`,
      ['webauthn_challenges', 'webauthn_credentials'],
      0
    );
    const verified = await verifyPasskeyAuthentication({
      challengeToken: String(challengeToken),
      response,
    });
    if (verified.userId !== req.user!.id) {
      res.status(403).json({ error: 'Cette clé Passkey n’appartient pas à votre compte.' });
      return;
    }
    schedulePostgresTablesSync(['webauthn_credentials'], 200);
    void deleteRemotePostgresRow('webauthn_challenges', String(challengeToken));
    const { token, expiresAt } = createFinancePasskeyToken(req.user!.id);
    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'WEBAUTHN_FINANCE_STEPUP',
      targetType: 'user',
      targetId: req.user!.id,
      ipAddress: req.ip || null,
    });
    res.json({ verified: true, financePasskeyToken: token, expiresAt });
  } catch (err: unknown) {
    res.status(401).json({ error: err instanceof Error ? err.message : 'Vérification biométrique refusée.' });
  }
});
