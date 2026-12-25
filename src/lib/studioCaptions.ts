export type StudioCaptionStyle = 'karaoke_bold' | 'clean_pill' | 'editorial_serif' | 'minimal';
export type StudioCaptionPosition = 'bottom_safe' | 'center' | 'top_safe';

export interface StudioCaptionCue {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
}

const VALID_STYLES = new Set<string>(['karaoke_bold', 'clean_pill', 'editorial_serif', 'minimal']);
const VALID_POSITIONS = new Set<string>(['bottom_safe', 'center', 'top_safe']);

export function normalizeCaptionStyle(raw: unknown): StudioCaptionStyle {
  return VALID_STYLES.has(String(raw)) ? (String(raw) as StudioCaptionStyle) : 'karaoke_bold';
}

export function normalizeCaptionPosition(raw: unknown): StudioCaptionPosition {
  return VALID_POSITIONS.has(String(raw)) ? (String(raw) as StudioCaptionPosition) : 'bottom_safe';
}

function cleanCaptionLine(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90);
}

/**
 * Splits a product script or offer copy into balanced, readable caption cues spanning [0, totalDurationSec].
 */
export function buildAutoCaptionsFromScript(params: {
  scriptText?: string;
  badgeText?: string;
  headline?: string;
  subtitle?: string;
  priceTag?: string;
  ctaLabel?: string;
  totalDurationSec: number;
}): StudioCaptionCue[] {
  const totalDur = Math.max(2, Math.min(90, Number(params.totalDurationSec || 12)));
  const rawScript = String(params.scriptText || '').trim();

  let lines: string[] = [];
  if (rawScript) {
    lines = rawScript
      .split(/[\n.!?;]+/)
      .map((l) => cleanCaptionLine(l))
      .filter((l) => l.length >= 2)
      .slice(0, 12);
  }

  if (lines.length === 0) {
    const candidates = [
      cleanCaptionLine(params.badgeText),
      cleanCaptionLine(params.headline),
      cleanCaptionLine(params.subtitle),
      params.priceTag ? cleanCaptionLine(`Seulement ${params.priceTag}`) : '',
      cleanCaptionLine(params.ctaLabel),
    ].filter((c) => c.length >= 2);
    lines = candidates.length > 0 ? candidates : ['Découvrez notre offre du jour'];
  }

  const slot = totalDur / lines.length;
  return lines.map((text, idx) => {
    const startSec = Number((idx * slot).toFixed(2));
    const endSec = Number(Math.min(totalDur, (idx + 1) * slot - (idx < lines.length - 1 ? 0.05 : 0)).toFixed(2));
    return {
      id: `cue_${idx + 1}`,
      startSec,
      endSec: Math.max(startSec + 0.4, endSec),
      text,
    };
  });
}

/**
 * Strictly validates and clamps caption cues inside [0, maxDurationSec] with safe text lengths.
 */
export function sanitizeCaptionCues(raw: unknown, maxDurationSec: number): StudioCaptionCue[] {
  if (!Array.isArray(raw)) return [];
  const capDur = Math.max(1, Math.min(90, Number(maxDurationSec || 15)));
  const out: StudioCaptionCue[] = [];
  let cursor = 0;

  for (let i = 0; i < Math.min(24, raw.length); i++) {
    const item = raw[i] as Record<string, unknown> | null;
    if (!item || typeof item !== 'object') continue;
    const text = cleanCaptionLine(item.text);
    if (!text) continue;
    const rawStart = Number(item.startSec);
    const rawEnd = Number(item.endSec);
    let startSec = Number.isFinite(rawStart) ? rawStart : cursor;
    let endSec = Number.isFinite(rawEnd) ? rawEnd : startSec + 2.2;
    startSec = Math.max(0, Math.min(capDur - 0.3, startSec));
    if (startSec < cursor) startSec = cursor;
    if (startSec >= capDur - 0.25) break;
    endSec = Math.max(startSec + 0.35, Math.min(capDur, endSec));
    cursor = Number(endSec.toFixed(2));
    out.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 32) : `cue_${i + 1}`,
      startSec: Number(startSec.toFixed(2)),
      endSec: Number(endSec.toFixed(2)),
      text,
    });
  }
  return out;
}

/**
 * Splits a caption cue into word-highlight slices for true karaoke progression.
 * Caps slices to 4 per cue to keep FFmpeg overlay graphs fast and lightweight.
 */
export function splitCueIntoKaraokeSlices(cue: StudioCaptionCue): Array<{
  startSec: number;
  endSec: number;
  words: string[];
  activeWordStart: number;
  activeWordEnd: number;
}> {
  const words = cue.text.split(/\s+/).filter(Boolean);
  if (words.length <= 1) {
    return [{ startSec: cue.startSec, endSec: cue.endSec, words, activeWordStart: 0, activeWordEnd: Math.max(0, words.length - 1) }];
  }
  const dur = Math.max(0.4, cue.endSec - cue.startSec);
  const maxSlices = Math.min(4, words.length);
  const slices = [];
  for (let s = 0; s < maxSlices; s++) {
    const startIdx = Math.floor((s * words.length) / maxSlices);
    const endIdx = Math.max(startIdx, Math.floor(((s + 1) * words.length) / maxSlices) - 1);
    const sliceStart = Number((cue.startSec + (s * dur) / maxSlices).toFixed(2));
    const sliceEnd = Number((cue.startSec + ((s + 1) * dur) / maxSlices).toFixed(2));
    slices.push({
      startSec: sliceStart,
      endSec: Math.max(sliceStart + 0.15, sliceEnd),
      words,
      activeWordStart: startIdx,
      activeWordEnd: endIdx,
    });
  }
  return slices;
}
