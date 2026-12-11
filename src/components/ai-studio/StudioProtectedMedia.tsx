import { useEffect, useState, type AudioHTMLAttributes, type ImgHTMLAttributes, type VideoHTMLAttributes } from 'react';
import { getAuthToken } from '../../lib/api.ts';
import { extractVaultId, getVaultMediaRecord } from '../../lib/draftMediaVault.ts';

/**
 * Fetches protected `/api/...` media streams using the active session Bearer header
 * (plus cookies) OR resolves `vault://<id>` local browser draft media from IndexedDB,
 * exposing a safe transient `blob:` URL cleanly revoked on unmount.
 * Non-API URLs (`data:`, `blob:`, `https://`) pass through unchanged.
 */
export function useAuthorizedMediaSrc(src?: string | null): string | undefined {
  const normalized = typeof src === 'string' ? src.trim() : '';
  const vaultId = extractVaultId(normalized);
  const needsAuthFetch = normalized.startsWith('/api/');
  const needsAsyncResolve = Boolean(vaultId || needsAuthFetch);
  const [blobUrl, setBlobUrl] = useState<string | undefined>(() =>
    needsAsyncResolve ? undefined : normalized || undefined
  );

  useEffect(() => {
    if (!normalized) {
      setBlobUrl(undefined);
      return;
    }
    if (!needsAsyncResolve) {
      setBlobUrl(normalized);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;

    if (vaultId) {
      getVaultMediaRecord(vaultId)
        .then((rec) => {
          if (cancelled) return;
          if (!rec?.blob) {
            setBlobUrl(undefined);
            return;
          }
          createdUrl = URL.createObjectURL(rec.blob);
          setBlobUrl(createdUrl);
        })
        .catch(() => {
          if (!cancelled) setBlobUrl(undefined);
        });

      return () => {
        cancelled = true;
        if (createdUrl) {
          URL.revokeObjectURL(createdUrl);
        }
      };
    }

    const token = getAuthToken();
    const headers: Record<string, string> = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    fetch(normalized, {
      credentials: 'include',
      cache: 'no-store',
      headers,
    })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        createdUrl = URL.createObjectURL(blob);
        setBlobUrl(createdUrl);
      })
      .catch(() => {
        if (!cancelled) {
          setBlobUrl(normalized);
        }
      });

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [normalized, needsAsyncResolve, vaultId]);

  return blobUrl;
}

export function StudioProtectedImage({
  src,
  alt = '',
  ...rest
}: ImgHTMLAttributes<HTMLImageElement>) {
  const resolvedSrc = useAuthorizedMediaSrc(src);
  if (!resolvedSrc) {
    return (
      <div
        className={`${rest.className || ''} bg-slate-200 dark:bg-slate-800 animate-pulse`}
        aria-label={alt}
      />
    );
  }
  return <img src={resolvedSrc} alt={alt} {...rest} />;
}

export function StudioProtectedVideo({
  src,
  ...rest
}: VideoHTMLAttributes<HTMLVideoElement>) {
  const resolvedSrc = useAuthorizedMediaSrc(src);
  if (!resolvedSrc) {
    return (
      <div
        className={`${rest.className || ''} bg-slate-900 animate-pulse flex items-center justify-center text-[10px] text-slate-400`}
      >
        Chargement vidéo...
      </div>
    );
  }
  return <video src={resolvedSrc} {...rest} />;
}

export function StudioProtectedAudio({
  src,
  ...rest
}: AudioHTMLAttributes<HTMLAudioElement>) {
  const resolvedSrc = useAuthorizedMediaSrc(src);
  if (!resolvedSrc) {
    return (
      <span className="text-[10px] text-slate-400 italic">Chargement audio...</span>
    );
  }
  return <audio src={resolvedSrc} {...rest} />;
}
