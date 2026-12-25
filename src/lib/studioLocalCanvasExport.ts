import {
  splitCueIntoKaraokeSlices,
  type StudioCaptionCue,
  type StudioCaptionPosition,
  type StudioCaptionStyle,
} from './studioCaptions.ts';
import type { StudioExportAspectRatio } from './studioExportPack.ts';

export interface LocalCanvasClip {
  kind: 'image' | 'video';
  previewUrl: string;
  durationSec: number;
  trimStartSec?: number;
}

export interface LocalCanvasExportResult {
  blob: Blob;
  mimeType: string;
  width: number;
  height: number;
  durationSec: number;
  extension: 'mp4' | 'webm';
}

export function isLocalCanvasExportSupported(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (typeof MediaRecorder === 'undefined') return false;
  const canvas = document.createElement('canvas');
  return typeof canvas.captureStream === 'function';
}

export function pickSupportedLocalMimeType(): { mimeType: string; extension: 'mp4' | 'webm' } | null {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return null;
  }
  const candidates: Array<{ mimeType: string; extension: 'mp4' | 'webm' }> = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E', extension: 'mp4' },
    { mimeType: 'video/mp4', extension: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp8', extension: 'webm' },
    { mimeType: 'video/webm', extension: 'webm' },
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
    } catch {
      // Try next codec
    }
  }
  return null;
}

function getLocalDimensions(ratio: StudioExportAspectRatio): { width: number; height: number } {
  if (ratio === '1:1') return { width: 540, height: 540 };
  if (ratio === '16:9') return { width: 768, height: 432 };
  return { width: 432, height: 768 };
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Impossible de lire une image pour l’export local.'));
    img.src = src;
  });
}

function loadVideoElement(src: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const vid = document.createElement('video');
    vid.muted = true;
    vid.playsInline = true;
    vid.crossOrigin = 'anonymous';
    vid.preload = 'auto';
    vid.onloadeddata = () => resolve(vid);
    vid.onerror = () => reject(new Error('Impossible de lire un clip vidéo pour l’export local.'));
    vid.src = src;
  });
}

function drawCoverWithZoom(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLVideoElement,
  srcW: number,
  srcH: number,
  canvasW: number,
  canvasH: number,
  zoom: number
) {
  if (srcW <= 0 || srcH <= 0) return;
  const scale = Math.max(canvasW / srcW, canvasH / srcH) * zoom;
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  const dx = (canvasW - drawW) / 2;
  const dy = (canvasH - drawH) / 2;
  ctx.drawImage(source, dx, dy, drawW, drawH);
}

function applyCanvasColorTint(ctx: CanvasRenderingContext2D, w: number, h: number, colorFilter: string) {
  if (colorFilter === 'cinema_warm') {
    ctx.fillStyle = 'rgba(245, 158, 11, 0.08)';
    ctx.fillRect(0, 0, w, h);
  } else if (colorFilter === 'luxury_gold') {
    ctx.fillStyle = 'rgba(217, 119, 6, 0.1)';
    ctx.fillRect(0, 0, w, h);
  } else if (colorFilter === 'fresh_teal') {
    ctx.fillStyle = 'rgba(20, 184, 166, 0.09)';
    ctx.fillRect(0, 0, w, h);
  } else if (colorFilter === 'bw_noir') {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
    ctx.fillRect(0, 0, w, h);
  }
}

function drawCaptionOnCanvas(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  tSec: number;
  cues: StudioCaptionCue[];
  style: StudioCaptionStyle;
  position: StudioCaptionPosition;
  accentColor: string;
}) {
  const { ctx, width, height, tSec, cues, style, position, accentColor } = params;
  const activeCue = cues.find((c) => tSec >= c.startSec && tSec <= c.endSec);
  if (!activeCue) return;

  const slices = splitCueIntoKaraokeSlices(activeCue);
  const activeSlice =
    slices.find((s) => tSec >= s.startSec && tSec <= s.endSec) || slices[slices.length - 1];
  if (!activeSlice || activeSlice.words.length === 0) return;

  const fontSize = Math.round(Math.max(18, Math.min(30, width * 0.056)));
  const family = style === 'editorial_serif' ? 'Georgia, serif' : 'system-ui, -apple-system, sans-serif';
  ctx.font = `800 ${fontSize}px ${family}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  // Greedy line wrap into max 2 lines
  const maxWidth = width * 0.84;
  const lines: Array<{ words: Array<{ word: string; idx: number }>; lineWidth: number }> = [];
  let cur: Array<{ word: string; idx: number }> = [];
  let curWidth = 0;
  const spaceW = ctx.measureText(' ').width;

  activeSlice.words.forEach((word, idx) => {
    const ww = ctx.measureText(word).width;
    const nextW = cur.length > 0 ? curWidth + spaceW + ww : ww;
    if (cur.length > 0 && nextW > maxWidth && lines.length < 1) {
      lines.push({ words: cur, lineWidth: curWidth });
      cur = [{ word, idx }];
      curWidth = ww;
    } else {
      cur.push({ word, idx });
      curWidth = nextW;
    }
  });
  if (cur.length > 0) lines.push({ words: cur, lineWidth: curWidth });

  const lineHeight = fontSize * 1.3;
  const blockH = lines.length * lineHeight + 18;
  const blockW = Math.min(width * 0.9, Math.max(...lines.map((l) => l.lineWidth)) + 28);
  const boxX = (width - blockW) / 2;
  const boxY =
    position === 'top_safe'
      ? height * 0.14
      : position === 'center'
      ? (height - blockH) / 2
      : height * 0.74 - blockH / 2;

  if (style !== 'minimal') {
    ctx.fillStyle = style === 'editorial_serif' ? 'rgba(15, 23, 42, 0.72)' : 'rgba(9, 13, 22, 0.82)';
    const r = style === 'clean_pill' ? 18 : 12;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, blockW, blockH, r);
    ctx.fill();
  }

  const safeAccent = /^#[0-9a-fA-F]{6}$/.test(accentColor) ? accentColor : '#facc15';
  lines.forEach((line, li) => {
    let x = (width - line.lineWidth) / 2;
    const y = boxY + 9 + lineHeight * (li + 0.5);
    line.words.forEach((wObj, wi) => {
      if (wi > 0) x += spaceW;
      const isActive =
        style === 'karaoke_bold' &&
        wObj.idx >= activeSlice.activeWordStart &&
        wObj.idx <= activeSlice.activeWordEnd;
      ctx.lineWidth = style === 'minimal' ? 4 : 2;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(wObj.word, x, y);
      ctx.fillStyle = isActive ? safeAccent : '#ffffff';
      ctx.fillText(wObj.word, x, y);
      x += ctx.measureText(wObj.word).width;
    });
  });
}

/**
 * Renders a storyboard video directly inside the user's browser (0 MB sent to Render).
 */
export async function exportStoryboardLocally(params: {
  clips: LocalCanvasClip[];
  aspectRatio: StudioExportAspectRatio;
  colorFilter: string;
  accentColor: string;
  captionsEnabled: boolean;
  captionStyle: StudioCaptionStyle;
  captionPosition: StudioCaptionPosition;
  captionCues: StudioCaptionCue[];
  onProgress?: (pct: number) => void;
}): Promise<LocalCanvasExportResult> {
  if (!isLocalCanvasExportSupported()) {
    throw new Error('Votre navigateur ne prend pas en charge le montage vidéo local. Utilisez l’export serveur MP4.');
  }
  const picked = pickSupportedLocalMimeType();
  if (!picked) {
    throw new Error('Aucun codec vidéo compatible détecté dans ce navigateur. Utilisez l’export serveur MP4.');
  }
  if (!params.clips || params.clips.length === 0) {
    throw new Error('Ajoutez au moins un clip avant de lancer le montage local.');
  }

  const { width, height } = getLocalDimensions(params.aspectRatio);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexte graphique 2D indisponible.');

  const safeClips = params.clips.slice(0, 8);
  const totalSec = Math.min(
    30,
    Math.max(1.5, safeClips.reduce((acc, c) => acc + Math.max(1, Math.min(10, c.durationSec)), 0))
  );

  // Preload media elements once before recording starts
  const loaded: Array<{
    clip: LocalCanvasClip;
    dur: number;
    img?: HTMLImageElement;
    vid?: HTMLVideoElement;
  }> = [];
  for (const c of safeClips) {
    const dur = Math.max(1, Math.min(10, c.durationSec));
    if (c.kind === 'image') {
      const img = await loadImageElement(c.previewUrl);
      loaded.push({ clip: c, dur, img });
    } else {
      const vid = await loadVideoElement(c.previewUrl);
      loaded.push({ clip: c, dur, vid });
    }
  }

  const stream = canvas.captureStream(24);
  const recorder = new MediaRecorder(stream, {
    mimeType: picked.mimeType,
    videoBitsPerSecond: 1_800_000,
  });

  const chunks: BlobPart[] = [];
  const donePromise = new Promise<Blob>((resolve, reject) => {
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.onerror = () => reject(new Error('Erreur pendant l’encodage local navigateur.'));
    recorder.onstop = () => resolve(new Blob(chunks, { type: picked.mimeType }));
  });

  recorder.start(250);
  const fps = 24;
  const frameMs = Math.round(1000 / fps);
  let elapsed = 0;

  try {
    for (const item of loaded) {
      if (elapsed >= totalSec) break;
      const segDur = Math.min(item.dur, totalSec - elapsed);
      if (item.vid) {
        try {
          item.vid.currentTime = Math.max(0, item.clip.trimStartSec || 0);
          await item.vid.play();
        } catch {
          // Ignore autoplay edge cases on muted video
        }
      }
      const segFrames = Math.max(1, Math.round(segDur * fps));
      for (let f = 0; f < segFrames; f++) {
        const localFrac = f / segFrames;
        const globalT = elapsed + localFrac * segDur;
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, width, height);

        if (params.colorFilter === 'bw_noir') {
          ctx.filter = 'grayscale(1) contrast(1.15)';
        } else if (params.colorFilter === 'vivid_punch') {
          ctx.filter = 'saturate(1.25) contrast(1.08)';
        } else {
          ctx.filter = 'none';
        }

        if (item.img) {
          drawCoverWithZoom(ctx, item.img, item.img.naturalWidth, item.img.naturalHeight, width, height, 1 + 0.08 * localFrac);
        } else if (item.vid) {
          drawCoverWithZoom(ctx, item.vid, item.vid.videoWidth, item.vid.videoHeight, width, height, 1.0);
        }
        ctx.filter = 'none';
        applyCanvasColorTint(ctx, width, height, params.colorFilter);

        if (params.captionsEnabled && params.captionCues.length > 0) {
          drawCaptionOnCanvas({
            ctx,
            width,
            height,
            tSec: globalT,
            cues: params.captionCues,
            style: params.captionStyle,
            position: params.captionPosition,
            accentColor: params.accentColor,
          });
        }

        params.onProgress?.(Math.min(99, Math.round((globalT / totalSec) * 100)));
        await new Promise((r) => setTimeout(r, frameMs));
      }

      if (item.vid) {
        item.vid.pause();
      }
      elapsed += segDur;
    }
  } finally {
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
    stream.getTracks().forEach((t) => t.stop());
  }

  const blob = await donePromise;
  params.onProgress?.(100);
  return {
    blob,
    mimeType: picked.mimeType,
    width,
    height,
    durationSec: Number(Math.min(totalSec, elapsed).toFixed(1)),
    extension: picked.extension,
  };
}
