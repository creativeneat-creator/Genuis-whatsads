import { useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Phone, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { ApiError, apiRequest } from '../lib/api.ts';
import { OTHER_COUNTRIES, PRIORITY_COUNTRIES } from '../lib/targetingCatalog.ts';

interface GeoChallengeState {
  token: string;
  question: string;
  reasons?: string[];
}

interface PhoneCertificationModalProps {
  isOpen: boolean;
  defaultCountryCode?: string;
  defaultPhone?: string | null;
  reasonMessage?: string | null;
  onClose: () => void;
  onCertified: (certifiedPhone: string) => void;
}

export function PhoneCertificationModal({
  isOpen,
  defaultCountryCode = 'BJ',
  defaultPhone = '',
  reasonMessage,
  onClose,
  onCertified,
}: PhoneCertificationModalProps) {
  const [countryCode, setCountryCode] = useState(defaultCountryCode || 'BJ');
  const [phone, setPhone] = useState(defaultPhone || '');
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [otpCode, setOtpCode] = useState('');
  const [normalizedPhone, setNormalizedPhone] = useState('');
  const [carrier, setCarrier] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(300);
  const [cooldown, setCooldown] = useState(0);
  const [geoChallenge, setGeoChallenge] = useState<GeoChallengeState | null>(null);
  const [geoAnswer, setGeoAnswer] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setSuccessMsg(null);
    setGeoChallenge(null);
    setGeoAnswer('');
    if (defaultPhone) setPhone(defaultPhone);
    if (defaultCountryCode) setCountryCode(defaultCountryCode);
  }, [isOpen, defaultPhone, defaultCountryCode]);

  useEffect(() => {
    if (!isOpen) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [isOpen]);

  if (!isOpen) return null;

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleRequestSms = async (e?: FormEvent) => {
    e?.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const res = await apiRequest<{
        sent: boolean;
        normalizedPhone: string;
        carrier?: string | null;
        cooldownSeconds?: number;
        message?: string;
      }>('/api/v1/auth/phone/request-verification', {
        method: 'POST',
        body: {
          phone: phone.trim(),
          countryCode,
          ...(geoChallenge ? { geoChallengeToken: geoChallenge.token, geoChallengeAnswer: geoAnswer.trim() } : {}),
        },
      });
      setNormalizedPhone(res.normalizedPhone);
      setCarrier(res.carrier || null);
      setGeoChallenge(null);
      setGeoAnswer('');
      setStep('otp');
      setSecondsLeft(300);
      setCooldown(res.cooldownSeconds || 60);
      setSuccessMsg(res.message || `Code SMS envoyé vers ${res.normalizedPhone} (valable 5 min).`);
    } catch (err: unknown) {
      if (err instanceof ApiError && err.data?.geoChallengeRequired && err.data?.geoChallenge) {
        setGeoChallenge(err.data.geoChallenge as GeoChallengeState);
      }
      setError(err instanceof Error ? err.message : 'Impossible d’envoyer le SMS OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifySms = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ verified: boolean; phone: string; message?: string }>('/api/v1/auth/phone/verify', {
        method: 'POST',
        body: { code: otpCode.trim() },
      });
      setSuccessMsg(res.message || 'Téléphone mobile certifié avec succès !');
      setTimeout(() => {
        onCertified(res.phone || normalizedPhone || phone.trim());
        onClose();
      }, 650);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Code SMS invalide ou expiré.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-3xl shadow-2xl p-6 space-y-5 relative">
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer"
          className="absolute right-4 top-4 p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>Bouclier Mobile SIM Anti-VoIP WhatsAds</span>
          </div>
          <h3 className="text-lg font-extrabold text-slate-900">Certifier un numéro mobile (SIM réelle)</h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            {reasonMessage ||
              'Associez ou mettez à jour votre numéro mobile cellulaire (hors VoIP) par code SMS unique. Les opérations financières et retraits utilisent ensuite des confirmations 0 SMS (PIN, Passkey, MFA ou E-mail).'}
          </p>
        </div>

        {error && (
          <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-xl p-3 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl p-3 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
        )}

        {step === 'phone' ? (
          <form onSubmit={handleRequestSms} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Pays</label>
                <select
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value)}
                  className="w-full h-10 border border-slate-300 rounded-xl px-2.5 bg-white font-medium"
                >
                  <optgroup label="Marchés principaux">
                    {PRIORITY_COUNTRIES.map((c) => (
                      <option key={c.countryCode} value={c.countryCode}>
                        {c.countryName} ({c.prefix})
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Tous les pays (A–Z)">
                    {OTHER_COUNTRIES.map((c) => (
                      <option key={c.countryCode} value={c.countryCode}>
                        {c.countryName} ({c.prefix})
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Numéro mobile réel</label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+229 01 40 35 58 23"
                    className="w-full h-10 text-sm border border-slate-300 rounded-xl pl-9 pr-3 font-mono"
                  />
                </div>
              </div>
            </div>

            {geoChallenge && (
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 space-y-2 text-xs">
                <div className="font-bold text-amber-950 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>Contrôle de cohérence géographique</span>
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
                  placeholder="Votre réponse"
                  className="w-full h-10 bg-white border border-amber-300 rounded-xl px-3 font-mono font-bold"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !phone.trim()}
              className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2"
            >
              {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Phone className="w-4 h-4" />}
              <span>{loading ? 'Vérification anti-VoIP & envoi...' : 'Recevoir le code OTP par SMS'}</span>
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifySms} className="space-y-4">
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
              <div>
                <div className="text-[11px] text-slate-500">Numéro en cours de certification</div>
                <div className="font-mono font-bold text-slate-900">
                  {normalizedPhone} {carrier ? `(${carrier})` : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setStep('phone');
                  setOtpCode('');
                  setError(null);
                }}
                className="text-[11px] font-semibold text-emerald-700 hover:underline"
              >
                Modifier
              </button>
            </div>

            <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
              <span className="flex items-center gap-1.5 font-medium">
                <Clock className="w-3.5 h-3.5" />
                Validité du code SMS :
              </span>
              <span className="font-mono font-bold">{secondsLeft === 0 ? 'EXPIRÉ' : formatTimer(secondsLeft)}</span>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">Code OTP reçu par SMS (6 chiffres)</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={8}
                required
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="••••••"
                className="w-full text-center text-2xl font-mono tracking-[0.35em] font-black h-12 border border-slate-300 rounded-xl"
              />
            </div>

            <button
              type="submit"
              disabled={loading || otpCode.length < 4 || secondsLeft === 0}
              className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold"
            >
              {loading ? 'Validation...' : 'Certifier ce numéro mobile'}
            </button>

            <div className="text-center">
              <button
                type="button"
                disabled={cooldown > 0 || loading}
                onClick={() => void handleRequestSms()}
                className="text-xs font-semibold text-emerald-700 hover:underline disabled:text-slate-400"
              >
                {cooldown > 0 ? `Renvoyer un SMS dans ${cooldown}s` : 'Renvoyer le code SMS'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
