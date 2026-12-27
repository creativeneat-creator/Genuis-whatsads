import { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Landmark,
  TrendingUp,
  ArrowDownLeft,
  ArrowUpRight,
  DollarSign,
  Calendar,
  Download,
  Filter,
  CheckCircle,
  XCircle,
  Clock,
  ShieldCheck,
  RefreshCw,
  PieChart,
  BarChart3,
  Layers,
  CreditCard,
  Building2,
  FileText,
  AlertTriangle,
  Scale,
  Sparkles,
  ChevronRight,
  ExternalLink,
  Percent,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime, formatMoney } from '../lib/formatters.ts';
import type { FinancialPeriod, AdminFinancialOverview } from '../../server/modules/finance/analytics.service.ts';
import { SmartFilterBar, matchesSmartQuery } from './SmartFilterBar.tsx';

type FinancialSubTab =
  | 'overview'
  | 'turnover'
  | 'advertiser_deposits'
  | 'publisher_payouts'
  | 'campaigns_spent'
  | 'ledger_disputes';

export function AdminFinancialManagementPanel({
  onMessage,
  onError,
}: {
  onMessage: (msg: string) => void;
  onError: (err: string) => void;
}) {
  const [subTab, setSubTab] = useState<FinancialSubTab>('overview');
  const [period, setPeriod] = useState<FinancialPeriod>('30d');
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<AdminFinancialOverview | null>(null);

  // Search & filters for recent operations
  const [opSearch, setOpSearch] = useState('');
  const [opTypeFilter, setOpTypeFilter] = useState('ALL');

  // Payout action & anomaly state
  const [processingPayoutId, setProcessingPayoutId] = useState<string | null>(null);
  const [checkingPayoutStatusId, setCheckingPayoutStatusId] = useState<string | null>(null);
  const [acknowledgingAnomalyId, setAcknowledgingAnomalyId] = useState<string | null>(null);
  const [reconcilingWallets, setReconcilingWallets] = useState(false);
  const [pendingSlaAttribution, setPendingSlaAttribution] = useState<{
    payoutId: string;
    userFullName: string;
    amountMinor: number;
    currency: string;
    hoursElapsed: number;
    delayCause: 'internal' | 'external_operator' | 'recipient_error' | 'compliance_hold' | 'force_majeure';
  } | null>(null);
  const [rejectPayoutModal, setRejectPayoutModal] = useState<{
    payoutId: string;
    userFullName: string;
    amountMinor: number;
    currency: string;
    reason: string;
  } | null>(null);
  const [finKillswitches, setFinKillswitches] = useState<{
    killswitch_feexpay: boolean;
    killswitch_payouts: boolean;
    ledgerBalanced: boolean;
  } | null>(null);
  const [togglingCircuit, setTogglingCircuit] = useState(false);

  const fetchOverview = useCallback(async (p: FinancialPeriod = period) => {
    setLoading(true);
    try {
      const [res, emg] = await Promise.all([
        apiRequest<AdminFinancialOverview>(`/api/v1/finance/admin/overview?period=${p}`),
        apiRequest<{
          controls?: { killswitch_feexpay?: boolean; killswitch_payouts?: boolean };
          treasuryHealth?: { ledgerBalanced?: boolean };
        }>('/api/v1/admin/emergency-controls').catch(() => null),
      ]);
      setData(res);
      if (emg?.controls) {
        setFinKillswitches({
          killswitch_feexpay: Boolean(emg.controls.killswitch_feexpay),
          killswitch_payouts: Boolean(emg.controls.killswitch_payouts),
          ledgerBalanced: emg.treasuryHealth?.ledgerBalanced !== false,
        });
      }
    } catch (e: unknown) {
      onError(e instanceof Error ? e.message : 'Erreur chargement des finances.');
    } finally {
      setLoading(false);
    }
  }, [period, onError]);

  const toggleFinCircuit = async (field: 'killswitch_feexpay' | 'killswitch_payouts') => {
    if (!finKillswitches) return;
    setTogglingCircuit(true);
    const nextValue = !finKillswitches[field];
    try {
      await apiRequest('/api/v1/admin/emergency-controls', {
        method: 'PUT',
        body: { controls: { [field]: nextValue } },
      });
      setFinKillswitches((prev) => (prev ? { ...prev, [field]: nextValue } : prev));
      onMessage(
        field === 'killswitch_payouts'
          ? nextValue
            ? 'Retraits éditeurs & agences gelés.'
            : 'Retraits éditeurs & agences réactivés.'
          : nextValue
          ? 'Dépôts FeexPay gelés.'
          : 'Dépôts FeexPay réactivés.'
      );
    } catch (e: unknown) {
      onError(e instanceof Error ? e.message : 'Impossible de modifier le coupe-circuit financier.');
    } finally {
      setTogglingCircuit(false);
    }
  };

  useEffect(() => {
    fetchOverview(period);
  }, [period, fetchOverview]);

  // Handle payout decision
  const handleDecidePayout = async (
    payoutId: string,
    action: 'approve' | 'reject',
    delayCause?: 'internal' | 'external_operator' | 'recipient_error' | 'compliance_hold' | 'force_majeure',
    reason?: string
  ) => {
    if (action === 'reject' && (!reason || reason.trim().length < 3)) {
      onError('Un motif officiel de rejet (minimum 3 caractères) est obligatoire.');
      return;
    }
    setProcessingPayoutId(payoutId);
    try {
      const res = await apiRequest<{ status?: string; message?: string; slaLateWaiverApplied?: boolean }>(
        `/api/v1/finance/admin/payouts/${payoutId}/decide`,
        {
          method: 'POST',
          body: {
            action,
            ...(delayCause ? { delayCause } : {}),
            ...(reason ? { reason: reason.trim() } : {}),
          },
        }
      );
      setPendingSlaAttribution(null);
      setRejectPayoutModal(null);
      if (res?.status === 'first_approved') {
        onMessage(res.message || '1ère validation enregistrée — 2e administrateur requis pour le décaissement.');
      } else {
        onMessage(
          res?.message ||
            `Demande de retrait ${action === 'approve' ? 'validée avec succès' : 'rejetée et notifiée à l’éditeur'}.`
        );
      }
      fetchOverview();
    } catch (e: unknown) {
      onError(e instanceof Error ? e.message : 'Échec du traitement du retrait.');
    } finally {
      setProcessingPayoutId(null);
    }
  };

  const handleReconcileWallets = async () => {
    setReconcilingWallets(true);
    try {
      const res = await apiRequest<{
        ledgerBalanced: boolean;
        walletsChecked: number;
        walletsCorrected: number;
      }>('/api/v1/finance/admin/reconcile-wallets', { method: 'POST', body: {} });
      onMessage(
        res.walletsCorrected > 0
          ? `${res.walletsCorrected} portefeuille(s) resynchronisé(s) avec le Grand Livre (${res.walletsChecked} vérifiés).`
          : `Tous les portefeuilles (${res.walletsChecked}) sont parfaitement alignés avec le Grand Livre.`
      );
      fetchOverview();
    } catch (e: unknown) {
      onError(e instanceof Error ? e.message : 'Impossible de réconcilier les portefeuilles.');
    } finally {
      setReconcilingWallets(false);
    }
  };

  const handleCheckFeexPayStatus = async (payoutId: string) => {
    setCheckingPayoutStatusId(payoutId);
    try {
      const res = await apiRequest<{ status: string; providerStatus?: string; message?: string }>(
        `/api/v1/finance/payouts/${payoutId}/feexpay-status`
      );
      onMessage(res.message || `Statut FeexPay actualisé : ${res.status}${res.providerStatus ? ` (${res.providerStatus})` : ''}`);
      fetchOverview();
    } catch (e: unknown) {
      onError(e instanceof Error ? e.message : 'Impossible de vérifier le statut FeexPay.');
    } finally {
      setCheckingPayoutStatusId(null);
    }
  };

  const handleAcknowledgeAnomaly = async (alertId: string) => {
    setAcknowledgingAnomalyId(alertId);
    try {
      await apiRequest(`/api/v1/finance/admin/anomalies/${alertId}/acknowledge`, {
        method: 'POST',
      });
      onMessage('Anomalie de trésorerie acquittée.');
      fetchOverview();
    } catch (e: unknown) {
      onError(e instanceof Error ? e.message : "Impossible d'acquitter l'anomalie.");
    } finally {
      setAcknowledgingAnomalyId(null);
    }
  };

  // Filtered operations
  const filteredOperations = useMemo(() => {
    if (!data?.recentOperations) return [];
    return data.recentOperations.filter((op) => {
      if (opTypeFilter !== 'ALL' && op.type !== opTypeFilter) return false;
      return matchesSmartQuery(
        opSearch,
        op.userFullName,
        op.userEmail,
        op.description,
        op.service,
        op.methodOrProvider,
        op.status
      );
    });
  }, [data?.recentOperations, opSearch, opTypeFilter]);

  // Export financial statement to CSV (with formula-injection neutralization)
  const handleExportCSV = () => {
    if (!data) return;
    const csvCell = (raw: unknown): string => {
      const s = String(raw ?? '');
      const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${neutralized.replace(/"/g, '""')}"`;
    };
    const headers = ['ID', 'Date', 'Type', 'Utilisateur', 'Role', 'Service / Moyen', 'Montant', 'Devise', 'Statut', 'Description'];
    const rows = data.recentOperations.map((op) => [
      csvCell(op.id),
      csvCell(op.createdAt),
      csvCell(op.type),
      csvCell(op.userFullName),
      csvCell(op.userRole),
      csvCell(op.service || op.methodOrProvider),
      String(Number(op.amountMinor || 0)),
      csvCell(op.currency),
      csvCell(op.status),
      csvCell(op.description),
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `whatsads_rapport_financier_${period}_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onMessage('Rapport financier exporté au format CSV.');
  };

  if (loading && !data) {
    return (
      <div className="p-16 text-center text-xs text-slate-500 flex flex-col items-center justify-center gap-3">
        <RefreshCw className="w-6 h-6 text-emerald-600 animate-spin" />
        Chargement des données financières et consolidation du chiffre d'affaires...
      </div>
    );
  }

  const currency = data?.currency || 'XOF';
  const summary = data?.summary;
  const turnover = data?.turnoverMetrics;

  return (
    <div className="space-y-6">
      {finKillswitches &&
        (finKillswitches.killswitch_feexpay ||
          finKillswitches.killswitch_payouts ||
          !finKillswitches.ledgerBalanced) && (
          <div className="rounded-2xl border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/40 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5 text-rose-900 dark:text-rose-200">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <div className="font-bold">
                {!finKillswitches.ledgerBalanced && 'Anomalie détectée sur la balance du Grand Livre. '}
                {finKillswitches.killswitch_feexpay && 'Dépôts FeexPay gelés. '}
                {finKillswitches.killswitch_payouts && 'Retraits éditeurs/agences gelés.'}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {finKillswitches.killswitch_feexpay && (
                <button
                  type="button"
                  disabled={togglingCircuit}
                  onClick={() => void toggleFinCircuit('killswitch_feexpay')}
                  className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-700 font-bold text-rose-800 dark:text-rose-200 whitespace-nowrap"
                >
                  Réactiver FeexPay
                </button>
              )}
              {finKillswitches.killswitch_payouts && (
                <button
                  type="button"
                  disabled={togglingCircuit}
                  onClick={() => void toggleFinCircuit('killswitch_payouts')}
                  className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-700 font-bold text-rose-800 dark:text-rose-200 whitespace-nowrap"
                >
                  Réactiver Retraits
                </button>
              )}
            </div>
          </div>
        )}
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-950 via-slate-900 to-emerald-950 text-white rounded-3xl p-6 shadow-xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-400 shadow-inner">
              <Landmark className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-extrabold tracking-tight">Gestion Financière &amp; Chiffre d'Affaires</h2>
                <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 uppercase font-bold">
                  Comptabilité Double Entrée
                </span>
              </div>
              <p className="text-xs text-slate-300">
                Supervision intégrale des flux financiers : dépôts annonceurs, rémunérations éditeurs, campagnes vérifiées, marges réelles et chiffre d'affaires.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCSV}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs transition-colors border border-white/10 shadow-xs"
            >
              <Download className="w-3.5 h-3.5" />
              Exporter Relevé (CSV)
            </button>
            <button
              type="button"
              onClick={() => fetchOverview(period)}
              className="p-2.5 rounded-2xl bg-white/10 hover:bg-white/20 text-white transition-colors border border-white/10"
              title="Actualiser"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Global Period Selector Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/10 text-xs">
          <div className="flex items-center gap-1.5 text-slate-400 text-[11px] font-semibold">
            <Calendar className="w-3.5 h-3.5 text-emerald-400" /> Période d'analyse :
          </div>
          <div className="flex flex-wrap items-center gap-1 bg-white/5 p-1 rounded-2xl border border-white/10">
            {[
              { id: 'today', label: "Aujourd'hui" },
              { id: '7d', label: '7 Jours' },
              { id: '30d', label: '30 Jours' },
              { id: 'this_month', label: 'Ce Mois' },
              { id: 'quarter', label: 'Trimestre' },
              { id: 'year', label: 'Année' },
              { id: 'all', label: 'Tout' },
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

        {/* Sub-Tabs Navigation */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/10 text-xs">
          <button
            type="button"
            onClick={() => setSubTab('overview')}
            className={`px-3.5 py-2 rounded-xl font-bold transition-all flex items-center gap-1.5 ${
              subTab === 'overview'
                ? 'bg-white text-slate-900 shadow-md'
                : 'text-slate-300 hover:text-white hover:bg-white/10'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            1. Vue d'Ensemble &amp; Flux
          </button>

          <button
            type="button"
            onClick={() => setSubTab('turnover')}
            className={`px-3.5 py-2 rounded-xl font-bold transition-all flex items-center gap-1.5 ${
              subTab === 'turnover'
                ? 'bg-white text-slate-900 shadow-md'
                : 'text-slate-300 hover:text-white hover:bg-white/10'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
            2. Chiffre d'Affaires Réel (CA)
          </button>

          <button
            type="button"
            onClick={() => setSubTab('advertiser_deposits')}
            className={`px-3.5 py-2 rounded-xl font-bold transition-all flex items-center gap-1.5 ${
              subTab === 'advertiser_deposits'
                ? 'bg-white text-slate-900 shadow-md'
                : 'text-slate-300 hover:text-white hover:bg-white/10'
            }`}
          >
            <CreditCard className="w-3.5 h-3.5 text-blue-400" />
            3. Dépôts Annonceurs
          </button>

          <button
            type="button"
            onClick={() => setSubTab('publisher_payouts')}
            className={`px-3.5 py-2 rounded-xl font-bold transition-all flex items-center gap-1.5 ${
              subTab === 'publisher_payouts'
                ? 'bg-white text-slate-900 shadow-md'
                : 'text-slate-300 hover:text-white hover:bg-white/10'
            }`}
          >
            <ArrowUpRight className="w-3.5 h-3.5 text-rose-400" />
            4. Retraits Éditeurs ({summary?.publisherPayoutsPendingMinor ? '!' : '✓'})
          </button>

          <button
            type="button"
            onClick={() => setSubTab('campaigns_spent')}
            className={`px-3.5 py-2 rounded-xl font-bold transition-all flex items-center gap-1.5 ${
              subTab === 'campaigns_spent'
                ? 'bg-white text-slate-900 shadow-md'
                : 'text-slate-300 hover:text-white hover:bg-white/10'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
            5. Annonces Payées &amp; Séquestre
          </button>

          <button
            type="button"
            onClick={() => setSubTab('ledger_disputes')}
            className={`px-3.5 py-2 rounded-xl font-bold transition-all flex items-center gap-1.5 ${
              subTab === 'ledger_disputes'
                ? 'bg-white text-slate-900 shadow-md'
                : 'text-slate-300 hover:text-white hover:bg-white/10'
            }`}
          >
            <FileText className="w-3.5 h-3.5 text-slate-400" />
            6. Grand Livre &amp; Journal d'Audit
          </button>
        </div>
      </div>

      {/* KPI Cards Strip */}
      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3.5 text-xs">
          <div className="bg-white border border-slate-200 rounded-3xl p-4 space-y-1 shadow-xs">
            <span className="text-[11px] text-slate-500 font-medium">Volume d'Affaires (GMV)</span>
            <div className="text-base font-extrabold font-mono text-slate-900 tabular-nums">
              {formatMoney(summary.gmvMinor, currency)}
            </div>
            <div className="text-[10px] text-emerald-700 font-semibold">Flux totaux engagés</div>
          </div>

          <div className="bg-white border border-emerald-200 rounded-3xl p-4 space-y-1 shadow-xs bg-emerald-50/20">
            <span className="text-[11px] text-emerald-900 font-bold">Chiffre d'Affaires Brut</span>
            <div className="text-base font-extrabold font-mono text-emerald-700 tabular-nums">
              {formatMoney(summary.platformGrossRevenueMinor, currency)}
            </div>
            <div className="text-[10px] text-slate-500">Facturé sur campagnes réelles</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-3xl p-4 space-y-1 shadow-xs">
            <span className="text-[11px] text-slate-500 font-medium">Dépôts Annonceurs</span>
            <div className="text-base font-extrabold font-mono text-blue-700 tabular-nums">
              {formatMoney(summary.advertiserDepositsMinor, currency)}
            </div>
            <div className="text-[10px] text-slate-500">Recharges confirmées</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-3xl p-4 space-y-1 shadow-xs">
            <span className="text-[11px] text-slate-500 font-medium">Payé aux Éditeurs</span>
            <div className="text-base font-extrabold font-mono text-slate-900 tabular-nums">
              {formatMoney(summary.publisherPayoutsPaidMinor, currency)}
            </div>
            <div className="text-[10px] text-slate-500">Reversements décaissés</div>
          </div>

          <div className="bg-white border border-amber-200 rounded-3xl p-4 space-y-1 shadow-xs bg-amber-50/30">
            <span className="text-[11px] text-amber-900 font-bold">Séquestre Actif</span>
            <div className="text-base font-extrabold font-mono text-amber-700 tabular-nums">
              {formatMoney(summary.activeEscrowMinor, currency)}
            </div>
            <div className="text-[10px] text-amber-800 font-semibold">Fonds bloqués (en cours)</div>
          </div>

          <div className="bg-slate-950 text-white rounded-3xl p-4 space-y-1 shadow-md border border-slate-800">
            <span className="text-[11px] text-emerald-400 font-bold">Marge Nette WhatsAds</span>
            <div className="text-base font-extrabold font-mono text-white tabular-nums">
              {formatMoney(summary.platformNetMarginMinor, currency)}
            </div>
            <div className="text-[10px] text-emerald-400 font-mono">Take Rate : {summary.takeRatePercent}%</div>
          </div>
        </div>
      )}

      {/* Real-Time Treasury Anomaly Detector */}
      {data?.anomalies && (
        <div
          className={`rounded-3xl border p-4 sm:p-5 space-y-3 transition-colors ${
            data.anomalies.status === 'critical'
              ? 'bg-rose-50 dark:bg-rose-950/35 border-rose-300 dark:border-rose-700'
              : data.anomalies.status === 'warning'
              ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  data.anomalies.status === 'critical'
                    ? 'bg-rose-600 text-white'
                    : data.anomalies.status === 'warning'
                    ? 'bg-amber-500 text-white'
                    : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {data.anomalies.status === 'healthy' ? (
                  <ShieldCheck className="w-4 h-4" />
                ) : (
                  <AlertTriangle className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                    Détecteur d'Anomalies Trésorerie Temps Réel
                  </h3>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                      data.anomalies.status === 'critical'
                        ? 'bg-rose-600 text-white'
                        : data.anomalies.status === 'warning'
                        ? 'bg-amber-500 text-white'
                        : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                    }`}
                  >
                    {data.anomalies.status === 'critical'
                      ? 'CRITIQUE'
                      : data.anomalies.status === 'warning'
                      ? 'VIGILANCE'
                      : 'SAIN'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                  Grand Livre :{' '}
                  <strong>
                    {data.anomalies.ledgerBalanced
                      ? 'Équilibré (0 variance)'
                      : `${data.anomalies.ledgerVarianceCount} variance(s)`}
                  </strong>{' '}
                  · Retraits 1h :{' '}
                  <strong className="font-mono tabular-nums">
                    {data.anomalies.hourlyPayoutCount} ({formatMoney(data.anomalies.hourlyPayoutVolumeMinor, currency)})
                  </strong>{' '}
                  / seuil{' '}
                  <span className="font-mono tabular-nums">
                    {formatMoney(data.anomalies.hourlyThresholdMinor, currency)}
                  </span>
                </p>
              </div>
            </div>

            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              {data.anomalies.openAnomaliesCount} alerte(s) ouverte(s)
            </div>
          </div>

          {data.anomalies.anomalies.filter((a) => a.status === 'open').length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/60">
              {data.anomalies.anomalies
                .filter((a) => a.status === 'open')
                .slice(0, 4)
                .map((al) => {
                  const reasons = Array.isArray(al.details?.reasons)
                    ? (al.details.reasons as string[]).join(' · ')
                    : al.alertType;
                  return (
                    <div
                      key={al.id}
                      className="flex flex-wrap items-center justify-between gap-2 bg-white/90 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-700 rounded-2xl px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono uppercase ${
                              al.severity === 'critical'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {al.severity}
                          </span>
                          <span className="truncate">{al.alertType}</span>
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">{reasons}</div>
                      </div>
                      <button
                        type="button"
                        disabled={acknowledgingAnomalyId === al.id}
                        onClick={() => void handleAcknowledgeAnomaly(al.id)}
                        className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 text-white text-[11px] font-bold whitespace-nowrap"
                      >
                        {acknowledgingAnomalyId === al.id ? 'Traitement...' : 'Acquitter'}
                      </button>
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      )}

      {/* ========================================================= */}
      {/* SUB-TAB 1: VUE D'ENSEMBLE & FLUX                           */}
      {/* ========================================================= */}
      {subTab === 'overview' && data && (
        <div className="space-y-6">
          {/* Time Series Chart for Inflow / Outflow / Margin */}
          <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-emerald-600" />
                  Courbe Évolution des Flux Financiers ({data.timeSeries.length} points temporels)
                </h3>
                <p className="text-xs text-slate-500">
                  Comparaison en temps réel entre dépôts reçus, chiffre d'affaires exécuté et reversements éditeurs.
                </p>
              </div>

              <div className="flex items-center gap-3 text-xs font-semibold">
                <span className="flex items-center gap-1.5 text-blue-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-600"></span> Dépôts
                </span>
                <span className="flex items-center gap-1.5 text-emerald-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-600"></span> Chiffre d'Affaires
                </span>
                <span className="flex items-center gap-1.5 text-slate-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-800"></span> Reversements
                </span>
              </div>
            </div>

            {/* Custom Responsive SVG Chart */}
            <div className="h-64 w-full pt-4">
              {data.timeSeries.length > 0 ? (
                <div className="w-full h-full flex flex-col justify-between">
                  <div className="flex-1 flex items-end gap-1 sm:gap-2">
                    {data.timeSeries.map((item, idx) => {
                      const maxVal = Math.max(
                        ...data.timeSeries.map((t) => Math.max(t.depositsMinor, t.revenueMinor, t.payoutsMinor)),
                        1000
                      );
                      const depHeight = Math.max(4, Math.round((item.depositsMinor / maxVal) * 180));
                      const revHeight = Math.max(4, Math.round((item.revenueMinor / maxVal) * 180));
                      const poHeight = Math.max(4, Math.round((item.payoutsMinor / maxVal) * 180));

                      return (
                        <div key={idx} className="flex-1 flex flex-col items-center gap-1 group relative">
                          <div className="w-full flex items-end justify-center gap-0.5 sm:gap-1">
                            <div
                              style={{ height: `${depHeight}px` }}
                              className="w-1.5 sm:w-2 rounded-t bg-blue-500 transition-all group-hover:brightness-110"
                              title={`Dépôts : ${formatMoney(item.depositsMinor, currency)}`}
                            />
                            <div
                              style={{ height: `${revHeight}px` }}
                              className="w-1.5 sm:w-2.5 rounded-t bg-emerald-500 transition-all group-hover:brightness-110"
                              title={`Chiffre d'Affaires : ${formatMoney(item.revenueMinor, currency)}`}
                            />
                            <div
                              style={{ height: `${poHeight}px` }}
                              className="w-1.5 sm:w-2 rounded-t bg-slate-700 transition-all group-hover:brightness-110"
                              title={`Reversements : ${formatMoney(item.payoutsMinor, currency)}`}
                            />
                          </div>
                          <span className="text-[9px] font-mono text-slate-400 rotate-45 sm:rotate-0 mt-1 truncate">
                            {item.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="p-12 text-center text-xs text-slate-400">Aucune transaction sur cette période.</div>
              )}
            </div>
          </div>

          {/* Breakdowns Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {/* Par Service */}
            <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4">
              <h4 className="text-sm font-bold text-slate-900 flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-emerald-600" />
                  Répartition par Service
                </span>
                <span className="text-[11px] font-mono text-slate-400">Total 100%</span>
              </h4>
              <div className="space-y-3 text-xs">
                {data.breakdownByService.map((srv) => (
                  <div key={srv.serviceKey} className="space-y-1">
                    <div className="flex justify-between font-medium">
                      <span className="text-slate-800">{srv.serviceLabel}</span>
                      <span className="font-mono text-slate-900 font-bold">
                        {formatMoney(srv.volumeMinor, currency)} ({srv.percentage}%)
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full"
                        style={{ width: `${Math.max(srv.percentage, 3)}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[10px] text-slate-400">
                      <span>{srv.campaignsCount} campagnes</span>
                      <span>Marge : {formatMoney(srv.marginMinor, currency)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Par Modèle de Facturation */}
            <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4">
              <h4 className="text-sm font-bold text-slate-900 flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <Percent className="w-4 h-4 text-blue-600" />
                  Par Modèle Économique
                </span>
                <span className="text-[11px] font-mono text-slate-400">CPV/CPM/CPC...</span>
              </h4>
              <div className="space-y-3 text-xs">
                {data.breakdownByBillingModel.map((bm) => (
                  <div key={bm.modelKey} className="space-y-1">
                    <div className="flex justify-between font-medium">
                      <span className="text-slate-800">{bm.modelLabel}</span>
                      <span className="font-mono text-slate-900 font-bold">
                        {formatMoney(bm.volumeMinor, currency)} ({bm.percentage}%)
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full bg-blue-500 rounded-full"
                        style={{ width: `${Math.max(bm.percentage, 3)}%` }}
                      />
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {bm.count} campagnes exécutées sous ce modèle
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Par Pays */}
            <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4">
              <h4 className="text-sm font-bold text-slate-900 flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-amber-600" />
                  Répartition Géographique
                </span>
                <span className="text-[11px] font-mono text-slate-400">Zone CEDEAO/CEMAC</span>
              </h4>
              <div className="space-y-3 text-xs">
                {data.breakdownByCountry.map((geo) => (
                  <div key={geo.countryCode} className="space-y-1">
                    <div className="flex justify-between font-medium">
                      <span className="text-slate-800">
                        {geo.countryName} ({geo.countryCode})
                      </span>
                      <span className="font-mono text-slate-900 font-bold">
                        {formatMoney(geo.volumeMinor, currency)} ({geo.percentage}%)
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full bg-amber-500 rounded-full"
                        style={{ width: `${Math.max(geo.percentage, 3)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* SUB-TAB 2: CHIFFRE D'AFFAIRES RÉEL (CA)                   */}
      {/* ========================================================= */}
      {subTab === 'turnover' && data && turnover && (
        <div className="space-y-6">
          {/* Turnover High Impact Header */}
          <div className="bg-gradient-to-r from-emerald-950 to-slate-900 text-white rounded-3xl p-6 shadow-lg space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <span className="px-2.5 py-1 rounded-xl bg-emerald-500/20 text-emerald-300 font-bold text-xs uppercase tracking-wider">
                  Rapport du Chiffre d'Affaires WhatsAds
                </span>
                <h3 className="text-xl font-extrabold tracking-tight mt-1">
                  Chiffre d'Affaires Réel Consolidé : {formatMoney(turnover.monthRevenueMinor || summary?.platformGrossRevenueMinor || 0, currency)}
                </h3>
                <p className="text-xs text-slate-300">
                  Calculé sur les budgets consommés par les annonceurs et débloqués après validation contractuelle des diffusions.
                </p>
              </div>

              <div className="text-right">
                <div className="text-xs text-slate-400 font-medium">Marge Nette Plateforme</div>
                <div className="text-2xl font-extrabold font-mono text-emerald-400">
                  {formatMoney(summary?.platformNetMarginMinor || 0, currency)}
                </div>
                <div className="text-[11px] text-slate-400">Marge brute moyenne : {summary?.takeRatePercent}%</div>
              </div>
            </div>
          </div>

          {/* Multi-Period Performance Matrix */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-2">
              <span className="text-slate-500 font-medium text-[11px]">CA du Jour (Aujourd'hui)</span>
              <div className="text-lg font-extrabold font-mono text-slate-900">
                {formatMoney(turnover.todayRevenueMinor, currency)}
              </div>
              <p className="text-[11px] text-slate-400">Encaissements sur les 24 dernières heures.</p>
            </div>

            <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-2">
              <span className="text-slate-500 font-medium text-[11px]">CA 7 Derniers Jours</span>
              <div className="text-lg font-extrabold font-mono text-emerald-700 tabular-nums">
                {formatMoney(turnover.weekRevenueMinor, currency)}
              </div>
              <p className={`text-[11px] font-semibold tabular-nums ${turnover.growthPercentWoW >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                {turnover.growthPercentWoW >= 0 ? '+' : ''}{turnover.growthPercentWoW}% vs semaine précédente.
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-2">
              <span className="text-slate-500 font-medium text-[11px]">CA Mensuel en Cours</span>
              <div className="text-lg font-extrabold font-mono text-blue-700 tabular-nums">
                {formatMoney(turnover.monthRevenueMinor, currency)}
              </div>
              <p className={`text-[11px] font-semibold tabular-nums ${turnover.growthPercentMoM >= 0 ? 'text-blue-700' : 'text-rose-700'}`}>
                Variation MoM réelle : {turnover.growthPercentMoM >= 0 ? '+' : ''}{turnover.growthPercentMoM}%
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-2">
              <span className="text-slate-500 font-medium text-[11px]">Projection Annuelle (ARR)</span>
              <div className="text-lg font-extrabold font-mono text-purple-700 tabular-nums">
                {formatMoney(turnover.estimatedARRMinor, currency)}
              </div>
              <p className="text-[11px] text-slate-400">Basé sur un MRR récurrent de {formatMoney(turnover.estimatedMRRMinor, currency)}.</p>
            </div>
          </div>

          {/* Income Statement (Compte de Résultat Simplifié) */}
          {(() => {
            const grossRev = summary?.platformGrossRevenueMinor || 0;
            const netMargin = summary?.platformNetMarginMinor || 0;
            const gwFees = summary?.gatewayFeesMinor || 0;
            const netOperatingMinor = Math.max(0, netMargin - gwFees);
            const netOperatingPercent = grossRev > 0 ? ((netOperatingMinor / grossRev) * 100).toFixed(1) : '0.0';
            return (
              <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
                <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <DollarSign className="w-4 h-4 text-emerald-600" />
                  Compte d'Exploitation Analytique — Décomposition Financière Réelle
                </h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 font-bold">
                        <th className="py-2.5 px-3">Ligne Comptable</th>
                        <th className="py-2.5 px-3">Description &amp; Règle d'Imputation</th>
                        <th className="py-2.5 px-3 text-right">Montant Minor</th>
                        <th className="py-2.5 px-3 text-right">Montant Réel ({currency})</th>
                        <th className="py-2.5 px-3 text-right">% du CA Brut</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium">
                      <tr className="bg-emerald-50/30">
                        <td className="py-3 px-3 font-extrabold text-slate-900">1. Chiffre d'Affaires Brut (Facturation)</td>
                        <td className="py-3 px-3 text-slate-600">Total des budgets publicitaires exécutés et consommés</td>
                        <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-500">{grossRev}</td>
                        <td className="py-3 px-3 font-mono tabular-nums font-extrabold text-right text-emerald-800">
                          {formatMoney(grossRev, currency)}
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums font-bold text-right text-emerald-800">100.0%</td>
                      </tr>

                      <tr>
                        <td className="py-3 px-3 text-slate-800 pl-6">(-) Coût Direct des Ventes (Part Éditeurs)</td>
                        <td className="py-3 px-3 text-slate-500">Rémunérations créditées aux éditeurs et influenceurs validés (Grand Livre)</td>
                        <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-500">{summary?.cogsMinor || 0}</td>
                        <td className="py-3 px-3 font-mono tabular-nums text-right text-rose-700">
                          -{formatMoney(summary?.cogsMinor || 0, currency)}
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-600">
                          {summary?.cogsPercent ?? 0}%
                        </td>
                      </tr>

                      <tr className="bg-slate-50 font-bold">
                        <td className="py-3 px-3 text-slate-900">2. Marge Brute Opérationnelle (Commissions)</td>
                        <td className="py-3 px-3 text-slate-600">Revenu net conservé par WhatsAds dans le Grand Livre</td>
                        <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-500">{netMargin}</td>
                        <td className="py-3 px-3 font-mono tabular-nums font-extrabold text-right text-slate-900">
                          {formatMoney(netMargin, currency)}
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-900">
                          {summary?.takeRatePercent ?? 0}%
                        </td>
                      </tr>

                      <tr>
                        <td className="py-3 px-3 text-slate-800 pl-6">(-) Frais Passerelles &amp; Réseau Enregistrés</td>
                        <td className="py-3 px-3 text-slate-500">Écritures de frais passerelles et commissions de transfert enregistrées</td>
                        <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-500">{gwFees}</td>
                        <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-600">
                          -{formatMoney(gwFees, currency)}
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-500">
                          {summary?.gatewayFeesPercent ?? 0}%
                        </td>
                      </tr>

                      <tr className="bg-slate-900 text-white font-extrabold">
                        <td className="py-3 px-3 text-emerald-400">3. Résultat Net WhatsAds (Après Frais Enregistrés)</td>
                        <td className="py-3 px-3 text-slate-300">Solde net plateforme consolidé depuis les écritures du Grand Livre</td>
                        <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-400">{netOperatingMinor}</td>
                        <td className="py-3 px-3 font-mono tabular-nums text-right text-emerald-400 text-sm">
                          {formatMoney(netOperatingMinor, currency)}
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums text-right text-emerald-400">
                          {netOperatingPercent}%
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* ========================================================= */}
      {/* SUB-TAB 3: PAIEMENTS ANNONCEURS                           */}
      {/* ========================================================= */}
      {subTab === 'advertiser_deposits' && data && (
        <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-blue-600" />
                Paiements &amp; Dépôts des Annonceurs ({data.summary.advertiserDepositsMinor.toLocaleString()} {currency})
              </h3>
              <p className="text-xs text-slate-500">
                Liste exhaustive des recharges de portefeuille effectuées par les annonceurs via Mobile Money, cartes bancaires ou virements.
              </p>
            </div>
            <span className="px-3 py-1 bg-blue-50 text-blue-800 rounded-xl text-xs font-bold border border-blue-200">
              Total Dépôts Confirmés : {formatMoney(data.summary.advertiserDepositsMinor, currency)}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 font-bold">
                  <th className="py-2.5 px-3">Réf Transaction</th>
                  <th className="py-2.5 px-3">Annonceur</th>
                  <th className="py-2.5 px-3">Moyen / Passerelle</th>
                  <th className="py-2.5 px-3">Montant Encaissé</th>
                  <th className="py-2.5 px-3">Statut</th>
                  <th className="py-2.5 px-3 text-right">Date &amp; Heure</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.recentOperations
                  .filter((op) => op.type === 'DEPOSIT')
                  .map((dep) => (
                    <tr key={dep.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">{dep.id.slice(0, 10)}...</td>
                      <td className="py-2.5 px-3 font-bold text-slate-900">
                        {dep.userFullName} <span className="font-normal text-slate-400">({dep.userEmail})</span>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 font-semibold text-[11px]">
                          {dep.methodOrProvider}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono font-extrabold text-blue-800 text-xs">
                        +{formatMoney(dep.amountMinor, dep.currency)}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                          {dep.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-500 text-[11px]">
                        {formatDateTime(dep.createdAt)}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* SUB-TAB 4: PAIEMENTS ÉDITEURS (RETRAITS)                  */}
      {/* ========================================================= */}
      {subTab === 'publisher_payouts' && data && (
        <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <ArrowUpRight className="w-4 h-4 text-rose-600" />
                Paiements &amp; Retraits des Éditeurs (Payouts)
              </h3>
              <p className="text-xs text-slate-500">
                Double validation administrative requise pour tout décaissement vers Mobile Money ou compte bancaire.
              </p>
            </div>
            <div className="flex gap-2">
              <span className="px-3 py-1 bg-emerald-50 text-emerald-800 rounded-xl text-xs font-bold border border-emerald-200">
                Déjà Payé : {formatMoney(data.summary.publisherPayoutsPaidMinor, currency)}
              </span>
              <span className="px-3 py-1 bg-amber-50 text-amber-800 rounded-xl text-xs font-bold border border-amber-200">
                En Attente : {formatMoney(data.summary.publisherPayoutsPendingMinor, currency)}
              </span>
            </div>
          </div>

          {pendingSlaAttribution && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-amber-950">
                  Retrait &gt; 24h ({pendingSlaAttribution.hoursElapsed}h) — Attribution de la cause du délai pour {pendingSlaAttribution.userFullName}
                </div>
                <span className="font-mono font-bold text-amber-900">
                  {formatMoney(pendingSlaAttribution.amountMinor, pendingSlaAttribution.currency)}
                </span>
              </div>
              <p className="text-amber-900 leading-relaxed">
                Conformément à la règle SLA WhatsAds : l’annulation des frais (0 %) s’applique uniquement si le retard dépend de WhatsAds. En cas de cause externe indépendante de WhatsAds, les frais standards restent applicables.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {[
                  { id: 'internal', label: 'Retard interne WhatsAds (annuler les frais à 0 %)' },
                  { id: 'external_operator', label: 'Cause externe : panne / lenteur opérateur Mobile Money ou banque' },
                  { id: 'recipient_error', label: 'Cause externe : coordonnées bénéficiaire erronées / inactives' },
                  { id: 'compliance_hold', label: 'Cause externe : contrôle KYC / sécurité réglementaire' },
                  { id: 'force_majeure', label: 'Cause externe : force majeure réseau' },
                ].map((opt) => (
                  <label
                    key={opt.id}
                    className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer ${
                      pendingSlaAttribution.delayCause === opt.id
                        ? 'border-emerald-600 bg-white font-semibold text-slate-900'
                        : 'border-amber-200 bg-white/70 text-slate-700'
                    }`}
                  >
                    <input
                      type="radio"
                      name="slaDelayCause"
                      checked={pendingSlaAttribution.delayCause === opt.id}
                      onChange={() =>
                        setPendingSlaAttribution((prev) =>
                          prev ? { ...prev, delayCause: opt.id as typeof prev.delayCause } : null
                        )
                      }
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingSlaAttribution(null)}
                  className="px-3 py-1.5 rounded-xl border border-amber-300 bg-white text-slate-700 font-semibold"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={processingPayoutId === pendingSlaAttribution.payoutId}
                  onClick={() =>
                    void handleDecidePayout(
                      pendingSlaAttribution.payoutId,
                      'approve',
                      pendingSlaAttribution.delayCause
                    )
                  }
                  className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                >
                  Confirmer la validation
                </button>
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 font-bold">
                  <th className="py-2.5 px-3">Réf Retrait</th>
                  <th className="py-2.5 px-3">Éditeur Bénéficiaire</th>
                  <th className="py-2.5 px-3">Destination</th>
                  <th className="py-2.5 px-3">Montant Net</th>
                  <th className="py-2.5 px-3">Statut</th>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3 text-right">Actions Admin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data.payoutsQueue && data.payoutsQueue.length > 0
                  ? data.payoutsQueue
                  : data.recentOperations
                      .filter((op) => op.type === 'PAYOUT')
                      .map((op) => ({
                        id: op.id,
                        userId: '',
                        userFullName: op.userFullName,
                        userEmail: op.userEmail,
                        amountMinor: op.amountMinor,
                        feeMinor: 0,
                        netMinor: op.amountMinor,
                        currency: op.currency,
                        provider: op.methodOrProvider,
                        methodOrProvider: op.methodOrProvider,
                        destinationMasked: op.methodOrProvider,
                        requiresDualApproval: false,
                        firstApprovedBy: null,
                        secondApprovedBy: null,
                        rejectionReason: null,
                        fastTrack: false,
                        slaLateWaiverApplied: false,
                        slaDelayCause: null as string | null,
                        externalRef: null,
                        status: op.status,
                        createdAt: op.createdAt,
                        updatedAt: op.createdAt,
                      }))
                ).map((po) => {
                  const isPaidOrCompleted = po.status === 'paid' || po.status === 'completed';
                  const isRejected = po.status === 'rejected' || po.status === 'cancelled';
                  const isFirstApproved = po.status === 'first_approved';
                  const isProcessing = po.status === 'processing';
                  const canDecide = !isPaidOrCompleted && !isRejected && !isProcessing;
                  const elapsedHours = Math.max(
                    0,
                    Math.round((Date.now() - new Date(po.createdAt).getTime()) / (1000 * 60 * 60))
                  );
                  const isOverdue24h = canDecide && elapsedHours >= 24;
                  return (
                    <tr key={po.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">{po.id.slice(0, 10)}...</td>
                      <td className="py-2.5 px-3 font-bold text-slate-900">
                        {po.userFullName} <span className="font-normal text-slate-400">({po.userEmail})</span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">
                        {po.destinationMasked || po.methodOrProvider}
                        {po.requiresDualApproval && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-sans text-[10px] font-bold">
                            Double validation
                          </span>
                        )}
                        {po.fastTrack && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 font-sans text-[10px] font-bold">
                            Fast-Track
                          </span>
                        )}
                        {po.slaLateWaiverApplied && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-sans text-[10px] font-bold">
                            SLA 24h interne (0 frais)
                          </span>
                        )}
                        {po.slaDelayCause && !po.slaLateWaiverApplied && po.slaDelayCause !== 'internal' && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 font-sans text-[10px] font-bold">
                            Retard externe ({po.slaDelayCause})
                          </span>
                        )}
                        {po.externalRef && (
                          <div className="text-[10px] text-slate-400 mt-0.5">Réf : {po.externalRef}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-extrabold text-slate-900 tabular-nums">
                        {formatMoney(po.netMinor || po.amountMinor, po.currency)}
                      </td>
                      <td className="py-2.5 px-3 space-y-1">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold ${
                            isPaidOrCompleted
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
                          {isFirstApproved
                            ? '1ère validation OK — 2e admin requis'
                            : isProcessing
                            ? 'En cours opérateur (FeexPay)'
                            : isPaidOrCompleted
                            ? 'Versé (completed)'
                            : po.status}
                        </span>
                        {po.rejectionReason && (
                          <div className="text-[10px] text-rose-800 bg-rose-50 border border-rose-200 rounded-md px-2 py-0.5">
                            <strong>Motif :</strong> {po.rejectionReason}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500 text-[11px]">
                        {formatDateTime(po.createdAt)}
                        {isOverdue24h && (
                          <div className="text-[10px] text-amber-700 font-semibold">+{elapsedHours}h écoulées</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {canDecide ? (
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={processingPayoutId === po.id}
                              onClick={() => {
                                if (isOverdue24h) {
                                  setPendingSlaAttribution({
                                    payoutId: po.id,
                                    userFullName: po.userFullName,
                                    amountMinor: po.netMinor || po.amountMinor,
                                    currency: po.currency,
                                    hoursElapsed: elapsedHours,
                                    delayCause: 'external_operator',
                                  });
                                } else {
                                  void handleDecidePayout(po.id, 'approve', 'internal');
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px]"
                            >
                              {isFirstApproved ? '2e Validation' : 'Valider'}
                            </button>
                            <button
                              type="button"
                              disabled={processingPayoutId === po.id}
                              onClick={() =>
                                setRejectPayoutModal({
                                  payoutId: po.id,
                                  userFullName: po.userFullName,
                                  amountMinor: po.netMinor || po.amountMinor,
                                  currency: po.currency,
                                  reason: '',
                                })
                              }
                              className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px]"
                            >
                              Rejeter
                            </button>
                          </div>
                        ) : isProcessing ? (
                          <button
                            type="button"
                            disabled={checkingPayoutStatusId === po.id}
                            onClick={() => void handleCheckFeexPayStatus(po.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 font-bold text-[11px]"
                          >
                            <RefreshCw className={`w-3 h-3 ${checkingPayoutStatusId === po.id ? 'animate-spin' : ''}`} />
                            Vérifier statut
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400 font-semibold">Traité</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* SUB-TAB 5: ANNONCES PAYÉES & SÉQUESTRE                    */}
      {/* ========================================================= */}
      {subTab === 'campaigns_spent' && data && (
        <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                Annonces Vraiment Payées &amp; Séquestre Garanti
              </h3>
              <p className="text-xs text-slate-500">
                Suivi des budgets réellement consommés sur preuves de diffusion validées vs fonds restants en séquestre.
              </p>
            </div>
            <div className="flex gap-2">
              <span className="px-3 py-1 bg-emerald-50 text-emerald-800 rounded-xl text-xs font-bold border border-emerald-200">
                Consommé Réel : {formatMoney(data.summary.campaignSpendMinor, currency)}
              </span>
              <span className="px-3 py-1 bg-amber-50 text-amber-800 rounded-xl text-xs font-bold border border-amber-200">
                Séquestre Verrouillé : {formatMoney(data.summary.activeEscrowMinor, currency)}
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 font-bold">
                  <th className="py-2.5 px-3">Campagne</th>
                  <th className="py-2.5 px-3">Annonceur</th>
                  <th className="py-2.5 px-3">Canal / Modèle</th>
                  <th className="py-2.5 px-3">Budget Consommé</th>
                  <th className="py-2.5 px-3">Statut Campagne</th>
                  <th className="py-2.5 px-3 text-right">Date d'Exécution</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.recentOperations
                  .filter((op) => op.type === 'CAMPAIGN_PAYMENT')
                  .map((camp) => (
                    <tr key={camp.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-2.5 px-3 font-bold text-slate-900">{camp.description}</td>
                      <td className="py-2.5 px-3 text-slate-600">{camp.userFullName}</td>
                      <td className="py-2.5 px-3">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 font-mono text-[11px] text-slate-700">
                          {camp.service} · {camp.methodOrProvider}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono font-extrabold text-emerald-700">
                        {formatMoney(camp.amountMinor, camp.currency)}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                          {camp.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-500 text-[11px]">
                        {formatDateTime(camp.createdAt)}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* SUB-TAB 6: GRAND LIVRE & JOURNAL D'AUDIT                   */}
      {/* ========================================================= */}
      {subTab === 'ledger_disputes' && data && (
        <div className="space-y-6">
          {/* Double-Entry Ledger Reconciliation Card */}
          {data.ledgerReconciliation && (
            <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Scale className="w-4 h-4 text-emerald-600" />
                    Réconciliation Grand Livre (Double Entrée &amp; Portefeuilles)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Vérification stricte Débit = Crédit et alignement complet des soldes portefeuilles sur les écritures comptables.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-3 py-1 rounded-xl text-xs font-bold border ${
                      data.ledgerReconciliation.integrity.balanced
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-rose-50 text-rose-800 border-rose-200'
                    }`}
                  >
                    {data.ledgerReconciliation.integrity.balanced ? 'DEBIT = CREDIT (Équilibré)' : 'Déséquilibre Détecté'}
                  </span>
                  <span
                    className={`px-3 py-1 rounded-xl text-xs font-bold border ${
                      data.ledgerReconciliation.walletSyncBalanced
                        ? 'bg-blue-50 text-blue-800 border-blue-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {data.ledgerReconciliation.walletSyncBalanced
                      ? `${data.ledgerReconciliation.walletsCount} Wallets Synchronisés`
                      : `${data.ledgerReconciliation.driftedWalletsCount} Écart(s) Wallet`}
                  </span>
                  <button
                    type="button"
                    disabled={reconcilingWallets}
                    onClick={() => void handleReconcileWallets()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${reconcilingWallets ? 'animate-spin' : ''}`} />
                    {reconcilingWallets ? 'Réconciliation...' : 'Réconcilier les portefeuilles'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-1">
                  <div className="text-slate-500 font-medium">Total Débits / Crédits Grand Livre</div>
                  <div className="font-mono font-extrabold text-slate-900 tabular-nums">
                    {formatMoney(data.ledgerReconciliation.integrity.totalDebitsMinor, currency)} ={' '}
                    {formatMoney(data.ledgerReconciliation.integrity.totalCreditsMinor, currency)}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono">
                    {data.ledgerReconciliation.integrity.transactionCount} transaction(s) comptables
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-1">
                  <div className="text-slate-500 font-medium">Portefeuilles Annonceurs (Agrégat)</div>
                  <div className="font-mono font-bold text-slate-900 tabular-nums">
                    Dispo : {formatMoney(data.ledgerReconciliation.userWalletsSummary.advertiserAvailableMinor, currency)}
                  </div>
                  <div className="text-[11px] text-slate-600 font-mono tabular-nums">
                    Séquestre : {formatMoney(data.ledgerReconciliation.userWalletsSummary.advertiserReservedMinor, currency)} · Dépensé :{' '}
                    {formatMoney(data.ledgerReconciliation.userWalletsSummary.advertiserSpentMinor, currency)}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-1">
                  <div className="text-slate-500 font-medium">Portefeuilles Éditeurs (Agrégat)</div>
                  <div className="font-mono font-bold text-emerald-700 tabular-nums">
                    Dispo : {formatMoney(data.ledgerReconciliation.userWalletsSummary.publisherAvailableMinor, currency)}
                  </div>
                  <div className="text-[11px] text-slate-600 font-mono tabular-nums">
                    Attente : {formatMoney(data.ledgerReconciliation.userWalletsSummary.publisherPendingMinor, currency)} · Retrait réservé :{' '}
                    {formatMoney(data.ledgerReconciliation.userWalletsSummary.publisherReservedWithdrawalMinor, currency)} · Versé :{' '}
                    {formatMoney(data.ledgerReconciliation.userWalletsSummary.publisherPaidMinor, currency)}
                  </div>
                </div>
              </div>

              {data.ledgerReconciliation.platformWallets.length > 0 && (
                <div className="flex flex-wrap gap-3 text-xs">
                  {data.ledgerReconciliation.platformWallets.map((pw) => (
                    <div key={pw.id} className="rounded-xl border border-emerald-200 bg-emerald-50/40 px-3.5 py-2 font-mono">
                      <span className="font-bold text-emerald-900">Plateforme ({pw.currency}) : </span>
                      <span className="text-slate-800">
                        Commissions {formatMoney(pw.commissionsAvailableMinor, pw.currency)} · Frais {formatMoney(pw.feesReservedMinor, pw.currency)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {data.ledgerReconciliation.recentLedgerEntries.length > 0 && (
                <div className="overflow-x-auto border-t border-slate-100 pt-3">
                  <div className="text-xs font-bold text-slate-800 mb-2">
                    Dernières Écritures Comptables Double Entrée (ledger_entries)
                  </div>
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 font-bold">
                        <th className="py-2 px-2.5">Date</th>
                        <th className="py-2 px-2.5">Type / Réf</th>
                        <th className="py-2 px-2.5">Compte</th>
                        <th className="py-2 px-2.5">Bucket</th>
                        <th className="py-2 px-2.5">Sens</th>
                        <th className="py-2 px-2.5 text-right">Montant</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.ledgerReconciliation.recentLedgerEntries.slice(0, 15).map((entry) => (
                        <tr key={entry.id} className="hover:bg-slate-50">
                          <td className="py-2 px-2.5 font-mono text-[11px] text-slate-500">
                            {formatDateTime(entry.createdAt)}
                          </td>
                          <td className="py-2 px-2.5 font-semibold text-slate-900">
                            {entry.txType}
                            <div className="text-[10px] text-slate-400 truncate max-w-xs">{entry.description}</div>
                          </td>
                          <td className="py-2 px-2.5 text-slate-700">{entry.ownerName}</td>
                          <td className="py-2 px-2.5 font-mono text-[11px] text-slate-600">{entry.bucket}</td>
                          <td className="py-2 px-2.5">
                            <span
                              className={`px-2 py-0.5 rounded font-mono font-bold text-[10px] ${
                                entry.direction === 'CREDIT'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {entry.direction}
                            </span>
                          </td>
                          <td className="py-2 px-2.5 font-mono font-bold text-right tabular-nums text-slate-900">
                            {formatMoney(entry.amountMinor, entry.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-slate-700" />
                  Journal Général des Écritures &amp; Opérations Récentes
                </h3>
                <p className="text-xs text-slate-500">
                  Registre infalsifiable de toutes les écritures comptables enregistrées dans le système.
                </p>
              </div>
            </div>

          <SmartFilterBar
            query={opSearch}
            onQueryChange={setOpSearch}
            placeholder="Filtrer par nom, email, libellé, statut ou moyen..."
            facets={[
              {
                id: 'opType',
                label: 'Type d’opération',
                value: opTypeFilter,
                onChange: setOpTypeFilter,
                options: [
                  { value: 'ALL', label: 'Toutes les opérations' },
                  { value: 'DEPOSIT', label: 'Dépôts Annonceurs' },
                  { value: 'PAYOUT', label: 'Retraits Éditeurs' },
                  { value: 'CAMPAIGN_PAYMENT', label: 'Facturation Campagnes' },
                ],
              },
            ]}
            totalCount={data.recentOperations.length}
            filteredCount={filteredOperations.length}
            unitLabel="opération(s)"
            onReset={() => {
              setOpSearch('');
              setOpTypeFilter('ALL');
            }}
          />

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 font-bold">
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3">Utilisateur</th>
                  <th className="py-2.5 px-3">Détail Opération</th>
                  <th className="py-2.5 px-3">Moyen / Canal</th>
                  <th className="py-2.5 px-3 text-right">Montant</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredOperations.map((op, idx) => (
                  <tr key={`${op.type}-${op.id}-${idx}`} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2.5 px-3 text-slate-500 text-[11px] font-mono">{formatDateTime(op.createdAt)}</td>
                    <td className="py-2.5 px-3">
                      <span className={`px-2 py-0.5 rounded-md font-bold text-[10px] ${
                        op.direction === 'INFLOW'
                          ? 'bg-blue-100 text-blue-800'
                          : op.direction === 'OUTFLOW'
                          ? 'bg-rose-100 text-rose-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}>
                        {op.type}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-slate-900">
                      {op.userFullName} <span className="font-normal text-slate-400">({op.userRole})</span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 max-w-sm truncate" title={op.description}>
                      {op.description}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">{op.methodOrProvider}</td>
                    <td className="py-2.5 px-3 font-mono font-extrabold text-right">
                      <span className={op.direction === 'INFLOW' ? 'text-blue-700' : op.direction === 'OUTFLOW' ? 'text-rose-700' : 'text-slate-900'}>
                        {op.direction === 'INFLOW' ? '+' : op.direction === 'OUTFLOW' ? '-' : ''}
                        {formatMoney(op.amountMinor, op.currency)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </div>
        </div>
      )}

      {rejectPayoutModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-rose-200 max-w-md w-full p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h4 className="text-sm font-extrabold text-slate-900">
                  Rejeter le retrait de {rejectPayoutModal.userFullName}
                </h4>
                <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                  Montant : {formatMoney(rejectPayoutModal.amountMinor, rejectPayoutModal.currency)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRejectPayoutModal(null)}
                className="px-2 py-1 text-slate-400 hover:text-slate-700 font-bold"
              >
                ✕
              </button>
            </div>
            <p className="text-slate-600 leading-relaxed">
              <strong>Motif officiel obligatoire :</strong> il sera enregistré et envoyé par notification à l&apos;éditeur avec la restitution des fonds.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {[
                'Numéro Mobile Money / compte bénéficiaire invalide',
                'Campagne non terminée ou non validée',
                'Suspicion de fraude ou anomalie détectée',
                'Pénalité de désabonnement YouTube (< 30 jours)',
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() =>
                    setRejectPayoutModal((prev) => (prev ? { ...prev, reason: preset } : null))
                  }
                  className="px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-rose-50 hover:border-rose-200 text-[10px] font-semibold text-slate-700 text-left"
                >
                  {preset}
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              required
              value={rejectPayoutModal.reason}
              onChange={(e) =>
                setRejectPayoutModal((prev) => (prev ? { ...prev, reason: e.target.value } : null))
              }
              placeholder="Motif du rejet (minimum 3 caractères)..."
              className="w-full rounded-xl border border-slate-300 p-3 text-xs focus:outline-none focus:border-rose-500"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectPayoutModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 font-semibold text-slate-700"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={
                  processingPayoutId === rejectPayoutModal.payoutId ||
                  rejectPayoutModal.reason.trim().length < 3
                }
                onClick={() =>
                  void handleDecidePayout(
                    rejectPayoutModal.payoutId,
                    'reject',
                    undefined,
                    rejectPayoutModal.reason.trim()
                  )
                }
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold"
              >
                Confirmer le rejet
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
