import { apiRequest } from './api';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export async function getWebPushStatus(): Promise<{
  supported: boolean;
  permission: NotificationPermission | 'unsupported';
  subscribed: boolean;
  activeSubscriptionsCount: number;
  publicKey: string;
}> {
  if (!isWebPushSupported()) {
    return {
      supported: false,
      permission: 'unsupported',
      subscribed: false,
      activeSubscriptionsCount: 0,
      publicKey: '',
    };
  }
  const serverInfo = await apiRequest<{
    subscribed: boolean;
    activeSubscriptionsCount: number;
    publicKey: string;
  }>('/api/v1/notifications/push/vapid-key');

  return {
    supported: true,
    permission: Notification.permission,
    ...serverInfo,
  };
}

export async function enableBrowserWebPush(): Promise<{ subscribed: boolean }> {
  if (!isWebPushSupported()) {
    throw new Error('Les notifications Push navigateur ne sont pas supportées sur cet appareil.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Permission de notification refusée par le navigateur.');
  }

  const { publicKey } = await apiRequest<{ publicKey: string }>('/api/v1/notifications/push/vapid-key');
  const registration =
    (await navigator.serviceWorker.getRegistration('/')) ||
    (await navigator.serviceWorker.register('/push-sw.js'));
  await navigator.serviceWorker.ready;

  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
    });
  }

  return apiRequest<{ subscribed: boolean }>('/api/v1/notifications/push/subscribe', {
    method: 'POST',
    body: { subscription: subscription.toJSON() },
  });
}

export async function disableBrowserWebPush(): Promise<void> {
  if ('serviceWorker' in navigator) {
    const registration = await navigator.serviceWorker.getRegistration('/');
    const sub = await registration?.pushManager.getSubscription();
    const endpoint = sub?.endpoint || null;
    if (sub) {
      await sub.unsubscribe().catch(() => {});
    }
    await apiRequest('/api/v1/notifications/push/subscribe', {
      method: 'DELETE',
      body: { endpoint },
    });
  }
}
