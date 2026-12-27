import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Fingerprint,
  Lock,
  Mail,
  Megaphone,
  Phone,
  Shield,
  Sparkles,
  User,
  UserPlus,
  Users,
} from 'lucide-react';
import { startAuthentication } from '@simplewebauthn/browser';
import { ApiError, apiRequest, setAuthToken } from '../lib/api.ts';
import { formatWebAuthnError, toFrenchErrorMessage } from '../lib/errorMessages.ts';
import { AUTH_COPY, type AppLanguage } from '../lib/i18n.ts';
import type { UserRole } from '../types/whatsads.ts';
import { LanguageSwitcher } from './LanguageSwitcher.tsx';
import { BrandLogo, WHATSADS_LOGO_URL } from './BrandLogo.tsx';
import { ThemeSwitcher } from './ThemeSwitcher.tsx';
import { useSiteConfig } from '../lib/siteConfig.ts';
import { OTHER_COUNTRIES, PRIORITY_COUNTRIES } from '../lib/targetingCatalog.ts';
import { getDefaultCurrencyForCountry } from '../lib/formatters.ts';

export interface AuthSessionUser {
  id: string;
  email: string;
  phone?: string | null;
  role: UserRole;
  fullName: string;
  countryCode: string;
  emailVerified: boolean;
  phoneVerified?: boolean;
  verificationChannel?: 'email' | 'sms';
  verificationTarget?: string;
  otpExpiresAt?: string;
  otpDelivered?: boolean;
  otpDeliveryError?: string | null;
  mfaEnabled: boolean;
  hasSeenOnboarding?: boolean;
  capabilities?: Record<string, boolean>;
}

interface AuthPortalProps {
  language: AppLanguage;
  isAutoLanguage?: boolean;
  onLanguageChange: (lang: AppLanguage, autoMode?: boolean) => void;
  initialMode?: 'login' | 'register' | 'admin_bootstrap';
  initialRole?: 'advertiser' | 'publisher' | 'agency';
  onAuthenticated: (user: AuthSessionUser) => void;
  onBackPublic: () => void;
  onOpenLegal?: (
    doc: 'privacy' | 'terms',
    roleSection?: 'all' | 'publisher' | 'advertiser' | 'agency',
    currentMode?: 'login' | 'register'
  ) => void;
  onOpenContact?: () => void;
}

export function AuthPortal({
  language,
  isAutoLanguage = false,
  onLanguageChange,
  initialMode = 'login',
  initialRole = 'advertiser',
  onAuthenticated,
  onBackPublic,
  onOpenLegal,
  onOpenContact,
}: AuthPortalProps) {
  const { config } = useSiteConfig();
  const t = AUTH_COPY[language];

  const [mode, setMode] = useState<'login' | 'register' | 'admin_bootstrap' | 'forgot_password'>(initialMode);
  const [registerMethod, setRegisterMethod] = useState<'email' | 'phone'>('email');
  const [role, setRole] = useState<'advertiser' | 'publisher' | 'agency'>(initialRole);
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [fullName, setFullName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [countryCode, setCountryCode] = useState('BJ');
  const [referralCode, setReferralCode] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('ref')?.trim() || '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [mfaPrompt, setMfaPrompt] = useState(false);
  const [geoChallenge, setGeoChallenge] = useState<{ token: string; question: string; reasons?: string[] } | null>(null);
  const [geoAnswer, setGeoAnswer] = useState('');
  const [passcode, setPasscode] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(true);
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetSuccessMsg, setResetSuccessMsg] = useState<string | null>(null);
  const [bootstrapStatus, setBootstrapStatus] = useState<{
    adminClaimed: boolean;
    envPasscodeConfigured: boolean;
    bootstrapAllowedInCurrentEnv?: boolean;
  } | null>(null);
  const [testAccounts, setTestAccounts] = useState<
    Array<{ role: string; label: string; email: string; password: string; countryCode: string }>
  >([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [passkeyLoading, setPasskeyLoading] = useState(false);
  const [socialLoading, setSocialLoading] = useState<'google' | 'facebook' | null>(null);
  const [oauthFallbackUrl, setOauthFallbackUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiRequest<{ adminClaimed: boolean; envPasscodeConfigured: boolean; bootstrapAllowedInCurrentEnv?: boolean }>('/api/v1/auth/bootstrap-status')
      .then((res) => {
        if (!cancelled) setBootstrapStatus(res);
      })
      .catch(() => {});

    const loadTestAccounts = (attempt: number) => {
      apiRequest<{ accounts: typeof testAccounts }>('/api/v1/auth/test-accounts')
        .then((res) => {
          if (cancelled) return;
          const list = Array.isArray(res.accounts) ? res.accounts : [];
          setTestAccounts(list);
          if (list.length === 0 && attempt < 2) {
            setTimeout(() => loadTestAccounts(attempt + 1), 1500);
          }
        })
        .catch(() => {
          if (!cancelled && attempt < 3) {
            setTimeout(() => loadTestAccounts(attempt + 1), 1500 * attempt);
          }
        });
    };
    loadTestAccounts(1);

    return () => {
      cancelled = true;
    };
  }, []);

  const handleQuickTestLogin = async (acc: { email: string; password: string }) => {
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthSessionUser }>('/api/v1/auth/login', {
        method: 'POST',
        body: { email: acc.email, password: acc.password },
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err: unknown) {
      setError(toFrenchErrorMessage(err, 'Erreur lors de la connexion au compte de test.'));
    } finally {
      setLoading(false);
    }
  };

  const [pendingOAuthMfaToken, setPendingOAuthMfaToken] = useState<string | null>(null);

  useEffect(() => {
    const isTrustedOrigin = (originRaw: string): boolean => {
      if (!originRaw) return false;
      if (originRaw === window.location.origin) return true;
      try {
        const parsed = new URL(originRaw);
        return (
          (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') &&
          (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
        );
      } catch {
        return false;
      }
    };

    const handleOAuthMessage = (event: MessageEvent) => {
      if (!isTrustedOrigin(event.origin || '')) {
        return;
      }
      if (event.data?.type === 'WHATSADS_OAUTH_SUCCESS' && event.data.token && event.data.user) {
        setSocialLoading(null);
        setOauthFallbackUrl(null);
        setPendingOAuthMfaToken(null);
        setAuthToken(event.data.token);
        onAuthenticated(event.data.user as AuthSessionUser);
      } else if (event.data?.type === 'WHATSADS_OAUTH_MFA_REQUIRED' && event.data.token) {
        setSocialLoading(null);
        setOauthFallbackUrl(null);
        setPendingOAuthMfaToken(String(event.data.token));
        setMode('login');
        setMfaPrompt(true);
        setError('Veuillez saisir votre code MFA TOTP à 6 chiffres pour finaliser la connexion.');
      } else if (event.data?.type === 'WHATSADS_OAUTH_ERROR') {
        setSocialLoading(null);
        setOauthFallbackUrl(null);
        setError(toFrenchErrorMessage(event.data.error, 'Connexion sociale annulée ou refusée.'));
      }
    };
    window.addEventListener('message', handleOAuthMessage);
    return () => window.removeEventListener('message', handleOAuthMessage);
  }, [onAuthenticated]);

  const handleSocialAuth = async (provider: 'google' | 'facebook') => {
    setError(null);
    setOauthFallbackUrl(null);
    setSocialLoading(provider);
    try {
      const params = new URLSearchParams({ role, countryCode });
      const res = await fetch(`/api/v1/auth/oauth/${provider}/url?${params.toString()}`, {
        credentials: 'include',
      });
      const data = (await res.json()) as { configured?: boolean; url?: string; error?: string; callbackUrl?: string };
      if (!res.ok || !data.url) {
        setSocialLoading(null);
        setError(
          toFrenchErrorMessage(
            data.error,
            `Le fournisseur ${provider === 'google' ? 'Google' : 'Facebook'} n’est pas encore configuré.`
          )
        );
        return;
      }

      const popup = window.open(data.url, 'whatsads_oauth', 'width=540,height=680');
      if (!popup) {
        setSocialLoading(null);
        setOauthFallbackUrl(data.url);
        setError('Fenêtre bloquée par le navigateur : cliquez sur le lien ci-dessous pour ouvrir la connexion dans un nouvel onglet.');
        return;
      }

      const checkClosed = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(checkClosed);
          setSocialLoading((curr) => (curr === provider ? null : curr));
        }
      }, 600);
    } catch (err: unknown) {
      setSocialLoading(null);
      setError(toFrenchErrorMessage(err, 'Erreur lors de la connexion OAuth.'));
    }
  };

  const handlePasskeyLogin = async () => {
    setError(null);
    setPasskeyLoading(true);
    try {
      const optRes = await apiRequest<{ challengeToken: string; options: Record<string, unknown> }>(
        '/api/v1/auth/webauthn/login/options',
        {
          method: 'POST',
          body: { email: email.trim() || undefined },
        }
      );
      const assertion = await startAuthentication({ optionsJSON: optRes.options as any });
      const verifyRes = await apiRequest<{ token: string; user: AuthSessionUser }>(
        '/api/v1/auth/webauthn/login/verify',
        {
          method: 'POST',
          body: { challengeToken: optRes.challengeToken, response: assertion },
        }
      );
      setAuthToken(verifyRes.token);
      onAuthenticated(verifyRes.user);
    } catch (err: unknown) {
      setError(formatWebAuthnError(err, 'login'));
    } finally {
      setPasskeyLoading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setResetSuccessMsg(null);
    setLoading(true);
    try {
      if (mode === 'forgot_password') {
        if (resetStep === 'request') {
          const res = await apiRequest<{ ok: boolean; message: string }>('/api/v1/auth/forgot-password', {
            method: 'POST',
            body: { email },
          });
          setResetSuccessMsg(
            res.message ||
              (language === 'fr'
                ? 'Si un compte correspond à cet email, un code de réinitialisation à 6 chiffres a été envoyé.'
                : 'If an account matches this email, a 6-digit reset code has been sent.')
          );
          setResetStep('confirm');
        } else {
          const res = await apiRequest<{ ok: boolean; message: string }>('/api/v1/auth/reset-password', {
            method: 'POST',
            body: { email, code: resetCode, newPassword },
          });
          setResetSuccessMsg(
            res.message ||
              (language === 'fr'
                ? 'Mot de passe mis à jour avec succès. Vous pouvez maintenant vous connecter.'
                : 'Password updated successfully. You can now log in.')
          );
          setResetCode('');
          setNewPassword('');
          setResetStep('request');
          setMode('login');
        }
      } else if (mode === 'login') {
        if (pendingOAuthMfaToken && mfaPrompt) {
          const res = await apiRequest<{ verified: boolean; token: string; user: AuthSessionUser }>(
            '/api/v1/auth/mfa/challenge',
            {
              method: 'POST',
              body: { token: pendingOAuthMfaToken, totpCode },
            }
          );
          setPendingOAuthMfaToken(null);
          setAuthToken(res.token);
          onAuthenticated(res.user);
        } else {
          const res = await apiRequest<{
            token: string;
            user: AuthSessionUser;
            verificationChannel?: 'email' | 'sms';
            verificationTarget?: string;
            otpExpiresAt?: string;
            otpDelivered?: boolean;
            otpDeliveryError?: string | null;
          }>('/api/v1/auth/login', {
            method: 'POST',
            body: { identifier: email.trim(), password, totpCode: mfaPrompt ? totpCode : undefined },
          });
          setAuthToken(res.token);
          onAuthenticated({
            ...res.user,
            verificationChannel: res.verificationChannel ?? res.user.verificationChannel,
            verificationTarget: res.verificationTarget ?? res.user.verificationTarget,
            otpExpiresAt: res.otpExpiresAt ?? res.user.otpExpiresAt,
            otpDelivered: res.otpDelivered ?? res.user.otpDelivered,
            otpDeliveryError: res.otpDeliveryError ?? res.user.otpDeliveryError,
          });
        }
      } else if (mode === 'register') {
        if (!acceptTerms) {
          setError('Veuillez accepter les Conditions d’Utilisation et la Politique de Confidentialité pour continuer.');
          setLoading(false);
          return;
        }
        const res = await apiRequest<{
          token: string;
          user: AuthSessionUser;
          verificationChannel?: 'email' | 'sms';
          verificationTarget?: string;
          otpExpiresAt?: string;
          otpDelivered?: boolean;
          otpDeliveryError?: string | null;
        }>('/api/v1/auth/register', {
          method: 'POST',
          body: {
            authMethod: registerMethod,
            email: registerMethod === 'email' ? email.trim() : email.trim() || undefined,
            phone: phone.trim() || undefined,
            password,
            fullName,
            role,
            countryCode,
            companyName: companyName || undefined,
            publicName: role === 'publisher' ? companyName || fullName : undefined,
            referralCode: referralCode.trim() || undefined,
            acceptTerms,
            ...(geoChallenge ? { geoChallengeToken: geoChallenge.token, geoChallengeAnswer: geoAnswer.trim() } : {}),
          },
        });
        setGeoChallenge(null);
        setGeoAnswer('');
        setAuthToken(res.token);
        try {
          window.localStorage.setItem('whatsads_just_registered', '1');
        } catch {}
        onAuthenticated({
          ...res.user,
          verificationChannel: res.verificationChannel ?? res.user.verificationChannel,
          verificationTarget: res.verificationTarget ?? res.user.verificationTarget,
          otpExpiresAt: res.otpExpiresAt ?? res.user.otpExpiresAt,
          otpDelivered: res.otpDelivered ?? res.user.otpDelivered,
          otpDeliveryError: res.otpDeliveryError ?? res.user.otpDeliveryError,
        });
      } else {
        const res = await apiRequest<{ token: string; user: AuthSessionUser }>('/api/v1/auth/bootstrap-admin', {
          method: 'POST',
          body: { email, fullName, password, passcode: passcode || undefined },
        });
        setAuthToken(res.token);
        onAuthenticated(res.user);
      }
    } catch (err: unknown) {
      if (err instanceof ApiError && err.data?.geoChallengeRequired && err.data?.geoChallenge) {
        setGeoChallenge(err.data.geoChallenge as { token: string; question: string; reasons?: string[] });
      }
      const msg = toFrenchErrorMessage(err, 'Erreur d’authentification.');
      if (msg.includes('MFA')) setMfaPrompt(true);
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const visualSrc =
    mode === 'register'
      ? role === 'advertiser'
        ? '/src/assets/images/african_shop_merchant_1795364772461.jpg'
        : role === 'publisher'
        ? '/src/assets/images/african_digital_creator_1795364772698.jpg'
        : '/src/assets/images/hero_global_diverse_team_1795364773812.jpg'
      : '/src/assets/images/hero_whatsads_studio_1795363462796.jpg';

  const heroHeadline =
    mode === 'register'
      ? role === 'advertiser'
        ? t.heroPanel.advertiserHeadline
        : role === 'publisher'
        ? t.heroPanel.publisherHeadline
        : t.heroPanel.agencyHeadline
      : t.heroPanel.loginHeadline;

  const roleCards: Array<{
    id: 'advertiser' | 'publisher' | 'agency';
    label: string;
    desc: string;
    icon: typeof Megaphone;
  }> = [
    { id: 'advertiser', label: t.roles.advertiser.label, desc: t.roles.advertiser.desc, icon: Megaphone },
    { id: 'publisher', label: t.roles.publisher.label, desc: t.roles.publisher.desc, icon: Users },
    { id: 'agency', label: t.roles.agency.label, desc: t.roles.agency.desc, icon: Building2 },
  ];

  return (
    <div className="min-h-screen bg-slate-50 grid grid-cols-1 lg:grid-cols-12">
      {/* Left Visual Editorial Panel */}
      <aside className="hidden lg:flex lg:col-span-5 relative bg-slate-950 text-white flex-col justify-between overflow-hidden">
        <img
          src={visualSrc}
          alt="WhatsAds"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-top opacity-45"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/75 to-slate-950/60" />

        <div className="relative z-10 p-10 flex items-center justify-between">
          <button
            type="button"
            onClick={onBackPublic}
            className="flex items-center"
          >
            <BrandLogo size="md" surface="dark" labelClassName="text-xl" />
          </button>
          <span className="text-[11px] font-medium text-emerald-300 tracking-wide uppercase">
            {t.heroPanel.badge}
          </span>
        </div>

        <div className="relative z-10 p-10 space-y-6">
          <div className="space-y-3">
            <h2 className="font-display text-3xl font-bold leading-[1.15] [text-wrap:balance]">
              {heroHeadline}
            </h2>
          </div>

          <ul className="space-y-3 text-sm text-slate-200">
            {t.heroPanel.bullets.map((bullet) => (
              <li key={bullet} className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>{bullet}</span>
              </li>
            ))}
          </ul>

          <div className="pt-4 border-t border-white/15 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <span>{t.heroPanel.footerBrand}</span>
            {onOpenLegal && (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onOpenLegal('privacy', 'all', mode === 'register' ? 'register' : 'login')}
                  className="hover:text-emerald-300 underline underline-offset-2 transition-colors"
                >
                  {t.privacyLinkLabel}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenLegal('terms', role, mode === 'register' ? 'register' : 'login')}
                  className="hover:text-emerald-300 underline underline-offset-2 transition-colors"
                >
                  {t.termsLinkLabel}
                </button>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Right Interactive Form Column */}
      <main className="lg:col-span-7 flex flex-col justify-between py-6 px-4 sm:px-10 lg:px-14">
        {/* Top Navigation Bar */}
        <div className="flex items-center justify-between gap-4 max-w-xl w-full mx-auto">
          <button
            type="button"
            onClick={onBackPublic}
            className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 hover:text-slate-900 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">{t.backPublic}</span>
            <BrandLogo size="xs" className="lg:hidden" labelClassName="text-sm" />
          </button>

          <div className="flex items-center gap-2">
            <ThemeSwitcher className="hidden md:inline-flex" />
            <LanguageSwitcher language={language} isAutoMode={isAutoLanguage} onChange={onLanguageChange} variant="subtle" />
          </div>
        </div>

        {/* Elevated Modern Card */}
        <div className="my-auto py-8 max-w-xl w-full mx-auto">
          <div className="bg-white border border-slate-200/90 rounded-2xl shadow-sm p-6 sm:p-8 space-y-6">
            <div className="flex flex-col items-center text-center space-y-3 pb-1">
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-3xl bg-emerald-50 border-2 border-emerald-200 shadow-sm p-2 flex items-center justify-center overflow-hidden">
                <img
                  src={config.siteLogoUrl || WHATSADS_LOGO_URL}
                  alt={config.siteName || 'WhatsAds'}
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="space-y-1">
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                  {mode === 'login'
                    ? t.loginTitle
                    : mode === 'register'
                    ? t.registerTitle
                    : mode === 'forgot_password'
                    ? language === 'fr'
                      ? 'Réinitialisation'
                      : 'Reset Password'
                    : t.adminTitle}
                </h1>
                <p className="text-sm text-slate-600">
                  {mode === 'login'
                    ? t.loginSub
                    : mode === 'register'
                    ? t.registerSub
                    : mode === 'forgot_password'
                    ? language === 'fr'
                      ? 'Recevez un code de vérification sécurisé par e-mail.'
                      : 'Receive a secure verification code via email.'
                    : t.adminSub}
                </p>
              </div>
            </div>

            {/* Segmented Mode Switch */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/90 dark:border dark:border-slate-700 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                  setResetSuccessMsg(null);
                }}
                className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all ${
                  mode === 'login'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {t.tabLogin}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                  setResetSuccessMsg(null);
                }}
                className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all ${
                  mode === 'register'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {t.tabRegister}
              </button>
              {bootstrapStatus && !bootstrapStatus.adminClaimed && bootstrapStatus.bootstrapAllowedInCurrentEnv !== false && (
                <button
                  type="button"
                  onClick={() => {
                    setMode('admin_bootstrap');
                    setError(null);
                    setResetSuccessMsg(null);
                  }}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all ${
                    mode === 'admin_bootstrap'
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {t.tabAdmin}
                </button>
              )}
            </div>

            {error && (
              <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium rounded-xl p-3.5 space-y-2">
                <div>{error}</div>
                {oauthFallbackUrl && (
                  <a
                    href={oauthFallbackUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold"
                  >
                    Ouvrir la connexion dans un nouvel onglet
                  </a>
                )}
              </div>
            )}

            {resetSuccessMsg && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium rounded-xl p-3.5">
                {resetSuccessMsg}
              </div>
            )}

            {mode !== 'admin_bootstrap' && mode !== 'forgot_password' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                  <button
                    type="button"
                    disabled={socialLoading !== null}
                    onClick={() => handleSocialAuth('google')}
                    className="w-full min-w-0 inline-flex items-center justify-center gap-2 px-2.5 sm:px-4 py-2.5 bg-white hover:bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-slate-800 transition-colors disabled:opacity-60 shadow-2xs whitespace-nowrap"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                      />
                    </svg>
                    <span className="sm:hidden truncate">{socialLoading === 'google' ? '...' : 'Google'}</span>
                    <span className="hidden sm:inline truncate">{socialLoading === 'google' ? '...' : t.continueGoogle}</span>
                  </button>

                  <button
                    type="button"
                    disabled={socialLoading !== null}
                    onClick={() => handleSocialAuth('facebook')}
                    className="w-full min-w-0 inline-flex items-center justify-center gap-2 px-2.5 sm:px-4 py-2.5 bg-[#1877F2] hover:bg-[#166FE5] text-white rounded-xl text-xs font-semibold transition-colors disabled:opacity-60 shadow-2xs whitespace-nowrap"
                  >
                    <svg className="w-4 h-4 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                    </svg>
                    <span className="sm:hidden truncate">{socialLoading === 'facebook' ? '...' : 'Facebook'}</span>
                    <span className="hidden sm:inline truncate">{socialLoading === 'facebook' ? '...' : t.continueFacebook}</span>
                  </button>
                </div>

                <div className="relative flex items-center">
                  <div className="flex-1 border-t border-slate-200" />
                  <span className="px-3 text-[11px] font-medium text-slate-400">{t.orEmail}</span>
                  <div className="flex-1 border-t border-slate-200" />
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <>
                  {/* Bi-Canal Auth Method Switcher */}
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      {language === 'fr' ? 'Canal d’inscription sécurisé (Modèle Bi-Canal)' : 'Sign-up channel'}
                    </label>
                    <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
                      <button
                        type="button"
                        onClick={() => {
                          setRegisterMethod('email');
                          setGeoChallenge(null);
                          setError(null);
                        }}
                        className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                          registerMethod === 'email'
                            ? 'bg-white text-emerald-800 shadow-2xs ring-1 ring-emerald-500/30'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Mail className="w-3.5 h-3.5" />
                        <span>{language === 'fr' ? 'Par E-mail (OTP 5 min)' : 'By Email'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRegisterMethod('phone');
                          setError(null);
                        }}
                        className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                          registerMethod === 'phone'
                            ? 'bg-white text-emerald-800 shadow-2xs ring-1 ring-emerald-500/30'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span>{language === 'fr' ? 'Par Téléphone (SMS OTP)' : 'By Mobile SMS'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Interactive Visual Role Cards */}
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-slate-700">{t.rolePrompt}</label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {roleCards.map((item) => {
                        const Icon = item.icon;
                        const active = role === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setRole(item.id)}
                            className={`text-left p-3 rounded-xl border transition-all flex flex-col gap-1.5 ${
                              active
                                ? 'border-emerald-600 bg-emerald-50/70 text-emerald-950 ring-1 ring-emerald-600'
                                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                            }`}
                          >
                            <Icon className={`w-4 h-4 ${active ? 'text-emerald-600' : 'text-slate-400'}`} />
                            <div className="text-xs font-bold">{item.label}</div>
                            <div className="text-[11px] text-slate-500 leading-tight">{item.desc}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t.fullName}</label>
                      <div className="relative">
                        <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          required
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder={t.fullNamePlaceholder}
                          className="w-full text-sm border border-slate-300 rounded-xl pl-9 pr-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t.country}</label>
                      <select
                        value={countryCode}
                        onChange={(e) => setCountryCode(e.target.value)}
                        className="w-full text-sm border border-slate-300 rounded-xl px-3 py-2.5 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                      >
                        <optgroup label="Marchés principaux">
                          {PRIORITY_COUNTRIES.map((c) => (
                            <option key={c.countryCode} value={c.countryCode}>
                              {c.countryName} ({c.prefix} · {getDefaultCurrencyForCountry(c.countryCode)})
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="Tous les pays (A–Z)">
                          {OTHER_COUNTRIES.map((c) => (
                            <option key={c.countryCode} value={c.countryCode}>
                              {c.countryName} ({c.prefix} · {getDefaultCurrencyForCountry(c.countryCode)})
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        {role === 'publisher' ? t.companyLabelPub : t.companyLabelAdv}
                      </label>
                      <div className="relative">
                        <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={companyName}
                          onChange={(e) => setCompanyName(e.target.value)}
                          placeholder={role === 'publisher' ? t.companyPlaceholderPub : t.companyPlaceholderAdv}
                          className="w-full text-sm border border-slate-300 rounded-xl pl-9 pr-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        {registerMethod === 'phone'
                          ? language === 'fr'
                            ? 'Téléphone mobile réel (obligatoire · hors VoIP)'
                            : 'Real mobile phone (required)'
                          : t.phone}
                      </label>
                      <div className="relative">
                        <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="tel"
                          required={registerMethod === 'phone'}
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder={t.phonePlaceholder}
                          className="w-full text-sm border border-slate-300 rounded-xl pl-9 pr-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      {language === 'fr' ? 'Code parrain (optionnel)' : 'Referral code (optional)'}
                    </label>
                    <input
                      type="text"
                      value={referralCode}
                      onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                      placeholder="WA-XXXXXX"
                      className="w-full text-sm font-mono uppercase border border-slate-300 rounded-xl px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    />
                  </div>
                </>
              )}

              {mode === 'admin_bootstrap' && (
                <>
                  <div className="bg-amber-50 border border-amber-200 text-amber-900 text-xs rounded-xl p-3.5 flex items-start gap-2">
                    <Sparkles className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>{t.adminNotice}</span>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t.fullName}</label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder={t.fullNamePlaceholder}
                        className="w-full text-sm border border-slate-300 rounded-xl pl-9 pr-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                      />
                    </div>
                  </div>
                  {bootstrapStatus?.envPasscodeConfigured && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t.adminPasscode}</label>
                      <input
                        type="password"
                        required
                        value={passcode}
                        onChange={(e) => setPasscode(e.target.value)}
                        className="w-full text-sm border border-slate-300 rounded-xl px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                      />
                    </div>
                  )}
                </>
              )}

              {(mode !== 'register' || registerMethod === 'email') && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {mode === 'login'
                      ? language === 'fr'
                        ? 'Adresse e-mail ou numéro mobile'
                        : 'Email or mobile number'
                      : t.email}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={mode === 'login' ? 'text' : 'email'}
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={
                        mode === 'login'
                          ? language === 'fr'
                            ? 'koffi@gmail.com ou +229 01 40 35 58 23'
                            : 'alex@gmail.com or +229 01 40 35 58 23'
                          : t.emailPlaceholder
                      }
                      className="w-full text-sm border border-slate-300 rounded-xl pl-9 pr-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    />
                  </div>
                </div>
              )}

              {mode === 'register' && registerMethod === 'phone' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {language === 'fr' ? 'Adresse e-mail permanente (optionnelle)' : 'Permanent email (optional)'}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={t.emailPlaceholder}
                      className="w-full text-sm border border-slate-300 rounded-xl pl-9 pr-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    />
                  </div>
                </div>
              )}

              {mode !== 'forgot_password' ? (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold text-slate-700">{t.password}</label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('forgot_password');
                          setResetStep('request');
                          setError(null);
                          setResetSuccessMsg(null);
                        }}
                        className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-800"
                      >
                        {language === 'fr' ? 'Mot de passe oublié ?' : 'Forgot password?'}
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={t.passwordPlaceholder}
                      className="w-full text-sm border border-slate-300 rounded-xl pl-9 pr-10 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              ) : (
                resetStep === 'confirm' && (
                  <div className="space-y-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        {language === 'fr' ? 'Code de réinitialisation (6 chiffres)' : 'Reset code (6 digits)'}
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={6}
                        value={resetCode}
                        onChange={(e) => setResetCode(e.target.value)}
                        placeholder="123456"
                        className="w-full text-sm font-mono tracking-widest border border-slate-300 rounded-xl px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        {language === 'fr' ? 'Nouveau mot de passe (min. 8 caractères)' : 'New password (min. 8 chars)'}
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={8}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder={t.passwordPlaceholder}
                          className="w-full text-sm border border-slate-300 rounded-xl pl-9 pr-10 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                  </div>
                )
              )}

              {mode === 'login' && mfaPrompt && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t.mfaCode}</label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    placeholder="123456"
                    className="w-full text-sm font-mono tracking-widest border border-slate-300 rounded-xl px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>
              )}

              {mode === 'register' && geoChallenge && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 space-y-2 text-xs">
                  <div className="font-bold text-amber-950 flex items-center gap-1.5">
                    <Shield className="w-4 h-4 text-amber-700 shrink-0" />
                    <span>Vérification géographique &amp; anti-robot</span>
                  </div>
                  {geoChallenge.reasons?.length ? (
                    <p className="text-[11px] text-amber-900">{geoChallenge.reasons[0]}</p>
                  ) : null}
                  <label className="block font-bold text-amber-950">{geoChallenge.question}</label>
                  <input
                    type="text"
                    required
                    value={geoAnswer}
                    onChange={(e) => setGeoAnswer(e.target.value)}
                    placeholder="Réponse"
                    className="w-full text-sm font-mono font-bold border border-amber-300 bg-white rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                  />
                </div>
              )}

              {mode === 'register' && (
                <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={acceptTerms}
                    onChange={(e) => setAcceptTerms(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                  />
                  <span className="leading-relaxed">
                    {t.termsPrefix}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onOpenLegal?.('terms', role, 'register');
                      }}
                      className="font-semibold text-emerald-700 hover:text-emerald-800 underline underline-offset-2"
                    >
                      {t.termsLinkLabel}
                    </button>
                    {t.termsMiddle}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onOpenLegal?.('privacy', 'all', 'register');
                      }}
                      className="font-semibold text-emerald-700 hover:text-emerald-800 underline underline-offset-2"
                    >
                      {t.privacyLinkLabel}
                    </button>
                    {t.termsSuffix}
                  </span>
                </label>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors shadow-xs"
              >
                {mode === 'login' ? (
                  <Lock className="w-4 h-4" />
                ) : mode === 'register' ? (
                  <UserPlus className="w-4 h-4" />
                ) : (
                  <Shield className="w-4 h-4" />
                )}
                <span>
                  {loading
                    ? t.submitting
                    : mode === 'login'
                    ? t.submitLogin
                    : mode === 'register'
                    ? t.submitRegister
                    : mode === 'forgot_password'
                    ? resetStep === 'request'
                      ? language === 'fr'
                        ? 'Envoyer le code par e-mail'
                        : 'Send reset code'
                      : language === 'fr'
                      ? 'Valider le nouveau mot de passe'
                      : 'Update password'
                    : t.submitAdmin}
                </span>
                {!loading && <ArrowRight className="w-4 h-4" />}
              </button>

              {mode === 'login' && (
                <button
                  type="button"
                  disabled={passkeyLoading || loading}
                  onClick={() => void handlePasskeyLogin()}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-60 text-slate-800 text-xs font-bold rounded-xl transition-colors"
                >
                  <Fingerprint className="w-4 h-4 text-emerald-700" />
                  <span>
                    {passkeyLoading
                      ? 'Vérification biométrique...'
                      : 'Se connecter par Passkey / Biométrie (FIDO2)'}
                  </span>
                </button>
              )}
            </form>

            {mode !== 'admin_bootstrap' && (
              <div className="pt-2 border-t border-slate-100 text-center text-xs text-slate-500">
                {mode === 'login' ? (
                  <>
                    {t.switchToRegister}{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setMode('register');
                        setError(null);
                      }}
                      className="font-semibold text-emerald-700 hover:text-emerald-800"
                    >
                      {t.switchToRegisterLink}
                    </button>
                  </>
                ) : (
                  <>
                    {t.switchToLogin}{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setMode('login');
                        setError(null);
                      }}
                      className="font-semibold text-emerald-700 hover:text-emerald-800"
                    >
                      {t.switchToLoginLink}
                    </button>
                  </>
                )}
              </div>
            )}

            {testAccounts.length > 0 && (
              <div className="pt-4 border-t border-slate-200 space-y-2.5" data-no-translate="true">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                    Accès Test Temporaire (4 rôles — à supprimer en prod)
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {testAccounts.map((acc) => (
                    <button
                      key={acc.email}
                      type="button"
                      disabled={loading}
                      onClick={() => handleQuickTestLogin(acc)}
                      className="text-left p-2.5 min-h-[44px] rounded-xl border border-amber-200 bg-amber-50/70 hover:bg-amber-100/80 transition-colors"
                    >
                      <div className="text-xs font-bold text-slate-900">{acc.label}</div>
                      <div className="text-[11px] font-mono text-slate-600 truncate">{acc.email}</div>
                      <div className="text-[10px] font-mono text-emerald-700 font-semibold mt-0.5">
                        Passe : {acc.password} · Connexion 1 clic
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="md:hidden max-w-xl w-full mx-auto mb-4">
          <ThemeSwitcher variant="drawer" />
        </div>

        <div className="text-center text-[11px] text-slate-400 lg:hidden space-y-1.5">
          <div>{t.heroPanel.footerBrand}</div>
          {(onOpenLegal || onOpenContact) && (
            <div className="flex flex-wrap items-center justify-center gap-3 text-slate-500">
              {onOpenContact && (
                <>
                  <button
                    type="button"
                    onClick={onOpenContact}
                    className="hover:text-emerald-700 underline underline-offset-2 font-semibold"
                  >
                    Contact
                  </button>
                  <span>·</span>
                </>
              )}
              {onOpenLegal && (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenLegal('privacy', 'all', mode === 'register' ? 'register' : 'login')}
                    className="hover:text-emerald-700 underline underline-offset-2"
                  >
                    {t.privacyLinkLabel}
                  </button>
                  <span>·</span>
                  <button
                    type="button"
                    onClick={() => onOpenLegal('terms', role, mode === 'register' ? 'register' : 'login')}
                    className="hover:text-emerald-700 underline underline-offset-2"
                  >
                    {t.termsLinkLabel}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
