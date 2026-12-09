import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  HardDrive,
  Music2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Video,
  Wand2,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

interface AdminStudioPack {
  id: string;
  label: string;
  credits: number;
  basePriceXofMinor: number;
  badge?: string;
  active: boolean;
}

interface AdminStudioPlan {
  id: string;
  label: string;
  monthlyCredits: number;
  baseMonthlyPriceXofMinor: number;
  includesUnlimitedAudio: boolean;
  includesUnlimitedVideoCompose: boolean;
  badge?: string;
  active: boolean;
}

type AdminUsageMode =
  | 'prompt'
  | 'enhance'
  | 'bg_replace'
  | 'studio_shot'
  | 'mannequin'
  | 'catalog'
  | 'audio'
  | 'video_compose'
  | 'video_pure_ai';

interface AdminStudioUsageRule {
  mode: AdminUsageMode;
  label: string;
  description: string;
  isFree: boolean;
  creditsCost: number;
  enabled: boolean;
}

interface AdminStudioConfig {
  enabled: boolean;
  freeTrialUnlocks: number;
  requireVerifiedAccountForFreeTrial: boolean;
  freeCatalogAndAudioEnabled: boolean;
  freeVideoComposeForSubscribers: boolean;
  allowGeminiCopyEnrichment: boolean;
  providerRoutingMode: 'hybrid_flux_gemini' | 'flux_first' | 'gemini_first' | 'local_zero_cost';
  retentionDays: number;
  pureAiVideoEnabled: boolean;
  pureAiVideoCredits: number;
  autoPublishMutatedTemplates: boolean;
  maxMonthlyGenerationsPerUser: number;
  campaignCashbackThresholdXofMinor: number;
  campaignCashbackCredits: number;
  usagePricing?: Record<AdminUsageMode, AdminStudioUsageRule>;
  packs: AdminStudioPack[];
  plans: AdminStudioPlan[];
  updatedAt: string;
}

interface AdminProviderHealth {
  geminiConfigured: boolean;
  fluxConfigured: boolean;
  cloudflareConfigured?: boolean;
  ffmpegReady: boolean;
  imageMagickReady: boolean;
  routingMode: string;
}

interface AdminTemplatesSummary {
  officialTotal: number;
  communityTotal: number;
  total: number;
}

interface AdminStudioAnalytics {
  totalJobs: number;
  totalUnlocked: number;
  totalLocked: number;
  totalPurged?: number;
  totalFreeTrials: number;
  activeSubscribers: number;
  revenueByCurrency: Array<{
    currency: string;
    totalMinor: number;
    formattedTotal: string;
    txCount: number;
  }>;
  topModes: Array<{ mode: string; cnt: number }>;
}

interface AdminAudioTrack {
  id: string;
  title: string;
  mood: string;
  bpm: number;
  duration_sec: number;
  audio_url: string;
}

interface CurrencyPreviewRow {
  currency: string;
  currencySymbol: string;
  packs: Array<{ id: string; label: string; formattedPrice: string }>;
  plans: Array<{ id: string; label: string; formattedMonthlyPrice: string }>;
}

export function AdminAiStudioPanel({
  onMessage,
  onError,
}: {
  onMessage?: (msg: string | null) => void;
  onError?: (err: string | null) => void;
}) {
  const [config, setConfig] = useState<AdminStudioConfig | null>(null);
  const [providerHealth, setProviderHealth] = useState<AdminProviderHealth | null>(null);
  const [templatesSummary, setTemplatesSummary] = useState<AdminTemplatesSummary | null>(null);
  const [audioCatalogCount, setAudioCatalogCount] = useState<number>(0);
  const [analytics, setAnalytics] = useState<AdminStudioAnalytics | null>(null);
  const [currencyPreviews, setCurrencyPreviews] = useState<CurrencyPreviewRow[]>([]);
  const [tracks, setTracks] = useState<AdminAudioTrack[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [purging, setPurging] = useState(false);

  const [newTrackTitle, setNewTrackTitle] = useState('');
  const [newTrackMood, setNewTrackMood] = useState('afrobeats_upbeat');
  const [newTrackDuration, setNewTrackDuration] = useState(15);
  const [creatingTrack, setCreatingTrack] = useState(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [audioEl, setAudioEl] = useState<HTMLAudioElement | null>(null);

  const loadAdminStudio = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{
        config: AdminStudioConfig;
        providerHealth?: AdminProviderHealth;
        templatesSummary?: AdminTemplatesSummary;
        audioCatalogCount?: number;
        analytics: AdminStudioAnalytics;
        currencyPreviews: CurrencyPreviewRow[];
        officialTracks: AdminAudioTrack[];
      }>('/api/v1/ai-studio/admin/config');
      setConfig(res.config);
      setProviderHealth(res.providerHealth || null);
      setTemplatesSummary(res.templatesSummary || null);
      setAudioCatalogCount(Number(res.audioCatalogCount || 0));
      setAnalytics(res.analytics);
      setCurrencyPreviews(res.currencyPreviews || []);
      setTracks(res.officialTracks || []);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur chargement configuration AI Studio.');
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    loadAdminStudio();
    return () => {
      audioEl?.pause();
    };
  }, [loadAdminStudio]);

  const handleSaveConfig = async () => {
    if (!config) return;
    setSaving(true);
    onError?.(null);
    try {
      const res = await apiRequest<{ config: AdminStudioConfig }>('/api/v1/ai-studio/admin/config', {
        method: 'PUT',
        body: config,
      });
      setConfig(res.config);
      onMessage?.('Configuration AI Studio enregistrée et tarifaire multi-devises recalculé.');
      await loadAdminStudio();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Échec sauvegarde AI Studio.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddTrack = async () => {
    if (!newTrackTitle.trim()) {
      onError?.('Saisissez le titre de la piste officielle.');
      return;
    }
    setCreatingTrack(true);
    onError?.(null);
    try {
      await apiRequest('/api/v1/ai-studio/admin/audio-tracks', {
        method: 'POST',
        body: {
          title: newTrackTitle.trim(),
          mood: newTrackMood,
          durationSec: newTrackDuration,
        },
      });
      setNewTrackTitle('');
      onMessage?.('Nouvelle piste audio officielle générée et ajoutée.');
      await loadAdminStudio();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur création piste audio.');
    } finally {
      setCreatingTrack(false);
    }
  };

  const handleDeleteTrack = async (id: string) => {
    try {
      await apiRequest(`/api/v1/ai-studio/admin/audio-tracks/${id}`, { method: 'DELETE' });
      onMessage?.('Piste officielle supprimée.');
      await loadAdminStudio();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur suppression piste.');
    }
  };

  const handleManualPurge = async () => {
    setPurging(true);
    onError?.(null);
    try {
      const res = await apiRequest<{ purgedAssets: number; purgedMediaBlobs: number; purgedR2Objects?: number }>(
        '/api/v1/ai-studio/admin/purge-expired',
        { method: 'POST' }
      );
      onMessage?.(
        `Purge 30j terminée : ${res.purgedAssets} création(s) purgée(s), ${res.purgedR2Objects ?? 0} objet(s) Cloudflare R2 et ${res.purgedMediaBlobs} entrée(s) BDD libérés (vignettes aperçu conservées).`
      );
      await loadAdminStudio();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur lors de la purge.');
    } finally {
      setPurging(false);
    }
  };

  const togglePlay = (tr: AdminAudioTrack) => {
    if (playingId === tr.id && audioEl) {
      audioEl.pause();
      setPlayingId(null);
      return;
    }
    audioEl?.pause();
    const el = new Audio(tr.audio_url);
    el.onended = () => setPlayingId(null);
    el.play().catch(() => setPlayingId(null));
    setAudioEl(el);
    setPlayingId(tr.id);
  };

  if (loading || !config) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-6 text-xs text-slate-500">
        Chargement du panneau AI Studio...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* KPIs */}
      {analytics && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: 'Générations', value: analytics.totalJobs },
            { label: 'Débloqués HD', value: analytics.totalUnlocked },
            { label: 'Aperçus protégés', value: analytics.totalLocked },
            { label: 'Purgés (>30j)', value: analytics.totalPurged ?? 0 },
            { label: 'Essais gratuits', value: analytics.totalFreeTrials },
            { label: 'Abonnés actifs', value: analytics.activeSubscribers },
          ].map((kpi) => (
            <div key={kpi.label} className="bg-white border border-slate-200 rounded-2xl p-3.5">
              <div className="text-[11px] font-semibold text-slate-500">{kpi.label}</div>
              <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900 mt-1">
                {kpi.value}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Read-Only Server AI Engines & Hybrid Routing Status */}
      {providerHealth && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <Cpu className="w-4 h-4 text-emerald-600" />
                Moteurs IA Hybrides &amp; Capacités Serveur (Secrets `.env`)
              </h3>
              <p className="text-xs text-slate-500">
                Pilotage économique multi-fournisseurs : scènes simples sur FLUX, produits réels &amp; mannequins sur Gemini Image, vidéo 2.5D &amp; audio sur moteur local 0 FCFA. Les clés secrètes restent exclusivement configurées côté serveur.
              </p>
            </div>
            {templatesSummary && (
              <div className="text-xs font-mono bg-emerald-50 text-emerald-900 border border-emerald-200 px-3 py-1.5 rounded-xl font-bold">
                {templatesSummary.officialTotal} officiels + {templatesSummary.communityTotal} remix IA
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            {[
              {
                label: 'Cloudflare R2 + Purge 30j',
                hint: 'Auto-upload & Egress Supabase nul',
                active: Boolean(providerHealth.cloudflareConfigured),
                inactiveLabel: 'LOCAL UNIQUEMENT',
              },
              {
                label: 'Gemini Flash / Image',
                hint: 'GEMINI_API_KEY',
                active: providerHealth.geminiConfigured,
                inactiveLabel: 'SECOURS LOCAL',
              },
              {
                label: 'FLUX.2 Klein / Fal',
                hint: 'FAL_KEY / FLUX_API_KEY',
                active: providerHealth.fluxConfigured,
                inactiveLabel: 'SECOURS LOCAL',
              },
              {
                label: 'FFmpeg Vidéo 2.5D & Audio',
                hint: 'Binaire serveur local',
                active: providerHealth.ffmpegReady,
                inactiveLabel: 'INDISPONIBLE',
              },
              {
                label: 'ImageMagick Studio',
                hint: 'Retouche & Détourage local',
                active: providerHealth.imageMagickReady,
                inactiveLabel: 'INDISPONIBLE',
              },
            ].map((eng) => (
              <div
                key={eng.label}
                className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-2 bg-slate-50/70"
              >
                <div className="min-w-0">
                  <div className="font-bold text-slate-900 truncate">{eng.label}</div>
                  <div className="text-[10px] text-slate-500 font-mono truncate">{eng.hint}</div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold shrink-0 ${
                    eng.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {eng.active ? 'ACTIF' : eng.inactiveLabel}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Revenue Breakdown */}
      {analytics && analytics.revenueByCurrency.length > 0 && (
        <div className="bg-emerald-950 text-white rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-bold flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-emerald-400" />
            Recettes AI Studio (Grand Livre Double-Entrée)
          </div>
          <div className="flex flex-wrap gap-3 text-xs font-mono tabular-nums">
            {analytics.revenueByCurrency.map((r) => (
              <span key={r.currency} className="bg-white/10 px-3 py-1 rounded-lg">
                {r.formattedTotal} ({r.txCount} achats)
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Global Quotas & Policies */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Wand2 className="w-4 h-4 text-emerald-600" />
              Règles Freemium, Sécurité &amp; Quotas
            </h3>
            <p className="text-xs text-slate-500">
              Maîtrisez les essais gratuits, la gratuité catalogue/audio et le cashback campagne.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadAdminStudio}
              className="p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600"
              title="Actualiser"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveConfig}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Enregistrement...' : 'Enregistrer'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {[
            { key: 'enabled', label: 'Activer AI Studio pour les annonceurs' },
            { key: 'requireVerifiedAccountForFreeTrial', label: 'Exiger e-mail/téléphone vérifié pour l’essai gratuit' },
            { key: 'freeCatalogAndAudioEnabled', label: 'Catalogue & 530+ Audio libres de droits à 0 crédit' },
            { key: 'freeVideoComposeForSubscribers', label: 'Vidéo 2.5D HD incluse pour abonnés' },
            { key: 'allowGeminiCopyEnrichment', label: 'Coach Réécriture Prompt par Gemini Flash' },
            { key: 'pureAiVideoEnabled', label: 'Activer option payante « Vidéo IA Pure »' },
            { key: 'autoPublishMutatedTemplates', label: 'Auto-créer templates mutés anonymisés (sources d’idées)' },
          ].map((toggle) => (
            <label
              key={toggle.key}
              className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50"
            >
              <input
                type="checkbox"
                checked={Boolean(config[toggle.key as keyof AdminStudioConfig])}
                onChange={(e) =>
                  setConfig({ ...config, [toggle.key]: e.target.checked } as AdminStudioConfig)
                }
                className="rounded border-slate-300 text-emerald-600"
              />
              <span className="font-semibold text-slate-800">{toggle.label}</span>
            </label>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="sm:col-span-2">
            <label className="block font-bold text-slate-700 mb-1">Stratégie de routage IA (Coût &amp; Qualité)</label>
            <select
              value={config.providerRoutingMode || 'hybrid_flux_gemini'}
              onChange={(e) =>
                setConfig({
                  ...config,
                  providerRoutingMode: e.target.value as AdminStudioConfig['providerRoutingMode'],
                })
              }
              className="w-full h-10 rounded-xl border border-slate-300 px-3 font-semibold bg-white"
            >
              <option value="hybrid_flux_gemini">
                Hybride Optimal (FLUX scènes libres · Gemini produits réels/mannequins · Secours local)
              </option>
              <option value="flux_first">FLUX en priorité maximale (Coût ultra-réduit)</option>
              <option value="gemini_first">Gemini Flash Image en priorité maximale</option>
              <option value="local_zero_cost">100% Moteur Studio Local (0 FCFA API externe)</option>
            </select>
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Rétention Serveur (jours)</label>
            <input
              type="number"
              min={7}
              max={180}
              value={config.retentionDays ?? 30}
              onChange={(e) => setConfig({ ...config, retentionDays: Number(e.target.value) })}
              className="w-full h-10 rounded-xl border border-slate-300 px-3 font-mono font-bold"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1 flex items-center gap-1">
              <Video className="w-3.5 h-3.5 text-emerald-600" />
              Crédits « Vidéo IA Pure »
            </label>
            <input
              type="number"
              min={2}
              max={100}
              value={config.pureAiVideoCredits ?? 10}
              onChange={(e) => setConfig({ ...config, pureAiVideoCredits: Number(e.target.value) })}
              className="w-full h-10 rounded-xl border border-slate-300 px-3 font-mono font-bold"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block font-bold text-slate-700 mb-1">Essais gratuits / compte</label>
            <input
              type="number"
              min={0}
              max={10}
              value={config.freeTrialUnlocks}
              onChange={(e) => setConfig({ ...config, freeTrialUnlocks: Number(e.target.value) })}
              className="w-full h-10 rounded-xl border border-slate-300 px-3 font-mono font-bold"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Plafond générations / mois</label>
            <input
              type="number"
              min={10}
              max={5000}
              value={config.maxMonthlyGenerationsPerUser}
              onChange={(e) =>
                setConfig({ ...config, maxMonthlyGenerationsPerUser: Number(e.target.value) })
              }
              className="w-full h-10 rounded-xl border border-slate-300 px-3 font-mono font-bold"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Seuil Cashback Campagne (FCFA)</label>
            <input
              type="number"
              min={0}
              value={config.campaignCashbackThresholdXofMinor}
              onChange={(e) =>
                setConfig({ ...config, campaignCashbackThresholdXofMinor: Number(e.target.value) })
              }
              className="w-full h-10 rounded-xl border border-slate-300 px-3 font-mono font-bold"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Crédits Cashback offerts</label>
            <input
              type="number"
              min={0}
              max={50}
              value={config.campaignCashbackCredits}
              onChange={(e) =>
                setConfig({ ...config, campaignCashbackCredits: Number(e.target.value) })
              }
              className="w-full h-10 rounded-xl border border-slate-300 px-3 font-mono font-bold"
            />
          </div>
        </div>

        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="text-slate-500 flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-slate-400" />
            <span>
              Politique Cloudflare R2 + BDD : tout média généré est envoyé vers Cloudflare R2 (zéro egress Supabase) puis automatiquement supprimé de R2 et de la base de données après{' '}
              <strong>{config.retentionDays ?? 30} jours</strong> (vignette aperçu + cache local téléphone conservés).
            </span>
          </div>
          <button
            type="button"
            disabled={purging}
            onClick={handleManualPurge}
            className="px-3.5 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-bold text-xs shrink-0"
          >
            {purging ? 'Purge R2 & BDD...' : `Purger R2 & BDD (> ${config.retentionDays ?? 30}j) maintenant`}
          </button>
        </div>
      </div>

      {/* Granular Per-Usage Pricing, Free vs Paid & Credit Cost Configurator */}
      {config.usagePricing && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Tarification, Gratuité &amp; Crédits par Type d’Usage AI Studio
              </h3>
              <p className="text-xs text-slate-500">
                Décidez exactement quelles fonctionnalités sont <strong>Gratuites (0 crédit)</strong> ou{' '}
                <strong>Payantes</strong> et fixez le nombre de crédits requis pour chaque usage.
              </p>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveConfig}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Enregistrement...' : 'Appliquer ces tarifs'}
            </button>
          </div>

          {(() => {
            const baseUnitPack = config.packs[0];
            const xofPerCredit = baseUnitPack
              ? Math.round(baseUnitPack.basePriceXofMinor / Math.max(1, baseUnitPack.credits))
              : 150;
            const usageList = Object.values(config.usagePricing);

            const updateUsageRule = (mode: AdminUsageMode, patch: Partial<AdminStudioUsageRule>) => {
              const prev = config.usagePricing![mode];
              const merged: AdminStudioUsageRule = { ...prev, ...patch };
              if (patch.isFree === true) merged.creditsCost = 0;
              if (patch.isFree === false && merged.creditsCost <= 0) merged.creditsCost = 1;
              if (patch.creditsCost !== undefined) {
                merged.creditsCost = Math.max(0, Math.min(100, Math.round(Number(patch.creditsCost))));
                merged.isFree = merged.creditsCost === 0;
              }
              setConfig({
                ...config,
                usagePricing: {
                  ...config.usagePricing!,
                  [mode]: merged,
                },
                ...(mode === 'video_pure_ai'
                  ? {
                      pureAiVideoEnabled: merged.enabled,
                      pureAiVideoCredits: merged.creditsCost,
                    }
                  : {}),
              });
            };

            return (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {usageList.map((rule) => (
                  <div
                    key={rule.mode}
                    className="p-3 grid grid-cols-1 md:grid-cols-12 gap-3 items-center text-xs bg-white hover:bg-slate-50/70"
                  >
                    <div className="md:col-span-5 min-w-0">
                      <div className="font-bold text-slate-900 flex items-center gap-2">
                        <span>{rule.label}</span>
                        <span className="text-[10px] font-mono text-slate-400">({rule.mode})</span>
                      </div>
                      <div className="text-[11px] text-slate-500">{rule.description}</div>
                    </div>

                    <div className="md:col-span-2 flex items-center gap-2">
                      <label className="flex items-center gap-1.5 cursor-pointer font-semibold text-slate-700">
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={(e) => updateUsageRule(rule.mode, { enabled: e.target.checked })}
                          className="rounded border-slate-300 text-emerald-600"
                        />
                        <span>Actif</span>
                      </label>
                    </div>

                    <div className="md:col-span-3 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateUsageRule(rule.mode, { isFree: true, creditsCost: 0 })}
                        className={`flex-1 py-1.5 px-2.5 rounded-lg font-bold border text-[11px] transition-colors ${
                          rule.isFree
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        Gratuit (0 cr.)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateUsageRule(rule.mode, {
                            isFree: false,
                            creditsCost: Math.max(1, rule.creditsCost || 1),
                          })
                        }
                        className={`flex-1 py-1.5 px-2.5 rounded-lg font-bold border text-[11px] transition-colors ${
                          !rule.isFree
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        Payant
                      </button>
                    </div>

                    <div className="md:col-span-2 flex items-center justify-end gap-2">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        disabled={rule.isFree}
                        value={rule.isFree ? 0 : rule.creditsCost}
                        onChange={(e) =>
                          updateUsageRule(rule.mode, { creditsCost: Number(e.target.value) })
                        }
                        className="w-16 h-9 rounded-lg border border-slate-300 px-2 font-mono font-bold text-center disabled:bg-slate-100 disabled:text-slate-400"
                        title="Crédits requis"
                      />
                      <span className="text-[11px] font-mono text-slate-500 w-20 text-right shrink-0">
                        {rule.isFree ? '0 FCFA' : `≈ ${rule.creditsCost * xofPerCredit} F`}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            );
          })()}
        </div>
      )}

      {/* Pricing Packs & Plans Editor (Base XOF -> Auto-Converted to 7 Currencies) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          <div className="text-xs font-extrabold text-slate-900">Packs de Crédits (Prix base FCFA XOF)</div>
          {config.packs.map((pack, idx) => (
            <div key={pack.id} className="p-3 rounded-xl border border-slate-200 grid grid-cols-12 gap-2 items-center text-xs">
              <input
                type="text"
                value={pack.label}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    packs: config.packs.map((p, i) => (i === idx ? { ...p, label: e.target.value } : p)),
                  })
                }
                className="col-span-6 h-9 rounded-lg border border-slate-200 px-2 font-semibold"
              />
              <input
                type="number"
                value={pack.credits}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    packs: config.packs.map((p, i) => (i === idx ? { ...p, credits: Number(e.target.value) } : p)),
                  })
                }
                className="col-span-2 h-9 rounded-lg border border-slate-200 px-2 font-mono text-center"
                title="Crédits"
              />
              <input
                type="number"
                value={pack.basePriceXofMinor}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    packs: config.packs.map((p, i) =>
                      i === idx ? { ...p, basePriceXofMinor: Number(e.target.value) } : p
                    ),
                  })
                }
                className="col-span-3 h-9 rounded-lg border border-slate-200 px-2 font-mono font-bold"
                title="Prix FCFA"
              />
              <input
                type="checkbox"
                checked={pack.active}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    packs: config.packs.map((p, i) => (i === idx ? { ...p, active: e.target.checked } : p)),
                  })
                }
                className="col-span-1 justify-self-center rounded border-slate-300 text-emerald-600"
              />
            </div>
          ))}
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          <div className="text-xs font-extrabold text-slate-900">Abonnements Mensuels (Prix base FCFA XOF)</div>
          {config.plans.map((plan, idx) => (
            <div key={plan.id} className="p-3 rounded-xl border border-slate-200 grid grid-cols-12 gap-2 items-center text-xs">
              <input
                type="text"
                value={plan.label}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    plans: config.plans.map((p, i) => (i === idx ? { ...p, label: e.target.value } : p)),
                  })
                }
                className="col-span-6 h-9 rounded-lg border border-slate-200 px-2 font-semibold"
              />
              <input
                type="number"
                value={plan.monthlyCredits}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    plans: config.plans.map((p, i) =>
                      i === idx ? { ...p, monthlyCredits: Number(e.target.value) } : p
                    ),
                  })
                }
                className="col-span-2 h-9 rounded-lg border border-slate-200 px-2 font-mono text-center"
                title="Quota mensuel"
              />
              <input
                type="number"
                value={plan.baseMonthlyPriceXofMinor}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    plans: config.plans.map((p, i) =>
                      i === idx ? { ...p, baseMonthlyPriceXofMinor: Number(e.target.value) } : p
                    ),
                  })
                }
                className="col-span-3 h-9 rounded-lg border border-slate-200 px-2 font-mono font-bold"
                title="Prix mensuel FCFA"
              />
              <input
                type="checkbox"
                checked={plan.active}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    plans: config.plans.map((p, i) => (i === idx ? { ...p, active: e.target.checked } : p)),
                  })
                }
                className="col-span-1 justify-self-center rounded border-slate-300 text-emerald-600"
              />
            </div>
          ))}
        </div>
      </div>

      {/* Multi-currency conversion preview */}
      {currencyPreviews.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2 overflow-x-auto">
          <div className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            Aperçu automatique dans les 7 devises WhatsAds
          </div>
          <table className="w-full text-[11px] text-left">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-1.5 pr-3">Devise</th>
                <th className="py-1.5 pr-3">1 Crédit</th>
                <th className="py-1.5 pr-3">Pack 10</th>
                <th className="py-1.5 pr-3">Pack 50</th>
                <th className="py-1.5 pr-3">Starter / mois</th>
                <th className="py-1.5">Pro / mois</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {currencyPreviews.map((row) => (
                <tr key={row.currency} className="border-b border-slate-100">
                  <td className="py-1.5 pr-3 font-bold text-slate-800">{row.currency}</td>
                  <td className="py-1.5 pr-3">{row.packs[0]?.formattedPrice || '-'}</td>
                  <td className="py-1.5 pr-3">{row.packs[1]?.formattedPrice || '-'}</td>
                  <td className="py-1.5 pr-3">{row.packs[2]?.formattedPrice || '-'}</td>
                  <td className="py-1.5 pr-3">{row.plans[0]?.formattedMonthlyPrice || '-'}</td>
                  <td className="py-1.5">{row.plans[1]?.formattedMonthlyPrice || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Official Audio Library Manager */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-extrabold text-slate-900 flex items-center gap-2">
            <Music2 className="w-4 h-4 text-emerald-600" />
            Bibliothèque Audio Libre de Droits ({audioCatalogCount} pistes intégrées + {tracks.length} pistes admin personnalisées)
          </div>
          <span className="text-[11px] text-slate-500 font-mono">MP3/AAC ultra-léger 0 FCFA droits d’auteur</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
          <input
            type="text"
            value={newTrackTitle}
            onChange={(e) => setNewTrackTitle(e.target.value)}
            placeholder="Titre (ex: Jingle Promo Dakar)"
            className="h-10 rounded-xl border border-slate-300 px-3 sm:col-span-2"
          />
          <select
            value={newTrackMood}
            onChange={(e) => setNewTrackMood(e.target.value)}
            className="h-10 rounded-xl border border-slate-300 px-2.5"
          >
            <option value="afrobeats_upbeat">Afrobeats Dynamique</option>
            <option value="promo_flash">Promo Flash</option>
            <option value="luxury_minimal">Luxe Minimal</option>
            <option value="street_energetic">Street Énergie</option>
            <option value="soft_corporate">Corporate Doux</option>
            <option value="electro_shop">Électro Shop</option>
          </select>
          <div className="flex gap-2">
            <input
              type="number"
              min={8}
              max={30}
              value={newTrackDuration}
              onChange={(e) => setNewTrackDuration(Number(e.target.value))}
              className="w-16 h-10 rounded-xl border border-slate-300 px-2 font-mono text-center"
            />
            <button
              type="button"
              disabled={creatingTrack}
              onClick={handleAddTrack}
              className="flex-1 h-10 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold flex items-center justify-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              {creatingTrack ? '...' : 'Créer'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {tracks.map((tr) => (
            <div key={tr.id} className="p-2.5 rounded-xl border border-slate-200 flex items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={() => togglePlay(tr)}
                className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0"
              >
                {playingId === tr.id ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              </button>
              <div className="flex-1 min-w-0">
                <div className="font-bold text-slate-900 truncate">{tr.title}</div>
                <div className="text-[10px] text-slate-500 font-mono">
                  {tr.mood} · {tr.bpm} BPM · {tr.duration_sec}s
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleDeleteTrack(tr.id)}
                className="p-1.5 text-slate-400 hover:text-rose-600"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
        Dernière mise à jour : {new Date(config.updatedAt).toLocaleString()}
      </div>
    </div>
  );
}
