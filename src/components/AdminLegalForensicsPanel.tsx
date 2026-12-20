import { useCallback, useEffect, useState } from 'react';
import {
  Scale,
  ShieldAlert,
  FileText,
  Download,
  RefreshCw,
  Search,
  UserCheck,
  Gavel,
  Eye,
  Clock,
  Globe,
  Shield,
  CheckCircle2,
  AlertTriangle,
  X,
  Users,
  Fingerprint,
  MapPin,
  Radio,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime, formatMoney } from '../lib/formatters.ts';
import { exportHtmlToPdf } from '../lib/pdfExport.ts';

type ForensicSeverity = 'low' | 'medium' | 'high' | 'critical';
type LegalVerdictStatus =
  | 'recorded'
  | 'under_review'
  | 'under_legal_review'
  | 'confirmed_offense'
  | 'escalated_legal'
  | 'dismissed';

interface LegalForensicIncidentView {
  id: string;
  occurredAt: string;
  exactTimeHms: string;
  userId: string | null;
  userEmail: string | null;
  userName: string | null;
  userRole: string | null;
  actorType: string;
  subscriberRef: string | null;
  campaignId: string | null;
  campaignTitle: string | null;
  reservationId: string | null;
  channelType: string;
  sourceModule: string;
  incidentCategory: string;
  methodCode: string;
  severity: ForensicSeverity;
  actionTaken: string;
  cause: string;
  reason: string;
  financialImpactMinor: number;
  currency: string;
  ipMasked: string | null;
  ipHash: string | null;
  countryClaimed: string | null;
  countryDetected: string | null;
  ispOrAsn: string | null;
  browserTimezone: string | null;
  browserLocale: string | null;
  latencyMs: number | null;
  webrtcLeak: boolean;
  userAgent: string | null;
  deviceFingerprint: string | null;
  referrerHost: string | null;
  requestPath: string | null;
  httpStatus: number | null;
  headersSnapshot: Record<string, unknown>;
  rawEvidence: Record<string, unknown>;
  evidenceSha256: string;
  legalStatus: LegalVerdictStatus;
  legalNote: string | null;
  judgedBy: string | null;
  judgedAt: string | null;
  groupKey?: string | null;
  occurrenceCount?: number;
  lastOccurredAt?: string | null;
  replayTrail?: Array<{ ts: string; type?: string | null; path?: string | null; sub?: string | null }>;
  isLegacyHydrated?: boolean;
  city?: string | null;
  district?: string | null;
  region?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  deviceType?: string | null;
  osName?: string | null;
  browserName?: string | null;
  connectionType?: string | null;
  publisherId?: string | null;
  publisherName?: string | null;
}

interface SpectatorGeoTraceItem {
  id: string;
  sourceKind: 'tracking_event' | 'calibration_probe' | 'web_ad_event';
  occurredAt: string;
  exactTimeHms: string;
  subscriberRef: string;
  eventType: string;
  status: string;
  rejectionReason: string | null;
  campaignId: string | null;
  campaignTitle: string | null;
  publisherId: string | null;
  publisherName: string | null;
  channelType: string;
  continent: string | null;
  countryCode: string | null;
  region: string | null;
  city: string | null;
  district: string | null;
  latitude: number | null;
  longitude: number | null;
  deviceType: string | null;
  osName: string | null;
  browserName: string | null;
  connectionType: string | null;
  ipHash: string | null;
  ipMasked: string | null;
  ispOrAsn: string | null;
  browserTimezone: string | null;
  browserLocale: string | null;
  latencyMs: number | null;
  webrtcLeak: boolean;
  evidenceSha256: string;
}

interface CompiledUserLegalDossier {
  userId: string;
  userName: string;
  userEmail: string;
  userRole: string;
  accountStatus: string;
  trustScore: number | null;
  kycStatus: string;
  incidentsCount: number;
  subscriberIncidentsCount: number;
  criticalCount: number;
  highCount: number;
  totalFinancialImpactMinor: number;
  currency: string;
  channelsInvolved: string[];
  methodsUsed: string[];
  campaignsImpacted: Array<{ id: string; title: string; channelType: string; count: number }>;
  firstOffenseAt: string;
  lastOffenseAt: string;
  legalStatus: LegalVerdictStatus;
  legalRiskLevel: ForensicSeverity;
  legalNote: string | null;
  judgedBy: string | null;
  judgedAt: string | null;
}

interface LegalForensicsOverviewPayload {
  kpis: {
    totalIncidents: number;
    filteredIncidentsCount: number;
    compiledDossiersCount: number;
    vpnAndProxyBlocked: number;
    botAndBurstBlocked: number;
    tamperAndFakeBlocked: number;
    affectedCampaignsCount: number;
    budgetProtectedMinor: number;
    confirmedOffensesCount: number;
    totalSpectatorEvents?: number;
    rejectedSpectatorEvents?: number;
  };
  facets: {
    channels: Array<{ channel: string; count: number }>;
    methods: Array<{ method: string; count: number }>;
    campaigns?: Array<{ id: string; title: string }>;
    publishers?: Array<{ id: string; publicName: string; city: string | null; countryCode: string }>;
  };
  incidents: LegalForensicIncidentView[];
  dossiers: CompiledUserLegalDossier[];
  spectatorEvents?: SpectatorGeoTraceItem[];
}

interface UserLegalDossierDetailPayload {
  user: {
    id: string;
    fullName: string;
    email: string;
    phone: string | null;
    role: string;
    countryCode: string;
    kycStatus: string;
    status: string;
    createdAt: string;
    publisherId: string | null;
    publicName: string | null;
    trustScore: number | null;
  };
  dossier: {
    legalStatus: LegalVerdictStatus;
    legalRiskLevel: ForensicSeverity;
    legalNote: string | null;
    judgedBy: string | null;
    judgedAt: string | null;
    totalIncidents: number;
    subscriberIncidentsCount: number;
    totalFinancialImpactMinor: number;
    currency: string;
    methodsSummary: Record<string, number>;
    campaignsImpacted: Array<{ id: string; title: string; channelType: string; incidentsCount: number }>;
    dossierSha256: string;
  };
  chronologicalTimeline: LegalForensicIncidentView[];
  spectatorTimeline?: SpectatorGeoTraceItem[];
}

export interface AdminLegalForensicsPanelProps {
  onMessage?: (m: string) => void;
  onError?: (e: string) => void;
}

function escapeHtml(raw: unknown): string {
  const s = String(raw ?? '');
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const LEGAL_STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  recorded: { label: 'Consigné (Preuve Scellée)', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  under_review: { label: 'Sous surveillance auto', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  under_legal_review: { label: 'Instruction Juridique', cls: 'bg-amber-100 text-amber-900 border-amber-300' },
  confirmed_offense: { label: 'Infraction Confirmée', cls: 'bg-rose-100 text-rose-900 border-rose-300' },
  escalated_legal: { label: 'Contentieux / Poursuites', cls: 'bg-red-900 text-white border-red-950' },
  dismissed: { label: 'Classé sans suite', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
};

const SEVERITY_BADGES: Record<string, string> = {
  critical: 'bg-rose-600 text-white',
  high: 'bg-orange-100 text-orange-900 border border-orange-300',
  medium: 'bg-amber-100 text-amber-900 border border-amber-200',
  low: 'bg-slate-100 text-slate-700 border border-slate-200',
};

export function AdminLegalForensicsPanel({ onMessage, onError }: AdminLegalForensicsPanelProps) {
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<LegalForensicsOverviewPayload | null>(null);
  const [viewMode, setViewMode] = useState<'dossiers' | 'timeline' | 'spectators'>('dossiers');

  // Filters
  const [searchQ, setSearchQ] = useState('');
  const [channelFilter, setChannelFilter] = useState('ALL');
  const [actorFilter, setActorFilter] = useState('ALL');
  const [methodFilter, setMethodFilter] = useState('ALL');
  const [severityFilter, setSeverityFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [campaignFilter, setCampaignFilter] = useState('ALL');
  const [publisherFilter, setPublisherFilter] = useState('ALL');
  const [spectatorStatusFilter, setSpectatorStatusFilter] = useState('ALL');

  // Selected Detail States
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [dossierDetail, setDossierDetail] = useState<UserLegalDossierDetailPayload | null>(null);
  const [loadingDossier, setLoadingDossier] = useState(false);
  const [inspectedIncident, setInspectedIncident] = useState<LegalForensicIncidentView | null>(null);

  // Legal Judgment Form
  const [judgmentStatus, setJudgmentStatus] = useState<LegalVerdictStatus>('confirmed_offense');
  const [judgmentRisk, setJudgmentRisk] = useState<ForensicSeverity>('high');
  const [judgmentAction, setJudgmentAction] = useState<'none' | 'suspend' | 'ban' | 'reactivate'>('none');
  const [judgmentNote, setJudgmentNote] = useState('');
  const [submittingJudgment, setSubmittingJudgment] = useState(false);

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (searchQ.trim()) params.set('q', searchQ.trim());
      if (channelFilter !== 'ALL') params.set('channelType', channelFilter);
      if (actorFilter !== 'ALL') params.set('actorType', actorFilter);
      if (methodFilter !== 'ALL') params.set('methodCode', methodFilter);
      if (severityFilter !== 'ALL') params.set('severity', severityFilter);
      if (statusFilter !== 'ALL') params.set('legalStatus', statusFilter);
      if (campaignFilter !== 'ALL') params.set('campaignId', campaignFilter);
      if (publisherFilter !== 'ALL') params.set('publisherId', publisherFilter);
      if (spectatorStatusFilter !== 'ALL') params.set('spectatorStatus', spectatorStatusFilter);
      const data = await apiRequest<LegalForensicsOverviewPayload>(
        `/api/v1/admin/legal-forensics${params.toString() ? `?${params.toString()}` : ''}`
      );
      setOverview(data);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur chargement des dossiers juridiques.');
    } finally {
      setLoading(false);
    }
  }, [
    searchQ,
    channelFilter,
    actorFilter,
    methodFilter,
    severityFilter,
    statusFilter,
    campaignFilter,
    publisherFilter,
    spectatorStatusFilter,
    onError,
  ]);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview]);

  const openUserDossier = async (userId: string) => {
    setSelectedUserId(userId);
    setLoadingDossier(true);
    try {
      const detail = await apiRequest<UserLegalDossierDetailPayload>(
        `/api/v1/admin/legal-forensics/users/${encodeURIComponent(userId)}`
      );
      setDossierDetail(detail);
      setJudgmentStatus(detail.dossier.legalStatus === 'recorded' ? 'under_legal_review' : detail.dossier.legalStatus);
      setJudgmentRisk(detail.dossier.legalRiskLevel);
      setJudgmentNote(detail.dossier.legalNote || '');
      setJudgmentAction('none');
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Impossible d’ouvrir le dossier utilisateur.');
      setSelectedUserId(null);
    } finally {
      setLoadingDossier(false);
    }
  };

  const submitLegalJudgment = async (target: { userId?: string | null; incidentId?: string | null }) => {
    setSubmittingJudgment(true);
    try {
      await apiRequest('/api/v1/admin/legal-forensics/judge', {
        method: 'POST',
        body: {
          userId: target.userId || null,
          incidentId: target.incidentId || null,
          legalStatus: judgmentStatus,
          legalRiskLevel: judgmentRisk,
          accountAction: target.userId ? judgmentAction : 'none',
          legalNote: judgmentNote.trim() || null,
        },
      });
      onMessage?.('Décision du Service Juridique enregistrée et scellée au registre d’audit.');
      await fetchOverview();
      if (target.userId) {
        await openUserDossier(target.userId);
      }
      if (target.incidentId) {
        setInspectedIncident(null);
      }
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur lors de l’enregistrement du verdict juridique.');
    } finally {
      setSubmittingJudgment(false);
    }
  };

  const handleExportDossierPdf = (detail: UserLegalDossierDetailPayload) => {
    const timelineRows = detail.chronologicalTimeline
      .map(
        (inc) => `
      <tr>
        <td style="white-space:nowrap;font-family:monospace;">${escapeHtml(inc.exactTimeHms)}</td>
        <td>${escapeHtml(inc.actorType)}${inc.subscriberRef ? `<br/><small>Spectateur: ${escapeHtml(inc.subscriberRef)}</small>` : ''}${inc.publisherName ? `<br/><small>Éditeur: ${escapeHtml(inc.publisherName)}</small>` : ''}</td>
        <td>${escapeHtml(inc.channelType)}<br/><small>${escapeHtml(inc.campaignTitle || '-')}</small></td>
        <td><strong>${escapeHtml(inc.methodCode)}</strong><br/><small>${escapeHtml(inc.severity.toUpperCase())}</small></td>
        <td><strong>${escapeHtml(inc.cause)}</strong><br/>${escapeHtml(inc.reason)}</td>
        <td style="font-family:monospace;font-size:10px;">
          IP: ${escapeHtml(inc.ipMasked || '-')} (${escapeHtml(inc.ipHash || '-')})<br/>
          Pays: ${escapeHtml(inc.countryClaimed || '?')} -> ${escapeHtml(inc.countryDetected || '?')} · Ville/Quartier: ${escapeHtml(inc.city || '-')} / ${escapeHtml(inc.district || '-')}<br/>
          ${inc.latitude != null && inc.longitude != null ? `GPS: ${inc.latitude.toFixed(4)}, ${inc.longitude.toFixed(4)}<br/>` : ''}
          TZ: ${escapeHtml(inc.browserTimezone || '-')} · RTT: ${inc.latencyMs !== null ? `${inc.latencyMs}ms` : '-'}<br/>
          WebRTC: ${inc.webrtcLeak ? 'FUITE' : 'Non'} · SHA: ${escapeHtml(inc.evidenceSha256.slice(0, 14))}
        </td>
        <td>${escapeHtml(formatMoney(inc.financialImpactMinor, inc.currency))}</td>
      </tr>`
      )
      .join('');

    const htmlBody = `
      <div style="border:1px solid #cbd5e1;padding:12px;border-radius:8px;background:#f8fafc;margin-bottom:14px;">
        <div><strong>Titulaire du compte :</strong> ${escapeHtml(detail.user.fullName)} (${escapeHtml(detail.user.email)})</div>
        <div><strong>ID Compte :</strong> ${escapeHtml(detail.user.id)} · <strong>Rôle :</strong> ${escapeHtml(detail.user.role)} · <strong>Pays :</strong> ${escapeHtml(detail.user.countryCode)}</div>
        <div><strong>Statut compte :</strong> ${escapeHtml(detail.user.status)} · <strong>KYC :</strong> ${escapeHtml(detail.user.kycStatus)} · <strong>Trust Score :</strong> ${detail.user.trustScore ?? '-'}</div>
        <div><strong>Décision Juridique :</strong> ${escapeHtml(LEGAL_STATUS_LABELS[detail.dossier.legalStatus]?.label || detail.dossier.legalStatus)} · <strong>Risque :</strong> ${escapeHtml(detail.dossier.legalRiskLevel.toUpperCase())}</div>
        <div><strong>Exposition financière protégée :</strong> ${escapeHtml(formatMoney(detail.dossier.totalFinancialImpactMinor, detail.dossier.currency))}</div>
        <div><strong>Empreinte SHA-256 du Dossier :</strong> <code>${escapeHtml(detail.dossier.dossierSha256)}</code></div>
        ${detail.dossier.legalNote ? `<div style="margin-top:6px;"><strong>Note Juridique :</strong> ${escapeHtml(detail.dossier.legalNote)}</div>` : ''}
      </div>
      <h2>Chronologie des Faits &amp; Preuves Techniques (Ordre Antéchronologique)</h2>
      <table>
        <thead>
          <tr>
            <th>Horodatage exact (UTC)</th>
            <th>Acteur / Abonné</th>
            <th>Canal &amp; Campagne</th>
            <th>Méthode / Tactique</th>
            <th>Cause &amp; Motif Détaillé</th>
            <th>Télémétrie Réseau &amp; Preuve</th>
            <th>Impact Protégé</th>
          </tr>
        </thead>
        <tbody>${timelineRows}</tbody>
      </table>
    `;
    exportHtmlToPdf(`Dossier Juridique WhatsAds — ${escapeHtml(detail.user.fullName)}`, htmlBody);
  };

  const handleExportDossierJson = (detail: UserLegalDossierDetailPayload) => {
    const blob = new Blob([JSON.stringify(detail, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `whatsads-dossier-juridique-${detail.user.id.slice(0, 8)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const kpis = overview?.kpis;

  return (
    <div className="space-y-5">
      {/* Banner */}
      <div className="bg-slate-900 text-white rounded-3xl p-5 border border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-3xl">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-400">
            <Scale className="w-4 h-4" />
            Service Juridique &amp; Cellule Forensique Anti-Fraude
          </div>
          <h3 className="text-lg font-extrabold">
            Registre Judiciaire Seconde par Seconde, Carte des Visites &amp; Traçabilité Spectateurs
          </h3>
          <p className="text-xs text-slate-300 leading-relaxed">
            Consignation automatique et scellée en SHA-256 de chaque spectateur et chaque tentative (liens <code>/t/...</code>, sondes quartier <code>/c/...</code>, tag <code>/whatsads.js</code>, usurpations de domaine, VPN/Proxy, latence anormale, fuite WebRTC, fuseau contradictoire, bots, rafales, captures retouchées IA, numéros VoIP, désabonnements YouTube 30j) avec ville, quartier, coordonnées GPS et appareil sur WhatsApp, TikTok, YouTube, Sites Web, CAPI &amp; Auth.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchOverview()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Actualiser le registre
        </button>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1">
          <div className="text-[11px] font-semibold text-slate-500">Incidents Consignés</div>
          <div className="text-2xl font-extrabold text-slate-900">{kpis?.totalIncidents ?? 0}</div>
          <div className="text-[10px] text-slate-500">{kpis?.affectedCampaignsCount ?? 0} campagne(s) concernée(s)</div>
        </div>
        <div className="bg-white border border-sky-200 rounded-2xl p-4 space-y-1">
          <div className="text-[11px] font-semibold text-sky-800">Spectateurs Tracés</div>
          <div className="text-2xl font-extrabold text-sky-900">{kpis?.totalSpectatorEvents ?? 0}</div>
          <div className="text-[10px] text-rose-600 font-semibold">
            {kpis?.rejectedSpectatorEvents ?? 0} rejeté(s) · Geo &amp; SHA-256
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1">
          <div className="text-[11px] font-semibold text-slate-500">Dossiers Utilisateurs</div>
          <div className="text-2xl font-extrabold text-slate-900">{kpis?.compiledDossiersCount ?? 0}</div>
          <div className="text-[10px] text-rose-600 font-semibold">
            {kpis?.confirmedOffensesCount ?? 0} infraction(s) confirmée(s)
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1">
          <div className="text-[11px] font-semibold text-slate-500">VPN / Proxy / WebRTC / RTT</div>
          <div className="text-2xl font-extrabold text-amber-600">{kpis?.vpnAndProxyBlocked ?? 0}</div>
          <div className="text-[10px] text-slate-500">Neutralisés silencieusement (0 F)</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1">
          <div className="text-[11px] font-semibold text-slate-500">Bots &amp; Rafales Bloqués</div>
          <div className="text-2xl font-extrabold text-indigo-700">{kpis?.botAndBurstBlocked ?? 0}</div>
          <div className="text-[10px] text-slate-500">Trafic automatisé filtré</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1">
          <div className="text-[11px] font-semibold text-slate-500">Preuves IA / VoIP / YT 30j</div>
          <div className="text-2xl font-extrabold text-rose-600">{kpis?.tamperAndFakeBlocked ?? 0}</div>
          <div className="text-[10px] text-slate-500">Falsifications interceptées</div>
        </div>
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 space-y-1">
          <div className="text-[11px] font-semibold text-emerald-800">Budget Annonceurs Protégé</div>
          <div className="text-xl font-extrabold text-emerald-900 font-mono">
            {formatMoney(kpis?.budgetProtectedMinor ?? 0, 'XOF')}
          </div>
          <div className="text-[10px] text-emerald-700">Zéro facturation frauduleuse</div>
        </div>
      </div>

      {/* Filters & View Mode Switcher */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap p-1 rounded-xl bg-slate-100 border border-slate-200 gap-1">
            <button
              type="button"
              onClick={() => setViewMode('dossiers')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 ${
                viewMode === 'dossiers' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Dossiers par Compte &amp; Abonnés ({overview?.dossiers.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('timeline')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 ${
                viewMode === 'timeline' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              Journal Seconde par Seconde ({overview?.incidents.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('spectators')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 ${
                viewMode === 'spectators' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              Suivi Spectateurs &amp; Télémétrie Géo ({overview?.spectatorEvents?.length ?? 0})
            </button>
          </div>

          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Rechercher compte, abonné, campagne, IP hash, méthode..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
          <select
            value={channelFilter}
            onChange={(e) => setChannelFilter(e.target.value)}
            className="text-xs border border-slate-300 rounded-xl px-2.5 py-2 bg-white"
          >
            <option value="ALL">Tous canaux</option>
            {(overview?.facets.channels || []).map((c) => (
              <option key={c.channel} value={c.channel}>
                {c.channel} ({c.count})
              </option>
            ))}
          </select>

          <select
            value={publisherFilter}
            onChange={(e) => setPublisherFilter(e.target.value)}
            className="text-xs border border-slate-300 rounded-xl px-2.5 py-2 bg-white"
          >
            <option value="ALL">Tous éditeurs</option>
            {(overview?.facets.publishers || []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.publicName}{p.city ? ` (${p.city})` : ''}
              </option>
            ))}
          </select>

          <select
            value={campaignFilter}
            onChange={(e) => setCampaignFilter(e.target.value)}
            className="text-xs border border-slate-300 rounded-xl px-2.5 py-2 bg-white"
          >
            <option value="ALL">Toutes campagnes</option>
            {(overview?.facets.campaigns || []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>

          <select
            value={actorFilter}
            onChange={(e) => setActorFilter(e.target.value)}
            className="text-xs border border-slate-300 rounded-xl px-2.5 py-2 bg-white"
          >
            <option value="ALL">Tous acteurs</option>
            <option value="publisher">Éditeurs</option>
            <option value="subscriber">Abonnés / Contacts</option>
            <option value="visitor">Visiteurs / Clics</option>
            <option value="advertiser">Annonceurs</option>
            <option value="agency">Agences</option>
            <option value="system">Système / Webhooks</option>
          </select>

          <select
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value)}
            className="text-xs border border-slate-300 rounded-xl px-2.5 py-2 bg-white"
          >
            <option value="ALL">Toutes tactiques</option>
            {(overview?.facets.methods || []).map((m) => (
              <option key={m.method} value={m.method}>
                {m.method} ({m.count})
              </option>
            ))}
          </select>

          <select
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            className="text-xs border border-slate-300 rounded-xl px-2.5 py-2 bg-white"
          >
            <option value="ALL">Toutes gravités</option>
            <option value="critical">Critique</option>
            <option value="high">Élevée</option>
            <option value="medium">Moyenne</option>
            <option value="low">Faible (mineur)</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-xs border border-slate-300 rounded-xl px-2.5 py-2 bg-white"
          >
            <option value="ALL">Tous statuts juridiques</option>
            <option value="recorded">Consigné</option>
            <option value="under_legal_review">Instruction Juridique</option>
            <option value="confirmed_offense">Infraction Confirmée</option>
            <option value="escalated_legal">Contentieux / Poursuites</option>
            <option value="dismissed">Classé sans suite</option>
          </select>

          <select
            value={spectatorStatusFilter}
            onChange={(e) => setSpectatorStatusFilter(e.target.value)}
            className="text-xs border border-slate-300 rounded-xl px-2.5 py-2 bg-white"
          >
            <option value="ALL">Verdict spectateur (Tous)</option>
            <option value="validated">Validés uniquement</option>
            <option value="rejected">Rejetés / Fraude</option>
          </select>
        </div>
      </div>

      {/* VIEW 1: COMPILED USER DOSSIERS */}
      {viewMode === 'dossiers' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          {!overview || overview.dossiers.length === 0 ? (
            <div className="p-10 text-center space-y-2 text-slate-500">
              <Shield className="w-8 h-8 mx-auto text-emerald-500" />
              <div className="text-sm font-bold text-slate-800">Aucun dossier litigieux correspondant aux filtres</div>
              <p className="text-xs">Tout incident capturé sur un utilisateur ou l’un de ses abonnés apparaîtra ici.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 uppercase text-[10px] font-bold border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Titulaire &amp; Rôle</th>
                    <th className="px-4 py-3">Incidents (dont Abonnés)</th>
                    <th className="px-4 py-3">Canaux &amp; Campagnes</th>
                    <th className="px-4 py-3">Tactiques / Méthodes</th>
                    <th className="px-4 py-3">Exposition Protégée</th>
                    <th className="px-4 py-3">Statut Juridique</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {overview.dossiers.map((d) => {
                    const st = LEGAL_STATUS_LABELS[d.legalStatus] || LEGAL_STATUS_LABELS.recorded;
                    return (
                      <tr key={d.userId} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900">{d.userName}</div>
                          <div className="text-[11px] text-slate-500">{d.userEmail}</div>
                          <div className="flex flex-wrap gap-1 mt-1">
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[10px]">
                              {d.userRole}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded font-semibold text-[10px] ${
                                d.accountStatus === 'active'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {d.accountStatus}
                            </span>
                            {d.trustScore !== null && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px]">
                                TS {d.trustScore}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-extrabold text-slate-900 text-sm">{d.incidentsCount} fait(s)</div>
                          <div className="text-[11px] text-slate-600">
                            {d.subscriberIncidentsCount} via abonnés/visiteurs
                          </div>
                          <div className="text-[10px] text-rose-700 font-semibold">
                            {d.criticalCount} crit. · {d.highCount} élev.
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1 mb-1">
                            {d.channelsInvolved.map((ch) => (
                              <span
                                key={ch}
                                className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 font-semibold text-[10px]"
                              >
                                {ch}
                              </span>
                            ))}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {d.campaignsImpacted.length} campagne(s) impactée(s)
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1 max-w-xs">
                            {d.methodsUsed.slice(0, 4).map((m) => (
                              <span
                                key={m}
                                className="px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-900 font-mono text-[10px]"
                              >
                                {m}
                              </span>
                            ))}
                            {d.methodsUsed.length > 4 && (
                              <span className="text-[10px] text-slate-500">+{d.methodsUsed.length - 4}</span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-400 mt-1">
                            Dernier fait : {formatDateTime(d.lastOffenseAt)}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono font-bold text-slate-900">
                          {formatMoney(d.totalFinancialImpactMinor, d.currency)}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-block px-2 py-1 rounded-lg border text-[10px] font-bold ${st.cls}`}>
                            {st.label}
                          </span>
                          {d.judgedBy && (
                            <div className="text-[10px] text-slate-500 mt-1">Par {d.judgedBy}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => void openUserDossier(d.userId)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-[11px]"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Ouvrir Dossier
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

      {/* VIEW 2: SECOND-BY-SECOND CHRONOLOGICAL LEDGER */}
      {viewMode === 'timeline' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          {!overview || overview.incidents.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Aucun événement enregistré pour ces critères.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 uppercase text-[10px] font-bold border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-3">Heure (UTC)</th>
                    <th className="px-3 py-3">Compte / Abonné</th>
                    <th className="px-3 py-3">Canal &amp; Campagne</th>
                    <th className="px-3 py-3">Méthode &amp; Gravité</th>
                    <th className="px-3 py-3">Cause &amp; Motif</th>
                    <th className="px-3 py-3">Réseau / Geo / WebRTC</th>
                    <th className="px-3 py-3 text-right">Preuve</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {overview.incidents.map((inc) => (
                    <tr key={inc.id} className="hover:bg-slate-50/80">
                      <td className="px-3 py-2.5 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                        {inc.exactTimeHms}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-bold text-slate-900">{inc.userName || 'Visiteur Anonyme'}</div>
                        <div className="text-[10px] text-slate-500">{inc.actorType}</div>
                        {inc.subscriberRef && (
                          <div className="text-[10px] font-mono text-indigo-700">
                            Abonné: {inc.subscriberRef}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 font-semibold text-[10px]">
                          {inc.channelType}
                        </span>
                        <div className="text-[11px] text-slate-600 truncate max-w-[160px]" title={inc.campaignTitle || ''}>
                          {inc.campaignTitle || inc.sourceModule}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-900 border border-rose-200 font-mono text-[10px]">
                          {inc.methodCode}
                        </span>
                        <div className="mt-1 flex items-center gap-1.5">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${SEVERITY_BADGES[inc.severity] || SEVERITY_BADGES.medium}`}>
                            {inc.severity.toUpperCase()}
                          </span>
                          {(inc.occurrenceCount || 1) > 1 && (
                            <span className="font-mono text-[10px] font-bold text-slate-700">
                              ×{inc.occurrenceCount}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 max-w-xs">
                        <div className="font-semibold text-slate-900">{inc.cause}</div>
                        <div className="text-[11px] text-slate-600 line-clamp-2">{inc.reason}</div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[10px] text-slate-600">
                        <div>IP: {inc.ipMasked || '-'}</div>
                        <div>
                          Geo: {inc.countryClaimed || '?'} → {inc.countryDetected || '?'}
                          {inc.latencyMs !== null ? ` · ${inc.latencyMs}ms` : ''}
                        </div>
                        {(inc.city || inc.district) && (
                          <div className="text-emerald-700 font-semibold">
                            {[inc.city, inc.district].filter(Boolean).join(' · ')}
                            {inc.latitude != null && inc.longitude != null
                              ? ` (${inc.latitude.toFixed(3)}, ${inc.longitude.toFixed(3)})`
                              : ''}
                          </div>
                        )}
                        {inc.publisherName && (
                          <div className="text-slate-500">Éditeur : {inc.publisherName}</div>
                        )}
                        {inc.webrtcLeak && (
                          <span className="text-rose-700 font-bold">FUITE WEBRTC</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-1">
                        <button
                          type="button"
                          onClick={() => setInspectedIncident(inc)}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-[11px]"
                        >
                          Inspecter
                        </button>
                        {inc.userId && (
                          <button
                            type="button"
                            onClick={() => void openUserDossier(inc.userId!)}
                            className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-[11px]"
                          >
                            Dossier
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* VIEW 3: ALL SPECTATORS GEO-TELEMETRY & ANTI-FRAUD LEDGER */}
      {viewMode === 'spectators' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-4 py-3 bg-emerald-50/70 border-b border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-bold text-emerald-950">
              <MapPin className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                Journal exhaustif des spectateurs &amp; abonnés (validés + rejets anti-fraude) synchronisé avec la Carte des Visites
              </span>
            </div>
            <span className="font-mono text-[11px] text-emerald-800">
              {overview?.spectatorEvents?.length ?? 0} événement(s) tracé(s)
            </span>
          </div>
          {!overview?.spectatorEvents || overview.spectatorEvents.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Aucun événement spectateur enregistré pour ces critères.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 uppercase text-[10px] font-bold border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-3">Horodatage UTC</th>
                    <th className="px-3 py-3">Spectateur / Abonné</th>
                    <th className="px-3 py-3">Éditeur &amp; Campagne</th>
                    <th className="px-3 py-3">Localisation GPS &amp; Quartier</th>
                    <th className="px-3 py-3">Appareil &amp; Réseau</th>
                    <th className="px-3 py-3">Verdict &amp; Preuve SHA-256</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {overview.spectatorEvents.map((ev) => {
                    const isRejected = ev.status !== 'validated';
                    return (
                      <tr key={ev.id} className={isRejected ? 'bg-rose-50/40 hover:bg-rose-50/70' : 'hover:bg-slate-50/80'}>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                          <div>{ev.exactTimeHms}</div>
                          <div className="text-[10px] text-slate-500">
                            {ev.sourceKind === 'calibration_probe'
                              ? 'Sonde /c/...'
                              : ev.sourceKind === 'web_ad_event'
                              ? `Web ${ev.eventType.replace(/^web_/, '')}`
                              : `Event ${ev.eventType}`}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-mono font-bold text-indigo-800">{ev.subscriberRef}</div>
                          {ev.ipHash && (
                            <div className="text-[10px] font-mono text-slate-500">IP Hash: {ev.ipHash.slice(0, 14)}</div>
                          )}
                          {ev.ipMasked && (
                            <div className="text-[10px] font-mono text-slate-500">IP: {ev.ipMasked}</div>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-bold text-slate-900">{ev.publisherName || ev.publisherId || 'Direct'}</div>
                          <div className="text-[11px] text-slate-600 truncate max-w-[180px]" title={ev.campaignTitle || ''}>
                            {ev.campaignTitle || '-'}
                          </div>
                          <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[10px]">
                            {ev.channelType}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-slate-900">
                            {[ev.countryCode, ev.city, ev.district].filter(Boolean).join(' · ') || 'Non résolu'}
                          </div>
                          {ev.region && <div className="text-[10px] text-slate-500">{ev.region}</div>}
                          {ev.latitude !== null && ev.longitude !== null && (
                            <div className="text-[10px] font-mono text-emerald-700">
                              GPS {ev.latitude.toFixed(4)}, {ev.longitude.toFixed(4)}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-[11px] text-slate-600">
                          <div>{[ev.deviceType, ev.osName, ev.browserName].filter(Boolean).join(' · ') || '-'}</div>
                          <div className="font-mono text-[10px] text-slate-500">
                            {ev.connectionType || '-'}
                            {ev.ispOrAsn ? ` · ${ev.ispOrAsn}` : ''}
                            {ev.latencyMs !== null ? ` · ${ev.latencyMs}ms` : ''}
                          </div>
                          {ev.webrtcLeak && <span className="text-[10px] font-bold text-rose-700">FUITE WEBRTC</span>}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                              isRejected
                                ? 'bg-rose-100 text-rose-900 border border-rose-300'
                                : 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                            }`}
                          >
                            {isRejected ? 'REJETÉ (0 F)' : 'VALIDÉ'}
                          </span>
                          {ev.rejectionReason && (
                            <div className="text-[10px] text-rose-700 font-semibold mt-0.5 max-w-[200px]">
                              {ev.rejectionReason}
                            </div>
                          )}
                          <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                            SHA {ev.evidenceSha256.slice(0, 14)}...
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
      )}

      {/* MODAL 1: SINGLE INCIDENT TECHNICAL EVIDENCE */}
      {inspectedIncident && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-slate-200 max-w-3xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <div className="text-[11px] font-mono text-emerald-700 font-bold">
                  PREUVE TECHNIQUE SCELLÉE · SHA-256 {inspectedIncident.evidenceSha256.slice(0, 20)}...
                </div>
                <h4 className="text-base font-extrabold text-slate-900">
                  {inspectedIncident.methodCode} — {inspectedIncident.exactTimeHms}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setInspectedIncident(null)}
                className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-bold text-slate-900">Identité &amp; Campagne</div>
                <div>Utilisateur : {inspectedIncident.userName || 'Visiteur anonyme'} ({inspectedIncident.userEmail || '-'})</div>
                <div>Acteur : {inspectedIncident.actorType} {inspectedIncident.subscriberRef ? `· Spectateur: ${inspectedIncident.subscriberRef}` : ''}</div>
                {inspectedIncident.publisherName && <div>Éditeur : {inspectedIncident.publisherName}</div>}
                <div>Canal : {inspectedIncident.channelType} · Module : {inspectedIncident.sourceModule}</div>
                <div>Campagne : {inspectedIncident.campaignTitle || '-'}</div>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1 font-mono text-[11px]">
                <div className="font-sans font-bold text-slate-900 text-xs">Télémétrie Réseau &amp; Empreinte Géo</div>
                <div>IP Masquée : {inspectedIncident.ipMasked || '-'} (Hash: {inspectedIncident.ipHash || '-'})</div>
                <div>Pays : {inspectedIncident.countryClaimed || '?'} vs IP {inspectedIncident.countryDetected || '?'}</div>
                {(inspectedIncident.city || inspectedIncident.district) && (
                  <div>
                    Ville / Quartier : {inspectedIncident.city || '-'} / {inspectedIncident.district || '-'}
                    {inspectedIncident.latitude != null && inspectedIncident.longitude != null
                      ? ` (${inspectedIncident.latitude.toFixed(4)}, ${inspectedIncident.longitude.toFixed(4)})`
                      : ''}
                  </div>
                )}
                {(inspectedIncident.deviceType || inspectedIncident.osName) && (
                  <div>Appareil : {[inspectedIncident.deviceType, inspectedIncident.osName, inspectedIncident.browserName].filter(Boolean).join(' · ')}</div>
                )}
                <div>FAI/ASN : {inspectedIncident.ispOrAsn || '-'}</div>
                <div>Fuseau / Langue : {inspectedIncident.browserTimezone || '-'} / {inspectedIncident.browserLocale || '-'}</div>
                <div>Latence RTT : {inspectedIncident.latencyMs !== null ? `${inspectedIncident.latencyMs} ms` : '-'} · WebRTC : {inspectedIncident.webrtcLeak ? 'OUI (FUITE)' : 'Non'}</div>
                <div>Fingerprint : {inspectedIncident.deviceFingerprint || '-'}</div>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs space-y-1">
              <div className="font-bold text-rose-900">Cause : {inspectedIncident.cause}</div>
              <div className="text-rose-800">{inspectedIncident.reason}</div>
              <div className="font-mono text-[11px] text-rose-700 pt-1">
                Route : {inspectedIncident.requestPath || '-'} · HTTP {inspectedIncident.httpStatus ?? '-'} · Action : {inspectedIncident.actionTaken}
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div className="font-bold text-slate-800">
                En-têtes HTTP &amp; Payload Forensique (Assainis)
                {(inspectedIncident.occurrenceCount || 1) > 1 && (
                  <span className="ml-2 font-mono text-[11px] text-emerald-700">
                    · ×{inspectedIncident.occurrenceCount} occurrences chaînées SHA-256
                  </span>
                )}
              </div>
              <pre className="p-3 rounded-2xl bg-slate-900 text-emerald-300 text-[11px] overflow-x-auto max-h-56">
                {JSON.stringify(
                  {
                    evidenceSha256: inspectedIncident.evidenceSha256,
                    occurrenceCount: inspectedIncident.occurrenceCount ?? 1,
                    lastOccurredAt: inspectedIncident.lastOccurredAt ?? inspectedIncident.occurredAt,
                    replayTrail: inspectedIncident.replayTrail ?? [],
                    userAgent: inspectedIncident.userAgent,
                    referrerHost: inspectedIncident.referrerHost,
                    headersSnapshot: inspectedIncident.headersSnapshot,
                    rawEvidence: inspectedIncident.rawEvidence,
                  },
                  null,
                  2
                )}
              </pre>
            </div>

            {!inspectedIncident.isLegacyHydrated && (
              <div className="border-t border-slate-200 pt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <select
                    value={judgmentStatus}
                    onChange={(e) => setJudgmentStatus(e.target.value as LegalVerdictStatus)}
                    className="text-xs border border-slate-300 rounded-xl px-2.5 py-2"
                  >
                    <option value="under_legal_review">Mettre en instruction</option>
                    <option value="confirmed_offense">Confirmer infraction</option>
                    <option value="escalated_legal">Contentieux / Poursuites</option>
                    <option value="dismissed">Classer sans suite</option>
                  </select>
                  <button
                    type="button"
                    disabled={submittingJudgment}
                    onClick={() => void submitLegalJudgment({ incidentId: inspectedIncident.id })}
                    className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800"
                  >
                    Appliquer décision à cet incident
                  </button>
                </div>
                {inspectedIncident.userId && (
                  <button
                    type="button"
                    onClick={() => {
                      const uid = inspectedIncident.userId!;
                      setInspectedIncident(null);
                      void openUserDossier(uid);
                    }}
                    className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-500"
                  >
                    Voir Dossier Complet Utilisateur →
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL 2: COMPILED USER LEGAL DOSSIER + VERDICT */}
      {selectedUserId && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-slate-200 max-w-5xl w-full max-h-[92vh] overflow-y-auto p-6 space-y-5 shadow-2xl">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-rose-700 uppercase">
                  <Gavel className="w-3.5 h-3.5" />
                  Dossier Juridique Consolidé
                </div>
                <h3 className="text-lg font-extrabold text-slate-900">
                  {dossierDetail ? `${dossierDetail.user.fullName} (${dossierDetail.user.email})` : 'Chargement du dossier...'}
                </h3>
                {dossierDetail && (
                  <div className="text-xs text-slate-500 font-mono mt-0.5">
                    SHA-256 Dossier : {dossierDetail.dossier.dossierSha256}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2">
                {dossierDetail && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleExportDossierPdf(dossierDetail)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Export PDF Officiel
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportDossierJson(dossierDetail)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export JSON Preuves
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedUserId(null);
                    setDossierDetail(null);
                  }}
                  className="p-2 rounded-xl hover:bg-slate-100 text-slate-500"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {loadingDossier || !dossierDetail ? (
              <div className="py-12 text-center text-xs text-slate-500">
                Compilation chronologique des preuves et empreintes SHA-256...
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                    <div className="font-bold text-slate-900 flex items-center gap-1.5">
                      <UserCheck className="w-4 h-4 text-slate-700" />
                      Identité &amp; Compte
                    </div>
                    <div>Rôle : <strong>{dossierDetail.user.role}</strong> · Statut : <strong>{dossierDetail.user.status}</strong></div>
                    <div>Pays : {dossierDetail.user.countryCode} · KYC : {dossierDetail.user.kycStatus}</div>
                    <div>Téléphone : {dossierDetail.user.phone || '-'} · Trust Score : {dossierDetail.user.trustScore ?? '-'}</div>
                  </div>
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                    <div className="font-bold text-slate-900 flex items-center gap-1.5">
                      <ShieldAlert className="w-4 h-4 text-rose-600" />
                      Bilan des Infractions
                    </div>
                    <div>Total faits consignés : <strong>{dossierDetail.dossier.totalIncidents}</strong></div>
                    <div>Dont actes abonnés / visiteurs : <strong>{dossierDetail.dossier.subscriberIncidentsCount}</strong></div>
                    <div>Exposition protégée : <strong className="font-mono">{formatMoney(dossierDetail.dossier.totalFinancialImpactMinor, dossierDetail.dossier.currency)}</strong></div>
                  </div>
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                    <div className="font-bold text-slate-900 flex items-center gap-1.5">
                      <Globe className="w-4 h-4 text-indigo-600" />
                      Campagnes &amp; Tactiques
                    </div>
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {Object.entries(dossierDetail.dossier.methodsSummary).map(([m, cnt]) => (
                        <span key={m} className="px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-900 font-mono text-[10px]">
                          {m} ×{cnt}
                        </span>
                      ))}
                    </div>
                    <div className="text-[11px] text-slate-600 pt-1">
                      {dossierDetail.dossier.campaignsImpacted.length} campagne(s) impactée(s)
                    </div>
                  </div>
                </div>

                {/* Legal Judgment Form */}
                <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-extrabold text-xs text-amber-950 flex items-center gap-1.5">
                      <Gavel className="w-4 h-4" />
                      Décision &amp; Qualification du Service Juridique
                    </div>
                    {dossierDetail.dossier.judgedAt && (
                      <div className="text-[11px] text-amber-900">
                        Dernier jugement : {formatDateTime(dossierDetail.dossier.judgedAt)} par {dossierDetail.dossier.judgedBy}
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
                    <select
                      value={judgmentStatus}
                      onChange={(e) => setJudgmentStatus(e.target.value as LegalVerdictStatus)}
                      className="border border-amber-300 rounded-xl px-2.5 py-2 bg-white font-semibold"
                    >
                      <option value="under_legal_review">Instruction Juridique</option>
                      <option value="confirmed_offense">Infraction Confirmée</option>
                      <option value="escalated_legal">Contentieux / Poursuites</option>
                      <option value="dismissed">Classer sans suite</option>
                    </select>
                    <select
                      value={judgmentRisk}
                      onChange={(e) => setJudgmentRisk(e.target.value as ForensicSeverity)}
                      className="border border-amber-300 rounded-xl px-2.5 py-2 bg-white font-semibold"
                    >
                      <option value="low">Risque Faible</option>
                      <option value="medium">Risque Moyen</option>
                      <option value="high">Risque Élevé</option>
                      <option value="critical">Risque Critique</option>
                    </select>
                    <select
                      value={judgmentAction}
                      onChange={(e) => setJudgmentAction(e.target.value as 'none' | 'suspend' | 'ban' | 'reactivate')}
                      className="border border-amber-300 rounded-xl px-2.5 py-2 bg-white font-semibold"
                    >
                      <option value="none">Conserver statut compte actuel</option>
                      <option value="suspend">Suspendre compte + sites Web</option>
                      <option value="ban">Bannir compte + sites Web</option>
                      <option value="reactivate">Réactiver compte + sites Web</option>
                    </select>
                    <button
                      type="button"
                      disabled={submittingJudgment}
                      onClick={() => void submitLegalJudgment({ userId: dossierDetail.user.id })}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      {submittingJudgment ? 'Validation...' : 'Sceller le Verdict'}
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={judgmentNote}
                    onChange={(e) => setJudgmentNote(e.target.value)}
                    placeholder="Motif juridique officiel, pièces examinées, références contractuelles ou consignes de suivi..."
                    className="w-full text-xs border border-amber-300 rounded-xl px-3 py-2 bg-white"
                  />
                </div>

                {/* Second-by-Second Timeline */}
                <div className="space-y-2">
                  <div className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                    <Fingerprint className="w-4 h-4 text-emerald-600" />
                    Chronologie Seconde par Seconde des Faits (y compris abonnés &amp; signaux mineurs)
                  </div>
                  <div className="border border-slate-200 rounded-2xl overflow-hidden">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 text-slate-600 text-[10px] uppercase font-bold border-b border-slate-200">
                        <tr>
                          <th className="px-3 py-2.5">Horodatage UTC</th>
                          <th className="px-3 py-2.5">Acteur / Abonné</th>
                          <th className="px-3 py-2.5">Canal &amp; Campagne</th>
                          <th className="px-3 py-2.5">Méthode</th>
                          <th className="px-3 py-2.5">Cause &amp; Preuve Réseau</th>
                          <th className="px-3 py-2.5 text-right">Détails</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {dossierDetail.chronologicalTimeline.map((inc) => (
                          <tr key={inc.id} className="hover:bg-slate-50">
                            <td className="px-3 py-2 font-mono text-[11px] whitespace-nowrap">{inc.exactTimeHms}</td>
                            <td className="px-3 py-2">
                              <span className="font-semibold">{inc.actorType}</span>
                              {inc.subscriberRef && (
                                <div className="text-[10px] font-mono text-indigo-700">{inc.subscriberRef}</div>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <div className="font-semibold">{inc.channelType}</div>
                              <div className="text-[10px] text-slate-500">{inc.campaignTitle || inc.sourceModule}</div>
                            </td>
                            <td className="px-3 py-2">
                              <div className="font-mono text-[10px] text-rose-800 font-bold">{inc.methodCode}</div>
                              <div className="text-[10px] text-slate-500">{inc.severity}</div>
                            </td>
                            <td className="px-3 py-2">
                              <div className="font-semibold text-slate-900">{inc.cause}</div>
                              <div className="text-[10px] text-slate-600">{inc.reason}</div>
                              <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                                IP {inc.ipMasked || '-'} · {inc.countryClaimed || '?'}→{inc.countryDetected || '?'}
                                {(inc.city || inc.district) ? ` · ${[inc.city, inc.district].filter(Boolean).join(' / ')}` : ''}
                                {inc.latencyMs !== null ? ` · ${inc.latencyMs}ms` : ''}
                                {inc.webrtcLeak ? ' · WEBRTC LEAK' : ''}
                              </div>
                            </td>
                            <td className="px-3 py-2 text-right">
                              <button
                                type="button"
                                onClick={() => setInspectedIncident(inc)}
                                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[10px] font-bold"
                              >
                                Preuve SHA-256
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {dossierDetail.spectatorTimeline && dossierDetail.spectatorTimeline.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                      <MapPin className="w-4 h-4 text-emerald-600" />
                      Spectateurs &amp; Abonnés Géolocalisés de cet éditeur ({dossierDetail.spectatorTimeline.length})
                    </div>
                    <div className="border border-slate-200 rounded-2xl overflow-hidden max-h-64 overflow-y-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-50 text-slate-600 text-[10px] uppercase font-bold border-b border-slate-200">
                          <tr>
                            <th className="px-3 py-2">Heure UTC</th>
                            <th className="px-3 py-2">Spectateur</th>
                            <th className="px-3 py-2">Campagne</th>
                            <th className="px-3 py-2">Ville / Quartier / GPS</th>
                            <th className="px-3 py-2">Verdict</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {dossierDetail.spectatorTimeline.map((sp) => (
                            <tr key={sp.id}>
                              <td className="px-3 py-1.5 font-mono text-[10px] whitespace-nowrap">{sp.exactTimeHms}</td>
                              <td className="px-3 py-1.5 font-mono text-[10px] text-indigo-700">{sp.subscriberRef}</td>
                              <td className="px-3 py-1.5 text-[10px]">{sp.campaignTitle || sp.channelType}</td>
                              <td className="px-3 py-1.5 text-[10px]">
                                {[sp.countryCode, sp.city, sp.district].filter(Boolean).join(' · ') || '-'}
                                {sp.latitude != null && sp.longitude != null
                                  ? ` (${sp.latitude.toFixed(3)}, ${sp.longitude.toFixed(3)})`
                                  : ''}
                              </td>
                              <td className="px-3 py-1.5 text-[10px]">
                                <span
                                  className={`px-1.5 py-0.5 rounded font-bold ${
                                    sp.status === 'validated'
                                      ? 'bg-emerald-50 text-emerald-800'
                                      : 'bg-rose-50 text-rose-800'
                                  }`}
                                >
                                  {sp.status === 'validated' ? 'VALIDÉ' : sp.rejectionReason || 'REJETÉ'}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
