import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, CreditCard, Edit3, ShieldCheck, Wallet } from 'lucide-react';
import { ApiError, apiRequest } from '../lib/api.ts';
import { formatDateTime, formatMoney, getCurrencyMinimumThresholds } from '../lib/formatters.ts';
import type { AdvertiserPaymentMethod, PayoutMethodType, PayoutPreference, UserRole } from '../types/whatsads.ts';
import { ConfirmModal, type ConfirmModalState } from './ConfirmModal.tsx';
import { GlobalPaymentModal } from './GlobalPaymentModal.tsx';
import {
  FinancialSecurityModal,
  type FinancialAuthPayload,
  type FinancialSecurityMethods,
} from './FinancialSecurityModal.tsx';
import { SmartFilterBar, matchesSmartQuery } from './SmartFilterBar.tsx';

interface WalletLedgerPanelProps {
  userRole: UserRole;
  countryCode: string;
}

export function WalletLedgerPanel({ userRole, countryCode }: WalletLedgerPanelProps) {
  const [wallet, setWallet] = useState<{
    id: string;
    currency: string;
    available_minor: number;
    reserved_minor: number;
    spent_minor: number;
    disputed_minor: number;
    pending_minor: number;
    locked_dispute_minor: number;
    paid_minor: number;
  } | null>(null);

  const [entries, setEntries] = useState<
    Array<{
      id: string;
      tx_type: string;
      description: string;
      bucket: string;
      direction: 'DEBIT' | 'CREDIT';
      amount_minor: number;
      created_at: string;
    }>
  >([]);
  const [payments, setPayments] = useState<
    Array<{
      id: string;
      provider: string;
      payment_method_id?: string | null;
      payment_method_name?: string | null;
      currency: string;
      amount_minor: number;
      status: string;
      created_at: string;
    }>
  >([]);
  const [payouts, setPayouts] = useState<
    Array<{
      id: string;
      provider: string;
      payout_method_type?: string | null;
      payout_account_name?: string | null;
      destination_masked: string;
      net_minor: number;
      currency: string;
      status: string;
      created_at: string;
    }>
  >([]);
  const [providers, setProviders] = useState<{
    feexpay: { configured: boolean; status: string };
    walletconnectOnChain: { supportedChains: string[] };
  } | null>(null);
  const [paymentMethods, setPaymentMethods] = useState<AdvertiserPaymentMethod[]>([]);
  const [selectedPaymentMethodId, setSelectedPaymentMethodId] = useState<string>('');
  const [payoutPreference, setPayoutPreference] = useState<PayoutPreference | null>(null);
  const [withdrawalPolicy, setWithdrawalPolicy] = useState<{
    effectiveMinMinor: number;
    payoutFeeBps: number;
    fastTrackMaxMinor: number;
    pioneerEligible: boolean;
    currency: string;
  } | null>(null);

  const [depositAmount, setDepositAmount] = useState(50000);
  const [depositProvider, setDepositProvider] = useState<'feexpay' | 'walletconnect_onchain'>('feexpay');
  const [txHash, setTxHash] = useState('');
  const [selectedChainId, setSelectedChainId] = useState<number>(137);

  const [withdrawAmount, setWithdrawAmount] = useState(5000);
  const [withdrawMethodType, setWithdrawMethodType] = useState<PayoutMethodType>('mobile_money');
  const [withdrawProvider, setWithdrawProvider] = useState('MTN Mobile Money');
  const [withdrawDest, setWithdrawDest] = useState('');
  const [withdrawAccountName, setWithdrawAccountName] = useState('');
  const [editingWithdrawMethod, setEditingWithdrawMethod] = useState(false);
  const [saveWithdrawAsDefault, setSaveWithdrawAsDefault] = useState(true);
  const [ledgerQuery, setLedgerQuery] = useState('');
  const [ledgerDirection, setLedgerDirection] = useState<'ALL' | 'CREDIT' | 'DEBIT'>('ALL');
  const [ledgerDomain, setLedgerDomain] = useState<'ALL' | 'social' | 'web_ads'>('ALL');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmModalState>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });
  const [showGlobalPaymentModal, setShowGlobalPaymentModal] = useState(false);
  const [showFinancialSecurityModal, setShowFinancialSecurityModal] = useState(false);
  const [financialAuthReason, setFinancialAuthReason] = useState<string | null>(null);
  const [financialMethods, setFinancialMethods] = useState<FinancialSecurityMethods | null>(null);

  const loadData = useCallback(() => {
    apiRequest<{
      wallet: typeof wallet;
      entries: typeof entries;
      payments: typeof payments;
      payouts: typeof payouts;
      payoutPreference?: PayoutPreference | null;
      withdrawalPolicy?: typeof withdrawalPolicy;
    }>('/api/v1/finance/wallet')
      .then((res) => {
        setWallet(res.wallet);
        setEntries(res.entries || []);
        setPayments(res.payments || []);
        setPayouts(res.payouts || []);
        setPayoutPreference(res.payoutPreference || null);
        if (res.withdrawalPolicy) {
          setWithdrawalPolicy(res.withdrawalPolicy);
          setWithdrawAmount((prev) =>
            prev < res.withdrawalPolicy!.effectiveMinMinor ? res.withdrawalPolicy!.effectiveMinMinor : prev
          );
        }
        if (res.payoutPreference) {
          setWithdrawMethodType((res.payoutPreference.methodType as PayoutMethodType) || 'mobile_money');
          setWithdrawProvider(res.payoutPreference.provider || 'MTN Mobile Money');
          setWithdrawDest(res.payoutPreference.account || '');
          setWithdrawAccountName(res.payoutPreference.accountName || '');
          setEditingWithdrawMethod(false);
        } else {
          setEditingWithdrawMethod(true);
        }
      })
      .catch(() => {});

    apiRequest<typeof providers>('/api/v1/finance/providers').then(setProviders).catch(() => {});
    apiRequest<{ paymentMethods?: AdvertiserPaymentMethod[]; methods?: AdvertiserPaymentMethod[] }>(
      `/api/v1/finance/payment-methods?countryCode=${encodeURIComponent(countryCode)}`
    )
      .then((res) => {
        const list = res.paymentMethods || res.methods || [];
        setPaymentMethods(list);
        if (list.length > 0) {
          setSelectedPaymentMethodId((prev) => (prev && list.some((m) => m.id === prev) ? prev : list[0].id));
        }
      })
      .catch(() => {});
  }, [countryCode]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedPaymentMethod = paymentMethods.find((m) => m.id === selectedPaymentMethodId) || null;
  const isOnChainDeposit =
    selectedPaymentMethod?.gateway_provider === 'walletconnect_onchain' ||
    (!selectedPaymentMethod && depositProvider === 'walletconnect_onchain');

  const executeDeposit = async () => {
    setError(null);
    setMessage(null);
    try {
      const res = await apiRequest<{ status: string; adapterMessage: string }>('/api/v1/finance/deposit', {
        method: 'POST',
        body: {
          amountMinor: depositAmount,
          currency: wallet?.currency || 'XOF',
          provider: selectedPaymentMethod?.gateway_provider || depositProvider,
          paymentMethodId: selectedPaymentMethod?.id || undefined,
          txHash: isOnChainDeposit ? txHash.trim() : undefined,
          chainId: isOnChainDeposit ? selectedChainId : undefined,
        },
      });
      setMessage(`${res.adapterMessage} (Statut : ${res.status})`);
      loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erreur dépôt.');
    }
  };

  const handleDeposit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!isOnChainDeposit) {
      setShowGlobalPaymentModal(true);
      return;
    }
    if (paymentMethods.length > 0 && !selectedPaymentMethod) {
      setError('Veuillez sélectionner un mode de paiement configuré par l’administrateur.');
      return;
    }
    if (txHash.trim().length < 10) {
      setError('Veuillez saisir une référence / hash de transaction crypto valide (TxHash, min. 10 caractères).');
      return;
    }
    const methodLabel = selectedPaymentMethod ? selectedPaymentMethod.name : 'Transfert Crypto (TxHash — validation trésorerie)';
    setConfirmState({
      isOpen: true,
      title: 'Confirmer la déclaration de dépôt crypto',
      message: `Voulez-vous soumettre le dépôt de ${formatMoney(depositAmount, wallet?.currency || 'XOF')} via « ${methodLabel} » pour validation par la trésorerie ?`,
      confirmLabel: 'Soumettre le TxHash',
      onConfirm: executeDeposit,
    });
  };

  const executeWithdraw = async (authPayload?: FinancialAuthPayload) => {
    setError(null);
    setMessage(null);
    try {
      const res = await apiRequest<{ payoutId: string; netMinor: number; requiresDualApproval: boolean }>(
        '/api/v1/finance/withdraw',
        {
          method: 'POST',
          body: {
            amountMinor: withdrawAmount,
            currency: wallet?.currency || 'XOF',
            provider: withdrawProvider.trim() || 'Mobile Money',
            payoutMethodType: withdrawMethodType,
            destinationMasked: withdrawDest.trim(),
            accountName: withdrawAccountName.trim() || undefined,
            saveAsDefaultPayout: saveWithdrawAsDefault,
            ...(authPayload || {}),
          },
        }
      );
      setShowFinancialSecurityModal(false);
      setMessage(
        `Retrait demandé via ${withdrawProvider} (${formatMoney(res.netMinor, wallet?.currency || 'XOF')} net)${
          res.requiresDualApproval ? ' — Double validation admin requise.' : '.'
        }`
      );
      loadData();
    } catch (err: unknown) {
      if (err instanceof ApiError && err.data?.financialAuthRequired) {
        setFinancialAuthReason(err.message);
        setFinancialMethods((err.data.methods as FinancialSecurityMethods) || null);
        setShowFinancialSecurityModal(true);
        if (authPayload) throw err;
        return;
      }
      const msg = err instanceof Error ? err.message : 'Erreur retrait.';
      setError(msg);
      if (authPayload) throw err;
    }
  };

  const handleWithdraw = (e: FormEvent) => {
    e.preventDefault();
    if (!withdrawDest.trim() || withdrawDest.trim().length < 3) {
      setError('Veuillez renseigner votre compte ou numéro de retrait.');
      return;
    }
    setError(null);
    setFinancialAuthReason(null);
    setShowFinancialSecurityModal(true);
  };

  const cur = wallet?.currency || 'XOF';
  const minThresholds = getCurrencyMinimumThresholds(cur);
  const effectiveMinWithdrawMinor = withdrawalPolicy?.effectiveMinMinor ?? minThresholds.defaultMinWithdrawalMinor;
  const effectiveWithdrawFeeLabel = withdrawalPolicy
    ? `${(withdrawalPolicy.payoutFeeBps / 100).toFixed(1).replace(/\.0$/, '').replace('.', ',')}%`
    : '1,5%';
  const classifyLedgerDomain = (entry: { tx_type: string; description: string }): 'web_ads' | 'social' => {
    const hay = `${entry.tx_type || ''} ${entry.description || ''}`.toLowerCase();
    if (/(web_ad|web_ads|web_campaign|web_deal|site web|whatsads\.js|direct deal|vcpm|smart ?link)/.test(hay)) {
      return 'web_ads';
    }
    return 'social';
  };
  const filteredEntries = entries.filter((entry) => {
    if (ledgerDirection !== 'ALL' && entry.direction !== ledgerDirection) return false;
    if (ledgerDomain !== 'ALL' && classifyLedgerDomain(entry) !== ledgerDomain) return false;
    return matchesSmartQuery(ledgerQuery, entry.tx_type, entry.description, entry.bucket, entry.direction, entry.amount_minor);
  });
  const filteredPayments = payments.filter((p) =>
    matchesSmartQuery(ledgerQuery, p.payment_method_name, p.provider, p.currency, p.status, p.amount_minor)
  );
  const filteredPayouts = payouts.filter((po) =>
    matchesSmartQuery(ledgerQuery, po.provider, po.payout_account_name, po.destination_masked, po.currency, po.status, po.net_minor)
  );

  return (
    <div className="space-y-6">
      {/* Segregated Buckets Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <Wallet className="w-3.5 h-3.5 text-emerald-600" />
            Disponible
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {wallet ? formatMoney(wallet.available_minor, cur) : '—'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">
            {userRole === 'publisher' ? 'En cours de versement' : 'Réservé pour vos campagnes en cours'}
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {wallet ? formatMoney(wallet.reserved_minor, cur) : '—'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">
            {userRole === 'publisher' ? 'Déjà payé' : 'Dépensé validé'}
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {wallet ? formatMoney(userRole === 'publisher' ? wallet.paid_minor : wallet.spent_minor, cur) : '—'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Bloqué (litige ciblé uniquement)</div>
          <div className="text-xl font-bold font-mono tabular-nums text-amber-700 mt-1">
            {wallet ? formatMoney(userRole === 'publisher' ? wallet.locked_dispute_minor : wallet.disputed_minor, cur) : '—'}
          </div>
        </div>
      </div>

      {message && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl p-3">
          {message}
        </div>
      )}
      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-xl p-3">
          {error}
        </div>
      )}

      {/* Operations: Deposit (Advertiser/Agency) or Withdrawal (Publisher) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {userRole !== 'publisher' ? (
          <form onSubmit={handleDeposit} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Alimenter le portefeuille</h3>
                <span className="text-[11px] font-mono text-slate-500">Pays : {countryCode}</span>
              </div>
              <button
                type="button"
                onClick={() => setShowGlobalPaymentModal(true)}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>Paiement sécurisé multi-modes</span>
              </button>
            </div>

            {paymentMethods.length > 0 ? (
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-700">
                  Sélectionnez 1 mode de paiement (Configuré par l’Admin)
                </label>
                <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
                  {paymentMethods.map((m) => {
                    const selected = selectedPaymentMethodId === m.id;
                    return (
                      <label
                        key={m.id}
                        className={`block border rounded-xl p-3 text-xs cursor-pointer transition-colors ${
                          selected
                            ? 'border-emerald-600 bg-emerald-50/70 shadow-2xs'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <input
                              type="radio"
                              name="walletPaymentMethod"
                              checked={selected}
                              onChange={() => setSelectedPaymentMethodId(m.id)}
                              className="mt-0.5 text-emerald-600"
                            />
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                                <CreditCard className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                <span className="truncate">{m.name}</span>
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {m.provider_type} · Min {formatMoney(m.min_amount_minor, cur)}
                                {m.fee_percent > 0 ? ` · Frais ${m.fee_percent}%` : ' · Sans frais'}
                              </div>
                              {selected && (m.account_details || m.instructions) && (
                                <div className="mt-2 p-2 rounded-lg bg-white border border-emerald-200 text-[11px] text-slate-700 space-y-0.5">
                                  {m.account_details && <div className="font-mono font-semibold text-slate-900">{m.account_details}</div>}
                                  {m.instructions && <div className="text-slate-600">{m.instructions}</div>}
                                </div>
                              )}
                            </div>
                          </div>
                          {selected && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Prestataire de paiement</label>
                <select
                  value={depositProvider}
                  onChange={(e) => setDepositProvider(e.target.value as typeof depositProvider)}
                  className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white"
                >
                  <option value="feexpay">
                    FeexPay ({providers?.feexpay.configured ? 'Prêt' : 'En attente de configuration'})
                  </option>
                  <option value="walletconnect_onchain">Transfert Crypto (TxHash — validation trésorerie)</option>
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Montant ({cur})</label>
              <input
                type="number"
                min={selectedPaymentMethod?.min_amount_minor || minThresholds.minCampaignBudgetMinor}
                value={depositAmount}
                onChange={(e) => setDepositAmount(Number(e.target.value))}
                className="w-full text-sm font-mono border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>

            {isOnChainDeposit && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Réseau blockchain</label>
                  <select
                    value={selectedChainId}
                    onChange={(e) => setSelectedChainId(Number(e.target.value))}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
                  >
                    <option value={137}>Polygon (Chain ID 137 · USDC / USDT)</option>
                    <option value={56}>BNB Smart Chain (Chain ID 56 · USDT / USDC)</option>
                    <option value={8453}>Base (Chain ID 8453 · USDC)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Hash de transaction (TxHash) pour rapprochement trésorerie
                  </label>
                  <input
                    type="text"
                    required
                    minLength={10}
                    value={txHash}
                    onChange={(e) => setTxHash(e.target.value)}
                    placeholder="0x..."
                    className="w-full text-xs font-mono border border-slate-300 rounded-lg px-3 py-2"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Effectuez d’abord le transfert sur l’adresse affichée puis collez le TxHash pour validation manuelle par la trésorerie. WhatsAds ne demande jamais vos clés privées.
                  </p>
                </div>
              </div>
            )}

            <button
              type="submit"
              className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg"
            >
              {isOnChainDeposit ? 'Soumettre le TxHash pour validation' : 'Continuer vers le formulaire de paiement'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleWithdraw} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Demander un retrait éditeur</h3>
            <p className="text-xs text-slate-500">
              Frais réseau {effectiveWithdrawFeeLabel} · Seuil min : {formatMoney(effectiveMinWithdrawMinor, cur)} · Double validation admin automatique sur montants élevés.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Montant brut à retirer ({cur})</label>
              <input
                type="number"
                min={effectiveMinWithdrawMinor}
                value={withdrawAmount}
                onChange={(e) => setWithdrawAmount(Number(e.target.value))}
                className="w-full text-sm font-mono border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>

            {/* Pre-selected Profile Payout Method Card */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  <CreditCard className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900">
                      {withdrawProvider || 'Mode de paiement'}
                      {payoutPreference?.account && (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px]">
                          Profil
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-slate-700 truncate">
                      {withdrawDest || 'Aucun compte configuré sur votre profil'}
                    </div>
                    {withdrawAccountName && (
                      <div className="text-[11px] text-slate-500 truncate">Titulaire : {withdrawAccountName}</div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingWithdrawMethod((prev) => !prev)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-[11px] font-bold text-slate-800 shrink-0"
                >
                  <Edit3 className="w-3 h-3" />
                  {editingWithdrawMethod ? 'Masquer' : 'Modifier'}
                </button>
              </div>

              {(editingWithdrawMethod || !withdrawDest.trim()) && (
                <div className="space-y-2.5 pt-2 border-t border-slate-200">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Type de compte</label>
                    <select
                      value={withdrawMethodType}
                      onChange={(e) => {
                        const nextType = e.target.value as PayoutMethodType;
                        setWithdrawMethodType(nextType);
                        if (nextType === 'bank_transfer') setWithdrawProvider('Virement Bancaire (UEMOA / SEPA)');
                        else if (nextType === 'crypto_wallet') setWithdrawProvider('USDC / USDT');
                        else if (nextType === 'card') setWithdrawProvider('Carte Bancaire');
                        else setWithdrawProvider('MTN Mobile Money');
                      }}
                      className="w-full h-9 border border-slate-300 rounded-lg px-2.5 bg-white font-semibold"
                    >
                      <option value="mobile_money">Mobile Money</option>
                      <option value="bank_transfer">Virement Bancaire (RIB / IBAN)</option>
                      <option value="crypto_wallet">Portefeuille numérique</option>
                      <option value="card">Carte Bancaire</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Opérateur / Banque</label>
                    {withdrawMethodType === 'mobile_money' ? (
                      <select
                        value={withdrawProvider}
                        onChange={(e) => setWithdrawProvider(e.target.value)}
                        className="w-full h-9 border border-slate-300 rounded-lg px-2.5 bg-white font-semibold"
                      >
                        <option value="MTN Mobile Money">MTN Mobile Money</option>
                        <option value="Moov Money / Flooz">Moov Money / Flooz</option>
                        <option value="Wave Mobile Money">Wave Mobile Money</option>
                        <option value="Orange Money">Orange Money</option>
                        <option value="Mixx by Yas / T-Money">Mixx by Yas / T-Money</option>
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={withdrawProvider}
                        onChange={(e) => setWithdrawProvider(e.target.value)}
                        className="w-full h-9 border border-slate-300 rounded-lg px-2.5 bg-white font-semibold"
                      />
                    )}
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Numéro / IBAN / Compte *</label>
                    <input
                      type="text"
                      required
                      value={withdrawDest}
                      onChange={(e) => setWithdrawDest(e.target.value)}
                      placeholder="+229 97 00 00 00"
                      className="w-full h-9 border border-slate-300 rounded-lg px-2.5 bg-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Nom du titulaire</label>
                    <input
                      type="text"
                      value={withdrawAccountName}
                      onChange={(e) => setWithdrawAccountName(e.target.value)}
                      placeholder="Nom complet"
                      className="w-full h-9 border border-slate-300 rounded-lg px-2.5 bg-white"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-[11px] text-slate-700 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={saveWithdrawAsDefault}
                      onChange={(e) => setSaveWithdrawAsDefault(e.target.checked)}
                      className="rounded text-emerald-600"
                    />
                    <span>Enregistrer comme mode par défaut sur mon profil</span>
                  </label>
                </div>
              )}
            </div>

            <button
              type="submit"
              className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg"
            >
              Soumettre la demande de retrait
            </button>
          </form>
        )}

        {/* Double-Entry Ledger Table */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Historique détaillé de votre compte</h3>
            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-medium">
              <ShieldCheck className="w-3.5 h-3.5" /> Sécurisé
            </span>
          </div>

          <div className="p-3 border-b border-slate-100 bg-slate-50/50">
            <SmartFilterBar
              query={ledgerQuery}
              onQueryChange={setLedgerQuery}
              placeholder="Rechercher une opération..."
              facets={[
                {
                  id: 'direction',
                  label: 'Sens',
                  value: ledgerDirection,
                  onChange: (val) => setLedgerDirection(val as 'ALL' | 'CREDIT' | 'DEBIT'),
                  options: [
                    { value: 'ALL', label: 'Toutes' },
                    { value: 'CREDIT', label: 'Entrées (+)' },
                    { value: 'DEBIT', label: 'Sorties (-)' },
                  ],
                },
                {
                  id: 'domain',
                  label: 'Canal',
                  value: ledgerDomain,
                  onChange: (val) => setLedgerDomain(val as 'ALL' | 'social' | 'web_ads'),
                  options: [
                    { value: 'ALL', label: 'Tous canaux' },
                    { value: 'social', label: 'Réseaux Sociaux' },
                    { value: 'web_ads', label: 'Sites Web' },
                  ],
                },
              ]}
              totalCount={entries.length}
              filteredCount={filteredEntries.length}
              unitLabel="opération(s)"
              onReset={() => {
                setLedgerQuery('');
                setLedgerDirection('ALL');
                setLedgerDomain('ALL');
              }}
            />
          </div>

          {filteredEntries.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              Aucune opération correspondante.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-80">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-4">Type / Détail</th>
                    <th className="py-2.5 px-3">Catégorie</th>
                    <th className="py-2.5 px-3 text-right">Montant</th>
                    <th className="py-2.5 px-4 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredEntries.map((entry) => {
                    const txLabels: Record<string, string> = {
                      DEPOSIT: 'Recharge de compte',
                      CAMPAIGN_RESERVE: 'Budget réservé',
                      CAMPAIGN_SPEND: 'Diffusion campagne',
                      PUBLISHER_EARNING: 'Gain reçu',
                      WITHDRAWAL_REQUEST: 'Demande de retrait',
                      WITHDRAWAL_PAID: 'Retrait versé',
                      REFUND: 'Remboursement',
                      DISPUTE_HOLD: 'Mis en réserve (litige)',
                      DISPUTE_RELEASE: 'Débloqué après vérification',
                    };
                    const bucketLabels: Record<string, string> = {
                      available: 'Disponible',
                      reserved: 'Réservé',
                      spent: 'Dépensé',
                      paid: 'Payé',
                      disputed: 'Litige',
                      locked_dispute: 'Litige',
                    };
                    const domain = classifyLedgerDomain(entry);
                    return (
                    <tr key={entry.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-slate-900">{txLabels[entry.tx_type] || entry.tx_type.replace(/_/g, ' ')}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              domain === 'web_ads'
                                ? 'bg-sky-100 text-sky-800 border border-sky-200'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}
                          >
                            {domain === 'web_ads' ? 'Sites Web' : 'Social'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[220px]">{entry.description}</div>
                      </td>
                      <td className="py-2.5 px-3 text-[11px] text-slate-600">{bucketLabels[entry.bucket] || entry.bucket}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                        <span className={`inline-flex items-center gap-0.5 ${entry.direction === 'CREDIT' ? 'text-emerald-700' : 'text-slate-700'}`}>
                          {entry.direction === 'CREDIT' ? <ArrowDownLeft className="w-3 h-3" /> : <ArrowUpRight className="w-3 h-3" />}
                          {entry.direction === 'CREDIT' ? '+' : '-'}{formatMoney(entry.amount_minor, cur)}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right text-[11px] text-slate-500 font-mono">
                        {formatDateTime(entry.created_at)}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Recent Payments / Payouts */}
      {(filteredPayments.length > 0 || filteredPayouts.length > 0) && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">
            {userRole === 'publisher' ? 'Historique des retraits' : 'Historique des paiements'}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {filteredPayments.map((p) => (
              <div key={p.id} className="border border-slate-200 rounded-lg p-3 flex items-center justify-between">
                <div>
                  <div className="font-semibold text-slate-900">{p.payment_method_name || p.provider}</div>
                  <div className="text-slate-500 font-mono">{formatDateTime(p.created_at)}</div>
                </div>
                <div className="text-right">
                  <div className="font-mono font-bold tabular-nums">{formatMoney(p.amount_minor, p.currency)}</div>
                  <div className="text-slate-600">{p.status}</div>
                </div>
              </div>
            ))}
            {filteredPayouts.map((po) => (
              <div key={po.id} className="border border-slate-200 rounded-lg p-3 flex items-center justify-between">
                <div>
                  <div className="font-semibold text-slate-900">
                    {po.provider} · {po.destination_masked}
                  </div>
                  <div className="text-slate-500 font-mono">{formatDateTime(po.created_at)}</div>
                </div>
                <div className="text-right">
                  <div className="font-mono font-bold tabular-nums">{formatMoney(po.net_minor, po.currency)} net</div>
                  <div className="text-slate-600">{po.status}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      <ConfirmModal
        {...confirmState}
        onClose={() => setConfirmState((prev) => ({ ...prev, isOpen: false }))}
      />

      <GlobalPaymentModal
        isOpen={showGlobalPaymentModal}
        onClose={() => setShowGlobalPaymentModal(false)}
        initialAmountMinor={depositAmount}
        currency={wallet?.currency || 'XOF'}
        countryCode={countryCode}
        walletAvailableMinor={wallet?.available_minor || 0}
        initialPaymentMethodId={selectedPaymentMethodId || undefined}
        onSuccess={() => {
          setShowGlobalPaymentModal(false);
          loadData();
        }}
      />

      <FinancialSecurityModal
        isOpen={showFinancialSecurityModal}
        amountLabel={formatMoney(withdrawAmount, wallet?.currency || 'XOF')}
        providerLabel={withdrawProvider.trim() || 'Mobile Money'}
        destinationLabel={withdrawDest.trim()}
        reasonMessage={financialAuthReason}
        initialMethods={financialMethods}
        onClose={() => setShowFinancialSecurityModal(false)}
        onConfirmWithAuth={(authPayload) => executeWithdraw(authPayload)}
      />
    </div>
  );
}
