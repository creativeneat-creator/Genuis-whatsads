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
  hasAudio: boolean;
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
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extension: 'mp4' },
    { mimeType: 'video/mp4;codecs=avc1.42E01E', extension: 'mp4' },
    { mimeType: 'video/mp4', extension: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm' },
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

function getLocalDimensions(
  ratio: StudioExportAspectRatio,
  quality: 'preview' | 'hd'
): { width: number; height: number; bitrate: number } {
  if (quality === 'hd') {
    if (ratio === '1:1') return { width: 1080, height: 1080, bitrate: 4_800_000 };
    if (ratio === '16:9') return { width: 1280, height: 720, bitrate: 4_800_000 };
    return { width: 720, height: 1280, bitrate: 4_800_000 };
  }
  if (ratio === '1:1') return { width: 640, height: 640, bitrate: 2_600_000 };
  if (ratio === '16:9') return { width: 854, height: 480, bitrate: 2_600_000 };
  return { width: 480, height: 854, bitrate: 2_600_000 };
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

function loadVideoElement(src: string, muted: boolean): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const vid = document.createElement('video');
    vid.muted = muted;
    vid.playsInline = true;
    vid.crossOrigin = 'anonymous';
    vid.preload = 'auto';
    vid.onloadeddata = () => resolve(vid);
    vid.onerror = () => reject(new Error('Impossible de lire un clip vidéo pour l’export local.'));
    vid.src = src;
  });
}

function drawFittedMedia(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLVideoElement,
  srcW: number,
  srcH: number,
  canvasW: number,
  canvasH: number,
  zoom: number,
  fitMode: 'cover' | 'contain' | 'blur_bg'
) {
  if (srcW <= 0 || srcH <= 0) return;
  if (fitMode === 'contain') {
    const scale = Math.min(canvasW / srcW, canvasH / srcH) * zoom;
    const drawW = srcW * scale;
    const drawH = srcH * scale;
    ctx.drawImage(source, (canvasW - drawW) / 2, (canvasH - drawH) / 2, drawW, drawH);
    return;
  }
  if (fitMode === 'blur_bg') {
    // Blurred cover background (uses dark veil fallback when ctx.filter is unavailable)
    const bgScale = Math.max(canvasW / srcW, canvasH / srcH) * 1.08;
    const bgW = srcW * bgScale;
    const bgH = srcH * bgScale;
    const prevFilter = ctx.filter;
    try {
      ctx.filter = 'blur(18px) brightness(0.65)';
    } catch {
      // Safari legacy fallback
    }
    ctx.drawImage(source, (canvasW - bgW) / 2, (canvasH - bgH) / 2, bgW, bgH);
    ctx.filter = prevFilter || 'none';
    ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
    ctx.fillRect(0, 0, canvasW, canvasH);

    const fgScale = Math.min(canvasW / srcW, canvasH / srcH) * zoom;
    const fgW = srcW * fgScale;
    const fgH = srcH * fgScale;
    ctx.drawImage(source, (canvasW - fgW) / 2, (canvasH - fgH) / 2, fgW, fgH);
    return;
  }

  const scale = Math.max(canvasW / srcW, canvasH / srcH) * zoom;
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  ctx.drawImage(source, (canvasW - drawW) / 2, (canvasH - drawH) / 2, drawW, drawH);
}

function getCanvasCssFilter(colorFilter: string): string {
  if (colorFilter === 'bw_noir') return 'grayscale(1) contrast(1.18)';
  if (colorFilter === 'vivid_punch') return 'saturate(1.28) contrast(1.1) brightness(1.02)';
  if (colorFilter === 'cinema_warm') return 'saturate(1.14) contrast(1.08) sepia(0.14)';
  if (colorFilter === 'luxury_gold') return 'saturate(1.1) contrast(1.12) sepia(0.22)';
  if (colorFilter === 'fresh_teal') return 'saturate(1.14) contrast(1.06) hue-rotate(-8deg)';
  return 'none';
}

function applyCanvasColorTint(ctx: CanvasRenderingContext2D, w: number, h: number, colorFilter: string) {
  if (colorFilter === 'cinema_warm') {
    ctx.fillStyle = 'rgba(245, 158, 11, 0.08)';
    ctx.fillRect(0, 0, w, h);
  } else if (colorFilter === 'luxury_gold') {
    ctx.fillStyle = 'rgba(217, 119, 6, 0.11)';
    ctx.fillRect(0, 0, w, h);
  } else if (colorFilter === 'fresh_teal') {
    ctx.fillStyle = 'rgba(20, 184, 166, 0.09)';
    ctx.fillRect(0, 0, w, h);
  } else if (colorFilter === 'vivid_punch') {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
    ctx.fillRect(0, 0, w, h);
  } else if (colorFilter === 'bw_noir') {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.2)';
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

  const fontSize = Math.round(Math.max(18, Math.min(46, width * 0.056)));
  const family = style === 'editorial_serif' ? 'Georgia, serif' : 'system-ui, -apple-system, sans-serif';
  ctx.font = `800 ${fontSize}px ${family}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  // Wrap cleanly into up to 3 lines so text never overflows outside the pill box
  const maxWidth = width * 0.84;
  const maxLines = 3;
  const lines: Array<{ words: Array<{ word: string; idx: number }>; lineWidth: number }> = [];
  let cur: Array<{ word: string; idx: number }> = [];
  let curWidth = 0;
  const spaceW = ctx.measureText(' ').width;

  for (let idx = 0; idx < activeSlice.words.length; idx++) {
    const word = activeSlice.words[idx];
    const ww = ctx.measureText(word).width;
    const nextW = cur.length > 0 ? curWidth + spaceW + ww : ww;
    if (cur.length > 0 && nextW > maxWidth && lines.length < maxLines - 1) {
      lines.push({ words: cur, lineWidth: curWidth });
      cur = [{ word, idx }];
      curWidth = ww;
    } else if (cur.length > 0 && nextW > maxWidth && lines.length === maxLines - 1) {
      // Ellipsize gracefully on the 3rd line
      cur.push({ word: '…', idx });
      curWidth = Math.min(maxWidth, curWidth + spaceW + ctx.measureText('…').width);
      break;
    } else {
      cur.push({ word, idx });
      curWidth = nextW;
    }
  }
  if (cur.length > 0) lines.push({ words: cur, lineWidth: Math.min(maxWidth, curWidth) });

  const lineHeight = fontSize * 1.3;
  const blockH = lines.length * lineHeight + 20;
  const blockW = Math.min(width * 0.92, Math.max(...lines.map((l) => l.lineWidth)) + 32);
  const boxX = (width - blockW) / 2;
  const boxY =
    position === 'top_safe'
      ? height * 0.14
      : position === 'center'
      ? (height - blockH) / 2
      : height * 0.74 - blockH / 2;

  if (style !== 'minimal') {
    ctx.fillStyle = style === 'editorial_serif' ? 'rgba(15, 23, 42, 0.76)' : 'rgba(9, 13, 22, 0.84)';
    const r = style === 'clean_pill' ? 20 : 12;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(boxX, boxY, blockW, blockH, r);
    } else {
      ctx.rect(boxX, boxY, blockW, blockH);
    }
    ctx.fill();
  }

  const safeAccent = /^#[0-9a-fA-F]{6}$/.test(accentColor) ? accentColor : '#facc15';
  lines.forEach((line, li) => {
    let x = (width - line.lineWidth) / 2;
    const y = boxY + 10 + lineHeight * (li + 0.5);
    line.words.forEach((wObj, wi) => {
      if (wi > 0) x += spaceW;
      const isActive =
        style === 'karaoke_bold' &&
        wObj.idx >= activeSlice.activeWordStart &&
        wObj.idx <= activeSlice.activeWordEnd;
      ctx.lineWidth = style === 'minimal' ? 4 : 2;
      ctx.strokeStyle = 'rgba(0,0,0,0.88)';
      ctx.strokeText(wObj.word, x, y);
      ctx.fillStyle = isActive ? safeAccent : '#ffffff';
      ctx.fillText(wObj.word, x, y);
      x += ctx.measureText(wObj.word).width;
    });
  });
}

function waitNextFrame(): Promise<number> {
  return new Promise((resolve) => requestAnimationFrame((ts) => resolve(ts)));
}

/**
 * Renders a storyboard video directly inside the user's browser (0 MB sent to server / Backblaze B2).
 * Supports HD resolution, crossfade transitions, clip audio capture via Web Audio API, and drift-free rAF clock.
 */
export async function exportStoryboardLocally(params: {
  clips: LocalCanvasClip[];
  aspectRatio: StudioExportAspectRatio;
  quality?: 'preview' | 'hd';
  fitMode?: 'cover' | 'contain' | 'blur_bg';
  enableCrossfade?: boolean;
  keepOriginalAudio?: boolean;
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

  const quality = params.quality === 'hd' ? 'hd' : 'preview';
  const fitMode = params.fitMode || 'blur_bg';
  const enableCrossfade = params.enableCrossfade !== false;
  const wantAudio = params.keepOriginalAudio !== false;

  const { width, height, bitrate } = getLocalDimensions(params.aspectRatio, quality);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexte graphique 2D indisponible.');

  const safeClips = params.clips.slice(0, 8);
  const totalSec = Math.min(
    45,
    Math.max(1.5, safeClips.reduce((acc, c) => acc + Math.max(1, Math.min(15, c.durationSec)), 0))
  );

  // Preload media elements once before recording starts
  const loaded: Array<{
    clip: LocalCanvasClip;
    dur: number;
    startAt: number;
    endAt: number;
    img?: HTMLImageElement;
    vid?: HTMLVideoElement;
  }> = [];

  let cursor = 0;
  for (const c of safeClips) {
    const dur = Math.max(1, Math.min(15, c.durationSec));
    if (cursor >= totalSec) break;
    const clampedDur = Math.min(dur, totalSec - cursor);
    if (c.kind === 'image') {
      const img = await loadImageElement(c.previewUrl);
      loaded.push({ clip: c, dur: clampedDur, startAt: cursor, endAt: cursor + clampedDur, img });
    } else {
      const vid = await loadVideoElement(c.previewUrl, !wantAudio);
      loaded.push({ clip: c, dur: clampedDur, startAt: cursor, endAt: cursor + clampedDur, vid });
    }
    cursor += clampedDur;
  }

  const canvasStream = canvas.captureStream(30);
  let audioCtx: AudioContext | null = null;
  let capturedAudio = false;
  const finalStream = new MediaStream(canvasStream.getVideoTracks());

  if (wantAudio && loaded.some((l) => Boolean(l.vid))) {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        audioCtx = new AudioCtx();
        const dest = audioCtx.createMediaStreamDestination();
        for (const item of loaded) {
          if (!item.vid) continue;
          const srcNode = audioCtx.createMediaElementSource(item.vid);
          srcNode.connect(dest);
        }
        const aTrack = dest.stream.getAudioTracks()[0];
        if (aTrack) {
          finalStream.addTrack(aTrack);
          capturedAudio = true;
        }
      }
    } catch {
      // Fallback to video-only if browser blocks Web Audio routing
      capturedAudio = false;
    }
  }

  const recorder = new MediaRecorder(finalStream, {
    mimeType: picked.mimeType,
    videoBitsPerSecond: bitrate,
    ...(capturedAudio ? { audioBitsPerSecond: 128_000 } : {}),
  });

  const chunks: BlobPart[] = [];
  const donePromise = new Promise<Blob>((resolve, reject) => {
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.onerror = () => reject(new Error('Erreur pendant l’encodage local navigateur.'));
    recorder.onstop = () => resolve(new Blob(chunks, { type: picked.mimeType }));
  });

  const cssFilter = getCanvasCssFilter(params.colorFilter);
  const fadeDur = enableCrossfade ? 0.35 : 0;

  let activeVid: HTMLVideoElement | null = null;
  const startedIds = new Set<number>();

  recorder.start(250);
  const startWall = performance.now();

  try {
    while (true) {
      const globalT = (performance.now() - startWall) / 1000;
      if (globalT >= cursor) break;

      const curIdx = loaded.findIndex((item) => globalT >= item.startAt && globalT < item.endAt);
      const curItem = curIdx >= 0 ? loaded[curIdx] : loaded[loaded.length - 1];
      const localT = Math.max(0, globalT - curItem.startAt);
      const localFrac = Math.min(1, localT / Math.max(0.1, curItem.dur));

      // Manage video playback cleanly on clip switch
      if (curItem.vid && curItem.vid !== activeVid) {
        if (activeVid) activeVid.pause();
        activeVid = curItem.vid;
        if (!startedIds.has(curIdx)) {
          startedIds.add(curIdx);
          try {
            if (audioCtx && audioCtx.state === 'suspended') {
              await audioCtx.resume().catch(() => {});
            }
            curItem.vid.currentTime = Math.max(0, curItem.clip.trimStartSec || 0);
            await curItem.vid.play();
          } catch {
            // Ignore autoplay restriction edge case
          }
        }
      } else if (!curItem.vid && activeVid) {
        activeVid.pause();
        activeVid = null;
      }

      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, width, height);

      try {
        ctx.filter = cssFilter;
      } catch {
        // Unsupported in older WebKit
      }

      // Draw current clip
      if (curItem.img) {
        drawFittedMedia(
          ctx,
          curItem.img,
          curItem.img.naturalWidth,
          curItem.img.naturalHeight,
          width,
          height,
          1 + 0.08 * localFrac,
          fitMode
        );
      } else if (curItem.vid) {
        drawFittedMedia(
          ctx,
          curItem.vid,
          curItem.vid.videoWidth,
          curItem.vid.videoHeight,
          width,
          height,
          1.0,
          fitMode
        );
      }

      // Optional smooth crossfade from previous clip at the start of this clip
      if (fadeDur > 0 && curIdx > 0 && localT < fadeDur) {
        const prevItem = loaded[curIdx - 1];
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - localT / fadeDur);
        if (prevItem.img) {
          drawFittedMedia(
            ctx,
            prevItem.img,
            prevItem.img.naturalWidth,
            prevItem.img.naturalHeight,
            width,
            height,
            1.08,
            fitMode
          );
        } else if (prevItem.vid) {
          drawFittedMedia(
            ctx,
            prevItem.vid,
            prevItem.vid.videoWidth,
            prevItem.vid.videoHeight,
            width,
            height,
            1.0,
            fitMode
          );
        }
        ctx.restore();
      }

      try {
        ctx.filter = 'none';
      } catch {
        // Ignore
      }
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

      params.onProgress?.(Math.min(99, Math.round((globalT / cursor) * 100)));
      await waitNextFrame();
    }
  } finally {
    if (activeVid) activeVid.pause();
    loaded.forEach((l) => l.vid?.pause());
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
    finalStream.getTracks().forEach((t) => t.stop());
    canvasStream.getTracks().forEach((t) => t.stop());
    if (audioCtx) {
      await audioCtx.close().catch(() => {});
    }
  }

  const blob = await donePromise;
  params.onProgress?.(100);
  return {
    blob,
    mimeType: picked.mimeType,
    width,
    height,
    durationSec: Number(cursor.toFixed(1)),
    extension: picked.extension,
    hasAudio: capturedAudio,
  };
}
