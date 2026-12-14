import type { StudioEditableLayer } from '../types/studioLayers.ts';

function rgbToLabBrowser(r: number, g: number, b: number): [number, number, number] {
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

async function loadImageToCanvas(
  src: string,
  maxSide = 1100
): Promise<{
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  imageData: ImageData;
}> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Impossible de charger le visuel pour extraction interactive.'));
    el.src = src;
  });

  const nw = Math.max(1, img.naturalWidth || img.width);
  const nh = Math.max(1, img.naturalHeight || img.height);
  const scale = Math.min(1, maxSide / Math.max(nw, nh));
  const width = Math.max(32, Math.round(nw * scale));
  const height = Math.max(32, Math.round(nh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexte Canvas 2D indisponible.');
  ctx.drawImage(img, 0, 0, width, height);
  const imageData = ctx.getImageData(0, 0, width, height);
  return { canvas, ctx, width, height, imageData };
}

function computeSobelEdgeMap(data: Uint8ClampedArray, width: number, height: number): Float32Array {
  const N = width * height;
  const lum = new Float32Array(N);
  for (let p = 0; p < N; p++) {
    const i = p * 4;
    lum[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  const edge = new Float32Array(N);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      const gx =
        -lum[p - width - 1] +
        lum[p - width + 1] -
        2 * lum[p - 1] +
        2 * lum[p + 1] -
        lum[p + width - 1] +
        lum[p + width + 1];
      const gy =
        -lum[p - width - 1] -
        2 * lum[p - width] -
        lum[p - width + 1] +
        lum[p + width - 1] +
        2 * lum[p + width] +
        lum[p + width + 1];
      edge[p] = Math.min(255, Math.sqrt(gx * gx + gy * gy) * 0.25);
    }
  }
  return edge;
}

function findNearestOpaqueSeed(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  cx: number,
  cy: number
): number | null {
  const clampX = Math.max(0, Math.min(width - 1, cx));
  const clampY = Math.max(0, Math.min(height - 1, cy));
  const start = clampY * width + clampX;
  if (data[start * 4 + 3] >= 28) return start;
  for (let r = 1; r <= 12; r++) {
    for (let dy = -r; dy <= r; dy++) {
      const yy = clampY + dy;
      if (yy < 0 || yy >= height) continue;
      for (let dx = -r; dx <= r; dx++) {
        const xx = clampX + dx;
        if (xx < 0 || xx >= width) continue;
        const p = yy * width + xx;
        if (data[p * 4 + 3] >= 28) return p;
      }
    }
  }
  return null;
}

function runLabEdgeSnappedFlood(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  seedPixel: number,
  options: { maxStepDe: number; maxSeedDe: number; edgeBarrier: number; allowShadedFaces: boolean }
): Uint8Array {
  const N = width * height;
  const edge = computeSobelEdgeMap(data, width, height);
  const labCache = new Float32Array(N * 3);
  const labComputed = new Uint8Array(N);

  const getLab = (p: number): [number, number, number] => {
    if (labComputed[p] === 0) {
      const i = p * 4;
      const [l, a, b] = rgbToLabBrowser(data[i], data[i + 1], data[i + 2]);
      labCache[p * 3] = l;
      labCache[p * 3 + 1] = a;
      labCache[p * 3 + 2] = b;
      labComputed[p] = 1;
    }
    return [labCache[p * 3], labCache[p * 3 + 1], labCache[p * 3 + 2]];
  };

  // Compute robust 3x3 median-like average seed Lab
  const sx0 = seedPixel % width;
  const sy0 = Math.floor(seedPixel / width);
  let sumL = 0;
  let sumA = 0;
  let sumB = 0;
  let sCnt = 0;
  for (let dy = -1; dy <= 1; dy++) {
    const yy = Math.max(0, Math.min(height - 1, sy0 + dy));
    for (let dx = -1; dx <= 1; dx++) {
      const xx = Math.max(0, Math.min(width - 1, sx0 + dx));
      const np = yy * width + xx;
      if (data[np * 4 + 3] < 24) continue;
      const [l, a, b] = getLab(np);
      sumL += l;
      sumA += a;
      sumB += b;
      sCnt++;
    }
  }
  const [seedL, seedA, seedB] =
    sCnt > 0 ? [sumL / sCnt, sumA / sCnt, sumB / sCnt] : getLab(seedPixel);

  const selected = new Uint8Array(N);
  const visited = new Uint8Array(N);
  const queue = new Int32Array(N);
  let qh = 0;
  let qt = 0;

  selected[seedPixel] = 1;
  visited[seedPixel] = 1;
  queue[qt++] = seedPixel;

  while (qh < qt) {
    const p = queue[qh++];
    const px = p % width;
    const py = Math.floor(p / width);
    const [cL, cA, cB] = getLab(p);

    const neighbors = [
      px > 0 ? p - 1 : -1,
      px + 1 < width ? p + 1 : -1,
      py > 0 ? p - width : -1,
      py + 1 < height ? p + width : -1,
    ];

    for (const nb of neighbors) {
      if (nb < 0 || visited[nb] === 1) continue;
      visited[nb] = 1;
      if (data[nb * 4 + 3] < 20) continue;

      const [nL, nA, nB] = getLab(nb);
      const stepDe = Math.sqrt((cL - nL) ** 2 + (cA - nA) ** 2 + (cB - nB) ** 2);
      const seedDe = Math.sqrt((seedL - nL) ** 2 + (seedA - nA) ** 2 + (seedB - nB) ** 2);
      const e = edge[nb];

      const sameStep = stepDe <= options.maxStepDe && e < options.edgeBarrier;
      const shadedFace =
        options.allowShadedFaces &&
        Math.hypot(seedA - nA, seedB - nB) <= 13 &&
        Math.abs(seedL - nL) <= 36 &&
        stepDe <= 14 &&
        e < options.edgeBarrier - 2;

      if ((sameStep && seedDe <= options.maxSeedDe) || shadedFace) {
        selected[nb] = 1;
        queue[qt++] = nb;
      }
    }
  }

  // Fill tiny 1-2px interior holes inside the selected silhouette
  const filled = new Uint8Array(selected);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      if (selected[p] === 1) continue;
      let count = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (selected[(y + dy) * width + (x + dx)] === 1) count++;
        }
      }
      if (count >= 6) filled[p] = 1;
    }
  }

  return filled;
}

function inpaintMaskedRegionOnImageData(
  imageData: ImageData,
  width: number,
  height: number,
  mask: Uint8Array,
  hadExistingAlpha: boolean
): void {
  const data = imageData.data;

  // Dilate mask by 2px for crisp rim cleanup
  const dil = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (mask[y * width + x] !== 1) continue;
      for (let dy = -2; dy <= 2; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          dil[ny * width + nx] = 1;
        }
      }
    }
  }

  // If surrounding pixels are transparent, clear extracted pixels to transparent alpha=0
  if (hadExistingAlpha) {
    let transparentTouches = 0;
    let totalBoundary = 0;
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const p = y * width + x;
        if (dil[p] !== 1) continue;
        const nbs = [p - 1, p + 1, p - width, p + width];
        for (const nb of nbs) {
          if (dil[nb] === 0) {
            totalBoundary++;
            if (data[nb * 4 + 3] < 32) transparentTouches++;
          }
        }
      }
    }
    if (totalBoundary > 0 && transparentTouches / totalBoundary >= 0.45) {
      for (let p = 0; p < dil.length; p++) {
        if (dil[p] === 1) data[p * 4 + 3] = 0;
      }
      return;
    }
  }

  // Downsampled multi-scale harmonic fill for seamless studio background restoration
  const scale = Math.min(1, 200 / Math.max(width, height));
  const dw = Math.max(24, Math.round(width * scale));
  const dh = Math.max(24, Math.round(height * scale));
  const dKnown = new Uint8Array(dw * dh);
  const dWork = new Float32Array(dw * dh * 3);

  for (let y = 0; y < dh; y++) {
    const sy0 = Math.floor((y / dh) * height);
    const sy1 = Math.min(height - 1, Math.floor(((y + 1) / dh) * height));
    for (let x = 0; x < dw; x++) {
      const sx0 = Math.floor((x / dw) * width);
      const sx1 = Math.min(width - 1, Math.floor(((x + 1) / dw) * width));
      let kCnt = 0;
      let accR = 0;
      let accG = 0;
      let accB = 0;
      let total = 0;
      for (let sy = sy0; sy <= sy1; sy++) {
        for (let sx = sx0; sx <= sx1; sx++) {
          total++;
          const sp = sy * width + sx;
          if (dil[sp] === 0 && data[sp * 4 + 3] >= 32) {
            kCnt++;
            accR += data[sp * 4];
            accG += data[sp * 4 + 1];
            accB += data[sp * 4 + 2];
          }
        }
      }
      const dp = y * dw + x;
      if (kCnt > 0 && kCnt >= total * 0.5) {
        dKnown[dp] = 1;
        dWork[dp * 3] = accR / kCnt;
        dWork[dp * 3 + 1] = accG / kCnt;
        dWork[dp * 3 + 2] = accB / kCnt;
      }
    }
  }

  let rem = 0;
  for (let i = 0; i < dKnown.length; i++) if (dKnown[i] === 0) rem++;
  let guard = dw + dh + 16;
  while (rem > 0 && guard-- > 0) {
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
      let sw = 0;
      let r = 0;
      let g = 0;
      let b = 0;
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
          r += dWork[np * 3] * w;
          g += dWork[np * 3 + 1] * w;
          b += dWork[np * 3 + 2] * w;
          sw += w;
        }
      }
      if (sw > 0) {
        dWork[p * 3] = r / sw;
        dWork[p * 3 + 1] = g / sw;
        dWork[p * 3 + 2] = b / sw;
      }
    }
    for (const p of frontier) {
      dKnown[p] = 1;
      rem--;
    }
  }

  for (let pass = 0; pass < 3; pass++) {
    for (let y = 1; y < dh - 1; y++) {
      for (let x = 1; x < dw - 1; x++) {
        const p = y * dw + x;
        const ox = Math.min(width - 1, Math.floor((x / dw) * width));
        const oy = Math.min(height - 1, Math.floor((y / dh) * height));
        if (dil[oy * width + ox] === 0) continue;
        dWork[p * 3] = (dWork[(p - 1) * 3] + dWork[(p + 1) * 3] + dWork[(p - dw) * 3] + dWork[(p + dw) * 3]) * 0.25;
        dWork[p * 3 + 1] =
          (dWork[(p - 1) * 3 + 1] + dWork[(p + 1) * 3 + 1] + dWork[(p - dw) * 3 + 1] + dWork[(p + dw) * 3 + 1]) * 0.25;
        dWork[p * 3 + 2] =
          (dWork[(p - 1) * 3 + 2] + dWork[(p + 1) * 3 + 2] + dWork[(p - dw) * 3 + 2] + dWork[(p + dw) * 3 + 2]) * 0.25;
      }
    }
  }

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
      data[sp * 4] = Math.max(0, Math.min(255, Math.round(dWork[i00] * w00 + dWork[i10] * w10 + dWork[i01] * w01 + dWork[i11] * w11)));
      data[sp * 4 + 1] = Math.max(
        0,
        Math.min(255, Math.round(dWork[i00 + 1] * w00 + dWork[i10 + 1] * w10 + dWork[i01 + 1] * w01 + dWork[i11 + 1] * w11))
      );
      data[sp * 4 + 2] = Math.max(
        0,
        Math.min(255, Math.round(dWork[i00 + 2] * w00 + dWork[i10 + 2] * w10 + dWork[i01 + 2] * w01 + dWork[i11 + 2] * w11))
      );
      data[sp * 4 + 3] = 255;
    }
  }
}

export async function extractObjectByMagicClick(params: {
  plateSrc: string;
  clickXPct: number;
  clickYPct: number;
  existingLayerCount: number;
  hasAlphaBackdrop?: boolean;
}): Promise<{
  layer: StudioEditableLayer;
  updatedCleanPlateDataUrl: string;
} | null> {
  const { canvas, ctx, width, height, imageData } = await loadImageToCanvas(params.plateSrc);
  const { data } = imageData;

  const cx = Math.round((Math.max(0, Math.min(100, params.clickXPct)) / 100) * (width - 1));
  const cy = Math.round((Math.max(0, Math.min(100, params.clickYPct)) / 100) * (height - 1));
  const seed = findNearestOpaqueSeed(data, width, height, cx, cy);
  if (seed === null) return null;

  const mask = runLabEdgeSnappedFlood(data, width, height, seed, {
    maxStepDe: 12,
    maxSeedDe: 30,
    edgeBarrier: 27,
    allowShadedFaces: true,
  });

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let count = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (mask[y * width + x] === 1) {
        count++;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  const N = width * height;
  if (count < 24 || count > N * 0.78 || maxX <= minX + 3 || maxY <= minY + 3) {
    return null;
  }

  // Crop transparent sprite PNG
  const pad = 2;
  const x0 = Math.max(0, minX - pad);
  const y0 = Math.max(0, minY - pad);
  const x1 = Math.min(width - 1, maxX + pad);
  const y1 = Math.min(height - 1, maxY + pad);
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;

  const spriteCanvas = document.createElement('canvas');
  spriteCanvas.width = bw;
  spriteCanvas.height = bh;
  const sCtx = spriteCanvas.getContext('2d');
  if (!sCtx) return null;
  const spriteImg = sCtx.createImageData(bw, bh);
  for (let ly = 0; ly < bh; ly++) {
    for (let lx = 0; lx < bw; lx++) {
      const sp = (y0 + ly) * width + (x0 + lx);
      const dp = (ly * bw + lx) * 4;
      if (mask[sp] === 1) {
        spriteImg.data[dp] = data[sp * 4];
        spriteImg.data[dp + 1] = data[sp * 4 + 1];
        spriteImg.data[dp + 2] = data[sp * 4 + 2];
        spriteImg.data[dp + 3] = data[sp * 4 + 3];
      } else {
        // 1px AA feather along immediate boundary
        let touching = 0;
        if (lx > 0 && mask[sp - 1] === 1) touching++;
        if (lx + 1 < bw && mask[sp + 1] === 1) touching++;
        if (ly > 0 && mask[sp - width] === 1) touching++;
        if (ly + 1 < bh && mask[sp + width] === 1) touching++;
        if (touching >= 2) {
          spriteImg.data[dp] = data[sp * 4];
          spriteImg.data[dp + 1] = data[sp * 4 + 1];
          spriteImg.data[dp + 2] = data[sp * 4 + 2];
          spriteImg.data[dp + 3] = Math.round(data[sp * 4 + 3] * 0.45);
        }
      }
    }
  }
  sCtx.putImageData(spriteImg, 0, 0);
  const assetDataUrl = spriteCanvas.toDataURL('image/png');

  // Clean extracted object off background plate
  let transparentCount = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 245) transparentCount++;
  const hasExistingAlpha = Boolean(params.hasAlphaBackdrop) || transparentCount / Math.max(1, N) >= 0.015;
  inpaintMaskedRegionOnImageData(imageData, width, height, mask, hasExistingAlpha);
  ctx.putImageData(imageData, 0, 0);

  const updatedCleanPlateDataUrl = canvas.toDataURL(hasExistingAlpha ? 'image/png' : 'image/jpeg', 0.9);
  const idx = params.existingLayerCount + 1;
  const layer: StudioEditableLayer = {
    id: `obj_wand_${Date.now().toString(36).slice(-5)}`,
    role: 'object_slot',
    label: `Élément baguette #${idx}`,
    xPct: Math.round((x0 / width) * 1000) / 10,
    yPct: Math.round((y0 / height) * 1000) / 10,
    wPct: Math.max(3, Math.round((bw / width) * 1000) / 10),
    hPct: Math.max(3, Math.round((bh / height) * 1000) / 10),
    rotationDeg: 0,
    opacity: 1,
    hueRotateDeg: 0,
    brightnessPct: 100,
    saturatePct: 100,
    blendMode: 'normal',
    assetDataUrl,
    removable: true,
    locked: false,
    zIndex: 14 + idx,
  };

  return { layer, updatedCleanPlateDataUrl };
}

export async function markBackgroundRegionTransparent(params: {
  plateSrc: string;
  clickXPct: number;
  clickYPct: number;
}): Promise<{
  updatedCleanPlateDataUrl: string;
  punchedRatio: number;
} | null> {
  const { canvas, ctx, width, height, imageData } = await loadImageToCanvas(params.plateSrc);
  const { data } = imageData;

  const cx = Math.round((Math.max(0, Math.min(100, params.clickXPct)) / 100) * (width - 1));
  const cy = Math.round((Math.max(0, Math.min(100, params.clickYPct)) / 100) * (height - 1));
  const seed = findNearestOpaqueSeed(data, width, height, cx, cy);
  if (seed === null) return null;

  const mask = runLabEdgeSnappedFlood(data, width, height, seed, {
    maxStepDe: 9.5,
    maxSeedDe: 25,
    edgeBarrier: 23,
    allowShadedFaces: false,
  });

  let count = 0;
  const N = width * height;
  for (let p = 0; p < N; p++) {
    if (mask[p] === 1) {
      data[p * 4 + 3] = 0;
      count++;
    }
  }
  if (count < 24) return null;

  // 1px soft boundary feather for seamless gradient overlay
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      if (mask[p] === 1) continue;
      if (mask[p - 1] === 1 || mask[p + 1] === 1 || mask[p - width] === 1 || mask[p + width] === 1) {
        data[p * 4 + 3] = Math.round(data[p * 4 + 3] * 0.48);
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return {
    updatedCleanPlateDataUrl: canvas.toDataURL('image/png'),
    punchedRatio: count / Math.max(1, N),
  };
}

export async function mergeObjectLayers(params: {
  layerA: StudioEditableLayer;
  layerB: StudioEditableLayer;
  canvasWidth: number;
  canvasHeight: number;
}): Promise<StudioEditableLayer | null> {
  const { layerA, layerB } = params;
  if (!layerA.assetDataUrl || !layerB.assetDataUrl) return null;

  const [imgA, imgB] = await Promise.all([
    loadImageToCanvas(layerA.assetDataUrl, 900),
    loadImageToCanvas(layerB.assetDataUrl, 900),
  ]);

  const minXPct = Math.min(layerA.xPct, layerB.xPct);
  const minYPct = Math.min(layerA.yPct, layerB.yPct);
  const maxXPct = Math.max(layerA.xPct + layerA.wPct, layerB.xPct + layerB.wPct);
  const maxYPct = Math.max(layerA.yPct + layerA.hPct, layerB.yPct + layerB.hPct);
  const unionWPct = Math.max(4, maxXPct - minXPct);
  const unionHPct = Math.max(4, maxYPct - minYPct);

  const stageW = Math.max(360, Math.min(1200, params.canvasWidth || 900));
  const stageH = Math.max(360, Math.min(1200, params.canvasHeight || 900));
  const outW = Math.max(48, Math.round((unionWPct / 100) * stageW));
  const outH = Math.max(48, Math.round((unionHPct / 100) * stageH));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) return null;

  const drawLayer = (layer: StudioEditableLayer, srcCanvas: HTMLCanvasElement) => {
    const lx = ((layer.xPct - minXPct) / 100) * stageW;
    const ly = ((layer.yPct - minYPct) / 100) * stageH;
    const lw = (layer.wPct / 100) * stageW;
    const lh = (layer.hPct / 100) * stageH;
    ctx.save();
    ctx.globalAlpha = layer.opacity ?? 1;
    ctx.translate(lx + lw / 2, ly + lh / 2);
    if (layer.rotationDeg) {
      ctx.rotate((layer.rotationDeg * Math.PI) / 180);
    }
    ctx.drawImage(srcCanvas, -lw / 2, -lh / 2, lw, lh);
    ctx.restore();
  };

  const ordered = [
    { layer: layerA, canvas: imgA.canvas },
    { layer: layerB, canvas: imgB.canvas },
  ].sort((a, b) => (a.layer.zIndex ?? 15) - (b.layer.zIndex ?? 15));

  for (const item of ordered) {
    drawLayer(item.layer, item.canvas);
  }

  return {
    ...layerA,
    label: `${layerA.label.slice(0, 18)} + fusion`,
    xPct: Math.round(minXPct * 10) / 10,
    yPct: Math.round(minYPct * 10) / 10,
    wPct: Math.round(unionWPct * 10) / 10,
    hPct: Math.round(unionHPct * 10) / 10,
    rotationDeg: 0,
    assetDataUrl: outCanvas.toDataURL('image/png'),
    zIndex: Math.max(layerA.zIndex ?? 15, layerB.zIndex ?? 15),
  };
}

function cropMaskedHalfToLayer(
  srcData: Uint8ClampedArray,
  w: number,
  h: number,
  keepMask: Uint8Array,
  baseLayer: StudioEditableLayer,
  suffix: string,
  zOffset: number
): StudioEditableLayer | null {
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  let count = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (keepMask[p] !== 1) continue;
      if (srcData[p * 4 + 3] < 14) continue;
      count++;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }

  if (count < 16 || maxX <= minX + 1 || maxY <= minY + 1) return null;

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const out = document.createElement('canvas');
  out.width = bw;
  out.height = bh;
  const oCtx = out.getContext('2d');
  if (!oCtx) return null;
  const img = oCtx.createImageData(bw, bh);

  for (let ly = 0; ly < bh; ly++) {
    for (let lx = 0; lx < bw; lx++) {
      const sp = (minY + ly) * w + (minX + lx);
      if (keepMask[sp] !== 1) continue;
      const dp = (ly * bw + lx) * 4;
      img.data[dp] = srcData[sp * 4];
      img.data[dp + 1] = srcData[sp * 4 + 1];
      img.data[dp + 2] = srcData[sp * 4 + 2];
      img.data[dp + 3] = srcData[sp * 4 + 3];
    }
  }

  oCtx.putImageData(img, 0, 0);

  return {
    ...baseLayer,
    id: `${baseLayer.id}_${suffix}_${Date.now().toString(36).slice(-4)}`,
    label: `${baseLayer.label.slice(0, 22)} (${suffix.toUpperCase()})`,
    xPct: Math.round((baseLayer.xPct + (minX / w) * baseLayer.wPct) * 10) / 10,
    yPct: Math.round((baseLayer.yPct + (minY / h) * baseLayer.hPct) * 10) / 10,
    wPct: Math.max(3, Math.round(((bw / w) * baseLayer.wPct) * 10) / 10),
    hPct: Math.max(3, Math.round(((bh / h) * baseLayer.hPct) * 10) / 10),
    assetDataUrl: out.toDataURL('image/png'),
    zIndex: (baseLayer.zIndex ?? 15) + zOffset,
  };
}

export async function splitObjectLayerByCut(params: {
  layer: StudioEditableLayer;
  mode: 'vertical' | 'horizontal' | 'line';
  cutLineStagePct?: { x1: number; y1: number; x2: number; y2: number };
}): Promise<[StudioEditableLayer, StudioEditableLayer] | null> {
  const { layer, mode, cutLineStagePct } = params;
  if (!layer.assetDataUrl) return null;

  const { width, height, imageData } = await loadImageToCanvas(layer.assetDataUrl, 900);
  const { data } = imageData;
  const N = width * height;
  const maskA = new Uint8Array(N);
  const maskB = new Uint8Array(N);

  if (mode === 'vertical') {
    const midX = Math.floor(width / 2);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = y * width + x;
        if (x < midX) maskA[p] = 1;
        else maskB[p] = 1;
      }
    }
  } else if (mode === 'horizontal') {
    const midY = Math.floor(height / 2);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = y * width + x;
        if (y < midY) maskA[p] = 1;
        else maskB[p] = 1;
      }
    }
  } else if (cutLineStagePct) {
    // Convert stage percentage line into local sprite coordinates
    const lw = Math.max(1, layer.wPct);
    const lh = Math.max(1, layer.hPct);
    const lx1 = ((cutLineStagePct.x1 - layer.xPct) / lw) * width;
    const ly1 = ((cutLineStagePct.y1 - layer.yPct) / lh) * height;
    const lx2 = ((cutLineStagePct.x2 - layer.xPct) / lw) * width;
    const ly2 = ((cutLineStagePct.y2 - layer.yPct) / lh) * height;
    const vx = lx2 - lx1;
    const vy = ly2 - ly1;
    if (Math.hypot(vx, vy) < 4) return null;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = y * width + x;
        const cross = vx * (y - ly1) - vy * (x - lx1);
        if (cross >= 0) maskA[p] = 1;
        else maskB[p] = 1;
      }
    }
  } else {
    return null;
  }

  const partA = cropMaskedHalfToLayer(data, width, height, maskA, layer, 'a', 0);
  const partB = cropMaskedHalfToLayer(data, width, height, maskB, layer, 'b', 1);
  if (!partA || !partB) return null;
  return [partA, partB];
}

