import { apiRequest } from './api.ts';

export interface UploadedMediaResult {
  id: string;
  secureUrl: string;
  publicStreamUrl?: string | null;
  visibility?: 'public' | 'private';
  resourceType: 'image' | 'video' | 'audio';
  mimeType: string;
  sizeBytes: number;
  originalBytes?: number;
  compressed?: boolean;
  savedPercent?: number;
  codec?: string;
  storedInCloudflare?: boolean;
  expiresAt?: string | null;
  storageTier?: string;
}

export interface UploadMediaOptions {
  commitMode?: 'campaign_launch' | 'ephemeral' | 'permanent';
  retentionDays?: number;
  sha256Hex?: string;
  thumbnailDataUrl?: string;
  visibility?: 'public' | 'private';
}

const MAX_PRE_COMPRESSION_BYTES = 90 * 1024 * 1024;
const MAX_UPLOAD_PAYLOAD_BYTES = 28 * 1024 * 1024;

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Impossible de lire le fichier sélectionné.'));
    reader.readAsDataURL(blob);
  });
}

function estimateDataUrlBytes(dataUrl: string): number {
  const idx = dataUrl.indexOf(',');
  const base64 = idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
  return Math.floor((base64.length * 3) / 4);
}

let cachedWebpSupport: boolean | null = null;
function supportsWebpCanvasExport(): boolean {
  if (cachedWebpSupport !== null) return cachedWebpSupport;
  try {
    const c = document.createElement('canvas');
    c.width = 2;
    c.height = 2;
    cachedWebpSupport = c.toDataURL('image/webp', 0.7).startsWith('data:image/webp');
  } catch {
    cachedWebpSupport = false;
  }
  return cachedWebpSupport;
}

/**
 * Compression automatique maximale côté navigateur des photos/images
 * en WebP adaptatif (repli JPEG) avec préservation des visages, textes et QR codes,
 * puis ré-optimisation finale côté serveur avant Cloudflare R2.
 */
async function compressImageAuto(
  file: File
): Promise<{ mimeType: string; dataUrl: string; compressed: boolean }> {
  const rawDataUrl = await readBlobAsDataUrl(file);
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml' || file.type === 'image/gif') {
    return { mimeType: file.type || 'image/webp', dataUrl: rawDataUrl, compressed: false };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const useWebp = supportsWebpCanvasExport();
      const targetMime = useWebp ? 'image/webp' : 'image/jpeg';
      const targetMaxBytes = 140 * 1024;

      const renderAt = (maxDim: number, quality: number): string | null => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const scale = Math.min(maxDim / width, maxDim / height);
          width = Math.max(1, Math.round(width * scale));
          height = Math.max(1, Math.round(height * scale));
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        if (!useWebp) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
        }

        ctx.drawImage(img, 0, 0, width, height);
        return canvas.toDataURL(targetMime, quality);
      };

      const passes: Array<[number, number]> = [
        [1280, 0.76],
        [1280, 0.64],
        [1080, 0.56],
        [960, 0.48],
      ];

      let bestDataUrl = rawDataUrl;
      let bestBytes = file.size;

      for (const [maxDim, quality] of passes) {
        const candidate = renderAt(maxDim, quality);
        if (!candidate) break;
        const candidateBytes = estimateDataUrlBytes(candidate);

        if (candidateBytes < bestBytes) {
          bestDataUrl = candidate;
          bestBytes = candidateBytes;
        }
        if (candidateBytes <= targetMaxBytes) {
          break;
        }
      }

      const usedCompressed = bestDataUrl !== rawDataUrl;
      resolve({
        mimeType: usedCompressed ? targetMime : file.type || targetMime,
        dataUrl: bestDataUrl,
        compressed: usedCompressed,
      });
    };
    img.onerror = () => resolve({ mimeType: file.type || 'image/jpeg', dataUrl: rawDataUrl, compressed: false });
    img.src = rawDataUrl;
  });
}

function dataUrlToBlob(dataUrl: string, fallbackMime: string): Blob {
  const parts = dataUrl.split(',');
  const header = parts[0] || '';
  const body = parts[1] || '';
  const mimeMatch = /data:([^;]+);base64/i.exec(header);
  const mime = mimeMatch ? mimeMatch[1] : fallbackMime;
  const binStr = atob(body);
  const len = binStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export async function compressImageBlobForStaging(
  file: File
): Promise<{ blob: Blob; mimeType: string; compressed: boolean }> {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml' || file.type === 'image/gif') {
    return { blob: file, mimeType: file.type || 'image/jpeg', compressed: false };
  }
  try {
    const res = await compressImageAuto(file);
    if (!res.compressed || !res.dataUrl.includes(',')) {
      return { blob: file, mimeType: file.type || 'image/jpeg', compressed: false };
    }
    const blob = dataUrlToBlob(res.dataUrl, res.mimeType);
    if (blob.size > 0 && blob.size < file.size) {
      return { blob, mimeType: res.mimeType, compressed: true };
    }
    return { blob: file, mimeType: file.type || 'image/jpeg', compressed: false };
  } catch {
    return { blob: file, mimeType: file.type || 'image/jpeg', compressed: false };
  }
}

function pickSupportedAudioRecorderMime(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm', 'audio/mp4'];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // ignore unsupported
    }
  }
  return null;
}

/**
 * Pré-compression navigateur pour les fichiers audio/musique lourds (WAV, FLAC, PCM)
 * avant transcodage final AAC/MP3 par FFmpeg côté serveur avant Cloudflare R2.
 */
async function compressAudioAuto(
  file: File
): Promise<{ mimeType: string; dataUrl: string; compressed: boolean }> {
  const baseMime = (file.type || 'audio/mpeg').toLowerCase().split(';')[0].trim();
  const raw = await readBlobAsDataUrl(file);
  const recorderMime = pickSupportedAudioRecorderMime();

  // Les formats déjà compressés (< 2 Mo) sont directement optimisés par FFmpeg côté serveur (beaucoup plus rapide que temps réel)
  const isUncompressedRaw = baseMime.includes('wav') || baseMime.includes('flac') || file.size > 3 * 1024 * 1024;
  if (!isUncompressedRaw || !recorderMime || file.size <= 350 * 1024) {
    return { mimeType: baseMime, dataUrl: raw, compressed: false };
  }

  const objectUrl = URL.createObjectURL(file);
  const audio = document.createElement('audio');
  audio.preload = 'auto';
  audio.crossOrigin = 'anonymous';
  audio.src = objectUrl;

  let audioCtx: AudioContext | null = null;
  let timeoutId = 0;

  const cleanup = () => {
    if (timeoutId) window.clearTimeout(timeoutId);
    try {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    } catch {}
    if (audioCtx) {
      audioCtx.close().catch(() => {});
    }
    URL.revokeObjectURL(objectUrl);
  };

  try {
    await new Promise<void>((resolve, reject) => {
      audio.onloadedmetadata = () => resolve();
      audio.onerror = () => reject(new Error('Audio illisible'));
    });

    // Pour les pistes longues (> 45s), déléguer directement à FFmpeg serveur pour éviter d'attendre la lecture 1x
    if (!Number.isFinite(audio.duration) || audio.duration > 45 || audio.duration <= 0) {
      cleanup();
      return { mimeType: baseMime, dataUrl: raw, compressed: false };
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      cleanup();
      return { mimeType: baseMime, dataUrl: raw, compressed: false };
    }

    audioCtx = new AudioCtx();
    const source = audioCtx.createMediaElementSource(audio);
    const dest = audioCtx.createMediaStreamDestination();
    source.connect(dest);

    const chunks: BlobPart[] = [];
    const recorder = new MediaRecorder(dest.stream, {
      mimeType: recorderMime,
      audioBitsPerSecond: 96_000,
    });
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const compressedBlob = await new Promise<Blob>((resolve, reject) => {
      timeoutId = window.setTimeout(() => {
        try {
          if (recorder.state !== 'inactive') recorder.stop();
        } catch {}
        reject(new Error('Délai audio dépassé'));
      }, Math.min(55_000, Math.max(12_000, audio.duration * 1400)));

      recorder.onstop = () => resolve(new Blob(chunks, { type: recorderMime.split(';')[0] }));
      recorder.onerror = () => reject(new Error('Échec compression audio'));
      audio.onended = () => {
        if (recorder.state !== 'inactive') recorder.stop();
      };

      recorder.start(250);
      audio.play().catch(reject);
    });

    cleanup();
    if (compressedBlob.size > 0 && compressedBlob.size < file.size) {
      return {
        mimeType: compressedBlob.type || 'audio/webm',
        dataUrl: await readBlobAsDataUrl(compressedBlob),
        compressed: true,
      };
    }
    return { mimeType: baseMime, dataUrl: raw, compressed: false };
  } catch {
    cleanup();
    return { mimeType: baseMime, dataUrl: raw, compressed: false };
  }
}

function pickSupportedVideoRecorderMime(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // ignore unsupported checks
    }
  }
  return null;
}

/**
 * Pré-compression automatique des vidéos côté navigateur (720p ~460 kbps)
 * puis ré-encodage FFmpeg H.264 MP4 faststart côté serveur avant Cloudflare R2.
 */
async function compressVideoAuto(
  file: File
): Promise<{ mimeType: string; dataUrl: string; compressed: boolean }> {
  const baseMime = (file.type || 'video/mp4').toLowerCase().split(';')[0].trim();
  const recorderMime = pickSupportedVideoRecorderMime();
  if (!recorderMime || file.size <= 450 * 1024) {
    const raw = await readBlobAsDataUrl(file);
    return { mimeType: baseMime, dataUrl: raw, compressed: false };
  }

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'auto';
  video.playsInline = true;
  video.crossOrigin = 'anonymous';
  video.src = objectUrl;

  let audioCtx: AudioContext | null = null;
  let rafId = 0;
  let timeoutId = 0;

  const cleanup = () => {
    if (rafId) cancelAnimationFrame(rafId);
    if (timeoutId) window.clearTimeout(timeoutId);
    try {
      video.pause();
      video.removeAttribute('src');
      video.load();
    } catch {
      // ignore cleanup errors
    }
    if (audioCtx) {
      audioCtx.close().catch(() => {});
    }
    URL.revokeObjectURL(objectUrl);
  };

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('Vidéo illisible dans le navigateur.'));
    });

    // Si la vidéo fait > 35s et < 25 Mo, laisser FFmpeg serveur la compresser sans attendre 1x temps réel
    if (Number.isFinite(video.duration) && video.duration > 35 && file.size < 25 * 1024 * 1024) {
      cleanup();
      const raw = await readBlobAsDataUrl(file);
      return { mimeType: baseMime, dataUrl: raw, compressed: false };
    }

    const maxEdge = 720;
    let width = video.videoWidth || 640;
    let height = video.videoHeight || 360;
    if (width > maxEdge || height > maxEdge) {
      const scale = Math.min(maxEdge / width, maxEdge / height);
      width = Math.round(width * scale);
      height = Math.round(height * scale);
    }
    width = Math.max(2, width & ~1);
    height = Math.max(2, height & ~1);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof canvas.captureStream !== 'function') {
      cleanup();
      const raw = await readBlobAsDataUrl(file);
      return { mimeType: baseMime, dataUrl: raw, compressed: false };
    }

    const combinedStream = canvas.captureStream(24);

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        audioCtx = new AudioCtx();
        const source = audioCtx.createMediaElementSource(video);
        const dest = audioCtx.createMediaStreamDestination();
        source.connect(dest);
        for (const track of dest.stream.getAudioTracks()) {
          combinedStream.addTrack(track);
        }
      }
    } catch {
      // Vidéo sans audio
    }

    const chunks: BlobPart[] = [];
    const recorder = new MediaRecorder(combinedStream, {
      mimeType: recorderMime,
      videoBitsPerSecond: 460_000,
      audioBitsPerSecond: 64_000,
    });

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const compressedBlob = await new Promise<Blob>((resolve, reject) => {
      const durationMs = Number.isFinite(video.duration) && video.duration > 0 ? video.duration * 1000 : 20_000;
      timeoutId = window.setTimeout(() => {
        try {
          if (recorder.state !== 'inactive') recorder.stop();
        } catch {}
        reject(new Error('Délai de compression dépassé'));
      }, Math.min(75_000, Math.max(20_000, durationMs * 1.5)));

      recorder.onstop = () => {
        resolve(new Blob(chunks, { type: recorderMime.split(';')[0] }));
      };
      recorder.onerror = () => reject(new Error('Échec de compression vidéo'));

      const drawFrame = () => {
        if (video.paused || video.ended) return;
        ctx.drawImage(video, 0, 0, width, height);
        rafId = requestAnimationFrame(drawFrame);
      };

      video.onended = () => {
        if (rafId) cancelAnimationFrame(rafId);
        if (recorder.state !== 'inactive') recorder.stop();
      };

      recorder.start(250);
      video
        .play()
        .then(() => {
          drawFrame();
        })
        .catch(() => {
          video.muted = true;
          video.play().then(drawFrame).catch(reject);
        });
    });

    cleanup();

    if (compressedBlob.size > 0 && compressedBlob.size < file.size) {
      const compressedDataUrl = await readBlobAsDataUrl(compressedBlob);
      return {
        mimeType: compressedBlob.type || 'video/webm',
        dataUrl: compressedDataUrl,
        compressed: true,
      };
    }

    const raw = await readBlobAsDataUrl(file);
    return { mimeType: baseMime, dataUrl: raw, compressed: false };
  } catch {
    cleanup();
    const raw = await readBlobAsDataUrl(file);
    return { mimeType: baseMime, dataUrl: raw, compressed: false };
  }
}

function inferResourceTypeFromFile(file: File): 'image' | 'video' | 'audio' {
  const mime = (file.type || '').toLowerCase();
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (['mp4', 'webm', 'mov', 'm4v'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac'].includes(ext)) return 'audio';
  return 'image';
}

export async function uploadMediaFile(
  file: File,
  folder: 'ads' | 'proofs' | 'users' | 'public' | 'private' | 'docs' | 'storefronts' = 'ads',
  options?: UploadMediaOptions
): Promise<UploadedMediaResult> {
  if (file.size > MAX_PRE_COMPRESSION_BYTES) {
    throw new Error('Le fichier dépasse la limite maximale de 90 Mo avant compression.');
  }

  const resourceType = inferResourceTypeFromFile(file);

  const { mimeType, dataUrl, compressed: clientCompressed } =
    resourceType === 'video'
      ? await compressVideoAuto(file)
      : resourceType === 'audio'
      ? await compressAudioAuto(file)
      : await compressImageAuto(file);

  const payloadBytes = estimateDataUrlBytes(dataUrl);
  if (payloadBytes > MAX_UPLOAD_PAYLOAD_BYTES) {
    throw new Error('Le fichier reste trop volumineux (> 28 Mo) pour être transmis à l’optimiseur serveur.');
  }

  const defaultCommitMode =
    options?.commitMode || (folder === 'ads' ? 'campaign_launch' : 'permanent');

  const uploaded = await apiRequest<UploadedMediaResult>('/api/v1/campaigns/media/upload', {
    method: 'POST',
    body: {
      fileName: file.name,
      mimeType,
      dataBase64: dataUrl,
      resourceType,
      folder,
      visibility: options?.visibility,
      commitMode: defaultCommitMode,
      retentionDays: options?.retentionDays,
      sha256Hex: options?.sha256Hex,
      thumbnailDataUrl: options?.thumbnailDataUrl,
    },
  });

  const finalBytes = Number(uploaded.sizeBytes || payloadBytes);
  const totalSavedPercent =
    file.size > 0 && finalBytes < file.size
      ? Math.max(1, Math.round(((file.size - finalBytes) / file.size) * 100))
      : Number(uploaded.savedPercent || 0);

  return {
    ...uploaded,
    originalBytes: file.size,
    compressed: Boolean(clientCompressed || uploaded.compressed || finalBytes < file.size),
    savedPercent: totalSavedPercent,
  };
}
