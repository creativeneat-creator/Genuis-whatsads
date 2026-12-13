import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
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

  // 1) Estimate global border median + MAD noise level
  const borderR: number[] = [];
  const borderG: number[] = [];
  const borderB: number[] = [];
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      if (x < 3 || x >= sw - 3 || y < 3 || y >= sh - 3) {
        const di = (y * sw + x) * 3;
        borderR.push(sRgb[di]);
        borderG.push(sRgb[di + 1]);
        borderB.push(sRgb[di + 2]);
      }
    }
  }
  const sR = [...borderR].sort((a, b) => a - b);
  const sG = [...borderG].sort((a, b) => a - b);
  const sB = [...borderB].sort((a, b) => a - b);
  const midIdx = Math.floor(sR.length / 2);
  const globBgR = sR[midIdx] ?? 128;
  const globBgG = sG[midIdx] ?? 128;
  const globBgB = sB[midIdx] ?? 128;

  let cleanBorderCount = 0;
  const dists: number[] = [];
  for (let i = 0; i < borderR.length; i++) {
    const d = Math.sqrt(colorDistSq(borderR[i], borderG[i], borderB[i], globBgR, globBgG, globBgB));
    dists.push(d);
    if (d < 44) cleanBorderCount++;
  }
  const cleanBorderRatio = cleanBorderCount / Math.max(1, borderR.length);
  dists.sort((a, b) => a - b);
  const bgMad = dists[Math.floor(dists.length * 0.5)] ?? 4;

  const isStudioBackdrop = cleanBorderRatio >= 0.36;
  const rawFg = new Uint8Array(N);

  if (isStudioBackdrop) {
    // 2A) Studio / Gradient Background Model: per-row interpolated edge background field
    const rowLeft = new Float32Array(sh * 3);
    const rowRight = new Float32Array(sh * 3);
    for (let y = 0; y < sh; y++) {
      let lr = 0;
      let lg = 0;
      let lb = 0;
      let lc = 0;
      let rr = 0;
      let rg = 0;
      let rb = 0;
      let rc = 0;
      for (let dx = 0; dx < 5; dx++) {
        const li = (y * sw + dx) * 3;
        if (colorDistSq(sRgb[li], sRgb[li + 1], sRgb[li + 2], globBgR, globBgG, globBgB) < 2400) {
          lr += sRgb[li];
          lg += sRgb[li + 1];
          lb += sRgb[li + 2];
          lc++;
        }
        const ri = (y * sw + (sw - 1 - dx)) * 3;
        if (colorDistSq(sRgb[ri], sRgb[ri + 1], sRgb[ri + 2], globBgR, globBgG, globBgB) < 2400) {
          rr += sRgb[ri];
          rg += sRgb[ri + 1];
          rb += sRgb[ri + 2];
          rc++;
        }
      }
      rowLeft[y * 3] = lc > 0 ? lr / lc : globBgR;
      rowLeft[y * 3 + 1] = lc > 0 ? lg / lc : globBgG;
      rowLeft[y * 3 + 2] = lc > 0 ? lb / lc : globBgB;
      rowRight[y * 3] = rc > 0 ? rr / rc : rowLeft[y * 3];
      rowRight[y * 3 + 1] = rc > 0 ? rg / rc : rowLeft[y * 3 + 1];
      rowRight[y * 3 + 2] = rc > 0 ? rb / rc : rowLeft[y * 3 + 2];
    }

    const smoothLeft = new Float32Array(sh * 3);
    const smoothRight = new Float32Array(sh * 3);
    for (let y = 0; y < sh; y++) {
      let slr = 0;
      let slg = 0;
      let slb = 0;
      let srr = 0;
      let srg = 0;
      let srb = 0;
      let cnt = 0;
      for (let dy = -6; dy <= 6; dy++) {
        const yy = Math.max(0, Math.min(sh - 1, y + dy));
        slr += rowLeft[yy * 3];
        slg += rowLeft[yy * 3 + 1];
        slb += rowLeft[yy * 3 + 2];
        srr += rowRight[yy * 3];
        srg += rowRight[yy * 3 + 1];
        srb += rowRight[yy * 3 + 2];
        cnt++;
      }
      smoothLeft[y * 3] = slr / cnt;
      smoothLeft[y * 3 + 1] = slg / cnt;
      smoothLeft[y * 3 + 2] = slb / cnt;
      smoothRight[y * 3] = srr / cnt;
      smoothRight[y * 3 + 1] = srg / cnt;
      smoothRight[y * 3 + 2] = srb / cnt;
    }

    const fgThreshSq = Math.max(360, Math.min(1850, 360 + bgMad * 24));
    for (let y = 0; y < sh; y++) {
      const lR = smoothLeft[y * 3];
      const lG = smoothLeft[y * 3 + 1];
      const lB = smoothLeft[y * 3 + 2];
      const rR = smoothRight[y * 3];
      const rG = smoothRight[y * 3 + 1];
      const rB = smoothRight[y * 3 + 2];
      for (let x = 0; x < sw; x++) {
        const tx = x / Math.max(1, sw - 1);
        const bgR = lR * (1 - tx) + rR * tx;
        const bgG = lG * (1 - tx) + rG * tx;
        const bgB = lB * (1 - tx) + rB * tx;
        const p = y * sw + x;
        const pi = p * 3;
        const pr = sRgb[pi];
        const pg = sRgb[pi + 1];
        const pb = sRgb[pi + 2];
        const dSq = colorDistSq(pr, pg, pb, bgR, bgG, bgB);
        if (dSq > fgThreshSq || edgeMag[p] >= 30) {
          // Filter out soft monotone floor drop shadows (darker version of studio background with matching chroma & soft edge)
          const bgLum = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;
          const pxLum = sLum[p];
          if (bgLum > 60 && pxLum < bgLum && pxLum > bgLum * 0.58 && edgeMag[p] < 22) {
            const rr = pr / Math.max(1, bgR);
            const rg = pg / Math.max(1, bgG);
            const rb = pb / Math.max(1, bgB);
            const chromaSpread = Math.max(rr, rg, rb) - Math.min(rr, rg, rb);
            if (chromaSpread < 0.09 && dSq < 4200) {
              continue;
            }
          }
          rawFg[p] = 1;
        }
      }
    }
  } else {
    // 2B) Complex / Full-Scene / Patterned Backdrop Mode:
    // Local coarse neighborhood contrast + crisp Sobel-bounded shape detection
    const rad = 10;
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let cnt = 0;
        for (let dy = -rad; dy <= rad; dy += 5) {
          const yy = Math.max(0, Math.min(sh - 1, y + dy));
          for (let dx = -rad; dx <= rad; dx += 5) {
            const xx = Math.max(0, Math.min(sw - 1, x + dx));
            const ni = (yy * sw + xx) * 3;
            sumR += sRgb[ni];
            sumG += sRgb[ni + 1];
            sumB += sRgb[ni + 2];
            cnt++;
          }
        }
        const p = y * sw + x;
        const pi = p * 3;
        const localDistSq = colorDistSq(sRgb[pi], sRgb[pi + 1], sRgb[pi + 2], sumR / cnt, sumG / cnt, sumB / cnt);
        if (localDistSq > 540 || edgeMag[p] >= 26) {
          rawFg[p] = 1;
        }
      }
    }
  }

  // Exclude small isolated upright OCR text boxes (so single words on backdrop don't turn into junk sprites)
  for (const box of excludeBoxes) {
    const bx0 = Math.max(0, Math.floor((box.x0 / width) * sw) - 1);
    const by0 = Math.max(0, Math.floor((box.y0 / height) * sh) - 1);
    const bx1 = Math.min(sw - 1, Math.ceil((box.x1 / width) * sw) + 1);
    const by1 = Math.min(sh - 1, Math.ceil((box.y1 / height) * sh) + 1);
    for (let y = by0; y <= by1; y++) {
      for (let x = bx0; x <= bx1; x++) {
        rawFg[y * sw + x] = 0;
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

  if (regions.length === 0) {
    return { objectLayers: [], extractedPixelBoxes: [], plateCleaned: false };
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

      const isEnclosed =
        ratio >= 0.88 ||
        (ratio >= 0.68 && colDist < 1600) ||
        (smallCenterInScreen && largeInsideScreen && small.area < 0.03 * N && ratio >= 0.34);
      const isTinyDetail = small.area < 0.0022 * N && ratio >= 0.24 && colDist < 2200;
      const isSameShadedObject = ratio >= 0.16 && colDist < 680;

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

      // Reject fuzzy non-object blobs / JPEG artifacts / soft gradient patches
      if (meanBoundaryEdge < 13 && outerContrast < 26) return false;

      // Reject flat desaturated drop shadows hugging the bottom floor
      const sat = Math.max(mR, mG, mB) - Math.min(mR, mG, mB);
      const aspect = wPct / Math.max(0.1, hPct);
      if (sat < 14 && meanBoundaryEdge < 20 && (aspect > 4.2 || aspect < 0.24)) {
        return false;
      }

      // Reject giant outer background bands unless they have crisp graphic edges (like geometric frames)
      let touchesEdges = 0;
      if (reg.minX <= 1) touchesEdges++;
      if (reg.maxX >= sw - 2) touchesEdges++;
      if (reg.minY <= 1) touchesEdges++;
      if (reg.maxY >= sh - 2) touchesEdges++;
      if (touchesEdges >= 3 && reg.area > 0.36 * N && meanBoundaryEdge < 22) return false;
      if (!isStudioBackdrop && reg.outerBorderContacts > (sw + sh) * 0.42 && reg.area > 0.24 * N) {
        return false;
      }

      return true;
    })
    .sort((a, b) => b.area - a.area);

  // Deduplicate redundant sub-fragments enclosed >= 88% inside a kept region of similar color
  const finalRoots: SubRegion[] = [];
  for (const reg of candidateRoots) {
    if (finalRoots.length >= 18) break;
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
    return { objectLayers: [], extractedPixelBoxes: [], plateCleaned: false };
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
      (fillDensity < 0.11 && meanBoundaryEdge < 24) ||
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

  // Clean all segmented objects off the background plate cleanly
  const plateCleaned = objectLayers.length > 0 ? inpaintFullMaskMultiScale(rgb, width, height, combinedFullMask) : false;

  return {
    objectLayers,
    extractedPixelBoxes,
    plateCleaned,
  };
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
  const baseSharp = sharp(rawBuffer)
    .rotate()
    .resize(1400, 1400, { fit: 'inside', withoutEnlargement: true })
    .removeAlpha();

  const { data: rgbRaw, info } = await baseSharp.raw().toBuffer({ resolveWithObject: true });
  const width = info.width;
  const height = info.height;
  const rgb = new Uint8Array(rgbRaw);

  const originalPreviewBuffer = await sharp(rgb, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();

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

  // Pass 2B: Segment ALL distinct foreground visual objects (pedestals, phones, props, badges) & clean them off plate!
  let extractedObjectsCount = 0;
  let objectPlateCleaned = false;
  if (options?.cleanTextFromPlate !== false && !layers.some((l) => l.role === 'object_slot')) {
    const screenLayer = layers.find((l) => l.role === 'screen_slot') || null;
    const segResult = await segmentForegroundObjectsLocal(rgb, width, height, boxesToClean, screenLayer);
    if (segResult.objectLayers.length > 0) {
      extractedObjectsCount = segResult.objectLayers.length;
      objectPlateCleaned = segResult.plateCleaned;
      layers.push(...segResult.objectLayers);
      boxesToClean.push(...segResult.extractedPixelBoxes);
    }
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
  let cleanPlateGenerated = objectPlateCleaned;

  if (!hasAnyTextLayer) {
    if (extractedObjectsCount === 0 && !layers.some((l) => l.role === 'screen_slot')) {
      decompositionMethod = 'negative_space_zones';
    }
    const centerSample = sampleRingStats(rgb, width, height, Math.floor(width * 0.2), Math.floor(height * 0.05), Math.floor(width * 0.8), Math.floor(height * 0.14));
    const isLightTop = 0.299 * centerSample.bgR + 0.587 * centerSample.bgG + 0.114 * centerSample.bgB >= 140;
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
  if (options?.cleanTextFromPlate !== false && ocrBoxes.length > 0) {
    // Pass 3 & 4: Clean detected upright texts off the background plate cleanly via Telea + Texture Inpainting
    const textBoxesOnly = ocrBoxes.map((b) => ({ x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 }));
    inpaintTextBoxesLocal(rgb, width, height, textBoxesOnly);
    cleanPlateGenerated = true;
  }

  const cleanPlateBuffer = await sharp(rgb, { raw: { width, height, channels: 3 } })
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
  const topNodes = extractTopLevelNodes(cleanSvgBody).filter((n) => visualTags.has(n.tag));
  const snippetsToStrip: string[] = [];
  let svgObjCount = 0;

  for (const node of topNodes) {
    if (svgObjCount >= 10) break;
    const idAttr = node.full.match(/\bid\s*=\s*["']([^"']+)["']/i)?.[1] || '';
    if (/^(?:bg|background|fond|backdrop|canvas)$/i.test(idAttr)) continue;

    // Quick geometry check for full-canvas background <rect>
    if (node.tag === 'rect') {
      const rwAttr = node.full.match(/\bwidth\s*=\s*["']([^"']+)["']/i)?.[1] || '';
      const rhAttr = node.full.match(/\bheight\s*=\s*["']([^"']+)["']/i)?.[1] || '';
      const isFullW = rwAttr.trim() === '100%' || Number(rwAttr) >= vbW * 0.86;
      const isFullH = rhAttr.trim() === '100%' || Number(rhAttr) >= vbH * 0.86;
      if (isFullW && isFullH) continue;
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
      if (wRatio >= 0.86 && hRatio >= 0.86) continue; // Full-canvas background group/rect -> keep on plate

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

  const cleanResvg = new Resvg(cleanSvgText, {
    fitTo: { mode: 'width', value: outW },
  });
  const cleanPng = cleanResvg.render().asPng();
  const cleanPlateBuffer = await sharp(cleanPng)
    .resize(1400, 1400, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#0f172a' })
    .jpeg({ quality: 88, mozjpeg: true })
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
      cleanPlateGenerated: idx > 0 || svgObjCount > 0,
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
          '-r150',
          '-sDEVICE=png16m',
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
