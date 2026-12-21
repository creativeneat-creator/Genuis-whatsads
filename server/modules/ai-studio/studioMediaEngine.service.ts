import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { GoogleGenAI, Type } from '@google/genai';
import QRCode from 'qrcode';
import sharp, { type OverlayOptions } from 'sharp';
import {
  runInternalStudioCutout,
  type FocusBoxNormalized,
} from './studioCutoutEngine.service.ts';
import { getDb } from '../../db/client.ts';
import { schedulePostgresTablesSync } from '../../db/sync.service.ts';
import { detectImageFormat } from '../worth/pngForensics.ts';
import {
  getAiStudioAdminConfig,
  normalizeProviderRoutingMode,
  type AiStudioMode,
} from './studioConfigAndBilling.service.ts';
import {
  AUDIO_MOOD_METADATA,
  type AudioTrackSynthesisRecipe,
  type AudioTrackType,
  type ExtendedStudioAudioMood,
} from './studioAudioCatalog.service.ts';
import {
  TEMPLATE_CATEGORY_META,
  mapCategoryFromVertical,
  type CatalogLayoutStyle,
  type StudioMotionPreset,
  type StudioTransitionStyle,
  type TemplateBackdropKey,
  type TemplateCategory,
} from './studioTemplates.service.ts';
import {
  applyGlobalColorGradeBuffer,
  computeSceneQrPlacement,
  getPhotorealisticBackdropPath,
  recolorObjectSpriteBuffer,
  recolorStudioBackdropBuffer,
  renderDecomposedLayersOverlayPng,
  renderEditorialCatalogSvgToPng,
  renderEditorialSceneSvgToPng,
  resolveBackdropTheme,
  type StudioColorOverrides,
} from './studioBackdropRenderer.service.ts';
import type {
  StudioEditableLayer,
  StudioSceneColorSettings,
} from '../../../src/types/studioLayers.ts';
import {
  getCustomBackdropRowSync,
  resolveCustomBackdropBuffer,
} from './studioCustomBackdrops.service.ts';
import type {
  StudioLayerPositions,
  StudioProMotionConfig,
  StudioTextStyleConfig,
} from '../../../src/lib/studioMotionCatalog.ts';
import {
  composeProMultiLayerVideo,
  renderSplitTextOverlayPngs,
} from './studioMotionRenderer.service.ts';
import { uploadBufferToCloudflareR2 } from '../media/cloudflare.service.ts';

const rawExecFileAsync = promisify(execFile);
const CONVERT_BIN = process.env.IMAGEMAGICK_CONVERT_PATH?.trim() || 'convert';
const FFMPEG_BIN = process.env.FFMPEG_PATH?.trim() || 'ffmpeg';
const FFPROBE_BIN = process.env.FFPROBE_PATH?.trim() || 'ffprobe';

async function execMediaBin(
  bin: string,
  args: string[],
  options: { timeout?: number } = {}
): Promise<{ stdout: string; stderr: string }> {
  try {
    return await rawExecFileAsync(bin, args, options);
  } catch (err) {
    const code = err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
    if (code === 'ENOENT') {
      const label =
        bin === CONVERT_BIN
          ? 'ImageMagick (convert)'
          : bin === FFMPEG_BIN
          ? 'FFmpeg'
          : bin === FFPROBE_BIN
          ? 'FFprobe'
          : bin;
      throw new Error(
        `Outil média système introuvable (${label}). Vérifiez l’installation de FFmpeg et ImageMagick sur le serveur.`
      );
    }
    throw err;
  }
}

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

/**
 * Gemini TTS (`gemini-3.8-flash-lite-tts`) MUST use apiVersion: 'v1beta' on the Interactions API.
 */
function createGeminiAudioClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

let activeMediaWorkers = 0;
const mediaWorkerQueue: Array<() => void> = [];

export async function withMediaWorkerSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (activeMediaWorkers >= 3) {
    await new Promise<void>((resolve) => mediaWorkerQueue.push(resolve));
  }
  activeMediaWorkers += 1;
  try {
    return await fn();
  } finally {
    activeMediaWorkers = Math.max(0, activeMediaWorkers - 1);
    const next = mediaWorkerQueue.shift();
    if (next) next();
  }
}

export type StudioAspectRatio = '9:16' | '4:5' | '1:1' | '16:9';
export type StudioVertical = 'general' | 'promo' | TemplateCategory;
export type StudioBackdropStyle = TemplateBackdropKey | (string & {});
export type StudioAudioMood = ExtendedStudioAudioMood;

export interface CatalogItemInput {
  imageBase64?: string;
  title: string;
  priceLabel?: string;
  tagLabel?: string;
}

export interface StudioProductTransform {
  offsetX?: number;
  offsetY?: number;
  scale?: number;
  fitMode?: 'contain' | 'cover';
  rotationDeg?: number;
}

export interface StudioGenerateInput {
  userId: string;
  mode: Exclude<
    AiStudioMode,
    'audio' | 'voiceover_tts' | 'video_compose' | 'video_storyboard' | 'video_pure_ai' | 'prompt_rewrite_ai'
  >;
  prompt: string;
  brandName?: string;
  headline?: string;
  priceTag?: string;
  ctaLabel?: string;
  badgeText?: string;
  destinationUrl?: string;
  vertical?: StudioVertical;
  aspectRatio?: StudioAspectRatio;
  backdropStyle?: StudioBackdropStyle;
  primaryColor?: string;
  accentColor?: string;
  colorOverrides?: StudioColorOverrides;
  catalogLayout?: CatalogLayoutStyle;
  motionPreset?: StudioMotionPreset;
  templateId?: string;
  removeBackground?: boolean;
  preserveProductPixels?: boolean;
  hideTextOverlay?: boolean;
  productImageBase64?: string;
  productTransform?: StudioProductTransform;
  textStyle?: Partial<StudioTextStyleConfig> | null;
  overlayPositions?: Partial<StudioLayerPositions> | null;
  catalogItems?: CatalogItemInput[];
  language?: string;
  channelScope?: string;
  subtitle?: string;
  renderEngine?: 'internal' | 'ai';
  customLayerOverrides?: {
    layers: StudioEditableLayer[];
    logoImageBase64?: string | null;
    sceneColorSettings?: StudioSceneColorSettings | null;
    cleanPlateOverrideDataUrl?: string | null;
  } | null;
}

export interface GeneratedStudioMediaOutput {
  cleanBuffer: Buffer;
  previewBuffer: Buffer;
  thumbnailBase64: string;
  mimeType: 'image/png';
  width: number;
  height: number;
  providerUsed: string;
  artDirection: {
    headline: string;
    subtitle: string;
    ctaLabel: string;
    palettePrimary: string;
    paletteSecondary: string;
    accentHex: string;
    badgeText?: string;
  };
  title: string;
}

export interface PromptRewriteResult {
  optimizedPrompt: string;
  headline: string;
  ctaLabel: string;
  badgeText: string;
  recommendedMood: ExtendedStudioAudioMood;
  recommendedMotion: StudioMotionPreset;
  recommendedTransition: StudioTransitionStyle;
  providerUsed: string;
  engineUsed: 'internal' | 'ai';
  cached?: boolean;
}

function getDimensionsForAspect(ratio: StudioAspectRatio): { width: number; height: number } {
  switch (ratio) {
    case '4:5':
      return { width: 864, height: 1080 };
    case '1:1':
      return { width: 960, height: 960 };
    case '16:9':
      return { width: 1280, height: 720 };
    case '9:16':
    default:
      return { width: 720, height: 1280 };
  }
}

export type StudioVideoResolution = '360p' | '480p' | '720p' | '1080p';

export function getDimensionsForAspectAndResolution(
  ratio: StudioAspectRatio,
  resolution: StudioVideoResolution = '720p'
): { width: number; height: number } {
  switch (resolution) {
    case '360p':
      switch (ratio) {
        case '4:5':
          return { width: 384, height: 480 };
        case '1:1':
          return { width: 360, height: 360 };
        case '16:9':
          return { width: 640, height: 360 };
        case '9:16':
        default:
          return { width: 360, height: 640 };
      }
    case '480p':
      switch (ratio) {
        case '4:5':
          return { width: 512, height: 640 };
        case '1:1':
          return { width: 480, height: 480 };
        case '16:9':
          return { width: 854, height: 480 };
        case '9:16':
        default:
          return { width: 480, height: 854 };
      }
    case '1080p':
      switch (ratio) {
        case '4:5':
          return { width: 1080, height: 1350 };
        case '1:1':
          return { width: 1080, height: 1080 };
        case '16:9':
          return { width: 1920, height: 1080 };
        case '9:16':
        default:
          return { width: 1080, height: 1920 };
      }
    case '720p':
    default:
      switch (ratio) {
        case '4:5':
          return { width: 720, height: 900 };
        case '1:1':
          return { width: 720, height: 720 };
        case '16:9':
          return { width: 1280, height: 720 };
        case '9:16':
        default:
          return { width: 720, height: 1280 };
      }
  }
}

function escapeDrawText(raw: string): string {
  return String(raw || '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/'/g, '’');
}

function sanitizeHexColor(raw: string | undefined, fallback: string): string {
  const clean = String(raw || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean;
  return fallback;
}

function wrapTextLines(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = w.slice(0, maxCharsPerLine);
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines.slice(0, maxLines);
}

function decodeBase64ImageBuffer(rawData: string): Buffer {
  const clean = rawData.includes(',') ? rawData.split(',')[1] : rawData;
  const buf = Buffer.from(clean, 'base64');
  if (buf.byteLength === 0 || buf.byteLength > 15 * 1024 * 1024) {
    throw new Error('Image produit invalide ou supérieure à 15 Mo.');
  }
  const fmt = detectImageFormat(buf);
  if (fmt === 'unknown' || fmt === 'mp4') {
    throw new Error('Format d’image non reconnu. Importez un fichier PNG, JPG ou WebP.');
  }
  return buf;
}

async function decodeLayerSpriteBuffer(rawData: string): Promise<Buffer> {
  if (rawData.startsWith('data:image/svg+xml')) {
    const commaIdx = rawData.indexOf(',');
    if (commaIdx === -1) throw new Error('SVG invalide.');
    const meta = rawData.slice(0, commaIdx).toLowerCase();
    const payload = rawData.slice(commaIdx + 1);
    const svgText = meta.includes(';base64')
      ? Buffer.from(payload, 'base64').toString('utf8')
      : decodeURIComponent(payload);
    if (!svgText.includes('<svg') || /<script|on[a-z]+\s*=/i.test(svgText)) {
      throw new Error('SVG non autorisé.');
    }
    return sharp(Buffer.from(svgText, 'utf8'), { density: 144 }).png().toBuffer();
  }
  return decodeBase64ImageBuffer(rawData);
}

async function warpLayerScreenQuadPng(params: {
  spriteBuffer: Buffer;
  width: number;
  height: number;
  quad: NonNullable<StudioEditableLayer['perspectiveQuad']>;
  borderRadiusPct?: number;
  glassSheen?: boolean;
  opacity?: number;
  workDir: string;
  tag: string;
}): Promise<Buffer> {
  const { width, height, quad, workDir, tag } = params;
  const srcPath = path.join(workDir, `${tag}_screen_src.png`);
  const warpedPath = path.join(workDir, `${tag}_screen_warped.png`);

  const srcPng = await sharp(params.spriteBuffer)
    .rotate()
    .resize(720, 720, { fit: 'inside', withoutEnlargement: false })
    .ensureAlpha()
    .png()
    .toBuffer();
  const srcMeta = await sharp(srcPng).metadata();
  const sw = srcMeta.width || 400;
  const sh = srcMeta.height || 400;
  fs.writeFileSync(srcPath, srcPng);

  const pts = quad.map((p) => ({
    x: (p.xPct / 100) * width,
    y: (p.yPct / 100) * height,
  }));
  const distortSpec = [
    `0,0 ${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`,
    `${sw},0 ${pts[1].x.toFixed(1)},${pts[1].y.toFixed(1)}`,
    `${sw},${sh} ${pts[2].x.toFixed(1)},${pts[2].y.toFixed(1)}`,
    `0,${sh} ${pts[3].x.toFixed(1)},${pts[3].y.toFixed(1)}`,
  ].join(' ');

  await execMediaBin(
    CONVERT_BIN,
    [
      srcPath,
      '-alpha',
      'set',
      '-virtual-pixel',
      'transparent',
      '-background',
      'none',
      '-define',
      `distort:viewport=${width}x${height}+0+0`,
      '-distort',
      'Perspective',
      distortSpec,
      '+repage',
      warpedPath,
    ],
    { timeout: 20_000 }
  );

  // Build rounded-corner quad clip SVG mask
  const r = Math.max(0, Math.min(0.22, ((params.borderRadiusPct ?? 4) / 100) * 0.85));
  const pathCmds: string[] = [];
  for (let i = 0; i < 4; i++) {
    const prev = pts[(i + 3) % 4];
    const curr = pts[i];
    const next = pts[(i + 1) % 4];
    const p1x = curr.x + (prev.x - curr.x) * r;
    const p1y = curr.y + (prev.y - curr.y) * r;
    const p2x = curr.x + (next.x - curr.x) * r;
    const p2y = curr.y + (next.y - curr.y) * r;
    if (i === 0) {
      pathCmds.push(`M ${p1x.toFixed(1)} ${p1y.toFixed(1)}`);
    } else {
      pathCmds.push(`L ${p1x.toFixed(1)} ${p1y.toFixed(1)}`);
    }
    pathCmds.push(`Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${p2x.toFixed(1)} ${p2y.toFixed(1)}`);
  }
  pathCmds.push('Z');
  const quadPathD = pathCmds.join(' ');
  const op = typeof params.opacity === 'number' ? Math.max(0.05, Math.min(1, params.opacity)) : 1;

  const maskSvg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
      `<path d="${quadPathD}" fill="#ffffff" fill-opacity="${op.toFixed(2)}"/>` +
      `</svg>`
  );

  let maskedBuf = await sharp(warpedPath)
    .ensureAlpha()
    .composite([{ input: maskSvg, blend: 'dest-in' }])
    .png()
    .toBuffer();

  if (params.glassSheen) {
    const sheenSvg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
        `<defs><clipPath id="scClip"><path d="${quadPathD}"/></clipPath>` +
        `<linearGradient id="scSheen" x1="0" y1="0" x2="1" y2="1">` +
        `<stop offset="0%" stop-color="#ffffff" stop-opacity="0.24"/>` +
        `<stop offset="36%" stop-color="#ffffff" stop-opacity="0.06"/>` +
        `<stop offset="37%" stop-color="#ffffff" stop-opacity="0"/>` +
        `<stop offset="100%" stop-color="#ffffff" stop-opacity="0.04"/>` +
        `</linearGradient></defs>` +
        `<rect x="0" y="0" width="${width}" height="${height}" fill="url(#scSheen)" clip-path="url(#scClip)"/>` +
        `</svg>`
    );
    maskedBuf = await sharp(maskedBuf)
      .composite([{ input: sheenSvg, blend: 'over' }])
      .png()
      .toBuffer();
  }

  return maskedBuf;
}

function getVerticalPalette(
  vertical: StudioVertical,
  backdrop: StudioBackdropStyle,
  customAccent?: string,
  customPrimary?: string,
  colorOverrides?: StudioColorOverrides
): {
  bgTop: string;
  bgMid: string;
  bgBottom: string;
  accent: string;
  textPrimary: string;
  textMuted: string;
  cardBg: string;
  podiumColor: string;
} {
  const theme = resolveBackdropTheme(backdrop, vertical, customAccent, customPrimary, colorOverrides);
  return {
    bgTop: theme.bgTop,
    bgMid: theme.bgMid,
    bgBottom: theme.bgBottom,
    accent: theme.accent,
    textPrimary: theme.textPrimary,
    textMuted: theme.textMuted,
    cardBg: theme.cardFill,
    podiumColor: theme.podiumTop,
  };
}

async function resolveArtDirection(input: StudioGenerateInput): Promise<{
  headline: string;
  subtitle: string;
  ctaLabel: string;
  providerUsed: string;
}> {
  // Never leak raw technical prompts or "WhatsAds Studio" branding onto the advertiser's final poster
  const explicitHeadline = input.headline?.trim() ? input.headline.trim().slice(0, 48) : '';
  const explicitCta = input.ctaLabel?.trim() ? input.ctaLabel.trim().slice(0, 26) : '';

  if (input.hideTextOverlay) {
    return {
      headline: '',
      subtitle: '',
      ctaLabel: '',
      providerUsed: 'whatsads_clean_visual',
    };
  }

  const cfg = getAiStudioAdminConfig();
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  const explicitSubtitle = typeof input.subtitle === 'string' ? input.subtitle.trim() : '';

  if (
    !cfg.allowGeminiCopyEnrichment ||
    normalizeProviderRoutingMode(cfg.providerRoutingMode) === 'local_zero_cost' ||
    !apiKey ||
    apiKey === 'MY_GEMINI_API_KEY' ||
    !input.prompt?.trim()
  ) {
    return {
      headline: explicitHeadline,
      subtitle: explicitSubtitle,
      ctaLabel: explicitCta,
      providerUsed: 'whatsads_local_studio',
    };
  }

  try {
    const cacheKey = createHash('sha256')
      .update(JSON.stringify({ p: input.prompt, b: input.brandName, v: input.vertical, l: input.language || 'fr' }))
      .digest('hex');

    const db = getDb();
    const cached = db
      .prepare('SELECT response_json FROM ai_cache_logs WHERE prompt_hash = ?')
      .get(`studio_ad_${cacheKey}`) as { response_json: string } | undefined;

    if (cached?.response_json) {
      const parsed = JSON.parse(cached.response_json) as { headline?: string; subtitle?: string; ctaLabel?: string };
      return {
        headline: explicitHeadline || parsed.headline || '',
        subtitle: explicitSubtitle || parsed.subtitle || '',
        ctaLabel: explicitCta || parsed.ctaLabel || '',
        providerUsed: 'whatsads_hybrid_gemini_cached',
      };
    }

    const ai = createGeminiClient(apiKey);
    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: `Directeur artistique publicitaire multi-canaux (WhatsApp, TikTok, Instagram, Facebook, YouTube).
Langue : ${input.language || 'fr'}. Secteur : ${input.vertical || 'general'}. Canal : ${input.channelScope || 'whatsapp_status'}. Marque : ${input.brandName || 'Boutique'}.
Brief utilisateur : "${input.prompt.trim().slice(0, 400)}"
Retourne un titre publicitaire court ultra vendeur (max 36 car., sans mot technique comme Packshot ou Studio) et un CTA court (max 24 car.) sans promesses mensongères.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            headline: { type: Type.STRING },
            subtitle: { type: Type.STRING },
            ctaLabel: { type: Type.STRING },
          },
        },
      },
    });
    const parsed = JSON.parse(response.text || '{}') as { headline?: string; subtitle?: string; ctaLabel?: string };
    const normalized = {
      headline: String(parsed.headline || explicitHeadline || '').slice(0, 44),
      subtitle: String(parsed.subtitle || explicitSubtitle || '').slice(0, 60),
      ctaLabel: String(parsed.ctaLabel || explicitCta || '').slice(0, 26),
    };

    db.prepare(`
      INSERT OR REPLACE INTO ai_cache_logs (prompt_hash, user_id, task_type, response_json, tokens_estimated, created_at)
      VALUES (?, ?, 'studio_art_direction', ?, 180, ?)
    `).run(`studio_ad_${cacheKey}`, input.userId, JSON.stringify(normalized), new Date().toISOString());

    return {
      headline: explicitHeadline || normalized.headline,
      subtitle: explicitSubtitle || normalized.subtitle,
      ctaLabel: explicitCta || normalized.ctaLabel,
      providerUsed: 'whatsads_hybrid_gemini',
    };
  } catch {
    return {
      headline: explicitHeadline,
      subtitle: explicitSubtitle,
      ctaLabel: explicitCta,
      providerUsed: 'whatsads_local_studio',
    };
  }
}

async function prepareProductCutoutFile(params: {
  sourceBuffer: Buffer;
  workDir: string;
  fileStem: string;
  removeBackground: boolean;
  enhanceLighting: boolean;
  maxWidth: number;
  maxHeight: number;
  fitMode?: 'contain' | 'cover';
  allowUpscale?: boolean;
}): Promise<string> {
  const pngPath = path.join(params.workDir, `${params.fileStem}.png`);
  const finalPath = path.join(params.workDir, `${params.fileStem}_ready.png`);
  const resizeFit = params.fitMode === 'cover' ? 'cover' : 'inside';
  const preventUpscale = !params.allowUpscale && resizeFit === 'inside';

  // Normalize orientation, resize & enhance cleanly with Sharp (zero subprocess overhead, preserves PNG alpha 100%)
  let pipeline = sharp(params.sourceBuffer)
    .rotate()
    .resize(params.maxWidth, params.maxHeight, {
      fit: resizeFit,
      position: 'centre',
      withoutEnlargement: preventUpscale,
    })
    .ensureAlpha();

  if (params.enhanceLighting) {
    pipeline = pipeline.modulate({ brightness: 1.03, saturation: 1.1 });
  }

  const normalizedBuf = await pipeline.png().toBuffer();
  fs.writeFileSync(pngPath, normalizedBuf);

  if (params.removeBackground) {
    try {
      const res = await runInternalStudioCutout({
        imageBuffer: normalizedBuf,
        maxSide: Math.max(params.maxWidth, params.maxHeight),
        decontaminateColors: true,
        skipIfAlreadyTransparent: true,
      });
      try {
        await sharp(res.pngBuffer)
          .trim()
          .resize(params.maxWidth, params.maxHeight, {
            fit: resizeFit,
            position: 'centre',
            withoutEnlargement: preventUpscale,
          })
          .png()
          .toFile(finalPath);
      } catch {
        fs.writeFileSync(finalPath, res.pngBuffer);
      }
      return finalPath;
    } catch (err) {
      console.error('[StudioMedia] prepareProductCutoutFile cutout error:', err instanceof Error ? err.message : err);
    }
  }

  fs.writeFileSync(finalPath, normalizedBuf);
  return finalPath;
}

export async function removeBackgroundPreviewBuffer(
  imageBase64: string,
  options?: {
    focusBox?: FocusBoxNormalized | null;
    baseCutoutBase64?: string;
    protectMaskBase64?: string;
    eraseMaskBase64?: string;
    smartExpand?: boolean;
    edgeTightness?: number;
    decontaminateColors?: boolean;
  }
): Promise<{
  cutoutBase64: string;
  width: number;
  height: number;
  engineUsed: string;
  aiSucceeded: boolean;
  foregroundRatio: number;
}> {
  const sourceBuffer = decodeBase64ImageBuffer(imageBase64);
  const baseCutoutBuffer = options?.baseCutoutBase64 ? decodeBase64ImageBuffer(options.baseCutoutBase64) : null;
  const protectMaskBuffer = options?.protectMaskBase64 ? decodeBase64ImageBuffer(options.protectMaskBase64) : null;
  const eraseMaskBuffer = options?.eraseMaskBase64 ? decodeBase64ImageBuffer(options.eraseMaskBase64) : null;

  const result = await runInternalStudioCutout({
    imageBuffer: sourceBuffer,
    maxSide: 1080,
    focusBox: options?.focusBox || null,
    baseCutoutBuffer,
    protectMaskBuffer,
    eraseMaskBuffer,
    smartExpand: options?.smartExpand !== false,
    edgeTightness: Number(options?.edgeTightness ?? 0),
    decontaminateColors: options?.decontaminateColors !== false,
    skipIfAlreadyTransparent: false,
  });

  return {
    cutoutBase64: `data:image/png;base64,${result.pngBuffer.toString('base64')}`,
    width: result.width,
    height: result.height,
    engineUsed: result.engineUsed,
    aiSucceeded: result.aiSucceeded,
    foregroundRatio: result.foregroundRatio,
  };
}

async function generateQrPngFile(url: string | undefined, outPath: string, size: number, fg: string, bg: string): Promise<boolean> {
  const safeTarget =
    url && /^https?:\/\//i.test(url.trim()) ? url.trim() : 'https://whatsads.com';
  try {
    await QRCode.toFile(outPath, safeTarget, {
      width: size,
      margin: 1,
      color: { dark: fg, light: bg },
      errorCorrectionLevel: 'M',
    });
    return fs.existsSync(outPath);
  } catch {
    return false;
  }
}

export async function generateWatermarkedPreviewPng(cleanPngBuffer: Buffer): Promise<Buffer> {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatsads-wm-'));
  try {
    const cleanPath = path.join(workDir, 'clean.png');
    const previewPath = path.join(workDir, 'preview.png');
    fs.writeFileSync(cleanPath, cleanPngBuffer);

    const meta = await sharp(cleanPngBuffer).metadata();
    const rawW = meta.width || 640;
    const rawH = meta.height || 640;
    const scaleFactor = Math.min(1, 640 / Math.max(rawW, rawH));
    const pw = Math.max(240, Math.round(rawW * scaleFactor));
    const ph = Math.max(240, Math.round(rawH * scaleFactor));

    const args: string[] = [
      cleanPath,
      '-resize',
      `${pw}x${ph}!`,
      '-font',
      'DejaVu-Sans-Bold',
      '-pointsize',
      '18',
      '-fill',
      'rgba(255,255,255,0.44)',
      '-stroke',
      'rgba(15,23,42,0.55)',
      '-strokewidth',
      '1',
      '-gravity',
      'Center',
    ];

    for (const offsetY of [-200, -100, 0, 100, 200]) {
      args.push('-annotate', `-25x-25+0+${offsetY}`, 'WHATSADS STUDIO · APERCU PROTEGE');
    }

    args.push(
      '-gravity',
      'NorthWest',
      '-stroke',
      'none',
      '-fill',
      'rgba(15,23,42,0.84)',
      '-draw',
      `rectangle 0,${ph - 42} ${pw},${ph}`,
      '-gravity',
      'South',
      '-pointsize',
      '13',
      '-fill',
      '#34d399',
      '-annotate',
      '+0+13',
      'APERCU PROTEGE · VALIDEZ POUR DEBLOQUER SANS FILIGRANE',
      '-strip',
      previewPath
    );

    await execMediaBin(CONVERT_BIN, args, { timeout: 20_000 });
    return fs.readFileSync(previewPath);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

export async function generateWatermarkedPreviewVideo(
  cleanMp4Buffer: Buffer,
  width = 480,
  height = 854
): Promise<Buffer> {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatsads-vidwm-'));
  try {
    const cleanPath = path.join(workDir, 'clean.mp4');
    const wmOverlayPath = path.join(workDir, 'wm_overlay.png');
    const previewPath = path.join(workDir, 'preview.mp4');
    fs.writeFileSync(cleanPath, cleanMp4Buffer);

    // Keep preview fast & crisp while maintaining aspect parity (even dimensions)
    const targetW = Math.max(320, Math.min(480, width || 480)) & ~1;
    const rawAspect = height && width ? height / width : 16 / 9;
    const targetH = Math.max(240, Math.round(targetW * rawAspect)) & ~1;

    const wmArgs: string[] = [
      '-size',
      `${targetW}x${targetH}`,
      'xc:none',
      '-font',
      'DejaVu-Sans-Bold',
      '-pointsize',
      '16',
      '-fill',
      'rgba(255,255,255,0.48)',
      '-stroke',
      'rgba(15,23,42,0.65)',
      '-strokewidth',
      '1',
      '-gravity',
      'Center',
    ];
    for (const offsetY of [-170, -60, 50, 160]) {
      wmArgs.push('-annotate', `-24x-24+0+${offsetY}`, 'WHATSADS STUDIO · APERCU PROTEGE');
    }
    wmArgs.push(
      '-gravity',
      'NorthWest',
      '-stroke',
      'none',
      '-fill',
      'rgba(15,23,42,0.82)',
      '-draw',
      `rectangle 0,${targetH - 36} ${targetW},${targetH}`,
      '-gravity',
      'South',
      '-pointsize',
      '11',
      '-fill',
      '#34d399',
      '-annotate',
      '+0+11',
      'BROUILLON PROTEGE · TELECHARGEABLE 1 FOIS APRES PUBLICATION',
      wmOverlayPath
    );
    await execMediaBin(CONVERT_BIN, wmArgs, { timeout: 15_000 });

    await execMediaBin(
      FFMPEG_BIN,
      [
        '-y',
        '-i',
        cleanPath,
        '-i',
        wmOverlayPath,
        '-filter_complex',
        `[0:v]scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2[v0];[1:v]format=rgba[wm];[v0][wm]overlay=0:0,format=yuv420p[outv]`,
        '-map',
        '[outv]',
        '-map',
        '0:a?',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-crf',
        '29',
        '-c:a',
        'copy',
        '-movflags',
        '+faststart',
        previewPath,
      ],
      { timeout: 45_000 }
    );

    return fs.readFileSync(previewPath);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

export async function generateThumbnailPreviewJpegBase64(imageBuffer: Buffer): Promise<string> {
  try {
    const thumbBuf = await sharp(imageBuffer)
      .resize(280, 280, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 68 })
      .toBuffer();
    return thumbBuf.toString('base64');
  } catch {
    return '';
  }
}

export function analyzeCampaignObjectiveForMotion(params: {
  prompt?: string;
  vertical?: string;
  channelScope?: string;
  objective?: string;
  mode?: string;
}): {
  motionPreset: StudioMotionPreset;
  transitionStyle: StudioTransitionStyle;
  recommendedMood: ExtendedStudioAudioMood;
  badgeText: string;
} {
  const hay = `${params.prompt || ''} ${params.objective || ''} ${params.vertical || ''} ${params.mode || ''}`.toLowerCase();

  if (/avant|après|apres|résultat|resultat|compar|transformation/.test(hay)) {
    return {
      motionPreset: 'before_after_split',
      transitionStyle: 'wipe_slide',
      recommendedMood: 'soft_corporate',
      badgeText: 'AVANT / APRÈS',
    };
  }
  if (/promo|flash|solde|réduc|reduc|-\d+%|black friday|liquidation|urgence/.test(hay)) {
    return {
      motionPreset: 'promo_pulse',
      transitionStyle: 'flash_cut',
      recommendedMood: 'promo_flash',
      badgeText: 'PROMO FLASH',
    };
  }
  if (/luxe|parfum|beauté|beaute|cosmétique|bijou|or|premium|oranger|soin/.test(hay) || params.vertical === 'beaute') {
    return {
      motionPreset: 'luxury_drift',
      transitionStyle: 'smooth_fade',
      recommendedMood: 'luxury_minimal',
      badgeText: 'ÉDITION PREMIUM',
    };
  }
  if (/catalogue|collection|gamme|plusieurs|modèles|modeles/.test(hay) || params.mode === 'catalog') {
    return {
      motionPreset: 'slide_reveal',
      transitionStyle: 'wipe_slide',
      recommendedMood: 'afrobeats_upbeat',
      badgeText: 'CATALOGUE PRO',
    };
  }
  if (/tech|téléphone|smartphone|gadget|pc|électronique|electronique/.test(hay) || params.vertical === 'tech') {
    return {
      motionPreset: 'parallax_float',
      transitionStyle: 'zoom_burst',
      recommendedMood: 'electro_shop',
      badgeText: 'HIGH-TECH',
    };
  }
  if (/food|restaurant|repas|pizza|burger|grill|cuisine|menu/.test(hay) || params.vertical === 'restaurant') {
    return {
      motionPreset: 'ken_burns_zoom',
      transitionStyle: 'zoom_burst',
      recommendedMood: 'street_energetic',
      badgeText: 'COMMANDE RAPIDE',
    };
  }
  return {
    motionPreset: 'parallax_float',
    transitionStyle: 'smooth_fade',
    recommendedMood: 'afrobeats_upbeat',
    badgeText: 'NOUVEAUTÉ',
  };
}

function buildInternalOptimizedPrompt(params: {
  rawPrompt: string;
  brandName?: string;
  vertical?: StudioVertical;
  channelScope?: string;
  priceTag?: string;
  mode?: string;
  badgeText: string;
}): { optimizedPrompt: string; headline: string; ctaLabel: string } {
  const cleanRaw = String(params.rawPrompt || '').trim();
  const mappedCat = mapCategoryFromVertical(params.vertical);
  const sectorMeta = TEMPLATE_CATEGORY_META[mappedCat];

  const sectorDesc =
    params.vertical === 'promo'
      ? 'contraste commercial vibrant, mise en avant immédiate de l’offre et énergie flash'
      : params.vertical === 'general'
      ? 'éclairage studio commercial équilibré, décor moderne premium et netteté irréprochable'
      : `${sectorMeta.label} (${sectorMeta.offerType === 'service' ? 'mise en valeur de service premium' : 'mise en scène produit'}) : ${sectorMeta.subjectHint}`;

  const channelFraming = params.channelScope?.includes('tiktok') || params.channelScope?.includes('instagram')
    ? 'cadrage vertical dynamique 9:16 conçu pour capter l’attention en moins de 2 secondes sur Réels & TikTok'
    : params.channelScope?.includes('youtube') || params.channelScope?.includes('facebook')
    ? 'composition publicitaire structurée haute lisibilité sur fil d’actualité et bannières sociales'
    : 'cadrage mobile plein écran optimisé pour Statut WhatsApp avec zones sûres dégagées';

  const brandPart = params.brandName ? `pour la marque ${params.brandName}` : '';
  const pricePart = params.priceTag
    ? `avec étiquette tarifaire bien lisible (${params.priceTag})`
    : 'avec espace propre dédié au tarif et à l’appel à l’action';
  const modeHint =
    params.mode === 'mannequin'
      ? 'Mannequin naturel valorisant l’article sans déformer les détails du produit réel.'
      : params.mode === 'product'
      ? 'Conservation stricte des pixels et proportions du produit réel importé.'
      : sectorMeta.offerType === 'service'
      ? 'Présentation professionnelle orientée confiance, résultats mesurables et conversion service.'
      : 'Composition publicitaire complète prête à convertir.';

  const subject = cleanRaw || `Mise en valeur commerciale ${params.brandName || sectorMeta.label}`;
  const optimizedPrompt = `${subject} ${brandPart}. ${modeHint} Ambiance : ${sectorDesc}, ${channelFraming}, ${pricePart}.`
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 520);

  const headline = (params.brandName ? `${params.brandName} · ` : '') + (cleanRaw.slice(0, 26) || params.badgeText);
  const ctaLabel =
    sectorMeta.offerType === 'service'
      ? sectorMeta.serviceCtaHint
      : params.channelScope?.includes('whatsapp')
      ? 'Commander sur WhatsApp'
      : params.channelScope?.includes('tiktok') || params.channelScope?.includes('instagram')
      ? 'Voir l’offre maintenant'
      : 'Profiter de l’offre';

  return { optimizedPrompt, headline: headline.slice(0, 44), ctaLabel };
}

function buildPromptRewriteCacheHash(params: {
  rawPrompt: string;
  brandName?: string;
  vertical?: StudioVertical;
  channelScope?: string;
  priceTag?: string;
  mode?: string;
  language?: string;
}): string {
  const cleanRaw = String(params.rawPrompt || '').trim();
  return (
    'studio_rw_' +
    createHash('sha256')
      .update(
        JSON.stringify({
          p: cleanRaw,
          b: params.brandName || '',
          v: params.vertical || 'general',
          c: params.channelScope || 'whatsapp_status',
          pr: params.priceTag || '',
          m: params.mode || 'prompt',
          l: params.language || 'fr',
        })
      )
      .digest('hex')
  );
}

export function hasCachedPromptRewrite(params: {
  userId?: string;
  rawPrompt: string;
  brandName?: string;
  vertical?: StudioVertical;
  channelScope?: string;
  priceTag?: string;
  mode?: string;
  language?: string;
}): boolean {
  const cleanRaw = String(params.rawPrompt || '').trim();
  if (!cleanRaw) return false;
  const db = getDb();
  const hash = buildPromptRewriteCacheHash(params);
  const row = params.userId
    ? (db.prepare('SELECT response_json FROM ai_cache_logs WHERE prompt_hash = ? AND user_id = ?').get(hash, params.userId) as { response_json: string } | undefined)
    : (db.prepare('SELECT response_json FROM ai_cache_logs WHERE prompt_hash = ?').get(hash) as { response_json: string } | undefined);
  if (!row?.response_json) return false;
  try {
    const parsed = JSON.parse(row.response_json) as { optimizedPrompt?: string };
    return Boolean(parsed?.optimizedPrompt);
  } catch {
    return false;
  }
}

export async function rewriteStudioPromptWithAi(params: {
  userId: string;
  rawPrompt: string;
  brandName?: string;
  vertical?: StudioVertical;
  channelScope?: string;
  priceTag?: string;
  mode?: string;
  language?: string;
  engine?: 'internal' | 'ai';
}): Promise<PromptRewriteResult> {
  const analysis = analyzeCampaignObjectiveForMotion({
    prompt: params.rawPrompt,
    vertical: params.vertical,
    channelScope: params.channelScope,
    mode: params.mode,
  });

  const cleanRaw = String(params.rawPrompt || '').trim();
  const internalCopy = buildInternalOptimizedPrompt({
    rawPrompt: cleanRaw,
    brandName: params.brandName,
    vertical: params.vertical,
    channelScope: params.channelScope,
    priceTag: params.priceTag,
    mode: params.mode,
    badgeText: analysis.badgeText,
  });

  const internalResult: PromptRewriteResult = {
    optimizedPrompt: internalCopy.optimizedPrompt,
    headline: internalCopy.headline,
    ctaLabel: internalCopy.ctaLabel,
    badgeText: analysis.badgeText,
    recommendedMood: analysis.recommendedMood,
    recommendedMotion: analysis.motionPreset,
    recommendedTransition: analysis.transitionStyle,
    providerUsed: 'whatsads_local_optimizer',
    engineUsed: 'internal',
    cached: false,
  };

  if (params.engine !== 'ai') {
    return internalResult;
  }

  const cfg = getAiStudioAdminConfig();
  const rewriteCacheHash = buildPromptRewriteCacheHash(params);

  const db = getDb();
  const cachedRow = db
    .prepare('SELECT response_json FROM ai_cache_logs WHERE prompt_hash = ?')
    .get(rewriteCacheHash) as { response_json: string } | undefined;

  if (cachedRow?.response_json) {
    try {
      const parsedCached = JSON.parse(cachedRow.response_json) as {
        optimizedPrompt?: string;
        headline?: string;
        ctaLabel?: string;
        badgeText?: string;
      };
      if (parsedCached.optimizedPrompt) {
        return {
          optimizedPrompt: String(parsedCached.optimizedPrompt).slice(0, 520),
          headline: String(parsedCached.headline || internalResult.headline).slice(0, 44),
          ctaLabel: String(parsedCached.ctaLabel || internalResult.ctaLabel).slice(0, 26),
          badgeText: String(parsedCached.badgeText || internalResult.badgeText).slice(0, 24).toUpperCase(),
          recommendedMood: analysis.recommendedMood,
          recommendedMotion: analysis.motionPreset,
          recommendedTransition: analysis.transitionStyle,
          providerUsed: 'gemini_flash_prompt_coach',
          engineUsed: 'ai',
          cached: true,
        };
      }
    } catch {
      // ignore corrupted cache row and re-fetch
    }
  }

  if (normalizeProviderRoutingMode(cfg.providerRoutingMode) === 'local_zero_cost') {
    throw new Error(
      'Le routage serveur actuel est en « 100% Moteur Studio Local ». Utilisez l’Optimiseur Interne Gratuit (0 cr.) ou activez le routage hybride.'
    );
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!cfg.allowGeminiCopyEnrichment || !apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'Le moteur IA avancé (Gemini) n’est pas configuré côté serveur. Aucun crédit prélevé : utilisez l’Optimiseur Interne Gratuit.'
    );
  }

  try {
    const ai = createGeminiClient(apiKey);
    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: `Tu es un directeur artistique et expert prompt engineering publicitaire (WhatsApp, TikTok, Instagram, Facebook, YouTube).
Optimise ce brief pour obtenir un visuel ou une vidéo commerciale haute conversion tout en gardant le produit réel intact si fourni.
Marque: ${params.brandName || 'Boutique'}. Secteur: ${params.vertical || 'general'}. Canal: ${params.channelScope || 'whatsapp_status'}. Prix: ${params.priceTag || 'Non précisé'}. Mode: ${params.mode || 'prompt'}. Langue: ${params.language || 'fr'}.
Brief brut: "${cleanRaw.slice(0, 420)}"

Retourne JSON avec:
- optimizedPrompt: prompt visuel riche, précis sur la lumière, l'angle, le décor et l'ambiance (max 420 caractères)
- headline: accroche courte ultra vendeuse (max 40 caractères)
- ctaLabel: appel à l'action court adapté au canal (max 24 caractères)
- badgeText: petit badge promo 2-3 mots en majuscules`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            optimizedPrompt: { type: Type.STRING },
            headline: { type: Type.STRING },
            ctaLabel: { type: Type.STRING },
            badgeText: { type: Type.STRING },
          },
        },
      },
    });
    const parsed = JSON.parse(response.text || '{}') as {
      optimizedPrompt?: string;
      headline?: string;
      ctaLabel?: string;
      badgeText?: string;
    };
    if (!parsed.optimizedPrompt) {
      throw new Error('Réponse IA vide.');
    }
    const normalized = {
      optimizedPrompt: String(parsed.optimizedPrompt).slice(0, 520),
      headline: String(parsed.headline || internalResult.headline).slice(0, 44),
      ctaLabel: String(parsed.ctaLabel || internalResult.ctaLabel).slice(0, 26),
      badgeText: String(parsed.badgeText || internalResult.badgeText).slice(0, 24).toUpperCase(),
    };

    db.prepare(`
      INSERT OR REPLACE INTO ai_cache_logs (prompt_hash, user_id, task_type, response_json, tokens_estimated, created_at)
      VALUES (?, ?, 'studio_prompt_rewrite', ?, 240, ?)
    `).run(rewriteCacheHash, params.userId, JSON.stringify(normalized), new Date().toISOString());

    return {
      ...normalized,
      recommendedMood: analysis.recommendedMood,
      recommendedMotion: analysis.motionPreset,
      recommendedTransition: analysis.transitionStyle,
      providerUsed: 'gemini_flash_prompt_coach',
      engineUsed: 'ai',
      cached: false,
    };
  } catch (err) {
    throw new Error(
      err instanceof Error && err.message.includes('crédit')
        ? err.message
        : `Le service de réécriture IA a renvoyé une erreur (${sanitizeProviderErrorMessage(err)}). Aucun crédit n’a été prélevé ; utilisez l’Optimiseur Interne Gratuit.`
    );
  }
}

function sanitizeProviderErrorMessage(err: unknown, httpStatus?: number): string {
  const raw = err instanceof Error ? err.message : String(err || 'erreur inconnue');
  const clean = raw
    .replace(/AIza[0-9A-Za-z_-]{16,}/g, '[KEY]')
    .replace(/Key\s+[0-9A-Za-z_:-]{10,}/gi, '[KEY]')
    .replace(/\s+/g, ' ')
    .trim();
  if (/exhausted|balance|top up|billing|insufficient.*credit|payment required/i.test(clean) || httpStatus === 402) {
    return 'Crédit ou solde fal.ai (FLUX) épuisé : veuillez recharger votre compte fal.ai.';
  }
  if (httpStatus === 401 || /401|unauth|api[_\s]?key|invalid.*token/i.test(clean)) {
    return 'Clé API refusée ou invalide (HTTP 401).';
  }
  if (httpStatus === 403 || /403|permission|forbidden|user is locked/i.test(clean)) {
    return 'Accès API refusé ou compte fal.ai restreint (HTTP 403).';
  }
  if (httpStatus === 404 || /404|not found/i.test(clean)) {
    return 'Modèle ou URL FLUX (FLUX_API_ENDPOINT) introuvable (HTTP 404).';
  }
  if (httpStatus === 429 || /429|quota|rate[_\s]?limit|resource_exhausted/i.test(clean)) {
    return 'Quota API dépassé (HTTP 429).';
  }
  if (/timeout|aborted|timed out/i.test(clean)) {
    return 'Délai d’attente du fournisseur dépassé.';
  }
  if (httpStatus === 400 || httpStatus === 422) {
    return `Paramètres refusés par le fournisseur (HTTP ${httpStatus})${clean ? ` : ${clean.slice(0, 140)}` : '.'}`;
  }
  return clean ? `Détail fournisseur : ${clean.slice(0, 140)}` : 'erreur fournisseur inconnue';
}

interface ProviderBufferResult {
  buffer: Buffer | null;
  error?: string;
}

function normalizeFluxApiKey(raw: string | undefined): string {
  return String(raw || '')
    .trim()
    .replace(/^["']+|["']+$/g, '')
    .replace(/^(?:Key|Bearer)\s+/i, '')
    .trim();
}

function resolveFluxSizePreset(width: number, height: number): {
  imageSizePreset: 'square_hd' | 'portrait_16_9' | 'landscape_16_9';
  aspectRatio: '1:1' | '9:16' | '16:9';
} {
  if (height > width) {
    return { imageSizePreset: 'portrait_16_9', aspectRatio: '9:16' };
  }
  if (width > height) {
    return { imageSizePreset: 'landscape_16_9', aspectRatio: '16:9' };
  }
  return { imageSizePreset: 'square_hd', aspectRatio: '1:1' };
}

export async function tryGenerateFluxBackdropBuffer(params: {
  prompt: string;
  width: number;
  height: number;
}): Promise<ProviderBufferResult> {
  const fluxKey = normalizeFluxApiKey(process.env.FAL_KEY) || normalizeFluxApiKey(process.env.FLUX_API_KEY);
  if (!fluxKey) return { buffer: null, error: 'FAL_KEY non configurée côté serveur.' };
  const endpoint = process.env.FLUX_API_ENDPOINT?.trim() || 'https://fal.run/fal-ai/flux/schnell';
  const fullPrompt = `${params.prompt}, commercial product photography background, studio lighting, ultra clean composition, no overlaid text, no watermark`;
  const safeW = Math.max(256, Math.min(1024, Math.round(params.width / 32) * 32));
  const safeH = Math.max(256, Math.min(1024, Math.round(params.height / 32) * 32));
  const { imageSizePreset, aspectRatio } = resolveFluxSizePreset(safeW, safeH);

  const isUltraOrProV11 = /flux-pro\/v1\.1-ultra|flux-2/i.test(endpoint);
  const isSchnell = /schnell/i.test(endpoint);

  const payloads: Array<Record<string, unknown>> = isUltraOrProV11
    ? [
        { prompt: fullPrompt, aspect_ratio: aspectRatio, num_images: 1 },
        { prompt: fullPrompt, image_size: imageSizePreset, num_images: 1 },
      ]
    : [
        {
          prompt: fullPrompt,
          image_size: { width: safeW, height: safeH },
          ...(isSchnell ? { num_inference_steps: 4 } : {}),
          num_images: 1,
        },
        {
          prompt: fullPrompt,
          image_size: imageSizePreset,
          num_images: 1,
        },
      ];

  let lastError = 'Échec génération FLUX.';
  try {
    for (let attempt = 0; attempt < payloads.length; attempt++) {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Key ${fluxKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payloads[attempt]),
        signal: AbortSignal.timeout(40_000),
      });
      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        lastError = `Échec FLUX HTTP ${resp.status} — ${sanitizeProviderErrorMessage(errText, resp.status)}`;
        if ((resp.status === 400 || resp.status === 422) && attempt + 1 < payloads.length) {
          continue;
        }
        return { buffer: null, error: lastError };
      }

      const data = (await resp.json()) as {
        images?: Array<{ url?: string }>;
        image?: { url?: string };
        request_id?: string;
      };
      const imageUrl = data?.images?.[0]?.url || data?.image?.url;
      if (!imageUrl) {
        if (data?.request_id && /queue\.fal\.run/i.test(endpoint)) {
          return {
            buffer: null,
            error: 'FLUX_API_ENDPOINT pointe vers queue.fal.run (asynchrone). Utilisez https://fal.run/fal-ai/flux/schnell.',
          };
        }
        return { buffer: null, error: 'Réponse FLUX invalide : aucune image retournée.' };
      }
      if (imageUrl.startsWith('data:image/')) {
        const b64 = imageUrl.split(',')[1] || '';
        if (!b64) return { buffer: null, error: 'Image base64 FLUX vide.' };
        return { buffer: Buffer.from(b64, 'base64') };
      }
      const imgResp = await fetch(imageUrl, { signal: AbortSignal.timeout(15_000) });
      if (!imgResp.ok) {
        return { buffer: null, error: `Échec téléchargement image FLUX (HTTP ${imgResp.status}).` };
      }
      return { buffer: Buffer.from(await imgResp.arrayBuffer()) };
    }
    return { buffer: null, error: lastError };
  } catch (err) {
    return { buffer: null, error: `Échec connexion FLUX : ${sanitizeProviderErrorMessage(err)}` };
  }
}

async function tryGenerateFluxEditBuffer(params: {
  prompt: string;
  aspectRatio: StudioAspectRatio;
  productImageBase64?: string;
  imageBuffer?: Buffer;
  mode: string;
  preserveProductPixels: boolean;
}): Promise<ProviderBufferResult> {
  const fluxKey = process.env.FAL_KEY?.trim() || process.env.FLUX_API_KEY?.trim();
  if (!fluxKey) {
    return { buffer: null, error: 'FAL_KEY / FLUX_API_KEY non configurée' };
  }

  let imageDataUri = '';
  if (params.productImageBase64) {
    const raw = params.productImageBase64.trim();
    imageDataUri = raw.startsWith('data:image/')
      ? raw
      : `data:image/png;base64,${raw.includes(',') ? raw.split(',')[1] : raw}`;
  } else if (params.imageBuffer && params.imageBuffer.byteLength > 0) {
    imageDataUri = `data:image/png;base64,${params.imageBuffer.toString('base64')}`;
  }

  if (!imageDataUri) {
    return { buffer: null, error: 'Image source manquante pour FLUX Edit' };
  }

  const endpoint =
    process.env.FLUX_EDIT_ENDPOINT?.trim() || 'https://fal.run/fal-ai/flux-pro/kontext';
  const fidelityClause = params.preserveProductPixels
    ? 'STRICT FIDELITY: Keep the exact shape, brand logo, label text, colors, and packaging of the reference product 100% unaltered. '
    : 'Integrate the attached product cleanly into a high-end commercial scene. ';
  const fullPrompt = `${fidelityClause}Mode: ${params.mode}. Scene instruction: ${params.prompt}. Commercial photography, studio lighting, ultra clean composition, no overlaid text, no watermark.`;

  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Key ${fluxKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        prompt: fullPrompt,
        image_url: imageDataUri,
        aspect_ratio: params.aspectRatio,
        guidance_scale: 3.5,
        num_images: 1,
      }),
      signal: AbortSignal.timeout(35_000),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return {
        buffer: null,
        error: `FLUX Edit HTTP ${resp.status}${errText ? ` (${sanitizeProviderErrorMessage(errText)})` : ''}`,
      };
    }

    const data = (await resp.json()) as {
      images?: Array<{ url?: string }>;
      image?: { url?: string };
    };
    const imageUrl = data?.images?.[0]?.url || data?.image?.url;
    if (!imageUrl) return { buffer: null, error: 'FLUX Edit n’a renvoyé aucune image' };

    const imgResp = await fetch(imageUrl, { signal: AbortSignal.timeout(20_000) });
    if (!imgResp.ok) {
      return { buffer: null, error: `Téléchargement image FLUX Edit HTTP ${imgResp.status}` };
    }
    return { buffer: Buffer.from(await imgResp.arrayBuffer()) };
  } catch (err) {
    return { buffer: null, error: `FLUX Edit : ${sanitizeProviderErrorMessage(err)}` };
  }
}

async function harmonizeProductCutoutWithScene(params: {
  productPngBuffer: Buffer;
  accentHex: string;
  bgTopHex: string;
  isLightScene: boolean;
  preserveProductPixels?: boolean;
  skipBottomOcclusion?: boolean;
}): Promise<Buffer> {
  try {
    const meta = await sharp(params.productPngBuffer).metadata();
    const w = meta.width || 0;
    const h = meta.height || 0;
    if (w < 8 || h < 8) return params.productPngBuffer;

    const parseHex = (hex: string): [number, number, number] => {
      const c = hex.replace('#', '');
      if (c.length === 6) {
        return [parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16)];
      }
      return [16, 185, 129];
    };

    const [ar, ag, ab] = parseHex(params.accentHex);
    const [br, bg, bb] = parseHex(params.bgTopHex);
    const tintR = Math.round(ar * 0.45 + br * 0.55);
    const tintG = Math.round(ag * 0.45 + bg * 0.55);
    const tintB = Math.round(ab * 0.45 + bb * 0.55);

    const { data, info } = await sharp(params.productPngBuffer)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const raw = Buffer.from(data);
    const blendRate = params.preserveProductPixels ? 0.045 : 0.09;
    const bottomOcclusionStart = Math.floor(h * 0.82);

    for (let y = 0; y < h; y++) {
      const isBottomOcclusion = !params.skipBottomOcclusion && y >= bottomOcclusionStart;
      const occlusionFactor = isBottomOcclusion
        ? 1.0 - ((y - bottomOcclusionStart) / (h - bottomOcclusionStart)) * 0.14
        : 1.0;

      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const alpha = raw[idx + 3];
        if (alpha < 12) continue;

        let r = raw[idx];
        let g = raw[idx + 1];
        let b = raw[idx + 2];

        // Soft ambient bounce tinting
        r = Math.round(r * (1 - blendRate) + tintR * blendRate);
        g = Math.round(g * (1 - blendRate) + tintG * blendRate);
        b = Math.round(b * (1 - blendRate) + tintB * blendRate);

        // Ground contact ambient occlusion on base
        if (isBottomOcclusion) {
          r = Math.max(0, Math.min(255, Math.round(r * occlusionFactor)));
          g = Math.max(0, Math.min(255, Math.round(g * occlusionFactor)));
          b = Math.max(0, Math.min(255, Math.round(b * occlusionFactor)));
        }

        raw[idx] = r;
        raw[idx + 1] = g;
        raw[idx + 2] = b;
      }
    }

    return await sharp(raw, {
      raw: { width: info.width, height: info.height, channels: 4 },
    })
      .png()
      .toBuffer();
  } catch {
    return params.productPngBuffer;
  }
}

const BACKDROP_AI_DIRECTIVES: Record<TemplateBackdropKey, string> = {
  mannequin_editorial_arch: 'editorial high fashion lookbook travertine architectural arch studio, natural warm sunlight rays, beige plaster plinth, high-end commercial staging',
  mannequin_boutique_counter: 'luxury artisan boutique marble counter display, warm golden ambient lights, refined brass shelving and editorial commercial ambiance',
  studio_light: 'pure white bright cyclorama photography studio, soft diffused softbox lighting, minimal porcelain podium, high-key luxury clean aesthetic',
  marble_luxury: 'dark obsidian and gold veined Calacatta marble luxury showroom, warm golden rim lighting, chamfered stone plinth',
  neon_tech: 'futuristic dark midnight cyber studio, subtle cyan and violet rim lighting, reflective sleek tech pedestal',
  sunset_warm: 'warm golden hour terracotta and amber Mediterranean archway backdrop, soft sunbeam shadows, travertine stone podium',
  craft_table: 'authentic warm oak wood table surface, natural sunlit artisan atelier background, soft organic depth of field',
  emerald_brand: 'deep rich emerald velvet luxury boutique showcase, soft studio spotlight and subtle warm gold highlights',
  kitchen_food: 'gourmet chef kitchen, warm rustic butcher block wood or slate serving surface, appetizing warm copper and amber bokeh background lights, culinary atmosphere',
  nature_fresh: 'natural fresh organic botanical garden setting, warm dappled morning sunlight, smooth riverstone plinth, fresh greenery backdrop',
  modern_interior: 'bright contemporary sunlit architectural interior, warm travertine stone plinth, minimalist stucco arches, editorial boutique ambiance',
  executive_office: 'refined executive boardroom and brass architectural showroom, slate podium, confident warm studio lighting for fintech & B2B services',
  clinical_clean: 'ultra-clean luminous wellness & clinical aesthetic, frosted glass shelves, soft teal ambient glow, trustworthy medical/pharma studio',
  showroom_auto: 'dramatic dark automotive showroom floor, sleek brushed slate reflections, sharp red and crisp white overhead studio light strips',
  cafe_bistro: 'cozy artisan coffee roastery and patisserie counter, rich espresso wood tones, warm golden filament bokeh lights',
  event_stage: 'dramatic VIP concert and event stage lighting, soft volumetric violet and magenta beams, sleek reflective showcase plinth',
  sport_arena: 'high-energy athletic locker/arena studio floor, matte graphite textures, vibrant lime and electric cyan rim lighting',
  academy_campus: 'modern innovation campus & masterclass library desk, warm indigo and amber ambient architectural lighting',
  catalog_travertine: 'minimalist warm cream travertine stone gallery shelves with subtle brushed brass architectural framing and soft diffused natural light',
  catalog_obsidian: 'ultra-luxury dark obsidian marble showroom with fine champagne gold veining and crisp architectural spotlight ambiance',
  catalog_culinary: 'refined dark slate and smoked oak culinary table presentation with warm amber restaurant ambiance in background',
  catalog_tech_glass: 'contemporary industrial design showroom with brushed dark anodized aluminum and smoked frosted architectural glass',
  catalog_botanical_linen: 'clean organic beige linen surface with river stone accents and gentle sunlit eucalyptus leaf shadows',
  catalog_executive: 'contemporary architectural interior of warm concrete, walnut timber slats, and bright daylight glass reflections',
};

export async function generateStudioVisualAsset(input: StudioGenerateInput): Promise<GeneratedStudioMediaOutput> {
  const cfg = getAiStudioAdminConfig();
  const ratio: StudioAspectRatio =
    input.aspectRatio === '1:1' || input.aspectRatio === '16:9' || input.aspectRatio === '4:5'
      ? input.aspectRatio
      : '9:16';
  const { width, height } = getDimensionsForAspect(ratio);
  const vertical: StudioVertical = input.vertical || 'general';
  const sectorMeta = TEMPLATE_CATEGORY_META[mapCategoryFromVertical(vertical)];
  let backdrop: StudioBackdropStyle =
    input.backdropStyle ||
    (vertical !== 'general' && vertical !== 'promo' ? sectorMeta.defaultBackdrop : 'emerald_brand');
  if (!input.backdropStyle && vertical === 'restaurant') {
    backdrop = 'kitchen_food';
  }
  const palette = getVerticalPalette(
    vertical,
    backdrop,
    input.accentColor,
    input.primaryColor,
    input.colorOverrides
  );
  const direction = await resolveArtDirection(input);

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatsads-studio-'));
  try {
    const cleanOutputPath = path.join(workDir, 'final_clean.png');

    // Hybrid AI visual routing (FLUX for AI scenes, studio staging, mannequin & catalog AI backdrops; local ONNX + backdrops fallback)
    let aiBackdropBuffer: Buffer | null = null;
    let aiStagedFullImageBuffer: Buffer | null = null;
    let routingProviderLabel = direction.providerUsed;
    const providerErrors: string[] = [];

    const hasRealProductPhoto = Boolean(input.productImageBase64);
    const routingMode = normalizeProviderRoutingMode(cfg.providerRoutingMode);
    const explicitRenderEngine = input.renderEngine;
    const customBackdropRow = getCustomBackdropRowSync(backdrop);
    const backdropDirective =
      (BACKDROP_AI_DIRECTIVES as Record<string, string>)[backdrop] ||
      customBackdropRow?.prompt_used ||
      BACKDROP_AI_DIRECTIVES.emerald_brand;
    const enrichedScenePrompt = `${input.prompt}. Setting: ${backdropDirective}`;

    if (input.mode === 'catalog' || input.mode === 'catalog_ai') {
      if ((input.mode === 'catalog_ai' || explicitRenderEngine === 'ai') && explicitRenderEngine !== 'internal') {
        if (routingMode === 'local_zero_cost') {
          routingProviderLabel = 'whatsads_local_catalog_forced';
        } else {
          const fluxCatalogRes = await tryGenerateFluxBackdropBuffer({
            prompt: `${input.prompt || 'Boutique luxury product catalog display'}. Setting: ${backdropDirective}`,
            width,
            height,
          });
          aiBackdropBuffer = fluxCatalogRes.buffer;
          if (fluxCatalogRes.error) providerErrors.push(fluxCatalogRes.error);
          if (!aiBackdropBuffer) {
            const detail = providerErrors.length > 0 ? ` Détail : ${providerErrors.join(' · ')}.` : '';
            throw new Error(
              `Le décor catalogue sur-mesure par FLUX nécessite une clé FAL_KEY active côté serveur.${detail} Aucun crédit n’a été prélevé : utilisez notre système interne local (0 FCFA API).`
            );
          }
          routingProviderLabel = 'flux_catalog_hybrid';
        }
      }
    } else if (input.mode === 'mannequin' || input.mode === 'mannequin_local') {
      if (input.mode === 'mannequin_local' || explicitRenderEngine === 'internal' || routingMode === 'local_zero_cost') {
        routingProviderLabel = 'whatsads_internal_mannequin_studio';
      } else {
        if (hasRealProductPhoto) {
          const fluxMannequinRes = await tryGenerateFluxEditBuffer({
            prompt: `${enrichedScenePrompt}. Editorial fashion/product lookbook with a realistic model wearing or holding the product naturally.`,
            aspectRatio: ratio,
            productImageBase64: input.productImageBase64,
            mode: 'mannequin',
            preserveProductPixels: input.preserveProductPixels !== false,
          });
          aiStagedFullImageBuffer = fluxMannequinRes.buffer;
          if (fluxMannequinRes.error) providerErrors.push(fluxMannequinRes.error);
          if (aiStagedFullImageBuffer) {
            routingProviderLabel = 'flux_kontext_mannequin';
          }
        }
      }
    } else if (input.mode === 'enhance' || input.mode === 'enhance_ai') {
      const wantsLocalEnhance =
        (input.mode === 'enhance' && explicitRenderEngine !== 'ai') ||
        explicitRenderEngine === 'internal' ||
        routingMode === 'local_zero_cost';
      if (wantsLocalEnhance) {
        // Retouche HD locale conserve la photo originale complète sans régénérer l'arrière-plan par IA
        routingProviderLabel =
          routingProviderLabel === 'whatsads_local_studio'
            ? 'whatsads_local_enhance'
            : routingProviderLabel;
      } else {
        if (hasRealProductPhoto) {
          const fluxEnhanceRes = await tryGenerateFluxEditBuffer({
            prompt: `Creative commercial photo retouching, studio relighting, color grading and aesthetic decor enhancement keeping the real product crisp and authentic. ${enrichedScenePrompt}`,
            aspectRatio: ratio,
            productImageBase64: input.productImageBase64,
            mode: 'enhance_ai',
            preserveProductPixels: input.preserveProductPixels !== false,
          });
          aiStagedFullImageBuffer = fluxEnhanceRes.buffer;
          if (fluxEnhanceRes.error) providerErrors.push(fluxEnhanceRes.error);
          if (aiStagedFullImageBuffer) {
            routingProviderLabel = 'flux_kontext_enhance';
          }
        }
        if (!aiStagedFullImageBuffer) {
          const detail = providerErrors.length > 0 ? ` Détail : ${providerErrors.join(' · ')}.` : '';
          throw new Error(
            `Le mode « Retouche & Décor IA (FLUX) » nécessite une clé FAL_KEY active côté serveur.${detail} Aucun crédit n’a été prélevé. Vous pouvez basculer sur « Notre système interne (Local) » pour une retouche HD immédiate sans API externe.`
          );
        }
      }
    } else if (
      input.mode === 'prompt_local' ||
      input.mode === 'bg_replace_local' ||
      input.mode === 'studio_shot_local' ||
      routingMode === 'local_zero_cost' ||
      explicitRenderEngine === 'internal'
    ) {
      routingProviderLabel =
        input.mode === 'bg_replace_local' || input.mode === 'bg_replace'
          ? 'whatsads_local_bg_replace'
          : input.mode === 'studio_shot_local' || input.mode === 'studio_shot'
          ? 'whatsads_local_studio_shot'
          : 'whatsads_local_prompt';
    } else {
      if (
        hasRealProductPhoto &&
        (input.mode === 'bg_replace' || input.mode === 'studio_shot' || input.mode === 'prompt') &&
        (routingMode === 'flux_first' || routingMode === 'hybrid_flux_local')
      ) {
        const fluxEditPrompt =
          input.mode === 'bg_replace'
            ? `Clean background replacement and photorealistic commercial product staging with natural contact shadows and reflections. ${enrichedScenePrompt}`
            : enrichedScenePrompt;
        const fluxEditRes = await tryGenerateFluxEditBuffer({
          prompt: fluxEditPrompt,
          aspectRatio: ratio,
          productImageBase64: input.productImageBase64,
          mode: input.mode,
          preserveProductPixels: input.preserveProductPixels !== false,
        });
        aiStagedFullImageBuffer = fluxEditRes.buffer;
        if (fluxEditRes.error) providerErrors.push(fluxEditRes.error);
        if (aiStagedFullImageBuffer) {
          routingProviderLabel =
            input.mode === 'prompt'
              ? 'flux_kontext_prompt'
              : input.mode === 'bg_replace'
              ? 'flux_kontext_bg_replace'
              : 'flux_kontext_studio';
        }
      }

      if (
        explicitRenderEngine === 'ai' &&
        (input.mode === 'bg_replace' || input.mode === 'studio_shot') &&
        hasRealProductPhoto &&
        !aiStagedFullImageBuffer
      ) {
        const detail = providerErrors.length > 0 ? ` Détail : ${providerErrors.join(' · ')}.` : '';
        const modeLabel =
          input.mode === 'bg_replace'
            ? 'Détourage & Décor créatif IA (FLUX)'
            : 'Shoot publicitaire studio IA (FLUX)';
        throw new Error(
          `Le mode « ${modeLabel} » nécessite une clé FAL_KEY active côté serveur.${detail} Aucun crédit n’a été prélevé. Vous pouvez basculer sur « Notre système interne (Local) » pour un rendu studio HD immédiat sans API externe.`
        );
      }

      if (!aiStagedFullImageBuffer) {
        const fluxRes = await tryGenerateFluxBackdropBuffer({
          prompt: enrichedScenePrompt,
          width,
          height,
        });
        aiBackdropBuffer = fluxRes.buffer;
        if (fluxRes.error) providerErrors.push(fluxRes.error);
        if (aiBackdropBuffer) {
          routingProviderLabel = 'flux_2_klein_hybrid';
        } else if (
          explicitRenderEngine === 'ai' &&
          (input.mode === 'bg_replace' || input.mode === 'studio_shot')
        ) {
          const detail = providerErrors.length > 0 ? ` Détail : ${providerErrors.join(' · ')}.` : '';
          const modeLabel =
            input.mode === 'bg_replace'
              ? 'Détourage & Décor créatif IA (FLUX)'
              : 'Shoot publicitaire studio IA (FLUX)';
          throw new Error(
            `Le mode « ${modeLabel} » nécessite une clé FAL_KEY active côté serveur.${detail} Aucun crédit n’a été prélevé. Vous pouvez basculer sur « Notre système interne (Local) » pour un rendu studio HD immédiat sans API externe.`
          );
        }
      }
    }

    const providerDetail = providerErrors.length > 0 ? ` Détail : ${providerErrors.join(' · ')}.` : '';

    if (
      input.mode === 'mannequin' &&
      explicitRenderEngine !== 'internal' &&
      routingMode !== 'local_zero_cost' &&
      !aiStagedFullImageBuffer
    ) {
      throw new Error(
        `Le mode « Mannequin IA (FLUX) » nécessite une clé FAL_KEY active côté serveur.${providerDetail} Aucun crédit n’a été prélevé. Vous pouvez basculer sur « Notre système interne » pour un détourage & décor HD immédiat sans API externe.`
      );
    }

    if (
      input.mode === 'prompt' &&
      !aiBackdropBuffer &&
      !aiStagedFullImageBuffer &&
      routingMode !== 'local_zero_cost' &&
      explicitRenderEngine !== 'internal'
    ) {
      throw new Error(
        hasRealProductPhoto
          ? `La génération de décor IA par prompt (FLUX) nécessite une clé FAL_KEY active côté serveur.${providerDetail} Aucun crédit n’a été prélevé. Basculez sur « Moteur interne (Local) » ou utilisez « Retouche & Décor » pour un montage immédiat sur nos décors HD locaux.`
          : `La génération 100% IA par prompt sans photo produit nécessite une clé FAL_KEY / FLUX active côté serveur.${providerDetail} Aucun crédit n’a été prélevé. Basculez sur « Moteur interne (Local) » ou importez une photo pour profiter immédiatement de nos décors studio HD embarqués.`
      );
    }

    const safeTop = ratio === '9:16' ? Math.round(height * 0.08) : Math.round(height * 0.07);
    const safeBottom = ratio === '9:16' ? Math.round(height * 0.74) : Math.round(height * 0.92);
    const safeHeight = safeBottom - safeTop;
    const cx = Math.round(width / 2);

    const headlineLines = input.hideTextOverlay
      ? []
      : wrapTextLines(direction.headline, ratio === '16:9' ? 28 : 20, 2);
    const subtitleLines = input.hideTextOverlay || !direction.subtitle
      ? []
      : wrapTextLines(direction.subtitle, ratio === '16:9' ? 36 : 26, 2);
    const brandClean = input.brandName?.trim() ? input.brandName.trim() : '';

    if (input.mode === 'catalog' || input.mode === 'catalog_ai') {
      const items = Array.isArray(input.catalogItems) ? input.catalogItems.slice(0, 6) : [];
      if (items.length < 2) {
        throw new Error('Le mode Catalogue nécessite au moins 2 articles ou services (jusqu’à 6).');
      }

      const qrSize = ratio === '9:16' ? 76 : 64;
      const qrPngPath = path.join(workDir, 'qr.png');
      const hasQr =
        !input.hideTextOverlay && Boolean(input.destinationUrl?.trim())
          ? await generateQrPngFile(input.destinationUrl, qrPngPath, qrSize, '#0f172a', '#ffffff')
          : false;

      let photoBackdropPath = getPhotorealisticBackdropPath(backdrop);
      if (!photoBackdropPath) {
        const customBackdrop = await resolveCustomBackdropBuffer(backdrop);
        if (customBackdrop) {
          photoBackdropPath = path.join(workDir, 'custom_backdrop_plate.jpg');
          fs.writeFileSync(photoBackdropPath, customBackdrop.buffer);
        }
      }
      const themeSpec = resolveBackdropTheme(
        backdrop,
        vertical,
        input.accentColor,
        input.primaryColor,
        input.colorOverrides
      );
      const usePhotoPlate = Boolean(aiBackdropBuffer || photoBackdropPath);

      const catalogSvg = renderEditorialCatalogSvgToPng({
        width,
        height,
        aspectRatio: ratio,
        backdrop,
        vertical,
        customAccent: input.accentColor,
        customPrimary: input.primaryColor,
        colorOverrides: input.colorOverrides,
        textStyle: input.textStyle,
        overlayPositions: input.overlayPositions,
        catalogLayout: input.catalogLayout || (sectorMeta.offerType === 'service' ? 'service_menu' : 'grid_glass'),
        brandName: brandClean,
        badgeText: input.badgeText,
        headline: direction.headline || (brandClean ? '' : 'Sélection Produits & Services'),
        subtitle: input.subtitle,
        ctaLabel: direction.ctaLabel,
        hasQr,
        qrSize,
        items: items.map((it) => ({
          title: it.title,
          priceLabel: it.priceLabel,
          tagLabel: it.tagLabel,
          hasPhoto: Boolean(it.imageBase64 && it.imageBase64.trim()),
        })),
        hideTextOverlay: input.hideTextOverlay,
        skipBaseBackground: usePhotoPlate,
      });

      const basePngPath = path.join(workDir, 'catalog_base.png');
      if (usePhotoPlate) {
        const sourcePlatePath = aiBackdropBuffer
          ? path.join(workDir, 'catalog_flux_raw.png')
          : photoBackdropPath!;
        if (aiBackdropBuffer) {
          fs.writeFileSync(sourcePlatePath, aiBackdropBuffer);
        }
        const photoSceneSized = path.join(workDir, 'catalog_photo_plate.png');
        const convertArgs = [
          sourcePlatePath,
          '-auto-orient',
          '-resize',
          `${width}x${height}^`,
          '-gravity',
          'center',
          '-extent',
          `${width}x${height}`,
        ];
        if (!aiBackdropBuffer && themeSpec.photoTintHex) {
          convertArgs.push('-fill', themeSpec.photoTintHex, '-colorize', '22%');
        }
        convertArgs.push(photoSceneSized);
        await execMediaBin(CONVERT_BIN, convertArgs, { timeout: 20_000 });

        const overlaySvgPath = path.join(workDir, 'catalog_overlay.png');
        fs.writeFileSync(overlaySvgPath, catalogSvg.pngBuffer);
        await execMediaBin(CONVERT_BIN, [photoSceneSized, overlaySvgPath, '-composite', basePngPath], {
          timeout: 20_000,
        });
        if (!aiBackdropBuffer && routingProviderLabel === 'whatsads_local_studio') {
          routingProviderLabel = 'whatsads_photoreal_catalog_studio';
        }
      } else {
        fs.writeFileSync(basePngPath, catalogSvg.pngBuffer);
      }

      const compositeArgs: string[] = [basePngPath];
      if (hasQr) {
        compositeArgs.push(
          qrPngPath,
          '-geometry',
          `+${catalogSvg.qrRect.x}+${catalogSvg.qrRect.y}`,
          '-composite'
        );
      }

      for (let i = 0; i < items.length; i++) {
        if (!items[i].imageBase64 || !items[i].imageBase64!.trim()) continue;
        const imgBuf = decodeBase64ImageBuffer(items[i].imageBase64!);
        const rect = catalogSvg.cellRects[i];
        const itemImgPath = await prepareProductCutoutFile({
          sourceBuffer: imgBuf,
          workDir,
          fileStem: `cat_${i}`,
          removeBackground: Boolean(input.removeBackground),
          enhanceLighting: true,
          maxWidth: Math.max(80, rect.w),
          maxHeight: Math.max(80, rect.h),
        });

        const itemMeta = await sharp(itemImgPath).metadata();
        const iw = itemMeta.width || rect.w;
        const ih = itemMeta.height || rect.h;
        const offsetX = rect.x + Math.max(0, Math.round((rect.w - iw) / 2));
        const offsetY = rect.y + Math.max(0, Math.round((rect.h - ih) / 2));
        compositeArgs.push(itemImgPath, '-geometry', `+${offsetX}+${offsetY}`, '-composite');
      }
      compositeArgs.push('-strip', cleanOutputPath);
      await execMediaBin(CONVERT_BIN, compositeArgs, { timeout: 30_000 });
    } else {
      // Single visual or Real Product Staging (prompt / enhance / bg_replace / studio_shot / mannequin)
      const hasProductPhoto = Boolean(input.productImageBase64);
      let preparedProductPath: string | null = null;
      let prodW = 0;
      let prodH = 0;

      const customRow = getCustomBackdropRowSync(backdrop);
      const customAnchorX = customRow ? Number(customRow.anchor_x_pct || 0) : 0;
      const customAnchorY = customRow ? Number(customRow.anchor_y_pct || 0) : 0;
      const customScale = customRow ? Number(customRow.default_scale || 1) : 1;

      const rawT = input.productTransform || {};
      const tOffsetX = Math.max(-50, Math.min(50, Number(rawT.offsetX ?? customAnchorX) || 0));
      const tOffsetY = Math.max(-50, Math.min(50, Number(rawT.offsetY ?? customAnchorY) || 0));
      const tScale = Math.max(0.4, Math.min(2.0, Number(rawT.scale ?? customScale) || 1));
      const tFitMode: 'contain' | 'cover' = rawT.fitMode === 'cover' ? 'cover' : 'contain';
      const tRotDeg = Math.max(-180, Math.min(180, Number(rawT.rotationDeg ?? 0) || 0));

      const isLandscape = ratio === '16:9' || width > height;
      const baseBoxW = isLandscape
        ? Math.round(width * (input.hideTextOverlay ? 0.78 : 0.46))
        : Math.round(width * (input.hideTextOverlay ? 0.82 : 0.74));
      const baseBoxH = isLandscape
        ? Math.round(height * (input.hideTextOverlay ? 0.80 : 0.76))
        : input.hideTextOverlay
        ? Math.round(height * 0.78)
        : Math.round(safeHeight * (ratio === '9:16' ? 0.60 : 0.66));

      const stageBoxW = Math.max(80, Math.round(baseBoxW * tScale));
      const stageBoxH = Math.max(80, Math.round(baseBoxH * tScale));

      // Skip local ONNX cutout when FLUX Kontext already generated the complete staged product photo
      if (hasProductPhoto && input.productImageBase64 && !aiStagedFullImageBuffer) {
        const prodBuf = decodeBase64ImageBuffer(input.productImageBase64);
        const isEnhanceMode = input.mode === 'enhance' || input.mode === 'enhance_ai';
        const shouldRemoveBg = isEnhanceMode
          ? false
          : input.removeBackground === false
          ? false
          : input.mode === 'bg_replace' ||
            input.mode === 'bg_replace_local' ||
            input.mode === 'studio_shot' ||
            input.mode === 'studio_shot_local' ||
            input.mode === 'mannequin' ||
            input.mode === 'mannequin_local' ||
            Boolean(input.removeBackground);

        preparedProductPath = await prepareProductCutoutFile({
          sourceBuffer: prodBuf,
          workDir,
          fileStem: 'product',
          removeBackground: shouldRemoveBg,
          enhanceLighting: true,
          maxWidth: stageBoxW,
          maxHeight: stageBoxH,
          fitMode: tFitMode,
          allowUpscale: tScale > 1.01 || tFitMode === 'cover',
        });

        if (Math.abs(tRotDeg) >= 0.5) {
          const rotatedProd = await sharp(preparedProductPath)
            .rotate(tRotDeg, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
            .png()
            .toBuffer();
          fs.writeFileSync(preparedProductPath, rotatedProd);
        }

        const prodMeta = await sharp(preparedProductPath).metadata();
        prodW = prodMeta.width || stageBoxW;
        prodH = prodMeta.height || stageBoxH;
      }

      const defaultCenterX = isLandscape
        ? input.hideTextOverlay
          ? cx
          : Math.round(width * 0.72)
        : cx;
      const defaultCenterY = isLandscape
        ? Math.round(height * (input.hideTextOverlay ? 0.52 : 0.54))
        : input.hideTextOverlay
        ? Math.round(height * 0.52)
        : Math.round(safeTop + safeHeight * 0.54);

      const prodCenterX = Math.round(defaultCenterX + (tOffsetX / 100) * width);
      const prodCenterY = Math.round(defaultCenterY + (tOffsetY / 100) * height);

      const baseScenePath = path.join(workDir, 'base_scene.png');
      let photoBackdropPath = getPhotorealisticBackdropPath(backdrop);
      let customBackdropMime = 'image/jpeg';
      let customBackdropShadowDataUrl: string | null = null;
      const customOverrideDataUrl = input.customLayerOverrides?.cleanPlateOverrideDataUrl;
      if (customOverrideDataUrl && customOverrideDataUrl.startsWith('data:image/')) {
        const match = customOverrideDataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
        if (match) {
          customBackdropMime = match[1].includes('png') ? 'image/png' : 'image/jpeg';
          const ext = customBackdropMime === 'image/png' ? 'png' : 'jpg';
          photoBackdropPath = path.join(workDir, `custom_override_plate.${ext}`);
          fs.writeFileSync(photoBackdropPath, Buffer.from(match[2], 'base64'));
        }
      }
      if (!photoBackdropPath) {
        const customBackdrop = await resolveCustomBackdropBuffer(backdrop);
        if (customBackdrop) {
          customBackdropMime = customBackdrop.mimeType || 'image/jpeg';
          customBackdropShadowDataUrl = customBackdrop.shadowLayerDataUrl || null;
          const ext = customBackdropMime === 'image/png' ? 'png' : 'jpg';
          photoBackdropPath = path.join(workDir, `custom_backdrop_plate.${ext}`);
          fs.writeFileSync(photoBackdropPath, customBackdrop.buffer);
        }
      } else if (customOverrideDataUrl && !customBackdropShadowDataUrl) {
        const customBackdropMeta = await resolveCustomBackdropBuffer(backdrop).catch(() => null);
        if (customBackdropMeta?.shadowLayerDataUrl) {
          customBackdropShadowDataUrl = customBackdropMeta.shadowLayerDataUrl;
        }
      }
      const themeSpec = resolveBackdropTheme(
        backdrop,
        vertical,
        input.accentColor,
        input.primaryColor,
        input.colorOverrides
      );
      const hasAiBackground = Boolean(aiStagedFullImageBuffer || aiBackdropBuffer);
      const hasScenicBackdrop = Boolean(hasAiBackground || photoBackdropPath);

      const hasCustomLayers = Boolean(input.customLayerOverrides?.layers?.length);
      const sceneColors = input.customLayerOverrides?.sceneColorSettings || null;
      let compositedAlphaBackdropWithGradient = false;

      if (aiStagedFullImageBuffer || aiBackdropBuffer) {
        const bgSource = aiStagedFullImageBuffer || aiBackdropBuffer!;
        const rawBgPath = path.join(workDir, 'ai_bg_raw');
        fs.writeFileSync(rawBgPath, bgSource);
        await execMediaBin(
          CONVERT_BIN,
          [
            rawBgPath,
            '-auto-orient',
            '-resize',
            `${width}x${height}^`,
            '-gravity',
            'center',
            '-extent',
            `${width}x${height}`,
            baseScenePath,
          ],
          { timeout: 20_000 }
        );
      } else if (photoBackdropPath) {
        const photoSceneRaw = path.join(workDir, 'photo_bg_sized.png');
        const resizedPlateBuf = await sharp(photoBackdropPath)
          .rotate()
          .resize(width, height, { fit: 'cover', position: 'center' })
          .ensureAlpha()
          .png()
          .toBuffer();

        // Check if custom plate has native transparency (transparent PNG, SVG, or pngalpha EPS/AI)
        const plateRaw = await sharp(resizedPlateBuf).raw().toBuffer({ resolveWithObject: true });
        let alphaHoleCount = 0;
        if (customBackdropMime === 'image/png' || plateRaw.info.channels === 4) {
          for (let i = 3; i < plateRaw.data.length; i += 4) {
            if (plateRaw.data[i] < 245) alphaHoleCount++;
          }
        }
        const hasPlateAlpha = alphaHoleCount / Math.max(1, width * height) >= 0.015;

        if (hasPlateAlpha) {
          const gradTop = sceneColors?.backdropTintColor || themeSpec.bgTop;
          const gradBot = sceneColors?.backdropTintSecondaryColor || themeSpec.bgBottom;
          const gradSvg = Buffer.from(
            `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
              `<defs><linearGradient id="bgGrad" x1="0%" y1="0%" x2="35%" y2="100%">` +
              `<stop offset="0%" stop-color="${gradTop}"/>` +
              `<stop offset="100%" stop-color="${gradBot}"/>` +
              `</linearGradient></defs>` +
              `<rect width="100%" height="100%" fill="url(#bgGrad)"/>` +
              `</svg>`
          );
          await sharp(gradSvg)
            .resize(width, height)
            .composite([{ input: resizedPlateBuf, left: 0, top: 0, blend: 'over' }])
            .png()
            .toFile(photoSceneRaw);
          compositedAlphaBackdropWithGradient = true;
        } else {
          if (!hasCustomLayers && themeSpec.photoTintHex) {
            const tintedPlate = await recolorStudioBackdropBuffer(
              resizedPlateBuf,
              themeSpec.photoTintHex,
              32,
              themeSpec.bgBottom
            );
            fs.writeFileSync(photoSceneRaw, tintedPlate);
          } else {
            fs.writeFileSync(photoSceneRaw, resizedPlateBuf);
          }
        }

        if (!hasProductPhoto && !hasCustomLayers) {
          const emblemOverlay = renderEditorialSceneSvgToPng({
            width,
            height,
            aspectRatio: ratio,
            backdrop,
            vertical,
            customAccent: input.accentColor,
            customPrimary: input.primaryColor,
            colorOverrides: input.colorOverrides,
            brandName: brandClean,
            headlineLines: [],
            subtitleLines: [],
            priceTag: input.priceTag,
            ctaLabel: '',
            hasProductPhoto: false,
            hideTextOverlay: true,
            showCenterEmblemWhenNoPhoto: true,
            skipBaseBackground: true,
          });
          const emblemPath = path.join(workDir, 'emblem_overlay.png');
          fs.writeFileSync(emblemPath, emblemOverlay);
          await execMediaBin(CONVERT_BIN, [photoSceneRaw, emblemPath, '-composite', baseScenePath], {
            timeout: 20_000,
          });
        } else {
          fs.copyFileSync(photoSceneRaw, baseScenePath);
        }
        if (routingProviderLabel === 'whatsads_local_studio') {
          routingProviderLabel = 'whatsads_photoreal_backdrop_studio';
        }
      } else {
        const backdropPng = renderEditorialSceneSvgToPng({
          width,
          height,
          aspectRatio: ratio,
          backdrop,
          vertical,
          customAccent: input.accentColor,
          customPrimary: input.primaryColor,
          colorOverrides: input.colorOverrides,
          brandName: brandClean,
          badgeText: undefined,
          headlineLines: [],
          subtitleLines: [],
          priceTag: input.priceTag,
          ctaLabel: '',
          isMannequinLocal:
            (input.mode === 'mannequin' || input.mode === 'mannequin_local') &&
            (input.mode === 'mannequin_local' || explicitRenderEngine === 'internal' || routingMode === 'local_zero_cost'),
          sceneHintPrompt: input.prompt,
          hasProductPhoto,
          hideTextOverlay: true,
          showCenterEmblemWhenNoPhoto: !hasProductPhoto,
          skipBaseBackground: false,
        });
        fs.writeFileSync(baseScenePath, backdropPng);
      }

      if (sceneColors?.backdropTintColor && fs.existsSync(baseScenePath) && !compositedAlphaBackdropWithGradient) {
        const recoloredBg = await recolorStudioBackdropBuffer(
          fs.readFileSync(baseScenePath),
          sceneColors.backdropTintColor,
          sceneColors.backdropTintStrength ?? 96,
          sceneColors.backdropTintSecondaryColor || themeSpec.bgBottom
        );
        fs.writeFileSync(baseScenePath, recoloredBg);
      }

      if (customBackdropShadowDataUrl && customBackdropShadowDataUrl.startsWith('data:image/') && fs.existsSync(baseScenePath)) {
        try {
          const commaIdx = customBackdropShadowDataUrl.indexOf(',');
          if (commaIdx > 0) {
            const shadowRawBuf = Buffer.from(customBackdropShadowDataUrl.slice(commaIdx + 1), 'base64');
            const resizedShadow = await sharp(shadowRawBuf)
              .resize(width, height, { fit: 'cover', position: 'center' })
              .ensureAlpha(0.85)
              .png()
              .toBuffer();
            const shadowedScene = await sharp(fs.readFileSync(baseScenePath))
              .composite([{ input: resizedShadow, left: 0, top: 0, blend: 'multiply' }])
              .png()
              .toBuffer();
            fs.writeFileSync(baseScenePath, shadowedScene);
          }
        } catch {
          // Non-fatal: continue with clean plate
        }
      }

      const stagedWithProductPath = path.join(workDir, 'staged_product.png');
      if (preparedProductPath && !aiStagedFullImageBuffer) {
        const compX = Math.round(prodCenterX - prodW / 2);
        const compY = Math.round(prodCenterY - prodH / 2);

        if (
          hasScenicBackdrop &&
          preparedProductPath &&
          sceneColors?.autoHarmonizeAddedAssets !== false
        ) {
          const harmonizedBuf = await harmonizeProductCutoutWithScene({
            productPngBuffer: fs.readFileSync(preparedProductPath),
            accentHex: themeSpec.accent,
            bgTopHex: sceneColors?.backdropTintColor || themeSpec.bgTop,
            isLightScene: themeSpec.isLight,
            preserveProductPixels: input.preserveProductPixels !== false,
          });
          fs.writeFileSync(preparedProductPath, harmonizedBuf);
        }

        const composites: Array<{ input: Buffer; left: number; top: number }> = [];

        // 2-Stage Grounded Studio Shadows (Soft wide floor shadow + crisp tight contact occlusion)
        const shadowW = Math.max(96, Math.min(width, Math.round(prodW * 0.88)));
        const shadowH = Math.max(24, Math.round(shadowW * 0.20));
        const contactH = Math.max(12, Math.round(shadowH * 0.44));

        const wideShadowSvg = Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${shadowW}" height="${shadowH}">` +
            `<defs><radialGradient id="gw" cx="50%" cy="50%" r="50%">` +
            `<stop offset="0%" stop-color="#020617" stop-opacity="${themeSpec.isLight ? '0.38' : '0.55'}"/>` +
            `<stop offset="60%" stop-color="#020617" stop-opacity="${themeSpec.isLight ? '0.12' : '0.22'}"/>` +
            `<stop offset="100%" stop-color="#020617" stop-opacity="0"/>` +
            `</radialGradient></defs>` +
            `<ellipse cx="${shadowW / 2}" cy="${shadowH / 2}" rx="${shadowW * 0.48}" ry="${shadowH * 0.46}" fill="url(#gw)"/>` +
            `</svg>`
        );
        const contactShadowSvg = Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(shadowW * 0.70)}" height="${contactH}">` +
            `<defs><radialGradient id="gc" cx="50%" cy="50%" r="50%">` +
            `<stop offset="0%" stop-color="#020617" stop-opacity="${themeSpec.isLight ? '0.62' : '0.82'}"/>` +
            `<stop offset="50%" stop-color="#020617" stop-opacity="${themeSpec.isLight ? '0.32' : '0.45'}"/>` +
            `<stop offset="100%" stop-color="#020617" stop-opacity="0"/>` +
            `</radialGradient></defs>` +
            `<ellipse cx="${Math.round(shadowW * 0.35)}" cy="${contactH / 2}" rx="${Math.round(shadowW * 0.34)}" ry="${contactH * 0.45}" fill="url(#gc)"/>` +
            `</svg>`
        );

        // 1) Soft wide floor shadow
        const shadowRawLeft = Math.round(prodCenterX - shadowW / 2);
        const shadowRawTop = Math.round(compY + prodH - shadowH * 0.44);
        const shSrcX = Math.max(0, -shadowRawLeft);
        const shSrcY = Math.max(0, -shadowRawTop);
        const shDestX = Math.max(0, shadowRawLeft);
        const shDestY = Math.max(0, shadowRawTop);
        const shVisW = Math.min(shadowW - shSrcX, width - shDestX);
        const shVisH = Math.min(shadowH - shSrcY, height - shDestY);
        if (shVisW > 4 && shVisH > 4) {
          const shadowPng = await sharp(wideShadowSvg)
            .extract({ left: shSrcX, top: shSrcY, width: shVisW, height: shVisH })
            .png()
            .toBuffer();
          composites.push({ input: shadowPng, left: shDestX, top: shDestY });
        }

        // 2) Crisp tight contact occlusion shadow
        const cW = Math.round(shadowW * 0.70);
        const cRawLeft = Math.round(prodCenterX - cW / 2);
        const cRawTop = Math.round(compY + prodH - contactH * 0.58);
        const cSrcX = Math.max(0, -cRawLeft);
        const cSrcY = Math.max(0, -cRawTop);
        const cDestX = Math.max(0, cRawLeft);
        const cDestY = Math.max(0, cRawTop);
        const cVisW = Math.min(cW - cSrcX, width - cDestX);
        const cVisH = Math.min(contactH - cSrcY, height - cDestY);
        if (cVisW > 4 && cVisH > 4) {
          const contactPng = await sharp(contactShadowSvg)
            .extract({ left: cSrcX, top: cSrcY, width: cVisW, height: cVisH })
            .png()
            .toBuffer();
          composites.push({ input: contactPng, left: cDestX, top: cDestY });
        }

        // Crop subject safely to canvas viewport so negative/edge offsets never distort or fail
        const srcX = Math.max(0, -compX);
        const srcY = Math.max(0, -compY);
        const destX = Math.max(0, compX);
        const destY = Math.max(0, compY);
        const visW = Math.min(prodW - srcX, width - destX);
        const visH = Math.min(prodH - srcY, height - destY);
        if (visW > 4 && visH > 4) {
          const clippedProduct = await sharp(preparedProductPath)
            .extract({ left: srcX, top: srcY, width: visW, height: visH })
            .png()
            .toBuffer();
          composites.push({ input: clippedProduct, left: destX, top: destY });
        }

        await sharp(baseScenePath)
          .resize(width, height, { fit: 'cover' })
          .composite(composites)
          .png()
          .toFile(stagedWithProductPath);
      } else {
        fs.copyFileSync(baseScenePath, stagedWithProductPath);
      }

      if (hasCustomLayers && input.customLayerOverrides?.layers) {
        const filteredCustomLayers = input.hideTextOverlay
          ? input.customLayerOverrides.layers.filter(
              (l) =>
                l.role !== 'title' &&
                l.role !== 'subtitle' &&
                l.role !== 'price_badge' &&
                l.role !== 'cta_button'
            )
          : input.customLayerOverrides.layers;
        const customLayers = [...filteredCustomLayers].sort(
          (a, b) => (a.zIndex ?? 10) - (b.zIndex ?? 10)
        );
        const layerComposites: OverlayOptions[] = [];

        // 1) Composite perspective-warped screens, replaceable objects, logos, and decor sprites
        for (let lIdx = 0; lIdx < customLayers.length; lIdx++) {
          const layer = customLayers[lIdx];
          if (
            layer.role === 'screen_slot' &&
            layer.assetDataUrl &&
            layer.perspectiveQuad?.length === 4
          ) {
            try {
              const rawScreenBuf = await decodeLayerSpriteBuffer(layer.assetDataUrl);
              const warpedBuf = await warpLayerScreenQuadPng({
                spriteBuffer: rawScreenBuf,
                width,
                height,
                quad: layer.perspectiveQuad,
                borderRadiusPct: layer.borderRadiusPct,
                glassSheen: layer.glassSheen,
                opacity: layer.opacity,
                workDir,
                tag: `layer_${lIdx}`,
              });
              layerComposites.push({ input: warpedBuf, left: 0, top: 0 });
            } catch {
              // Skip malformed screen sprite gracefully
            }
            continue;
          }

          const spriteSrc =
            layer.role === 'logo_slot'
              ? input.customLayerOverrides.logoImageBase64 || layer.assetDataUrl
              : layer.role === 'decor_image' || layer.role === 'object_slot'
              ? layer.assetDataUrl
              : undefined;
          if (!spriteSrc || !spriteSrc.startsWith('data:image/')) continue;
          try {
            const rawSpriteBuf = await decodeLayerSpriteBuffer(spriteSrc);
            const targetW = Math.max(24, Math.round((layer.wPct / 100) * width));
            const targetH = Math.max(24, Math.round((layer.hPct / 100) * height));
            let spritePipe = sharp(rawSpriteBuf)
              .rotate()
              .resize(targetW, targetH, {
                fit: 'contain',
                background: { r: 0, g: 0, b: 0, alpha: 0 },
              });

            const hue = layer.hueRotateDeg ?? 0;
            const bright = (layer.brightnessPct ?? 100) / 100;
            const sat = (layer.saturatePct ?? 100) / 100;
            if (hue !== 0 || Math.abs(bright - 1) > 0.01 || Math.abs(sat - 1) > 0.01) {
              spritePipe = spritePipe.modulate({
                hue,
                brightness: bright,
                saturation: sat,
              });
            }

            let spritePng: Buffer = await spritePipe.ensureAlpha().png().toBuffer();

            if (layer.colorTargetHex) {
              spritePng = await recolorObjectSpriteBuffer(spritePng, layer.colorTargetHex);
            }

            const isExtractedSceneObject =
              layer.id.startsWith('obj_seg_') ||
              layer.id.startsWith('obj_alpha_') ||
              layer.id.startsWith('obj_wand_') ||
              layer.id.startsWith('obj_svg_') ||
              layer.id.startsWith('svg_obj_') ||
              layer.id.startsWith('psd_layer_');

            if (
              layer.role === 'object_slot' &&
              sceneColors?.autoHarmonizeAddedAssets !== false &&
              (!isExtractedSceneObject || Boolean(sceneColors?.backdropTintColor))
            ) {
              spritePng = await harmonizeProductCutoutWithScene({
                productPngBuffer: spritePng,
                accentHex: themeSpec.accent,
                bgTopHex: sceneColors?.backdropTintColor || themeSpec.bgTop,
                isLightScene: themeSpec.isLight,
                preserveProductPixels: true,
                skipBottomOcclusion: isExtractedSceneObject,
              });
            }

            const rotDeg =
              typeof layer.rotationDeg === 'number' && Number.isFinite(layer.rotationDeg)
                ? layer.rotationDeg
                : 0;
            if (Math.abs(rotDeg) >= 0.5) {
              spritePng = await sharp(spritePng)
                .rotate(rotDeg, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
                .png()
                .toBuffer();
            }

            const sMeta = await sharp(spritePng).metadata();
            const sw = sMeta.width || targetW;
            const sh = sMeta.height || targetH;
            const boxCx = (layer.xPct / 100) * width + targetW / 2;
            const boxCy = (layer.yPct / 100) * height + targetH / 2;
            const rawLeft = Math.round(boxCx - sw / 2);
            const rawTop = Math.round(boxCy - sh / 2);

            const srcX = Math.max(0, -rawLeft);
            const srcY = Math.max(0, -rawTop);
            const destX = Math.max(0, rawLeft);
            const destY = Math.max(0, rawTop);
            const visW = Math.min(sw - srcX, width - destX);
            const visH = Math.min(sh - srcY, height - destY);

            if (visW > 4 && visH > 4) {
              let cropped = await sharp(spritePng)
                .extract({ left: srcX, top: srcY, width: visW, height: visH })
                .ensureAlpha()
                .png()
                .toBuffer();
              if (typeof layer.opacity === 'number' && layer.opacity < 0.99) {
                const alphaScale = Math.max(0.05, Math.min(1, layer.opacity));
                const rawCrop = await sharp(cropped).raw().toBuffer({ resolveWithObject: true });
                const scaled = Buffer.from(rawCrop.data);
                for (let ai = 3; ai < scaled.length; ai += 4) {
                  scaled[ai] = Math.round(scaled[ai] * alphaScale);
                }
                cropped = await sharp(scaled, {
                  raw: { width: rawCrop.info.width, height: rawCrop.info.height, channels: 4 },
                })
                  .png()
                  .toBuffer();
              }
              layerComposites.push({
                input: cropped,
                left: destX,
                top: destY,
                blend:
                  layer.blendMode === 'multiply'
                    ? 'multiply'
                    : layer.blendMode === 'screen'
                    ? 'screen'
                    : 'over',
              });
            }
          } catch {
            // Skip malformed sprite gracefully
          }
        }

        // 2) Render all rotated text, badge, CTA, and accent shape layers via crisp SVG (unless hideTextOverlay hides text)
        if (!input.hideTextOverlay || customLayers.some((l) => l.role === 'accent_shape')) {
          const customOverlayPng = renderDecomposedLayersOverlayPng({
            width,
            height,
            layers: customLayers,
          });
          layerComposites.push({ input: customOverlayPng, left: 0, top: 0 });
        }

        await sharp(stagedWithProductPath)
          .resize(width, height, { fit: 'cover' })
          .composite(layerComposites)
          .png()
          .toFile(cleanOutputPath);
      } else if (input.hideTextOverlay) {
        fs.copyFileSync(stagedWithProductPath, cleanOutputPath);
      } else {
        const singleQrSize = ratio === '9:16' ? 60 : 54;
        const singleQrPngPath = path.join(workDir, 'single_qr.png');
        const hasSingleQr = Boolean(input.destinationUrl?.trim())
          ? await generateQrPngFile(input.destinationUrl, singleQrPngPath, singleQrSize, '#0f172a', '#ffffff')
          : false;

        const overlayPng = renderEditorialSceneSvgToPng({
          width,
          height,
          aspectRatio: ratio,
          backdrop,
          vertical,
          customAccent: input.accentColor,
          customPrimary: input.primaryColor,
          colorOverrides: input.colorOverrides,
          textStyle: input.textStyle,
          overlayPositions: input.overlayPositions,
          brandName: brandClean,
          badgeText: input.badgeText,
          headlineLines,
          subtitleLines,
          priceTag: input.priceTag,
          ctaLabel: direction.ctaLabel,
          hasQr: hasSingleQr,
          qrSize: singleQrSize,
          hasProductPhoto,
          hideTextOverlay: false,
          showCenterEmblemWhenNoPhoto: false,
          skipBaseBackground: true,
          applyScrims: hasScenicBackdrop,
        });
        const overlayPngPath = path.join(workDir, 'overlay_typo.png');
        fs.writeFileSync(overlayPngPath, overlayPng);

        const singleCompArgs: string[] = [stagedWithProductPath, overlayPngPath, '-composite'];
        if (hasSingleQr) {
          const qrPlace = computeSceneQrPlacement({
            width,
            height,
            aspectRatio: ratio,
            qrSize: singleQrSize,
            ctaLabel: direction.ctaLabel,
            overlayPositions: input.overlayPositions,
          });
          singleCompArgs.push(
            singleQrPngPath,
            '-geometry',
            `+${qrPlace.qrX}+${qrPlace.qrY}`,
            '-composite'
          );
        }
        singleCompArgs.push('-strip', cleanOutputPath);

        await execMediaBin(CONVERT_BIN, singleCompArgs, { timeout: 20_000 });
      }
      if (
        sceneColors &&
        ((sceneColors.brightnessPct ?? 100) !== 100 ||
          (sceneColors.contrastPct ?? 100) !== 100 ||
          (sceneColors.saturatePct ?? 100) !== 100 ||
          (sceneColors.warmthPct ?? 0) !== 0)
      ) {
        const gradedBuf = await applyGlobalColorGradeBuffer(
          fs.readFileSync(cleanOutputPath),
          sceneColors
        );
        fs.writeFileSync(cleanOutputPath, gradedBuf);
      }
    }

    const cleanBuffer = fs.readFileSync(cleanOutputPath);
    const previewBuffer = await generateWatermarkedPreviewPng(cleanBuffer);
    const thumbnailBase64 = await generateThumbnailPreviewJpegBase64(cleanBuffer);

    const safeAssetTitle =
      direction.headline ||
      brandClean ||
      (input.mode === 'catalog' || input.mode === 'catalog_ai' ? 'Catalogue Boutique' : 'Visuel Publicitaire');

    return {
      cleanBuffer,
      previewBuffer,
      thumbnailBase64,
      mimeType: 'image/png',
      width,
      height,
      providerUsed: routingProviderLabel,
      artDirection: {
        headline: direction.headline,
        subtitle: direction.subtitle,
        ctaLabel: direction.ctaLabel,
        palettePrimary: palette.bgTop,
        paletteSecondary: palette.bgMid,
        accentHex: palette.accent,
        badgeText: input.badgeText,
      },
      title: safeAssetTitle.slice(0, 60),
    };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

function buildDefaultRecipeForMood(
  mood: StudioAudioMood,
  trackType: AudioTrackType,
  bpm?: number
): { recipe: AudioTrackSynthesisRecipe; bpm: number } {
  const meta = AUDIO_MOOD_METADATA[mood] || AUDIO_MOOD_METADATA.afrobeats_upbeat;
  const resolvedBpm = bpm || meta.baseBpm;
  const voiceIndex = trackType === 'instru' ? 0 : 0;
  const leadVoice = trackType === 'instru' ? 'pad_only' : meta.leadVoices[voiceIndex] || 'rhodes_piano';
  return {
    bpm: resolvedBpm,
    recipe: {
      trackType,
      rootFreq: meta.rootFreqs[0] || 110,
      scaleIntervals: meta.scales[0] || [1, 1.122, 1.26, 1.498, 1.682, 2.0, 2.245, 2.52, 2.997, 3.364],
      pulseDivider: mood === 'promo_flash' || mood === 'electro_shop' ? 2 : 1,
      harmonicMix: trackType === 'musique' ? 0.85 : 0.45,
      brightness: trackType === 'musique' ? 0.78 : 0.42,
      seed: Math.round(resolvedBpm * 17 + (trackType === 'musique' ? 41 : 19)),
      leadVoice,
      drumStyle: meta.drumStyle,
      chordProgression: [
        [0, 2, 4],
        [4, 6, 8],
        [5, 7, 9],
        [3, 5, 7],
      ],
      melodyPattern: [0, -1, 2, 4, -1, 3, 2, 1, 2, -1, 4, 5, 4, -1, 2, 0],
    },
  };
}

function encodeStereoWavBuffer(left: Float32Array, right: Float32Array, sampleRate: number): Buffer {
  const numSamples = left.length;
  const dataBytes = numSamples * 4; // 2 channels * 2 bytes (16-bit PCM)
  const buf = Buffer.allocUnsafe(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // Linear PCM
  buf.writeUInt16LE(2, 22); // Stereo
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 4, 28); // Byte rate
  buf.writeUInt16LE(4, 32); // Block align
  buf.writeUInt16LE(16, 34); // Bits per sample
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const l = Math.max(-1, Math.min(1, Math.tanh(left[i] * 1.15)));
    const r = Math.max(-1, Math.min(1, Math.tanh(right[i] * 1.15)));
    buf.writeInt16LE(Math.round(l * 32767), offset);
    buf.writeInt16LE(Math.round(r * 32767), offset + 2);
    offset += 4;
  }
  return buf;
}

export async function synthesizeStudioAudioBuffer(params: {
  mood: StudioAudioMood;
  durationSec: number;
  bpm?: number;
  trackType?: AudioTrackType;
  recipe?: AudioTrackSynthesisRecipe;
}): Promise<{
  buffer: Buffer;
  mimeType: 'audio/mpeg';
  bpm: number;
  durationSec: number;
  trackType: AudioTrackType;
}> {
  const duration = Math.max(8, Math.min(30, Math.round(params.durationSec || 15)));
  const requestedType: AudioTrackType =
    params.trackType || params.recipe?.trackType || 'musique';
  const fallback = buildDefaultRecipeForMood(params.mood, requestedType, params.bpm);
  const recipe: AudioTrackSynthesisRecipe = params.recipe
    ? { ...params.recipe, trackType: requestedType }
    : fallback.recipe;
  const bpm = Math.max(72, Math.min(165, Math.round(params.bpm || fallback.bpm)));

  const sampleRate = 44100;
  const totalSamples = duration * sampleRate;
  const dryL = new Float32Array(totalSamples);
  const dryR = new Float32Array(totalSamples);
  const fxSendL = new Float32Array(totalSamples);
  const fxSendR = new Float32Array(totalSamples);

  const stepSec = 60 / bpm / 4; // 16th-note step
  const barSec = stepSec * 16;
  const totalSteps = Math.ceil(duration / stepSec);

  const scale = recipe.scaleIntervals;
  const getFreq = (degree: number, octaveShift = 0): number => {
    const len = scale.length;
    const normIdx = ((degree % len) + len) % len;
    const octFromDeg = Math.floor(degree / len);
    return recipe.rootFreq * scale[normIdx] * Math.pow(2, octaveShift + octFromDeg);
  };

  // Deterministic pseudo-noise generator for crisp hats/shakers/snares
  let rngState = (recipe.seed || 1337) >>> 0;
  const nextRand = () => {
    rngState = (rngState * 1664525 + 1013904223) >>> 0;
    return (rngState / 0xffffffff) * 2 - 1;
  };

  // Helper to stamp an instrument note into stereo buffers
  const addDrumStep = (stepIdx: number) => {
    const start = Math.floor(stepIdx * stepSec * sampleRate);
    const stepInBar = stepIdx % 16;
    const groove = recipe.drumStyle;

    const kickHits =
      groove === 'house' || groove === 'pop'
        ? [0, 4, 8, 12]
        : groove === 'trap'
        ? [0, 6, 10]
        : groove === 'minimal'
        ? [0, 8]
        : groove === 'corporate'
        ? [0, 7, 8]
        : [0, 3, 6, 10, 12]; // afro bounce

    const snareHits =
      groove === 'trap'
        ? [8]
        : groove === 'afro'
        ? [4, 10, 14]
        : groove === 'minimal'
        ? [12]
        : [4, 12];

    const hasKick = kickHits.includes(stepInBar);
    const hasSnare = snareHits.includes(stepInBar);
    const hasHat =
      groove === 'trap'
        ? stepInBar % 2 === 0 || stepInBar === 11 || stepInBar === 13
        : groove === 'minimal'
        ? stepInBar % 4 === 2
        : true;

    if (hasKick) {
      const len = Math.min(totalSamples - start, Math.floor(0.24 * sampleRate));
      let phase = 0;
      for (let i = 0; i < len; i++) {
        const t = i / sampleRate;
        const freq = 46 + 115 * Math.exp(-t * 28);
        phase += (2 * Math.PI * freq) / sampleRate;
        const env = Math.exp(-t * 11.5);
        const s = Math.sin(phase) * env * 0.48;
        dryL[start + i] += s;
        dryR[start + i] += s;
      }
    }

    if (hasSnare) {
      const len = Math.min(totalSamples - start, Math.floor(0.18 * sampleRate));
      const amp = groove === 'minimal' ? 0.14 : 0.24;
      for (let i = 0; i < len; i++) {
        const t = i / sampleRate;
        const body = Math.sin(2 * Math.PI * 195 * t) * Math.exp(-t * 22);
        const snap = nextRand() * Math.exp(-t * 26);
        const s = (body * 0.45 + snap * 0.85) * amp;
        dryL[start + i] += s * 0.96;
        dryR[start + i] += s * 1.04;
        fxSendL[start + i] += s * 0.2;
        fxSendR[start + i] += s * 0.2;
      }
    }

    if (hasHat) {
      const isAccent = stepInBar % 4 === 2;
      const len = Math.min(totalSamples - start, Math.floor((isAccent ? 0.08 : 0.04) * sampleRate));
      const amp = (isAccent ? 0.12 : 0.065) * (groove === 'minimal' ? 0.7 : 1);
      let prevN = 0;
      for (let i = 0; i < len; i++) {
        const t = i / sampleRate;
        const n = nextRand();
        const hp = n - prevN; // simple high-pass shimmer
        prevN = n;
        const s = hp * Math.exp(-t * (isAccent ? 38 : 65)) * amp;
        const pan = stepInBar % 2 === 0 ? 0.85 : 1.15;
        dryL[start + i] += s * pan;
        dryR[start + i] += s * (2 - pan);
      }
    }
  };

  // Add smooth bar chords + bassline
  const totalBars = Math.ceil(duration / barSec);
  const chords = recipe.chordProgression.length > 0 ? recipe.chordProgression : [[0, 2, 4]];

  for (let barIdx = 0; barIdx < totalBars; barIdx++) {
    const chord = chords[barIdx % chords.length];
    const barStart = Math.floor(barIdx * barSec * sampleRate);
    const barSamples = Math.min(totalSamples - barStart, Math.floor(barSec * sampleRate));

    // Warm Stereo Pad / Keys Comping
    const chordFreqs = chord.map((deg) => getFreq(deg, 1));
    const padGain = requestedType === 'musique' ? 0.11 : 0.15;
    for (let i = 0; i < barSamples; i++) {
      const t = i / sampleRate;
      const attack = Math.min(1, t / 0.09);
      const release = Math.min(1, (barSamples - i) / (0.14 * sampleRate));
      const env = attack * release * (0.78 + 0.22 * Math.sin(2 * Math.PI * (bpm / 120) * t));
      let cL = 0;
      let cR = 0;
      for (let k = 0; k < chordFreqs.length; k++) {
        const f = chordFreqs[k];
        const osc =
          Math.sin(2 * Math.PI * f * t) * 0.72 +
          Math.sin(2 * Math.PI * f * 2 * t) * 0.18 * recipe.brightness +
          Math.sin(2 * Math.PI * (f * 1.003) * t) * 0.25;
        const spread = k === 0 ? 0.5 : k === 1 ? 0.35 : 0.65;
        cL += osc * (1 - spread);
        cR += osc * spread;
      }
      dryL[barStart + i] += cL * env * padGain;
      dryR[barStart + i] += cR * env * padGain;
    }

    // Bass groove notes on steps within this bar
    const bassFreq = getFreq(chord[0], 0);
    const bassOctave = bassFreq * 2;
    const bassSteps = recipe.drumStyle === 'afro' ? [0, 3, 6, 8, 11, 14] : [0, 4, 8, 10, 12];
    for (const sOffset of bassSteps) {
      const sStart = barStart + Math.floor(sOffset * stepSec * sampleRate);
      if (sStart >= totalSamples) break;
      const bLen = Math.min(totalSamples - sStart, Math.floor(stepSec * 2.2 * sampleRate));
      const f = sOffset === 10 || sOffset === 14 ? bassOctave : bassFreq;
      for (let i = 0; i < bLen; i++) {
        const t = i / sampleRate;
        const env = Math.min(1, t / 0.008) * Math.exp(-t * 7.5);
        const s =
          (Math.sin(2 * Math.PI * f * t) * 0.8 + Math.sin(2 * Math.PI * f * 2 * t) * 0.2) *
          env *
          0.32;
        dryL[sStart + i] += s;
        dryR[sStart + i] += s;
      }
    }
  }

  for (let stepIdx = 0; stepIdx < totalSteps; stepIdx++) {
    addDrumStep(stepIdx);

    // Expressive Lead Melody ONLY when trackType === 'musique'
    if (requestedType === 'musique' && recipe.leadVoice !== 'pad_only') {
      const stepInBar = stepIdx % 16;
      const barIdx = Math.floor(stepIdx / 16);
      const deg = recipe.melodyPattern[stepInBar % recipe.melodyPattern.length];
      if (deg >= 0) {
        const chordRootShift = chords[barIdx % chords.length]?.[0] || 0;
        const noteFreq = getFreq(deg + (barIdx % 2 === 1 ? Math.floor(chordRootShift / 2) : 0), 2);
        const start = Math.floor(stepIdx * stepSec * sampleRate);
        const noteDur = recipe.leadVoice === 'synth_pop' || recipe.leadVoice === 'brass_pluck' ? 0.36 : 0.45;
        const len = Math.min(totalSamples - start, Math.floor(noteDur * sampleRate));
        const panL = stepInBar % 4 < 2 ? 0.88 : 0.62;
        const panR = 1.5 - panL;

        for (let i = 0; i < len; i++) {
          const t = i / sampleRate;
          let sig = 0;
          if (recipe.leadVoice === 'kora_marimba') {
            const env = Math.min(1, t / 0.004) * Math.exp(-t * 9.5);
            sig =
              (Math.sin(2 * Math.PI * noteFreq * t) * 0.72 +
                Math.sin(2 * Math.PI * noteFreq * 2 * t) * 0.22 * Math.exp(-t * 18) +
                Math.sin(2 * Math.PI * noteFreq * 3 * t) * 0.14 * Math.exp(-t * 28)) *
              env *
              0.34;
          } else if (recipe.leadVoice === 'rhodes_piano' || recipe.leadVoice === 'grand_piano') {
            const env = Math.min(1, t / 0.006) * Math.exp(-t * 5.2);
            const bell = Math.sin(2 * Math.PI * noteFreq * 4 * t) * Math.exp(-t * 32) * 0.18;
            const trem = recipe.leadVoice === 'rhodes_piano' ? 0.88 + 0.12 * Math.sin(2 * Math.PI * 4.5 * t) : 1;
            sig =
              (Math.sin(2 * Math.PI * noteFreq * t) * 0.75 +
                Math.sin(2 * Math.PI * noteFreq * 2 * t) * 0.22 +
                bell) *
              env *
              trem *
              0.32;
          } else if (recipe.leadVoice === 'nylon_guitar') {
            const env = Math.min(1, t / 0.005) * Math.exp(-t * 7.8);
            sig =
              (Math.sin(2 * Math.PI * noteFreq * t) * 0.65 +
                Math.sin(2 * Math.PI * noteFreq * 2 * t) * 0.25 +
                Math.sin(2 * Math.PI * noteFreq * 3 * t) * 0.12 * Math.exp(-t * 14)) *
              env *
              0.33;
          } else if (recipe.leadVoice === 'brass_pluck') {
            const env = Math.min(1, t / 0.025) * Math.exp(-t * 6.5);
            sig =
              (Math.sin(2 * Math.PI * noteFreq * t) * 0.55 +
                Math.sin(2 * Math.PI * noteFreq * 2 * t) * 0.28 +
                Math.sin(2 * Math.PI * noteFreq * 3 * t) * 0.18) *
              env *
              0.30;
          } else {
            // synth_pop bright stereo pluck + vibrato
            const vib = 1 + 0.004 * Math.sin(2 * Math.PI * 5.5 * t);
            const env = Math.min(1, t / 0.008) * Math.exp(-t * 6.2);
            sig =
              (Math.sin(2 * Math.PI * noteFreq * vib * t) * 0.6 +
                Math.sin(2 * Math.PI * noteFreq * 2 * t) * 0.24 +
                Math.sin(2 * Math.PI * (noteFreq * 0.5) * t) * 0.2) *
              env *
              0.32;
          }
          dryL[start + i] += sig * panL;
          dryR[start + i] += sig * panR;
          fxSendL[start + i] += sig * 0.34;
          fxSendR[start + i] += sig * 0.34;
        }
      }
    }
  }

  // Apply lush dotted-eighth ping-pong stereo delay & fade-in / fade-out
  const delaySamplesL = Math.floor(stepSec * 3 * sampleRate);
  const delaySamplesR = Math.floor(stepSec * 4.5 * sampleRate);
  const finalL = new Float32Array(totalSamples);
  const finalR = new Float32Array(totalSamples);
  const fadeSamples = Math.floor(0.45 * sampleRate);

  for (let i = 0; i < totalSamples; i++) {
    const wetL = i >= delaySamplesL ? fxSendR[i - delaySamplesL] * 0.34 : 0;
    const wetR = i >= delaySamplesR ? fxSendL[i - delaySamplesR] * 0.28 : 0;
    let fade = 1;
    if (i < fadeSamples) fade = i / fadeSamples;
    else if (i > totalSamples - fadeSamples * 2) {
      fade = Math.max(0, (totalSamples - i) / (fadeSamples * 2));
    }
    finalL[i] = (dryL[i] + wetL) * fade;
    finalR[i] = (dryR[i] + wetR) * fade;
  }

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatsads-audio-'));
  try {
    const wavPath = path.join(workDir, 'in.wav');
    const outPath = path.join(workDir, 'track.mp3');
    fs.writeFileSync(wavPath, encodeStereoWavBuffer(finalL, finalR, sampleRate));

    await execMediaBin(
      FFMPEG_BIN,
      ['-y', '-i', wavPath, '-af', 'alimiter=limit=0.92', '-c:a', 'libmp3lame', '-b:a', '128k', '-ac', '2', outPath],
      { timeout: 25_000 }
    );

    return {
      buffer: fs.readFileSync(outPath),
      mimeType: 'audio/mpeg',
      bpm,
      durationSec: duration,
      trackType: requestedType,
    };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

export async function generateMusicTrackWithLyria(params: {
  prompt: string;
  mood: StudioAudioMood;
  trackType: AudioTrackType;
  bpm?: number;
  durationSec?: number;
  model?: 'lyria-3-clip-preview' | 'lyria-3-pro-preview';
}): Promise<{
  buffer: Buffer;
  mimeType: 'audio/mpeg';
  bpm: number;
  durationSec: number;
  lyricsOrPrompt: string;
  modelUsed: string;
}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'Clé GEMINI_API_KEY non configurée côté serveur pour Lyria AI. Configurez GEMINI_API_KEY dans les Secrets ou utilisez le Studio Polyphonique gratuit (0 FCFA) / Import MP3 vers R2.'
    );
  }

  const moodMeta = AUDIO_MOOD_METADATA[params.mood] || AUDIO_MOOD_METADATA.afrobeats_upbeat;
  const targetBpm = params.bpm || moodMeta.baseBpm;
  const model = params.model || 'lyria-3-clip-preview';
  const styleConstraint =
    params.trackType === 'instru'
      ? 'Strictly instrumental backing beat, no vocals, no singing, no spoken words, clean space for commercial voiceover.'
      : 'Rich melodic commercial music with catchy lead melody, full chords, warm bass and expressive dynamics.';

  const fullPrompt = `${params.prompt.trim() || moodMeta.label}. Style: ${moodMeta.label}. Tempo: ${targetBpm} BPM. ${styleConstraint}`;

  const ai = createGeminiClient(apiKey);
  const response = await ai.models.generateContentStream({
    model,
    contents: fullPrompt,
  });

  const audioChunks: Buffer[] = [];
  let lyrics = '';
  let sourceMime = 'audio/mpeg';

  for await (const chunk of response) {
    const parts = chunk.candidates?.[0]?.content?.parts;
    if (!parts) continue;
    for (const part of parts) {
      if (part.inlineData?.data) {
        if (audioChunks.length === 0 && part.inlineData.mimeType) {
          sourceMime = part.inlineData.mimeType;
        }
        audioChunks.push(Buffer.from(part.inlineData.data, 'base64'));
      }
      if (part.text) {
        lyrics += part.text;
      }
    }
  }

  if (audioChunks.length === 0) {
    throw new Error('Lyria AI n’a renvoyé aucun flux audio exploitable.');
  }

  const rawBuffer = Buffer.concat(audioChunks);
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatsads-lyria-'));
  try {
    const ext = sourceMime.includes('wav') ? 'wav' : sourceMime.includes('ogg') ? 'ogg' : 'mp3';
    const rawPath = path.join(workDir, `raw.${ext}`);
    const outPath = path.join(workDir, 'out.mp3');
    fs.writeFileSync(rawPath, rawBuffer);

    const targetDur = Math.max(10, Math.min(180, Math.round(params.durationSec || 30)));
    const fadeStart = Math.max(2, targetDur - 1.2);
    await execMediaBin(
      FFMPEG_BIN,
      [
        '-y',
        '-i',
        rawPath,
        '-t',
        String(targetDur),
        '-af',
        `afade=t=in:st=0:d=0.25,afade=t=out:st=${fadeStart}:d=1.2,alimiter=limit=0.94`,
        '-c:a',
        'libmp3lame',
        '-b:a',
        '128k',
        '-ac',
        '2',
        outPath,
      ],
      { timeout: 45_000 }
    );

    let probedDur = targetDur;
    try {
      const { stdout } = await execMediaBin(
        FFPROBE_BIN,
        ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', outPath],
        { timeout: 8_000 }
      );
      const parsed = Math.round(Number(stdout.trim()));
      if (Number.isFinite(parsed) && parsed > 0) probedDur = parsed;
    } catch {}

    return {
      buffer: fs.readFileSync(outPath),
      mimeType: 'audio/mpeg',
      bpm: targetBpm,
      durationSec: probedDur,
      lyricsOrPrompt: lyrics.trim() || fullPrompt,
      modelUsed: model,
    };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

export async function transcodeUploadedAudioToMp3(params: {
  rawBuffer: Buffer;
  mimeType?: string;
}): Promise<{ buffer: Buffer; mimeType: 'audio/mpeg'; durationSec: number }> {
  if (!params.rawBuffer || params.rawBuffer.byteLength < 512) {
    throw new Error('Fichier audio invalide ou vide.');
  }
  if (params.rawBuffer.byteLength > 25 * 1024 * 1024) {
    throw new Error('Fichier audio trop volumineux (max 25 Mo).');
  }
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatsads-aud-up-'));
  try {
    const mime = String(params.mimeType || 'audio/mpeg').toLowerCase();
    const ext = mime.includes('wav')
      ? 'wav'
      : mime.includes('ogg')
      ? 'ogg'
      : mime.includes('mp4') || mime.includes('m4a')
      ? 'm4a'
      : mime.includes('aac')
      ? 'aac'
      : 'mp3';
    const rawPath = path.join(workDir, `upload.${ext}`);
    const outPath = path.join(workDir, 'normalized.mp3');
    fs.writeFileSync(rawPath, params.rawBuffer);

    await execMediaBin(
      FFMPEG_BIN,
      ['-y', '-i', rawPath, '-vn', '-af', 'alimiter=limit=0.94', '-c:a', 'libmp3lame', '-b:a', '128k', '-ac', '2', outPath],
      { timeout: 45_000 }
    );

    let durationSec = 15;
    try {
      const { stdout } = await execMediaBin(
        FFPROBE_BIN,
        ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', outPath],
        { timeout: 8_000 }
      );
      const parsed = Math.round(Number(stdout.trim()));
      if (Number.isFinite(parsed) && parsed > 0) durationSec = Math.min(300, parsed);
    } catch {}

    return {
      buffer: fs.readFileSync(outPath),
      mimeType: 'audio/mpeg',
      durationSec,
    };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

export async function ensureSeededOfficialAudioTracks(): Promise<void> {
  const db = getDb();
  const countRow = db
    .prepare('SELECT COUNT(*) as cnt FROM ai_studio_audio_tracks WHERE is_official = 1 AND active = 1')
    .get() as { cnt: number };

  if (Number(countRow.cnt || 0) >= 6) return;

  const presets: Array<{
    id: string;
    title: string;
    trackType: AudioTrackType;
    mood: StudioAudioMood;
    genre: string;
    bpm: number;
    durationSec: number;
  }> = [
    { id: 'wa_track_afrobeats', title: 'Afrobeats Soleil · Mélodie Kora & Groove', trackType: 'musique', mood: 'afrobeats_upbeat', genre: 'Afro-Pop Mélodique', bpm: 116, durationSec: 15 },
    { id: 'wa_track_promo', title: 'Pop Promo Flash · Lead Synthé Entraînant', trackType: 'musique', mood: 'promo_flash', genre: 'Pop Commerciale', bpm: 128, durationSec: 15 },
    { id: 'wa_track_luxury', title: 'Luxe & Beauté · Piano Rhodes Lounge', trackType: 'musique', mood: 'luxury_minimal', genre: 'Lounge Piano & Marbre', bpm: 94, durationSec: 15 },
    { id: 'wa_track_street', title: 'Urbain Énergie · Beat Street Food & Mode', trackType: 'instru', mood: 'street_energetic', genre: 'Instru Street Groove', bpm: 122, durationSec: 15 },
    { id: 'wa_track_electro', title: 'Tech & SaaS · Mélodie Électro Futuriste', trackType: 'musique', mood: 'electro_shop', genre: 'Électro Pop Tech', bpm: 120, durationSec: 15 },
    { id: 'wa_track_corp', title: 'Corporate Doux · Instru Fond Voix Off', trackType: 'instru', mood: 'soft_corporate', genre: 'Instru Corporate Confiance', bpm: 104, durationSec: 15 },
  ];

  const now = new Date().toISOString();
  let inserted = 0;

  for (const preset of presets) {
    const exists = db.prepare('SELECT id FROM ai_studio_audio_tracks WHERE id = ?').get(preset.id);
    if (exists) continue;
    try {
      const synth = await synthesizeStudioAudioBuffer({
        mood: preset.mood,
        durationSec: preset.durationSec,
        bpm: preset.bpm,
        trackType: preset.trackType,
      });
      const storageKey = `whatsads/studio-audio/${preset.id}.mp3`;
      const stored = await uploadBufferToCloudflareR2({
        key: storageKey,
        buffer: synth.buffer,
        contentType: synth.mimeType,
      });
      db.prepare(`
        INSERT INTO ai_studio_audio_tracks (
          id, title, track_type, mood, genre, sector_tags_json, source_engine, bpm, duration_sec, mime_type, audio_url, r2_key, data_base64, is_official, created_by, active, created_at
        ) VALUES (?, ?, ?, ?, ?, '[]', 'polyphonic_studio', ?, ?, ?, ?, ?, NULL, 1, 'system', 1, ?)
      `).run(
        preset.id,
        preset.title,
        preset.trackType,
        preset.mood,
        preset.genre,
        synth.bpm,
        synth.durationSec,
        synth.mimeType,
        `/api/v1/ai-studio/audio/${preset.id}/stream`,
        stored.key || storageKey,
        now
      );
      inserted += 1;
    } catch {
      // ignore if ffmpeg unavailable
    }
  }

  if (inserted > 0) {
    schedulePostgresTablesSync(['ai_studio_audio_tracks'], 300);
  }
}

async function renderOverlayPngForDimensions(params: {
  evenW: number;
  evenH: number;
  workDir: string;
  outPngPath: string;
  brandName?: string;
  headline?: string;
  subtitle?: string;
  badgeText?: string;
  priceTag?: string;
  ctaLabel?: string;
  destinationUrl?: string;
  accentColor?: string;
  colorOverrides?: StudioColorOverrides;
  textStyle?: Partial<StudioTextStyleConfig> | null;
  overlayPositions?: Partial<StudioLayerPositions> | null;
  productCutoutBase64?: string;
  hideTextOverlay?: boolean;
}): Promise<boolean> {
  if (!params.hideTextOverlay && (params.textStyle || params.overlayPositions)) {
    const split = await renderSplitTextOverlayPngs({
      evenW: params.evenW,
      evenH: params.evenH,
      workDir: params.workDir,
      brandName: params.brandName,
      headline: params.headline,
      subtitle: params.subtitle,
      badgeText: params.badgeText,
      priceTag: params.priceTag,
      ctaLabel: params.ctaLabel,
      destinationUrl: params.destinationUrl,
      accentColor: params.accentColor,
      colorOverrides: params.colorOverrides,
      textStyle: params.textStyle,
      overlayPositions: params.overlayPositions,
      hideTextOverlay: false,
    });
    const layers = [split.headerPng, split.titlePng, split.pricePng, split.ctaPng].filter(
      (p): p is string => Boolean(p)
    );
    if (layers.length > 0 || params.productCutoutBase64) {
      const compInputs: OverlayOptions[] = [];
      if (params.productCutoutBase64) {
        const prodBuf = decodeBase64ImageBuffer(params.productCutoutBase64);
        const cutoutPath = await prepareProductCutoutFile({
          sourceBuffer: prodBuf,
          workDir: params.workDir,
          fileStem: 'vid_prod_styled',
          removeBackground: true,
          enhanceLighting: true,
          maxWidth: Math.round(params.evenW * 0.68),
          maxHeight: Math.round(params.evenH * 0.46),
        });
        compInputs.push({ input: fs.readFileSync(cutoutPath), gravity: 'centre' });
      }
      for (const lp of layers) {
        compInputs.push({ input: fs.readFileSync(lp), top: 0, left: 0 });
      }
      await sharp({
        create: {
          width: params.evenW,
          height: params.evenH,
          channels: 4,
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        },
      })
        .composite(compInputs)
        .png()
        .toFile(params.outPngPath);
      return true;
    }
    return false;
  }

  const accent = sanitizeHexColor(params.colorOverrides?.accentColor || params.accentColor, '#10b981');
  const cardBg = params.colorOverrides?.cardColor
    ? sanitizeHexColor(params.colorOverrides.cardColor, '#0f172a')
    : 'rgba(15,23,42,0.86)';
  const textCol = sanitizeHexColor(params.colorOverrides?.textColor, '#ffffff');
  const ctaBg = params.colorOverrides?.ctaBgColor
    ? sanitizeHexColor(params.colorOverrides.ctaBgColor, accent)
    : 'rgba(15,23,42,0.88)';
  const ctaTextCol = sanitizeHexColor(params.colorOverrides?.ctaTextColor, '#ffffff');

  const brand = !params.hideTextOverlay && params.brandName?.trim()
    ? escapeDrawText(params.brandName.trim().slice(0, 26))
    : '';
  const badge = !params.hideTextOverlay && params.badgeText?.trim()
    ? escapeDrawText(params.badgeText.trim().slice(0, 26).toUpperCase())
    : '';
  const price = !params.hideTextOverlay && params.priceTag?.trim()
    ? escapeDrawText(params.priceTag.trim().slice(0, 18))
    : '';
  const cta = !params.hideTextOverlay && params.ctaLabel?.trim()
    ? escapeDrawText(params.ctaLabel.trim().slice(0, 28))
    : '';

  const { evenW, evenH } = params;
  const maxCharsHeadline = evenW < 520 ? 22 : evenW >= 1000 ? 34 : 26;
  const maxCharsSub = evenW < 520 ? 28 : evenW >= 1000 ? 44 : 34;
  const headlineLines = !params.hideTextOverlay && params.headline?.trim()
    ? wrapTextLines(params.headline.trim(), maxCharsHeadline, 2).map(escapeDrawText)
    : [];
  const subtitleLines = !params.hideTextOverlay && params.subtitle?.trim()
    ? wrapTextLines(params.subtitle.trim(), maxCharsSub, 2).map(escapeDrawText)
    : [];

  const qrSize = evenW < 520 ? 50 : evenW >= 1000 ? 74 : 62;
  const qrPath = path.join(params.workDir, 'vid_qr.png');
  const hasQr =
    !params.hideTextOverlay && Boolean(params.destinationUrl?.trim())
      ? await generateQrPngFile(params.destinationUrl, qrPath, qrSize, '#0f172a', '#ffffff').catch(() => false)
      : false;

  const hasOverlay = Boolean(
    brand || badge || price || cta || headlineLines.length > 0 || subtitleLines.length > 0 || hasQr || params.productCutoutBase64
  );
  if (!hasOverlay) return false;

  const scale = Math.max(0.56, Math.min(1.35, evenW / 720));
  const padX = Math.round(28 * scale);
  const topY = Math.round(28 * scale);
  const ovArgs: string[] = ['-size', `${evenW}x${evenH}`, 'xc:none', '-gravity', 'NorthWest'];

  let leftY = topY;
  if (brand) {
    const brandW = Math.min(Math.round(evenW * 0.56), Math.max(Math.round(130 * scale), Math.round(brand.length * 10.5 * scale + 28 * scale)));
    const brandH = Math.round(32 * scale);
    ovArgs.push(
      '-fill',
      'rgba(15,23,42,0.78)',
      '-stroke',
      'rgba(255,255,255,0.22)',
      '-strokewidth',
      '1',
      '-draw',
      `roundrectangle ${padX},${leftY} ${padX + brandW},${leftY + brandH} ${Math.round(10 * scale)},${Math.round(10 * scale)}`,
      '-stroke',
      'none',
      '-font',
      'DejaVu-Sans-Bold',
      '-pointsize',
      String(Math.round(14 * scale)),
      '-fill',
      textCol,
      '-annotate',
      `+${padX + Math.round(12 * scale)}+${leftY + Math.round(8 * scale)}`,
      brand
    );
    leftY += brandH + Math.round(8 * scale);
  }

  if (badge) {
    const bw = Math.min(Math.round(evenW * 0.58), Math.max(Math.round(140 * scale), Math.round(badge.length * 11.5 * scale + 30 * scale)));
    const bh = Math.round(34 * scale);
    ovArgs.push(
      '-fill',
      accent,
      '-draw',
      `roundrectangle ${padX},${leftY} ${padX + bw},${leftY + bh} ${Math.round(10 * scale)},${Math.round(10 * scale)}`,
      '-font',
      'DejaVu-Sans-Bold',
      '-pointsize',
      String(Math.round(14 * scale)),
      '-fill',
      '#ffffff',
      '-annotate',
      `+${padX + Math.round(14 * scale)}+${leftY + Math.round(9 * scale)}`,
      badge
    );
  }

  if (price) {
    const pw = Math.min(Math.round(evenW * 0.36), Math.max(Math.round(128 * scale), Math.round(price.length * 12 * scale + 28 * scale)));
    const px = Math.max(padX, evenW - padX - pw);
    const ph = Math.round(38 * scale);
    ovArgs.push(
      '-fill',
      cardBg,
      '-stroke',
      accent,
      '-strokewidth',
      '2',
      '-draw',
      `roundrectangle ${px},${topY} ${evenW - padX},${topY + ph} ${Math.round(11 * scale)},${Math.round(11 * scale)}`,
      '-stroke',
      'none',
      '-font',
      'DejaVu-Sans-Bold',
      '-pointsize',
      String(Math.round(16 * scale)),
      '-fill',
      textCol,
      '-annotate',
      `+${px + Math.round(14 * scale)}+${topY + Math.round(10 * scale)}`,
      price
    );
  }

  const bottomMargin = Math.round(44 * scale);
  const ctaH = Math.round(46 * scale);
  const ctaBottomY = evenH - bottomMargin;
  const ctaTopY = ctaBottomY - ctaH;
  const qrX = evenW - padX - qrSize;
  const qrY = ctaBottomY - qrSize;
  const contentRightLimit = hasQr ? qrX - Math.round(14 * scale) : evenW - padX;

  if (headlineLines.length > 0 || subtitleLines.length > 0) {
    const headPt = Math.round(22 * scale);
    const subPt = Math.round(15 * scale);
    const headLineH = Math.round(28 * scale);
    const subLineH = Math.round(20 * scale);
    const textBlockPadY = Math.round(12 * scale);
    const cardH =
      textBlockPadY * 2 +
      headlineLines.length * headLineH +
      (subtitleLines.length > 0 ? Math.round(4 * scale) + subtitleLines.length * subLineH : 0);
    const anchorBottom = cta ? ctaTopY - Math.round(10 * scale) : ctaBottomY;
    const cardTop = Math.max(leftY + Math.round(20 * scale), anchorBottom - cardH);
    const cardLeft = padX;
    const cardRight = Math.max(cardLeft + 120, contentRightLimit);
    ovArgs.push(
      '-fill',
      cardBg,
      '-stroke',
      'rgba(255,255,255,0.16)',
      '-strokewidth',
      '1',
      '-draw',
      `roundrectangle ${cardLeft},${cardTop} ${cardRight},${cardTop + cardH} ${Math.round(12 * scale)},${Math.round(12 * scale)}`,
      '-stroke',
      'none'
    );
    let cursorY = cardTop + textBlockPadY;
    for (const line of headlineLines) {
      ovArgs.push(
        '-gravity',
        'NorthWest',
        '-font',
        'DejaVu-Sans-Bold',
        '-pointsize',
        String(headPt),
        '-fill',
        textCol,
        '-annotate',
        `+${cardLeft + Math.round(14 * scale)}+${cursorY}`,
        line
      );
      cursorY += headLineH;
    }
    if (subtitleLines.length > 0) {
      cursorY += Math.round(4 * scale);
      for (const sLine of subtitleLines) {
        ovArgs.push(
          '-gravity',
          'NorthWest',
          '-font',
          'DejaVu-Sans',
          '-pointsize',
          String(subPt),
          '-fill',
          '#e2e8f0',
          '-annotate',
          `+${cardLeft + Math.round(14 * scale)}+${cursorY}`,
          sLine
        );
        cursorY += subLineH;
      }
    }
  }

  if (cta) {
    const availW = Math.max(140, contentRightLimit - padX);
    const cw = Math.min(Math.round(420 * scale), availW);
    const cx0 = hasQr ? padX : Math.round((evenW - cw) / 2);
    ovArgs.push(
      '-gravity',
      'NorthWest',
      '-fill',
      ctaBg,
      '-stroke',
      accent,
      '-strokewidth',
      '2',
      '-draw',
      `roundrectangle ${cx0},${ctaTopY} ${cx0 + cw},${ctaTopY + ctaH} ${Math.round(13 * scale)},${Math.round(13 * scale)}`,
      '-stroke',
      'none',
      '-font',
      'DejaVu-Sans-Bold',
      '-pointsize',
      String(Math.round(15 * scale)),
      '-fill',
      ctaTextCol,
      '-annotate',
      `+${cx0 + Math.round(18 * scale)}+${ctaTopY + Math.round(14 * scale)}`,
      cta
    );
  }

  const baseOvPath = path.join(params.workDir, 'overlay_base_tmp.png');
  ovArgs.push(baseOvPath);
  await execMediaBin(CONVERT_BIN, ovArgs, { timeout: 15_000 });

  let currentBase = baseOvPath;
  if (hasQr) {
    const qrFramedPath = path.join(params.workDir, 'vid_qr_framed.png');
    await execMediaBin(
      CONVERT_BIN,
      [
        currentBase,
        '(',
        '-size',
        `${qrSize + 8}x${qrSize + 8}`,
        'xc:#ffffff',
        '-fill',
        'none',
        qrPath,
        '-gravity',
        'Center',
        '-composite',
        ')',
        '-geometry',
        `+${qrX - 4}+${qrY - 4}`,
        '-composite',
        qrFramedPath,
      ],
      { timeout: 12_000 }
    );
    currentBase = qrFramedPath;
  }

  if (params.productCutoutBase64) {
    const prodBuf = decodeBase64ImageBuffer(params.productCutoutBase64);
    const cutoutPath = await prepareProductCutoutFile({
      sourceBuffer: prodBuf,
      workDir: params.workDir,
      fileStem: 'vid_prod',
      removeBackground: true,
      enhanceLighting: true,
      maxWidth: Math.round(evenW * 0.68),
      maxHeight: Math.round(evenH * 0.46),
    });
    await execMediaBin(
      CONVERT_BIN,
      [currentBase, cutoutPath, '-gravity', 'Center', '-composite', params.outPngPath],
      { timeout: 20_000 }
    );
  } else {
    fs.copyFileSync(currentBase, params.outPngPath);
  }
  return true;
}

async function prepareVideoProductLayerPng(params: {
  evenW: number;
  evenH: number;
  workDir: string;
  outPngPath: string;
  productCutoutBase64?: string;
}): Promise<boolean> {
  if (!params.productCutoutBase64 || !params.productCutoutBase64.trim()) return false;
  const prodBuf = decodeBase64ImageBuffer(params.productCutoutBase64);
  const cutoutPath = await prepareProductCutoutFile({
    sourceBuffer: prodBuf,
    workDir: params.workDir,
    fileStem: 'vid_prod_layer',
    removeBackground: true,
    enhanceLighting: true,
    maxWidth: Math.round(params.evenW * 0.68),
    maxHeight: Math.round(params.evenH * 0.46),
  });
  await execMediaBin(
    CONVERT_BIN,
    [
      '-size',
      `${params.evenW}x${params.evenH}`,
      'xc:none',
      cutoutPath,
      '-gravity',
      'Center',
      '-composite',
      params.outPngPath,
    ],
    { timeout: 20_000 }
  );
  return true;
}

function buildZoompanExpr(motion: StudioMotionPreset, evenW: number, evenH: number, totalFrames: number): string {
  if (motion === 'luxury_drift') {
    return `zoompan=z='1.08':x='(iw-iw/zoom)*(0.15+0.7*on/${totalFrames})':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${evenW}x${evenH}:fps=24`;
  }
  if (motion === 'promo_pulse') {
    return `zoompan=z='1.02+0.05*abs(sin(2*PI*on/42))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${evenW}x${evenH}:fps=24`;
  }
  if (motion === 'parallax_float') {
    return `zoompan=z='1.07':x='iw/2-(iw/zoom/2)+18*sin(2*PI*on/96)':y='ih/2-(iw/zoom/2)+12*cos(2*PI*on/96)':d=${totalFrames}:s=${evenW}x${evenH}:fps=24`;
  }
  if (motion === 'slide_reveal') {
    return `zoompan=z='1.10-0.08*on/${totalFrames}':x='iw/2-(iw/zoom/2)':y='(ih-ih/zoom)*(1-on/${totalFrames})':d=${totalFrames}:s=${evenW}x${evenH}:fps=24`;
  }
  if (motion === 'before_after_split') {
    return `zoompan=z='1.06':x='(iw-iw/zoom)*(0.08+0.84*on/${totalFrames})':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${evenW}x${evenH}:fps=24`;
  }
  return `zoompan=z='min(zoom+0.0009,1.10)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${evenW}x${evenH}:fps=24`;
}

export async function compose25DCommercialVideo(params: {
  imageBuffer: Buffer;
  audioBuffer: Buffer;
  voiceoverBuffer?: Buffer | null;
  aspectRatio: StudioAspectRatio;
  durationSec?: number;
  motionPreset?: StudioMotionPreset;
  transitionStyle?: StudioTransitionStyle;
  brandName?: string;
  headline?: string;
  subtitle?: string;
  badgeText?: string;
  priceTag?: string;
  ctaLabel?: string;
  destinationUrl?: string;
  accentColor?: string;
  colorOverrides?: StudioColorOverrides;
  productCutoutBase64?: string;
  hideTextOverlay?: boolean;
  emitUnburnedCleanMaster?: boolean;
  motionConfig?: StudioProMotionConfig | null;
  textStyle?: Partial<StudioTextStyleConfig> | null;
  overlayPositions?: Partial<StudioLayerPositions> | null;
}): Promise<{
  buffer: Buffer;
  cleanBaseBuffer?: Buffer;
  hasOverlayBaked: boolean;
  thumbnailBase64: string;
  mimeType: 'video/mp4';
  width: number;
  height: number;
  durationSec: number;
}> {
  return withMediaWorkerSlot(async () => {
    const { width, height } = getDimensionsForAspect(params.aspectRatio);
    const duration = Math.max(6, Math.min(20, Math.round(params.durationSec || 12)));
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatsads-vid25d-'));
    try {
      const imgRaw = path.join(workDir, 'img_in');
      const imgPrepared = path.join(workDir, 'img_ready.png');
      const overlayPng = path.join(workDir, 'overlay.png');
      const audPath = path.join(workDir, 'audio.mp3');
      const voPath = path.join(workDir, 'voiceover.mp3');
      const outPath = path.join(workDir, 'status.mp4');
      const cleanMasterOutPath = path.join(workDir, 'status_clean_master.mp4');
      const thumbPath = path.join(workDir, 'thumb.jpg');

      fs.writeFileSync(imgRaw, params.imageBuffer);
      fs.writeFileSync(audPath, params.audioBuffer);

      const hasVoiceover = Boolean(params.voiceoverBuffer && params.voiceoverBuffer.byteLength > 256);
      if (hasVoiceover && params.voiceoverBuffer) {
        fs.writeFileSync(voPath, params.voiceoverBuffer);
      }

      const evenW = width & ~1;
      const evenH = height & ~1;
      await execMediaBin(
        CONVERT_BIN,
        [
          imgRaw,
          '-auto-orient',
          '-resize',
          `${evenW}x${evenH}^`,
          '-gravity',
          'center',
          '-extent',
          `${evenW}x${evenH}`,
          imgPrepared,
        ],
        { timeout: 20_000 }
      );

      const productLayerPng = path.join(workDir, 'product_layer.png');
      const hasProductLayer = await prepareVideoProductLayerPng({
        evenW,
        evenH,
        workDir,
        outPngPath: productLayerPng,
        productCutoutBase64: params.productCutoutBase64,
      });

      let hasOverlayElements = false;
      if (params.motionConfig) {
        const shouldEmitCleanMaster = Boolean(!params.hideTextOverlay && params.emitUnburnedCleanMaster);
        const proRes = await composeProMultiLayerVideo({
          imgPreparedPath: imgPrepared,
          productLayerPngPath: hasProductLayer ? productLayerPng : null,
          audPath,
          voPath: hasVoiceover ? voPath : null,
          outPath,
          cleanMasterOutPath: shouldEmitCleanMaster ? cleanMasterOutPath : null,
          workDir,
          evenW,
          evenH,
          duration,
          cameraSpeed: Number(params.motionConfig.cameraSpeed || 1),
          motionConfig: params.motionConfig,
          brandName: params.brandName,
          headline: params.headline,
          subtitle: params.subtitle,
          badgeText: params.badgeText,
          priceTag: params.priceTag,
          ctaLabel: params.ctaLabel,
          destinationUrl: params.destinationUrl,
          accentColor: params.accentColor,
          colorOverrides: params.colorOverrides,
          textStyle: params.textStyle,
          overlayPositions: params.overlayPositions,
          hideTextOverlay: params.hideTextOverlay,
        });
        hasOverlayElements = proRes.hasOverlayBaked;
      } else {
        hasOverlayElements = await renderOverlayPngForDimensions({
          evenW,
          evenH,
          workDir,
          outPngPath: overlayPng,
          brandName: params.brandName,
          headline: params.headline,
          subtitle: params.subtitle,
          badgeText: params.badgeText,
          priceTag: params.priceTag,
          ctaLabel: params.ctaLabel,
          destinationUrl: params.destinationUrl,
          accentColor: params.accentColor,
          colorOverrides: params.colorOverrides,
          textStyle: params.textStyle,
          overlayPositions: params.overlayPositions,
          hideTextOverlay: params.hideTextOverlay,
        });

        const shouldEmitCleanMaster = Boolean(hasOverlayElements && params.emitUnburnedCleanMaster);
        const totalFrames = duration * 24;
        const zoompanExpr = buildZoompanExpr(params.motionPreset || 'ken_burns_zoom', evenW, evenH, totalFrames);

        const transition = params.transitionStyle || 'smooth_fade';
        const fadeOutStart = Math.max(1, duration - 0.6);
        let fadeFilter = `,fade=t=in:st=0:d=0.45,fade=t=out:st=${fadeOutStart.toFixed(2)}:d=0.6`;
        if (transition === 'flash_cut') {
          fadeFilter = `,fade=t=in:st=0:d=0.15,fade=t=out:st=${fadeOutStart.toFixed(2)}:d=0.45`;
        } else if (transition === 'zoom_burst') {
          fadeFilter = `,fade=t=in:st=0:d=0.20,fade=t=out:st=${fadeOutStart.toFixed(2)}:d=0.45`;
        } else if (transition === 'wipe_slide') {
          fadeFilter = `,fade=t=in:st=0:d=0.35,fade=t=out:st=${fadeOutStart.toFixed(2)}:d=0.5`;
        }

        const ffmpegArgs: string[] = [
          '-y',
          '-loop',
          '1',
          '-framerate',
          '24',
          '-i',
          imgPrepared,
        ];
        let nextIdx = 1;
        let productIdx: number | null = null;
        if (hasProductLayer) {
          ffmpegArgs.push('-loop', '1', '-framerate', '24', '-i', productLayerPng);
          productIdx = nextIdx++;
        }
        let overlayIdx: number | null = null;
        if (hasOverlayElements) {
          ffmpegArgs.push('-loop', '1', '-framerate', '24', '-i', overlayPng);
          overlayIdx = nextIdx++;
        }
        const audioInputIdx = nextIdx++;
        ffmpegArgs.push('-stream_loop', '-1', '-i', audPath);

        let voInputIdx: number | null = null;
        if (hasVoiceover) {
          voInputIdx = nextIdx++;
          ffmpegArgs.push('-i', voPath);
        }

        const stageFilter =
          productIdx !== null
            ? `[0:v]scale=${evenW * 2}:${evenH * 2},${zoompanExpr}${fadeFilter}[bgraw];[${productIdx}:v]format=rgba[prod];[bgraw][prod]overlay=0:'6*sin(t*1.8)':shortest=1[stage]`
            : `[0:v]scale=${evenW * 2}:${evenH * 2},${zoompanExpr}${fadeFilter}[stage]`;

        const videoChain =
          overlayIdx !== null
            ? shouldEmitCleanMaster
              ? `${stageFilter};[stage]split=2[bgc][bgo];[bgc]format=yuv420p[vclean];[${overlayIdx}:v]format=rgba[fg];[bgo][fg]overlay=0:'6*sin(t*1.8)':shortest=1,format=yuv420p[v]`
              : `${stageFilter};[${overlayIdx}:v]format=rgba[fg];[stage][fg]overlay=0:'6*sin(t*1.8)':shortest=1,format=yuv420p[v]`
            : `${stageFilter};[stage]format=yuv420p[v]`;

        let audioChain = `[${audioInputIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=0.88[aout]`;
        if (voInputIdx !== null) {
          // Sidechain ducking lowers music smoothly under active voiceover narration
          audioChain = `[${audioInputIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=0.65[mus];[${voInputIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=1.18,asplit=2[vo1][vo2];[mus][vo1]sidechaincompress=threshold=0.02:ratio=5:attack=45:release=350[ducked];[vo2]apad=whole_dur=${duration}[vopad];[ducked][vopad]amix=inputs=2:duration=first:normalize=0[aout]`;
        }

        ffmpegArgs.push(
          '-filter_complex',
          `${videoChain};${audioChain}`,
          '-map',
          '[v]',
          '-map',
          '[aout]',
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '27',
          '-c:a',
          'aac',
          '-b:a',
          '96k',
          '-t',
          String(duration),
          '-movflags',
          '+faststart',
          outPath
        );

        if (shouldEmitCleanMaster) {
          ffmpegArgs.push(
            '-map',
            '[vclean]',
            '-an',
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '25',
            '-t',
            String(duration),
            '-movflags',
            '+faststart',
            cleanMasterOutPath
          );
        }

        await execMediaBin(FFMPEG_BIN, ffmpegArgs, { timeout: 65_000 });
      }
      const shouldEmitCleanMaster = Boolean(hasOverlayElements && params.emitUnburnedCleanMaster);

      let thumbnailBase64 = '';
      try {
        await execMediaBin(
          FFMPEG_BIN,
          ['-y', '-ss', '1.0', '-i', outPath, '-vframes', '1', '-vf', 'scale=280:-1', '-q:v', '6', thumbPath],
          { timeout: 10_000 }
        );
        if (fs.existsSync(thumbPath)) {
          thumbnailBase64 = fs.readFileSync(thumbPath).toString('base64');
        }
      } catch {
        thumbnailBase64 = await generateThumbnailPreviewJpegBase64(fs.readFileSync(imgPrepared));
      }

      return {
        buffer: fs.readFileSync(outPath),
        cleanBaseBuffer: shouldEmitCleanMaster && fs.existsSync(cleanMasterOutPath)
          ? fs.readFileSync(cleanMasterOutPath)
          : undefined,
        hasOverlayBaked: hasOverlayElements,
        thumbnailBase64,
        mimeType: 'video/mp4',
        width: evenW,
        height: evenH,
        durationSec: duration,
      };
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  });
}

/**
 * Low-cost multi-scene storyboard commercial composer (3 dynamic camera/composition angles stitched with FFmpeg xfade).
 * Uses FLUX image-to-image variants when FAL_KEY is set,
 * or generates 3 genuinely varied local studio compositions/crops when offline / zero-API-key mode is active.
 */
export async function composeMultiSceneStoryboardVideo(params: {
  sceneBuffers: Buffer[];
  audioBuffer: Buffer;
  voiceoverBuffer?: Buffer | null;
  aspectRatio: StudioAspectRatio;
  durationSec?: number;
  transitionStyle?: StudioTransitionStyle;
  brandName?: string;
  headline?: string;
  subtitle?: string;
  badgeText?: string;
  priceTag?: string;
  ctaLabel?: string;
  destinationUrl?: string;
  accentColor?: string;
  colorOverrides?: StudioColorOverrides;
  productCutoutBase64?: string;
  hideTextOverlay?: boolean;
  emitUnburnedCleanMaster?: boolean;
  textStyle?: Partial<StudioTextStyleConfig> | null;
  overlayPositions?: Partial<StudioLayerPositions> | null;
}): Promise<{
  buffer: Buffer;
  cleanBaseBuffer?: Buffer;
  hasOverlayBaked: boolean;
  thumbnailBase64: string;
  mimeType: 'video/mp4';
  width: number;
  height: number;
  durationSec: number;
}> {
  return withMediaWorkerSlot(async () => {
    if (!params.sceneBuffers.length) {
      throw new Error('Au moins une scène est requise pour le storyboard vidéo.');
    }
    const { width, height } = getDimensionsForAspect(params.aspectRatio);
    const evenW = width & ~1;
    const evenH = height & ~1;
    const totalDur = Math.max(8, Math.min(20, Math.round(params.durationSec || 12)));
    const fadeOverlap = 0.5;

    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatsads-story-'));
    try {
      // Ensure 3 varied visual frames (derive zoom/color/angle crops if fewer than 3 unique buffers passed)
      const scenePaths: string[] = [];
      for (let i = 0; i < 3; i++) {
        const srcBuf = params.sceneBuffers[i % params.sceneBuffers.length];
        const rawP = path.join(workDir, `scene_raw_${i}.png`);
        const normP = path.join(workDir, `scene_ready_${i}.png`);
        fs.writeFileSync(rawP, srcBuf);

        if (i === 1 && params.sceneBuffers.length === 1) {
          // Scene 2: Dynamic close-up crop + slight warm contrast boost
          const cropW = Math.round(evenW * 0.82);
          const cropH = Math.round(evenH * 0.82);
          await execMediaBin(
            CONVERT_BIN,
            [
              rawP,
              '-auto-orient',
              '-resize',
              `${evenW}x${evenH}^`,
              '-gravity',
              'Center',
              '-crop',
              `${cropW}x${cropH}+0-${Math.round(evenH * 0.04)}`,
              '+repage',
              '-resize',
              `${evenW}x${evenH}!`,
              '-modulate',
              '104,112,100',
              normP,
            ],
            { timeout: 20_000 }
          );
        } else if (i === 2 && params.sceneBuffers.length < 3) {
          // Scene 3: Pan right detail crop + dramatic vignette
          const cropW = Math.round(evenW * 0.86);
          const cropH = Math.round(evenH * 0.86);
          await execMediaBin(
            CONVERT_BIN,
            [
              rawP,
              '-auto-orient',
              '-resize',
              `${evenW}x${evenH}^`,
              '-gravity',
              'East',
              '-crop',
              `${cropW}x${cropH}+0+0`,
              '+repage',
              '-resize',
              `${evenW}x${evenH}!`,
              '-modulate',
              '98,108,100',
              normP,
            ],
            { timeout: 20_000 }
          );
        } else {
          await execMediaBin(
            CONVERT_BIN,
            [
              rawP,
              '-auto-orient',
              '-resize',
              `${evenW}x${evenH}^`,
              '-gravity',
              'center',
              '-extent',
              `${evenW}x${evenH}`,
              normP,
            ],
            { timeout: 20_000 }
          );
        }
        scenePaths.push(normP);
      }

      const productLayerPng = path.join(workDir, 'product_layer.png');
      const hasProductLayer = await prepareVideoProductLayerPng({
        evenW,
        evenH,
        workDir,
        outPngPath: productLayerPng,
        productCutoutBase64: params.productCutoutBase64,
      });

      const overlayPng = path.join(workDir, 'overlay.png');
      const hasOverlay = await renderOverlayPngForDimensions({
        evenW,
        evenH,
        workDir,
        outPngPath: overlayPng,
        brandName: params.brandName,
        headline: params.headline,
        subtitle: params.subtitle,
        badgeText: params.badgeText,
        priceTag: params.priceTag,
        ctaLabel: params.ctaLabel,
        destinationUrl: params.destinationUrl,
        accentColor: params.accentColor,
        colorOverrides: params.colorOverrides,
        textStyle: params.textStyle,
        overlayPositions: params.overlayPositions,
        hideTextOverlay: params.hideTextOverlay,
      });

      const audPath = path.join(workDir, 'audio.mp3');
      const voPath = path.join(workDir, 'voiceover.mp3');
      const outPath = path.join(workDir, 'storyboard.mp4');
      const cleanMasterOutPath = path.join(workDir, 'storyboard_clean_master.mp4');
      const thumbPath = path.join(workDir, 'thumb.jpg');
      fs.writeFileSync(audPath, params.audioBuffer);

      const hasVoiceover = Boolean(params.voiceoverBuffer && params.voiceoverBuffer.byteLength > 256);
      if (hasVoiceover && params.voiceoverBuffer) {
        fs.writeFileSync(voPath, params.voiceoverBuffer);
      }

      // Compute exact per-clip duration so xfade of 2 transitions matches totalDur cleanly
      const clipDur = Number(((totalDur + 2 * fadeOverlap) / 3).toFixed(2));
      const clipFrames = Math.max(48, Math.round(clipDur * 24));
      const offset1 = Number((clipDur - fadeOverlap).toFixed(2));
      const offset2 = Number((2 * clipDur - 2 * fadeOverlap).toFixed(2));

      const xfadeTransition =
        params.transitionStyle === 'wipe_slide'
          ? 'wipeleft'
          : params.transitionStyle === 'zoom_burst'
          ? 'smoothleft'
          : params.transitionStyle === 'flash_cut'
          ? 'fadewhite'
          : 'fade';

      const ffmpegArgs: string[] = ['-y'];
      scenePaths.forEach((p) => {
        ffmpegArgs.push('-loop', '1', '-framerate', '24', '-t', String(clipDur), '-i', p);
      });
      let nextIdx = scenePaths.length;
      let productIdx: number | null = null;
      if (hasProductLayer) {
        ffmpegArgs.push('-loop', '1', '-framerate', '24', '-i', productLayerPng);
        productIdx = nextIdx++;
      }
      let overlayIdx: number | null = null;
      if (hasOverlay) {
        ffmpegArgs.push('-loop', '1', '-framerate', '24', '-i', overlayPng);
        overlayIdx = nextIdx++;
      }
      const audioIdx = nextIdx++;
      ffmpegArgs.push('-stream_loop', '-1', '-i', audPath);

      let voIdx: number | null = null;
      if (hasVoiceover) {
        voIdx = nextIdx++;
        ffmpegArgs.push('-i', voPath);
      }

      const m0 = buildZoompanExpr('ken_burns_zoom', evenW, evenH, clipFrames);
      const m1 = buildZoompanExpr('luxury_drift', evenW, evenH, clipFrames);
      const m2 = buildZoompanExpr('slide_reveal', evenW, evenH, clipFrames);

      const shouldEmitCleanMaster = Boolean(hasOverlay && params.emitUnburnedCleanMaster);
      const fadeOutStartStr = Math.max(1, totalDur - 0.5).toFixed(2);
      const vFilters = [
        `[0:v]scale=${evenW * 2}:${evenH * 2},${m0},setpts=PTS-STARTPTS[s0]`,
        `[1:v]scale=${evenW * 2}:${evenH * 2},${m1},setpts=PTS-STARTPTS[s1]`,
        `[2:v]scale=${evenW * 2}:${evenH * 2},${m2},setpts=PTS-STARTPTS[s2]`,
        `[s0][s1]xfade=transition=${xfadeTransition}:duration=${fadeOverlap}:offset=${offset1}[x01]`,
        `[x01][s2]xfade=transition=${xfadeTransition}:duration=${fadeOverlap}:offset=${offset2}[xbase]`,
      ];
      if (productIdx !== null) {
        vFilters.push(
          `[xbase]fade=t=out:st=${fadeOutStartStr}:d=0.5[xfaded];[${productIdx}:v]format=rgba[prod];[xfaded][prod]overlay=0:'4*sin(t*1.8)':shortest=1[stage]`
        );
      } else {
        vFilters.push(`[xbase]fade=t=out:st=${fadeOutStartStr}:d=0.5[stage]`);
      }

      if (overlayIdx !== null) {
        if (shouldEmitCleanMaster) {
          vFilters.push(
            `[stage]split=2[xc][xo];[xc]format=yuv420p[vclean];[${overlayIdx}:v]format=rgba[fg];[xo][fg]overlay=0:'4*sin(t*1.8)':shortest=1,format=yuv420p[vout]`
          );
        } else {
          vFilters.push(
            `[${overlayIdx}:v]format=rgba[fg];[stage][fg]overlay=0:'4*sin(t*1.8)':shortest=1,format=yuv420p[vout]`
          );
        }
      } else {
        vFilters.push(`[stage]format=yuv420p[vout]`);
      }

      let aFilter = `[${audioIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=0.88[aout]`;
      if (voIdx !== null) {
        aFilter = `[${audioIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=0.65[mus];[${voIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=1.18,asplit=2[vo1][vo2];[mus][vo1]sidechaincompress=threshold=0.02:ratio=5:attack=45:release=350[ducked];[vo2]apad=whole_dur=${totalDur}[vopad];[ducked][vopad]amix=inputs=2:duration=first:normalize=0[aout]`;
      }

      ffmpegArgs.push(
        '-filter_complex',
        `${vFilters.join(';')};${aFilter}`,
        '-map',
        '[vout]',
        '-map',
        '[aout]',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '26',
        '-c:a',
        'aac',
        '-b:a',
        '96k',
        '-t',
        String(totalDur),
        '-movflags',
        '+faststart',
        outPath
      );

      if (shouldEmitCleanMaster) {
        ffmpegArgs.push(
          '-map',
          '[vclean]',
          '-an',
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '25',
          '-t',
          String(totalDur),
          '-movflags',
          '+faststart',
          cleanMasterOutPath
        );
      }

      await execMediaBin(FFMPEG_BIN, ffmpegArgs, { timeout: 80_000 });

      let thumbnailBase64 = '';
      try {
        await execMediaBin(
          FFMPEG_BIN,
          ['-y', '-ss', '1.2', '-i', outPath, '-vframes', '1', '-vf', 'scale=280:-1', '-q:v', '6', thumbPath],
          { timeout: 10_000 }
        );
        if (fs.existsSync(thumbPath)) {
          thumbnailBase64 = fs.readFileSync(thumbPath).toString('base64');
        }
      } catch {
        thumbnailBase64 = await generateThumbnailPreviewJpegBase64(fs.readFileSync(scenePaths[0]));
      }

      return {
        buffer: fs.readFileSync(outPath),
        cleanBaseBuffer: shouldEmitCleanMaster && fs.existsSync(cleanMasterOutPath)
          ? fs.readFileSync(cleanMasterOutPath)
          : undefined,
        hasOverlayBaked: hasOverlay,
        thumbnailBase64,
        mimeType: 'video/mp4',
        width: evenW,
        height: evenH,
        durationSec: totalDur,
      };
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  });
}

export async function composeStatusVideoFromImageAndAudio(params: {
  imageBuffer: Buffer;
  audioBuffer: Buffer;
  aspectRatio: StudioAspectRatio;
  durationSec?: number;
}): Promise<{ buffer: Buffer; cleanBaseBuffer?: Buffer; hasOverlayBaked: boolean; thumbnailBase64: string; mimeType: 'video/mp4'; width: number; height: number; durationSec: number }> {
  return compose25DCommercialVideo(params);
}

/**
 * Generates up to 2 complementary lightweight scenes via FLUX Edit when FAL_KEY / FLUX_API_KEY is available
 * for Prompt -> Multi-Scene Storyboard mode (keeps cost tiny compared to Wan 2.1). Falls back seamlessly to empty array.
 */
export async function generateStoryboardVariantScenes(params: {
  prompt: string;
  aspectRatio: StudioAspectRatio;
  brandName?: string;
  vertical?: StudioVertical;
  baseSceneBuffer: Buffer;
}): Promise<Buffer[]> {
  const fluxKey = process.env.FAL_KEY?.trim() || process.env.FLUX_API_KEY?.trim();
  if (!fluxKey) return [];

  const cfg = getAiStudioAdminConfig();
  if (normalizeProviderRoutingMode(cfg.providerRoutingMode) === 'local_zero_cost') return [];

  const { width, height } = getDimensionsForAspect(params.aspectRatio);
  const prompts = [
    `Close-up macro commercial product angle of: ${params.prompt}. Dramatic studio rim lighting, clean background, zero text or logos.`,
    `Dynamic lifestyle showcase angle of: ${params.prompt}${params.brandName ? ` (${params.brandName})` : ''}. Warm depth-of-field bokeh, vibrant high-contrast commercial lighting, zero baked-in text.`,
  ];

  const out: Buffer[] = [];
  for (const p of prompts) {
    try {
      const fluxRes = await tryGenerateFluxEditBuffer({
        prompt: p,
        aspectRatio: params.aspectRatio,
        imageBuffer: params.baseSceneBuffer,
        mode: 'storyboard_variant',
        preserveProductPixels: true,
      });
      if (fluxRes.buffer) {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatsads-var-'));
        try {
          const inF = path.join(tmpDir, 'in.png');
          const outF = path.join(tmpDir, 'out.png');
          fs.writeFileSync(inF, fluxRes.buffer);
          await execMediaBin(
            CONVERT_BIN,
            [inF, '-resize', `${width}x${height}^`, '-gravity', 'Center', '-extent', `${width}x${height}`, outF],
            { timeout: 15_000 }
          );
          out.push(fs.readFileSync(outF));
        } finally {
          fs.rmSync(tmpDir, { recursive: true, force: true });
        }
      }
    } catch {
      // ignore individual variant failure; local crop handles variety seamlessly
    }
  }
  return out;
}

/**
 * Generates real commercial voiceover MP3 using Gemini TTS (`gemini-3.8-flash-lite-tts` on `v1beta`),
 * transcoding 24kHz mono WAV into normalized 44.1kHz stereo MP3.
 */
export async function generateVoiceoverWithGeminiTts(params: {
  scriptText: string;
  language?: string;
  voice?: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  styleHint?: string;
}): Promise<{ buffer: Buffer; mimeType: 'audio/mpeg'; durationSec: number; voiceUsed: string }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'La synthèse Voix Off IA nécessite GEMINI_API_KEY côté serveur. Enregistrez ou importez votre voix au micro (0 crédit) ou configurez GEMINI_API_KEY.'
    );
  }
  const cleanText = String(params.scriptText || '').trim().slice(0, 800);
  if (cleanText.length < 4) {
    throw new Error('Saisissez un texte d’au moins 4 caractères pour générer la voix off.');
  }

  const allowedVoices = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);
  const voice = params.voice && allowedVoices.has(params.voice) ? params.voice : 'Kore';
  const lang = params.language === 'en' || params.language === 'en-US' ? 'en-US' : 'fr-FR';
  const audioAi = createGeminiAudioClient(apiKey);

  let wavBase64 = '';
  try {
    const interaction = await audioAi.interactions.create(
      {
        model: 'gemini-3.8-flash-lite-tts',
        input: cleanText,
        generation_config: {
          speech_config: [{ language: lang, voice }],
          ...(params.styleHint ? { speech_metadata: { style: params.styleHint } } : {}),
        } as Record<string, unknown>,
      },
      { timeout: 60_000 }
    );
    wavBase64 = interaction?.output_audio?.data || '';
  } catch (err) {
    throw new Error(
      `Synthèse Voix Off IA indisponible (${sanitizeProviderErrorMessage(err)}). Aucun crédit n’a été prélevé.`
    );
  }

  if (!wavBase64) {
    throw new Error('Le modèle Voix Off n’a renvoyé aucun flux audio valide.');
  }

  return withMediaWorkerSlot(async () => {
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatsads-tts-'));
    try {
      const wavPath = path.join(workDir, 'tts.wav');
      const mp3Path = path.join(workDir, 'tts.mp3');
      fs.writeFileSync(wavPath, Buffer.from(wavBase64, 'base64'));
      await execMediaBin(
        FFMPEG_BIN,
        ['-y', '-i', wavPath, '-af', 'alimiter=limit=0.95', '-ar', '44100', '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '128k', mp3Path],
        { timeout: 30_000 }
      );
      let durationSec = 8;
      try {
        const { stdout } = await execMediaBin(
          FFPROBE_BIN,
          ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', mp3Path],
          { timeout: 8_000 }
        );
        const parsed = Math.round(Number(stdout.trim()));
        if (Number.isFinite(parsed) && parsed > 0) durationSec = parsed;
      } catch {}

      return {
        buffer: fs.readFileSync(mp3Path),
        mimeType: 'audio/mpeg',
        durationSec,
        voiceUsed: voice,
      };
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  });
}

/**
 * Normalizes browser MediaRecorder / uploaded microphone voiceover recordings (webm/ogg/wav/mp3/m4a) into clean stereo MP3.
 */
export async function transcodeUploadedVoiceoverToMp3(params: {
  rawBuffer: Buffer;
  mimeType?: string;
}): Promise<{ buffer: Buffer; mimeType: 'audio/mpeg'; durationSec: number }> {
  if (!params.rawBuffer || params.rawBuffer.byteLength < 256) {
    throw new Error('Enregistrement voix off invalide ou vide.');
  }
  if (params.rawBuffer.byteLength > 15 * 1024 * 1024) {
    throw new Error('Enregistrement voix off trop volumineux (max 15 Mo).');
  }
  return withMediaWorkerSlot(async () => {
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatsads-vo-up-'));
    try {
      const mime = String(params.mimeType || 'audio/webm').toLowerCase();
      const ext = mime.includes('webm')
        ? 'webm'
        : mime.includes('ogg')
        ? 'ogg'
        : mime.includes('wav')
        ? 'wav'
        : mime.includes('mp4') || mime.includes('m4a')
        ? 'm4a'
        : 'mp3';
      const rawPath = path.join(workDir, `voice.${ext}`);
      const outPath = path.join(workDir, 'voice_norm.mp3');
      fs.writeFileSync(rawPath, params.rawBuffer);

      await execMediaBin(
        FFMPEG_BIN,
        ['-y', '-i', rawPath, '-vn', '-af', 'highpass=f=80,alimiter=limit=0.95', '-ar', '44100', '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '128k', outPath],
        { timeout: 30_000 }
      );

      let durationSec = 10;
      try {
        const { stdout } = await execMediaBin(
          FFPROBE_BIN,
          ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', outPath],
          { timeout: 8_000 }
        );
        const parsed = Math.round(Number(stdout.trim()));
        if (Number.isFinite(parsed) && parsed > 0) durationSec = Math.min(180, parsed);
      } catch {}

      return {
        buffer: fs.readFileSync(outPath),
        mimeType: 'audio/mpeg',
        durationSec,
      };
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  });
}

/**
 * Instant 0-credit video remix: replaces background music, voiceover ducking, or badge/price/CTA overlay
 * on an existing clean MP4 master WITHOUT re-running Wan 2.1 or re-encoding raw frames from scratch.
 */
export async function remixStudioVideoAudioAndOverlay(params: {
  sourceVideoBuffer: Buffer;
  audioBuffer?: Buffer | null;
  voiceoverBuffer?: Buffer | null;
  muteOriginalAudio?: boolean;
  width: number;
  height: number;
  durationSec: number;
  brandName?: string;
  headline?: string;
  subtitle?: string;
  badgeText?: string;
  priceTag?: string;
  ctaLabel?: string;
  destinationUrl?: string;
  accentColor?: string;
  colorOverrides?: StudioColorOverrides;
  textStyle?: Partial<StudioTextStyleConfig> | null;
  overlayPositions?: Partial<StudioLayerPositions> | null;
  hideTextOverlay?: boolean;
}): Promise<{
  buffer: Buffer;
  thumbnailBase64: string;
  hasOverlayBaked: boolean;
  mimeType: 'video/mp4';
  width: number;
  height: number;
  durationSec: number;
}> {
  return withMediaWorkerSlot(async () => {
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatsads-remix-'));
    try {
      const evenW = params.width & ~1;
      const evenH = params.height & ~1;
      const inVid = path.join(workDir, 'src.mp4');
      const ovPng = path.join(workDir, 'overlay.png');
      const audPath = path.join(workDir, 'audio.mp3');
      const voPath = path.join(workDir, 'vo.mp3');
      const outPath = path.join(workDir, 'remixed.mp4');
      const thumbPath = path.join(workDir, 'thumb.jpg');

      fs.writeFileSync(inVid, params.sourceVideoBuffer);

      const hasOverlay = await renderOverlayPngForDimensions({
        evenW,
        evenH,
        workDir,
        outPngPath: ovPng,
        brandName: params.brandName,
        headline: params.headline,
        subtitle: params.subtitle,
        badgeText: params.badgeText,
        priceTag: params.priceTag,
        ctaLabel: params.ctaLabel,
        destinationUrl: params.destinationUrl,
        accentColor: params.accentColor,
        colorOverrides: params.colorOverrides,
        textStyle: params.textStyle,
        overlayPositions: params.overlayPositions,
        hideTextOverlay: params.hideTextOverlay,
      });

      const hasAudio = Boolean(params.audioBuffer && params.audioBuffer.byteLength > 256);
      const hasVo = Boolean(params.voiceoverBuffer && params.voiceoverBuffer.byteLength > 256);
      if (hasAudio && params.audioBuffer) fs.writeFileSync(audPath, params.audioBuffer);
      if (hasVo && params.voiceoverBuffer) fs.writeFileSync(voPath, params.voiceoverBuffer);

      let hasOrigAudio = false;
      try {
        const { stdout } = await execMediaBin(
          FFPROBE_BIN,
          ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', inVid],
          { timeout: 6_000 }
        );
        hasOrigAudio = stdout.trim().length > 0;
      } catch {}

      const ffmpegArgs: string[] = ['-y', '-i', inVid];
      let nextIdx = 1;
      let ovIdx: number | null = null;
      let audIdx: number | null = null;
      let voIdx: number | null = null;
      if (hasOverlay) {
        ffmpegArgs.push('-loop', '1', '-framerate', '24', '-i', ovPng);
        ovIdx = nextIdx++;
      }
      if (hasAudio) {
        ffmpegArgs.push('-stream_loop', '-1', '-i', audPath);
        audIdx = nextIdx++;
      }
      if (hasVo) {
        ffmpegArgs.push('-i', voPath);
        voIdx = nextIdx++;
      }

      const filterParts: string[] = [];
      let vMap = '0:v';
      if (ovIdx !== null) {
        filterParts.push(`[0:v]scale=${evenW}:${evenH}[vb];[${ovIdx}:v]format=rgba[fg];[vb][fg]overlay=0:'4*sin(t*1.8)':shortest=1,format=yuv420p[vout]`);
        vMap = '[vout]';
      }

      let aMap = '';
      if (audIdx !== null && voIdx !== null) {
        filterParts.push(
          `[${audIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=0.65[mus];[${voIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=1.18,asplit=2[vo1][vo2];[mus][vo1]sidechaincompress=threshold=0.02:ratio=5:attack=45:release=350[ducked];[vo2]apad=whole_dur=${params.durationSec}[vopad];[ducked][vopad]amix=inputs=2:duration=first:normalize=0[aout]`
        );
        aMap = '[aout]';
      } else if (audIdx !== null) {
        filterParts.push(`[${audIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=0.9[aout]`);
        aMap = '[aout]';
      } else if (voIdx !== null && hasOrigAudio && !params.muteOriginalAudio) {
        filterParts.push(
          `[0:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=0.55[mus];[${voIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=1.18,asplit=2[vo1][vo2];[mus][vo1]sidechaincompress=threshold=0.02:ratio=5:attack=45:release=350[ducked];[vo2]apad=whole_dur=${params.durationSec}[vopad];[ducked][vopad]amix=inputs=2:duration=first:normalize=0[aout]`
        );
        aMap = '[aout]';
      } else if (voIdx !== null) {
        filterParts.push(
          `[${voIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,apad=whole_dur=${params.durationSec}[aout]`
        );
        aMap = '[aout]';
      } else if (hasOrigAudio && !params.muteOriginalAudio) {
        aMap = '0:a';
      }

      if (filterParts.length > 0) {
        ffmpegArgs.push('-filter_complex', filterParts.join(';'));
      }
      ffmpegArgs.push('-map', vMap);
      if (aMap) {
        ffmpegArgs.push('-map', aMap, '-c:a', 'aac', '-b:a', '96k');
      } else {
        ffmpegArgs.push('-an');
      }

      if (ovIdx === null) {
        ffmpegArgs.push('-c:v', 'copy');
      } else {
        ffmpegArgs.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24');
      }
      ffmpegArgs.push('-t', String(params.durationSec), '-movflags', '+faststart', outPath);

      await execMediaBin(FFMPEG_BIN, ffmpegArgs, { timeout: 45_000 });

      let thumbnailBase64 = '';
      try {
        await execMediaBin(
          FFMPEG_BIN,
          ['-y', '-ss', '0.8', '-i', outPath, '-vframes', '1', '-vf', 'scale=280:-1', '-q:v', '6', thumbPath],
          { timeout: 8_000 }
        );
        if (fs.existsSync(thumbPath)) thumbnailBase64 = fs.readFileSync(thumbPath).toString('base64');
      } catch {}

      return {
        buffer: fs.readFileSync(outPath),
        thumbnailBase64,
        hasOverlayBaked: hasOverlay,
        mimeType: 'video/mp4',
        width: evenW,
        height: evenH,
        durationSec: params.durationSec,
      };
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  });
}

/**
 * Generates a real AI video clip via Wan 2.1 (`fal-ai/wan/v2.1/image-to-video` or `text-to-video`),
 * using asynchronous queue polling (avoiding HTTP timeouts), normalizes target dimensions
 * across all resolutions (360p, 480p, 720p, 1080p), applies optional commercial overlay,
 * and mixes selected music + voiceover ducking. Never falls back silently to 2.5D.
 */
export async function generatePureAiVideoWithWan21(params: {
  prompt: string;
  aspectRatio: StudioAspectRatio;
  durationSec?: number;
  resolution?: StudioVideoResolution;
  imageBuffer?: Buffer | null;
  audioBuffer?: Buffer | null;
  voiceoverBuffer?: Buffer | null;
  brandName?: string;
  headline?: string;
  subtitle?: string;
  vertical?: StudioVertical;
  channelScope?: string;
  badgeText?: string;
  priceTag?: string;
  ctaLabel?: string;
  destinationUrl?: string;
  accentColor?: string;
  colorOverrides?: StudioColorOverrides;
  textStyle?: Partial<StudioTextStyleConfig> | null;
  overlayPositions?: Partial<StudioLayerPositions> | null;
  hideTextOverlay?: boolean;
  emitUnburnedCleanMaster?: boolean;
  onProgress?: (pct: number, stage: string) => void;
}): Promise<{
  buffer: Buffer;
  cleanBaseBuffer?: Buffer;
  hasOverlayBaked: boolean;
  thumbnailBase64: string;
  mimeType: 'video/mp4';
  width: number;
  height: number;
  durationSec: number;
  modelUsed: string;
}> {
  const falKey = process.env.FAL_KEY?.trim() || process.env.FLUX_API_KEY?.trim();
  if (!falKey) {
    throw new Error(
      'Le moteur Vidéo IA Pure (Wan 2.1) nécessite une clé FAL_KEY configurée côté serveur. Aucun crédit n’a été prélevé : vous pouvez utiliser l’Animation Vidéo 2.5D HD ou le Storyboard Multi-Scènes.'
    );
  }

  const targetRes: StudioVideoResolution = params.resolution || '720p';
  const { width, height } = getDimensionsForAspectAndResolution(params.aspectRatio, targetRes);
  const evenW = width & ~1;
  const evenH = height & ~1;
  const clampedDuration = Math.max(3, Math.min(15, Math.round(params.durationSec || 5)));

  const cleanPrompt = String(params.prompt || '').trim();
  const baseDirection =
    cleanPrompt ||
    `Cinematic high-conversion commercial advertisement showcase${params.brandName ? ` for ${params.brandName}` : ''}, smooth camera tracking motion, studio lighting, realistic reflections.`;

  const channelHint = params.channelScope
    ? ` Optimized framing for ${params.channelScope} (${params.aspectRatio}).`
    : '';
  const isImageToVideo = Boolean(params.imageBuffer && params.imageBuffer.byteLength > 256);
  const fidelityNote = isImageToVideo
    ? ' STRICT PRODUCT FIDELITY: Animate the attached reference product/scene with realistic camera orbit, subtle lighting shifts, and natural motion while keeping logos, colors, and proportions accurate. Do NOT render baked-in text banners or watermarks.'
    : ' Clean cinematic visual without text overlays or watermarks.';

  const fullWanPrompt = `${baseDirection}${channelHint}${fidelityNote}`.slice(0, 1000);
  const modelUsed = 'wan_v2.1';

  params.onProgress?.(10, 'Envoi du scénario à Wan 2.1...');

  const endpoint = isImageToVideo
    ? 'https://queue.fal.run/fal-ai/wan/v2.1/image-to-video'
    : 'https://queue.fal.run/fal-ai/wan/v2.1/text-to-video';

  const falResolution = targetRes === '1080p' ? '1080p' : targetRes === '720p' ? '720p' : '480p';
  const reqBody: Record<string, unknown> = {
    prompt: fullWanPrompt,
    aspect_ratio: params.aspectRatio,
    resolution: falResolution,
    num_frames: clampedDuration <= 3 ? 49 : 81,
  };
  if (isImageToVideo) {
    let wanInputBuf = params.imageBuffer!;
    const prepDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatsads-wan-src-'));
    try {
      const rawSrcPath = path.join(prepDir, 'src_raw');
      const croppedSrcPath = path.join(prepDir, 'src_wan.png');
      fs.writeFileSync(rawSrcPath, wanInputBuf);
      await execMediaBin(
        CONVERT_BIN,
        [
          rawSrcPath,
          '-auto-orient',
          '-resize',
          `${evenW}x${evenH}^`,
          '-gravity',
          'center',
          '-extent',
          `${evenW}x${evenH}`,
          croppedSrcPath,
        ],
        { timeout: 15_000 }
      );
      if (fs.existsSync(croppedSrcPath)) {
        wanInputBuf = fs.readFileSync(croppedSrcPath);
      }
    } catch {
      // keep original imageBuffer if ImageMagick crop fails
    } finally {
      fs.rmSync(prepDir, { recursive: true, force: true });
    }
    reqBody.image_url = `data:image/png;base64,${wanInputBuf.toString('base64')}`;
  }

  let rawVideoBuf: Buffer | null = null;
  try {
    const queueResp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Key ${falKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(reqBody),
      signal: AbortSignal.timeout(35_000),
    });

    if (!queueResp.ok) {
      const errText = await queueResp.text().catch(() => '');
      throw new Error(`Wan 2.1 HTTP ${queueResp.status} (${sanitizeProviderErrorMessage(errText)})`);
    }

    const queueData = (await queueResp.json()) as {
      request_id?: string;
      status_url?: string;
      response_url?: string;
      video?: { url?: string };
      video_url?: string;
    };

    let videoUrl = queueData.video?.url || queueData.video_url;
    const statusUrl = queueData.status_url;
    const responseUrl = queueData.response_url;

    if (!videoUrl && (statusUrl || responseUrl)) {
      let attempts = 0;
      let transientErrors = 0;
      while (!videoUrl && attempts < 90) {
        attempts += 1;
        const pct = Math.min(80, 15 + Math.round((attempts / 45) * 65));
        params.onProgress?.(pct, 'Rendu vidéo IA Wan 2.1 en cours...');
        await new Promise((r) => setTimeout(r, 2500));

        const pollTarget = statusUrl || responseUrl!;
        try {
          const pollResp = await fetch(pollTarget, {
            headers: { Authorization: `Key ${falKey}` },
            signal: AbortSignal.timeout(20_000),
          });
          if (!pollResp.ok) {
            if (pollResp.status >= 500 || pollResp.status === 429) {
              transientErrors += 1;
              if (transientErrors > 5) {
                throw new Error(`Wan 2.1 indisponible temporairement (HTTP ${pollResp.status}).`);
              }
            }
            continue;
          }
          transientErrors = 0;

          const pollJson = (await pollResp.json()) as {
            status?: string;
            video?: { url?: string };
            video_url?: string;
            error?: string;
          };
          if (pollJson.status === 'FAILED') {
            throw new Error(`Rendu Wan 2.1 échoué côté fournisseur : ${pollJson.error || 'Erreur inconnue'}`);
          }
          if (pollJson.video?.url) {
            videoUrl = pollJson.video.url;
            break;
          }
          if (pollJson.video_url) {
            videoUrl = pollJson.video_url;
            break;
          }
          if (pollJson.status === 'COMPLETED' && responseUrl && pollTarget !== responseUrl) {
            const finalResp = await fetch(responseUrl, {
              headers: { Authorization: `Key ${falKey}` },
              signal: AbortSignal.timeout(20_000),
            });
            if (finalResp.ok) {
              const finalJson = (await finalResp.json()) as { video?: { url?: string }; video_url?: string };
              videoUrl = finalJson.video?.url || finalJson.video_url;
            }
          }
        } catch (pollErr) {
          if (pollErr instanceof Error && pollErr.message.includes('Rendu Wan 2.1 échoué')) {
            throw pollErr;
          }
          transientErrors += 1;
          if (transientErrors > 5) {
            throw pollErr;
          }
        }
      }
    }

    if (!videoUrl) {
      throw new Error('Le modèle Wan 2.1 n’a renvoyé aucun lien vidéo après le rendu.');
    }

    params.onProgress?.(82, 'Téléchargement du flux vidéo Wan 2.1...');
    const dlResp = await fetch(videoUrl, { signal: AbortSignal.timeout(60_000) });
    if (!dlResp.ok) {
      throw new Error(`HTTP ${dlResp.status} lors du téléchargement du flux Wan 2.1`);
    }
    rawVideoBuf = Buffer.from(await dlResp.arrayBuffer());
  } catch (err) {
    throw new Error(
      `Échec génération Vidéo IA Wan 2.1 (${sanitizeProviderErrorMessage(err)}). Aucun crédit n’a été prélevé.`
    );
  }

  if (!rawVideoBuf || rawVideoBuf.byteLength < 1024) {
    throw new Error(
      'Le modèle Vidéo IA Wan 2.1 n’a renvoyé aucun flux vidéo valide. Aucun crédit n’a été prélevé.'
    );
  }

  params.onProgress?.(88, 'Normalisation résolution, extension temporelle, mixage audio & voix off...');

  return withMediaWorkerSlot(async () => {
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatsads-wan-'));
    try {
      const rawMp4Path = path.join(workDir, 'wan_raw.mp4');
      const pingPongMp4Path = path.join(workDir, 'wan_pingpong.mp4');
      const overlayPngPath = path.join(workDir, 'overlay.png');
      const audPath = path.join(workDir, 'audio.mp3');
      const voPath = path.join(workDir, 'voiceover.mp3');
      const outPath = path.join(workDir, 'wan_final.mp4');
      const cleanMasterOutPath = path.join(workDir, 'wan_clean_master.mp4');
      const thumbPath = path.join(workDir, 'thumb.jpg');

      fs.writeFileSync(rawMp4Path, rawVideoBuf);

      const scaleCropFilter = `scale=${evenW}:${evenH}:force_original_aspect_ratio=increase,crop=${evenW}:${evenH},setsar=1`;

      // Probe raw Wan 2.1 clip duration (~3-5s); if target is longer (8s–15s), build seamless ping-pong loop
      let rawDurSec = 5;
      try {
        const { stdout: rawDurOut } = await execMediaBin(
          FFPROBE_BIN,
          ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', rawMp4Path],
          { timeout: 8_000 }
        );
        const parsedRaw = Number(rawDurOut.trim());
        if (Number.isFinite(parsedRaw) && parsedRaw > 0.3) rawDurSec = parsedRaw;
      } catch {}

      let videoSourcePath = rawMp4Path;
      let useStreamLoop = false;
      if (rawDurSec > 0.4 && rawDurSec < clampedDuration - 0.35) {
        try {
          await execMediaBin(
            FFMPEG_BIN,
            [
              '-y',
              '-i',
              rawMp4Path,
              '-filter_complex',
              `[0:v]${scaleCropFilter},split=2[vf][vr];[vr]reverse[vrev];[vf][vrev]concat=n=2:v=1:a=0,format=yuv420p[vp]`,
              '-map',
              '[vp]',
              '-an',
              '-c:v',
              'libx264',
              '-preset',
              'veryfast',
              '-crf',
              '22',
              pingPongMp4Path,
            ],
            { timeout: 45_000 }
          );
          if (fs.existsSync(pingPongMp4Path) && fs.statSync(pingPongMp4Path).size > 1024) {
            videoSourcePath = pingPongMp4Path;
            useStreamLoop = true;
          }
        } catch {
          useStreamLoop = true;
        }
      }

      const hasOverlayElements = await renderOverlayPngForDimensions({
        evenW,
        evenH,
        workDir,
        outPngPath: overlayPngPath,
        brandName: params.brandName,
        headline: params.headline,
        subtitle: params.subtitle,
        badgeText: params.badgeText,
        priceTag: params.priceTag,
        ctaLabel: params.ctaLabel,
        destinationUrl: params.destinationUrl,
        accentColor: params.accentColor,
        colorOverrides: params.colorOverrides,
        textStyle: params.textStyle,
        overlayPositions: params.overlayPositions,
        hideTextOverlay: params.hideTextOverlay,
      });

      const shouldEmitCleanMaster = Boolean(hasOverlayElements && params.emitUnburnedCleanMaster);
      const hasExternalAudio = Boolean(params.audioBuffer && params.audioBuffer.byteLength > 256);
      const hasVoiceover = Boolean(params.voiceoverBuffer && params.voiceoverBuffer.byteLength > 256);
      if (hasExternalAudio && params.audioBuffer) fs.writeFileSync(audPath, params.audioBuffer);
      if (hasVoiceover && params.voiceoverBuffer) fs.writeFileSync(voPath, params.voiceoverBuffer);

      const ffmpegArgs: string[] = ['-y'];
      if (useStreamLoop) ffmpegArgs.push('-stream_loop', '-1');
      ffmpegArgs.push('-i', videoSourcePath);
      let nextInputIdx = 1;
      let overlayInputIdx: number | null = null;
      let audioInputIdx: number | null = null;
      let voInputIdx: number | null = null;

      if (hasOverlayElements) {
        ffmpegArgs.push('-loop', '1', '-framerate', '24', '-i', overlayPngPath);
        overlayInputIdx = nextInputIdx++;
      }
      if (hasExternalAudio) {
        ffmpegArgs.push('-stream_loop', '-1', '-i', audPath);
        audioInputIdx = nextInputIdx++;
      }
      if (hasVoiceover) {
        ffmpegArgs.push('-i', voPath);
        voInputIdx = nextInputIdx++;
      }

      const filterParts: string[] = [];
      if (overlayInputIdx !== null) {
        if (shouldEmitCleanMaster) {
          filterParts.push(
            `[0:v]${scaleCropFilter},split=2[vc][vo];[vc]format=yuv420p[vclean];[${overlayInputIdx}:v]format=rgba[fg];[vo][fg]overlay=0:0:shortest=1,format=yuv420p[vout]`
          );
        } else {
          filterParts.push(
            `[0:v]${scaleCropFilter}[vbase];[${overlayInputIdx}:v]format=rgba[fg];[vbase][fg]overlay=0:0:shortest=1,format=yuv420p[vout]`
          );
        }
      } else {
        filterParts.push(`[0:v]${scaleCropFilter},format=yuv420p[vout]`);
      }

      let audioMapArg = '';
      if (audioInputIdx !== null && voInputIdx !== null) {
        filterParts.push(
          `[${audioInputIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=0.62[mus];[${voInputIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=1.18,asplit=2[vo1][vo2];[mus][vo1]sidechaincompress=threshold=0.02:ratio=5:attack=45:release=350[ducked];[vo2]apad=whole_dur=${clampedDuration}[vopad];[ducked][vopad]amix=inputs=2:duration=first:normalize=0[aout]`
        );
        audioMapArg = '[aout]';
      } else if (audioInputIdx !== null) {
        filterParts.push(
          `[${audioInputIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=0.88[aout]`
        );
        audioMapArg = '[aout]';
      } else if (voInputIdx !== null) {
        filterParts.push(
          `[${voInputIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,apad=whole_dur=${clampedDuration}[aout]`
        );
        audioMapArg = '[aout]';
      }

      ffmpegArgs.push('-filter_complex', filterParts.join(';'), '-map', '[vout]');
      if (audioMapArg) {
        ffmpegArgs.push('-map', audioMapArg, '-c:a', 'aac', '-b:a', '96k');
      } else {
        ffmpegArgs.push('-an');
      }
      ffmpegArgs.push(
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        targetRes === '360p' ? '28' : targetRes === '480p' ? '26' : '23',
        '-t',
        String(clampedDuration),
        '-movflags',
        '+faststart',
        outPath
      );

      if (shouldEmitCleanMaster) {
        ffmpegArgs.push(
          '-map',
          '[vclean]',
          '-an',
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '24',
          '-t',
          String(clampedDuration),
          '-movflags',
          '+faststart',
          cleanMasterOutPath
        );
      }

      await execMediaBin(FFMPEG_BIN, ffmpegArgs, { timeout: 65_000 });

      let probedDuration = clampedDuration;
      try {
        const { stdout: durOut } = await execMediaBin(
          FFPROBE_BIN,
          ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', outPath],
          { timeout: 8_000 }
        );
        const parsedDur = Math.round(Number(durOut.trim()));
        if (Number.isFinite(parsedDur) && parsedDur > 0) probedDuration = parsedDur;
      } catch {}

      let thumbnailBase64 = '';
      try {
        await execMediaBin(
          FFMPEG_BIN,
          ['-y', '-ss', '0.8', '-i', outPath, '-vframes', '1', '-vf', 'scale=280:-1', '-q:v', '6', thumbPath],
          { timeout: 10_000 }
        );
        if (fs.existsSync(thumbPath)) {
          thumbnailBase64 = fs.readFileSync(thumbPath).toString('base64');
        }
      } catch {
        if (params.imageBuffer) {
          thumbnailBase64 = await generateThumbnailPreviewJpegBase64(params.imageBuffer);
        }
      }

      return {
        buffer: fs.readFileSync(outPath),
        cleanBaseBuffer: shouldEmitCleanMaster && fs.existsSync(cleanMasterOutPath)
          ? fs.readFileSync(cleanMasterOutPath)
          : undefined,
        hasOverlayBaked: hasOverlayElements,
        thumbnailBase64,
        mimeType: 'video/mp4',
        width: evenW,
        height: evenH,
        durationSec: probedDuration,
        modelUsed,
      };
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  });
}


