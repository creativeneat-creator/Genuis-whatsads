/* WhatsAds Service Worker Extensions: Web Push (VAPID), Background Sync & Cache Telemetry */

const OFFLINE_DB_NAME = 'whatsads_offline_db';
const OFFLINE_STORE_NAME = 'outbox';
const SYNC_TAG = 'whatsads-offline-queue';

function openOfflineDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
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

async function readAllOutboxItems() {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORE_NAME, 'readonly');
    const store = tx.objectStore(OFFLINE_STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
    req.onerror = () => reject(req.error);
  });
}

async function deleteOutboxItem(id) {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORE_NAME, 'readwrite');
    const store = tx.objectStore(OFFLINE_STORE_NAME);
    const req = store.delete(id);
    req.onsuccess = () => resolve(true);
    req.onerror = () => reject(req.error);
  });
}

async function notifyAllClients(message) {
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of clients) {
    client.postMessage(message);
  }
}

async function flushOfflineOutboxFromSW() {
  let items = [];
  try {
    items = await readAllOutboxItems();
  } catch {
    return { syncedCount: 0, remainingCount: 0 };
  }
  if (!items.length) {
    return { syncedCount: 0, remainingCount: 0 };
  }

  let syncedCount = 0;
  let remainingCount = 0;

  for (const item of items) {
    try {
      const response = await fetch(item.url, {
        method: item.method || 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'WhatsAds-SPA',
          ...(item.headers || {}),
        },
        credentials: 'include',
        body: item.body !== undefined ? JSON.stringify(item.body) : undefined,
      });

      // Remove from queue on success or permanent 4xx validation rejection
      if (response.ok || (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429)) {
        await deleteOutboxItem(item.id);
        if (response.ok) syncedCount += 1;
      } else {
        remainingCount += 1;
      }
    } catch {
      remainingCount += 1;
    }
  }

  if (syncedCount > 0) {
    await notifyAllClients({
      type: 'WHATSADS_SYNC_COMPLETE',
      syncedCount,
      remainingCount,
      timestamp: Date.now(),
    });
  }

  return { syncedCount, remainingCount };
}

self.addEventListener('push', function (event) {
  let payload = {
    title: 'WhatsAds',
    body: 'Nouvelle notification sur votre espace WhatsAds.',
    url: '/',
    tag: 'whatsads-notification',
  };
  try {
    if (event.data) {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    }
  } catch {
    if (event.data) {
      payload.body = event.data.text();
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: payload.tag || 'whatsads-notification',
      data: { url: payload.url || '/' },
      renotify: true,
    })
  );
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const targetUrl = (event.notification && event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (let i = 0; i < clientList.length; i += 1) {
        const client = clientList[i];
        if ('focus' in client) {
          client.focus();
          if ('navigate' in client && targetUrl) {
            return client.navigate(targetUrl);
          }
          return client;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

self.addEventListener('sync', function (event) {
  if (event.tag === SYNC_TAG) {
    event.waitUntil(flushOfflineOutboxFromSW());
  }
});

self.addEventListener('message', function (event) {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }

  if (data.type === 'TRIGGER_SYNC') {
    event.waitUntil(flushOfflineOutboxFromSW());
    return;
  }

  if (data.type === 'GET_SW_STATUS' && event.ports && event.ports[0]) {
    event.waitUntil(
      (async () => {
        try {
          const cacheNames = await caches.keys();
          let totalEntries = 0;
          for (const name of cacheNames) {
            const cache = await caches.open(name);
            const keys = await cache.keys();
            totalEntries += keys.length;
          }
          const outbox = await readAllOutboxItems().catch(() => []);
          event.ports[0].postMessage({
            active: true,
            cacheNames,
            totalEntries,
            pendingSyncCount: outbox.length,
          });
        } catch {
          event.ports[0].postMessage({
            active: true,
            cacheNames: [],
            totalEntries: 0,
            pendingSyncCount: 0,
          });
        }
      })()
    );
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .delete('whatsads-images-media-cache')
      .catch(() => false)
  );
});
