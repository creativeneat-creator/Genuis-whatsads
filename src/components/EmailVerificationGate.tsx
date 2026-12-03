import { useState, useEffect, type FormEvent } from 'react';
import { ShieldCheck, Mail, Phone, Clock, RefreshCw, LogOut, ArrowRight, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { AuthSessionUser } from './AuthPortal.tsx';
import type { AppLanguage } from '../lib/i18n.ts';
import { BrandLogo } from './BrandLogo.tsx';

interface EmailVerificationGateProps {
  user: AuthSessionUser;
  onVerified: (result?: { emailVerified?: boolean; phoneVerified?: boolean }) => void;
  onLogout: () => void;
  language: AppLanguage;
}

export function EmailVerificationGate({ user, onVerified, onLogout, language }: EmailVerificationGateProps) {
  const isSmsChannel =
    user.verificationChannel === 'sms' ||
    (Boolean(user.phone) && user.email.endsWith('@mobile.whatsads.com'));
  const targetLabel = isSmsChannel
    ? user.verificationTarget || user.phone || ''
    : user.verificationTarget || user.email;

  const [code, setCode] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(() => {
    if (user.otpExpiresAt) {
      const rem = Math.floor((new Date(user.otpExpiresAt).getTime() - Date.now()) / 1000);
      return Math.max(0, Math.min(300, rem));
    }
    return 300;
  });
  const [resendCooldown, setResendCooldown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [deliveryFailedNotice, setDeliveryFailedNotice] = useState<string | null>(() => {
    if (user.otpDelivered === false) {
      return (
        user.otpDeliveryError ||
        (isSmsChannel
          ? "Le service d'envoi de SMS (Twilio) n'est pas encore configuré sur ce serveur."
          : "Le serveur d'envoi d'e-mails (SMTP) n'est pas encore configuré sur ce serveur.")
      );
    }
    return null;
  });

  // 1-second countdown ticker for 5-minute validity and resend cooldown
  useEffect(() => {
    const interval = setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const formatTimer = (totalSeconds: number) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const handleVerify = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    const clean = code.trim().replace(/\D/g, '');
    if (clean.length < 4) {
      setError(language === 'fr' ? 'Veuillez saisir votre code à 6 chiffres.' : 'Please enter your 6-digit code.');
      return;
    }
    if (secondsLeft === 0) {
      setError(
        language === 'fr'
          ? 'Ce code a expiré (délai de 5 minutes dépassé). Veuillez cliquer sur "Renvoyer un nouveau code".'
          : 'This code has expired (5-minute limit exceeded). Please click "Resend code".'
      );
      return;
    }

    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{
        verified: boolean;
        emailVerified: boolean;
        phoneVerified?: boolean;
        message?: string;
      }>('/api/v1/auth/verify-otp', {
        method: 'POST',
        body: { code: clean },
      });
      if (res.verified || res.emailVerified || res.phoneVerified) {
        setSuccessMsg(
          res.message ||
            (isSmsChannel
              ? 'Numéro mobile certifié avec succès ! Déblocage de votre tableau de bord...'
              : language === 'fr'
              ? 'Adresse e-mail vérifiée avec succès ! Déblocage de votre tableau de bord...'
              : 'Verified successfully! Unlocking your dashboard...')
        );
        setTimeout(() => {
          onVerified({ emailVerified: res.emailVerified, phoneVerified: res.phoneVerified });
        }, 600);
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : language === 'fr'
          ? 'Code de vérification incorrect ou expiré.'
          : 'Invalid or expired verification code.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (resendCooldown > 0 || loading) return;
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ sent: boolean; expiresAt?: string; cooldownSeconds?: number; message?: string }>(
        '/api/v1/auth/resend-otp',
        { method: 'POST' }
      );
      setSecondsLeft(300);
      setResendCooldown(res.cooldownSeconds || 60);
      setCode('');
      setDeliveryFailedNotice(null);
      setSuccessMsg(
        res.message ||
          (isSmsChannel
            ? 'Nouveau code SMS OTP envoyé (valable 5 minutes).'
            : language === 'fr'
            ? 'Nouveau code OTP généré et envoyé (valable 5 minutes).'
            : 'New OTP code generated and sent (valid for 5 minutes).')
      );
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : language === 'fr'
          ? 'Impossible de générer un nouveau code pour le moment.'
          : 'Unable to request a new code at this time.'
      );
    } finally {
      setLoading(false);
    }
  };

  const isExpired = secondsLeft === 0;

  return (
    <div className="min-h-screen bg-slate-900 flex flex-col justify-center items-center p-4 sm:p-6 text-slate-100">
      <div className="w-full max-w-md bg-slate-800/90 border border-slate-700/80 rounded-3xl p-6 sm:p-8 shadow-2xl backdrop-blur-md space-y-6">
        {/* Brand header */}
        <div className="flex flex-col items-center text-center space-y-3">
          <BrandLogo size="md" />
          <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-semibold rounded-full">
            <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-400" />
            <span>{isSmsChannel ? 'Certification Mobile SMS · 5 min' : 'Sécurité Maximale Obligatoire'}</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight">
            {isSmsChannel
              ? 'Vérifiez votre numéro mobile pour accéder au tableau de bord'
              : 'Vérifiez votre e-mail pour accéder au tableau de bord'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            {isSmsChannel
              ? 'Un code de sécurité à usage unique a été envoyé par SMS sur votre ligne mobile réelle (valable 5 minutes).'
              : 'Pour protéger votre compte, vos fonds et vos campagnes contre les fraudes et usurpations, vous devez valider votre adresse e-mail.'}
          </p>
        </div>

        {/* Target Box */}
        <div className="bg-slate-900/80 border border-slate-700 rounded-2xl p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-slate-800 flex items-center justify-center shrink-0 text-emerald-400">
              {isSmsChannel ? <Phone className="w-4 h-4" /> : <Mail className="w-4 h-4" />}
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                {isSmsChannel ? 'Numéro mobile à valider' : 'Adresse à valider'}
              </div>
              <div className="text-xs sm:text-sm font-bold text-white truncate font-mono">{targetLabel}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="text-[11px] text-slate-400 hover:text-slate-200 underline shrink-0 transition-colors"
          >
            Changer
          </button>
        </div>

        {/* 5-minute Countdown Banner */}
        <div
          className={`flex items-center justify-between px-3.5 py-2.5 rounded-2xl border text-xs font-medium ${
            isExpired
              ? 'bg-rose-950/40 border-rose-800/80 text-rose-300'
              : secondsLeft < 60
              ? 'bg-amber-950/40 border-amber-800/80 text-amber-300'
              : 'bg-emerald-950/40 border-emerald-800/80 text-emerald-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {isExpired ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <Clock className="w-4 h-4 shrink-0" />}
            <span>
              {isExpired ? 'Délai de sécurité dépassé (5 mn)' : 'Délai de validité du code :'}
            </span>
          </div>
          <div className="font-mono font-bold text-sm">
            {isExpired ? 'EXPIRÉ' : formatTimer(secondsLeft)}
          </div>
        </div>

        {/* Delivery Failure Warning (when SMTP / Twilio is disabled or failed) */}
        {deliveryFailedNotice && (
          <div className="bg-amber-950/60 border border-amber-700 text-amber-200 text-xs rounded-xl p-3.5 space-y-1.5">
            <div className="flex items-start gap-2 font-bold text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Envoi automatique du code impossible pour le moment</span>
            </div>
            <p className="leading-relaxed text-amber-100/90">
              {deliveryFailedNotice}
            </p>
            <p className="leading-relaxed text-amber-200/80">
              Contactez le support WhatsAds pour obtenir votre code de validation ou demandez l’activation de l’envoi{' '}
              {isSmsChannel ? 'SMS' : 'e-mail'} dans le Back-Office administrateur.
            </p>
          </div>
        )}

        {/* Alerts */}
        {error && (
          <div className="bg-rose-950/60 border border-rose-800 text-rose-200 text-xs rounded-xl p-3 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
            <div className="leading-snug">{error}</div>
          </div>
        )}
        {successMsg && (
          <div className="bg-emerald-950/60 border border-emerald-800 text-emerald-200 text-xs rounded-xl p-3 flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
            <div className="leading-snug">{successMsg}</div>
          </div>
        )}

        {/* Verification Form */}
        <form onSubmit={handleVerify} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-300 mb-2 text-center uppercase tracking-wider">
              {isSmsChannel ? 'Code SMS reçu à 6 chiffres' : 'Code de sécurité reçu à 6 chiffres'}
            </label>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              maxLength={8}
              value={code}
              onChange={(e) => {
                const val = e.target.value.replace(/\D/g, '').slice(0, 6);
                setCode(val);
                if (val.length === 6 && !isExpired) {
                  setTimeout(() => {
                    const submitBtn = document.getElementById('btn-submit-otp');
                    if (submitBtn) submitBtn.click();
                  }, 100);
                }
              }}
              placeholder="••••••"
              className="w-full text-center text-2xl sm:text-3xl font-mono tracking-[0.4em] font-black py-3 px-4 rounded-2xl bg-slate-900 border border-slate-700 text-emerald-400 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/40 transition-all placeholder:text-slate-600 placeholder:tracking-widest"
            />
          </div>

          <button
            id="btn-submit-otp"
            type="submit"
            disabled={loading || code.trim().length < 4 || isExpired}
            className="w-full py-3.5 px-4 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-2xl text-xs sm:text-sm flex items-center justify-center gap-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-emerald-900/30 min-h-[48px]"
          >
            {loading ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <span>Valider et accéder à mon tableau de bord</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        {/* Resend & Logout Controls */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-slate-700/60 text-xs">
          <button
            type="button"
            onClick={handleResend}
            disabled={resendCooldown > 0 || loading}
            className="flex items-center gap-1.5 text-emerald-400 hover:text-emerald-300 font-semibold disabled:text-slate-500 disabled:cursor-not-allowed transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>
              {resendCooldown > 0 ? `Renvoyer un code (${resendCooldown}s)` : 'Renvoyer un nouveau code'}
            </span>
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="flex items-center gap-1.5 text-slate-400 hover:text-rose-400 font-medium transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Se déconnecter</span>
          </button>
        </div>

        {/* Security Assurance Footer */}
        <div className="text-[11px] text-slate-400 text-center leading-relaxed pt-2 border-t border-slate-800 flex items-center justify-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>Protection cryptographique CSPRNG &amp; HMAC salé · Invalidation automatique à 5 minutes</span>
        </div>
      </div>
    </div>
  );
}
