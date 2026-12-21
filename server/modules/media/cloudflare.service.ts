import {
  deleteFromObjectStorage,
  fetchFromObjectStorage,
  getBackblazeStorageStatus,
  getCloudflareR2StorageStatus,
  getDualStorageOverview,
  getStorageRuntimeSettings,
  migrateStorageObjects,
  resolveEffectiveUploadProvider,
  resolveStorageKeyVisibility,
  signObjectUploadUrl,
  updateStorageRuntimeSettings,
  uploadBufferToActiveStorage,
  type BackblazeConfigStatus,
  type CloudflareR2ConfigStatus,
  type DualStorageOverview,
  type MediaVisibility,
  type StorageProviderId,
  type StorageRuntimeSettings,
  type StoredAssetProvider,
} from './objectStorage.service.ts';

export {
  deleteFromObjectStorage,
  fetchFromObjectStorage,
  getBackblazeStorageStatus,
  getCloudflareR2StorageStatus,
  getDualStorageOverview,
  getStorageRuntimeSettings,
  migrateStorageObjects,
  resolveEffectiveUploadProvider,
  resolveStorageKeyVisibility,
  signObjectUploadUrl,
  updateStorageRuntimeSettings,
  uploadBufferToActiveStorage,
  type BackblazeConfigStatus,
  type CloudflareR2ConfigStatus,
  type DualStorageOverview,
  type MediaVisibility,
  type StorageProviderId,
  type StorageRuntimeSettings,
  type StoredAssetProvider,
};

export interface CloudflareConfigStatus {
  configured: boolean;
  enabled?: boolean;
  bucketName: string | null;
  accountId: string | null;
  publicUrl: string | null;
  provider: 'cloudflare_r2';
}

const ALLOWED_MEDIA_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-m4v',
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/aac',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
  'audio/flac',
  'audio/x-flac',
]);

export const HEAVY_DOCUMENT_CLOUDFLARE_THRESHOLD_BYTES = 1024 * 1024; // 1 Mo

const ALLOWED_DOCUMENT_MIMES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/csv',
  'application/json',
]);

export function isAllowedMediaMime(mimeType: string): boolean {
  const clean = String(mimeType || '').toLowerCase().split(';')[0].trim();
  return ALLOWED_MEDIA_MIMES.has(clean);
}

export function isAllowedDocumentMime(mimeType: string): boolean {
  const clean = String(mimeType || '').toLowerCase().split(';')[0].trim();
  return ALLOWED_DOCUMENT_MIMES.has(clean) || ALLOWED_MEDIA_MIMES.has(clean);
}

export function inferDocumentMimeFromFilename(filename: string, providedMime?: string): string {
  const ext = String(filename || '').split('.').pop()?.toLowerCase() || '';
  switch (ext) {
    case 'pdf':
      return 'application/pdf';
    case 'doc':
      return 'application/msword';
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'xls':
      return 'application/vnd.ms-excel';
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'csv':
      return 'text/csv';
    case 'md':
      return 'text/markdown';
    case 'txt':
      return 'text/plain';
    case 'json':
      return 'application/json';
    default: {
      const clean = String(providedMime || '').toLowerCase().split(';')[0].trim();
      return ALLOWED_DOCUMENT_MIMES.has(clean) ? clean : 'application/octet-stream';
    }
  }
}

export function getCloudflareStorageStatus(): CloudflareConfigStatus {
  const r2 = getCloudflareR2StorageStatus();
  return {
    configured: r2.configured,
    enabled: r2.enabled,
    bucketName: r2.bucketName,
    accountId: r2.accountId,
    publicUrl: r2.publicUrl,
    provider: 'cloudflare_r2',
  };
}

export function signCloudflareUploadUrl(params: {
  key: string;
  contentType?: string;
  expiresInSec?: number;
  preferredProvider?: StorageProviderId;
}) {
  return signObjectUploadUrl(params);
}

export async function uploadBufferToCloudflareR2(params: {
  key: string;
  buffer: Buffer;
  contentType: string;
  preferredProvider?: StorageProviderId;
}): Promise<{
  uploaded: boolean;
  provider: StoredAssetProvider;
  key: string;
  publicUrl: string | null;
}> {
  return uploadBufferToActiveStorage(params);
}

export async function fetchFromCloudflareR2(
  key: string,
  providerHint?: string | null
): Promise<{ buffer: Buffer; contentType: string; provider?: StoredAssetProvider } | null> {
  return fetchFromObjectStorage(key, providerHint);
}

export async function deleteFromCloudflareR2(key: string, providerHint?: string | null): Promise<boolean> {
  return deleteFromObjectStorage(key, providerHint);
}

export function validateCreativeMediaSpecs(input: {
  mimeType: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  durationSec?: number;
  format: string;
}): { blockingErrors: string[]; recommendations: string[] } {
  const blockingErrors: string[] = [];
  const recommendations: string[] = [];

  if (input.mimeType && !isAllowedMediaMime(input.mimeType)) {
    blockingErrors.push(`Format de fichier non pris en charge : ${input.mimeType}.`);
  }

  if (input.mimeType?.startsWith('image/') && input.sizeBytes > 10 * 1024 * 1024) {
    blockingErrors.push('Image trop volumineuse (maximum 10 Mo).');
  }
  if (input.mimeType?.startsWith('video/') && input.sizeBytes > 50 * 1024 * 1024) {
    blockingErrors.push('Vidéo trop volumineuse (maximum 50 Mo pour les connexions mobiles).');
  }
  if (input.durationSec && input.format === 'story_status' && input.durationSec > 30) {
    blockingErrors.push('Une vidéo au format Story/Statut WhatsApp ne doit pas dépasser 30 secondes.');
  }
  if (input.width && input.height) {
    if (input.width < 480 || input.height < 480) {
      recommendations.push('Image inférieure à 480px : risque de flou sur téléphone moderne.');
    }
    if (input.format === 'story_status' && input.width > input.height) {
      recommendations.push('Format Story/Statut : un format vertical (comme un écran de téléphone) est fortement conseillé.');
    }
  }

  return { blockingErrors, recommendations };
}
