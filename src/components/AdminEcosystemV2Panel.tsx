import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Globe2,
  Layers,
  PauseCircle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Store,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { AdminLocalCommercePanel } from './AdminLocalCommercePanel.tsx';
import { GenuisGrowthHub } from './GenuisGrowthHub.tsx';
import {
  GenuisSeoScoreBadge,
  type CanonicalAssetSeoSnapshot,
} from './GenuisSeoActionWidget.tsx';

interface FeatureFlag {
  flagKey: string;
  enabled: boolean;
  description: string;
  updatedAt: string;
}

interface CanonicalAsset {
  id: string;
  canonicalSiteId: string;
  assetKind: string;
  label: string;
  url: string;
  domain: string;
  countryCode: string;
  verificationStatus: string;
  isSelfPlatform: boolean;
  seoSyncStatus: string;
  lastSyncedAt: string | null;
  seoSnapshot?: CanonicalAssetSeoSnapshot | null;
}

interface V2Overview {
  featureFlags: FeatureFlag[];
  canonicalAssets: CanonicalAsset[];
  syncStats: {
    totalEvents: number;
    queued: number;
    delivered: number;
    failed: number;
    inbound: number;
  };
  localCommerce: {
    totalBusinesses: number;
    publishedBusinesses: number;
    totalOrders: number;
    confirmedSales: number;
  };
  webAds?: {
    totalWebsites: number;
    verifiedWebsites: number;
    activePlacements: number;
    activeCampaigns: number;
    activeDeals: number;
    views30d: number;
  };
  supabaseLowEgress: {
    enabled: boolean;
    rawEventRows: number;
    compactRollupRows: number;
    egressReductionEstimatePct: number;
    coldLogTablesExcluded: string[];
  };
  rmnd: {
    currency: string;
    grossMediaSpendMinor: number;
    taxesMinor: number;
    refundsMinor: number;
    rmndMinor: number;
    publisherShareMinor: number;
    whatsadsGrossRevenueMinor: number;
    escrowReservedMinor: number;
    ledgerBalanced: boolean;
    ledgerEntriesCount: number;
    formula: string;
  };
}

interface RevenuePolicy {
  id: string;
  versionLabel: string;
  minShareBps: number;
  maxShareBps: number;
  minSampleEvents: number;
  mode: 'shadow' | 'active';
}

interface ShadowSimRow {
  websiteId: string;
  domain: string;
  siteName: string;
  totalEvents: number;
  qualityScore: number;
  beforeBps: number;
  afterBps: number;
  deltaBps: number;
  smallSampleSmoothed: boolean;
  explanation: string;
}

interface GuardAlert {
  id: string;
  webCampaignId: string;
  campaignTitle?: string;
  destinationUrl: string;
  issueType: string;
  severity: 'low' | 'medium' | 'high';
  measuredTtfbMs: number;
  httpStatus: number;
  detail: string;
  recommendedAction: string;
  status: 'open' | 'paused_campaign' | 'dismissed';
}

interface SmartMatchRow {
  webCampaignId: string;
  campaignTitle: string;
  placementId: string;
  placementName: string;
  placementFormat: string;
  siteDomain: string;
  score: number;
  fairnessBoosted: boolean;
  reasons: string[];
}

export function AdminEcosystemV2Panel() {
  const [data, setData] = useState<V2Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [policy, setPolicy] = useState<RevenuePolicy | null>(null);
  const [shadowRows, setShadowRows] = useState<ShadowSimRow[]>([]);
  const [shadowLoading, setShadowLoading] = useState(false);
  const [applyingPolicy, setApplyingPolicy] = useState(false);
  const [guardAlerts, setGuardAlerts] = useState<GuardAlert[]>([]);
  const [scanningGuard, setScanningGuard] = useState(false);
  const [matches, setMatches] = useState<SmartMatchRow[]>([]);
  const [contestations, setContestations] = useState<
    Array<{
      id: string;
      siteDomain: string;
      claimedScoreBefore: number;
      claimedSharePctBefore: number;
      reason: string;
      status: string;
      adminNote: string | null;
      createdAt: string;
    }>
  >([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<V2Overview>('/api/v1/v2/overview');
      setData(res);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Erreur chargement V2.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadIntel = useCallback(async () => {
    try {
      const [polRes, alertRes, matchRes, contRes] = await Promise.all([
        apiRequest<{ policy: RevenuePolicy }>('/api/v1/web-intel/revenue-policy'),
        apiRequest<{ alerts: GuardAlert[] }>('/api/v1/web-intel/budget-guard/alerts'),
        apiRequest<{ matches: SmartMatchRow[] }>('/api/v1/web-intel/matching'),
        apiRequest<{ contestations: typeof contestations }>('/api/v1/web-intel/contestations').catch(() => ({
          contestations: [],
        })),
      ]);
      setPolicy(polRes.policy || null);
      setGuardAlerts(alertRes.alerts || []);
      setMatches(matchRes.matches || []);
      setContestations(contRes.contestations || []);
    } catch {
      // Domain isolation: if web_ads_enabled is off, V2 core panel remains usable
    }
  }, []);

  useEffect(() => {
    load();
    loadIntel();
  }, [load, loadIntel]);

  const runShadowSim = async () => {
    setShadowLoading(true);
    setMessage(null);
    try {
      const res = await apiRequest<{
        simulations: ShadowSimRow[];
        summary: { sitesCount: number; avgBeforePct: number; avgAfterPct: number; smallSampleProtectedCount: number };
      }>('/api/v1/web-intel/revenue-policy/simulate', { method: 'POST', body: {} });
      setShadowRows(res.simulations || []);
      setMessage(
        `Simulation Shadow Mode : ${res.summary.sitesCount} site(s), part moyenne ${res.summary.avgBeforePct}% → ${res.summary.avgAfterPct}% (${res.summary.smallSampleProtectedCount} petit(s) échantillon(s) protégé(s)). Aucune valeur modifiée.`
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Erreur simulation Shadow Mode.');
    } finally {
      setShadowLoading(false);
    }
  };

  const applyPolicy = async () => {
    setApplyingPolicy(true);
    setMessage(null);
    try {
      const res = await apiRequest<{ updatedSites: number; policy: RevenuePolicy; simulations: ShadowSimRow[] }>(
        '/api/v1/web-intel/revenue-policy/apply',
        { method: 'POST', body: {} }
      );
      setPolicy(res.policy);
      setShadowRows(res.simulations || []);
      setMessage(`Politique adaptative 65–85 % activée et appliquée à ${res.updatedSites} site(s).`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Erreur application politique.');
    } finally {
      setApplyingPolicy(false);
    }
  };

  const scanBudgetGuard = async () => {
    setScanningGuard(true);
    setMessage(null);
    try {
      const res = await apiRequest<{ scannedCampaigns: number; newAlertsCreated: number; openAlerts: GuardAlert[] }>(
        '/api/v1/web-intel/budget-guard/scan',
        { method: 'POST', body: {} }
      );
      setGuardAlerts(res.openAlerts || []);
      setMessage(`Budget Guard : ${res.scannedCampaigns} campagne(s) vérifiée(s), ${res.newAlertsCreated} nouvelle(s) alerte(s).`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Erreur scan Budget Guard.');
    } finally {
      setScanningGuard(false);
    }
  };

  const pauseFromAlert = async (alertId: string) => {
    try {
      await apiRequest(`/api/v1/web-intel/budget-guard/alerts/${encodeURIComponent(alertId)}/pause`, {
        method: 'POST',
        body: {},
      });
      setMessage('Campagne mise en pause pour protéger le budget annonceur.');
      await loadIntel();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Erreur mise en pause.');
    }
  };

  const resolveContestation = async (id: string, status: 'accepted' | 'rejected') => {
    try {
      await apiRequest(`/api/v1/web-intel/contestations/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: {
          status,
          adminNote: status === 'accepted' ? 'Révisé positivement par l’administration.' : 'Maintenu après vérification.',
          adjustedScore: status === 'accepted' ? 84 : undefined,
        },
      });
      setMessage(`Contestation ${status === 'accepted' ? 'acceptée' : 'rejetée'}.`);
      await loadIntel();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Erreur traitement contestation.');
    }
  };

  const toggleFlag = async (flagKey: string, enabled: boolean) => {
    try {
      await apiRequest(`/api/v1/v2/flags/${encodeURIComponent(flagKey)}`, {
        method: 'PATCH',
        body: { enabled },
      });
      await load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Erreur mise à jour flag.');
    }
  };

  const syncGeniis = async () => {
    setSyncing(true);
    setMessage(null);
    try {
      const res = await apiRequest<{
        attempted: number;
        delivered: number;
        failed: number;
        skippedReason?: string;
      }>('/api/v1/v2/assets/sync-now', { method: 'POST', body: {} });
      setMessage(
        res.skippedReason
          ? res.skippedReason
          : `Synchronisation GENIUS/GENIIS : ${res.delivered}/${res.attempted} envoyé(s), ${res.failed} erreur(s).`
      );
      await load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Erreur synchronisation.');
    } finally {
      setSyncing(false);
    }
  };

  if (loading && !data) {
    return <div className="p-8 text-center text-sm text-slate-500">Chargement de l’écosystème V2…</div>;
  }
  if (!data) return null;

  return (
    <div className="space-y-5">
      <div className="bg-slate-900 text-white rounded-3xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-300 mb-1">
            <Layers className="w-4 h-4" />
            WhatsAds V2 — Gouvernance, Registre Canonique & Low-Egress
          </div>
          <h2 className="text-xl font-extrabold">
            Écosystème Complet V0 → V3 (Local Commerce, Web & Intelligence)
          </h2>
          <p className="text-xs text-slate-300 mt-1">
            WhatsAds est suivi comme actif canonique par GENIUS/GENIIS SEO (en plus de sa War Room interne) avec rollups compacts limitant l’egress Supabase.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={syncGeniis}
            disabled={syncing}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-xs font-bold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            Synchroniser avec GENIUS SEO
          </button>
          <button
            type="button"
            onClick={load}
            className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold border border-slate-700 cursor-pointer"
          >
            Actualiser
          </button>
        </div>
      </div>

      {message && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 dark:border-emerald-900 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200">
          {message}
        </div>
      )}

      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-500">
            <Globe2 className="w-4 h-4 text-emerald-600" />
            Actifs canoniques
          </div>
          <div className="text-2xl font-extrabold mt-1">{data.canonicalAssets.length}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {data.syncStats.queued} en file · {data.syncStats.delivered} livrés
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-500">
            <Store className="w-4 h-4 text-sky-600" />
            Local Commerce
          </div>
          <div className="text-2xl font-extrabold mt-1">
            {data.localCommerce.publishedBusinesses}/{data.localCommerce.totalBusinesses}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {data.localCommerce.confirmedSales} vente(s) vérifiée(s)
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-500">
            <Globe2 className="w-4 h-4 text-violet-600" />
            Réseau Web Ads
          </div>
          <div className="text-2xl font-extrabold mt-1">
            {data.webAds?.totalWebsites ?? 0} sites
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {data.webAds?.activePlacements ?? 0} emp. · {data.webAds?.activeCampaigns ?? 0} camp. · {data.webAds?.activeDeals ?? 0} deals
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-500">
            <Database className="w-4 h-4 text-indigo-600" />
            Supabase Low-Egress
          </div>
          <div className="text-2xl font-extrabold mt-1 text-emerald-600">
            −{data.supabaseLowEgress.egressReductionEstimatePct}%
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {data.supabaseLowEgress.compactRollupRows} rollups vs {data.supabaseLowEgress.rawEventRows} bruts
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-500">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            Ledger double-entry
          </div>
          <div className={`text-2xl font-extrabold mt-1 ${data.rmnd.ledgerBalanced ? 'text-emerald-600' : 'text-rose-600'}`}>
            {data.rmnd.ledgerBalanced ? 'Équilibré' : 'À vérifier'}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {data.rmnd.ledgerEntriesCount} écriture(s)
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* Domain Isolation Feature Flags */}
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h3 className="text-sm font-extrabold flex items-center gap-2">
            <Zap className="w-4 h-4 text-emerald-600" />
            Isolation des domaines (Feature Flags)
          </h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.featureFlags.map((f) => (
              <div key={f.flagKey} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold font-mono text-slate-900 dark:text-white">{f.flagKey}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{f.description}</div>
                </div>
                <button
                  type="button"
                  onClick={() => toggleFlag(f.flagKey, !f.enabled)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-bold shrink-0 cursor-pointer transition ${
                    f.enabled
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {f.enabled ? 'Actif' : 'Désactivé'}
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* RMND Financial Core Breakdown */}
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h3 className="text-sm font-extrabold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            Transparence Financial Core (RMND)
          </h3>
          <p className="text-[11px] text-slate-500 font-mono">{data.rmnd.formula}</p>
          <div className="grid grid-cols-2 gap-3 text-xs pt-1">
            {[
              { label: 'Dépenses média', val: data.rmnd.grossMediaSpendMinor },
              { label: 'Remboursements / libérations', val: data.rmnd.refundsMinor },
              { label: 'RMND net distribuable', val: data.rmnd.rmndMinor },
              { label: 'Part éditeurs payée', val: data.rmnd.publisherShareMinor },
              { label: 'Séquestre réservé', val: data.rmnd.escrowReservedMinor },
              { label: 'Revenu brut WhatsAds', val: data.rmnd.whatsadsGrossRevenueMinor },
            ].map((row) => (
              <div key={row.label} className="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3">
                <div className="text-[11px] text-slate-500">{row.label}</div>
                <div className="font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {row.val.toLocaleString('fr-FR')} {data.rmnd.currency}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Canonical Asset Registry Table */}
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <h3 className="text-sm font-extrabold flex items-center gap-2">
          <Globe2 className="w-4 h-4 text-emerald-600" />
          Registre canonique d’actifs (WhatsAds + vitrines locales → GENIUS/GENIIS SEO)
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500">
                <th className="py-2 pr-3">ID canonique</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Libellé</th>
                <th className="py-2 pr-3">URL suivie</th>
                <th className="py-2">Sync SEO</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.canonicalAssets.map((a) => (
                <tr key={a.id}>
                  <td className="py-2.5 pr-3 font-mono text-[11px]">{a.canonicalSiteId}</td>
                  <td className="py-2.5 pr-3">
                    <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-bold text-[10px]">
                      {a.isSelfPlatform ? 'Plateforme (Self)' : a.assetKind}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 font-semibold">{a.label}</td>
                  <td className="py-2.5 pr-3 text-emerald-700 dark:text-emerald-400 truncate max-w-[260px]">
                    <a href={a.url} target="_blank" rel="noopener noreferrer" className="hover:underline">
                      {a.url}
                    </a>
                  </td>
                  <td className="py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                          a.seoSyncStatus === 'synced'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        }`}
                      >
                        {a.seoSyncStatus}
                      </span>
                      <GenuisSeoScoreBadge seoSyncStatus={a.seoSyncStatus} seoSnapshot={a.seoSnapshot} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Vague 3 — Intelligence: Shadow Mode 65-85%, Ad-to-SEO Budget Guard & Smart Matching */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-600" />
                Rémunération adaptative 65–85 % (Shadow Mode)
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {policy
                  ? `${policy.versionLabel} · Mode : ${policy.mode === 'active' ? 'Actif' : 'Shadow (simulation)'} · Seuil équité : ${policy.minSampleEvents} évts`
                  : 'Politique chargée depuis le moteur Web.'}
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={runShadowSim}
                disabled={shadowLoading}
                className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-60"
              >
                {shadowLoading ? 'Calcul…' : 'Simuler (Shadow)'}
              </button>
              <button
                type="button"
                onClick={applyPolicy}
                disabled={applyingPolicy}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-60"
              >
                {applyingPolicy ? 'Application…' : 'Appliquer 65–85 %'}
              </button>
            </div>
          </div>

          {shadowRows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500">
                    <th className="py-1.5 pr-2">Site</th>
                    <th className="py-1.5 pr-2">Score</th>
                    <th className="py-1.5 pr-2">Avant → Après</th>
                    <th className="py-1.5">Évts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {shadowRows.map((r) => (
                    <tr key={r.websiteId}>
                      <td className="py-2 pr-2 font-semibold">{r.domain}</td>
                      <td className="py-2 pr-2">{r.qualityScore}/100</td>
                      <td className="py-2 pr-2 font-mono">
                        {(r.beforeBps / 100).toFixed(1)}% →{' '}
                        <span className="font-bold text-emerald-600">{(r.afterBps / 100).toFixed(1)}%</span>
                      </td>
                      <td className="py-2 text-slate-500">
                        {r.totalEvents}
                        {r.smallSampleSmoothed ? ' (lissé)' : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 text-[11px] text-slate-500">
              Lancez une simulation Shadow pour prévisualiser les parts éditeurs avant toute modification réelle.
            </div>
          )}
        </div>

        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-600" />
                Ad-to-SEO Budget Guard
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Détecte les pages de destination lentes (&gt; 2,5 s), cassées (HTTP ≥ 400) ou sans balises SEO.
              </p>
            </div>
            <button
              type="button"
              onClick={scanBudgetGuard}
              disabled={scanningGuard}
              className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-60"
            >
              {scanningGuard ? 'Analyse…' : 'Scanner les campagnes'}
            </button>
          </div>

          {guardAlerts.length > 0 ? (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {guardAlerts.map((a) => (
                <div
                  key={a.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold flex items-center gap-1.5">
                      <AlertTriangle
                        className={`w-3.5 h-3.5 shrink-0 ${
                          a.severity === 'high' ? 'text-rose-600' : a.severity === 'medium' ? 'text-amber-600' : 'text-sky-600'
                        }`}
                      />
                      <span className="truncate">{a.campaignTitle || a.destinationUrl}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{a.detail}</div>
                  </div>
                  {a.status === 'open' ? (
                    <button
                      type="button"
                      onClick={() => pauseFromAlert(a.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold shrink-0 cursor-pointer"
                    >
                      <PauseCircle className="w-3 h-3" />
                      Pause
                    </button>
                  ) : (
                    <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10px] font-bold shrink-0">
                      {a.status === 'paused_campaign' ? 'En pause' : 'Clos'}
                    </span>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 text-[11px] text-slate-500">
              Aucune alerte active. Lancez un scan pour vérifier la santé HTTP et la rapidité des campagnes Web.
            </div>
          )}
        </div>
      </div>

      {/* Smart Matching Explainable Pairings */}
      {matches.length > 0 && (
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h3 className="text-sm font-extrabold flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-emerald-600" />
            Smart Matching explicable (Top {Math.min(10, matches.length)} appariements)
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {matches.slice(0, 10).map((m) => (
              <div key={`${m.webCampaignId}-${m.placementId}`} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-extrabold truncate">
                    {m.campaignTitle} → {m.siteDomain}
                  </div>
                  <span className="px-2 py-0.5 rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[11px] font-extrabold shrink-0">
                    {m.score}/100
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  {m.placementName} ({m.placementFormat}) · {m.reasons.join(' · ')}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {/* Publisher Score Contestations Human Review Queue (PDF §17) */}
      {contestations.length > 0 && (
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h3 className="text-sm font-extrabold">Contestations Score Qualité Éditeurs ({contestations.length})</h3>
          <div className="space-y-2">
            {contestations.map((ct) => (
              <div key={ct.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold">
                    {ct.siteDomain} <span className="font-mono text-[10px] text-slate-500">(score {ct.claimedScoreBefore}/100 · part {ct.claimedSharePctBefore}%)</span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{ct.reason}</div>
                </div>
                {ct.status === 'open' ? (
                  <div className="flex gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => resolveContestation(ct.id, 'accepted')}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[10px] font-bold cursor-pointer"
                    >
                      Accepter (84/100)
                    </button>
                    <button
                      type="button"
                      onClick={() => resolveContestation(ct.id, 'rejected')}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[10px] font-bold cursor-pointer"
                    >
                      Refuser
                    </button>
                  </div>
                ) : (
                  <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10px] font-bold">{ct.status}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <GenuisGrowthHub title="Genuis Growth Hub (Vue Globale Plateforme)" />

      <AdminLocalCommercePanel />
    </div>
  );
}
