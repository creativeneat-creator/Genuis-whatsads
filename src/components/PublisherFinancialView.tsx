import { useEffect, useState, useCallback } from 'react';
import {
  Wallet,
  TrendingUp,
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  Download,
  ShieldCheck,
  RefreshCw,
  Eye,
  CheckCircle2,
  Clock,
  Sparkles,
  Award,
  AlertTriangle,
  FileText,
  Printer,
  ChevronRight,
  ExternalLink,
  Zap,
  Shield,
  Check,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime, formatMoney } from '../lib/formatters.ts';
import type { FinancialPeriod, PublisherFinancialOverview } from '../../server/modules/finance/analytics.service.ts';

interface PublisherWithdrawalPolicyUI {
  effectiveMinMinor: number;
  promoMinMinor: number;
  standardMinMinor: number;
  promoLimitCount: number;
  pioneerSlotsUsed: number;
  pioneerSlotsRemaining: number;
  pioneerEligible: boolean;
  hasPriorPayout: boolean;
  payoutFeeBps: number;
  fastTrackEnabled: boolean;
  fastTrackEligible: boolean;
  fastTrackMaxMinor: number;
  fastTrackMinTrustScore: number;
  trustScore: number;
  slaHours: number;
  nextBatchWaveLabel: string;
  currency: string;
}

interface PayoutTimelineStepUI {
  step: 1 | 2 | 3 | 4;
  title: string;
  subtitle: string;
  status: 'done' | 'active' | 'pending' | 'failed';
  timestamp: string | null;
}

interface PublisherPayoutItemUI {
  id: string;
  provider: string;
  destination_masked: string;
  amount_minor: number;
  fee_minor: number;
  net_minor: number;
  currency: string;
  status: string;
  provider_status?: string | null;
  rejection_reason?: string | null;
  fast_track?: number | boolean;
  sla_late_waiver_applied?: number | boolean;
  batch_wave_label?: string | null;
  created_at: string;
  timelineSteps?: PayoutTimelineStepUI[];
}

export function PublisherFinancialView({
  onOpenWithdrawSheet,
  onMessage,
  onError,
}: {
  onOpenWithdrawSheet: () => void;
  onMessage: (msg: string) => void;
  onError: (err: string) => void;
}) {
  const [period, setPeriod] = useState<FinancialPeriod>('30d');
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<PublisherFinancialOverview | null>(null);
  const [selectedReceipt, setSelectedReceipt] = useState<{
    id: string;
    receiptId: string;
    description: string;
    amountMinor: number;
    direction: 'CREDIT' | 'DEBIT';
    createdAt: string;
    currency: string;
  } | null>(null);

  const [autoEnabled, setAutoEnabled] = useState(false);
  const [autoDay, setAutoDay] = useState('friday');
  const [autoMinMinor, setAutoMinMinor] = useState(5000);
  const [lastAutoPayoutAt, setLastAutoPayoutAt] = useState<string | null>(null);
  const [savingAutoPayout, setSavingAutoPayout] = useState(false);
  const [runningAutoPayout, setRunningAutoPayout] = useState(false);
  const [escrowItems, setEscrowItems] = useState<
    Array<{
      id: string;
      campaign_title: string;
      allocated_budget_minor: number;
      currency: string;
      status: string;
      estimatedEscrowReleaseAt?: string | null;
    }>
  >([]);
  const [withdrawalPolicy, setWithdrawalPolicy] = useState<PublisherWithdrawalPolicyUI | null>(null);
  const [payoutTrackers, setPayoutTrackers] = useState<PublisherPayoutItemUI[]>([]);
  const [refreshingPayoutId, setRefreshingPayoutId] = useState<string | null>(null);

  const fetchFinancials = useCallback(async (p: FinancialPeriod = period) => {
    setLoading(true);
    try {
      const [res, meRes, walletRes] = await Promise.all([
        apiRequest<PublisherFinancialOverview>(`/api/v1/finance/publisher/overview?period=${p}`),
        apiRequest<{
          autoPayoutConfig?: {
            enabled: boolean;
            day: string;
            minMinor: number;
            lastAutoPayoutAt: string | null;
          };
          reservations?: Array<{
            id: string;
            campaign_title: string;
            allocated_budget_minor: number;
            currency: string;
            status: string;
            estimatedEscrowReleaseAt?: string | null;
          }>;
        }>('/api/v1/publishers/me').catch(() => null),
        apiRequest<{
          withdrawalPolicy?: PublisherWithdrawalPolicyUI | null;
          payouts?: PublisherPayoutItemUI[];
        }>('/api/v1/finance/wallet').catch(() => null),
      ]);
      setData(res);
      if (meRes?.autoPayoutConfig) {
        setAutoEnabled(Boolean(meRes.autoPayoutConfig.enabled));
        setAutoDay(meRes.autoPayoutConfig.day || 'friday');
        setAutoMinMinor(Number(meRes.autoPayoutConfig.minMinor || 5000));
        setLastAutoPayoutAt(meRes.autoPayoutConfig.lastAutoPayoutAt || null);
      }
      if (Array.isArray(meRes?.reservations)) {
        setEscrowItems(
          meRes.reservations.filter((r) => ['accepted', 'published_declared'].includes(r.status))
        );
      }
      if (walletRes?.withdrawalPolicy) {
        setWithdrawalPolicy(walletRes.withdrawalPolicy);
      }
      if (Array.isArray(walletRes?.payouts)) {
        setPayoutTrackers(walletRes.payouts);
      }
    } catch (e: unknown) {
      onError(e instanceof Error ? e.message : 'Erreur chargement des finances éditeur.');
    } finally {
      setLoading(false);
    }
  }, [period, onError]);

  useEffect(() => {
    fetchFinancials(period);
  }, [period, fetchFinancials]);

  const handleSaveAutoPayout = async () => {
    setSavingAutoPayout(true);
    const minPolicy = withdrawalPolicy?.effectiveMinMinor ?? 500;
    try {
      const res = await apiRequest<{ updated: boolean; enabled: boolean; day: string; minMinor: number }>(
        '/api/v1/publishers/auto-payout',
        {
          method: 'PUT',
          body: {
            enabled: autoEnabled,
            day: autoDay,
            minMinor: Math.max(minPolicy, Math.round(Number(autoMinMinor || minPolicy))),
          },
        }
      );
      setAutoEnabled(res.enabled);
      setAutoDay(res.day);
      setAutoMinMinor(res.minMinor);
      onMessage('Paramètres de retrait automatique hebdomadaire enregistrés.');
    } catch (e: unknown) {
      onError(e instanceof Error ? e.message : 'Impossible d’enregistrer le retrait automatique.');
    } finally {
      setSavingAutoPayout(false);
    }
  };

  const handleRunAutoPayoutNow = async () => {
    setRunningAutoPayout(true);
    try {
      const res = await apiRequest<{ executedCount?: number; message?: string }>(
        '/api/v1/finance/publisher/auto-payout/run',
        { method: 'POST', body: {} }
      );
      onMessage(
        res.message ||
          (res.executedCount
            ? `${res.executedCount} virement(s) automatique(s) lancé(s) avec succès.`
            : 'Vérification effectuée : activez la règle ou atteignez le seuil minimum pour déclencher le retrait.')
      );
      await fetchFinancials(period);
    } catch (e: unknown) {
      onError(e instanceof Error ? e.message : 'Erreur lors de l’exécution du retrait automatique.');
    } finally {
      setRunningAutoPayout(false);
    }
  };

  const handleRefreshPayoutStatus = async (payoutId: string) => {
    setRefreshingPayoutId(payoutId);
    try {
      await apiRequest(`/api/v1/finance/payouts/${payoutId}/feexpay-status`);
      onMessage('Statut du transfert actualisé auprès de l’opérateur Mobile Money.');
      await fetchFinancials(period);
    } catch (e: unknown) {
      onError(e instanceof Error ? e.message : 'Impossible d’actualiser le statut pour le moment.');
    } finally {
      setRefreshingPayoutId(null);
    }
  };

  const currency = data?.currency || 'XOF';
  const summary = data?.summary;

  const handlePrintReceipt = (item: any) => {
    setSelectedReceipt({
      id: item.id,
      receiptId: item.receiptId,
      description: item.description,
      amountMinor: item.amountMinor,
      direction: item.direction,
      createdAt: item.createdAt,
      currency,
    });
  };

  if (loading && !data) {
    return (
      <div className="p-12 text-center text-xs text-slate-500 flex flex-col items-center justify-center gap-2">
        <RefreshCw className="w-5 h-5 text-emerald-600 animate-spin" />
        Calcul de l'état financier et consolidation des gains...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Banner Card */}
      <div className="bg-gradient-to-r from-slate-950 via-slate-900 to-emerald-950 text-white rounded-3xl p-6 shadow-xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-400">
              <Wallet className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-extrabold">Espace Financier &amp; Bilan des Gains</h3>
                <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 uppercase font-bold">
                  Séquestre Certifié 24h
                </span>
              </div>
              <p className="text-xs text-slate-300">
                Suivi précis et transparent de vos revenus, statuts validés, bonus communautaires et retraits Mobile Money.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenWithdrawSheet}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs shadow-lg transition-all"
            >
              <ArrowUpRight className="w-4 h-4" />
              Retirer mes Gains
            </button>
            <button
              type="button"
              onClick={() => fetchFinancials(period)}
              className="p-3 rounded-2xl bg-white/10 hover:bg-white/20 text-white transition-colors"
              title="Actualiser"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Period Selector Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/10 text-xs">
          <div className="flex items-center gap-1.5 text-slate-400 text-[11px] font-semibold">
            <Calendar className="w-3.5 h-3.5 text-emerald-400" /> Période d'affichage :
          </div>
          <div className="flex items-center gap-1 bg-white/5 p-1 rounded-2xl border border-white/10">
            {[
              { id: '7d', label: '7 Derniers Jours' },
              { id: '30d', label: '30 Derniers Jours' },
              { id: 'this_month', label: 'Ce Mois' },
              { id: 'quarter', label: '3 Mois (Trimestre)' },
              { id: 'all', label: 'Tout l’Historique' },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriod(p.id as FinancialPeriod)}
                className={`px-3 py-1.5 rounded-xl font-bold text-xs transition-all ${
                  period === p.id
                    ? 'bg-emerald-500 text-slate-950 shadow-sm'
                    : 'text-slate-300 hover:text-white hover:bg-white/10'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* KPI Cards Strip */}
      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5 text-xs">
          {/* Solde Disponible */}
          <div className="bg-emerald-500 text-slate-950 rounded-3xl p-4 space-y-1 shadow-md">
            <span className="text-[11px] font-bold text-emerald-950 uppercase tracking-wide">Disponible Immédiat</span>
            <div className="text-xl font-extrabold font-mono tabular-nums">
              {formatMoney(summary.availableMinor, currency)}
            </div>
            <div className="text-[10px] font-semibold text-emerald-950">Prêt au retrait instantané</div>
          </div>

          {/* En attente 24h / Séquestre */}
          <div className="bg-white border border-amber-200 rounded-3xl p-4 space-y-1 shadow-xs bg-amber-50/20">
            <span className="text-[11px] font-bold text-amber-900">En Vérification 24h</span>
            <div className="text-xl font-extrabold font-mono text-amber-700 tabular-nums">
              {formatMoney(summary.pendingEscrowMinor, currency)}
            </div>
            <div className="text-[10px] text-slate-500">Validation post-diffusion</div>
          </div>

          {/* Déjà Payé / Transféré */}
          <div className="bg-white border border-slate-200 rounded-3xl p-4 space-y-1 shadow-xs">
            <span className="text-[11px] text-slate-500 font-medium">Déjà Encaissé</span>
            <div className="text-xl font-extrabold font-mono text-slate-900 tabular-nums">
              {formatMoney(summary.totalWithdrawnMinor, currency)}
            </div>
            <div className="text-[10px] text-slate-500">Versé sur Mobile Money / Banque</div>
          </div>

          {/* Gains Cumulés Totaux */}
          <div className="bg-white border border-slate-200 rounded-3xl p-4 space-y-1 shadow-xs">
            <span className="text-[11px] text-slate-500 font-medium">Gains Cumulés</span>
            <div className="text-xl font-extrabold font-mono text-emerald-700 tabular-nums">
              {formatMoney(summary.lifetimeEarnedMinor, currency)}
            </div>
            <div className="text-[10px] text-slate-500">Depuis votre inscription</div>
          </div>

          {/* Bonus & Community */}
          <div className="bg-white border border-purple-200 rounded-3xl p-4 space-y-1 shadow-xs bg-purple-50/20">
            <span className="text-[11px] font-bold text-purple-900">Bonus &amp; Défis</span>
            <div className="text-xl font-extrabold font-mono text-purple-700 tabular-nums">
              {formatMoney(summary.bonusesEarnedMinor, currency)}
            </div>
            <div className="text-[10px] text-purple-800 font-semibold">Récompenses &amp; Tiers</div>
          </div>

          {/* Litiges ou Pénalités */}
          <div className="bg-white border border-slate-200 rounded-3xl p-4 space-y-1 shadow-xs">
            <span className="text-[11px] text-slate-500 font-medium">Pénalités Conformité</span>
            <div className="text-xl font-extrabold font-mono text-rose-700 tabular-nums">
              {formatMoney(summary.penaltiesDeductedMinor, currency)}
            </div>
            <div className="text-[10px] text-slate-400">
              {summary.penaltiesDeductedMinor === 0 ? 'Exemplaire (0 sanction)' : 'Déductions appliquées'}
            </div>
          </div>
        </div>
      )}

      {/* Pioneer 100 / Fast-Track / 24h SLA Policy Strip */}
      {withdrawalPolicy && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div
            className={`rounded-2xl border p-4 space-y-1 ${
              withdrawalPolicy.pioneerEligible
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : 'bg-white border-slate-200 text-slate-800'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-extrabold flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-emerald-600" />
                {withdrawalPolicy.pioneerEligible
                  ? `Seuil Pioneer débloqué : ${formatMoney(withdrawalPolicy.promoMinMinor, currency)}`
                  : `Seuil standard : ${formatMoney(withdrawalPolicy.effectiveMinMinor, currency)}`}
              </span>
              {withdrawalPolicy.pioneerEligible && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white font-mono text-[10px] font-bold">
                  {withdrawalPolicy.pioneerSlotsRemaining}/{withdrawalPolicy.promoLimitCount} places
                </span>
              )}
            </div>
            <p className="text-[11px] opacity-80">
              {withdrawalPolicy.pioneerEligible
                ? `Votre 1er retrait test bénéficie du seuil réduit (${withdrawalPolicy.pioneerSlotsRemaining} place(s) restante(s) sur ${withdrawalPolicy.promoLimitCount}), puis passe à ${formatMoney(withdrawalPolicy.standardMinMinor, currency)}.`
                : `Seuil de retrait actif : ${formatMoney(withdrawalPolicy.effectiveMinMinor, currency)} (Frais réseau ${(withdrawalPolicy.payoutFeeBps / 100).toFixed(1)}%).`}
            </p>
          </div>

          <div
            className={`rounded-2xl border p-4 space-y-1 ${
              withdrawalPolicy.fastTrackEligible
                ? 'bg-sky-50 border-sky-200 text-sky-950'
                : 'bg-white border-slate-200 text-slate-800'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-extrabold flex items-center gap-1.5">
                <Zap className={`w-4 h-4 ${withdrawalPolicy.fastTrackEligible ? 'text-sky-600' : 'text-slate-400'}`} />
                {withdrawalPolicy.fastTrackEligible ? 'Fast-Track Confiance Actif' : 'Traitement par Vagues'}
              </span>
              <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-slate-200">
                Score {withdrawalPolicy.trustScore}/100
              </span>
            </div>
            <p className="text-[11px] opacity-80">
              {withdrawalPolicy.fastTrackEligible
                ? `Retraits Mobile Money ≤ ${formatMoney(withdrawalPolicy.fastTrackMaxMinor, currency)} déclenchés automatiquement sans attente.`
                : `Atteignez un score de confiance ≥ ${withdrawalPolicy.fastTrackMinTrustScore}/100 pour débloquer le virement instantané Fast-Track.`}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2 text-slate-800">
            <div className="flex items-center justify-between gap-2">
              <span className="font-extrabold flex items-center gap-1.5">
                <Shield className="w-4 h-4 text-emerald-600" />
                Garantie SLA {withdrawalPolicy.slaHours}h max
              </span>
              <span className="text-[10px] font-mono font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                0 % frais si faute interne WhatsAds
              </span>
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              Prochaine vague programmée : <strong>{withdrawalPolicy.nextBatchWaveLabel}</strong>. Les demandes de paiement sont traitées sous <strong>24h ouvrées max</strong> (Fast-Track ou vagues). L’annulation à <strong>0 % des frais de retrait</strong> s’applique <em>exclusivement si le retard est de la faute directe de WhatsAds</em> (hors pannes externes opérateur Mobile Money/banque ou numéro erroné).
            </p>
            <div className="text-[10.5px] text-amber-900 bg-amber-50/80 border border-amber-200/80 rounded-xl px-2.5 py-1.5 leading-snug">
              <strong>Règle de paiement :</strong> Les paiements se feront <strong>uniquement pour les campagnes terminées et validées</strong>. Le délai de 24h peut être prolongé en cas de suspicion de fraude, trafic invalide ou constat d'activité illégale sous enquête de sécurité.
            </div>
          </div>
        </div>
      )}

      {/* Suivi des Retraits en Temps Réel (4 Étapes) */}
      {payoutTrackers.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <ArrowUpRight className="w-4 h-4 text-emerald-600" />
                Suivi des Retraits en Temps Réel (4 Étapes)
              </h4>
              <p className="text-[11px] text-slate-500">
                Suivez l’acheminement exact de chaque demande de virement vers votre compte Mobile Money.
              </p>
            </div>
            <span className="text-[11px] font-mono font-bold px-2.5 py-1 rounded-xl bg-slate-100 text-slate-700">
              {payoutTrackers.length} demande(s)
            </span>
          </div>

          <div className="space-y-3">
            {payoutTrackers.slice(0, 5).map((po) => {
              const steps = po.timelineSteps || [];
              const isProcessing = po.status === 'processing';
              const isFirstApproved = po.status === 'first_approved';
              const isCompleted = po.status === 'completed' || po.status === 'paid';
              const isRejected = po.status === 'rejected' || po.status === 'cancelled' || po.status === 'failed';
              return (
                <div key={po.id} className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-extrabold text-sm text-slate-900">
                        {formatMoney(po.net_minor, po.currency || currency)}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        net · {po.provider} ({po.destination_masked})
                      </span>
                      {(Number(po.fast_track || 0) === 1 || po.fast_track === true) && (
                        <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 border border-sky-200 text-[10px] font-bold">
                          Fast-Track
                        </span>
                      )}
                      {(Number(po.sla_late_waiver_applied || 0) === 1 || po.sla_late_waiver_applied === true) && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-bold">
                          Frais remboursés (SLA 24h)
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {isProcessing && (
                        <button
                          type="button"
                          disabled={refreshingPayoutId === po.id}
                          onClick={() => void handleRefreshPayoutStatus(po.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-[11px] font-bold text-slate-800"
                        >
                          <RefreshCw className={`w-3 h-3 ${refreshingPayoutId === po.id ? 'animate-spin' : ''}`} />
                          Actualiser le statut
                        </button>
                      )}
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                          isCompleted
                            ? 'bg-emerald-100 text-emerald-800'
                            : isRejected
                            ? 'bg-rose-100 text-rose-800'
                            : isProcessing
                            ? 'bg-indigo-100 text-indigo-800'
                            : isFirstApproved
                            ? 'bg-sky-100 text-sky-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {isCompleted
                          ? 'Reçu confirmé'
                          : po.status === 'rejected'
                          ? 'Rejetée — Restitué au solde'
                          : isRejected
                          ? 'Annulée / Échec — Restitué'
                          : isProcessing
                          ? 'Transmission opérateur'
                          : isFirstApproved
                          ? '1ère validation OK (2e contrôle)'
                          : po.batch_wave_label || 'En file sécurisée'}
                      </span>
                    </div>
                  </div>

                  {isRejected && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-900 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <div>
                        <strong>Motif officiel du rejet :</strong>{' '}
                        {po.rejection_reason || 'Demande non validée — montant intégral recrédité sur votre solde disponible.'}
                      </div>
                    </div>
                  )}

                  {steps.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-1">
                      {steps.map((st) => (
                        <div
                          key={st.step}
                          className={`rounded-xl border p-2.5 space-y-1 ${
                            st.status === 'done'
                              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                              : st.status === 'active'
                              ? 'bg-amber-50/80 border-amber-300 text-amber-950'
                              : st.status === 'failed'
                              ? 'bg-rose-50/80 border-rose-200 text-rose-950'
                              : 'bg-white border-slate-200 text-slate-500'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="font-bold text-[11px]">
                              {st.step}. {st.title}
                            </span>
                            {st.status === 'done' ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            ) : st.status === 'active' ? (
                              <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            ) : st.status === 'failed' ? (
                              <XCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                            ) : (
                              <span className="w-2 h-2 rounded-full bg-slate-300 shrink-0" />
                            )}
                          </div>
                          <div className="text-[10px] leading-snug opacity-90">{st.subtitle}</div>
                          {st.timestamp && (
                            <div className="text-[9px] font-mono opacity-70">{formatDateTime(st.timestamp)}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-amber-200 rounded-3xl p-5 space-y-3 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-600" />
              Prévisionnel Séquestre (Campagnes Terminées &amp; Validées)
            </h4>
            <span className="text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
              {escrowItems.length} en cours
            </span>
          </div>
          {escrowItems.length === 0 ? (
            <p className="text-xs text-slate-500">
              Aucun gain en cours de séquestre : les paiements s'effectuent uniquement pour les campagnes terminées et validées (revenus déjà disponibles pour retrait).
            </p>
          ) : (
            <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
              {escrowItems.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-amber-50/40 border border-amber-100 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 truncate">{item.campaign_title}</div>
                    <div className="text-[11px] text-slate-500">
                      Libération estimée :{' '}
                      <span className="font-mono font-semibold text-amber-800">
                        {item.estimatedEscrowReleaseAt
                          ? formatDateTime(item.estimatedEscrowReleaseAt)
                          : 'Sous 24h après preuve'}
                      </span>
                    </div>
                  </div>
                  <div className="font-mono font-extrabold text-amber-700 shrink-0">
                    +{formatMoney(item.allocated_budget_minor, item.currency || currency)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-emerald-200 rounded-3xl p-5 space-y-3 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                Retrait Automatique Hebdomadaire
              </h4>
              <p className="text-[11px] text-slate-500">
                Virement automatique vers votre méthode de paiement favorite dès que le seuil est atteint.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-800">
              <input
                type="checkbox"
                checked={autoEnabled}
                onChange={(e) => setAutoEnabled(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
              />
              <span>{autoEnabled ? 'Activé' : 'Inactif'}</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Jour du virement (18h00)
              </label>
              <select
                value={autoDay}
                onChange={(e) => setAutoDay(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white font-semibold"
              >
                <option value="friday">Vendredi (Recommandé · 18h)</option>
                <option value="monday">Lundi (18h)</option>
                <option value="wednesday">Mercredi (18h)</option>
                <option value="saturday">Samedi (18h)</option>
                <option value="sunday">Dimanche (18h)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Seuil minimum ({currency})
              </label>
              <input
                type="number"
                min={withdrawalPolicy?.effectiveMinMinor ?? 500}
                step={500}
                value={autoMinMinor}
                onChange={(e) => {
                  const minPolicy = withdrawalPolicy?.effectiveMinMinor ?? 500;
                  setAutoMinMinor(Math.max(minPolicy, Number(e.target.value || minPolicy)));
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
              />
            </div>
          </div>

          {lastAutoPayoutAt && (
            <div className="text-[11px] text-slate-500">
              Dernier virement automatique : <span className="font-mono font-semibold">{formatDateTime(lastAutoPayoutAt)}</span>
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              disabled={savingAutoPayout}
              onClick={handleSaveAutoPayout}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold transition-colors"
            >
              {savingAutoPayout ? 'Enregistrement...' : 'Enregistrer la règle'}
            </button>
            <button
              type="button"
              disabled={runningAutoPayout}
              onClick={handleRunAutoPayoutNow}
              className="px-4 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 disabled:opacity-60 text-slate-700 text-xs font-bold transition-colors"
            >
              {runningAutoPayout ? 'Exécution...' : 'Exécuter maintenant'}
            </button>
          </div>
        </div>
      </div>

      {/* SVG Time Series Chart for Publisher Daily Earnings */}
      {data?.timeSeries && data.timeSeries.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-emerald-600" />
                Évolution Chronologique des Gains ({data.timeSeries.length} points temporels)
              </h4>
              <p className="text-xs text-slate-500">
                Visualisez vos revenus journaliers générés par vos statuts WhatsApp et vos partages.
              </p>
            </div>

            <div className="flex items-center gap-3 text-xs font-semibold">
              <span className="flex items-center gap-1.5 text-emerald-700">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span> Gains ({currency})
              </span>
            </div>
          </div>

          {/* Bar Chart Representation */}
          <div className="h-48 w-full pt-2">
            <div className="w-full h-full flex items-end gap-1.5 sm:gap-2 justify-between">
              {data.timeSeries.map((item, idx) => {
                const maxVal = Math.max(...data.timeSeries.map((t) => t.earnedMinor), 500);
                const height = Math.max(6, Math.round((item.earnedMinor / maxVal) * 140));

                return (
                  <div key={idx} className="flex-1 flex flex-col items-center gap-1 group relative">
                    <div
                      style={{ height: `${height}px` }}
                      className="w-full max-w-[28px] rounded-t-lg bg-gradient-to-t from-emerald-600 to-teal-400 group-hover:from-emerald-500 group-hover:to-teal-300 transition-all shadow-xs"
                      title={`${item.date} : ${formatMoney(item.earnedMinor, currency)} (${item.viewsCount} vues)`}
                    />
                    <span className="text-[9px] font-mono text-slate-400 truncate max-w-full">
                      {item.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Channel Breakdown & Campaign Details Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Breakdown by Channel */}
        <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4">
          <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-emerald-600" />
            Répartition des Revenus par Canal
          </h4>
          <div className="space-y-3 text-xs">
            {data?.breakdownByChannel.map((ch) => (
              <div key={ch.channelKey} className="space-y-1">
                <div className="flex justify-between font-medium">
                  <span className="text-slate-800">{ch.channelLabel}</span>
                  <span className="font-mono text-slate-900 font-bold">
                    {formatMoney(ch.earnedMinor, currency)} ({ch.percentage}%)
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full"
                    style={{ width: `${Math.max(ch.percentage, 3)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Campaign Breakdown */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-3xl p-5 space-y-4">
          <h4 className="text-sm font-bold text-slate-900 flex items-center justify-between">
            <span className="flex items-center gap-2">
              <Award className="w-4 h-4 text-blue-600" />
              Campagnes Rémunérées Récentes
            </span>
            <span className="text-[11px] text-slate-400">
              {data?.breakdownByCampaign.length} annonces
            </span>
          </h4>

          {data?.breakdownByCampaign.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">Aucune campagne rémunérée sur cette période.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-400 font-semibold">
                    <th className="py-2 px-2.5">Campagne</th>
                    <th className="py-2 px-2.5">Modèle</th>
                    <th className="py-2 px-2.5">Rémunération</th>
                    <th className="py-2 px-2.5">Statut</th>
                    <th className="py-2 px-2.5 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {data?.breakdownByCampaign.map((c, idx) => (
                    <tr key={`${c.campaignId}-${idx}`} className="hover:bg-slate-50 transition-colors">
                      <td className="py-2.5 px-2.5 font-bold text-slate-900 max-w-xs truncate">{c.campaignTitle}</td>
                      <td className="py-2.5 px-2.5">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 font-mono text-[10px] text-slate-700">
                          {c.billingModel}
                        </span>
                      </td>
                      <td className="py-2.5 px-2.5 font-mono font-extrabold text-emerald-700">
                        +{formatMoney(c.earnedMinor, currency)}
                      </td>
                      <td className="py-2.5 px-2.5">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                          {c.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-2.5 text-right text-slate-400 text-[11px]">
                        {formatDateTime(c.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Detailed Ledger & Printable Receipt Generator */}
      <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <FileText className="w-4 h-4 text-slate-700" />
              Journal Détaillé des Écritures &amp; Reçus Numériques
            </h4>
            <p className="text-xs text-slate-500">
              Chaque crédit ou débit possède une référence infalsifiable. Vous pouvez imprimer votre reçu officiel pour chaque opération.
            </p>
          </div>
          <span className="text-xs font-mono font-bold px-3 py-1 bg-slate-100 text-slate-700 rounded-xl">
            {data?.detailedLedger.length} opérations enregistrées
          </span>
        </div>

        {data?.detailedLedger.length === 0 ? (
          <p className="text-xs text-slate-400 py-6 text-center">Aucune écriture comptable sur cette période.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-400 font-bold">
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Réf Reçu</th>
                  <th className="py-2.5 px-3">Libellé de l'Opération</th>
                  <th className="py-2.5 px-3">Sens</th>
                  <th className="py-2.5 px-3 text-right">Montant</th>
                  <th className="py-2.5 px-3 text-right">Reçu Officiel</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {data?.detailedLedger.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500">{formatDateTime(tx.createdAt)}</td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-emerald-800 font-bold">{tx.receiptId}</td>
                    <td className="py-2.5 px-3 text-slate-800 max-w-sm truncate">{tx.description}</td>
                    <td className="py-2.5 px-3">
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        tx.direction === 'CREDIT' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'
                      }`}>
                        {tx.direction === 'CREDIT' ? 'Crédit (+)' : 'Débit (-)'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono font-extrabold text-right">
                      <span className={tx.direction === 'CREDIT' ? 'text-emerald-700' : 'text-slate-800'}>
                        {tx.direction === 'CREDIT' ? '+' : '-'}
                        {formatMoney(tx.amountMinor, currency)}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => handlePrintReceipt(tx)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-700 text-[11px] font-bold transition-colors"
                      >
                        <Printer className="w-3.5 h-3.5" /> Reçu
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Digital Receipt Modal (Printable) */}
      {selectedReceipt && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-5 shadow-2xl border border-slate-200">
            <div className="border-b border-emerald-500/30 pb-4 text-center space-y-1">
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold uppercase">
                Reçu Électronique Certifié WhatsAds
              </span>
              <h3 className="text-base font-extrabold text-slate-900 mt-2">Justificatif de Paiement</h3>
              <p className="text-xs text-slate-500 font-mono">N° {selectedReceipt.receiptId}</p>
            </div>

            <div className="space-y-3 text-xs bg-slate-50 p-4 rounded-2xl border border-slate-200">
              <div className="flex justify-between">
                <span className="text-slate-500">Date &amp; Heure :</span>
                <span className="font-semibold text-slate-900">{formatDateTime(selectedReceipt.createdAt)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Motif :</span>
                <span className="font-semibold text-slate-900 max-w-[200px] text-right truncate">
                  {selectedReceipt.description}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Type de mouvement :</span>
                <span className="font-bold text-emerald-700">
                  {selectedReceipt.direction === 'CREDIT' ? 'Crédit versé sur compte' : 'Débit / Retrait'}
                </span>
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-200 text-sm font-extrabold">
                <span className="text-slate-900">Montant :</span>
                <span className="font-mono text-emerald-700">
                  {formatMoney(selectedReceipt.amountMinor, selectedReceipt.currency)}
                </span>
              </div>
            </div>

            <div className="text-[10px] text-slate-400 text-center leading-relaxed">
              Ce reçu atteste de la transaction enregistrée dans le Grand Livre infalsifiable du Groupe Genuis Box / WhatsAds.
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center justify-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" /> Imprimer
              </button>
              <button
                type="button"
                onClick={() => setSelectedReceipt(null)}
                className="flex-1 py-3 rounded-2xl border border-slate-300 hover:bg-slate-50 font-bold text-xs text-slate-700"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
