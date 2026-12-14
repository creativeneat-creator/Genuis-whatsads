export interface ClientFocusBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BrowserCutoutResult {
  cutoutDataUrl: string;
  width: number;
  height: number;
  fgRatio: number;
  method: 'browser_onnx' | 'already_transparent';
}

interface CacheEntry {
  key: string;
  result: BrowserCutoutResult;
}

const cutoutCache: CacheEntry[] = [];
const MAX_CACHE_ENTRIES = 12;

function buildCacheKey(
  dataUrl: string,
  maxSide: number,
  focusBox?: ClientFocusBox | null,
  forceRun?: boolean,
  decontaminate?: boolean
): string {
  const len = dataUrl.length;
  const mid = Math.floor(len / 2);
  const sample = `${dataUrl.slice(0, 32)}_${dataUrl.slice(mid, mid + 32)}_${dataUrl.slice(-32)}`;
  const fKey = focusBox
    ? `${focusBox.x.toFixed(3)},${focusBox.y.toFixed(3)},${focusBox.w.toFixed(3)},${focusBox.h.toFixed(3)}`
    : 'full';
  return `${len}:${sample}:${maxSide}:${fKey}:${forceRun ? 1 : 0}:${decontaminate ? 1 : 0}`;
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image illisible pour le détourage navigateur.'));
    img.src = src;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/png', quality = 1): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Impossible d’encoder le canevas en PNG.'));
      },
      type,
      quality
    );
  });
}

function decontaminateEdgePixels(rgba: Uint8ClampedArray, width: number, height: number): void {
  const copy = new Uint8ClampedArray(rgba);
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

export async function inspectImageTransparencyStatus(
  dataUrl: string
): Promise<{ transparentRatio: number; hasOpaqueSolidBorder: boolean }> {
  try {
    const img = await loadHtmlImage(dataUrl);
    const maxSample = 220;
    const scale = Math.min(1, maxSample / Math.max(1, img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { transparentRatio: 0, hasOpaqueSolidBorder: false };
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    let nonOpaque = 0;
    const total = w * h;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 240) nonOpaque++;
    }
    const transparentRatio = nonOpaque / Math.max(1, total);
    let hasOpaqueSolidBorder = false;
    if (transparentRatio > 0.08 && transparentRatio < 0.88) {
      const bw = Math.max(4, Math.round(Math.min(w, h) * 0.15));
      let outerTotal = 0;
      let outerOpaque = 0;
      const samples: number[] = [];
      const bins = new Map<string, { sr: number; sg: number; sb: number; cnt: number }>();
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (x < bw || x >= w - bw || y < bw || y >= h - bw) {
            outerTotal++;
            const i4 = (y * w + x) * 4;
            if (data[i4 + 3] >= 220) {
              outerOpaque++;
              const r = data[i4],
                g = data[i4 + 1],
                b = data[i4 + 2];
              samples.push(r, g, b);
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
      if (topBin && outerOpaque / Math.max(1, outerTotal) >= 0.20 && samples.length >= 12) {
        const mR = topBin.sr / topBin.cnt;
        const mG = topBin.sg / topBin.cnt;
        const mB = topBin.sb / topBin.cnt;
        let matching = 0;
        for (let k = 0; k < samples.length; k += 3) {
          if (Math.hypot(samples[k] - mR, samples[k + 1] - mG, samples[k + 2] - mB) <= 24) {
            matching++;
          }
        }
        if (matching / outerOpaque >= 0.68) {
          hasOpaqueSolidBorder = true;
        }
      }
    }
    return { transparentRatio, hasOpaqueSolidBorder };
  } catch {
    return { transparentRatio: 0, hasOpaqueSolidBorder: false };
  }
}

export async function inspectImageTransparencyRatio(dataUrl: string): Promise<number> {
  const { transparentRatio, hasOpaqueSolidBorder } = await inspectImageTransparencyStatus(dataUrl);
  return hasOpaqueSolidBorder ? 0 : transparentRatio;
}

/**
 * Executes self-hosted neural background removal directly in the user's browser (0 server RAM, 0 external API).
 * Returns null if the browser environment cannot run WASM inference (caller falls back safely to server engine).
 */
export async function runBrowserNeuralCutout(
  imageDataUrl: string,
  options?: {
    maxSide?: number;
    focusBox?: ClientFocusBox | null;
    forceRun?: boolean;
    decontaminateColors?: boolean;
    onStage?: (label: string) => void;
  }
): Promise<BrowserCutoutResult | null> {
  if (typeof window === 'undefined' || !imageDataUrl || !imageDataUrl.startsWith('data:image/')) {
    return null;
  }

  const maxSide = options?.maxSide ?? 880;
  const decontaminate = options?.decontaminateColors !== false;
  const cacheKey = buildCacheKey(imageDataUrl, maxSide, options?.focusBox, options?.forceRun, decontaminate);
  const existing = cutoutCache.find((c) => c.key === cacheKey);
  if (existing) {
    return existing.result;
  }

  try {
    // Skip neural inference ONLY when image is genuinely pre-cut transparent (not a rounded solid-bg frame)
    if (!options?.forceRun) {
      const { transparentRatio, hasOpaqueSolidBorder } = await inspectImageTransparencyStatus(imageDataUrl);
      if (transparentRatio > 0.08 && !hasOpaqueSolidBorder) {
        const img = await loadHtmlImage(imageDataUrl);
        const result: BrowserCutoutResult = {
          cutoutDataUrl: imageDataUrl,
          width: img.naturalWidth || 1,
          height: img.naturalHeight || 1,
          fgRatio: Math.max(0.05, 1 - transparentRatio),
          method: 'already_transparent',
        };
        cutoutCache.unshift({ key: cacheKey, result });
        if (cutoutCache.length > MAX_CACHE_ENTRIES) cutoutCache.pop();
        return result;
      }
    }

    const srcImg = await loadHtmlImage(imageDataUrl);
    const srcW = srcImg.naturalWidth || srcImg.width;
    const srcH = srcImg.naturalHeight || srcImg.height;
    if (!srcW || !srcH) return null;

    const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
    const width = Math.max(32, Math.round(srcW * scale));
    const height = Math.max(32, Math.round(srcH * scale));

    const sourceCanvas = document.createElement('canvas');
    sourceCanvas.width = width;
    sourceCanvas.height = height;
    const sCtx = sourceCanvas.getContext('2d');
    if (!sCtx) return null;
    sCtx.drawImage(srcImg, 0, 0, width, height);

    const fb = options?.focusBox;
    const hasFocusedCrop =
      Boolean(fb) &&
      fb!.w > 0.08 &&
      fb!.h > 0.08 &&
      (fb!.w < 0.94 || fb!.h < 0.94);

    let feedCanvas = sourceCanvas;
    let cropLeft = 0;
    let cropTop = 0;
    let cropW = width;
    let cropH = height;

    if (hasFocusedCrop && fb) {
      const padRatio = 0.06;
      cropLeft = Math.max(0, Math.floor((fb.x - padRatio) * width));
      cropTop = Math.max(0, Math.floor((fb.y - padRatio) * height));
      const right = Math.min(width, Math.ceil((fb.x + fb.w + padRatio) * width));
      const bottom = Math.min(height, Math.ceil((fb.y + fb.h + padRatio) * height));
      cropW = Math.max(32, right - cropLeft);
      cropH = Math.max(32, bottom - cropTop);

      feedCanvas = document.createElement('canvas');
      feedCanvas.width = cropW;
      feedCanvas.height = cropH;
      const fCtx = feedCanvas.getContext('2d');
      if (!fCtx) return null;
      fCtx.fillStyle = '#f5f5f5';
      fCtx.fillRect(0, 0, cropW, cropH);
      fCtx.drawImage(sourceCanvas, cropLeft, cropTop, cropW, cropH, 0, 0, cropW, cropH);
    } else {
      const flatCanvas = document.createElement('canvas');
      flatCanvas.width = width;
      flatCanvas.height = height;
      const flCtx = flatCanvas.getContext('2d');
      if (!flCtx) return null;
      flCtx.fillStyle = '#f5f5f5';
      flCtx.fillRect(0, 0, width, height);
      flCtx.drawImage(sourceCanvas, 0, 0);
      feedCanvas = flatCanvas;
    }

    options?.onStage?.('Chargement du moteur de détourage local...');
    const inputBlob = await canvasToBlob(feedCanvas, 'image/png', 1);

    const { removeBackground } = await import('@imgly/background-removal');
    const publicPath = `${window.location.origin}/studio-ai-models/`;

    const resultBlob = await removeBackground(inputBlob, {
      publicPath,
      model: 'small',
      proxyToWorker: false,
      output: {
        format: 'image/png',
        quality: 1,
      },
      progress: (key, current, total) => {
        if (!options?.onStage) return;
        if (key.startsWith('fetch:')) {
          const pct = total > 0 ? Math.min(99, Math.round((current / total) * 100)) : 0;
          options.onStage(`Préparation détourage local (${pct}%)...`);
        } else if (key === 'compute:inference') {
          options.onStage('Détourage du sujet dans votre navigateur...');
        }
      },
    });

    const cutoutUrl = URL.createObjectURL(resultBlob);
    let cutImg: HTMLImageElement;
    try {
      cutImg = await loadHtmlImage(cutoutUrl);
    } finally {
      URL.revokeObjectURL(cutoutUrl);
    }

    const outCanvas = document.createElement('canvas');
    outCanvas.width = width;
    outCanvas.height = height;
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) return null;

    // Preserve crisp original RGB pixels + apply predicted neural alpha mask
    const srcImageData = sCtx.getImageData(0, 0, width, height);
    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = width;
    maskCanvas.height = height;
    const mCtx = maskCanvas.getContext('2d');
    if (!mCtx) return null;
    if (hasFocusedCrop) {
      mCtx.drawImage(cutImg, 0, 0, cutImg.naturalWidth || cropW, cutImg.naturalHeight || cropH, cropLeft, cropTop, cropW, cropH);
    } else {
      mCtx.drawImage(cutImg, 0, 0, width, height);
    }
    const maskData = mCtx.getImageData(0, 0, width, height).data;

    const totalPixels = width * height;
    let alphaSum = 0;
    for (let i = 0; i < totalPixels; i++) {
      const a = maskData[i * 4 + 3];
      srcImageData.data[i * 4 + 3] = a;
      alphaSum += a;
    }

    const fgRatio = alphaSum / (255 * Math.max(1, totalPixels));
    if (fgRatio < 0.02 || fgRatio > 0.985) {
      return null;
    }

    if (decontaminate) {
      decontaminateEdgePixels(srcImageData.data, width, height);
    }

    outCtx.putImageData(srcImageData, 0, 0);
    const cutoutDataUrl = outCanvas.toDataURL('image/png');

    const result: BrowserCutoutResult = {
      cutoutDataUrl,
      width,
      height,
      fgRatio: Number(fgRatio.toFixed(4)),
      method: 'browser_onnx',
    };
    cutoutCache.unshift({ key: cacheKey, result });
    if (cutoutCache.length > MAX_CACHE_ENTRIES) cutoutCache.pop();
    return result;
  } catch (err) {
    console.warn('[WhatsAds Browser Cutout] Repli serveur sécurisé activé:', err);
    return null;
  }
}
