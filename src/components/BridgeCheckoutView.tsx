import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  Globe2,
  Layers,
  Lock,
  ShieldCheck,
  Sparkles,
  Target,
  Wallet,
} from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api.ts';
import { toFrenchErrorMessage } from '../lib/errorMessages.ts';
import { formatSmartMoney } from '../lib/formatters.ts';
import type { AppLanguage } from '../lib/i18n.ts';
import { BrandLogo } from './BrandLogo.tsx';
import { AuthPortal, type AuthSessionUser } from './AuthPortal.tsx';
import { FinancialSecurityModal, type FinancialAuthPayload } from './FinancialSecurityModal.tsx';
import { GlobalPaymentModal } from './GlobalPaymentModal.tsx';

interface BridgeCheckoutIntentData {
  intent: {
    id: string;
    draftId: string;
    campaignId: string | null;
    geniisOrganizationId: string | null;
    title: string;
    objective: string;
    channelType: string;
    billingModel: string;
    countryCode: string;
    currency: string;
    estimatedCostMinor: number;
    unitPriceMinor: number;
    status: string;
    expiresAt: string;
    submittedAt: string | null;
    createdAt: string;
    postMessageOrigin: string;
    payload: {
      targetCountries?: string[];
      city?: string | null;
      ageBracket?: string | null;
      gender?: string | null;
      interest?: string | null;
      targetingSummary?: string;
      durationDays?: number;
      creative?: {
        headline?: string;
        bodyText?: string;
        ctaText?: string;
        destinationUrl?: string;
        mediaType?: string;
        mediaUrl?: string;
      };
    };
  };
  wallet: {
    availableMinor: number;
    reservedMinor: number;
    currency: string;
    sufficient: boolean;
    shortfallMinor: number;
  };
  advertiser: {
    id: string;
    email: string;
    displayName: string;
    role: string;
    hasFinancePin: boolean;
    mfaEnabled: boolean;
    emailVerified: boolean;
    hasPasskey: boolean;
  };
  worthPrediction?: {
    budgetTotalMinor: number;
    unitPriceMinor: number;
    currency: string;
    estimatedWorthViewsMin: number;
    estimatedWorthViewsMax: number;
    estimatedClicksMin: number;
    estimatedClicksMax: number;
    estimatedLeadsMin: number;
    estimatedLeadsMax: number;
    estimatedDeliveryHoursMin: number;
    estimatedDeliveryHoursMax: number;
    activePublishersInZone: number;
    historicalValidationRatePct: number;
    confidenceLevel: 'high' | 'medium' | 'baseline';
    escrowProtectionPct: number;
    summaryText: string;
  };
}

interface BridgeCheckoutViewProps {
  intentId: string;
  language: AppLanguage;
  onLanguageChange: (lang: AppLanguage, autoMode?: boolean) => void;
  onAuthenticated: (user: AuthSessionUser) => void;
  onOpenDashboard: () => void;
}

const CHANNEL_LABELS: Record<string, string> = {
  whatsapp_status: 'Statut WhatsApp',
  whatsapp_channel: 'Chaîne WhatsApp',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  instagram: 'Instagram',
  facebook: 'Facebook',
  telegram: 'Telegram',
};

export function BridgeCheckoutView({
  intentId,
  language,
  onLanguageChange,
  onAuthenticated,
  onOpenDashboard,
}: BridgeCheckoutViewProps) {
  const [loading, setLoading] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<BridgeCheckoutIntentData | null>(null);
  const [customBudgetMinor, setCustomBudgetMinor] = useState<number>(0);

  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [securityModalOpen, setSecurityModalOpen] = useState(false);
  const [submittedResult, setSubmittedResult] = useState<{
    campaignId: string;
    draftId: string;
    status: string;
    escrowCertificateCode: string;
    budgetTotalMinor: number;
    currency: string;
    postMessageOrigin: string;
  } | null>(null);

  const loadIntent = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<BridgeCheckoutIntentData>(
        `/api/v1/bridge/checkout/intents/${encodeURIComponent(intentId)}`
      );
      setData(res);
      setCustomBudgetMinor((prev) => (prev > 0 ? prev : res.intent.estimatedCostMinor));
      setNeedsAuth(false);
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 401) {
        setNeedsAuth(true);
      } else {
        setError(toFrenchErrorMessage(err));
      }
    } finally {
      setLoading(false);
    }
  }, [intentId]);

  useEffect(() => {
    void loadIntent();
  }, [loadIntent]);

  const effectiveBudgetMinor = Math.max(
    data?.intent.estimatedCostMinor || 0,
    customBudgetMinor || data?.intent.estimatedCostMinor || 0
  );
  const availableMinor = data?.wallet.availableMinor || 0;
  const currency = data?.wallet.currency || data?.intent.currency || 'XOF';
  const shortfallMinor = Math.max(0, effectiveBudgetMinor - availableMinor);
  const isSufficient = shortfallMinor === 0;

  const emitGeniisPostMessage = (payload: {
    campaignId: string;
    draftId: string;
    status: string;
    targetOrigin: string;
  }) => {
    let origin = '';
    try {
      const candidate = (payload.targetOrigin || '').trim();
      if (candidate) {
        const parsed = new URL(candidate);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          origin = parsed.origin;
        }
      }
    } catch {
      origin = '';
    }
    if (!origin) return;
    const msg = {
      type: 'WHATSADS_CAMPAIGN_SUBMITTED',
      campaignId: payload.campaignId,
      draftId: payload.draftId,
      status: payload.status,
    };
    try {
      if (window.opener && !window.opener.closed) {
        window.opener.postMessage(msg, origin);
      }
    } catch (err) {
      console.warn('[BridgeCheckout] opener postMessage failed:', err);
    }
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(msg, origin);
      }
    } catch (err) {
      console.warn('[BridgeCheckout] parent postMessage failed:', err);
    }
  };

  const handleConfirmSecuritySubmit = async (authPayload: FinancialAuthPayload) => {
    const res = await apiRequest<{
      ok: boolean;
      campaignId: string;
      draftId: string;
      intentId: string;
      status: string;
      escrowCertificateCode: string;
      budgetTotalMinor: number;
      currency: string;
      postMessageOrigin: string;
    }>(`/api/v1/bridge/checkout/intents/${encodeURIComponent(intentId)}/submit`, {
      method: 'POST',
      body: {
        budgetTotalMinor: effectiveBudgetMinor,
        pin: authPayload.payoutPin,
        emailOtp: authPayload.emailOtpCode,
        mfaCode: authPayload.totpCode,
        financePasskeyToken: authPayload.financePasskeyToken,
      },
    });

    setSecurityModalOpen(false);
    setSubmittedResult(res);
    emitGeniisPostMessage({
      campaignId: res.campaignId,
      draftId: res.draftId,
      status: res.status,
      targetOrigin: res.postMessageOrigin,
    });
    void loadIntent();
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6">
        <BrandLogo size="md" animated subtitle="Checkout Wallet WhatsAds" />
        <p className="mt-4 text-sm font-medium text-slate-600">
          Chargement du récapitulatif de campagne Geniis...
        </p>
      </div>
    );
  }

  if (needsAuth) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <div className="bg-slate-900 text-white px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium">
            Connectez votre compte Annonceur WhatsAds pour valider et financer votre campagne Geniis.
          </span>
          <span className="text-emerald-300 font-semibold">Séquestre sécurisé WhatsAds</span>
        </div>
        <div className="flex-1">
          <AuthPortal
            language={language}
            onLanguageChange={onLanguageChange}
            initialMode="login"
            initialRole="advertiser"
            onAuthenticated={(signedUser) => {
              onAuthenticated(signedUser);
              setNeedsAuth(false);
              void loadIntent();
            }}
            onBackPublic={onOpenDashboard}
          />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <BrandLogo size="sm" subtitle="Checkout Geniis × WhatsAds" />
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-sm flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Intention de campagne inaccessible</p>
              <p className="text-xs mt-1">{error}</p>
            </div>
          </div>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => {
                setAuthToken(null);
                setNeedsAuth(true);
              }}
              className="flex-1 h-10 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700"
            >
              Changer de compte
            </button>
            <button
              type="button"
              onClick={onOpenDashboard}
              className="flex-1 h-10 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
            >
              Ouvrir WhatsAds
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { intent, advertiser } = data;
  const creative = intent.payload?.creative;
  const isAlreadySubmitted =
    submittedResult !== null || intent.status === 'submitted_for_approval' || Boolean(intent.campaignId);
  const displayCampaignId = submittedResult?.campaignId || intent.campaignId;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 py-6 px-4 sm:px-6">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Top Bar */}
        <header className="bg-slate-900 text-white rounded-2xl px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <BrandLogo size="sm" />
            <div className="border-l border-slate-700 pl-3">
              <p className="text-[11px] uppercase tracking-wider font-bold text-emerald-300">
                Geniis Native Checkout
              </p>
              <h1 className="text-base sm:text-lg font-extrabold leading-tight">
                Validation & Séquestre Campagne
              </h1>
            </div>
          </div>
          <div className="text-right text-xs">
            <p className="text-slate-300">{advertiser.displayName}</p>
            <p className="text-slate-400">{advertiser.email}</p>
          </div>
        </header>

        {/* Success Confirmation Banner */}
        {isAlreadySubmitted && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="text-lg font-extrabold text-emerald-950">
                  Campagne soumise pour modération et budget séquestré
                </h2>
                <p className="text-sm text-emerald-900">
                  Votre campagne <strong>{intent.title}</strong> ({displayCampaignId}) est en attente de validation par l’équipe WhatsAds (<code>submitted_for_approval</code>). Dès approbation, les éditeurs éligibles pourront la diffuser et vos statistiques remonteront en temps réel dans Geniis.
                </p>
                {submittedResult?.escrowCertificateCode && (
                  <p className="text-xs font-mono font-bold text-emerald-800 pt-1">
                    Certificat Séquestre : {submittedResult.escrowCertificateCode}
                  </p>
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-3 pt-1">
              {window.opener && !window.opener.closed && (
                <button
                  type="button"
                  onClick={() => window.close()}
                  className="px-4 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-2"
                >
                  <ArrowLeft className="w-4 h-4" /> Retourner dans Geniis
                </button>
              )}
              <button
                type="button"
                onClick={onOpenDashboard}
                className="px-4 h-10 rounded-xl border border-emerald-300 bg-white hover:bg-emerald-100/60 text-emerald-900 text-xs font-bold"
              >
                Voir dans mon tableau de bord WhatsAds
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Pre-filled Campaign & Creative Preview */}
          <div className="lg:col-span-7 space-y-5">
            <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
              <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                    Campagne préparée par Geniis
                  </span>
                  <h2 className="text-xl font-extrabold text-slate-900 mt-0.5">{intent.title}</h2>
                </div>
                <span className="text-xs font-mono font-bold bg-slate-100 text-slate-800 px-2.5 py-1 rounded-lg shrink-0">
                  {intent.billingModel}
                </span>
              </div>

              {/* Creative Media & Copy */}
              {creative && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden">
                  {creative.mediaUrl && (
                    <div className="bg-slate-900 flex items-center justify-center max-h-80 overflow-hidden">
                      {creative.mediaType === 'video' ? (
                        <video
                          src={creative.mediaUrl}
                          controls
                          playsInline
                          className="max-h-80 w-full object-contain"
                        />
                      ) : (
                        <img
                          src={creative.mediaUrl}
                          alt={creative.headline || intent.title}
                          className="max-h-80 w-full object-contain"
                        />
                      )}
                    </div>
                  )}
                  <div className="p-4 space-y-2 bg-white">
                    {creative.headline && (
                      <h3 className="text-sm font-extrabold text-slate-900">{creative.headline}</h3>
                    )}
                    {creative.bodyText && (
                      <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                        {creative.bodyText}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
                      <span className="font-semibold text-emerald-700">
                        CTA : {creative.ctaText || 'Découvrir'}
                      </span>
                      {creative.destinationUrl && (
                        <span className="text-slate-500 truncate max-w-xs font-mono text-[11px]">
                          {creative.destinationUrl}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Targeting & Delivery Matrix */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-[11px] text-slate-500 flex items-center gap-1">
                    <Layers className="w-3.5 h-3.5 text-slate-400" /> Canal
                  </p>
                  <p className="font-bold text-slate-900 mt-1">
                    {CHANNEL_LABELS[intent.channelType] || intent.channelType}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-[11px] text-slate-500 flex items-center gap-1">
                    <Globe2 className="w-3.5 h-3.5 text-slate-400" /> Zone
                  </p>
                  <p className="font-bold text-slate-900 mt-1">
                    {(intent.payload?.targetCountries || [intent.countryCode]).join(', ')}
                    {intent.payload?.city ? ` · ${intent.payload.city}` : ''}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 col-span-2 sm:col-span-1">
                  <p className="text-[11px] text-slate-500 flex items-center gap-1">
                    <Target className="w-3.5 h-3.5 text-slate-400" /> Objectif
                  </p>
                  <p className="font-bold text-slate-900 mt-1 uppercase">{intent.objective}</p>
                </div>
              </div>

              {intent.payload?.targetingSummary && (
                <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
                  <strong>Audience ciblée :</strong> {intent.payload.targetingSummary}
                </div>
              )}
            </section>
          </div>

          {/* Right: Wallet Balance, Recharge & Financial Security Checkout */}
          <div className="lg:col-span-5 space-y-5">
            <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div className="flex items-center gap-2">
                  <Wallet className="w-5 h-5 text-emerald-600" />
                  <h2 className="text-base font-extrabold text-slate-900">Portefeuille & Séquestre</h2>
                </div>
                <span className="text-xs font-mono font-bold text-slate-500">{currency}</span>
              </div>

              <div className="space-y-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">Tarif unitaire résolu ({intent.billingModel})</span>
                  <span className="font-mono tabular-nums font-bold text-slate-900">
                    {formatSmartMoney(intent.unitPriceMinor, currency)}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-slate-600">Budget campagne estimé</span>
                  <span className="font-mono tabular-nums font-extrabold text-lg text-slate-900">
                    {formatSmartMoney(effectiveBudgetMinor, currency)}
                  </span>
                </div>

                {!isAlreadySubmitted && (
                  <div className="pt-1">
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">
                      Ajuster le budget total séquestré (min. {formatSmartMoney(intent.estimatedCostMinor, currency)})
                    </label>
                    <input
                      type="number"
                      min={intent.estimatedCostMinor}
                      step={100}
                      value={effectiveBudgetMinor}
                      onChange={(e) => setCustomBudgetMinor(Number(e.target.value) || intent.estimatedCostMinor)}
                      className="w-full h-10 rounded-xl border border-slate-300 px-3 font-mono tabular-nums text-sm font-bold"
                    />
                  </div>
                )}

                {/* Simulateur & Prédiction WORTH avant séquestre */}
                {data.worthPrediction && (() => {
                  const baseBudget = Math.max(1, data.worthPrediction.budgetTotalMinor || data.intent.estimatedCostMinor || 1);
                  const scale = Math.max(0.25, effectiveBudgetMinor / baseBudget);
                  const viewsMin = Math.max(10, Math.round(data.worthPrediction.estimatedWorthViewsMin * scale));
                  const viewsMax = Math.max(viewsMin + 5, Math.round(data.worthPrediction.estimatedWorthViewsMax * scale));
                  const clicksMin = Math.max(1, Math.round(data.worthPrediction.estimatedClicksMin * scale));
                  const clicksMax = Math.max(clicksMin + 1, Math.round(data.worthPrediction.estimatedClicksMax * scale));
                  const leadsMin = Math.max(0, Math.round(data.worthPrediction.estimatedLeadsMin * scale));
                  const leadsMax = Math.max(leadsMin + 1, Math.round(data.worthPrediction.estimatedLeadsMax * scale));

                  return (
                    <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-extrabold text-emerald-950 flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                          Prédiction WORTH avant lancement
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-white border border-emerald-200 font-mono text-[10px] font-bold text-emerald-800">
                          {data.worthPrediction.historicalValidationRatePct}% certifié
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div className="bg-white rounded-lg p-2 border border-emerald-100">
                          <div className="text-[10px] text-slate-500">Vues WORTH est.</div>
                          <div className="font-mono font-extrabold text-emerald-800 tabular-nums">
                            {viewsMin.toLocaleString('fr-FR')}–{viewsMax.toLocaleString('fr-FR')}
                          </div>
                        </div>
                        <div className="bg-white rounded-lg p-2 border border-emerald-100">
                          <div className="text-[10px] text-slate-500">Clics attendus</div>
                          <div className="font-mono font-extrabold text-slate-900 tabular-nums">
                            {clicksMin.toLocaleString('fr-FR')}–{clicksMax.toLocaleString('fr-FR')}
                          </div>
                        </div>
                        <div className="bg-white rounded-lg p-2 border border-emerald-100">
                          <div className="text-[10px] text-slate-500">Délai estimé</div>
                          <div className="font-mono font-extrabold text-slate-900 tabular-nums">
                            {data.worthPrediction.estimatedDeliveryHoursMin}h–{data.worthPrediction.estimatedDeliveryHoursMax}h
                          </div>
                        </div>
                      </div>
                      <div className="text-[11px] text-emerald-900 flex items-center justify-between gap-2">
                        <span>
                          Leads estimés : <strong className="font-mono">{leadsMin}–{leadsMax}</strong> · Éditeurs actifs :{' '}
                          <strong className="font-mono">{data.worthPrediction.activePublishersInZone}</strong>
                        </span>
                        <span className="font-bold text-emerald-700 shrink-0">#ESC 100%</span>
                      </div>
                    </div>
                  );
                })()}

                <div className="border-t border-slate-100 pt-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600">Solde Wallet disponible</span>
                    <span
                      className={`font-mono tabular-nums font-extrabold ${
                        isSufficient ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {formatSmartMoney(availableMinor, currency)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>Déjà réservé en séquestre</span>
                    <span className="font-mono tabular-nums">
                      {formatSmartMoney(data.wallet.reservedMinor, currency)}
                    </span>
                  </div>
                </div>
              </div>

              {!isAlreadySubmitted && !isSufficient && (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-3">
                  <div className="flex items-start gap-2.5 text-xs text-amber-950">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">Solde insuffisant pour bloquer le séquestre</p>
                      <p className="mt-0.5">
                        Il manque <strong className="font-mono tabular-nums">{formatSmartMoney(shortfallMinor, currency)}</strong> sur votre portefeuille WhatsAds.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPaymentModalOpen(true)}
                    className="w-full h-10 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <CreditCard className="w-4 h-4" />
                    Recharger mon Wallet (+{formatSmartMoney(shortfallMinor, currency)})
                  </button>
                </div>
              )}

              {error && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                  {error}
                </div>
              )}

              {!isAlreadySubmitted && (
                <>
                  <button
                    type="button"
                    disabled={!isSufficient || intent.status === 'expired'}
                    onClick={() => {
                      setError(null);
                      setSecurityModalOpen(true);
                    }}
                    className="w-full h-12 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <ShieldCheck className="w-5 h-5" />
                    Confirmer & Séquestrer ({formatSmartMoney(effectiveBudgetMinor, currency)})
                  </button>

                  {isSufficient && (
                    <button
                      type="button"
                      onClick={() => setPaymentModalOpen(true)}
                      className="w-full h-9 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-semibold"
                    >
                      Approvisionner davantage mon Wallet
                    </button>
                  )}
                </>
              )}

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-start gap-2">
                <Lock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                <span>
                  Double authentification financière requise (Code PIN financier, Email OTP, TOTP ou Passkey WebAuthn). Les fonds non dépensés restent protégés sous séquestre.
                </span>
              </div>
            </section>

            <div className="text-center">
              <button
                type="button"
                onClick={onOpenDashboard}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 inline-flex items-center gap-1"
              >
                <Sparkles className="w-3.5 h-3.5" /> Ouvrir mon espace WhatsAds
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Wallet Recharge Modal */}
      <GlobalPaymentModal
        isOpen={paymentModalOpen}
        onClose={() => setPaymentModalOpen(false)}
        initialAmountMinor={shortfallMinor > 0 ? shortfallMinor : effectiveBudgetMinor}
        currency={currency}
        countryCode={intent.countryCode}
        campaignTitle={intent.title}
        walletAvailableMinor={availableMinor}
        onSuccess={() => {
          setPaymentModalOpen(false);
          void loadIntent();
        }}
      />

      {/* Financial Security Confirmation Modal (PIN / Email OTP / MFA / Passkey) */}
      <FinancialSecurityModal
        isOpen={securityModalOpen}
        amountLabel={formatSmartMoney(effectiveBudgetMinor, currency)}
        providerLabel="Séquestre Campagne WhatsAds (Geniis Bridge)"
        destinationLabel={`${intent.title} · ${CHANNEL_LABELS[intent.channelType] || intent.channelType}`}
        reasonMessage="Validation forte requise pour réserver le budget de cette campagne Geniis sous séquestre."
        onClose={() => setSecurityModalOpen(false)}
        onConfirmWithAuth={handleConfirmSecuritySubmit}
      />
    </div>
  );
}
