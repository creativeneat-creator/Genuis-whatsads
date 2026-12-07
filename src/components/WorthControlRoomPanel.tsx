import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Eye,
  FileSearch,
  Film,
  FlaskConical,
  History,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Smartphone,
  XCircle,
  Youtube,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime, formatMoney } from '../lib/formatters.ts';
import type { WorthControlRoomOverview } from '../types/whatsads.ts';

interface TikTokAdminOverviewPayload {
  accounts: Array<{
    id: string;
    owner_role: string;
    authorized_client_name: string | null;
    tiktok_open_id: string;
    username: string | null;
    display_name: string | null;
    scopes_granted: string | null;
    follower_count: number;
    video_count: number;
    token_expires_at: string | null;
    status: string;
    last_synced_at: string | null;
    user_full_name: string;
    user_email: string;
  }>;
  associations: Array<{
    id: string;
    campaign_id: string;
    campaign_title: string;
    publisher_name: string;
    tiktok_video_id: string;
    video_url: string | null;
    mark_code: string;
    latest_views: number | null;
    total_billable_views: number | null;
    billing_model: string;
    created_at: string;
  }>;
  snapshots: Array<{
    id: string;
    campaign_title: string;
    publisher_name: string;
    snapshot_window: string;
    source_type: string;
    view_count: number;
    like_count: number;
    comment_count: number;
    share_count: number;
    follower_count: number;
    delta_views: number;
    delta_followers: number;
    billable_delta_views: number;
    decision_code: string | null;
    proof_level: string | null;
    captured_at: string;
  }>;
  fraudSignals: Array<{
    id: string;
    campaign_title: string | null;
    publisher_name: string | null;
    signal_type: string;
    severity: string;
    risk_score: number;
    summary: string;
    created_at: string;
  }>;
  attributionEvents: Array<{
    id: string;
    campaign_title: string;
    event_type: string;
    amount_minor: number;
    currency: string;
    postback_verified: number;
    created_at: string;
  }>;
}

interface AdminProofRow {
  id: string;
  campaign_id: string;
  campaign_title: string;
  billing_model: string;
  currency: string;
  publisher_name: string;
  capture_type: string;
  declared_views_count: number;
  validated_billable_views: number;
  proof_level: string;
  decision_code: string;
  authenticity_score: number;
  reliability_score: number;
  views_doc_score: number;
  verified_interactions_count: number;
  engine_mode: string;
  external_api_cost_usd: number;
  tamper_software_detected: string | null;
  watermark_matched_variant: string | null;
  manipulation_score?: number | null;
  tamper_verdict?: 'CLEAN' | 'SUSPECT_EDIT' | 'CONFIRMED_MANIPULATION' | 'AI_SYNTHESIS_DETECTED' | null;
  ocr_views_extracted?: number | null;
  ocr_confidence?: number | null;
  proof_media_url: string;
  submitted_at: string;
}

interface AdminCaseRow {
  id: string;
  proof_id: string | null;
  campaign_title: string;
  publisher_name: string;
  case_type: string;
  severity: string;
  status: string;
  held_amount_minor: number;
  currency: string;
  summary: string;
  resolution_note: string | null;
  decision_code: string | null;
  proof_media_url: string | null;
  created_at: string;
}

interface PolicyVersionRow {
  versionCode: string;
  title: string;
  active?: boolean;
  isActive?: boolean;
  createdAt: string;
  rules: {
    engineMode: 'local_zero_cost' | 'hybrid_budget_capped';
    dailyExternalApiCapUsd: number;
    minAuthenticityDecisionA: number;
    minReliabilityDecisionA: number;
    minAuthenticityDecisionC: number;
    maxDeltaViewsPerHour: number;
    enforceSessionScheduleWindow?: boolean;
    minimumFinalWindowHours?: number;
    maxCaptureAgeMinutes?: number;
    enableTemporalPersistenceProbe?: boolean;
    enableTopClockOcrCheck?: boolean;
    enableFraudGraph: boolean;
  };
}

interface YouTubeAdminOverviewPayload {
  stats: {
    totalActions: number;
    activeLocks: number;
    penalizedCount: number;
    totalClawedBackMinor: number;
  };
  protections: Array<{
    id: string;
    campaign_id: string;
    campaign_title: string;
    billing_model: string;
    publisher_name: string;
    trust_score: number;
    youtube_video_url: string | null;
    action_type: string;
    watch_seconds: number;
    reward_minor: number;
    currency: string;
    status: string;
    lock_until: string;
    clawed_back_minor: number;
    penalty_trust_delta: number;
    verified_at: string;
  }>;
  campaigns: Array<{
    id: string;
    title: string;
    billing_model: string;
    unit_price_minor: number;
    currency: string;
    budget_total_minor: number;
    budget_spent_minor: number;
    status: string;
    created_at: string;
  }>;
}

interface WorthControlRoomPanelProps {
  onMessage?: (msg: string) => void;
  onError?: (err: string) => void;
}

export function WorthControlRoomPanel({ onMessage, onError }: WorthControlRoomPanelProps) {
  const [subTab, setSubTab] = useState<'proofs' | 'cases' | 'tiktok' | 'youtube' | 'policies' | 'lab' | 'audit'>('proofs');
  const [channelFilter, setChannelFilter] = useState<'all' | 'whatsapp_status' | 'tiktok' | 'youtube'>('all');
  const [overview, setOverview] = useState<WorthControlRoomOverview | null>(null);
  const [proofs, setProofs] = useState<AdminProofRow[]>([]);
  const [decisionFilter, setDecisionFilter] = useState<string>('');
  const [cases, setCases] = useState<AdminCaseRow[]>([]);
  const [tiktokOverview, setTiktokOverview] = useState<TikTokAdminOverviewPayload | null>(null);
  const [youtubeOverview, setYoutubeOverview] = useState<YouTubeAdminOverviewPayload | null>(null);
  const [penalizingYoutubeId, setPenalizingYoutubeId] = useState<string | null>(null);
  const [selectedProofDetail, setSelectedProofDetail] = useState<Record<string, unknown> | null>(null);

  const [activePolicy, setActivePolicy] = useState<PolicyVersionRow | null>(null);
  const [policyVersions, setPolicyVersions] = useState<PolicyVersionRow[]>([]);
  const [policyTitle, setPolicyTitle] = useState('WhatsAds Standard Local Zero-Cost v1.x');
  const [engineMode, setEngineMode] = useState<'local_zero_cost' | 'hybrid_budget_capped'>('local_zero_cost');
  const [dailyApiCapUsd, setDailyApiCapUsd] = useState(0);
  const [minAuthA, setMinAuthA] = useState(80);
  const [minRelA, setMinRelA] = useState(72);
  const [minAuthC, setMinAuthC] = useState(50);
  const [maxDeltaPerHour, setMaxDeltaPerHour] = useState(2500);
  const [enforceSessionScheduleWindow, setEnforceSessionScheduleWindow] = useState(true);
  const [minimumFinalWindowHours, setMinimumFinalWindowHours] = useState(18);
  const [maxCaptureAgeMinutes, setMaxCaptureAgeMinutes] = useState(20);
  const [enableTemporalPersistenceProbe, setEnableTemporalPersistenceProbe] = useState(true);
  const [enableTopClockOcrCheck, setEnableTopClockOcrCheck] = useState(true);
  const [officialWhatsappNumber, setOfficialWhatsappNumber] = useState('+2290140355823');
  const [savingSentinelNumber, setSavingSentinelNumber] = useState(false);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [sentinelAuditBanner, setSentinelAuditBanner] = useState<{
    caseId: string;
    name: string;
    phone: string | null;
    email: string | null;
    waUrl: string | null;
  } | null>(null);

  const [labReport, setLabReport] = useState<{
    testedAt: string;
    apiCostUsd: number;
    engineMode: string;
    totalScenarios: number;
    passedScenarios: number;
    robustnessScorePercent: number;
    scenarios: Array<{
      name: string;
      description: string;
      watermarkRecovered: boolean;
      dhashSimilarity: number;
      passed: boolean;
    }>;
  } | null>(null);
  const [runningLab, setRunningLab] = useState(false);
  const [runningBadgeSweep, setRunningBadgeSweep] = useState(false);
  const [auditLogs, setAuditLogs] = useState<Array<{ id: string; actor_role: string; action: string; target_type: string; target_id: string; details_json: string; created_at: string }>>([]);

  const loadOverviewAndLists = useCallback(async () => {
    try {
      const chParam = channelFilter !== 'all' ? `channel=${channelFilter}` : '';
      const proofsQs = [decisionFilter ? `decision=${decisionFilter}` : '', chParam].filter(Boolean).join('&');
      const [ov, pr, cs, tt, yt, pol, aud] = await Promise.all([
        apiRequest<WorthControlRoomOverview>(`/api/v1/worth/admin/control-room/overview${chParam ? `?${chParam}` : ''}`),
        apiRequest<{ proofs: AdminProofRow[] }>(
          `/api/v1/worth/admin/proofs${proofsQs ? `?${proofsQs}` : ''}`
        ),
        apiRequest<{ cases: AdminCaseRow[] }>(`/api/v1/worth/admin/cases${chParam ? `?${chParam}` : ''}`),
        apiRequest<TikTokAdminOverviewPayload>('/api/v1/worth/admin/tiktok/overview'),
        apiRequest<YouTubeAdminOverviewPayload>('/api/v1/youtube/admin/overview'),
        apiRequest<{ activePolicy: PolicyVersionRow; versions: PolicyVersionRow[]; officialWhatsappNumber?: string }>('/api/v1/worth/admin/policies'),
        apiRequest<{ logs: typeof auditLogs }>('/api/v1/worth/admin/audit-logs'),
      ]);
      setOverview(ov);
      setProofs(pr.proofs || []);
      setCases(cs.cases || []);
      setTiktokOverview(tt);
      setYoutubeOverview(yt);
      setActivePolicy(pol.activePolicy);
      setPolicyVersions(pol.versions || []);
      if (pol.officialWhatsappNumber) {
        setOfficialWhatsappNumber(pol.officialWhatsappNumber);
      }
      if (pol.activePolicy?.rules) {
        setEngineMode(pol.activePolicy.rules.engineMode || 'local_zero_cost');
        setDailyApiCapUsd(Number(pol.activePolicy.rules.dailyExternalApiCapUsd ?? 0));
        setMinAuthA(Number(pol.activePolicy.rules.minAuthenticityDecisionA ?? 80));
        setMinRelA(Number(pol.activePolicy.rules.minReliabilityDecisionA ?? 72));
        setMinAuthC(Number(pol.activePolicy.rules.minAuthenticityDecisionC ?? 50));
        setMaxDeltaPerHour(Number(pol.activePolicy.rules.maxDeltaViewsPerHour ?? 2500));
        setEnforceSessionScheduleWindow(pol.activePolicy.rules.enforceSessionScheduleWindow !== false);
        setMinimumFinalWindowHours(Number(pol.activePolicy.rules.minimumFinalWindowHours ?? 18));
        setMaxCaptureAgeMinutes(Number(pol.activePolicy.rules.maxCaptureAgeMinutes ?? 20));
        setEnableTemporalPersistenceProbe(pol.activePolicy.rules.enableTemporalPersistenceProbe !== false);
        setEnableTopClockOcrCheck(pol.activePolicy.rules.enableTopClockOcrCheck !== false);
      }
      setAuditLogs(aud.logs || []);
    } catch (e: unknown) {
      onError?.(e instanceof Error ? e.message : 'Erreur chargement WhatsAds Control Room.');
    }
  }, [channelFilter, decisionFilter, onError]);

  useEffect(() => {
    void loadOverviewAndLists();
  }, [loadOverviewAndLists]);

  const inspectProof = async (proofId: string) => {
    try {
      const detail = await apiRequest<Record<string, unknown>>(`/api/v1/worth/admin/proofs/${proofId}`);
      setSelectedProofDetail(detail);
    } catch (e: unknown) {
      onError?.(e instanceof Error ? e.message : 'Impossible de charger le dossier preuve.');
    }
  };

  const handleCaseAction = async (
    caseId: string,
    action:
      | 'assign'
      | 'sentinel_surprise_audit'
      | 'request_new_proof'
      | 'validate_release_publisher'
      | 'reject_refund_advertiser'
      | 'mark_false_positive'
  ) => {
    try {
      const res = await apiRequest<{
        updated: boolean;
        publisherContact?: {
          name: string;
          phone: string | null;
          email: string | null;
          waUrl: string | null;
        };
      }>(`/api/v1/worth/admin/cases/${caseId}/actions`, {
        method: 'POST',
        body: { action },
      });
      if (action === 'sentinel_surprise_audit' && res.publisherContact) {
        setSentinelAuditBanner({
          caseId,
          ...res.publisherContact,
        });
        onMessage?.(`Audit Surprise Sentinelle ouvert pour ${res.publisherContact.name}.`);
      } else {
        onMessage?.(`Action WhatsAds exécutée : ${action}`);
      }
      await loadOverviewAndLists();
    } catch (e: unknown) {
      onError?.(e instanceof Error ? e.message : 'Erreur action dossier WhatsAds.');
    }
  };

  const handleReportYoutubeUnsubscribe = async (protectionId: string) => {
    setPenalizingYoutubeId(protectionId);
    try {
      const res = await apiRequest<{
        trustScoreBefore: number;
        trustScoreAfter: number;
        recoveredMinor: number;
        currency: string;
      }>(`/api/v1/youtube/protections/${protectionId}/report-unsubscribe`, {
        method: 'POST',
        body: {
          trustPenalty: 15,
          reason: 'Désabonnement YouTube détecté avant l’expiration du verrou obligatoire de 30 jours.',
        },
      });
      onMessage?.(
        `Anti-Triche YouTube exécuté : Trust Score ${res.trustScoreBefore} → ${res.trustScoreAfter}/100 · Gains récupérés : ${formatMoney(res.recoveredMinor, res.currency)}.`
      );
      await loadOverviewAndLists();
    } catch (e: unknown) {
      onError?.(e instanceof Error ? e.message : 'Erreur lors de la sanction désabonnement YouTube.');
    } finally {
      setPenalizingYoutubeId(null);
    }
  };

  const handleSaveSentinelNumber = async () => {
    setSavingSentinelNumber(true);
    try {
      const res = await apiRequest<{ ok: boolean; officialWhatsappNumber: string }>(
        '/api/v1/worth/admin/sentinel-number',
        {
          method: 'POST',
          body: { officialWhatsappNumber },
        }
      );
      if (res?.officialWhatsappNumber) {
        setOfficialWhatsappNumber(res.officialWhatsappNumber);
      }
      onMessage?.(`Numéro officiel WhatsAds Sentinelle mis à jour : ${officialWhatsappNumber}`);
    } catch (e: unknown) {
      onError?.(e instanceof Error ? e.message : 'Impossible de mettre à jour le numéro Sentinelle.');
    } finally {
      setSavingSentinelNumber(false);
    }
  };

  const handleSaveNewPolicy = async () => {
    setSavingPolicy(true);
    try {
      await apiRequest('/api/v1/worth/admin/policies', {
        method: 'POST',
        body: {
          title: policyTitle,
          activate: true,
          officialWhatsappNumber,
          rules: {
            engineMode,
            dailyExternalApiCapUsd: Number(dailyApiCapUsd),
            minAuthenticityDecisionA: Number(minAuthA),
            minReliabilityDecisionA: Number(minRelA),
            minAuthenticityDecisionC: Number(minAuthC),
            maxDeltaViewsPerHour: Number(maxDeltaPerHour),
            enforceSessionScheduleWindow,
            minimumFinalWindowHours: Number(minimumFinalWindowHours),
            maxCaptureAgeMinutes: Number(maxCaptureAgeMinutes),
            enableTemporalPersistenceProbe,
            enableTopClockOcrCheck,
            enableFraudGraph: true,
          },
        },
      });
      onMessage?.('Nouvelle version de politique WhatsAds publiée et activée.');
      await loadOverviewAndLists();
    } catch (e: unknown) {
      onError?.(e instanceof Error ? e.message : 'Impossible de sauvegarder la politique WhatsAds.');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleRollbackPolicy = async (versionCode: string) => {
    try {
      await apiRequest(`/api/v1/worth/admin/policies/${versionCode}/rollback`, { method: 'POST' });
      onMessage?.(`Politique WhatsAds restaurée sur la version ${versionCode}.`);
      await loadOverviewAndLists();
    } catch (e: unknown) {
      onError?.(e instanceof Error ? e.message : 'Erreur rollback politique.');
    }
  };

  const handleRunRobustnessLab = async () => {
    setRunningLab(true);
    try {
      const report = await apiRequest<typeof labReport>('/api/v1/worth/admin/robustness-lab', { method: 'POST' });
      setLabReport(report);
      onMessage?.(
        `Labo WhatsAds Mark terminé : ${report?.passedScenarios}/${report?.totalScenarios} scénarios réussis ($0.00 API).`
      );
    } catch (e: unknown) {
      onError?.(e instanceof Error ? e.message : 'Erreur exécution laboratoire robustesse.');
    } finally {
      setRunningLab(false);
    }
  };

  const handleRunBadgeSweep = async () => {
    setRunningBadgeSweep(true);
    try {
      const res = await apiRequest<{
        scanned: number;
        newlyVerified: number;
        revoked: number;
        alreadyVerified: number;
      }>('/api/v1/worth/admin/verification-sweep', { method: 'POST' });
      onMessage?.(
        `Audit Badges Vérifiés terminé : ${res.scanned} profils analysés · +${res.newlyVerified} promu(s) · ${res.revoked} révoqué(s).`
      );
      await loadOverviewAndLists();
    } catch (e: unknown) {
      onError?.(e instanceof Error ? e.message : 'Erreur lors de l’audit automatique des badges.');
    } finally {
      setRunningBadgeSweep(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Control Room Header + Cost Zero Badge */}
      <div className="bg-slate-950 text-white border border-slate-800 rounded-3xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-400">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>WhatsAds Control Room · Accès Confidentiel Admin</span>
            </div>
            <h3 className="text-lg sm:text-xl font-extrabold mt-0.5">
              Supervision Preuves Statut WA, TikTok &amp; YouTube Power-Boost, Anti-Fraude &amp; Coût API Quasi Nul
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-900 border border-slate-800 text-xs">
              {[
                { id: 'all' as const, label: 'Tous canaux' },
                { id: 'whatsapp_status' as const, label: 'Statut WA' },
                { id: 'tiktok' as const, label: 'TikTok Proof' },
                { id: 'youtube' as const, label: 'YouTube 30j' },
              ].map((chOpt) => (
                <button
                  key={chOpt.id}
                  type="button"
                  onClick={() => setChannelFilter(chOpt.id)}
                  className={`px-2.5 py-1 rounded-lg font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    channelFilter === chOpt.id
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {chOpt.label}
                </button>
              ))}
            </div>
            <span className="font-mono text-xs bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 px-3 py-1.5 rounded-xl">
              Coût API Externe : ${overview ? overview.totalExternalApiCostUsd.toFixed(4) : '0.0000'} ·{' '}
              {overview?.localEngineCoveragePercent ?? 100}% Local
            </span>
            <button
              type="button"
              disabled={runningBadgeSweep}
              onClick={() => void handleRunBadgeSweep()}
              className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-xs whitespace-nowrap"
            >
              {runningBadgeSweep ? 'Audit...' : 'Audit Badges Vérifiés (Auto)'}
            </button>
            <button
              type="button"
              onClick={() => void loadOverviewAndLists()}
              className="p-2 rounded-xl bg-slate-900 border border-slate-700 hover:bg-slate-800 text-slate-200"
              aria-label="Actualiser WhatsAds Control Room"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* KPI Cards */}
        {overview && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-3.5">
              <div className="text-slate-400">Preuves 24h / Total</div>
              <div className="text-lg font-extrabold font-mono tabular-nums text-white mt-1">
                {overview.proofsLast24h} / {overview.totalProofs}
              </div>
            </div>
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-3.5">
              <div className="text-slate-400">Taux d’acceptation</div>
              <div className="text-lg font-extrabold font-mono tabular-nums text-emerald-400 mt-1">
                {overview.acceptanceRatePercent}%
              </div>
            </div>
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-3.5">
              <div className="text-slate-400">Vues P3 réglées</div>
              <div className="text-lg font-extrabold font-mono tabular-nums text-sky-300 mt-1">
                {overview.settledViewsCount.toLocaleString('fr-FR')}
              </div>
            </div>
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-3.5">
              <div className="text-slate-400">Dossiers ouverts</div>
              <div className="text-lg font-extrabold font-mono tabular-nums text-amber-300 mt-1">
                {overview.openCasesCount}
              </div>
            </div>
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-3.5">
              <div className="text-slate-400">Séquestre ciblé</div>
              <div className="text-lg font-extrabold font-mono tabular-nums text-rose-300 mt-1">
                {formatMoney(overview.heldAmountMinor, 'XOF')}
              </div>
            </div>
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-3.5">
              <div className="text-slate-400">Décisions A·B / C / D·E</div>
              <div className="text-sm font-extrabold font-mono tabular-nums text-slate-200 mt-1.5">
                {overview.decisionBreakdown.A + overview.decisionBreakdown.B} · {overview.decisionBreakdown.C} ·{' '}
                {overview.decisionBreakdown.D + overview.decisionBreakdown.E}
              </div>
            </div>
          </div>
        )}

        {/* Sub-navigation */}
        <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-800 text-xs">
          {[
            { id: 'proofs' as const, label: `Explorateur Preuves (${proofs.length})`, icon: FileSearch },
            { id: 'cases' as const, label: `Alertes & Dossiers (${cases.length})`, icon: ShieldAlert },
            {
              id: 'tiktok' as const,
              label: `Supervision TikTok (${tiktokOverview?.accounts.length ?? 0} comptes)`,
              icon: Film,
            },
            {
              id: 'youtube' as const,
              label: `YouTube Protection 30j (${youtubeOverview?.stats.activeLocks ?? 0} verrous)`,
              icon: Youtube,
            },
            { id: 'policies' as const, label: `Règles Confidentielles (${activePolicy?.versionCode || 'v1.0.0'})`, icon: Sliders },
            { id: 'lab' as const, label: 'Labo Robustesse WhatsAds Mark', icon: FlaskConical },
            { id: 'audit' as const, label: `Journal Audit (${auditLogs.length})`, icon: History },
          ].map((item) => {
            const Icon = item.icon;
            const active = subTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSubTab(item.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-semibold transition-colors ${
                  active ? 'bg-emerald-500 text-slate-950' : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 1. PROOFS EXPLORER */}
      {subTab === 'proofs' && (
        <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-extrabold text-slate-900">
              Explorateur des Preuves WhatsAds (3 Scores Séparés &amp; Forensics Binaire)
            </h4>
            <div className="flex flex-wrap gap-1.5 text-xs">
              {['', 'A', 'B', 'C', 'D', 'E'].map((d) => (
                <button
                  key={d || 'ALL'}
                  type="button"
                  onClick={() => setDecisionFilter(d)}
                  className={`px-3 py-1.5 rounded-xl font-bold border ${
                    decisionFilter === d
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {d ? `Décision ${d}` : 'Toutes'}
                </button>
              ))}
            </div>
          </div>

          {proofs.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              Aucune preuve WhatsAds soumise pour ce filtre pour le moment.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="py-2.5 px-3 font-bold">Campagne / Éditeur</th>
                    <th className="py-2.5 px-3 font-bold">Décision · Niveau</th>
                    <th className="py-2.5 px-3 font-bold">Vues (OCR / Décl.) → P3</th>
                    <th className="py-2.5 px-3 font-bold">Scores · Forensics</th>
                    <th className="py-2.5 px-3 font-bold">Moteur &amp; Coût</th>
                    <th className="py-2.5 px-3 font-bold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {proofs.map((p) => {
                    const verdict = p.tamper_verdict || 'CLEAN';
                    const manipScore = Number(p.manipulation_score || 0);
                    return (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-slate-900">{p.campaign_title}</div>
                          <div className="text-[11px] text-slate-500">
                            {p.publisher_name} · {p.billing_model} · {formatDateTime(p.submitted_at)}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono font-bold">
                          <span
                            className={
                              p.decision_code === 'A' || p.decision_code === 'B'
                                ? 'text-emerald-700'
                                : p.decision_code === 'C'
                                ? 'text-amber-700'
                                : 'text-rose-700'
                            }
                          >
                            {p.decision_code} · {p.proof_level}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums">
                          <div>
                            {p.ocr_views_extracted !== null && p.ocr_views_extracted !== undefined
                              ? `OCR ${p.ocr_views_extracted} / `
                              : ''}
                            {p.declared_views_count} → <strong>+{p.validated_billable_views}</strong>
                          </div>
                          {p.ocr_confidence !== null && p.ocr_confidence !== undefined && p.ocr_confidence > 0 && (
                            <div className="text-[10px] text-slate-500">
                              Confiance OCR : {Math.round(p.ocr_confidence * 100)}%
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums space-y-1">
                          <div>
                            {Math.round(p.authenticity_score || 0)} / {Math.round(p.reliability_score || 0)} /{' '}
                            {Math.round(p.views_doc_score || 0)}
                          </div>
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              verdict === 'CLEAN'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : verdict === 'SUSPECT_EDIT'
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : 'bg-rose-50 text-rose-700 border border-rose-200'
                            }`}
                          >
                            {verdict} ({manipScore}/100)
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px]">
                          <span className="text-emerald-700 font-semibold">{p.engine_mode || 'local_zero_cost'}</span> (
                          ${Number(p.external_api_cost_usd || 0).toFixed(4)})
                          {p.tamper_software_detected && (
                            <div className="text-rose-600 font-bold">Retouche : {p.tamper_software_detected}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <button
                            type="button"
                            onClick={() => void inspectProof(p.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 text-white font-semibold"
                          >
                            <Eye className="w-3.5 h-3.5" /> Inspecter
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 2. CASES & ALERTS */}
      {subTab === 'cases' && (
        <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-extrabold text-slate-900">
              Alertes, Litiges Ciblés &amp; Recours Éditeurs WhatsAds
            </h4>
            <span className="font-mono text-[11px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 rounded-lg">
              Arbitrage &amp; Sentinelle WhatsApp
            </span>
          </div>

          {/* Guide Opérationnel Admin pour Arbitrage & Sentinelle */}
          <details open className="rounded-2xl bg-gradient-to-br from-indigo-50/70 via-slate-50 to-white border border-indigo-200/80 p-4 space-y-3 text-xs">
            <summary className="font-extrabold text-indigo-950 cursor-pointer select-none flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-indigo-600 shrink-0" />
                <span>Guide Opérationnel Admin · Arbitrage des Dossiers, Sentinelle WhatsApp &amp; Décisions A–E</span>
              </span>
              <span className="text-[10px] font-bold text-indigo-700 underline">Masquer / Afficher le guide</span>
            </summary>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 pt-1 text-[11px] text-slate-700 leading-relaxed">
              <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-1">
                <div className="font-bold text-emerald-800">1. Décisions A &amp; B (Validation Immédiate)</div>
                <p>
                  Preuve conforme : capture prise en &lt; 20 min, métriques plausibles, filigrane LSB / SHA-256 certifié, maintien du statut cohérent. Gains crédités directement dans le portefeuille éditeur.
                </p>
              </div>
              <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-1">
                <div className="font-bold text-amber-800">2. Décision C (Revue Intermédiaire)</div>
                <p>
                  Cas d’ambiguïté minime (ex: compteur partiellement masqué par le thème sombre ou compression WhatsApp). L’admin inspecte ou le moteur hybride évalue sans pénaliser arbitrairement l’éditeur.
                </p>
              </div>
              <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-1">
                <div className="font-bold text-indigo-800">3. Décision D (Gel Ciblé Temporaire)</div>
                <p>
                  Seul le montant de ce pointage précis est isolé (le reste du solde éditeur demeure 100% débloqué). Déclenché par une capture trop ancienne (&gt; 20 min), heure barre d’état discordante, ou rafale anormale de clics suivie de silence.
                </p>
              </div>
              <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-1">
                <div className="font-bold text-rose-800">4. Décision E (Rejet Motivé)</div>
                <p>
                  Manipulation d’image avérée (patch de compteur ELA, montage Photoshop), suppression précoce prouvée, ou capture d’un autre smartphone. Aucun gain versé pour ce pointage et dégradation du score de confiance.
                </p>
              </div>
              <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-1">
                <div className="font-bold text-slate-900">5. Bouton « Audit Surprise Sentinelle »</div>
                <p>
                  Génère un lien direct WhatsApp (<code className="font-mono text-indigo-700">wa.me</code>) vers le contact de l’éditeur. L’admin peut visualiser son statut en direct en un clic <strong>sans aucun scraper automatique</strong> (zéro risque de ban WhatsApp/Meta).
                </p>
              </div>
              <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-1">
                <div className="font-bold text-slate-900">6. Recours en 1 Clic &amp; Déblocage</div>
                <p>
                  L’éditeur peut expliquer son contexte ou renvoyer une nouvelle capture. L’admin dispose de boutons d’arbitrage instantanés : <em>Valider &amp; Libérer</em>, <em>Demander nouvelle capture</em>, ou <em>Rejeter &amp; Rembourser</em>.
                </p>
              </div>
            </div>
          </details>

          {cases.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">Aucun dossier contentieux ou recours WhatsAds.</p>
          ) : (
            <div className="space-y-3">
              {cases.map((wc) => (
                <div key={wc.id} className="rounded-2xl border border-slate-200 p-4 space-y-3 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 font-bold text-slate-900">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>
                          {wc.case_type} · {wc.campaign_title} ({wc.publisher_name})
                        </span>
                      </div>
                      <p className="text-slate-600 mt-1">{wc.summary}</p>
                    </div>
                    <div className="text-right font-mono">
                      <div className="font-bold text-slate-900">Statut : {wc.status}</div>
                      {wc.held_amount_minor > 0 && (
                        <div className="text-rose-700 font-bold">
                          Gel ciblé : {formatMoney(wc.held_amount_minor, wc.currency)}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => void handleCaseAction(wc.id, 'assign')}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold"
                    >
                      M’assigner
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCaseAction(wc.id, 'sentinel_surprise_audit')}
                      className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-900 font-bold"
                    >
                      Audit Surprise Sentinelle
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCaseAction(wc.id, 'request_new_proof')}
                      className="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 font-semibold"
                    >
                      Demander nouvelle capture
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCaseAction(wc.id, 'validate_release_publisher')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Valider &amp; Libérer Éditeur
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCaseAction(wc.id, 'reject_refund_advertiser')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Rejeter &amp; Rembourser Annonceur
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCaseAction(wc.id, 'mark_false_positive')}
                      className="px-3 py-1.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold"
                    >
                      Faux positif
                    </button>
                  </div>
                  {sentinelAuditBanner && sentinelAuditBanner.caseId === wc.id && (
                    <div className="rounded-xl bg-indigo-50 border border-indigo-200 p-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-indigo-950">
                      <div>
                        <span className="font-bold">Contact Audit Sentinelle :</span> {sentinelAuditBanner.name}{' '}
                        {sentinelAuditBanner.phone ? `· ${sentinelAuditBanner.phone}` : ''}{' '}
                        {sentinelAuditBanner.email ? `· ${sentinelAuditBanner.email}` : ''}
                      </div>
                      {sentinelAuditBanner.waUrl && (
                        <a
                          href={sentinelAuditBanner.waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                        >
                          Vérifier sur WhatsApp
                        </a>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 2B. TIKTOK SUPERVISION */}
      {subTab === 'tiktok' && (
        <div className="space-y-5 text-xs">
          {/* Guide Opérationnel Admin (Équipe & Partenaires) */}
          <details open className="bg-white border border-slate-200 rounded-3xl p-5 space-y-3">
            <summary className="text-sm font-extrabold text-slate-900 cursor-pointer select-none flex flex-wrap items-center justify-between gap-2">
              <span>Guide Opérationnel Équipe &amp; Partenaires — Mécanisme Complet TikTok (Relais, Brief UGC, Commentaires &amp; YouTube)</span>
              <span className="font-mono text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-lg">
                Référentiel Admin
              </span>
            </summary>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 pt-2 text-[11px] text-slate-700 leading-relaxed">
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-1.5">
                <div className="font-extrabold text-slate-900">1. Double Mode : Vidéo prête vs Brief Créateur (UGC)</div>
                <p>
                  <strong>Relais vidéo :</strong> l’annonceur fournit sa vidéo 9:16 déjà prête. <strong>Brief Créateur (UGC) :</strong> l’annonceur envoie jusqu’à 4 photos produit, langue, format (face caméra, démo, fond vert, micro-trottoir), durée et consignes. WhatsAds génère automatiquement un storyboard en 3 scènes (Accroche 0–3s, Corps, Appel à l’action).
                </p>
              </div>
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-1.5">
                <div className="font-extrabold text-slate-900">2. Pré-validation Brouillon (Sas 24h)</div>
                <p>
                  Si l’option 24h est activée, le créateur téléverse son montage privé sur R2. Le bouton <em>« Confirmer la diffusion effectuée »</em> reste verrouillé tant que l’annonceur (ou l’agence) n’a pas cliqué sur <strong>Approuver</strong> (ou après expiration automatique du délai de 24h sans réponse, afin de ne jamais bloquer un créateur).
                </p>
              </div>
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-1.5">
                <div className="font-extrabold text-slate-900">3. Bio, Sticker PNG &amp; 1er Commentaire Épinglé</div>
                <p>
                  TikTok ne rend pas les liens cliquables en légende et son API interdit de poster/épingler automatiquement des commentaires par app tierce. L’éditeur place donc son lien <code className="font-mono">/t/...</code> en bio, télécharge le <strong>Sticker QR PNG transparent</strong> pour CapCut/TikTok, puis poste et <strong>épingle manuellement</strong> son 1er commentaire avec son code unique (<code className="font-mono">PREFIX-HASH</code>).
                </p>
              </div>
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-1.5">
                <div className="font-extrabold text-slate-900">4. Tracking 3 Couches &amp; Pont WhatsApp</div>
                <p>
                  <strong>Couche 1 :</strong> TikTok Display API v2 (vues/likes/commentaires/partages par delta P3). <strong>Couche 2 :</strong> TikTok Mark &amp; captures Analytics R2. <strong>Couche 3 :</strong> WhatsAds Attribution (clics <code className="font-mono">/t/...</code> anti-bot, Pont WhatsApp pré-rempli avec le code créateur, et attribution <code className="font-mono">+1 client</code> par l’annonceur sur DM/commentaires).
                </p>
              </div>
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-1.5">
                <div className="font-extrabold text-slate-900">5. Cas Agence (Multi-Clients &amp; Brand Safety)</div>
                <p>
                  Une agence choisit le mode Relais ou UGC au nom de son client, valide les brouillons 24h pour protéger l’image du client, attribue les codes commentaire remontés par le client, et garde ses mandats OAuth strictement cloisonnés par client sans exposer ses marges dans les rapports publics.
                </p>
              </div>
              <div className="rounded-2xl bg-rose-50/60 border border-rose-200 p-3.5 space-y-1.5">
                <div className="font-extrabold text-rose-950">6. Pourquoi YouTube Power-Boost est différent</div>
                <p className="text-rose-900">
                  Sur YouTube, l’annonceur promeut <strong>sa propre vidéo YouTube existante</strong> (vues réelles ≥ 30s et abonnés/likes/commentaires sous verrou anti-désabonnement 30j), et les liens en description/commentaires YouTube sont déjà cliquables. Il n’y a donc ni brief de tournage créateur, ni brouillon 24h, ni besoin d’épinglage manuel de code bio.
                </p>
              </div>
            </div>
          </details>

          {/* Connected OAuth Accounts (no tokens exposed) */}
          <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-extrabold text-slate-900">
                Comptes TikTok Connectés via OAuth Login Kit ({tiktokOverview?.accounts.length || 0})
              </h4>
              <span className="font-mono text-[11px] text-slate-500">
                Jetons chiffrés AES-256-GCM serveur · Jamais transmis au navigateur
              </span>
            </div>
            {!tiktokOverview || tiktokOverview.accounts.length === 0 ? (
              <p className="text-slate-500 py-4 text-center">Aucun compte TikTok connecté pour le moment.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="py-2 px-3 font-bold">Propriétaire / Rôle</th>
                      <th className="py-2 px-3 font-bold">Compte TikTok</th>
                      <th className="py-2 px-3 font-bold">Scopes accordés</th>
                      <th className="py-2 px-3 font-bold text-right">Abonnés · Vidéos</th>
                      <th className="py-2 px-3 font-bold text-right">Expiration</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {tiktokOverview.accounts.map((acc) => (
                      <tr key={acc.id}>
                        <td className="py-2 px-3">
                          <div className="font-semibold text-slate-900">{acc.user_full_name}</div>
                          <div className="text-[11px] text-slate-500">
                            {acc.owner_role}
                            {acc.authorized_client_name ? ` · Client : ${acc.authorized_client_name}` : ''}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <div className="font-semibold text-slate-900">
                            {acc.display_name || acc.username || acc.tiktok_open_id}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {acc.username ? `@${acc.username}` : acc.tiktok_open_id}
                          </div>
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px] text-slate-600">
                          {acc.scopes_granted || 'user.info.basic'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {Number(acc.follower_count || 0).toLocaleString('fr-FR')} · {Number(acc.video_count || 0).toLocaleString('fr-FR')}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-[11px] text-slate-500">
                          {acc.token_expires_at ? formatDateTime(acc.token_expires_at) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Associations & Snapshots */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-3">
              <h4 className="text-sm font-extrabold text-slate-900">
                Vidéos Associées &amp; Codes Mark ({tiktokOverview?.associations.length || 0})
              </h4>
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {(tiktokOverview?.associations || []).length === 0 ? (
                  <p className="text-slate-500 py-4 text-center">Aucune vidéo TikTok associée.</p>
                ) : (
                  tiktokOverview!.associations.map((a) => (
                    <div key={a.id} className="rounded-xl border border-slate-200 p-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">
                          {a.campaign_title} · {a.publisher_name}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 truncate">
                          {a.mark_code} · Vidéo #{a.tiktok_video_id}
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <div className="font-bold text-slate-900">
                          {Number(a.latest_views || 0).toLocaleString('fr-FR')} vues
                        </div>
                        <div className="text-[11px] text-emerald-700">
                          +{Number(a.total_billable_views || 0).toLocaleString('fr-FR')} P3
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-3">
              <h4 className="text-sm font-extrabold text-slate-900">
                Signaux TikTok Fraud AI &amp; Reversals ({(tiktokOverview?.fraudSignals.length || 0) + (tiktokOverview?.attributionEvents.length || 0)})
              </h4>
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {(tiktokOverview?.fraudSignals || []).map((sig) => (
                  <div key={sig.id} className="rounded-xl border border-rose-200 bg-rose-50/50 p-3 space-y-1">
                    <div className="flex items-center justify-between font-bold text-rose-900">
                      <span>{sig.signal_type} · {sig.severity}</span>
                      <span className="font-mono tabular-nums">Score {sig.risk_score}/100</span>
                    </div>
                    <p className="text-[11px] text-rose-800">{sig.summary}</p>
                  </div>
                ))}
                {(tiktokOverview?.attributionEvents || []).map((ev) => (
                  <div key={ev.id} className="rounded-xl border border-slate-200 p-3 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-slate-900">{ev.campaign_title} · {ev.event_type}</div>
                      <div className="font-mono text-[11px] text-slate-500">{formatDateTime(ev.created_at)}</div>
                    </div>
                    <span className="font-mono font-bold tabular-nums text-slate-800">
                      {formatMoney(ev.amount_minor, ev.currency)}
                    </span>
                  </div>
                ))}
                {(tiktokOverview?.fraudSignals.length || 0) === 0 && (tiktokOverview?.attributionEvents.length || 0) === 0 && (
                  <p className="text-slate-500 py-4 text-center">Aucun signal TikTok Fraud AI ni événement d’attribution pour le moment.</p>
                )}
              </div>
            </div>
          </div>

          {/* Snapshots History */}
          <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-3">
            <h4 className="text-sm font-extrabold text-slate-900">
              Historique des Relevés TikTok ({tiktokOverview?.snapshots.length || 0})
            </h4>
            {(tiktokOverview?.snapshots || []).length === 0 ? (
              <p className="text-slate-500 py-4 text-center">Aucun relevé enregistré.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="py-2 px-3 font-bold">Campagne / Créateur</th>
                      <th className="py-2 px-3 font-bold">Fenêtre · Source</th>
                      <th className="py-2 px-3 font-bold text-right">Vues (Delta)</th>
                      <th className="py-2 px-3 font-bold text-right">Engagement</th>
                      <th className="py-2 px-3 font-bold text-right">Facturable P3</th>
                      <th className="py-2 px-3 font-bold text-right">Décision</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {tiktokOverview!.snapshots.map((sn) => (
                      <tr key={sn.id}>
                        <td className="py-2 px-3">
                          <div className="font-semibold text-slate-900">{sn.campaign_title}</div>
                          <div className="text-[11px] text-slate-500">{sn.publisher_name} · {formatDateTime(sn.captured_at)}</div>
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px] text-slate-600">
                          {sn.snapshot_window} · {sn.source_type}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {sn.view_count.toLocaleString('fr-FR')} (+{sn.delta_views.toLocaleString('fr-FR')})
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-[11px] text-slate-600">
                          {sn.like_count}L · {sn.comment_count}C · {sn.share_count}S
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-emerald-700">
                          +{sn.billable_delta_views.toLocaleString('fr-FR')}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold">
                          {sn.decision_code || '—'} · {sn.proof_level || 'P3'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2C. YOUTUBE ANTI-UNSUBSCRIBE 30D & PROOF-OF-WATCH */}
      {subTab === 'youtube' && (
        <div className="space-y-5 text-xs">
          <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  <Youtube className="w-4 h-4 text-rose-600" />
                  Bouclier Anti-Triche &amp; Rétention 30 Jours YouTube Power-Boost
                </h4>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Rappel : Le CPV YouTube mesure uniquement les vues réelles ≥ 30s sur la vidéo YouTube (jamais liées aux vues Statut WhatsApp). Tout désabonnement avant 30 jours rétrograde le Trust Score (-15 pts) et récupère les gains dans le Grand Livre.
                </p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums">
                <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] text-slate-500">Actions vérifiées</div>
                  <div className="font-extrabold text-slate-900">{youtubeOverview?.stats.totalActions ?? 0}</div>
                </div>
                <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200">
                  <div className="text-[10px] text-emerald-700">Verrous 30j actifs</div>
                  <div className="font-extrabold text-emerald-800">{youtubeOverview?.stats.activeLocks ?? 0}</div>
                </div>
                <div className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200">
                  <div className="text-[10px] text-rose-700">Désabonnements punis</div>
                  <div className="font-extrabold text-rose-800">{youtubeOverview?.stats.penalizedCount ?? 0}</div>
                </div>
                <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200">
                  <div className="text-[10px] text-amber-800">Gains récupérés</div>
                  <div className="font-extrabold text-amber-900">
                    {formatMoney(youtubeOverview?.stats.totalClawedBackMinor ?? 0, 'XOF')}
                  </div>
                </div>
              </div>
            </div>

            {!youtubeOverview || youtubeOverview.protections.length === 0 ? (
              <p className="text-slate-500 py-6 text-center">
                Aucune action YouTube verrouillée pour le moment. Les vérifications Proof-of-Watch ≥ 30s et Abonnements s&apos;afficheront ici.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="py-2.5 px-3 font-bold">Campagne / Éditeur</th>
                      <th className="py-2.5 px-3 font-bold">Action · Durée</th>
                      <th className="py-2.5 px-3 font-bold">Verrou 30j</th>
                      <th className="py-2.5 px-3 font-bold text-right">Prime / Récupéré</th>
                      <th className="py-2.5 px-3 font-bold">Statut</th>
                      <th className="py-2.5 px-3 font-bold text-right">Anti-Triche</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {youtubeOverview.protections.map((prot) => {
                      const isPenalized = prot.status === 'clawed_back' || prot.status === 'unsubscribed_penalized';
                      return (
                        <tr key={prot.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-slate-900">{prot.campaign_title}</div>
                            <div className="text-[11px] text-slate-500">
                              {prot.publisher_name} · Trust {prot.trust_score}/100 · {prot.billing_model}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px]">
                            <div className="font-bold text-slate-800">{prot.action_type}</div>
                            <div className="text-slate-500">{prot.watch_seconds}s visionnées</div>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">
                            Jusqu&apos;au {formatDateTime(prot.lock_until)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            <div className="font-bold text-slate-900">
                              {formatMoney(prot.reward_minor, prot.currency)}
                            </div>
                            {prot.clawed_back_minor > 0 && (
                              <div className="text-[11px] text-rose-700 font-bold">
                                Récupéré : {formatMoney(prot.clawed_back_minor, prot.currency)}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                                isPenalized
                                  ? 'bg-rose-50 text-rose-800 border-rose-200'
                                  : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              }`}
                            >
                              {isPenalized ? `Puni (${prot.penalty_trust_delta} pts)` : 'Verrou 30j actif'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            {!isPenalized ? (
                              <button
                                type="button"
                                disabled={penalizingYoutubeId === prot.id}
                                onClick={() => void handleReportYoutubeUnsubscribe(prot.id)}
                                className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold text-[11px]"
                              >
                                {penalizingYoutubeId === prot.id ? 'Application...' : 'Signaler Désabonnement'}
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400 font-mono">Clôturé</span>
                            )}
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
      )}

      {/* 3. CONFIDENTIAL POLICIES */}
      {subTab === 'policies' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-3xl p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <Lock className="w-4 h-4 text-emerald-600" />
                Configurateur de Politique Confidentielle WhatsAds
              </h4>
              <span className="font-mono text-emerald-700 font-bold">Active : {activePolicy?.versionCode}</span>
            </div>

            {/* Dedicated Official Sentinelle & Alerts WhatsApp Number Configuration */}
            <div className="rounded-2xl bg-gradient-to-r from-emerald-50/90 via-teal-50/50 to-white border border-emerald-300 p-4 space-y-2.5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span className="font-extrabold text-slate-900 text-xs">
                    Numéro Officiel WhatsAds Alertes &amp; Sentinelle (Présence 24h)
                  </span>
                </div>
                <span className="text-[10px] font-mono font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded-full">
                  Diffusé en direct aux éditeurs
                </span>
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                Ce numéro est automatiquement transmis et affiché sur le tableau de bord de chaque éditeur (avec bouton direct <em>« Ouvrir sur WhatsApp »</em> en 1 clic). Il sert à valider le maintien en ligne 24h, activer les liens cliquables de statut et lancer vos audits surprises d’un simple clic sans robot scraper (0 risque de ban WhatsApp/Meta).
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <div className="relative flex-1 min-w-[220px]">
                  <input
                    type="text"
                    value={officialWhatsappNumber}
                    onChange={(e) => setOfficialWhatsappNumber(e.target.value)}
                    placeholder="+2290140355823"
                    className="w-full h-10 px-3 font-mono font-bold text-slate-900 bg-white border border-slate-300 rounded-xl focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
                <button
                  type="button"
                  disabled={savingSentinelNumber}
                  onClick={handleSaveSentinelNumber}
                  className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingSentinelNumber ? 'Enregistrement...' : 'Enregistrer le numéro'}</span>
                </button>
                {officialWhatsappNumber.replace(/[^\d]/g, '') && (
                  <a
                    href={`https://wa.me/${officialWhatsappNumber.replace(/[^\d]/g, '')}?text=${encodeURIComponent('Test audit Admin WhatsAds Sentinelle.')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-10 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs inline-flex items-center gap-1.5 shrink-0"
                    title="Ouvrir WhatsApp pour tester la ligne officielle"
                  >
                    <span>Tester lien wa.me</span>
                  </a>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Nom de version</label>
                <input
                  type="text"
                  value={policyTitle}
                  onChange={(e) => setPolicyTitle(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Mode Moteur Analyse</label>
                <select
                  value={engineMode}
                  onChange={(e) => setEngineMode(e.target.value as 'local_zero_cost' | 'hybrid_budget_capped')}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white"
                >
                  <option value="local_zero_cost">100% Local Zero-Cost ($0.00 API)</option>
                  <option value="hybrid_budget_capped">Hybride Plafonné (Gemini sur cas C ambigus)</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Plafond API Externe / jour (USD)</label>
                <input
                  type="number"
                  step="0.25"
                  min={0}
                  value={dailyApiCapUsd}
                  onChange={(e) => setDailyApiCapUsd(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Seuil Authenticité Décision A</label>
                <input
                  type="number"
                  min={40}
                  max={100}
                  value={minAuthA}
                  onChange={(e) => setMinAuthA(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Seuil Fiabilité Décision A</label>
                <input
                  type="number"
                  min={30}
                  max={100}
                  value={minRelA}
                  onChange={(e) => setMinRelA(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Plancher Revue (Décision C)</label>
                <input
                  type="number"
                  min={10}
                  max={90}
                  value={minAuthC}
                  onChange={(e) => setMinAuthC(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Vitesse max plausible (vues / h)</label>
                <input
                  type="number"
                  min={100}
                  value={maxDeltaPerHour}
                  onChange={(e) => setMaxDeltaPerHour(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Fenêtre Pointage Final min (heures)</label>
                <input
                  type="number"
                  min={12}
                  max={24}
                  value={minimumFinalWindowHours}
                  onChange={(e) => setMinimumFinalWindowHours(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Âge max d’une capture (minutes)</label>
                <input
                  type="number"
                  min={5}
                  max={60}
                  value={maxCaptureAgeMinutes}
                  onChange={(e) => setMaxCaptureAgeMinutes(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono"
                />
              </div>
              <div className="sm:col-span-2 rounded-2xl bg-slate-50 border border-slate-200 p-3 space-y-2">
                <div className="font-bold text-slate-900">Bouclier Persistance 24h &amp; Anti-Suppression Précoce</div>
                <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                  <input
                    type="checkbox"
                    checked={enforceSessionScheduleWindow}
                    onChange={(e) => setEnforceSessionScheduleWindow(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Verrouiller les créneaux futurs jusqu’à l’heure prévue (empêche de soumettre T+18h dès T+5 min)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                  <input
                    type="checkbox"
                    checked={enableTemporalPersistenceProbe}
                    onChange={(e) => setEnableTemporalPersistenceProbe(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Sonde GPS temporelle : détecter rafale initiale de clics suivie d’un silence ≥ 10h</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                  <input
                    type="checkbox"
                    checked={enableTopClockOcrCheck}
                    onChange={(e) => setEnableTopClockOcrCheck(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Vérification non pénalisante de l’heure barre d’état sur capture (Décision D si décalage fort)</span>
                </label>
              </div>
            </div>

            <button
              type="button"
              disabled={savingPolicy}
              onClick={handleSaveNewPolicy}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
            >
              <Save className="w-4 h-4" />
              {savingPolicy ? 'Publication...' : 'Publier et activer cette version WhatsAds'}
            </button>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-3xl p-5 space-y-4 text-xs">
            <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200 p-4 space-y-2 text-[11px] text-slate-700">
              <div className="flex items-center justify-between gap-2">
                <span className="font-extrabold text-emerald-950 text-xs">
                  Guide Admin &amp; Paramétrage · Persistance 24h, OCR Horloge &amp; Télémétrie
                </span>
                <span className="font-mono text-[10px] text-emerald-800 font-bold bg-white px-2 py-0.5 rounded border border-emerald-300">
                  Référentiel Règles
                </span>
              </div>
              <p>
                <strong>1. Verrou Horaire &amp; Créneaux :</strong> Le créneau T+0h valide la mise en ligne initiale. Le créneau final (T+{minimumFinalWindowHours}h) reste strictement verrouillé dans l’interface éditeur jusqu’à l’heure réelle pour empêcher toute soumission prématurée après seulement 5 minutes.
              </p>
              <p>
                <strong>2. Fraîcheur Capture &lt; {maxCaptureAgeMinutes} min :</strong> L’algorithme lit les métadonnées binaires (PNG <code className="font-mono text-emerald-800">tIME</code> ou JPEG EXIF) pour certifier que la capture a été prise après la génération du code session éphémère.
              </p>
              <p>
                <strong>3. Horloge Barre d’État OCR (Non pénalisante) :</strong> L’OCR extrait l’heure du téléphone en haut de l’écran. <em>Règle de sécurité :</em> Si l’heure est floue ou illisible, l’éditeur n’est <strong>JAMAIS pénalisé</strong>. Seule une incohérence flagrante (&gt; 45 min) déclenche une Décision D pour vérification.
              </p>
              <p>
                <strong>4. Sonde GPS Temporelle Anti-Suppression :</strong> Analyse la distribution temporelle des clics sur le lien court. Une rafale initiale (&lt; 30 min) suivie d’un silence plat (&ge; 10h) signale un statut supprimé et oriente en Décision D pour audit Sentinelle.
              </p>
              <p>
                <strong>5. Tarification Multi-Pays Pondérée :</strong> Si des spectateurs étrangers (ex: diaspora en Europe/USA/Côte d’Ivoire) regardent le statut, la rémunération est calculée selon le barème du pays de chaque visiteur réel avec plafonnement équitable (Loi de Réalité).
              </p>
              <p>
                <strong>6. Sécurité WhatsApp &amp; Zéro Ban Meta :</strong> WhatsAds n’utilise aucun scraper ou bot non officiel WhatsApp. Les audits se font via contact officiel enregistré ou lien direct d’arbitrage humain <code className="font-mono text-emerald-800">wa.me</code>, garantissant 0 risque de blocage.
              </p>
            </div>

            <h4 className="text-sm font-extrabold text-slate-900">Historique &amp; Rollback Versions</h4>
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {policyVersions.map((pv) => {
                const isVerActive = Boolean(pv.isActive ?? pv.active);
                return (
                  <div key={pv.versionCode} className="rounded-2xl border border-slate-200 p-3 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-mono font-bold text-slate-900">
                        {pv.versionCode} {isVerActive ? '· ACTIVE' : ''}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {pv.title} · Cap ${pv.rules?.dailyExternalApiCapUsd ?? 0}/j · T+{pv.rules?.minimumFinalWindowHours ?? 18}h
                      </div>
                    </div>
                    {!isVerActive && (
                      <button
                        type="button"
                        onClick={() => void handleRollbackPolicy(pv.versionCode)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Restaurer
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 4. ROBUSTNESS LAB */}
      {subTab === 'lab' && (
        <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <Cpu className="w-4 h-4 text-emerald-600" />
                Laboratoire de Robustesse WhatsAds Mark (Simulation $0.00 Locale)
              </h4>
              <p className="text-slate-600 mt-0.5">
                Teste en direct la résistance du marquage invisible LSB + PNG tEXt et du dHash perceptuel sur 4 scénarios.
              </p>
            </div>
            <button
              type="button"
              disabled={runningLab}
              onClick={handleRunRobustnessLab}
              className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold"
            >
              {runningLab ? 'Simulation...' : 'Exécuter le test 4 scénarios ($0.00)'}
            </button>
          </div>

          {labReport && (
            <div className="space-y-3">
              <div className="font-mono font-bold text-emerald-700">
                Résultat : {labReport.passedScenarios}/{labReport.totalScenarios} scénarios validés ({labReport.robustnessScorePercent}%) · Coût externe : $
                {Number(labReport.apiCostUsd || 0).toFixed(2)}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {labReport.scenarios.map((r) => (
                  <div key={r.name} className="rounded-2xl border border-slate-200 p-3.5 space-y-1">
                    <div className="flex items-center justify-between font-bold">
                      <span>{r.name}</span>
                      <span className={r.passed ? 'text-emerald-700' : 'text-rose-700'}>
                        {r.passed ? 'RÉUSSI ✓' : 'ÉCHEC'}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      Filigrane : {r.watermarkRecovered ? 'Extrait' : 'Altéré/Absent'} · Similarité dHash :{' '}
                      {Math.round(r.dhashSimilarity * 100)}%
                    </div>
                    <p className="text-slate-600">{r.description}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 5. AUDIT LOGS */}
      {subTab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-3 text-xs">
          <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Activity className="w-4 h-4 text-emerald-600" />
            Journal d’Audit Immuable WhatsAds ({auditLogs.length})
          </h4>
          <div className="space-y-1.5 max-h-96 overflow-y-auto">
            {auditLogs.map((log) => (
              <div key={log.id} className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono font-bold text-slate-900">{log.action}</span> ·{' '}
                  <span className="text-slate-600">{log.actor_role}</span> ·{' '}
                  <span className="font-mono text-slate-500">{log.target_type}</span>
                </div>
                <span className="font-mono text-[11px] text-slate-500">{formatDateTime(log.created_at)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Proof Detail Modal */}
      {selectedProofDetail && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white text-slate-900 rounded-3xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-base font-extrabold">Inspection Forensics Confidentielle WhatsAds</h4>
              <button
                type="button"
                onClick={() => setSelectedProofDetail(null)}
                className="px-3 py-1 rounded-lg bg-slate-100 font-bold"
              >
                Fermer
              </button>
            </div>
            {(() => {
              const proofMediaUrl = (selectedProofDetail.proof as { proof_media_url?: string } | undefined)?.proof_media_url;
              if (!proofMediaUrl) return null;
              const isVideo = /\.(mp4|webm|mov)(\?|$)/i.test(proofMediaUrl);
              return (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                    <span>Capture déposée (Cloudflare R2 / Asset persistant)</span>
                    <a
                      href={proofMediaUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-emerald-700 hover:underline font-mono"
                    >
                      Ouvrir l’original
                    </a>
                  </div>
                  {isVideo ? (
                    <video src={proofMediaUrl} controls className="w-full max-h-72 rounded-xl bg-black" />
                  ) : (
                    <img
                      src={proofMediaUrl}
                      alt="Capture justificative soumise"
                      referrerPolicy="no-referrer"
                      className="w-full max-h-72 object-contain rounded-xl bg-slate-900"
                    />
                  )}
                </div>
              );
            })()}
            <pre className="bg-slate-950 text-emerald-300 rounded-2xl p-4 overflow-x-auto font-mono text-[11px] leading-relaxed">
              {JSON.stringify(selectedProofDetail, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
