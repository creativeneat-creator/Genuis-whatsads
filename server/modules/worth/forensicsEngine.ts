import jpeg from 'jpeg-js';
import { WATERMARK_SAFE_ZONE_BOTTOM_RATIO } from './watermark.service.ts';

export type TamperVerdict = 'CLEAN' | 'SUSPECT_EDIT' | 'CONFIRMED_MANIPULATION' | 'AI_SYNTHESIS_DETECTED';

export interface DeepForensicsReport {
  manipulationScore: number; // 0 (authentic) -> 100 (tampered/AI)
  tamperVerdict: TamperVerdict;
  flags: string[];
  elaCreativeMean: number;
  elaCounterBandMean: number;
  elaCounterMaxTile: number;
  elaCounterAnomalyRatio: number;
  syntheticZeroNoiseRatio: number;
  spliceEdgeScore: number;
  bottomCounterBandDetected: boolean;
  trapIntegrityRatio: number | null;
}

function downscaleToRgba(
  width: number,
  height: number,
  pixels: Uint8Array,
  channels: number,
  targetMaxW = 320
): { w: number; h: number; rgba: Uint8Array } {
  const scale = width > targetMaxW ? targetMaxW / width : 1;
  const w = Math.max(32, Math.round(width * scale));
  const h = Math.max(32, Math.round(height * scale));
  const rgba = new Uint8Array(w * h * 4);

  for (let y = 0; y < h; y++) {
    const sy = Math.min(height - 1, Math.floor((y / h) * height));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(width - 1, Math.floor((x / w) * width));
      const srcIdx = (sy * width + sx) * channels;
      const dstIdx = (y * w + x) * 4;
      const r = pixels[srcIdx] ?? 0;
      const g = channels >= 3 ? pixels[srcIdx + 1] ?? r : r;
      const b = channels >= 3 ? pixels[srcIdx + 2] ?? r : r;
      rgba[dstIdx] = r;
      rgba[dstIdx + 1] = g;
      rgba[dstIdx + 2] = b;
      rgba[dstIdx + 3] = 255;
    }
  }
  return { w, h, rgba };
}

/**
 * Multi-Layer Zero-Cost Forensics Engine:
 * 1. Binary & AI generation signature check (Photoshop, Canva, C2PA, SynthID, etc.)
 * 2. Error Level Analysis (ELA) comparing creative band vs bottom view-counter band for localized digit splicing
 * 3. High-pass micro-noise uniformity analysis (detects AI smooth generation / heavy brush masking)
 * 4. Counter footer structural integrity & splice-box border check
 * 5. Safe-zone secret watermark trap integrity check
 */
export function runDeepForensicsAnalysis(params: {
  width: number | null;
  height: number | null;
  pixels: Uint8Array | null;
  channels: number;
  magicBytesValid: boolean;
  clientSha256Matched: boolean;
  tamperSoftwareDetected: string | null;
  aiMarkerDetected: string | null;
  watermarkDetected: boolean;
  trapIntegrityRatio: number | null;
}): DeepForensicsReport {
  const flags: string[] = [];
  let manipulationScore = 0;

  if (!params.magicBytesValid) {
    flags.push('INVALID_MAGIC_BYTES');
    manipulationScore += 60;
  }
  if (!params.clientSha256Matched) {
    flags.push('CLIENT_SERVER_HASH_MISMATCH');
    manipulationScore += 40;
  }
  if (params.tamperSoftwareDetected) {
    flags.push(`EDITOR_SIGNATURE_${params.tamperSoftwareDetected.toUpperCase()}`);
    manipulationScore += 65;
  }
  if (params.aiMarkerDetected) {
    flags.push(`AI_MARKER_${params.aiMarkerDetected.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`);
    manipulationScore += 72;
  }

  // Safe-zone spatial trap integrity check (only when watermark was detected on PNG)
  if (params.watermarkDetected && params.trapIntegrityRatio !== null && params.trapIntegrityRatio < 0.72) {
    flags.push('SAFE_ZONE_TRAP_CORRUPTED');
    manipulationScore += 28;
  }

  let elaCreativeMean = 0;
  let elaCounterBandMean = 0;
  let elaCounterMaxTile = 0;
  let elaCounterAnomalyRatio = 1;
  let syntheticZeroNoiseRatio = 0;
  let spliceEdgeScore = 0;
  let bottomCounterBandDetected = false;

  if (params.pixels && params.width && params.height && params.width >= 32 && params.height >= 32) {
    const { w, h, rgba } = downscaleToRgba(params.width, params.height, params.pixels, params.channels, 320);

    // --- Layer 2: Error Level Analysis (ELA) ---
    try {
      const recompressed = jpeg.encode({ data: rgba, width: w, height: h }, 85);
      const decodedBack = jpeg.decode(recompressed.data, { useTArray: true });
      const back = decodedBack.data;
      const counterStartY = Math.floor(h * WATERMARK_SAFE_ZONE_BOTTOM_RATIO);

      let creativeErrSum = 0;
      let creativeCount = 0;
      let counterErrSum = 0;
      let counterCount = 0;

      const tileSize = 8;
      const counterTilesY = Math.max(1, Math.floor((h - counterStartY) / tileSize));
      const tilesX = Math.max(1, Math.floor(w / tileSize));

      for (let ty = 0; ty < Math.floor(h / tileSize); ty++) {
        for (let tx = 0; tx < tilesX; tx++) {
          let tileErr = 0;
          let tilePx = 0;
          const y0 = ty * tileSize;
          const x0 = tx * tileSize;
          for (let dy = 0; dy < tileSize && y0 + dy < h; dy++) {
            for (let dx = 0; dx < tileSize && x0 + dx < w; dx++) {
              const idx = ((y0 + dy) * w + (x0 + dx)) * 4;
              const diff =
                (Math.abs(rgba[idx] - back[idx]) +
                  Math.abs(rgba[idx + 1] - back[idx + 1]) +
                  Math.abs(rgba[idx + 2] - back[idx + 2])) /
                3;
              tileErr += diff;
              tilePx++;
            }
          }
          const tileMean = tilePx > 0 ? tileErr / tilePx : 0;
          if (y0 >= counterStartY) {
            counterErrSum += tileErr;
            counterCount += tilePx;
            if (tileMean > elaCounterMaxTile) {
              elaCounterMaxTile = tileMean;
            }
          } else {
            creativeErrSum += tileErr;
            creativeCount += tilePx;
          }
        }
      }

      void counterTilesY;
      elaCreativeMean = Number((creativeErrSum / Math.max(1, creativeCount)).toFixed(2));
      elaCounterBandMean = Number((counterErrSum / Math.max(1, counterCount)).toFixed(2));
      elaCounterMaxTile = Number(elaCounterMaxTile.toFixed(2));
      elaCounterAnomalyRatio = Number((elaCounterMaxTile / Math.max(1.8, elaCreativeMean)).toFixed(2));

      // Detect localized paste/splice spike specifically in the view counter band
      if (elaCounterMaxTile >= 18 && elaCounterAnomalyRatio >= 3.8) {
        flags.push('ELA_COUNTER_SPLICE_ANOMALY');
        manipulationScore += 38;
      } else if (elaCounterMaxTile >= 14 && elaCounterAnomalyRatio >= 3.0) {
        flags.push('ELA_COUNTER_MODERATE_ANOMALY');
        manipulationScore += 20;
      }
    } catch {
      // Non-fatal fallback
    }

    // --- Layer 3: High-Pass Synthetic Noise Floor & Splice Box Detection ---
    const luma = new Float32Array(w * h);
    for (let i = 0, p = 0; i < luma.length; i++, p += 4) {
      luma[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
    }

    const block = 16;
    let flatTileCount = 0;
    let ultraSmoothTileCount = 0;
    for (let by = 1; by < Math.floor(h / block) - 1; by++) {
      for (let bx = 1; bx < Math.floor(w / block) - 1; bx++) {
        let sumLap = 0;
        let sumSqLap = 0;
        let gradMax = 0;
        let n = 0;
        const y0 = by * block;
        const x0 = bx * block;
        for (let y = y0; y < y0 + block - 1; y++) {
          for (let x = x0; x < x0 + block - 1; x++) {
            const c = luma[y * w + x];
            const gx = Math.abs(luma[y * w + (x + 1)] - c);
            const gy = Math.abs(luma[(y + 1) * w + x] - c);
            if (gx + gy > gradMax) gradMax = gx + gy;
            const lap = Math.abs(4 * c - luma[y * w + x - 1] - luma[y * w + x + 1] - luma[(y - 1) * w + x] - luma[(y + 1) * w + x]);
            sumLap += lap;
            sumSqLap += lap * lap;
            n++;
          }
        }
        if (n > 0 && gradMax < 25) {
          flatTileCount++;
          const mean = sumLap / n;
          const variance = Math.max(0, sumSqLap / n - mean * mean);
          if (variance < 0.08 && mean < 0.25) {
            ultraSmoothTileCount++;
          }
        }
      }
    }

    syntheticZeroNoiseRatio = flatTileCount >= 6 ? Number((ultraSmoothTileCount / flatTileCount).toFixed(3)) : 0;
    // Note: pure flat synthetic vector graphics or AI-smoothed overlays without real compression grain
    if (flatTileCount >= 12 && syntheticZeroNoiseRatio >= 0.92 && elaCreativeMean < 0.4) {
      flags.push('SYNTHETIC_NOISE_PATTERN');
      manipulationScore += 18;
    }

    // --- Layer 4: Bottom View Counter Band Structural Sanity & Patch Box Detection ---
    const bandY0 = Math.floor(h * 0.80);
    const bandY1 = Math.floor(h * 0.96);
    const centerX0 = Math.floor(w * 0.25);
    const centerX1 = Math.floor(w * 0.75);
    let bandSum = 0;
    let bandCount = 0;
    let whitePixels = 0;
    let sharpPatchBorders = 0;

    for (let y = bandY0; y < bandY1; y++) {
      for (let x = centerX0; x < centerX1; x++) {
        const v = luma[y * w + x];
        bandSum += v;
        bandCount++;
        if (v > 200) whitePixels++;

        // Detect rectangular pasted patch edges inside the footer (abrupt step between two near-dark flat colors)
        if (x > centerX0 && x < centerX1 - 1) {
          const left = luma[y * w + x - 1];
          const right = luma[y * w + x + 1];
          if (v < 90 && left < 90 && right < 90 && Math.abs(left - right) > 14) {
            sharpPatchBorders++;
          }
        }
      }
    }

    const avgFooterLuma = bandSum / Math.max(1, bandCount);
    bottomCounterBandDetected = avgFooterLuma < 125 && whitePixels >= 4;
    spliceEdgeScore = Number(Math.min(100, (sharpPatchBorders / Math.max(1, bandCount)) * 450).toFixed(1));
    if (spliceEdgeScore >= 32) {
      flags.push('COUNTER_PATCH_BOX_DETECTED');
      manipulationScore += 28;
    }
  }

  manipulationScore = Math.max(0, Math.min(100, Math.round(manipulationScore)));

  let tamperVerdict: TamperVerdict = 'CLEAN';
  if (params.aiMarkerDetected || (flags.includes('SYNTHETIC_NOISE_PATTERN') && manipulationScore >= 55)) {
    tamperVerdict = 'AI_SYNTHESIS_DETECTED';
  } else if (manipulationScore >= 58 || Boolean(params.tamperSoftwareDetected)) {
    tamperVerdict = 'CONFIRMED_MANIPULATION';
  } else if (manipulationScore >= 24) {
    tamperVerdict = 'SUSPECT_EDIT';
  }

  return {
    manipulationScore,
    tamperVerdict,
    flags: Array.from(new Set(flags)),
    elaCreativeMean,
    elaCounterBandMean,
    elaCounterMaxTile,
    elaCounterAnomalyRatio,
    syntheticZeroNoiseRatio,
    spliceEdgeScore,
    bottomCounterBandDetected,
    trapIntegrityRatio: params.trapIntegrityRatio,
  };
}
