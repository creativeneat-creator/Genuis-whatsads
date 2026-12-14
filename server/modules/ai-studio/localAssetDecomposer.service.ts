import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { removeBackground as imglyRemoveBackground } from '@imgly/background-removal-node';
import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';
import { createWorker, PSM, type Worker } from 'tesseract.js';
import {
  classifyTextLayerRole,
  defaultQuadForBox,
  inferAspectRatioFromDimensions,
  sanitizeStudioEditableLayers,
  type StudioDecomposedSceneMeta,
  type StudioEditableLayer,
  type StudioLayerRole,
  type StudioSourceFormat,
} from '../../../src/types/studioLayers.ts';

const execFileAsync = promisify(execFile);

function resolveLocalImglyPublicPath(): string | undefined {
  const distDir = path.resolve(process.cwd(), 'node_modules/@imgly/background-removal-node/dist');
  if (fs.existsSync(path.join(distDir, 'resources.json'))) {
    return `${pathToFileURL(distDir).href}/`;
  }
  return undefined;
}
const DECOMPOSER_IMGLY_PUBLIC_PATH = resolveLocalImglyPublicPath();

const TESSDATA_CACHE_DIR = path.resolve(process.cwd(), 'data', 'tessdata');
let textOcrWorker: Worker | null = null;
let textOcrInitPromise: Promise<Worker | null> | null = null;
let textOcrQueue: Promise<unknown> = Promise.resolve();

async function getGeneralTextOcrWorker(): Promise<Worker | null> {
  if (textOcrWorker) return textOcrWorker;
  if (textOcrInitPromise) return textOcrInitPromise;

  textOcrInitPromise = (async () => {
    try {
      if (!fs.existsSync(TESSDATA_CACHE_DIR)) {
        fs.mkdirSync(TESSDATA_CACHE_DIR, { recursive: true });
      }
      const worker = await Promise.race([
        createWorker('eng', 1, {
          cachePath: TESSDATA_CACHE_DIR,
          logger: () => {},
          errorHandler: () => {},
        }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('General OCR init timeout')), 10_000)),
      ]);
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SPARSE_TEXT,
      });
      textOcrWorker = worker;
      return worker;
    } catch {
      textOcrInitPromise = null;
      return null;
    }
  })();

  return textOcrInitPromise;
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b]
    .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
    .join('')}`;
}

function colorDistSq(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11;
}

function rgbToLabFast(r: number, g: number, b: number): [number, number, number] {
  let rl = r / 255;
  let gl = g / 255;
  let bl = b / 255;
  rl = rl > 0.04045 ? Math.pow((rl + 0.055) / 1.055, 2.4) : rl / 12.92;
  gl = gl > 0.04045 ? Math.pow((gl + 0.055) / 1.055, 2.4) : gl / 12.92;
  bl = bl > 0.04045 ? Math.pow((bl + 0.055) / 1.055, 2.4) : bl / 12.92;
  const x = (rl * 0.4124 + gl * 0.3576 + bl * 0.1805) / 0.95047;
  const y = rl * 0.2126 + gl * 0.7152 + bl * 0.0722;
  const z = (rl * 0.0193 + gl * 0.1192 + bl * 0.9505) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

function canRunDecomposerOnnxSafely(): boolean {
  if (process.env.STUDIO_FORCE_SERVER_ONNX === 'true') return true;
  if (process.env.STUDIO_SERVER_ONNX_CUTOUT === 'false') return false;
  if (!DECOMPOSER_IMGLY_PUBLIC_PATH) return false;
  const totalOsMb = Math.round(os.totalmem() / (1024 * 1024));
  let cgroupMb = 0;
  try {
    for (const p of ['/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory/memory.limit_in_bytes']) {
      if (fs.existsSync(p)) {
        const raw = fs.readFileSync(p, 'utf8').trim();
        if (raw && raw !== 'max') {
          const parsed = Number(raw);
          if (Number.isFinite(parsed) && parsed > 0 && parsed < 1024 * 1024 * 1024 * 512) {
            cgroupMb = Math.round(parsed / (1024 * 1024));
            break;
          }
        }
      }
    }
  } catch {}
  const effectiveMb = cgroupMb ? Math.min(totalOsMb, cgroupMb) : totalOsMb;
  const rssMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
  return effectiveMb > 1450 && effectiveMb - rssMb >= 480;
}

async function tryRunImglySubjectMask(
  rgb: Uint8Array,
  width: number,
  height: number,
  targetW: number,
  targetH: number
): Promise<Float32Array | null> {
  if (!canRunDecomposerOnnxSafely()) return null;
  try {
    const pngInput = await sharp(rgb, { raw: { width, height, channels: 3 } })
      .resize(448, 448, { fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();
    const blobInput = new Blob([new Uint8Array(pngInput)], { type: 'image/png' });
    const resultBlob = await Promise.race([
      imglyRemoveBackground(blobInput, {
        publicPath: DECOMPOSER_IMGLY_PUBLIC_PATH,
        model: 'small',
        output: { format: 'image/png', quality: 1 },
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('imgly timeout')), 6500)),
    ]);
    const outPng = Buffer.from(await resultBlob.arrayBuffer());
    const { data: alphaRgba } = await sharp(outPng)
      .resize(targetW, targetH, { fit: 'fill' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const out = new Float32Array(targetW * targetH);
    let active = 0;
    for (let i = 0; i < out.length; i++) {
      const v = alphaRgba[i * 4 + 3] / 255;
      out[i] = v;
      if (v > 0.35) active++;
    }
    const coverage = active / Math.max(1, out.length);
    if (coverage < 0.015 || coverage > 0.94) return null;
    return out;
  } catch {
    return null;
  }
}

function boxIou(
  a: { x0: number; y0: number; x1: number; y1: number },
  b: { x0: number; y0: number; x1: number; y1: number }
): number {
  const ix0 = Math.max(a.x0, b.x0);
  const iy0 = Math.max(a.y0, b.y0);
  const ix1 = Math.min(a.x1, b.x1);
  const iy1 = Math.min(a.y1, b.y1);
  if (ix1 <= ix0 || iy1 <= iy0) return 0;
  const inter = (ix1 - ix0) * (iy1 - iy0);
  const union = (a.x1 - a.x0) * (a.y1 - a.y0) + (b.x1 - b.x0) * (b.y1 - b.y0) - inter;
  return union > 0 ? inter / union : 0;
}

interface DetectedOcrBox {
  text: string;
  confidence: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

async function runMultiContrastOcrLines(
  normalizedPngA: Buffer,
  normalizedPngB: Buffer
): Promise<DetectedOcrBox[]> {
  const worker = await getGeneralTextOcrWorker();
  if (!worker) return [];

  const runTask = async (): Promise<DetectedOcrBox[]> => {
    const collected: DetectedOcrBox[] = [];
    for (const imgBuf of [normalizedPngA, normalizedPngB]) {
      try {
        const res = await Promise.race([
          worker.recognize(imgBuf, {}, { blocks: true }),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('OCR timeout')), 9_000)),
        ]);
        const blocks = res?.data?.blocks || [];
        for (const blk of blocks) {
          for (const para of blk.paragraphs || []) {
            for (const line of para.lines || []) {
              const rawText = String(line.text || '')
                .replace(/\s+/g, ' ')
                .trim();
              const cleanChars = rawText.replace(/[^A-Za-z0-9À-ÿ%$€]/g, '');
              const alphaNumOnly = rawText.replace(/[^A-Za-z0-9À-ÿ]/g, '');
              const conf = Number(line.confidence || 0);
              if (cleanChars.length < 2) continue;
              if (conf < 44) continue;
              if (alphaNumOnly.length < 4 && conf < 78) continue;
              if (/[^\wÀ-ÿ%$€\s.,+-]/.test(rawText) && conf < 70) continue;
              const bb = line.bbox;
              if (!bb || bb.x1 <= bb.x0 + 6 || bb.y1 <= bb.y0 + 6) continue;
              collected.push({
                text: rawText.slice(0, 120),
                confidence: conf,
                x0: bb.x0,
                y0: bb.y0,
                x1: bb.x1,
                y1: bb.y1,
              });
            }
          }
        }
      } catch {
        // Ignore single pass timeout
      }
    }

    // Sort highest confidence & reasonable area first, then deduplicate overlapping boxes
    collected.sort((a, b) => b.confidence - a.confidence);
    const deduped: DetectedOcrBox[] = [];
    for (const cand of collected) {
      const overlaps = deduped.some((kept) => boxIou(cand, kept) > 0.32);
      if (!overlaps) {
        deduped.push(cand);
      }
    }
    return deduped.slice(0, 14);
  };

  const nextPromise = textOcrQueue.then(runTask, runTask);
  textOcrQueue = nextPromise.catch(() => {});
  return nextPromise;
}

function sampleRingStats(
  rgb: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): { bgR: number; bgG: number; bgB: number; bgStdDev: number } {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const rx0 = Math.max(0, x0 - 4);
  const ry0 = Math.max(0, y0 - 4);
  const rx1 = Math.min(width - 1, x1 + 4);
  const ry1 = Math.min(height - 1, y1 + 4);

  for (let y = ry0; y <= ry1; y++) {
    for (let x = rx0; x <= rx1; x++) {
      const onRing = x < x0 || x > x1 || y < y0 || y > y1;
      if (!onRing) continue;
      const idx = (y * width + x) * 3;
      rs.push(rgb[idx]);
      gs.push(rgb[idx + 1]);
      bs.push(rgb[idx + 2]);
    }
  }
  if (rs.length === 0) return { bgR: 24, bgG: 24, bgB: 28, bgStdDev: 0 };

  const sortedR = [...rs].sort((a, b) => a - b);
  const sortedG = [...gs].sort((a, b) => a - b);
  const sortedB = [...bs].sort((a, b) => a - b);
  const mid = Math.floor(sortedR.length / 2);
  const bgR = sortedR[mid];
  const bgG = sortedG[mid];
  const bgB = sortedB[mid];

  let sumSq = 0;
  for (let i = 0; i < rs.length; i++) {
    sumSq += colorDistSq(rs[i], gs[i], bs[i], bgR, bgG, bgB);
  }
  return {
    bgR,
    bgG,
    bgB,
    bgStdDev: Math.sqrt(sumSq / Math.max(1, rs.length)),
  };
}

function estimateForegroundTextColor(
  rgb: Uint8Array,
  width: number,
  height: number,
  box: { x0: number; y0: number; x1: number; y1: number },
  bg: { bgR: number; bgG: number; bgB: number }
): { fgHex: string; hasSolidBgPill: boolean; bgHex: string } {
  const fgR: number[] = [];
  const fgG: number[] = [];
  const fgB: number[] = [];
  const bx0 = Math.max(0, Math.floor(box.x0));
  const by0 = Math.max(0, Math.floor(box.y0));
  const bx1 = Math.min(width - 1, Math.ceil(box.x1));
  const by1 = Math.min(height - 1, Math.ceil(box.y1));

  for (let y = by0; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      const idx = (y * width + x) * 3;
      const r = rgb[idx];
      const g = rgb[idx + 1];
      const b = rgb[idx + 2];
      if (colorDistSq(r, g, b, bg.bgR, bg.bgG, bg.bgB) > 950) {
        fgR.push(r);
        fgG.push(g);
        fgB.push(b);
      }
    }
  }

  let fgHex = '#ffffff';
  if (fgR.length > 0) {
    fgR.sort((a, b) => a - b);
    fgG.sort((a, b) => a - b);
    fgB.sort((a, b) => a - b);
    const m = Math.floor(fgR.length / 2);
    fgHex = rgbToHex(fgR[m], fgG[m], fgB[m]);
  } else {
    const bgLum = 0.299 * bg.bgR + 0.587 * bg.bgG + 0.114 * bg.bgB;
    fgHex = bgLum >= 140 ? '#0f172a' : '#ffffff';
  }

  const wider = sampleRingStats(
    rgb,
    width,
    height,
    Math.max(0, bx0 - 12),
    Math.max(0, by0 - 10),
    Math.min(width - 1, bx1 + 12),
    Math.min(height - 1, by1 + 10)
  );
  const bgContrastVsOuter = colorDistSq(bg.bgR, bg.bgG, bg.bgB, wider.bgR, wider.bgG, wider.bgB);
  const hasSolidBgPill = bgContrastVsOuter > 1100;

  return {
    fgHex,
    hasSolidBgPill,
    bgHex: rgbToHex(bg.bgR, bg.bgG, bg.bgB),
  };
}

/**
 * Pass 3 & 4: Pixel-accurate ΔE foreground mask + Telea distance-weighted & texture exemplar inpainting.
 * Runs cleanly on isolated text bounding boxes in pure TypeScript without any external AI call.
 */
function inpaintTextBoxesLocal(
  rgb: Uint8Array,
  width: number,
  height: number,
  boxes: Array<{ x0: number; y0: number; x1: number; y1: number }>
): void {
  for (const box of boxes) {
    const pad = 6;
    const rx0 = Math.max(0, Math.floor(box.x0 - pad));
    const ry0 = Math.max(0, Math.floor(box.y0 - pad));
    const rx1 = Math.min(width - 1, Math.ceil(box.x1 + pad));
    const ry1 = Math.min(height - 1, Math.ceil(box.y1 + pad));
    const rw = rx1 - rx0 + 1;
    const rh = ry1 - ry0 + 1;
    if (rw < 8 || rh < 8 || rw * rh > 420_000) continue;

    const ring = sampleRingStats(rgb, width, height, rx0, ry0, rx1, ry1);
    const mask = new Uint8Array(rw * rh); // 1 = masked (needs inpainting)
    const thresholdSq = Math.max(680, Math.min(1850, 680 + ring.bgStdDev * 18));

    // Pass 3a: ΔE color mask inside inner region (keep 2px outer frame known)
    for (let ly = 2; ly < rh - 2; ly++) {
      for (let lx = 2; lx < rw - 2; lx++) {
        const gx = rx0 + lx;
        const gy = ry0 + ly;
        const idx = (gy * width + gx) * 3;
        if (colorDistSq(rgb[idx], rgb[idx + 1], rgb[idx + 2], ring.bgR, ring.bgG, ring.bgB) > thresholdSq) {
          mask[ly * rw + lx] = 1;
        }
      }
    }

    // Pass 3b: Dilate by 2px to capture anti-aliasing halos and drop shadows
    const dilated = new Uint8Array(mask);
    for (let ly = 2; ly < rh - 2; ly++) {
      for (let lx = 2; lx < rw - 2; lx++) {
        if (mask[ly * rw + lx] === 1) {
          for (let dy = -2; dy <= 2; dy++) {
            for (let dx = -2; dx <= 2; dx++) {
              const ny = ly + dy;
              const nx = lx + dx;
              if (ny >= 1 && ny < rh - 1 && nx >= 1 && nx < rw - 1) {
                dilated[ny * rw + nx] = 1;
              }
            }
          }
        }
      }
    }

    // Count masked pixels; skip if almost nothing or >92% solid patch
    let maskedCount = 0;
    for (let i = 0; i < dilated.length; i++) if (dilated[i] === 1) maskedCount++;
    if (maskedCount === 0) continue;

    // Pass 4: Iterative inward boundary peeling (Telea-style distance propagation + texture exemplar blend)
    const known = new Uint8Array(rw * rh);
    for (let i = 0; i < dilated.length; i++) known[i] = dilated[i] === 0 ? 1 : 0;

    const work = new Float32Array(rw * rh * 3);
    for (let ly = 0; ly < rh; ly++) {
      for (let lx = 0; lx < rw; lx++) {
        const gi = ((ry0 + ly) * width + (rx0 + lx)) * 3;
        const wi = (ly * rw + lx) * 3;
        work[wi] = rgb[gi];
        work[wi + 1] = rgb[gi + 1];
        work[wi + 2] = rgb[gi + 2];
      }
    }

    const useTextureBlend = ring.bgStdDev > 13;
    let remaining = maskedCount;
    let maxIters = Math.max(rw, rh);

    while (remaining > 0 && maxIters-- > 0) {
      const frontier: number[] = [];
      for (let ly = 1; ly < rh - 1; ly++) {
        for (let lx = 1; lx < rw - 1; lx++) {
          const p = ly * rw + lx;
          if (known[p] === 1) continue;
          if (
            known[p - 1] === 1 ||
            known[p + 1] === 1 ||
            known[p - rw] === 1 ||
            known[p + rw] === 1
          ) {
            frontier.push(p);
          }
        }
      }
      if (frontier.length === 0) break;

      for (const p of frontier) {
        const lx = p % rw;
        const ly = Math.floor(p / rw);
        let sumW = 0;
        let accR = 0;
        let accG = 0;
        let accB = 0;

        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = lx + dx;
            const ny = ly + dy;
            if (nx < 0 || nx >= rw || ny < 0 || ny >= rh) continue;
            const np = ny * rw + nx;
            if (known[np] !== 1) continue;
            const w = 1 / (dx * dx + dy * dy);
            const nwi = np * 3;
            accR += work[nwi] * w;
            accG += work[nwi + 1] * w;
            accB += work[nwi + 2] * w;
            sumW += w;
          }
        }

        let estR = sumW > 0 ? accR / sumW : ring.bgR;
        let estG = sumW > 0 ? accG / sumW : ring.bgG;
        let estB = sumW > 0 ? accB / sumW : ring.bgB;

        if (useTextureBlend) {
          // Sample coherent clean border pixel aligned along top/bottom edge to preserve subtle grain/marble
          const sampleLy = ly < rh / 2 ? 0 : rh - 1;
          const texIdx = (sampleLy * rw + lx) * 3;
          estR = estR * 0.72 + work[texIdx] * 0.28;
          estG = estG * 0.72 + work[texIdx + 1] * 0.28;
          estB = estB * 0.72 + work[texIdx + 2] * 0.28;
        }

        const wi = p * 3;
        work[wi] = estR;
        work[wi + 1] = estG;
        work[wi + 2] = estB;
      }

      for (const p of frontier) {
        known[p] = 1;
        remaining--;
      }
    }

    // Smooth 1px interior feather pass so boundary transitions vanish
    for (let ly = 2; ly < rh - 2; ly++) {
      for (let lx = 2; lx < rw - 2; lx++) {
        const p = ly * rw + lx;
        if (dilated[p] !== 1) continue;
        const wi = p * 3;
        const gi = ((ry0 + ly) * width + (rx0 + lx)) * 3;
        rgb[gi] = Math.max(0, Math.min(255, Math.round(work[wi])));
        rgb[gi + 1] = Math.max(0, Math.min(255, Math.round(work[wi + 1])));
        rgb[gi + 2] = Math.max(0, Math.min(255, Math.round(work[wi + 2])));
      }
    }
  }
}

/**
 * Fast multi-scale inward Telea/Laplace mask inpainter for removing segmented objects cleanly from the background plate.
 */
function inpaintFullMaskMultiScale(
  rgb: Uint8Array,
  width: number,
  height: number,
  fullMask: Uint8Array
): boolean {
  let hasAny = false;
  for (let i = 0; i < fullMask.length; i++) {
    if (fullMask[i] === 1) {
      hasAny = true;
      break;
    }
  }
  if (!hasAny) return false;

  // Dilate mask by 3px so anti-aliased rims and subtle contact halos vanish cleanly
  const dil = new Uint8Array(fullMask.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (fullMask[y * width + x] !== 1) continue;
      for (let dy = -3; dy <= 3; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -3; dx <= 3; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          dil[ny * width + nx] = 1;
        }
      }
    }
  }

  // Work on a crisp 220px downsampled grid for fast convergence (< 15ms even for giant objects)
  const scale = Math.min(1, 220 / Math.max(width, height));
  const dw = Math.max(32, Math.round(width * scale));
  const dh = Math.max(32, Math.round(height * scale));
  const dKnown = new Uint8Array(dw * dh);
  const dWork = new Float32Array(dw * dh * 3);

  for (let y = 0; y < dh; y++) {
    const sy0 = Math.floor((y / dh) * height);
    const sy1 = Math.min(height - 1, Math.floor(((y + 1) / dh) * height));
    for (let x = 0; x < dw; x++) {
      const sx0 = Math.floor((x / dw) * width);
      const sx1 = Math.min(width - 1, Math.floor(((x + 1) / dw) * width));
      let kCount = 0;
      let accR = 0;
      let accG = 0;
      let accB = 0;
      let total = 0;
      for (let sy = sy0; sy <= sy1; sy++) {
        for (let sx = sx0; sx <= sx1; sx++) {
          total++;
          const sp = sy * width + sx;
          if (dil[sp] === 0) {
            kCount++;
            accR += rgb[sp * 3];
            accG += rgb[sp * 3 + 1];
            accB += rgb[sp * 3 + 2];
          }
        }
      }
      const dp = y * dw + x;
      if (kCount > 0 && kCount >= total * 0.65) {
        dKnown[dp] = 1;
        dWork[dp * 3] = accR / kCount;
        dWork[dp * 3 + 1] = accG / kCount;
        dWork[dp * 3 + 2] = accB / kCount;
      }
    }
  }

  let remaining = 0;
  for (let i = 0; i < dKnown.length; i++) if (dKnown[i] === 0) remaining++;
  let guard = dw + dh + 16;
  while (remaining > 0 && guard-- > 0) {
    const frontier: number[] = [];
    for (let y = 0; y < dh; y++) {
      for (let x = 0; x < dw; x++) {
        const p = y * dw + x;
        if (dKnown[p] === 1) continue;
        if (
          (x > 0 && dKnown[p - 1] === 1) ||
          (x + 1 < dw && dKnown[p + 1] === 1) ||
          (y > 0 && dKnown[p - dw] === 1) ||
          (y + 1 < dh && dKnown[p + dw] === 1)
        ) {
          frontier.push(p);
        }
      }
    }
    if (frontier.length === 0) break;
    for (const p of frontier) {
      const lx = p % dw;
      const ly = Math.floor(p / dw);
      let sumW = 0;
      let accR = 0;
      let accG = 0;
      let accB = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const ny = ly + dy;
        if (ny < 0 || ny >= dh) continue;
        for (let dx = -2; dx <= 2; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = lx + dx;
          if (nx < 0 || nx >= dw) continue;
          const np = ny * dw + nx;
          if (dKnown[np] !== 1) continue;
          const w = 1 / (dx * dx + dy * dy);
          accR += dWork[np * 3] * w;
          accG += dWork[np * 3 + 1] * w;
          accB += dWork[np * 3 + 2] * w;
          sumW += w;
        }
      }
      if (sumW > 0) {
        dWork[p * 3] = accR / sumW;
        dWork[p * 3 + 1] = accG / sumW;
        dWork[p * 3 + 2] = accB / sumW;
      }
    }
    for (const p of frontier) {
      dKnown[p] = 1;
      remaining--;
    }
  }

  // Smooth the inpainted grid with 3 gentle harmonic relaxation sweeps for seamless studio gradients
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 1; y < dh - 1; y++) {
      for (let x = 1; x < dw - 1; x++) {
        const p = y * dw + x;
        if (dKnown[p] !== 1) continue;
        // Skip pixels that were originally outside the mask
        const origX = Math.min(width - 1, Math.floor((x / dw) * width));
        const origY = Math.min(height - 1, Math.floor((y / dh) * height));
        if (dil[origY * width + origX] === 0) continue;
        const pL = (p - 1) * 3;
        const pR = (p + 1) * 3;
        const pU = (p - dw) * 3;
        const pD = (p + dw) * 3;
        dWork[p * 3] = (dWork[pL] + dWork[pR] + dWork[pU] + dWork[pD]) * 0.25;
        dWork[p * 3 + 1] = (dWork[pL + 1] + dWork[pR + 1] + dWork[pU + 1] + dWork[pD + 1]) * 0.25;
        dWork[p * 3 + 2] = (dWork[pL + 2] + dWork[pR + 2] + dWork[pU + 2] + dWork[pD + 2]) * 0.25;
      }
    }
  }

  // Bilinearly upsample reconstructed background back onto masked full-res pixels
  for (let y = 0; y < height; y++) {
    const fy = (y / Math.max(1, height - 1)) * (dh - 1);
    const y0 = Math.floor(fy);
    const y1 = Math.min(dh - 1, y0 + 1);
    const ty = fy - y0;
    for (let x = 0; x < width; x++) {
      const sp = y * width + x;
      if (dil[sp] !== 1) continue;
      const fx = (x / Math.max(1, width - 1)) * (dw - 1);
      const x0 = Math.floor(fx);
      const x1 = Math.min(dw - 1, x0 + 1);
      const tx = fx - x0;
      const w00 = (1 - tx) * (1 - ty);
      const w10 = tx * (1 - ty);
      const w01 = (1 - tx) * ty;
      const w11 = tx * ty;
      const i00 = (y0 * dw + x0) * 3;
      const i10 = (y0 * dw + x1) * 3;
      const i01 = (y1 * dw + x0) * 3;
      const i11 = (y1 * dw + x1) * 3;
      rgb[sp * 3] = Math.max(0, Math.min(255, Math.round(dWork[i00] * w00 + dWork[i10] * w10 + dWork[i01] * w01 + dWork[i11] * w11)));
      rgb[sp * 3 + 1] = Math.max(0, Math.min(255, Math.round(dWork[i00 + 1] * w00 + dWork[i10 + 1] * w10 + dWork[i01 + 1] * w01 + dWork[i11 + 1] * w11)));
      rgb[sp * 3 + 2] = Math.max(0, Math.min(255, Math.round(dWork[i00 + 2] * w00 + dWork[i10 + 2] * w10 + dWork[i01 + 2] * w01 + dWork[i11 + 2] * w11)));
    }
  }
  return true;
}

interface SegmentedObjectLayerResult {
  objectLayers: StudioEditableLayer[];
  extractedPixelBoxes: Array<{ x0: number; y0: number; x1: number; y1: number }>;
  plateCleaned: boolean;
  isCleanSeparableBg: boolean;
  bgMaskFullRes?: Uint8Array;
  extractedBgColors?: string[];
}

/**
 * Pass 2B: Pure local morphological foreground segmentation + color-coherent watershed separation.
 * Extracts distinct objects (pedestals, phones, bottles, badges, graphics) as movable/rotatable transparent PNG sprites
 * and cleanly inpaints them off the background plate.
 */
async function segmentForegroundObjectsLocal(
  rgb: Uint8Array,
  width: number,
  height: number,
  excludeBoxes: Array<{ x0: number; y0: number; x1: number; y1: number }>,
  screenBoxPct?: { xPct: number; yPct: number; wPct: number; hPct: number } | null
): Promise<SegmentedObjectLayerResult> {
  const maxGridSide = 360;
  const scale = Math.min(1, maxGridSide / Math.max(width, height));
  const sw = Math.max(64, Math.round(width * scale));
  const sh = Math.max(64, Math.round(height * scale));
  const N = sw * sh;

  const sRgb = new Uint8Array(N * 3);
  const sLum = new Float32Array(N);
  const sLab = new Float32Array(N * 3);
  for (let y = 0; y < sh; y++) {
    const sy = Math.min(height - 1, Math.floor((y / sh) * height));
    for (let x = 0; x < sw; x++) {
      const sx = Math.min(width - 1, Math.floor((x / sw) * width));
      const si = (sy * width + sx) * 3;
      const p = y * sw + x;
      const di = p * 3;
      const r = rgb[si];
      const g = rgb[si + 1];
      const b = rgb[si + 2];
      sRgb[di] = r;
      sRgb[di + 1] = g;
      sRgb[di + 2] = b;
      sLum[p] = 0.299 * r + 0.587 * g + 0.114 * b;
      const [L, A, B] = rgbToLabFast(r, g, b);
      sLab[di] = L;
      sLab[di + 1] = A;
      sLab[di + 2] = B;
    }
  }

  // Sobel edge magnitude across the grid for sharp boundary enforcement & anti-junk filtering
  const edgeMag = new Float32Array(N);
  for (let y = 1; y < sh - 1; y++) {
    for (let x = 1; x < sw - 1; x++) {
      const p = y * sw + x;
      const gx =
        -sLum[p - sw - 1] +
        sLum[p - sw + 1] -
        2 * sLum[p - 1] +
        2 * sLum[p + 1] -
        sLum[p + sw - 1] +
        sLum[p + sw + 1];
      const gy =
        -sLum[p - sw - 1] -
        2 * sLum[p - sw] -
        sLum[p - sw + 1] +
        sLum[p + sw - 1] +
        2 * sLum[p + sw] +
        sLum[p + sw + 1];
      edgeMag[p] = Math.min(255, Math.sqrt(gx * gx + gy * gy) * 0.25);
    }
  }

  // Optional local neural hero salience map (fails safe to null if constrained RAM / timeout)
  const neuralMask = await tryRunImglySubjectMask(rgb, width, height, sw, sh);

  // 1) Estimate border stats via dominant color clustering (robust against banners/cards touching edges)
  const borderPixels: Array<{ r: number; g: number; b: number; y: number }> = [];
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      if (x < 3 || x >= sw - 3 || y < 3 || y >= sh - 3) {
        const di = (y * sw + x) * 3;
        borderPixels.push({ r: sRgb[di], g: sRgb[di + 1], b: sRgb[di + 2], y });
      }
    }
  }
  const clusterBorderColors = (pixels: Array<{ r: number; g: number; b: number }>) => {
    const bins = new Map<string, { sumR: number; sumG: number; sumB: number; count: number }>();
    for (const px of pixels) {
      const qr = Math.round(px.r / 8) * 8;
      const qg = Math.round(px.g / 8) * 8;
      const qb = Math.round(px.b / 8) * 8;
      const key = `${qr}_${qg}_${qb}`;
      const existing = bins.get(key);
      if (existing) {
        existing.sumR += px.r;
        existing.sumG += px.g;
        existing.sumB += px.b;
        existing.count++;
      } else {
        bins.set(key, { sumR: px.r, sumG: px.g, sumB: px.b, count: 1 });
      }
    }
    const sorted = Array.from(bins.values()).sort((a, b) => b.count - a.count);
    const topBin = sorted[0];
    if (!topBin) return { r: 128, g: 128, b: 128, ratio: 0, spread: 999 };
    const topR = topBin.sumR / topBin.count;
    const topG = topBin.sumG / topBin.count;
    const topB = topBin.sumB / topBin.count;
    let cR = 0;
    let cG = 0;
    let cB = 0;
    let cCnt = 0;
    let maxDist = 0;
    for (const px of pixels) {
      const dist = Math.sqrt(colorDistSq(px.r, px.g, px.b, topR, topG, topB));
      if (dist <= 20) {
        cR += px.r;
        cG += px.g;
        cB += px.b;
        cCnt++;
        if (dist > maxDist) maxDist = dist;
      }
    }
    return {
      r: cCnt > 0 ? cR / cCnt : topR,
      g: cCnt > 0 ? cG / cCnt : topG,
      b: cCnt > 0 ? cB / cCnt : topB,
      ratio: cCnt / Math.max(1, pixels.length),
      spread: maxDist,
    };
  };

  const domBorder = clusterBorderColors(borderPixels);
  const globBgR = domBorder.r;
  const globBgG = domBorder.g;
  const globBgB = domBorder.b;
  const [globBgL, globBgA, globBgB_lab] = rgbToLabFast(globBgR, globBgG, globBgB);

  const topStrip = borderPixels.filter((p) => p.y < Math.max(3, Math.floor(sh * 0.06)));
  const botStrip = borderPixels.filter((p) => p.y >= sh - Math.max(3, Math.floor(sh * 0.06)));
  const topDom = clusterBorderColors(topStrip.length > 0 ? topStrip : borderPixels);
  const botDom = clusterBorderColors(botStrip.length > 0 ? botStrip : borderPixels);

  let cleanBorderCount = 0;
  for (const px of borderPixels) {
    const d = Math.sqrt(colorDistSq(px.r, px.g, px.b, globBgR, globBgG, globBgB));
    if (d < 46) cleanBorderCount++;
  }
  const topBotDiff = Math.sqrt(colorDistSq(topDom.r, topDom.g, topDom.b, botDom.r, botDom.g, botDom.b));
  const isPureSolidBg =
    domBorder.ratio >= 0.36 &&
    domBorder.spread <= 12 &&
    (topBotDiff <= 14 || topDom.ratio >= 0.55 || botDom.ratio >= 0.55);
  const isStudioBackdrop =
    isPureSolidBg ||
    cleanBorderCount / Math.max(1, borderPixels.length) >= 0.34 ||
    (topDom.ratio >= 0.45 && botDom.ratio >= 0.45);

  // 2) Fast SLIC Superpixels (~440 compact Lab+XY cells) so solid shapes are NEVER hollowed out
  const spStep = Math.max(8, Math.round(Math.sqrt(N / 440)));
  interface SuperpixelSeed {
    x: number;
    y: number;
    L: number;
    A: number;
    B: number;
  }
  const spSeeds: SuperpixelSeed[] = [];
  for (let cy = Math.floor(spStep * 0.5); cy < sh; cy += spStep) {
    for (let cx = Math.floor(spStep * 0.5); cx < sw; cx += spStep) {
      // Perturb seed 1px to lowest edge magnitude in 3x3 neighborhood
      let bestX = cx;
      let bestY = cy;
      let bestE = Infinity;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = Math.max(0, Math.min(sh - 1, cy + dy));
        for (let dx = -1; dx <= 1; dx++) {
          const xx = Math.max(0, Math.min(sw - 1, cx + dx));
          const e = edgeMag[yy * sw + xx];
          if (e < bestE) {
            bestE = e;
            bestX = xx;
            bestY = yy;
          }
        }
      }
      const p3 = (bestY * sw + bestX) * 3;
      spSeeds.push({
        x: bestX,
        y: bestY,
        L: sLab[p3],
        A: sLab[p3 + 1],
        B: sLab[p3 + 2],
      });
    }
  }

  const spLabel = new Int32Array(N).fill(-1);
  const spDist = new Float32Array(N);
  const K = spSeeds.length;
  const spatialWeight = 220 / Math.max(1, spStep * spStep);

  for (let iter = 0; iter < 4; iter++) {
    spDist.fill(Infinity);
    const searchRad = Math.ceil(spStep * 1.45);
    for (let k = 0; k < K; k++) {
      const seed = spSeeds[k];
      const y0 = Math.max(0, Math.floor(seed.y - searchRad));
      const y1 = Math.min(sh - 1, Math.ceil(seed.y + searchRad));
      const x0 = Math.max(0, Math.floor(seed.x - searchRad));
      const x1 = Math.min(sw - 1, Math.ceil(seed.x + searchRad));
      for (let y = y0; y <= y1; y++) {
        const dy = y - seed.y;
        const dy2 = dy * dy;
        for (let x = x0; x <= x1; x++) {
          const dx = x - seed.x;
          const p = y * sw + x;
          const p3 = p * 3;
          const dL = sLab[p3] - seed.L;
          const dA = sLab[p3 + 1] - seed.A;
          const dB = sLab[p3 + 2] - seed.B;
          const d = dL * dL + dA * dA + dB * dB + (dx * dx + dy2) * spatialWeight;
          if (d < spDist[p]) {
            spDist[p] = d;
            spLabel[p] = k;
          }
        }
      }
    }
    // Recompute SLIC cluster centers
    const accL = new Float64Array(K);
    const accA = new Float64Array(K);
    const accB = new Float64Array(K);
    const accX = new Float64Array(K);
    const accY = new Float64Array(K);
    const accCnt = new Int32Array(K);
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        const p = y * sw + x;
        const k = spLabel[p];
        if (k < 0) continue;
        const p3 = p * 3;
        accL[k] += sLab[p3];
        accA[k] += sLab[p3 + 1];
        accB[k] += sLab[p3 + 2];
        accX[k] += x;
        accY[k] += y;
        accCnt[k]++;
      }
    }
    for (let k = 0; k < K; k++) {
      if (accCnt[k] > 0) {
        spSeeds[k].L = accL[k] / accCnt[k];
        spSeeds[k].A = accA[k] / accCnt[k];
        spSeeds[k].B = accB[k] / accCnt[k];
        spSeeds[k].x = accX[k] / accCnt[k];
        spSeeds[k].y = accY[k] / accCnt[k];
      }
    }
  }

  // Assign any rare orphan pixels to nearest neighbor superpixel
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const p = y * sw + x;
      if (spLabel[p] >= 0) continue;
      if (x > 0 && spLabel[p - 1] >= 0) spLabel[p] = spLabel[p - 1];
      else if (y > 0 && spLabel[p - sw] >= 0) spLabel[p] = spLabel[p - sw];
      else spLabel[p] = 0;
    }
  }

  // Compute per-superpixel statistics & adjacency graph with boundary Sobel edge magnitude
  interface SpNode {
    area: number;
    sumR: number;
    sumG: number;
    sumB: number;
    sumL: number;
    sumA: number;
    sumB_lab: number;
    sumNeural: number;
    borderPx: number;
    cx: number;
    cy: number;
    adjEdgeSum: Map<number, number>;
    adjBorderLen: Map<number, number>;
  }
  const spNodes: SpNode[] = Array.from({ length: K }, () => ({
    area: 0,
    sumR: 0,
    sumG: 0,
    sumB: 0,
    sumL: 0,
    sumA: 0,
    sumB_lab: 0,
    sumNeural: 0,
    borderPx: 0,
    cx: 0,
    cy: 0,
    adjEdgeSum: new Map(),
    adjBorderLen: new Map(),
  }));

  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const p = y * sw + x;
      const k = spLabel[p];
      const node = spNodes[k];
      const p3 = p * 3;
      node.area++;
      node.sumR += sRgb[p3];
      node.sumG += sRgb[p3 + 1];
      node.sumB += sRgb[p3 + 2];
      node.sumL += sLab[p3];
      node.sumA += sLab[p3 + 1];
      node.sumB_lab += sLab[p3 + 2];
      if (neuralMask) node.sumNeural += neuralMask[p];
      node.cx += x;
      node.cy += y;
      if (x <= 1 || x >= sw - 2 || y <= 1 || y >= sh - 2) {
        node.borderPx++;
      }
      if (x + 1 < sw) {
        const kR = spLabel[p + 1];
        if (kR !== k) {
          const e = Math.max(edgeMag[p], edgeMag[p + 1]);
          node.adjEdgeSum.set(kR, (node.adjEdgeSum.get(kR) || 0) + e);
          node.adjBorderLen.set(kR, (node.adjBorderLen.get(kR) || 0) + 1);
          spNodes[kR].adjEdgeSum.set(k, (spNodes[kR].adjEdgeSum.get(k) || 0) + e);
          spNodes[kR].adjBorderLen.set(k, (spNodes[kR].adjBorderLen.get(k) || 0) + 1);
        }
      }
      if (y + 1 < sh) {
        const kD = spLabel[p + sw];
        if (kD !== k) {
          const e = Math.max(edgeMag[p], edgeMag[p + sw]);
          node.adjEdgeSum.set(kD, (node.adjEdgeSum.get(kD) || 0) + e);
          node.adjBorderLen.set(kD, (node.adjBorderLen.get(kD) || 0) + 1);
          spNodes[kD].adjEdgeSum.set(k, (spNodes[kD].adjEdgeSum.get(k) || 0) + e);
          spNodes[kD].adjBorderLen.set(k, (spNodes[kD].adjBorderLen.get(k) || 0) + 1);
        }
      }
    }
  }

  // Edge-Barrier Superpixel Background Graph Flood: handles two-tone wall+floor, gradients, & solid interiors
  const isBgSp = new Uint8Array(K);
  const bgSeedRef = new Int32Array(K).fill(-1);
  const spQueue: number[] = [];

  for (let k = 0; k < K; k++) {
    const node = spNodes[k];
    if (node.area === 0 || node.borderPx === 0) continue;
    const meanNeural = neuralMask ? node.sumNeural / node.area : 0;
    const cxPct = (node.cx / node.area / sw) * 100;
    const cyPct = (node.cy / node.area / sh) * 100;
    const insideScreen = Boolean(
      screenBoxPct &&
        cxPct >= screenBoxPct.xPct &&
        cxPct <= screenBoxPct.xPct + screenBoxPct.wPct &&
        cyPct >= screenBoxPct.yPct &&
        cyPct <= screenBoxPct.yPct + screenBoxPct.hPct
    );
    if (meanNeural >= 0.45 || insideScreen) continue;

    // Do NOT treat a high-contrast pedestal, button, or graphic shape touching the border as background!
    const mR = node.sumR / Math.max(1, node.area);
    const mG = node.sumG / Math.max(1, node.area);
    const mB = node.sumB / Math.max(1, node.area);
    const distToGlobBg = colorDistSq(mR, mG, mB, globBgR, globBgG, globBgB);
    if (isPureSolidBg) {
      if (distToGlobBg > 225) {
        continue;
      }
    } else if (distToGlobBg > 720 && node.borderPx < node.area * 0.55) {
      continue;
    }

    isBgSp[k] = 1;
    bgSeedRef[k] = k;
    spQueue.push(k);
  }

  let spHead = 0;
  while (spHead < spQueue.length) {
    const curK = spQueue[spHead++];
    const cur = spNodes[curK];
    const seedNode = spNodes[bgSeedRef[curK] >= 0 ? bgSeedRef[curK] : curK];
    const curL = cur.sumL / cur.area;
    const curA = cur.sumA / cur.area;
    const curB = cur.sumB_lab / cur.area;
    const sL = seedNode.sumL / seedNode.area;
    const sA = seedNode.sumA / seedNode.area;
    const sB = seedNode.sumB_lab / seedNode.area;

    for (const [nbK, len] of cur.adjBorderLen.entries()) {
      if (isBgSp[nbK] === 1) continue;
      const nb = spNodes[nbK];
      if (nb.area === 0) continue;
      const nbNeural = neuralMask ? nb.sumNeural / nb.area : 0;
      if (nbNeural >= 0.56) continue;

      const meanBoundaryEdge = (cur.adjEdgeSum.get(nbK) || 0) / Math.max(1, len);
      const nbL = nb.sumL / nb.area;
      const nbA = nb.sumA / nb.area;
      const nbB = nb.sumB_lab / nb.area;
      const stepDeltaE = Math.sqrt((curL - nbL) ** 2 + (curA - nbA) ** 2 + (curB - nbB) ** 2);
      const seedDeltaE = Math.sqrt((sL - nbL) ** 2 + (sA - nbA) ** 2 + (sB - nbB) ** 2);

      if (isPureSolidBg) {
        const nbR = nb.sumR / nb.area;
        const nbG = nb.sumG / nb.area;
        const nbB_rgb = nb.sumB / nb.area;
        const globDeltaE = Math.sqrt((globBgL - nbL) ** 2 + (globBgA - nbA) ** 2 + (globBgB_lab - nbB) ** 2);
        const globRgbDist = Math.sqrt(colorDistSq(nbR, nbG, nbB_rgb, globBgR, globBgG, globBgB));
        // On a solid studio plate, stay strictly inside the solid background color & never swallow pastel/white cards!
        if (meanBoundaryEdge >= 3.5 || stepDeltaE >= 1.8 || globDeltaE >= 2.4 || globRgbDist >= 6.0) {
          continue;
        }
      } else {
        // Strong Sobel boundary contour stops the background flood dead in its tracks!
        if (meanBoundaryEdge >= 22) continue;
        // Smooth continuous gradient OR same color family within Lab ΔE tolerance
        const smoothGrad = stepDeltaE < 6.0 && meanBoundaryEdge < 9.5 && nbNeural < 0.34;
        if (!smoothGrad && (stepDeltaE >= 12.0 || seedDeltaE >= 24)) continue;
      }

      isBgSp[nbK] = 1;
      bgSeedRef[nbK] = bgSeedRef[curK];
      spQueue.push(nbK);
    }
  }

  // Also absorb soft monotone floor drop shadows adjacent to background into the clean plate (extracted into Multiply Shadow Map!)
  if (isStudioBackdrop) {
    let changed = true;
    let shadowPasses = 2;
    while (changed && shadowPasses-- > 0) {
      changed = false;
      for (let k = 0; k < K; k++) {
        if (isBgSp[k] === 1) continue;
        const sp = spNodes[k];
        if (sp.area === 0) continue;
        if (neuralMask && sp.sumNeural / sp.area >= 0.34) continue;
        const mR = sp.sumR / sp.area;
        const mG = sp.sumG / sp.area;
        const mB = sp.sumB / sp.area;
        const mLum = 0.299 * mR + 0.587 * mG + 0.114 * mB;
        let bgNbrWeight = 0;
        let maxEdge = 0;
        let bgR = 0;
        let bgG = 0;
        let bgB = 0;
        let bgTotalArea = 0;
        for (const [nbK, len] of sp.adjBorderLen.entries()) {
          if (isBgSp[nbK] !== 1) continue;
          const nb = spNodes[nbK];
          bgNbrWeight += len;
          maxEdge = Math.max(maxEdge, (sp.adjEdgeSum.get(nbK) || 0) / Math.max(1, len));
          bgR += nb.sumR;
          bgG += nb.sumG;
          bgB += nb.sumB;
          bgTotalArea += nb.area;
        }
        if (bgNbrWeight === 0 || bgTotalArea === 0) continue;
        const refR = bgR / bgTotalArea;
        const refG = bgG / bgTotalArea;
        const refB = bgB / bgTotalArea;
        const refLum = 0.299 * refR + 0.587 * refG + 0.114 * refB;
        const [, spA, spB_lab] = rgbToLabFast(mR, mG, mB);
        const [, refA, refB_lab] = rgbToLabFast(refR, refG, refB);
        const shadowChromaShift = Math.hypot(spA - refA, spB_lab - refB_lab);
        const maxShadowEdge = isPureSolidBg ? 7.5 : 17;
        const maxLumRatio = isPureSolidBg ? 0.89 : 0.92;
        const maxShadowChroma = isPureSolidBg ? 7.5 : 14;
        if (
          maxEdge < maxShadowEdge &&
          refLum > 55 &&
          mLum < refLum * maxLumRatio &&
          mLum > refLum * 0.42 &&
          shadowChromaShift < maxShadowChroma
        ) {
          isBgSp[k] = 1;
          changed = true;
        }
      }
    }
  }

  // 3) Build pixel-accurate rawFg from non-background superpixels + crisp local graphic/neural rescue
  const rawFg = new Uint8Array(N);
  for (let p = 0; p < N; p++) {
    const k = spLabel[p];
    if (isBgSp[k] !== 1) {
      rawFg[p] = 1;
    } else if (neuralMask && neuralMask[p] >= 0.65) {
      rawFg[p] = 1;
    }
  }

  // Catch crisp tiny isolated graphic badges/icons inside a larger background superpixel via local Lab contrast + edgeMag
  for (let y = 2; y < sh - 2; y++) {
    for (let x = 2; x < sw - 2; x++) {
      const p = y * sw + x;
      if (rawFg[p] === 1) continue;
      if (edgeMag[p] < 28) continue;
      const k = spLabel[p];
      const sp = spNodes[k];
      if (sp.area === 0) continue;
      const p3 = p * 3;
      const dE = Math.sqrt(
        (sLab[p3] - sp.sumL / sp.area) ** 2 +
          (sLab[p3 + 1] - sp.sumA / sp.area) ** 2 +
          (sLab[p3 + 2] - sp.sumB_lab / sp.area) ** 2
      );
      if (dE >= 18) {
        rawFg[p] = 1;
      }
    }
  }

  // Exclude small isolated upright OCR text boxes directly on backdrop (without destroying underlying solid pedestals/cards)
  for (const box of excludeBoxes) {
    const bx0 = Math.max(0, Math.floor((box.x0 / width) * sw) - 1);
    const by0 = Math.max(0, Math.floor((box.y0 / height) * sh) - 1);
    const bx1 = Math.min(sw - 1, Math.ceil((box.x1 / width) * sw) + 1);
    const by1 = Math.min(sh - 1, Math.ceil((box.y1 / height) * sh) + 1);
    const boxPixelArea = (bx1 - bx0 + 1) * (by1 - by0 + 1);
    // If the box is large relative to the screen (like a major title or headline covering a pedestal), don't wipe it out blindly
    const isTinyLabel = boxPixelArea <= N * 0.035;

    for (let y = by0; y <= by1; y++) {
      for (let x = bx0; x <= bx1; x++) {
        const p = y * sw + x;
        const k = spLabel[p];
        const isSolidFgSp = k >= 0 && isBgSp[k] !== 1 && spNodes[k].area >= 18;
        // Keep underlying solid pedestals, CTA button pills, and 3D stands intact
        if (isSolidFgSp && !isTinyLabel) continue;
        rawFg[p] = 0;
      }
    }
  }

  // 3x3 majority smoothing (erode 1px speckles, close crisp pinholes)
  const fgMask = new Uint8Array(N);
  for (let y = 1; y < sh - 1; y++) {
    for (let x = 1; x < sw - 1; x++) {
      let c = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          c += rawFg[(y + dy) * sw + (x + dx)];
        }
      }
      const p = y * sw + x;
      fgMask[p] = rawFg[p] === 1 ? (c >= 4 ? 1 : 0) : c >= 7 ? 1 : 0;
    }
  }

  // 4) Color-coherent sub-region growing + edge-aware touching-object separation
  const subId = new Int32Array(N).fill(-1);
  interface SubRegion {
    id: number;
    area: number;
    sumR: number;
    sumG: number;
    sumB: number;
    perim: number;
    edgePixelCnt: number;
    outerBorderContacts: number;
    sumEdge: number;
    outerSumR: number;
    outerSumG: number;
    outerSumB: number;
    outerCnt: number;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    neighbors: Map<number, number>;
  }
  const regions: SubRegion[] = [];
  const queue = new Int32Array(N);

  for (let start = 0; start < N; start++) {
    if (fgMask[start] !== 1 || subId[start] !== -1) continue;
    const rid = regions.length;
    let qh = 0;
    let qt = 0;
    queue[qt++] = start;
    subId[start] = rid;
    const seedR = sRgb[start * 3];
    const seedG = sRgb[start * 3 + 1];
    const seedB = sRgb[start * 3 + 2];

    let area = 0;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let minX = sw;
    let minY = sh;
    let maxX = 0;
    let maxY = 0;

    while (qh < qt) {
      const cur = queue[qh++];
      const cx = cur % sw;
      const cy = Math.floor(cur / sw);
      const ci = cur * 3;
      area++;
      sumR += sRgb[ci];
      sumG += sRgb[ci + 1];
      sumB += sRgb[ci + 2];
      if (cx < minX) minX = cx;
      if (cy < minY) minY = cy;
      if (cx > maxX) maxX = cx;
      if (cy > maxY) maxY = cy;

      const curLum = sLum[cur];
      const nCoords = [
        cx > 0 ? cur - 1 : -1,
        cx + 1 < sw ? cur + 1 : -1,
        cy > 0 ? cur - sw : -1,
        cy + 1 < sh ? cur + sw : -1,
      ];
      for (const nb of nCoords) {
        if (nb < 0 || fgMask[nb] !== 1 || subId[nb] !== -1) continue;
        if (!isStudioBackdrop && edgeMag[nb] >= 48) continue;
        const ni = nb * 3;
        const stepDist = colorDistSq(sRgb[ci], sRgb[ci + 1], sRgb[ci + 2], sRgb[ni], sRgb[ni + 1], sRgb[ni + 2]);
        if (isStudioBackdrop && edgeMag[nb] >= 52 && stepDist > 140) continue;
        const nbLum = sLum[nb];
        if (Math.abs(curLum - nbLum) > 22) continue;
        if (stepDist > 380) continue;
        if (colorDistSq(seedR, seedG, seedB, sRgb[ni], sRgb[ni + 1], sRgb[ni + 2]) > 1450) continue;
        subId[nb] = rid;
        queue[qt++] = nb;
      }
    }

    regions.push({
      id: rid,
      area,
      sumR,
      sumG,
      sumB,
      perim: 0,
      edgePixelCnt: 0,
      outerBorderContacts: 0,
      sumEdge: 0,
      outerSumR: 0,
      outerSumG: 0,
      outerSumB: 0,
      outerCnt: 0,
      minX,
      minY,
      maxX,
      maxY,
      neighbors: new Map(),
    });
  }

  const buildBackgroundSeparationOutput = (
    combinedFgMask?: Uint8Array
  ): {
    isCleanSeparableBg: boolean;
    bgMaskFullRes?: Uint8Array;
    extractedBgColors?: string[];
  } => {
    let bgAreaGrid = 0;
    for (let k = 0; k < K; k++) {
      if (isBgSp[k] === 1) bgAreaGrid += spNodes[k].area;
    }
    const bgGridRatio = bgAreaGrid / Math.max(1, N);
    if (!isStudioBackdrop || (!isPureSolidBg && bgGridRatio < 0.14)) {
      return { isCleanSeparableBg: false };
    }

    const toHex = (r: number, g: number, b: number) =>
      `#${[r, g, b]
        .map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0'))
        .join('')}`;

    // Compute accurate top & bottom background hexes directly from background superpixels
    let topR = 0,
      topG = 0,
      topB = 0,
      topW = 0;
    let botR = 0,
      botG = 0,
      botB = 0,
      botW = 0;
    for (let k = 0; k < K; k++) {
      if (isBgSp[k] !== 1 || spNodes[k].area === 0) continue;
      const sp = spNodes[k];
      const cyNorm = sp.cy / sp.area / sh;
      if (cyNorm <= 0.38) {
        topR += sp.sumR;
        topG += sp.sumG;
        topB += sp.sumB;
        topW += sp.area;
      }
      if (cyNorm >= 0.62) {
        botR += sp.sumR;
        botG += sp.sumG;
        botB += sp.sumB;
        botW += sp.area;
      }
    }
    const topHex =
      topW > 0
        ? toHex(topR / topW, topG / topW, topB / topW)
        : toHex(topDom.r, topDom.g, topDom.b);
    const botHex =
      botW > 0
        ? toHex(botR / botW, botG / botW, botB / botW)
        : toHex(botDom.r, botDom.g, botDom.b);
    const topBotHexDist = Math.sqrt(
      colorDistSq(
        topW > 0 ? topR / topW : topDom.r,
        topW > 0 ? topG / topW : topDom.g,
        topW > 0 ? topB / topW : topDom.b,
        botW > 0 ? botR / botW : botDom.r,
        botW > 0 ? botG / botW : botDom.g,
        botW > 0 ? botB / botW : botDom.b
      )
    );
    const extractedBgColors = topBotHexDist <= 10 ? [topHex] : [topHex, botHex];

    const bgMaskFullRes = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
      const fy = (y / Math.max(1, height - 1)) * (sh - 1);
      const sy0 = Math.floor(fy);
      const sy1 = Math.min(sh - 1, sy0 + 1);
      const ty = fy - sy0;
      for (let x = 0; x < width; x++) {
        const gp = y * width + x;
        if (combinedFgMask && combinedFgMask[gp] === 1) {
          bgMaskFullRes[gp] = 1;
          continue;
        }
        const fx = (x / Math.max(1, width - 1)) * (sw - 1);
        const sx0 = Math.floor(fx);
        const sx1 = Math.min(sw - 1, sx0 + 1);
        const tx = fx - sx0;
        const b00 = isBgSp[spLabel[sy0 * sw + sx0]] === 1 ? 1 : 0;
        const b10 = isBgSp[spLabel[sy0 * sw + sx1]] === 1 ? 1 : 0;
        const b01 = isBgSp[spLabel[sy1 * sw + sx0]] === 1 ? 1 : 0;
        const b11 = isBgSp[spLabel[sy1 * sw + sx1]] === 1 ? 1 : 0;
        const cov =
          b00 * (1 - tx) * (1 - ty) +
          b10 * tx * (1 - ty) +
          b01 * (1 - tx) * ty +
          b11 * tx * ty;
        if (cov >= 0.55) {
          if (isPureSolidBg) {
            const gi = gp * 3;
            const dGlob = colorDistSq(rgb[gi], rgb[gi + 1], rgb[gi + 2], globBgR, globBgG, globBgB);
            if (dGlob <= 16 * 16) {
              bgMaskFullRes[gp] = 1;
            }
          } else {
            bgMaskFullRes[gp] = 1;
          }
        }
      }
    }
    return {
      isCleanSeparableBg: true,
      bgMaskFullRes,
      extractedBgColors,
    };
  };

  if (regions.length === 0) {
    const bgSep = buildBackgroundSeparationOutput();
    return {
      objectLayers: [],
      extractedPixelBoxes: [],
      plateCleaned: bgSep.isCleanSeparableBg,
      isCleanSeparableBg: bgSep.isCleanSeparableBg,
      bgMaskFullRes: bgSep.bgMaskFullRes,
      extractedBgColors: bgSep.extractedBgColors,
    };
  }

  // Count perimeters, edge crispness, immediate outer color ring, and neighbor adjacency
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const p = y * sw + x;
      const rA = subId[p];
      if (rA < 0) continue;
      const regA = regions[rA];
      const dirs = [
        x > 0 ? p - 1 : -1,
        x + 1 < sw ? p + 1 : -1,
        y > 0 ? p - sw : -1,
        y + 1 < sh ? p + sw : -1,
      ];
      let touchesOther = false;
      for (const nb of dirs) {
        const rB = nb >= 0 ? subId[nb] : -1;
        if (rB !== rA) {
          touchesOther = true;
          regA.perim++;
          if (rB >= 0) {
            regA.neighbors.set(rB, (regA.neighbors.get(rB) || 0) + 1);
          } else if (nb >= 0) {
            const ni = nb * 3;
            regA.outerSumR += sRgb[ni];
            regA.outerSumG += sRgb[ni + 1];
            regA.outerSumB += sRgb[ni + 2];
            regA.outerCnt++;
          } else {
            regA.outerBorderContacts++;
          }
        }
      }
      if (touchesOther) {
        regA.edgePixelCnt++;
        regA.sumEdge += edgeMag[p];
      }
    }
  }

  // Iterative Union-Find merging of enclosed labels, tiny fragments, and same-object shaded faces
  const parent = regions.map((_, i) => i);
  const findRoot = (x: number): number => {
    let r = x;
    while (parent[r] !== r) r = parent[r];
    let c = x;
    while (c !== r) {
      const nxt = parent[c];
      parent[c] = r;
      c = nxt;
    }
    return r;
  };

  for (let pass = 0; pass < 5; pass++) {
    let mergedAny = false;
    const activeIds = Array.from(new Set(regions.map((_, i) => findRoot(i)))).sort(
      (a, b) => regions[a].area - regions[b].area
    );

    for (const rId of activeIds) {
      const rootA = findRoot(rId);
      const regA = regions[rootA];
      if (regA.area <= 0) continue;

      const liveContacts = new Map<number, number>();
      for (const [nbId, cnt] of regA.neighbors.entries()) {
        const rootB = findRoot(nbId);
        if (rootB === rootA) continue;
        liveContacts.set(rootB, (liveContacts.get(rootB) || 0) + cnt);
      }
      if (liveContacts.size === 0) continue;

      let bestTarget = -1;
      let bestContact = 0;
      let bestScore = -1;
      const rAr = regA.sumR / Math.max(1, regA.area);
      const rAg = regA.sumG / Math.max(1, regA.area);
      const rAb = regA.sumB / Math.max(1, regA.area);
      for (const [rootB, cnt] of liveContacts.entries()) {
        const regB = regions[rootB];
        const cd = colorDistSq(
          rAr,
          rAg,
          rAb,
          regB.sumR / Math.max(1, regB.area),
          regB.sumG / Math.max(1, regB.area),
          regB.sumB / Math.max(1, regB.area)
        );
        const score = cnt * (cd < 680 ? 3.2 : cd < 1800 ? 1.6 : 1.0);
        if (score > bestScore) {
          bestScore = score;
          bestContact = cnt;
          bestTarget = rootB;
        }
      }
      if (bestTarget < 0) continue;

      const regB = regions[bestTarget];
      const small = regA.area <= regB.area ? regA : regB;
      const large = small === regA ? regB : regA;
      const ratio = Math.min(1, bestContact / Math.max(1, small.perim));

      const mAr = small.sumR / Math.max(1, small.area);
      const mAg = small.sumG / Math.max(1, small.area);
      const mAb = small.sumB / Math.max(1, small.area);
      const mBr = large.sumR / Math.max(1, large.area);
      const mBg = large.sumG / Math.max(1, large.area);
      const mBb = large.sumB / Math.max(1, large.area);
      const colDist = colorDistSq(mAr, mAg, mAb, mBr, mBg, mBb);

      // Check if both regions sit inside the same detected mockup screen area (so screen reflections stay with phone)
      const smallCenterInScreen = Boolean(
        screenBoxPct &&
          ((small.minX + small.maxX) / 2 / sw) * 100 >= screenBoxPct.xPct &&
          ((small.minX + small.maxX) / 2 / sw) * 100 <= screenBoxPct.xPct + screenBoxPct.wPct &&
          ((small.minY + small.maxY) / 2 / sh) * 100 >= screenBoxPct.yPct &&
          ((small.minY + small.maxY) / 2 / sh) * 100 <= screenBoxPct.yPct + screenBoxPct.hPct
      );
      const largeInsideScreen = Boolean(
        screenBoxPct &&
          (large.maxX / sw) * 100 >= screenBoxPct.xPct &&
          (large.minX / sw) * 100 <= screenBoxPct.xPct + screenBoxPct.wPct &&
          (large.minY / sh) * 100 >= screenBoxPct.yPct - 3 &&
          (large.maxY / sh) * 100 <= screenBoxPct.yPct + screenBoxPct.hPct + 4
      );

      const [lA, aA, bA] = rgbToLabFast(mAr, mAg, mAb);
      const [lB, aB, bB] = rgbToLabFast(mBr, mBg, mBb);
      const chromaDist = Math.hypot(aA - aB, bA - bB);
      const dLum = Math.abs(lA - lB);

      const isEnclosed =
        ratio >= 0.88 ||
        (ratio >= 0.68 && colDist < 1600) ||
        (smallCenterInScreen && largeInsideScreen && small.area < 0.03 * N && ratio >= 0.34);
      const isTinyDetail = small.area < 0.0022 * N && ratio >= 0.24 && colDist < 2200;
      // Merge 3D shaded faces of the same pedestal/object (same hue/chroma, different lighting) while keeping distinct objects separate
      const isSameShadedObject =
        (ratio >= 0.14 && colDist < 780) ||
        (ratio >= 0.11 && chromaDist < 22 && dLum < 56 && smallCenterInScreen === largeInsideScreen);

      if (isEnclosed || isTinyDetail || isSameShadedObject) {
        parent[small.id] = large.id;
        large.area += small.area;
        large.sumR += small.sumR;
        large.sumG += small.sumG;
        large.sumB += small.sumB;
        large.sumEdge += small.sumEdge;
        large.edgePixelCnt += small.edgePixelCnt;
        large.outerBorderContacts += small.outerBorderContacts;
        large.outerSumR += small.outerSumR;
        large.outerSumG += small.outerSumG;
        large.outerSumB += small.outerSumB;
        large.outerCnt += small.outerCnt;
        large.perim = Math.max(1, large.perim + small.perim - 2 * bestContact);
        large.minX = Math.min(large.minX, small.minX);
        large.minY = Math.min(large.minY, small.minY);
        large.maxX = Math.max(large.maxX, small.maxX);
        large.maxY = Math.max(large.maxY, small.maxY);
        for (const [nb, cnt] of small.neighbors.entries()) {
          const nbRoot = findRoot(nb);
          if (nbRoot !== large.id) {
            large.neighbors.set(nbRoot, (large.neighbors.get(nbRoot) || 0) + cnt);
          }
        }
        small.area = 0;
        mergedAny = true;
      }
    }
    if (!mergedAny) break;
  }

  // Strict Anti-Junk Quality Gate: capture small crisp badges/shapes (0.20%+) while discarding soft shadows & fuzzy noise
  const candidateRoots = Array.from(new Set(regions.map((_, i) => findRoot(i))))
    .map((id) => regions[id])
    .filter((reg) => {
      if (reg.area < 0.002 * N || reg.area > 0.72 * N) return false;
      const wPct = ((reg.maxX - reg.minX + 1) / sw) * 100;
      const hPct = ((reg.maxY - reg.minY + 1) / sh) * 100;
      if (wPct < 3.2 || hPct < 3.2) return false;

      const meanBoundaryEdge = reg.sumEdge / Math.max(1, reg.edgePixelCnt || reg.perim);
      const mR = reg.sumR / Math.max(1, reg.area);
      const mG = reg.sumG / Math.max(1, reg.area);
      const mB = reg.sumB / Math.max(1, reg.area);
      const outerContrast =
        reg.outerCnt > 0
          ? Math.sqrt(
              colorDistSq(
                mR,
                mG,
                mB,
                reg.outerSumR / reg.outerCnt,
                reg.outerSumG / reg.outerCnt,
                reg.outerSumB / reg.outerCnt
              )
            )
          : 30;
      const globBgContrast = isPureSolidBg
        ? Math.sqrt(colorDistSq(mR, mG, mB, globBgR, globBgG, globBgB))
        : 0;
      const effectiveContrast = Math.max(outerContrast, globBgContrast);

      // Reject fuzzy non-object blobs / JPEG artifacts / soft gradient patches, while keeping crisp pastel/white shapes on solid plates
      const minEdgeGate = isPureSolidBg ? 3.8 : isStudioBackdrop ? 9.5 : 13;
      const minContrastGate = isPureSolidBg ? 6.2 : isStudioBackdrop ? 18 : 26;
      if (meanBoundaryEdge < minEdgeGate && effectiveContrast < minContrastGate) return false;

      // Reject soft floor/wall drop shadows (both gray & colored studio shadows matching floor hue, lower luminance, elongated/soft)
      const sat = Math.max(mR, mG, mB) - Math.min(mR, mG, mB);
      const aspect = wPct / Math.max(0.1, hPct);
      if (sat < 14 && meanBoundaryEdge < (isPureSolidBg ? 8 : 20) && (aspect > 4.2 || aspect < 0.24)) {
        return false;
      }
      if (reg.outerCnt > 0 && meanBoundaryEdge < (isPureSolidBg ? 9 : 22) && (aspect > 3.4 || aspect < 0.28)) {
        const oR = reg.outerSumR / reg.outerCnt;
        const oG = reg.outerSumG / reg.outerCnt;
        const oB = reg.outerSumB / reg.outerCnt;
        const mLum = 0.299 * mR + 0.587 * mG + 0.114 * mB;
        const oLum = 0.299 * oR + 0.587 * oG + 0.114 * oB;
        const [, mA, mB_lab] = rgbToLabFast(mR, mG, mB);
        const [, oA, oB_lab] = rgbToLabFast(oR, oG, oB);
        const outerChromaShift = Math.hypot(mA - oA, mB_lab - oB_lab);
        if (oLum > 55 && mLum < oLum * (isPureSolidBg ? 0.89 : 0.94) && mLum > oLum * 0.35 && outerChromaShift < (isPureSolidBg ? 8 : 18)) {
          return false;
        }
      }

      // Reject giant outer background bands unless they have crisp graphic edges or sit on a uniform solid studio background
      let touchesEdges = 0;
      if (reg.minX <= 1) touchesEdges++;
      if (reg.maxX >= sw - 2) touchesEdges++;
      if (reg.minY <= 1) touchesEdges++;
      if (reg.maxY >= sh - 2) touchesEdges++;
      if (touchesEdges >= 3 && reg.area > (isPureSolidBg ? 0.65 : 0.36) * N && meanBoundaryEdge < (isPureSolidBg ? 7 : 22)) {
        return false;
      }
      if (!isStudioBackdrop && reg.outerBorderContacts > (sw + sh) * 0.42 && reg.area > 0.24 * N) {
        return false;
      }

      return true;
    })
    .sort((a, b) => b.area - a.area);

  // Deduplicate redundant sub-fragments enclosed >= 88% inside a kept region of similar color
  const finalRoots: SubRegion[] = [];
  for (const reg of candidateRoots) {
    if (finalRoots.length >= 24) break;
    const regAreaBox = Math.max(1, (reg.maxX - reg.minX + 1) * (reg.maxY - reg.minY + 1));
    const mR = reg.sumR / Math.max(1, reg.area);
    const mG = reg.sumG / Math.max(1, reg.area);
    const mB = reg.sumB / Math.max(1, reg.area);
    const duplicate = finalRoots.some((kept) => {
      const ix0 = Math.max(reg.minX, kept.minX);
      const iy0 = Math.max(reg.minY, kept.minY);
      const ix1 = Math.min(reg.maxX, kept.maxX);
      const iy1 = Math.min(reg.maxY, kept.maxY);
      if (ix1 < ix0 || iy1 < iy0) return false;
      const inter = (ix1 - ix0 + 1) * (iy1 - iy0 + 1);
      if (inter / regAreaBox < 0.88) return false;
      const kR = kept.sumR / Math.max(1, kept.area);
      const kG = kept.sumG / Math.max(1, kept.area);
      const kB = kept.sumB / Math.max(1, kept.area);
      return colorDistSq(mR, mG, mB, kR, kG, kB) < 420;
    });
    if (!duplicate) {
      finalRoots.push(reg);
    }
  }
  finalRoots.sort((a, b) => a.minY - b.minY);

  if (finalRoots.length === 0) {
    const bgSep = buildBackgroundSeparationOutput();
    return {
      objectLayers: [],
      extractedPixelBoxes: [],
      plateCleaned: bgSep.isCleanSeparableBg,
      isCleanSeparableBg: bgSep.isCleanSeparableBg,
      bgMaskFullRes: bgSep.bgMaskFullRes,
      extractedBgColors: bgSep.extractedBgColors,
    };
  }

  const combinedFullMask = new Uint8Array(width * height);
  const objectLayers: StudioEditableLayer[] = [];
  const extractedPixelBoxes: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];

  for (let objIdx = 0; objIdx < finalRoots.length; objIdx++) {
    const reg = finalRoots[objIdx];
    const x0 = Math.max(0, Math.floor((reg.minX / sw) * width) - 2);
    const y0 = Math.max(0, Math.floor((reg.minY / sh) * height) - 2);
    const x1 = Math.min(width - 1, Math.ceil(((reg.maxX + 1) / sw) * width) + 2);
    const y1 = Math.min(height - 1, Math.ceil(((reg.maxY + 1) / sh) * height) + 2);
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;
    if (bw < 14 || bh < 14) continue;

    const rgba = Buffer.alloc(bw * bh * 4);
    let solidPixels = 0;
    let tightMinX = bw;
    let tightMinY = bh;
    let tightMaxX = -1;
    let tightMaxY = -1;

    for (let ly = 0; ly < bh; ly++) {
      const fy = ((y0 + ly) / Math.max(1, height - 1)) * (sh - 1);
      const sy0 = Math.floor(fy);
      const sy1 = Math.min(sh - 1, sy0 + 1);
      const ty = fy - sy0;
      for (let lx = 0; lx < bw; lx++) {
        const fx = ((x0 + lx) / Math.max(1, width - 1)) * (sw - 1);
        const sx0 = Math.floor(fx);
        const sx1 = Math.min(sw - 1, sx0 + 1);
        const tx = fx - sx0;

        const m00 = subId[sy0 * sw + sx0] >= 0 && findRoot(subId[sy0 * sw + sx0]) === reg.id ? 1 : 0;
        const m10 = subId[sy0 * sw + sx1] >= 0 && findRoot(subId[sy0 * sw + sx1]) === reg.id ? 1 : 0;
        const m01 = subId[sy1 * sw + sx0] >= 0 && findRoot(subId[sy1 * sw + sx0]) === reg.id ? 1 : 0;
        const m11 = subId[sy1 * sw + sx1] >= 0 && findRoot(subId[sy1 * sw + sx1]) === reg.id ? 1 : 0;

        const cov =
          m00 * (1 - tx) * (1 - ty) +
          m10 * tx * (1 - ty) +
          m01 * (1 - tx) * ty +
          m11 * tx * ty;

        const alphaNorm = Math.max(0, Math.min(1, (cov - 0.34) / 0.36));
        const alpha = Math.round(alphaNorm * 255);
        const gx = x0 + lx;
        const gy = y0 + ly;
        const gi = (gy * width + gx) * 3;
        const oi = (ly * bw + lx) * 4;

        rgba[oi] = rgb[gi];
        rgba[oi + 1] = rgb[gi + 1];
        rgba[oi + 2] = rgb[gi + 2];
        rgba[oi + 3] = alpha;

        if (alpha > 96) {
          solidPixels++;
          if (lx < tightMinX) tightMinX = lx;
          if (ly < tightMinY) tightMinY = ly;
          if (lx > tightMaxX) tightMaxX = lx;
          if (ly > tightMaxY) tightMaxY = ly;
          combinedFullMask[gy * width + gx] = 1;
        }
      }
    }

    const meanBoundaryEdge = reg.sumEdge / Math.max(1, reg.edgePixelCnt || reg.perim);
    const fillDensity = solidPixels / Math.max(1, bw * bh);
    // Reject wispy anti-aliased border halos (< 8% solid pixels, or < 14% heavily overlapping another solid object)
    if (
      solidPixels < 96 ||
      fillDensity < 0.08 ||
      (fillDensity < 0.11 && meanBoundaryEdge < (isPureSolidBg ? 4.5 : 18)) ||
      tightMaxX < tightMinX ||
      tightMaxY < tightMinY
    ) {
      continue;
    }
    if (fillDensity < 0.14) {
      const regBox = {
        x0: x0 + tightMinX,
        y0: y0 + tightMinY,
        x1: x0 + tightMaxX,
        y1: y0 + tightMaxY,
      };
      const hugsSolid = extractedPixelBoxes.some((eb) => {
        const ix0 = Math.max(regBox.x0, eb.x0);
        const iy0 = Math.max(regBox.y0, eb.y0);
        const ix1 = Math.min(regBox.x1, eb.x1);
        const iy1 = Math.min(regBox.y1, eb.y1);
        if (ix1 < ix0 || iy1 < iy0) return false;
        const inter = (ix1 - ix0 + 1) * (iy1 - iy0 + 1);
        return inter / Math.max(1, (regBox.x1 - regBox.x0 + 1) * (regBox.y1 - regBox.y0 + 1)) >= 0.55;
      });
      if (hugsSolid) continue;
    }

    // Tight-crop transparent margins around the real object/shape
    const tw = tightMaxX - tightMinX + 1;
    const th = tightMaxY - tightMinY + 1;
    const tightLeft = x0 + tightMinX;
    const tightTop = y0 + tightMinY;

    const spriteBuf = await sharp(rgba, { raw: { width: bw, height: bh, channels: 4 } })
      .extract({ left: tightMinX, top: tightMinY, width: tw, height: th })
      .resize(520, 520, { fit: 'inside', withoutEnlargement: true })
      .png({ compressionLevel: 8 })
      .toBuffer();

    const xPct = Math.round((tightLeft / width) * 1000) / 10;
    const yPct = Math.round((tightTop / height) * 1000) / 10;
    const wPct = Math.round((tw / width) * 1000) / 10;
    const hPct = Math.round((th / height) * 1000) / 10;

    const overlapsScreen = Boolean(
      screenBoxPct &&
        xPct <= screenBoxPct.xPct + screenBoxPct.wPct * 0.5 &&
        xPct + wPct >= screenBoxPct.xPct + screenBoxPct.wPct * 0.5 &&
        yPct <= screenBoxPct.yPct + screenBoxPct.hPct * 0.5 &&
        yPct + hPct >= screenBoxPct.yPct + screenBoxPct.hPct * 0.5
    );

    const idxNum = objectLayers.length + 1;
    const objLabel = overlapsScreen
      ? 'Téléphone / Cadre principal'
      : yPct >= 42 && hPct >= 18
      ? `Support / Socle #${idxNum}`
      : wPct < 22 && hPct < 16
      ? `Badge / Pastille #${idxNum}`
      : fillDensity < 0.36
      ? `Forme / Cadre #${idxNum}`
      : `Élément / Objet #${idxNum}`;

    objectLayers.push({
      id: `obj_seg_${idxNum}`,
      role: 'object_slot',
      label: objLabel,
      xPct,
      yPct,
      wPct,
      hPct,
      rotationDeg: 0,
      opacity: 1,
      hueRotateDeg: 0,
      brightnessPct: 100,
      saturatePct: 100,
      blendMode: 'normal',
      assetDataUrl: `data:image/png;base64,${spriteBuf.toString('base64')}`,
      removable: true,
      locked: false,
      zIndex: overlapsScreen ? 13 : 14 + objectLayers.length,
    });
    extractedPixelBoxes.push({
      x0: tightLeft,
      y0: tightTop,
      x1: tightLeft + tw - 1,
      y1: tightTop + th - 1,
    });
  }

  const bgSep = buildBackgroundSeparationOutput(combinedFullMask);
  return {
    objectLayers,
    extractedPixelBoxes,
    plateCleaned: (objectLayers.length > 0 && inpaintFullMaskMultiScale(rgb, width, height, combinedFullMask)) || bgSep.isCleanSeparableBg,
    isCleanSeparableBg: bgSep.isCleanSeparableBg,
    bgMaskFullRes: bgSep.bgMaskFullRes,
    extractedBgColors: bgSep.extractedBgColors,
  };
}

/**
 * Extracts soft neutral contact/floor shadows from the cleaned opaque plate into a dedicated
 * Multiply grayscale PNG (`shadowLayerDataUrl`) and gently lifts them off `rgb` so live
 * background recoloring stays luminous & natural while keeping real studio contact shadows.
 */
async function extractStudioShadowLayer(
  rgb: Uint8Array,
  width: number,
  height: number
): Promise<string | undefined> {
  const gw = 28;
  const gh = 28;
  const envR = new Float32Array(gw * gh);
  const envG = new Float32Array(gw * gh);
  const envB = new Float32Array(gw * gh);

  for (let gy = 0; gy < gh; gy++) {
    const y0 = Math.floor((gy / gh) * height);
    const y1 = Math.min(height - 1, Math.floor(((gy + 1) / gh) * height));
    for (let gx = 0; gx < gw; gx++) {
      const x0 = Math.floor((gx / gw) * width);
      const x1 = Math.min(width - 1, Math.floor(((gx + 1) / gw) * width));
      const samples: Array<{ l: number; r: number; g: number; b: number }> = [];
      const stepY = Math.max(1, Math.floor((y1 - y0) / 5));
      const stepX = Math.max(1, Math.floor((x1 - x0) / 5));
      for (let y = y0; y <= y1; y += stepY) {
        for (let x = x0; x <= x1; x += stepX) {
          const i = (y * width + x) * 3;
          const r = rgb[i];
          const g = rgb[i + 1];
          const b = rgb[i + 2];
          samples.push({ l: 0.299 * r + 0.587 * g + 0.114 * b, r, g, b });
        }
      }
      samples.sort((a, b) => a.l - b.l);
      const p78 = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.78))];
      const gi = gy * gw + gx;
      envR[gi] = p78?.r ?? 128;
      envG[gi] = p78?.g ?? 128;
      envB[gi] = p78?.b ?? 128;
    }
  }

  // Smooth the illumination envelope across neighboring cells
  const smoothEnvR = new Float32Array(gw * gh);
  const smoothEnvG = new Float32Array(gw * gh);
  const smoothEnvB = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let cnt = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = Math.max(0, Math.min(gh - 1, gy + dy));
        for (let dx = -1; dx <= 1; dx++) {
          const xx = Math.max(0, Math.min(gw - 1, gx + dx));
          const gi = yy * gw + xx;
          sr += envR[gi];
          sg += envG[gi];
          sb += envB[gi];
          cnt++;
        }
      }
      const gi = gy * gw + gx;
      smoothEnvR[gi] = sr / cnt;
      smoothEnvG[gi] = sg / cnt;
      smoothEnvB[gi] = sb / cnt;
    }
  }

  const shadowMapFull = new Uint8Array(width * height);
  shadowMapFull.fill(255);
  let shadowPixelCount = 0;

  for (let y = 0; y < height; y++) {
    const fy = (y / Math.max(1, height - 1)) * (gh - 1);
    const y0 = Math.floor(fy);
    const y1 = Math.min(gh - 1, y0 + 1);
    const ty = fy - y0;
    for (let x = 0; x < width; x++) {
      const fx = (x / Math.max(1, width - 1)) * (gw - 1);
      const x0 = Math.floor(fx);
      const x1 = Math.min(gw - 1, x0 + 1);
      const tx = fx - x0;

      const i00 = y0 * gw + x0;
      const i10 = y0 * gw + x1;
      const i01 = y1 * gw + x0;
      const i11 = y1 * gw + x1;
      const w00 = (1 - tx) * (1 - ty);
      const w10 = tx * (1 - ty);
      const w01 = (1 - tx) * ty;
      const w11 = tx * ty;

      const er = smoothEnvR[i00] * w00 + smoothEnvR[i10] * w10 + smoothEnvR[i01] * w01 + smoothEnvR[i11] * w11;
      const eg = smoothEnvG[i00] * w00 + smoothEnvG[i10] * w10 + smoothEnvG[i01] * w01 + smoothEnvG[i11] * w11;
      const eb = smoothEnvB[i00] * w00 + smoothEnvB[i10] * w10 + smoothEnvB[i01] * w01 + smoothEnvB[i11] * w11;
      const envLum = 0.299 * er + 0.587 * eg + 0.114 * eb;

      if (envLum < 52) continue;

      const p = y * width + x;
      const p3 = p * 3;
      const pr = rgb[p3];
      const pg = rgb[p3 + 1];
      const pb = rgb[p3 + 2];
      const pxLum = 0.299 * pr + 0.587 * pg + 0.114 * pb;

      if (pxLum < envLum * 0.92 && pxLum > envLum * 0.36) {
        const [, pA, pB_lab] = rgbToLabFast(pr, pg, pb);
        const [, eA, eB_lab] = rgbToLabFast(er, eg, eb);
        const chromaShift = Math.hypot(pA - eA, pB_lab - eB_lab);
        if (chromaShift < 18) {
          const ratio = Math.max(0.42, Math.min(0.98, pxLum / envLum));
          const gray = Math.round(ratio * 255);
          shadowMapFull[p] = gray;
          if (gray < 238) shadowPixelCount++;

          // Softly lift the shadow off the clean plate so recoloring doesn't double-darken
          const lift = Math.min(0.88, (1 - ratio) * 1.45);
          rgb[p3] = Math.min(255, Math.round(pr + (er - pr) * lift));
          rgb[p3 + 1] = Math.min(255, Math.round(pg + (eg - pg) * lift));
          rgb[p3 + 2] = Math.min(255, Math.round(pb + (eb - pb) * lift));
        }
      }
    }
  }

  if (shadowPixelCount / Math.max(1, width * height) < 0.005) {
    return undefined;
  }

  const shadowPng = await sharp(shadowMapFull, { raw: { width, height, channels: 1 } })
    .resize(640, 640, { fit: 'inside', withoutEnlargement: true })
    .blur(2.0)
    .png({ compressionLevel: 9 })
    .toBuffer();

  return `data:image/png;base64,${shadowPng.toString('base64')}`;
}

function findCalmProductZoneAndCornerLogo(
  rgb: Uint8Array,
  width: number,
  height: number,
  occupiedBoxes: Array<{ x0: number; y0: number; x1: number; y1: number }>
): { productRect: { xPct: number; yPct: number; wPct: number; hPct: number }; hasCornerLogo: { xPct: number; yPct: number; wPct: number; hPct: number } | null } {
  const gx = 48;
  const gy = 48;
  const lum = new Float32Array(gx * gy);

  for (let y = 0; y < gy; y++) {
    const sy = Math.min(height - 1, Math.floor(((y + 0.5) / gy) * height));
    for (let x = 0; x < gx; x++) {
      const sx = Math.min(width - 1, Math.floor(((x + 0.5) / gx) * width));
      const idx = (sy * width + sx) * 3;
      lum[y * gx + x] = 0.299 * rgb[idx] + 0.587 * rgb[idx + 1] + 0.114 * rgb[idx + 2];
    }
  }

  // Sobel-like edge energy map
  const energy = new Float32Array(gx * gy);
  for (let y = 1; y < gy - 1; y++) {
    for (let x = 1; x < gx - 1; x++) {
      const dx = Math.abs(lum[y * gx + (x + 1)] - lum[y * gx + (x - 1)]);
      const dy = Math.abs(lum[(y + 1) * gx + x] - lum[(y - 1) * gx + x]);
      energy[y * gx + x] = dx + dy;
    }
  }

  // Sliding window in center band (y: 20%..74%, x: 14%..86%) to find calmest open area for product placement
  const winW = Math.round(gx * 0.44);
  const winH = Math.round(gy * 0.40);
  let bestScore = Infinity;
  let bestX = Math.round(gx * 0.28);
  let bestY = Math.round(gy * 0.30);

  for (let y = Math.floor(gy * 0.18); y <= Math.floor(gy * 0.76) - winH; y += 2) {
    for (let x = Math.floor(gx * 0.12); x <= Math.floor(gx * 0.88) - winW; x += 2) {
      let eSum = 0;
      for (let yy = y; yy < y + winH; yy++) {
        for (let xx = x; xx < x + winW; xx++) {
          eSum += energy[yy * gx + xx];
        }
      }
      const centerPenalty = Math.abs(x + winW / 2 - gx / 2) * 1.6 + Math.abs(y + winH / 2 - gy * 0.52) * 1.4;
      const pxBox = {
        x0: (x / gx) * width,
        y0: (y / gy) * height,
        x1: ((x + winW) / gx) * width,
        y1: ((y + winH) / gy) * height,
      };
      const textOverlapPenalty = occupiedBoxes.reduce((acc, ob) => acc + boxIou(pxBox, ob) * 5000, 0);
      const total = eSum / (winW * winH) + centerPenalty + textOverlapPenalty;
      if (total < bestScore) {
        bestScore = total;
        bestX = x;
        bestY = y;
      }
    }
  }

  // Check top-left and top-right corners for isolated logo islands not colliding with OCR text
  let hasCornerLogo: { xPct: number; yPct: number; wPct: number; hPct: number } | null = null;
  const cornerZones = [
    { xPct: 6, yPct: 5, wPct: 18, hPct: 10 },
    { xPct: 76, yPct: 5, wPct: 18, hPct: 10 },
  ];
  for (const cz of cornerZones) {
    const pxBox = {
      x0: (cz.xPct / 100) * width,
      y0: (cz.yPct / 100) * height,
      x1: ((cz.xPct + cz.wPct) / 100) * width,
      y1: ((cz.yPct + cz.hPct) / 100) * height,
    };
    const collidesText = occupiedBoxes.some((ob) => boxIou(pxBox, ob) > 0.15);
    if (!collidesText) {
      hasCornerLogo = cz;
      break;
    }
  }

  return {
    productRect: {
      xPct: Math.round((bestX / gx) * 100),
      yPct: Math.round((bestY / gy) * 100),
      wPct: Math.round((winW / gx) * 100),
      hPct: Math.round((winH / gy) * 100),
    },
    hasCornerLogo,
  };
}

async function extractAlphaIslandsFromRgba(
  rgba: Uint8Array,
  width: number,
  height: number,
  excludeBoxes: Array<{ x0: number; y0: number; x1: number; y1: number }>
): Promise<{
  objectLayers: StudioEditableLayer[];
  cleanPlateRgba: Uint8Array;
  extractedPixelBoxes: Array<{ x0: number; y0: number; x1: number; y1: number }>;
}> {
  const N = width * height;
  const labels = new Int32Array(N);
  const queue = new Int32Array(N);
  const minArea = Math.max(48, Math.round(N * 0.0008));
  const maxBoxArea = N * 0.9;

  interface AlphaComp {
    id: number;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    area: number;
  }
  const comps: AlphaComp[] = [];
  let nextLabel = 0;

  for (let start = 0; start < N; start++) {
    if (labels[start] !== 0) continue;
    if (rgba[start * 4 + 3] < 20) continue;

    nextLabel++;
    let head = 0;
    let tail = 0;
    labels[start] = nextLabel;
    queue[tail++] = start;

    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    let area = 0;

    while (head < tail) {
      const p = queue[head++];
      const x = p % width;
      const y = (p - x) / width;
      area++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      const nbs = [
        x > 0 ? p - 1 : -1,
        x + 1 < width ? p + 1 : -1,
        y > 0 ? p - width : -1,
        y + 1 < height ? p + width : -1,
      ];
      for (const n of nbs) {
        if (n < 0 || labels[n] !== 0) continue;
        if (rgba[n * 4 + 3] < 20) continue;
        labels[n] = nextLabel;
        queue[tail++] = n;
      }
    }

    if (area < minArea) continue;
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    if (bw * bh > maxBoxArea && area > N * 0.84) continue;
    if ((bw / width) * 100 < 2.2 && (bh / height) * 100 < 2.2) continue;

    const pxBox = { x0: minX, y0: minY, x1: maxX, y1: maxY };
    // Skip tiny text-only islands already captured as editable OCR layers (keep large cards behind text)
    const isTextOnlyOverlap = excludeBoxes.some((eb) => {
      const iou = boxIou(pxBox, eb);
      const ebArea = Math.max(1, (eb.x1 - eb.x0) * (eb.y1 - eb.y0));
      return iou > 0.45 && bw * bh <= ebArea * 2.2;
    });
    if (isTextOnlyOverlap) continue;

    comps.push({ id: nextLabel, minX, minY, maxX, maxY, area });
  }

  comps.sort((a, b) => b.area - a.area);
  const kept = comps.slice(0, 18);
  const keptIds = new Set(kept.map((c) => c.id));

  const cleanPlateRgba = new Uint8Array(rgba);
  for (let p = 0; p < N; p++) {
    if (keptIds.has(labels[p])) {
      cleanPlateRgba[p * 4 + 3] = 0;
    }
  }

  const objectLayers: StudioEditableLayer[] = [];
  const extractedPixelBoxes: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];

  for (let i = 0; i < kept.length; i++) {
    const c = kept[i];
    const pad = 3;
    const x0 = Math.max(0, c.minX - pad);
    const y0 = Math.max(0, c.minY - pad);
    const x1 = Math.min(width - 1, c.maxX + pad);
    const y1 = Math.min(height - 1, c.maxY + pad);
    const cw = x1 - x0 + 1;
    const ch = y1 - y0 + 1;
    const spriteRaw = Buffer.alloc(cw * ch * 4);

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const sp = y * width + x;
        const dp = ((y - y0) * cw + (x - x0)) * 4;
        if (labels[sp] === c.id) {
          spriteRaw[dp] = rgba[sp * 4];
          spriteRaw[dp + 1] = rgba[sp * 4 + 1];
          spriteRaw[dp + 2] = rgba[sp * 4 + 2];
          spriteRaw[dp + 3] = rgba[sp * 4 + 3];
        }
      }
    }

    const spritePng = await sharp(spriteRaw, { raw: { width: cw, height: ch, channels: 4 } })
      .resize(520, 520, { fit: 'inside', withoutEnlargement: true })
      .png({ compressionLevel: 8 })
      .toBuffer();

    objectLayers.push({
      id: `obj_alpha_${i + 1}`,
      role: 'object_slot',
      label: i === 0 ? 'Élément principal' : `Objet transparent #${i + 1}`,
      xPct: Math.round((x0 / width) * 1000) / 10,
      yPct: Math.round((y0 / height) * 1000) / 10,
      wPct: Math.max(4, Math.round((cw / width) * 1000) / 10),
      hPct: Math.max(3, Math.round((ch / height) * 1000) / 10),
      assetDataUrl: `data:image/png;base64,${spritePng.toString('base64')}`,
      removable: true,
      zIndex: 13 + i,
    });
    extractedPixelBoxes.push({ x0, y0, x1, y1 });
  }

  return { objectLayers, cleanPlateRgba, extractedPixelBoxes };
}

export async function decomposeRasterFourPass(
  rawBuffer: Buffer,
  options?: {
    sourceFormat?: StudioSourceFormat;
    cleanTextFromPlate?: boolean;
    seedLayers?: StudioEditableLayer[];
  }
): Promise<{
  cleanPlateBuffer: Buffer;
  originalPreviewBuffer: Buffer;
  sceneMeta: StudioDecomposedSceneMeta;
}> {
  const originalBytes = rawBuffer.byteLength;
  const rawMeta = await sharp(rawBuffer).metadata().catch(() => null);
  const { data: rgbaRaw, info: rgbaInfo } = await sharp(rawBuffer)
    .rotate()
    .resize(1400, 1400, { fit: 'inside', withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const width = rgbaInfo.width;
  const height = rgbaInfo.height;
  const rgba = new Uint8Array(rgbaRaw);

  // Detect meaningful native transparency (transparent PNG, WebP, or Ghostscript pngalpha EPS/AI)
  let transparentPxCount = 0;
  if (rawMeta?.hasAlpha) {
    for (let i = 3; i < rgba.length; i += 4) {
      if (rgba[i] < 240) transparentPxCount++;
    }
  }
  const hasNativeAlpha = transparentPxCount / Math.max(1, width * height) >= 0.015;

  // Build RGB working copy (composited over crisp dark-slate studio neutral for OCR & fallback preview)
  const rgb = new Uint8Array(width * height * 3);
  for (let p = 0; p < width * height; p++) {
    const a = rgba[p * 4 + 3] / 255;
    rgb[p * 3] = Math.round(rgba[p * 4] * a + 15 * (1 - a));
    rgb[p * 3 + 1] = Math.round(rgba[p * 4 + 1] * a + 23 * (1 - a));
    rgb[p * 3 + 2] = Math.round(rgba[p * 4 + 2] * a + 42 * (1 - a));
  }

  const originalPreviewBuffer = hasNativeAlpha
    ? await sharp(rgba, { raw: { width, height, channels: 4 } }).png({ compressionLevel: 8 }).toBuffer()
    : await sharp(rgb, { raw: { width, height, channels: 3 } }).jpeg({ quality: 88, mozjpeg: true }).toBuffer();

  // Pass 1: Dual-polarity high-contrast PNGs for local Tesseract OCR
  const ocrPngA = await sharp(rgb, { raw: { width, height, channels: 3 } })
    .grayscale()
    .normalize()
    .sharpen()
    .png()
    .toBuffer();
  const ocrPngB = await sharp(rgb, { raw: { width, height, channels: 3 } })
    .grayscale()
    .negate()
    .normalize()
    .sharpen()
    .png()
    .toBuffer();

  const ocrBoxes = await runMultiContrastOcrLines(ocrPngA, ocrPngB);

  const layers: StudioEditableLayer[] = [...(options?.seedLayers || [])];
  const seedBoxes = layers
    .filter((l) => l.role !== 'product_slot' && l.role !== 'logo_slot')
    .map((l) => ({
      x0: (l.xPct / 100) * width,
      y0: (l.yPct / 100) * height,
      x1: ((l.xPct + l.wPct) / 100) * width,
      y1: ((l.yPct + l.hPct) / 100) * height,
    }));

  const boxesToClean: Array<{ x0: number; y0: number; x1: number; y1: number }> = [...seedBoxes];

  for (let i = 0; i < ocrBoxes.length; i++) {
    const ob = ocrBoxes[i];
    const pxBox = { x0: ob.x0, y0: ob.y0, x1: ob.x1, y1: ob.y1 };
    if (seedBoxes.some((sb) => boxIou(pxBox, sb) > 0.35)) {
      continue;
    }

    const ring = sampleRingStats(rgb, width, height, ob.x0, ob.y0, ob.x1, ob.y1);
    const colorSpec = estimateForegroundTextColor(rgb, width, height, ob, ring);

    const xPct = Math.max(2, Math.min(92, (ob.x0 / width) * 100));
    const yPct = Math.max(2, Math.min(92, (ob.y0 / height) * 100));
    const wPct = Math.max(8, Math.min(96 - xPct, ((ob.x1 - ob.x0) / width) * 100 + 2));
    const hPct = Math.max(4, Math.min(96 - yPct, ((ob.y1 - ob.y0) / height) * 100 + 1));
    const fontSizePct = Math.max(1.8, Math.min(12, ((ob.y1 - ob.y0) / height) * 100 * 0.85));
    const role: StudioLayerRole = classifyTextLayerRole(ob.text, fontSizePct, yPct);

    layers.push({
      id: `ocr_${i + 1}`,
      role,
      label:
        role === 'title'
          ? 'Titre principal'
          : role === 'price_badge'
          ? 'Prix / Promo'
          : role === 'cta_button'
          ? 'Bouton d’action'
          : 'Sous-titre',
      xPct,
      yPct,
      wPct,
      hPct,
      text: ob.text,
      fontSizePct,
      fontWeight: role === 'title' || role === 'price_badge' ? 'black' : 'bold',
      align: xPct < 20 ? 'left' : xPct + wPct > 80 ? 'right' : 'center',
      color: colorSpec.fgHex,
      bgColor: colorSpec.hasSolidBgPill ? colorSpec.bgHex : null,
      borderRadiusPct: colorSpec.hasSolidBgPill ? 18 : 0,
      opacity: 1,
      locked: false,
      removable: true,
      zIndex: 20 + i,
    });
    boxesToClean.push(pxBox);
  }

  // Pass 1B: If upright OCR found < 2 clean boxes, check tilted angles (-28° / +28°) for slanted phone/card mockups
  let detectedMockupFromTilt = false;
  if (ocrBoxes.length < 2) {
    const mockupPattern =
      /maquette|votre[\s_-]*design|your[\s_-]*design|t[eé]l[eé]phone|telephone|portable|screen|mockup|place[\s_-]*here/i;
    for (const testAngle of [-28, 28, -18, 18]) {
      try {
        const rotInfo = await sharp(ocrPngA)
          .rotate(testAngle, { background: '#ffffff' })
          .png()
          .toBuffer({ resolveWithObject: true });
        const rotNeg = await sharp(ocrPngB)
          .rotate(testAngle, { background: '#000000' })
          .png()
          .toBuffer();
        const tiltedBoxes = await runMultiContrastOcrLines(rotInfo.data, rotNeg);
        const strongTilted = tiltedBoxes.filter(
          (b) => b.confidence >= 52 && b.text.replace(/[^A-Za-z0-9À-ÿ]/g, '').length >= 4
        );
        if (strongTilted.length >= 2 || strongTilted.some((b) => mockupPattern.test(b.text))) {
          const rotW = rotInfo.info.width || width;
          const rotH = rotInfo.info.height || height;
          const invRad = (-testAngle * Math.PI) / 180;
          const cosA = Math.cos(invRad);
          const sinA = Math.sin(invRad);
          const mapRotPointToPct = (px: number, py: number) => {
            const dx = px - rotW / 2;
            const dy = py - rotH / 2;
            const ox = width / 2 + dx * cosA - dy * sinA;
            const oy = height / 2 + dx * sinA + dy * cosA;
            return {
              xPct: Math.max(1, Math.min(99, Math.round((ox / width) * 1000) / 10)),
              yPct: Math.max(1, Math.min(99, Math.round((oy / height) * 1000) / 10)),
            };
          };

          const mockupTilted = strongTilted.filter((b) => mockupPattern.test(b.text));
          const cluster = mockupTilted.length > 0 ? strongTilted : [];
          if (cluster.length > 0 && !layers.some((l) => l.role === 'screen_slot')) {
            const minRx = Math.min(...cluster.map((b) => b.x0));
            const minRy = Math.min(...cluster.map((b) => b.y0));
            const maxRx = Math.max(...cluster.map((b) => b.x1));
            const maxRy = Math.max(...cluster.map((b) => b.y1));
            const cw = Math.max(40, maxRx - minRx);
            const ch = Math.max(40, maxRy - minRy);
            const padX = Math.max(cw * 0.24, width * 0.04);
            const padTop = Math.max(ch * 0.16, height * 0.04);
            const padBot = Math.max(ch * 0.22, height * 0.05);

            const qTL = mapRotPointToPct(minRx - padX, minRy - padTop);
            const qTR = mapRotPointToPct(maxRx + padX, minRy - padTop);
            const qBR = mapRotPointToPct(maxRx + padX, maxRy + padBot);
            const qBL = mapRotPointToPct(minRx - padX, maxRy + padBot);

            const xs = [qTL.xPct, qTR.xPct, qBR.xPct, qBL.xPct];
            const ys = [qTL.yPct, qTR.yPct, qBR.yPct, qBL.yPct];
            const bx = Math.max(2, Math.min(...xs));
            const by = Math.max(2, Math.min(...ys));
            const bw = Math.max(18, Math.min(98 - bx, Math.max(...xs) - bx));
            const bh = Math.max(20, Math.min(98 - by, Math.max(...ys) - by));

            layers.push({
              id: 'zone_screen_mockup',
              role: 'screen_slot',
              label: 'Écran Mockup (4 coins)',
              xPct: Math.round(bx * 10) / 10,
              yPct: Math.round(by * 10) / 10,
              wPct: Math.round(bw * 10) / 10,
              hPct: Math.round(bh * 10) / 10,
              perspectiveQuad: [qTL, qTR, qBR, qBL],
              borderRadiusPct: 7,
              glassSheen: true,
              opacity: 1,
              locked: false,
              removable: true,
              zIndex: 18,
            });
            // Remove noisy upright OCR fragments inside the detected tilted screen box
            for (let li = layers.length - 1; li >= 0; li--) {
              const candidate = layers[li];
              if (!candidate.id.startsWith('ocr_')) continue;
              const cx = candidate.xPct + candidate.wPct / 2;
              const cy = candidate.yPct + candidate.hPct / 2;
              if (cx >= bx && cx <= bx + bw && cy >= by && cy <= by + bh) {
                layers.splice(li, 1);
              }
            }
            for (let bi = boxesToClean.length - 1; bi >= 0; bi--) {
              const b = boxesToClean[bi];
              const bcx = (((b.x0 + b.x1) / 2) / width) * 100;
              const bcy = (((b.y0 + b.y1) / 2) / height) * 100;
              if (bcx >= bx && bcx <= bx + bw && bcy >= by && bcy <= by + bh) {
                boxesToClean.splice(bi, 1);
              }
            }
            detectedMockupFromTilt = true;
          }
          break;
        }
      } catch {
        // Ignore single angle pass error
      }
    }
  }

  // Detect upright mockup screen placeholder cues (e.g. "MAQUETTE", "VOTRE DESIGN", "YOUR DESIGN", "SCREEN")
  const mockupTextLayers = layers.filter(
    (l) =>
      l.text &&
      /\b(maquette|votre[\s_-]*design|your[\s_-]*design|t[eé]l[eé]phone|telephone|portable|screen|mockup|place[\s_-]*here)\b/i.test(
        l.text
      )
  );
  if (mockupTextLayers.length > 0 && !layers.some((l) => l.role === 'screen_slot')) {
    const minX = Math.max(4, Math.min(...mockupTextLayers.map((l) => l.xPct)) - 4);
    const minY = Math.max(4, Math.min(...mockupTextLayers.map((l) => l.yPct)) - 6);
    const maxX = Math.min(96, Math.max(...mockupTextLayers.map((l) => l.xPct + l.wPct)) + 4);
    const maxY = Math.min(96, Math.max(...mockupTextLayers.map((l) => l.yPct + l.hPct)) + 8);
    const sw = Math.max(22, maxX - minX);
    const sh = Math.max(24, maxY - minY);
    layers.push({
      id: 'zone_screen_mockup',
      role: 'screen_slot',
      label: 'Écran Mockup (4 coins)',
      xPct: minX,
      yPct: minY,
      wPct: sw,
      hPct: sh,
      perspectiveQuad: defaultQuadForBox(minX, minY, sw, sh),
      borderRadiusPct: 6,
      glassSheen: true,
      opacity: 1,
      locked: false,
      removable: true,
      zIndex: 18,
    });
  }
  void detectedMockupFromTilt;

  // Pass 2B: Extract ALL foreground objects cleanly (Lossless Alpha Islands if transparent, else Hybrid segmentation)
  let extractedObjectsCount = 0;
  let objectPlateCleaned = false;
  let alphaCleanPlateRgba: Uint8Array | null = null;
  let extractedBgColors: string[] | undefined;
  let separableBgMaskFullRes: Uint8Array | undefined;

  if (options?.cleanTextFromPlate !== false && !layers.some((l) => l.role === 'object_slot')) {
    if (hasNativeAlpha) {
      const alphaSeg = await extractAlphaIslandsFromRgba(rgba, width, height, boxesToClean);
      if (alphaSeg.objectLayers.length > 0) {
        extractedObjectsCount = alphaSeg.objectLayers.length;
        objectPlateCleaned = true;
        alphaCleanPlateRgba = alphaSeg.cleanPlateRgba;
        layers.push(...alphaSeg.objectLayers);
        boxesToClean.push(...alphaSeg.extractedPixelBoxes);
      } else {
        alphaCleanPlateRgba = rgba;
        objectPlateCleaned = true;
      }
    } else {
      const screenLayer = layers.find((l) => l.role === 'screen_slot') || null;
      const segResult = await segmentForegroundObjectsLocal(rgb, width, height, boxesToClean, screenLayer);
      if (segResult.objectLayers.length > 0) {
        extractedObjectsCount = segResult.objectLayers.length;
        objectPlateCleaned = segResult.plateCleaned;
        layers.push(...segResult.objectLayers);
        boxesToClean.push(...segResult.extractedPixelBoxes);
      }
      if (segResult.isCleanSeparableBg && segResult.bgMaskFullRes) {
        separableBgMaskFullRes = segResult.bgMaskFullRes;
        extractedBgColors = segResult.extractedBgColors;
        objectPlateCleaned = true;
      }
    }
  } else if (hasNativeAlpha) {
    alphaCleanPlateRgba = rgba;
  }

  // Pass 2: Calm product placement zone + corner logo slot (now aware of extracted object footprints!)
  const calmScan = findCalmProductZoneAndCornerLogo(rgb, width, height, boxesToClean);
  const hasProductSlot = layers.some((l) => l.role === 'product_slot');
  if (!hasProductSlot) {
    layers.unshift({
      id: 'zone_product',
      role: 'product_slot',
      label: 'Votre Produit / Visuel',
      xPct: calmScan.productRect.xPct,
      yPct: calmScan.productRect.yPct,
      wPct: calmScan.productRect.wPct,
      hPct: calmScan.productRect.hPct,
      opacity: 1,
      locked: false,
      removable: true,
      zIndex: 10,
    });
  }
  const hasLogoSlot = layers.some((l) => l.role === 'logo_slot');
  if (!hasLogoSlot && calmScan.hasCornerLogo) {
    layers.push({
      id: 'zone_logo',
      role: 'logo_slot',
      label: 'Votre Logo',
      xPct: calmScan.hasCornerLogo.xPct,
      yPct: calmScan.hasCornerLogo.yPct,
      wPct: calmScan.hasCornerLogo.wPct,
      hPct: calmScan.hasCornerLogo.hPct,
      opacity: 1,
      locked: false,
      removable: true,
      zIndex: 15,
    });
  }

  // If zero text detected, add smart editable promo text zones cleanly framed around objects/plate
  const hasAnyTextLayer = layers.some(
    (l) => l.role === 'title' || l.role === 'subtitle' || l.role === 'price_badge' || l.role === 'cta_button'
  );
  let decompositionMethod: StudioDecomposedSceneMeta['decompositionMethod'] = 'local_4pass_ocr_inpaint';
  let cleanPlateGenerated = objectPlateCleaned || hasNativeAlpha;

  if (!hasAnyTextLayer) {
    if (extractedObjectsCount === 0 && !layers.some((l) => l.role === 'screen_slot') && !hasNativeAlpha) {
      decompositionMethod = 'negative_space_zones';
    }
    const centerSample = sampleRingStats(rgb, width, height, Math.floor(width * 0.2), Math.floor(height * 0.05), Math.floor(width * 0.8), Math.floor(height * 0.14));
    const isLightTop = !hasNativeAlpha && 0.299 * centerSample.bgR + 0.587 * centerSample.bgG + 0.114 * centerSample.bgB >= 140;
    const textHex = isLightTop ? '#0f172a' : '#ffffff';

    layers.push(
      {
        id: 'ns_title',
        role: 'title',
        label: 'Titre principal',
        xPct: 8,
        yPct: 4,
        wPct: 84,
        hPct: 9,
        text: 'Votre Offre Spéciale',
        fontSizePct: 4.0,
        fontWeight: 'black',
        align: 'center',
        color: textHex,
        bgColor: null,
        zIndex: 21,
      },
      {
        id: 'ns_price',
        role: 'price_badge',
        label: 'Badge Promo / Prix',
        xPct: 62,
        yPct: 72,
        wPct: 30,
        hPct: 7.5,
        text: 'PROMO -30%',
        fontSizePct: 2.8,
        fontWeight: 'black',
        align: 'center',
        color: '#0f172a',
        bgColor: '#f59e0b',
        borderRadiusPct: 16,
        zIndex: 22,
      },
      {
        id: 'ns_cta',
        role: 'cta_button',
        label: 'Bouton d’action',
        xPct: 18,
        yPct: 84,
        wPct: 64,
        hPct: 7.5,
        text: 'Commander maintenant',
        fontSizePct: 2.6,
        fontWeight: 'bold',
        align: 'center',
        color: '#ffffff',
        bgColor: '#10b981',
        borderRadiusPct: 16,
        zIndex: 23,
      }
    );
  }
  const allTextBoxesToClean = [
    ...seedBoxes,
    ...ocrBoxes.map((b) => ({ x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 })),
  ];
  if (options?.cleanTextFromPlate !== false && allTextBoxesToClean.length > 0) {
    if (alphaCleanPlateRgba) {
      // Clear vector/OCR text pixels cleanly to transparent alpha=0 on native alpha plates
      for (const box of allTextBoxesToClean) {
        const rx0 = Math.max(0, Math.floor(box.x0 - 3));
        const ry0 = Math.max(0, Math.floor(box.y0 - 3));
        const rx1 = Math.min(width - 1, Math.ceil(box.x1 + 3));
        const ry1 = Math.min(height - 1, Math.ceil(box.y1 + 3));
        for (let y = ry0; y <= ry1; y++) {
          for (let x = rx0; x <= rx1; x++) {
            alphaCleanPlateRgba[(y * width + x) * 4 + 3] = 0;
          }
        }
      }
    } else {
      inpaintTextBoxesLocal(rgb, width, height, allTextBoxesToClean);
    }
    cleanPlateGenerated = true;
  }

  let shadowLayerDataUrl: string | undefined;
  if (!hasNativeAlpha && options?.cleanTextFromPlate !== false && extractedObjectsCount > 0) {
    shadowLayerDataUrl = await extractStudioShadowLayer(rgb, width, height).catch(() => undefined);
  }

  if (!hasNativeAlpha && separableBgMaskFullRes) {
    const outRgba = new Uint8Array(width * height * 4);
    for (let p = 0; p < width * height; p++) {
      const p3 = p * 3;
      const p4 = p * 4;
      outRgba[p4] = rgb[p3];
      outRgba[p4 + 1] = rgb[p3 + 1];
      outRgba[p4 + 2] = rgb[p3 + 2];
      outRgba[p4 + 3] = separableBgMaskFullRes[p] === 1 ? 0 : 255;
    }
    alphaCleanPlateRgba = outRgba;
    cleanPlateGenerated = true;
  }

  const hasAlphaBackdrop = Boolean(hasNativeAlpha || alphaCleanPlateRgba);
  const cleanPlateBuffer = alphaCleanPlateRgba
    ? await sharp(alphaCleanPlateRgba, { raw: { width, height, channels: 4 } })
        .png({ compressionLevel: 8 })
        .toBuffer()
    : await sharp(rgb, { raw: { width, height, channels: 3 } })
        .jpeg({ quality: 88, mozjpeg: true })
        .toBuffer();

  return {
    cleanPlateBuffer,
    originalPreviewBuffer,
    sceneMeta: {
      sourceFormat: options?.sourceFormat || 'jpg',
      decompositionMethod,
      canvasWidth: width,
      canvasHeight: height,
      aspectRatio: inferAspectRatioFromDimensions(width, height),
      originalBytes,
      optimizedBytes: cleanPlateBuffer.byteLength,
      cleanPlateGenerated,
      ...(hasAlphaBackdrop ? { hasAlphaBackdrop: true } : {}),
      ...(extractedBgColors?.length ? { extractedBgColors } : {}),
      ...(shadowLayerDataUrl ? { shadowLayerDataUrl } : {}),
      layers: sanitizeStudioEditableLayers(layers),
    },
  };
}

export function sanitizeSvgMarkup(rawSvg: string): string {
  return rawSvg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:xlink:)?href\s*=\s*(?:"(?:javascript:|https?:\/\/)[^"]*"|'(?:javascript:|https?:\/\/)[^']*')/gi, '')
    .trim();
}

export async function decomposeSvgBufferLocal(rawBuffer: Buffer): Promise<{
  cleanPlateBuffer: Buffer;
  originalPreviewBuffer: Buffer;
  sceneMeta: StudioDecomposedSceneMeta;
}> {
  const originalBytes = rawBuffer.byteLength;
  const svgText = sanitizeSvgMarkup(rawBuffer.toString('utf8'));
  if (!/<svg\b/i.test(svgText)) {
    throw new Error('Fichier SVG invalide ou vide.');
  }

  // Parse viewBox / width / height
  const vbMatch = svgText.match(/viewBox\s*=\s*["']\s*([-\d.]+)[,\s]+([-\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)\s*["']/i);
  const wMatch = svgText.match(/<svg[^>]*\bwidth\s*=\s*["']([\d.]+)/i);
  const hMatch = svgText.match(/<svg[^>]*\bheight\s*=\s*["']([\d.]+)/i);
  const vbX = vbMatch ? Number(vbMatch[1]) || 0 : 0;
  const vbY = vbMatch ? Number(vbMatch[2]) || 0 : 0;
  const vbW = vbMatch ? Math.max(10, Number(vbMatch[3]) || 1000) : Math.max(10, Number(wMatch?.[1]) || 1000);
  const vbH = vbMatch ? Math.max(10, Number(vbMatch[4]) || 1000) : Math.max(10, Number(hMatch?.[1]) || 1000);

  const scaleToMax = Math.min(1, 1400 / Math.max(vbW, vbH));
  const outW = Math.max(240, Math.round(vbW * scaleToMax));
  const outH = Math.max(240, Math.round(vbH * scaleToMax));

  const layers: StudioEditableLayer[] = [];
  const textTagRegex = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
  let m: RegExpExecArray | null;
  let idx = 0;

  while ((m = textTagRegex.exec(svgText)) !== null && idx < 16) {
    const attrs = m[1] || '';
    const inner = (m[2] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (!inner) continue;
    idx++;

    const xAttr = Number(attrs.match(/\bx\s*=\s*["']([-\d.]+)/i)?.[1] ?? vbX + vbW * 0.1);
    const yAttr = Number(attrs.match(/\by\s*=\s*["']([-\d.]+)/i)?.[1] ?? vbY + vbH * 0.2);
    const fontSizeRaw = Number(
      attrs.match(/font-size\s*[:=]\s*["']?([\d.]+)/i)?.[1] ?? vbH * 0.045
    );
    const fillMatch = attrs.match(/fill\s*[:=]\s*["']?(#[0-9a-fA-F]{3,6})/i)?.[1];
    const colorHex =
      fillMatch && fillMatch.length === 4
        ? `#${fillMatch[1]}${fillMatch[1]}${fillMatch[2]}${fillMatch[2]}${fillMatch[3]}${fillMatch[3]}`
        : fillMatch || '#ffffff';
    const anchorMatch = attrs.match(/text-anchor\s*[:=]\s*["']?(start|middle|end)/i)?.[1];
    const align: 'left' | 'center' | 'right' =
      anchorMatch === 'middle' ? 'center' : anchorMatch === 'end' ? 'right' : 'left';

    const fontSizePct = Math.max(1.8, Math.min(16, (fontSizeRaw / vbH) * 100));
    const estWPct = Math.max(16, Math.min(88, inner.length * fontSizePct * 0.55));
    const rawXPct = ((xAttr - vbX) / vbW) * 100;
    const xPct =
      align === 'center'
        ? Math.max(2, Math.min(94 - estWPct, rawXPct - estWPct / 2))
        : align === 'right'
        ? Math.max(2, Math.min(94 - estWPct, rawXPct - estWPct))
        : Math.max(2, Math.min(90, rawXPct));
    const yPct = Math.max(2, Math.min(92, ((yAttr - vbY - fontSizeRaw * 0.85) / vbH) * 100));
    const hPct = Math.max(4, Math.min(30, fontSizePct * 1.45));
    const role = classifyTextLayerRole(inner, fontSizePct, yPct);

    layers.push({
      id: `svg_txt_${idx}`,
      role,
      label:
        role === 'title'
          ? 'Titre principal'
          : role === 'price_badge'
          ? 'Prix / Promo'
          : role === 'cta_button'
          ? 'Bouton CTA'
          : 'Sous-titre',
      xPct,
      yPct,
      wPct: estWPct,
      hPct,
      text: inner.slice(0, 140),
      fontSizePct,
      fontWeight: role === 'title' || role === 'price_badge' ? 'black' : 'bold',
      align,
      color: colorHex,
      bgColor: null,
      zIndex: 20 + idx,
    });
  }

  // Extract top-level visual objects/groups (<g>, <rect>, <circle>, <ellipse>, <polygon>, <path>, <image>) outside background
  const innerSvgMatch = svgText.match(/<svg\b[^>]*>([\s\S]*)<\/svg>/i);
  const svgInner = innerSvgMatch ? innerSvgMatch[1] : '';
  const defsMatches = svgInner.match(/<(?:defs|style)\b[\s\S]*?<\/(?:defs|style)>/gi) || [];
  const defsMarkup = defsMatches.join('\n');

  const extractTopLevelNodes = (body: string): Array<{ tag: string; full: string; start: number; end: number }> => {
    const out: Array<{ tag: string; full: string; start: number; end: number }> = [];
    const voidTags = new Set(['path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line', 'image', 'use']);
    let pos = 0;
    while (pos < body.length) {
      const lt = body.indexOf('<', pos);
      if (lt < 0) break;
      if (body.startsWith('<!--', lt)) {
        const endC = body.indexOf('-->', lt + 4);
        pos = endC >= 0 ? endC + 3 : body.length;
        continue;
      }
      if (body[lt + 1] === '/' || body[lt + 1] === '?' || body[lt + 1] === '!') {
        const gt = body.indexOf('>', lt);
        pos = gt >= 0 ? gt + 1 : body.length;
        continue;
      }
      const tagM = body.slice(lt).match(/^<([a-zA-Z0-9:_-]+)/);
      if (!tagM) {
        pos = lt + 1;
        continue;
      }
      const tag = tagM[1].toLowerCase();
      const openEnd = body.indexOf('>', lt);
      if (openEnd < 0) break;
      const isSelfClosing = body[openEnd - 1] === '/';
      if (isSelfClosing) {
        out.push({ tag, full: body.slice(lt, openEnd + 1), start: lt, end: openEnd + 1 });
        pos = openEnd + 1;
        continue;
      }
      // Find matching closing tag
      let depth = 1;
      let scan = openEnd + 1;
      const openRe = new RegExp(`<${tag}\\b`, 'gi');
      const closeRe = new RegExp(`</${tag}\\s*>`, 'gi');
      let endIdx = body.length;
      while (scan < body.length && depth > 0) {
        openRe.lastIndex = scan;
        closeRe.lastIndex = scan;
        const no = openRe.exec(body);
        const nc = closeRe.exec(body);
        if (!nc) break;
        if (no && no.index < nc.index) {
          const gt2 = body.indexOf('>', no.index);
          if (gt2 >= 0 && body[gt2 - 1] !== '/') {
            depth++;
          }
          scan = (gt2 >= 0 ? gt2 : no.index) + 1;
        } else {
          depth--;
          if (depth === 0) {
            endIdx = nc.index + nc[0].length;
            break;
          }
          scan = nc.index + nc[0].length;
        }
      }
      out.push({ tag, full: body.slice(lt, endIdx), start: lt, end: endIdx });
      pos = endIdx;
      void voidTags;
    }
    return out;
  };

  let cleanSvgBody = svgInner.replace(/<text\b[^>]*>[\s\S]*?<\/text>/gi, '');
  cleanSvgBody = cleanSvgBody.replace(
    /<g\b[^>]*id\s*=\s*["'][^"']*(?:logo|brand|placeholder|product)[^"']*["'][^>]*>[\s\S]*?<\/g>/gi,
    ''
  );

  const visualTags = new Set(['g', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'path', 'image']);
  const extractedBgColors: string[] = [];
  let topNodes = extractTopLevelNodes(cleanSvgBody).filter((n) => visualTags.has(n.tag));

  // Unwrap nested wrapper <g> containers (up to 4 levels) for Illustrator/Figma SVGs
  for (let depth = 0; depth < 4; depth++) {
    if (topNodes.length <= 2 && topNodes.some((n) => n.tag === 'g')) {
      let unwrappedAny = false;
      const expanded: typeof topNodes = [];
      for (const n of topNodes) {
        if (n.tag === 'g') {
          const innerOpenEnd = n.full.indexOf('>');
          const innerCloseStart = n.full.lastIndexOf('</');
          if (innerOpenEnd > 0 && innerCloseStart > innerOpenEnd) {
            const innerBody = n.full.slice(innerOpenEnd + 1, innerCloseStart);
            const kids = extractTopLevelNodes(innerBody).filter((k) => visualTags.has(k.tag));
            if (kids.length > 0) {
              expanded.push(...kids);
              unwrappedAny = true;
              continue;
            }
          }
        }
        expanded.push(n);
      }
      if (unwrappedAny) {
        topNodes = expanded;
      } else {
        break;
      }
    } else {
      break;
    }
  }

  const snippetsToStrip: string[] = [];
  let svgObjCount = 0;

  for (const node of topNodes) {
    if (svgObjCount >= 18) break;
    const idAttr = node.full.match(/\bid\s*=\s*["']([^"']+)["']/i)?.[1] || '';
    const fillHexMatch = node.full.match(/\bfill\s*[:=]\s*["']?(#[0-9a-fA-F]{6})/i)?.[1];
    if (/^(?:bg|background|fond|backdrop|canvas)$/i.test(idAttr)) {
      if (fillHexMatch && !extractedBgColors.includes(fillHexMatch)) extractedBgColors.push(fillHexMatch);
      snippetsToStrip.push(node.full);
      continue;
    }

    // Quick geometry check for full-canvas background <rect>
    if (node.tag === 'rect') {
      const rwAttr = node.full.match(/\bwidth\s*=\s*["']([^"']+)["']/i)?.[1] || '';
      const rhAttr = node.full.match(/\bheight\s*=\s*["']([^"']+)["']/i)?.[1] || '';
      const isFullW = rwAttr.trim() === '100%' || Number(rwAttr) >= vbW * 0.86;
      const isFullH = rhAttr.trim() === '100%' || Number(rhAttr) >= vbH * 0.86;
      if (isFullW && isFullH) {
        if (fillHexMatch && !extractedBgColors.includes(fillHexMatch)) extractedBgColors.push(fillHexMatch);
        snippetsToStrip.push(node.full);
        continue;
      }
    }

    const isoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vbX} ${vbY} ${vbW} ${vbH}" width="${outW}" height="${outH}">${defsMarkup}${node.full}</svg>`;
    try {
      const isoPng = new Resvg(isoSvg, { fitTo: { mode: 'width', value: outW } }).render().asPng();
      const { data: isoRaw, info: isoInfo } = await sharp(isoPng)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

      let minX = isoInfo.width;
      let minY = isoInfo.height;
      let maxX = -1;
      let maxY = -1;
      let solidPx = 0;
      for (let y = 0; y < isoInfo.height; y++) {
        for (let x = 0; x < isoInfo.width; x++) {
          const a = isoRaw[(y * isoInfo.width + x) * 4 + 3];
          if (a > 12) {
            solidPx++;
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (solidPx < 36 || maxX <= minX || maxY <= minY) continue;

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      const wRatio = bw / isoInfo.width;
      const hRatio = bh / isoInfo.height;
      if (wRatio >= 0.86 && hRatio >= 0.86) {
        if (fillHexMatch && !extractedBgColors.includes(fillHexMatch)) extractedBgColors.push(fillHexMatch);
        if (node.tag === 'rect' || node.tag === 'path') snippetsToStrip.push(node.full);
        continue;
      }

      const spriteBuf = await sharp(isoRaw, {
        raw: { width: isoInfo.width, height: isoInfo.height, channels: 4 },
      })
        .extract({ left: minX, top: minY, width: bw, height: bh })
        .resize(520, 520, { fit: 'inside', withoutEnlargement: true })
        .png({ compressionLevel: 8 })
        .toBuffer();

      svgObjCount++;
      layers.push({
        id: `svg_obj_${svgObjCount}`,
        role: 'object_slot',
        label: idAttr ? idAttr.replace(/[_-]+/g, ' ').slice(0, 32) : `Élément vectoriel #${svgObjCount}`,
        xPct: Math.round((minX / isoInfo.width) * 1000) / 10,
        yPct: Math.round((minY / isoInfo.height) * 1000) / 10,
        wPct: Math.round((bw / isoInfo.width) * 1000) / 10,
        hPct: Math.round((bh / isoInfo.height) * 1000) / 10,
        assetDataUrl: `data:image/png;base64,${spriteBuf.toString('base64')}`,
        removable: true,
        zIndex: 13 + svgObjCount,
      });
      snippetsToStrip.push(node.full);
    } catch {
      // Ignore unrenderable individual SVG node
    }
  }

  for (const snip of snippetsToStrip) {
    cleanSvgBody = cleanSvgBody.replace(snip, '');
  }

  const svgOpenTag = svgText.match(/<svg\b[^>]*>/i)?.[0] || `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vbX} ${vbY} ${vbW} ${vbH}">`;
  const cleanSvgText = `${svgOpenTag}${cleanSvgBody}</svg>`;

  // Always include a clean product slot & logo slot
  layers.unshift({
    id: 'svg_product_slot',
    role: 'product_slot',
    label: 'Votre Produit / Visuel',
    xPct: 22,
    yPct: 26,
    wPct: 56,
    hPct: 44,
    zIndex: 10,
  });
  layers.push({
    id: 'svg_logo_slot',
    role: 'logo_slot',
    label: 'Votre Logo',
    xPct: 6,
    yPct: 5,
    wPct: 18,
    hPct: 10,
    zIndex: 15,
  });

  // Render original SVG preview
  const origResvg = new Resvg(svgText, {
    fitTo: { mode: 'width', value: outW },
  });
  const origPng = origResvg.render().asPng();
  const originalPreviewBuffer = await sharp(origPng)
    .resize(1400, 1400, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#0f172a' })
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();

  // Keep clean SVG plate as transparent PNG so live background color gradients shine behind SVG shapes!
  const cleanResvg = new Resvg(cleanSvgText, {
    fitTo: { mode: 'width', value: outW },
  });
  const cleanPng = cleanResvg.render().asPng();
  const cleanPlateBuffer = await sharp(cleanPng)
    .resize(1400, 1400, { fit: 'inside', withoutEnlargement: true })
    .png({ compressionLevel: 8 })
    .toBuffer();

  return {
    cleanPlateBuffer,
    originalPreviewBuffer,
    sceneMeta: {
      sourceFormat: 'svg',
      decompositionMethod: 'svg_dom',
      canvasWidth: outW,
      canvasHeight: outH,
      aspectRatio: inferAspectRatioFromDimensions(outW, outH),
      originalBytes,
      optimizedBytes: cleanPlateBuffer.byteLength,
      cleanPlateGenerated: idx > 0 || svgObjCount > 0 || extractedBgColors.length > 0,
      hasAlphaBackdrop: true,
      ...(extractedBgColors.length > 0 ? { extractedBgColors } : {}),
      layers: sanitizeStudioEditableLayers(layers),
    },
  };
}

function parseGhostscriptTxtWriteXml(xmlText: string): Array<{
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}> {
  const out: Array<{ text: string; x0: number; y0: number; x1: number; y1: number }> = [];
  const lineRegex = /<line\b[^>]*bbox=["']([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)["'][^>]*>([\s\S]*?)<\/line>/gi;
  let m: RegExpExecArray | null;
  while ((m = lineRegex.exec(xmlText)) !== null && out.length < 24) {
    const x0 = Number(m[1]);
    const y0 = Number(m[2]);
    const x1 = Number(m[3]);
    const y1 = Number(m[4]);
    const chars = Array.from((m[5] || '').matchAll(/<char\b[^>]*c=["']([^"']*)["']/gi)).map((c) => c[1]);
    const text = chars.join('').replace(/\s+/g, ' ').trim();
    if (text.length >= 2 && Number.isFinite(x0) && x1 > x0 && y1 > y0) {
      out.push({ text, x0, y0, x1, y1 });
    }
  }
  return out;
}

export async function decomposeVectorAiOrEpsBuffer(
  rawBuffer: Buffer,
  ext: 'ai' | 'eps'
): Promise<{
  cleanPlateBuffer: Buffer;
  originalPreviewBuffer: Buffer;
  sceneMeta: StudioDecomposedSceneMeta;
}> {
  const headerStr = rawBuffer.subarray(0, 64).toString('latin1');
  const isPdfCompat = headerStr.includes('%PDF-');
  const isPostScript = headerStr.includes('%!PS-Adobe') || headerStr.includes('%!');
  if (!isPdfCompat && !isPostScript) {
    throw new Error(
      `Ce fichier .${ext.toUpperCase()} ne contient ni entête PDF ni PostScript valide. Exportez-le en .AI (Compatible PDF), .EPS, .SVG ou .PSD.`
    );
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `wa_vec_${ext}_`));
  try {
    const inPath = path.join(tmpDir, `input.${ext}`);
    const outPngPath = path.join(tmpDir, 'render.png');
    const outTxtXmlPath = path.join(tmpDir, 'text.xml');
    fs.writeFileSync(inPath, rawBuffer);

    const fontMapEntries: string[] = [];
    const sansReg = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
    const sansBold = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
    const serifReg = '/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf';
    const serifBold = '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf';
    const monoReg = '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf';
    const monoBold = '/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf';
    if (fs.existsSync(sansReg)) {
      for (const name of ['Helvetica', 'Helvetica-Oblique', 'Arial', 'ArialMT', 'NimbusSans-Regular']) {
        fontMapEntries.push(`/${name} (${sansReg}) ;`);
      }
    }
    if (fs.existsSync(sansBold)) {
      for (const name of ['Helvetica-Bold', 'Helvetica-BoldOblique', 'Arial-Bold', 'Arial-BoldMT', 'NimbusSans-Bold']) {
        fontMapEntries.push(`/${name} (${sansBold}) ;`);
      }
    }
    if (fs.existsSync(serifReg)) {
      for (const name of ['Times-Roman', 'TimesNewRomanPSMT', 'NimbusRoman-Regular']) {
        fontMapEntries.push(`/${name} (${serifReg}) ;`);
      }
    }
    if (fs.existsSync(serifBold)) {
      for (const name of ['Times-Bold', 'TimesNewRomanPS-BoldMT', 'NimbusRoman-Bold']) {
        fontMapEntries.push(`/${name} (${serifBold}) ;`);
      }
    }
    if (fs.existsSync(monoReg)) {
      fontMapEntries.push(`/Courier (${monoReg}) ;`);
    }
    if (fs.existsSync(monoBold)) {
      fontMapEntries.push(`/Courier-Bold (${monoBold}) ;`);
    }
    const gsFontArgs: string[] = [];
    if (fontMapEntries.length > 0) {
      fs.writeFileSync(path.join(tmpDir, 'Fontmap'), fontMapEntries.join('\n'), 'utf8');
      gsFontArgs.push(`-I${tmpDir}`, '-sFONTPATH=/usr/share/fonts/truetype/dejavu:/usr/share/fonts/truetype/noto');
    }

    try {
      await execFileAsync(
        'gs',
        [
          '-dSAFER',
          '-dBATCH',
          '-dNOPAUSE',
          '-dFirstPage=1',
          '-dLastPage=1',
          ...(ext === 'eps' ? ['-dEPSCrop'] : []),
          ...gsFontArgs,
          '-r180',
          '-sDEVICE=pngalpha',
          '-dTextAlphaBits=4',
          '-dGraphicsAlphaBits=4',
          `-sOutputFile=${outPngPath}`,
          inPath,
        ],
        { timeout: 25_000 }
      );
    } catch {
      throw new Error(
        ext === 'ai'
          ? 'Ce fichier .AI a été sauvegardé sans « Compatibilité PDF ». Ré-enregistrez-le dans Illustrator avec « Créer un fichier PDF compatible » ou en .SVG / .PSD.'
          : 'Impossible de décoder ce fichier .EPS avec Ghostscript. Vérifiez qu’il n’est pas corrompu ou exportez-le en .SVG / .PSD.'
      );
    }

    if (!fs.existsSync(outPngPath)) {
      throw new Error(`Rendu .${ext.toUpperCase()} vide.`);
    }

    const renderedPngBuf = fs.readFileSync(outPngPath);
    const seedLayers: StudioEditableLayer[] = [];

    // Try extracting native PDF/PS vector text geometry via Ghostscript txtwrite (if not outlined into curves)
    try {
      await execFileAsync(
        'gs',
        [
          '-dSAFER',
          '-dBATCH',
          '-dNOPAUSE',
          '-dFirstPage=1',
          '-dLastPage=1',
          ...(ext === 'eps' ? ['-dEPSCrop'] : []),
          ...gsFontArgs,
          '-r150',
          '-sDEVICE=txtwrite',
          '-dTextFormat=2',
          `-sOutputFile=${outTxtXmlPath}`,
          inPath,
        ],
        { timeout: 12_000 }
      );
      if (fs.existsSync(outTxtXmlPath)) {
        const xml = fs.readFileSync(outTxtXmlPath, 'utf8');
        const pageMatch = xml.match(/<page\b[^>]*width=["']([\d.]+)["'][^>]*height=["']([\d.]+)["']/i);
        const pageW = Number(pageMatch?.[1] || 0);
        const pageH = Number(pageMatch?.[2] || 0);
        const parsedLines = parseGhostscriptTxtWriteXml(xml);
        if (pageW > 0 && pageH > 0 && parsedLines.length > 0) {
          parsedLines.forEach((ln, idx) => {
            const xPct = Math.max(2, Math.min(90, (ln.x0 / pageW) * 100));
            const yPct = Math.max(2, Math.min(90, (ln.y0 / pageH) * 100));
            const wPct = Math.max(8, Math.min(94 - xPct, ((ln.x1 - ln.x0) / pageW) * 100 + 2));
            const hPct = Math.max(4, Math.min(35, ((ln.y1 - ln.y0) / pageH) * 100 + 1));
            const fontSizePct = Math.max(1.8, Math.min(14, hPct * 0.8));
            const role = classifyTextLayerRole(ln.text, fontSizePct, yPct);
            seedLayers.push({
              id: `vec_txt_${idx + 1}`,
              role,
              label:
                role === 'title'
                  ? 'Titre principal'
                  : role === 'price_badge'
                  ? 'Prix / Promo'
                  : role === 'cta_button'
                  ? 'Bouton CTA'
                  : 'Sous-titre',
              xPct,
              yPct,
              wPct,
              hPct,
              text: ln.text,
              fontSizePct,
              fontWeight: role === 'title' || role === 'price_badge' ? 'black' : 'bold',
              align: xPct < 20 ? 'left' : xPct + wPct > 80 ? 'right' : 'center',
              color: '#ffffff',
              zIndex: 20 + idx,
            });
          });
        }
      }
    } catch {
      // txtwrite optional; 4-pass OCR handles outlined curve texts cleanly
    }

    const decomposed = await decomposeRasterFourPass(renderedPngBuf, {
      sourceFormat: ext,
      cleanTextFromPlate: true,
      seedLayers,
    });

    return {
      ...decomposed,
      sceneMeta: {
        ...decomposed.sceneMeta,
        sourceFormat: ext,
        decompositionMethod: 'vector_pdf_eps',
        originalBytes: rawBuffer.byteLength,
      },
    };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
}
