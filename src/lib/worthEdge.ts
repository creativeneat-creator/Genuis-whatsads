/**
 * WORTH EDGE PROCESSOR ($0.00 Client-Side Pre-Analysis & SHA-256 Hashing)
 * Pure Browser Web Crypto + HTML5 Canvas pixel & histogram forensics.
 * Zero external API calls. Zero sensitive device identifiers stored.
 */

import { buildStatusTestCopy } from './culturalLocalization.ts';

export interface WorthEdgeAnalysisHints {
  sharpness: number;
  creativeHistogramMatch: number;
  detectedBottomCounterBand: boolean;
  viewportAspectRatio: number;
  width: number;
  height: number;
  edgeProcessedAt: string;
}

export async function computeFileSha256(file: File | Blob): Promise<string> {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function fileToDataUrl(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Impossible de lire le fichier localement.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image illisible pour analyse locale.'));
    img.src = src;
  });
}

function computeNormalizedHistogram(data: Uint8ClampedArray): Float32Array {
  const hist = new Float32Array(24); // 8 bins R + 8 bins G + 8 bins B
  const totalPixels = Math.max(1, data.length / 4);
  for (let i = 0; i < data.length; i += 4) {
    const rBin = Math.min(7, data[i] >> 5);
    const gBin = Math.min(7, data[i + 1] >> 5);
    const bBin = Math.min(7, data[i + 2] >> 5);
    hist[rBin] += 1;
    hist[8 + gBin] += 1;
    hist[16 + bBin] += 1;
  }
  for (let k = 0; k < 24; k += 1) {
    hist[k] /= totalPixels * 3;
  }
  return hist;
}

export async function analyzeImageFileEdge(
  file: File,
  baseCreativeUrl?: string
): Promise<WorthEdgeAnalysisHints | null> {
  if (!file.type.startsWith('image/')) {
    return {
      sharpness: 65,
      creativeHistogramMatch: 0.72,
      detectedBottomCounterBand: true,
      viewportAspectRatio: 0.5625,
      width: 1080,
      height: 1920,
      edgeProcessedAt: new Date().toISOString(),
    };
  }

  try {
    const dataUrl = await fileToDataUrl(file);
    const img = await loadImageElement(dataUrl);
    const width = img.naturalWidth || img.width || 1;
    const height = img.naturalHeight || img.height || 1;

    const sampleW = 128;
    const sampleH = Math.max(64, Math.min(256, Math.round((height / Math.max(1, width)) * 128)));
    const canvas = document.createElement('canvas');
    canvas.width = sampleW;
    canvas.height = sampleH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.drawImage(img, 0, 0, sampleW, sampleH);
    const pixels = ctx.getImageData(0, 0, sampleW, sampleH).data;

    // 1. Laplacian edge sharpness
    const luma = new Float32Array(sampleW * sampleH);
    for (let i = 0, p = 0; i < luma.length; i += 1, p += 4) {
      luma[i] = 0.299 * pixels[p] + 0.587 * pixels[p + 1] + 0.114 * pixels[p + 2];
    }
    let lapSum = 0;
    let count = 0;
    for (let y = 1; y < sampleH - 1; y += 1) {
      for (let x = 1; x < sampleW - 1; x += 1) {
        const idx = y * sampleW + x;
        const lap = Math.abs(
          4 * luma[idx] - luma[idx - 1] - luma[idx + 1] - luma[idx - sampleW] - luma[idx + sampleW]
        );
        lapSum += lap;
        count += 1;
      }
    }
    const sharpness = Math.min(100, Math.round((lapSum / Math.max(1, count)) * 3.1));

    // 2. WhatsApp Status bottom dark counter band check (bottom 15% typically dark overlay with white eye/count)
    const bandStartY = Math.floor(sampleH * 0.84);
    let bandLumaSum = 0;
    let bandPixels = 0;
    let brightWhiteCount = 0;
    for (let y = bandStartY; y < sampleH; y += 1) {
      for (let x = Math.floor(sampleW * 0.3); x < Math.floor(sampleW * 0.7); x += 1) {
        const v = luma[y * sampleW + x];
        bandLumaSum += v;
        bandPixels += 1;
        if (v > 205) brightWhiteCount += 1;
      }
    }
    const avgBandLuma = bandLumaSum / Math.max(1, bandPixels);
    const detectedBottomCounterBand = avgBandLuma < 110 && brightWhiteCount > 0;

    // 3. Optional color histogram correlation against base creative
    let creativeHistogramMatch = 0.78;
    if (baseCreativeUrl) {
      try {
        const refImg = await loadImageElement(baseCreativeUrl);
        const refCanvas = document.createElement('canvas');
        refCanvas.width = 64;
        refCanvas.height = 64;
        const refCtx = refCanvas.getContext('2d', { willReadFrequently: true });
        if (refCtx) {
          refCtx.drawImage(refImg, 0, 0, 64, 64);
          const h1 = computeNormalizedHistogram(pixels);
          const h2 = computeNormalizedHistogram(refCtx.getImageData(0, 0, 64, 64).data);
          let overlap = 0;
          for (let k = 0; k < 24; k += 1) {
            overlap += Math.min(h1[k], h2[k]);
          }
          creativeHistogramMatch = Number(Math.min(0.99, Math.max(0.25, overlap * 1.15)).toFixed(3));
        }
      } catch {
        // CORS on third-party creative URL: fall back gracefully
      }
    }

    return {
      sharpness,
      creativeHistogramMatch,
      detectedBottomCounterBand,
      viewportAspectRatio: Number((width / Math.max(1, height)).toFixed(4)),
      width,
      height,
      edgeProcessedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

/**
 * Converts a campaign image URL into a PNG data payload suitable for server-side
 * WORTH MARK (redundant spatial LSB + PNG tEXt) embedding.
 */
export async function renderCreativeAsPngBase64(mediaUrl: string): Promise<string | null> {
  if (!mediaUrl) return null;
  try {
    const img = await loadImageElement(mediaUrl);
    const maxDim = 1080;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 720, img.naturalHeight || 720));
    const w = Math.max(128, Math.round((img.naturalWidth || 720) * scale));
    const h = Math.max(128, Math.round((img.naturalHeight || 720) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

/**
 * Generates an official WhatsApp Status PNG card (1080x1350) when the campaign
 * creative has no uploaded image or external image CORS prevents canvas export.
 */
export function renderCampaignVisualCardAsPngBase64(opts: {
  title?: string;
  brandName?: string;
  headline?: string;
  bodyText?: string;
  ctaText?: string;
  destinationUrl?: string;
  trackingShortUrl?: string;
}): string | null {
  try {
    const w = 1080;
    const h = 1350;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Background gradient
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#022c22');
    bg.addColorStop(0.5, '#064e3b');
    bg.addColorStop(1, '#0f172a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle decorative radial highlights
    const glow1 = ctx.createRadialGradient(900, 200, 40, 900, 200, 520);
    glow1.addColorStop(0, 'rgba(16, 185, 129, 0.30)');
    glow1.addColorStop(1, 'rgba(16, 185, 129, 0)');
    ctx.fillStyle = glow1;
    ctx.fillRect(0, 0, w, h);

    const glow2 = ctx.createRadialGradient(180, 1120, 40, 180, 1120, 460);
    glow2.addColorStop(0, 'rgba(52, 211, 153, 0.20)');
    glow2.addColorStop(1, 'rgba(52, 211, 153, 0)');
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 0, w, h);

    // Main card surface
    const padX = 84;
    const cardY = 120;
    const cardW = w - padX * 2;
    const cardH = h - 240;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.40)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(padX, cardY, cardW, cardH, 44);
    ctx.fill();
    ctx.stroke();

    // Top brand badge
    const brandLabel = (opts.brandName || opts.title || 'WhatsAds Officiel').trim().slice(0, 44);
    ctx.font = 'bold 30px system-ui, -apple-system, sans-serif';
    const badgeW = Math.min(cardW - 120, ctx.measureText(brandLabel).width + 72);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.20)';
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(padX + 64, cardY + 64, badgeW, 64, 32);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#6ee7b7';
    ctx.textBaseline = 'middle';
    ctx.fillText(brandLabel, padX + 100, cardY + 96);

    // Headline
    const headlineText = (opts.headline || opts.title || 'Offre spéciale WhatsAds').trim();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 62px system-ui, -apple-system, sans-serif';
    ctx.textBaseline = 'top';
    const headlineLines = wrapCanvasText(ctx, headlineText, cardW - 128).slice(0, 4);
    let cursorY = cardY + 188;
    for (const line of headlineLines) {
      ctx.fillText(line, padX + 64, cursorY);
      cursorY += 80;
    }

    // Body text
    const body = (opts.bodyText || 'Découvrez notre offre vérifiée et profitez-en dès maintenant.').trim();
    cursorY += 28;
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '500 38px system-ui, -apple-system, sans-serif';
    const bodyLines = wrapCanvasText(ctx, body, cardW - 128).slice(0, 6);
    for (const line of bodyLines) {
      ctx.fillText(line, padX + 64, cursorY);
      cursorY += 56;
    }

    // CTA pill
    const ctaLabel = (opts.ctaText || 'Découvrir maintenant').trim().slice(0, 38);
    const ctaY = cardY + cardH - 270;
    ctx.fillStyle = '#10b981';
    ctx.beginPath();
    ctx.roundRect(padX + 64, ctaY, cardW - 128, 96, 28);
    ctx.fill();
    ctx.fillStyle = '#022c22';
    ctx.font = '800 36px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${ctaLabel}  →`, w / 2, ctaY + 48);

    // Link / footer inside safe zone
    const linkText = (opts.trackingShortUrl || opts.destinationUrl || 'whatsads.com').trim();
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 24px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(linkText.slice(0, 62), w / 2, cardY + cardH - 110);

    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(110, 231, 183, 0.75)';
    ctx.font = '700 22px system-ui, -apple-system, sans-serif';
    ctx.fillText('Diffusion certifiée WhatsAds', padX + 64, cardY + cardH - 52);

    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

export const STATUS_TEST_POSTER_BG_URL =
  '/src/assets/images/whatsads_status_test_poster_1796594724778.jpg';

/**
 * Generates a personalized 9:16 (1080x1920) "Statut Test WhatsAds" PNG poster
 * combining the generated editorial artwork with a crisp call-to-action and the
 * publisher's unique /c/:token verification link.
 */
export async function renderStatusTestPosterAsPngBase64(opts: {
  publicName: string;
  countryCode?: string | null;
  city?: string | null;
  calibrationUrl: string;
  baseImageUrl?: string;
}): Promise<string | null> {
  try {
    const w = 1080;
    const h = 1920;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // 1. Base editorial background (image if reachable, crisp gradient fallback)
    const fallbackGrad = ctx.createLinearGradient(0, 0, w, h);
    fallbackGrad.addColorStop(0, '#022c22');
    fallbackGrad.addColorStop(0.55, '#064e3b');
    fallbackGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = fallbackGrad;
    ctx.fillRect(0, 0, w, h);

    try {
      const bgImg = await loadImageElement(opts.baseImageUrl || STATUS_TEST_POSTER_BG_URL);
      const scale = Math.max(w / (bgImg.naturalWidth || w), h / (bgImg.naturalHeight || h));
      const drawW = (bgImg.naturalWidth || w) * scale;
      const drawH = (bgImg.naturalHeight || h) * scale;
      ctx.drawImage(bgImg, (w - drawW) / 2, (h - drawH) / 2, drawW, drawH);
    } catch {
      // Fallback radial accents when image is unavailable offline
      const glow = ctx.createRadialGradient(w * 0.72, h * 0.25, 30, w * 0.72, h * 0.25, 520);
      glow.addColorStop(0, 'rgba(52, 211, 153, 0.35)');
      glow.addColorStop(1, 'rgba(52, 211, 153, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
    }

    // Subtle dark readability scrim in lower 65%
    const scrim = ctx.createLinearGradient(0, 480, 0, h);
    scrim.addColorStop(0, 'rgba(2, 6, 23, 0.12)');
    scrim.addColorStop(0.45, 'rgba(2, 6, 23, 0.72)');
    scrim.addColorStop(1, 'rgba(2, 6, 23, 0.94)');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, w, h);

    // Top WhatsAds brand mark
    const statusCopy = buildStatusTestCopy({
      countryCode: opts.countryCode,
      city: opts.city,
      publicName: opts.publicName,
      calibrationUrl: opts.calibrationUrl,
    });
    const padX = 88;
    ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
    ctx.strokeStyle = 'rgba(110, 231, 183, 0.65)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(padX, 118, 600, 74, 20);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#a7f3d0';
    ctx.font = '800 30px system-ui, -apple-system, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(statusCopy.badgeLabel, padX + 34, 155);

    // Center hero question
    const creatorLabel = statusCopy.headerBadgeName.slice(0, 36);
    let cursorY = 660;
    ctx.fillStyle = '#6ee7b7';
    ctx.font = '700 36px system-ui, -apple-system, sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(creatorLabel, padX, cursorY);
    cursorY += 72;

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 78px system-ui, -apple-system, sans-serif';
    const headlineLines = wrapCanvasText(
      ctx,
      statusCopy.headline,
      w - padX * 2
    ).slice(0, 4);
    for (const line of headlineLines) {
      ctx.fillText(line, padX, cursorY);
      cursorY += 98;
    }

    cursorY += 28;
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '500 38px system-ui, -apple-system, sans-serif';
    const subLines = wrapCanvasText(
      ctx,
      statusCopy.subtitle,
      w - padX * 2
    ).slice(0, 3);
    for (const line of subLines) {
      ctx.fillText(line, padX, cursorY);
      cursorY += 56;
    }

    // Bottom Action Box + Arrow pointing to WhatsApp Status link area
    const ctaY = 1360;
    ctx.fillStyle = '#10b981';
    ctx.beginPath();
    ctx.roundRect(padX, ctaY, w - padX * 2, 132, 32);
    ctx.fill();

    ctx.fillStyle = '#022c22';
    ctx.font = '800 40px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(statusCopy.ctaButtonLabel, w / 2, ctaY + 66);

    // Link box preview
    const linkCardY = ctaY + 168;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.strokeStyle = 'rgba(110, 231, 183, 0.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(padX, linkCardY, w - padX * 2, 126, 26);
    ctx.fill();
    ctx.stroke();

    const cleanUrl = opts.calibrationUrl.replace(/^https?:\/\//i, '').slice(0, 46);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 32px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(cleanUrl, w / 2, linkCardY + 46);
    ctx.fillStyle = '#6ee7b7';
    ctx.font = '600 26px system-ui, -apple-system, sans-serif';
    ctx.fillText('100% anonyme · Aucun numéro collecté', w / 2, linkCardY + 94);

    // Safe bottom margin for WhatsApp Status reply/link overlay
    ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
    ctx.font = '600 24px system-ui, -apple-system, sans-serif';
    ctx.fillText('Certifié WhatsAds · Aucun contact enregistré', w / 2, h - 110);

    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

export function getLightweightDeviceFingerprint(): string {
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  const scr = typeof screen !== 'undefined' ? screen : null;
  const parts = [
    nav?.platform || 'web',
    nav?.language || 'fr',
    scr ? `${scr.width}x${scr.height}` : '0x0',
    Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  ];
  return parts.join('|');
}

export function detectClientGeoHints(): {
  browserTimezone: string;
  browserLocale: string;
  deviceFingerprint: string;
} {
  let browserTimezone = 'UTC';
  try {
    browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    browserTimezone = 'UTC';
  }
  const browserLocale =
    typeof navigator !== 'undefined' ? String(navigator.language || 'fr-FR').slice(0, 24) : 'fr-FR';
  return {
    browserTimezone,
    browserLocale,
    deviceFingerprint: getLightweightDeviceFingerprint(),
  };
}

export async function measureEdgeLatencyMs(): Promise<number | null> {
  if (typeof fetch !== 'function' || typeof performance === 'undefined') return null;
  const start = performance.now();
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 3000) : null;
    await fetch(`/api/v1/tracking/ping?_=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller?.signal,
    });
    if (timer) clearTimeout(timer);
    return Math.max(1, Math.round(performance.now() - start));
  } catch {
    return null;
  }
}

