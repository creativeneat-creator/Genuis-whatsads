import type {
  StudioColorGradePresetId,
  StudioPerspectivePoint,
  StudioSceneColorSettings,
} from '../types/studioLayers.ts';

export const COLOR_GRADE_PRESETS: Array<{
  id: StudioColorGradePresetId;
  label: string;
  brightnessPct: number;
  contrastPct: number;
  saturatePct: number;
  warmthPct: number;
}> = [
  { id: 'original', label: 'Original', brightnessPct: 100, contrastPct: 100, saturatePct: 100, warmthPct: 0 },
  { id: 'studio_pro', label: 'Studio Pro', brightnessPct: 103, contrastPct: 112, saturatePct: 114, warmthPct: 2 },
  { id: 'luxe_warm', label: 'Luxe Chaud', brightnessPct: 102, contrastPct: 108, saturatePct: 108, warmthPct: 14 },
  { id: 'pop_vivid', label: 'Pop Promo', brightnessPct: 105, contrastPct: 115, saturatePct: 132, warmthPct: -2 },
  { id: 'high_contrast', label: 'Contraste Fort', brightnessPct: 100, contrastPct: 126, saturatePct: 110, warmthPct: 0 },
];

export const BACKDROP_TINT_SWATCHES: Array<{ label: string; hex: string | null }> = [
  { label: 'Original', hex: null },
  { label: 'Menthe', hex: '#a7f3d0' },
  { label: 'Beige Luxe', hex: '#e7dccb' },
  { label: 'Rose Poudré', hex: '#fbcfe8' },
  { label: 'Lavande', hex: '#ddd6fe' },
  { label: 'Émeraude', hex: '#065f46' },
  { label: 'Obsidienne', hex: '#1e293b' },
  { label: 'Corail', hex: '#fda4af' },
];

export function buildCssFilterFromColorSettings(settings?: StudioSceneColorSettings | null): string {
  if (!settings) return 'none';
  const b = (settings.brightnessPct ?? 100) / 100;
  const c = (settings.contrastPct ?? 100) / 100;
  const s = (settings.saturatePct ?? 100) / 100;
  const w = settings.warmthPct ?? 0;
  const sepia = w > 0 ? Math.min(0.25, w * 0.006) : 0;
  const hueShift = w < 0 ? w * 0.5 : 0;
  const parts = [`brightness(${b.toFixed(2)})`, `contrast(${c.toFixed(2)})`, `saturate(${s.toFixed(2)})`];
  if (sepia > 0.005) parts.push(`sepia(${sepia.toFixed(3)})`);
  if (Math.abs(hueShift) > 0.5) parts.push(`hue-rotate(${hueShift.toFixed(1)}deg)`);
  return parts.join(' ');
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Chargement image impossible.'));
    img.src = src;
  });
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [16, 185, 129];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function bilerpPoint(
  quad: [StudioPerspectivePoint, StudioPerspectivePoint, StudioPerspectivePoint, StudioPerspectivePoint],
  u: number,
  v: number,
  w: number,
  h: number
): { x: number; y: number } {
  const [tl, tr, br, bl] = quad;
  const xPct =
    (1 - u) * (1 - v) * tl.xPct +
    u * (1 - v) * tr.xPct +
    u * v * br.xPct +
    (1 - u) * v * bl.xPct;
  const yPct =
    (1 - u) * (1 - v) * tl.yPct +
    u * (1 - v) * tr.yPct +
    u * v * br.yPct +
    (1 - u) * v * bl.yPct;
  return { x: (xPct / 100) * w, y: (yPct / 100) * h };
}

function drawTexturedTriangle(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  sx0: number,
  sy0: number,
  sx1: number,
  sy1: number,
  sx2: number,
  sy2: number,
  dx0: number,
  dy0: number,
  dx1: number,
  dy1: number,
  dx2: number,
  dy2: number
) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(dx0, dy0);
  ctx.lineTo(dx1, dy1);
  ctx.lineTo(dx2, dy2);
  ctx.closePath();
  ctx.clip();

  const denom = sx0 * (sy2 - sy1) - sx1 * sy2 + sx2 * sy1 + (sx1 - sx2) * sy0;
  if (Math.abs(denom) < 1e-6) {
    ctx.restore();
    return;
  }

  const m11 = -(sy0 * (dx2 - dx1) - sy1 * dx2 + sy2 * dx1 + (sy1 - sy2) * dx0) / denom;
  const m12 = (sy1 * dy2 + sy0 * (dy1 - dy2) - sy2 * dy1 + (sy2 - sy1) * dy0) / denom;
  const m21 = (sx0 * (dx2 - dx1) - sx1 * dx2 + sx2 * dx1 + (sx1 - sx2) * dx0) / denom;
  const m22 = -(sx1 * dy2 + sx0 * (dy1 - dy2) - sx2 * dy1 + (sx2 - sx1) * dy0) / denom;
  const dx =
    (sx0 * (sy2 * dx1 - sy1 * dx2) + sy0 * (sx1 * dx2 - sx2 * dx1) + (sx2 * sy1 - sx1 * sy2) * dx0) / denom;
  const dy =
    (sx0 * (sy2 * dy1 - sy1 * dy2) + sy0 * (sx1 * dy2 - sx2 * dy1) + (sx2 * sy1 - sx1 * sy2) * dy0) / denom;

  ctx.transform(m11, m12, m21, m22, dx, dy);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
}

function traceRoundedQuadPath(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ x: number; y: number }>,
  radiusRatio: number
) {
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const prev = pts[(i + 3) % 4];
    const curr = pts[i];
    const next = pts[(i + 1) % 4];
    const r = Math.max(0, Math.min(0.24, radiusRatio));
    const p1x = curr.x + (prev.x - curr.x) * r;
    const p1y = curr.y + (prev.y - curr.y) * r;
    const p2x = curr.x + (next.x - curr.x) * r;
    const p2y = curr.y + (next.y - curr.y) * r;
    if (i === 0) {
      ctx.moveTo(p1x, p1y);
    } else {
      ctx.lineTo(p1x, p1y);
    }
    ctx.quadraticCurveTo(curr.x, curr.y, p2x, p2y);
  }
  ctx.closePath();
}

/**
 * Warps an image cleanly into a 4-corner perspective quad [TL, TR, BR, BL]
 * on a transparent canvas of size width x height.
 */
export async function warpImageToPerspectiveQuadDataUrl(params: {
  src: string;
  width: number;
  height: number;
  quad: [StudioPerspectivePoint, StudioPerspectivePoint, StudioPerspectivePoint, StudioPerspectivePoint];
  borderRadiusPct?: number;
  glassSheen?: boolean;
}): Promise<string> {
  const img = await loadHtmlImage(params.src);
  const w = Math.max(160, Math.round(params.width));
  const h = Math.max(160, Math.round(params.height));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return params.src;

  const corners = params.quad.map((p) => ({ x: (p.xPct / 100) * w, y: (p.yPct / 100) * h }));
  const radiusRatio = ((params.borderRadiusPct ?? 4) / 100) * 0.85;

  ctx.save();
  traceRoundedQuadPath(ctx, corners, radiusRatio);
  ctx.clip();

  const steps = 10;
  const iw = img.naturalWidth || img.width || 400;
  const ih = img.naturalHeight || img.height || 400;

  for (let iy = 0; iy < steps; iy++) {
    const v0 = iy / steps;
    const v1 = (iy + 1) / steps;
    for (let ix = 0; ix < steps; ix++) {
      const u0 = ix / steps;
      const u1 = (ix + 1) / steps;

      const p00 = bilerpPoint(params.quad, u0, v0, w, h);
      const p10 = bilerpPoint(params.quad, u1, v0, w, h);
      const p11 = bilerpPoint(params.quad, u1, v1, w, h);
      const p01 = bilerpPoint(params.quad, u0, v1, w, h);

      const sx0 = u0 * iw;
      const sy0 = v0 * ih;
      const sx1 = u1 * iw;
      const sy1 = v1 * ih;

      // Slight 0.6px bleed prevents hairline seams between triangles
      drawTexturedTriangle(
        ctx,
        img,
        sx0,
        sy0,
        sx1,
        sy0,
        sx1,
        sy1,
        p00.x,
        p00.y,
        p10.x + 0.5,
        p10.y,
        p11.x + 0.5,
        p11.y + 0.5
      );
      drawTexturedTriangle(
        ctx,
        img,
        sx0,
        sy0,
        sx1,
        sy1,
        sx0,
        sy1,
        p00.x,
        p00.y,
        p11.x + 0.5,
        p11.y + 0.5,
        p01.x,
        p01.y + 0.5
      );
    }
  }

  if (params.glassSheen) {
    const grad = ctx.createLinearGradient(corners[0].x, corners[0].y, corners[2].x, corners[2].y);
    grad.addColorStop(0, 'rgba(255,255,255,0.22)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.06)');
    grad.addColorStop(0.36, 'rgba(255,255,255,0)');
    grad.addColorStop(1, 'rgba(255,255,255,0.05)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();

  const webp = canvas.toDataURL('image/webp', 0.9);
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png');
}

function srgbToLab(r: number, g: number, b: number): [number, number, number] {
  let sr = r / 255;
  let sg = g / 255;
  let sb = b / 255;
  sr = sr > 0.04045 ? Math.pow((sr + 0.055) / 1.055, 2.4) : sr / 12.92;
  sg = sg > 0.04045 ? Math.pow((sg + 0.055) / 1.055, 2.4) : sg / 12.92;
  sb = sb > 0.04045 ? Math.pow((sb + 0.055) / 1.055, 2.4) : sb / 12.92;

  const x = (sr * 0.4124564 + sg * 0.3575761 + sb * 0.1804375) / 0.95047;
  const y = sr * 0.2126729 + sg * 0.7151522 + sb * 0.072175;
  const z = (sr * 0.0193339 + sg * 0.119192 + sb * 0.9503041) / 1.08883;

  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

function labToSrgb(L: number, a: number, b: number): [number, number, number] {
  const fy = (L + 16) / 116;
  const fx = a / 500 + fy;
  const fz = fy - b / 200;

  const inv = (t: number) => (t * t * t > 0.008856 ? t * t * t : (t - 16 / 116) / 7.787);
  const x = inv(fx) * 0.95047;
  const y = inv(fy);
  const z = inv(fz) * 1.08883;

  let sr = x * 3.2404542 + y * -1.5371385 + z * -0.4985314;
  let sg = x * -0.969266 + y * 1.8760108 + z * 0.041556;
  let sb = x * 0.0556434 + y * -0.2040259 + z * 1.0572252;

  const gamma = (c: number) => {
    const clamped = Math.max(0, Math.min(1, c));
    return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  };
  return [
    Math.round(gamma(sr) * 255),
    Math.round(gamma(sg) * 255),
    Math.round(gamma(sb) * 255),
  ];
}

function medianBandLab(
  px: Uint8ClampedArray,
  w: number,
  h: number,
  coords: Array<[number, number]>
): [number, number, number] {
  const ls: number[] = [];
  const as: number[] = [];
  const bs: number[] = [];
  for (const [x, y] of coords) {
    const i4 = (Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))) * 4;
    if (px[i4 + 3] < 200) continue;
    const [L, a, b] = srgbToLab(px[i4], px[i4 + 1], px[i4 + 2]);
    ls.push(L);
    as.push(a);
    bs.push(b);
  }
  if (ls.length === 0) return [50, 0, 0];
  ls.sort((u, v) => u - v);
  as.sort((u, v) => u - v);
  bs.sort((u, v) => u - v);
  const mid = Math.floor(ls.length / 2);
  return [ls[mid], as[mid], bs[mid]];
}

/**
 * Multi-band CIE L*a*b* studio background recoloring.
 * Supports transparent plates (preserving alpha), gradients, dual-tone wall+floor,
 * near-white (#ffffff) and near-black (#000000) backgrounds while keeping shadows & edges intact.
 */
export async function recolorBackdropPlateInBrowser(
  plateSrc: string,
  tintHex: string,
  strengthPct = 78,
  secondaryTintHex?: string | null
): Promise<string> {
  const img = await loadHtmlImage(plateSrc);
  const maxDim = 960;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 720, img.naturalHeight || 720));
  const w = Math.max(64, Math.round((img.naturalWidth || 720) * scale));
  const h = Math.max(64, Math.round((img.naturalHeight || 720) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return plateSrc;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const px = imgData.data;
  const N = w * h;

  let transparentCount = 0;
  for (let i = 3; i < px.length; i += 4) {
    if (px[i] < 240) transparentCount++;
  }
  const transparentRatio = transparentCount / Math.max(1, N);
  // Fully/mostly transparent plates already expose the CSS gradient directly underneath
  if (transparentRatio >= 0.45) {
    return plateSrc;
  }

  // Precompute CIE Lab & grayscale luminance for all pixels
  const labL = new Float32Array(N);
  const labA = new Float32Array(N);
  const labB = new Float32Array(N);
  for (let p = 0; p < N; p++) {
    const i4 = p * 4;
    const [L, a, b] = srgbToLab(px[i4], px[i4 + 1], px[i4 + 2]);
    labL[p] = L;
    labA[p] = a;
    labB[p] = b;
  }

  // Sobel-like edge barrier so foreground objects block flood-fill cleanly
  const edge = new Float32Array(N);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const dx =
        Math.abs(labL[p + 1] - labL[p - 1]) +
        Math.abs(labA[p + 1] - labA[p - 1]) * 0.7 +
        Math.abs(labB[p + 1] - labB[p - 1]) * 0.7;
      const dy =
        Math.abs(labL[p + w] - labL[p - w]) +
        Math.abs(labA[p + w] - labA[p - w]) * 0.7 +
        Math.abs(labB[p + w] - labB[p - w]) * 0.7;
      edge[p] = dx + dy;
    }
  }

  const clusterBorderLab = (coords: Array<[number, number]>): { lab: [number, number, number]; ratio: number } => {
    const bins = new Map<string, { sL: number; sA: number; sB: number; count: number }>();
    let valid = 0;
    for (const [bx, by] of coords) {
      const x = Math.max(0, Math.min(w - 1, bx));
      const y = Math.max(0, Math.min(h - 1, by));
      const p = y * w + x;
      if (px[p * 4 + 3] < 160) continue;
      valid++;
      const L = labL[p];
      const A = labA[p];
      const B = labB[p];
      const key = `${Math.round(L / 4) * 4}_${Math.round(A / 4) * 4}_${Math.round(B / 4) * 4}`;
      const existing = bins.get(key);
      if (existing) {
        existing.sL += L;
        existing.sA += A;
        existing.sB += B;
        existing.count++;
      } else {
        bins.set(key, { sL: L, sA: A, sB: B, count: 1 });
      }
    }
    const sorted = Array.from(bins.values()).sort((a, b) => b.count - a.count);
    const topBin = sorted[0];
    if (!topBin || valid === 0) return { lab: [50, 0, 0], ratio: 0 };
    const rL = topBin.sL / topBin.count;
    const rA = topBin.sA / topBin.count;
    const rB = topBin.sB / topBin.count;
    let cL = 0,
      cA = 0,
      cB = 0,
      cCnt = 0;
    for (const [bx, by] of coords) {
      const x = Math.max(0, Math.min(w - 1, bx));
      const y = Math.max(0, Math.min(h - 1, by));
      const p = y * w + x;
      if (px[p * 4 + 3] < 160) continue;
      const d = (labL[p] - rL) ** 2 + (labA[p] - rA) ** 2 + (labB[p] - rB) ** 2;
      if (d <= 14 * 14) {
        cL += labL[p];
        cA += labA[p];
        cB += labB[p];
        cCnt++;
      }
    }
    return {
      lab: cCnt > 0 ? [cL / cCnt, cA / cCnt, cB / cCnt] : [rL, rA, rB],
      ratio: cCnt / Math.max(1, valid),
    };
  };

  const topCoords: Array<[number, number]> = [];
  const botCoords: Array<[number, number]> = [];
  const leftCoords: Array<[number, number]> = [];
  const rightCoords: Array<[number, number]> = [];
  const allBorderCoords: Array<[number, number]> = [];
  const stepX = Math.max(2, Math.floor(w / 60));
  const stepY = Math.max(2, Math.floor(h / 60));
  for (let x = 0; x < w; x += stepX) {
    topCoords.push([x, 2], [x, 5]);
    botCoords.push([x, h - 3], [x, h - 6]);
    allBorderCoords.push([x, 2], [x, 5], [x, h - 3], [x, h - 6]);
  }
  for (let y = 0; y < h; y += stepY) {
    leftCoords.push([2, y], [5, y]);
    rightCoords.push([w - 3, y], [w - 6, y]);
    allBorderCoords.push([2, y], [5, y], [w - 3, y], [w - 6, y]);
  }
  const domBorder = clusterBorderLab(allBorderCoords);
  const topCluster = clusterBorderLab(topCoords);
  const botCluster = clusterBorderLab(botCoords);
  const leftCluster = clusterBorderLab(leftCoords);
  const rightCluster = clusterBorderLab(rightCoords);
  const sideLab = leftCluster.ratio >= rightCluster.ratio ? leftCluster.lab : rightCluster.lab;
  const topLab = topCluster.ratio >= 0.38 ? topCluster.lab : domBorder.lab;
  const botLab = botCluster.ratio >= 0.38 ? botCluster.lab : domBorder.lab;
  const domLab = domBorder.lab;

  const flatInteriorCoords: Array<[number, number]> = [];
  const intStepX = Math.max(3, Math.floor(w / 32));
  const intStepY = Math.max(3, Math.floor(h / 32));
  for (let y = intStepY; y < h - intStepY; y += intStepY) {
    for (let x = intStepX; x < w - intStepX; x += intStepX) {
      if (edge[y * w + x] < 8) {
        flatInteriorCoords.push([x, y]);
      }
    }
  }
  const flatInteriorCluster = clusterBorderLab(flatInteriorCoords);
  const hasStrongFlatInterior = flatInteriorCluster.ratio >= 0.22;
  const flatIntLab = flatInteriorCluster.lab;

  const visited = new Uint8Array(N);
  const queue = new Int32Array(N);
  let head = 0;
  let tail = 0;

  const refLabAtY = (y: number): [number, number, number] => {
    const t = h > 1 ? y / (h - 1) : 0;
    return [
      topLab[0] * (1 - t) + botLab[0] * t,
      topLab[1] * (1 - t) + botLab[1] * t,
      topLab[2] * (1 - t) + botLab[2] * t,
    ];
  };

  const trySeed = (x: number, y: number) => {
    const idx = y * w + x;
    if (visited[idx] || px[idx * 4 + 3] < 160 || edge[idx] > 28) return;
    const [rL, rA, rB] = refLabAtY(y);
    const dL = labL[idx] - rL;
    const dA = labA[idx] - rA;
    const dB = labB[idx] - rB;
    const dTop =
      (labL[idx] - topLab[0]) ** 2 + (labA[idx] - topLab[1]) ** 2 + (labB[idx] - topLab[2]) ** 2;
    const dBot =
      (labL[idx] - botLab[0]) ** 2 + (labA[idx] - botLab[1]) ** 2 + (labB[idx] - botLab[2]) ** 2;
    const dSide =
      (labL[idx] - sideLab[0]) ** 2 + (labA[idx] - sideLab[1]) ** 2 + (labB[idx] - sideLab[2]) ** 2;
    const dDom =
      (labL[idx] - domLab[0]) ** 2 + (labA[idx] - domLab[1]) ** 2 + (labB[idx] - domLab[2]) ** 2;
    const dInt = hasStrongFlatInterior
      ? (labL[idx] - flatIntLab[0]) ** 2 + (labA[idx] - flatIntLab[1]) ** 2 + (labB[idx] - flatIntLab[2]) ** 2
      : 999999;
    const minRefSq = Math.min(dL * dL + dA * dA + dB * dB, dTop, dBot, dSide, dDom, dInt);
    if (minRefSq <= 26 * 26) {
      visited[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    trySeed(x, 0);
    trySeed(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    trySeed(0, y);
    trySeed(w - 1, y);
  }

  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % w;
    const cy = (cur - cx) / w;
    const cL = labL[cur];
    const cA = labA[cur];
    const cB = labB[cur];

    const neighbors = [
      cx > 0 ? cur - 1 : -1,
      cx + 1 < w ? cur + 1 : -1,
      cy > 0 ? cur - w : -1,
      cy + 1 < h ? cur + w : -1,
    ];
    for (const n of neighbors) {
      if (n < 0 || visited[n] || px[n * 4 + 3] < 160) continue;
      if (edge[n] > 32) continue;
      const stepSq = (labL[n] - cL) ** 2 + (labA[n] - cA) ** 2 + (labB[n] - cB) ** 2;
      if (stepSq <= 11.5 * 11.5) {
        visited[n] = 1;
        queue[tail++] = n;
        continue;
      }
      const ny = (n - (n % w)) / w;
      const [rL, rA, rB] = refLabAtY(ny);
      const refSq = (labL[n] - rL) ** 2 + (labA[n] - rA) ** 2 + (labB[n] - rB) ** 2;
      if (stepSq <= 18 * 18 && refSq <= 24 * 24) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
  }

  // Robust fallback for split walls/floors, vignettes, framed borders, or studio gradients
  if (tail < N * 0.25) {
    for (let p = 0; p < N; p++) {
      if (visited[p] || px[p * 4 + 3] < 160 || edge[p] > 26) continue;
      const py = (p - (p % w)) / w;
      const [rL, rA, rB] = refLabAtY(py);
      const refSq = (labL[p] - rL) ** 2 + (labA[p] - rA) ** 2 + (labB[p] - rB) ** 2;
      const dTop = (labL[p] - topLab[0]) ** 2 + (labA[p] - topLab[1]) ** 2 + (labB[p] - topLab[2]) ** 2;
      const dBot = (labL[p] - botLab[0]) ** 2 + (labA[p] - botLab[1]) ** 2 + (labB[p] - botLab[2]) ** 2;
      const dSide = (labL[p] - sideLab[0]) ** 2 + (labA[p] - sideLab[1]) ** 2 + (labB[p] - sideLab[2]) ** 2;
      const dDom = (labL[p] - domLab[0]) ** 2 + (labA[p] - domLab[1]) ** 2 + (labB[p] - domLab[2]) ** 2;
      const dInt = hasStrongFlatInterior
        ? (labL[p] - flatIntLab[0]) ** 2 + (labA[p] - flatIntLab[1]) ** 2 + (labB[p] - flatIntLab[2]) ** 2
        : 999999;
      if (
        refSq <= 34 * 34 ||
        dTop <= 28 * 28 ||
        dBot <= 28 * 28 ||
        dSide <= 24 * 24 ||
        dDom <= 24 * 24 ||
        dInt <= 20 * 20
      ) {
        visited[p] = 1;
      }
    }
  }

  // 2-pass soft boundary feathering so recolored edges blend cleanly
  const bgWeight = new Float32Array(N);
  for (let p = 0; p < N; p++) bgWeight[p] = visited[p];
  for (let pass = 0; pass < 2; pass++) {
    const next = new Float32Array(bgWeight);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const p = y * w + x;
        if (visited[p] === 1 && edge[p] < 14) continue;
        next[p] =
          (bgWeight[p] * 2 +
            bgWeight[p - 1] +
            bgWeight[p + 1] +
            bgWeight[p - w] +
            bgWeight[p + w]) /
          6;
      }
    }
    bgWeight.set(next);
  }

  const [tr1, tg1, tb1] = hexToRgb(tintHex);
  const target1 = srgbToLab(tr1, tg1, tb1);
  const [tr2, tg2, tb2] = hexToRgb(secondaryTintHex || tintHex);
  const target2 = srgbToLab(tr2, tg2, tb2);
  const strength = Math.max(0.1, Math.min(1, strengthPct / 100));
  const effectiveStrength = strength >= 0.92 ? 1.0 : strength;

  for (let y = 0; y < h; y++) {
    const ty = h > 1 ? y / (h - 1) : 0;
    const tL = target1[0] * (1 - ty) + target2[0] * ty;
    const tA = target1[1] * (1 - ty) + target2[1] * ty;
    const tB = target1[2] * (1 - ty) + target2[2] * ty;
    const [gradRefL, gradRefA, gradRefB] = refLabAtY(y);

    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const bw = bgWeight[idx];
      if (bw <= 0.04) continue;
      const i4 = idx * 4;
      if (px[i4 + 3] < 40) continue;

      const dGrad = (labL[idx] - gradRefL) ** 2 + (labA[idx] - gradRefA) ** 2 + (labB[idx] - gradRefB) ** 2;
      const dSide = (labL[idx] - sideLab[0]) ** 2 + (labA[idx] - sideLab[1]) ** 2 + (labB[idx] - sideLab[2]) ** 2;
      const dInt = hasStrongFlatInterior
        ? (labL[idx] - flatIntLab[0]) ** 2 + (labA[idx] - flatIntLab[1]) ** 2 + (labB[idx] - flatIntLab[2]) ** 2
        : 999999;
      const bestRefL =
        dInt < dGrad && dInt <= dSide
          ? flatIntLab[0]
          : dSide < dGrad
          ? sideLab[0]
          : gradRefL;

      // Preserve studio lighting gradient & soft shadow deviations relative to local reference lightness
      const rawDevL = labL[idx] - bestRefL;
      const devL = Math.abs(rawDevL) < 2.5 ? 0 : rawDevL * 0.65;
      const newL = Math.max(0, Math.min(100, tL + devL));
      const [reR, reG, reB] = labToSrgb(newL, tA, tB);
      const mix = effectiveStrength * bw;

      px[i4] = Math.round(px[i4] * (1 - mix) + reR * mix);
      px[i4 + 1] = Math.round(px[i4 + 1] * (1 - mix) + reG * mix);
      px[i4 + 2] = Math.round(px[i4 + 2] * (1 - mix) + reB * mix);
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return transparentRatio > 0.005 ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.91);
}

/**
 * Per-object CIE Lab recoloring for extracted object_slot / decor_image transparent PNG sprites.
 * Preserves specular highlights and internal 3D shading while shifting to an exact brand hex color.
 */
export async function recolorSpriteColorInBrowser(
  spriteSrc: string,
  targetHex: string
): Promise<string> {
  const img = await loadHtmlImage(spriteSrc);
  const maxDim = 520;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 256, img.naturalHeight || 256));
  const w = Math.max(16, Math.round((img.naturalWidth || 256) * scale));
  const h = Math.max(16, Math.round((img.naturalHeight || 256) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return spriteSrc;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const px = imgData.data;

  const lumSamples: number[] = [];
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 40) continue;
    const [L] = srgbToLab(px[i], px[i + 1], px[i + 2]);
    lumSamples.push(L);
  }
  if (lumSamples.length === 0) return spriteSrc;
  lumSamples.sort((a, b) => a - b);
  const medianL = lumSamples[Math.floor(lumSamples.length / 2)];

  const [tr, tg, tb] = hexToRgb(targetHex);
  const [tL, tA, tB] = srgbToLab(tr, tg, tb);

  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 10) continue;
    const [pL] = srgbToLab(px[i], px[i + 1], px[i + 2]);
    const devL = pL - medianL;
    // Keep bright glossy specular highlights naturally slightly lighter & less saturated
    const highlightDamp = pL > 86 ? Math.max(0.25, 1 - (pL - 86) / 14) : 1;
    const newL = Math.max(2, Math.min(98, tL + devL * 0.78));
    const [reR, reG, reB] = labToSrgb(newL, tA * highlightDamp, tB * highlightDamp);
    px[i] = reR;
    px[i + 1] = reG;
    px[i + 2] = reB;
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}
