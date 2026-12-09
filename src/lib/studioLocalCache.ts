// Client-side IndexedDB cache for keeping downloaded AI Studio videos & images
// playable offline on the user's phone/browser even after the 30-day server storage purge.

const DB_NAME = 'whatsads_studio_media_v1';
const DB_VERSION = 1;
const STORE_NAME = 'media_blobs';

export interface CachedStudioMediaRecord {
  assetId: string;
  title: string;
  assetKind: 'image' | 'video' | 'audio';
  mimeType: string;
  sizeBytes: number;
  savedAt: string;
  blob: Blob;
}

export interface CachedStudioMediaMeta {
  assetId: string;
  title: string;
  assetKind: 'image' | 'video' | 'audio';
  mimeType: string;
  sizeBytes: number;
  savedAt: string;
}

function openStudioCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB indisponible sur ce navigateur.'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'assetId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Erreur ouverture cache local Studio.'));
  });
}

export async function saveMediaBlobToDeviceCache(record: CachedStudioMediaRecord): Promise<void> {
  const db = await openStudioCacheDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Erreur écriture cache appareil.'));
  });
  db.close();
}

export async function getMediaBlobFromDeviceCache(assetId: string): Promise<CachedStudioMediaRecord | null> {
  try {
    const db = await openStudioCacheDb();
    const res = await new Promise<CachedStudioMediaRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(assetId);
      req.onsuccess = () => resolve((req.result as CachedStudioMediaRecord | undefined) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res;
  } catch {
    return null;
  }
}

export async function listCachedDeviceAssets(): Promise<Record<string, CachedStudioMediaMeta>> {
  const map: Record<string, CachedStudioMediaMeta> = {};
  try {
    const db = await openStudioCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve();
          return;
        }
        const val = cursor.value as CachedStudioMediaRecord;
        map[val.assetId] = {
          assetId: val.assetId,
          title: val.title,
          assetKind: val.assetKind,
          mimeType: val.mimeType,
          sizeBytes: val.sizeBytes,
          savedAt: val.savedAt,
        };
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
    });
    db.close();
  } catch {
    // ignore
  }
  return map;
}

export async function removeMediaBlobFromDeviceCache(assetId: string): Promise<void> {
  try {
    const db = await openStudioCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(assetId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function downloadAndCacheStudioMedia(params: {
  assetId: string;
  url: string;
  title: string;
  assetKind: 'image' | 'video' | 'audio';
  mimeType: string;
  token?: string | null;
  triggerFileSave?: boolean;
}): Promise<{ blobUrl: string; sizeBytes: number; cachedInIndexedDb: boolean }> {
  // First check if already present in device IndexedDB cache (works offline & after 30d server purge)
  const existing = await getMediaBlobFromDeviceCache(params.assetId);
  let blob: Blob;
  let cachedInIndexedDb = false;

  if (existing?.blob && existing.blob.size > 0) {
    blob = existing.blob;
    cachedInIndexedDb = true;
  } else {
    const headers: Record<string, string> = {};
    if (params.token) {
      headers.Authorization = `Bearer ${params.token}`;
    }
    const resp = await fetch(params.url, { headers, credentials: 'include' });
    if (!resp.ok) {
      throw new Error('Fichier média expiré sur le serveur ou inaccessible.');
    }
    blob = await resp.blob();
    try {
      await saveMediaBlobToDeviceCache({
        assetId: params.assetId,
        title: params.title,
        assetKind: params.assetKind,
        mimeType: blob.type || params.mimeType,
        sizeBytes: blob.size,
        savedAt: new Date().toISOString(),
        blob,
      });
      cachedInIndexedDb = true;
    } catch {
      cachedInIndexedDb = false;
    }
  }

  const blobUrl = URL.createObjectURL(blob);

  if (params.triggerFileSave !== false) {
    const ext = params.assetKind === 'video' ? 'mp4' : params.assetKind === 'audio' ? 'mp3' : 'png';
    const safeName = params.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 42) || 'whatsads-studio';
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = `${safeName}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  return {
    blobUrl,
    sizeBytes: blob.size,
    cachedInIndexedDb,
  };
}
