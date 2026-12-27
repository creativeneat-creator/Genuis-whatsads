import { compressImageBlobForStaging, uploadMediaFile } from './mediaUpload.ts';

export interface VaultMediaRecord {
  id: string;
  fileName: string;
  mimeType: string;
  resourceType: 'image' | 'video' | 'audio';
  blob: Blob;
  sizeBytes: number;
  width?: number;
  height?: number;
  durationSec?: number;
  hasAudio?: boolean;
  thumbnailDataUrl?: string;
  sha256Hex: string;
  createdAt: number;
}

export interface StagedMediaResult {
  id: string;
  vaultUrl: string;
  fileName: string;
  resourceType: 'image' | 'video' | 'audio';
  mimeType: string;
  sizeBytes: number;
  originalBytes: number;
  width?: number;
  height?: number;
  durationSec?: number;
  hasAudio?: boolean;
  thumbnailDataUrl?: string;
  sha256Hex: string;
  compressed: boolean;
  savedPercent: number;
}

const DB_NAME = 'whatsads_draft_media_vault_v1';
const DB_VERSION = 1;
const STORE_NAME = 'media';
const VAULT_PREFIX = 'vault://';
const VAULT_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;

// In-memory fallback map when IndexedDB is restricted (e.g. private mode)
const memoryFallbackVault = new Map<string, VaultMediaRecord>();

export function isVaultUrl(url?: string | null): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed.startsWith(VAULT_PREFIX)) return false;
  const id = trimmed.slice(VAULT_PREFIX.length);
  return VAULT_ID_RE.test(id);
}

export function extractVaultId(url?: string | null): string | null {
  if (!isVaultUrl(url)) return null;
  return String(url).trim().slice(VAULT_PREFIX.length);
}

function generateVaultId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {}
  return `vm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function openVaultDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function putVaultRecord(record: VaultMediaRecord): Promise<void> {
  memoryFallbackVault.set(record.id, record);
  const db = await openVaultDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      try {
        db.close();
      } catch {}
      resolve();
    }
  });
}

export async function getVaultMediaRecord(id: string): Promise<VaultMediaRecord | null> {
  const cleanId = String(id || '').trim();
  if (!VAULT_ID_RE.test(cleanId)) return null;

  const mem = memoryFallbackVault.get(cleanId);
  if (mem) return mem;

  const db = await openVaultDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(cleanId);
      req.onsuccess = () => {
        const rec = (req.result as VaultMediaRecord | undefined) || null;
        if (rec) memoryFallbackVault.set(cleanId, rec);
        db.close();
        resolve(rec);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      try {
        db.close();
      } catch {}
      resolve(null);
    }
  });
}

export async function deleteVaultMedia(id: string): Promise<void> {
  const cleanId = String(id || '').trim();
  if (!VAULT_ID_RE.test(cleanId)) return;
  memoryFallbackVault.delete(cleanId);
  const db = await openVaultDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(cleanId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      try {
        db.close();
      } catch {}
      resolve();
    }
  });
}

export async function pruneExpiredVaultMedia(maxAgeDays = 14): Promise<void> {
  const cutoff = Date.now() - Math.max(1, maxAgeDays) * 24 * 60 * 60 * 1000;
  for (const [k, v] of memoryFallbackVault.entries()) {
    if (v.createdAt < cutoff) memoryFallbackVault.delete(k);
  }
  const db = await openVaultDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          const val = cursor.value as VaultMediaRecord;
          if (!val || typeof val.createdAt !== 'number' || val.createdAt < cutoff) {
            cursor.delete();
          }
          cursor.continue();
        }
      };
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      try {
        db.close();
      } catch {}
      resolve();
    }
  });
}

async function computeSha256Hex(blob: Blob): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const buf = await blob.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {}
  return `sz_${blob.size}_${Date.now().toString(36)}`;
}

function inferResourceType(file: File): 'image' | 'video' | 'audio' {
  const mime = (file.type || '').toLowerCase();
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (['mp4', 'webm', 'mov', 'm4v', 'avi'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac'].includes(ext)) return 'audio';
  return 'image';
}

async function extractImageMetaAndPoster(blob: Blob): Promise<{
  width?: number;
  height?: number;
  thumbnailDataUrl?: string;
}> {
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((resolve) => {
      const img = new Image();
      const timer = window.setTimeout(() => resolve({}), 4000);
      img.onload = () => {
        window.clearTimeout(timer);
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        let thumb: string | undefined;
        try {
          const maxEdge = 360;
          const scale = w > maxEdge || h > maxEdge ? Math.min(maxEdge / w, maxEdge / h) : 1;
          const cw = Math.max(1, Math.round(w * scale));
          const ch = Math.max(1, Math.round(h * scale));
          const canvas = document.createElement('canvas');
          canvas.width = cw;
          canvas.height = ch;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, cw, ch);
            ctx.drawImage(img, 0, 0, cw, ch);
            thumb = canvas.toDataURL('image/jpeg', 0.72);
          }
        } catch {}
        resolve({ width: w, height: h, thumbnailDataUrl: thumb });
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        resolve({});
      };
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function extractVideoMetaAndPoster(blob: Blob): Promise<{
  width?: number;
  height?: number;
  durationSec?: number;
  hasAudio?: boolean;
  thumbnailDataUrl?: string;
}> {
  const url = URL.createObjectURL(blob);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';

  try {
    return await new Promise((resolve) => {
      let settled = false;
      const done = (res: {
        width?: number;
        height?: number;
        durationSec?: number;
        hasAudio?: boolean;
        thumbnailDataUrl?: string;
      }) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        try {
          video.pause();
          video.removeAttribute('src');
          video.load();
        } catch {}
        resolve(res);
      };

      const timer = window.setTimeout(() => {
        done({
          width: video.videoWidth || undefined,
          height: video.videoHeight || undefined,
          durationSec:
            Number.isFinite(video.duration) && video.duration > 0
              ? Math.round(video.duration * 100) / 100
              : undefined,
          hasAudio: true,
        });
      }, 6500);

      video.onerror = () => done({});
      video.onloadedmetadata = () => {
        const w = video.videoWidth || undefined;
        const h = video.videoHeight || undefined;
        const dur =
          Number.isFinite(video.duration) && video.duration > 0
            ? Math.round(video.duration * 100) / 100
            : undefined;
        const targetSeek = dur && dur > 0.6 ? Math.min(1.0, dur * 0.25) : 0.05;
        try {
          video.currentTime = targetSeek;
        } catch {
          done({ width: w, height: h, durationSec: dur, hasAudio: true });
        }
      };

      video.onseeked = () => {
        const w = video.videoWidth || 720;
        const h = video.videoHeight || 1280;
        const dur =
          Number.isFinite(video.duration) && video.duration > 0
            ? Math.round(video.duration * 100) / 100
            : undefined;
        const vAny = video as unknown as {
          mozHasAudio?: boolean;
          webkitAudioDecodedByteCount?: number;
          audioTracks?: { length: number };
        };
        const hasAudio =
          typeof vAny.mozHasAudio === 'boolean'
            ? vAny.mozHasAudio
            : vAny.audioTracks
            ? vAny.audioTracks.length > 0
            : true;

        let thumb: string | undefined;
        try {
          const maxEdge = 420;
          const scale = w > maxEdge || h > maxEdge ? Math.min(maxEdge / w, maxEdge / h) : 1;
          const cw = Math.max(2, Math.round(w * scale));
          const ch = Math.max(2, Math.round(h * scale));
          const canvas = document.createElement('canvas');
          canvas.width = cw;
          canvas.height = ch;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, cw, ch);
            thumb = canvas.toDataURL('image/jpeg', 0.72);
          }
        } catch {}
        done({ width: w, height: h, durationSec: dur, hasAudio, thumbnailDataUrl: thumb });
      };

      video.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function extractAudioDuration(blob: Blob): Promise<number | undefined> {
  const url = URL.createObjectURL(blob);
  const audio = document.createElement('audio');
  audio.preload = 'metadata';
  try {
    return await new Promise((resolve) => {
      const timer = window.setTimeout(() => resolve(undefined), 3500);
      audio.onloadedmetadata = () => {
        window.clearTimeout(timer);
        const dur =
          Number.isFinite(audio.duration) && audio.duration > 0
            ? Math.round(audio.duration * 100) / 100
            : undefined;
        resolve(dur);
      };
      audio.onerror = () => {
        window.clearTimeout(timer);
        resolve(undefined);
      };
      audio.src = url;
    });
  } finally {
    try {
      audio.removeAttribute('src');
      audio.load();
    } catch {}
    URL.revokeObjectURL(url);
  }
}

/**
 * Stages a user-selected image, video, or audio file purely inside the browser's IndexedDB vault
 * (0 bytes uploaded to the server or Cloudflare R2) while extracting metadata and a tiny JPEG poster frame.
 */
export async function stageMediaInLocalVault(
  file: File,
  options?: { maxVideoBytes?: number; maxOtherBytes?: number }
): Promise<StagedMediaResult> {
  const resourceType = inferResourceType(file);
  const maxVideoBytes = options?.maxVideoBytes ?? 90 * 1024 * 1024;
  const maxOtherBytes = options?.maxOtherBytes ?? 50 * 1024 * 1024;
  const limitBytes = resourceType === 'video' ? maxVideoBytes : maxOtherBytes;

  if (file.size > limitBytes) {
    const limitMb = Math.round(limitBytes / (1024 * 1024));
    throw new Error(`Le fichier dépasse la limite maximale autorisée de ${limitMb} Mo.`);
  }

  let storedBlob: Blob = file;
  let storedMime = file.type || (resourceType === 'video' ? 'video/mp4' : resourceType === 'audio' ? 'audio/mpeg' : 'image/jpeg');
  let clientCompressed = false;

  if (resourceType === 'image') {
    const optimized = await compressImageBlobForStaging(file);
    storedBlob = optimized.blob;
    storedMime = optimized.mimeType;
    clientCompressed = optimized.compressed;
  }

  let width: number | undefined;
  let height: number | undefined;
  let durationSec: number | undefined;
  let hasAudio: boolean | undefined;
  let thumbnailDataUrl: string | undefined;

  if (resourceType === 'image') {
    const meta = await extractImageMetaAndPoster(storedBlob);
    width = meta.width;
    height = meta.height;
    thumbnailDataUrl = meta.thumbnailDataUrl;
  } else if (resourceType === 'video') {
    const meta = await extractVideoMetaAndPoster(storedBlob);
    width = meta.width;
    height = meta.height;
    durationSec = meta.durationSec;
    hasAudio = meta.hasAudio;
    thumbnailDataUrl = meta.thumbnailDataUrl;
  } else {
    durationSec = await extractAudioDuration(storedBlob);
  }

  const sha256Hex = await computeSha256Hex(storedBlob);
  const id = generateVaultId();

  const record: VaultMediaRecord = {
    id,
    fileName: file.name,
    mimeType: storedMime,
    resourceType,
    blob: storedBlob,
    sizeBytes: storedBlob.size,
    width,
    height,
    durationSec,
    hasAudio,
    thumbnailDataUrl,
    sha256Hex,
    createdAt: Date.now(),
  };

  await putVaultRecord(record);
  void pruneExpiredVaultMedia(14).catch((err) => {
    console.warn('[WhatsAds DraftMediaVault] Prune warning:', err);
  });

  const savedPercent =
    file.size > 0 && storedBlob.size < file.size
      ? Math.max(1, Math.round(((file.size - storedBlob.size) / file.size) * 100))
      : 0;

  return {
    id,
    vaultUrl: `${VAULT_PREFIX}${id}`,
    fileName: file.name,
    resourceType,
    mimeType: storedMime,
    sizeBytes: storedBlob.size,
    originalBytes: file.size,
    width,
    height,
    durationSec,
    hasAudio,
    thumbnailDataUrl,
    sha256Hex,
    compressed: clientCompressed,
    savedPercent,
  };
}

/**
 * Commits a `vault://<id>` local browser file to permanent/30-day server storage
 * right before launching a validated campaign. Non-vault URLs pass through unchanged.
 */
export async function commitVaultUrlForCampaign(
  rawUrl: string,
  options?: { folder?: 'ads'; retentionDays?: number }
): Promise<{
  url: string;
  committedVaultId?: string;
  resourceType?: 'image' | 'video' | 'audio';
  sizeBytes?: number;
  width?: number;
  height?: number;
  durationSec?: number;
  thumbnailDataUrl?: string;
}> {
  const trimmed = String(rawUrl || '').trim();
  const vaultId = extractVaultId(trimmed);
  if (!vaultId) {
    return { url: trimmed };
  }

  const record = await getVaultMediaRecord(vaultId);
  if (!record) {
    throw new Error(
      'Votre média en brouillon local est introuvable dans ce navigateur (changement d’appareil ou cache effacé). Veuillez ré-importer votre image ou vidéo avant de lancer la campagne.'
    );
  }

  const file = new File([record.blob], record.fileName, {
    type: record.mimeType,
    lastModified: record.createdAt,
  });

  const uploaded = await uploadMediaFile(file, options?.folder || 'ads', {
    commitMode: 'campaign_launch',
    retentionDays: options?.retentionDays ?? 30,
    sha256Hex: record.sha256Hex,
    thumbnailDataUrl: record.thumbnailDataUrl,
  });

  return {
    url: uploaded.secureUrl,
    committedVaultId: vaultId,
    resourceType: uploaded.resourceType,
    sizeBytes: uploaded.sizeBytes,
    width: record.width,
    height: record.height,
    durationSec: record.durationSec,
    thumbnailDataUrl: record.thumbnailDataUrl,
  };
}
