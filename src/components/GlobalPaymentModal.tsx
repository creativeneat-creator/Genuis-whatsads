import { useState, useEffect, type FormEvent } from 'react';
import {
  X,
  CreditCard,
  ShieldCheck,
  Smartphone,
  Building2,
  Wallet,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Zap,
  Copy,
  Check,
  Lock,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import {
  convertMoney,
  formatMoney,
  formatSmartMoney,
  getMinorFactorForCurrency,
} from '../lib/formatters.ts';
import { useSiteConfig } from '../lib/siteConfig.ts';
import { useTheme } from '../lib/theme.ts';
import type { AdvertiserPaymentMethod } from '../types/whatsads.ts';

export type PaymentModalMode = 'mobile_money' | 'card' | 'bank_transfer';

interface GlobalPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialAmountMinor?: number;
  currency?: string;
  countryCode?: string;
  campaignTitle?: string;
  walletAvailableMinor?: number;
  initialPaymentMethodId?: string;
  initialMode?: PaymentModalMode;
  onSuccess?: () => void;
}

const MOBILE_OPERATORS = [
  { code: 'mtn', label: 'MTN Mobile Money (Bénin)', country: 'BJ', prefix: '+229' },
  { code: 'moov', label: 'Moov Money (Bénin)', country: 'BJ', prefix: '+229' },
  { code: 'celtiis_bj', label: 'Celtiis Cash (Bénin)', country: 'BJ', prefix: '+229' },
  { code: 'mtn_ci', label: 'MTN MoMo (Côte d’Ivoire)', country: 'CI', prefix: '+225' },
  { code: 'moov_ci', label: 'Moov Money (Côte d’Ivoire)', country: 'CI', prefix: '+225' },
  { code: 'orange_ci', label: 'Orange Money (Côte d’Ivoire)', country: 'CI', prefix: '+225' },
  { code: 'wave_ci', label: 'Wave (Côte d’Ivoire)', country: 'CI', prefix: '+225' },
  { code: 'tmoney_tg', label: 'T-Money / Mixx (Togo)', country: 'TG', prefix: '+228' },
  { code: 'moov_tg', label: 'Moov Money (Togo)', country: 'TG', prefix: '+228' },
  { code: 'orange_sn', label: 'Orange Money (Sénégal)', country: 'SN', prefix: '+221' },
  { code: 'wave_sn', label: 'Wave (Sénégal)', country: 'SN', prefix: '+221' },
  { code: 'free_sn', label: 'Free Money (Sénégal)', country: 'SN', prefix: '+221' },
];

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function luhnCheck(digits: string): boolean {
  if (!/^\d{13,19}$/.test(digits)) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number(digits[i]);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

function formatCardNumberInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 16);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

function formatExpiryInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (digits.length >= 3) {
    return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  }
  return digits;
}

function isValidExpiry(expiry: string): boolean {
  const match = expiry.trim().match(/^(\d{2})\/(\d{2})$/);
  if (!match) return false;
  const month = Number(match[1]);
  const year = 2000 + Number(match[2]);
  if (month < 1 || month > 12) return false;
  const now = new Date();
  return year > now.getFullYear() || (year === now.getFullYear() && month >= now.getMonth() + 1);
}

function detectOperatorFromMethod(method?: AdvertiserPaymentMethod | null, countryCode = 'BJ'): string {
  const code = (method?.code || '').toLowerCase();
  if (code.includes('mtn') && countryCode === 'CI') return 'mtn_ci';
  if (code.includes('mtn')) return 'mtn';
  if (code.includes('moov') && countryCode === 'CI') return 'moov_ci';
  if (code.includes('moov')) return 'moov';
  if (code.includes('celtiis')) return 'celtiis_bj';
  if (code.includes('wave') && countryCode === 'SN') return 'wave_sn';
  if (code.includes('wave')) return 'wave_ci';
  if (code.includes('orange') && countryCode === 'SN') return 'orange_sn';
  if (code.includes('orange')) return 'orange_ci';
  if (countryCode === 'CI') return 'mtn_ci';
  if (countryCode === 'TG') return 'tmoney_tg';
  if (countryCode === 'SN') return 'wave_sn';
  return 'mtn';
}

export function GlobalPaymentModal({
  isOpen,
  onClose,
  initialAmountMinor = 25000,
  currency = 'XOF',
  countryCode = 'BJ',
  campaignTitle,
  walletAvailableMinor = 0,
  initialPaymentMethodId,
  initialMode,
  onSuccess,
}: GlobalPaymentModalProps) {
  const { isDark } = useTheme();
  const { config: siteConfig } = useSiteConfig();

  const [amount, setAmount] = useState(initialAmountMinor);
  const [activeMode, setActiveMode] = useState<PaymentModalMode>(initialMode || 'mobile_money');
  const [paymentMethods, setPaymentMethods] = useState<AdvertiserPaymentMethod[]>([]);
  const [sandboxAutoConfirmAllowed, setSandboxAutoConfirmAllowed] = useState(false);

  // FeexPay Mobile Money fields (mandatory)
  const [operator, setOperator] = useState(() => detectOperatorFromMethod(null, countryCode));
  const [phoneNumber, setPhoneNumber] = useState('');
  const [mmFullName, setMmFullName] = useState('');
  const [payerEmail, setPayerEmail] = useState('');

  // FeexPay Card fields (mandatory)
  const [cardHolder, setCardHolder] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvv, setCardCvv] = useState('');

  // Bank Transfer fields (mandatory)
  const [bankName, setBankName] = useState('');
  const [bankAccountHolder, setBankAccountHolder] = useState('');
  const [transferReference, setTransferReference] = useState('');
  const [transferDate, setTransferDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [copiedIban, setCopiedIban] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [sandboxSubmitting, setSandboxSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successResult, setSuccessResult] = useState<{
    paymentId: string;
    status: string;
    confirmed?: boolean;
    adapterMessage: string;
    paymentUrl?: string | null;
  } | null>(null);

  useEffect(() => {
    if (initialAmountMinor > 0) {
      setAmount(initialAmountMinor);
    }
  }, [initialAmountMinor]);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setFieldErrors({});
    setSuccessResult(null);

    // Pre-fill user profile identity if available
    apiRequest<{ user?: { fullName?: string; email?: string; phone?: string } }>('/api/v1/auth/me')
      .then((res) => {
        if (res.user) {
          if (res.user.fullName) {
            setMmFullName((prev) => prev || res.user!.fullName || '');
            setCardHolder((prev) => prev || res.user!.fullName || '');
            setBankAccountHolder((prev) => prev || res.user!.fullName || '');
          }
          if (res.user.email) {
            setPayerEmail((prev) => prev || res.user!.email || '');
          }
          if (res.user.phone) {
            setPhoneNumber((prev) => prev || res.user!.phone || '');
          }
        }
      })
      .catch(() => {});

    apiRequest<{ feexpay?: { sandboxAutoConfirmAllowed?: boolean } }>('/api/v1/finance/providers')
      .then((res) => {
        setSandboxAutoConfirmAllowed(Boolean(res?.feexpay?.sandboxAutoConfirmAllowed));
      })
      .catch(() => setSandboxAutoConfirmAllowed(false));

    apiRequest<{ paymentMethods?: AdvertiserPaymentMethod[]; methods?: AdvertiserPaymentMethod[] }>(
      `/api/v1/finance/payment-methods?countryCode=${encodeURIComponent(countryCode)}&currency=${encodeURIComponent(currency)}`
    )
      .then((res) => {
        const list = res.paymentMethods || res.methods || [];
        setPaymentMethods(list);
        if (initialMode) {
          setActiveMode(initialMode);
        } else if (initialPaymentMethodId) {
          const matched = list.find((m) => m.id === initialPaymentMethodId);
          if (matched) {
            if (matched.provider_type === 'bank_transfer' || matched.gateway_provider === 'manual_bank') {
              setActiveMode('bank_transfer');
            } else if (matched.provider_type === 'card') {
              setActiveMode('card');
            } else {
              setActiveMode('mobile_money');
              setOperator(detectOperatorFromMethod(matched, countryCode));
            }
          }
        }
      })
      .catch(() => {});
  }, [isOpen, countryCode, currency, initialPaymentMethodId, initialMode]);

  if (!isOpen) return null;

  const matchingAdminMethod = paymentMethods.find((m) => {
    if (activeMode === 'bank_transfer') return m.provider_type === 'bank_transfer' || m.gateway_provider === 'manual_bank';
    if (activeMode === 'card') return m.provider_type === 'card';
    return m.provider_type === 'mobile_money' && m.code.toLowerCase().includes(operator.split('_')[0]);
  }) || paymentMethods.find((m) => {
    if (activeMode === 'bank_transfer') return m.provider_type === 'bank_transfer';
    if (activeMode === 'card') return m.provider_type === 'card';
    return m.provider_type === 'mobile_money';
  });

  const minorFactor = getMinorFactorForCurrency(currency);
  const rawAdminMinXof =
    matchingAdminMethod?.min_amount_minor && matchingAdminMethod.min_amount_minor > 0
      ? matchingAdminMethod.min_amount_minor
      : 500;
  const convertedMinThreshold =
    currency === 'XOF' || currency === 'XAF'
      ? rawAdminMinXof
      : Math.round(convertMoney(rawAdminMinXof, 'XOF', currency) * minorFactor);
  const minAmountThreshold =
    minorFactor === 100
      ? Math.max(100, convertedMinThreshold)
      : Math.max(currency === 'GNF' ? 5000 : 500, convertedMinThreshold);

  const validateCurrentForm = (): boolean => {
    const errors: Record<string, string> = {};

    if (!Number.isFinite(amount) || amount < minAmountThreshold) {
      errors.amount = `Le montant minimum est de ${formatSmartMoney(minAmountThreshold, currency)}.`;
    }

    if (activeMode === 'mobile_money') {
      if (!operator) {
        errors.operator = 'Veuillez choisir votre opérateur Mobile Money.';
      }
      const cleanDigits = phoneNumber.replace(/\D/g, '');
      if (cleanDigits.length < 8 || cleanDigits.length > 15) {
        errors.phoneNumber = 'Numéro Mobile Money invalide (8 à 15 chiffres requis, ex: +229 97000000).';
      }
      if (mmFullName.trim().length < 3) {
        errors.mmFullName = 'Le nom complet du titulaire du compte est obligatoire.';
      }
      if (!isValidEmail(payerEmail)) {
        errors.payerEmail = 'Veuillez saisir une adresse e-mail valide pour recevoir votre justificatif de paiement.';
      }
    } else if (activeMode === 'card') {
      if (cardHolder.trim().length < 3) {
        errors.cardHolder = 'Le nom inscrit sur la carte bancaire est obligatoire.';
      }
      const cardDigits = cardNumber.replace(/\D/g, '');
      if (!luhnCheck(cardDigits)) {
        errors.cardNumber = 'Numéro de carte bancaire invalide (vérifiez les 16 chiffres).';
      }
      if (!isValidExpiry(cardExpiry)) {
        errors.cardExpiry = 'Date d’expiration invalide ou expirée (MM/AA).';
      }
      if (!/^\d{3,4}$/.test(cardCvv.trim())) {
        errors.cardCvv = 'CVV invalide (3 ou 4 chiffres au dos de la carte).';
      }
      if (!isValidEmail(payerEmail)) {
        errors.payerEmail = 'Une adresse e-mail valide est requise pour la validation 3D-Secure.';
      }
    } else if (activeMode === 'bank_transfer') {
      if (bankName.trim().length < 2) {
        errors.bankName = 'Indiquez le nom de votre banque émettrice.';
      }
      if (bankAccountHolder.trim().length < 3) {
        errors.bankAccountHolder = 'Indiquez le titulaire du compte émetteur.';
      }
      if (transferReference.trim().length < 4) {
        errors.transferReference = 'La référence / numéro d’ordre du virement est obligatoire (min. 4 caractères).';
      }
      if (!transferDate) {
        errors.transferDate = 'La date d’exécution du virement est obligatoire.';
      }
      if (!isValidEmail(payerEmail)) {
        errors.payerEmail = 'Adresse e-mail comptable invalide.';
      }
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setError('Veuillez compléter correctement tous les champs obligatoires signalés en rouge.');
      return false;
    }
    return true;
  };

  const handleSubmit = async (e?: FormEvent, simulateSandbox = false) => {
    if (e) e.preventDefault();
    setError(null);

    if (!validateCurrentForm()) {
      return;
    }

    if (simulateSandbox) {
      setSandboxSubmitting(true);
    } else {
      setSubmitting(true);
    }

    try {
      const idempotencyKey = `dep_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const res = await apiRequest<{
        paymentId: string;
        status: string;
        confirmed?: boolean;
        adapterMessage: string;
        paymentUrl?: string | null;
      }>('/api/v1/finance/deposit', {
        method: 'POST',
        body: {
          amountMinor: Math.round(amount),
          currency,
          countryCode,
          provider: activeMode === 'bank_transfer' ? 'manual_bank' : 'feexpay',
          paymentMode: activeMode,
          paymentMethodId: matchingAdminMethod?.id || undefined,
          operator: activeMode === 'mobile_money' ? operator : undefined,
          phoneNumber: activeMode === 'mobile_money' ? phoneNumber.trim() : undefined,
          fullName: activeMode === 'mobile_money' ? mmFullName.trim() : undefined,
          email: payerEmail.trim(),
          cardHolder: activeMode === 'card' ? cardHolder.trim() : undefined,
          cardLast4: activeMode === 'card' ? cardNumber.replace(/\D/g, '').slice(-4) : undefined,
          cardBrand: activeMode === 'card' ? detectedCardBrand || 'Carte' : undefined,
          cardExpiry: activeMode === 'card' ? cardExpiry.trim() : undefined,
          bankName: activeMode === 'bank_transfer' ? bankName.trim() : undefined,
          accountHolder: activeMode === 'bank_transfer' ? bankAccountHolder.trim() : undefined,
          transferReference: activeMode === 'bank_transfer' ? transferReference.trim() : undefined,
          transferDate: activeMode === 'bank_transfer' ? transferDate : undefined,
          idempotencyKey,
          autoConfirmInSandbox: simulateSandbox,
        },
      });

      setSuccessResult({
        paymentId: res.paymentId,
        status: res.status,
        confirmed: res.confirmed,
        adapterMessage: res.adapterMessage || 'Paiement enregistré avec succès.',
        paymentUrl: res.paymentUrl || null,
      });

      if (res.confirmed && onSuccess) {
        setTimeout(() => {
          onSuccess();
        }, 900);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Échec lors du traitement du paiement.');
    } finally {
      setSubmitting(false);
      setSandboxSubmitting(false);
    }
  };

  const cardDigitsOnly = cardNumber.replace(/\D/g, '');
  const detectedCardBrand = cardDigitsOnly.startsWith('4')
    ? 'VISA'
    : cardDigitsOnly.startsWith('5') || cardDigitsOnly.startsWith('2')
    ? 'MASTERCARD'
    : null;

  const switchMode = (nextMode: PaymentModalMode) => {
    setActiveMode(nextMode);
    setFieldErrors({});
    setError(null);
  };

  const handleCopyIban = () => {
    navigator.clipboard?.writeText(siteConfig.bankTransferIban).catch(() => {});
    setCopiedIban(true);
    setTimeout(() => setCopiedIban(false), 2000);
  };

  const inputBaseClass = (hasErr?: string) =>
    `w-full h-11 px-3.5 rounded-xl border text-xs sm:text-sm outline-none transition-colors ${
      hasErr
        ? 'border-rose-500 dark:border-rose-500 focus:ring-2 focus:ring-rose-500/30'
        : 'border-slate-300 dark:border-slate-700 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/25'
    } ${isDark ? 'bg-slate-950 text-white placeholder:text-slate-500' : 'bg-white text-slate-900 placeholder:text-slate-400'}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Paiement sécurisé WhatsAds"
    >
      <div
        className={`w-full max-w-xl rounded-3xl border shadow-2xl overflow-hidden flex flex-col max-h-[92vh] transition-colors ${
          isDark
            ? 'bg-slate-900 border-slate-800 text-slate-100'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        {/* Header */}
        <div
          className={`px-5 sm:px-6 py-4 border-b flex items-center justify-between shrink-0 ${
            isDark ? 'bg-slate-950/70 border-slate-800' : 'bg-slate-50/90 border-slate-200'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold truncate text-slate-900 dark:text-white">
                {campaignTitle ? 'Paiement & Lancement de Campagne' : 'Approvisionner mon Portefeuille'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Paiement sécurisé multi-modes (Mobile Money, Carte &amp; Virement)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la fenêtre de paiement"
            className="w-8 h-8 rounded-full bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-5 overflow-y-auto">
          {/* Campaign Summary Banner */}
          {campaignTitle && (
            <div
              className={`p-4 rounded-2xl border space-y-2.5 ${
                isDark
                  ? 'bg-emerald-950/35 border-emerald-800/70'
                  : 'bg-emerald-50/80 border-emerald-200'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-emerald-900 dark:text-emerald-300 truncate">
                  Campagne : {campaignTitle}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-bold shrink-0">
                  Réservation requise
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-emerald-200/70 dark:border-emerald-800/60 text-xs">
                <div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">Montant à régler</div>
                  <div className="font-extrabold font-mono text-slate-900 dark:text-white">
                    {formatMoney(initialAmountMinor, currency)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">Solde portefeuille actuel</div>
                  <div className="font-bold font-mono text-slate-600 dark:text-slate-300">
                    {formatMoney(walletAvailableMinor, currency)}
                  </div>
                </div>
              </div>
            </div>
          )}

          {successResult ? (
            <div className="text-center space-y-4 py-4">
              <div className="w-16 h-16 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 rounded-full flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                  {successResult.confirmed ? 'Paiement Validé !' : 'Demande de Paiement Enregistrée'}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed max-w-md mx-auto">
                  {successResult.adapterMessage}
                </p>
              </div>

              {successResult.paymentUrl && (
                <div className="p-3 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40">
                  <a
                    href={successResult.paymentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:underline"
                  >
                    <span>Finaliser le paiement sur le guichet sécurisé</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}

              <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-600 dark:text-slate-400">
                Référence transaction : {successResult.paymentId}
              </div>

              <button
                type="button"
                onClick={() => {
                  const wasConfirmed = successResult.confirmed;
                  setSuccessResult(null);
                  onClose();
                  if (wasConfirmed && onSuccess) onSuccess();
                }}
                className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm rounded-xl transition-all shadow-md cursor-pointer"
              >
                {successResult.confirmed && campaignTitle ? 'Lancer ma campagne maintenant' : 'Fermer'}
              </button>
            </div>
          ) : (
            <form onSubmit={(e) => handleSubmit(e, false)} noValidate className="space-y-5">
              {error && (
                <div className="p-3.5 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {/* Amount Input */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-between">
                  <span>Montant du paiement ({currency}) *</span>
                  <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                    Min. {formatSmartMoney(minAmountThreshold, currency)}
                  </span>
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min={minAmountThreshold}
                    step={minorFactor === 100 ? '50' : '100'}
                    value={amount}
                    onChange={(e) => {
                      setAmount(Number(e.target.value) || 0);
                      setFieldErrors((prev) => ({ ...prev, amount: '' }));
                    }}
                    className={`${inputBaseClass(fieldErrors.amount)} font-mono font-extrabold text-base pr-16`}
                    required
                  />
                  <div className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                    {currency}
                  </div>
                </div>
                {fieldErrors.amount && <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">{fieldErrors.amount}</p>}
              </div>

              {/* 3 Main Mode Tabs */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
                  Choisissez votre mode de paiement *
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    {
                      id: 'mobile_money' as const,
                      title: 'Mobile Money',
                      sub: 'Instantané',
                      icon: Smartphone,
                    },
                    {
                      id: 'card' as const,
                      title: 'Carte Bancaire',
                      sub: 'Visa / MC',
                      icon: CreditCard,
                    },
                    {
                      id: 'bank_transfer' as const,
                      title: 'Virement',
                      sub: 'Banque',
                      icon: Building2,
                    },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    const active = activeMode === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => switchMode(tab.id)}
                        className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex flex-col gap-1.5 ${
                          active
                            ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 ring-2 ring-emerald-500/30 shadow-xs'
                            : isDark
                            ? 'border-slate-800 bg-slate-950/60 hover:border-slate-700 text-slate-300'
                            : 'border-slate-200 bg-slate-50/70 hover:border-slate-300 text-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <Icon
                            className={`w-4 h-4 ${
                              active ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                            }`}
                          />
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                              active
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {tab.sub}
                          </span>
                        </div>
                        <div className="text-xs font-extrabold text-slate-900 dark:text-white leading-tight">
                          {tab.title}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* FORM 1: FEEXPAY MOBILE MONEY */}
              {activeMode === 'mobile_money' && (
                <div
                  className={`p-4 sm:p-5 rounded-2xl border space-y-3.5 ${
                    isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50/80 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
                    <div className="flex items-center gap-2">
                      <Smartphone className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                        Paiement sécurisé · Mobile Money
                      </span>
                    </div>
                    <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                      Tous champs requis *
                    </span>
                  </div>

                  {/* Operator */}
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Opérateur / Réseau Mobile Money *
                    </label>
                    <select
                      value={operator}
                      onChange={(e) => {
                        setOperator(e.target.value);
                        setFieldErrors((prev) => ({ ...prev, operator: '' }));
                      }}
                      className={inputBaseClass(fieldErrors.operator)}
                      required
                    >
                      {MOBILE_OPERATORS.map((op) => (
                        <option key={op.code} value={op.code}>
                          {op.label} ({op.prefix})
                        </option>
                      ))}
                    </select>
                    {fieldErrors.operator && (
                      <p className="text-[11px] text-rose-600 dark:text-rose-400">{fieldErrors.operator}</p>
                    )}
                  </div>

                  {/* Phone */}
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Numéro de téléphone Mobile Money *
                    </label>
                    <input
                      type="tel"
                      placeholder="Ex: +229 97 00 00 00"
                      value={phoneNumber}
                      onChange={(e) => {
                        setPhoneNumber(e.target.value);
                        setFieldErrors((prev) => ({ ...prev, phoneNumber: '' }));
                      }}
                      className={`${inputBaseClass(fieldErrors.phoneNumber)} font-mono`}
                      required
                    />
                    {fieldErrors.phoneNumber && (
                      <p className="text-[11px] text-rose-600 dark:text-rose-400">{fieldErrors.phoneNumber}</p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Full Name */}
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Nom complet du titulaire *
                      </label>
                      <input
                        type="text"
                        placeholder="Prénom et Nom"
                        value={mmFullName}
                        onChange={(e) => {
                          setMmFullName(e.target.value);
                          setFieldErrors((prev) => ({ ...prev, mmFullName: '' }));
                        }}
                        className={inputBaseClass(fieldErrors.mmFullName)}
                        required
                      />
                      {fieldErrors.mmFullName && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400">{fieldErrors.mmFullName}</p>
                      )}
                    </div>

                    {/* Email */}
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Email (reçu de paiement) *
                      </label>
                      <input
                        type="email"
                        placeholder="exemple@domaine.com"
                        value={payerEmail}
                        onChange={(e) => {
                          setPayerEmail(e.target.value);
                          setFieldErrors((prev) => ({ ...prev, payerEmail: '' }));
                        }}
                        className={inputBaseClass(fieldErrors.payerEmail)}
                        required
                      />
                      {fieldErrors.payerEmail && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400">{fieldErrors.payerEmail}</p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* FORM 2: FEEXPAY BANK CARD */}
              {activeMode === 'card' && (
                <div
                  className={`p-4 sm:p-5 rounded-2xl border space-y-3.5 ${
                    isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50/80 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
                    <div className="flex items-center gap-2">
                      <CreditCard className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                        Paiement sécurisé · Carte Visa / Mastercard
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                      <Lock className="w-3 h-3" /> 3D-Secure
                    </span>
                  </div>

                  {/* Card Holder */}
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Nom du titulaire de la carte *
                    </label>
                    <input
                      type="text"
                      placeholder="TEL QU'INSCRIT SUR LA CARTE"
                      value={cardHolder}
                      onChange={(e) => {
                        setCardHolder(e.target.value.toUpperCase());
                        setFieldErrors((prev) => ({ ...prev, cardHolder: '' }));
                      }}
                      className={`${inputBaseClass(fieldErrors.cardHolder)} uppercase`}
                      required
                    />
                    {fieldErrors.cardHolder && (
                      <p className="text-[11px] text-rose-600 dark:text-rose-400">{fieldErrors.cardHolder}</p>
                    )}
                  </div>

                  {/* Card Number */}
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                      <span>Numéro de carte bancaire *</span>
                      {detectedCardBrand && (
                        <span className="px-2 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-extrabold">
                          {detectedCardBrand}
                        </span>
                      )}
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="cc-number"
                      placeholder="4000 1234 5678 9010"
                      value={cardNumber}
                      onChange={(e) => {
                        setCardNumber(formatCardNumberInput(e.target.value));
                        setFieldErrors((prev) => ({ ...prev, cardNumber: '' }));
                      }}
                      className={`${inputBaseClass(fieldErrors.cardNumber)} font-mono tracking-wider`}
                      required
                    />
                    {fieldErrors.cardNumber && (
                      <p className="text-[11px] text-rose-600 dark:text-rose-400">{fieldErrors.cardNumber}</p>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    {/* Expiry */}
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Expiration (MM/AA) *
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="cc-exp"
                        placeholder="MM/AA"
                        maxLength={5}
                        value={cardExpiry}
                        onChange={(e) => {
                          setCardExpiry(formatExpiryInput(e.target.value));
                          setFieldErrors((prev) => ({ ...prev, cardExpiry: '' }));
                        }}
                        className={`${inputBaseClass(fieldErrors.cardExpiry)} font-mono`}
                        required
                      />
                      {fieldErrors.cardExpiry && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400">{fieldErrors.cardExpiry}</p>
                      )}
                    </div>

                    {/* CVV */}
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Code CVV / CVC *
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        autoComplete="cc-csc"
                        placeholder="123"
                        maxLength={4}
                        value={cardCvv}
                        onChange={(e) => {
                          setCardCvv(e.target.value.replace(/\D/g, '').slice(0, 4));
                          setFieldErrors((prev) => ({ ...prev, cardCvv: '' }));
                        }}
                        className={`${inputBaseClass(fieldErrors.cardCvv)} font-mono`}
                        required
                      />
                      {fieldErrors.cardCvv && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400">{fieldErrors.cardCvv}</p>
                      )}
                    </div>
                  </div>

                  {/* Email */}
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Email du payeur (authentification & reçu) *
                    </label>
                    <input
                      type="email"
                      placeholder="exemple@domaine.com"
                      value={payerEmail}
                      onChange={(e) => {
                        setPayerEmail(e.target.value);
                        setFieldErrors((prev) => ({ ...prev, payerEmail: '' }));
                      }}
                      className={inputBaseClass(fieldErrors.payerEmail)}
                      required
                    />
                    {fieldErrors.payerEmail && (
                      <p className="text-[11px] text-rose-600 dark:text-rose-400">{fieldErrors.payerEmail}</p>
                    )}
                  </div>
                </div>
              )}

              {/* FORM 3: BANK TRANSFER */}
              {activeMode === 'bank_transfer' && (
                <div
                  className={`p-4 sm:p-5 rounded-2xl border space-y-4 ${
                    isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50/80 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
                    <div className="flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                      <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                        Formulaire Bancaire · Virement UEMOA / SEPA
                      </span>
                    </div>
                  </div>

                  {/* Destination Bank Info */}
                  <div
                    className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                      isDark
                        ? 'bg-sky-950/35 border-sky-800/70 text-sky-200'
                        : 'bg-sky-50 border-sky-200 text-sky-950'
                    }`}
                  >
                    <div className="font-bold flex items-center justify-between">
                      <span>Coordonnées Bancaires Bénéficiaire</span>
                      <button
                        type="button"
                        onClick={handleCopyIban}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/80 dark:bg-slate-900 text-[10px] font-bold text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 cursor-pointer"
                      >
                        {copiedIban ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedIban ? 'RIB Copié' : 'Copier RIB'}</span>
                      </button>
                    </div>
                    <div className="font-mono text-[11px] space-y-0.5 opacity-90">
                      <div>Titulaire : <strong>{siteConfig.bankTransferAccountHolder}</strong></div>
                      <div>Banque : <strong>{siteConfig.bankTransferBankName}</strong></div>
                      <div>IBAN / RIB : <strong>{siteConfig.bankTransferIban}</strong> · SWIFT : <strong>{siteConfig.bankTransferSwift}</strong></div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Votre banque émettrice *
                      </label>
                      <input
                        type="text"
                        placeholder="Ex: Ecobank, BOA, SG, BNP..."
                        value={bankName}
                        onChange={(e) => {
                          setBankName(e.target.value);
                          setFieldErrors((prev) => ({ ...prev, bankName: '' }));
                        }}
                        className={inputBaseClass(fieldErrors.bankName)}
                        required
                      />
                      {fieldErrors.bankName && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400">{fieldErrors.bankName}</p>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Titulaire du compte émetteur *
                      </label>
                      <input
                        type="text"
                        placeholder="Nom de l'entreprise ou particulier"
                        value={bankAccountHolder}
                        onChange={(e) => {
                          setBankAccountHolder(e.target.value);
                          setFieldErrors((prev) => ({ ...prev, bankAccountHolder: '' }));
                        }}
                        className={inputBaseClass(fieldErrors.bankAccountHolder)}
                        required
                      />
                      {fieldErrors.bankAccountHolder && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400">{fieldErrors.bankAccountHolder}</p>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Référence / N° d'ordre virement *
                      </label>
                      <input
                        type="text"
                        placeholder="Ex: VIR-2026-88412"
                        value={transferReference}
                        onChange={(e) => {
                          setTransferReference(e.target.value);
                          setFieldErrors((prev) => ({ ...prev, transferReference: '' }));
                        }}
                        className={`${inputBaseClass(fieldErrors.transferReference)} font-mono`}
                        required
                      />
                      {fieldErrors.transferReference && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400">{fieldErrors.transferReference}</p>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Date d'exécution *
                      </label>
                      <input
                        type="date"
                        value={transferDate}
                        onChange={(e) => {
                          setTransferDate(e.target.value);
                          setFieldErrors((prev) => ({ ...prev, transferDate: '' }));
                        }}
                        className={inputBaseClass(fieldErrors.transferDate)}
                        required
                      />
                      {fieldErrors.transferDate && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400">{fieldErrors.transferDate}</p>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Email de notification comptable *
                    </label>
                    <input
                      type="email"
                      placeholder="comptabilite@entreprise.com"
                      value={payerEmail}
                      onChange={(e) => {
                        setPayerEmail(e.target.value);
                        setFieldErrors((prev) => ({ ...prev, payerEmail: '' }));
                      }}
                      className={inputBaseClass(fieldErrors.payerEmail)}
                      required
                    />
                    {fieldErrors.payerEmail && (
                      <p className="text-[11px] text-rose-600 dark:text-rose-400">{fieldErrors.payerEmail}</p>
                    )}
                  </div>
                </div>
              )}

              {/* Submit Buttons */}
              <div className="space-y-2.5 pt-1">
                <button
                  type="submit"
                  disabled={submitting || sandboxSubmitting}
                  className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-extrabold text-sm rounded-xl transition-all shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {submitting ? (
                    <span className="flex items-center gap-2">
                      <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      {activeMode === 'bank_transfer' ? 'Enregistrement virement...' : 'Initialisation du paiement sécurisé...'}
                    </span>
                  ) : (
                    <>
                      <span>
                        {activeMode === 'bank_transfer'
                          ? `Déclarer le virement de ${formatMoney(amount, currency)}`
                          : `Régler ${formatMoney(amount, currency)} en ligne`}
                      </span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>

                {activeMode !== 'bank_transfer' && sandboxAutoConfirmAllowed && (
                  <button
                    type="button"
                    disabled={submitting || sandboxSubmitting}
                    onClick={() => handleSubmit(undefined, true)}
                    className={`w-full py-2.5 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer border ${
                      isDark
                        ? 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                        : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'
                    }`}
                  >
                    <Zap className="w-3.5 h-3.5 text-amber-500" />
                    <span>
                      {sandboxSubmitting
                        ? 'Validation Sandbox en cours...'
                        : 'Simuler Validation Immédiate (Mode Test / Sandbox)'}
                    </span>
                  </button>
                )}
              </div>

              {/* Footer Info */}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Données chiffrées · Paiement sécurisé multi-modes</span>
                </div>
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  Protection TLS &amp; Séquestre
                </span>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
