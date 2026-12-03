import { useEffect, useState, type FormEvent } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import { Fingerprint, KeyRound, Lock, Mail, ShieldCheck, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

export interface FinancialSecurityMethods {
  hasPin: boolean;
  pinLockedUntil: string | null;
  mfaEnabled: boolean;
  passkeyCount: number;
  canUseEmailOtp: boolean;
  email: string | null;
}

export interface FinancialAuthPayload {
  payoutPin?: string;
  totpCode?: string;
  emailOtpCode?: string;
  financePasskeyToken?: string;
}

type AuthTab = 'pin' | 'email' | 'mfa' | 'passkey';

interface FinancialSecurityModalProps {
  isOpen: boolean;
  amountLabel: string;
  providerLabel: string;
  destinationLabel: string;
  reasonMessage?: string | null;
  initialMethods?: FinancialSecurityMethods | null;
  onClose: () => void;
  onConfirmWithAuth: (authPayload: FinancialAuthPayload) => Promise<void> | void;
}

export function FinancialSecurityModal({
  isOpen,
  amountLabel,
  providerLabel,
  destinationLabel,
  reasonMessage,
  initialMethods,
  onClose,
  onConfirmWithAuth,
}: FinancialSecurityModalProps) {
  const [methods, setMethods] = useState<FinancialSecurityMethods | null>(initialMethods ?? null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [activeTab, setActiveTab] = useState<AuthTab>('pin');

  // PIN states (verify or initial setup)
  const [pinInput, setPinInput] = useState('');
  const [newPin, setNewPin] = useState('');
  const [newPinConfirm, setNewPinConfirm] = useState('');
  const [settingUpPin, setSettingUpPin] = useState(false);

  // Email OTP states
  const [emailOtpCode, setEmailOtpCode] = useState('');
  const [emailOtpSentTo, setEmailOtpSentTo] = useState<string | null>(null);
  const [emailOtpBusy, setEmailOtpBusy] = useState(false);
  const [emailCooldown, setEmailCooldown] = useState(0);

  // TOTP MFA state
  const [totpCode, setTotpCode] = useState('');

  // Passkey state
  const [passkeyBusy, setPasskeyBusy] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErr(null);
    setPinInput('');
    setNewPin('');
    setNewPinConfirm('');
    setEmailOtpCode('');
    setTotpCode('');
    if (initialMethods) {
      setMethods(initialMethods);
    }
    setLoadingStatus(true);
    apiRequest<FinancialSecurityMethods>('/api/v1/auth/financial-security')
      .then((res) => {
        setMethods(res);
        // Smart default tab selection
        if (res.hasPin && !res.pinLockedUntil) {
          setActiveTab('pin');
        } else if (res.passkeyCount > 0) {
          setActiveTab('passkey');
        } else if (res.mfaEnabled) {
          setActiveTab('mfa');
        } else if (res.canUseEmailOtp) {
          setActiveTab('email');
        } else {
          setActiveTab('pin');
        }
      })
      .catch(() => {})
      .finally(() => setLoadingStatus(false));
  }, [isOpen, initialMethods]);

  useEffect(() => {
    if (!isOpen || emailCooldown <= 0) return;
    const t = setInterval(() => {
      setEmailCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [isOpen, emailCooldown]);

  if (!isOpen) return null;

  const isPinLocked = Boolean(
    methods?.pinLockedUntil && new Date(methods.pinLockedUntil).getTime() > Date.now()
  );

  const handleSubmitPin = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);

    if (!methods?.hasPin) {
      const cleanNew = newPin.trim();
      if (!/^\d{4,6}$/.test(cleanNew)) {
        setErr('Votre Code PIN financier doit comporter entre 4 et 6 chiffres.');
        return;
      }
      if (cleanNew !== newPinConfirm.trim()) {
        setErr('Les deux saisies du Code PIN ne correspondent pas.');
        return;
      }
      setSettingUpPin(true);
      try {
        await apiRequest('/api/v1/auth/payout-pin', {
          method: 'POST',
          body: { payoutPin: cleanNew },
        });
        setMethods((prev) => (prev ? { ...prev, hasPin: true, pinLockedUntil: null } : prev));
        setSubmitting(true);
        await onConfirmWithAuth({ payoutPin: cleanNew });
      } catch (e2: unknown) {
        setErr(e2 instanceof Error ? e2.message : 'Impossible d’enregistrer le Code PIN.');
      } finally {
        setSettingUpPin(false);
        setSubmitting(false);
      }
      return;
    }

    const cleanPin = pinInput.trim();
    if (!/^\d{4,6}$/.test(cleanPin)) {
      setErr('Saisissez votre Code PIN de retrait à 4–6 chiffres.');
      return;
    }
    setSubmitting(true);
    try {
      await onConfirmWithAuth({ payoutPin: cleanPin });
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Code PIN refusé.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestEmailOtp = async () => {
    setErr(null);
    setEmailOtpBusy(true);
    try {
      const res = await apiRequest<{ sent: boolean; email: string; cooldownSeconds?: number }>(
        '/api/v1/auth/finance/request-email-otp',
        { method: 'POST', body: {} }
      );
      setEmailOtpSentTo(res.email);
      setEmailCooldown(res.cooldownSeconds || 60);
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Impossible d’envoyer le code par e-mail.');
    } finally {
      setEmailOtpBusy(false);
    }
  };

  const handleSubmitEmailOtp = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    const clean = emailOtpCode.trim();
    if (!/^\d{6}$/.test(clean)) {
      setErr('Saisissez le code à 6 chiffres reçu par e-mail.');
      return;
    }
    setSubmitting(true);
    try {
      await onConfirmWithAuth({ emailOtpCode: clean });
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Code e-mail invalide ou expiré.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitTotp = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    const clean = totpCode.trim();
    if (!/^\d{6}$/.test(clean)) {
      setErr('Saisissez le code à 6 chiffres de votre application Authenticator.');
      return;
    }
    setSubmitting(true);
    try {
      await onConfirmWithAuth({ totpCode: clean });
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Code MFA incorrect.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasskeyConfirm = async () => {
    setErr(null);
    setPasskeyBusy(true);
    try {
      const opts = await apiRequest<{ challengeToken: string; options: Record<string, unknown> }>(
        '/api/v1/auth/webauthn/finance/options',
        { method: 'POST', body: {} }
      );
      const assertion = await startAuthentication({ optionsJSON: opts.options as any });
      const verified = await apiRequest<{ verified: boolean; financePasskeyToken: string }>(
        '/api/v1/auth/webauthn/finance/verify',
        {
          method: 'POST',
          body: {
            challengeToken: opts.challengeToken,
            response: assertion,
          },
        }
      );
      setSubmitting(true);
      await onConfirmWithAuth({ financePasskeyToken: verified.financePasskeyToken });
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Vérification biométrique Passkey annulée ou refusée.');
    } finally {
      setPasskeyBusy(false);
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl max-w-md w-full overflow-hidden">
        <div className="bg-slate-950 text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-300 shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold truncate">Validation Financière Sécurisée</div>
              <div className="text-[11px] text-emerald-300 font-mono truncate">
                Validation sécurisée · Retrait protégé
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {/* Payout Summary Box */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Montant du retrait</span>
              <span className="font-mono font-bold text-slate-900 text-sm">{amountLabel}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Destination</span>
              <span className="font-mono text-slate-700 truncate max-w-[230px]">
                {providerLabel} · {destinationLabel}
              </span>
            </div>
          </div>

          {reasonMessage && (
            <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-2.5 text-[11px] leading-relaxed">
              {reasonMessage}
            </div>
          )}

          {err && (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-2.5 text-[11px] leading-relaxed">
              {err}
            </div>
          )}

          {/* Method Selector Tabs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-slate-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setErr(null);
                setActiveTab('pin');
              }}
              className={`px-2 py-2 rounded-lg font-semibold flex items-center justify-center gap-1 transition-colors ${
                activeTab === 'pin' ? 'bg-white text-emerald-800 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Code PIN</span>
            </button>

            {methods?.canUseEmailOtp && (
              <button
                type="button"
                onClick={() => {
                  setErr(null);
                  setActiveTab('email');
                }}
                className={`px-2 py-2 rounded-lg font-semibold flex items-center justify-center gap-1 transition-colors ${
                  activeTab === 'email' ? 'bg-white text-emerald-800 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Mail className="w-3.5 h-3.5" />
                <span>E-mail</span>
              </button>
            )}

            {methods?.mfaEnabled && (
              <button
                type="button"
                onClick={() => {
                  setErr(null);
                  setActiveTab('mfa');
                }}
                className={`px-2 py-2 rounded-lg font-semibold flex items-center justify-center gap-1 transition-colors ${
                  activeTab === 'mfa' ? 'bg-white text-emerald-800 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>MFA</span>
              </button>
            )}

            {(methods?.passkeyCount ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => {
                  setErr(null);
                  setActiveTab('passkey');
                }}
                className={`px-2 py-2 rounded-lg font-semibold flex items-center justify-center gap-1 transition-colors ${
                  activeTab === 'passkey' ? 'bg-white text-emerald-800 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Fingerprint className="w-3.5 h-3.5" />
                <span>Passkey</span>
              </button>
            )}
          </div>

          {loadingStatus && !methods ? (
            <div className="py-4 text-center text-slate-500">Chargement de vos facteurs de sécurité...</div>
          ) : (
            <>
              {activeTab === 'pin' && (
                <form onSubmit={handleSubmitPin} className="space-y-3">
                  {methods?.hasPin ? (
                    <>
                      <p className="text-slate-600 leading-relaxed">
                        Saisissez votre <strong>Code PIN financier (4–6 chiffres)</strong> pour autoriser ce virement instantanément sans SMS.
                      </p>
                      {isPinLocked ? (
                        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3 text-[11px]">
                          Code PIN temporairement verrouillé après plusieurs essais erronés. Utilisez une autre méthode disponible (E-mail, MFA ou Passkey) ou patientez 15 minutes.
                        </div>
                      ) : (
                        <>
                          <input
                            type="password"
                            inputMode="numeric"
                            maxLength={6}
                            autoFocus
                            value={pinInput}
                            onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                            placeholder="••••"
                            className="w-full h-12 text-center text-lg tracking-[0.4em] font-mono border border-slate-300 rounded-xl px-3"
                          />
                          <button
                            type="submit"
                            disabled={submitting}
                            className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold rounded-xl"
                          >
                            {submitting ? 'Vérification...' : 'Confirmer et envoyer le retrait'}
                          </button>
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-[11px] text-emerald-900 leading-relaxed">
                        <strong>Première sécurisation :</strong> créez votre Code PIN personnel à 4–6 chiffres (comme sur Mobile Money / banque). Il protégera tous vos retraits sans jamais attendre ni payer de SMS.
                      </div>
                      <div className="space-y-2">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            Nouveau Code PIN (4 à 6 chiffres)
                          </label>
                          <input
                            type="password"
                            inputMode="numeric"
                            maxLength={6}
                            autoFocus
                            value={newPin}
                            onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                            placeholder="Ex : 4829"
                            className="w-full h-11 text-center text-base tracking-[0.35em] font-mono border border-slate-300 rounded-xl px-3"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            Confirmer le Code PIN
                          </label>
                          <input
                            type="password"
                            inputMode="numeric"
                            maxLength={6}
                            value={newPinConfirm}
                            onChange={(e) => setNewPinConfirm(e.target.value.replace(/\D/g, ''))}
                            placeholder="Retapez le code"
                            className="w-full h-11 text-center text-base tracking-[0.35em] font-mono border border-slate-300 rounded-xl px-3"
                          />
                        </div>
                      </div>
                      <button
                        type="submit"
                        disabled={settingUpPin || submitting}
                        className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold rounded-xl"
                      >
                        {settingUpPin || submitting
                          ? 'Activation & confirmation...'
                          : 'Créer mon Code PIN & valider le retrait'}
                      </button>
                    </>
                  )}
                </form>
              )}

              {activeTab === 'email' && (
                <form onSubmit={handleSubmitEmailOtp} className="space-y-3">
                  <p className="text-slate-600 leading-relaxed">
                    Recevez un code de confirmation gratuit à 6 chiffres (valide 5 min) sur votre adresse e-mail vérifiée{' '}
                    <strong className="font-mono text-slate-900">{methods?.email}</strong>.
                  </p>
                  <button
                    type="button"
                    disabled={emailOtpBusy || emailCooldown > 0}
                    onClick={handleRequestEmailOtp}
                    className="w-full py-2 px-3 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-60 font-semibold text-slate-800"
                  >
                    {emailOtpBusy
                      ? 'Envoi en cours...'
                      : emailCooldown > 0
                      ? `Renvoyer possible dans ${emailCooldown}s`
                      : emailOtpSentTo
                      ? 'Renvoyer un code e-mail'
                      : 'Envoyer le code par e-mail (gratuit)'}
                  </button>
                  {emailOtpSentTo && (
                    <div className="text-[11px] text-emerald-700 font-medium">
                      Code envoyé à {emailOtpSentTo} (validité 5 minutes).
                    </div>
                  )}
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={emailOtpCode}
                    onChange={(e) => setEmailOtpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="Code à 6 chiffres"
                    className="w-full h-11 text-center text-base tracking-[0.3em] font-mono border border-slate-300 rounded-xl px-3"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold rounded-xl"
                  >
                    {submitting ? 'Vérification...' : 'Confirmer le retrait avec ce code'}
                  </button>
                </form>
              )}

              {activeTab === 'mfa' && (
                <form onSubmit={handleSubmitTotp} className="space-y-3">
                  <p className="text-slate-600 leading-relaxed">
                    Entrez le code à 6 chiffres généré par votre application Authenticator (Google Authenticator, Authy...).
                  </p>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    autoFocus
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="123456"
                    className="w-full h-11 text-center text-base tracking-[0.3em] font-mono border border-slate-300 rounded-xl px-3"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold rounded-xl"
                  >
                    {submitting ? 'Vérification...' : 'Confirmer avec MFA'}
                  </button>
                </form>
              )}

              {activeTab === 'passkey' && (
                <div className="space-y-3">
                  <p className="text-slate-600 leading-relaxed">
                    Confirmez votre demande de retrait instantanément par empreinte digitale, Face ID ou clé matérielle FIDO2.
                  </p>
                  <button
                    type="button"
                    disabled={passkeyBusy || submitting}
                    onClick={handlePasskeyConfirm}
                    className="w-full py-3 px-4 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold rounded-xl flex items-center justify-center gap-2"
                  >
                    <Fingerprint className="w-4 h-4 text-emerald-400" />
                    <span>
                      {passkeyBusy || submitting ? 'Validation biométrique...' : 'Valider par Biométrie / Passkey'}
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
