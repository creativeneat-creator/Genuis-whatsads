import { enqueueOfflineAction } from './pwaManager';
import { toFrenchErrorMessage } from './errorMessages';
import { copilotTelemetry } from './copilotTelemetry';

// Bearer token kept strictly in JS memory (never localStorage or sessionStorage)
let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;

  constructor(message: string, status: number, data: Record<string, unknown> = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

export async function apiRequest<T = unknown>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
    offlineQueueable?: boolean;
    offlineLabel?: string;
    noRetry?: boolean;
    signal?: AbortSignal;
  } = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  let clientTz = '';
  let clientLang = '';
  try {
    clientTz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    clientLang = typeof navigator !== 'undefined' ? navigator.language || '' : '';
  } catch {
    // ignore environment without Intl/navigator
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'WhatsAds-SPA',
    ...(clientTz ? { 'X-Wa-Tz': clientTz } : {}),
    ...(clientLang ? { 'X-Wa-Lang': clientLang } : {}),
    ...(options.headers || {}),
  };
  if (memoryToken) {
    headers['Authorization'] = `Bearer ${memoryToken}`;
  }

  const canQueueOffline =
    Boolean(options.offlineQueueable) &&
    (method === 'POST' || method === 'PUT' || method === 'PATCH');

  if (canQueueOffline && typeof navigator !== 'undefined' && !navigator.onLine) {
    await enqueueOfflineAction({
      url: path,
      method,
      body: options.body,
      label: options.offlineLabel,
    });
    return {
      queuedOffline: true,
      message: 'Enregistré hors-ligne : envoi automatique dès le retour de la connexion.',
    } as unknown as T;
  }

  const useEtagCache =
    method === 'GET' &&
    (path.startsWith('/api/v1/public/') ||
      path.startsWith('/api/v1/geo/') ||
      path.startsWith('/api/v1/reference/') ||
      path.startsWith('/api/v1/community/showcase') ||
      path.startsWith('/api/v1/creators/') ||
      path.startsWith('/api/v1/vitrine/'));

  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers,
      cache: useEtagCache ? 'no-cache' : 'no-store',
      credentials: 'include',
      signal: options.signal,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    if (canQueueOffline) {
      await enqueueOfflineAction({
        url: path,
        method,
        body: options.body,
        label: options.offlineLabel,
      });
      return {
        queuedOffline: true,
        message: 'Réseau indisponible : action mise en file d’attente et synchronisée automatiquement dès reconnexion.',
      } as unknown as T;
    }
    throw new ApiError(
      toFrenchErrorMessage(err, 'Connexion au serveur impossible. Vérifiez votre accès internet et réessayez.'),
      0
    );
  }

  const text = await res.text();
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isHtmlResponse =
    contentType.includes('text/html') || /^\s*(<!doctype\s+html|<html|<body|<head)/i.test(text);

  let data: unknown = {};
  if (!isHtmlResponse) {
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    // Transparently retry once on transient gateway errors (e.g. dev server reboot or connect lag)
    if ((res.status === 502 || res.status === 503 || res.status === 504) && !options.noRetry) {
      await new Promise((resolve) => setTimeout(resolve, 850));
      return apiRequest<T>(path, { ...options, noRetry: true });
    }

    const obj = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
    const statusFallback =
      res.status === 401
        ? 'Authentification requise ou identifiants incorrects.'
        : res.status === 403
        ? 'Accès refusé : permissions insuffisantes.'
        : res.status === 404
        ? 'Ressource introuvable.'
        : res.status === 429
        ? 'Trop de requêtes. Veuillez patienter quelques instants.'
        : res.status === 502 || res.status === 504
        ? 'Le serveur WhatsAds est momentanément surchargé ou en redémarrage (HTTP 502). Veuillez patienter quelques secondes et réessayer.'
        : res.status >= 500
        ? 'Erreur interne du serveur WhatsAds.'
        : `Erreur de requête (HTTP ${res.status}).`;
    const rawErr =
      !isHtmlResponse && typeof obj.error === 'string' && obj.error ? obj.error : statusFallback;
    const errMsg = toFrenchErrorMessage(rawErr, statusFallback);
    if (!path.includes('/advisor/telemetry') && res.status !== 401) {
      copilotTelemetry.recordError({ code: res.status, message: errMsg, area: path.split('?')[0].slice(0, 60) });
    }
    throw new ApiError(errMsg, res.status, obj);
  }

  return data as T;
}
