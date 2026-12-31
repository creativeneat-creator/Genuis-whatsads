import { Readable } from 'node:stream';
import { Router, type Request, type Response } from 'express';
import { getDb } from '../../db/client.ts';
import { fetchSingleMediaAssetFromSupabase } from '../../db/supabaseCache.service.ts';
import { ADMIN_ROLES, extractSessionTokenFromRequest } from '../identity/auth.middleware.ts';
import { hashToken } from '../identity/auth.service.ts';
import { fetchFromCloudflareR2 } from './cloudflare.service.ts';
import {
  fetchStreamFromObjectStorage,
  resolvePublicRedirectUrlForObject,
  resolveStorageKeyVisibility,
  type MediaVisibility,
} from './objectStorage.service.ts';

export interface NormalizedUploadTarget {
  folder: string;
  keyPrefix: string;
  visibility: MediaVisibility;
}

/**
 * Maps client-supplied folder names and optional explicit visibility into strict
 * public vs private storage prefixes inside Backblaze B2 / Cloudflare R2.
 */
export function normalizeUploadTarget(
  rawFolderInput: unknown,
  requestedVisibilityInput?: unknown
): NormalizedUploadTarget {
  const rawFolder = String(rawFolderInput || 'ads').toLowerCase().trim();
  const reqVis = String(requestedVisibilityInput || '').toLowerCase().trim();

  if (
    rawFolder === 'proofs' ||
    rawFolder === 'docs' ||
    rawFolder === 'private' ||
    rawFolder === 'kyc' ||
    reqVis === 'private'
  ) {
    const safePrivFolder =
      rawFolder === 'proofs'
        ? 'proofs'
        : rawFolder === 'docs'
          ? 'docs'
          : rawFolder === 'kyc'
            ? 'kyc'
            : 'private';
    return {
      folder: safePrivFolder,
      keyPrefix: `whatsads/${safePrivFolder}`,
      visibility: 'private',
    };
  }

  if (rawFolder === 'storefronts' || rawFolder === 'vitrines') {
    return {
      folder: 'storefronts',
      keyPrefix: 'whatsads/public/storefronts',
      visibility: 'public',
    };
  }

  if (rawFolder === 'public') {
    return {
      folder: 'public',
      keyPrefix: 'whatsads/public',
      visibility: 'public',
    };
  }

  if (rawFolder === 'users') {
    return {
      folder: 'users',
      keyPrefix: 'whatsads/users',
      visibility: 'public',
    };
  }

  return {
    folder: 'ads',
    keyPrefix: 'whatsads/ads',
    visibility: 'public',
  };
}

export interface MediaViewer {
  id: string;
  role: string;
}

export function extractMediaViewer(db: ReturnType<typeof getDb>, req: Request): MediaViewer | undefined {
  const { token } = extractSessionTokenFromRequest(req);
  if (!token) return undefined;
  return db
    .prepare(
      `SELECT u.id, u.role
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?`
    )
    .get(hashToken(token), new Date().toISOString()) as MediaViewer | undefined;
}

export function authorizePrivateMediaAccess(params: {
  db: ReturnType<typeof getDb>;
  assetId: string;
  asset: { owner_user_id?: string | null; public_id?: string | null; resource_type?: string | null };
  viewer?: MediaViewer;
}): { allowed: boolean; status: number; error?: string; reason?: string } {
  const { db, assetId, asset, viewer } = params;
  if (!viewer) {
    return {
      allowed: false,
      status: 401,
      error: 'Authentification requise pour accéder à ce média privé.',
    };
  }

  if (ADMIN_ROLES.includes(viewer.role as never)) {
    return { allowed: true, status: 200, reason: 'admin' };
  }

  if (asset.owner_user_id && asset.owner_user_id === viewer.id) {
    return { allowed: true, status: 200, reason: 'owner' };
  }

  // Allow campaign advertiser / managing agency / publisher involved with this proof capture
  const pattern = `%${assetId}%`;
  const proofLink = db
    .prepare(
      `SELECT wp.id
       FROM worth_proofs wp
       JOIN campaigns c ON c.id = wp.campaign_id
       LEFT JOIN agency_clients ac ON ac.id = c.client_id
       LEFT JOIN publisher_profiles pp ON pp.id = wp.publisher_id
       WHERE (wp.media_asset_id = ? OR wp.proof_media_url LIKE ?)
         AND (c.advertiser_user_id = ? OR ac.owner_user_id = ? OR pp.user_id = ?)
       LIMIT 1`
    )
    .get(assetId, pattern, viewer.id, viewer.id, viewer.id);

  if (proofLink) {
    return { allowed: true, status: 200, reason: 'campaign_proof_participant' };
  }

  return {
    allowed: false,
    status: 403,
    error: 'Accès refusé à ce média privé.',
  };
}

interface StoredMediaAssetRow {
  id: string;
  owner_user_id: string | null;
  data_base64: string | null;
  mime_type: string;
  public_id: string;
  provider: string;
  resource_type: string;
  size_bytes: number;
}

export async function serveMediaAssetHttpRequest(params: {
  req: Request;
  res: Response;
  mode: 'public_only' | 'standard';
}): Promise<void> {
  const { req, res, mode } = params;
  const assetId = String(req.params.id || '').trim();
  if (!assetId) {
    res.status(400).json({ error: 'Identifiant média invalide.' });
    return;
  }

  const db = getDb();
  let asset = db
    .prepare(
      'SELECT id, owner_user_id, data_base64, mime_type, public_id, provider, resource_type, size_bytes FROM media_assets WHERE id = ?'
    )
    .get(assetId) as StoredMediaAssetRow | undefined;

  if (!asset) {
    const fetched = await fetchSingleMediaAssetFromSupabase(assetId);
    if (fetched) {
      asset = db
        .prepare(
          'SELECT id, owner_user_id, data_base64, mime_type, public_id, provider, resource_type, size_bytes FROM media_assets WHERE id = ?'
        )
        .get(assetId) as StoredMediaAssetRow | undefined;
    }
  }

  if (!asset) {
    res.status(404).json({ error: 'Média introuvable.' });
    return;
  }

  const isStudioPublicId = Boolean(
    asset.public_id &&
      (asset.public_id.includes('_ai_studio.') ||
        asset.public_id.includes('_base.') ||
        asset.public_id.includes('_status_studio.') ||
        asset.public_id.includes('_remix_studio.') ||
        asset.public_id.includes('_voiceover.') ||
        asset.public_id.includes('_studio_audio.') ||
        asset.public_id.includes('/studio-temp/'))
  );

  const studioRow = db
    .prepare(
      `SELECT id, user_id, campaign_id, asset_kind, mime_type, storage_purged, preview_data_base64, r2_preview_key, thumbnail_preview_base64
       FROM ai_studio_assets
       WHERE unlocked_media_asset_id = ?
       LIMIT 1`
    )
    .get(assetId) as
    | {
        id: string;
        user_id: string;
        campaign_id: string | null;
        asset_kind: string;
        mime_type: string;
        storage_purged: number;
        preview_data_base64: string | null;
        r2_preview_key: string | null;
        thumbnail_preview_base64: string | null;
      }
    | undefined;

  const isProtectedStudioAsset = Boolean(studioRow || isStudioPublicId);
  const visibility = resolveStorageKeyVisibility({
    public_id: asset.public_id,
    resource_type: asset.resource_type,
  });

  if (mode === 'public_only') {
    if (visibility === 'private') {
      res.status(403).json({
        error: 'Média privé non accessible sur l’endpoint public.',
      });
      return;
    }
    if (isProtectedStudioAsset) {
      res.status(403).json({
        error: 'Média Studio Créa protégé non accessible via l’endpoint public.',
      });
      return;
    }
  }

  if (isProtectedStudioAsset) {
    const viewer = extractMediaViewer(db, req);
    const isAdminViewer = Boolean(viewer && ADMIN_ROLES.includes(viewer.role as never));
    const assetKind =
      studioRow?.asset_kind ||
      (asset.resource_type === 'audio' ? 'audio' : asset.resource_type === 'video' ? 'video' : 'image');

    if (assetKind === 'audio') {
      if (
        req.query.download ||
        req.query.attachment ||
        !viewer ||
        ((!studioRow || viewer.id !== studioRow.user_id) && !isAdminViewer)
      ) {
        res.status(403).json({
          error:
            'Les pistes audio seules ne sont pas téléchargeables. Seule la vidéo finale mixée (vidéo + son) peut être téléchargée après publication.',
        });
        return;
      }
    } else {
      let isAuthorizedPublisher = false;
      if (viewer && viewer.role === 'publisher') {
        const mediaPattern = `%${assetId}%`;
        const pubRes = db
          .prepare(
            `SELECT r.id
             FROM reservations r
             JOIN publisher_profiles pp ON pp.id = r.publisher_id
             JOIN campaigns c ON c.id = r.campaign_id
             WHERE pp.user_id = ?
               AND r.status IN ('accepted', 'published_declared', 'completed')
               AND c.moderation_status = 'approved'
               AND (c.id = ? OR c.creative_json LIKE ? OR c.variants_json LIKE ?)
             LIMIT 1`
          )
          .get(viewer.id, studioRow?.campaign_id || '', mediaPattern, mediaPattern);
        isAuthorizedPublisher = Boolean(pubRes);
      }

      if (!isAdminViewer && !isAuthorizedPublisher) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        res.setHeader('Content-Disposition', 'inline');

        if (studioRow && !studioRow.storage_purged && studioRow.preview_data_base64) {
          res.setHeader('Content-Type', studioRow.mime_type || asset.mime_type);
          res.send(Buffer.from(studioRow.preview_data_base64, 'base64'));
          return;
        }
        if (studioRow && !studioRow.storage_purged && studioRow.r2_preview_key) {
          const remPrev = await fetchFromCloudflareR2(studioRow.r2_preview_key);
          if (remPrev) {
            res.setHeader('Content-Type', studioRow.mime_type || remPrev.contentType || asset.mime_type);
            res.send(remPrev.buffer);
            return;
          }
        }
        if (studioRow?.thumbnail_preview_base64) {
          res.setHeader('Content-Type', 'image/jpeg');
          res.send(Buffer.from(studioRow.thumbnail_preview_base64, 'base64'));
          return;
        }
        res.status(403).json({
          error:
            'Média Studio Créa protégé par filigrane. Téléchargement unique disponible après validation et publication par un éditeur.',
        });
        return;
      }
    }
  } else if (visibility === 'private') {
    const viewer = extractMediaViewer(db, req);
    const acl = authorizePrivateMediaAccess({ db, assetId, asset, viewer });
    if (!acl.allowed) {
      res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.status(acl.status).json({ error: acl.error || 'Accès refusé.' });
      return;
    }
  }

  // Public asset ETag fast-path (avoids fetching private bucket bytes if browser/CDN already holds fresh copy)
  const expectedEtag =
    !isProtectedStudioAsset && visibility === 'public' && Number(asset.size_bytes || 0) > 0
      ? `"wa-${assetId}-${Number(asset.size_bytes)}"`
      : null;

  if (expectedEtag && !req.headers.range && req.headers['if-none-match'] === expectedEtag) {
    res.setHeader('ETag', expectedEtag);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('CDN-Cache-Control', 'public, max-age=31536000');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.status(304).end();
    return;
  }

  const isDirectNativeTagRequest =
    !req.headers.authorization &&
    (req.headers['sec-fetch-dest'] === 'video' ||
      req.headers['sec-fetch-dest'] === 'audio' ||
      Boolean(req.headers.range));

  if (
    !asset.data_base64 &&
    asset.public_id &&
    !isProtectedStudioAsset &&
    visibility === 'public' &&
    asset.provider !== 'local_ephemeral' &&
    isDirectNativeTagRequest &&
    (Number(asset.size_bytes || 0) > 512 * 1024 || Boolean(req.headers.range))
  ) {
    const redirectUrl = resolvePublicRedirectUrlForObject(asset.public_id, asset.provider, 300);
    if (redirectUrl) {
      res.setHeader('Cache-Control', 'private, max-age=240');
      res.redirect(302, redirectUrl);
      return;
    }
  }

  let mediaBuf: Buffer | null = null;
  let resolvedMime = asset.mime_type || 'application/octet-stream';
  let remoteStream: {
    status: number;
    body: ReadableStream<Uint8Array>;
    contentType: string;
    contentLength: string | null;
    contentRange: string | null;
  } | null = null;

  if (asset.data_base64) {
    mediaBuf = Buffer.from(asset.data_base64, 'base64');
  } else if (asset.public_id) {
    const remote = await fetchStreamFromObjectStorage(asset.public_id, asset.provider, req.headers.range);
    if (remote?.mode === 'stream') {
      remoteStream = remote;
      resolvedMime = asset.mime_type || remote.contentType || 'application/octet-stream';
    } else if (remote?.mode === 'buffer') {
      mediaBuf = remote.buffer;
      resolvedMime = asset.mime_type || remote.contentType || 'application/octet-stream';
    }
  }

  if (!mediaBuf && !remoteStream) {
    res.status(404).json({ error: 'Média introuvable.' });
    return;
  }

  // Harden dangerous inline MIME types
  const normalizedMime = String(resolvedMime || 'application/octet-stream').toLowerCase().split(';')[0].trim();
  if (normalizedMime === 'text/html' || normalizedMime === 'application/xhtml+xml') {
    resolvedMime = 'text/plain; charset=utf-8';
  }
  const safeDownloadName =
    asset.public_id?.split('/').pop()?.replace(/[^a-zA-Z0-9._-]/g, '_') || `asset-${assetId}`;

  res.setHeader('Content-Type', resolvedMime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Accept-Ranges', 'bytes');

  if (normalizedMime === 'image/svg+xml') {
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
  } else if (asset.resource_type === 'document') {
    res.setHeader('Content-Disposition', `inline; filename="${safeDownloadName}"`);
  }

  if (isProtectedStudioAsset || visibility === 'private') {
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  } else {
    const knownLength = remoteStream?.contentLength ? Number(remoteStream.contentLength) : mediaBuf?.length ?? 0;
    const etag = expectedEtag || (knownLength > 0 ? `"wa-${assetId}-${knownLength}"` : null);
    if (etag) res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('CDN-Cache-Control', 'public, max-age=31536000');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  }

  if (remoteStream) {
    if (remoteStream.contentRange) {
      res.setHeader('Content-Range', remoteStream.contentRange);
    }
    if (remoteStream.contentLength) {
      res.setHeader('Content-Length', remoteStream.contentLength);
    }
    res.status(remoteStream.status);
    const nodeStream = Readable.fromWeb(remoteStream.body as Parameters<typeof Readable.fromWeb>[0]);
    res.on('close', () => {
      if (!nodeStream.destroyed) nodeStream.destroy();
    });
    nodeStream.on('error', () => {
      if (!res.headersSent) res.status(502).end();
      else res.end();
    });
    nodeStream.pipe(res);
    return;
  }

  const total = mediaBuf!.length;
  const rangeHeader = req.headers.range;
  if (rangeHeader && total > 0) {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (match) {
      const start = match[1] ? Math.min(total - 1, Number(match[1])) : 0;
      const end = match[2] ? Math.min(total - 1, Number(match[2])) : total - 1;
      if (start <= end) {
        const chunk = mediaBuf!.subarray(start, end + 1);
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', String(chunk.length));
        res.send(chunk);
        return;
      }
    }
  }

  res.setHeader('Content-Length', String(total));
  res.send(mediaBuf!);
}

export const publicMediaRouter = Router();

// Dedicated Cloudflare-cacheable endpoint for public assets stored in a PRIVATE Backblaze B2 / Cloudflare R2 bucket.
// Strictly refuses private assets (proofs, KYC, documents, un-unlocked AI Studio masters).
publicMediaRouter.get('/public/:id', async (req, res) => {
  try {
    await serveMediaAssetHttpRequest({ req, res, mode: 'public_only' });
  } catch {
    res.status(500).json({ error: 'Erreur lors de la diffusion du média public.' });
  }
});
