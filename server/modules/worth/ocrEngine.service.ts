import fs from 'node:fs';
import path from 'node:path';
import { createWorker, PSM, type Worker } from 'tesseract.js';
import { encodePngRgb } from './pngForensics.ts';

export interface ZeroAiOcrResult {
  extractedViews: number | null;
  confidence: number; // 0.0 -> 1.0
  rawText: string;
  method: 'tesseract_roi_zero_ai' | 'roi_unavailable';
  roiAnalyzed: boolean;
}

const TESSDATA_CACHE_DIR = path.resolve(process.cwd(), 'data', 'tessdata');
let workerInstance: Worker | null = null;
let workerInitPromise: Promise<Worker | null> | null = null;
let recognizeQueue: Promise<unknown> = Promise.resolve();

async function getOcrWorker(): Promise<Worker | null> {
  if (workerInstance) return workerInstance;
  if (workerInitPromise) return workerInitPromise;

  workerInitPromise = (async () => {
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
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('OCR init timeout')), 8000)),
      ]);
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
        tessedit_char_whitelist: '0123456789.,KkMm ',
      });
      workerInstance = worker;
      return worker;
    } catch {
      workerInitPromise = null;
      return null;
    }
  })();

  return workerInitPromise;
}

/**
 * Prepares a 2x-upscaled high-contrast black-on-white binary PNG of the WhatsApp Status
 * bottom view-counter ROI (74%..97% vertical, 18%..82% horizontal).
 */
function buildCounterRoiPng(
  width: number,
  height: number,
  pixels: Uint8Array,
  channels: number
): Buffer | null {
  if (width < 48 || height < 64) return null;
  const x0 = Math.floor(width * 0.18);
  const x1 = Math.floor(width * 0.82);
  const y0 = Math.floor(height * 0.74);
  const y1 = Math.floor(height * 0.97);

  const roiW = x1 - x0;
  const roiH = y1 - y0;
  if (roiW < 24 || roiH < 12) return null;

  // Measure average ROI luma to determine dark-footer (white text) vs light-footer (dark text)
  let sumLuma = 0;
  const roiLuma = new Float32Array(roiW * roiH);
  for (let ry = 0; ry < roiH; ry++) {
    for (let rx = 0; rx < roiW; rx++) {
      const idx = ((y0 + ry) * width + (x0 + rx)) * channels;
      const r = pixels[idx] ?? 0;
      const g = channels >= 3 ? pixels[idx + 1] ?? r : r;
      const b = channels >= 3 ? pixels[idx + 2] ?? r : r;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      roiLuma[ry * roiW + rx] = lum;
      sumLuma += lum;
    }
  }
  const meanLuma = sumLuma / Math.max(1, roiW * roiH);
  const isDarkFooter = meanLuma < 140;

  // Upscale 2x and binarize to crisp black digits on white canvas (ideal for Tesseract)
  const scale = 2;
  const outW = roiW * scale;
  const outH = roiH * scale;
  const rgb = new Uint8Array(outW * outH * 3);
  const whiteThresh = Math.max(155, meanLuma + 55);
  const darkThresh = Math.min(100, meanLuma - 55);

  for (let y = 0; y < outH; y++) {
    const sy = Math.min(roiH - 1, Math.floor(y / scale));
    for (let x = 0; x < outW; x++) {
      const sx = Math.min(roiW - 1, Math.floor(x / scale));
      const lum = roiLuma[sy * roiW + sx];
      const isTextPixel = isDarkFooter ? lum >= whiteThresh : lum <= darkThresh;
      const val = isTextPixel ? 0 : 255; // black text on white background
      const dst = (y * outW + x) * 3;
      rgb[dst] = val;
      rgb[dst + 1] = val;
      rgb[dst + 2] = val;
    }
  }

  return encodePngRgb(outW, outH, rgb, 3);
}

export function parseViewCountFromOcrText(raw: string): number | null {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (!clean) return null;

  // Match compact formats like "1.4K", "1,2k", "2M" or spaced integers "1 250", "142"
  const suffixMatches = Array.from(clean.matchAll(/(\d+(?:[.,]\d+)?)\s*([KkMm])\b/g));
  if (suffixMatches.length > 0) {
    const m = suffixMatches[0];
    const num = Number(m[1].replace(',', '.'));
    const mult = m[2].toLowerCase() === 'm' ? 1_000_000 : 1_000;
    if (Number.isFinite(num) && num >= 0) {
      return Math.round(num * mult);
    }
  }

  const numMatches = Array.from(clean.matchAll(/\b\d{1,3}(?:[.,\s]\d{3})+|\b\d{1,7}\b/g));
  if (numMatches.length === 0) return null;

  const candidates = numMatches
    .map((m) => Number(m[0].replace(/[.,\s]/g, '')))
    .filter((n) => Number.isFinite(n) && n >= 0 && n <= 10_000_000);

  if (candidates.length === 0) return null;
  // Prefer realistic counter value (avoid lone '0' if a real positive number was also found)
  const positive = candidates.filter((n) => n > 0);
  return positive.length > 0 ? positive[0] : candidates[0];
}

export async function extractViewCountZeroAi(params: {
  width: number | null;
  height: number | null;
  pixels: Uint8Array | null;
  channels: number;
}): Promise<ZeroAiOcrResult> {
  if (!params.pixels || !params.width || !params.height) {
    return { extractedViews: null, confidence: 0, rawText: '', method: 'roi_unavailable', roiAnalyzed: false };
  }

  const roiPng = buildCounterRoiPng(params.width, params.height, params.pixels, params.channels);
  if (!roiPng) {
    return { extractedViews: null, confidence: 0, rawText: '', method: 'roi_unavailable', roiAnalyzed: false };
  }

  const runTask = async (): Promise<ZeroAiOcrResult> => {
    const worker = await getOcrWorker();
    if (!worker) {
      return { extractedViews: null, confidence: 0, rawText: '', method: 'roi_unavailable', roiAnalyzed: true };
    }

    try {
      const result = await Promise.race([
        worker.recognize(roiPng),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('OCR recognize timeout')), 5000)),
      ]);
      const rawText = String(result.data?.text || '').trim();
      const conf = Math.max(0, Math.min(1, Number(result.data?.confidence || 0) / 100));
      const parsed = parseViewCountFromOcrText(rawText);
      return {
        extractedViews: parsed,
        confidence: parsed !== null ? Number(conf.toFixed(2)) : 0,
        rawText,
        method: 'tesseract_roi_zero_ai',
        roiAnalyzed: true,
      };
    } catch {
      return { extractedViews: null, confidence: 0, rawText: '', method: 'roi_unavailable', roiAnalyzed: true };
    }
  };

  // Serialize tesseract recognize calls safely through a queue so worker state never collides
  const chained = recognizeQueue.then(runTask, runTask);
  recognizeQueue = chained.catch(() => {});
  return chained;
}

export async function terminateOcrWorker(): Promise<void> {
  if (workerInstance) {
    try {
      await workerInstance.terminate();
    } catch {}
    workerInstance = null;
    workerInitPromise = null;
  }
}
