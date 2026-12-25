import type { Request, Response, NextFunction } from 'express';
import { getDb } from '../../db/client.ts';
import { ensureDynamicConfigFreshFromSupabase, ensureUserSessionFreshFromSupabase } from '../../db/supabaseCache.service.ts';
import { hashToken } from './auth.service.ts';
import { getEffectiveRoleCapabilities } from './roleCapabilities.ts';
import type { UserRole } from '../../../src/types/whatsads.ts';

export interface AuthenticatedUser {
  id: string;
  email: string;
  phone: string | null;
  role: UserRole;
  fullName: string;
  countryCode: string;
  preferredLanguage: string;
  emailVerified: boolean;
  phoneVerified: boolean;
  mfaEnabled: boolean;
  kycStatus: string;
  hasSeenOnboarding?: boolean;
  sessionId: string;
  capabilities?: Record<string, boolean>;
  verificationChannel?: 'email' | 'sms';
  verificationTarget?: string;
  otpExpiresAt?: string;
  otpDelivered?: boolean;
  otpDeliveryError?: string | null;
}

export interface AuthRequest extends Request {
  user?: AuthenticatedUser;
}

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}

export function extractSessionTokenFromRequest(req: {
  headers: { authorization?: string; cookie?: string };
}): { token: string | null; source: 'bearer' | 'cookie' | null } {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice('Bearer '.length).trim();
    if (bearer) return { token: bearer, source: 'bearer' };
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  const cookieToken = cookies['whatsads_session']?.trim();
  if (cookieToken) {
    return { token: cookieToken, source: 'cookie' };
  }
  return { token: null, source: null };
}

export function isSameOriginCookieMutation(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'WhatsAds-SPA') {
    return true;
  }
  const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!expectedHost) return false;

  const originOrReferer = String(req.headers.origin || req.headers.referer || '').trim();
  if (!originOrReferer) return false;
  try {
    const parsed = new URL(originOrReferer);
    return parsed.host.toLowerCase() === expectedHost;
  } catch {
    return false;
  }
}

export async function authenticateSession(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const { token: rawToken, source } = extractSessionTokenFromRequest(req);
  if (!rawToken || !source) {
    res.status(401).json({ error: 'Authentification requise (session manquante).' });
    return;
  }

  if (
    source === 'cookie' &&
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase()) &&
    !isSameOriginCookieMutation(req)
  ) {
    res.status(403).json({ error: 'Vérification d’origine requise pour cette action.' });
    return;
  }

  try {
    const tokenHash = hashToken(rawToken);
    await ensureUserSessionFreshFromSupabase(tokenHash);

    const db = getDb();
    const row = db
      .prepare(`
        SELECT s.id as session_id, s.expires_at, s.revoked_at, s.mfa_verified,
               u.id, u.email, u.phone, u.role, u.full_name, u.country_code,
               u.preferred_language, u.email_verified, u.phone_verified, u.mfa_enabled, u.kyc_status,
               u.has_seen_onboarding, u.status
        FROM sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ?
      `)
      .get(tokenHash) as
      | {
          session_id: string;
          expires_at: string;
          revoked_at: string | null;
          mfa_verified: number;
          id: string;
          email: string;
          phone: string | null;
          role: UserRole;
          full_name: string;
          country_code: string;
          preferred_language: string;
          email_verified: number;
          phone_verified: number;
          mfa_enabled: number;
          kyc_status: string;
          has_seen_onboarding: number | null;
          status: string;
        }
      | undefined;

    if (!row || row.revoked_at || new Date(row.expires_at).getTime() < Date.now() || row.status !== 'active') {
      res.status(401).json({ error: 'Session expirée ou révoquée.' });
      return;
    }

    if (row.mfa_enabled === 1 && row.mfa_verified !== 1) {
      res.status(403).json({ error: 'Vérification MFA requise pour finaliser cette session.', mfaRequired: true });
      return;
    }

    // Mandatory email or phone verification guard for non-admin accounts accessing protected API services
    const isAccountVerified = row.email_verified === 1 || row.phone_verified === 1;
    if (!isAccountVerified && !ADMIN_ROLES.includes(row.role)) {
      const unverifiedAllowed =
        req.baseUrl?.startsWith('/api/v1/auth') ||
        req.originalUrl?.startsWith('/api/v1/auth') ||
        req.path?.startsWith('/verify-otp') ||
        req.path?.startsWith('/resend-otp') ||
        req.path?.startsWith('/me') ||
        req.path?.startsWith('/logout') ||
        req.path?.startsWith('/onboarding-complete') ||
        req.path?.startsWith('/preferred-currency') ||
        req.originalUrl?.startsWith('/api/v1/site/config') ||
        req.originalUrl?.startsWith('/api/v1/public/site-config') ||
        req.originalUrl?.startsWith('/api/v1/site-config');

      if (!unverifiedAllowed) {
        res.status(403).json({
          error: 'Vérification de votre compte obligatoire (par e-mail ou SMS) pour débloquer les services WhatsAds.',
          verificationRequired: true,
          emailVerificationRequired: true,
        });
        return;
      }
    }

    let capabilities: Record<string, boolean> | undefined;
    if (ADMIN_ROLES.includes(row.role)) {
      await ensureDynamicConfigFreshFromSupabase();
      capabilities = getEffectiveRoleCapabilities(row.role);
    }

    req.user = {
      id: row.id,
      email: row.email,
      phone: row.phone,
      role: row.role,
      fullName: row.full_name,
      countryCode: row.country_code,
      preferredLanguage: row.preferred_language,
      emailVerified: row.email_verified === 1,
      phoneVerified: row.phone_verified === 1,
      mfaEnabled: row.mfa_enabled === 1,
      kycStatus: row.kyc_status,
      hasSeenOnboarding: Boolean(row.has_seen_onboarding),
      sessionId: row.session_id,
      ...(capabilities ? { capabilities } : {}),
    };
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRoles(...allowed: UserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentification requise.' });
      return;
    }
    if (!allowed.includes(req.user.role)) {
      res.status(403).json({ error: 'Accès refusé : permissions serveur insuffisantes.' });
      return;
    }
    next();
  };
}

export function requireEmailVerified(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }
  if (ADMIN_ROLES.includes(req.user.role) || req.user.emailVerified) {
    return next();
  }
  res.status(403).json({
    error: 'Vérification de votre adresse e-mail obligatoire par code OTP pour effectuer cette action.',
    emailVerificationRequired: true,
  });
}

export function requireCapability(capabilityKey: string, ...fallbackRoles: UserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentification requise.' });
      return;
    }
    if (req.user.role === 'super_admin') {
      next();
      return;
    }
    if (!ADMIN_ROLES.includes(req.user.role)) {
      res.status(403).json({ error: 'Accès refusé : permissions serveur insuffisantes.' });
      return;
    }

    const caps = req.user.capabilities ?? getEffectiveRoleCapabilities(req.user.role);
    if (Object.prototype.hasOwnProperty.call(caps, capabilityKey)) {
      if (caps[capabilityKey] === true) {
        next();
        return;
      }
      res.status(403).json({ error: `Accès refusé : capacité « ${capabilityKey} » non activée pour ce rôle.` });
      return;
    }

    if (fallbackRoles.includes(req.user.role)) {
      next();
      return;
    }

    res.status(403).json({ error: 'Accès refusé : permissions serveur insuffisantes.' });
  };
}

export const ADMIN_ROLES: UserRole[] = [
  'super_admin',
  'ops_admin',
  'finance_admin',
  'financier',
  'superviseur',
  'moderator',
  'support',
  'analyst',
  'compliance_officer',
];
