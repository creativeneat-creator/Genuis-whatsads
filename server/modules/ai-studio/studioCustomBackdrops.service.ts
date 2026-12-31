import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { getDb } from '../../db/client.ts';
import { schedulePostgresTablesSync, deleteRemotePostgresRow } from '../../db/sync.service.ts';
import {
  deleteFromCloudflareR2,
  fetchFromCloudflareR2,
  uploadBufferToCloudflareR2,
} from '../media/cloudflare.service.ts';
import {
  sanitizeStudioEditableLayers,
  type StudioDecomposedSceneMeta,
} from '../../../src/types/studioLayers.ts';

export type CustomBackdropCategory = 'studio' | 'mannequin' | 'catalog' | 'lifestyle';

export type CustomBackdropCatalogLayout =
  | 'grid_glass'
  | 'editorial_magazine'
  | 'luxe_showcase'
  | 'bento_modern'
  | 'service_menu'
  | 'promo_mosaic';

const VALID_CATALOG_LAYOUTS = new Set<string>([
  'grid_glass',
  'editorial_magazine',
  'luxe_showcase',
  'bento_modern',
  'service_menu',
  'promo_mosaic',
]);

export interface CustomBackdropRecord {
  id: string;
  label: string;
  category: CustomBackdropCategory;
  catalogLayout: CustomBackdropCatalogLayout | null;
  primaryColor: string;
  secondaryColor: string;
  cardColor: string;
  accentColor: string;
  textColor: string;
  ctaBgColor: string;
  ctaTextColor: string;
  isLight: boolean;
  anchorX: number;
  anchorY: number;
  defaultScale: number;
  sourceEngine: string;
  promptUsed: string | null;
  sceneMeta: StudioDecomposedSceneMeta | null;
  r2Key: string | null;
  mimeType: string;
  active: boolean;
  previewUrl: string;
  createdAt: string;
}

interface CustomBackdropRow {
  id: string;
  label: string;
  category: string;
  catalog_layout?: string | null;
  primary_color: string;
  secondary_color: string;
  card_color: string;
  accent_color: string;
  text_color: string;
  cta_bg_color: string;
  cta_text_color: string;
  is_light: number;
  anchor_x_pct: number;
  anchor_y_pct: number;
  default_scale: number;
  source_engine: string;
  prompt_used: string | null;
  scene_meta_json?: string | null;
  r2_key: string | null;
  data_base64: string | null;
  mime_type: string;
  active: number;
  created_by: string | null;
  created_at: string;
}

const BACKDROP_LOCAL_CACHE_DIR = path.join(os.tmpdir(), 'whatsads-custom-backdrops');
const BACKDROP_CACHE_MAX_FILES = 60;
const BACKDROP_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function ensureCacheDir(): void {
  if (!fs.existsSync(BACKDROP_LOCAL_CACHE_DIR)) {
    fs.mkdirSync(BACKDROP_LOCAL_CACHE_DIR, { recursive: true });
  }
}

export function cleanupBackdropLocalCache(
  maxFiles = BACKDROP_CACHE_MAX_FILES,
  maxAgeMs = BACKDROP_CACHE_TTL_MS
): number {
  let removed = 0;
  try {
    if (!fs.existsSync(BACKDROP_LOCAL_CACHE_DIR)) return 0;
    const now = Date.now();
    const cutoff = now - maxAgeMs;
    const entries: Array<{ fullPath: string; mtimeMs: number }> = [];
    for (const name of fs.readdirSync(BACKDROP_LOCAL_CACHE_DIR)) {
      const fullPath = path.join(BACKDROP_LOCAL_CACHE_DIR, name);
      try {
        const st = fs.statSync(fullPath);
        if (!st.isFile()) continue;
        if (st.mtimeMs < cutoff) {
          fs.rmSync(fullPath, { force: true });
          removed += 1;
        } else {
          entries.push({ fullPath, mtimeMs: st.mtimeMs });
        }
      } catch {}
    }
    if (entries.length > maxFiles) {
      entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
      const excess = entries.length - maxFiles;
      for (let i = 0; i < excess; i += 1) {
        try {
          fs.rmSync(entries[i].fullPath, { force: true });
          removed += 1;
        } catch {}
      }
    }
  } catch {}
  return removed;
}

function sanitizeHex(raw: string | undefined, fallback: string): string {
  const clean = String(raw || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(clean) ? clean : fallback;
}

function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 >= 0.58;
}

function parseSceneMetaJson(raw: string | null | undefined): StudioDecomposedSceneMeta | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StudioDecomposedSceneMeta>;
    if (!parsed || typeof parsed !== 'object') return null;
    const layers = sanitizeStudioEditableLayers(parsed.layers);
    return {
      sourceFormat: (parsed.sourceFormat || 'jpg') as StudioDecomposedSceneMeta['sourceFormat'],
      decompositionMethod: (parsed.decompositionMethod || 'manual') as StudioDecomposedSceneMeta['decompositionMethod'],
      canvasWidth: Math.max(100, Number(parsed.canvasWidth || 1080) || 1080),
      canvasHeight: Math.max(100, Number(parsed.canvasHeight || 1080) || 1080),
      aspectRatio: parsed.aspectRatio === '9:16' || parsed.aspectRatio === '16:9' ? parsed.aspectRatio : '1:1',
      originalBytes: typeof parsed.originalBytes === 'number' ? parsed.originalBytes : undefined,
      optimizedBytes: typeof parsed.optimizedBytes === 'number' ? parsed.optimizedBytes : undefined,
      cleanPlateGenerated: Boolean(parsed.cleanPlateGenerated),
      ...(parsed.hasAlphaBackdrop ? { hasAlphaBackdrop: true } : {}),
      ...(typeof parsed.shadowLayerDataUrl === 'string' &&
      parsed.shadowLayerDataUrl.startsWith('data:image/') &&
      parsed.shadowLayerDataUrl.length <= 160_000
        ? { shadowLayerDataUrl: parsed.shadowLayerDataUrl }
        : {}),
      ...(Array.isArray(parsed.extractedBgColors)
        ? {
            extractedBgColors: parsed.extractedBgColors
              .filter((c): c is string => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c))
              .slice(0, 4),
          }
        : {}),
      layers,
    };
  } catch {
    return null;
  }
}

export function sanitizeSceneMetaInput(
  raw: unknown,
  optimizedBytes?: number
): StudioDecomposedSceneMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const layers = sanitizeStudioEditableLayers(obj.layers);
  return {
    sourceFormat: (typeof obj.sourceFormat === 'string' ? obj.sourceFormat : 'jpg') as StudioDecomposedSceneMeta['sourceFormat'],
    decompositionMethod: (typeof obj.decompositionMethod === 'string'
      ? obj.decompositionMethod
      : 'manual') as StudioDecomposedSceneMeta['decompositionMethod'],
    canvasWidth: Math.max(100, Math.min(2400, Number(obj.canvasWidth || 1080) || 1080)),
    canvasHeight: Math.max(100, Math.min(2400, Number(obj.canvasHeight || 1080) || 1080)),
    aspectRatio: obj.aspectRatio === '9:16' || obj.aspectRatio === '16:9' ? obj.aspectRatio : '1:1',
    originalBytes: typeof obj.originalBytes === 'number' && Number.isFinite(obj.originalBytes) ? obj.originalBytes : undefined,
    optimizedBytes: optimizedBytes ?? (typeof obj.optimizedBytes === 'number' ? obj.optimizedBytes : undefined),
    cleanPlateGenerated: Boolean(obj.cleanPlateGenerated),
    ...(obj.hasAlphaBackdrop === true ? { hasAlphaBackdrop: true } : {}),
    ...(typeof obj.shadowLayerDataUrl === 'string' &&
    obj.shadowLayerDataUrl.startsWith('data:image/') &&
    obj.shadowLayerDataUrl.length <= 160_000
      ? { shadowLayerDataUrl: obj.shadowLayerDataUrl }
      : {}),
    ...(Array.isArray(obj.extractedBgColors)
      ? {
          extractedBgColors: obj.extractedBgColors
            .filter((c): c is string => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c))
            .slice(0, 4),
        }
      : {}),
    layers,
  };
}

function mapRowToRecord(row: CustomBackdropRow): CustomBackdropRecord {
  const rawLayout = String(row.catalog_layout || '').trim();
  const catalogLayout = VALID_CATALOG_LAYOUTS.has(rawLayout)
    ? (rawLayout as CustomBackdropCatalogLayout)
    : null;
  return {
    id: row.id,
    label: row.label,
    category: (['studio', 'mannequin', 'catalog', 'lifestyle'].includes(row.category)
      ? row.category
      : 'studio') as CustomBackdropCategory,
    catalogLayout,
    primaryColor: row.primary_color,
    secondaryColor: row.secondary_color,
    cardColor: row.card_color,
    accentColor: row.accent_color,
    textColor: row.text_color,
    ctaBgColor: row.cta_bg_color,
    ctaTextColor: row.cta_text_color,
    isLight: Boolean(row.is_light),
    anchorX: Math.max(-45, Math.min(45, Number(row.anchor_x_pct || 0))),
    anchorY: Math.max(-45, Math.min(45, Number(row.anchor_y_pct || 0))),
    defaultScale: Math.max(0.4, Math.min(2.0, Number(row.default_scale || 1))),
    sourceEngine: row.source_engine || 'admin_upload',
    promptUsed: row.prompt_used || null,
    sceneMeta: parseSceneMetaJson(row.scene_meta_json),
    r2Key: row.r2_key || null,
    mimeType: row.mime_type || 'image/jpeg',
    active: Boolean(row.active),
    previewUrl: `/api/v1/ai-studio/backdrops/${encodeURIComponent(row.id)}/image`,
    createdAt: row.created_at,
  };
}

export function getCustomBackdropRowSync(id: string): CustomBackdropRow | null {
  try {
    const db = getDb();
    const row = db
      .prepare('SELECT * FROM ai_studio_custom_backdrops WHERE id = ? LIMIT 1')
      .get(id) as CustomBackdropRow | undefined;
    return row || null;
  } catch {
    return null;
  }
}

export function listCustomBackdrops(options?: { includeInactive?: boolean }): CustomBackdropRecord[] {
  try {
    const db = getDb();
    const rows = (
      options?.includeInactive
        ? db.prepare('SELECT * FROM ai_studio_custom_backdrops ORDER BY created_at DESC LIMIT 120').all()
        : db.prepare('SELECT * FROM ai_studio_custom_backdrops WHERE active = 1 ORDER BY created_at DESC LIMIT 120').all()
    ) as unknown as CustomBackdropRow[];
    return rows.map(mapRowToRecord);
  } catch {
    return [];
  }
}

export async function resolveCustomBackdropBuffer(
  id: string
): Promise<{ buffer: Buffer; mimeType: string; shadowLayerDataUrl?: string | null } | null> {
  const row = getCustomBackdropRowSync(id);
  if (!row) return null;

  const sceneMeta = parseSceneMetaJson(row.scene_meta_json);
  const shadowLayerDataUrl = sceneMeta?.shadowLayerDataUrl || null;

  ensureCacheDir();
  const safeSlug = id.replace(/[^a-zA-Z0-9_-]/g, '_');
  const ext = row.mime_type === 'image/png' ? 'png' : 'jpg';
  const cachedPath = path.join(BACKDROP_LOCAL_CACHE_DIR, `${safeSlug}.${ext}`);
  if (fs.existsSync(cachedPath)) {
    try {
      const buf = fs.readFileSync(cachedPath);
      if (buf.byteLength > 0) {
        return { buffer: buf, mimeType: row.mime_type || 'image/jpeg', shadowLayerDataUrl };
      }
    } catch {}
  }

  let buf: Buffer | null = null;
  if (row.r2_key) {
    const remote = await fetchFromCloudflareR2(row.r2_key).catch(() => null);
    if (remote?.buffer && remote.buffer.byteLength > 0) {
      buf = remote.buffer;
    }
  }
  if (!buf && row.data_base64) {
    try {
      const decoded = Buffer.from(row.data_base64, 'base64');
      if (decoded.byteLength > 0) buf = decoded;
    } catch {}
  }

  if (!buf) return null;
  try {
    fs.writeFileSync(cachedPath, buf);
    cleanupBackdropLocalCache();
  } catch {}
  return { buffer: buf, mimeType: row.mime_type || 'image/jpeg', shadowLayerDataUrl };
}

async function detectBufferHasMeaningfulAlpha(rawImageBuffer: Buffer): Promise<boolean> {
  try {
    const meta = await sharp(rawImageBuffer).metadata();
    if (!meta.hasAlpha) return false;
    const { data } = await sharp(rawImageBuffer)
      .resize(160, 160, { fit: 'inside', withoutEnlargement: true })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    let transparent = 0;
    const total = Math.max(1, Math.floor(data.length / 4));
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 245) transparent++;
    }
    return transparent / total >= 0.004;
  } catch {
    return false;
  }
}

export async function prepareCustomBackdropPreview(
  rawImageBuffer: Buffer,
  paletteOverrides?: {
    primaryColor?: string;
    secondaryColor?: string;
    cardColor?: string;
    accentColor?: string;
    textColor?: string;
    ctaBgColor?: string;
    ctaTextColor?: string;
    extractedBgColors?: string[];
  }
): Promise<{
  optimizedBuffer: Buffer;
  mimeType: 'image/png' | 'image/jpeg';
  hasAlpha: boolean;
  dataUrl: string;
  palette: {
    primaryColor: string;
    secondaryColor: string;
    cardColor: string;
    accentColor: string;
    textColor: string;
    ctaBgColor: string;
    ctaTextColor: string;
    isLight: boolean;
  };
}> {
  const hasAlpha = await detectBufferHasMeaningfulAlpha(rawImageBuffer);
  const resizedPipe = sharp(rawImageBuffer)
    .rotate()
    .resize(1400, 1400, { fit: 'inside', withoutEnlargement: true });

  const optimizedBuffer = hasAlpha
    ? await resizedPipe.png({ compressionLevel: 8 }).toBuffer()
    : await resizedPipe.jpeg({ quality: 88, mozjpeg: true }).toBuffer();
  const mimeType: 'image/png' | 'image/jpeg' = hasAlpha ? 'image/png' : 'image/jpeg';

  let avgHex = '#1e293b';
  if (hasAlpha) {
    try {
      const { data } = await sharp(optimizedBuffer)
        .resize(160, 160, { fit: 'inside', withoutEnlargement: true })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      let sr = 0,
        sg = 0,
        sb = 0,
        cnt = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] >= 40) {
          sr += data[i];
          sg += data[i + 1];
          sb += data[i + 2];
          cnt++;
        }
      }
      if (cnt > 0) {
        avgHex = `#${[sr / cnt, sg / cnt, sb / cnt]
          .map((n) => Math.max(8, Math.min(248, Math.round(n))).toString(16).padStart(2, '0'))
          .join('')}`;
      } else {
        avgHex = '#f8fafc';
      }
    } catch {
      avgHex = '#f8fafc';
    }
  } else {
    const stats = await sharp(optimizedBuffer).removeAlpha().stats().catch(() => null);
    const avgR = stats?.channels?.[0]?.mean ?? 18;
    const avgG = stats?.channels?.[1]?.mean ?? 24;
    const avgB = stats?.channels?.[2]?.mean ?? 38;
    avgHex = `#${[avgR, avgG, avgB]
      .map((n) => Math.max(8, Math.min(248, Math.round(n))).toString(16).padStart(2, '0'))
      .join('')}`;
  }

  const extractedPrimary = paletteOverrides?.extractedBgColors?.[0];
  const extractedSecondary = paletteOverrides?.extractedBgColors?.[1];
  const primaryColor = sanitizeHex(paletteOverrides?.primaryColor || extractedPrimary, avgHex);
  const isLight = isLightHex(primaryColor);
  const secondaryColor = sanitizeHex(
    paletteOverrides?.secondaryColor || extractedSecondary,
    extractedPrimary ? primaryColor : isLight ? '#d6d3d1' : '#090d16'
  );
  const cardColor = sanitizeHex(paletteOverrides?.cardColor, isLight ? '#ffffff' : '#141a26');
  const accentColor = sanitizeHex(paletteOverrides?.accentColor, '#10b981');
  const textColor = sanitizeHex(paletteOverrides?.textColor, isLight ? '#0f172a' : '#f8fafc');
  const ctaBgColor = sanitizeHex(paletteOverrides?.ctaBgColor, accentColor);
  const ctaTextColor = sanitizeHex(paletteOverrides?.ctaTextColor, isLightHex(ctaBgColor) ? '#0f172a' : '#ffffff');

  return {
    optimizedBuffer,
    mimeType,
    hasAlpha,
    dataUrl: `data:${mimeType};base64,${optimizedBuffer.toString('base64')}`,
    palette: {
      primaryColor,
      secondaryColor,
      cardColor,
      accentColor,
      textColor,
      ctaBgColor,
      ctaTextColor,
      isLight,
    },
  };
}

export async function saveCustomBackdropAsset(params: {
  id: string;
  label: string;
  category?: CustomBackdropCategory;
  catalogLayout?: string | null;
  rawImageBuffer: Buffer;
  primaryColor?: string;
  secondaryColor?: string;
  cardColor?: string;
  accentColor?: string;
  textColor?: string;
  ctaBgColor?: string;
  ctaTextColor?: string;
  anchorX?: number;
  anchorY?: number;
  defaultScale?: number;
  sourceEngine: 'admin_upload' | 'flux_ai';
  promptUsed?: string | null;
  sceneMeta?: StudioDecomposedSceneMeta | null;
  createdBy: string;
}): Promise<{ record: CustomBackdropRecord; storedInR2: boolean }> {
  const prepared = await prepareCustomBackdropPreview(params.rawImageBuffer, {
    primaryColor: params.primaryColor,
    secondaryColor: params.secondaryColor,
    cardColor: params.cardColor,
    accentColor: params.accentColor,
    textColor: params.textColor,
    ctaBgColor: params.ctaBgColor,
    ctaTextColor: params.ctaTextColor,
    extractedBgColors: params.sceneMeta?.extractedBgColors,
  });
  const optimizedBuf = prepared.optimizedBuffer;
  const mimeType = prepared.mimeType;
  const fileExt = mimeType === 'image/png' ? 'png' : 'jpg';
  const {
    primaryColor,
    isLight,
    secondaryColor,
    cardColor,
    accentColor,
    textColor,
    ctaBgColor,
    ctaTextColor,
  } = prepared.palette;

  const r2Key = `whatsads/studio-backdrops/${params.id}.${fileExt}`;
  const r2 = await uploadBufferToCloudflareR2({
    key: r2Key,
    buffer: optimizedBuf,
    contentType: mimeType,
  }).catch(() => ({ uploaded: false, key: r2Key, publicUrl: null }));

  const now = new Date().toISOString();
  const cleanLabel = String(params.label || 'Décor Studio Personnalisé').trim().slice(0, 64);
  const category: CustomBackdropCategory =
    params.category && ['studio', 'mannequin', 'catalog', 'lifestyle'].includes(params.category)
      ? params.category
      : 'studio';
  const rawLayout = String(params.catalogLayout || '').trim();
  const catalogLayout = VALID_CATALOG_LAYOUTS.has(rawLayout) ? rawLayout : null;
  const anchorX = Math.max(-45, Math.min(45, Math.round(Number(params.anchorX ?? 0) || 0)));
  const anchorY = Math.max(-45, Math.min(45, Math.round(Number(params.anchorY ?? 0) || 0)));
  const defaultScale = Math.max(0.4, Math.min(2.0, Math.round((Number(params.defaultScale ?? 1) || 1) * 100) / 100));
  const rawSceneMeta = params.sceneMeta
    ? {
        ...params.sceneMeta,
        ...(prepared.hasAlpha ? { hasAlphaBackdrop: true } : {}),
      }
    : null;
  const sanitizedSceneMeta = rawSceneMeta ? sanitizeSceneMetaInput(rawSceneMeta, optimizedBuf.byteLength) : null;
  const sceneMetaJson = sanitizedSceneMeta ? JSON.stringify(sanitizedSceneMeta) : null;

  const db = getDb();
  db.prepare(`
    INSERT INTO ai_studio_custom_backdrops (
      id, label, category, catalog_layout, primary_color, secondary_color, card_color, accent_color,
      text_color, cta_bg_color, cta_text_color, is_light, anchor_x_pct, anchor_y_pct,
      default_scale, source_engine, prompt_used, scene_meta_json, r2_key, data_base64, mime_type,
      active, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `).run(
    params.id,
    cleanLabel,
    category,
    catalogLayout,
    primaryColor,
    secondaryColor,
    cardColor,
    accentColor,
    textColor,
    ctaBgColor,
    ctaTextColor,
    isLight ? 1 : 0,
    anchorX,
    anchorY,
    defaultScale,
    params.sourceEngine,
    params.promptUsed ? String(params.promptUsed).slice(0, 400) : null,
    sceneMetaJson,
    r2Key,
    null,
    mimeType,
    params.createdBy,
    now
  );

  try {
    ensureCacheDir();
    const safeSlug = params.id.replace(/[^a-zA-Z0-9_-]/g, '_');
    fs.writeFileSync(path.join(BACKDROP_LOCAL_CACHE_DIR, `${safeSlug}.${fileExt}`), optimizedBuf);
  } catch {}

  schedulePostgresTablesSync(['ai_studio_custom_backdrops'], 250);
  const saved = getCustomBackdropRowSync(params.id)!;
  return { record: mapRowToRecord(saved), storedInR2: r2.uploaded };
}

export async function deleteCustomBackdropAsset(id: string): Promise<boolean> {
  const row = getCustomBackdropRowSync(id);
  if (!row) return false;
  if (row.r2_key) {
    await deleteFromCloudflareR2(row.r2_key).catch(() => {});
  }
  try {
    const safeSlug = id.replace(/[^a-zA-Z0-9_-]/g, '_');
    for (const ext of ['jpg', 'png']) {
      const cachedPath = path.join(BACKDROP_LOCAL_CACHE_DIR, `${safeSlug}.${ext}`);
      if (fs.existsSync(cachedPath)) fs.unlinkSync(cachedPath);
    }
  } catch {}
  const db = getDb();
  db.prepare('DELETE FROM ai_studio_custom_backdrops WHERE id = ?').run(id);
  void deleteRemotePostgresRow('ai_studio_custom_backdrops', id).catch(() => {});
  schedulePostgresTablesSync(['ai_studio_custom_backdrops'], 250);
  return true;
}
