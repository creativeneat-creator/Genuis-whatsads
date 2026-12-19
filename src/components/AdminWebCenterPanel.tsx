import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Globe,
  LayoutGrid,
  Link2,
  Lock,
  Megaphone,
  PauseCircle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { WebTrafficMapAndStats, type WebAnalyticsPayload } from './WebTrafficMapAndStats.tsx';
import { SmartLinksPanel } from './SmartLinksPanel.tsx';
import {
  AD_CONTENT_CATEGORIES,
  SITE_CATEGORIES,
  getAdCategoryLabel,
  getMediaTypeLabel,
  type AdSensitivityLevel,
  type SiteAgeRating,
  type WebAdMediaType,
} from '../../shared/webAdsTaxonomy.ts';

interface AdminSite {
  id: string;
  domain: string;
  siteName: string;
  publisherEmail: string;
  category: string;
  countryCode: string;
  language: string;
  ageRating: SiteAgeRating;
  adminCategoryLocked: boolean;
  allowedMediaTypes: WebAdMediaType[];
  blockedAdCategories: string[];
  verificationStatus: 'pending' | 'verified' | 'rejected';
  status: 'active' | 'paused' | 'suspended';
  qualityScore: number;
  revenueShareBps: number;
  placementsCount: number;
  lastCheckNote: string | null;
}

interface AdminPlacement {
  id: string;
  placementKey: string;
  name: string;
  siteDomain?: string;
  format: string;
  width: number;
  height: number;
  isResponsive: boolean;
  allowedDevices: 'all' | 'mobile' | 'desktop';
  dealType: 'open' | 'direct_deal' | 'sponsorship';
  floorCpmMinor: number;
  active: boolean;
  currency: string;
}

interface AdminCampaign {
  id: string;
  title: string;
  advertiserEmail: string;
  adCategory: string;
  sensitivityLevel: AdSensitivityLevel;
  creativeMediaType: WebAdMediaType;
  moderationStatus: 'approved' | 'pending_review' | 'rejected';
  moderationNote: string | null;
  billingModel: string;
  budgetTotalMinor: number;
  budgetSpentMinor: number;
  currency: string;
  status: 'draft' | 'active' | 'paused' | 'completed' | 'cancelled' | 'stopped';
}

interface WebAdsGlobalPolicy {
  allowAdult18Globally: boolean;
  allowGamblingGlobally: boolean;
  globallyBlockedCategories: string[];
  requireModerationCategories: string[];
  autoDetectSensitiveKeywords: boolean;
  defaultStandardShareBps?: number;
  defaultCertifiedShareBps?: number;
  defaultPremiumShareBps?: number;
  autoBotWarningThreshold?: number;
  autoBotFreezeThreshold?: number;
  autoBotSuspendThreshold?: number;
  updatedAt: string;
}

interface AdminSdkOverview {
  apps: Array<{
    id: string;
    appName: string;
    ownerEmail: string;
    platform: string;
    appKey: string;
    consentMode: string;
    eventsCount: number;
    status: string;
  }>;
  totals: { totalEvents: number; validEvents: number; blockedEvents: number; consentedEvents: number };
}

type SubTab = 'sites' | 'placements' | 'campaigns' | 'policy' | 'traffic' | 'sdk' | 'smart_links';

export function AdminWebCenterPanel() {
  const [subTab, setSubTab] = useState<SubTab>('sites');
  const [sites, setSites] = useState<AdminSite[]>([]);
  const [placements, setPlacements] = useState<AdminPlacement[]>([]);
  const [campaigns, setCampaigns] = useState<AdminCampaign[]>([]);
  const [globalPolicy, setGlobalPolicy] = useState<WebAdsGlobalPolicy | null>(null);
  const [analytics, setAnalytics] = useState<WebAnalyticsPayload | null>(null);
  const [sdkOverview, setSdkOverview] = useState<AdminSdkOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [search, setSearch] = useState('');
  const [campaignFilter, setCampaignFilter] = useState<'all' | 'pending_review' | 'active' | 'rejected'>('all');
  const [editingSiteId, setEditingSiteId] = useState<string | null>(null);
  const [sitePatch, setSitePatch] = useState<{
    category: string;
    ageRating: SiteAgeRating;
    adminCategoryLocked: boolean;
    note: string;
  } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const [webRes, sdkRes] = await Promise.all([
        apiRequest<{
          globalPolicy?: WebAdsGlobalPolicy;
          sites: AdminSite[];
          placements: AdminPlacement[];
          campaigns: AdminCampaign[];
          analytics: WebAnalyticsPayload;
        }>('/api/v1/web-ads/admin/overview'),
        apiRequest<AdminSdkOverview>('/api/v1/sdk/admin/overview').catch(() => null),
      ]);
      setSites(webRes.sites || []);
      setPlacements(webRes.placements || []);
      setCampaigns(webRes.campaigns || []);
      if (webRes.globalPolicy) setGlobalPolicy(webRes.globalPolicy);
      setAnalytics(webRes.analytics || null);
      if (sdkRes) setSdkOverview(sdkRes);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Erreur chargement Admin Web Center.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const updateSite = async (id: string, patch: Record<string, unknown>, label: string) => {
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/web-ads/admin/sites/${id}`, {
        method: 'PATCH',
        body: patch,
      });
      setMsg(label);
      setEditingSiteId(null);
      setSitePatch(null);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Erreur mise à jour du site.');
    }
  };

  const updatePlacement = async (id: string, patch: Record<string, unknown>) => {
    try {
      await apiRequest(`/api/v1/web-ads/admin/placements/${id}`, {
        method: 'PATCH',
        body: patch,
      });
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Erreur mise à jour emplacement.');
    }
  };

  const updateCampaign = async (id: string, patch: Record<string, unknown>, label: string) => {
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/web-ads/admin/campaigns/${id}`, {
        method: 'PATCH',
        body: patch,
      });
      setMsg(label);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Erreur mise à jour campagne.');
    }
  };

  const savePolicy = async (next: WebAdsGlobalPolicy) => {
    setSavingPolicy(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await apiRequest<{ policy: WebAdsGlobalPolicy }>('/api/v1/web-ads/admin/policy', {
        method: 'PUT',
        body: next,
      });
      setGlobalPolicy(res.policy);
      setMsg('Politique globale Brand Safety & modération mise à jour sur toute la plateforme.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Erreur mise à jour politique globale.');
    } finally {
      setSavingPolicy(false);
    }
  };

  const sanctionSite = async (
    websiteId: string,
    action: 'warning' | 'freeze_payout' | 'suspend' | 'ban' | 'rehabilitate'
  ) => {
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/web-ads/admin/sites/${websiteId}/sanction`, {
        method: 'POST',
        body: {
          action,
          reason:
            action === 'rehabilitate'
              ? 'Réhabilitation après audit trafic Admin'
              : `Action Admin anti-bot / trafic artificiel (${action})`,
        },
      });
      setMsg(`Sanction « ${action} » appliquée sur le site.`);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Erreur sanction du site.');
    }
  };

  const filteredSites = sites.filter(
    (s) =>
      !search.trim() ||
      s.domain.toLowerCase().includes(search.toLowerCase()) ||
      s.publisherEmail.toLowerCase().includes(search.toLowerCase()) ||
      s.category.toLowerCase().includes(search.toLowerCase())
  );

  const pendingCampaignsCount = campaigns.filter((c) => c.moderationStatus === 'pending_review').length;
  const filteredCampaigns = campaigns.filter((c) => {
    if (campaignFilter === 'pending_review') return c.moderationStatus === 'pending_review';
    if (campaignFilter === 'rejected') return c.moderationStatus === 'rejected';
    if (campaignFilter === 'active') return c.status === 'active';
    return true;
  });

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-black text-white flex items-center gap-2">
            <Globe className="w-5 h-5 text-emerald-400" />
            Admin Web Center — Sites, Modération Publicitaire, Politique Globale & Trafic
          </h2>
          <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
            {sites.length} sites · {placements.length} emplacements · {campaigns.length} campagnes
            {pendingCampaignsCount > 0 ? ` (${pendingCampaignsCount} en attente de modération)` : ''} · {sdkOverview?.apps.length || 0} apps SDK
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Actualiser
        </button>
      </div>

      {msg && <div className="text-xs px-3 py-2 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">{msg}</div>}
      {err && <div className="text-xs px-3 py-2 rounded-lg bg-rose-500/15 text-rose-300 border border-rose-500/30">{err}</div>}

      <div className="flex flex-wrap gap-2">
        {[
          { id: 'sites', label: `Sites Web (${sites.length})`, icon: Globe },
          { id: 'placements', label: `Emplacements (${placements.length})`, icon: LayoutGrid },
          { id: 'campaigns', label: `Campagnes (${campaigns.length})${pendingCampaignsCount ? ` · ${pendingCampaignsCount} à valider` : ''}`, icon: Megaphone },
          { id: 'policy', label: 'Politique Globale & +18', icon: ShieldCheck },
          { id: 'traffic', label: 'Trafic, Validations & Map', icon: ShieldAlert },
          { id: 'sdk', label: `Apps & SDK (${sdkOverview?.apps.length || 0})`, icon: Smartphone },
          { id: 'smart_links', label: 'Smart Links & QR', icon: Link2 },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as SubTab)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                subTab === t.id
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-slate-900 text-slate-300 border border-slate-800 hover:border-slate-600'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {subTab === 'sites' && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900 overflow-hidden">
          <div className="p-3 border-b border-slate-800 flex items-center justify-between gap-2">
            <input
              placeholder="Filtrer par domaine, catégorie ou email éditeur..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white w-full max-w-sm"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-950/80 text-slate-400 uppercase text-[10px]">
                <tr>
                  <th className="px-3 py-2">Site / Éditeur</th>
                  <th className="px-3 py-2">Catégorie & Âge</th>
                  <th className="px-3 py-2">Filtres Éditeur</th>
                  <th className="px-3 py-2">Vérif & Statut</th>
                  <th className="px-3 py-2">Score & Part</th>
                  <th className="px-3 py-2 text-right">Actions Admin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {filteredSites.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-slate-500">Aucun site Web enregistré.</td>
                  </tr>
                ) : (
                  filteredSites.map((s) => (
                    <React.Fragment key={s.id}>
                      <tr className="hover:bg-slate-800/30">
                        <td className="px-3 py-2.5">
                          <div className="font-bold text-white">{s.domain}</div>
                          <div className="text-[10px] text-slate-400">{s.publisherEmail || '—'} · {s.placementsCount} empl. · {s.countryCode}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="text-slate-200 font-semibold flex items-center gap-1">
                            {s.category}
                            {s.adminCategoryLocked && <Lock className="w-3 h-3 text-amber-400" />}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            Âge : {s.ageRating === 'general' ? 'Tout public' : s.ageRating}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-[10px] text-slate-300">
                          <div>{(s.allowedMediaTypes || []).map((m) => getMediaTypeLabel(m).split(' ')[0]).join(', ')}</div>
                          <div className="text-slate-400">{(s.blockedAdCategories || []).length} verticale(s) bloquée(s)</div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className={`text-[11px] font-bold ${
                            s.verificationStatus === 'verified'
                              ? 'text-emerald-400'
                              : s.verificationStatus === 'rejected'
                                ? 'text-rose-400'
                                : 'text-amber-400'
                          }`}>
                            {s.verificationStatus} · {s.status}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 tabular-nums">
                          <div className="text-white font-bold">{s.qualityScore}/100</div>
                          <div className="text-[10px] text-emerald-400">Part : {(s.revenueShareBps / 100).toFixed(0)}%</div>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                if (editingSiteId === s.id) {
                                  setEditingSiteId(null);
                                  setSitePatch(null);
                                } else {
                                  setEditingSiteId(s.id);
                                  setSitePatch({
                                    category: s.category,
                                    ageRating: s.ageRating || 'general',
                                    adminCategoryLocked: Boolean(s.adminCategoryLocked),
                                    note: s.lastCheckNote || '',
                                  });
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 text-slate-200 hover:bg-slate-700 text-[10px] font-bold cursor-pointer"
                            >
                              <SlidersHorizontal className="w-3 h-3" /> Catégorie
                            </button>
                            <button
                              type="button"
                              onClick={() => updateSite(s.id, { verificationStatus: 'verified', status: 'active' }, `Site ${s.domain} validé.`)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 text-[10px] font-bold cursor-pointer"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Valider
                            </button>
                            <button
                              type="button"
                              onClick={() => updateSite(s.id, { status: s.status === 'suspended' ? 'active' : 'suspended' }, `Statut mis à jour pour ${s.domain}.`)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 text-[10px] font-bold cursor-pointer"
                            >
                              <PauseCircle className="w-3 h-3" /> {s.status === 'suspended' ? 'Réactiver' : 'Suspendre'}
                            </button>
                            <button
                              type="button"
                              onClick={() => updateSite(s.id, { verificationStatus: 'rejected' }, `Site ${s.domain} rejeté.`)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 text-[10px] font-bold cursor-pointer"
                            >
                              <XCircle className="w-3 h-3" /> Rejeter
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateSite(
                                  s.id,
                                  { revenueShareBps: s.revenueShareBps >= 8500 ? 7500 : s.revenueShareBps + 250 },
                                  `Part éditeur ajustée pour ${s.domain}.`
                                )
                              }
                              className="px-2 py-1 rounded bg-slate-800 text-slate-200 hover:bg-slate-700 text-[10px] font-bold cursor-pointer"
                            >
                              Part ±2,5%
                            </button>
                          </div>
                        </td>
                      </tr>
                      {editingSiteId === s.id && sitePatch && (
                        <tr className="bg-slate-950/70">
                          <td colSpan={6} className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                value={sitePatch.category}
                                onChange={(e) => setSitePatch((p) => (p ? { ...p, category: e.target.value } : p))}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
                              >
                                {SITE_CATEGORIES.map((c) => (
                                  <option key={c.id} value={c.id}>{c.label}</option>
                                ))}
                              </select>
                              <select
                                value={sitePatch.ageRating}
                                onChange={(e) => setSitePatch((p) => (p ? { ...p, ageRating: e.target.value as SiteAgeRating } : p))}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
                              >
                                <option value="general">Tout public</option>
                                <option value="16+">16+</option>
                                <option value="18+">Contenu +18</option>
                              </select>
                              <label className="inline-flex items-center gap-1.5 text-xs text-slate-200 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={sitePatch.adminCategoryLocked}
                                  onChange={(e) => setSitePatch((p) => (p ? { ...p, adminCategoryLocked: e.target.checked } : p))}
                                />
                                Verrouiller catégorie
                              </label>
                              <input
                                placeholder="Note admin..."
                                value={sitePatch.note}
                                onChange={(e) => setSitePatch((p) => (p ? { ...p, note: e.target.value } : p))}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white flex-1 min-w-[180px]"
                              />
                              <button
                                type="button"
                                onClick={() => updateSite(s.id, sitePatch, `Catégorie et classification de ${s.domain} mises à jour.`)}
                                className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-bold text-xs cursor-pointer"
                              >
                                Appliquer
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'placements' && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900 overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-950/80 text-slate-400 uppercase text-[10px]">
              <tr>
                <th className="px-3 py-2">Emplacement</th>
                <th className="px-3 py-2">Site</th>
                <th className="px-3 py-2">Format / Dimensions</th>
                <th className="px-3 py-2">Appareils</th>
                <th className="px-3 py-2">Floor CPM</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {placements.map((p) => (
                <tr key={p.id}>
                  <td className="px-3 py-2">
                    <div className="font-bold text-white">{p.name}</div>
                    <div className="text-[10px] font-mono text-slate-400">{p.placementKey}</div>
                  </td>
                  <td className="px-3 py-2 text-slate-300">{p.siteDomain}</td>
                  <td className="px-3 py-2 text-slate-300 tabular-nums">
                    {p.format} · {p.isResponsive ? 'Responsive' : `${p.width}×${p.height}`} · {p.dealType}
                  </td>
                  <td className="px-3 py-2">
                    <select
                      value={p.allowedDevices || 'all'}
                      onChange={(e) => updatePlacement(p.id, { allowedDevices: e.target.value })}
                      className="px-2 py-1 rounded bg-slate-950 border border-slate-700 text-[11px] text-slate-200"
                    >
                      <option value="all">Tous</option>
                      <option value="mobile">Mobile</option>
                      <option value="desktop">Desktop</option>
                    </select>
                  </td>
                  <td className="px-3 py-2 text-emerald-400 font-bold tabular-nums">{p.floorCpmMinor} {p.currency}</td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => updatePlacement(p.id, { active: !p.active })}
                      className={`px-2.5 py-1 rounded text-[10px] font-bold cursor-pointer ${
                        p.active ? 'bg-amber-500/20 text-amber-300' : 'bg-emerald-500/20 text-emerald-300'
                      }`}
                    >
                      {p.active ? 'Désactiver' : 'Activer'}
                    </button>
                  </td>
                </tr>
              ))}
              {placements.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-500">Aucun emplacement configuré.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'campaigns' && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900 overflow-hidden">
          <div className="p-3 border-b border-slate-800 flex flex-wrap gap-2">
            {[
              { id: 'all', label: `Toutes (${campaigns.length})` },
              { id: 'pending_review', label: `À modérer (${pendingCampaignsCount})` },
              { id: 'active', label: 'Actives' },
              { id: 'rejected', label: 'Rejetées' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setCampaignFilter(f.id as typeof campaignFilter)}
                className={`px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                  campaignFilter === f.id ? 'bg-emerald-500 text-slate-950' : 'bg-slate-950 text-slate-300 border border-slate-800'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-950/80 text-slate-400 uppercase text-[10px]">
                <tr>
                  <th className="px-3 py-2">Campagne / Annonceur</th>
                  <th className="px-3 py-2">Verticale & Média</th>
                  <th className="px-3 py-2">Budget / Modèle</th>
                  <th className="px-3 py-2">Modération</th>
                  <th className="px-3 py-2 text-right">Actions Admin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {filteredCampaigns.map((c) => (
                  <tr key={c.id}>
                    <td className="px-3 py-2.5">
                      <div className="font-bold text-white">{c.title}</div>
                      <div className="text-[10px] text-slate-400">{c.advertiserEmail || '—'}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <select
                        value={c.adCategory || 'ecommerce'}
                        onChange={(e) =>
                          updateCampaign(
                            c.id,
                            { adCategory: e.target.value },
                            `Catégorie de "${c.title}" mise à jour.`
                          )
                        }
                        className="px-2 py-1 rounded bg-slate-950 border border-slate-700 text-[11px] text-slate-200"
                      >
                        {AD_CONTENT_CATEGORIES.map((cat) => (
                          <option key={cat.id} value={cat.id}>{cat.label}</option>
                        ))}
                      </select>
                      <div className="text-[10px] text-slate-400 mt-1">
                        {getMediaTypeLabel(c.creativeMediaType || 'image').split(' ')[0]} · {c.sensitivityLevel || 'standard'}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-slate-200 tabular-nums">
                      <div className="font-bold text-emerald-400">{c.billingModel}</div>
                      <div className="text-[10px]">{c.budgetSpentMinor} / {c.budgetTotalMinor} {c.currency}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className={`text-[11px] font-bold ${
                        c.moderationStatus === 'pending_review'
                          ? 'text-amber-400'
                          : c.moderationStatus === 'rejected'
                            ? 'text-rose-400'
                            : 'text-emerald-400'
                      }`}>
                        {c.moderationStatus} · {c.status}
                      </div>
                      {c.moderationNote && <div className="text-[10px] text-slate-400 max-w-[180px] truncate">{c.moderationNote}</div>}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {c.moderationStatus !== 'approved' && !['completed', 'cancelled', 'stopped'].includes(c.status) && (
                          <button
                            type="button"
                            onClick={() =>
                              updateCampaign(
                                c.id,
                                { moderationStatus: 'approved', status: 'active' },
                                `Campagne "${c.title}" approuvée et activée.`
                              )
                            }
                            className="px-2.5 py-1 rounded bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 text-[10px] font-bold cursor-pointer"
                          >
                            Approuver
                          </button>
                        )}
                        {c.moderationStatus !== 'rejected' && c.status !== 'completed' && (
                          <button
                            type="button"
                            onClick={() =>
                              updateCampaign(
                                c.id,
                                { moderationStatus: 'rejected', status: 'cancelled', moderationNote: 'Refusée par la modération Admin.' },
                                `Campagne "${c.title}" rejetée et reliquat séquestre restitué.`
                              )
                            }
                            className="px-2.5 py-1 rounded bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 text-[10px] font-bold cursor-pointer"
                          >
                            Rejeter &amp; Rembourser
                          </button>
                        )}
                        {['active', 'paused', 'draft'].includes(c.status) && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                updateCampaign(
                                  c.id,
                                  { status: c.status === 'active' ? 'paused' : 'active' },
                                  `Statut de "${c.title}" mis à jour.`
                                )
                              }
                              className="px-2.5 py-1 rounded bg-slate-800 text-slate-200 hover:bg-slate-700 text-[10px] font-bold cursor-pointer"
                            >
                              {c.status === 'active' ? 'Pause' : 'Activer'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateCampaign(
                                  c.id,
                                  { status: 'cancelled' },
                                  `Campagne "${c.title}" arrêtée et séquestre non consommé débloqué.`
                                )
                              }
                              className="px-2.5 py-1 rounded bg-rose-950/60 text-rose-200 border border-rose-500/30 hover:bg-rose-900/60 text-[10px] font-bold cursor-pointer"
                            >
                              Arrêter
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredCampaigns.length === 0 && (
                  <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-500">Aucune campagne Web dans cette vue.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'policy' && globalPolicy && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-5">
          <div>
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              Politique Globale de Diffusion & Brand Safety (Toute la plateforme)
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              Ces règles priment sur tous les sites et toutes les campagnes. Même si un éditeur autorise le +18 sur son site, la catégorie reste bloquée tant que la plateforme ne l’active pas ici.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="rounded-xl border border-slate-800 bg-slate-950 p-3 flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <div className="text-xs font-bold text-white">Autoriser annonces Adulte +18 / Porno</div>
                <div className="text-[11px] text-slate-400">Uniquement sur sites classés +18 ayant opt-in</div>
              </div>
              <input
                type="checkbox"
                checked={globalPolicy.allowAdult18Globally}
                onChange={(e) => setGlobalPolicy({ ...globalPolicy, allowAdult18Globally: e.target.checked })}
                className="w-4 h-4 accent-emerald-500"
              />
            </label>

            <label className="rounded-xl border border-slate-800 bg-slate-950 p-3 flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <div className="text-xs font-bold text-white">Autoriser Jeux d’argent / Paris</div>
                <div className="text-[11px] text-slate-400">Filtré selon préférences de chaque éditeur</div>
              </div>
              <input
                type="checkbox"
                checked={globalPolicy.allowGamblingGlobally}
                onChange={(e) => setGlobalPolicy({ ...globalPolicy, allowGamblingGlobally: e.target.checked })}
                className="w-4 h-4 accent-emerald-500"
              />
            </label>

            <label className="rounded-xl border border-slate-800 bg-slate-950 p-3 flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <div className="text-xs font-bold text-white">Détection auto mots-clés sensibles</div>
                <div className="text-[11px] text-slate-400">Envoie en modération en cas d’écart catégorie</div>
              </div>
              <input
                type="checkbox"
                checked={globalPolicy.autoDetectSensitiveKeywords}
                onChange={(e) => setGlobalPolicy({ ...globalPolicy, autoDetectSensitiveKeywords: e.target.checked })}
                className="w-4 h-4 accent-emerald-500"
              />
            </label>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-200">
              Verticales bloquées globalement sur la plateforme :
            </div>
            <div className="flex flex-wrap gap-1.5">
              {AD_CONTENT_CATEGORIES.map((cat) => {
                const blocked = globalPolicy.globallyBlockedCategories.includes(cat.id);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      const next = blocked
                        ? globalPolicy.globallyBlockedCategories.filter((x) => x !== cat.id)
                        : [...globalPolicy.globallyBlockedCategories, cat.id];
                      setGlobalPolicy({ ...globalPolicy, globallyBlockedCategories: next });
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                      blocked
                        ? 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                        : 'bg-slate-950 border-slate-800 text-slate-300'
                    }`}
                  >
                    {blocked ? '✕ Interdit : ' : ''}
                    {cat.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-200">
              Verticales soumises à pré-modération Admin obligatoire :
            </div>
            <div className="flex flex-wrap gap-1.5">
              {AD_CONTENT_CATEGORIES.map((cat) => {
                const reqMod = globalPolicy.requireModerationCategories.includes(cat.id);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      const next = reqMod
                        ? globalPolicy.requireModerationCategories.filter((x) => x !== cat.id)
                        : [...globalPolicy.requireModerationCategories, cat.id];
                      setGlobalPolicy({ ...globalPolicy, requireModerationCategories: next });
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                      reqMod
                        ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                        : 'bg-slate-950 border-slate-800 text-slate-400'
                    }`}
                  >
                    {reqMod ? '✓ Modération : ' : ''}
                    {getAdCategoryLabel(cat.id)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-3">
            <div className="text-xs font-bold text-emerald-400">
              Parts Revenus Éditeurs Globales (invisibles sur la page d’accueil — affichées uniquement chez l’Éditeur & CGU)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-slate-400">Palier Standard (%)</span>
                <input
                  type="number"
                  min={40}
                  max={90}
                  step={1}
                  value={Math.round((globalPolicy.defaultStandardShareBps ?? 6500) / 100)}
                  onChange={(e) =>
                    setGlobalPolicy({
                      ...globalPolicy,
                      defaultStandardShareBps: Math.min(9000, Math.max(4000, Number(e.target.value || 65) * 100)),
                    })
                  }
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-white font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">Palier Certifié (%)</span>
                <input
                  type="number"
                  min={40}
                  max={95}
                  step={1}
                  value={Math.round((globalPolicy.defaultCertifiedShareBps ?? 7500) / 100)}
                  onChange={(e) =>
                    setGlobalPolicy({
                      ...globalPolicy,
                      defaultCertifiedShareBps: Math.min(9500, Math.max(4000, Number(e.target.value || 75) * 100)),
                    })
                  }
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-white font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">Palier Premium (%)</span>
                <input
                  type="number"
                  min={40}
                  max={95}
                  step={1}
                  value={Math.round((globalPolicy.defaultPremiumShareBps ?? 8500) / 100)}
                  onChange={(e) =>
                    setGlobalPolicy({
                      ...globalPolicy,
                      defaultPremiumShareBps: Math.min(9500, Math.max(4000, Number(e.target.value || 85) * 100)),
                    })
                  }
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-white font-mono"
                />
              </label>
            </div>
          </div>

          <div className="rounded-xl border border-rose-300 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-950/30 p-4 space-y-3">
            <div className="text-xs font-bold text-rose-800 dark:text-rose-300">
              Seuils Automatiques Bouclier Anti-Bot &amp; Sanctions (0 payé)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-slate-400">Avertissement (strikes)</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={globalPolicy.autoBotWarningThreshold ?? 1}
                  onChange={(e) =>
                    setGlobalPolicy({
                      ...globalPolicy,
                      autoBotWarningThreshold: Math.max(1, Number(e.target.value || 1)),
                    })
                  }
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-white font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">Gel des gains (strikes)</span>
                <input
                  type="number"
                  min={2}
                  max={100}
                  value={globalPolicy.autoBotFreezeThreshold ?? 3}
                  onChange={(e) =>
                    setGlobalPolicy({
                      ...globalPolicy,
                      autoBotFreezeThreshold: Math.max(2, Number(e.target.value || 3)),
                    })
                  }
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-white font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">Suspension auto (strikes)</span>
                <input
                  type="number"
                  min={3}
                  max={200}
                  value={globalPolicy.autoBotSuspendThreshold ?? 6}
                  onChange={(e) =>
                    setGlobalPolicy({
                      ...globalPolicy,
                      autoBotSuspendThreshold: Math.max(3, Number(e.target.value || 6)),
                    })
                  }
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-white font-mono"
                />
              </label>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={savingPolicy}
              onClick={() => savePolicy(globalPolicy)}
              className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black cursor-pointer disabled:opacity-60"
            >
              {savingPolicy ? 'Application…' : 'Enregistrer la politique globale'}
            </button>
          </div>
        </div>
      )}

      {subTab === 'traffic' && analytics && (
        <WebTrafficMapAndStats
          mode="web_ads"
          viewerRole="admin"
          ipVisibleToViewer={analytics.ipVisibleToViewer ?? true}
          title="Supervision globale Geo-Matrix Pro — Trafic Web, Bots & Sanctions"
          byCountry={analytics.byCountry}
          byCity={analytics.byCity}
          byDistrict={analytics.byDistrict}
          byCampaign={analytics.byCampaign}
          bySite={analytics.bySite}
          byDevice={analytics.byDevice}
          byOs={analytics.byOs}
          byBrowser={analytics.byBrowser}
          byLanguage={analytics.byLanguage}
          byObjective={analytics.byObjective}
          byAgeBracket={analytics.byAgeBracket}
          byGender={analytics.byGender}
          byFormat={analytics.byFormat}
          botAlerts={analytics.botAlerts}
          dailySeries={analytics.dailySeries}
          summary={analytics.summary}
          recentEvents={analytics.recentEvents}
          onSanctionSite={sanctionSite}
        />
      )}

      {subTab === 'sdk' && sdkOverview && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 tabular-nums">
            <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
              <div className="text-[11px] text-slate-400">Apps enregistrées</div>
              <div className="text-xl font-black text-white">{sdkOverview.apps.length}</div>
            </div>
            <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
              <div className="text-[11px] text-slate-400">Événements valides</div>
              <div className="text-xl font-black text-emerald-400">{sdkOverview.totals.validEvents}</div>
            </div>
            <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
              <div className="text-[11px] text-slate-400">Bots bloqués</div>
              <div className="text-xl font-black text-rose-400">{sdkOverview.totals.blockedEvents}</div>
            </div>
            <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
              <div className="text-[11px] text-slate-400">Événements consentis</div>
              <div className="text-xl font-black text-sky-400">{sdkOverview.totals.consentedEvents}</div>
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-950/80 text-slate-400 uppercase text-[10px]">
                <tr>
                  <th className="px-3 py-2">App</th>
                  <th className="px-3 py-2">Propriétaire</th>
                  <th className="px-3 py-2">Plateforme</th>
                  <th className="px-3 py-2">Consentement</th>
                  <th className="px-3 py-2 text-right">Événements</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {sdkOverview.apps.map((a) => (
                  <tr key={a.id}>
                    <td className="px-3 py-2 font-bold text-white">{a.appName}</td>
                    <td className="px-3 py-2 text-slate-400">{a.ownerEmail || '—'}</td>
                    <td className="px-3 py-2 text-slate-300 uppercase">{a.platform}</td>
                    <td className="px-3 py-2 text-emerald-400">{a.consentMode}</td>
                    <td className="px-3 py-2 text-right text-white font-bold tabular-nums">{a.eventsCount}</td>
                  </tr>
                ))}
                {sdkOverview.apps.length === 0 && (
                  <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-500">Aucune application SDK enregistrée.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'smart_links' && <SmartLinksPanel isAdminView />}
    </div>
  );
}
