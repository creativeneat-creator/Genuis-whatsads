import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Check,
  CheckCircle2,
  CheckSquare,
  Cpu,
  Eye,
  HardDrive,
  Image as ImageIcon,
  Music2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Video,
  Wand2,
  X,
} from 'lucide-react';
import { apiRequest, getAuthToken } from '../lib/api.ts';
import {
  DEFAULT_PRO_MOTION_CONFIG,
  HOLLYWOOD_MOTION_RECIPES,
  MOTION_ATMOSPHERE_EFFECTS,
  MOTION_IN_EFFECTS,
  MOTION_LOOP_EFFECTS,
  MOTION_OUT_EFFECTS,
  MOTION_TEXT_EFFECTS,
  type StudioProMotionConfig,
} from '../lib/studioMotionCatalog.ts';
import { decomposeAssetInBrowser } from '../lib/localAssetDecomposer.ts';
import { AdminDecomposedStageCalibrator } from './AdminDecomposedStageCalibrator.tsx';
import type { StudioDecomposedSceneMeta, StudioSourceFormat } from '../types/studioLayers.ts';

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
  | 'prompt_local'
  | 'enhance'
  | 'enhance_ai'
  | 'bg_replace_local'
  | 'bg_replace'
  | 'cutout_zero_loss'
  | 'studio_shot_local'
  | 'studio_shot'
  | 'mannequin'
  | 'mannequin_local'
  | 'catalog'
  | 'catalog_ai'
  | 'audio'
  | 'voiceover_tts'
  | 'video_compose'
  | 'video_storyboard'
  | 'video_pure_ai'
  | 'video_editor'
  | 'prompt_rewrite_ai';

type AdminFeatureGroupId =
  | 'internal_retouch'
  | 'visual_ai'
  | 'catalog_audio'
  | 'video_motion';

interface AdminStudioUsageGroup {
  id: AdminFeatureGroupId;
  label: string;
  description: string;
  enabled: boolean;
  monthlyLimit: number;
}

interface AdminStudioUsageRule {
  mode: AdminUsageMode;
  featureGroup?: AdminFeatureGroupId;
  label: string;
  description: string;
  isFree: boolean;
  creditsCost: number;
  enabled: boolean;
  monthlyLimit?: number;
}

interface AdminStudioConfig {
  enabled: boolean;
  freeTrialUnlocks: number;
  requireVerifiedAccountForFreeTrial: boolean;
  freeCatalogAndAudioEnabled: boolean;
  freeVideoComposeForSubscribers: boolean;
  allowGeminiCopyEnrichment: boolean;
  allowAiVideoBlueprint?: boolean;
  aiVideoBlueprintCredits?: number;
  aiVideoBlueprintModel?: string;
  aiVideoBlueprintModelPrices?: Record<string, number>;
  aiVideoBlueprintDefaultMode?: 'local' | 'ai';
  allowHdVideoExport?: boolean;
  hdVideoExportExtraCredits?: number;
  providerRoutingMode: 'hybrid_flux_local' | 'flux_first' | 'local_zero_cost' | 'hybrid_flux_gemini' | 'gemini_first';
  retentionDays: number;
  pureAiVideoEnabled: boolean;
  pureAiVideoCredits: number;
  autoPublishMutatedTemplates: boolean;
  maxMonthlyGenerationsPerUser: number;
  campaignCashbackThresholdXofMinor: number;
  campaignCashbackCredits: number;
  usagePricing?: Record<AdminUsageMode, AdminStudioUsageRule>;
  usageGroups?: Record<AdminFeatureGroupId, AdminStudioUsageGroup>;
  packs: AdminStudioPack[];
  plans: AdminStudioPlan[];
  updatedAt: string;
}

interface AdminProviderHealth {
  geminiConfigured: boolean;
  fluxConfigured: boolean;
  wanConfigured?: boolean;
  backblazeConfigured?: boolean;
  backblazeEnabled?: boolean;
  cloudflareConfigured?: boolean;
  activeStorageProvider?: string;
  ffmpegReady: boolean;
  imageMagickReady: boolean;
  routingMode: string;
}

interface AdminTemplatesSummary {
  officialTotal: number;
  communityTotal: number;
  total: number;
  sectorCount?: number;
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
  track_type?: 'musique' | 'instru';
  mood: string;
  genre?: string;
  source_engine?: 'polyphonic_studio' | 'lyria_ai' | 'admin_upload' | string;
  r2_key?: string | null;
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

type AdminBackdropCategory = 'studio' | 'mannequin' | 'catalog' | 'lifestyle';
type AdminFactoryDestination = 'backdrop' | 'mannequin' | 'catalog' | 'template';

interface AdminCustomBackdrop {
  id: string;
  label: string;
  category: AdminBackdropCategory;
  catalogLayout?: string | null;
  primaryColor: string;
  secondaryColor: string;
  cardColor: string;
  accentColor: string;
  textColor: string;
  ctaBgColor: string;
  ctaTextColor: string;
  isLight: boolean;
  anchorX: number;
  anchorY: number;
  defaultScale: number;
  sourceEngine: string;
  promptUsed: string | null;
  r2Key: string | null;
  active: boolean;
  previewUrl: string;
  sceneMeta?: StudioDecomposedSceneMeta | null;
  createdAt: string;
}

interface AdminCustomTemplate {
  id: string;
  title: string;
  category: string;
  categoryLabel: string;
  eventType: string;
  eventLabel: string;
  backdropStyle: string;
  aspectRatio: '9:16' | '1:1' | '16:9';
  badgeText: string;
  ctaLabel: string;
  accentColor: string;
  motionConfig?: StudioProMotionConfig | null;
  createdAt: string;
}

interface PendingAdminBackdropPreview {
  queueId: string;
  dataBase64: string;
  cleanPlateBackupDataUrl?: string;
  originalPreviewDataUrl?: string;
  rawPayloadForRecompute?: string;
  sourceFormat?: StudioSourceFormat;
  cleanPlateEnabled?: boolean;
  sceneMeta?: StudioDecomposedSceneMeta | null;
  promptUsed: string;
  fileName?: string;
  suggestedLabel?: string;
  aspectRatio?: '9:16' | '1:1' | '16:9';
  sourceEngine: 'flux_ai' | 'admin_upload';
  generatedDestination: AdminFactoryDestination;
  palette?: {
    primaryColor: string;
    secondaryColor: string;
    cardColor: string;
    accentColor: string;
    textColor: string;
    ctaBgColor: string;
    ctaTextColor: string;
    isLight: boolean;
  };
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
  const [audioCatalogCount, setAudioCatalogCount] = useState<number>(646);
  const [audioCounts, setAudioCounts] = useState<{ all: number; musique: number; instru: number }>({
    all: 646,
    musique: 420,
    instru: 226,
  });
  const [analytics, setAnalytics] = useState<AdminStudioAnalytics | null>(null);
  const [currencyPreviews, setCurrencyPreviews] = useState<CurrencyPreviewRow[]>([]);
  const [tracks, setTracks] = useState<AdminAudioTrack[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [purging, setPurging] = useState(false);

  const [newTrackTitle, setNewTrackTitle] = useState('');
  const [newTrackType, setNewTrackType] = useState<'musique' | 'instru'>('musique');
  const [newTrackMood, setNewTrackMood] = useState('afrobeats_upbeat');
  const [newTrackDuration, setNewTrackDuration] = useState(20);
  const [newTrackEngine, setNewTrackEngine] = useState<'polyphonic_studio' | 'lyria_ai'>('polyphonic_studio');
  const [newTrackPrompt, setNewTrackPrompt] = useState('');
  const [creatingTrack, setCreatingTrack] = useState(false);
  const [batchGenerating, setBatchGenerating] = useState(false);

  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadTrackType, setUploadTrackType] = useState<'musique' | 'instru'>('musique');
  const [uploadMood, setUploadMood] = useState('afrobeats_upbeat');
  const [uploadBpm, setUploadBpm] = useState(116);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const audioFileInputRef = useRef<HTMLInputElement | null>(null);

  const [playingId, setPlayingId] = useState<string | null>(null);
  const [audioEl, setAudioEl] = useState<HTMLAudioElement | null>(null);
  const audioObjectUrlRef = useRef<string | null>(null);

  const [customBackdrops, setCustomBackdrops] = useState<AdminCustomBackdrop[]>([]);
  const [adminTemplates, setAdminTemplates] = useState<AdminCustomTemplate[]>([]);
  const [bdDestination, setBdDestination] = useState<AdminFactoryDestination>('backdrop');
  const [bdLabel, setBdLabel] = useState('');
  const [bdCategory, setBdCategory] = useState<AdminBackdropCategory>('studio');
  const [bdCatalogLayout, setBdCatalogLayout] = useState<string>('editorial_magazine');
  const [bdTplCategory, setBdTplCategory] = useState<string>('ecommerce');
  const [bdTplEvent, setBdTplEvent] = useState<string>('promo_flash');
  const [bdTplRatio, setBdTplRatio] = useState<'9:16' | '1:1' | '16:9'>('9:16');
  const [bdTplBadge, setBdTplBadge] = useState('OFFRE SPÉCIALE');
  const [bdTplCta, setBdTplCta] = useState('Commander maintenant');
  const [bdMotionConfig, setBdMotionConfig] = useState<StudioProMotionConfig>(DEFAULT_PRO_MOTION_CONFIG);
  const [bdPrompt, setBdPrompt] = useState('');
  const [bdGenRatio, setBdGenRatio] = useState<'1:1' | '9:16' | '16:9'>('1:1');
  const [bdAccentColor, setBdAccentColor] = useState('#10b981');
  const [bdAnchorX, setBdAnchorX] = useState(0);
  const [bdAnchorY, setBdAnchorY] = useState(4);
  const [bdDefaultScale, setBdDefaultScale] = useState(1);
  const [uploadingBackdrop, setUploadingBackdrop] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number; fileName: string } | null>(null);
  const [generatingBackdrop, setGeneratingBackdrop] = useState(false);
  const [pendingQueue, setPendingQueue] = useState<PendingAdminBackdropPreview[]>([]);
  const [activeQueueIndex, setActiveQueueIndex] = useState(0);
  const [recomputingCleanPlate, setRecomputingCleanPlate] = useState(false);
  const [validatingPreview, setValidatingPreview] = useState(false);
  const [factoryError, setFactoryError] = useState<string | null>(null);
  const [factoryMessage, setFactoryMessage] = useState<string | null>(null);
  const [selectedBackdropIds, setSelectedBackdropIds] = useState<string[]>([]);
  const [backdropCategoryFilter, setBackdropCategoryFilter] = useState<'all' | 'studio' | 'mannequin' | 'catalog'>('all');
  const [confirmBulkDeleteBackdrops, setConfirmBulkDeleteBackdrops] = useState(false);
  const [bulkDeletingBackdrops, setBulkDeletingBackdrops] = useState(false);
  const [selectedTemplateIds, setSelectedTemplateIds] = useState<string[]>([]);
  const [confirmBulkDeleteTemplates, setConfirmBulkDeleteTemplates] = useState(false);
  const [bulkDeletingTemplates, setBulkDeletingTemplates] = useState(false);
  const [selectedTrackIds, setSelectedTrackIds] = useState<string[]>([]);
  const [confirmBulkDeleteTracks, setConfirmBulkDeleteTracks] = useState(false);
  const [bulkDeletingTracks, setBulkDeletingTracks] = useState(false);
  const backdropFileInputRef = useRef<HTMLInputElement | null>(null);
  const previewZoneRef = useRef<HTMLDivElement | null>(null);

  const safeQueueIndex = pendingQueue.length > 0 ? Math.min(activeQueueIndex, pendingQueue.length - 1) : 0;
  const pendingPreview = pendingQueue[safeQueueIndex] || null;
  const setPendingPreview = (
    updater:
      | PendingAdminBackdropPreview
      | null
      | ((prev: PendingAdminBackdropPreview | null) => PendingAdminBackdropPreview | null)
  ) => {
    setPendingQueue((prevQueue) => {
      const idx = prevQueue.length > 0 ? Math.min(activeQueueIndex, prevQueue.length - 1) : 0;
      const cur = prevQueue[idx] || null;
      const next = typeof updater === 'function' ? updater(cur) : updater;
      if (next === null) {
        if (!cur) return [];
        const filtered = prevQueue.filter((_, i) => i !== idx);
        return filtered;
      }
      if (!cur) {
        return [next];
      }
      return prevQueue.map((item, i) => (i === idx ? next : item));
    });
  };

  const loadAdminStudio = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{
        config: AdminStudioConfig;
        providerHealth?: AdminProviderHealth;
        templatesSummary?: AdminTemplatesSummary;
        audioCatalogCount?: number;
        audioCounts?: { all: number; musique: number; instru: number };
        analytics: AdminStudioAnalytics;
        currencyPreviews: CurrencyPreviewRow[];
        officialTracks: AdminAudioTrack[];
        customBackdrops?: AdminCustomBackdrop[];
        adminTemplates?: AdminCustomTemplate[];
      }>('/api/v1/ai-studio/admin/config');
      setConfig(res.config);
      setProviderHealth(res.providerHealth || null);
      setTemplatesSummary(res.templatesSummary || null);
      setAudioCatalogCount(Number(res.audioCatalogCount || 0));
      if (res.audioCounts) setAudioCounts(res.audioCounts);
      setAnalytics(res.analytics);
      setCurrencyPreviews(res.currencyPreviews || []);
      setTracks(res.officialTracks || []);
      setCustomBackdrops(res.customBackdrops || []);
      setAdminTemplates(res.adminTemplates || []);
      setSelectedBackdropIds((prev) =>
        prev.filter((id) => (res.customBackdrops || []).some((b) => b.id === id))
      );
      setSelectedTemplateIds((prev) =>
        prev.filter((id) => (res.adminTemplates || []).some((t) => t.id === id))
      );
      setSelectedTrackIds((prev) =>
        prev.filter((id) => (res.officialTracks || []).some((tr) => tr.id === id))
      );
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur chargement configuration Studio Créa.');
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    loadAdminStudio();
    return () => {
      audioEl?.pause();
      if (audioObjectUrlRef.current) {
        URL.revokeObjectURL(audioObjectUrlRef.current);
        audioObjectUrlRef.current = null;
      }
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
      onMessage?.('Configuration Studio Créa enregistrée et tarifaire multi-devises recalculé.');
      await loadAdminStudio();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Échec sauvegarde Studio Créa.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddTrack = async () => {
    if (!newTrackTitle.trim() && !newTrackPrompt.trim()) {
      onError?.('Saisissez un titre ou un prompt musical pour générer la piste.');
      return;
    }
    setCreatingTrack(true);
    onError?.(null);
    try {
      const res = await apiRequest<{ track: AdminAudioTrack; storedInR2?: boolean }>(
        '/api/v1/ai-studio/admin/audio-tracks',
        {
          method: 'POST',
          body: {
            title: newTrackTitle.trim() || undefined,
            trackType: newTrackType,
            mood: newTrackMood,
            durationSec: newTrackDuration,
            engine: newTrackEngine,
            prompt: newTrackPrompt.trim() || undefined,
          },
        }
      );
      setNewTrackTitle('');
      setNewTrackPrompt('');
      onMessage?.(
        `Piste ${newTrackType === 'musique' ? 'Musique' : 'Instru'} « ${res.track.title} » créée (${
          res.storedInR2 ? 'stockée sur Backblaze B2' : 'stockée en local'
        }).`
      );
      await loadAdminStudio();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur création piste audio.');
    } finally {
      setCreatingTrack(false);
    }
  };

  const handleBatchSeedAudio = async () => {
    setBatchGenerating(true);
    onError?.(null);
    try {
      const res = await apiRequest<{ createdCount: number }>(
        '/api/v1/ai-studio/admin/audio-tracks/batch-seed',
        {
          method: 'POST',
          body: {
            engine: newTrackEngine,
            trackType: newTrackType,
          },
        }
      );
      onMessage?.(
        `Pack de ${res.createdCount} titres (${newTrackType === 'musique' ? 'Musique' : 'Instru'} · ${
          newTrackEngine === 'lyria_ai' ? 'Lyria AI' : 'Polyphonique'
        }) généré et enregistré !`
      );
      await loadAdminStudio();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur génération du pack audio.');
    } finally {
      setBatchGenerating(false);
    }
  };

  const handleUploadAudioFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      onError?.('Le fichier audio ne doit pas dépasser 25 Mo.');
      return;
    }
    setUploadingAudio(true);
    onError?.(null);
    try {
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Lecture du fichier audio impossible.'));
        reader.onload = () => resolve(String(reader.result || ''));
        reader.readAsDataURL(file);
      });
      const fallbackTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 64);
      const res = await apiRequest<{ track: AdminAudioTrack; storedInR2?: boolean }>(
        '/api/v1/ai-studio/admin/audio-tracks/upload',
        {
          method: 'POST',
          body: {
            dataBase64,
            mimeType: file.type || 'audio/mpeg',
            title: uploadTitle.trim() || fallbackTitle,
            trackType: uploadTrackType,
            mood: uploadMood,
            bpm: uploadBpm,
          },
        }
      );
      setUploadTitle('');
      onMessage?.(
        `Fichier MP3 « ${res.track.title} » importé et normalisé (${
          res.storedInR2 ? 'uploadé sur Backblaze B2' : 'stocké en base locale'
        }) !`
      );
      await loadAdminStudio();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur import fichier audio.');
    } finally {
      setUploadingAudio(false);
    }
  };

  const handleDeleteTrack = async (id: string) => {
    try {
      await apiRequest(`/api/v1/ai-studio/admin/audio-tracks/${id}`, { method: 'DELETE' });
      onMessage?.('Piste officielle supprimée (R2 + BDD).');
      await loadAdminStudio();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur suppression piste.');
    }
  };

  const processBatchBackdropFiles = async (rawFiles: File[]) => {
    const files = rawFiles.slice(0, 20);
    if (files.length === 0) return;
    setUploadingBackdrop(true);
    setFactoryError(null);
    setFactoryMessage(null);
    onError?.(null);
    setTimeout(() => {
      previewZoneRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);

    const newItems: PendingAdminBackdropPreview[] = [];
    const failedFiles: string[] = [];

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setBatchProgress({ current: i + 1, total: files.length, fileName: file.name });
        try {
          const decomposed = await decomposeAssetInBrowser(file);
          if (decomposed.mode === 'ready_preview' && decomposed.sceneMeta) {
            const aspect = bdDestination === 'template' ? bdTplRatio : decomposed.sceneMeta.aspectRatio;
            newItems.push({
              queueId: `q_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}`,
              dataBase64: decomposed.cleanPlateDataUrl,
              cleanPlateBackupDataUrl: decomposed.cleanPlateDataUrl,
              originalPreviewDataUrl: decomposed.originalPreviewDataUrl,
              sourceFormat: decomposed.sourceFormat,
              cleanPlateEnabled: decomposed.sceneMeta.cleanPlateGenerated,
              sceneMeta: decomposed.sceneMeta,
              promptUsed: '',
              fileName: file.name,
              suggestedLabel: decomposed.suggestedLabel,
              aspectRatio: aspect,
              sourceEngine: 'admin_upload',
              generatedDestination: bdDestination,
            });
          } else {
            const res = await apiRequest<{
              cleanPlateDataUrl: string;
              originalPreviewDataUrl?: string;
              palette?: PendingAdminBackdropPreview['palette'];
              sceneMeta: StudioDecomposedSceneMeta;
            }>('/api/v1/ai-studio/admin/backdrops/decompose', {
              method: 'POST',
              body: {
                fileDataBase64: decomposed.payloadForServer || decomposed.cleanPlateDataUrl,
                sourceFormat: decomposed.sourceFormat,
                originalBytes: decomposed.originalBytes,
                cleanTextFromPlate: true,
                accentColor: bdAccentColor,
              },
            });
            const aspect = bdDestination === 'template' ? bdTplRatio : res.sceneMeta.aspectRatio;
            newItems.push({
              queueId: `q_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}`,
              dataBase64: res.cleanPlateDataUrl,
              cleanPlateBackupDataUrl: res.cleanPlateDataUrl,
              originalPreviewDataUrl: res.originalPreviewDataUrl || decomposed.originalPreviewDataUrl,
              rawPayloadForRecompute: decomposed.payloadForServer || decomposed.cleanPlateDataUrl,
              sourceFormat: decomposed.sourceFormat,
              cleanPlateEnabled: true,
              sceneMeta: res.sceneMeta,
              palette: res.palette,
              promptUsed: '',
              fileName: file.name,
              suggestedLabel: decomposed.suggestedLabel,
              aspectRatio: aspect,
              sourceEngine: 'admin_upload',
              generatedDestination: bdDestination,
            });
          }
        } catch (err) {
          const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
          failedFiles.push(`${file.name}${detail}`);
        }
      }

      if (newItems.length > 0) {
        const startIndex = pendingQueue.length;
        setPendingQueue((prev) => [...prev, ...newItems]);
        setActiveQueueIndex(startIndex);
        if (newItems.length === 1 && !bdLabel.trim() && newItems[0].suggestedLabel) {
          setBdLabel(newItems[0].suggestedLabel);
        }
        const totalZones = newItems.reduce((acc, it) => acc + (it.sceneMeta?.layers?.length || 0), 0);
        const msgText =
          newItems.length === 1
            ? `Décomposition interne terminée (${newItems[0].sourceFormat?.toUpperCase() || 'IMG'} → ${
                newItems[0].sceneMeta?.layers.length || 0
              } zones éditables). Inspectez l’aperçu puis validez pour enregistrer.`
            : `${newItems.length} fichiers décomposés avec succès (${totalZones} zones cliquables détectées). Inspectez chaque aperçu ci-dessous puis validez ou supprimez les visuels indésirables.`;
        setFactoryMessage(msgText);
        onMessage?.(msgText);
      }

      if (failedFiles.length > 0) {
        const errText = `Impossible de décomposer : ${failedFiles.join(', ')}.`;
        setFactoryError(errText);
        onError?.(errText);
      }
    } finally {
      setUploadingBackdrop(false);
      setBatchProgress(null);
      if (backdropFileInputRef.current) backdropFileInputRef.current.value = '';
    }
  };

  const handleUploadCustomBackdrop = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    await processBatchBackdropFiles(files);
  };

  const handleToggleCleanPlateRecompute = async (cleanTextFromPlate: boolean) => {
    if (!pendingPreview || !pendingPreview.sceneMeta) return;
    setRecomputingCleanPlate(true);
    setFactoryError(null);
    try {
      if (pendingPreview.rawPayloadForRecompute) {
        const res = await apiRequest<{
          cleanPlateDataUrl: string;
          originalPreviewDataUrl?: string;
          palette?: PendingAdminBackdropPreview['palette'];
          sceneMeta: StudioDecomposedSceneMeta;
        }>('/api/v1/ai-studio/admin/backdrops/decompose', {
          method: 'POST',
          body: {
            fileDataBase64: pendingPreview.rawPayloadForRecompute,
            sourceFormat: pendingPreview.sourceFormat || pendingPreview.sceneMeta.sourceFormat,
            originalBytes: pendingPreview.sceneMeta.originalBytes,
            cleanTextFromPlate,
            accentColor: bdAccentColor,
          },
        });
        setPendingPreview((prev) =>
          prev
            ? {
                ...prev,
                dataBase64: res.cleanPlateDataUrl,
                cleanPlateEnabled: cleanTextFromPlate,
                palette: res.palette || prev.palette,
                sceneMeta: {
                  ...res.sceneMeta,
                  layers: prev.sceneMeta?.layers?.length ? prev.sceneMeta.layers : res.sceneMeta.layers,
                },
              }
            : null
        );
      } else if (pendingPreview.cleanPlateBackupDataUrl && pendingPreview.originalPreviewDataUrl) {
        setPendingPreview((prev) =>
          prev
            ? {
                ...prev,
                dataBase64: cleanTextFromPlate ? prev.cleanPlateBackupDataUrl! : prev.originalPreviewDataUrl!,
                cleanPlateEnabled: cleanTextFromPlate,
                sceneMeta: prev.sceneMeta
                  ? { ...prev.sceneMeta, cleanPlateGenerated: cleanTextFromPlate }
                  : null,
              }
            : null
        );
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Impossible de recalculer le nettoyage du fond.';
      setFactoryError(errMsg);
      onError?.(errMsg);
    } finally {
      setRecomputingCleanPlate(false);
    }
  };

  const handleDecomposeFluxPreviewLocally = async () => {
    if (!pendingPreview) return;
    setRecomputingCleanPlate(true);
    setFactoryError(null);
    try {
      const res = await apiRequest<{
        cleanPlateDataUrl: string;
        originalPreviewDataUrl?: string;
        palette?: PendingAdminBackdropPreview['palette'];
        sceneMeta: StudioDecomposedSceneMeta;
      }>('/api/v1/ai-studio/admin/backdrops/decompose', {
        method: 'POST',
        body: {
          fileDataBase64: pendingPreview.dataBase64,
          sourceFormat: 'flux_ai',
          cleanTextFromPlate: true,
          accentColor: bdAccentColor,
        },
      });
      setPendingPreview((prev) =>
        prev
          ? {
              ...prev,
              dataBase64: res.cleanPlateDataUrl,
              cleanPlateBackupDataUrl: res.cleanPlateDataUrl,
              originalPreviewDataUrl: res.originalPreviewDataUrl || prev.dataBase64,
              rawPayloadForRecompute: prev.dataBase64,
              sourceFormat: 'flux_ai',
              cleanPlateEnabled: true,
              palette: res.palette || prev.palette,
              sceneMeta: res.sceneMeta,
            }
          : null
      );
      setFactoryMessage(
        `${res.sceneMeta.layers.length} zones cliquables générées sur cet aperçu pour l'édition annonceur.`
      );
    } catch (err) {
      setFactoryError(err instanceof Error ? err.message : 'Erreur détection des zones.');
    } finally {
      setRecomputingCleanPlate(false);
    }
  };

  const handleGenerateCustomBackdrop = async (promptOverride?: string) => {
    const cleanPrompt = (promptOverride ?? bdPrompt).trim();
    if (!cleanPrompt) {
      const msg = 'Saisissez une description de scène dans le champ prompt avant de générer l’aperçu.';
      setFactoryError(msg);
      onError?.(msg);
      return;
    }
    setGeneratingBackdrop(true);
    setFactoryError(null);
    setFactoryMessage(null);
    onError?.(null);
    onMessage?.(null);
    setTimeout(() => {
      previewZoneRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
    try {
      const targetRatio = bdDestination === 'template' ? bdTplRatio : bdGenRatio;
      const res = await apiRequest<{
        previewDataBase64: string;
        palette?: PendingAdminBackdropPreview['palette'];
        promptUsed: string;
        aspectRatio?: '9:16' | '1:1' | '16:9';
      }>('/api/v1/ai-studio/admin/backdrops/preview', {
        method: 'POST',
        body: {
          destination: bdDestination,
          category:
            bdDestination === 'backdrop'
              ? bdCategory
              : bdDestination === 'mannequin'
              ? 'mannequin'
              : bdDestination === 'catalog'
              ? 'catalog'
              : 'studio',
          aspectRatio: targetRatio,
          prompt: cleanPrompt,
          accentColor: bdAccentColor,
        },
      });
      setPendingQueue([
        {
          queueId: `q_flux_${Date.now()}`,
          dataBase64: res.previewDataBase64,
          promptUsed: res.promptUsed || cleanPrompt,
          aspectRatio: res.aspectRatio || targetRatio,
          sourceEngine: 'flux_ai',
          generatedDestination: bdDestination,
          palette: res.palette,
        },
      ]);
      setActiveQueueIndex(0);
      const msgText =
        'Aperçu généré ! Vérifiez le rendu ci-dessous puis cliquez sur « Valider & Enregistrer dans le stockage » pour le sauvegarder.';
      setFactoryMessage(msgText);
      onMessage?.(msgText);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Erreur génération aperçu décor FLUX.';
      setFactoryError(errMsg);
      onError?.(errMsg);
    } finally {
      setGeneratingBackdrop(false);
    }
  };

  const saveOneQueuedPreview = async (item: PendingAdminBackdropPreview, customSingleLabel?: string) => {
    const fallbackLabel =
      item.suggestedLabel ||
      item.fileName?.replace(/\.[^.]+$/, '') ||
      (bdDestination === 'template'
        ? 'Template Studio'
        : bdDestination === 'mannequin'
        ? 'Mannequin Studio'
        : bdDestination === 'catalog'
        ? 'Catalogue Studio'
        : 'Décor Studio');
    const resolvedLabel = customSingleLabel?.trim() || fallbackLabel;
    return apiRequest<{
      backdrop: AdminCustomBackdrop;
      template?: AdminCustomTemplate | null;
      storedInR2: boolean;
    }>('/api/v1/ai-studio/admin/backdrops/upload', {
      method: 'POST',
      body: {
        dataBase64: item.dataBase64,
        sourceEngine: item.sourceEngine,
        promptUsed: item.promptUsed || undefined,
        promptSkeleton: item.promptUsed || undefined,
        label: resolvedLabel,
        destination: bdDestination,
        category:
          bdDestination === 'backdrop'
            ? bdCategory
            : bdDestination === 'mannequin'
            ? 'mannequin'
            : bdDestination === 'catalog'
            ? 'catalog'
            : 'studio',
        catalogLayout: bdDestination === 'catalog' ? bdCatalogLayout : undefined,
        templateCategory: bdDestination === 'template' ? bdTplCategory : undefined,
        eventType: bdDestination === 'template' ? bdTplEvent : undefined,
        aspectRatio: bdDestination === 'template' ? bdTplRatio : undefined,
        badgeText: bdDestination === 'template' ? bdTplBadge : undefined,
        ctaLabel: bdDestination === 'template' ? bdTplCta : undefined,
        motionConfig: bdDestination === 'template' ? bdMotionConfig : undefined,
        primaryColor: item.palette?.primaryColor || item.sceneMeta?.extractedBgColors?.[0] || undefined,
        secondaryColor: item.palette?.secondaryColor || item.sceneMeta?.extractedBgColors?.[1] || undefined,
        cardColor: item.palette?.cardColor || undefined,
        textColor: item.palette?.textColor || undefined,
        ctaBgColor: item.palette?.ctaBgColor || undefined,
        ctaTextColor: item.palette?.ctaTextColor || undefined,
        accentColor: bdAccentColor || item.palette?.accentColor,
        anchorX: bdAnchorX,
        anchorY: bdAnchorY,
        defaultScale: bdDefaultScale,
        sceneMeta: item.sceneMeta || undefined,
      },
    });
  };

  const handleValidatePendingPreview = async () => {
    if (!pendingPreview) return;
    setValidatingPreview(true);
    setFactoryError(null);
    setFactoryMessage(null);
    onError?.(null);
    try {
      const target = pendingPreview;
      const res = await saveOneQueuedPreview(target, pendingQueue.length === 1 ? bdLabel : undefined);
      setPendingQueue((prev) => prev.filter((it) => it.queueId !== target.queueId));
      setActiveQueueIndex((idx) => Math.max(0, Math.min(idx, pendingQueue.length - 2)));
      if (pendingQueue.length <= 1) {
        setBdPrompt('');
        setBdLabel('');
      }
      const okMsg = res.template
        ? `Template complet « ${res.template.title} » validé et enregistré (${res.storedInR2 ? 'Cloudflare R2 + BDD' : 'BDD'}) !`
        : `Visuel « ${res.backdrop.label} » validé et enregistré (${res.storedInR2 ? 'Cloudflare R2 + BDD' : 'BDD'}).`;
      setFactoryMessage(okMsg);
      onMessage?.(okMsg);
      await loadAdminStudio();
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Erreur validation et enregistrement dans le stockage.';
      setFactoryError(errMsg);
      onError?.(errMsg);
    } finally {
      setValidatingPreview(false);
    }
  };

  const handleValidateAllPendingQueue = async () => {
    if (pendingQueue.length === 0) return;
    setValidatingPreview(true);
    setFactoryError(null);
    setFactoryMessage(null);
    onError?.(null);
    let savedCount = 0;
    const savedIds = new Set<string>();
    const failedNames: string[] = [];
    try {
      for (let i = 0; i < pendingQueue.length; i++) {
        const item = pendingQueue[i];
        setBatchProgress({
          current: i + 1,
          total: pendingQueue.length,
          fileName: item.suggestedLabel || item.fileName || `Visuel ${i + 1}`,
        });
        try {
          await saveOneQueuedPreview(item, pendingQueue.length === 1 ? bdLabel : undefined);
          savedCount++;
          savedIds.add(item.queueId);
        } catch (err) {
          const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
          failedNames.push(`${item.fileName || item.suggestedLabel || `Visuel ${i + 1}`}${detail}`);
        }
      }
      setPendingQueue((prev) => prev.filter((it) => !savedIds.has(it.queueId)));
      setActiveQueueIndex(0);
      if (failedNames.length === 0) {
        setBdPrompt('');
        setBdLabel('');
      } else {
        setFactoryError(`Échec sur : ${failedNames.join(', ')}`);
      }
      if (savedCount > 0) {
        const okMsg = `${savedCount} visuel(s) décomposé(s) et enregistré(s) dans le stockage !`;
        setFactoryMessage(okMsg);
        onMessage?.(okMsg);
        await loadAdminStudio();
      }
    } finally {
      setValidatingPreview(false);
      setBatchProgress(null);
    }
  };

  const handleDeleteCustomBackdrop = async (id: string) => {
    try {
      await apiRequest(`/api/v1/ai-studio/admin/backdrops/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setSelectedBackdropIds((prev) => prev.filter((item) => item !== id));
      onMessage?.('Décor personnalisé supprimé (R2 + BDD).');
      await loadAdminStudio();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur suppression décor.');
    }
  };

  const handleBatchDeleteBackdrops = async () => {
    if (selectedBackdropIds.length === 0 || bulkDeletingBackdrops) return;
    setBulkDeletingBackdrops(true);
    onError?.(null);
    try {
      const res = await apiRequest<{ deletedCount: number; deletedIds: string[] }>(
        '/api/v1/ai-studio/admin/backdrops/batch-delete',
        { method: 'POST', body: { ids: selectedBackdropIds } }
      );
      setSelectedBackdropIds([]);
      setConfirmBulkDeleteBackdrops(false);
      onMessage?.(`${res.deletedCount} visuel(s) supprimé(s) définitivement (R2 + BDD).`);
      await loadAdminStudio();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur suppression multiple des décors.');
    } finally {
      setBulkDeletingBackdrops(false);
    }
  };

  const handleDeleteAdminTemplate = async (id: string) => {
    try {
      await apiRequest(`/api/v1/ai-studio/admin/templates/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setSelectedTemplateIds((prev) => prev.filter((item) => item !== id));
      onMessage?.('Template personnalisé supprimé.');
      await loadAdminStudio();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur suppression template.');
    }
  };

  const handleBatchDeleteTemplates = async () => {
    if (selectedTemplateIds.length === 0 || bulkDeletingTemplates) return;
    setBulkDeletingTemplates(true);
    onError?.(null);
    try {
      const res = await apiRequest<{ deletedCount: number; deletedIds: string[] }>(
        '/api/v1/ai-studio/admin/templates/batch-delete',
        { method: 'POST', body: { ids: selectedTemplateIds } }
      );
      setSelectedTemplateIds([]);
      setConfirmBulkDeleteTemplates(false);
      onMessage?.(`${res.deletedCount} template(s) supprimé(s) définitivement.`);
      await loadAdminStudio();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur suppression multiple des templates.');
    } finally {
      setBulkDeletingTemplates(false);
    }
  };

  const handleBatchDeleteTracks = async () => {
    if (selectedTrackIds.length === 0 || bulkDeletingTracks) return;
    setBulkDeletingTracks(true);
    onError?.(null);
    try {
      const res = await apiRequest<{ deletedCount: number; deletedIds: string[] }>(
        '/api/v1/ai-studio/admin/audio-tracks/batch-delete',
        { method: 'POST', body: { ids: selectedTrackIds } }
      );
      setSelectedTrackIds([]);
      setConfirmBulkDeleteTracks(false);
      onMessage?.(`${res.deletedCount} piste(s) audio supprimée(s).`);
      await loadAdminStudio();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur suppression multiple des pistes.');
    } finally {
      setBulkDeletingTracks(false);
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

  const togglePlay = async (tr: AdminAudioTrack) => {
    if (playingId === tr.id && audioEl) {
      audioEl.pause();
      setPlayingId(null);
      return;
    }
    audioEl?.pause();
    if (audioObjectUrlRef.current) {
      URL.revokeObjectURL(audioObjectUrlRef.current);
      audioObjectUrlRef.current = null;
    }
    try {
      let playUrl = tr.audio_url;
      if (playUrl.startsWith('/api/')) {
        const token = getAuthToken();
        const headers: Record<string, string> = {};
        if (token) headers['Authorization'] = `Bearer ${token}`;
        const res = await fetch(playUrl, { credentials: 'include', cache: 'no-store', headers });
        if (!res.ok) throw new Error('Lecture audio indisponible');
        const blob = await res.blob();
        playUrl = URL.createObjectURL(blob);
        audioObjectUrlRef.current = playUrl;
      }
      const el = new Audio(playUrl);
      el.onended = () => setPlayingId(null);
      await el.play();
      setAudioEl(el);
      setPlayingId(tr.id);
    } catch (err) {
      setPlayingId(null);
      onError?.(err instanceof Error ? err.message : 'Lecture audio impossible.');
    }
  };

  if (loading || !config) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-6 text-xs text-slate-500">
        Chargement du panneau Studio Créa...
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
            { label: `Purgés (>${config.retentionDays ?? 30}j)`, value: analytics.totalPurged ?? 0 },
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
                Pilotage économique multi-fournisseurs : images, shoots studio &amp; mannequins sur FLUX, vidéo IA pure sur Wan 2.1, texte &amp; voix TTS sur Gemini Flash Lite, vidéo 2.5D &amp; audio sur moteur local 0 FCFA. Les clés secrètes restent exclusivement configurées côté serveur.
              </p>
            </div>
            {templatesSummary && (
              <div className="text-xs font-mono bg-emerald-50 text-emerald-900 border border-emerald-200 px-3 py-1.5 rounded-xl font-bold">
                {templatesSummary.officialTotal} officiels ({templatesSummary.sectorCount ?? 26} secteurs) + {templatesSummary.communityTotal} remix IA
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {[
              {
                label: 'Backblaze B2 + Purge 30j',
                hint: providerHealth.activeStorageProvider === 'cloudflare_r2'
                  ? 'Actif : Cloudflare R2 (secours B2)'
                  : 'Stockage principal & Egress Supabase nul',
                active: Boolean(providerHealth.backblazeConfigured || providerHealth.cloudflareConfigured),
                inactiveLabel: 'LOCAL UNIQUEMENT',
              },
              {
                label: 'FLUX · Images & Mannequinat',
                hint: 'FAL_KEY / FLUX_API_KEY',
                active: providerHealth.fluxConfigured,
                inactiveLabel: 'SECOURS LOCAL',
              },
              {
                label: 'Wan 2.1 · Vidéo IA Pure',
                hint: 'FAL_KEY',
                active: Boolean(providerHealth.wanConfigured ?? providerHealth.fluxConfigured),
                inactiveLabel: 'INDISPONIBLE',
              },
              {
                label: 'Gemini Flash Lite · Texte, Voix & Lyria',
                hint: 'GEMINI_API_KEY',
                active: providerHealth.geminiConfigured,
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
            Recettes Studio Créa (Grand Livre Double-Entrée)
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
            { key: 'enabled', label: 'Activer Studio Créa pour les annonceurs' },
            { key: 'requireVerifiedAccountForFreeTrial', label: 'Exiger e-mail/téléphone vérifié pour l’essai gratuit' },
            { key: 'freeCatalogAndAudioEnabled', label: 'Catalogue local & Musiques/Instrus libres de droits à 0 cr. (hors Catalogue IA FLUX)' },
            { key: 'freeVideoComposeForSubscribers', label: 'Vidéo 2.5D HD incluse pour abonnés' },
            { key: 'allowGeminiCopyEnrichment', label: 'Coach Réécriture Prompt par Gemini 3.5 Flash Lite' },
            { key: 'allowAiVideoBlueprint', label: 'Activer « Réalisateur IA FLUX / fal.ai (Blueprint JSON) » en plus du mode gratuit' },
            { key: 'allowHdVideoExport', label: 'Activer l’export Storyboard Full HD 1080p' },
            { key: 'pureAiVideoEnabled', label: 'Activer option payante « Vidéo IA Pure (Wan 2.1) »' },
            { key: 'autoPublishMutatedTemplates', label: 'Auto-créer templates mutés anonymisés (sources d’idées)' },
          ].map((toggle) => (
            <label
              key={toggle.key}
              className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50"
            >
              <input
                type="checkbox"
                checked={Boolean(config[toggle.key as keyof AdminStudioConfig])}
                onChange={(e) => {
                  const checked = e.target.checked;
                  const next: AdminStudioConfig = {
                    ...config,
                    [toggle.key]: checked,
                  } as AdminStudioConfig;
                  if (toggle.key === 'freeCatalogAndAudioEnabled' && config.usagePricing) {
                    const nextPricing = { ...config.usagePricing };
                    if (nextPricing.catalog) {
                      nextPricing.catalog = {
                        ...nextPricing.catalog,
                        isFree: checked,
                        creditsCost: checked ? 0 : Math.max(1, nextPricing.catalog.creditsCost || 1),
                      };
                    }
                    if (nextPricing.audio) {
                      nextPricing.audio = {
                        ...nextPricing.audio,
                        isFree: checked,
                        creditsCost: checked ? 0 : Math.max(1, nextPricing.audio.creditsCost || 1),
                      };
                    }
                    next.usagePricing = nextPricing;
                  }
                  if (toggle.key === 'pureAiVideoEnabled' && config.usagePricing?.video_pure_ai) {
                    next.usagePricing = {
                      ...config.usagePricing,
                      video_pure_ai: {
                        ...config.usagePricing.video_pure_ai,
                        enabled: checked,
                      },
                    };
                  }
                  setConfig(next);
                }}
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
              value={
                config.providerRoutingMode === 'hybrid_flux_gemini'
                  ? 'hybrid_flux_local'
                  : config.providerRoutingMode === 'gemini_first'
                  ? 'flux_first'
                  : config.providerRoutingMode || 'hybrid_flux_local'
              }
              onChange={(e) =>
                setConfig({
                  ...config,
                  providerRoutingMode: e.target.value as AdminStudioConfig['providerRoutingMode'],
                })
              }
              className="w-full h-10 rounded-xl border border-slate-300 px-3 font-semibold bg-white"
            >
              <option value="hybrid_flux_local">
                Hybride Optimal (FLUX scènes, produits &amp; mannequins · Secours studio local)
              </option>
              <option value="flux_first">FLUX en priorité maximale (Coût ultra-réduit · Qualité HD)</option>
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
              min={0}
              max={100}
              value={config.pureAiVideoCredits ?? 2}
              onChange={(e) => {
                const nextCredits = Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0)));
                setConfig({
                  ...config,
                  pureAiVideoCredits: nextCredits,
                  ...(config.usagePricing?.video_pure_ai
                    ? {
                        usagePricing: {
                          ...config.usagePricing,
                          video_pure_ai: {
                            ...config.usagePricing.video_pure_ai,
                            creditsCost: nextCredits,
                            isFree: nextCredits === 0,
                          },
                        },
                      }
                    : {}),
                });
              }}
              className="w-full h-10 rounded-xl border border-slate-300 px-3 font-mono font-bold"
            />
            {(() => {
              const base = Number(config.pureAiVideoCredits ?? 2);
              const calc = (dur: number, res: '360p' | '480p' | '720p' | '1080p') => {
                if (base <= 0 || config.usagePricing?.video_pure_ai?.isFree) return 0;
                const dScale = dur <= 3 ? 0.7 : dur <= 5 ? 1.0 : dur <= 8 ? 1.4 : dur <= 10 ? 1.8 : 2.2;
                const rScale = res === '360p' ? 0.6 : res === '480p' ? 0.8 : res === '1080p' ? 1.6 : 1.0;
                return Math.max(1, Math.round(Math.max(1, Math.round(base)) * dScale * rScale));
              };
              return (
                <p className="mt-1 text-[10px] text-slate-500 font-mono leading-tight">
                  Base 5s 720p = {calc(5, '720p')} cr. · 5s 480p ≈ {calc(5, '480p')} cr. · 3s 360p ≈ {calc(3, '360p')} cr. · 15s 1080p ≈ {calc(15, '1080p')} cr.
                </p>
              );
            })()}
          </div>
        </div>

        {(() => {
          const FLUX_BP_PRESETS: Array<{ id: string; label: string; defaultCredits: number }> = [
            { id: 'openai/gpt-4o-mini', label: 'GPT-4o Mini (Rapide & économe)', defaultCredits: 1 },
            { id: 'meta-llama/llama-3.3-70b-instruct', label: 'Llama 3.3 70B (Open-source)', defaultCredits: 1 },
            { id: 'deepseek/deepseek-chat', label: 'DeepSeek Chat (Rentable)', defaultCredits: 1 },
            { id: 'anthropic/claude-3.5-sonnet', label: 'Claude 3.5 Sonnet (Créatif)', defaultCredits: 2 },
            { id: 'openai/gpt-4o', label: 'GPT-4o (Direction pro max)', defaultCredits: 2 },
          ];
          const activeModel = (config.aiVideoBlueprintModel || 'openai/gpt-4o-mini').trim();
          const isPresetSelected = FLUX_BP_PRESETS.some((p) => p.id === activeModel);
          const modelPrices = config.aiVideoBlueprintModelPrices || {};
          const fallbackCredits = Math.max(0, Math.min(50, Math.round(Number(config.aiVideoBlueprintCredits ?? 1))));
          const activeModelCost = Object.prototype.hasOwnProperty.call(modelPrices, activeModel)
            ? Math.max(0, Math.min(50, Math.round(Number(modelPrices[activeModel] ?? fallbackCredits))))
            : fallbackCredits;

          const updateModelPrice = (modelId: string, val: number) => {
            const nextPrice = Math.max(0, Math.min(50, Math.round(Number(val) || 0)));
            const nextPrices = { ...modelPrices, [modelId]: nextPrice };
            setConfig({
              ...config,
              aiVideoBlueprintModelPrices: nextPrices,
              ...(modelId === activeModel ? { aiVideoBlueprintCredits: nextPrice } : {}),
            });
          };

          return (
            <div className="space-y-3 pt-3 border-t border-slate-100 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-extrabold text-slate-800 flex items-center gap-2">
                  Réalisateur IA (Blueprint JSON) — Moteur FLUX / fal.ai
                  <span className="rounded-md bg-indigo-100 text-indigo-800 px-2 py-0.5 text-[10px] font-bold">
                    Prix actif : {activeModelCost > 0 ? `${activeModelCost} cr.` : 'Gratuit'}
                  </span>
                </div>
                <span className="text-[10px] text-slate-500">
                  Utilise la clé serveur FAL_KEY / FLUX_API_KEY (fal-ai/any-llm)
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Modèle prédéfini (fal.ai)</label>
                  <select
                    value={isPresetSelected ? activeModel : '__custom__'}
                    onChange={(e) => {
                      if (e.target.value === '__custom__') return;
                      const nextModel = e.target.value;
                      const preset = FLUX_BP_PRESETS.find((p) => p.id === nextModel);
                      const nextPrice = Object.prototype.hasOwnProperty.call(modelPrices, nextModel)
                        ? modelPrices[nextModel]
                        : (preset?.defaultCredits ?? fallbackCredits);
                      setConfig({
                        ...config,
                        aiVideoBlueprintModel: nextModel,
                        aiVideoBlueprintCredits: nextPrice,
                      });
                    }}
                    className="w-full h-10 rounded-xl border border-slate-300 px-3 font-semibold bg-white"
                  >
                    {FLUX_BP_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                    <option value="__custom__">Modèle personnalisé…</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">ID modèle actif (libre)</label>
                  <input
                    type="text"
                    value={activeModel}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        aiVideoBlueprintModel: e.target.value.trim(),
                      })
                    }
                    placeholder="openai/gpt-4o-mini"
                    className="w-full h-10 rounded-xl border border-slate-300 px-3 font-mono text-[11px] font-bold"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Mode par défaut</label>
                  <select
                    value={config.aiVideoBlueprintDefaultMode || 'local'}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        aiVideoBlueprintDefaultMode: e.target.value === 'ai' ? 'ai' : 'local',
                      })
                    }
                    className="w-full h-10 rounded-xl border border-slate-300 px-3 font-semibold bg-white"
                  >
                    <option value="local">Gratuit (Local · 0 cr.)</option>
                    <option value="ai">Via IA (FLUX / fal.ai)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tarif secours / perso (cr.)</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={fallbackCredits}
                    onChange={(e) => {
                      const v = Math.max(0, Math.min(50, Math.round(Number(e.target.value) || 0)));
                      setConfig({
                        ...config,
                        aiVideoBlueprintCredits: v,
                        ...(!isPresetSelected && activeModel
                          ? { aiVideoBlueprintModelPrices: { ...modelPrices, [activeModel]: v } }
                          : {}),
                      });
                    }}
                    className="w-full h-10 rounded-xl border border-slate-300 px-3 font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Supplément « Full HD 1080p » (cr.)</label>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={config.hdVideoExportExtraCredits ?? 1}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        hdVideoExportExtraCredits: Math.max(0, Math.min(20, Math.round(Number(e.target.value) || 0))),
                      })
                    }
                    className="w-full h-10 rounded-xl border border-slate-300 px-3 font-mono font-bold"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <div className="text-[11px] font-bold text-slate-700 mb-2">
                  Prix en crédits par modèle FLUX / fal.ai (0 = gratuit)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                  {FLUX_BP_PRESETS.map((p) => {
                    const priceVal = Object.prototype.hasOwnProperty.call(modelPrices, p.id)
                      ? modelPrices[p.id]
                      : p.defaultCredits;
                    const isActive = activeModel === p.id;
                    return (
                      <div
                        key={p.id}
                        className={`rounded-lg border p-2 bg-white ${
                          isActive ? 'border-indigo-500 ring-1 ring-indigo-500/30' : 'border-slate-200'
                        }`}
                      >
                        <div className="text-[10px] font-bold text-slate-800 truncate" title={p.id}>
                          {p.id.split('/').pop()}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5">
                          <input
                            type="number"
                            min={0}
                            max={50}
                            value={priceVal}
                            onChange={(e) => updateModelPrice(p.id, Number(e.target.value))}
                            className="w-full h-8 rounded-lg border border-slate-300 px-2 font-mono text-xs font-bold"
                          />
                          <span className="text-[10px] font-semibold text-slate-500 shrink-0">cr.</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })()}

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

      {/* Granular Per-Usage & Grouped Pricing, Free vs Paid, Credit Costs & Monthly Limits Configurator */}
      {config.usagePricing && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Tarification, Coûts &amp; Limites (Individuels + Groupés) — Systèmes Internes &amp; IA
              </h3>
              <p className="text-xs text-slate-500">
                Attribuez indépendamment un coût (<strong>Gratuit 0 cr.</strong> ou <strong>Payant en crédits</strong>), une activation et une{' '}
                <strong>limite mensuelle par fonctionnalité</strong> (<code>0 = illimité</code>), ET/OU appliquez des{' '}
                <strong>plafonds &amp; tarifs groupés</strong> par famille (y compris sur notre système interne).
              </p>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveConfig}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Enregistrement...' : 'Appliquer ces tarifs & limites'}
            </button>
          </div>

          {(() => {
            const baseUnitPack = config.packs[0];
            const xofPerCredit = baseUnitPack
              ? Math.round(baseUnitPack.basePriceXofMinor / Math.max(1, baseUnitPack.credits))
              : 150;
            const usageList = Object.values(config.usagePricing);

            const groupLabels: Record<AdminFeatureGroupId, string> = {
              internal_retouch: 'Système Interne',
              visual_ai: 'Visuels IA',
              catalog_audio: 'Catalogues & Audio',
              video_motion: 'Vidéo 2.5D & IA',
            };

            const updateUsageRule = (mode: AdminUsageMode, patch: Partial<AdminStudioUsageRule>) => {
              const prev = config.usagePricing![mode];
              const merged: AdminStudioUsageRule = { ...prev, ...patch };
              if (patch.isFree === true) merged.creditsCost = 0;
              if (patch.isFree === false && merged.creditsCost <= 0) merged.creditsCost = 1;
              if (patch.creditsCost !== undefined) {
                merged.creditsCost = Math.max(0, Math.min(100, Math.round(Number(patch.creditsCost))));
                merged.isFree = merged.creditsCost === 0;
              }
              if (patch.monthlyLimit !== undefined) {
                merged.monthlyLimit = Math.max(0, Math.min(10000, Math.round(Number(patch.monthlyLimit))));
              }
              const nextUsage = {
                ...config.usagePricing!,
                [mode]: merged,
              };
              const nextCatalogFree =
                Boolean(nextUsage.catalog?.isFree) && Boolean(nextUsage.audio?.isFree);
              setConfig({
                ...config,
                usagePricing: nextUsage,
                freeCatalogAndAudioEnabled: nextCatalogFree,
                ...(mode === 'video_pure_ai'
                  ? {
                      pureAiVideoEnabled: merged.enabled,
                      pureAiVideoCredits: merged.creditsCost,
                    }
                  : {}),
              });
            };

            const updateGroupRule = (groupId: AdminFeatureGroupId, patch: Partial<AdminStudioUsageGroup>) => {
              if (!config.usageGroups) return;
              const prev = config.usageGroups[groupId];
              const merged: AdminStudioUsageGroup = {
                ...prev,
                ...patch,
                monthlyLimit:
                  patch.monthlyLimit !== undefined
                    ? Math.max(0, Math.min(50000, Math.round(Number(patch.monthlyLimit))))
                    : prev.monthlyLimit,
              };
              setConfig({
                ...config,
                usageGroups: {
                  ...config.usageGroups,
                  [groupId]: merged,
                },
              });
            };

            const applyGroupBatchAction = (
              groupId: AdminFeatureGroupId,
              action: { isFree?: boolean; creditsCost?: number; monthlyLimit?: number; enabled?: boolean }
            ) => {
              const nextUsage = { ...config.usagePricing! };
              for (const rule of Object.values(nextUsage)) {
                const ruleGroup = rule.featureGroup || 'visual_ai';
                if (ruleGroup !== groupId) continue;
                const updated: AdminStudioUsageRule = { ...rule };
                if (action.enabled !== undefined) updated.enabled = action.enabled;
                if (action.isFree !== undefined) {
                  updated.isFree = action.isFree;
                  updated.creditsCost = action.isFree ? 0 : Math.max(1, action.creditsCost ?? updated.creditsCost ?? 1);
                } else if (action.creditsCost !== undefined) {
                  updated.creditsCost = Math.max(0, Math.min(100, action.creditsCost));
                  updated.isFree = updated.creditsCost === 0;
                }
                if (action.monthlyLimit !== undefined) {
                  updated.monthlyLimit = Math.max(0, Math.min(10000, action.monthlyLimit));
                }
                nextUsage[rule.mode] = updated;
              }
              setConfig({
                ...config,
                usagePricing: nextUsage,
                freeCatalogAndAudioEnabled:
                  Boolean(nextUsage.catalog?.isFree) && Boolean(nextUsage.audio?.isFree),
                pureAiVideoEnabled: nextUsage.video_pure_ai.enabled,
                pureAiVideoCredits: nextUsage.video_pure_ai.isFree ? 0 : nextUsage.video_pure_ai.creditsCost,
              });
            };

            return (
              <div className="space-y-4">
                {/* Grouped Limits & Batch Cost Presets */}
                {config.usageGroups && (
                  <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-2.5">
                    <div className="text-xs font-extrabold text-indigo-950">
                      Contrôles Groupés par Famille (Quota Partagé + Actions Rapides Coût / Limite sur tout le groupe)
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {Object.values(config.usageGroups).map((group) => (
                        <div
                          key={group.id}
                          className="rounded-xl bg-white border border-indigo-200/80 p-3 space-y-2 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="font-extrabold text-slate-900">{group.label}</div>
                              <div className="text-[11px] text-slate-500">{group.description}</div>
                            </div>
                            <label className="flex items-center gap-1.5 font-semibold text-slate-700 shrink-0 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={group.enabled}
                                onChange={(e) => updateGroupRule(group.id, { enabled: e.target.checked })}
                                className="rounded border-slate-300 text-emerald-600"
                              />
                              <span>Actif</span>
                            </label>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[11px] font-semibold text-slate-600">Plafond groupe / mois :</span>
                              <input
                                type="number"
                                min={0}
                                max={50000}
                                value={group.monthlyLimit}
                                onChange={(e) =>
                                  updateGroupRule(group.id, { monthlyLimit: Number(e.target.value) })
                                }
                                className="w-20 h-8 rounded-lg border border-slate-300 px-2 font-mono font-bold text-center"
                                title="0 = illimité au niveau du groupe"
                              />
                              <span className="text-[10px] text-slate-400">
                                {group.monthlyLimit === 0 ? '(illimité)' : 'util./mois'}
                              </span>
                            </div>

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => applyGroupBatchAction(group.id, { isFree: true, creditsCost: 0 })}
                                className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-bold"
                              >
                                Lot: Gratuit (0 cr.)
                              </button>
                              <button
                                type="button"
                                onClick={() => applyGroupBatchAction(group.id, { isFree: false, creditsCost: 1 })}
                                className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 text-[10px] font-bold"
                              >
                                Lot: 1 cr.
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Individual Per-Feature Rules */}
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  <div className="hidden md:grid md:grid-cols-12 gap-3 px-3 py-2 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <div className="col-span-4">Fonctionnalité &amp; Famille</div>
                    <div className="col-span-1">Statut</div>
                    <div className="col-span-3">Tarification</div>
                    <div className="col-span-2 text-center">Coût crédits</div>
                    <div className="col-span-2 text-right">Limite / mois (0=∞)</div>
                  </div>
                  {usageList.map((rule) => (
                    <div
                      key={rule.mode}
                      className="p-3 grid grid-cols-1 md:grid-cols-12 gap-3 items-center text-xs bg-white hover:bg-slate-50/70"
                    >
                      <div className="md:col-span-4 min-w-0">
                        <div className="font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                          <span>{rule.label}</span>
                          {rule.mode === 'video_pure_ai' && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                              Base 5s · 720p (× durée/rés.)
                            </span>
                          )}
                          {rule.featureGroup && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold">
                              {groupLabels[rule.featureGroup]}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          <span className="font-mono text-[10px] text-slate-400 mr-1.5">({rule.mode})</span>
                          {rule.description}
                        </div>
                      </div>

                      <div className="md:col-span-1 flex items-center gap-2">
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
                          className={`flex-1 py-1.5 px-2 rounded-lg font-bold border text-[11px] transition-colors ${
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
                          className={`flex-1 py-1.5 px-2 rounded-lg font-bold border text-[11px] transition-colors ${
                            !rule.isFree
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          Payant
                        </button>
                      </div>

                      <div className="md:col-span-2 flex items-center justify-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          disabled={rule.isFree}
                          value={rule.isFree ? 0 : rule.creditsCost}
                          onChange={(e) =>
                            updateUsageRule(rule.mode, { creditsCost: Number(e.target.value) })
                          }
                          className="w-14 h-9 rounded-lg border border-slate-300 px-2 font-mono font-bold text-center disabled:bg-slate-100 disabled:text-slate-400"
                          title="Crédits requis"
                        />
                        <span className="text-[10px] font-mono text-slate-500 w-16 text-right shrink-0">
                          {rule.isFree ? '0 F' : `≈ ${rule.creditsCost * xofPerCredit} F`}
                        </span>
                      </div>

                      <div className="md:col-span-2 flex items-center justify-end gap-1.5">
                        <input
                          type="number"
                          min={0}
                          max={10000}
                          value={rule.monthlyLimit ?? 0}
                          onChange={(e) =>
                            updateUsageRule(rule.mode, { monthlyLimit: Number(e.target.value) })
                          }
                          className="w-16 h-9 rounded-lg border border-slate-300 px-2 font-mono font-bold text-center"
                          title="Limite mensuelle individuelle par utilisateur (0 = illimité)"
                        />
                        <span className="text-[10px] font-semibold text-slate-500 w-12 text-right shrink-0">
                          {(rule.monthlyLimit ?? 0) === 0 ? 'Illimité' : '/mois'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* Pricing Packs & Plans Editor (Base XOF -> Auto-Converted to 7 Currencies) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-extrabold text-slate-900">Packs de Crédits (Prix base FCFA XOF)</div>
            <button
              type="button"
              onClick={() => {
                const slug = `pack_custom_${Date.now().toString(36).slice(-4)}`;
                setConfig({
                  ...config,
                  packs: [
                    ...config.packs,
                    {
                      id: slug,
                      label: 'Pack 25 Crédits',
                      credits: 25,
                      basePriceXofMinor: 3000,
                      active: true,
                    },
                  ],
                });
              }}
              className="px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Ajouter un pack
            </button>
          </div>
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
                className="col-span-5 h-9 rounded-lg border border-slate-200 px-2 font-semibold"
              />
              <input
                type="number"
                min={1}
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
                min={0}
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
                title="Actif"
              />
              <button
                type="button"
                disabled={config.packs.length <= 1}
                onClick={() =>
                  setConfig({
                    ...config,
                    packs: config.packs.filter((_, i) => i !== idx),
                  })
                }
                className="col-span-1 justify-self-center p-1.5 text-slate-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                title="Supprimer ce pack"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-extrabold text-slate-900">Abonnements Mensuels (Prix base FCFA XOF)</div>
              <p className="text-[11px] text-slate-500">
                1 crédit unitaire est acheté sur le portefeuille (ex. 150 F) · Dépôt externe passerelle min. 500 F.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                const slug = `custom_${Date.now().toString(36).slice(-4)}`;
                setConfig({
                  ...config,
                  plans: [
                    ...config.plans,
                    {
                      id: slug,
                      label: 'Formule Agence',
                      monthlyCredits: 100,
                      baseMonthlyPriceXofMinor: 12000,
                      includesUnlimitedAudio: true,
                      includesUnlimitedVideoCompose: true,
                      badge: 'Agence',
                      active: true,
                    },
                  ],
                });
              }}
              className="px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Ajouter une formule
            </button>
          </div>

          {config.plans.map((plan, idx) => (
            <div key={plan.id} className="p-3 rounded-xl border border-slate-200 space-y-2 text-xs">
              <div className="grid grid-cols-12 gap-2 items-center">
                <input
                  type="text"
                  value={plan.label}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      plans: config.plans.map((p, i) => (i === idx ? { ...p, label: e.target.value } : p)),
                    })
                  }
                  className="col-span-5 h-9 rounded-lg border border-slate-200 px-2 font-semibold"
                  placeholder="Nom de formule"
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
                  title="Quota mensuel crédits"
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
                  title="Actif"
                />
                <button
                  type="button"
                  disabled={config.plans.length <= 1}
                  onClick={() =>
                    setConfig({
                      ...config,
                      plans: config.plans.filter((_, i) => i !== idx),
                    })
                  }
                  className="col-span-1 justify-self-center p-1.5 text-slate-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                  title="Supprimer cette formule"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-1 text-[11px] text-slate-600">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(plan.includesUnlimitedAudio)}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        plans: config.plans.map((p, i) =>
                          i === idx ? { ...p, includesUnlimitedAudio: e.target.checked } : p
                        ),
                      })
                    }
                    className="rounded border-slate-300 text-emerald-600"
                  />
                  <span>Musiques &amp; jingles illimités (hors Voix Off TTS IA)</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(plan.includesUnlimitedVideoCompose)}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        plans: config.plans.map((p, i) =>
                          i === idx ? { ...p, includesUnlimitedVideoCompose: e.target.checked } : p
                        ),
                      })
                    }
                    className="rounded border-slate-300 text-emerald-600"
                  />
                  <span>Vidéo 2.5D illimitée (si option activée ci-dessus)</span>
                </label>
                <input
                  type="text"
                  value={plan.badge || ''}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      plans: config.plans.map((p, i) => (i === idx ? { ...p, badge: e.target.value } : p)),
                    })
                  }
                  placeholder="Badge (ex: Populaire)"
                  className="h-7 rounded-lg border border-slate-200 px-2 text-[11px] w-36"
                />
              </div>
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
                {currencyPreviews[0]?.packs.map((p) => (
                  <th key={p.id} className="py-1.5 pr-3 whitespace-nowrap">
                    {p.label}
                  </th>
                ))}
                {currencyPreviews[0]?.plans.map((pl) => (
                  <th key={pl.id} className="py-1.5 pr-3 whitespace-nowrap">
                    {pl.label} / mois
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="font-mono">
              {currencyPreviews.map((row) => (
                <tr key={row.currency} className="border-b border-slate-100">
                  <td className="py-1.5 pr-3 font-bold text-slate-800">{row.currency}</td>
                  {currencyPreviews[0]?.packs.map((p, pIdx) => (
                    <td key={p.id} className="py-1.5 pr-3 whitespace-nowrap">
                      {row.packs.find((rp) => rp.id === p.id)?.formattedPrice || row.packs[pIdx]?.formattedPrice || '-'}
                    </td>
                  ))}
                  {currencyPreviews[0]?.plans.map((pl, plIdx) => (
                    <td key={pl.id} className="py-1.5 pr-3 whitespace-nowrap">
                      {row.plans.find((rp) => rp.id === pl.id)?.formattedMonthlyPrice ||
                        row.plans[plIdx]?.formattedMonthlyPrice ||
                        '-'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Official Audio Library Manager (Musique vs Instru + MP3 Upload + AI Pipeline -> R2) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Music2 className="w-4 h-4 text-emerald-600" />
              Catalogue Audio Libre de Droits ({audioCatalogCount} intégrées · {tracks.length} pistes admin R2)
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {audioCounts.musique} <strong>Musiques mélodiques</strong> + {audioCounts.instru} <strong>Instrus voix-off</strong> · Importez vos MP3 sur Cloudflare R2 ou générez de nouveaux titres via Lyria 3 / Synthé Polyphonique.
            </p>
          </div>
          <span className="text-[11px] text-slate-600 font-mono bg-slate-100 px-2.5 py-1 rounded-lg">
            MP3 Stereo 128 kbps · 0 FCFA droits
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Direct MP3 / Audio File Upload -> R2 */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
            <div className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5 text-emerald-600" />
              Importer un MP3 / WAV / M4A vers Cloudflare R2
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <input
                type="text"
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                placeholder="Titre (sinon nom du fichier)"
                className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 col-span-2"
              />
              <select
                value={uploadTrackType}
                onChange={(e) => setUploadTrackType(e.target.value as 'musique' | 'instru')}
                className="h-9 rounded-lg border border-slate-300 bg-white px-2 font-semibold"
              >
                <option value="musique">Musique (Mélodie / Chant)</option>
                <option value="instru">Instru (Voix Off / Fond)</option>
              </select>
              <select
                value={uploadMood}
                onChange={(e) => setUploadMood(e.target.value)}
                className="h-9 rounded-lg border border-slate-300 bg-white px-2"
              >
                <option value="afrobeats_upbeat">Afrobeats Dynamique</option>
                <option value="promo_flash">Promo Flash</option>
                <option value="luxury_minimal">Luxe &amp; Piano</option>
                <option value="street_energetic">Street Énergie</option>
                <option value="soft_corporate">Corporate &amp; Services</option>
                <option value="electro_shop">Électro Shop / Tech</option>
                <option value="acoustic_warm">Acoustique Doux</option>
                <option value="trap_urban">Trap &amp; Impact</option>
              </select>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-600">BPM:</span>
                <input
                  type="number"
                  min={60}
                  max={180}
                  value={uploadBpm}
                  onChange={(e) => setUploadBpm(Number(e.target.value))}
                  className="w-16 h-9 rounded-lg border border-slate-300 bg-white px-2 font-mono text-center"
                />
              </div>
              <input
                ref={audioFileInputRef}
                type="file"
                accept=".mp3,.wav,.ogg,.m4a,.aac,audio/*"
                onChange={handleUploadAudioFile}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploadingAudio}
                onClick={() => audioFileInputRef.current?.click()}
                className="flex-1 h-9 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold flex items-center justify-center gap-1.5"
              >
                <Upload className="w-3.5 h-3.5" />
                {uploadingAudio ? 'Normalisation MP3 & Upload R2...' : 'Choisir fichier audio & Importer R2'}
              </button>
            </div>
          </div>

          {/* AI Music Generator (Lyria 3 + Polyphonic Studio -> R2) */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                Générateur Musical IA &amp; Polyphonique → R2
              </span>
              <div className="flex rounded-lg bg-white border border-slate-200 p-0.5 text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => setNewTrackType('musique')}
                  className={`px-2 py-0.5 rounded ${
                    newTrackType === 'musique' ? 'bg-indigo-600 text-white' : 'text-slate-600'
                  }`}
                >
                  Musique
                </button>
                <button
                  type="button"
                  onClick={() => setNewTrackType('instru')}
                  className={`px-2 py-0.5 rounded ${
                    newTrackType === 'instru' ? 'bg-amber-600 text-white' : 'text-slate-600'
                  }`}
                >
                  Instru
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <select
                value={newTrackEngine}
                onChange={(e) => setNewTrackEngine(e.target.value as 'polyphonic_studio' | 'lyria_ai')}
                className="h-9 rounded-lg border border-slate-300 bg-white px-2 font-semibold sm:col-span-2"
              >
                <option value="polyphonic_studio">Synthé Polyphonique Studio (0 FCFA · Sans clé API)</option>
                <option value="lyria_ai">Google Lyria 3 AI (Requiert GEMINI_API_KEY)</option>
              </select>
              <select
                value={newTrackDuration}
                onChange={(e) => setNewTrackDuration(Number(e.target.value))}
                className="h-9 rounded-lg border border-slate-300 bg-white px-2 font-mono font-bold"
              >
                <option value={15}>15s</option>
                <option value={20}>20s</option>
                <option value={30}>30s</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <input
                type="text"
                value={newTrackTitle}
                onChange={(e) => setNewTrackTitle(e.target.value)}
                placeholder="Titre (ex: Mélodie Dakar Or)"
                className="h-9 rounded-lg border border-slate-300 bg-white px-2.5"
              />
              <select
                value={newTrackMood}
                onChange={(e) => setNewTrackMood(e.target.value)}
                className="h-9 rounded-lg border border-slate-300 bg-white px-2"
              >
                <option value="afrobeats_upbeat">Afrobeats Dynamique</option>
                <option value="promo_flash">Promo Flash</option>
                <option value="luxury_minimal">Luxe &amp; Piano</option>
                <option value="street_energetic">Street Énergie</option>
                <option value="soft_corporate">Corporate &amp; Services</option>
                <option value="electro_shop">Électro Shop / Tech</option>
                <option value="acoustic_warm">Acoustique Doux</option>
                <option value="trap_urban">Trap &amp; Impact</option>
              </select>
            </div>

            {newTrackEngine === 'lyria_ai' && (
              <input
                type="text"
                value={newTrackPrompt}
                onChange={(e) => setNewTrackPrompt(e.target.value)}
                placeholder="Prompt Lyria 3 (ex: upbeat melodic afrobeats ad music with warm kora, sunny guitars...)"
                className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
              />
            )}

            <div className="flex flex-wrap gap-2 text-xs">
              <button
                type="button"
                disabled={creatingTrack || batchGenerating}
                onClick={handleAddTrack}
                className="flex-1 h-9 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold flex items-center justify-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                {creatingTrack ? 'Génération...' : 'Créer & Stocker R2'}
              </button>
              <button
                type="button"
                disabled={batchGenerating || creatingTrack}
                onClick={handleBatchSeedAudio}
                className="px-3 h-9 rounded-lg border border-emerald-600 text-emerald-800 hover:bg-emerald-50 disabled:opacity-50 font-bold"
                title="Génère instantanément 6 pistes sectorielles (Afro, Promo, Luxe, Finance, Tech, Resto) vers Cloudflare R2"
              >
                {batchGenerating ? 'Génération pack...' : '+ Pack 6 titres R2'}
              </button>
            </div>
          </div>
        </div>

        {tracks.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1 border-t border-slate-100">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setConfirmBulkDeleteTracks(false);
                  if (selectedTrackIds.length === tracks.length) {
                    setSelectedTrackIds([]);
                  } else {
                    setSelectedTrackIds(tracks.map((t) => t.id));
                  }
                }}
                className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-700 flex items-center gap-1.5"
              >
                {selectedTrackIds.length === tracks.length ? (
                  <CheckSquare className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Square className="w-3.5 h-3.5 text-slate-400" />
                )}
                {selectedTrackIds.length === tracks.length ? 'Tout désélectionner' : `Tout sélectionner (${tracks.length})`}
              </button>
              {selectedTrackIds.length > 0 && (
                <span className="text-[11px] font-bold text-slate-700">
                  {selectedTrackIds.length} sélectionnée(s)
                </span>
              )}
            </div>
            {selectedTrackIds.length > 0 && (
              <div className="flex items-center gap-1.5">
                {!confirmBulkDeleteTracks ? (
                  <button
                    type="button"
                    onClick={() => setConfirmBulkDeleteTracks(true)}
                    className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Supprimer la sélection ({selectedTrackIds.length})
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={bulkDeletingTracks}
                      onClick={handleBatchDeleteTracks}
                      className="px-2.5 py-1 rounded-lg bg-rose-700 hover:bg-rose-800 disabled:opacity-50 text-white text-[11px] font-extrabold"
                    >
                      {bulkDeletingTracks ? 'Suppression...' : `Confirmer (${selectedTrackIds.length})`}
                    </button>
                    <button
                      type="button"
                      disabled={bulkDeletingTracks}
                      onClick={() => setConfirmBulkDeleteTracks(false)}
                      className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-bold text-slate-700"
                    >
                      Annuler
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {tracks.map((tr) => {
            const isMusic = (tr.track_type || 'musique') === 'musique';
            const isChecked = selectedTrackIds.includes(tr.id);
            return (
              <div
                key={tr.id}
                className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs transition ${
                  isChecked ? 'border-rose-400 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setConfirmBulkDeleteTracks(false);
                    setSelectedTrackIds((prev) =>
                      prev.includes(tr.id) ? prev.filter((x) => x !== tr.id) : [...prev, tr.id]
                    );
                  }}
                  title="Sélectionner pour suppression multiple"
                  className={`w-5 h-5 rounded border flex items-center justify-center shrink-0 ${
                    isChecked
                      ? 'bg-rose-600 border-rose-600 text-white'
                      : 'bg-white border-slate-300 text-transparent hover:border-slate-400'
                  }`}
                >
                  <Check className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => togglePlay(tr)}
                  className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0"
                >
                  {playingId === tr.id ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </button>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1">
                    <span className="font-bold text-slate-900 truncate">{tr.title}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold shrink-0 ${
                        isMusic ? 'bg-indigo-100 text-indigo-800' : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {isMusic ? 'Musique' : 'Instru'}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono truncate">
                    {tr.source_engine === 'lyria_ai'
                      ? 'Lyria AI'
                      : tr.source_engine === 'admin_upload'
                      ? 'MP3 Importé'
                      : 'Polyphonique'}{' '}
                    {tr.r2_key ? '· R2' : ''} · {tr.bpm} BPM · {tr.duration_sec}s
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
            );
          })}
        </div>
      </div>

      {/* Usine Unifiée Multi-Destinations : Décors, Mannequinat, Catalogues & Templates Animés (0 FCFA / usage) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="font-bold text-slate-900 flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-emerald-600" />
              Usine Unifiée : Décors, Mannequins, Catalogues &amp; Templates Animés ({customBackdrops.length} décors · {adminTemplates.length} templates · 0 FCFA / usage)
            </h4>
            <p className="text-xs text-slate-500">
              Choisissez la <strong>destination exacte</strong>, réglez la mise en scène (et l’animation si c’est un Template), puis{' '}
              <strong>importez une photo</strong> (Freepik, maison) <strong>OU générez 1× via FLUX</strong> : le système classe automatiquement dans le bon onglet annonceur.
            </p>
          </div>
        </div>

        {/* 1. Sélecteur de destination clair */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
          {[
            { id: 'backdrop' as const, label: 'Décor Studio & Retouche', sub: 'Onglet Produit & Prompt' },
            { id: 'mannequin' as const, label: 'Scène Mannequinat', sub: 'Onglet Mannequin' },
            { id: 'catalog' as const, label: 'Vitrine Catalogue', sub: 'Onglet Catalogue (+ grille)' },
            { id: 'template' as const, label: 'Template Animé Complet', sub: 'Onglet Templates + Vidéo Pro' },
          ].map((dest) => {
            const active = bdDestination === dest.id;
            return (
              <button
                key={dest.id}
                type="button"
                onClick={() => setBdDestination(dest.id)}
                className={`p-3 rounded-xl border text-left transition-all ${
                  active
                    ? 'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-500/20'
                    : 'border-slate-200 bg-slate-50/70 hover:border-slate-300'
                }`}
              >
                <div className={`font-extrabold ${active ? 'text-emerald-950' : 'text-slate-900'}`}>{dest.label}</div>
                <div className="text-[10px] text-slate-500 mt-0.5">{dest.sub}</div>
              </button>
            );
          })}
        </div>

        {/* 2. Métadonnées partagées & paramètres spécifiques à la destination */}
        <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            <input
              type="text"
              value={bdLabel}
              onChange={(e) => setBdLabel(e.target.value)}
              placeholder={
                bdDestination === 'template'
                  ? 'Nom du template (ex: Promo Boisson Océan)'
                  : 'Nom (ex: Showroom Marbre Beige)'
              }
              className="sm:col-span-2 h-9 rounded-lg border border-slate-300 bg-white px-2.5 font-semibold"
            />
            {bdDestination === 'backdrop' && (
              <select
                value={bdCategory}
                onChange={(e) => setBdCategory(e.target.value as AdminBackdropCategory)}
                className="h-9 rounded-lg border border-slate-300 bg-white px-2 font-semibold"
              >
                <option value="studio">Studio Produit</option>
                <option value="lifestyle">Lifestyle / Décor</option>
              </select>
            )}
            {bdDestination === 'catalog' && (
              <select
                value={bdCatalogLayout}
                onChange={(e) => setBdCatalogLayout(e.target.value)}
                className="h-9 rounded-lg border border-slate-300 bg-white px-2 font-semibold"
              >
                <option value="editorial_magazine">Style : Magazine Éditorial</option>
                <option value="luxe_showcase">Style : Vitrine Luxe</option>
                <option value="bento_modern">Style : Bento Moderne</option>
                <option value="grid_glass">Style : Grille Glass</option>
                <option value="promo_mosaic">Style : Mosaïque Promo</option>
                <option value="service_menu">Style : Carte &amp; Menus Services</option>
              </select>
            )}
            {bdDestination === 'mannequin' && (
              <div className="h-9 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 flex items-center text-[11px] font-bold text-emerald-900">
                Routé vers : Onglet Mannequin
              </div>
            )}
            {bdDestination === 'template' && (
              <select
                value={bdTplRatio}
                onChange={(e) => setBdTplRatio(e.target.value as '9:16' | '1:1' | '16:9')}
                className="h-9 rounded-lg border border-slate-300 bg-white px-2 font-semibold"
              >
                <option value="9:16">9:16 (Statut / Reels)</option>
                <option value="1:1">1:1 (Carré Feed)</option>
                <option value="16:9">16:9 (Paysage YouTube)</option>
              </select>
            )}

            <label className="flex items-center gap-2 bg-white border border-slate-300 rounded-lg px-2 h-9">
              <span className="text-[10px] font-bold text-slate-600 shrink-0">Accent:</span>
              <input
                type="color"
                value={bdAccentColor}
                onChange={(e) => setBdAccentColor(e.target.value)}
                className="h-6 w-full rounded cursor-pointer"
              />
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              <label className="flex flex-col text-[9px] font-bold text-slate-500">
                X%
                <input
                  type="number"
                  min={-45}
                  max={45}
                  value={bdAnchorX}
                  onChange={(e) => setBdAnchorX(Number(e.target.value || 0))}
                  className="h-7 rounded border border-slate-300 bg-white px-1 font-mono text-center"
                />
              </label>
              <label className="flex flex-col text-[9px] font-bold text-slate-500">
                Y%
                <input
                  type="number"
                  min={-45}
                  max={45}
                  value={bdAnchorY}
                  onChange={(e) => setBdAnchorY(Number(e.target.value || 0))}
                  className="h-7 rounded border border-slate-300 bg-white px-1 font-mono text-center"
                />
              </label>
              <label className="flex flex-col text-[9px] font-bold text-slate-500">
                Échelle
                <input
                  type="number"
                  min={0.4}
                  max={2.0}
                  step={0.05}
                  value={bdDefaultScale}
                  onChange={(e) => setBdDefaultScale(Number(e.target.value || 1))}
                  className="h-7 rounded border border-slate-300 bg-white px-1 font-mono text-center"
                />
              </label>
            </div>
          </div>

          {bdDestination === 'template' && (
            <div className="pt-2.5 border-t border-slate-200 space-y-2.5">
              <div className="text-[11px] font-extrabold text-indigo-950">
                Configuration du Template Complet (Secteur + Événement + Recette Animation Cinéma)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <select
                  value={bdTplCategory}
                  onChange={(e) => setBdTplCategory(e.target.value)}
                  className="h-9 rounded-lg border border-slate-300 bg-white px-2 font-semibold"
                >
                  <option value="ecommerce">E-Commerce / Boutique</option>
                  <option value="mode">Mode &amp; Prêt-à-Porter</option>
                  <option value="beaute">Beauté &amp; Cosmétiques</option>
                  <option value="bijoux_luxe">Bijoux &amp; Luxe</option>
                  <option value="restaurant">Restaurant &amp; Traiteur</option>
                  <option value="boissons_cafe">Boissons &amp; Café</option>
                  <option value="tech">High-Tech &amp; Smartphones</option>
                  <option value="automobile">Automobile &amp; Moto</option>
                  <option value="immobilier">Immobilier</option>
                  <option value="services">Services &amp; Artisans</option>
                </select>
                <select
                  value={bdTplEvent}
                  onChange={(e) => setBdTplEvent(e.target.value)}
                  className="h-9 rounded-lg border border-slate-300 bg-white px-2 font-semibold"
                >
                  <option value="promo_flash">Promo Flash</option>
                  <option value="nouveau_produit">Nouveau Produit</option>
                  <option value="black_friday">Black Friday</option>
                  <option value="ramadan_aid">Ramadan / Aïd</option>
                  <option value="tabaski">Tabaski</option>
                  <option value="noel_fetes">Fêtes / Fin d’année</option>
                  <option value="saint_valentin">Saint-Valentin</option>
                </select>
                <input
                  type="text"
                  value={bdTplBadge}
                  onChange={(e) => setBdTplBadge(e.target.value)}
                  placeholder="Badge (ex: NOUVEAUTÉ)"
                  className="h-9 rounded-lg border border-slate-300 bg-white px-2.5"
                />
                <input
                  type="text"
                  value={bdTplCta}
                  onChange={(e) => setBdTplCta(e.target.value)}
                  placeholder="Bouton CTA (ex: Commander)"
                  className="h-9 rounded-lg border border-slate-300 bg-white px-2.5"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                <select
                  value={bdMotionConfig.recipeId || ''}
                  onChange={(e) => {
                    const found = HOLLYWOOD_MOTION_RECIPES.find((r) => r.id === e.target.value);
                    if (found) setBdMotionConfig(found.config);
                  }}
                  className="h-8 rounded-lg border border-indigo-300 bg-indigo-50 px-2 font-bold text-indigo-950 text-[11px]"
                >
                  <option value="">Recette Cinéma...</option>
                  {HOLLYWOOD_MOTION_RECIPES.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
                <select
                  value={bdMotionConfig.motionIn}
                  onChange={(e) =>
                    setBdMotionConfig({
                      ...bdMotionConfig,
                      recipeId: undefined,
                      motionIn: e.target.value as StudioProMotionConfig['motionIn'],
                    })
                  }
                  className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-[11px]"
                >
                  {MOTION_IN_EFFECTS.map((m) => (
                    <option key={m.id} value={m.id}>
                      IN: {m.label}
                    </option>
                  ))}
                </select>
                <select
                  value={bdMotionConfig.motionLoop}
                  onChange={(e) =>
                    setBdMotionConfig({
                      ...bdMotionConfig,
                      recipeId: undefined,
                      motionLoop: e.target.value as StudioProMotionConfig['motionLoop'],
                    })
                  }
                  className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-[11px]"
                >
                  {MOTION_LOOP_EFFECTS.map((m) => (
                    <option key={m.id} value={m.id}>
                      Loop: {m.label}
                    </option>
                  ))}
                </select>
                <select
                  value={bdMotionConfig.atmosphere}
                  onChange={(e) =>
                    setBdMotionConfig({
                      ...bdMotionConfig,
                      recipeId: undefined,
                      atmosphere: e.target.value as StudioProMotionConfig['atmosphere'],
                    })
                  }
                  className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-[11px]"
                >
                  {MOTION_ATMOSPHERE_EFFECTS.map((m) => (
                    <option key={m.id} value={m.id}>
                      Atmo: {m.label}
                    </option>
                  ))}
                </select>
                <select
                  value={bdMotionConfig.motionText}
                  onChange={(e) =>
                    setBdMotionConfig({
                      ...bdMotionConfig,
                      recipeId: undefined,
                      motionText: e.target.value as StudioProMotionConfig['motionText'],
                    })
                  }
                  className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-[11px]"
                >
                  {MOTION_TEXT_EFFECTS.map((m) => (
                    <option key={m.id} value={m.id}>
                      Texte: {m.label}
                    </option>
                  ))}
                </select>
                <select
                  value={bdMotionConfig.motionOut}
                  onChange={(e) =>
                    setBdMotionConfig({
                      ...bdMotionConfig,
                      recipeId: undefined,
                      motionOut: e.target.value as StudioProMotionConfig['motionOut'],
                    })
                  }
                  className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-[11px]"
                >
                  {MOTION_OUT_EFFECTS.map((m) => (
                    <option key={m.id} value={m.id}>
                      OUT: {m.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
        </div>

        {/* 3. Deux méthodes de création raccordées à la MÊME destination */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (uploadingBackdrop || generatingBackdrop || validatingPreview) return;
              const dropped = Array.from(e.dataTransfer.files || []);
              if (dropped.length > 0) void processBatchBackdropFiles(dropped);
            }}
            className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/40 flex flex-col justify-between gap-2.5"
          >
            <div>
              <div className="text-xs font-extrabold text-emerald-950 flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5 text-emerald-600" />
                Méthode A : Import Multiple &amp; Décomposition (PSD, SVG, AI, EPS, PNG, JPG)
              </div>
              <p className="text-[11px] text-slate-600 mt-1">
                Sélectionnez ou déposez 1 à 20 fichiers à la fois. Chaque image affiche son aperçu et ses zones découpées : vous gardez uniquement celles souhaitées avant enregistrement.
              </p>
            </div>
            <input
              ref={backdropFileInputRef}
              type="file"
              multiple
              accept=".psd,.svg,.ai,.eps,.png,.jpg,.jpeg,.webp,image/jpeg,image/png,image/webp,image/svg+xml"
              onChange={handleUploadCustomBackdrop}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploadingBackdrop || generatingBackdrop || validatingPreview}
              onClick={() => backdropFileInputRef.current?.click()}
              className="w-full h-10 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              {uploadingBackdrop && batchProgress
                ? `Décomposition ${batchProgress.current}/${batchProgress.total}...`
                : uploadingBackdrop
                ? 'Décomposition locale en cours...'
                : 'Importer 1 ou plusieurs fichiers (PSD, SVG, AI, EPS, PNG, JPG)'}
            </button>
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                Méthode B : Générer 1× via FLUX IA (classé dans « {bdDestination} »)
              </div>
              {bdDestination !== 'template' && (
                <select
                  value={bdGenRatio}
                  onChange={(e) => setBdGenRatio(e.target.value as '1:1' | '9:16' | '16:9')}
                  className="h-7 rounded-lg border border-slate-300 bg-white px-2 text-[11px] font-bold text-slate-700"
                  title="Format de génération FLUX"
                >
                  <option value="1:1">Format 1:1 (Carré)</option>
                  <option value="9:16">Format 9:16 (Vertical)</option>
                  <option value="16:9">Format 16:9 (Paysage)</option>
                </select>
              )}
            </div>
            <textarea
              rows={2}
              value={bdPrompt}
              onChange={(e) => setBdPrompt(e.target.value)}
              placeholder={
                bdDestination === 'mannequin'
                  ? 'Ex: African fashion model standing in modern showroom, warm golden light, clean side display...'
                  : bdDestination === 'catalog'
                  ? 'Ex: Minimalist cream marble podium shelves with soft architectural shadows, clean catalog plate...'
                  : 'Ex: Luxury ocean splash pedestal with sparkling droplets and bright sunlight...'
              }
              className="w-full rounded-lg border border-slate-300 bg-white p-2 text-xs resize-none"
            />
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>
                {providerHealth?.fluxConfigured
                  ? 'FLUX prêt — aperçu d’abord, enregistrement après validation'
                  : 'Clé FAL_KEY requise (ou importez PNG/JPG à gauche)'}
              </span>
              <button
                type="button"
                disabled={generatingBackdrop || uploadingBackdrop || validatingPreview}
                onClick={() => handleGenerateCustomBackdrop()}
                className="px-4 h-9 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
              >
                <Eye className="w-3.5 h-3.5" />
                {generatingBackdrop ? 'Génération aperçu...' : 'Générer l’aperçu'}
              </button>
            </div>
          </div>
        </div>

        {/* Retour d'erreur / statut visible directement ici (sans scroller en haut) */}
        {factoryError && (
          <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-900 flex items-start justify-between gap-2">
            <span>{factoryError}</span>
            <button
              type="button"
              onClick={() => setFactoryError(null)}
              className="text-rose-600 hover:text-rose-800 shrink-0"
              aria-label="Fermer l'erreur"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {factoryMessage && !factoryError && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-900 flex items-start justify-between gap-2">
            <span>{factoryMessage}</span>
            <button
              type="button"
              onClick={() => setFactoryMessage(null)}
              className="text-emerald-700 hover:text-emerald-900 shrink-0"
              aria-label="Fermer le message"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* 3b. Zone d'aperçu permanente avant validation & enregistrement dans le stockage */}
        <div ref={previewZoneRef}>
          {generatingBackdrop || uploadingBackdrop ? (
            <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-6 flex flex-col items-center justify-center gap-2 text-center">
              <RefreshCw className="w-6 h-6 text-emerald-600 animate-spin" />
              <div className="text-xs font-extrabold text-slate-900">
                {uploadingBackdrop && batchProgress
                  ? `Décomposition locale (${batchProgress.current}/${batchProgress.total}) : ${batchProgress.fileName}`
                  : uploadingBackdrop
                  ? 'Décomposition locale multi-calques & compression en cours...'
                  : 'Génération de l’aperçu FLUX en cours...'}
              </div>
              <div className="text-[11px] text-slate-500">
                Rien n’est enregistré dans le stockage tant que vous n’avez pas validé.
              </div>
            </div>
          ) : pendingPreview ? (
            <div className="rounded-2xl border-2 border-amber-400 bg-amber-50/60 p-4 sm:p-5 space-y-4">
              {pendingQueue.length > 1 && (
                <div className="space-y-2 pb-3 border-b border-amber-200">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-bold text-slate-900">
                      File d’aperçus ({pendingQueue.length} visuels prêts) · Cliquez sur un aperçu pour inspecter ses formes ou le retirer avant enregistrement
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={validatingPreview || recomputingCleanPlate}
                        onClick={handleValidateAllPendingQueue}
                        className="px-3.5 h-9 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {validatingPreview && batchProgress
                          ? `Enregistrement ${batchProgress.current}/${batchProgress.total}...`
                          : `Tout valider & Enregistrer (${pendingQueue.length})`}
                      </button>
                      <button
                        type="button"
                        disabled={validatingPreview}
                        onClick={() => {
                          setPendingQueue([]);
                          setActiveQueueIndex(0);
                          setFactoryMessage(null);
                        }}
                        className="px-3 h-9 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 disabled:opacity-50 text-rose-700 text-xs font-semibold whitespace-nowrap"
                      >
                        Tout vider
                      </button>
                    </div>
                  </div>
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {pendingQueue.map((item, idx) => {
                      const isActive = idx === safeQueueIndex;
                      const zonesCount = item.sceneMeta?.layers?.length || 0;
                      const objectsCount =
                        item.sceneMeta?.layers?.filter((l) => l.role === 'object_slot').length || 0;
                      return (
                        <div
                          key={item.queueId}
                          className={`relative shrink-0 w-36 rounded-xl border p-1.5 bg-white transition-all ${
                            isActive
                              ? 'border-emerald-600 ring-2 ring-emerald-500/30'
                              : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setActiveQueueIndex(idx)}
                            className="w-full text-left space-y-1"
                          >
                            <div className="w-full h-20 rounded-lg overflow-hidden bg-slate-100">
                              <img
                                src={item.originalPreviewDataUrl || item.dataBase64}
                                alt={item.fileName || `Aperçu ${idx + 1}`}
                                className="w-full h-full object-contain"
                              />
                            </div>
                            <div className="text-[11px] font-bold text-slate-900 truncate pr-4">
                              {item.suggestedLabel || item.fileName || `Visuel ${idx + 1}`}
                            </div>
                            <div className="text-[10px] text-slate-500 truncate">
                              {zonesCount} zones · {objectsCount} objets
                            </div>
                          </button>
                          <button
                            type="button"
                            disabled={validatingPreview}
                            onClick={(e) => {
                              e.stopPropagation();
                              setPendingQueue((prev) => prev.filter((q) => q.queueId !== item.queueId));
                              setActiveQueueIndex((curIdx) =>
                                curIdx >= idx && curIdx > 0 ? curIdx - 1 : curIdx
                              );
                            }}
                            title="Retirer cet aperçu (ne sera pas enregistré)"
                            className="absolute top-1 right-1 w-5 h-5 rounded-md bg-slate-900/75 hover:bg-rose-600 text-white flex items-center justify-center"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-800">
                  Aperçu non enregistré {pendingQueue.length > 1 ? `(${safeQueueIndex + 1}/${pendingQueue.length})` : ''} · Destination :{' '}
                  {bdDestination === 'template'
                    ? 'Template Animé Complet'
                    : bdDestination === 'mannequin'
                    ? 'Scène Mannequinat'
                    : bdDestination === 'catalog'
                    ? 'Vitrine Catalogue'
                    : 'Décor Studio & Retouche'}
                </div>
                <button
                  type="button"
                  disabled={validatingPreview || generatingBackdrop}
                  onClick={() => {
                    setPendingPreview(null);
                    setFactoryMessage(null);
                  }}
                  className="p-1.5 rounded-lg border border-slate-300 bg-white text-slate-600 hover:text-rose-600 text-xs font-bold flex items-center gap-1"
                  title="Rejeter cet aperçu sans enregistrer"
                >
                  <X className="w-3.5 h-3.5" />
                  Retirer cet aperçu
                </button>
              </div>

              {pendingPreview.sceneMeta ? (
                <div className="space-y-4">
                  <AdminDecomposedStageCalibrator
                    cleanPlateUrl={pendingPreview.dataBase64}
                    originalPreviewUrl={pendingPreview.originalPreviewDataUrl}
                    sceneMeta={pendingPreview.sceneMeta}
                    onChangeSceneMeta={(nextMeta) =>
                      setPendingPreview((prev) => (prev ? { ...prev, sceneMeta: nextMeta } : null))
                    }
                    onUpdateCleanPlate={(nextDataUrl, opts) =>
                      setPendingPreview((prev) =>
                        prev
                          ? {
                              ...prev,
                              dataBase64: nextDataUrl,
                              sceneMeta: prev.sceneMeta
                                ? {
                                    ...prev.sceneMeta,
                                    ...(opts?.hasAlphaBackdrop ? { hasAlphaBackdrop: true } : {}),
                                  }
                                : prev.sceneMeta,
                            }
                          : null
                      )
                    }
                    onToggleCleanPlateInpaint={handleToggleCleanPlateRecompute}
                    recomputingCleanPlate={recomputingCleanPlate}
                    cleanPlateEnabled={pendingPreview.cleanPlateEnabled !== false}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-amber-200/80 text-xs">
                    <div className="text-[11px] text-slate-700">
                      <strong>
                        {(pendingQueue.length === 1 ? bdLabel.trim() : '') ||
                          pendingPreview.suggestedLabel ||
                          pendingPreview.fileName ||
                          'Visuel décomposé'}
                      </strong>
                      {' · '}
                      Aperçu temporaire : cliquez sur Valider pour enregistrer uniquement ce qui vous convient.
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={validatingPreview || generatingBackdrop || recomputingCleanPlate}
                        onClick={handleValidatePendingPreview}
                        className="px-4 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm whitespace-nowrap shrink-0"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        {validatingPreview
                          ? 'Enregistrement dans le stockage...'
                          : pendingQueue.length > 1
                          ? 'Valider cet aperçu'
                          : 'Valider & Enregistrer dans le stockage'}
                      </button>
                      <button
                        type="button"
                        disabled={uploadingBackdrop || validatingPreview}
                        onClick={() => backdropFileInputRef.current?.click()}
                        className="px-3.5 h-10 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-800 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Ajouter des fichiers
                      </button>
                      <button
                        type="button"
                        disabled={validatingPreview || generatingBackdrop}
                        onClick={() => {
                          setPendingPreview(null);
                          setFactoryMessage(null);
                        }}
                        className="px-3 h-10 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 disabled:opacity-50 text-rose-700 text-xs font-bold whitespace-nowrap shrink-0"
                      >
                        Rejeter
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                  <div className="md:col-span-5 flex items-center justify-center bg-slate-950 rounded-xl p-3">
                    {bdDestination === 'template' ? (
                      <div
                        className={`relative overflow-hidden rounded-xl border border-white/20 shadow-xl flex flex-col justify-between bg-slate-900 ${
                          bdTplRatio === '1:1'
                            ? 'aspect-square w-full max-w-[240px]'
                            : bdTplRatio === '16:9'
                            ? 'aspect-video w-full max-w-[320px]'
                            : 'aspect-[9/16] h-[290px] w-auto'
                        }`}
                      >
                        <img
                          src={pendingPreview.dataBase64}
                          alt="Aperçu template"
                          className="absolute inset-0 w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-black/35" />
                        <div className="relative z-10 px-2.5 pt-2.5 flex items-center justify-between gap-1.5">
                          <span
                            className="px-2 py-0.5 rounded-md font-black uppercase text-[9px] text-slate-950 shadow-sm truncate"
                            style={{ backgroundColor: bdAccentColor }}
                          >
                            {bdTplBadge || 'OFFRE SPÉCIALE'}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-black/60 text-[9px] font-mono text-white">
                            {bdTplRatio}
                          </span>
                        </div>

                        <div
                          className="relative z-10 flex-1 flex items-center justify-center pointer-events-none"
                          style={{
                            transform: `translate(${bdAnchorX}%, ${bdAnchorY}%) scale(${bdDefaultScale})`,
                          }}
                        >
                          <div className="px-2.5 py-1.5 rounded-lg border border-dashed border-white/70 bg-black/35 text-[10px] font-bold text-white/95 backdrop-blur-xs">
                            Zone Produit (X:{bdAnchorX}% Y:{bdAnchorY}%)
                          </div>
                        </div>

                        <div className="relative z-10 px-3 pb-3 pt-2 text-center space-y-1.5">
                          <div className="text-xs font-extrabold text-white line-clamp-1">
                            {bdLabel.trim() || 'Template Studio'}
                          </div>
                          <div
                            className="inline-flex items-center justify-center px-3 py-1 rounded-lg text-[10px] font-extrabold text-slate-950 shadow"
                            style={{ backgroundColor: bdAccentColor }}
                          >
                            {bdTplCta || 'Commander maintenant'}
                          </div>
                        </div>
                      </div>
                    ) : bdDestination === 'catalog' ? (
                      <div
                        className={`relative w-full rounded-xl overflow-hidden border border-white/20 shadow-lg ${
                          (pendingPreview.aspectRatio || bdGenRatio) === '16:9'
                            ? 'aspect-video max-w-[320px]'
                            : (pendingPreview.aspectRatio || bdGenRatio) === '9:16'
                            ? 'aspect-[9/16] h-[280px] w-auto'
                            : 'aspect-square max-w-[260px]'
                        }`}
                      >
                        <img
                          src={pendingPreview.dataBase64}
                          alt="Aperçu catalogue"
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-slate-950/20 p-3 flex flex-col justify-between">
                          <div className="flex items-center justify-between">
                            <span
                              className="px-2 py-0.5 rounded text-[9px] font-extrabold text-slate-950"
                              style={{ backgroundColor: bdAccentColor }}
                            >
                              {bdCatalogLayout}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-black/65 text-[9px] text-white font-bold">
                              Catalogue
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            {[1, 2, 3, 4].map((slot) => (
                              <div
                                key={slot}
                                className="h-12 rounded-lg border border-white/35 bg-white/15 backdrop-blur-xs flex items-center justify-center text-[9px] font-bold text-white"
                              >
                                Produit {slot}
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div
                        className={`relative w-full rounded-xl overflow-hidden border border-white/20 shadow-lg ${
                          (pendingPreview.aspectRatio || bdGenRatio) === '16:9'
                            ? 'aspect-video max-w-[320px]'
                            : (pendingPreview.aspectRatio || bdGenRatio) === '9:16'
                            ? 'aspect-[9/16] h-[280px] w-auto'
                            : 'aspect-square max-w-[260px]'
                        }`}
                      >
                        <img
                          src={pendingPreview.dataBase64}
                          alt="Aperçu décor généré"
                          className="w-full h-full object-cover"
                        />
                        <div
                          className="absolute inset-0 flex items-center justify-center pointer-events-none"
                          style={{
                            transform: `translate(${bdAnchorX}%, ${bdAnchorY}%) scale(${bdDefaultScale})`,
                          }}
                        >
                          <div
                            className="px-2.5 py-1.5 rounded-lg border-2 border-dashed bg-black/35 text-[10px] font-extrabold text-white backdrop-blur-xs"
                            style={{ borderColor: bdAccentColor }}
                          >
                            {bdDestination === 'mannequin' ? 'Zone Mannequin / Tenue' : 'Zone Produit'} ({bdAnchorX}%, {bdAnchorY}%)
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="md:col-span-7 space-y-3 text-xs">
                    <div>
                      <div className="font-extrabold text-slate-900">
                        {bdLabel.trim() ||
                          pendingPreview.fileName?.replace(/\.[^.]+$/, '') ||
                          (bdDestination === 'template'
                            ? 'Template FLUX Studio'
                            : bdDestination === 'mannequin'
                            ? 'Mannequin FLUX Studio'
                            : bdDestination === 'catalog'
                            ? 'Catalogue FLUX Studio'
                            : 'Décor FLUX Studio')}
                      </div>
                      {pendingPreview.promptUsed ? (
                        <p className="text-[11px] text-slate-600 mt-1">
                          <strong>Prompt :</strong> {pendingPreview.promptUsed}
                        </p>
                      ) : (
                        <p className="text-[11px] text-slate-600 mt-1">
                          <strong>Fichier importé :</strong> {pendingPreview.fileName || 'Image locale'}
                        </p>
                      )}
                      <p className="text-[11px] text-amber-900 bg-amber-100/80 border border-amber-300 rounded-lg px-2.5 py-1.5 mt-2">
                        Cet élément est uniquement en aperçu temporaire. Ajustez le nom, la couleur, la zone (X/Y/Échelle) ou rendez les zones cliquables ci-dessous avant de cliquer sur <strong>Valider &amp; Enregistrer dans le stockage</strong>.
                      </p>
                    </div>

                    {bdDestination === 'template' && (
                      <div className="flex flex-wrap gap-1.5 text-[10px] font-mono">
                        <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                          Secteur : {bdTplCategory}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                          Événement : {bdTplEvent}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                          Motion : {bdMotionConfig.motionIn} / {bdMotionConfig.atmosphere}
                        </span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={validatingPreview || generatingBackdrop}
                        onClick={handleValidatePendingPreview}
                        className="px-4 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm whitespace-nowrap shrink-0"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        {validatingPreview
                          ? 'Enregistrement dans le stockage...'
                          : pendingQueue.length > 1
                          ? 'Valider cet aperçu'
                          : 'Valider & Enregistrer dans le stockage'}
                      </button>
                      <button
                        type="button"
                        disabled={recomputingCleanPlate || validatingPreview || generatingBackdrop}
                        onClick={handleDecomposeFluxPreviewLocally}
                        className="px-3.5 h-10 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-emerald-900 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        title="Activer les zones cliquables (Titre, Logo, CTA, Produit) sur cet aperçu"
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        {recomputingCleanPlate ? 'Détection...' : 'Activer zones cliquables'}
                      </button>
                      {pendingPreview.sourceEngine === 'flux_ai' ? (
                        <button
                          type="button"
                          disabled={generatingBackdrop || validatingPreview}
                          onClick={() => handleGenerateCustomBackdrop(pendingPreview.promptUsed)}
                          className="px-3.5 h-10 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-800 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${generatingBackdrop ? 'animate-spin' : ''}`} />
                          {generatingBackdrop ? 'Régénération...' : 'Régénérer'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={uploadingBackdrop || validatingPreview}
                          onClick={() => backdropFileInputRef.current?.click()}
                          className="px-3.5 h-10 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-800 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          Changer d’image
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={validatingPreview || generatingBackdrop}
                        onClick={() => {
                          setPendingPreview(null);
                          setFactoryMessage(null);
                        }}
                        className="px-3 h-10 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 disabled:opacity-50 text-rose-700 text-xs font-bold whitespace-nowrap shrink-0"
                      >
                        Rejeter
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                  <Eye className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-bold text-slate-800">
                    Zone d’aperçu avant enregistrement ({bdDestination})
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Importez une image (Méthode A) ou entrez un prompt puis cliquez sur <strong>Générer l’aperçu</strong> (Méthode B) : le visuel s’affichera ici et vous devrez cliquer sur <strong>Valider</strong> pour l’enregistrer dans le stockage.
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Liste des Templates Personnalisés Admin avec Multi-Sélection */}
        {adminTemplates.length > 0 && (
          <div className="space-y-2.5 pt-3 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-extrabold text-indigo-950">
                Templates Complets Publiés ({adminTemplates.length}) — Visibles en tête de l’onglet Templates
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmBulkDeleteTemplates(false);
                    if (selectedTemplateIds.length === adminTemplates.length) {
                      setSelectedTemplateIds([]);
                    } else {
                      setSelectedTemplateIds(adminTemplates.map((t) => t.id));
                    }
                  }}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-700 flex items-center gap-1.5"
                >
                  {selectedTemplateIds.length === adminTemplates.length ? (
                    <CheckSquare className="w-3.5 h-3.5 text-indigo-600" />
                  ) : (
                    <Square className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  {selectedTemplateIds.length === adminTemplates.length ? 'Tout désélectionner' : 'Tout sélectionner'}
                </button>
                {selectedTemplateIds.length > 0 &&
                  (!confirmBulkDeleteTemplates ? (
                    <button
                      type="button"
                      onClick={() => setConfirmBulkDeleteTemplates(true)}
                      className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Supprimer ({selectedTemplateIds.length})
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={bulkDeletingTemplates}
                        onClick={handleBatchDeleteTemplates}
                        className="px-2.5 py-1 rounded-lg bg-rose-700 hover:bg-rose-800 disabled:opacity-50 text-white text-[11px] font-extrabold"
                      >
                        {bulkDeletingTemplates ? 'Suppression...' : `Confirmer (${selectedTemplateIds.length})`}
                      </button>
                      <button
                        type="button"
                        disabled={bulkDeletingTemplates}
                        onClick={() => setConfirmBulkDeleteTemplates(false)}
                        className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-bold text-slate-700"
                      >
                        Annuler
                      </button>
                    </>
                  ))}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {adminTemplates.map((tpl) => {
                const isSelected = selectedTemplateIds.includes(tpl.id);
                return (
                  <div
                    key={tpl.id}
                    onClick={() => {
                      setConfirmBulkDeleteTemplates(false);
                      setSelectedTemplateIds((prev) =>
                        prev.includes(tpl.id) ? prev.filter((x) => x !== tpl.id) : [...prev, tpl.id]
                      );
                    }}
                    className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs cursor-pointer transition ${
                      isSelected
                        ? 'border-rose-500 bg-rose-50/50 ring-1 ring-rose-400'
                        : 'border-indigo-200 bg-indigo-50/40 hover:border-indigo-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'bg-rose-600 border-rose-600 text-white'
                            : 'bg-white border-slate-300 text-transparent'
                        }`}
                      >
                        <Check className="w-3 h-3" />
                      </span>
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">{tpl.title}</div>
                        <div className="text-[10px] text-slate-600 font-mono truncate">
                          {tpl.aspectRatio} · {tpl.categoryLabel} · {tpl.motionConfig?.atmosphere || 'specular_sweep'} / {tpl.motionConfig?.motionIn || 'slide_up_smooth'}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteAdminTemplate(tpl.id);
                      }}
                      className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-rose-600 shrink-0"
                      title="Supprimer ce template"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Bibliothèque des Décors, Mannequins, Catalogues & Visuels uploadés avec Multi-Suppression */}
        {customBackdrops.length > 0 && (() => {
          const filteredBackdrops =
            backdropCategoryFilter === 'all'
              ? customBackdrops
              : customBackdrops.filter((bd) =>
                  backdropCategoryFilter === 'mannequin'
                    ? bd.category === 'mannequin'
                    : backdropCategoryFilter === 'catalog'
                    ? bd.category === 'catalog'
                    : bd.category !== 'mannequin' && bd.category !== 'catalog'
                );
          const allFilteredSelected =
            filteredBackdrops.length > 0 &&
            filteredBackdrops.every((bd) => selectedBackdropIds.includes(bd.id));

          return (
            <div className="space-y-3 pt-3 border-t border-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-extrabold text-slate-900 mr-1">
                    Visuels enregistrés ({filteredBackdrops.length}/{customBackdrops.length}) :
                  </span>
                  {(
                    [
                      { id: 'all', label: 'Tous' },
                      { id: 'studio', label: 'Décors Studio' },
                      { id: 'mannequin', label: 'Mannequins' },
                      { id: 'catalog', label: 'Catalogues' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setBackdropCategoryFilter(tab.id)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition ${
                        backdropCategoryFilter === tab.id
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={filteredBackdrops.length === 0}
                    onClick={() => {
                      setConfirmBulkDeleteBackdrops(false);
                      const targetIds = filteredBackdrops.map((b) => b.id);
                      if (allFilteredSelected) {
                        setSelectedBackdropIds((prev) => prev.filter((id) => !targetIds.includes(id)));
                      } else {
                        setSelectedBackdropIds((prev) => Array.from(new Set([...prev, ...targetIds])));
                      }
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-[11px] font-bold text-slate-700 flex items-center gap-1.5"
                  >
                    {allFilteredSelected ? (
                      <CheckSquare className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Square className="w-3.5 h-3.5 text-slate-400" />
                    )}
                    {allFilteredSelected ? 'Tout désélectionner' : `Tout sélectionner (${filteredBackdrops.length})`}
                  </button>

                  {selectedBackdropIds.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedBackdropIds([]);
                          setConfirmBulkDeleteBackdrops(false);
                        }}
                        className="px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-600"
                      >
                        Effacer sélection
                      </button>
                      {!confirmBulkDeleteBackdrops ? (
                        <button
                          type="button"
                          onClick={() => setConfirmBulkDeleteBackdrops(true)}
                          className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-extrabold flex items-center gap-1.5 shadow-xs"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Supprimer la sélection ({selectedBackdropIds.length})
                        </button>
                      ) : (
                        <div className="flex items-center gap-1.5 bg-rose-50 border border-rose-300 rounded-lg px-2 py-1">
                          <button
                            type="button"
                            disabled={bulkDeletingBackdrops}
                            onClick={handleBatchDeleteBackdrops}
                            className="px-2.5 py-1 rounded-md bg-rose-700 hover:bg-rose-800 disabled:opacity-50 text-white text-[11px] font-extrabold"
                          >
                            {bulkDeletingBackdrops
                              ? 'Suppression...'
                              : `Confirmer (${selectedBackdropIds.length})`}
                          </button>
                          <button
                            type="button"
                            disabled={bulkDeletingBackdrops}
                            onClick={() => setConfirmBulkDeleteBackdrops(false)}
                            className="px-2 py-1 rounded-md bg-white border border-slate-300 text-[11px] font-bold text-slate-700"
                          >
                            Annuler
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
                {filteredBackdrops.map((bd) => {
                  const isSelected = selectedBackdropIds.includes(bd.id);
                  return (
                    <div
                      key={bd.id}
                      onClick={() => {
                        setConfirmBulkDeleteBackdrops(false);
                        setSelectedBackdropIds((prev) =>
                          prev.includes(bd.id) ? prev.filter((x) => x !== bd.id) : [...prev, bd.id]
                        );
                      }}
                      className={`rounded-xl border overflow-hidden flex flex-col justify-between cursor-pointer transition-all ${
                        isSelected
                          ? 'border-rose-500 bg-rose-50/40 ring-2 ring-rose-500/25'
                          : 'border-slate-200 bg-slate-50 hover:border-slate-300'
                      }`}
                    >
                      <div
                        className="relative h-28 bg-slate-900"
                        style={
                          bd.sceneMeta?.hasAlphaBackdrop
                            ? {
                                background: `linear-gradient(155deg, ${bd.primaryColor} 0%, ${bd.secondaryColor} 100%)`,
                              }
                            : undefined
                        }
                      >
                        <img
                          src={bd.previewUrl}
                          alt={bd.label}
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmBulkDeleteBackdrops(false);
                            setSelectedBackdropIds((prev) =>
                              prev.includes(bd.id) ? prev.filter((x) => x !== bd.id) : [...prev, bd.id]
                            );
                          }}
                          title="Sélectionner pour suppression multiple"
                          className={`absolute top-1.5 left-1.5 w-6 h-6 rounded-md border flex items-center justify-center shadow-sm transition ${
                            isSelected
                              ? 'bg-rose-600 border-rose-500 text-white'
                              : 'bg-white/95 border-slate-300 text-transparent hover:border-slate-500'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-slate-950/80 text-white text-[9px] font-bold uppercase tracking-wider">
                          {bd.category}{bd.catalogLayout ? ` · ${bd.catalogLayout}` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteCustomBackdrop(bd.id);
                          }}
                          title="Supprimer ce décor"
                          className="absolute top-1.5 right-1.5 p-1 rounded bg-white/90 text-slate-600 hover:text-rose-600 shadow-xs"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="p-2.5 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 truncate">{bd.label}</div>
                          <div className="text-[10px] text-slate-500 font-mono truncate">
                            {bd.sourceEngine === 'flux_ai' ? 'FLUX IA' : 'Import Admin'} · {bd.r2Key ? 'R2' : 'BDD'} · X:{bd.anchorX}% Y:{bd.anchorY}%
                          </div>
                        </div>
                        <span
                          className="w-4 h-4 rounded-full border border-slate-300 shrink-0"
                          style={{ backgroundColor: bd.accentColor }}
                          title={`Accent ${bd.accentColor}`}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}
      </div>

      <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
        Dernière mise à jour : {new Date(config.updatedAt).toLocaleString()}
      </div>
    </div>
  );
}
