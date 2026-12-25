import { registerSW } from 'virtual:pwa-register';

const OFFLINE_DB_NAME = 'whatsads_offline_db';
const OFFLINE_STORE_NAME = 'outbox';
const SYNC_TAG = 'whatsads-offline-queue';

export interface OfflineOutboxItem {
  id: string;
  url: string;
  method: 'POST' | 'PUT' | 'PATCH';
  body?: unknown;
  headers?: Record<string, string>;
  label?: string;
  createdAt: number;
}

export interface PwaRuntimeState {
  isOnline: boolean;
  swRegistered: boolean;
  offlineReady: boolean;
  needRefresh: boolean;
  pendingSyncCount: number;
  lastSyncedCount: number;
  lastSyncedAt: number | null;
}

let state: PwaRuntimeState = {
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  swRegistered: false,
  offlineReady: false,
  needRefresh: false,
  pendingSyncCount: 0,
  lastSyncedCount: 0,
  lastSyncedAt: null,
};

let updateServiceWorkerFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
let initialized = false;
let flushing = false;
const listeners = new Set<(next: PwaRuntimeState) => void>();

function emitState(patch: Partial<PwaRuntimeState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) {
    try {
      listener(state);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function getPwaState(): PwaRuntimeState {
  return state;
}

export function subscribePwaState(listener: (next: PwaRuntimeState) => void): () => void {
  listeners.add(listener);
  listener(state);
  return () => {
    listeners.delete(listener);
  };
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(OFFLINE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(OFFLINE_STORE_NAME)) {
        db.createObjectStore(OFFLINE_STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getPendingOfflineActions(): Promise<OfflineOutboxItem[]> {
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(OFFLINE_STORE_NAME, 'readonly');
      const store = tx.objectStore(OFFLINE_STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as OfflineOutboxItem[]) : []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

async function refreshPendingCount(): Promise<number> {
  const items = await getPendingOfflineActions();
  emitState({ pendingSyncCount: items.length });
  return items.length;
}

async function removeOfflineAction(id: string): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OFFLINE_STORE_NAME, 'readwrite');
      const store = tx.objectStore(OFFLINE_STORE_NAME);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Ignore IDB errors
  }
}

export async function enqueueOfflineAction(input: {
  url: string;
  method?: 'POST' | 'PUT' | 'PATCH';
  body?: unknown;
  headers?: Record<string, string>;
  label?: string;
}): Promise<OfflineOutboxItem> {
  const item: OfflineOutboxItem = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    url: input.url,
    method: input.method || 'POST',
    body: input.body,
    headers: input.headers,
    label: input.label,
    createdAt: Date.now(),
  };

  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORE_NAME, 'readwrite');
    const store = tx.objectStore(OFFLINE_STORE_NAME);
    const req = store.put(item);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });

  await refreshPendingCount();

  // Register Background Sync if supported
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.ready;
      const syncReg = reg as ServiceWorkerRegistration & {
        sync?: { register: (tag: string) => Promise<void> };
      };
      if (syncReg.sync) {
        await syncReg.sync.register(SYNC_TAG);
      }
    } catch {
      // Fallback handled by window online listener
    }
  }

  return item;
}

export async function flushOfflineQueue(): Promise<{ syncedCount: number; remainingCount: number }> {
  if (flushing || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    const pending = await getPendingOfflineActions();
    return { syncedCount: 0, remainingCount: pending.length };
  }

  flushing = true;
  try {
    const items = await getPendingOfflineActions();
    if (!items.length) {
      emitState({ pendingSyncCount: 0 });
      return { syncedCount: 0, remainingCount: 0 };
    }

    let syncedCount = 0;
    let remainingCount = 0;

    for (const item of items) {
      try {
        const res = await fetch(item.url, {
          method: item.method,
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'WhatsAds-SPA',
            ...(item.headers || {}),
          },
          credentials: 'include',
          body: item.body !== undefined ? JSON.stringify(item.body) : undefined,
        });

        if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429)) {
          await removeOfflineAction(item.id);
          if (res.ok) syncedCount += 1;
        } else {
          remainingCount += 1;
        }
      } catch {
        remainingCount += 1;
      }
    }

    emitState({
      pendingSyncCount: remainingCount,
      ...(syncedCount > 0 ? { lastSyncedCount: syncedCount, lastSyncedAt: Date.now() } : {}),
    });

    return { syncedCount, remainingCount };
  } finally {
    flushing = false;
  }
}

export async function applyPwaUpdate(): Promise<void> {
  if (updateServiceWorkerFn) {
    await updateServiceWorkerFn(true);
    emitState({ needRefresh: false });
  } else if (typeof window !== 'undefined') {
    window.location.reload();
  }
}

export function dismissPwaOfflineReady(): void {
  emitState({ offlineReady: false });
}

export function clearLastSyncNotice(): void {
  emitState({ lastSyncedCount: 0, lastSyncedAt: null });
}

export function initWhatsAdsPwa(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  const handleOnline = () => {
    emitState({ isOnline: true });
    void flushOfflineQueue();
  };
  const handleOffline = () => {
    emitState({ isOnline: false });
  };

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);

  void refreshPendingCount().then((cnt) => {
    if (cnt > 0 && navigator.onLine) {
      void flushOfflineQueue();
    }
  });

  if (typeof window !== 'undefined' && 'caches' in window) {
    void window.caches.delete('whatsads-images-media-cache').catch(() => false);
  }

  if ('serviceWorker' in navigator) {
    if (import.meta.env.DEV) {
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => {
          for (const reg of regs) {
            const url = reg.active?.scriptURL || reg.installing?.scriptURL || reg.waiting?.scriptURL || '';
            if (url.includes('dev-sw') || url.includes('sw.js')) {
              void reg.unregister().catch(() => false);
            }
          }
        })
        .catch(() => {});
      return;
    }

    navigator.serviceWorker.addEventListener('message', (event) => {
      const data = event.data as {
        type?: string;
        syncedCount?: number;
        remainingCount?: number;
        timestamp?: number;
      };
      if (data?.type === 'WHATSADS_SYNC_COMPLETE') {
        emitState({
          pendingSyncCount: Number(data.remainingCount ?? 0),
          lastSyncedCount: Number(data.syncedCount ?? 0),
          lastSyncedAt: Number(data.timestamp || Date.now()),
        });
      }
    });

    try {
      updateServiceWorkerFn = registerSW({
        immediate: true,
        onOfflineReady() {
          emitState({ swRegistered: true, offlineReady: true });
        },
        onNeedRefresh() {
          emitState({ swRegistered: true, needRefresh: true });
        },
        onRegisteredSW(_swUrl, registration) {
          emitState({ swRegistered: true });
          if (registration) {
            window.setInterval(() => {
              void registration.update().catch(() => {});
            }, 60 * 60 * 1000);
          }
        },
        onRegisterError() {
          // Graceful fallback when running in restricted frames
        },
      });
    } catch {
      // Ignore registration error in unsupported contexts
    }
  }
}
