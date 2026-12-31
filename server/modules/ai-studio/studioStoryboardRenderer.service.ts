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
  type StudioCaptionCue,
  type StudioCaptionPosition,
  type StudioCaptionStyle,
} from '../../../src/lib/studioCaptions.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_BIN = process.env.FFMPEG_PATH?.trim() || 'ffmpeg';
const FFPROBE_BIN = process.env.FFPROBE_PATH?.trim() || 'ffprobe';
const TMP_ROOT = path.join(os.tmpdir(), 'whatsads-video-editor');
const IMG_TTL_MS = 15 * 60 * 1000;
const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const CANDIDATE_FONT_FILES = [
  '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
];
const ACTIVE_FONT_FILES = CANDIDATE_FONT_FILES.filter((p) => fs.existsSync(p));

export type StoryboardRenderQuality = 'preview' | 'hd';
export type StoryboardTransitionId =
  | 'cut'
  | 'fade'
  | 'dissolve'
  | 'slideleft'
  | 'smoothleft'
  | 'wipeleft'
  | 'zoomin';
export type StoryboardFitMode = 'blur_bg' | 'cover' | 'contain';
export type StoryboardMotionPreset = 'zoom_in' | 'zoom_out' | 'pan_left' | 'pan_right' | 'static';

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

const VALID_TRANSITIONS = new Set<string>([
  'cut',
  'fade',
  'dissolve',
  'slideleft',
  'smoothleft',
  'wipeleft',
  'zoomin',
]);

export function normalizeStoryboardTransition(raw?: unknown): StoryboardTransitionId {
  const s = String(raw || '').trim();
  return (VALID_TRANSITIONS.has(s) ? s : 'fade') as StoryboardTransitionId;
}

export function normalizeStoryboardFitMode(raw?: unknown): StoryboardFitMode {
  const s = String(raw || '').trim();
  if (s === 'cover' || s === 'contain' || s === 'blur_bg') return s;
  return 'blur_bg';
}

export function normalizeStoryboardMotionPreset(raw?: unknown): StoryboardMotionPreset {
  const s = String(raw || '').trim();
  if (s === 'zoom_in' || s === 'zoom_out' || s === 'pan_left' || s === 'pan_right' || s === 'static') {
    return s;
  }
  return 'zoom_in';
}

export function normalizeStoryboardQuality(raw?: unknown): StoryboardRenderQuality {
  return String(raw || '').trim().toLowerCase() === 'hd' ? 'hd' : 'preview';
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

function escapeAssText(str: string): string {
  return String(str || '')
    .replace(/[\\{}]/g, '')
    .replace(/\r?\n/g, '\\N')
    .trim();
}

function escapeFfmpegFilterPath(filePath: string): string {
  return filePath
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function hexToAssColor(hex: string, alphaHex = '00'): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.slice(1) : 'facc15';
  const r = clean.slice(0, 2).toUpperCase();
  const g = clean.slice(2, 4).toUpperCase();
  const b = clean.slice(4, 6).toUpperCase();
  // ASS uses &HAABBGGRR&
  return `&H${alphaHex.toUpperCase()}${b}${g}${r}`;
}

function formatAssTimestamp(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const cs = Math.min(99, Math.round((safe - Math.floor(safe)) * 100));
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function getDimensionsForRatio(
  ratio: StudioAspectRatio,
  quality: StoryboardRenderQuality
): { width: number; height: number; fps: number; crf: string; audioBitrate: string } {
  if (quality === 'hd') {
    if (ratio === '1:1') return { width: 1080, height: 1080, fps: 30, crf: '21', audioBitrate: '160k' };
    if (ratio === '16:9') return { width: 1920, height: 1080, fps: 30, crf: '21', audioBitrate: '160k' };
    return { width: 1080, height: 1920, fps: 30, crf: '21', audioBitrate: '160k' };
  }
  if (ratio === '1:1') return { width: 720, height: 720, fps: 24, crf: '24', audioBitrate: '128k' };
  if (ratio === '16:9') return { width: 1024, height: 576, fps: 24, crf: '24', audioBitrate: '128k' };
  return { width: 576, height: 1024, fps: 24, crf: '24', audioBitrate: '128k' };
}

function buildGradeFilter(grade: VideoColorGradeId): string {
  if (grade === 'cinema_warm') return 'eq=contrast=1.08:saturation=1.14,colorbalance=rs=0.05:gs=0.01:bs=-0.05';
  if (grade === 'vivid_punch') return 'eq=contrast=1.12:saturation=1.28:brightness=0.02';
  if (grade === 'bw_noir') return 'hue=s=0,eq=contrast=1.22:brightness=-0.02';
  if (grade === 'luxury_gold') return 'eq=contrast=1.1:saturation=1.08,colorbalance=rs=0.08:gs=0.04:bs=-0.08';
  if (grade === 'fresh_teal') return 'eq=contrast=1.06:saturation=1.14,colorbalance=rs=-0.05:gs=0.03:bs=0.06';
  return '';
}

function buildImageMotionFilter(params: {
  preset: StoryboardMotionPreset;
  frames: number;
  width: number;
  height: number;
  fps: number;
}): string {
  const { preset, frames, width, height, fps } = params;
  const f = Math.max(12, frames);
  if (preset === 'static') {
    return `fps=${fps}`;
  }
  if (preset === 'zoom_out') {
    return `zoompan=z='max(1.0,1.14-0.14*(on/${f}))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${f}:s=${width}x${height}:fps=${fps}`;
  }
  if (preset === 'pan_left') {
    return `zoompan=z='1.12':x='(iw-iw/zoom)*(1-min(1,on/${f}))':y='ih/2-(ih/zoom/2)':d=${f}:s=${width}x${height}:fps=${fps}`;
  }
  if (preset === 'pan_right') {
    return `zoompan=z='1.12':x='(iw-iw/zoom)*min(1,on/${f})':y='ih/2-(ih/zoom/2)':d=${f}:s=${width}x${height}:fps=${fps}`;
  }
  // zoom_in (default Ken Burns)
  return `zoompan=z='min(1.14,1.0+0.14*(on/${f}))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${f}:s=${width}x${height}:fps=${fps}`;
}

function buildAtempoChain(speed: number): string {
  let s = Math.max(0.5, Math.min(2.0, speed));
  const parts: string[] = [];
  while (s > 2.0) {
    parts.push('atempo=2.0');
    s /= 2.0;
  }
  while (s < 0.5) {
    parts.push('atempo=0.5');
    s *= 2.0;
  }
  parts.push(`atempo=${s.toFixed(3)}`);
  return parts.join(',');
}

async function probeHasAudioStream(filePath: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(
      FFPROBE_BIN,
      [
        '-v',
        'error',
        '-select_streams',
        'a:0',
        '-show_entries',
        'stream=codec_type',
        '-of',
        'csv=p=0',
        filePath,
      ],
      { timeout: 6000 }
    );
    return stdout.trim().includes('audio');
  } catch {
    return false;
  }
}

function hasValidImageMagicBytes(buf: Buffer): boolean {
  if (!buf || buf.byteLength < 12) return false;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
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

  // Normalize up to 1920px so 1080p HD renders stay razor-sharp while EXIF metadata is stripped
  const normalized = await sharp(params.rawBuffer)
    .rotate()
    .resize({ width: 1920, height: 1920, fit: 'inside', withoutEnlargement: true })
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

function wrapWordsIntoLines(
  words: string[],
  maxCharsPerLine: number
): Array<{ text: string; startIdx: number; endIdx: number }> {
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
 * Generates an Advanced SubStation Alpha (.ass) subtitle file with unlimited cues
 * and true word-by-word karaoke timing (\k tags) — lightweight in RAM & ultra-fast in FFmpeg.
 */
export function buildAssKaraokeSubtitleContent(params: {
  width: number;
  height: number;
  cues: StudioCaptionCue[];
  style: StudioCaptionStyle;
  position: StudioCaptionPosition;
  accentColor?: string;
}): string {
  const { width, height, cues, style, position } = params;
  const accentAss = hexToAssColor(params.accentColor || '#facc15', '00');
  const whiteAss = '&H00FFFFFF';
  const outlineAss = '&H00090D16';
  const boxBackAss =
    style === 'editorial_serif'
      ? '&H480F172A'
      : style === 'minimal'
      ? '&HFF000000'
      : '&H33090D16';

  const fontSize = Math.round(Math.max(24, Math.min(72, Math.min(width, height) * (width < height ? 0.068 : 0.072))));
  const fontName = style === 'editorial_serif' ? 'Liberation Serif' : 'Liberation Sans';
  const alignment = position === 'top_safe' ? 8 : position === 'center' ? 5 : 2;
  const marginV =
    position === 'top_safe'
      ? Math.round(height * 0.11)
      : position === 'center'
      ? 24
      : Math.round(height * 0.14);
  const marginLR = Math.round(width * 0.08);
  const borderStyle = style === 'minimal' ? 1 : 3;
  const outlineSize = style === 'minimal' ? Math.max(3, Math.round(fontSize * 0.09)) : Math.max(8, Math.round(fontSize * 0.24));
  const shadowSize = style === 'minimal' ? 2 : 0;

  // For karaoke_bold, PrimaryColour is the highlighted (after-sweep) color, SecondaryColour is the unread color
  const primaryColour = style === 'karaoke_bold' ? accentAss : whiteAss;
  const secondaryColour = style === 'karaoke_bold' ? whiteAss : whiteAss;

  const header = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,${fontName},${fontSize},${primaryColour},${secondaryColour},${borderStyle === 3 ? boxBackAss : outlineAss},${boxBackAss},-1,0,0,0,100,100,0,0,${borderStyle},${outlineSize},${shadowSize},${alignment},${marginLR},${marginLR},${marginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const maxCharsPerLine = width < 680 ? 22 : width < 1000 ? 30 : 34;

  const events: string[] = [];
  for (const cue of cues) {
    const cleanText = escapeAssText(cue.text);
    const words = cleanText.split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    const startSec = Math.max(0, cue.startSec);
    const endSec = Math.max(startSec + 0.35, cue.endSec);
    const durCsTotal = Math.max(35, Math.round((endSec - startSec) * 100));

    const wrapped = wrapWordsIntoLines(words, maxCharsPerLine);
    let body = '';
    if (style === 'karaoke_bold') {
      // Weight duration per word length so karaoke feels natural when spoken
      const weights = words.map((w) => Math.max(2, Math.min(12, w.length + 1)));
      const weightSum = weights.reduce((a, b) => a + b, 0) || 1;
      let usedCs = 0;
      const lineStrings = wrapped.map((line, li) => {
        const parts: string[] = [];
        for (let wi = line.startIdx; wi <= line.endIdx; wi++) {
          const isLastWord = wi === words.length - 1;
          const kDur = isLastWord
            ? Math.max(8, durCsTotal - usedCs)
            : Math.max(8, Math.round((weights[wi] / weightSum) * durCsTotal));
          usedCs += kDur;
          parts.push(`{\\kf${kDur}}${words[wi]}`);
        }
        return parts.join(' ') + (li < wrapped.length - 1 ? '\\N' : '');
      });
      body = `{\\fad(90,90)}${lineStrings.join('')}`;
    } else {
      body = `{\\fad(120,120)}${wrapped.map((l) => l.text).join('\\N')}`;
    }

    events.push(
      `Dialogue: 0,${formatAssTimestamp(startSec)},${formatAssTimestamp(endSec)},Default,,0,0,0,,${body}`
    );
  }

  return [...header, ...events, ''].join('\n');
}

/**
 * Legacy helper kept for compatibility — renders a single karaoke caption overlay PNG using Resvg.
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
  const fontSize = Math.round(Math.max(22, Math.min(54, w * 0.056)));
  const lineHeight = Math.round(fontSize * 1.28);
  const maxChars = w < 640 ? 22 : 34;
  const lines = wrapWordsIntoLines(params.words, maxChars);

  const longestLine = lines.reduce((m, l) => Math.max(m, l.text.length), 6);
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
  const pillW = Math.round(Math.min(w * 0.9, Math.max(200, longestLine * fontSize * 0.62 + 44)));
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
  quality?: StoryboardRenderQuality;
  transition?: StoryboardTransitionId;
  transitionDurationSec?: number;
  fitMode?: StoryboardFitMode;
  motionPreset?: StoryboardMotionPreset;
  speed?: number;
  colorFilter?: VideoColorGradeId;
  accentColor?: string;
  keepOriginalAudio?: boolean;
  originalVolume?: number;
  autoDucking?: boolean;
  musicBuffer?: Buffer | null;
  musicVolume?: number;
  voiceoverBuffer?: Buffer | null;
  voiceoverVolume?: number;
  audioFadeOut?: boolean;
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
  quality: StoryboardRenderQuality;
  transition: StoryboardTransitionId;
}> {
  if (!Array.isArray(params.clips) || params.clips.length === 0) {
    throw new Error('Ajoutez au moins un clip (vidéo ou photo) pour assembler votre storyboard.');
  }

  const safeClips = params.clips.slice(0, 8);
  const quality = normalizeStoryboardQuality(params.quality);
  const transition = normalizeStoryboardTransition(params.transition);
  const fitMode = normalizeStoryboardFitMode(params.fitMode);
  const motionPreset = normalizeStoryboardMotionPreset(params.motionPreset);
  const speed = Math.max(0.75, Math.min(1.5, Number(params.speed ?? 1.0) || 1.0));
  const keepOriginalAudio = params.keepOriginalAudio !== false;
  const originalVolume = Math.max(0, Math.min(1.4, Number(params.originalVolume ?? 0.9) || 0.9));
  const autoDucking = params.autoDucking !== false;
  const audioFadeOut = params.audioFadeOut !== false;

  const { width, height, fps, crf, audioBitrate } = getDimensionsForRatio(params.aspectRatio, quality);
  const evenW = width & ~1;
  const evenH = height & ~1;
  const grade = buildGradeFilter(params.colorFilter || 'none');

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatsads-sb-'));
  const segments: Array<{ path: string; durationSec: number; hasAudio: boolean }> = [];

  try {
    // Step 1: Normalize every clip into uniform H.264 + stereo 44.1kHz AAC so xfade/acrossfade never mismatch
    for (let i = 0; i < safeClips.length; i++) {
      const clip = safeClips[i];
      const rawDur = Math.max(1.0, Math.min(15.0, Number(clip.durationSec || 3.5)));
      const outSeg = path.join(workDir, `seg_${i}.mp4`);

      if (clip.kind === 'image') {
        const resolved = resolveSafeStoryboardImagePath(clip.clipId, params.userId);
        const dur = Number(Math.max(1.0, Math.min(15.0, rawDur / (speed > 1 ? Math.min(1.25, speed) : 1))).toFixed(2));
        const frames = Math.max(fps, Math.round(dur * fps));
        const motionFilter = buildImageMotionFilter({
          preset: motionPreset,
          frames,
          width: evenW,
          height: evenH,
          fps,
        });

        const baseScale =
          fitMode === 'contain'
            ? `scale=${evenW}:${evenH}:force_original_aspect_ratio=decrease,pad=${evenW}:${evenH}:(ow-iw)/2:(oh-ih)/2:color=0x0f172a`
            : `scale=${evenW}:${evenH}:force_original_aspect_ratio=increase,crop=${evenW}:${evenH}`;

        const vfParts = [
          ...(fitMode === 'blur_bg'
            ? []
            : [baseScale, motionFilter, ...(grade ? [grade] : []), 'format=yuv420p']),
        ];

        const args: string[] = [
          '-y',
          '-loop',
          '1',
          '-i',
          resolved.imagePath,
          '-f',
          'lavfi',
          '-i',
          'anullsrc=r=44100:cl=stereo',
        ];

        if (fitMode === 'blur_bg') {
          const fc =
            `[0:v]split=2[bg][fg];` +
            `[bg]scale=${evenW}:${evenH}:force_original_aspect_ratio=increase,crop=${evenW}:${evenH},gblur=sigma=24,eq=brightness=-0.16[vbg];` +
            `[fg]scale=${evenW}:${evenH}:force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2[vfg];` +
            `[vbg][vfg]overlay=(W-w)/2:(H-h)/2,${motionFilter}${grade ? `,${grade}` : ''},setsar=1,format=yuv420p[vout]`;
          args.push('-filter_complex', fc, '-map', '[vout]', '-map', '1:a');
        } else {
          args.push('-vf', `${vfParts.join(',')},setsar=1`, '-map', '0:v', '-map', '1:a');
        }

        args.push(
          '-t',
          String(dur),
          '-c:v',
          'libx264',
          '-preset',
          quality === 'hd' ? 'fast' : 'veryfast',
          '-crf',
          crf,
          '-c:a',
          'aac',
          '-b:a',
          audioBitrate,
          '-ar',
          '44100',
          '-ac',
          '2',
          '-shortest',
          outSeg
        );

        await execFileAsync(FFMPEG_BIN, args, { timeout: quality === 'hd' ? 90_000 : 50_000 });
        segments.push({ path: outSeg, durationSec: dur, hasAudio: false });
      } else {
        const resolved = resolveSafeEditorSourcePaths(clip.clipId, params.userId);
        const maxTrim = Math.max(0, resolved.meta.durationSec - 0.5);
        const startSec = Number(Math.max(0, Math.min(maxTrim, Number(clip.trimStartSec || 0))).toFixed(2));
        const srcClipDur = Number(Math.max(0.8, Math.min(rawDur, resolved.meta.durationSec - startSec)).toFixed(2));
        const effectiveDur = Number(Math.max(0.8, srcClipDur / speed).toFixed(2));
        const clipHasAudio = keepOriginalAudio && (await probeHasAudioStream(resolved.videoPath));

        const speedVideo = Math.abs(speed - 1.0) > 0.02 ? `setpts=${(1 / speed).toFixed(4)}*PTS,` : '';
        let vGraph = '';
        if (fitMode === 'cover') {
          vGraph = `[0:v]${speedVideo}fps=${fps},scale=${evenW}:${evenH}:force_original_aspect_ratio=increase,crop=${evenW}:${evenH}${grade ? `,${grade}` : ''},setsar=1,format=yuv420p[vout]`;
        } else if (fitMode === 'contain') {
          vGraph = `[0:v]${speedVideo}fps=${fps},scale=${evenW}:${evenH}:force_original_aspect_ratio=decrease,pad=${evenW}:${evenH}:(ow-iw)/2:(oh-ih)/2:color=0x0f172a${grade ? `,${grade}` : ''},setsar=1,format=yuv420p[vout]`;
        } else {
          vGraph =
            `[0:v]${speedVideo}fps=${fps}${grade ? `,${grade}` : ''},split=2[bg][fg];` +
            `[bg]scale=${evenW}:${evenH}:force_original_aspect_ratio=increase,crop=${evenW}:${evenH},gblur=sigma=24,eq=brightness=-0.16[vbg];` +
            `[fg]scale=${evenW}:${evenH}:force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2[vfg];` +
            `[vbg][vfg]overlay=(W-w)/2:(H-h)/2,setsar=1,format=yuv420p[vout]`;
        }

        const args: string[] = ['-y', '-ss', String(startSec), '-i', resolved.videoPath];
        if (clipHasAudio) {
          const atempo = Math.abs(speed - 1.0) > 0.02 ? `${buildAtempoChain(speed)},` : '';
          const aGraph = `[0:a]${atempo}aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${originalVolume.toFixed(2)}[aout]`;
          args.push('-filter_complex', `${vGraph};${aGraph}`, '-map', '[vout]', '-map', '[aout]');
        } else {
          args.push(
            '-f',
            'lavfi',
            '-i',
            'anullsrc=r=44100:cl=stereo',
            '-filter_complex',
            vGraph,
            '-map',
            '[vout]',
            '-map',
            '1:a'
          );
        }

        args.push(
          '-t',
          String(effectiveDur),
          '-c:v',
          'libx264',
          '-preset',
          quality === 'hd' ? 'fast' : 'veryfast',
          '-crf',
          crf,
          '-c:a',
          'aac',
          '-b:a',
          audioBitrate,
          '-ar',
          '44100',
          '-ac',
          '2',
          '-shortest',
          outSeg
        );

        await execFileAsync(FFMPEG_BIN, args, { timeout: quality === 'hd' ? 110_000 : 65_000 });
        segments.push({ path: outSeg, durationSec: effectiveDur, hasAudio: clipHasAudio });
      }
    }

    // Step 2: Join normalized segments using true FFmpeg xfade + acrossfade (or fast concat copy for 'cut')
    const baseJoinedPath = path.join(workDir, 'base.mp4');
    const minSegDur = segments.reduce((m, s) => Math.min(m, s.durationSec), 99);
    const requestedTransDur = Math.max(0.2, Math.min(0.9, Number(params.transitionDurationSec ?? 0.4) || 0.4));
    const transDur = Number(Math.min(requestedTransDur, minSegDur * 0.4).toFixed(2));
    const useXfade = segments.length >= 2 && transition !== 'cut' && transDur >= 0.18;

    let totalDur = 0;
    if (!useXfade) {
      totalDur = Number(Math.min(60, Math.max(1, segments.reduce((a, s) => a + s.durationSec, 0))).toFixed(2));
      const listPath = path.join(workDir, 'concat.txt');
      fs.writeFileSync(
        listPath,
        segments.map((s) => `file '${s.path.replace(/'/g, "'\\''")}'`).join('\n'),
        'utf8'
      );
      await execFileAsync(
        FFMPEG_BIN,
        ['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', '-t', String(totalDur), baseJoinedPath],
        { timeout: 35_000 }
      );
    } else {
      const args: string[] = ['-y'];
      for (const s of segments) args.push('-i', s.path);

      const vFilters: string[] = [];
      const aFilters: string[] = [];
      let prevV = '0:v';
      let prevA = '0:a';
      let runningDur = segments[0].durationSec;

      for (let i = 1; i < segments.length; i++) {
        const offset = Number(Math.max(0.05, runningDur - transDur).toFixed(3));
        const nextV = `vx_${i}`;
        const nextA = `ax_${i}`;
        vFilters.push(`[${prevV}][${i}:v]xfade=transition=${transition}:duration=${transDur}:offset=${offset}[${nextV}]`);
        aFilters.push(`[${prevA}][${i}:a]acrossfade=d=${transDur}:c1=tri:c2=tri[${nextA}]`);
        prevV = nextV;
        prevA = nextA;
        runningDur = offset + segments[i].durationSec;
      }

      totalDur = Number(Math.min(60, Math.max(1, runningDur)).toFixed(2));
      vFilters.push(`[${prevV}]format=yuv420p[vout]`);
      args.push(
        '-filter_complex',
        [...vFilters, ...aFilters].join(';'),
        '-map',
        '[vout]',
        '-map',
        `[${prevA}]`,
        '-c:v',
        'libx264',
        '-preset',
        quality === 'hd' ? 'fast' : 'veryfast',
        '-crf',
        crf,
        '-c:a',
        'aac',
        '-b:a',
        audioBitrate,
        '-ar',
        '44100',
        '-ac',
        '2',
        '-t',
        String(totalDur),
        baseJoinedPath
      );

      await execFileAsync(FFMPEG_BIN, args, {
        timeout: quality === 'hd' ? 140_000 : 95_000,
        maxBuffer: 10 * 1024 * 1024,
      });
    }

    // Step 3: Build ASS karaoke subtitle file (unlimited cues, word-level \kf timing, ultra-low RAM)
    const cues = params.captionsEnabled ? sanitizeCaptionCues(params.captionCues || [], totalDur) : [];
    const capStyle = normalizeCaptionStyle(params.captionStyle);
    const capPos = normalizeCaptionPosition(params.captionPosition);
    let assPath: string | null = null;
    if (cues.length > 0) {
      assPath = path.join(workDir, 'captions.ass');
      const assContent = buildAssKaraokeSubtitleContent({
        width: evenW,
        height: evenH,
        cues,
        style: capStyle,
        position: capPos,
        accentColor: params.accentColor,
      });
      fs.writeFileSync(assPath, assContent, 'utf8');
    }

    // Step 4: Final composite pass — ASS subtitles + original clip audio + optional music + voiceover + auto-ducking + fade-out
    const finalPath = path.join(workDir, 'final.mp4');
    let musicPath: string | null = null;
    if (params.musicBuffer && params.musicBuffer.byteLength > 256) {
      musicPath = path.join(workDir, 'music.audio');
      fs.writeFileSync(musicPath, params.musicBuffer);
    }
    let voicePath: string | null = null;
    if (params.voiceoverBuffer && params.voiceoverBuffer.byteLength > 256) {
      voicePath = path.join(workDir, 'voiceover.audio');
      fs.writeFileSync(voicePath, params.voiceoverBuffer);
    }

    const anyOrigAudio = segments.some((s) => s.hasAudio);
    const needsAudioGraph = Boolean(musicPath || voicePath || (anyOrigAudio && audioFadeOut));

    if (!assPath && !needsAudioGraph) {
      fs.copyFileSync(baseJoinedPath, finalPath);
    } else {
      const args: string[] = ['-y', '-i', baseJoinedPath];
      let nextInIdx = 1;
      let musicInIdx: number | null = null;
      let voiceInIdx: number | null = null;

      if (musicPath) {
        musicInIdx = nextInIdx++;
        args.push('-stream_loop', '-1', '-i', musicPath);
      }
      if (voicePath) {
        voiceInIdx = nextInIdx++;
        args.push('-i', voicePath);
      }

      const filters: string[] = [];
      let vMap = '0:v';
      if (assPath) {
        const safeAssPath = escapeFfmpegFilterPath(assPath);
        const fontsDir = escapeFfmpegFilterPath('/usr/share/fonts/truetype');
        filters.push(`[0:v]ass='${safeAssPath}':fontsdir='${fontsDir}',format=yuv420p[vout]`);
        vMap = '[vout]';
      }

      let aMap = '0:a';
      const fadeOutStart = Number(Math.max(0.1, totalDur - Math.min(1.0, totalDur * 0.18)).toFixed(2));
      const fadeOutDur = Number(Math.min(1.0, totalDur * 0.18).toFixed(2));
      const fadeFilter = audioFadeOut && totalDur > 1.2 ? `,afade=t=out:st=${fadeOutStart}:d=${fadeOutDur}` : '';

      if (musicInIdx !== null || voiceInIdx !== null) {
        const musicVol = Math.max(0, Math.min(1.2, Number(params.musicVolume ?? 0.42))).toFixed(2);
        const voiceVol = Math.max(0, Math.min(1.5, Number(params.voiceoverVolume ?? 1.0))).toFixed(2);

        const speechLabels: string[] = [];
        if (anyOrigAudio) {
          filters.push(`[0:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo[aorig]`);
          speechLabels.push('[aorig]');
        }
        if (voiceInIdx !== null) {
          filters.push(
            `[${voiceInIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${voiceVol}[avoice]`
          );
          speechLabels.push('[avoice]');
        }

        let speechBusLabel: string | null = null;
        if (speechLabels.length === 1) {
          speechBusLabel = speechLabels[0];
        } else if (speechLabels.length === 2) {
          filters.push(`${speechLabels.join('')}amix=inputs=2:duration=longest:normalize=0[aspeech]`);
          speechBusLabel = '[aspeech]';
        }

        if (musicInIdx !== null && speechBusLabel) {
          filters.push(
            `[${musicInIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${musicVol}[amus]`
          );
          if (autoDucking) {
            filters.push(`${speechBusLabel}asplit=2[sp_sc][sp_mix]`);
            filters.push(
              `[amus][sp_sc]sidechaincompress=threshold=0.06:ratio=6:attack=40:release=320[amus_duck]`
            );
            filters.push(
              `[sp_mix][amus_duck]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11${fadeFilter}[aout]`
            );
          } else {
            filters.push(
              `${speechBusLabel}[amus]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11${fadeFilter}[aout]`
            );
          }
          aMap = '[aout]';
        } else if (musicInIdx !== null) {
          filters.push(
            `[${musicInIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${musicVol}${fadeFilter}[aout]`
          );
          aMap = '[aout]';
        } else if (speechBusLabel) {
          filters.push(`${speechBusLabel}loudnorm=I=-16:TP=-1.5:LRA=11${fadeFilter}[aout]`);
          aMap = '[aout]';
        }
      } else if (anyOrigAudio && audioFadeOut && totalDur > 1.2) {
        filters.push(`[0:a]loudnorm=I=-16:TP=-1.5:LRA=11${fadeFilter}[aout]`);
        aMap = '[aout]';
      }

      if (filters.length > 0) {
        args.push('-filter_complex', filters.join(';'));
      }
      args.push(
        '-map',
        vMap,
        '-map',
        aMap,
        '-c:v',
        assPath ? 'libx264' : 'copy',
        ...(assPath
          ? ['-preset', quality === 'hd' ? 'fast' : 'veryfast', '-crf', crf]
          : []),
        '-c:a',
        'aac',
        '-b:a',
        audioBitrate,
        '-ar',
        '44100',
        '-ac',
        '2',
        '-t',
        String(totalDur),
        '-movflags',
        '+faststart',
        finalPath
      );

      await execFileAsync(FFMPEG_BIN, args, {
        timeout: quality === 'hd' ? 140_000 : 95_000,
        maxBuffer: 10 * 1024 * 1024,
      });
    }

    const thumbPath = path.join(workDir, 'thumb.jpg');
    let thumbnailBase64 = '';
    try {
      const thumbAt = Math.min(Math.max(0.2, totalDur * 0.25), 2.0).toFixed(2);
      await execFileAsync(
        FFMPEG_BIN,
        ['-y', '-ss', thumbAt, '-i', finalPath, '-vframes', '1', '-vf', 'scale=320:-1', '-q:v', '6', thumbPath],
        { timeout: 12_000 }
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
      quality,
      transition,
    };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}
