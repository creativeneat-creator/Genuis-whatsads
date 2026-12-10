import { CreditCard, RefreshCw, ShieldCheck, Sparkles, Wallet, X } from 'lucide-react';
import { convertMoney, formatSmartMoney, getMinorFactorForCurrency } from '../../lib/formatters.ts';

export interface StudioPurchaseWalletPayload {
  wallet: {
    creditsBalance: number;
    planCode: string;
    monthlyQuota: number;
    monthlyUsed: number;
    monthlyRemaining: number;
    autoRenew?: boolean;
    subscriptionRenewsAt?: string | null;
    freeTrialEligible?: boolean;
  };
  advertiserCashWallet: {
    currency: string;
    availableMinor: number;
    formattedAvailable: string;
  };
  policies: {
    freeTrialUnlocks?: number;
    requireVerifiedAccountForFreeTrial?: boolean;
    freeVideoComposeForSubscribers?: boolean;
    campaignCashbackThresholdXofMinor: number;
    campaignCashbackCredits: number;
  };
  pricing: {
    currency: string;
    currencySymbol: string;
    packs: Array<{
      id: string;
      label: string;
      credits: number;
      priceMinor: number;
      formattedPrice: string;
      formattedUnitPrice: string;
      badge?: string;
    }>;
    plans: Array<{
      id: string;
      label: string;
      monthlyCredits: number;
      monthlyPriceMinor: number;
      formattedMonthlyPrice: string;
      includesUnlimitedAudio: boolean;
      includesUnlimitedVideoCompose: boolean;
      badge?: string;
    }>;
  };
}

interface StudioPurchaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  walletStatus: StudioPurchaseWalletPayload | null;
  preferredCurrency: string;
  buyingCode: string | null;
  onPurchase: (purchaseType: 'pack' | 'plan', code: string) => void | Promise<void>;
  onOpenInlineDeposit: (
    suggestedAmountMinor: number,
    pendingItem?: { purchaseType: 'pack' | 'plan'; code: string }
  ) => void;
  onToggleAutoRenew?: (next: boolean) => void | Promise<void>;
  togglingAutoRenew?: boolean;
  onNavigateToWallet?: () => void;
}

export function computeGatewayMinimumMinor(currency: string): number {
  const cur = String(currency || 'XOF').toUpperCase();
  if (cur === 'XOF' || cur === 'XAF') return 500;
  const factor = getMinorFactorForCurrency(cur);
  const converted = Math.round(convertMoney(500, 'XOF', cur) * factor);
  return factor === 100 ? Math.max(100, converted) : Math.max(500, converted);
}

export function StudioPurchaseModal({
  isOpen,
  onClose,
  walletStatus,
  preferredCurrency,
  buyingCode,
  onPurchase,
  onOpenInlineDeposit,
  onToggleAutoRenew,
  togglingAutoRenew,
  onNavigateToWallet,
}: StudioPurchaseModalProps) {
  if (!isOpen || !walletStatus) return null;

  const displayCurrency = walletStatus.pricing.currency || preferredCurrency || 'XOF';
  const availableMinor = Number(walletStatus.advertiserCashWallet?.availableMinor || 0);
  const gatewayMinMinor = computeGatewayMinimumMinor(displayCurrency);
  const formattedGatewayMin = formatSmartMoney(gatewayMinMinor, displayCurrency);
  const firstPack = walletStatus.pricing.packs[0];
  const unitCreditMinor =
    firstPack && firstPack.credits > 0
      ? Math.round(firstPack.priceMinor / Math.max(1, firstPack.credits))
      : 0;
  const remainingAfterUnitMinor = Math.max(0, gatewayMinMinor - unitCreditMinor);
  const cashbackXof = Number(walletStatus.policies?.campaignCashbackThresholdXofMinor ?? 25000);
  const cashbackDisplayMinor = Math.max(
    1,
    Math.round(convertMoney(cashbackXof, 'XOF', displayCurrency) * getMinorFactorForCurrency(displayCurrency))
  );
  const formattedCashbackThreshold = formatSmartMoney(cashbackDisplayMinor, displayCurrency);
  const cashbackCredits = Number(walletStatus.policies?.campaignCashbackCredits ?? 0);
  const freeTrialUnlocks = Number(walletStatus.policies?.freeTrialUnlocks ?? 1);
  const requireVerified = walletStatus.policies?.requireVerifiedAccountForFreeTrial ?? true;
  const freeVideoComposeEnabled = walletStatus.policies?.freeVideoComposeForSubscribers !== false;
  const hasPaidPlan = Boolean(walletStatus.wallet.planCode && walletStatus.wallet.planCode !== 'free');
  const autoRenewEnabled = Boolean(walletStatus.wallet.autoRenew);

  const suggestDepositFor = (requiredPriceMinor: number): number => {
    const deficit = Math.max(0, requiredPriceMinor - availableMinor);
    return Math.max(gatewayMinMinor, deficit);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Crédits et abonnements Studio Créa"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-5 space-y-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-600" />
              Crédits &amp; Abonnements Studio Créa
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Débit direct sur votre Portefeuille WhatsAds ({walletStatus.advertiserCashWallet.formattedAvailable}{' '}
              disponibles)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Clear wallet vs gateway minimum banner */}
        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5 text-slate-700 dark:text-slate-200 max-w-md">
            <div className="font-bold flex items-center gap-1.5">
              <Wallet className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>
                {firstPack
                  ? `1 crédit = ${firstPack.formattedUnitPrice} (portefeuille) · Dépôt passerelle min. ${formattedGatewayMin}`
                  : `Dépôt passerelle min. ${formattedGatewayMin} (portefeuille)`}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {firstPack ? (
                <>
                  Déposez dès {formattedGatewayMin} via Mobile Money ou Carte : {firstPack.formattedUnitPrice} sont
                  débités pour 1 crédit, et{' '}
                  <strong className="text-slate-700 dark:text-slate-200">
                    {formatSmartMoney(remainingAfterUnitMinor, displayCurrency)} restent disponibles
                  </strong>{' '}
                  dans votre portefeuille WhatsAds.
                </>
              ) : (
                <>
                  Déposez dès {formattedGatewayMin} via Mobile Money ou Carte pour activer votre abonnement Studio Créa.
                </>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenInlineDeposit(gatewayMinMinor)}
              className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <CreditCard className="w-3.5 h-3.5" />
              Recharger ici (min. {formattedGatewayMin})
            </button>
            {onNavigateToWallet && availableMinor <= 0 && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigateToWallet();
                }}
                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Voir portefeuille
              </button>
            )}
          </div>
        </div>

        {/* Credit Packs */}
        <div className="space-y-2.5">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Packs de crédits (sans expiration · prélevés sur votre portefeuille)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {walletStatus.pricing.packs.map((pack) => {
              const canAfford = availableMinor >= pack.priceMinor;
              const depositSuggestion = suggestDepositFor(pack.priceMinor);
              return (
                <div
                  key={pack.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 flex flex-col justify-between gap-3 relative"
                >
                  <div>
                    <div className="flex items-center justify-between gap-1">
                      <div className="text-xs font-bold text-slate-900 dark:text-white">{pack.label}</div>
                      {pack.badge && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-bold uppercase shrink-0">
                          {pack.badge}
                        </span>
                      )}
                    </div>
                    <div className="text-lg font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                      {pack.formattedPrice}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      {pack.formattedUnitPrice} / crédit HD
                    </div>
                  </div>

                  {canAfford ? (
                    <button
                      type="button"
                      disabled={buyingCode !== null}
                      onClick={() => onPurchase('pack', pack.id)}
                      className="w-full min-h-[42px] rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                    >
                      {buyingCode === pack.id ? 'Validation...' : `Acheter ${pack.credits} crédit(s)`}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenInlineDeposit(depositSuggestion, { purchaseType: 'pack', code: pack.id })
                      }
                      className="w-full min-h-[42px] px-2 rounded-xl border border-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-900 text-[11px] font-bold cursor-pointer"
                    >
                      Recharger ({formatSmartMoney(depositSuggestion, displayCurrency)})
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Monthly Plans + Auto-Renewal Control */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Abonnements Mensuels Créateurs &amp; Agences (30 jours)
            </div>
            {hasPaidPlan && onToggleAutoRenew && (
              <label className="flex items-center gap-2 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-2.5 py-1 rounded-lg">
                <RefreshCw className={`w-3.5 h-3.5 text-emerald-600 ${togglingAutoRenew ? 'animate-spin' : ''}`} />
                <input
                  type="checkbox"
                  disabled={Boolean(togglingAutoRenew)}
                  checked={autoRenewEnabled}
                  onChange={(e) => onToggleAutoRenew(e.target.checked)}
                  className="rounded border-emerald-400 text-emerald-600"
                />
                <span>Renouvellement auto à l’échéance</span>
              </label>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {walletStatus.pricing.plans.map((plan) => {
              const canAfford = availableMinor >= plan.monthlyPriceMinor;
              const depositSuggestion = suggestDepositFor(plan.monthlyPriceMinor);
              const isCurrentPlan = walletStatus.wallet.planCode === plan.id;
              return (
                <div
                  key={plan.id}
                  className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/20 p-3.5 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center justify-between gap-1">
                      <div className="text-xs font-extrabold text-slate-900 dark:text-white">{plan.label}</div>
                      {plan.badge && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-bold uppercase shrink-0">
                          {plan.badge}
                        </span>
                      )}
                    </div>
                    <div className="text-lg font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                      {plan.formattedMonthlyPrice} / mois
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-1">
                      {plan.monthlyCredits} visuels HD/mois
                      {plan.includesUnlimitedAudio ? ' · Audio illimité' : ''}
                      {plan.includesUnlimitedVideoCompose && freeVideoComposeEnabled ? ' · Vidéo 2.5D illimitée' : ''}
                    </div>
                  </div>

                  {canAfford ? (
                    <button
                      type="button"
                      disabled={buyingCode !== null}
                      onClick={() => onPurchase('plan', plan.id)}
                      className="w-full min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                    >
                      {buyingCode === plan.id
                        ? 'Activation...'
                        : isCurrentPlan
                        ? 'Prolonger (+30 jours)'
                        : 'Activer cette formule'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenInlineDeposit(depositSuggestion, { purchaseType: 'plan', code: plan.id })
                      }
                      className="w-full min-h-[42px] px-2 rounded-xl border border-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-900 text-[11px] font-bold cursor-pointer"
                    >
                      Recharger {formatSmartMoney(depositSuggestion, displayCurrency)} pour activer
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          {hasPaidPlan && walletStatus.wallet.subscriptionRenewsAt && (
            <p className="text-[11px] text-slate-500">
              Échéance actuelle :{' '}
              <strong>
                {new Date(walletStatus.wallet.subscriptionRenewsAt).toLocaleDateString('fr-FR')}
              </strong>{' '}
              · Sinon 50% de vos crédits mensuels restants sont automatiquement convertis en crédits permanents.
            </p>
          )}
        </div>

        {/* Rules & Cashback */}
        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3.5 space-y-2 text-xs">
          <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>Règles d’essai gratuit, gratuités incluses &amp; Cashback</span>
          </div>
          <ul className="space-y-1.5 text-slate-600 dark:text-slate-300 text-[11px] list-disc list-inside">
            {freeTrialUnlocks > 0 && (
              <li>
                <strong className="text-slate-900 dark:text-white">
                  {freeTrialUnlocks} déblocage{freeTrialUnlocks > 1 ? 's' : ''} HD offert
                  {freeTrialUnlocks > 1 ? 's' : ''} :
                </strong>{' '}
                {requireVerified ? 'Tout compte annonceur vérifié' : 'Tout compte annonceur'} bénéficie
                automatiquement de {freeTrialUnlocks} déblocage{freeTrialUnlocks > 1 ? 's' : ''} HD gratuit
                {freeTrialUnlocks > 1 ? 's' : ''} (1 cr./création) pour tester la qualité studio.
              </li>
            )}
            <li>
              <strong className="text-slate-900 dark:text-white">Reliquat &amp; report 50% préservé :</strong> En cas de
              changement anticipé, 100% de vos crédits mensuels restants passent en solde permanent. À l’expiration sans
              renouvellement, 50% restent acquis en crédits permanents.
            </li>
            {cashbackCredits > 0 && (
              <li>
                <strong className="text-slate-900 dark:text-white">Cashback Campagne automatique :</strong> +
                {cashbackCredits} crédit(s) offerts automatiquement dès le lancement d’une campagne sponsorisée d’un
                montant supérieur ou égal à {formattedCashbackThreshold}.
              </li>
            )}
            <li>
              <strong className="text-slate-900 dark:text-white">Usage exclusif campagnes &amp; Téléchargement unique :</strong>{' '}
              Toute création est liée à un brouillon ou une campagne WhatsAds. Les aperçus restent filigranés et chaque
              fichier final devient téléchargeable 1 fois après publication par nos éditeurs.
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
