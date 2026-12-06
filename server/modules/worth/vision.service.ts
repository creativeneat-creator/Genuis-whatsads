import { createHash } from 'node:crypto';
import { getDb } from '../../db/client.ts';
import { getActiveWorthPolicy } from './policy.service.ts';
import { analyzeImageBufferZeroCost, dhashSimilarity } from './pngForensics.ts';
import { extractWorthWatermarkFromPng } from './watermark.service.ts';
import { runDeepForensicsAnalysis, type DeepForensicsReport, type TamperVerdict } from './forensicsEngine.ts';
import { extractTopBarClockZeroAi, extractViewCountZeroAi, type TopBarClockOcrResult } from './ocrEngine.service.ts';

export interface WorthVisionAnalysisResult {
  engineMode: 'local_zero_cost' | 'hybrid_gemini_optional';
  externalApiCostUsd: number;
  serverSha256: string;
  clientSha256Matched: boolean;
  magicBytesValid: boolean;
  format: string;
  width: number | null;
  height: number | null;
  dhashHex: string | null;
  osCaptureProfile: string;
  tamperSoftwareDetected: string | null;
  sharpnessScore: number;
  creativeSimilarityScore: number;
  watermarkDetected: boolean;
  watermarkMatchedVariant: boolean;
  extractedWatermarkCode: string | null;
  trapIntegrityRatio: number | null;
  challengeDetected: boolean;
  ocrViewsExtracted: number | null;
  ocrConfidence: number;
  ocrRawText: string;
  ocrMethod: 'tesseract_roi_zero_ai' | 'hybrid_gemini' | 'local_roi_crosscheck' | 'roi_unavailable';
  manipulationScore: number;
  tamperVerdict: TamperVerdict;
  deepForensics: DeepForensicsReport;
  forensicsFlags: string[];
  rawSummary: Record<string, unknown>;
}

export function evaluateTemporalFreshnessAndClock(params: {
  embeddedTimestampIso?: string | null;
  embeddedWallClock?: string | null;
  clientFileLastModifiedMs?: number | null;
  clientTimezoneOffsetMinutes?: number | null;
  challengeIssuedAt?: string | null;
  maxCaptureAgeMinutes: number;
  enableTopClockOcrCheck: boolean;
  topClock?: Pick<TopBarClockOcrResult, 'clockMinutesOfDay' | 'clockText' | 'statusAgeLabel'> | null;
  referenceNowMs?: number;
}): {
  flags: string[];
  captureTimestampMs: number | null;
  captureTimestampIso: string | null;
  circularClockDeltaMinutes: number | null;
} {
  const nowMs = params.referenceNowMs ?? Date.now();
  const tzOffsetMin =
    typeof params.clientTimezoneOffsetMinutes === 'number' && Number.isFinite(params.clientTimezoneOffsetMinutes)
      ? params.clientTimezoneOffsetMinutes
      : null;

  let captureTimestampMs: number | null = null;
  if (params.embeddedTimestampIso) {
    const t = Date.parse(params.embeddedTimestampIso);
    if (Number.isFinite(t)) captureTimestampMs = t;
  } else if (params.embeddedWallClock) {
    const m = params.embeddedWallClock.match(
      /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/
    );
    if (m) {
      const wallUtcMs = Date.UTC(
        Number(m[1]),
        Number(m[2]) - 1,
        Number(m[3]),
        Number(m[4]),
        Number(m[5]),
        Number(m[6])
      );
      captureTimestampMs = wallUtcMs + (tzOffsetMin !== null ? tzOffsetMin * 60_000 : 0);
    }
  } else if (
    typeof params.clientFileLastModifiedMs === 'number' &&
    Number.isFinite(params.clientFileLastModifiedMs) &&
    params.clientFileLastModifiedMs > 1_600_000_000_000
  ) {
    captureTimestampMs = params.clientFileLastModifiedMs;
  }

  const flags: string[] = [];
  const maxAgeMin = Math.max(5, Math.min(60, Number(params.maxCaptureAgeMinutes || 20)));

  if (captureTimestampMs !== null && params.challengeIssuedAt) {
    const issuedMs = Date.parse(params.challengeIssuedAt);
    if (Number.isFinite(issuedMs) && captureTimestampMs < issuedMs - 2 * 60_000) {
      flags.push('CAPTURE_OLDER_THAN_CHALLENGE');
    }
  }

  if (captureTimestampMs !== null && nowMs - captureTimestampMs > maxAgeMin * 60_000) {
    flags.push('CAPTURE_STALE_AGE_EXCEEDED');
  }

  let circularClockDeltaMinutes: number | null = null;
  if (
    params.enableTopClockOcrCheck &&
    params.topClock &&
    params.topClock.clockMinutesOfDay !== null &&
    tzOffsetMin !== null
  ) {
    const localMs = nowMs - tzOffsetMin * 60_000;
    const localDate = new Date(localMs);
    const expectedLocalMin = localDate.getUTCHours() * 60 + localDate.getUTCMinutes();
    const rawDiff = Math.abs(expectedLocalMin - params.topClock.clockMinutesOfDay);
    circularClockDeltaMinutes = Math.min(rawDiff, 1440 - rawDiff);
    const allowedSkewMin = Math.max(45, maxAgeMin + 25);
    if (circularClockDeltaMinutes > allowedSkewMin) {
      flags.push('CAPTURE_CLOCK_MISMATCH');
    }
  }

  return {
    flags,
    captureTimestampMs,
    captureTimestampIso: captureTimestampMs !== null ? new Date(captureTimestampMs).toISOString() : null,
    circularClockDeltaMinutes,
  };
}

export async function analyzeProofMedia(params: {
  buffer: Buffer;
  declaredFileName?: string;
  declaredMimeType?: string;
  clientSha256?: string | null;
  declaredViewsCount: number;
  expectedWatermarkCode?: string | null;
  variantDhashHex?: string | null;
  challengeCode?: string | null;
  challengeIssuedAt?: string | null;
  clientFileLastModifiedMs?: number | null;
  clientTimezoneOffsetMinutes?: number | null;
  clientEdgeHints?: {
    sharpness?: number;
    creativeHistogramMatch?: number;
    detectedBottomCounterBand?: boolean;
    viewportAspectRatio?: number;
  } | null;
}): Promise<WorthVisionAnalysisResult> {
  const policy = getActiveWorthPolicy();
  const serverSha256 = createHash('sha256').update(params.buffer).digest('hex');
  const clientSha256Matched =
    !params.clientSha256 || params.clientSha256.trim().toLowerCase() === serverSha256.toLowerCase();

  const metrics = analyzeImageBufferZeroCost(
    params.buffer,
    policy.rules.tamperSoftwareBlacklist,
    params.declaredFileName
  );

  const wm =
    metrics.format === 'png'
      ? extractWorthWatermarkFromPng(params.buffer)
      : { detected: false, watermarkCode: null, method: null, trapIntegrityRatio: null };

  const watermarkMatchedVariant = Boolean(
    wm.detected &&
      wm.watermarkCode &&
      params.expectedWatermarkCode &&
      wm.watermarkCode.toUpperCase() === params.expectedWatermarkCode.toUpperCase()
  );

  // Similarity check: compare server dHash with variant dHash, or incorporate client edge histogram match
  const serverSim = dhashSimilarity(metrics.dhashHex, params.variantDhashHex);
  const edgeHistogramSim =
    typeof params.clientEdgeHints?.creativeHistogramMatch === 'number'
      ? Math.max(0, Math.min(1, params.clientEdgeHints.creativeHistogramMatch))
      : 0;
  const creativeSimilarityScore = Number(
    Math.max(
      serverSim,
      edgeHistogramSim > 0 ? edgeHistogramSim * 0.92 : 0,
      watermarkMatchedVariant ? 0.95 : 0
    ).toFixed(3)
  );

  const sharpnessScore =
    metrics.sharpnessScore > 0
      ? metrics.sharpnessScore
      : Number(params.clientEdgeHints?.sharpness || 45);

  // Run multi-layer local Forensics Engine (ELA, AI markers, synthetic noise, counter splice, safe-zone trap)
  const deepForensics = runDeepForensicsAnalysis({
    width: metrics.width,
    height: metrics.height,
    pixels: metrics.pixelsRgb,
    channels: metrics.channels,
    magicBytesValid: metrics.magicBytesValid,
    clientSha256Matched,
    tamperSoftwareDetected: metrics.tamperSoftwareDetected,
    aiMarkerDetected: metrics.aiMarkerDetected,
    watermarkDetected: wm.detected,
    trapIntegrityRatio: wm.trapIntegrityRatio,
  });

  // Run Zero-AI Deterministic Local OCR on the bottom view-counter ROI (never touched by watermarks)
  const ocrResult = await extractViewCountZeroAi({
    width: metrics.width,
    height: metrics.height,
    pixels: metrics.pixelsRgb,
    channels: metrics.channels,
  });

  // Optional non-penalizing Zero-AI Top-Bar Phone Clock OCR (only flags when readable AND strongly mismatched)
  const topClockResult: TopBarClockOcrResult =
    policy.rules.enableTopClockOcrCheck !== false
      ? await extractTopBarClockZeroAi({
          width: metrics.width,
          height: metrics.height,
          pixels: metrics.pixelsRgb,
          channels: metrics.channels,
        })
      : {
          clockText: null,
          clockMinutesOfDay: null,
          statusAgeLabel: null,
          statusElapsedHoursEstimate: null,
          rawText: '',
          confidence: 0,
          roiAnalyzed: false,
        };

  const temporalCheck = evaluateTemporalFreshnessAndClock({
    embeddedTimestampIso: metrics.embeddedTimestampIso,
    embeddedWallClock: metrics.embeddedWallClock,
    clientFileLastModifiedMs: params.clientFileLastModifiedMs,
    clientTimezoneOffsetMinutes: params.clientTimezoneOffsetMinutes,
    challengeIssuedAt: params.challengeIssuedAt,
    maxCaptureAgeMinutes: policy.rules.maxCaptureAgeMinutes,
    enableTopClockOcrCheck: policy.rules.enableTopClockOcrCheck !== false,
    topClock: topClockResult,
  });

  const forensicsFlags: string[] = [...deepForensics.flags, ...temporalCheck.flags];
  if (sharpnessScore < policy.rules.minSharpnessScore) forensicsFlags.push('LOW_SHARPNESS_OR_BLUR');
  if (metrics.width && metrics.height && metrics.height < metrics.width && params.declaredFileName?.toLowerCase().includes('status')) {
    forensicsFlags.push('NON_PORTRAIT_STATUS_ASPECT');
  }

  let manipulationScore = deepForensics.manipulationScore;
  let tamperVerdict: TamperVerdict = deepForensics.tamperVerdict;

  if (temporalCheck.flags.includes('CAPTURE_OLDER_THAN_CHALLENGE')) {
    manipulationScore = Math.min(100, manipulationScore + 24);
    if (tamperVerdict === 'CLEAN') tamperVerdict = 'SUSPECT_EDIT';
  }
  if (temporalCheck.flags.includes('CAPTURE_STALE_AGE_EXCEEDED')) {
    manipulationScore = Math.min(100, manipulationScore + 18);
    if (tamperVerdict === 'CLEAN') tamperVerdict = 'SUSPECT_EDIT';
  }
  if (temporalCheck.flags.includes('CAPTURE_CLOCK_MISMATCH')) {
    manipulationScore = Math.min(100, manipulationScore + 22);
    if (tamperVerdict === 'CLEAN') tamperVerdict = 'SUSPECT_EDIT';
  }

  let ocrViewsExtracted: number | null = null;
  let ocrConfidence = 0;
  let ocrMethod: WorthVisionAnalysisResult['ocrMethod'] = 'roi_unavailable';
  const ocrRawText = ocrResult.rawText;

  if (ocrResult.extractedViews !== null && ocrResult.confidence >= 0.45) {
    ocrViewsExtracted = ocrResult.extractedViews;
    ocrConfidence = ocrResult.confidence;
    ocrMethod = 'tesseract_roi_zero_ai';

    if (params.declaredViewsCount > 0) {
      const diff = Math.abs(params.declaredViewsCount - ocrResult.extractedViews);
      if (params.declaredViewsCount > ocrResult.extractedViews * 1.45 + 15 && ocrResult.confidence >= 0.55) {
        forensicsFlags.push('OCR_DECLARED_VIEWS_MISMATCH');
        manipulationScore = Math.min(100, manipulationScore + 35);
        if (params.declaredViewsCount > ocrResult.extractedViews * 2 + 25) {
          tamperVerdict = tamperVerdict === 'AI_SYNTHESIS_DETECTED' ? tamperVerdict : 'CONFIRMED_MANIPULATION';
        } else if (tamperVerdict === 'CLEAN') {
          tamperVerdict = 'SUSPECT_EDIT';
        }
      } else if (diff > 10 && ocrResult.confidence >= 0.5) {
        forensicsFlags.push('OCR_COUNT_VARIANCE');
      }
    }
  } else if (
    (deepForensics.bottomCounterBandDetected || params.clientEdgeHints?.detectedBottomCounterBand) &&
    params.declaredViewsCount > 0
  ) {
    // Structural dark view-counter band detected, but OCR could not read digits:
    // never substitute declaredViewsCount as OCR truth (routes view-billing to manual P2 review).
    ocrViewsExtracted = null;
    ocrConfidence = 0;
    ocrMethod = 'local_roi_crosscheck';
    forensicsFlags.push('OCR_DIGITS_UNREADABLE_ROI_FALLBACK');
  }

  let engineMode: 'local_zero_cost' | 'hybrid_gemini_optional' = 'local_zero_cost';
  let externalApiCostUsd = 0.0;

  // Optional Gemini tiebreaker strictly gated by Admin Policy + daily USD budget cap (0.00 default = OFF)
  const localPreliminaryHealth =
    (metrics.magicBytesValid ? 35 : 0) +
    (!metrics.tamperSoftwareDetected ? 30 : 0) +
    (sharpnessScore >= policy.rules.minSharpnessScore ? 15 : 5) +
    (creativeSimilarityScore >= policy.rules.minCreativeSimilarity ? 20 : 8);

  if (
    policy.rules.allowOptionalGeminiTiebreaker &&
    policy.rules.dailyExternalApiCapUsd > 0 &&
    process.env.GEMINI_API_KEY?.trim() &&
    localPreliminaryHealth >= 52 &&
    localPreliminaryHealth <= 74 &&
    metrics.magicBytesValid &&
    params.buffer.byteLength <= 4 * 1024 * 1024
  ) {
    const db = getDb();
    const todayStart = new Date().toISOString().slice(0, 10);
    const spentRow = db
      .prepare('SELECT COALESCE(SUM(external_api_cost_usd), 0) as total FROM worth_proof_analysis WHERE analyzed_at >= ?')
      .get(todayStart) as { total: number };
    const spentToday = Number(spentRow?.total || 0);

    if (spentToday + 0.0005 <= policy.rules.dailyExternalApiCapUsd) {
      try {
        const { GoogleGenAI } = await import('@google/genai');
        const ai = new GoogleGenAI({
          apiKey: process.env.GEMINI_API_KEY.trim(),
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build',
            },
          },
        });
        const mime =
          metrics.format === 'png'
            ? 'image/png'
            : metrics.format === 'jpeg'
            ? 'image/jpeg'
            : params.declaredMimeType || 'image/png';
        const resp = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: [
            {
              inlineData: {
                mimeType: mime,
                data: params.buffer.toString('base64'),
              },
            },
            {
              text: 'Analyze this WhatsApp Status proof capture. Reply strictly in compact JSON: {"isWhatsAppStatusUi":boolean,"observedViewCount":number|null,"signsOfDigitalEditing":boolean}. Do not extract any viewer names or phone numbers.',
            },
          ],
        });
        const text = resp.text || '';
        const match = text.match(/\{[\s\S]*\}/);
        if (match) {
          const parsed = JSON.parse(match[0]) as {
            isWhatsAppStatusUi?: boolean;
            observedViewCount?: number | null;
            signsOfDigitalEditing?: boolean;
          };
          if (typeof parsed.observedViewCount === 'number' && parsed.observedViewCount >= 0) {
            ocrViewsExtracted = Math.round(parsed.observedViewCount);
            ocrConfidence = 0.94;
            ocrMethod = 'hybrid_gemini';
          }
          if (parsed.signsOfDigitalEditing) {
            forensicsFlags.push('GEMINI_VISION_EDIT_SUSPECTED');
            manipulationScore = Math.min(100, manipulationScore + 30);
            if (tamperVerdict === 'CLEAN') tamperVerdict = 'SUSPECT_EDIT';
          }
          if (parsed.isWhatsAppStatusUi === false) {
            forensicsFlags.push('NON_WHATSAPP_STATUS_UI');
          }
          engineMode = 'hybrid_gemini_optional';
          externalApiCostUsd = 0.0004;
        }
      } catch {
        // Fallback silently to $0 local analysis if external call fails
      }
    }
  }

  return {
    engineMode,
    externalApiCostUsd,
    serverSha256,
    clientSha256Matched,
    magicBytesValid: metrics.magicBytesValid,
    format: metrics.format,
    width: metrics.width,
    height: metrics.height,
    dhashHex: metrics.dhashHex,
    osCaptureProfile: metrics.osCaptureProfile,
    tamperSoftwareDetected: metrics.tamperSoftwareDetected,
    sharpnessScore,
    creativeSimilarityScore,
    watermarkDetected: wm.detected,
    watermarkMatchedVariant,
    extractedWatermarkCode: wm.watermarkCode,
    trapIntegrityRatio: wm.trapIntegrityRatio,
    challengeDetected: Boolean(params.challengeCode),
    ocrViewsExtracted,
    ocrConfidence,
    ocrRawText,
    ocrMethod,
    manipulationScore,
    tamperVerdict,
    deepForensics: {
      ...deepForensics,
      manipulationScore,
      tamperVerdict,
      flags: Array.from(new Set(forensicsFlags)),
    },
    forensicsFlags: Array.from(new Set(forensicsFlags)),
    rawSummary: {
      clientEdgeHints: params.clientEdgeHints ?? null,
      watermarkMethod: wm.method,
      trapIntegrityRatio: wm.trapIntegrityRatio,
      ocrMethod,
      ocrRawText,
      declaredViewsCount: params.declaredViewsCount,
      ocrViewsExtracted,
      deepForensics,
      localPreliminaryHealth,
      embeddedTimestampIso: metrics.embeddedTimestampIso,
      embeddedWallClock: metrics.embeddedWallClock,
      captureTimestampIso: temporalCheck.captureTimestampIso,
      fileLastModifiedIso:
        typeof params.clientFileLastModifiedMs === 'number' && params.clientFileLastModifiedMs > 1_600_000_000_000
          ? new Date(params.clientFileLastModifiedMs).toISOString()
          : null,
      topClock: {
        clockText: topClockResult.clockText,
        statusAgeLabel: topClockResult.statusAgeLabel,
        statusElapsedHoursEstimate: topClockResult.statusElapsedHoursEstimate,
        circularClockDeltaMinutes: temporalCheck.circularClockDeltaMinutes,
        roiAnalyzed: topClockResult.roiAnalyzed,
      },
    },
  };
}
