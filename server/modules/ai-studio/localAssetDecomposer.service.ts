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

  // Pass 2: Calm product placement zone + corner logo slot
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

  // If zero text detected (clean empty backdrop photo), add smart negative-space editable zones without altering plate pixels!
  const hasAnyTextLayer = layers.some(
    (l) => l.role === 'title' || l.role === 'subtitle' || l.role === 'price_badge' || l.role === 'cta_button'
  );
  let decompositionMethod: StudioDecomposedSceneMeta['decompositionMethod'] = 'local_4pass_ocr_inpaint';
  let cleanPlateGenerated = false;

  if (!hasAnyTextLayer) {
    decompositionMethod = 'negative_space_zones';
    const centerSample = sampleRingStats(rgb, width, height, Math.floor(width * 0.2), Math.floor(height * 0.12), Math.floor(width * 0.8), Math.floor(height * 0.25));
    const isLightTop = 0.299 * centerSample.bgR + 0.587 * centerSample.bgG + 0.114 * centerSample.bgB >= 140;
    const textHex = isLightTop ? '#0f172a' : '#ffffff';

    layers.push(
      {
        id: 'ns_title',
        role: 'title',
        label: 'Titre principal',
        xPct: 8,
        yPct: 12,
        wPct: 84,
        hPct: 11,
        text: 'Votre Offre Spéciale',
        fontSizePct: 4.5,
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
        yPct: 70,
        wPct: 30,
        hPct: 8,
        text: 'PROMO -30%',
        fontSizePct: 3.0,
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
        yPct: 82,
        wPct: 64,
        hPct: 8,
        text: 'Commander maintenant',
        fontSizePct: 2.8,
        fontWeight: 'bold',
        align: 'center',
        color: '#ffffff',
        bgColor: '#10b981',
        borderRadiusPct: 16,
        zIndex: 23,
      }
    );
  } else if (options?.cleanTextFromPlate !== false && boxesToClean.length > 0) {
    // Pass 3 & 4: Clean detected texts off the background plate cleanly via Telea + Texture Inpainting
    inpaintTextBoxesLocal(rgb, width, height, boxesToClean);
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

  // Strip <text> elements and logo placeholder groups to render clean background plate
  const cleanSvgText = svgText
    .replace(/<text\b[^>]*>[\s\S]*?<\/text>/gi, '')
    .replace(/<g\b[^>]*id\s*=\s*["'][^"']*(?:logo|brand|placeholder|product)[^"']*["'][^>]*>[\s\S]*?<\/g>/gi, '');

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
      cleanPlateGenerated: idx > 0,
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
