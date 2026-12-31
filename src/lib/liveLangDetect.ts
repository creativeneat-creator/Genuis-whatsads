// Client-side wrapper re-exporting the single shared language detector so the
// composer pill and server response language ALWAYS stay 100% in sync.

import {
  detectUnifiedLanguage,
  getUnifiedLangMeta,
  isRtlLangCode,
  normalizeUnifiedLang,
  RTL_LANG_SET,
  UNIFIED_MIN_CONFIDENCE,
  type UnifiedLangDetection,
} from '../../shared/langDetect.ts';

export type LiveLangDetection = UnifiedLangDetection;
export { RTL_LANG_SET };

export function getFastLangMeta(code?: string | null) {
  return getUnifiedLangMeta(code);
}

export function normalizeClientLang(raw?: string | null): string {
  return normalizeUnifiedLang(raw);
}

export function isRtlLang(code?: string | null): boolean {
  return isRtlLangCode(code);
}

export function detectLiveLanguage(text: string): LiveLangDetection | null {
  const res = detectUnifiedLanguage(text);
  if (!res.lang || res.confidence < UNIFIED_MIN_CONFIDENCE) return null;
  return res;
}
