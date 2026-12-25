import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';
import type { StudioAspectRatio } from './studioMediaEngine.service.ts';
import type { VideoColorGradeId } from './studioMotionRenderer.service.ts';
import { resolveSafeEditorSourcePaths } from './studioMotionRenderer.service.ts';
import {
  normalizeCaptionPosition,
  normalizeCaptionStyle,
  sanitizeCaptionCues,
  splitCueIntoKaraokeSlices,
  type StudioCaptionCue,
  type StudioCaptionPosition,
  type StudioCaptionStyle,
} from '../../../src/lib/studioCaptions.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_BIN = process.env.FFMPEG_PATH?.trim() || 'ffmpeg';
const TMP_ROOT = path.join(os.tmpdir(), 'whatsads-video-editor');
const IMG_TTL_MS = 15 * 60 * 1000;
const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const CANDIDATE_FONT_FILES = [
  '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
];
const ACTIVE_FONT_FILES = CANDIDATE_FONT_FILES.filter((p) => fs.existsSync(p));

export interface StoryboardImageMeta {
  clipId: string;
  userId: string;
  kind: 'image';
  width: number;
  height: number;
  mimeType: string;
  createdAtMs: number;
}

export interface StoryboardClipInput {
  clipId: string;
  kind: 'video' | 'image';
  durationSec: number;
  trimStartSec?: number;
}

function ensureTmpDir(): string {
  if (!fs.existsSync(TMP_ROOT)) {
    fs.mkdirSync(TMP_ROOT, { recursive: true });
  }
  return fs.realpathSync(TMP_ROOT);
}

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getDimensionsForRatio(ratio: StudioAspectRatio): { width: number; height: number } {
  if (ratio === '1:1') return { width: 720, height: 720 };
  if (ratio === '16:9') return { width: 1024, height: 576 };
  return { width: 576, height: 1024 };
}

function buildGradeFilter(grade: VideoColorGradeId): string {
  if (grade === 'cinema_warm') return 'eq=contrast=1.08:saturation=1.14,colorbalance=rs=0.05:gs=0.01:bs=-0.05';
  if (grade === 'vivid_punch') return 'eq=contrast=1.12:saturation=1.28:brightness=0.02';
  if (grade === 'bw_noir') return 'hue=s=0,eq=contrast=1.22:brightness=-0.02';
  if (grade === 'luxury_gold') return 'eq=contrast=1.1:saturation=1.08,colorbalance=rs=0.08:gs=0.04:bs=-0.08';
  if (grade === 'fresh_teal') return 'eq=contrast=1.06:saturation=1.14,colorbalance=rs=-0.05:gs=0.03:bs=0.06';
  return '';
}

function hasValidImageMagicBytes(buf: Buffer): boolean {
  if (!buf || buf.byteLength < 12) return false;
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
  // WebP
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return true;
  }
  return false;
}

export function cleanupExpiredStoryboardImages(): void {
  try {
    const baseDir = ensureTmpDir();
    const now = Date.now();
    for (const file of fs.readdirSync(baseDir)) {
      if (!file.endsWith('.img.json')) continue;
      const metaPath = path.join(baseDir, file);
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as Partial<StoryboardImageMeta>;
        if (!meta.createdAtMs || now - meta.createdAtMs > IMG_TTL_MS) {
          const stem = file.replace(/\.img\.json$/, '');
          fs.rmSync(metaPath, { force: true });
          fs.rmSync(path.join(baseDir, `${stem}.png`), { force: true });
        }
      } catch {
        fs.rmSync(metaPath, { force: true });
      }
    }
  } catch {
    // Ignore cleanup errors
  }
}

export async function saveUploadedStoryboardImageBuffer(params: {
  userId: string;
  rawBuffer: Buffer;
  mimeType: string;
}): Promise<StoryboardImageMeta> {
  cleanupExpiredStoryboardImages();
  if (!params.rawBuffer || params.rawBuffer.byteLength < 64) {
    throw new Error('Fichier image vide ou invalide.');
  }
  if (params.rawBuffer.byteLength > 15 * 1024 * 1024) {
    throw new Error('Image trop lourde (maximum 15 Mo).');
  }
  if (!hasValidImageMagicBytes(params.rawBuffer)) {
    throw new Error('Format image non reconnu (acceptés : JPEG, PNG, WebP).');
  }

  // Re-encode safely via sharp to strip metadata/EXIF and normalize to PNG
  const normalized = await sharp(params.rawBuffer)
    .rotate()
    .resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true })
    .png({ compressionLevel: 6 })
    .toBuffer();
  const info = await sharp(normalized).metadata();

  const baseDir = ensureTmpDir();
  const clipId = randomUUID();
  const imgPath = path.join(baseDir, `${clipId}.png`);
  const metaPath = path.join(baseDir, `${clipId}.img.json`);
  fs.writeFileSync(imgPath, normalized);

  const meta: StoryboardImageMeta = {
    clipId,
    userId: params.userId,
    kind: 'image',
    width: Number(info.width || 720),
    height: Number(info.height || 720),
    mimeType: 'image/png',
    createdAtMs: Date.now(),
  };
  fs.writeFileSync(metaPath, JSON.stringify(meta));
  return meta;
}

export function resolveSafeStoryboardImagePath(clipId: string, userId: string): {
  imagePath: string;
  meta: StoryboardImageMeta;
} {
  if (!UUID_V4_REGEX.test(clipId)) {
    throw new Error('Identifiant d’image storyboard invalide.');
  }
  const baseDir = ensureTmpDir();
  const imagePath = path.resolve(baseDir, `${clipId}.png`);
  const metaPath = path.resolve(baseDir, `${clipId}.img.json`);
  if (!imagePath.startsWith(baseDir + path.sep) || !metaPath.startsWith(baseDir + path.sep)) {
    throw new Error('Chemin image storyboard refusé.');
  }
  if (!fs.existsSync(imagePath) || !fs.existsSync(metaPath)) {
    throw new Error('Image expirée ou introuvable. Veuillez ré-importer le média.');
  }
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as StoryboardImageMeta;
  if (meta.userId !== userId) {
    throw new Error('Accès refusé à cette image.');
  }
  return { imagePath, meta };
}

function wrapWordsIntoLines(words: string[], maxCharsPerLine: number): Array<{ text: string; startIdx: number; endIdx: number }> {
  const lines: Array<{ text: string; startIdx: number; endIdx: number }> = [];
  let cur: string[] = [];
  let startIdx = 0;
  let len = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (cur.length > 0 && len + 1 + w.length > maxCharsPerLine) {
      lines.push({ text: cur.join(' '), startIdx, endIdx: i - 1 });
      cur = [w];
      startIdx = i;
      len = w.length;
    } else {
      cur.push(w);
      len += (cur.length > 1 ? 1 : 0) + w.length;
    }
  }
  if (cur.length > 0) {
    lines.push({ text: cur.join(' '), startIdx, endIdx: words.length - 1 });
  }
  return lines.slice(0, 3);
}

/**
 * Renders a single karaoke caption overlay frame as a transparent PNG using Resvg (safe XML escaping).
 */
export function renderCaptionOverlayPng(params: {
  width: number;
  height: number;
  words: string[];
  activeWordStart: number;
  activeWordEnd: number;
  style: StudioCaptionStyle;
  position: StudioCaptionPosition;
  accentColor?: string;
}): Buffer {
  const w = params.width;
  const h = params.height;
  const safeAccent = params.accentColor && /^#[0-9a-fA-F]{6}$/.test(params.accentColor) ? params.accentColor : '#facc15';
  const fontSize = Math.round(Math.max(22, Math.min(44, w * 0.056)));
  const lineHeight = Math.round(fontSize * 1.28);
  const maxChars = w < 640 ? 22 : 34;
  const lines = wrapWordsIntoLines(params.words, maxChars);

  const blockHeight = lines.length * lineHeight + 28;
  const baseY =
    params.position === 'top_safe'
      ? Math.round(h * 0.14)
      : params.position === 'center'
        ? Math.round((h - blockHeight) / 2)
        : Math.round(h * 0.74 - blockHeight / 2);

  const pillFill =
    params.style === 'minimal'
      ? 'rgba(0,0,0,0.0)'
      : params.style === 'editorial_serif'
        ? 'rgba(15,23,42,0.72)'
        : 'rgba(9,13,22,0.82)';
  const fontFamily =
    params.style === 'editorial_serif'
      ? 'Liberation Serif, Georgia, serif'
      : 'Liberation Sans, DejaVu Sans, Arial, sans-serif';
  const pillW = Math.round(Math.min(w * 0.88, Math.max(220, maxChars * fontSize * 0.56)));
  const pillX = Math.round((w - pillW) / 2);

  const lineSvg = lines
    .map((line, li) => {
      const y = baseY + 14 + fontSize + li * lineHeight;
      const lineWords = params.words.slice(line.startIdx, line.endIdx + 1);
      const tspans = lineWords
        .map((word, wi) => {
          const globalIdx = line.startIdx + wi;
          const isActive =
            params.style === 'karaoke_bold' &&
            globalIdx >= params.activeWordStart &&
            globalIdx <= params.activeWordEnd;
          const fill = isActive ? safeAccent : '#ffffff';
          const prefix = wi > 0 ? ' ' : '';
          return `<tspan fill="${fill}">${prefix}${escapeXml(word)}</tspan>`;
        })
        .join('');
      return `<text x="${Math.round(w / 2)}" y="${y}" text-anchor="middle" font-family="${escapeXml(fontFamily)}" font-size="${fontSize}" font-weight="800" stroke="#000000" stroke-width="${params.style === 'minimal' ? 3.5 : 2}" paint-order="stroke">${tspans}</text>`;
    })
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    ${pillFill !== 'rgba(0,0,0,0.0)' ? `<rect x="${pillX}" y="${baseY}" width="${pillW}" height="${blockHeight}" rx="${params.style === 'clean_pill' ? 28 : 16}" fill="${pillFill}" />` : ''}
    ${lineSvg}
  </svg>`;

  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: w },
    font: {
      loadSystemFonts: true,
      fontFiles: ACTIVE_FONT_FILES,
      defaultFontFamily: 'Liberation Sans',
    },
  });
  return resvg.render().asPng();
}

export async function renderMultiClipStoryboardVideo(params: {
  userId: string;
  clips: StoryboardClipInput[];
  aspectRatio: StudioAspectRatio;
  colorFilter?: VideoColorGradeId;
  accentColor?: string;
  musicBuffer?: Buffer | null;
  musicVolume?: number;
  captionsEnabled?: boolean;
  captionStyle?: StudioCaptionStyle;
  captionPosition?: StudioCaptionPosition;
  captionCues?: StudioCaptionCue[];
}): Promise<{
  buffer: Buffer;
  thumbnailBase64: string;
  width: number;
  height: number;
  durationSec: number;
  clipCount: number;
  captionCount: number;
}> {
  if (!Array.isArray(params.clips) || params.clips.length === 0) {
    throw new Error('Ajoutez au moins un clip (vidéo ou photo) pour assembler votre storyboard.');
  }
  const safeClips = params.clips.slice(0, 8);
  const { width, height } = getDimensionsForRatio(params.aspectRatio);
  const evenW = width & ~1;
  const evenH = height & ~1;
  const grade = buildGradeFilter(params.colorFilter || 'none');

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatsads-sb-'));
  const normClipPaths: string[] = [];
  let totalDur = 0;

  try {
    // Step 1: Normalize each clip (video or image) into a clean uniform H.264 segment
    for (let i = 0; i < safeClips.length; i++) {
      const clip = safeClips[i];
      const dur = Number(Math.max(1.0, Math.min(15.0, Number(clip.durationSec || 3.5))).toFixed(2));
      const outSeg = path.join(workDir, `seg_${i}.mp4`);

      if (clip.kind === 'image') {
        const resolved = resolveSafeStoryboardImagePath(clip.clipId, params.userId);
        const frames = Math.max(24, Math.round(dur * 24));
        const vfParts = [
          `scale=${evenW}:${evenH}:force_original_aspect_ratio=increase`,
          `crop=${evenW}:${evenH}`,
          `zoompan=z='min(1.12,1.0+0.0012*on)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${evenW}x${evenH}:fps=24`,
          ...(grade ? [grade] : []),
          'format=yuv420p',
        ];
        await execFileAsync(
          FFMPEG_BIN,
          [
            '-y',
            '-loop',
            '1',
            '-i',
            resolved.imagePath,
            '-vf',
            vfParts.join(','),
            '-t',
            String(dur),
            '-an',
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '24',
            outSeg,
          ],
          { timeout: 45_000 }
        );
      } else {
        const resolved = resolveSafeEditorSourcePaths(clip.clipId, params.userId);
        const maxTrim = Math.max(0, resolved.meta.durationSec - 0.5);
        const startSec = Number(Math.max(0, Math.min(maxTrim, Number(clip.trimStartSec || 0))).toFixed(2));
        const effectiveDur = Number(Math.max(0.8, Math.min(dur, resolved.meta.durationSec - startSec)).toFixed(2));
        const vf =
          `[0:v]fps=24${grade ? `,${grade}` : ''},split=2[bg][fg];` +
          `[bg]scale=${evenW}:${evenH}:force_original_aspect_ratio=increase,crop=${evenW}:${evenH},gblur=sigma=22,eq=brightness=-0.16[vbg];` +
          `[fg]scale=${evenW}:${evenH}:force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2[vfg];` +
          `[vbg][vfg]overlay=(W-w)/2:(H-h)/2,format=yuv420p[vout]`;
        await execFileAsync(
          FFMPEG_BIN,
          [
            '-y',
            '-ss',
            String(startSec),
            '-i',
            resolved.videoPath,
            '-t',
            String(effectiveDur),
            '-filter_complex',
            vf,
            '-map',
            '[vout]',
            '-an',
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '24',
            outSeg,
          ],
          { timeout: 60_000 }
        );
        totalDur += effectiveDur;
        normClipPaths.push(outSeg);
        continue;
      }

      totalDur += dur;
      normClipPaths.push(outSeg);
    }

    totalDur = Number(Math.min(60, Math.max(1, totalDur)).toFixed(2));

    // Step 2: Build concat list file
    const listPath = path.join(workDir, 'concat.txt');
    const listContent = normClipPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n');
    fs.writeFileSync(listPath, listContent, 'utf8');

    const baseConcatPath = path.join(workDir, 'base.mp4');
    await execFileAsync(
      FFMPEG_BIN,
      ['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', '-t', String(totalDur), baseConcatPath],
      { timeout: 30_000 }
    );

    // Step 3: Prepare karaoke caption PNG overlays (if enabled)
    const cues = params.captionsEnabled ? sanitizeCaptionCues(params.captionCues || [], totalDur) : [];
    const capStyle = normalizeCaptionStyle(params.captionStyle);
    const capPos = normalizeCaptionPosition(params.captionPosition);
    const overlaySlices: Array<{ pngPath: string; startSec: number; endSec: number }> = [];

    if (cues.length > 0) {
      let idx = 0;
      for (const cue of cues) {
        const slices = capStyle === 'karaoke_bold' ? splitCueIntoKaraokeSlices(cue) : [
          {
            startSec: cue.startSec,
            endSec: cue.endSec,
            words: cue.text.split(/\s+/).filter(Boolean),
            activeWordStart: -1,
            activeWordEnd: -1,
          },
        ];
        for (const sl of slices) {
          if (idx >= 36) break;
          const pngBuf = renderCaptionOverlayPng({
            width: evenW,
            height: evenH,
            words: sl.words,
            activeWordStart: sl.activeWordStart,
            activeWordEnd: sl.activeWordEnd,
            style: capStyle,
            position: capPos,
            accentColor: params.accentColor,
          });
          const pngPath = path.join(workDir, `cap_${idx}.png`);
          fs.writeFileSync(pngPath, pngBuf);
          overlaySlices.push({ pngPath, startSec: sl.startSec, endSec: sl.endSec });
          idx += 1;
        }
      }
    }

    // Step 4: Final pass (burn karaoke caption PNGs + optional background music)
    const finalPath = path.join(workDir, 'final.mp4');
    let musicPath: string | null = null;
    if (params.musicBuffer && params.musicBuffer.byteLength > 256) {
      musicPath = path.join(workDir, 'music.mp3');
      fs.writeFileSync(musicPath, params.musicBuffer);
    }

    if (overlaySlices.length === 0 && !musicPath) {
      fs.copyFileSync(baseConcatPath, finalPath);
    } else {
      const args: string[] = ['-y', '-i', baseConcatPath];
      for (const ov of overlaySlices) {
        args.push('-i', ov.pngPath);
      }
      let musicInputIdx: number | null = null;
      if (musicPath) {
        musicInputIdx = 1 + overlaySlices.length;
        args.push('-stream_loop', '-1', '-i', musicPath);
      }

      const filters: string[] = [];
      let vLbl = '0:v';
      overlaySlices.forEach((ov, k) => {
        const nextLbl = `vc_${k}`;
        const inIdx = k + 1;
        filters.push(
          `[${vLbl}][${inIdx}:v]overlay=0:0:enable='between(t,${ov.startSec.toFixed(2)},${ov.endSec.toFixed(2)})'[${nextLbl}]`
        );
        vLbl = nextLbl;
      });
      filters.push(`[${vLbl}]format=yuv420p[vout]`);

      let audioMapArgs: string[] = ['-an'];
      if (musicInputIdx !== null) {
        const vol = Math.max(0, Math.min(1.2, Number(params.musicVolume ?? 0.55))).toFixed(2);
        filters.push(
          `[${musicInputIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${vol}[aout]`
        );
        audioMapArgs = ['-map', '[aout]', '-c:a', 'aac', '-b:a', '112k'];
      }

      args.push(
        '-filter_complex',
        filters.join(';'),
        '-map',
        '[vout]',
        ...audioMapArgs,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '24',
        '-t',
        String(totalDur),
        '-movflags',
        '+faststart',
        finalPath
      );

      await execFileAsync(FFMPEG_BIN, args, { timeout: 95_000, maxBuffer: 10 * 1024 * 1024 });
    }

    const thumbPath = path.join(workDir, 'thumb.jpg');
    let thumbnailBase64 = '';
    try {
      const thumbAt = Math.min(Math.max(0.2, totalDur * 0.25), 2.0).toFixed(2);
      await execFileAsync(
        FFMPEG_BIN,
        ['-y', '-ss', thumbAt, '-i', finalPath, '-vframes', '1', '-vf', 'scale=280:-1', '-q:v', '6', thumbPath],
        { timeout: 10_000 }
      );
      if (fs.existsSync(thumbPath)) {
        thumbnailBase64 = fs.readFileSync(thumbPath).toString('base64');
      }
    } catch {
      // Optional thumbnail
    }

    return {
      buffer: fs.readFileSync(finalPath),
      thumbnailBase64,
      width: evenW,
      height: evenH,
      durationSec: totalDur,
      clipCount: safeClips.length,
      captionCount: cues.length,
    };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}
