import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { Resvg } from '@resvg/resvg-js';
import QRCode from 'qrcode';
import sharp from 'sharp';
import type {
  MotionAtmosphereEffectId,
  MotionInEffectId,
  MotionLoopEffectId,
  MotionOutEffectId,
  MotionTextEffectId,
  StudioLayerPositions,
  StudioProMotionConfig,
  StudioTextStyleConfig,
  VideoEditorTransform,
} from '../../../src/lib/studioMotionCatalog.ts';
import {
  clampStudioLayerPositions,
  clampStudioTextStyle,
  clampVideoEditorTransform,
  DEFAULT_PRO_MOTION_CONFIG,
  TEXT_FONT_OPTIONS,
} from '../../../src/lib/studioMotionCatalog.ts';
import type { StudioColorOverrides } from './studioBackdropRenderer.service.ts';
import type { StudioAspectRatio } from './studioMediaEngine.service.ts';

const rawExecFileAsync = promisify(execFile);
const CONVERT_BIN = process.env.IMAGEMAGICK_CONVERT_PATH?.trim() || 'convert';
const FFMPEG_BIN = process.env.FFMPEG_PATH?.trim() || 'ffmpeg';
const FFPROBE_BIN = process.env.FFPROBE_PATH?.trim() || 'ffprobe';

const CANDIDATE_FONT_FILES = [
  '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Bold.ttf',
  '/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-ExtraBold.ttf',
];
const ACTIVE_FONT_FILES = CANDIDATE_FONT_FILES.filter((p) => fs.existsSync(p));

async function execBin(
  bin: string,
  args: string[],
  options: { timeout?: number; maxBuffer?: number } = {}
): Promise<{ stdout: string; stderr: string }> {
  try {
    return await rawExecFileAsync(bin, args, {
      timeout: options.timeout ?? 60_000,
      maxBuffer: options.maxBuffer ?? 10 * 1024 * 1024,
    });
  } catch (err) {
    const code = err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
    if (code === 'ENOENT') {
      throw new Error(`Outil média système introuvable (${bin}). Vérifiez FFmpeg / FFprobe.`);
    }
    throw err;
  }
}

function getDimensionsForRatio(ratio: StudioAspectRatio): { width: number; height: number } {
  if (ratio === '4:5') return { width: 720, height: 900 };
  if (ratio === '1:1') return { width: 1080, height: 1080 };
  if (ratio === '16:9') return { width: 1280, height: 720 };
  return { width: 720, height: 1280 };
}

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function renderSvgToPngBuffer(svg: string): Buffer {
  const resvg = new Resvg(svg, {
    font: {
      fontFiles: ACTIVE_FONT_FILES,
      loadSystemFonts: ACTIVE_FONT_FILES.length === 0,
      defaultFontFamily: ACTIVE_FONT_FILES.some((f) => f.includes('Liberation')) ? 'Liberation Sans' : 'DejaVu Sans',
    },
  });
  return resvg.render().asPng();
}

function wrapTextLines(raw: string, maxChars: number, maxLines: number): string[] {
  const words = String(raw || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (cur.length + (cur ? 1 : 0) + w.length <= maxChars) {
      cur = cur ? `${cur} ${w}` : w;
    } else {
      if (cur) lines.push(cur);
      cur = w.slice(0, maxChars);
      if (lines.length >= maxLines) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines.slice(0, maxLines);
}

/**
 * Generates procedural RGBA atmospheric effect PNG buffers rendered natively with Sharp / Resvg
 * so zero external API calls are needed for Hollywood-grade water, dust, spotlights, shine, mist, embers, etc.
 */
async function buildAtmosphereLayerPngs(params: {
  atmosphere: MotionAtmosphereEffectId;
  evenW: number;
  evenH: number;
  accentColor: string;
  turbulenceIntensity: number;
}): Promise<{
  backAtmoPng: Buffer | null;
  frontAtmoPng: Buffer | null;
  frontAnimMode: 'wave_osc' | 'sweep_diag' | 'rise_loop' | 'fall_loop' | 'pulse_glow' | 'static_bars';
}> {
  const { atmosphere, evenW: W, evenH: H, accentColor } = params;
  if (!atmosphere || atmosphere === 'none') {
    return { backAtmoPng: null, frontAtmoPng: null, frontAnimMode: 'pulse_glow' };
  }

  const safeAccent = /^#[0-9a-fA-F]{6}$/.test(accentColor) ? accentColor : '#10b981';

  if (atmosphere === 'ocean_waves') {
    // Wider than frame (W + 180) so lateral sin(t) oscillation reveals seamless water crests without clipping edges!
    const wWide = W + 180;
    const hTall = H + 80;
    const waveYBack = Math.round(hTall * 0.56);
    const waveYFront = Math.round(hTall * 0.67);

    const backSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${wWide}" height="${hTall}" viewBox="0 0 ${wWide} ${hTall}">
      <defs>
        <linearGradient id="bwg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.52"/>
          <stop offset="35%" stop-color="#0284c7" stop-opacity="0.72"/>
          <stop offset="100%" stop-color="#082f49" stop-opacity="0.90"/>
        </linearGradient>
      </defs>
      <path d="M0,${waveYBack} C${Math.round(wWide * 0.16)},${waveYBack - 42} ${Math.round(wWide * 0.32)},${waveYBack + 36} ${Math.round(wWide * 0.50)},${waveYBack - 12} C${Math.round(wWide * 0.68)},${waveYBack - 54} ${Math.round(wWide * 0.84)},${waveYBack + 28} ${wWide},${waveYBack - 10} L${wWide},${hTall} L0,${hTall} Z" fill="url(#bwg)"/>
      <circle cx="${Math.round(wWide * 0.22)}" cy="${waveYBack - 45}" r="7" fill="#bae6fd" opacity="0.45"/>
      <circle cx="${Math.round(wWide * 0.68)}" cy="${waveYBack - 68}" r="5" fill="#e0f2fe" opacity="0.55"/>
      <circle cx="${Math.round(wWide * 0.48)}" cy="${waveYBack - 95}" r="9" fill="#7dd3fc" opacity="0.32"/>
    </svg>`;

    const frontSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${wWide}" height="${hTall}" viewBox="0 0 ${wWide} ${hTall}">
      <defs>
        <linearGradient id="fwg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#7dd3fc" stop-opacity="0.78"/>
          <stop offset="14%" stop-color="#0ea5e9" stop-opacity="0.62"/>
          <stop offset="55%" stop-color="#0369a1" stop-opacity="0.74"/>
          <stop offset="100%" stop-color="#042f2e" stop-opacity="0.88"/>
        </linearGradient>
      </defs>
      <path d="M0,${waveYFront + 10} C${Math.round(wWide * 0.18)},${waveYFront - 46} ${Math.round(wWide * 0.34)},${waveYFront + 44} ${Math.round(wWide * 0.52)},${waveYFront - 8} C${Math.round(wWide * 0.72)},${waveYFront - 52} ${Math.round(wWide * 0.86)},${waveYFront + 32} ${wWide},${waveYFront} L${wWide},${hTall} L0,${hTall} Z" fill="url(#fwg)"/>
      <path d="M0,${waveYFront + 10} C${Math.round(wWide * 0.18)},${waveYFront - 46} ${Math.round(wWide * 0.34)},${waveYFront + 44} ${Math.round(wWide * 0.52)},${waveYFront - 8} C${Math.round(wWide * 0.72)},${waveYFront - 52} ${Math.round(wWide * 0.86)},${waveYFront + 32} ${wWide},${waveYFront}" fill="none" stroke="#e0f2fe" stroke-width="5" stroke-opacity="0.88"/>
      <path d="M0,${waveYFront + 56} C${Math.round(wWide * 0.25)},${waveYFront + 24} ${Math.round(wWide * 0.58)},${waveYFront + 88} ${wWide},${waveYFront + 40}" fill="none" stroke="#bae6fd" stroke-width="2.5" stroke-opacity="0.45"/>
      <circle cx="${Math.round(wWide * 0.31)}" cy="${waveYFront + 68}" r="6" fill="#ffffff" opacity="0.6"/>
      <circle cx="${Math.round(wWide * 0.62)}" cy="${waveYFront + 44}" r="9" fill="#e0f2fe" opacity="0.45"/>
      <circle cx="${Math.round(wWide * 0.79)}" cy="${waveYFront + 82}" r="5" fill="#ffffff" opacity="0.55"/>
    </svg>`;

    return {
      backAtmoPng: renderSvgToPngBuffer(backSvg),
      frontAtmoPng: renderSvgToPngBuffer(frontSvg),
      frontAnimMode: 'wave_osc',
    };
  }

  if (atmosphere === 'aqua_splash') {
    const bubbles: string[] = [];
    for (let i = 0; i < 24; i++) {
      const cx = Math.round(((i * 173 + 67) % 100) * 0.01 * W);
      const cy = Math.round(((i * 211 + 43) % 90 + 5) * 0.01 * H);
      const r = 4 + (i % 6) * 4;
      const op = (0.28 + (i % 4) * 0.14).toFixed(2);
      bubbles.push(
        `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#bae6fd" fill-opacity="${op}" stroke="#ffffff" stroke-width="1.5" stroke-opacity="0.7"/>`
      );
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
      <ellipse cx="${Math.round(W * 0.5)}" cy="${Math.round(H * 0.72)}" rx="${Math.round(W * 0.42)}" ry="26" fill="none" stroke="#7dd3fc" stroke-width="3" stroke-opacity="0.55"/>
      <ellipse cx="${Math.round(W * 0.5)}" cy="${Math.round(H * 0.72)}" rx="${Math.round(W * 0.28)}" ry="16" fill="none" stroke="#e0f2fe" stroke-width="2" stroke-opacity="0.7"/>
      ${bubbles.join('')}
    </svg>`;
    return { backAtmoPng: null, frontAtmoPng: renderSvgToPngBuffer(svg), frontAnimMode: 'rise_loop' };
  }

  if (atmosphere === 'luxury_dust') {
    const dust: string[] = [];
    for (let i = 0; i < 28; i++) {
      const cx = Math.round(((i * 197 + 31) % 96 + 2) * 0.01 * W);
      const cy = Math.round(((i * 149 + 53) % 92 + 4) * 0.01 * H);
      const r = 3 + (i % 5) * 3.5;
      const op = (0.22 + (i % 5) * 0.12).toFixed(2);
      dust.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="#fde68a" opacity="${op}"/>`);
      if (i % 4 === 0) {
        dust.push(
          `<path d="M${cx},${cy - r * 2.2} L${cx + 2},${cy - 2} L${cx + r * 2.2},${cy} L${cx + 2},${cy + 2} L${cx},${cy + r * 2.2} L${cx - 2},${cy + 2} L${cx - r * 2.2},${cy} L${cx - 2},${cy - 2} Z" fill="#fef3c7" opacity="0.72"/>`
        );
      }
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${dust.join('')}</svg>`;
    return { backAtmoPng: null, frontAtmoPng: renderSvgToPngBuffer(svg), frontAnimMode: 'rise_loop' };
  }

  if (atmosphere === 'studio_beams') {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
      <defs>
        <linearGradient id="beamL" x1="0" y1="0" x2="0.8" y2="1">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.34"/>
          <stop offset="100%" stop-color="${safeAccent}" stop-opacity="0.0"/>
        </linearGradient>
        <linearGradient id="beamR" x1="1" y1="0" x2="0.2" y2="1">
          <stop offset="0%" stop-color="#fef08a" stop-opacity="0.26"/>
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0.0"/>
        </linearGradient>
      </defs>
      <polygon points="0,0 ${Math.round(W * 0.24)},0 ${Math.round(W * 0.72)},${H} ${Math.round(W * 0.18)},${H}" fill="url(#beamL)"/>
      <polygon points="${W},0 ${Math.round(W * 0.76)},0 ${Math.round(W * 0.28)},${H} ${Math.round(W * 0.82)},${H}" fill="url(#beamR)"/>
    </svg>`;
    return { backAtmoPng: renderSvgToPngBuffer(svg), frontAtmoPng: null, frontAnimMode: 'pulse_glow' };
  }

  if (atmosphere === 'specular_sweep') {
    const stripW = Math.round(W * 0.45);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${stripW}" height="${H}" viewBox="0 0 ${stripW} ${H}">
      <defs>
        <linearGradient id="swp" x1="0" y1="0" x2="1" y2="0.25">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0"/>
          <stop offset="46%" stop-color="#ffffff" stop-opacity="0.28"/>
          <stop offset="54%" stop-color="#ffffff" stop-opacity="0.36"/>
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <polygon points="${Math.round(stripW * 0.35)},0 ${stripW},0 ${Math.round(stripW * 0.65)},${H} 0,${H}" fill="url(#swp)"/>
    </svg>`;
    return { backAtmoPng: null, frontAtmoPng: renderSvgToPngBuffer(svg), frontAnimMode: 'sweep_diag' };
  }

  if (atmosphere === 'mist_smoke') {
    const wWide = W + 220;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${wWide}" height="${H}" viewBox="0 0 ${wWide} ${H}">
      <defs>
        <radialGradient id="mist1" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#f8fafc" stop-opacity="0.46"/>
          <stop offset="100%" stop-color="#f8fafc" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <ellipse cx="${Math.round(wWide * 0.28)}" cy="${Math.round(H * 0.76)}" rx="${Math.round(wWide * 0.32)}" ry="${Math.round(H * 0.16)}" fill="url(#mist1)"/>
      <ellipse cx="${Math.round(wWide * 0.70)}" cy="${Math.round(H * 0.80)}" rx="${Math.round(wWide * 0.35)}" ry="${Math.round(H * 0.18)}" fill="url(#mist1)"/>
    </svg>`;
    return { backAtmoPng: null, frontAtmoPng: renderSvgToPngBuffer(svg), frontAnimMode: 'wave_osc' };
  }

  if (atmosphere === 'neon_streaks') {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
      <line x1="0" y1="${Math.round(H * 0.24)}" x2="${Math.round(W * 0.38)}" y2="${Math.round(H * 0.24)}" stroke="#06b6d4" stroke-width="3" stroke-opacity="0.72"/>
      <line x1="${Math.round(W * 0.62)}" y1="${Math.round(H * 0.34)}" x2="${W}" y2="${Math.round(H * 0.34)}" stroke="#ec4899" stroke-width="3" stroke-opacity="0.72"/>
      <line x1="0" y1="${Math.round(H * 0.78)}" x2="${Math.round(W * 0.32)}" y2="${Math.round(H * 0.78)}" stroke="#22d3ee" stroke-width="2.5" stroke-opacity="0.65"/>
      <rect x="18" y="18" width="28" height="4" fill="#22d3ee" opacity="0.8"/>
      <rect x="18" y="18" width="4" height="28" fill="#22d3ee" opacity="0.8"/>
      <rect x="${W - 46}" y="${H - 22}" width="28" height="4" fill="#ec4899" opacity="0.8"/>
      <rect x="${W - 22}" y="${H - 46}" width="4" height="28" fill="#ec4899" opacity="0.8"/>
    </svg>`;
    return { backAtmoPng: null, frontAtmoPng: renderSvgToPngBuffer(svg), frontAnimMode: 'pulse_glow' };
  }

  if (atmosphere === 'promo_sparks') {
    const sparks: string[] = [];
    const palette = ['#f59e0b', '#fbbf24', '#ef4444', '#10b981', '#ffffff'];
    for (let i = 0; i < 30; i++) {
      const cx = Math.round(((i * 167 + 29) % 94 + 3) * 0.01 * W);
      const cy = Math.round(((i * 191 + 41) % 90 + 5) * 0.01 * H);
      const col = palette[i % palette.length];
      const sz = 6 + (i % 5) * 3;
      sparks.push(
        `<polygon points="${cx},${cy - sz} ${cx + sz * 0.7},${cy} ${cx},${cy + sz} ${cx - sz * 0.7},${cy}" fill="${col}" opacity="0.78"/>`
      );
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${sparks.join('')}</svg>`;
    return { backAtmoPng: null, frontAtmoPng: renderSvgToPngBuffer(svg), frontAnimMode: 'fall_loop' };
  }

  if (atmosphere === 'sun_lens_flare') {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
      <defs>
        <radialGradient id="sunG" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#fef3c7" stop-opacity="0.78"/>
          <stop offset="35%" stop-color="#f59e0b" stop-opacity="0.34"/>
          <stop offset="100%" stop-color="#ea580c" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <circle cx="${Math.round(W * 0.84)}" cy="${Math.round(H * 0.16)}" r="${Math.round(W * 0.42)}" fill="url(#sunG)"/>
      <circle cx="${Math.round(W * 0.54)}" cy="${Math.round(H * 0.44)}" r="26" fill="#fde68a" opacity="0.22"/>
      <circle cx="${Math.round(W * 0.36)}" cy="${Math.round(H * 0.62)}" r="16" fill="#fb923c" opacity="0.26"/>
    </svg>`;
    return { backAtmoPng: null, frontAtmoPng: renderSvgToPngBuffer(svg), frontAnimMode: 'pulse_glow' };
  }

  if (atmosphere === 'snow_chill') {
    const flakes: string[] = [];
    for (let i = 0; i < 32; i++) {
      const cx = Math.round(((i * 157 + 19) % 96 + 2) * 0.01 * W);
      const cy = Math.round(((i * 223 + 37) % 94 + 3) * 0.01 * H);
      const r = 3 + (i % 4) * 2.5;
      flakes.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="#e0f2fe" opacity="${(0.45 + (i % 4) * 0.12).toFixed(2)}"/>`);
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${flakes.join('')}</svg>`;
    return { backAtmoPng: null, frontAtmoPng: renderSvgToPngBuffer(svg), frontAnimMode: 'fall_loop' };
  }

  if (atmosphere === 'fire_embers') {
    const embers: string[] = [];
    for (let i = 0; i < 28; i++) {
      const cx = Math.round(((i * 181 + 23) % 94 + 3) * 0.01 * W);
      const cy = Math.round(((i * 139 + 61) % 75 + 22) * 0.01 * H);
      const r = 3 + (i % 5) * 2.5;
      const col = i % 2 === 0 ? '#fb923c' : '#fde047';
      embers.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${col}" opacity="0.72"/>`);
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${embers.join('')}</svg>`;
    return { backAtmoPng: null, frontAtmoPng: renderSvgToPngBuffer(svg), frontAnimMode: 'rise_loop' };
  }

  if (atmosphere === 'film_grain_anamorphic') {
    const barH = Math.max(36, Math.round(H * 0.07));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
      <rect x="0" y="0" width="${W}" height="${barH}" fill="#000000"/>
      <rect x="0" y="${H - barH}" width="${W}" height="${barH}" fill="#000000"/>
      <rect x="0" y="${Math.round(H * 0.42)}" width="${W}" height="3" fill="#38bdf8" opacity="0.28"/>
      <rect x="0" y="${Math.round(H * 0.42) + 4}" width="${W}" height="1" fill="#ffffff" opacity="0.22"/>
    </svg>`;
    return { backAtmoPng: null, frontAtmoPng: renderSvgToPngBuffer(svg), frontAnimMode: 'static_bars' };
  }

  // turbulence_heat
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W + 140}" height="${H}" viewBox="0 0 ${W + 140} ${H}">
    <defs>
      <linearGradient id="turbG" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${safeAccent}" stop-opacity="0.24"/>
        <stop offset="50%" stop-color="#38bdf8" stop-opacity="0.16"/>
        <stop offset="100%" stop-color="#f59e0b" stop-opacity="0.20"/>
      </linearGradient>
    </defs>
    <path d="M0,${Math.round(H * 0.35)} Q${Math.round(W * 0.4)},${Math.round(H * 0.28)} ${W + 140},${Math.round(H * 0.38)} L${W + 140},${Math.round(H * 0.72)} Q${Math.round(W * 0.5)},${Math.round(H * 0.62)} 0,${Math.round(H * 0.74)} Z" fill="url(#turbG)"/>
  </svg>`;
  return { backAtmoPng: renderSvgToPngBuffer(svg), frontAtmoPng: null, frontAnimMode: 'wave_osc' };
}

/**
 * Renders 4 cleanly separated transparent RGBA text/UI overlay layers (Header/Badge, Price Tag, Headline/Subtitle, CTA+QR)
 * with custom fonts, contours (stroke), shadows, backdrop box, independent drag offsets, and scaling.
 */
export async function renderSplitTextOverlayPngs(params: {
  evenW: number;
  evenH: number;
  workDir: string;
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
}): Promise<{ headerPng: string | null; titlePng: string | null; pricePng: string | null; ctaPng: string | null }> {
  if (params.hideTextOverlay) {
    return { headerPng: null, titlePng: null, pricePng: null, ctaPng: null };
  }
  const { evenW: W, evenH: H } = params;
  const scale = Math.min(W, H) / 720;
  const padX = Math.round(32 * scale);
  const topY = Math.round(36 * scale);
  const isWide = W > H;

  const tStyle = clampStudioTextStyle(params.textStyle);
  const pos = clampStudioLayerPositions(params.overlayPositions);

  const rawHeadline = String(params.headline || '').trim();
  const displayHeadline = tStyle.uppercaseHeadline ? rawHeadline.toUpperCase() : rawHeadline;

  const cleanBrand = String(params.brandName || '').trim().slice(0, 26);
  const cleanBadge = String(params.badgeText || '').trim().slice(0, 28);
  const cleanPrice = String(params.priceTag || '').trim().slice(0, 22);
  const maxHeadChars = Math.max(14, Math.round((isWide ? 34 : 23) / Math.max(0.8, tStyle.titleSizeScale * 0.92)));
  const cleanHead = wrapTextLines(displayHeadline, maxHeadChars, 2);
  const cleanSub = wrapTextLines(String(params.subtitle || '').trim(), isWide ? 44 : 30, 2);
  const cleanCta = String(params.ctaLabel || '').trim().slice(0, 32);

  const rawAccent = params.colorOverrides?.accentColor || params.accentColor || '#10b981';
  const accent = /^#[0-9a-fA-F]{6}$/.test(rawAccent) ? rawAccent : '#10b981';
  const cardBg = /^#[0-9a-fA-F]{6}$/.test(params.colorOverrides?.cardColor || '')
    ? String(params.colorOverrides?.cardColor)
    : '#0f172a';
  const textCol =
    tStyle.headlineColor ||
    (/^#[0-9a-fA-F]{6}$/.test(params.colorOverrides?.textColor || '')
      ? String(params.colorOverrides?.textColor)
      : '#f8fafc');
  const subCol = tStyle.subtitleColor || '#e2e8f0';
  const badgeFill = tStyle.badgeBgColor || accent;
  const badgeTextCol = tStyle.badgeTextColor || '#ffffff';
  const priceFill = tStyle.priceBgColor || cardBg;
  const priceTextCol = tStyle.priceTextColor || textCol;
  const ctaBg =
    tStyle.ctaBgColor ||
    (/^#[0-9a-fA-F]{6}$/.test(params.colorOverrides?.ctaBgColor || '')
      ? String(params.colorOverrides?.ctaBgColor)
      : accent);
  const ctaTextCol =
    tStyle.ctaTextColor ||
    (/^#[0-9a-fA-F]{6}$/.test(params.colorOverrides?.ctaTextColor || '')
      ? String(params.colorOverrides?.ctaTextColor)
      : '#ffffff');

  const fontMeta = TEXT_FONT_OPTIONS.find((f) => f.id === tStyle.fontFamily) || TEXT_FONT_OPTIONS[0];
  const primaryFontFamily = `${fontMeta.svgFont}, Liberation Sans, DejaVu Sans, sans-serif`;
  const strokeAttr =
    tStyle.strokeWidth > 0
      ? `stroke="${tStyle.strokeColor}" stroke-width="${(tStyle.strokeWidth * 1.45 * scale).toFixed(1)}" paint-order="stroke fill" stroke-linejoin="round"`
      : '';
  const shadowDefs = tStyle.shadowEnabled
    ? `<defs><filter id="waTxtSh" x="-15%" y="-15%" width="130%" height="130%"><feDropShadow dx="0" dy="${Math.round(3 * scale)}" stdDeviation="${Math.round(4 * scale)}" flood-color="${tStyle.shadowColor}" flood-opacity="0.72"/></filter></defs>`
    : '';
  const shadowAttr = tStyle.shadowEnabled ? `filter="url(#waTxtSh)"` : '';

  const wrapTransform = (content: string, dxPct: number, dyPct: number, scl: number, anchorX: number, anchorY: number) => {
    const dx = Math.round((dxPct / 100) * W);
    const dy = Math.round((dyPct / 100) * H);
    return `<g transform="translate(${dx} ${dy}) translate(${anchorX} ${anchorY}) scale(${scl.toFixed(2)}) translate(${-anchorX} ${-anchorY})">${content}</g>`;
  };

  let headerPng: string | null = null;
  if (cleanBrand || cleanBadge) {
    let curY = topY;
    const items: string[] = [];
    if (cleanBrand) {
      const bw = Math.max(Math.round(130 * scale), Math.round(cleanBrand.length * 11 * scale + 34 * scale));
      const bh = Math.round(36 * scale);
      items.push(
        `<rect x="${padX}" y="${curY}" width="${bw}" height="${bh}" rx="${Math.round(18 * scale)}" fill="#090e18" fill-opacity="0.88" stroke="${accent}" stroke-width="1.5"/>` +
          `<text x="${padX + Math.round(bw / 2)}" y="${curY + Math.round(23 * scale)}" text-anchor="middle" font-family="${primaryFontFamily}" font-weight="bold" font-size="${Math.round(14 * scale)}" fill="${tStyle.brandColor || '#f8fafc'}">${escapeXml(cleanBrand.toUpperCase())}</text>`
      );
      curY += bh + Math.round(10 * scale);
    }
    if (cleanBadge) {
      const bgW = Math.max(Math.round(140 * scale), Math.round(cleanBadge.length * 10.5 * scale + 30 * scale));
      const bgH = Math.round(32 * scale);
      items.push(
        `<rect x="${padX}" y="${curY}" width="${bgW}" height="${bgH}" rx="${Math.round(9 * scale)}" fill="${badgeFill}"/>` +
          `<text x="${padX + Math.round(bgW / 2)}" y="${curY + Math.round(21 * scale)}" text-anchor="middle" font-family="${primaryFontFamily}" font-weight="bold" font-size="${Math.round(13 * scale)}" fill="${badgeTextCol}">${escapeXml(cleanBadge)}</text>`
      );
    }
    const headerPath = path.join(params.workDir, 'layer_header.png');
    const wrappedHeader = wrapTransform(items.join(''), pos.headerOffsetX, pos.headerOffsetY, pos.headerScale, padX + 90, topY + 35);
    fs.writeFileSync(
      headerPath,
      renderSvgToPngBuffer(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${wrappedHeader}</svg>`)
    );
    headerPng = headerPath;
  }

  let pricePng: string | null = null;
  if (cleanPrice) {
    const pw = Math.min(Math.round(W * 0.42), Math.max(Math.round(134 * scale), Math.round(cleanPrice.length * 12.5 * scale + 32 * scale)));
    const ph = Math.round(42 * scale);
    const px = Math.max(padX, W - padX - pw);
    const wrappedPrice = wrapTransform(
      `<rect x="${px}" y="${topY}" width="${pw}" height="${ph}" rx="${Math.round(12 * scale)}" fill="${priceFill}" fill-opacity="0.92" stroke="${accent}" stroke-width="2.5"/>
       <text x="${px + Math.round(pw / 2)}" y="${topY + Math.round(27 * scale)}" text-anchor="middle" font-family="JetBrains Mono, ${primaryFontFamily}" font-weight="bold" font-size="${Math.round(16 * scale)}" fill="${priceTextCol}">${escapeXml(cleanPrice)}</text>`,
      pos.priceOffsetX,
      pos.priceOffsetY,
      pos.priceScale,
      px + Math.round(pw / 2),
      topY + Math.round(ph / 2)
    );
    const priceSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${wrappedPrice}</svg>`;
    const pricePath = path.join(params.workDir, 'layer_price.png');
    fs.writeFileSync(pricePath, renderSvgToPngBuffer(priceSvg));
    pricePng = pricePath;
  }

  const bottomMargin = Math.round(40 * scale);
  const ctaH = Math.round(46 * scale);
  const ctaBottomY = H - bottomMargin;
  const ctaTopY = ctaBottomY - ctaH;
  const cleanUrl = String(params.destinationUrl || '').trim();
  const hasQr = /^https?:\/\//i.test(cleanUrl);
  const qrSize = hasQr ? Math.max(76, Math.min(112, Math.round(92 * scale))) : 0;
  const qrX = W - padX - qrSize;
  const qrY = ctaBottomY - qrSize;
  const rightLimit = hasQr ? qrX - Math.round(16 * scale) : W - padX;

  let titlePng: string | null = null;
  if (cleanHead.length > 0 || cleanSub.length > 0) {
    const headPt = Math.round(26 * scale * tStyle.titleSizeScale);
    const subPt = Math.round(15 * scale * Math.max(0.85, Math.min(1.3, tStyle.titleSizeScale)));
    const headLineH = Math.round(headPt * 1.22);
    const subLineH = Math.round(subPt * 1.28);
    const cardPadY = Math.round(14 * scale);
    const cardH =
      cardPadY * 2 +
      cleanHead.length * headLineH +
      (cleanSub.length > 0 ? Math.round(6 * scale) + cleanSub.length * subLineH : 0);
    const anchorBottom = cleanCta ? ctaTopY - Math.round(14 * scale) : ctaBottomY;
    const cardTop = Math.max(Math.round(H * 0.44), anchorBottom - cardH);
    const cardW = Math.max(180, rightLimit - padX);

    const anchorMode =
      tStyle.textAlign === 'left' ? 'start' : tStyle.textAlign === 'right' ? 'end' : 'middle';
    const textAnchorX =
      tStyle.textAlign === 'left'
        ? padX + Math.round(16 * scale)
        : tStyle.textAlign === 'right'
        ? padX + cardW - Math.round(16 * scale)
        : padX + Math.round(cardW / 2);

    const titleParts: string[] = [];
    if (tStyle.titleBgOpacity > 0) {
      titleParts.push(
        `<rect x="${padX}" y="${cardTop}" width="${cardW}" height="${cardH}" rx="${Math.round(13 * scale)}" fill="${tStyle.titleBgColor}" fill-opacity="${(tStyle.titleBgOpacity / 100).toFixed(2)}" stroke="rgba(255,255,255,0.16)" stroke-width="1.2"/>`
      );
    }
    let cy = cardTop + cardPadY + Math.round(headPt * 0.85);
    for (const hLine of cleanHead) {
      titleParts.push(
        `<text x="${textAnchorX}" y="${cy}" text-anchor="${anchorMode}" font-family="${primaryFontFamily}" font-weight="bold" font-size="${headPt}" fill="${textCol}" ${strokeAttr} ${shadowAttr}>${escapeXml(hLine)}</text>`
      );
      cy += headLineH;
    }
    if (cleanSub.length > 0) {
      cy += Math.round(2 * scale);
      for (const sLine of cleanSub) {
        titleParts.push(
          `<text x="${textAnchorX}" y="${cy}" text-anchor="${anchorMode}" font-family="${primaryFontFamily}" font-weight="600" font-size="${subPt}" fill="${subCol}" ${strokeAttr} ${shadowAttr}>${escapeXml(sLine)}</text>`
        );
        cy += subLineH;
      }
    }

    const wrappedTitle = wrapTransform(
      titleParts.join(''),
      pos.titleOffsetX,
      pos.titleOffsetY,
      pos.titleScale,
      padX + Math.round(cardW / 2),
      cardTop + Math.round(cardH / 2)
    );
    const titlePath = path.join(params.workDir, 'layer_title.png');
    fs.writeFileSync(
      titlePath,
      renderSvgToPngBuffer(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${shadowDefs}${wrappedTitle}</svg>`)
    );
    titlePng = titlePath;
  }

  let ctaPng: string | null = null;
  if (cleanCta || hasQr) {
    const parts: string[] = [];
    const availW = Math.max(140, rightLimit - padX);
    const cw = Math.min(Math.round(420 * scale), availW);
    const cx0 = hasQr ? padX : Math.round((W - cw) / 2);
    if (cleanCta) {
      parts.push(
        `<rect x="${cx0}" y="${ctaTopY}" width="${cw}" height="${ctaH}" rx="${Math.round(13 * scale)}" fill="${ctaBg}" stroke="${accent}" stroke-width="2"/>` +
          `<text x="${cx0 + Math.round(cw / 2)}" y="${ctaTopY + Math.round(29 * scale)}" text-anchor="middle" font-family="${primaryFontFamily}" font-weight="bold" font-size="${Math.round(15 * scale)}" fill="${ctaTextCol}">${escapeXml(cleanCta)}</text>`
      );
    }

    const ctaAnchorX = Math.round(W / 2);
    const ctaAnchorY = ctaTopY + Math.round(ctaH / 2);
    const wrappedCta = wrapTransform(parts.join(''), pos.ctaOffsetX, pos.ctaOffsetY, pos.ctaScale, ctaAnchorX, ctaAnchorY);
    let rawPng = renderSvgToPngBuffer(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${wrappedCta}</svg>`
    );

    if (hasQr) {
      const qrBuf = await QRCode.toBuffer(cleanUrl, {
        width: qrSize,
        margin: 1,
        color: { dark: '#0f172a', light: '#ffffff' },
      });
      const qrFramed = await sharp({
        create: { width: qrSize + 8, height: qrSize + 8, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } },
      })
        .composite([{ input: qrBuf, top: 4, left: 4 }])
        .png()
        .toBuffer();
      const qx = Math.max(0, Math.min(W - (qrSize + 8), Math.round(qrX - 4 + (pos.ctaOffsetX / 100) * W)));
      const qy = Math.max(0, Math.min(H - (qrSize + 8), Math.round(qrY - 4 + (pos.ctaOffsetY / 100) * H)));
      rawPng = await sharp(rawPng)
        .composite([{ input: qrFramed, top: qy, left: qx }])
        .png()
        .toBuffer();
    }

    const ctaPath = path.join(params.workDir, 'layer_cta.png');
    fs.writeFileSync(ctaPath, rawPng);
    ctaPng = ctaPath;
  }

  return { headerPng, titlePng, pricePng, ctaPng };
}

function buildTextOverlayPlacementExpr(
  textEffect: MotionTextEffectId,
  role: 'header' | 'title' | 'price' | 'cta',
  duration: number
): { xExpr: string; yExpr: string; filterPre: string } {
  const delay =
    textEffect === 'synchronized_fade'
      ? 0.25
      : textEffect === 'flash_promo'
      ? role === 'header'
        ? 0.15
        : role === 'title'
        ? 0.30
        : role === 'price'
        ? 0.45
        : 0.65
      : role === 'header'
      ? 0.30
      : role === 'title'
      ? 0.55
      : role === 'price'
      ? 0.90
      : 1.35;

  let filterPre = `format=rgba,fade=t=in:st=${delay.toFixed(2)}:d=0.45:alpha=1`;
  let xExpr = '0';
  let yExpr = '0';

  if (textEffect === 'slide_mask') {
    xExpr =
      role === 'price'
        ? `if(lt(t,${delay}),W,if(lt(t,${(delay + 0.55).toFixed(2)}),(W*0.35)*pow(1-(t-${delay})/0.55,3),0))`
        : `if(lt(t,${delay}),-W,if(lt(t,${(delay + 0.55).toFixed(2)}),-(W*0.35)*pow(1-(t-${delay})/0.55,3),0))`;
  } else if (textEffect === 'bottom_rise') {
    yExpr = `if(lt(t,${delay}),H,if(lt(t,${(delay + 0.65).toFixed(2)}),H*0.18*pow(1-(t-${delay})/0.65,3),0))`;
  } else if (textEffect === 'price_punch' && role === 'price') {
    filterPre = `format=rgba,fade=t=in:st=${delay.toFixed(2)}:d=0.22:alpha=1`;
    yExpr = `if(lt(t,${(delay + 0.6).toFixed(2)}),-18*abs(sin((t-${delay})*10))*exp(-(t-${delay})*5),0)`;
  } else if (textEffect === 'pop_elastic' || (textEffect === 'cta_beacon' && role === 'cta')) {
    const startOsc = (delay + 0.6).toFixed(2);
    yExpr = `if(gt(t,${startOsc}),-5*abs(sin((t-${startOsc})*4.5)),0)`;
  } else if (textEffect === 'luxury_fade') {
    filterPre = `format=rgba,fade=t=in:st=${delay.toFixed(2)}:d=0.85:alpha=1`;
  } else if (textEffect === 'flash_promo') {
    filterPre = `format=rgba,fade=t=in:st=${delay.toFixed(2)}:d=0.20:alpha=1`;
    if (role === 'header' || role === 'price' || role === 'title') {
      yExpr = `4*sin(t*7)`;
    }
  } else {
    // stagger_pro gentle settle
    yExpr = `if(lt(t,${(delay + 0.5).toFixed(2)}),22*pow(1-max(0,(t-${delay})/0.5),2),0)`;
  }

  void duration;
  return { xExpr, yExpr, filterPre };
}

function buildProductFilterAndOverlayExpr(params: {
  motionIn: MotionInEffectId;
  motionLoop: MotionLoopEffectId;
  motionOut: MotionOutEffectId;
  duration: number;
  speedMul: number;
}): {
  prodFilter: string;
  xExpr: string;
  yExpr: string;
} {
  const inDur = Math.max(0.55, Math.min(2.2, 1.15 / params.speedMul));
  const outDur = 0.85;
  const outStart = Math.max(inDur + 1.5, params.duration - outDur);

  // IN offsets (dxIn, dyIn)
  let dxIn = '0';
  let dyIn = '0';
  let fadeInAlpha = '';

  switch (params.motionIn) {
    case 'emerge_water':
      dyIn = `if(lt(t,${inDur.toFixed(2)}),H*0.58*pow(1-t/${inDur.toFixed(2)},3),0)`;
      fadeInAlpha = `,fade=t=in:st=0:d=0.35:alpha=1`;
      break;
    case 'drop_bounce':
      dyIn = `if(lt(t,${inDur.toFixed(2)}),-H*0.55*abs(cos(t*4.8))*exp(-t*2.4),0)`;
      break;
    case 'zoom_punch':
      dyIn = `if(lt(t,${(inDur * 0.7).toFixed(2)}),-H*0.10*pow(1-t/${(inDur * 0.7).toFixed(2)},2),0)`;
      fadeInAlpha = `,fade=t=in:st=0:d=0.18:alpha=1`;
      break;
    case 'zoom_rise':
      dyIn = `if(lt(t,${inDur.toFixed(2)}),H*0.24*pow(1-t/${inDur.toFixed(2)},2),0)`;
      fadeInAlpha = `,fade=t=in:st=0:d=0.65:alpha=1`;
      break;
    case 'slide_left':
      dxIn = `if(lt(t,${inDur.toFixed(2)}),W*0.75*pow(1-t/${inDur.toFixed(2)},3),0)`;
      break;
    case 'slide_right':
      dxIn = `if(lt(t,${inDur.toFixed(2)}),-W*0.75*pow(1-t/${inDur.toFixed(2)},3),0)`;
      break;
    case 'slide_up_smooth':
      dyIn = `if(lt(t,${inDur.toFixed(2)}),H*0.42*pow(1-t/${inDur.toFixed(2)},3),0)`;
      fadeInAlpha = `,fade=t=in:st=0:d=0.35:alpha=1`;
      break;
    case 'slide_down_curtain':
      dyIn = `if(lt(t,${inDur.toFixed(2)}),-H*0.48*pow(1-t/${inDur.toFixed(2)},3),0)`;
      break;
    case 'swoosh_diag':
      dxIn = `if(lt(t,${inDur.toFixed(2)}),-W*0.55*pow(1-t/${inDur.toFixed(2)},3),0)`;
      dyIn = `if(lt(t,${inDur.toFixed(2)}),H*0.35*pow(1-t/${inDur.toFixed(2)},3),0)`;
      break;
    case 'whip_spin':
      dxIn = `if(lt(t,${inDur.toFixed(2)}),W*0.30*pow(1-t/${inDur.toFixed(2)},3),0)`;
      fadeInAlpha = `,fade=t=in:st=0:d=0.25:alpha=1`;
      break;
    case 'unfold_scale':
      dyIn = `if(lt(t,${inDur.toFixed(2)}),H*0.18*pow(1-t/${inDur.toFixed(2)},2),0)`;
      fadeInAlpha = `,fade=t=in:st=0:d=0.55:alpha=1`;
      break;
    case 'elastic_snap':
      dyIn = `if(lt(t,${inDur.toFixed(2)}),H*0.28*sin(t*14)*exp(-t*3.8),0)`;
      break;
    case 'fade_glow':
      fadeInAlpha = `,fade=t=in:st=0:d=0.95:alpha=1`;
      break;
    default:
      break;
  }

  // LOOP continuous offsets (active gently across playback)
  let dxLoop = '0';
  let dyLoop = '0';
  switch (params.motionLoop) {
    case 'float_gentle':
      dyLoop = `9*sin(t*2.1)`;
      break;
    case 'float_energetic':
      dyLoop = `-16*abs(sin(t*3.8))`;
      break;
    case 'breathe_zoom':
      dyLoop = `5*sin(t*1.6)`;
      break;
    case 'pendulum_tilt':
      dxLoop = `8*sin(t*1.8)`;
      dyLoop = `4*cos(t*1.8)`;
      break;
    case 'orbit_figure8':
      dxLoop = `16*sin(t*1.9)`;
      dyLoop = `10*sin(t*3.8)`;
      break;
    case 'heartbeat_pulse':
      dyLoop = `-12*pow(abs(sin(t*3.2)),6)`;
      break;
    case 'shine_jitter':
      dxLoop = `4*sin(t*9)`;
      dyLoop = `4*cos(t*9)`;
      break;
    case 'tilt_turn_3d':
      dxLoop = `12*sin(t*1.5)`;
      break;
    case 'slow_ascend':
      dyLoop = `-3.5*t`;
      break;
    default:
      break;
  }

  // OUT offsets
  let dxOut = '0';
  let dyOut = '0';
  let fadeOutAlpha = '';
  switch (params.motionOut) {
    case 'exit_up':
      dyOut = `if(gt(t,${outStart.toFixed(2)}),-H*0.75*pow((t-${outStart.toFixed(2)})/${outDur.toFixed(2)},2),0)`;
      break;
    case 'exit_left':
      dxOut = `if(gt(t,${outStart.toFixed(2)}),-W*0.85*pow((t-${outStart.toFixed(2)})/${outDur.toFixed(2)},2),0)`;
      break;
    case 'shrink_drop':
      dyOut = `if(gt(t,${outStart.toFixed(2)}),H*0.35*pow((t-${outStart.toFixed(2)})/${outDur.toFixed(2)},2),0)`;
      fadeOutAlpha = `,fade=t=out:st=${outStart.toFixed(2)}:d=0.65:alpha=1`;
      break;
    case 'fade_black':
    case 'fade_white_flash':
    case 'iris_close':
    case 'zoom_out_warp':
      fadeOutAlpha = `,fade=t=out:st=${outStart.toFixed(2)}:d=0.65:alpha=1`;
      break;
    default:
      break;
  }

  // Rotation filter when needed (preserving alpha transparency with fillcolor=none)
  let rotateFilter = '';
  if (params.motionIn === 'whip_spin') {
    rotateFilter = `,rotate='if(lt(t,${inDur.toFixed(2)}),0.55*pow(1-t/${inDur.toFixed(2)},2),0.025*sin(t*1.8))':ow=iw:oh=ih:fillcolor=none`;
  } else if (params.motionLoop === 'pendulum_tilt') {
    rotateFilter = `,rotate='0.055*sin(t*1.8)':ow=iw:oh=ih:fillcolor=none`;
  } else if (params.motionLoop === 'tilt_turn_3d') {
    rotateFilter = `,rotate='0.038*sin(t*1.5)':ow=iw:oh=ih:fillcolor=none`;
  }

  const xExpr = `${dxIn}+${dxLoop}+${dxOut}`;
  const yExpr = `${dyIn}+${dyLoop}+${dyOut}`;
  const prodFilter = `format=rgba${rotateFilter}${fadeInAlpha}${fadeOutAlpha}`;
  return { prodFilter, xExpr, yExpr };
}

export async function composeProMultiLayerVideo(params: {
  imgPreparedPath: string;
  productLayerPngPath: string | null;
  audPath: string;
  voPath: string | null;
  outPath: string;
  cleanMasterOutPath: string | null;
  workDir: string;
  evenW: number;
  evenH: number;
  duration: number;
  cameraSpeed: number;
  motionConfig: StudioProMotionConfig;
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
}): Promise<{ hasOverlayBaked: boolean }> {
  const cfg: StudioProMotionConfig = {
    ...DEFAULT_PRO_MOTION_CONFIG,
    ...params.motionConfig,
  };
  const W = params.evenW;
  const H = params.evenH;
  const duration = Math.max(6, Math.min(20, Math.round(params.duration || 12)));
  const speedMul = Math.max(0.6, Math.min(1.8, Number(cfg.cameraSpeed || params.cameraSpeed || 1)));
  const turb = Math.max(0, Math.min(100, Number(cfg.turbulenceIntensity ?? 25)));

  // 1) Render split Resvg overlays (Header, Title/Subtitle, Price, CTA+QR)
  const { headerPng, titlePng, pricePng, ctaPng } = await renderSplitTextOverlayPngs({
    evenW: W,
    evenH: H,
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
    hideTextOverlay: params.hideTextOverlay,
  });

  // 2) Render procedural atmospheric layers
  const atmo = await buildAtmosphereLayerPngs({
    atmosphere: cfg.atmosphere,
    evenW: W,
    evenH: H,
    accentColor: params.colorOverrides?.accentColor || params.accentColor || '#10b981',
    turbulenceIntensity: turb,
  });

  let backAtmoPath: string | null = null;
  let frontAtmoPath: string | null = null;
  if (atmo.backAtmoPng) {
    backAtmoPath = path.join(params.workDir, 'atmo_back.png');
    fs.writeFileSync(backAtmoPath, atmo.backAtmoPng);
  }
  if (atmo.frontAtmoPng) {
    frontAtmoPath = path.join(params.workDir, 'atmo_front.png');
    fs.writeFileSync(frontAtmoPath, atmo.frontAtmoPng);
  }

  // 3) Assemble FFmpeg inputs cleanly
  const ffmpegArgs: string[] = ['-y', '-loop', '1', '-framerate', '24', '-i', params.imgPreparedPath];
  let idxCounter = 1;

  let backAtmoIdx: number | null = null;
  if (backAtmoPath) {
    ffmpegArgs.push('-loop', '1', '-framerate', '24', '-i', backAtmoPath);
    backAtmoIdx = idxCounter++;
  }

  let prodIdx: number | null = null;
  if (params.productLayerPngPath) {
    ffmpegArgs.push('-loop', '1', '-framerate', '24', '-i', params.productLayerPngPath);
    prodIdx = idxCounter++;
  }

  let frontAtmoIdx: number | null = null;
  if (frontAtmoPath) {
    ffmpegArgs.push('-loop', '1', '-framerate', '24', '-i', frontAtmoPath);
    frontAtmoIdx = idxCounter++;
  }

  let headerIdx: number | null = null;
  if (headerPng) {
    ffmpegArgs.push('-loop', '1', '-framerate', '24', '-i', headerPng);
    headerIdx = idxCounter++;
  }

  let titleIdx: number | null = null;
  if (titlePng) {
    ffmpegArgs.push('-loop', '1', '-framerate', '24', '-i', titlePng);
    titleIdx = idxCounter++;
  }

  let priceIdx: number | null = null;
  if (pricePng) {
    ffmpegArgs.push('-loop', '1', '-framerate', '24', '-i', pricePng);
    priceIdx = idxCounter++;
  }

  let ctaIdx: number | null = null;
  if (ctaPng) {
    ffmpegArgs.push('-loop', '1', '-framerate', '24', '-i', ctaPng);
    ctaIdx = idxCounter++;
  }

  const audIdx = idxCounter++;
  ffmpegArgs.push('-stream_loop', '-1', '-i', params.audPath);

  let voIdx: number | null = null;
  if (params.voPath) {
    voIdx = idxCounter++;
    ffmpegArgs.push('-i', params.voPath);
  }

  // 4) Build 6-Layer Complex Filtergraph
  const totalFrames = duration * 24;
  const zoomRate = (0.0008 * speedMul).toFixed(5);
  const maxZoom = (1.07 + 0.04 * speedMul).toFixed(3);
  const turbShift = Math.round(4 + (turb / 100) * 16);

  const outStart = Math.max(1.5, duration - 0.65).toFixed(2);
  let bgOutFilter = `,fade=t=in:st=0:d=0.35`;
  if (cfg.motionOut === 'fade_black' || cfg.motionOut === 'iris_close') {
    bgOutFilter += `,fade=t=out:st=${outStart}:d=0.65:color=black`;
  } else if (cfg.motionOut === 'fade_white_flash') {
    bgOutFilter += `,fade=t=out:st=${outStart}:d=0.55:color=white`;
  } else if (cfg.motionOut === 'zoom_out_warp') {
    bgOutFilter += `,fade=t=out:st=${outStart}:d=0.45:color=black`;
  }

  const chains: string[] = [];
  let curLabel = 'bg0';
  if (cfg.atmosphere === 'turbulence_heat' || turb >= 55) {
    chains.push(
      `[0:v]scale=${W * 2}:${H * 2},zoompan=z='min(zoom+${zoomRate},${maxZoom})':x='iw/2-(iw/zoom/2)+${turbShift}*sin(2*PI*on/48)':y='ih/2-(ih/zoom/2)+${Math.round(turbShift * 0.6)}*cos(2*PI*on/36)':d=${totalFrames}:s=${W}x${H}:fps=24${bgOutFilter}[${curLabel}]`
    );
  } else {
    chains.push(
      `[0:v]scale=${W * 2}:${H * 2},zoompan=z='min(zoom+${zoomRate},${maxZoom})':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${W}x${H}:fps=24${bgOutFilter}[${curLabel}]`
    );
  }

  if (backAtmoIdx !== null) {
    const nxt = 'bg_atmo_b';
    const backOsc = cfg.atmosphere === 'ocean_waves' ? `-90+65*sin(t*1.6)` : cfg.atmosphere === 'turbulence_heat' ? `-70+55*sin(t*2.4)` : '0';
    const backY = cfg.atmosphere === 'ocean_waves' ? `-40+10*cos(t*2.1)` : '0';
    chains.push(
      `[${backAtmoIdx}:v]format=rgba[batmo];[${curLabel}][batmo]overlay=x='${backOsc}':y='${backY}':shortest=1[${nxt}]`
    );
    curLabel = nxt;
  }

  if (prodIdx !== null) {
    const nxt = 'stage_prod';
    const prodMotion = buildProductFilterAndOverlayExpr({
      motionIn: cfg.motionIn,
      motionLoop: cfg.motionLoop,
      motionOut: cfg.motionOut,
      duration,
      speedMul,
    });
    chains.push(
      `[${prodIdx}:v]${prodMotion.prodFilter}[prod];[${curLabel}][prod]overlay=x='${prodMotion.xExpr}':y='${prodMotion.yExpr}':shortest=1[${nxt}]`
    );
    curLabel = nxt;
  }

  if (frontAtmoIdx !== null) {
    const nxt = 'stage_atmo_f';
    let fx = '0';
    let fy = '0';
    if (atmo.frontAnimMode === 'wave_osc') {
      fx = `-90-70*sin(t*2.1)`;
      fy = `-32+12*sin(t*2.8)`;
    } else if (atmo.frontAnimMode === 'sweep_diag') {
      fx = `-w+(W+w)*mod(t*0.55,1)`;
      fy = '0';
    } else if (atmo.frontAnimMode === 'rise_loop') {
      fx = `12*sin(t*1.7)`;
      fy = `H-H*1.12*mod(t*0.18,1)`;
    } else if (atmo.frontAnimMode === 'fall_loop') {
      fx = `14*cos(t*1.9)`;
      fy = `-H*0.25+H*1.2*mod(t*0.22,1)`;
    } else if (atmo.frontAnimMode === 'pulse_glow') {
      fx = `8*sin(t*1.2)`;
      fy = `6*cos(t*1.2)`;
    }
    chains.push(
      `[${frontAtmoIdx}:v]format=rgba[fatmo];[${curLabel}][fatmo]overlay=x='${fx}':y='${fy}':shortest=1[${nxt}]`
    );
    curLabel = nxt;
  }

  const hasOverlayBaked = Boolean(headerIdx !== null || titleIdx !== null || priceIdx !== null || ctaIdx !== null);
  const emitCleanMaster = Boolean(hasOverlayBaked && params.cleanMasterOutPath);

  if (emitCleanMaster) {
    chains.push(`[${curLabel}]split=2[bclean][btext]`);
    chains.push(`[bclean]format=yuv420p[vclean]`);
    curLabel = 'btext';
  }

  const attachTextLayer = (idx: number | null, role: 'header' | 'title' | 'price' | 'cta', tag: string) => {
    if (idx === null) return;
    const expr = buildTextOverlayPlacementExpr(cfg.motionText, role, duration);
    const nextLbl = `txt_${role}`;
    chains.push(
      `[${idx}:v]${expr.filterPre}[${tag}];[${curLabel}][${tag}]overlay=x='${expr.xExpr}':y='${expr.yExpr}':shortest=1[${nextLbl}]`
    );
    curLabel = nextLbl;
  };

  attachTextLayer(headerIdx, 'header', 'lhdr');
  attachTextLayer(titleIdx, 'title', 'ltit');
  attachTextLayer(priceIdx, 'price', 'lprc');
  attachTextLayer(ctaIdx, 'cta', 'lcta');

  chains.push(`[${curLabel}]format=yuv420p[v]`);

  let audioChain = `[${audIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=0.88[aout]`;
  if (voIdx !== null) {
    audioChain = `[${audIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=0.65[mus];[${voIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=1.18,asplit=2[vo1][vo2];[mus][vo1]sidechaincompress=threshold=0.02:ratio=5:attack=45:release=350[ducked];[vo2]apad=whole_dur=${duration}[vopad];[ducked][vopad]amix=inputs=2:duration=first:normalize=0[aout]`;
  }

  ffmpegArgs.push(
    '-filter_complex',
    `${chains.join(';')};${audioChain}`,
    '-map',
    '[v]',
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
    String(duration),
    '-movflags',
    '+faststart',
    params.outPath
  );

  if (emitCleanMaster && params.cleanMasterOutPath) {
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
      params.cleanMasterOutPath
    );
  }

  await execBin(FFMPEG_BIN, ffmpegArgs, { timeout: 85_000 });
  return { hasOverlayBaked };
}

// ============================================================================
// PART B: SECURE MONTAGE VIDÉO PRO ENGINE (Anti-Leak Server Processing)
// ============================================================================

const VIDEO_EDITOR_TMP_DIR = path.join(os.tmpdir(), 'whatsads-video-editor');
const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SOURCE_TTL_MS = 15 * 60 * 1000;

export type VideoColorGradeId =
  | 'none'
  | 'cinema_warm'
  | 'vivid_punch'
  | 'bw_noir'
  | 'luxury_gold'
  | 'fresh_teal';

export interface VideoCutSegment {
  startSec: number;
  endSec: number;
}

export interface VideoEditorSourceMeta {
  sourceId: string;
  userId: string;
  durationSec: number;
  width: number;
  height: number;
  hasAudio: boolean;
  mimeType: string;
  createdAtMs: number;
}

function ensureVideoEditorTmpDir(): string {
  if (!fs.existsSync(VIDEO_EDITOR_TMP_DIR)) {
    fs.mkdirSync(VIDEO_EDITOR_TMP_DIR, { recursive: true });
  }
  return fs.realpathSync(VIDEO_EDITOR_TMP_DIR);
}

export function cleanupExpiredEditorSources(): void {
  try {
    const baseDir = ensureVideoEditorTmpDir();
    const now = Date.now();
    for (const file of fs.readdirSync(baseDir)) {
      if (!file.endsWith('.json')) continue;
      const metaPath = path.join(baseDir, file);
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as Partial<VideoEditorSourceMeta>;
        if (!meta.createdAtMs || now - meta.createdAtMs > SOURCE_TTL_MS) {
          const stem = file.replace(/\.json$/, '');
          fs.rmSync(metaPath, { force: true });
          fs.rmSync(path.join(baseDir, `${stem}.mp4`), { force: true });
        }
      } catch {
        fs.rmSync(metaPath, { force: true });
      }
    }
  } catch {}
}

function hasValidVideoMagicBytes(buf: Buffer): boolean {
  if (!buf || buf.byteLength < 16) return false;
  // MP4 / MOV: 'ftyp' at bytes 4..8 (or 'moov' / 'mdat')
  const tag4 = buf.subarray(4, 8).toString('ascii');
  if (tag4 === 'ftyp' || tag4 === 'moov' || tag4 === 'mdat' || tag4 === 'wide') return true;
  // WebM / Matroska: 0x1A 0x45 0xDF 0xA3
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return true;
  // AVI: 'RIFF'
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF') return true;
  return false;
}

export async function probeEditorVideoSource(filePath: string): Promise<{
  durationSec: number;
  width: number;
  height: number;
  hasAudio: boolean;
}> {
  const { stdout } = await execBin(
    FFPROBE_BIN,
    ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    { timeout: 15_000 }
  );
  const parsed = JSON.parse(stdout || '{}') as {
    format?: { duration?: string | number };
    streams?: Array<{ codec_type?: string; width?: number; height?: number }>;
  };
  const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const audioStream = streams.find((s) => s.codec_type === 'audio');
  if (!videoStream || !videoStream.width || !videoStream.height) {
    throw new Error('Fichier vidéo invalide ou piste vidéo absente.');
  }
  const durationSec = Math.max(0, Number(parsed.format?.duration || 0));
  if (!Number.isFinite(durationSec) || durationSec < 0.4) {
    throw new Error('La vidéo est trop courte (< 0,4 seconde).');
  }
  if (durationSec > 600) {
    throw new Error('La vidéo source dépasse la limite maximale de 10 minutes.');
  }
  return {
    durationSec: Math.round(durationSec * 100) / 100,
    width: Number(videoStream.width),
    height: Number(videoStream.height),
    hasAudio: Boolean(audioStream),
  };
}

export async function saveUploadedEditorSourceBuffer(params: {
  userId: string;
  rawBuffer: Buffer;
  mimeType: string;
}): Promise<VideoEditorSourceMeta> {
  cleanupExpiredEditorSources();
  if (!params.rawBuffer || params.rawBuffer.byteLength < 1024) {
    throw new Error('Fichier vidéo vide ou corrompu.');
  }
  if (params.rawBuffer.byteLength > 90 * 1024 * 1024) {
    throw new Error('Vidéo trop lourde (maximum 90 Mo).');
  }
  if (!hasValidVideoMagicBytes(params.rawBuffer)) {
    throw new Error('Format vidéo non reconnu (formats acceptés : MP4, MOV, WebM).');
  }

  const baseDir = ensureVideoEditorTmpDir();
  const sourceId = randomUUID();
  const videoPath = path.join(baseDir, `${sourceId}.mp4`);
  const metaPath = path.join(baseDir, `${sourceId}.json`);
  fs.writeFileSync(videoPath, params.rawBuffer);

  try {
    const probed = await probeEditorVideoSource(videoPath);
    const meta: VideoEditorSourceMeta = {
      sourceId,
      userId: params.userId,
      durationSec: probed.durationSec,
      width: probed.width,
      height: probed.height,
      hasAudio: probed.hasAudio,
      mimeType: String(params.mimeType || 'video/mp4').slice(0, 64),
      createdAtMs: Date.now(),
    };
    fs.writeFileSync(metaPath, JSON.stringify(meta));
    return meta;
  } catch (err) {
    fs.rmSync(videoPath, { force: true });
    throw err;
  }
}

export function resolveSafeEditorSourcePaths(
  sourceId: string,
  userId: string
): { videoPath: string; metaPath: string; meta: VideoEditorSourceMeta } {
  if (!UUID_V4_REGEX.test(sourceId)) {
    throw new Error('Identifiant de source vidéo invalide.');
  }
  const baseDir = ensureVideoEditorTmpDir();
  const videoPath = path.resolve(baseDir, `${sourceId}.mp4`);
  const metaPath = path.resolve(baseDir, `${sourceId}.json`);
  if (!videoPath.startsWith(baseDir + path.sep) || !metaPath.startsWith(baseDir + path.sep)) {
    throw new Error('Chemin source vidéo refusé.');
  }
  if (!fs.existsSync(videoPath) || !fs.existsSync(metaPath)) {
    throw new Error('Source vidéo expirée ou introuvable. Veuillez ré-importer votre vidéo.');
  }
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as VideoEditorSourceMeta;
  if (meta.userId !== userId) {
    throw new Error('Accès refusé à cette ressource vidéo.');
  }
  return { videoPath, metaPath, meta };
}

export async function detectVideoCutSegments(params: {
  videoPath: string;
  durationSec: number;
  hasAudio: boolean;
  noiseDb?: number;
  minSilenceSec?: number;
}): Promise<{ segments: VideoCutSegment[]; removedSilenceSec: number }> {
  const total = Math.max(0.5, params.durationSec);
  if (!params.hasAudio) {
    return {
      segments: [{ startSec: 0, endSec: Math.round(total * 100) / 100 }],
      removedSilenceSec: 0,
    };
  }
  const noiseDb = Math.max(-55, Math.min(-15, Math.round(Number(params.noiseDb ?? -32))));
  const minSilence = Math.max(0.35, Math.min(2.5, Number(params.minSilenceSec ?? 0.65)));

  const { stderr } = await execBin(
    FFMPEG_BIN,
    ['-i', params.videoPath, '-af', `silencedetect=noise=${noiseDb}dB:d=${minSilence.toFixed(2)}`, '-f', 'null', '-'],
    { timeout: 30_000 }
  );

  const silences: Array<{ start: number; end: number }> = [];
  let pendingStart: number | null = null;
  for (const line of String(stderr || '').split(/\r?\n/)) {
    const mStart = /silence_start:\s*([0-9.]+)/.exec(line);
    if (mStart) {
      pendingStart = Number(mStart[1]);
    }
    const mEnd = /silence_end:\s*([0-9.]+)/.exec(line);
    if (mEnd && pendingStart !== null) {
      const endVal = Number(mEnd[1]);
      if (endVal > pendingStart) {
        silences.push({ start: pendingStart, end: Math.min(total, endVal) });
      }
      pendingStart = null;
    }
  }
  if (pendingStart !== null && pendingStart < total - 0.15) {
    silences.push({ start: pendingStart, end: total });
  }

  if (silences.length === 0) {
    return {
      segments: [{ startSec: 0, endSec: Math.round(total * 100) / 100 }],
      removedSilenceSec: 0,
    };
  }

  const keep: VideoCutSegment[] = [];
  let cursor = 0;
  let removed = 0;
  for (const sil of silences) {
    // Keep 0.08s breathing room around cuts so words aren't clipped
    const cutStart = Math.max(cursor, sil.start + 0.08);
    if (cutStart - cursor >= 0.3) {
      keep.push({
        startSec: Math.round(cursor * 100) / 100,
        endSec: Math.round(cutStart * 100) / 100,
      });
    }
    removed += Math.max(0, sil.end - cutStart);
    cursor = Math.max(cursor, sil.end - 0.08);
  }
  if (total - cursor >= 0.3) {
    keep.push({
      startSec: Math.round(cursor * 100) / 100,
      endSec: Math.round(total * 100) / 100,
    });
  }

  if (keep.length === 0) {
    return {
      segments: [{ startSec: 0, endSec: Math.round(Math.min(15, total) * 100) / 100 }],
      removedSilenceSec: 0,
    };
  }

  return {
    segments: keep.slice(0, 18),
    removedSilenceSec: Math.round(removed * 100) / 100,
  };
}

function buildColorGradeFilter(grade: VideoColorGradeId): string {
  switch (grade) {
    case 'cinema_warm':
      return 'eq=contrast=1.08:saturation=1.14:brightness=0.02,colorbalance=rs=0.06:gs=0.01:bs=-0.05';
    case 'vivid_punch':
      return 'eq=contrast=1.14:saturation=1.28:brightness=0.02';
    case 'bw_noir':
      return 'hue=s=0,eq=contrast=1.22:brightness=-0.02';
    case 'luxury_gold':
      return 'eq=contrast=1.10:saturation=1.12,colorbalance=rs=0.08:gs=0.04:bs=-0.08';
    case 'fresh_teal':
      return 'eq=contrast=1.07:saturation=1.15,colorbalance=rs=-0.05:gs=0.04:bs=0.08';
    default:
      return '';
  }
}

export async function renderProEditedVideo(params: {
  inputVideoPath: string;
  sourceHasAudio: boolean;
  sourceDurationSec: number;
  segments: VideoCutSegment[];
  aspectRatio: StudioAspectRatio;
  cropFocusX?: number;
  cropFocusY?: number;
  videoTransform?: Partial<VideoEditorTransform> | null;
  motionConfig?: Partial<StudioProMotionConfig> | null;
  textStyle?: Partial<StudioTextStyleConfig> | null;
  overlayPositions?: Partial<StudioLayerPositions> | null;
  speed?: number;
  colorFilter?: VideoColorGradeId;
  originalVolume?: number;
  musicBuffer?: Buffer | null;
  musicVolume?: number;
  voiceoverBuffer?: Buffer | null;
  voiceoverVolume?: number;
  autoDucking?: boolean;
  brandName?: string;
  headline?: string;
  subtitle?: string;
  badgeText?: string;
  priceTag?: string;
  ctaLabel?: string;
  destinationUrl?: string;
  accentColor?: string;
  hideTextOverlay?: boolean;
}): Promise<{
  buffer: Buffer;
  thumbnailBase64: string;
  width: number;
  height: number;
  durationSec: number;
}> {
  const { width, height } = getDimensionsForRatio(params.aspectRatio);
  const evenW = width & ~1;
  const evenH = height & ~1;

  const speed = Math.max(0.5, Math.min(2.0, Number(params.speed || 1)));
  const sanitizedSegments = (params.segments || [])
    .map((s) => ({
      startSec: Math.max(0, Math.min(params.sourceDurationSec - 0.25, Number(s.startSec || 0))),
      endSec: Math.max(0.25, Math.min(params.sourceDurationSec, Number(s.endSec || params.sourceDurationSec))),
    }))
    .filter((s) => s.endSec - s.startSec >= 0.25)
    .sort((a, b) => a.startSec - b.startSec)
    .slice(0, 16);

  if (sanitizedSegments.length === 0) {
    sanitizedSegments.push({
      startSec: 0,
      endSec: Math.min(params.sourceDurationSec, 60),
    });
  }

  const rawTotalDur = sanitizedSegments.reduce((acc, s) => acc + (s.endSec - s.startSec), 0);
  const outputDur = Math.max(1, Math.min(90, Math.round((rawTotalDur / speed) * 100) / 100));

  const vt = clampVideoEditorTransform(
    params.videoTransform || {
      fitMode: 'auto_blur',
      offsetX: params.cropFocusX || 0,
      offsetY: params.cropFocusY || 0,
    }
  );
  const activeMotionCfg: StudioProMotionConfig = {
    ...DEFAULT_PRO_MOTION_CONFIG,
    atmosphere: 'none',
    motionIn: 'none',
    motionLoop: 'none',
    motionOut: 'hold_cta',
    ...(params.motionConfig || {}),
  };

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatsads-vedit-'));
  try {
    const outPath = path.join(workDir, 'edited.mp4');
    const thumbPath = path.join(workDir, 'thumb.jpg');
    const musPath = path.join(workDir, 'music.mp3');
    const voPath = path.join(workDir, 'vo.mp3');

    const hasMusic = Boolean(params.musicBuffer && params.musicBuffer.byteLength > 256);
    const hasVo = Boolean(params.voiceoverBuffer && params.voiceoverBuffer.byteLength > 256);
    if (hasMusic && params.musicBuffer) fs.writeFileSync(musPath, params.musicBuffer);
    if (hasVo && params.voiceoverBuffer) fs.writeFileSync(voPath, params.voiceoverBuffer);

    // Split animated Resvg layers (Header, Title, Price, CTA+QR) with custom fonts, strokes & positions
    const split = await renderSplitTextOverlayPngs({
      evenW,
      evenH,
      workDir,
      brandName: params.brandName,
      headline: params.headline,
      subtitle: params.subtitle,
      badgeText: params.badgeText,
      priceTag: params.priceTag,
      ctaLabel: params.ctaLabel,
      destinationUrl: params.destinationUrl,
      accentColor: params.accentColor,
      textStyle: params.textStyle,
      overlayPositions: params.overlayPositions,
      hideTextOverlay: params.hideTextOverlay,
    });

    // Optional procedural atmospheric particles overlay
    const atmo = await buildAtmosphereLayerPngs({
      atmosphere: activeMotionCfg.atmosphere || 'none',
      evenW,
      evenH,
      accentColor: params.accentColor || '#10b981',
      turbulenceIntensity: activeMotionCfg.turbulenceIntensity ?? 25,
    });
    let frontAtmoPath: string | null = null;
    if (atmo.frontAtmoPng) {
      frontAtmoPath = path.join(workDir, 'vedit_atmo_front.png');
      fs.writeFileSync(frontAtmoPath, atmo.frontAtmoPng);
    }

    const args: string[] = ['-y', '-i', params.inputVideoPath];
    let nextIdx = 1;
    let atmoIdx: number | null = null;
    if (frontAtmoPath) {
      args.push('-loop', '1', '-framerate', '24', '-i', frontAtmoPath);
      atmoIdx = nextIdx++;
    }
    let headerIdx: number | null = null;
    if (split.headerPng) {
      args.push('-loop', '1', '-framerate', '24', '-i', split.headerPng);
      headerIdx = nextIdx++;
    }
    let titleIdx: number | null = null;
    if (split.titlePng) {
      args.push('-loop', '1', '-framerate', '24', '-i', split.titlePng);
      titleIdx = nextIdx++;
    }
    let priceIdx: number | null = null;
    if (split.pricePng) {
      args.push('-loop', '1', '-framerate', '24', '-i', split.pricePng);
      priceIdx = nextIdx++;
    }
    let ctaIdx: number | null = null;
    if (split.ctaPng) {
      args.push('-loop', '1', '-framerate', '24', '-i', split.ctaPng);
      ctaIdx = nextIdx++;
    }

    let musIdx: number | null = null;
    if (hasMusic) {
      args.push('-stream_loop', '-1', '-i', musPath);
      musIdx = nextIdx++;
    }
    let voIdx: number | null = null;
    if (hasVo) {
      args.push('-i', voPath);
      voIdx = nextIdx++;
    }

    const filterParts: string[] = [];
    // Multi-segment trim & concat
    const vConcatInputs: string[] = [];
    const aConcatInputs: string[] = [];
    const includeSourceAudio = params.sourceHasAudio && Number(params.originalVolume ?? 1) > 0.01;

    sanitizedSegments.forEach((seg, idx) => {
      const vl = `vs${idx}`;
      filterParts.push(
        `[0:v]trim=start=${seg.startSec.toFixed(2)}:end=${seg.endSec.toFixed(2)},setpts=PTS-STARTPTS[${vl}]`
      );
      vConcatInputs.push(`[${vl}]`);
      if (includeSourceAudio) {
        const al = `as${idx}`;
        filterParts.push(
          `[0:a]atrim=start=${seg.startSec.toFixed(2)}:end=${seg.endSec.toFixed(2)},asetpts=PTS-STARTPTS[${al}]`
        );
        aConcatInputs.push(`[${al}]`);
      }
    });

    if (sanitizedSegments.length > 1) {
      if (includeSourceAudio) {
        const pairs = sanitizedSegments.map((_, i) => `[vs${i}][as${i}]`).join('');
        filterParts.push(`${pairs}concat=n=${sanitizedSegments.length}:v=1:a=1[vcut][acut]`);
      } else {
        filterParts.push(`${vConcatInputs.join('')}concat=n=${sanitizedSegments.length}:v=1:a=0[vcut]`);
      }
    } else {
      filterParts.push(`[vs0]null[vcut]`);
      if (includeSourceAudio) {
        filterParts.push(`[as0]anull[acut]`);
      }
    }

    // Real Edge Crop + Auto-Adapt Fit Mode (auto_blur / contain / cover) + Scale + Free Offset + Speed + Color Grade
    const hasEdgeCrop =
      vt.cropTopPct > 0 || vt.cropBottomPct > 0 || vt.cropLeftPct > 0 || vt.cropRightPct > 0;
    const edgeCropFilter = hasEdgeCrop
      ? `,crop=w='max(16,trunc(iw*${((100 - vt.cropLeftPct - vt.cropRightPct) / 100).toFixed(4)}/2)*2)':h='max(16,trunc(ih*${((100 - vt.cropTopPct - vt.cropBottomPct) / 100).toFixed(4)}/2)*2)':x='iw*${(vt.cropLeftPct / 100).toFixed(4)}':y='ih*${(vt.cropTopPct / 100).toFixed(4)}'`
      : '';
    const gradeFilter = buildColorGradeFilter(params.colorFilter || 'none');
    const speedV = speed !== 1 ? `,setpts=PTS/${speed.toFixed(3)}` : '';

    filterParts.push(
      `[vcut]fps=24${edgeCropFilter}${speedV}${gradeFilter ? `,${gradeFilter}` : ''}[vprep]`
    );

    const fgTargetW = Math.max(32, Math.round(evenW * vt.scale) & ~1);
    const fgTargetH = Math.max(32, Math.round(evenH * vt.scale) & ~1);
    const offXRatio = (vt.offsetX / 100).toFixed(4);
    const offYRatio = (vt.offsetY / 100).toFixed(4);
    const safeBgHex = vt.backdropColor && /^#[0-9a-fA-F]{6}$/.test(vt.backdropColor) ? vt.backdropColor : '#090d16';

    if (vt.fitMode === 'auto_blur') {
      filterParts.push(
        `[vprep]split=2[vbg_in][vfg_in]`,
        `[vbg_in]scale=${evenW}:${evenH}:force_original_aspect_ratio=increase,crop=${evenW}:${evenH},gblur=sigma=24,eq=brightness=-0.16[vbg]`,
        `[vfg_in]scale=${fgTargetW}:${fgTargetH}:force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2[vfg]`,
        `[vbg][vfg]overlay=x='(W-w)/2+W*(${offXRatio})':y='(H-h)/2+H*(${offYRatio})':shortest=1[vbase]`
      );
    } else if (vt.fitMode === 'contain') {
      filterParts.push(
        `color=c=${safeBgHex}:s=${evenW}x${evenH}:r=24:d=${outputDur.toFixed(2)}[vbg]`,
        `[vprep]scale=${fgTargetW}:${fgTargetH}:force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2[vfg]`,
        `[vbg][vfg]overlay=x='(W-w)/2+W*(${offXRatio})':y='(H-h)/2+H*(${offYRatio})':shortest=1[vbase]`
      );
    } else {
      filterParts.push(
        `color=c=${safeBgHex}:s=${evenW}x${evenH}:r=24:d=${outputDur.toFixed(2)}[vbg]`,
        `[vprep]scale=${fgTargetW}:${fgTargetH}:force_original_aspect_ratio=increase,scale=trunc(iw/2)*2:trunc(ih/2)*2[vfg]`,
        `[vbg][vfg]overlay=x='(W-w)/2+W*(${offXRatio})':y='(H-h)/2+H*(${offYRatio})':shortest=1[vbase]`
      );
    }

    let vFinalLabel = 'vbase';
    // Optional Motion IN fade + Loop gentle float / Motion OUT fade on the composite video stage
    if (activeMotionCfg.motionIn === 'fade_glow' || activeMotionCfg.motionIn === 'zoom_rise') {
      filterParts.push(`[${vFinalLabel}]fade=t=in:st=0:d=0.45[vin]`);
      vFinalLabel = 'vin';
    }
    if (activeMotionCfg.motionOut === 'fade_black') {
      const fOut = Math.max(0.5, outputDur - 0.65).toFixed(2);
      filterParts.push(`[${vFinalLabel}]fade=t=out:st=${fOut}:d=0.65:color=black[vmout]`);
      vFinalLabel = 'vmout';
    } else if (activeMotionCfg.motionOut === 'fade_white_flash') {
      const fOut = Math.max(0.5, outputDur - 0.55).toFixed(2);
      filterParts.push(`[${vFinalLabel}]fade=t=out:st=${fOut}:d=0.55:color=white[vmout]`);
      vFinalLabel = 'vmout';
    }

    if (atmoIdx !== null) {
      let fx = '0';
      let fy = '0';
      if (atmo.frontAnimMode === 'wave_osc') {
        fx = `-90-70*sin(t*2.1)`;
        fy = `-32+12*sin(t*2.8)`;
      } else if (atmo.frontAnimMode === 'sweep_diag') {
        fx = `-w+(W+w)*mod(t*0.55,1)`;
        fy = '0';
      } else if (atmo.frontAnimMode === 'rise_loop') {
        fx = `12*sin(t*1.7)`;
        fy = `H-H*1.12*mod(t*0.18,1)`;
      } else if (atmo.frontAnimMode === 'fall_loop') {
        fx = `14*cos(t*1.9)`;
        fy = `-H*0.25+H*1.2*mod(t*0.22,1)`;
      } else if (atmo.frontAnimMode === 'pulse_glow') {
        fx = `8*sin(t*1.2)`;
        fy = `6*cos(t*1.2)`;
      }
      filterParts.push(
        `[${atmoIdx}:v]format=rgba[fatmo];[${vFinalLabel}][fatmo]overlay=x='${fx}':y='${fy}':shortest=1[vatmo]`
      );
      vFinalLabel = 'vatmo';
    }

    const attachEditorText = (idx: number | null, role: 'header' | 'title' | 'price' | 'cta', tag: string) => {
      if (idx === null) return;
      const expr = buildTextOverlayPlacementExpr(activeMotionCfg.motionText || 'stagger_pro', role, outputDur);
      const nextLbl = `ved_${role}`;
      filterParts.push(
        `[${idx}:v]${expr.filterPre}[${tag}];[${vFinalLabel}][${tag}]overlay=x='${expr.xExpr}':y='${expr.yExpr}':shortest=1[${nextLbl}]`
      );
      vFinalLabel = nextLbl;
    };

    attachEditorText(headerIdx, 'header', 'lhdr');
    attachEditorText(titleIdx, 'title', 'ltit');
    attachEditorText(priceIdx, 'price', 'lprc');
    attachEditorText(ctaIdx, 'cta', 'lcta');

    filterParts.push(`[${vFinalLabel}]format=yuv420p[vout]`);

    // Audio mix pipeline
    const origVol = Math.max(0, Math.min(1.5, Number(params.originalVolume ?? 1)));
    const musVol = Math.max(0, Math.min(1.2, Number(params.musicVolume ?? 0.45)));
    const voVol = Math.max(0, Math.min(1.5, Number(params.voiceoverVolume ?? 1.15)));
    const audioTracks: string[] = [];

    if (includeSourceAudio) {
      const tempoFilter = speed !== 1 ? `,atempo=${speed.toFixed(3)}` : '';
      filterParts.push(
        `[acut]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo${tempoFilter},volume=${origVol.toFixed(2)}[aorig]`
      );
      audioTracks.push('[aorig]');
    }
    if (musIdx !== null && musVol > 0.01) {
      if (params.autoDucking && (includeSourceAudio || voIdx !== null)) {
        filterParts.push(
          `[${musIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${(musVol * 0.72).toFixed(2)}[amus]`
        );
      } else {
        filterParts.push(
          `[${musIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${musVol.toFixed(2)}[amus]`
        );
      }
      audioTracks.push('[amus]');
    }
    if (voIdx !== null && voVol > 0.01) {
      filterParts.push(
        `[${voIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${voVol.toFixed(2)},apad=whole_dur=${outputDur}[avo]`
      );
      audioTracks.push('[avo]');
    }

    let audioArgs: string[] = ['-an'];
    if (audioTracks.length === 1) {
      filterParts.push(`${audioTracks[0]}anull[aout]`);
      audioArgs = ['-map', '[aout]', '-c:a', 'aac', '-b:a', '112k'];
    } else if (audioTracks.length > 1) {
      filterParts.push(`${audioTracks.join('')}amix=inputs=${audioTracks.length}:duration=first:normalize=0[aout]`);
      audioArgs = ['-map', '[aout]', '-c:a', 'aac', '-b:a', '112k'];
    }

    args.push(
      '-filter_complex',
      filterParts.join(';'),
      '-map',
      '[vout]',
      ...audioArgs,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '24',
      '-t',
      String(outputDur),
      '-movflags',
      '+faststart',
      outPath
    );

    await execBin(FFMPEG_BIN, args, { timeout: 95_000 });

    let thumbnailBase64 = '';
    try {
      const thumbAt = Math.min(Math.max(0.2, outputDur * 0.25), 2.0).toFixed(2);
      await execBin(
        FFMPEG_BIN,
        ['-y', '-ss', thumbAt, '-i', outPath, '-vframes', '1', '-vf', 'scale=280:-1', '-q:v', '6', thumbPath],
        { timeout: 10_000 }
      );
      if (fs.existsSync(thumbPath)) {
        thumbnailBase64 = fs.readFileSync(thumbPath).toString('base64');
      }
    } catch {}

    return {
      buffer: fs.readFileSync(outPath),
      thumbnailBase64,
      width: evenW,
      height: evenH,
      durationSec: outputDur,
    };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}
