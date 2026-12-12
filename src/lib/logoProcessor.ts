/**
 * Client-side logo utilities (100% internal Canvas API, zero external calls):
 * 1. Extract dominant saturated brand color (#rrggbb)
 * 2. Optional 1-click white/near-white background removal
 */

function loadImageElement(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Impossible de charger le logo.'));
    img.src = dataUrl;
  });
}

export async function extractDominantBrandColor(dataUrl: string): Promise<string | null> {
  try {
    const img = await loadImageElement(dataUrl);
    const size = 96;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;

    const buckets = new Map<string, { count: number; rSum: number; gSum: number; bSum: number; score: number }>();
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];
      if (a < 120) continue;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
      const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;
      // Ignore near-white & near-black background pixels
      if (lum > 0.92 || lum < 0.08) continue;

      const qr = Math.round(r / 24) * 24;
      const qg = Math.round(g / 24) * 24;
      const qb = Math.round(b / 24) * 24;
      const key = `${qr},${qg},${qb}`;
      const existing = buckets.get(key) || { count: 0, rSum: 0, gSum: 0, bSum: 0, score: 0 };
      existing.count += 1;
      existing.rSum += r;
      existing.gSum += g;
      existing.bSum += b;
      existing.score += 1 + sat * 3.5;
      buckets.set(key, existing);
    }

    let best: { r: number; g: number; b: number; score: number } | null = null;
    for (const bucket of buckets.values()) {
      if (!best || bucket.score > best.score) {
        best = {
          r: Math.round(bucket.rSum / bucket.count),
          g: Math.round(bucket.gSum / bucket.count),
          b: Math.round(bucket.bSum / bucket.count),
          score: bucket.score,
        };
      }
    }
    if (!best) return null;
    return `#${[best.r, best.g, best.b]
      .map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0'))
      .join('')}`;
  } catch {
    return null;
  }
}

export async function removeWhiteBackgroundFromLogo(dataUrl: string): Promise<string> {
  const img = await loadImageElement(dataUrl);
  const maxDim = 640;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 256, img.naturalHeight || 256));
  const w = Math.max(16, Math.round((img.naturalWidth || 256) * scale));
  const h = Math.max(16, Math.round((img.naturalHeight || 256) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const px = imgData.data;

  for (let i = 0; i < px.length; i += 4) {
    const r = px[i];
    const g = px[i + 1];
    const b = px[i + 2];
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const chroma = maxC - minC;
    const lum = r * 0.299 + g * 0.587 + b * 0.114;

    if (lum >= 242 && chroma <= 22) {
      px[i + 3] = 0;
    } else if (lum >= 225 && chroma <= 26) {
      const fade = Math.max(0, Math.min(1, (242 - lum) / 17));
      px[i + 3] = Math.round(px[i + 3] * fade);
    }
  }

  ctx.putImageData(imgData, 0, 0);
  const webp = canvas.toDataURL('image/webp', 0.9);
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png');
}
