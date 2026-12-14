import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { removeBackground as imglyRemoveBackground } from '@imgly/background-removal-node';
import sharp from 'sharp';

export interface FocusBoxNormalized {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StudioCutoutOptions {
  imageBuffer: Buffer;
  maxSide?: number;
  focusBox?: FocusBoxNormalized | null;
  baseCutoutBuffer?: Buffer | null;
  protectMaskBuffer?: Buffer | null;
  eraseMaskBuffer?: Buffer | null;
  smartExpand?: boolean;
  edgeTightness?: number;
  decontaminateColors?: boolean;
  skipIfAlreadyTransparent?: boolean;
}

export interface StudioCutoutResult {
  pngBuffer: Buffer;
  width: number;
  height: number;
  engineUsed: 'imgly_ai' | 'imgly_ai_focused' | 'imgly_ai_guided' | 'already_transparent' | 'floodfill_fallback';
  aiSucceeded: boolean;
  foregroundRatio: number;
}

function resolveImglyPublicPath(): string | undefined {
  const distDir = path.resolve(process.cwd(), 'node_modules/@imgly/background-removal-node/dist');
  if (fs.existsSync(path.join(distDir, 'resources.json'))) {
    return `${pathToFileURL(distDir).href}/`;
  }
  return undefined;
}

const IMGLY_PUBLIC_PATH = resolveImglyPublicPath();

/**
 * Separable morphological choke (tightness < 0) or expand (tightness > 0) on an 8-bit alpha array.
 */
function adjustAlphaTightness(alpha: Uint8Array, width: number, height: number, steps: number): Uint8Array {
  const count = Math.min(4, Math.abs(Math.round(steps)));
  if (count === 0) return alpha;
  const erode = steps < 0;
  let curr = new Uint8Array(alpha);
  let next = new Uint8Array(alpha.length);

  for (let s = 0; s < count; s++) {
    // Horizontal pass
    for (let y = 0; y < height; y++) {
      const rowOff = y * width;
      for (let x = 0; x < width; x++) {
        const xm1 = x > 0 ? curr[rowOff + x - 1] : curr[rowOff + x];
        const x0 = curr[rowOff + x];
        const xp1 = x + 1 < width ? curr[rowOff + x + 1] : curr[rowOff + x];
        next[rowOff + x] = erode ? Math.min(xm1, x0, xp1) : Math.max(xm1, x0, xp1);
      }
    }
    // Vertical pass
    for (let y = 0; y < height; y++) {
      const ym1 = Math.max(0, y - 1) * width;
      const y0 = y * width;
      const yp1 = Math.min(height - 1, y + 1) * width;
      for (let x = 0; x < width; x++) {
        const a = next[ym1 + x];
        const b = next[y0 + x];
        const c = next[yp1 + x];
        curr[y0 + x] = erode ? Math.min(a, b, c) : Math.max(a, b, c);
      }
    }
  }

  // Smooth 1px feather on newly adjusted edges so cutouts stay natural
  const smoothed = new Uint8Array(curr.length);
  for (let y = 0; y < height; y++) {
    const ym1 = Math.max(0, y - 1) * width;
    const y0 = y * width;
    const yp1 = Math.min(height - 1, y + 1) * width;
    for (let x = 0; x < width; x++) {
      const xm1 = Math.max(0, x - 1);
      const xp1 = Math.min(width - 1, x + 1);
      const center = curr[y0 + x];
      if (center === 0 || center === 255) {
        const avg =
          (curr[ym1 + x] + curr[yp1 + x] + curr[y0 + xm1] + curr[y0 + xp1] + center * 4) >> 3;
        smoothed[y0 + x] = avg;
      } else {
        smoothed[y0 + x] = center;
      }
    }
  }
  return smoothed;
}

/**
 * Edge color decontamination: removes background color spill (e.g. green leaves or bark tint)
 * along semi-transparent edges by sampling nearby solid interior subject pixels.
 */
function decontaminateEdgeColors(rgba: Uint8Array, width: number, height: number): void {
  const copy = new Uint8Array(rgba);
  const radius = 3;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const a = copy[idx + 3];
      if (a <= 6 || a >= 238) continue;

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let weightSum = 0;

      const yMin = Math.max(0, y - radius);
      const yMax = Math.min(height - 1, y + radius);
      const xMin = Math.max(0, x - radius);
      const xMax = Math.min(width - 1, x + radius);

      for (let ny = yMin; ny <= yMax; ny++) {
        for (let nx = xMin; nx <= xMax; nx++) {
          const nIdx = (ny * width + nx) * 4;
          const na = copy[nIdx + 3];
          if (na >= 240) {
            const distSq = (nx - x) * (nx - x) + (ny - y) * (ny - y) + 1;
            const w = na / distSq;
            sumR += copy[nIdx] * w;
            sumG += copy[nIdx + 1] * w;
            sumB += copy[nIdx + 2] * w;
            weightSum += w;
          }
        }
      }

      if (weightSum > 0) {
        const blend = Math.min(0.85, (240 - a) / 200);
        const cleanR = sumR / weightSum;
        const cleanG = sumG / weightSum;
        const cleanB = sumB / weightSum;
        rgba[idx] = Math.round(copy[idx] * (1 - blend) + cleanR * blend);
        rgba[idx + 1] = Math.round(copy[idx + 1] * (1 - blend) + cleanG * blend);
        rgba[idx + 2] = Math.round(copy[idx + 2] * (1 - blend) + cleanB * blend);
      }
    }
  }
}

/**
 * Smart color-aware bounded region segmentation for interactive user Protect (green) and Erase (red) brushes.
 * - Protected pixels are locked to alpha 255 and never crossed.
 * - Erase strokes erase under the brush and, when smartExpand is enabled, expand along similar background colors
 *   within a local radius bounded by strong image edges and protected zones.
 */
function applyGuidedRegionRefinement(params: {
  sourceRgba: Uint8Array;
  alpha: Uint8Array;
  protectAlpha: Uint8Array | null;
  eraseAlpha: Uint8Array | null;
  width: number;
  height: number;
  smartExpand: boolean;
}): void {
  const { sourceRgba, alpha, protectAlpha, eraseAlpha, width, height, smartExpand } = params;
  const total = width * height;

  // 1. Apply hard Protect shield first and record protected color centroids
  const protectedFlags = new Uint8Array(total);
  if (protectAlpha) {
    for (let i = 0; i < total; i++) {
      if (protectAlpha[i] > 28) {
        protectedFlags[i] = 1;
        alpha[i] = Math.max(alpha[i], Math.min(255, protectAlpha[i] > 90 ? 255 : alpha[i] + protectAlpha[i]));
        if (protectAlpha[i] >= 90) {
          alpha[i] = 255;
        }
      }
    }
  }

  // 2. Apply Erase strokes + smart color-bounded region growth
  if (eraseAlpha) {
    const visited = new Uint8Array(total);
    const queue = new Int32Array(total);
    let qHead = 0;
    let qTail = 0;

    // Seed points from erase strokes
    for (let i = 0; i < total; i++) {
      if (eraseAlpha[i] > 28 && !protectedFlags[i]) {
        alpha[i] = 0;
        if (smartExpand) {
          visited[i] = 1;
          queue[qTail++] = i;
        }
      }
    }

    if (smartExpand && qTail > 0) {
      // Compute seed average & distance budget from strokes to stop safely at edges & limit runaway flood
      const maxSearchDistPx = Math.round(Math.max(width, height) * 0.18);
      const seedOriginX = new Int16Array(total);
      const seedOriginY = new Int16Array(total);
      for (let q = 0; q < qTail; q++) {
        const idx = queue[q];
        seedOriginX[idx] = idx % width;
        seedOriginY[idx] = Math.floor(idx / width);
      }

      const colorTolSq = 44 * 44; // weighted RGB tolerance for natural textures (bark, rocks, grass, fabric)
      const stepTolSq = 28 * 28; // single-step edge barrier stops at crisp object boundaries

      while (qHead < qTail) {
        const curr = queue[qHead++];
        const cx = curr % width;
        const cy = Math.floor(curr / width);
        const cOff = curr * 4;
        const cr = sourceRgba[cOff];
        const cg = sourceRgba[cOff + 1];
        const cb = sourceRgba[cOff + 2];

        const ox = seedOriginX[curr];
        const oy = seedOriginY[curr];
        const oOff = (oy * width + ox) * 4;
        const or = sourceRgba[oOff];
        const og = sourceRgba[oOff + 1];
        const ob = sourceRgba[oOff + 2];

        const neighbors = [
          cx > 0 ? curr - 1 : -1,
          cx + 1 < width ? curr + 1 : -1,
          cy > 0 ? curr - width : -1,
          cy + 1 < height ? curr + width : -1,
        ];

        for (let k = 0; k < 4; k++) {
          const nb = neighbors[k];
          if (nb < 0 || visited[nb] || protectedFlags[nb]) continue;
          visited[nb] = 1;

          const nx = nb % width;
          const ny = Math.floor(nb / width);
          if (Math.abs(nx - ox) > maxSearchDistPx || Math.abs(ny - oy) > maxSearchDistPx) continue;

          const nOff = nb * 4;
          const nr = sourceRgba[nOff];
          const ng = sourceRgba[nOff + 1];
          const nbCol = sourceRgba[nOff + 2];

          const stepDistSq = (nr - cr) * (nr - cr) + (ng - cg) * (ng - cg) + (nbCol - cb) * (nbCol - cb);
          if (stepDistSq > stepTolSq) continue;

          const seedDistSq = (nr - or) * (nr - or) + (ng - og) * (ng - og) + (nbCol - ob) * (nbCol - ob);
          if (seedDistSq > colorTolSq) continue;

          alpha[nb] = 0;
          seedOriginX[nb] = ox;
          seedOriginY[nb] = oy;
          queue[qTail++] = nb;
        }
      }
    }
  }

  // Re-assert hard protect shield so nothing could overwrite user's green strokes
  if (protectAlpha) {
    for (let i = 0; i < total; i++) {
      if (protectAlpha[i] >= 90) {
        alpha[i] = 255;
      }
    }
  }
}

let activeCutoutWorkers = 0;
const cutoutWorkerQueue: Array<() => void> = [];

async function withCutoutWorkerSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (activeCutoutWorkers >= 1) {
    await new Promise<void>((resolve) => cutoutWorkerQueue.push(resolve));
  }
  activeCutoutWorkers += 1;
  try {
    return await fn();
  } finally {
    activeCutoutWorkers = Math.max(0, activeCutoutWorkers - 1);
    const next = cutoutWorkerQueue.shift();
    if (next) next();
  }
}

function readCgroupMemoryLimitMb(): number | null {
  const paths = [
    '/sys/fs/cgroup/memory.max',
    '/sys/fs/cgroup/memory/memory.limit_in_bytes',
  ];
  for (const p of paths) {
    try {
      if (!fs.existsSync(p)) continue;
      const raw = fs.readFileSync(p, 'utf8').trim();
      if (!raw || raw === 'max') continue;
      const bytes = Number(raw);
      if (Number.isFinite(bytes) && bytes > 0 && bytes < 1e14) {
        return Math.round(bytes / (1024 * 1024));
      }
    } catch {
      // ignore cgroup read failure on non-Linux hosts
    }
  }
  return null;
}

function canRunServerOnnxSafely(): { allowed: boolean; reason: string } {
  if (process.env.STUDIO_FORCE_SERVER_ONNX === 'true') {
    return { allowed: true, reason: 'forced' };
  }
  if (process.env.STUDIO_SERVER_ONNX_CUTOUT === 'false') {
    return { allowed: false, reason: 'disabled_by_env' };
  }
  const totalOsMb = Math.round(os.totalmem() / (1024 * 1024));
  const cgroupLimitMb = readCgroupMemoryLimitMb();
  const effectiveLimitMb = cgroupLimitMb ? Math.min(totalOsMb, cgroupLimitMb) : totalOsMb;
  const rssMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
  const headroomMb = effectiveLimitMb - rssMb;

  // ONNX Runtime + small weights + Node buffers routinely spike +450–650 MB RSS; guard Render 512MB/1GB instances from SIGKILL 502
  if (effectiveLimitMb <= 1450 || headroomMb < 520) {
    return {
      allowed: false,
      reason: `constrained_ram_limit_${effectiveLimitMb}mb_headroom_${headroomMb}mb`,
    };
  }
  return { allowed: true, reason: 'ok' };
}

async function runImglyOnPngBuffer(pngBuf: Buffer): Promise<Buffer> {
  return withCutoutWorkerSlot(async () => {
    const serverModel = process.env.STUDIO_SERVER_ONNX_MODEL === 'medium' ? 'medium' : 'small';
    const blobInput = new Blob([new Uint8Array(pngBuf)], { type: 'image/png' });
    const resultBlob = await imglyRemoveBackground(blobInput, {
      ...(IMGLY_PUBLIC_PATH ? { publicPath: IMGLY_PUBLIC_PATH } : {}),
      model: serverModel,
      output: {
        format: 'image/png',
        quality: 1,
      },
    });
    return Buffer.from(await resultBlob.arrayBuffer());
  });
}

export async function runInternalStudioCutout(options: StudioCutoutOptions): Promise<StudioCutoutResult> {
  const maxSide = options.maxSide ?? 960;

  // Normalize orientation & resize source cleanly while preserving exact 1:1 coordinate frame
  const normalizedBase = sharp(options.imageBuffer)
    .rotate()
    .resize(maxSide, maxSide, { fit: 'inside', withoutEnlargement: true })
    .ensureAlpha();

  const { data: sourceRgba, info } = await normalizedBase.raw().toBuffer({ resolveWithObject: true });
  const width = info.width;
  const height = info.height;
  const totalPixels = width * height;

  // Check if source already has significant transparency AND isn't a rounded/padded solid-background box
  let nonOpaqueCount = 0;
  for (let i = 3; i < sourceRgba.length; i += 4) {
    if (sourceRgba[i] < 240) nonOpaqueCount++;
  }
  const transparentRatio = nonOpaqueCount / Math.max(1, totalPixels);

  let outerOpaqueWithUniformBg = false;
  if (transparentRatio > 0.08 && transparentRatio < 0.88) {
    const bw = Math.max(4, Math.round(Math.min(width, height) * 0.15));
    let outerTotal = 0;
    let outerOpaque = 0;
    const outerRgb: number[] = [];
    const bins = new Map<string, { sr: number; sg: number; sb: number; cnt: number }>();
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (x < bw || x >= width - bw || y < bw || y >= height - bw) {
          outerTotal++;
          const i4 = (y * width + x) * 4;
          if (sourceRgba[i4 + 3] >= 220) {
            outerOpaque++;
            const r = sourceRgba[i4],
              g = sourceRgba[i4 + 1],
              b = sourceRgba[i4 + 2];
            outerRgb.push(r, g, b);
            const key = `${Math.round(r / 12) * 12}_${Math.round(g / 12) * 12}_${Math.round(b / 12) * 12}`;
            const cur = bins.get(key);
            if (cur) {
              cur.sr += r;
              cur.sg += g;
              cur.sb += b;
              cur.cnt++;
            } else {
              bins.set(key, { sr: r, sg: g, sb: b, cnt: 1 });
            }
          }
        }
      }
    }
    const topBin = Array.from(bins.values()).sort((a, b) => b.cnt - a.cnt)[0];
    if (topBin && outerOpaque / Math.max(1, outerTotal) >= 0.20 && outerRgb.length >= 12) {
      const mR = topBin.sr / topBin.cnt;
      const mG = topBin.sg / topBin.cnt;
      const mB = topBin.sb / topBin.cnt;
      let matching = 0;
      for (let k = 0; k < outerRgb.length; k += 3) {
        const d = Math.hypot(outerRgb[k] - mR, outerRgb[k + 1] - mG, outerRgb[k + 2] - mB);
        if (d <= 24) matching++;
      }
      if (matching / outerOpaque >= 0.68) {
        outerOpaqueWithUniformBg = true;
      }
    }
  }

  if (
    options.skipIfAlreadyTransparent &&
    transparentRatio > 0.08 &&
    !outerOpaqueWithUniformBg &&
    !options.protectMaskBuffer &&
    !options.eraseMaskBuffer &&
    !options.baseCutoutBuffer
  ) {
    const cleanPng = await sharp(sourceRgba, { raw: { width, height, channels: 4 } }).png().toBuffer();
    return {
      pngBuffer: cleanPng,
      width,
      height,
      engineUsed: 'already_transparent',
      aiSucceeded: true,
      foregroundRatio: Math.max(0, 1 - transparentRatio),
    };
  }

  let workingAlpha: Uint8Array | null = null;
  let engineUsed: StudioCutoutResult['engineUsed'] = 'imgly_ai';
  let aiSucceeded = false;

  // Case A: Pre-cut browser PNG or user refinement with Protect/Erase/Tightness (Zero server ONNX RAM)
  if (options.baseCutoutBuffer) {
    const { data: baseCutData } = await sharp(options.baseCutoutBuffer)
      .resize(width, height, { fit: 'fill' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    workingAlpha = new Uint8Array(totalPixels);
    for (let i = 0; i < totalPixels; i++) {
      workingAlpha[i] = baseCutData[i * 4 + 3];
    }
    engineUsed = 'imgly_ai_guided';
    aiSucceeded = true;
  } else {
    // Case B: Run neural segmentation (@imgly/background-removal-node) ONLY if container has safe RAM headroom
    const memGuard = canRunServerOnnxSafely();
    if (!memGuard.allowed) {
      console.info(`[StudioCutout] Skipping server ONNX (${memGuard.reason}), using memory-safe border cutout.`);
    } else {
      try {
        const onnxSide = Math.min(800, maxSide);
        const cleanRgbPng = await sharp(sourceRgba, { raw: { width, height, channels: 4 } })
          .resize(onnxSide, onnxSide, { fit: 'inside', withoutEnlargement: true })
          .flatten({ background: { r: 245, g: 245, b: 245 } })
          .png()
          .toBuffer();

        if (
          options.focusBox &&
          options.focusBox.w > 0.08 &&
          options.focusBox.h > 0.08 &&
          (options.focusBox.w < 0.94 || options.focusBox.h < 0.94)
        ) {
          const padRatio = 0.06;
          const left = Math.max(0, Math.floor((options.focusBox.x - padRatio) * width));
          const top = Math.max(0, Math.floor((options.focusBox.y - padRatio) * height));
          const right = Math.min(width, Math.ceil((options.focusBox.x + options.focusBox.w + padRatio) * width));
          const bottom = Math.min(height, Math.ceil((options.focusBox.y + options.focusBox.h + padRatio) * height));
          const boxW = Math.max(32, right - left);
          const boxH = Math.max(32, bottom - top);

          const croppedPng = await sharp(sourceRgba, { raw: { width, height, channels: 4 } })
            .extract({ left, top, width: boxW, height: boxH })
            .resize(onnxSide, onnxSide, { fit: 'inside', withoutEnlargement: true })
            .flatten({ background: { r: 245, g: 245, b: 245 } })
            .png()
            .toBuffer();

          const focusedCutBuf = await runImglyOnPngBuffer(croppedPng);
          const { data: focusedRaw, info: fInfo } = await sharp(focusedCutBuf)
            .resize(boxW, boxH, { fit: 'fill' })
            .ensureAlpha()
            .raw()
            .toBuffer({ resolveWithObject: true });

          workingAlpha = new Uint8Array(totalPixels);
          for (let fy = 0; fy < fInfo.height; fy++) {
            const dstY = top + fy;
            if (dstY >= height) continue;
            for (let fx = 0; fx < fInfo.width; fx++) {
              const dstX = left + fx;
              if (dstX >= width) continue;
              workingAlpha[dstY * width + dstX] = focusedRaw[(fy * fInfo.width + fx) * 4 + 3];
            }
          }
          engineUsed = 'imgly_ai_focused';
        } else {
          const aiCutBuf = await runImglyOnPngBuffer(cleanRgbPng);
          const { data: aiRaw } = await sharp(aiCutBuf)
            .resize(width, height, { fit: 'fill' })
            .ensureAlpha()
            .raw()
            .toBuffer({ resolveWithObject: true });

          workingAlpha = new Uint8Array(totalPixels);
          for (let i = 0; i < totalPixels; i++) {
            workingAlpha[i] = aiRaw[i * 4 + 3];
          }
          engineUsed = 'imgly_ai';
        }

        // Check segmentation quality: must leave meaningful foreground and remove meaningful background
        let alphaSum = 0;
        for (let i = 0; i < totalPixels; i++) alphaSum += workingAlpha[i];
        const fgRatio = alphaSum / (255 * Math.max(1, totalPixels));
        if (fgRatio >= 0.02 && fgRatio <= 0.985) {
          aiSucceeded = true;
        } else {
          console.warn(`[StudioCutout] AI segmentation alpha ratio out of bounds (${fgRatio.toFixed(3)}), retaining soft fallback.`);
        }
      } catch (err) {
        console.error('[StudioCutout] Neural segmentation error:', err instanceof Error ? err.message : err);
      }
    }
  }

  // Memory-safe multi-border floodfill fallback (never OOMs, handles studio/light/uniform backgrounds cleanly)
  if (!workingAlpha || !aiSucceeded) {
    engineUsed = 'floodfill_fallback';
    workingAlpha = new Uint8Array(totalPixels).fill(255);
    const visited = new Uint8Array(totalPixels);
    const queue = new Int32Array(totalPixels);
    let qHead = 0;
    let qTail = 0;

    // Seed from perimeter border pixels so non-uniform studio edges are captured smoothly
    const borderStride = Math.max(1, Math.floor(Math.min(width, height) / 48));
    const seedIndices: number[] = [0, width - 1, (height - 1) * width, height * width - 1];
    for (let x = 0; x < width; x += borderStride) {
      seedIndices.push(x, (height - 1) * width + x);
    }
    for (let y = 0; y < height; y += borderStride) {
      seedIndices.push(y * width, y * width + (width - 1));
    }

    for (const s of seedIndices) {
      if (!visited[s]) {
        visited[s] = 1;
        queue[qTail++] = s;
      }
    }

    const stepTolSq = 32 * 32;
    const cornerAvgR =
      (sourceRgba[0] + sourceRgba[(width - 1) * 4] + sourceRgba[((height - 1) * width) * 4] + sourceRgba[(height * width - 1) * 4]) / 4;
    const cornerAvgG =
      (sourceRgba[1] + sourceRgba[(width - 1) * 4 + 1] + sourceRgba[((height - 1) * width) * 4 + 1] + sourceRgba[(height * width - 1) * 4 + 1]) / 4;
    const cornerAvgB =
      (sourceRgba[2] + sourceRgba[(width - 1) * 4 + 2] + sourceRgba[((height - 1) * width) * 4 + 2] + sourceRgba[(height * width - 1) * 4 + 2]) / 4;
    const maxCornerDriftSq = 68 * 68;

    while (qHead < qTail) {
      const idx = queue[qHead++];
      workingAlpha[idx] = 0;
      const cx = idx % width;
      const cy = Math.floor(idx / width);
      const cOff = idx * 4;
      const cr = sourceRgba[cOff];
      const cg = sourceRgba[cOff + 1];
      const cb = sourceRgba[cOff + 2];

      const nbs = [
        cx > 0 ? idx - 1 : -1,
        cx + 1 < width ? idx + 1 : -1,
        cy > 0 ? idx - width : -1,
        cy + 1 < height ? idx + width : -1,
      ];
      for (let k = 0; k < 4; k++) {
        const nb = nbs[k];
        if (nb < 0 || visited[nb]) continue;
        visited[nb] = 1;
        const nOff = nb * 4;
        const nr = sourceRgba[nOff];
        const ng = sourceRgba[nOff + 1];
        const nbCol = sourceRgba[nOff + 2];
        const dr = nr - cr;
        const dg = ng - cg;
        const db = nbCol - cb;
        const cDr = nr - cornerAvgR;
        const cDg = ng - cornerAvgG;
        const cDb = nbCol - cornerAvgB;
        if (dr * dr + dg * dg + db * db <= stepTolSq && cDr * cDr + cDg * cDg + cDb * cDb <= maxCornerDriftSq) {
          queue[qTail++] = nb;
        }
      }
    }

    // Gentle 1px boundary feather so fallback edges blend smoothly
    workingAlpha = adjustAlphaTightness(workingAlpha, width, height, 0);
  }

  // Apply user Protect / Erase guides if present
  if (options.protectMaskBuffer || options.eraseMaskBuffer) {
    let protectAlpha: Uint8Array | null = null;
    let eraseAlpha: Uint8Array | null = null;

    if (options.protectMaskBuffer) {
      const { data } = await sharp(options.protectMaskBuffer)
        .resize(width, height, { fit: 'fill' })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      protectAlpha = new Uint8Array(totalPixels);
      for (let i = 0; i < totalPixels; i++) {
        protectAlpha[i] = data[i * 4 + 3];
      }
    }

    if (options.eraseMaskBuffer) {
      const { data } = await sharp(options.eraseMaskBuffer)
        .resize(width, height, { fit: 'fill' })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      eraseAlpha = new Uint8Array(totalPixels);
      for (let i = 0; i < totalPixels; i++) {
        eraseAlpha[i] = data[i * 4 + 3];
      }
    }

    applyGuidedRegionRefinement({
      sourceRgba,
      alpha: workingAlpha,
      protectAlpha,
      eraseAlpha,
      width,
      height,
      smartExpand: options.smartExpand !== false,
    });
    engineUsed = 'imgly_ai_guided';
  }

  // Apply edge tightness adjustment (-4..+4 px)
  const tightness = Number(options.edgeTightness ?? 0);
  if (tightness !== 0) {
    workingAlpha = adjustAlphaTightness(workingAlpha, width, height, tightness);
  }

  // Recombine crisp RGB from original source + refined alpha mask
  const outputRgba = new Uint8Array(sourceRgba);
  let fgSum = 0;
  for (let i = 0; i < totalPixels; i++) {
    const a = workingAlpha[i];
    outputRgba[i * 4 + 3] = a;
    fgSum += a;
  }

  // Remove green/brown/white color halo on semi-transparent borders
  if (options.decontaminateColors !== false && aiSucceeded) {
    decontaminateEdgeColors(outputRgba, width, height);
  }

  const pngBuffer = await sharp(outputRgba, { raw: { width, height, channels: 4 } })
    .png({ compressionLevel: 7 })
    .toBuffer();

  return {
    pngBuffer,
    width,
    height,
    engineUsed,
    aiSucceeded,
    foregroundRatio: Number((fgSum / (255 * Math.max(1, totalPixels))).toFixed(4)),
  };
}
