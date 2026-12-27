import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  Film,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  Music2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Square,
  Tag,
  Upload,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { uploadMediaFile } from '../lib/mediaUpload.ts';
import { commitVaultUrlForCampaign, isVaultUrl, stageMediaInLocalVault } from '../lib/draftMediaVault.ts';
import { MyDigitalAssetsCard } from './MyDigitalAssetsCard.tsx';
import { GenuisGrowthHub } from './GenuisGrowthHub.tsx';
import { WebTrafficMapAndStats, type WebAnalyticsPayload } from './WebTrafficMapAndStats.tsx';
import {
  StudioProtectedAudio,
  StudioProtectedImage,
  StudioProtectedVideo,
} from './ai-studio/StudioProtectedMedia.tsx';
import {
  AD_CONTENT_CATEGORIES,
  AD_MEDIA_TYPES,
  SITE_CATEGORIES,
  SITE_LANGUAGES,
  TARGET_OS_OPTIONS,
  getAdCategoryLabel,
  getMediaTypeLabel,
  type AdSensitivityLevel,
  type WebAdMediaType,
} from '../../shared/webAdsTaxonomy.ts';

interface WebCampaign {
  id: string;
  title: string;
  objective: string;
  destinationUrl: string;
  adCategory: string;
  sensitivityLevel: AdSensitivityLevel;
  creativeMediaType: WebAdMediaType;
  videoUrl: string;
  audioUrl: string;
  brandName: string;
  pricingMode: 'manual' | 'both_auto';
  billingModel: 'CPM' | 'vCPM' | 'CPC' | 'CPA' | 'CPL' | 'CPV' | 'CPD' | 'FORFAIT';
  bidMinor: number;
  budgetTotalMinor: number;
  budgetSpentMinor: number;
  currency: string;
  dealKind: string;
  headline: string;
  moderationStatus: 'approved' | 'pending_review' | 'rejected';
  moderationNote: string | null;
  clientId?: string | null;
  status: 'draft' | 'active' | 'paused' | 'completed' | 'cancelled' | 'stopped';
}

interface ForecastScenario {
  label: string;
  impressions: number;
  viewableImpressions: number;
  clicks: number;
  conversions: number;
}

interface WebForecast {
  currency: string;
  estimatedDays: number;
  estimatedPublisherSharePct: number;
  estimatedPublisherNetMinor: number;
  confidenceLevel: string;
  disclaimer: string;
  eligibleInventory: { activeSites: number; activePlacements: number };
  scenarios: {
    prudent: ForecastScenario;
    central: ForecastScenario;
    favorable: ForecastScenario;
  };
}

interface MarketplacePlacement {
  id: string;
  placementKey: string;
  name: string;
  format: string;
  dealType: string;
  floorCpmMinor: number;
  directDealPriceMinor: number;
  directDealDurationDays: number;
  currency: string;
  siteDomain?: string;
  siteName?: string;
  siteCategory?: string;
  siteQualityScore?: number;
}

interface StudioAssetOption {
  id: string;
  title: string;
  mediaType: string;
  url: string;
  outputUrl: string;
}

interface GuardAlertItem {
  id: string;
  webCampaignId: string;
  campaignTitle?: string;
  destinationUrl: string;
  severity: 'low' | 'medium' | 'high';
  detail: string;
  status: 'open' | 'paused_campaign' | 'dismissed';
}

interface WebCampaignStudioPanelProps {
  initialPrefill?: { url?: string; name?: string; imageUrl?: string; clientId?: string; nonce?: number } | null;
  onOpenAiStudio?: () => void;
  currency?: string;
  clients?: Array<{ id: string; name: string; currency?: string }>;
  selectedClientId?: string;
  onCampaignUpdated?: () => void;
}

export function WebCampaignStudioPanel({
  initialPrefill,
  onOpenAiStudio,
  currency,
  clients,
  selectedClientId,
  onCampaignUpdated,
}: WebCampaignStudioPanelProps = {}) {
  const effectiveCurrency = (currency || 'XOF').toUpperCase();
  const [campaigns, setCampaigns] = useState<WebCampaign[]>([]);
  const [marketplace, setMarketplace] = useState<MarketplacePlacement[]>([]);
  const [studioAssets, setStudioAssets] = useState<StudioAssetOption[]>([]);
  const [guardAlerts, setGuardAlerts] = useState<GuardAlertItem[]>([]);
  const [webAnalytics, setWebAnalytics] = useState<WebAnalyticsPayload | null>(null);
  const [scanningGuard, setScanningGuard] = useState(false);
  const [mode, setMode] = useState<'simple' | 'expert'>('simple');
  const [showTargeting, setShowTargeting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [forecast, setForecast] = useState<WebForecast | null>(null);
  const [forecastLoading, setForecastLoading] = useState(false);
  const [forecastErr, setForecastErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const [mediaUploading, setMediaUploading] = useState(false);
  const mediaFileInputRef = useRef<HTMLInputElement | null>(null);
  const [showMediaChoiceModal, setShowMediaChoiceModal] = useState(false);
  const [showStudioLibraryModal, setShowStudioLibraryModal] = useState(false);
  const [studioLibraryLoading, setStudioLibraryLoading] = useState(false);
  const [studioLibraryAssets, setStudioLibraryAssets] = useState<
    Array<{
      id: string;
      assetKind: 'image' | 'video' | 'audio';
      title: string;
      mode: string;
      aspectRatio: string;
      width?: number | null;
      height?: number | null;
      durationSec?: number | null;
      sizeBytes?: number;
      previewUrl?: string;
      thumbnailPreviewDataUrl?: string | null;
      storagePurged?: boolean;
      hideTextOverlay?: boolean;
      unlockedUrl: string | null;
      createdAt: string;
    }>
  >([]);
  const [studioOfficialTracks, setStudioOfficialTracks] = useState<
    Array<{ id: string; title: string; mood: string; durationSec: number; audioUrl: string }>
  >([]);

  const [form, setForm] = useState({
    title: '',
    objective: 'traffic',
    destinationUrl: '',
    adCategory: 'ecommerce',
    sensitivityLevel: 'standard' as AdSensitivityLevel,
    creativeMediaType: 'image' as WebAdMediaType,
    videoUrl: '',
    audioUrl: '',
    audioTitle: '',
    mediaDurationSec: '15',
    brandName: '',
    brandLogoUrl: '',
    pricingMode: 'both_auto' as 'manual' | 'both_auto',
    billingModel: 'CPM' as WebCampaign['billingModel'],
    bidMinor: '500',
    budgetTotalMinor: '15000',
    budgetDailyMinor: '3000',
    countryCodes: 'BJ',
    formats: ['banner', 'native'] as string[],
    targetSiteCategories: [] as string[],
    targetLanguages: [] as string[],
    targetDevices: 'all' as 'all' | 'mobile' | 'desktop',
    targetOs: ['ALL'] as string[],
    minSiteQualityScore: 50,
    excludedDomainsCsv: '',
    frequencyCapPerDay: 0,
    startsAt: '',
    endsAt: '',
    utmCampaign: '',
    conversionGoal: 'click',
    headline: '',
    bodyText: '',
    ctaLabel: 'Découvrir',
    imageUrl: '',
    studioAssetId: '',
    dealKind: 'standard' as 'standard' | 'direct_deal' | 'sponsorship',
    targetPlacementId: '',
    clientId: selectedClientId || '',
  });

  useEffect(() => {
    setForm((p) => ({ ...p, clientId: selectedClientId || '' }));
  }, [selectedClientId]);

  const consumedPrefillKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialPrefill?.url && !initialPrefill?.name && !initialPrefill?.imageUrl) return;
    const key = `${initialPrefill.nonce ?? ''}|${initialPrefill.url ?? ''}|${initialPrefill.name ?? ''}|${initialPrefill.imageUrl ?? ''}`;
    if (consumedPrefillKeyRef.current === key) return;
    consumedPrefillKeyRef.current = key;
    setForm((p) => ({
      ...p,
      destinationUrl: initialPrefill.url || p.destinationUrl,
      title: initialPrefill.name ? `Vitrine ${initialPrefill.name}`.slice(0, 95) : p.title,
      headline: initialPrefill.name ? initialPrefill.name.slice(0, 90) : p.headline,
      imageUrl: initialPrefill.imageUrl || p.imageUrl,
      clientId: initialPrefill.clientId || p.clientId,
      adCategory: 'local_commerce',
      creativeMediaType: 'local_offer',
      objective: 'local',
    }));
  }, [initialPrefill]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [cRes, mRes, bizRes, gRes, aRes] = await Promise.all([
        apiRequest<{ campaigns: WebCampaign[] }>('/api/v1/web-ads/my-campaigns'),
        apiRequest<{ placements: MarketplacePlacement[] }>('/api/v1/web-ads/marketplace'),
        apiRequest<{ studioAssets: StudioAssetOption[] }>('/api/v1/local-commerce/my-businesses').catch(() => ({
          studioAssets: [] as StudioAssetOption[],
        })),
        apiRequest<{ alerts: GuardAlertItem[] }>('/api/v1/web-intel/budget-guard/alerts').catch(() => ({
          alerts: [] as GuardAlertItem[],
        })),
        apiRequest<WebAnalyticsPayload>('/api/v1/web-ads/advertiser/analytics').catch(() => null),
      ]);
      setCampaigns(cRes.campaigns || []);
      setMarketplace(mRes.placements || []);
      setStudioAssets(bizRes.studioAssets || []);
      setGuardAlerts(gRes.alerts || []);
      if (aRes) setWebAnalytics(aRes);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Erreur chargement Web Campaign Studio.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleCategoryChange = (catId: string) => {
    const meta = AD_CONTENT_CATEGORIES.find((c) => c.id === catId);
    const nextSensitivity: AdSensitivityLevel =
      catId === 'adult_18' ? 'adult_18_plus' : meta?.group === 'sensitive' ? 'sensitive' : 'standard';
    setForm((p) => ({
      ...p,
      adCategory: catId,
      sensitivityLevel: nextSensitivity,
    }));
  };

  const handleMediaTypeChange = (mt: WebAdMediaType) => {
    setForm((p) => {
      const nextFormats = [...p.formats];
      if (mt === 'video' && !nextFormats.includes('video')) nextFormats.push('video');
      if (mt === 'local_offer' && !nextFormats.includes('local_offer')) nextFormats.push('local_offer');
      if (mt === 'interstitial_pop' && !nextFormats.includes('interstitial')) nextFormats.push('interstitial');
      return { ...p, creativeMediaType: mt, formats: nextFormats };
    });
  };

  const handleMediaFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErr(null);
    setMsg(null);
    setMediaUploading(true);
    try {
      const staged = await stageMediaInLocalVault(file);
      setForm((p) => {
        if (staged.resourceType === 'video') {
          const nextFormats = p.formats.includes('video') ? p.formats : [...p.formats, 'video'];
          return {
            ...p,
            creativeMediaType: 'video',
            formats: nextFormats,
            videoUrl: staged.vaultUrl,
            studioAssetId: '',
          };
        }
        if (staged.resourceType === 'audio') {
          return {
            ...p,
            creativeMediaType: p.imageUrl ? p.creativeMediaType : 'audio',
            audioUrl: staged.vaultUrl,
            audioTitle: file.name,
            studioAssetId: '',
          };
        }
        return {
          ...p,
          creativeMediaType: p.creativeMediaType === 'audio' ? 'image' : p.creativeMediaType,
          imageUrl: staged.vaultUrl,
          studioAssetId: '',
        };
      });
      const sizeKb = Math.max(1, Math.round((staged.sizeBytes || file.size) / 1024));
      const kindLabel =
        staged.resourceType === 'video'
          ? 'Vidéo'
          : staged.resourceType === 'audio'
          ? 'Audio / Musique'
          : 'Image';
      setMsg(`${kindLabel} préparé${staged.resourceType === 'video' || staged.resourceType === 'image' ? 'e' : ''} dans votre navigateur (${sizeKb} Ko) · Envoi compressé vers Backblaze B2 à la validation.`);
    } catch (uploadErr: unknown) {
      setErr(uploadErr instanceof Error ? uploadErr.message : 'Erreur lors de l’importation du média.');
    } finally {
      setMediaUploading(false);
      e.target.value = '';
    }
  };

  const handleOpenStudioLibrary = async () => {
    setShowMediaChoiceModal(false);
    setShowStudioLibraryModal(true);
    setStudioLibraryLoading(true);
    try {
      const [assetsRes, audioRes] = await Promise.all([
        apiRequest<{ assets: typeof studioLibraryAssets }>('/api/v1/ai-studio/assets?unlocked=1'),
        apiRequest<{ officialTracks: typeof studioOfficialTracks }>('/api/v1/ai-studio/audio-library'),
      ]);
      setStudioLibraryAssets(
        (assetsRes.assets || []).filter((a) => Boolean(a.unlockedUrl || a.previewUrl || a.thumbnailPreviewDataUrl))
      );
      setStudioOfficialTracks(audioRes.officialTracks || []);
    } catch (libErr: unknown) {
      setErr(libErr instanceof Error ? libErr.message : 'Impossible de charger la bibliothèque Studio Créa.');
    } finally {
      setStudioLibraryLoading(false);
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr(null);
    setMsg(null);
    try {
      let committedImageUrl = form.imageUrl;
      let committedVideoUrl = form.videoUrl;
      let committedAudioUrl = form.audioUrl;
      let committedBrandLogoUrl = form.brandLogoUrl;

      if (isVaultUrl(committedImageUrl)) {
        committedImageUrl = (await commitVaultUrlForCampaign(committedImageUrl, { folder: 'ads', retentionDays: 30 })).url;
      }
      if (isVaultUrl(committedVideoUrl)) {
        committedVideoUrl = (await commitVaultUrlForCampaign(committedVideoUrl, { folder: 'ads', retentionDays: 30 })).url;
      }
      if (isVaultUrl(committedAudioUrl)) {
        committedAudioUrl = (await commitVaultUrlForCampaign(committedAudioUrl, { folder: 'ads', retentionDays: 30 })).url;
      }
      if (isVaultUrl(committedBrandLogoUrl)) {
        committedBrandLogoUrl = (await commitVaultUrlForCampaign(committedBrandLogoUrl, { folder: 'ads', retentionDays: 30 })).url;
      }

      if (
        committedImageUrl !== form.imageUrl ||
        committedVideoUrl !== form.videoUrl ||
        committedAudioUrl !== form.audioUrl ||
        committedBrandLogoUrl !== form.brandLogoUrl
      ) {
        setForm((p) => ({
          ...p,
          imageUrl: committedImageUrl,
          videoUrl: committedVideoUrl,
          audioUrl: committedAudioUrl,
          brandLogoUrl: committedBrandLogoUrl,
        }));
      }

      const res = await apiRequest<{ campaign: WebCampaign }>('/api/v1/web-ads/campaigns', {
        method: 'POST',
        body: {
          title: form.title,
          objective: form.objective,
          destinationUrl: form.destinationUrl,
          adCategory: form.adCategory,
          sensitivityLevel: form.sensitivityLevel,
          creativeMediaType: form.creativeMediaType,
          videoUrl: committedVideoUrl,
          audioUrl: committedAudioUrl,
          mediaDurationSec: Number(form.mediaDurationSec || 15),
          brandName: form.brandName,
          brandLogoUrl: committedBrandLogoUrl,
          pricingMode: form.pricingMode,
          billingModel: form.billingModel,
          bidMinor: Number(form.bidMinor || 500),
          budgetTotalMinor: Number(form.budgetTotalMinor || 15000),
          budgetDailyMinor: Number(form.budgetDailyMinor || 3000),
          currency: effectiveCurrency,
          countryCodes: form.countryCodes
            .split(',')
            .map((c) => c.trim().toUpperCase().slice(0, 2))
            .filter(Boolean),
          formats: form.formats.length ? form.formats : ['banner', 'native'],
          targetSiteCategories: form.targetSiteCategories.length ? form.targetSiteCategories : ['ALL'],
          targetLanguages: form.targetLanguages.length ? form.targetLanguages : ['ALL'],
          targetDevices: form.targetDevices,
          targetOs: form.targetOs.length ? form.targetOs : ['ALL'],
          minSiteQualityScore: Number(form.minSiteQualityScore || 50),
          excludedDomains: form.excludedDomainsCsv
            .split(',')
            .map((d) => d.trim())
            .filter(Boolean),
          frequencyCapPerDay: Number(form.frequencyCapPerDay || 0),
          startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : null,
          endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : null,
          utmCampaign: form.utmCampaign,
          conversionGoal: form.conversionGoal,
          headline: form.headline,
          bodyText: form.bodyText,
          ctaLabel: form.ctaLabel,
          imageUrl: committedImageUrl,
          studioAssetId: form.studioAssetId || null,
          targetPlacementId: form.targetPlacementId || null,
          dealKind: form.dealKind,
          clientId: form.clientId || null,
        },
      });
      setForm((p) => ({
        ...p,
        title: '',
        headline: '',
        bodyText: '',
        imageUrl: '',
        videoUrl: '',
        audioUrl: '',
        audioTitle: '',
        studioAssetId: '',
        targetPlacementId: '',
        dealKind: 'standard',
      }));
      if (res.campaign?.moderationStatus === 'pending_review') {
        setMsg('Campagne enregistrée en file de modération Admin (catégorie sensible ou mots-clés détectés). Elle sera activée dès validation.');
      } else {
        setMsg('Campagne Web créée et éligible sur les sites partenaires compatibles !');
      }
      await load();
      onCampaignUpdated?.();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur création campagne Web.');
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (c: WebCampaign) => {
    if (['completed', 'cancelled', 'stopped'].includes(c.status)) return;
    setErr(null);
    setMsg(null);
    try {
      const next = c.status === 'active' ? 'paused' : 'active';
      await apiRequest(`/api/v1/web-ads/campaigns/${c.id}/status`, {
        method: 'PATCH',
        body: { status: next },
      });
      setMsg(next === 'paused' ? `Campagne "${c.title}" mise en pause.` : `Campagne "${c.title}" réactivée.`);
      await load();
      onCampaignUpdated?.();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur statut.');
    }
  };

  const stopWebCampaign = async (c: WebCampaign) => {
    if (!['active', 'paused', 'draft'].includes(c.status)) return;
    setErr(null);
    setMsg(null);
    try {
      const res = await apiRequest<{ unlockedEscrowMinor?: number }>(`/api/v1/web-ads/campaigns/${c.id}/status`, {
        method: 'PATCH',
        body: { status: 'cancelled' },
      });
      const unlocked = Number(res.unlockedEscrowMinor || 0);
      setMsg(
        unlocked > 0
          ? `Campagne Web "${c.title}" arrêtée : ${unlocked.toLocaleString('fr-FR')} ${c.currency} de séquestre non consommé restitués sur votre solde disponible.`
          : `Campagne Web "${c.title}" arrêtée définitivement.`
      );
      await load();
      onCampaignUpdated?.();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur lors de l’arrêt de la campagne Web.');
    }
  };

  const bookMarketplacePlacement = (pl: MarketplacePlacement) => {
    setForm((p) => ({
      ...p,
      targetPlacementId: pl.id,
      dealKind: pl.dealType === 'sponsorship' ? 'sponsorship' : 'direct_deal',
      budgetTotalMinor: String(Math.max(5000, pl.directDealPriceMinor || 15000)),
      title: p.title || `Pack ${pl.siteName || pl.siteDomain} — ${pl.name}`,
    }));
    setMsg(`Emplacement "${pl.name}" sélectionné pour réservation directe ! Complétez votre destination et validez.`);
  };

  const scanMyBudgetGuard = async () => {
    setScanningGuard(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await apiRequest<{ scannedCampaigns: number; newAlertsCreated: number; openAlerts: GuardAlertItem[] }>(
        '/api/v1/web-intel/budget-guard/scan',
        { method: 'POST', body: {} }
      );
      setGuardAlerts(res.openAlerts || []);
      setMsg(`Budget Guard : ${res.scannedCampaigns} campagne(s) vérifiée(s), ${res.newAlertsCreated} nouvelle(s) alerte(s).`);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur scan Budget Guard.');
    } finally {
      setScanningGuard(false);
    }
  };

  const computeForecast = async () => {
    setForecastLoading(true);
    setForecastErr(null);
    try {
      const res = await apiRequest<{ forecast: WebForecast }>('/api/v1/web-ads/forecast', {
        method: 'POST',
        body: {
          budgetTotalMinor: Number(form.budgetTotalMinor || 15000),
          budgetDailyMinor: Number(form.budgetDailyMinor || 3000),
          billingModel: form.billingModel,
          bidMinor: Number(form.bidMinor || 500),
          currency: effectiveCurrency,
          countryCodes: form.countryCodes.split(',').map((c) => c.trim().toUpperCase()).filter(Boolean),
          formats: form.formats.length ? form.formats : ['banner', 'native'],
          targetSiteCategories: form.targetSiteCategories.length ? form.targetSiteCategories : ['ALL'],
          conversionGoal: form.conversionGoal,
        },
      });
      setForecast(res.forecast);
    } catch (e2) {
      const message = e2 instanceof Error ? e2.message : 'Erreur calcul prévisions.';
      setForecastErr(message);
      setErr(message);
    } finally {
      setForecastLoading(false);
    }
  };

  const pauseFromGuard = async (alertId: string) => {
    try {
      await apiRequest(`/api/v1/web-intel/budget-guard/alerts/${encodeURIComponent(alertId)}/pause`, {
        method: 'POST',
        body: {},
      });
      setMsg('Campagne mise en pause pour protéger votre budget.');
      await load();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur mise en pause.');
    }
  };

  const showTargetingPanel = mode === 'expert' || showTargeting;

  return (
    <div className="space-y-5">
      <div className="bg-slate-900 text-white rounded-3xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-300 mb-1">
            <Globe className="w-4 h-4" />
            WhatsAds Web Campaign Studio
          </div>
          <h2 className="text-xl font-extrabold">Diffusez vos annonces Image, Vidéo, Audio & Natives</h2>
          <p className="text-xs text-slate-300 mt-1">
            Déclaration de verticale & Brand Safety, enchères First-Price et ciblage par thématique de site, appareil, OS et qualité.
          </p>
        </div>
        <div className="inline-flex rounded-xl bg-slate-800 p-1 border border-slate-700 self-start">
          <button
            type="button"
            onClick={() => setMode('simple')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${mode === 'simple' ? 'bg-emerald-600 text-white' : 'text-slate-300'}`}
          >
            Simplifié
          </button>
          <button
            type="button"
            onClick={() => setMode('expert')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${mode === 'expert' ? 'bg-emerald-600 text-white' : 'text-slate-300'}`}
          >
            Expert
          </button>
        </div>
      </div>

      {err && <div className="rounded-2xl border border-rose-200 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-700 dark:text-rose-200">{err}</div>}
      {msg && <div className="rounded-2xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200">{msg}</div>}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
        <form onSubmit={handleCreate} className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-600" />
              Nouvelle campagne Web ({mode === 'simple' ? 'Assisté' : 'Expert'})
            </h3>
            {mode === 'simple' && (
              <button
                type="button"
                onClick={() => setShowTargeting((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                {showTargeting ? 'Masquer ciblage' : 'Ciblage sites & OS'}
              </button>
            )}
          </div>

          {/* Identification */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              required
              placeholder="Nom de la campagne *"
              value={form.title}
              onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
            />
            <select
              value={form.objective}
              onChange={(e) => setForm((p) => ({ ...p, objective: e.target.value }))}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
            >
              <option value="visibility">Visibilité & Notoriété</option>
              <option value="traffic">Trafic vers site / vitrine</option>
              <option value="conversion">Acquisition & Prospects</option>
              <option value="local">Commerce local</option>
            </select>
          </div>

          {clients && clients.length > 0 && (
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                Client Agence (facturation, plafond mensuel &amp; rapport public)
              </label>
              <select
                value={form.clientId}
                onChange={(e) => setForm((p) => ({ ...p, clientId: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
              >
                <option value="">Compte propre Agence (aucun client rattaché)</option>
                {clients.map((cl) => (
                  <option key={cl.id} value={cl.id}>
                    {cl.name}{cl.currency ? ` (${cl.currency})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Category & Sensitivity Declaration (Mandatory for Brand Safety Matching) */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-2.5">
            <div className="text-[11px] font-extrabold text-slate-800 dark:text-slate-100">
              Catégorie de votre annonce & classification Brand Safety *
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={form.adCategory}
                onChange={(e) => handleCategoryChange(e.target.value)}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
              >
                <optgroup label="Verticales standards">
                  {AD_CONTENT_CATEGORIES.filter((c) => c.group !== 'sensitive').map((c) => (
                    <option key={c.id} value={c.id}>{c.label}</option>
                  ))}
                </optgroup>
                <optgroup label="Verticales sensibles / modérées">
                  {AD_CONTENT_CATEGORIES.filter((c) => c.group === 'sensitive').map((c) => (
                    <option key={c.id} value={c.id}>{c.label}</option>
                  ))}
                </optgroup>
              </select>
              <select
                value={form.sensitivityLevel}
                onChange={(e) => setForm((p) => ({ ...p, sensitivityLevel: e.target.value as AdSensitivityLevel }))}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
              >
                <option value="standard">Audience : Tout public (Standard)</option>
                <option value="sensitive">Contenu sensible (Modération requise)</option>
                <option value="adult_18_plus">Réservé +18 (Sites +18 uniquement)</option>
              </select>
            </div>
            {form.sensitivityLevel !== 'standard' && (
              <div className="text-[11px] text-amber-700 dark:text-amber-300">
                Les campagnes classées « {form.sensitivityLevel === 'adult_18_plus' ? '+18' : 'Sensible'} » sont automatiquement soumises à validation Admin avant diffusion sur les sites qui les autorisent.
              </div>
            )}
          </div>

          {/* Creative Media Type Selector */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
              Type de média créatif :
            </div>
            <div className="flex flex-wrap gap-1.5">
              {AD_MEDIA_TYPES.map((m) => {
                const active = form.creativeMediaType === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleMediaTypeChange(m.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                      active
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          <input
            required
            placeholder="URL de destination (site, landing page ou /vitrine/...) *"
            value={form.destinationUrl}
            onChange={(e) => setForm((p) => ({ ...p, destinationUrl: e.target.value }))}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              required
              placeholder="Titre publicitaire *"
              value={form.headline}
              onChange={(e) => setForm((p) => ({ ...p, headline: e.target.value }))}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs sm:col-span-2"
            />
            <input
              placeholder="CTA"
              value={form.ctaLabel}
              onChange={(e) => setForm((p) => ({ ...p, ctaLabel: e.target.value }))}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              placeholder="Nom de l’annonceur / Marque"
              value={form.brandName}
              onChange={(e) => setForm((p) => ({ ...p, brandName: e.target.value }))}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
            />
            <input
              placeholder="Texte court de l’annonce"
              value={form.bodyText}
              onChange={(e) => setForm((p) => ({ ...p, bodyText: e.target.value }))}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
            />
          </div>

          {form.creativeMediaType === 'video' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                required
                placeholder="URL Vidéo MP4 / WebM *"
                value={form.videoUrl}
                onChange={(e) => setForm((p) => ({ ...p, videoUrl: e.target.value }))}
                className="sm:col-span-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
              />
              <input
                type="number"
                min={3}
                max={180}
                placeholder="Durée (sec)"
                value={form.mediaDurationSec}
                onChange={(e) => setForm((p) => ({ ...p, mediaDurationSec: e.target.value }))}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs tabular-nums"
              />
            </div>
          )}

          {form.creativeMediaType === 'audio' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                required
                placeholder="URL Audio MP3 / AAC *"
                value={form.audioUrl}
                onChange={(e) => setForm((p) => ({ ...p, audioUrl: e.target.value }))}
                className="sm:col-span-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
              />
              <input
                type="number"
                min={3}
                max={180}
                placeholder="Durée (sec)"
                value={form.mediaDurationSec}
                onChange={(e) => setForm((p) => ({ ...p, mediaDurationSec: e.target.value }))}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs tabular-nums"
              />
            </div>
          )}

          <div className="space-y-2">
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
              {form.creativeMediaType === 'video'
                ? 'Image miniature / poster (Upload direct, URL ou Studio Créa)'
                : 'Image / Visuel publicitaire (Upload direct, URL ou Studio Créa)'}
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder={
                  form.creativeMediaType === 'video'
                    ? 'https://... ou cliquez sur Upload / Média'
                    : 'https://... ou importez un visuel / ouvrez Média'
                }
                value={form.imageUrl}
                onChange={(e) => setForm((p) => ({ ...p, imageUrl: e.target.value, studioAssetId: '' }))}
                className="flex-1 min-w-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
              />
              <input
                ref={mediaFileInputRef}
                type="file"
                accept="image/*,video/*,audio/*"
                onChange={handleMediaFileUpload}
                disabled={mediaUploading}
                className="hidden"
              />
              <button
                type="button"
                disabled={mediaUploading}
                onClick={() => mediaFileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-60 text-slate-800 dark:text-slate-100 text-xs font-bold cursor-pointer shrink-0 whitespace-nowrap transition-colors"
                title="Importer une image, vidéo ou audio depuis votre appareil"
              >
                <Upload className="w-3.5 h-3.5 text-emerald-600" />
                {mediaUploading ? 'Envoi...' : 'Upload'}
              </button>
              <button
                type="button"
                disabled={mediaUploading}
                onClick={() => setShowMediaChoiceModal(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-bold rounded-xl cursor-pointer shrink-0 whitespace-nowrap transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                {mediaUploading ? 'Compression...' : 'Média'}
              </button>
            </div>

            {form.imageUrl && (
              <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <StudioProtectedImage
                    src={form.imageUrl}
                    alt="Aperçu visuel"
                    draggable={false}
                    onContextMenu={(e) => e.preventDefault()}
                    className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0 select-none"
                  />
                  <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300 truncate">
                    {form.studioAssetId ? 'Visuel Studio Créa débloqué prêt pour diffusion' : 'Visuel prêt pour diffusion Web'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, imageUrl: '', studioAssetId: '' }))}
                  className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                  title="Retirer l’image"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {form.audioUrl && (
              <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <Music2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span className="text-[11px] font-semibold text-emerald-900 dark:text-emerald-200 truncate">
                    {form.audioTitle || 'Musique / Audio Studio Créa associé'}
                  </span>
                </div>
                <StudioProtectedAudio
                  src={form.audioUrl}
                  controls
                  controlsList="nodownload"
                  onContextMenu={(e) => e.preventDefault()}
                  className="h-8 max-w-[190px]"
                />
                <button
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, audioUrl: '', audioTitle: '' }))}
                  className="p-1 text-emerald-700 hover:text-rose-600 rounded cursor-pointer"
                  title="Retirer l’audio"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {studioAssets.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-slate-500">Accès rapide depuis votre Studio Créa :</div>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {studioAssets.slice(0, 6).map((a) => {
                  const chosen = form.studioAssetId === a.id;
                  const src = a.outputUrl || a.url;
                  const isVid = a.mediaType === 'video';
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() =>
                        setForm((p) => ({
                          ...p,
                          studioAssetId: a.id,
                          creativeMediaType: isVid ? 'video' : p.creativeMediaType,
                          videoUrl: isVid ? src : p.videoUrl,
                          imageUrl: isVid ? p.imageUrl : src,
                          headline: p.headline || a.title,
                        }))
                      }
                      className={`shrink-0 rounded-xl border p-1 text-left cursor-pointer transition ${
                        chosen
                          ? 'border-emerald-500 ring-2 ring-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/30'
                          : 'border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                      }`}
                    >
                      {src && !isVid && (
                        <StudioProtectedImage
                          src={src}
                          alt={a.title}
                          width={48}
                          height={48}
                          className="w-12 h-12 rounded-lg object-cover"
                        />
                      )}
                      {src && isVid && (
                        <div className="w-12 h-12 rounded-lg bg-slate-900 flex items-center justify-center text-emerald-400">
                          <Film className="w-5 h-5" />
                        </div>
                      )}
                      <div className="text-[10px] font-semibold truncate w-14 mt-0.5">{a.title}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Live Creative Preview */}
          {(form.headline || form.bodyText || form.imageUrl || form.videoUrl || form.audioUrl) && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3 space-y-2">
              {form.creativeMediaType === 'video' && form.videoUrl && (
                <StudioProtectedVideo
                  src={form.videoUrl}
                  poster={form.imageUrl || undefined}
                  controls
                  muted
                  controlsList="nodownload"
                  onContextMenu={(e) => e.preventDefault()}
                  className="w-full max-h-40 rounded-lg bg-slate-950 object-cover"
                />
              )}
              {form.creativeMediaType === 'audio' && form.audioUrl && (
                <div className="flex items-center gap-2 rounded-lg bg-white dark:bg-slate-900 p-2 border border-slate-200 dark:border-slate-700">
                  <Volume2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <StudioProtectedAudio src={form.audioUrl} controls controlsList="nodownload" className="w-full h-8" />
                </div>
              )}
              <div className="flex items-center gap-3">
                {form.imageUrl && form.creativeMediaType !== 'video' && (
                  <StudioProtectedImage
                    src={form.imageUrl}
                    alt={form.headline || 'Aperçu'}
                    width={48}
                    height={48}
                    className="w-12 h-12 rounded-lg object-cover shrink-0"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-bold uppercase text-emerald-600">
                    Aperçu · {getMediaTypeLabel(form.creativeMediaType).split(' ')[0]} · {getAdCategoryLabel(form.adCategory)}
                  </div>
                  <div className="text-xs font-extrabold truncate">{form.headline || 'Titre de votre annonce'}</div>
                  <div className="text-[11px] text-slate-500 truncate">{form.bodyText || form.brandName || 'Description courte…'}</div>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold shrink-0">
                  {form.ctaLabel || 'Découvrir'}
                </span>
              </div>
            </div>
          )}

          {/* Budget & Countries */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <input
              type="number"
              min={500}
              placeholder="Budget total (XOF)"
              value={form.budgetTotalMinor}
              onChange={(e) => setForm((p) => ({ ...p, budgetTotalMinor: e.target.value }))}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs tabular-nums"
            />
            <input
              type="number"
              min={250}
              placeholder="Budget / jour (XOF)"
              value={form.budgetDailyMinor}
              onChange={(e) => setForm((p) => ({ ...p, budgetDailyMinor: e.target.value }))}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs tabular-nums"
            />
            <input
              placeholder="Pays (ex. BJ,CI,ALL)"
              value={form.countryCodes}
              onChange={(e) => setForm((p) => ({ ...p, countryCodes: e.target.value }))}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
            />
          </div>

          {mode === 'expert' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <select
                value={form.billingModel}
                onChange={(e) => setForm((p) => ({ ...p, billingModel: e.target.value as WebCampaign['billingModel'] }))}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
              >
                <option value="CPM">CPM</option>
                <option value="vCPM">vCPM (visible)</option>
                <option value="CPC">CPC (clic)</option>
                <option value="CPV">CPV (vue vidéo)</option>
                <option value="CPL">CPL (prospect)</option>
                <option value="CPA">CPA (acquisition)</option>
                <option value="CPD">CPD (jour)</option>
                <option value="FORFAIT">Forfait</option>
              </select>
              <input
                type="number"
                min={10}
                placeholder="Enchère First-Price"
                value={form.bidMinor}
                onChange={(e) => setForm((p) => ({ ...p, bidMinor: e.target.value }))}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs tabular-nums"
              />
              <select
                value={form.conversionGoal}
                onChange={(e) => setForm((p) => ({ ...p, conversionGoal: e.target.value }))}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
              >
                <option value="click">Objectif : Clic</option>
                <option value="lead">Objectif : Lead / Formulaire</option>
                <option value="whatsapp">Objectif : WhatsApp</option>
                <option value="purchase">Objectif : Achat</option>
                <option value="view">Objectif : Vue / Visibilité</option>
              </select>
            </div>
          )}

          {/* Targeting & Schedule */}
          {showTargetingPanel && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-3">
              <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                Ciblage Sites Web, Appareils, Qualité & Calendrier
              </div>

              <div className="space-y-1">
                <div className="text-[10px] font-bold text-slate-500">Formats d’emplacements compatibles :</div>
                <div className="flex flex-wrap gap-1">
                  {['banner', 'native', 'in_feed', 'local_offer', 'video', 'interstitial'].map((fmt) => {
                    const active = form.formats.includes(fmt);
                    return (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() =>
                          setForm((p) => ({
                            ...p,
                            formats: active ? p.formats.filter((x) => x !== fmt) : [...p.formats, fmt],
                          }))
                        }
                        className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer border ${
                          active
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'border-slate-300 dark:border-slate-700 text-slate-500'
                        }`}
                      >
                        {fmt}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-[10px] font-bold text-slate-500">
                  Thématiques de sites ciblées (aucune cochée = tous les sites compatibles) :
                </div>
                <div className="flex flex-wrap gap-1">
                  {SITE_CATEGORIES.map((sc) => {
                    const active = form.targetSiteCategories.includes(sc.id);
                    return (
                      <button
                        key={sc.id}
                        type="button"
                        onClick={() =>
                          setForm((p) => ({
                            ...p,
                            targetSiteCategories: active
                              ? p.targetSiteCategories.filter((x) => x !== sc.id)
                              : [...p.targetSiteCategories, sc.id],
                          }))
                        }
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer border ${
                          active
                            ? 'bg-slate-900 dark:bg-emerald-600 text-white border-slate-900 dark:border-emerald-600'
                            : 'border-slate-300 dark:border-slate-700 text-slate-500'
                        }`}
                      >
                        {sc.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={form.targetDevices}
                  onChange={(e) => setForm((p) => ({ ...p, targetDevices: e.target.value as 'all' | 'mobile' | 'desktop' }))}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                >
                  <option value="all">Appareils : Tous</option>
                  <option value="mobile">Mobile uniquement</option>
                  <option value="desktop">Desktop uniquement</option>
                </select>
                <label className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs">
                  <span className="text-[11px] text-slate-500">Score site min</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={form.minSiteQualityScore}
                    onChange={(e) => setForm((p) => ({ ...p, minSiteQualityScore: Number(e.target.value) }))}
                    className="w-12 text-right font-bold tabular-nums bg-transparent"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs">
                  <span className="text-[11px] text-slate-500">Cap / j (0=illim.)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={form.frequencyCapPerDay}
                    onChange={(e) => setForm((p) => ({ ...p, frequencyCapPerDay: Number(e.target.value) }))}
                    className="w-12 text-right font-bold tabular-nums bg-transparent"
                  />
                </label>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {TARGET_OS_OPTIONS.map((os) => {
                  const active = form.targetOs.includes(os.id);
                  return (
                    <button
                      key={os.id}
                      type="button"
                      onClick={() =>
                        setForm((p) => {
                          if (os.id === 'ALL') return { ...p, targetOs: ['ALL'] };
                          const withoutAll = p.targetOs.filter((x) => x !== 'ALL');
                          const next = withoutAll.includes(os.id)
                            ? withoutAll.filter((x) => x !== os.id)
                            : [...withoutAll, os.id];
                          return { ...p, targetOs: next.length ? next : ['ALL'] };
                        })
                      }
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer border ${
                        active
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'border-slate-300 dark:border-slate-700 text-slate-500'
                      }`}
                    >
                      OS : {os.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {SITE_LANGUAGES.slice(0, 5).map((lg) => {
                  const active = form.targetLanguages.includes(lg.id);
                  return (
                    <button
                      key={lg.id}
                      type="button"
                      onClick={() =>
                        setForm((p) => ({
                          ...p,
                          targetLanguages: active
                            ? p.targetLanguages.filter((x) => x !== lg.id)
                            : [...p.targetLanguages, lg.id],
                        }))
                      }
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer border ${
                        active
                          ? 'bg-slate-900 dark:bg-emerald-600 text-white border-slate-900'
                          : 'border-slate-300 dark:border-slate-700 text-slate-500'
                      }`}
                    >
                      Langue : {lg.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  placeholder="Domaines éditeurs à exclure (CSV)"
                  value={form.excludedDomainsCsv}
                  onChange={(e) => setForm((p) => ({ ...p, excludedDomainsCsv: e.target.value }))}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                />
                <input
                  placeholder="utm_campaign (optionnel)"
                  value={form.utmCampaign}
                  onChange={(e) => setForm((p) => ({ ...p, utmCampaign: e.target.value }))}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                />
                <label className="text-[10px] font-semibold text-slate-500">
                  Début (optionnel)
                  <input
                    type="date"
                    value={form.startsAt}
                    onChange={(e) => setForm((p) => ({ ...p, startsAt: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs text-slate-800 dark:text-slate-100"
                  />
                </label>
                <label className="text-[10px] font-semibold text-slate-500">
                  Fin (optionnel)
                  <input
                    type="date"
                    value={form.endsAt}
                    onChange={(e) => setForm((p) => ({ ...p, endsAt: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs text-slate-800 dark:text-slate-100"
                  />
                </label>
              </div>
            </div>
          )}

          {forecastErr && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-[11px] font-semibold text-rose-700 dark:text-rose-200">
              {forecastErr}
            </div>
          )}

          {forecast && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-3 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold">
                <span>Prévisions indicatives ({forecast.estimatedDays} j · {forecast.currency})</span>
                <span className="text-slate-500">Confiance : {forecast.confidenceLevel}</span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-[11px] tabular-nums">
                {([forecast.scenarios.prudent, forecast.scenarios.central, forecast.scenarios.favorable] as ForecastScenario[]).map((sc) => (
                  <div key={sc.label} className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2">
                    <div className="font-extrabold text-emerald-700 dark:text-emerald-400">{sc.label}</div>
                    <div>{sc.impressions.toLocaleString('fr-FR')} imp.</div>
                    <div>{sc.clicks.toLocaleString('fr-FR')} clics</div>
                    <div className="text-slate-500">{sc.conversions} conv. est.</div>
                  </div>
                ))}
              </div>
              <div className="text-[10px] text-slate-500">{forecast.disclaimer}</div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={computeForecast}
              disabled={forecastLoading}
              className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-[11px] font-bold cursor-pointer disabled:opacity-60"
            >
              {forecastLoading ? 'Calcul…' : 'Simuler prévisions'}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {saving ? 'Lancement…' : 'Lancer la campagne Web'}
            </button>
          </div>
        </form>

        {/* Direct Deal Express Marketplace */}
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold flex items-center gap-2">
              <Tag className="w-4 h-4 text-emerald-600" />
              Marketplace Direct Deal Express ({marketplace.length})
            </h3>
            <button type="button" onClick={load} className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer">
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="space-y-2 max-h-80 overflow-y-auto">
            {marketplace.map((pl) => (
              <div key={pl.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-extrabold truncate">{pl.siteName || pl.siteDomain} · {pl.name}</div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    {pl.format} · {pl.siteCategory || 'Média'} · Qualité {pl.siteQualityScore ?? 75}/100
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => bookMarketplacePlacement(pl)}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-[11px] font-bold shrink-0 cursor-pointer tabular-nums"
                >
                  {pl.directDealPriceMinor > 0
                    ? `${pl.directDealPriceMinor.toLocaleString('fr-FR')} ${pl.currency}`
                    : `Floor ${pl.floorCpmMinor}`}
                </button>
              </div>
            ))}
            {marketplace.length === 0 && !loading && (
              <div className="py-6 text-center text-xs text-slate-500">
                Aucun emplacement Direct Deal publié pour l’instant. Les éditeurs peuvent en ajouter depuis leur onglet « Monétisation Web ».
              </div>
            )}
          </div>
        </div>
      </div>

      {/* My Web Campaigns */}
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold">Mes campagnes Web ({campaigns.length})</h3>
          {campaigns.length > 0 && (
            <button
              type="button"
              onClick={scanMyBudgetGuard}
              disabled={scanningGuard}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-60"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              {scanningGuard ? 'Analyse…' : 'Vérifier mes pages (Budget Guard)'}
            </button>
          )}
        </div>

        {guardAlerts.some((a) => a.status === 'open') && (
          <div className="space-y-2">
            {guardAlerts
              .filter((a) => a.status === 'open')
              .map((a) => (
                <div
                  key={a.id}
                  className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 p-3 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold flex items-center gap-1.5 text-amber-900 dark:text-amber-200">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{a.campaignTitle || a.destinationUrl}</span>
                    </div>
                    <div className="text-[11px] text-amber-800/80 dark:text-amber-300/80 mt-0.5">{a.detail}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => pauseFromGuard(a.id)}
                    className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold shrink-0 cursor-pointer"
                  >
                    Mettre en pause
                  </button>
                </div>
              ))}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500">
                <th className="py-2 pr-3">Campagne</th>
                <th className="py-2 pr-3">Verticale & Média</th>
                <th className="py-2 pr-3">Modèle</th>
                <th className="py-2 pr-3">Dépensé / Budget</th>
                <th className="py-2 pr-3">Statut & Modération</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {campaigns.map((c) => (
                <tr key={c.id}>
                  <td className="py-2.5 pr-3">
                    <div className="font-bold">{c.title}</div>
                    <div className="text-[11px] text-slate-500 truncate max-w-[240px]">{c.destinationUrl}</div>
                  </td>
                  <td className="py-2.5 pr-3 text-[11px]">
                    <div className="font-semibold">{getAdCategoryLabel(c.adCategory || 'ecommerce')}</div>
                    <div className="text-slate-500">
                      {getMediaTypeLabel(c.creativeMediaType || 'image').split(' ')[0]} · {c.sensitivityLevel || 'standard'}
                    </div>
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-[11px]">{c.billingModel} ({c.dealKind})</td>
                  <td className="py-2.5 pr-3 font-bold tabular-nums">
                    {c.budgetSpentMinor.toLocaleString('fr-FR')} / {c.budgetTotalMinor.toLocaleString('fr-FR')} {c.currency}
                  </td>
                  <td className="py-2.5 pr-3 text-[11px]">
                    <div
                      className={`font-bold ${
                        c.status === 'active'
                          ? 'text-emerald-600'
                          : c.status === 'cancelled' || c.status === 'stopped'
                          ? 'text-rose-600'
                          : 'text-slate-500'
                      }`}
                    >
                      {c.status} · {c.moderationStatus === 'pending_review' ? 'En modération' : c.moderationStatus === 'rejected' ? 'Rejetée' : 'Approuvée'}
                    </div>
                    {c.moderationNote && <div className="text-[10px] text-amber-600 max-w-[200px] truncate">{c.moderationNote}</div>}
                  </td>
                  <td className="py-2.5 text-right">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        disabled={
                          c.moderationStatus === 'rejected' ||
                          c.moderationStatus === 'pending_review' ||
                          ['completed', 'cancelled', 'stopped'].includes(c.status)
                        }
                        onClick={() => toggleStatus(c)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        {c.status === 'active' ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                        {c.status === 'active' ? 'Pause' : 'Reprendre'}
                      </button>
                      {['active', 'paused', 'draft'].includes(c.status) && (
                        <button
                          type="button"
                          onClick={() => stopWebCampaign(c)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900 dark:text-rose-300 text-[11px] font-bold cursor-pointer"
                        >
                          <Square className="w-3 h-3" /> Arrêter
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {campaigns.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-5 text-center text-slate-500">Aucune campagne Web lancée.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {webAnalytics && (
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-5">
          <WebTrafficMapAndStats
            mode="web_ads"
            viewerRole="advertiser"
            ipVisibleToViewer={webAnalytics.ipVisibleToViewer ?? true}
            title="Carte Geo-Matrix Pro & Analytics de vos campagnes Web (IP & SHA-256 inclus)"
            byCountry={webAnalytics.byCountry}
            byCity={webAnalytics.byCity}
            byDistrict={webAnalytics.byDistrict}
            byCampaign={webAnalytics.byCampaign}
            bySite={webAnalytics.bySite}
            byDevice={webAnalytics.byDevice}
            byOs={webAnalytics.byOs}
            byBrowser={webAnalytics.byBrowser}
            byLanguage={webAnalytics.byLanguage}
            byObjective={webAnalytics.byObjective}
            byAgeBracket={webAnalytics.byAgeBracket}
            byGender={webAnalytics.byGender}
            byFormat={webAnalytics.byFormat}
            botAlerts={webAnalytics.botAlerts}
            dailySeries={webAnalytics.dailySeries}
            summary={webAnalytics.summary}
            recentEvents={webAnalytics.recentEvents}
          />
        </div>
      )}

      <GenuisGrowthHub title="Genuis Growth Hub (Annonceur)" />

      <MyDigitalAssetsCard />

      {showMediaChoiceModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowMediaChoiceModal(false);
          }}
        >
          <div className="bg-white dark:bg-slate-900 w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-5 space-y-3 shadow-2xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">Ajouter un média publicitaire</h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">Choisissez comment préparer votre visuel ou musique</p>
              </div>
              <button
                type="button"
                onClick={() => setShowMediaChoiceModal(false)}
                className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 pt-1">
              {onOpenAiStudio && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMediaChoiceModal(false);
                    onOpenAiStudio();
                  }}
                  className="w-full min-h-[60px] p-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-left flex items-center justify-between gap-3 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                      <Wand2 className="w-5 h-5 text-white" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold">Créer avec Studio Créa (Interne &amp; IA)</div>
                      <div className="text-[11px] text-emerald-100 truncate">
                        Détourage zéro-perte, retouche Local ou FLUX, catalogue QR, mannequin &amp; vidéo
                      </div>
                    </div>
                  </div>
                  <span className="text-[11px] font-bold bg-white/20 px-2 py-1 rounded shrink-0">Image · Vidéo · Audio</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setShowMediaChoiceModal(false);
                  mediaFileInputRef.current?.click();
                }}
                className="w-full min-h-[56px] p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left flex items-center gap-3 transition-colors cursor-pointer"
              >
                <div className="w-10 h-10 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
                  <Upload className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold">Importer un fichier (Upload)</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Photo, vidéo ou musique depuis votre appareil (compression auto)
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => void handleOpenStudioLibrary()}
                className="w-full min-h-[56px] p-3.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left flex items-center gap-3 transition-colors cursor-pointer"
              >
                <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                  <FolderOpen className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold">Bibliothèque Studio Créa</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Réutiliser vos visuels débloqués, catalogues &amp; musiques enregistrées
                  </div>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {showStudioLibraryModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowStudioLibraryModal(false);
          }}
        >
          <div className="bg-white dark:bg-slate-900 w-full sm:max-w-2xl max-h-[85vh] flex flex-col rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">Bibliothèque Studio Créa</h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Créations débloquées et pistes musicales prêtes pour vos campagnes Web
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowStudioLibraryModal(false)}
                className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 flex-1">
              {studioLibraryLoading ? (
                <div className="text-center py-10 text-xs text-slate-500">Chargement de vos créations Studio Créa...</div>
              ) : (
                <>
                  <div className="space-y-2.5">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center justify-between">
                      <span>Visuels &amp; Vidéos débloqués ({studioLibraryAssets.filter((a) => a.assetKind !== 'audio').length})</span>
                      {onOpenAiStudio && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowStudioLibraryModal(false);
                            onOpenAiStudio();
                          }}
                          className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          + Créer dans Studio Créa
                        </button>
                      )}
                    </div>
                    {studioLibraryAssets.filter((a) => a.assetKind !== 'audio').length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-5 text-center text-xs text-slate-500">
                        Aucune création visuelle débloquée pour le moment.
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        {studioLibraryAssets
                          .filter((a) => a.assetKind !== 'audio')
                          .map((item) => {
                            const isPurgedOrUnavailable = Boolean(item.storagePurged || !item.unlockedUrl);
                            return (
                              <button
                                key={item.id}
                                type="button"
                                disabled={isPurgedOrUnavailable}
                                onClick={() => {
                                  if (isPurgedOrUnavailable || !item.unlockedUrl) return;
                                  const isVid = item.assetKind === 'video';
                                  setForm((p) => ({
                                    ...p,
                                    studioAssetId: item.id,
                                    creativeMediaType: isVid
                                      ? 'video'
                                      : p.creativeMediaType === 'audio'
                                      ? 'image'
                                      : p.creativeMediaType,
                                    formats: isVid && !p.formats.includes('video') ? [...p.formats, 'video'] : p.formats,
                                    videoUrl: isVid ? item.unlockedUrl! : p.videoUrl,
                                    imageUrl: isVid ? p.imageUrl : item.unlockedUrl!,
                                    mediaDurationSec: item.durationSec ? String(item.durationSec) : p.mediaDurationSec,
                                    headline: p.headline || item.title,
                                  }));
                                  setMsg(`Création "${item.title}" attachée à votre campagne Web.`);
                                  setShowStudioLibraryModal(false);
                                }}
                                className="group rounded-xl border border-slate-200 dark:border-slate-700 hover:border-emerald-500 disabled:opacity-60 disabled:cursor-not-allowed overflow-hidden bg-slate-50 dark:bg-slate-800 text-left transition-all cursor-pointer"
                              >
                                <div className="aspect-[4/3] bg-slate-900 relative overflow-hidden select-none">
                                  {item.assetKind === 'video' && item.unlockedUrl && !item.storagePurged ? (
                                    <StudioProtectedVideo
                                      src={item.unlockedUrl}
                                      preload="metadata"
                                      playsInline
                                      muted
                                      controlsList="nodownload"
                                      disablePictureInPicture
                                      onContextMenu={(e) => e.preventDefault()}
                                      onLoadedData={(e) => {
                                        try {
                                          if (e.currentTarget.currentTime === 0) e.currentTarget.currentTime = 0.25;
                                        } catch {}
                                      }}
                                      className="w-full h-full object-cover"
                                    />
                                  ) : item.unlockedUrl && !item.storagePurged ? (
                                    <StudioProtectedImage
                                      src={item.unlockedUrl}
                                      alt={item.title}
                                      draggable={false}
                                      onContextMenu={(e) => e.preventDefault()}
                                      className="w-full h-full object-cover select-none"
                                    />
                                  ) : item.thumbnailPreviewDataUrl ? (
                                    <img
                                      src={item.thumbnailPreviewDataUrl}
                                      alt={item.title}
                                      draggable={false}
                                      onContextMenu={(e) => e.preventDefault()}
                                      className="w-full h-full object-cover select-none opacity-80"
                                    />
                                  ) : (
                                    <div className="w-full h-full flex items-center justify-center text-slate-400">
                                      <ImageIcon className="w-6 h-6" />
                                    </div>
                                  )}
                                  {item.storagePurged && (
                                    <span className="absolute top-1.5 left-1.5 bg-amber-950/90 text-amber-200 text-[9px] font-bold px-1.5 py-0.5 rounded">
                                      Expiré &gt;30j — Aperçu seul
                                    </span>
                                  )}
                                  <span className="absolute bottom-1.5 right-1.5 bg-slate-950/80 text-white text-[10px] font-mono px-1.5 py-0.5 rounded">
                                    {item.aspectRatio}
                                  </span>
                                </div>
                                <div className="p-2">
                                  <div className="text-[11px] font-semibold text-slate-900 dark:text-slate-100 truncate">{item.title}</div>
                                  <div className="text-[10px] text-slate-500">
                                    {item.storagePurged
                                      ? 'Purgé >30j (non réattachable)'
                                      : item.assetKind === 'video'
                                      ? 'Vidéo MP4 (filigranée)'
                                      : 'Image HD (filigranée)'}
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2.5 border-t border-slate-100 dark:border-slate-800 pt-4">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Musiques &amp; Jingles Studio Créa (écoute / mixage vidéo &amp; audio uniquement — jamais téléchargeable seul)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {[
                        ...studioLibraryAssets
                          .filter((a) => a.assetKind === 'audio' && (a.previewUrl || a.unlockedUrl))
                          .map((a) => ({
                            id: a.id,
                            title: a.title,
                            durationSec: a.durationSec || 15,
                            audioUrl: (a.previewUrl || a.unlockedUrl)!,
                          })),
                        ...studioOfficialTracks,
                      ].map((track) => (
                        <div
                          key={track.id}
                          className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">{track.title}</div>
                            <div className="text-[10px] font-mono text-slate-500">{track.durationSec}s · Mixage &amp; spot audio</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setForm((p) => ({
                                ...p,
                                audioUrl: track.audioUrl,
                                audioTitle: track.title,
                                mediaDurationSec: String(track.durationSec || 15),
                                creativeMediaType: p.imageUrl || p.videoUrl ? p.creativeMediaType : 'audio',
                              }));
                              setMsg(`Fond musical "${track.title}" associé à votre campagne Web.`);
                              setShowStudioLibraryModal(false);
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                          >
                            Associer
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
