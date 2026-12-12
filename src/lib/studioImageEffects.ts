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

/**
 * Luminance-preserving studio background recoloring.
 * Samples image borders to identify background pixels via perimeter flood-fill + color distance,
 * recoloring only the studio backdrop while keeping foreground objects & lighting gradients intact.
 */
export async function recolorBackdropPlateInBrowser(
  plateSrc: string,
  tintHex: string,
  strengthPct = 78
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
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const px = imgData.data;

  // Sample border strip to find studio background RGB
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;
  const step = Math.max(2, Math.floor(Math.min(w, h) / 60));
  for (let x = 0; x < w; x += step) {
    for (const y of [2, h - 3]) {
      const i = (y * w + x) * 4;
      sumR += px[i];
      sumG += px[i + 1];
      sumB += px[i + 2];
      count++;
    }
  }
  for (let y = 0; y < h; y += step) {
    for (const x of [2, w - 3]) {
      const i = (y * w + x) * 4;
      sumR += px[i];
      sumG += px[i + 1];
      sumB += px[i + 2];
      count++;
    }
  }
  const bgR = sumR / Math.max(1, count);
  const bgG = sumG / Math.max(1, count);
  const bgB = sumB / Math.max(1, count);
  const bgLum = Math.max(24, bgR * 0.299 + bgG * 0.587 + bgB * 0.114);

  const [tr, tg, tb] = hexToRgb(tintHex);
  const strength = Math.max(0.1, Math.min(1, strengthPct / 100));

  // Flood fill from outer edge pixels that are perceptually close to border studio tone
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  const maxDistSq = 72 * 72;

  const trySeed = (x: number, y: number) => {
    const idx = y * w + x;
    if (visited[idx]) return;
    const i4 = idx * 4;
    const dr = px[i4] - bgR;
    const dg = px[i4 + 1] - bgG;
    const db = px[i4 + 2] - bgB;
    if (dr * dr + dg * dg + db * db <= maxDistSq) {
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
    const c4 = cur * 4;
    const cr = px[c4];
    const cg = px[c4 + 1];
    const cb = px[c4 + 2];

    const neighbors = [
      cx > 0 ? cur - 1 : -1,
      cx < w - 1 ? cur + 1 : -1,
      cy > 0 ? cur - w : -1,
      cy < h - 1 ? cur + w : -1,
    ];
    for (const n of neighbors) {
      if (n < 0 || visited[n]) continue;
      const n4 = n * 4;
      const dr = px[n4] - cr;
      const dg = px[n4 + 1] - cg;
      const db = px[n4 + 2] - cb;
      const dBgR = px[n4] - bgR;
      const dBgG = px[n4 + 1] - bgG;
      const dBgB = px[n4 + 2] - bgB;
      if (dr * dr + dg * dg + db * db <= 28 * 28 && dBgR * dBgR + dBgG * dBgG + dBgB * dBgB <= 95 * 95) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
  }

  // Apply luminance-preserving recoloring on connected background pixels
  for (let idx = 0; idx < w * h; idx++) {
    if (!visited[idx]) continue;
    const i4 = idx * 4;
    const r = px[i4];
    const g = px[i4 + 1];
    const b = px[i4 + 2];
    const pixLum = r * 0.299 + g * 0.587 + b * 0.114;
    // Preserve gradient/shadow factor relative to border luminance
    const shadeRatio = Math.max(0.55, Math.min(1.28, pixLum / bgLum));
    const reR = Math.min(255, Math.round(tr * shadeRatio));
    const reG = Math.min(255, Math.round(tg * shadeRatio));
    const reB = Math.min(255, Math.round(tb * shadeRatio));

    px[i4] = Math.round(r * (1 - strength) + reR * strength);
    px[i4 + 1] = Math.round(g * (1 - strength) + reG * strength);
    px[i4 + 2] = Math.round(b * (1 - strength) + reB * strength);
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/jpeg', 0.9);
}
