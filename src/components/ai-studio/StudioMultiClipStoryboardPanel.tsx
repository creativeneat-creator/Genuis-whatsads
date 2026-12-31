import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Download,
  Film,
  FlaskConical,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Loader2,
  Plus,
  Smartphone,
  Subtitles,
  Trash2,
  Upload,
  Volume2,
  Wand2,
} from 'lucide-react';
import { apiRequest, getAuthToken } from '../../lib/api.ts';
import {
  buildAutoCaptionsFromScript,
  type StudioCaptionCue,
  type StudioCaptionPosition,
  type StudioCaptionStyle,
} from '../../lib/studioCaptions.ts';
import {
  STUDIO_AB_VARIANT_PRESETS,
  type StudioAbVariantPresetId,
  type StudioExportAspectRatio,
} from '../../lib/studioExportPack.ts';
import {
  exportStoryboardLocally,
  isLocalCanvasExportSupported,
} from '../../lib/studioLocalCanvasExport.ts';

type StoryboardAspectRatio = '9:16' | '1:1' | '16:9';
type StoryboardQuality = 'preview' | 'hd';
type StoryboardTransition = 'fade' | 'dissolve' | 'slideleft' | 'smoothleft' | 'wipeleft' | 'zoomin' | 'cut';
type StoryboardFitMode = 'blur_bg' | 'cover' | 'contain';
type StoryboardMotionPreset = 'zoom_in' | 'zoom_out' | 'pan_left' | 'pan_right' | 'static';

export interface StoryboardRenderedVideo {
  id: string;
  mediaAssetId: string;
  campaignId: string | null;
  draftId: string | null;
  previewUrl: string;
  secureUrl: string;
  title: string;
  mode: string;
  aspectRatio: StoryboardAspectRatio;
  width: number;
  height: number;
  durationSec: number;
  sizeBytes: number;
  creditsSpent: number;
  expiresAt?: string;
  thumbnailPreviewDataUrl?: string | null;
}

interface LocalClipItem {
  localId: string;
  file: File;
  name: string;
  kind: 'video' | 'image';
  previewUrl: string;
  durationSec: number;
  nativeDurationSec?: number;
  trimStartSec: number;
  uploadedClipId?: string;
  uploadedAtMs?: number;
}

interface StudioMultiClipStoryboardPanelProps {
  aspectRatio: StoryboardAspectRatio;
  colorFilter: string;
  accentColor: string;
  selectedAudioTrackId: string;
  musicVolume: number;
  originalVolume?: number;
  autoDucking?: boolean;
  speed?: number;
  allowHdExport?: boolean;
  hdExtraCredits?: number;
  brandName: string;
  headline: string;
  subtitle: string;
  badgeText: string;
  priceTag: string;
  ctaLabel: string;
  ensureDraftId: () => Promise<string | null>;
  activeCampaignId?: string | null;
  activeDraftId?: string | null;
  onRenderedVideo: (video: StoryboardRenderedVideo, meta: { clipCount: number; captionCount: number }) => void;
}

const MAX_CLIPS = 8;
// Re-upload cached storyboard assets before the 15-minute server TTL expires
const UPLOAD_CACHE_SAFE_TTL_MS = 12 * 60 * 1000;

const CAPTION_STYLE_OPTIONS: Array<{ id: StudioCaptionStyle; label: string }> = [
  { id: 'karaoke_bold', label: 'Karaoké mot-à-mot' },
  { id: 'clean_pill', label: 'Pastille nette' },
  { id: 'editorial_serif', label: 'Éditorial' },
  { id: 'minimal', label: 'Minimal' },
];

const CAPTION_POSITION_OPTIONS: Array<{ id: StudioCaptionPosition; label: string }> = [
  { id: 'bottom_safe', label: 'Bas (zone sûre)' },
  { id: 'center', label: 'Centre' },
  { id: 'top_safe', label: 'Haut' },
];

const TRANSITION_OPTIONS: Array<{ id: StoryboardTransition; label: string }> = [
  { id: 'fade', label: 'Fondu fluide' },
  { id: 'dissolve', label: 'Dissolve' },
  { id: 'smoothleft', label: 'Glissement doux' },
  { id: 'slideleft', label: 'Slide rapide' },
  { id: 'wipeleft', label: 'Balayage' },
  { id: 'zoomin', label: 'Zoom transition' },
  { id: 'cut', label: 'Coupe sèche' },
];

const FIT_MODE_OPTIONS: Array<{ id: StoryboardFitMode; label: string }> = [
  { id: 'blur_bg', label: 'Fond flouté' },
  { id: 'cover', label: 'Plein écran' },
  { id: 'contain', label: 'Image entière' },
];

const MOTION_OPTIONS: Array<{ id: StoryboardMotionPreset; label: string }> = [
  { id: 'zoom_in', label: 'Zoom avant' },
  { id: 'zoom_out', label: 'Zoom arrière' },
  { id: 'pan_left', label: 'Pan gauche' },
  { id: 'pan_right', label: 'Pan droite' },
  { id: 'static', label: 'Fixe' },
];

function isSupportedImageFile(file: File): boolean {
  const t = (file.type || '').toLowerCase();
  return t === 'image/jpeg' || t === 'image/png' || t === 'image/webp' || /\.(jpe?g|png|webp)$/i.test(file.name);
}

function isSupportedVideoFile(file: File): boolean {
  const t = (file.type || '').toLowerCase();
  return t.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(file.name);
}

function readLocalVideoDuration(url: string): Promise<number | null> {
  return new Promise((resolve) => {
    const vid = document.createElement('video');
    vid.preload = 'metadata';
    vid.muted = true;
    const timer = window.setTimeout(() => {
      vid.src = '';
      resolve(null);
    }, 3500);
    vid.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const d = Number(vid.duration);
      vid.src = '';
      resolve(Number.isFinite(d) && d > 0.2 ? Number(d.toFixed(1)) : null);
    };
    vid.onerror = () => {
      window.clearTimeout(timer);
      vid.src = '';
      resolve(null);
    };
    vid.src = url;
  });
}

async function uploadRawClipFile(clip: LocalClipItem): Promise<string> {
  const token = getAuthToken();
  const headers: Record<string, string> = {
    'Content-Type': clip.file.type || (clip.kind === 'image' ? 'image/png' : 'video/mp4'),
    'X-Requested-With': 'WhatsAds-SPA',
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  const endpoint =
    clip.kind === 'image'
      ? '/api/v1/ai-studio/video-editor/storyboard-image'
      : '/api/v1/ai-studio/video-editor/source';

  const res = await fetch(endpoint, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: clip.file,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : `Échec de l’envoi de « ${clip.name} ».`);
  }
  const id = clip.kind === 'image' ? data.clipId : data.sourceId;
  if (typeof id !== 'string' || !id) {
    throw new Error(`Réponse serveur invalide pour « ${clip.name} ».`);
  }
  return id;
}

export function StudioMultiClipStoryboardPanel({
  aspectRatio,
  colorFilter,
  accentColor,
  selectedAudioTrackId,
  musicVolume,
  originalVolume = 0.9,
  autoDucking = true,
  speed = 1.0,
  allowHdExport = true,
  hdExtraCredits = 1,
  brandName,
  headline,
  subtitle,
  badgeText,
  priceTag,
  ctaLabel,
  ensureDraftId,
  activeCampaignId,
  activeDraftId,
  onRenderedVideo,
}: StudioMultiClipStoryboardPanelProps) {
  const [clips, setClips] = useState<LocalClipItem[]>([]);
  const [expanded, setExpanded] = useState(false);

  // Pro studio controls
  const [quality, setQuality] = useState<StoryboardQuality>('preview');
  const [transition, setTransition] = useState<StoryboardTransition>('fade');
  const [fitMode, setFitMode] = useState<StoryboardFitMode>('blur_bg');
  const [motionPreset, setMotionPreset] = useState<StoryboardMotionPreset>('zoom_in');
  const [keepOriginalAudio, setKeepOriginalAudio] = useState(true);
  const [enableAutoDucking, setEnableAutoDucking] = useState(autoDucking);
  const [audioFadeOut, setAudioFadeOut] = useState(true);

  const [captionsEnabled, setCaptionsEnabled] = useState(true);
  const [captionStyle, setCaptionStyle] = useState<StudioCaptionStyle>('karaoke_bold');
  const [captionPosition, setCaptionPosition] = useState<StudioCaptionPosition>('bottom_safe');
  const [scriptText, setScriptText] = useState('');
  const [captionCues, setCaptionCues] = useState<StudioCaptionCue[]>([]);
  const [busy, setBusy] = useState(false);
  const [progressLabel, setProgressLabel] = useState('');
  const [progressPct, setProgressPct] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // Multi-format pack, A/B variants & Local 0-MB browser export
  const [packMode, setPackMode] = useState<'formats' | 'ab_variants'>('formats');
  const [selectedFormats, setSelectedFormats] = useState<StudioExportAspectRatio[]>(['9:16', '1:1']);
  const [selectedVariants, setSelectedVariants] = useState<StudioAbVariantPresetId[]>(['hook_direct', 'hook_price']);
  const [packResults, setPackResults] = useState<
    Array<{
      variantId: string;
      variantLabel: string;
      shortTag: string;
      aspectRatio: StudioExportAspectRatio;
      captionCount?: number;
      video: StoryboardRenderedVideo;
    }>
  >([]);
  const [localExportResult, setLocalExportResult] = useState<{
    url: string;
    extension: 'mp4' | 'webm';
    durationSec: number;
    sizeKb: number;
    hasAudio: boolean;
  } | null>(null);
  const [localSupported] = useState<boolean>(() => isLocalCanvasExportSupported());

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const createdUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setEnableAutoDucking(autoDucking);
  }, [autoDucking]);

  useEffect(() => {
    if (!allowHdExport && quality === 'hd') {
      setQuality('preview');
    }
  }, [allowHdExport, quality]);

  useEffect(() => {
    const urls = createdUrlsRef.current;
    return () => {
      for (const u of urls) {
        URL.revokeObjectURL(u);
      }
      urls.clear();
    };
  }, []);

  const totalDurationSec = Number(
    Math.min(60, clips.reduce((acc, c) => acc + c.durationSec, 0) / Math.max(0.75, speed || 1)).toFixed(1)
  );

  const addFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);
    setNoticeMsg(null);

    const remaining = Math.max(0, MAX_CLIPS - clips.length);
    if (remaining === 0) {
      setErrorMsg(`Maximum ${MAX_CLIPS} clips autorisés par montage.`);
      return;
    }

    // Sort files alphabetically so folder imports preserve natural sequence order
    const sortedFiles = Array.from(fileList).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    );

    const incoming: LocalClipItem[] = [];
    for (let i = 0; i < sortedFiles.length && incoming.length < remaining; i++) {
      const f = sortedFiles[i];
      const isImg = isSupportedImageFile(f);
      const isVid = !isImg && isSupportedVideoFile(f);
      if (!isImg && !isVid) continue;
      if (isImg && f.size > 15 * 1024 * 1024) continue;
      if (isVid && f.size > 90 * 1024 * 1024) continue;

      const url = URL.createObjectURL(f);
      createdUrlsRef.current.add(url);
      incoming.push({
        localId: `${Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}`,
        file: f,
        name: f.name,
        kind: isImg ? 'image' : 'video',
        previewUrl: url,
        durationSec: isImg ? 3 : 4,
        trimStartSec: 0,
      });
    }

    if (incoming.length === 0) {
      setErrorMsg('Aucun média compatible trouvé (JPG, PNG, WebP max 15 Mo ou MP4/MOV/WebM max 90 Mo).');
      return;
    }

    setClips((prev) => [...prev, ...incoming]);
    setExpanded(true);
    setNoticeMsg(`${incoming.length} clip(s) ajouté(s) en aperçu local (0 Mo envoyé tant que vous n’exportez pas).`);

    // Detect real metadata duration asynchronously for each imported video
    for (const item of incoming) {
      if (item.kind !== 'video') continue;
      void readLocalVideoDuration(item.previewUrl).then((realDur) => {
        if (!realDur) return;
        const clamped = Math.max(1, Math.min(15, realDur));
        setClips((prev) =>
          prev.map((c) =>
            c.localId === item.localId
              ? { ...c, nativeDurationSec: realDur, durationSec: clamped }
              : c
          )
        );
      });
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    addFiles(e.target.files);
    e.target.value = '';
  };

  const removeClip = (localId: string) => {
    setClips((prev) => {
      const target = prev.find((c) => c.localId === localId);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
        createdUrlsRef.current.delete(target.previewUrl);
      }
      return prev.filter((c) => c.localId !== localId);
    });
  };

  const moveClip = (index: number, delta: -1 | 1) => {
    setClips((prev) => {
      const nextIdx = index + delta;
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const updateClipField = (localId: string, patch: Partial<Pick<LocalClipItem, 'durationSec' | 'trimStartSec'>>) => {
    setClips((prev) =>
      prev.map((c) =>
        c.localId === localId
          ? {
              ...c,
              ...(patch.durationSec !== undefined
                ? { durationSec: Math.max(1.0, Math.min(15.0, Number(patch.durationSec) || 3)) }
                : {}),
              ...(patch.trimStartSec !== undefined
                ? { trimStartSec: Math.max(0, Number(patch.trimStartSec) || 0) }
                : {}),
            }
          : c
      )
    );
  };

  const resolveFinalCues = (): StudioCaptionCue[] => {
    if (!captionsEnabled) return [];
    if (captionCues.length > 0) return captionCues;
    if (scriptText.trim()) {
      return buildAutoCaptionsFromScript({
        scriptText,
        badgeText,
        headline,
        subtitle,
        priceTag,
        ctaLabel,
        totalDurationSec: Math.max(4, totalDurationSec),
      });
    }
    return [];
  };

  const handleGenerateCaptions = () => {
    const dur = Math.max(4, totalDurationSec || 12);
    const cues = buildAutoCaptionsFromScript({
      scriptText,
      badgeText,
      headline,
      subtitle,
      priceTag,
      ctaLabel,
      totalDurationSec: dur,
    });
    setCaptionCues(cues);
    setCaptionsEnabled(true);
    setNoticeMsg(`${cues.length} sous-titre(s) karaoké mot-à-mot calé(s) sur ${dur.toFixed(1)} s.`);
  };

  const ensureUploadedClips = async () => {
    const now = Date.now();
    const nextClips = [...clips];
    const payloadClips: Array<{
      clipId: string;
      kind: 'video' | 'image';
      durationSec: number;
      trimStartSec?: number;
    }> = [];

    for (let i = 0; i < nextClips.length; i++) {
      const item = nextClips[i];
      const isFresh =
        Boolean(item.uploadedClipId) &&
        Boolean(item.uploadedAtMs) &&
        now - (item.uploadedAtMs || 0) < UPLOAD_CACHE_SAFE_TTL_MS;

      let serverClipId = isFresh ? item.uploadedClipId : undefined;
      if (!serverClipId) {
        setProgressLabel(`Envoi sécurisé du clip ${i + 1}/${nextClips.length}...`);
        setProgressPct(Math.round(((i + 0.5) / nextClips.length) * 30));
        serverClipId = await uploadRawClipFile(item);
        nextClips[i] = { ...item, uploadedClipId: serverClipId, uploadedAtMs: Date.now() };
      }
      payloadClips.push({
        clipId: serverClipId,
        kind: item.kind,
        durationSec: item.durationSec,
        trimStartSec: item.kind === 'video' ? item.trimStartSec : undefined,
      });
    }
    setClips(nextClips);
    return payloadClips;
  };

  const handleRenderStoryboard = async () => {
    if (clips.length === 0) {
      setErrorMsg('Ajoutez au moins une photo ou vidéo pour assembler le storyboard.');
      return;
    }
    setErrorMsg(null);
    setNoticeMsg(null);
    setBusy(true);
    setProgressPct(5);

    try {
      setProgressLabel('Vérification du brouillon...');
      const resolvedDraftId = activeCampaignId ? activeDraftId || null : await ensureDraftId();
      if (!activeCampaignId && !resolvedDraftId) {
        throw new Error('Créez ou sélectionnez un brouillon de campagne avant d’assembler.');
      }

      const payloadClips = await ensureUploadedClips();
      const finalCues = resolveFinalCues();

      setProgressLabel(
        quality === 'hd'
          ? 'Rendu Full HD 1080p, transitions & sous-titres ASS...'
          : 'Assemblage vidéo, transitions & sous-titres karaoké...'
      );
      setProgressPct(60);

      const res = await apiRequest<{
        video: StoryboardRenderedVideo;
        clipCount: number;
        captionCount: number;
      }>('/api/v1/ai-studio/video-editor/storyboard-render', {
        method: 'POST',
        body: {
          campaignId: activeCampaignId || undefined,
          draftId: resolvedDraftId || undefined,
          deferPermanentStorage: !activeCampaignId,
          clips: payloadClips,
          aspectRatio,
          quality,
          transition,
          fitMode,
          motionPreset,
          speed,
          colorFilter,
          accentColor,
          keepOriginalAudio,
          originalVolume,
          autoDucking: enableAutoDucking,
          audioFadeOut,
          audioTrackId: selectedAudioTrackId || undefined,
          musicVolume,
          captionsEnabled: captionsEnabled && finalCues.length > 0,
          captionStyle,
          captionPosition,
          captionCues: finalCues,
          brandName: brandName.trim() || undefined,
          title: brandName.trim() ? `${brandName.trim()} · Storyboard` : 'Storyboard Multi-Clips',
        },
      });

      setProgressPct(100);
      setNoticeMsg(
        `Storyboard assemblé (${res.clipCount} clip${res.clipCount > 1 ? 's' : ''} · ${res.video.durationSec}s · ${res.video.width}×${res.video.height}${
          res.captionCount > 0 ? ` · ${res.captionCount} sous-titres ASS` : ''
        }).`
      );
      onRenderedVideo(res.video, { clipCount: res.clipCount, captionCount: res.captionCount });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors de l’assemblage multi-clips.');
    } finally {
      setBusy(false);
      setProgressLabel('');
      setProgressPct(null);
    }
  };

  const toggleFormat = (ratio: StudioExportAspectRatio) => {
    setSelectedFormats((prev) => {
      if (prev.includes(ratio)) {
        return prev.length > 1 ? prev.filter((r) => r !== ratio) : prev;
      }
      return [...prev, ratio].slice(0, 3);
    });
  };

  const toggleVariant = (id: StudioAbVariantPresetId) => {
    setSelectedVariants((prev) => {
      if (prev.includes(id)) {
        return prev.length > 1 ? prev.filter((v) => v !== id) : prev;
      }
      return [...prev, id].slice(0, 3);
    });
  };

  const handleExportPack = async () => {
    if (clips.length === 0) {
      setErrorMsg('Ajoutez au moins une photo ou vidéo pour générer le pack.');
      return;
    }
    setErrorMsg(null);
    setNoticeMsg(null);
    setBusy(true);
    setProgressPct(5);

    try {
      setProgressLabel('Vérification du brouillon...');
      const resolvedDraftId = activeCampaignId ? activeDraftId || null : await ensureDraftId();
      if (!activeCampaignId && !resolvedDraftId) {
        throw new Error('Créez ou sélectionnez un brouillon de campagne avant de lancer le pack.');
      }

      const payloadClips = await ensureUploadedClips();
      const finalCues = resolveFinalCues();

      setProgressLabel('Démarrage de la file de rendu asynchrone...');
      setProgressPct(35);

      const startRes = await apiRequest<{
        jobId?: string;
        packId: string;
        mode: 'formats' | 'ab_variants';
        status?: 'processing' | 'completed' | 'failed';
        items?: Array<{
          variantId: string;
          variantLabel: string;
          shortTag: string;
          aspectRatio: StudioExportAspectRatio;
          captionCount?: number;
          video: StoryboardRenderedVideo;
        }>;
      }>('/api/v1/ai-studio/video-editor/export-pack', {
        method: 'POST',
        body: {
          async: true,
          campaignId: activeCampaignId || undefined,
          draftId: resolvedDraftId || undefined,
          deferPermanentStorage: !activeCampaignId,
          clips: payloadClips,
          mode: packMode,
          primaryAspectRatio: aspectRatio,
          formats: selectedFormats,
          variantIds: selectedVariants,
          quality,
          transition,
          fitMode,
          motionPreset,
          speed,
          colorFilter,
          accentColor,
          keepOriginalAudio,
          originalVolume,
          autoDucking: enableAutoDucking,
          audioFadeOut,
          audioTrackId: selectedAudioTrackId || undefined,
          musicVolume,
          captionsEnabled: captionsEnabled && finalCues.length > 0,
          captionStyle,
          captionPosition,
          captionCues: finalCues,
          brandName: brandName.trim() || undefined,
          headline: headline.trim() || undefined,
          priceTag: priceTag.trim() || undefined,
        },
      });

      let finalItems = startRes.items || [];
      if (startRes.jobId && startRes.status === 'processing') {
        const deadline = Date.now() + 8 * 60 * 1000;
        while (Date.now() < deadline) {
          await new Promise((r) => window.setTimeout(r, 2000));
          const poll = await apiRequest<{
            status: 'processing' | 'completed' | 'failed';
            progressPct: number;
            stageLabel: string;
            items: typeof finalItems;
            error?: string | null;
          }>(`/api/v1/ai-studio/video-editor/export-pack/jobs/${startRes.jobId}`);

          setProgressLabel(poll.stageLabel || 'Rendu en cours...');
          setProgressPct(Math.max(35, poll.progressPct || 40));

          if (poll.status === 'completed') {
            finalItems = poll.items || [];
            break;
          }
          if (poll.status === 'failed') {
            throw new Error(poll.error || 'Échec de génération du pack.');
          }
        }
      }

      if (finalItems.length === 0) {
        throw new Error('Le rendu du pack a pris trop de temps. Réessayez avec moins de formats.');
      }

      setPackResults(finalItems);
      onRenderedVideo(finalItems[0].video, {
        clipCount: clips.length,
        captionCount: finalItems[0].captionCount ?? finalCues.length,
      });
      setProgressPct(100);
      setNoticeMsg(
        `${finalItems.length} vidéo(s) générée(s) en tâche de fond (${finalItems.map((it) => it.shortTag).join(' · ')}). Cliquez une carte ci-dessous pour prévisualiser.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors de la génération du pack.');
    } finally {
      setBusy(false);
      setProgressLabel('');
      setProgressPct(null);
    }
  };

  const handleLocalExport = async () => {
    if (clips.length === 0) {
      setErrorMsg('Ajoutez au moins une photo ou vidéo pour tester l’export local.');
      return;
    }
    setErrorMsg(null);
    setNoticeMsg(null);
    setBusy(true);
    setProgressPct(0);
    setProgressLabel('Montage local dans votre navigateur (0 %) — 0 Mo serveur...');

    try {
      const finalCues = resolveFinalCues();
      const result = await exportStoryboardLocally({
        clips: clips.map((c) => ({
          kind: c.kind,
          previewUrl: c.previewUrl,
          durationSec: c.durationSec,
          trimStartSec: c.trimStartSec,
        })),
        aspectRatio,
        quality,
        fitMode,
        enableCrossfade: transition !== 'cut',
        keepOriginalAudio,
        colorFilter,
        accentColor,
        captionsEnabled: captionsEnabled && finalCues.length > 0,
        captionStyle,
        captionPosition,
        captionCues: finalCues,
        onProgress: (pct) => {
          setProgressPct(pct);
          setProgressLabel(`Montage local (${pct} %) — 0 Mo envoyé au serveur...`);
        },
      });

      if (localExportResult) {
        URL.revokeObjectURL(localExportResult.url);
        createdUrlsRef.current.delete(localExportResult.url);
      }
      const nextUrl = URL.createObjectURL(result.blob);
      createdUrlsRef.current.add(nextUrl);
      setLocalExportResult({
        url: nextUrl,
        extension: result.extension,
        durationSec: result.durationSec,
        sizeKb: Math.max(1, Math.round(result.blob.size / 1024)),
        hasAudio: result.hasAudio,
      });
      setNoticeMsg(
        `Aperçu local prêt (${result.width}×${result.height} · ${result.durationSec}s · ${Math.max(
          1,
          Math.round(result.blob.size / 1024)
        )} Ko${result.hasAudio ? ' · avec audio' : ''} · 0 Mo serveur).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Montage local impossible sur ce navigateur.');
    } finally {
      setBusy(false);
      setProgressLabel('');
      setProgressPct(null);
    }
  };

  return (
    <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/70 bg-gradient-to-br from-indigo-50/70 via-white to-emerald-50/50 dark:from-indigo-950/30 dark:via-slate-900 dark:to-emerald-950/20 p-3 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h4 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            Storyboard Multi-Clips & Sous-titres Karaoké Pro
          </h4>
          <p className="text-[10px] text-slate-600 dark:text-slate-400 mt-0.5">
            Full HD 1080p, transitions xfade, audio original + auto-ducking & sous-titres ASS mot-à-mot illimités.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300 hover:underline shrink-0"
        >
          {expanded ? 'Réduire' : 'Ouvrir'}
        </button>
      </div>

      {/* Hidden inputs for multi-file and desktop folder import */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="video/mp4,video/webm,video/quicktime,image/jpeg,image/png,image/webp"
        onChange={handleFileChange}
        className="hidden"
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        onChange={handleFileChange}
        className="hidden"
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
      />

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy || clips.length >= MAX_CLIPS}
          onClick={() => fileInputRef.current?.click()}
          className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg border border-dashed border-indigo-400 dark:border-indigo-700 bg-white/80 dark:bg-slate-800/80 hover:bg-indigo-50 text-[11px] font-bold text-indigo-800 dark:text-indigo-200 flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          <Plus className="w-3.5 h-3.5" />
          Ajouter photos / vidéos ({clips.length}/{MAX_CLIPS})
        </button>
        <button
          type="button"
          disabled={busy || clips.length >= MAX_CLIPS}
          onClick={() => folderInputRef.current?.click()}
          className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-800/80 hover:bg-slate-50 text-[11px] font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 disabled:opacity-50"
          title="Importer un dossier complet depuis un ordinateur (trié par nom)"
        >
          <FolderOpen className="w-3.5 h-3.5 text-slate-500" />
          Dossier
        </button>
      </div>

      {expanded && (
        <div className="space-y-3 pt-1">
          {/* Clips list */}
          {clips.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                <span>Séquence ({clips.length} clip{clips.length > 1 ? 's' : ''})</span>
                <span className="font-mono text-indigo-700 dark:text-indigo-300">
                  Total ~ {totalDurationSec} s · {aspectRatio}{speed !== 1 ? ` · ${speed}x` : ''}
                </span>
              </div>
              <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                {clips.map((clip, idx) => (
                  <div
                    key={clip.localId}
                    className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1.5"
                  >
                    <div className="w-11 h-11 rounded-md overflow-hidden bg-slate-100 dark:bg-slate-800 shrink-0 relative">
                      {clip.kind === 'image' ? (
                        <img src={clip.previewUrl} alt={clip.name} className="w-full h-full object-cover" />
                      ) : (
                        <video src={clip.previewUrl} muted playsInline className="w-full h-full object-cover" />
                      )}
                      <span className="absolute bottom-0 right-0 px-1 py-0.2 bg-black/70 text-white text-[8px] font-bold uppercase flex items-center gap-0.5">
                        {clip.kind === 'image' ? <ImageIcon className="w-2 h-2" /> : <Film className="w-2 h-2" />}
                        {idx + 1}
                      </span>
                    </div>

                    <div className="flex-1 min-w-0 space-y-1">
                      <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                        {clip.name}
                        {clip.nativeDurationSec ? (
                          <span className="ml-1 text-[9px] font-mono text-slate-400">
                            ({clip.nativeDurationSec}s)
                          </span>
                        ) : null}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-600 dark:text-slate-400">
                        <label className="flex items-center gap-1">
                          Durée
                          <input
                            type="number"
                            min={1}
                            max={15}
                            step={0.5}
                            value={clip.durationSec}
                            onChange={(e) => updateClipField(clip.localId, { durationSec: Number(e.target.value) })}
                            className="w-12 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1 py-0.5 text-[10px] font-mono text-slate-900 dark:text-white"
                          />
                          s
                        </label>
                        {clip.kind === 'video' && (
                          <label className="flex items-center gap-1">
                            Début
                            <input
                              type="number"
                              min={0}
                              max={60}
                              step={0.5}
                              value={clip.trimStartSec}
                              onChange={(e) => updateClipField(clip.localId, { trimStartSec: Number(e.target.value) })}
                              className="w-12 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1 py-0.5 text-[10px] font-mono text-slate-900 dark:text-white"
                            />
                            s
                          </label>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0 || busy}
                        onClick={() => moveClip(idx, -1)}
                        className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30"
                        aria-label="Monter le clip"
                      >
                        <ArrowUp className="w-3 h-3 text-slate-600 dark:text-slate-300" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === clips.length - 1 || busy}
                        onClick={() => moveClip(idx, 1)}
                        className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30"
                        aria-label="Descendre le clip"
                      >
                        <ArrowDown className="w-3 h-3 text-slate-600 dark:text-slate-300" />
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => removeClip(clip.localId)}
                      className="p-1.5 rounded hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 disabled:opacity-40"
                      aria-label="Retirer ce clip"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Pro Render Settings (Quality, Transition, FitMode, Motion, Audio) */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-900/70 p-2.5 space-y-2">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-400 space-y-1">
                <span>Qualité</span>
                <select
                  value={quality}
                  onChange={(e) => setQuality(e.target.value === 'hd' ? 'hd' : 'preview')}
                  className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[10px] font-bold text-slate-800 dark:text-slate-100"
                >
                  <option value="preview">Rapide (576p/720p)</option>
                  {allowHdExport && (
                    <option value="hd">
                      Full HD 1080p {hdExtraCredits > 0 ? `(+${hdExtraCredits} cr.)` : '(inclus)'}
                    </option>
                  )}
                </select>
              </label>

              <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-400 space-y-1">
                <span>Transition</span>
                <select
                  value={transition}
                  onChange={(e) => setTransition(e.target.value as StoryboardTransition)}
                  className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[10px] font-semibold text-slate-800 dark:text-slate-100"
                >
                  {TRANSITION_OPTIONS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-400 space-y-1">
                <span>Cadrage</span>
                <select
                  value={fitMode}
                  onChange={(e) => setFitMode(e.target.value as StoryboardFitMode)}
                  className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[10px] font-semibold text-slate-800 dark:text-slate-100"
                >
                  {FIT_MODE_OPTIONS.map((fm) => (
                    <option key={fm.id} value={fm.id}>
                      {fm.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-400 space-y-1">
                <span>Mouvement photo</span>
                <select
                  value={motionPreset}
                  onChange={(e) => setMotionPreset(e.target.value as StoryboardMotionPreset)}
                  className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[10px] font-semibold text-slate-800 dark:text-slate-100"
                >
                  {MOTION_OPTIONS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[10px] font-semibold text-slate-700 dark:text-slate-300 pt-0.5">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={keepOriginalAudio}
                  onChange={(e) => setKeepOriginalAudio(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600"
                />
                <Volume2 className="w-3 h-3 text-indigo-600" />
                Garder l’audio des vidéos
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableAutoDucking}
                  onChange={(e) => setEnableAutoDucking(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600"
                />
                Auto-ducking musique
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={audioFadeOut}
                  onChange={(e) => setAudioFadeOut(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600"
                />
                Fondu sonore fin
              </label>
            </div>
          </div>

          {/* Karaoke Captions Section */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-900/70 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800 dark:text-slate-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={captionsEnabled}
                  onChange={(e) => setCaptionsEnabled(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600"
                />
                <Subtitles className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                Sous-titres Karaoké ASS (illimités)
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={handleGenerateCaptions}
                className="px-2 py-1 rounded-md bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-[10px] font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 flex items-center gap-1"
              >
                <Wand2 className="w-3 h-3" />
                Générer depuis mon offre
              </button>
            </div>

            {captionsEnabled && (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-400 space-y-1">
                    <span>Style</span>
                    <select
                      value={captionStyle}
                      onChange={(e) => setCaptionStyle(e.target.value as StudioCaptionStyle)}
                      className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-800 dark:text-slate-100"
                    >
                      {CAPTION_STYLE_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-400 space-y-1">
                    <span>Position</span>
                    <select
                      value={captionPosition}
                      onChange={(e) => setCaptionPosition(e.target.value as StudioCaptionPosition)}
                      className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-800 dark:text-slate-100"
                    >
                      {CAPTION_POSITION_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <textarea
                  rows={2}
                  value={scriptText}
                  onChange={(e) => setScriptText(e.target.value)}
                  placeholder="Écrivez vos phrases (une par ligne ou séparées par des points). Laissez vide pour reprendre automatiquement le titre, prix et CTA de votre offre."
                  className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1.5 text-[11px] text-slate-900 dark:text-white resize-none"
                />

                {captionCues.length > 0 && (
                  <div className="space-y-1 max-h-28 overflow-y-auto pr-0.5">
                    {captionCues.map((cue) => (
                      <div
                        key={cue.id}
                        className="flex items-center gap-2 text-[10px] rounded bg-slate-50 dark:bg-slate-800/80 px-2 py-1 border border-slate-100 dark:border-slate-700"
                      >
                        <span className="font-mono text-indigo-700 dark:text-indigo-300 shrink-0">
                          {cue.startSec.toFixed(1)}–{cue.endSec.toFixed(1)}s
                        </span>
                        <span className="text-slate-700 dark:text-slate-200 truncate">{cue.text}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {progressPct !== null && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] font-semibold text-indigo-800 dark:text-indigo-200">
                <span>{progressLabel}</span>
                <span className="font-mono">{progressPct}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-indigo-100 dark:bg-indigo-950 overflow-hidden">
                <div
                  className="h-full bg-indigo-600 transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.max(4, progressPct))}%` }}
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-lg px-2.5 py-1.5">
              {errorMsg}
            </p>
          )}
          {noticeMsg && (
            <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg px-2.5 py-1.5">
              {noticeMsg}
            </p>
          )}

          <button
            type="button"
            disabled={busy || clips.length === 0}
            onClick={handleRenderStoryboard}
            className="w-full min-h-[40px] rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-400 text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-sm transition-colors"
          >
            {busy ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                {progressLabel || 'Assemblage en cours...'}
              </>
            ) : (
              <>
                <Upload className="w-4 h-4" />
                Assembler & Exporter en MP4 {quality === 'hd' ? '1080p HD' : ''} ({clips.length} clip{clips.length > 1 ? 's' : ''})
              </>
            )}
          </button>

          {/* Multi-Format Pack, A/B Variants & Upgraded 0-MB Local Browser Export */}
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/50 dark:bg-emerald-950/20 p-2.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                <LayoutGrid className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                Pack Multi-Format & Variantes A/B (Asynchrone)
              </span>
              <div className="flex rounded-md border border-emerald-200 dark:border-emerald-800 overflow-hidden text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => setPackMode('formats')}
                  className={`px-2 py-0.5 ${
                    packMode === 'formats'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  Multi-formats
                </button>
                <button
                  type="button"
                  onClick={() => setPackMode('ab_variants')}
                  className={`px-2 py-0.5 flex items-center gap-1 ${
                    packMode === 'ab_variants'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <FlaskConical className="w-3 h-3" />
                  A/B
                </button>
              </div>
            </div>

            {packMode === 'formats' ? (
              <div className="flex flex-wrap gap-1.5">
                {(['9:16', '1:1', '16:9'] as StudioExportAspectRatio[]).map((ratio) => {
                  const active = selectedFormats.includes(ratio);
                  return (
                    <button
                      key={ratio}
                      type="button"
                      disabled={busy}
                      onClick={() => toggleFormat(ratio)}
                      className={`px-2.5 py-1 rounded-md border text-[10px] font-bold transition-colors ${
                        active
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {ratio === '9:16' ? '9:16 Statut' : ratio === '1:1' ? '1:1 Carré' : '16:9 Web'}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {STUDIO_AB_VARIANT_PRESETS.map((preset) => {
                  const active = selectedVariants.includes(preset.id);
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={busy}
                      onClick={() => toggleVariant(preset.id)}
                      className={`px-2.5 py-1 rounded-md border text-[10px] font-bold transition-colors ${
                        active
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {preset.shortTag}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || clips.length === 0}
                onClick={handleExportPack}
                className="flex-1 min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 text-white text-[11px] font-extrabold flex items-center justify-center gap-1.5"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                {packMode === 'ab_variants'
                  ? `Générer ${selectedVariants.length} variante(s) A/B`
                  : `Exporter ${selectedFormats.length} format(s) en 1 clic`}
              </button>

              {localSupported && (
                <button
                  type="button"
                  disabled={busy || clips.length === 0}
                  onClick={handleLocalExport}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-50 text-[11px] font-bold text-slate-800 dark:text-slate-100 flex items-center justify-center gap-1 disabled:opacity-50"
                  title="Assemble vos clips locaux directement sur votre appareil avec audio et fondu (0 Mo serveur)"
                >
                  <Smartphone className="w-3.5 h-3.5 text-emerald-600" />
                  Local 0 Mo
                </button>
              )}
            </div>

            {packResults.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 pt-1">
                {packResults.map((item) => (
                  <button
                    key={item.video.id}
                    type="button"
                    onClick={() =>
                      onRenderedVideo(item.video, {
                        clipCount: clips.length,
                        captionCount: item.captionCount ?? resolveFinalCues().length,
                      })
                    }
                    className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-slate-900 p-1.5 text-left hover:border-emerald-500 transition-colors"
                  >
                    {item.video.thumbnailPreviewDataUrl ? (
                      <img
                        src={item.video.thumbnailPreviewDataUrl}
                        alt={item.shortTag}
                        className="w-full h-16 object-cover rounded mb-1"
                      />
                    ) : (
                      <div className="w-full h-16 rounded bg-slate-100 dark:bg-slate-800 flex items-center justify-center mb-1">
                        <Film className="w-4 h-4 text-slate-400" />
                      </div>
                    )}
                    <p className="text-[10px] font-extrabold text-slate-900 dark:text-white truncate">
                      {item.shortTag}
                    </p>
                    <p className="text-[9px] text-slate-500 font-mono">
                      {item.aspectRatio} · {item.video.durationSec}s
                    </p>
                  </button>
                ))}
              </div>
            )}

            {localExportResult && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 space-y-1.5">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-bold text-slate-800 dark:text-slate-100">
                    Aperçu local ({localExportResult.durationSec}s · {localExportResult.sizeKb} Ko
                    {localExportResult.hasAudio ? ' · audio' : ''} · 0 Mo serveur)
                  </span>
                  <a
                    href={localExportResult.url}
                    download={`whatsads-local-${aspectRatio.replace(':', 'x')}.${localExportResult.extension}`}
                    className="font-bold text-emerald-700 dark:text-emerald-400 hover:underline flex items-center gap-1"
                  >
                    <Download className="w-3 h-3" />
                    Enregistrer
                  </a>
                </div>
                <video
                  src={localExportResult.url}
                  controls
                  playsInline
                  className="w-full max-h-44 rounded bg-black"
                />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
