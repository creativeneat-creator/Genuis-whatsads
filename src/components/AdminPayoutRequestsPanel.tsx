import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Banknote,
  CheckCircle2,
  Clock,
  Eye,
  Filter,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime, formatMoney } from '../lib/formatters.ts';

export type PayoutCategoryFilter = 'all' | 'requested' | 'received' | 'completed' | 'cancelled' | 'issue';

export interface AdminPayoutRequestRow {
  id: string;
  userId: string;
  publisherId: string | null;
  userFullName: string;
  userEmail: string;
  userPhone: string | null;
  kycStatus: string;
  trustScore: number;
  publisherTier: string;
  completedCampaignsCount: number;
  activeDisputesCount: number;
  fraudAlertsCount: number;
  youtubePenaltiesCount: number;
  provider: string;
  methodType: string;
  accountName: string | null;
  destinationMasked: string;
  amountMinor: number;
  feeMinor: number;
  netMinor: number;
  currency: string;
  status: string;
  category: 'requested' | 'received' | 'completed' | 'cancelled' | 'issue';
  requiresDualApproval: boolean;
  firstApprovedBy: string | null;
  secondApprovedBy: string | null;
  fastTrack: boolean;
  slaLateWaiverApplied: boolean;
  slaDelayCause: string | null;
  batchWaveLabel: string | null;
  externalRef: string | null;
  providerStatus: string | null;
  rejectionReason: string | null;
  elapsedHours: number;
  slaOverdue: boolean;
  hasIssue: boolean;
  issueReasons: string[];
  createdAt: string;
  updatedAt: string;
  processingStartedAt: string | null;
  completedAt: string | null;
}

interface AdminPayoutSummary {
  all: number;
  requested: number;
  received: number;
  completed: number;
  cancelled: number;
  issue: number;
  totalRequestedAmountMinor: number;
  totalCompletedAmountMinor: number;
}

type SlaDelayCause =
  | 'internal'
  | 'external_operator'
  | 'recipient_error'
  | 'compliance_hold'
  | 'force_majeure';

interface AdminPayoutRequestsPanelProps {
  onMessage?: (msg: string) => void;
  onError?: (err: string) => void;
}

const STATUS_TABS: Array<{ id: PayoutCategoryFilter; label: string; desc: string }> = [
  { id: 'all', label: 'Toutes', desc: 'Historique complet des demandes' },
  { id: 'requested', label: 'Demandées', desc: 'Nouvelles demandes en attente' },
  { id: 'received', label: 'Reçues / En cours', desc: '1ère validation ou transfert opérateur' },
  { id: 'completed', label: 'Traitées (Payées)', desc: 'Décaissements finalisés' },
  { id: 'cancelled', label: 'Annulées / Rejetées', desc: 'Demandes refusées ou annulées' },
  { id: 'issue', label: 'À problème', desc: 'SLA > 24h, fraude, litige ou échec' },
];

function getStatusDisplay(row: AdminPayoutRequestRow): {
  label: string;
  textClass: string;
  bgClass: string;
} {
  if (row.status === 'completed' || row.status === 'paid') {
    return {
      label: 'Traitée · Payée',
      textClass: 'text-emerald-800',
      bgClass: 'bg-emerald-50 border-emerald-200',
    };
  }
  if (row.status === 'cancelled') {
    return {
      label: 'Annulée',
      textClass: 'text-slate-700',
      bgClass: 'bg-slate-100 border-slate-200',
    };
  }
  if (row.status === 'rejected') {
    return {
      label: 'Rejetée',
      textClass: 'text-rose-800',
      bgClass: 'bg-rose-50 border-rose-200',
    };
  }
  if (row.status === 'failed' || (row.providerStatus && ['FAILED', 'ERROR', 'REJECTED'].includes(row.providerStatus.toUpperCase()))) {
    return {
      label: 'À problème (Passerelle)',
      textClass: 'text-rose-800',
      bgClass: 'bg-rose-50 border-rose-200',
    };
  }
  if (row.status === 'processing') {
    return {
      label: 'En cours opérateur',
      textClass: 'text-indigo-800',
      bgClass: 'bg-indigo-50 border-indigo-200',
    };
  }
  if (row.status === 'first_approved') {
    return {
      label: 'Reçue · 2e validation requise',
      textClass: 'text-sky-800',
      bgClass: 'bg-sky-50 border-sky-200',
    };
  }
  return {
    label: 'Demandée',
    textClass: 'text-amber-800',
    bgClass: 'bg-amber-50 border-amber-200',
  };
}

function getPipelineSteps(row: AdminPayoutRequestRow) {
  const isCompleted = row.status === 'completed' || row.status === 'paid';
  const isCancelled = row.status === 'cancelled' || row.status === 'rejected';
  const isProcessing = row.status === 'processing';
  const isFirstApproved = row.status === 'first_approved';
  const hasEndError = isCancelled || row.status === 'failed';

  const step1Done = true; // Demandé
  const step2Done = isFirstApproved || isProcessing || isCompleted; // Reçu / Audit
  const step3Done = isProcessing || isCompleted; // Opérateur
  const step4Done = isCompleted; // Traité

  return [
    { key: 'req', label: 'Demandé', done: step1Done, current: row.status === 'requested', error: false },
    { key: 'rec', label: 'Reçu & Audit', done: step2Done, current: isFirstApproved, error: false },
    { key: 'ope', label: 'Opérateur', done: step3Done, current: isProcessing, error: row.status === 'failed' },
    {
      key: 'end',
      label: isCancelled ? (row.status === 'cancelled' ? 'Annulé' : 'Rejeté') : row.status === 'failed' ? 'Problème' : 'Traité',
      done: step4Done,
      current: isCompleted || hasEndError,
      error: hasEndError,
    },
  ];
}

export function AdminPayoutRequestsPanel({ onMessage, onError }: AdminPayoutRequestsPanelProps) {
  const [payouts, setPayouts] = useState<AdminPayoutRequestRow[]>([]);
  const [summary, setSummary] = useState<AdminPayoutSummary>({
    all: 0,
    requested: 0,
    received: 0,
    completed: 0,
    cancelled: 0,
    issue: 0,
    totalRequestedAmountMinor: 0,
    totalCompletedAmountMinor: 0,
  });
  const [loading, setLoading] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState<PayoutCategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [providerFilter, setProviderFilter] = useState('ALL');
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [checkingStatusId, setCheckingStatusId] = useState<string | null>(null);
  const [selectedPayout, setSelectedPayout] = useState<AdminPayoutRequestRow | null>(null);

  const [rejectModal, setRejectModal] = useState<{
    payout: AdminPayoutRequestRow;
    reason: string;
  } | null>(null);

  const [slaAttributionModal, setSlaAttributionModal] = useState<{
    payout: AdminPayoutRequestRow;
    delayCause: SlaDelayCause;
  } | null>(null);

  const loadPayouts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{
        payouts: AdminPayoutRequestRow[];
        summary: AdminPayoutSummary;
      }>('/api/v1/finance/admin/payouts');
      setPayouts(res.payouts || []);
      if (res.summary) setSummary(res.summary);
    } catch (e: unknown) {
      onError?.(e instanceof Error ? e.message : 'Impossible de charger les demandes de paiement.');
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    void loadPayouts();
  }, [loadPayouts]);

  const providers = useMemo(
    () => Array.from(new Set(payouts.map((p) => p.provider).filter(Boolean))).sort(),
    [payouts]
  );

  const visiblePayouts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return payouts.filter((p) => {
      if (categoryFilter === 'requested' && p.category !== 'requested') return false;
      if (categoryFilter === 'received' && p.category !== 'received') return false;
      if (categoryFilter === 'completed' && p.category !== 'completed') return false;
      if (categoryFilter === 'cancelled' && p.category !== 'cancelled') return false;
      if (categoryFilter === 'issue' && !p.hasIssue) return false;
      if (providerFilter !== 'ALL' && p.provider !== providerFilter) return false;
      if (q) {
        const hay = `${p.id} ${p.userFullName} ${p.userEmail} ${p.provider} ${p.destinationMasked} ${p.externalRef || ''} ${p.status} ${p.issueReasons.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [payouts, categoryFilter, providerFilter, searchQuery]);

  const handleDecide = async (
    payoutId: string,
    action: 'approve' | 'reject',
    options?: { reason?: string; delayCause?: SlaDelayCause }
  ) => {
    setProcessingId(payoutId);
    try {
      const res = await apiRequest<{ status?: string; message?: string }>(`/api/v1/finance/admin/payouts/${payoutId}/decide`, {
        method: 'POST',
        body: {
          action,
          ...(options?.reason ? { reason: options.reason } : {}),
          ...(options?.delayCause ? { delayCause: options.delayCause } : {}),
        },
      });
      setRejectModal(null);
      setSlaAttributionModal(null);
      setSelectedPayout(null);
      onMessage?.(
        res.message ||
          (action === 'approve'
            ? 'Demande de paiement validée avec succès.'
            : 'Demande de paiement rejetée et solde restitué à l’éditeur.')
      );
      await loadPayouts();
    } catch (e: unknown) {
      onError?.(e instanceof Error ? e.message : 'Erreur lors de la décision sur la demande.');
    } finally {
      setProcessingId(null);
    }
  };

  const handleCheckFeexPayStatus = async (payoutId: string) => {
    setCheckingStatusId(payoutId);
    try {
      const res = await apiRequest<{ status: string; providerStatus?: string; message?: string }>(
        `/api/v1/finance/payouts/${payoutId}/feexpay-status`
      );
      onMessage?.(
        res.message ||
          `Statut opérateur synchronisé : ${res.status}${res.providerStatus ? ` (${res.providerStatus})` : ''}`
      );
      await loadPayouts();
    } catch (e: unknown) {
      onError?.(e instanceof Error ? e.message : 'Impossible de vérifier le statut passerelle.');
    } finally {
      setCheckingStatusId(null);
    }
  };

  const complianceRatePercent =
    summary.all > 0 ? Math.max(0, Math.round(((summary.all - summary.issue) / summary.all) * 100)) : 100;

  return (
    <div className="space-y-6">
      {/* Executive Header */}
      <div className="bg-slate-950 text-white rounded-3xl p-5 sm:p-6 border border-slate-800 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-400">
              <Banknote className="w-4 h-4" />
              <span>Centre de Pilotage des Décaissements Éditeurs</span>
            </div>
            <h3 className="text-lg sm:text-xl font-extrabold">
              Demandes de Paiement, Suivi SLA 24h &amp; Contrôle Anti-Fraude
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Paiements versés uniquement sur les campagnes terminées et validées. Le remboursement à 0 % de frais s&apos;applique exclusivement si un retard &gt; 24h relève d&apos;une faute interne WhatsAds — les vérifications fraude, pénalités de désabonnement YouTube (30j) ou incidents opérateur restent prioritaires.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadPayouts()}
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-slate-100 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualiser
          </button>
        </div>

        {/* KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4">
            <div className="text-slate-400 flex items-center justify-between">
              <span>À traiter (Demandées + Reçues)</span>
              <Clock className="w-4 h-4 text-amber-400" />
            </div>
            <div className="text-xl font-extrabold font-mono tabular-nums text-white mt-1.5">
              {formatMoney(summary.totalRequestedAmountMinor, 'XOF')}
            </div>
            <div className="text-[11px] text-slate-400 mt-1 font-mono tabular-nums">
              {summary.requested} demandée(s) · {summary.received} en cours
            </div>
          </div>

          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4">
            <div className="text-slate-400 flex items-center justify-between">
              <span>Demandes à problème</span>
              <AlertTriangle className="w-4 h-4 text-rose-400" />
            </div>
            <div className="text-xl font-extrabold font-mono tabular-nums text-rose-300 mt-1.5">
              {summary.issue}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              SLA &gt; 24h, fraude, litige ou échec opérateur
            </div>
          </div>

          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4">
            <div className="text-slate-400 flex items-center justify-between">
              <span>Total traité &amp; versé</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-400 mt-1.5">
              {formatMoney(summary.totalCompletedAmountMinor, 'XOF')}
            </div>
            <div className="text-[11px] text-slate-400 mt-1 font-mono tabular-nums">
              {summary.completed} décaissement(s) finalisé(s)
            </div>
          </div>

          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4">
            <div className="text-slate-400 flex items-center justify-between">
              <span>Conformité sans anomalie</span>
              <ShieldCheck className="w-4 h-4 text-sky-400" />
            </div>
            <div className="text-xl font-extrabold font-mono tabular-nums text-sky-300 mt-1.5">
              {complianceRatePercent}%
            </div>
            <div className="text-[11px] text-slate-400 mt-1 font-mono tabular-nums">
              {summary.cancelled} annulée(s) / rejetée(s) sur {summary.all}
            </div>
          </div>
        </div>
      </div>

      {/* Category Filter Tabs + Search */}
      <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap gap-2">
          {STATUS_TABS.map((t) => {
            const count = summary[t.id];
            const active = categoryFilter === t.id;
            const isIssue = t.id === 'issue';
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setCategoryFilter(t.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
                  active
                    ? isIssue
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-slate-900 text-white border-slate-900'
                    : isIssue && count > 0
                    ? 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
                title={t.desc}
              >
                <span>{t.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-white text-slate-700 border border-slate-200'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher par éditeur, email, référence, numéro masqué ou motif d'anomalie..."
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-emerald-600"
            />
          </div>
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-slate-400 shrink-0" />
            <select
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value)}
              className="h-10 px-3 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
            >
              <option value="ALL">Tous opérateurs</option>
              {providers.map((prov) => (
                <option key={prov} value={prov}>
                  {prov}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Payout Requests Table */}
        {loading && payouts.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
            <RefreshCw className="w-5 h-5 text-emerald-600 animate-spin" />
            Chargement des demandes de paiement éditeurs...
          </div>
        ) : visiblePayouts.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-2xl">
            Aucune demande de paiement ne correspond à ces filtres.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="py-3 px-3 font-bold">Demande &amp; SLA</th>
                  <th className="py-3 px-3 font-bold">Éditeur &amp; Éligibilité</th>
                  <th className="py-3 px-3 font-bold">Pipeline 4 étapes</th>
                  <th className="py-3 px-3 font-bold text-right">Montant Net</th>
                  <th className="py-3 px-3 font-bold">Statut &amp; Alertes</th>
                  <th className="py-3 px-3 font-bold text-right">Actions Admin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visiblePayouts.map((row) => {
                  const statusMeta = getStatusDisplay(row);
                  const steps = getPipelineSteps(row);
                  const canDecide = !['completed', 'paid', 'rejected', 'cancelled', 'processing'].includes(row.status);
                  const canSyncGateway = row.status === 'processing' || Boolean(row.externalRef);

                  return (
                    <tr key={row.id} className="hover:bg-slate-50/80 transition-colors align-top">
                      <td className="py-3 px-3 space-y-1">
                        <div className="font-mono font-bold text-slate-900">#{row.id.slice(0, 8)}</div>
                        <div className="text-[11px] text-slate-500">{formatDateTime(row.createdAt)}</div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                          {row.fastTrack && (
                            <span className="inline-flex items-center gap-0.5 text-sky-700 font-bold">
                              <Zap className="w-3 h-3" /> Fast-Track
                            </span>
                          )}
                          {row.batchWaveLabel && <span className="text-slate-500">{row.batchWaveLabel}</span>}
                          <span
                            className={`font-bold ${
                              row.slaOverdue ? 'text-rose-700' : row.elapsedHours >= 18 ? 'text-amber-700' : 'text-slate-500'
                            }`}
                          >
                            {row.elapsedHours}h / 24h
                          </span>
                        </div>
                      </td>

                      <td className="py-3 px-3 space-y-1">
                        <div className="font-bold text-slate-900">{row.userFullName}</div>
                        <div className="text-[11px] text-slate-500">{row.userEmail}</div>
                        <div className="text-[11px] text-slate-600 font-mono">
                          {row.provider} · {row.destinationMasked}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          Confiance {row.trustScore}/100 · KYC {row.kycStatus} · {row.completedCampaignsCount} camp. terminée(s)
                        </div>
                      </td>

                      <td className="py-3 px-3">
                        <div className="flex items-center gap-1">
                          {steps.map((st, idx) => (
                            <div key={st.key} className="flex items-center gap-1">
                              <div
                                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                                  st.error
                                    ? 'bg-rose-50 text-rose-800 border-rose-200'
                                    : st.done
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : st.current
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-slate-50 text-slate-400 border-slate-200'
                                }`}
                              >
                                {st.label}
                              </div>
                              {idx < steps.length - 1 && <span className="text-slate-300">→</span>}
                            </div>
                          ))}
                        </div>
                        {row.requiresDualApproval && (
                          <div className="text-[10px] text-indigo-700 font-semibold mt-1">
                            Double validation admin requise
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums space-y-0.5">
                        <div className="text-sm font-extrabold text-slate-900">
                          {formatMoney(row.netMinor || row.amountMinor, row.currency)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          Brut {formatMoney(row.amountMinor, row.currency)} · Frais {formatMoney(row.feeMinor, row.currency)}
                        </div>
                        {row.slaLateWaiverApplied && (
                          <div className="text-[10px] font-bold text-emerald-700">0 % frais (retard interne)</div>
                        )}
                      </td>

                      <td className="py-3 px-3 space-y-1.5">
                        <span className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-bold border ${statusMeta.bgClass} ${statusMeta.textClass}`}>
                          {statusMeta.label}
                        </span>
                        {row.rejectionReason && (row.status === 'rejected' || row.status === 'cancelled') && (
                          <div className="rounded-lg bg-rose-50 border border-rose-200 px-2 py-1 text-[10px] text-rose-900 leading-snug">
                            <strong>Motif :</strong> {row.rejectionReason}
                          </div>
                        )}
                        {row.hasIssue && row.issueReasons.length > 0 && (
                          <div className="space-y-0.5">
                            {row.issueReasons.map((reason, idx) => (
                              <div key={idx} className="text-[10px] text-rose-700 font-semibold flex items-start gap-1">
                                <ShieldAlert className="w-3 h-3 shrink-0 mt-0.5" />
                                <span>{reason}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedPayout(row)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-[11px]"
                          >
                            <Eye className="w-3.5 h-3.5" /> Détails
                          </button>

                          {canSyncGateway && (
                            <button
                              type="button"
                              disabled={checkingStatusId === row.id}
                              onClick={() => void handleCheckFeexPayStatus(row.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-semibold text-[11px] disabled:opacity-50"
                            >
                              <RefreshCw className={`w-3 h-3 ${checkingStatusId === row.id ? 'animate-spin' : ''}`} />
                              Opérateur
                            </button>
                          )}

                          {canDecide && (
                            <>
                              <button
                                type="button"
                                disabled={processingId === row.id}
                                onClick={() => {
                                  if (row.slaOverdue) {
                                    setSlaAttributionModal({
                                      payout: row,
                                      delayCause: 'external_operator',
                                    });
                                  } else {
                                    void handleDecide(row.id, 'approve', { delayCause: 'internal' });
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] disabled:opacity-50"
                              >
                                <ArrowUpRight className="w-3.5 h-3.5" />
                                {row.status === 'first_approved' ? '2e Validation' : 'Approuver'}
                              </button>
                              <button
                                type="button"
                                disabled={processingId === row.id}
                                onClick={() => setRejectModal({ payout: row, reason: '' })}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] disabled:opacity-50"
                              >
                                <XCircle className="w-3.5 h-3.5" /> Rejeter
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Inspection Detail Modal */}
      {selectedPayout && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-slate-200 max-w-2xl w-full p-6 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto text-xs">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <div className="text-[11px] font-mono text-slate-500">Demande #{selectedPayout.id}</div>
                <h4 className="text-base font-extrabold text-slate-900 mt-0.5">
                  Audit Décaissement — {selectedPayout.userFullName}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPayout(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-2xl border border-slate-200 p-3.5 space-y-1.5">
                <div className="font-bold text-slate-900">Profil &amp; Sécurité Éditeur</div>
                <div className="text-slate-600">Email : {selectedPayout.userEmail}</div>
                <div className="text-slate-600">Téléphone : {selectedPayout.userPhone || 'Non renseigné'}</div>
                <div className="text-slate-600">Trust Score : <strong>{selectedPayout.trustScore}/100</strong></div>
                <div className="text-slate-600">KYC : <strong>{selectedPayout.kycStatus}</strong></div>
                <div className="text-slate-600">
                  Campagnes terminées &amp; validées : <strong>{selectedPayout.completedCampaignsCount}</strong>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 p-3.5 space-y-1.5 font-mono tabular-nums">
                <div className="font-sans font-bold text-slate-900">Détails Financiers</div>
                <div>Montant brut : {formatMoney(selectedPayout.amountMinor, selectedPayout.currency)}</div>
                <div>Frais : {formatMoney(selectedPayout.feeMinor, selectedPayout.currency)}</div>
                <div className="text-sm font-extrabold text-emerald-700">
                  Net à verser : {formatMoney(selectedPayout.netMinor || selectedPayout.amountMinor, selectedPayout.currency)}
                </div>
                <div className="text-slate-600 font-sans">
                  Opérateur : {selectedPayout.provider} ({selectedPayout.destinationMasked})
                </div>
                {selectedPayout.accountName && (
                  <div className="text-slate-600 font-sans">Titulaire : {selectedPayout.accountName}</div>
                )}
                {selectedPayout.externalRef && <div className="text-[11px]">Réf. opérateur : {selectedPayout.externalRef}</div>}
              </div>
            </div>

            {selectedPayout.rejectionReason && (
              <div className="rounded-2xl border border-rose-300 bg-rose-50 p-3.5 text-rose-950 space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <XCircle className="w-4 h-4 text-rose-600" />
                  Motif officiel du rejet transmis à l&apos;éditeur
                </div>
                <p className="text-xs leading-relaxed">{selectedPayout.rejectionReason}</p>
              </div>
            )}

            {(selectedPayout.hasIssue || selectedPayout.youtubePenaltiesCount > 0 || selectedPayout.fraudAlertsCount > 0) && (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 space-y-1.5 text-rose-900">
                <div className="font-bold flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 text-rose-600" />
                  Signaux de vigilance détectés
                </div>
                <ul className="list-disc pl-5 space-y-1 text-[11px]">
                  {selectedPayout.issueReasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
                <p className="text-[11px] text-rose-800 pt-1">
                  Note : En cas de suspicion de fraude, de constat d&apos;activité illégale ou de désabonnement YouTube &lt; 30 jours, le délai maximal de 24h est suspendu le temps de la vérification.
                </p>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setSelectedPayout(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-semibold hover:bg-slate-50"
              >
                Fermer
              </button>
              {!['completed', 'paid', 'rejected', 'cancelled', 'processing'].includes(selectedPayout.status) && (
                <>
                  <button
                    type="button"
                    disabled={processingId === selectedPayout.id}
                    onClick={() => {
                      setRejectModal({ payout: selectedPayout, reason: '' });
                    }}
                    className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold"
                  >
                    Rejeter la demande
                  </button>
                  <button
                    type="button"
                    disabled={processingId === selectedPayout.id}
                    onClick={() => {
                      if (selectedPayout.slaOverdue) {
                        setSlaAttributionModal({ payout: selectedPayout, delayCause: 'external_operator' });
                      } else {
                        void handleDecide(selectedPayout.id, 'approve', { delayCause: 'internal' });
                      }
                    }}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                  >
                    {selectedPayout.status === 'first_approved' ? 'Confirmer 2e Validation' : 'Approuver le paiement'}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SLA 24h Delay Attribution Modal */}
      {slaAttributionModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-amber-300 max-w-lg w-full p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-amber-700 font-bold">
                  Retrait &gt; 24h ({slaAttributionModal.payout.elapsedHours}h) — {slaAttributionModal.payout.userFullName}
                </div>
                <h4 className="text-sm font-extrabold text-slate-900 mt-0.5">
                  Attribution obligatoire de la cause du dépassement SLA
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setSlaAttributionModal(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-600 leading-relaxed">
              Les 0 % de frais de retrait s&apos;appliquent uniquement lorsque le retard provient d&apos;une faute interne WhatsAds. Si le dépassement vient d&apos;un contrôle fraude, d&apos;une panne opérateur ou d&apos;une erreur bénéficiaire, les frais standards restent dus.
            </p>
            <div className="space-y-2">
              {(
                [
                  { id: 'internal', label: 'Faute / retard interne WhatsAds → Appliquer 0 % de frais' },
                  { id: 'compliance_hold', label: 'Contrôle anti-fraude / activité suspecte détectée (délai étendu)' },
                  { id: 'external_operator', label: 'Cause externe : panne ou latence opérateur Mobile Money' },
                  { id: 'recipient_error', label: 'Cause externe : numéro ou compte bénéficiaire invalide' },
                  { id: 'force_majeure', label: 'Cause externe : force majeure réseau' },
                ] as const
              ).map((opt) => (
                <label
                  key={opt.id}
                  className={`flex items-center gap-2.5 p-3 rounded-xl border cursor-pointer ${
                    slaAttributionModal.delayCause === opt.id
                      ? 'border-emerald-600 bg-emerald-50/50 font-semibold text-slate-900'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="payoutSlaCause"
                    checked={slaAttributionModal.delayCause === opt.id}
                    onChange={() =>
                      setSlaAttributionModal((prev) => (prev ? { ...prev, delayCause: opt.id } : null))
                    }
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSlaAttributionModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 font-semibold text-slate-700"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={processingId === slaAttributionModal.payout.id}
                onClick={() =>
                  void handleDecide(slaAttributionModal.payout.id, 'approve', {
                    delayCause: slaAttributionModal.delayCause,
                  })
                }
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              >
                Confirmer et valider
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Reason Modal */}
      {rejectModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-rose-200 max-w-md w-full p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-start justify-between gap-2">
              <h4 className="text-sm font-extrabold text-slate-900">
                Rejeter la demande de {rejectModal.payout.userFullName}
              </h4>
              <button
                type="button"
                onClick={() => setRejectModal(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-600 leading-relaxed">
              <strong>Motif obligatoire (min. 3 caractères) :</strong> ce motif sera enregistré et transmis immédiatement par notification à l&apos;éditeur lors de la restitution des fonds.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {[
                'Numéro Mobile Money / compte bénéficiaire invalide',
                'Campagne non terminée ou en attente de validation',
                'Suspicion de fraude ou trafic non conforme',
                'Pénalité de désabonnement YouTube (< 30 jours)',
                'Vérification KYC requise ou expirée',
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setRejectModal((prev) => (prev ? { ...prev, reason: preset } : null))}
                  className="px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-rose-50 hover:border-rose-200 text-[10px] font-semibold text-slate-700 text-left"
                >
                  {preset}
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              required
              value={rejectModal.reason}
              onChange={(e) => setRejectModal((prev) => (prev ? { ...prev, reason: e.target.value } : null))}
              placeholder="Saisissez le motif officiel du rejet (obligatoire)..."
              className="w-full rounded-xl border border-slate-300 p-3 text-xs focus:outline-none focus:border-rose-500"
            />
            {rejectModal.reason.trim().length > 0 && rejectModal.reason.trim().length < 3 && (
              <div className="text-[11px] text-rose-600 font-semibold">
                Le motif doit contenir au moins 3 caractères.
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 font-semibold text-slate-700"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={processingId === rejectModal.payout.id || rejectModal.reason.trim().length < 3}
                onClick={() =>
                  void handleDecide(rejectModal.payout.id, 'reject', {
                    reason: rejectModal.reason.trim(),
                  })
                }
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold"
              >
                Confirmer le rejet et notifier
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
