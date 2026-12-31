import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

const execFileAsync = promisify(execFile);

const FFMPEG_BIN = process.env.FFMPEG_PATH?.trim() || 'ffmpeg';
const CONVERT_BIN = process.env.IMAGEMAGICK_CONVERT_PATH?.trim() || 'convert';
const GS_BIN = process.env.GHOSTSCRIPT_PATH?.trim() || 'gs';
const SUBPROCESS_TIMEOUT_MS = 60_000;
const MAX_EXEC_BUFFER = 8 * 1024 * 1024;

export type MediaResourceType = 'image' | 'video' | 'audio' | 'document';

export interface MediaOptimizationResult {
  buffer: Buffer;
  mimeType: string;
  extension: string;
  resourceType: MediaResourceType;
  originalBytes: number;
  compressedBytes: number;
  compressed: boolean;
  savedPercent: number;
  codec: string;
}

export interface ImageCompressionOptions {
  quality?: number;
  maxWidth?: number;
  targetFormat?: 'webp' | 'jpeg' | 'keep';
  forceOutput?: boolean;
}

export interface AudioCompressionOptions {
  bitrateKbps?: number;
  format?: 'aac' | 'mp3' | 'opus';
  forceOutput?: boolean;
}

export interface VideoCompressionOptions {
  crf?: number;
  maxWidth?: number;
  audioBitrateKbps?: number;
  forceOutput?: boolean;
}

export interface PdfCompressionOptions {
  profile?: 'screen' | 'ebook' | 'printer';
}

export function inferMediaResourceType(mimeType: string, explicitType?: string): MediaResourceType {
  const m = String(mimeType || '').toLowerCase().split(';')[0].trim();
  if (m.startsWith('video/') || explicitType === 'video') return 'video';
  if (m.startsWith('audio/') || explicitType === 'audio') return 'audio';
  if (
    explicitType === 'document' ||
    m === 'application/pdf' ||
    m === 'application/msword' ||
    m.startsWith('application/vnd.') ||
    m.startsWith('text/') ||
    m === 'application/json' ||
    m === 'application/csv'
  ) {
    return 'document';
  }
  return 'image';
}

function extensionForMime(mimeType: string): string {
  const m = mimeType.toLowerCase().split(';')[0].trim();
  switch (m) {
    case 'image/webp':
      return 'webp';
    case 'image/png':
      return 'png';
    case 'image/gif':
      return 'gif';
    case 'image/avif':
      return 'avif';
    case 'image/jpeg':
    case 'image/jpg':
      return 'jpg';
    case 'video/webm':
      return 'webm';
    case 'video/quicktime':
      return 'mov';
    case 'video/mp4':
    case 'video/x-m4v':
      return 'mp4';
    case 'audio/mpeg':
    case 'audio/mp3':
      return 'mp3';
    case 'audio/ogg':
      return 'ogg';
    case 'audio/webm':
      return 'webm';
    case 'audio/wav':
    case 'audio/x-wav':
      return 'wav';
    case 'audio/flac':
    case 'audio/x-flac':
      return 'flac';
    case 'audio/aac':
      return 'aac';
    case 'audio/mp4':
    case 'audio/x-m4a':
    case 'audio/m4a':
      return 'm4a';
    case 'application/pdf':
      return 'pdf';
    case 'application/msword':
      return 'doc';
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
      return 'docx';
    case 'application/vnd.ms-excel':
      return 'xls';
    case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
      return 'xlsx';
    case 'text/csv':
    case 'application/csv':
      return 'csv';
    case 'text/markdown':
      return 'md';
    case 'text/plain':
      return 'txt';
    case 'application/json':
      return 'json';
    default:
      return 'bin';
  }
}

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function computeSavedPercent(originalBytes: number, finalBytes: number): number {
  if (originalBytes <= 0 || finalBytes >= originalBytes) return 0;
  return Math.max(1, Math.round(((originalBytes - finalBytes) / originalBytes) * 100));
}

function createTempJobDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'whatsads-media-'));
}

function cleanupTempJobDir(dir: string): void {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // ignore temp cleanup failure
  }
}

/**
 * Compresse au maximum les photos/images (WebP ou JPEG/PNG optimisé) tout en conservant
 * la netteté visuelle et les profils d'orientation.
 */
export async function compressImageBuffer(
  inputBuffer: Buffer,
  mimeType: string,
  opts: ImageCompressionOptions = {}
): Promise<MediaOptimizationResult> {
  const normalizedMime = String(mimeType || 'image/jpeg').toLowerCase().split(';')[0].trim();
  const originalBytes = inputBuffer.byteLength;
  const origExt = extensionForMime(normalizedMime);

  // Préserver SVG ou GIF animés sans perte de vecteurs/animation
  if (normalizedMime === 'image/svg+xml' || normalizedMime === 'image/gif') {
    return {
      buffer: inputBuffer,
      mimeType: normalizedMime,
      extension: origExt,
      resourceType: 'image',
      originalBytes,
      compressedBytes: originalBytes,
      compressed: false,
      savedPercent: 0,
      codec: origExt,
    };
  }

  const maxWidth = clamp(Number(opts.maxWidth ?? 1280), 320, 2400);
  const targetFormat = opts.targetFormat ?? 'webp';
  let outExt = origExt;
  let outMime = normalizedMime;

  if (targetFormat === 'webp') {
    outExt = 'webp';
    outMime = 'image/webp';
  } else if (targetFormat === 'jpeg') {
    outExt = 'jpg';
    outMime = 'image/jpeg';
  } else {
    // 'keep': conserver l'extension et le format d'origine
    if (!['jpg', 'png', 'webp', 'avif'].includes(origExt)) {
      outExt = 'jpg';
      outMime = 'image/jpeg';
    }
  }

  const defaultQuality = outExt === 'webp' ? 74 : outExt === 'png' ? 86 : 78;
  const quality = clamp(Number(opts.quality ?? defaultQuality), 35, 95);

  // Fast path: 100% in-memory Sharp processing (zero /tmp disk writes, zero subprocess spawn)
  try {
    let pipe = sharp(inputBuffer)
      .rotate()
      .resize({
        width: maxWidth,
        height: maxWidth,
        fit: 'inside',
        withoutEnlargement: true,
      });

    if (outExt === 'webp') {
      pipe = pipe.webp({ quality, effort: 4, alphaQuality: 85 });
    } else if (outExt === 'jpg') {
      pipe = pipe.jpeg({ quality, mozjpeg: true, progressive: true });
    } else if (outExt === 'png') {
      pipe = pipe.png({ compressionLevel: 9, palette: false, adaptiveFiltering: true });
    } else if (outExt === 'avif') {
      pipe = pipe.avif({ quality: clamp(quality - 12, 30, 85), effort: 4 });
    } else {
      pipe = pipe.webp({ quality, effort: 4 });
    }

    const sharpBuf = await pipe.toBuffer();
    if (sharpBuf.byteLength > 0) {
      if (!opts.forceOutput && sharpBuf.byteLength >= originalBytes) {
        return {
          buffer: inputBuffer,
          mimeType: normalizedMime,
          extension: origExt,
          resourceType: 'image',
          originalBytes,
          compressedBytes: originalBytes,
          compressed: false,
          savedPercent: 0,
          codec: origExt,
        };
      }
      return {
        buffer: sharpBuf,
        mimeType: outMime,
        extension: outExt,
        resourceType: 'image',
        originalBytes,
        compressedBytes: sharpBuf.byteLength,
        compressed: sharpBuf.byteLength < originalBytes,
        savedPercent: computeSavedPercent(originalBytes, sharpBuf.byteLength),
        codec: `sharp_${outExt}`,
      };
    }
  } catch {
    // Fall back to ImageMagick subprocess if Sharp rejects an exotic input format
  }

  const tmpDir = createTempJobDir();
  try {
    const inFile = path.join(tmpDir, `input.${origExt === 'bin' ? 'img' : origExt}`);
    const outFile = path.join(tmpDir, `output.${outExt}`);
    fs.writeFileSync(inFile, inputBuffer);

    const args: string[] = [
      inFile,
      '-auto-orient',
      '-strip',
      '-resize',
      `${maxWidth}x${maxWidth}>`,
    ];

    if (outExt === 'webp') {
      args.push('-quality', String(quality), '-define', 'webp:method=6', '-define', 'webp:alpha-quality=85');
    } else if (outExt === 'jpg') {
      args.push('-sampling-factor', '4:2:0', '-interlace', 'Plane', '-quality', String(quality));
    } else if (outExt === 'png') {
      args.push('-define', 'png:compression-level=9', '-define', 'png:compression-strategy=1');
    } else {
      args.push('-quality', String(quality));
    }

    args.push(outFile);

    await execFileAsync(CONVERT_BIN, args, {
      timeout: SUBPROCESS_TIMEOUT_MS,
      maxBuffer: MAX_EXEC_BUFFER,
    });

    if (!fs.existsSync(outFile)) {
      throw new Error('ImageMagick n’a produit aucun fichier.');
    }

    const outBuffer = fs.readFileSync(outFile);
    const shouldKeepOriginal =
      !opts.forceOutput && outBuffer.byteLength >= originalBytes && (targetFormat === 'keep' || outMime === normalizedMime);

    if (outBuffer.byteLength === 0 || shouldKeepOriginal) {
      return {
        buffer: inputBuffer,
        mimeType: normalizedMime,
        extension: origExt,
        resourceType: 'image',
        originalBytes,
        compressedBytes: originalBytes,
        compressed: false,
        savedPercent: 0,
        codec: origExt,
      };
    }

    // Even when converting format (e.g. JPEG -> WebP), only swap if smaller or explicitly forced
    if (!opts.forceOutput && outBuffer.byteLength >= originalBytes) {
      return {
        buffer: inputBuffer,
        mimeType: normalizedMime,
        extension: origExt,
        resourceType: 'image',
        originalBytes,
        compressedBytes: originalBytes,
        compressed: false,
        savedPercent: 0,
        codec: origExt,
      };
    }

    return {
      buffer: outBuffer,
      mimeType: outMime,
      extension: outExt,
      resourceType: 'image',
      originalBytes,
      compressedBytes: outBuffer.byteLength,
      compressed: outBuffer.byteLength < originalBytes,
      savedPercent: computeSavedPercent(originalBytes, outBuffer.byteLength),
      codec: `imagemagick_${outExt}`,
    };
  } catch {
    return {
      buffer: inputBuffer,
      mimeType: normalizedMime,
      extension: origExt,
      resourceType: 'image',
      originalBytes,
      compressedBytes: originalBytes,
      compressed: false,
      savedPercent: 0,
      codec: origExt,
    };
  } finally {
    cleanupTempJobDir(tmpDir);
  }
}

/**
 * Compresse les pistes audio et musiques (WAV, FLAC, M4A, MP3, OGG, AAC)
 * via FFmpeg en AAC 96 kbps (ou MP3/Opus) avec qualité musicale nette.
 */
export async function compressAudioBuffer(
  inputBuffer: Buffer,
  mimeType: string,
  opts: AudioCompressionOptions = {}
): Promise<MediaOptimizationResult> {
  const normalizedMime = String(mimeType || 'audio/mpeg').toLowerCase().split(';')[0].trim();
  const originalBytes = inputBuffer.byteLength;
  const origExt = extensionForMime(normalizedMime);
  const bitrateKbps = clamp(Number(opts.bitrateKbps ?? 96), 40, 192);
  const format = opts.format ?? 'aac';

  const outSpec =
    format === 'mp3'
      ? { ext: 'mp3', mime: 'audio/mpeg', codecArgs: ['-c:a', 'libmp3lame', '-b:a', `${bitrateKbps}k`, '-ar', '44100'] }
      : format === 'opus'
      ? { ext: 'ogg', mime: 'audio/ogg', codecArgs: ['-c:a', 'libopus', '-b:a', `${Math.min(bitrateKbps, 96)}k`] }
      : {
          ext: 'm4a',
          mime: 'audio/mp4',
          codecArgs: ['-c:a', 'aac', '-b:a', `${bitrateKbps}k`, '-ar', '44100', '-movflags', '+faststart'],
        };

  const tmpDir = createTempJobDir();
  try {
    const inFile = path.join(tmpDir, `input.${origExt === 'bin' ? 'audio' : origExt}`);
    const outFile = path.join(tmpDir, `output.${outSpec.ext}`);
    fs.writeFileSync(inFile, inputBuffer);

    const args = ['-y', '-hide_banner', '-loglevel', 'error', '-i', inFile, '-vn', '-map_metadata', '-1', ...outSpec.codecArgs, outFile];

    await execFileAsync(FFMPEG_BIN, args, {
      timeout: SUBPROCESS_TIMEOUT_MS,
      maxBuffer: MAX_EXEC_BUFFER,
    });

    if (!fs.existsSync(outFile)) {
      throw new Error('FFmpeg n’a produit aucun fichier audio.');
    }

    const outBuffer = fs.readFileSync(outFile);
    if (outBuffer.byteLength === 0 || (!opts.forceOutput && outBuffer.byteLength >= originalBytes)) {
      return {
        buffer: inputBuffer,
        mimeType: normalizedMime,
        extension: origExt,
        resourceType: 'audio',
        originalBytes,
        compressedBytes: originalBytes,
        compressed: false,
        savedPercent: 0,
        codec: origExt,
      };
    }

    return {
      buffer: outBuffer,
      mimeType: outSpec.mime,
      extension: outSpec.ext,
      resourceType: 'audio',
      originalBytes,
      compressedBytes: outBuffer.byteLength,
      compressed: outBuffer.byteLength < originalBytes,
      savedPercent: computeSavedPercent(originalBytes, outBuffer.byteLength),
      codec: `ffmpeg_${format}_${bitrateKbps}k`,
    };
  } catch {
    return {
      buffer: inputBuffer,
      mimeType: normalizedMime,
      extension: origExt,
      resourceType: 'audio',
      originalBytes,
      compressedBytes: originalBytes,
      compressed: false,
      savedPercent: 0,
      codec: origExt,
    };
  } finally {
    cleanupTempJobDir(tmpDir);
  }
}

/**
 * Compresse au maximum les vidéos (H.264 MP4 faststart + AAC 96k) avec contrôle CRF & résolution
 * tout en préservant une image fluide et propre sur mobile/WhatsApp.
 */
export async function compressVideoBuffer(
  inputBuffer: Buffer,
  mimeType: string,
  opts: VideoCompressionOptions = {}
): Promise<MediaOptimizationResult> {
  const normalizedMime = String(mimeType || 'video/mp4').toLowerCase().split(';')[0].trim();
  const originalBytes = inputBuffer.byteLength;
  const origExt = extensionForMime(normalizedMime);

  const crf = clamp(Number(opts.crf ?? 28), 20, 36);
  const maxWidth = clamp(Number(opts.maxWidth ?? 720), 360, 1920);
  const audioBitrateKbps = clamp(Number(opts.audioBitrateKbps ?? 96), 48, 160);

  const tmpDir = createTempJobDir();
  try {
    const inFile = path.join(tmpDir, `input.${origExt === 'bin' ? 'mp4' : origExt}`);
    const outFile = path.join(tmpDir, 'output.mp4');
    fs.writeFileSync(inFile, inputBuffer);

    const scaleFilter = `scale='min(${maxWidth},iw)':'min(${maxWidth},ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2`;
    const args = [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      inFile,
      '-map',
      '0:v:0',
      '-map',
      '0:a?',
      '-map_metadata',
      '-1',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      String(crf),
      '-pix_fmt',
      'yuv420p',
      '-vf',
      scaleFilter,
      '-movflags',
      '+faststart',
      '-c:a',
      'aac',
      '-b:a',
      `${audioBitrateKbps}k`,
      outFile,
    ];

    await execFileAsync(FFMPEG_BIN, args, {
      timeout: SUBPROCESS_TIMEOUT_MS,
      maxBuffer: MAX_EXEC_BUFFER,
    });

    if (!fs.existsSync(outFile)) {
      throw new Error('FFmpeg n’a produit aucune vidéo.');
    }

    const outBuffer = fs.readFileSync(outFile);
    if (outBuffer.byteLength === 0 || (!opts.forceOutput && outBuffer.byteLength >= originalBytes)) {
      return {
        buffer: inputBuffer,
        mimeType: normalizedMime,
        extension: origExt,
        resourceType: 'video',
        originalBytes,
        compressedBytes: originalBytes,
        compressed: false,
        savedPercent: 0,
        codec: origExt,
      };
    }

    return {
      buffer: outBuffer,
      mimeType: 'video/mp4',
      extension: 'mp4',
      resourceType: 'video',
      originalBytes,
      compressedBytes: outBuffer.byteLength,
      compressed: outBuffer.byteLength < originalBytes,
      savedPercent: computeSavedPercent(originalBytes, outBuffer.byteLength),
      codec: `ffmpeg_h264_crf${crf}`,
    };
  } catch {
    return {
      buffer: inputBuffer,
      mimeType: normalizedMime,
      extension: origExt,
      resourceType: 'video',
      originalBytes,
      compressedBytes: originalBytes,
      compressed: false,
      savedPercent: 0,
      codec: origExt,
    };
  } finally {
    cleanupTempJobDir(tmpDir);
  }
}

/**
 * Compression sans perte PNG pour les variantes contenant un filigrane LSB fragile
 * (aucun redimensionnement, aucune perte de pixels).
 */
export async function compressPngLosslessForWatermark(
  inputBuffer: Buffer
): Promise<MediaOptimizationResult> {
  const originalBytes = inputBuffer.byteLength;
  try {
    const sharpPng = await sharp(inputBuffer)
      .png({ compressionLevel: 9, palette: false, adaptiveFiltering: true })
      .toBuffer();
    if (sharpPng.byteLength > 0 && sharpPng.byteLength < originalBytes) {
      return {
        buffer: sharpPng,
        mimeType: 'image/png',
        extension: 'png',
        resourceType: 'image',
        originalBytes,
        compressedBytes: sharpPng.byteLength,
        compressed: true,
        savedPercent: computeSavedPercent(originalBytes, sharpPng.byteLength),
        codec: 'sharp_png_lossless',
      };
    }
    if (sharpPng.byteLength > 0) {
      return {
        buffer: inputBuffer,
        mimeType: 'image/png',
        extension: 'png',
        resourceType: 'image',
        originalBytes,
        compressedBytes: originalBytes,
        compressed: false,
        savedPercent: 0,
        codec: 'png_original',
      };
    }
  } catch {
    // fallback to ImageMagick if needed
  }

  const tmpDir = createTempJobDir();
  try {
    const inFile = path.join(tmpDir, 'input.png');
    const outFile = path.join(tmpDir, 'output.png');
    fs.writeFileSync(inFile, inputBuffer);

    await execFileAsync(
      CONVERT_BIN,
      [
        inFile,
        '-define',
        'png:compression-level=9',
        '-define',
        'png:compression-strategy=1',
        outFile,
      ],
      {
        timeout: SUBPROCESS_TIMEOUT_MS,
        maxBuffer: MAX_EXEC_BUFFER,
      }
    );

    if (!fs.existsSync(outFile)) {
      throw new Error('ImageMagick n’a produit aucun PNG.');
    }
    const outBuffer = fs.readFileSync(outFile);
    if (outBuffer.byteLength === 0 || outBuffer.byteLength >= originalBytes) {
      return {
        buffer: inputBuffer,
        mimeType: 'image/png',
        extension: 'png',
        resourceType: 'image',
        originalBytes,
        compressedBytes: originalBytes,
        compressed: false,
        savedPercent: 0,
        codec: 'png_original',
      };
    }
    return {
      buffer: outBuffer,
      mimeType: 'image/png',
      extension: 'png',
      resourceType: 'image',
      originalBytes,
      compressedBytes: outBuffer.byteLength,
      compressed: true,
      savedPercent: computeSavedPercent(originalBytes, outBuffer.byteLength),
      codec: 'imagemagick_png_lossless',
    };
  } catch {
    return {
      buffer: inputBuffer,
      mimeType: 'image/png',
      extension: 'png',
      resourceType: 'image',
      originalBytes,
      compressedBytes: originalBytes,
      compressed: false,
      savedPercent: 0,
      codec: 'png_original',
    };
  } finally {
    cleanupTempJobDir(tmpDir);
  }
}

/**
 * Compresse automatiquement les fichiers PDF via Ghostscript (/ebook par défaut)
 * tout en préservant la lisibilité du texte et des graphiques.
 */
export async function compressPdfBuffer(
  inputBuffer: Buffer,
  opts: PdfCompressionOptions = {}
): Promise<MediaOptimizationResult> {
  const originalBytes = inputBuffer.byteLength;
  const profile = opts.profile ?? 'ebook';
  const tmpDir = createTempJobDir();
  try {
    const inFile = path.join(tmpDir, 'input.pdf');
    const outFile = path.join(tmpDir, 'output.pdf');
    fs.writeFileSync(inFile, inputBuffer);

    const args = [
      '-sDEVICE=pdfwrite',
      '-dCompatibilityLevel=1.4',
      `-dPDFSETTINGS=/${profile}`,
      '-dNOPAUSE',
      '-dQUIET',
      '-dBATCH',
      '-dDetectDuplicateImages=true',
      '-dCompressFonts=true',
      `-sOutputFile=${outFile}`,
      inFile,
    ];

    await execFileAsync(GS_BIN, args, {
      timeout: SUBPROCESS_TIMEOUT_MS,
      maxBuffer: MAX_EXEC_BUFFER,
    });

    if (!fs.existsSync(outFile)) {
      throw new Error('Ghostscript n’a produit aucun PDF.');
    }

    const outBuffer = fs.readFileSync(outFile);
    if (outBuffer.byteLength === 0 || outBuffer.byteLength >= originalBytes) {
      return {
        buffer: inputBuffer,
        mimeType: 'application/pdf',
        extension: 'pdf',
        resourceType: 'document',
        originalBytes,
        compressedBytes: originalBytes,
        compressed: false,
        savedPercent: 0,
        codec: 'pdf_original',
      };
    }

    return {
      buffer: outBuffer,
      mimeType: 'application/pdf',
      extension: 'pdf',
      resourceType: 'document',
      originalBytes,
      compressedBytes: outBuffer.byteLength,
      compressed: true,
      savedPercent: computeSavedPercent(originalBytes, outBuffer.byteLength),
      codec: `ghostscript_${profile}`,
    };
  } catch {
    return {
      buffer: inputBuffer,
      mimeType: 'application/pdf',
      extension: 'pdf',
      resourceType: 'document',
      originalBytes,
      compressedBytes: originalBytes,
      compressed: false,
      savedPercent: 0,
      codec: 'pdf_original',
    };
  } finally {
    cleanupTempJobDir(tmpDir);
  }
}

export async function optimizeMediaBufferBeforeCloudflare(params: {
  buffer: Buffer;
  mimeType: string;
  resourceType?: string;
  quality?: number;
  maxWidth?: number;
  crf?: number;
  audioBitrateKbps?: number;
  targetFormat?: 'webp' | 'jpeg' | 'keep' | 'mp4' | 'aac' | 'mp3' | 'opus';
  pdfProfile?: 'screen' | 'ebook' | 'printer';
  forceOutput?: boolean;
}): Promise<MediaOptimizationResult> {
  const normalizedMime = String(params.mimeType || '').toLowerCase().split(';')[0].trim();
  const kind = inferMediaResourceType(normalizedMime, params.resourceType);
  if (kind === 'document') {
    if (normalizedMime === 'application/pdf') {
      return compressPdfBuffer(params.buffer, { profile: params.pdfProfile });
    }
    const ext = extensionForMime(normalizedMime);
    return {
      buffer: params.buffer,
      mimeType: normalizedMime || 'application/octet-stream',
      extension: ext,
      resourceType: 'document',
      originalBytes: params.buffer.byteLength,
      compressedBytes: params.buffer.byteLength,
      compressed: false,
      savedPercent: 0,
      codec: ext,
    };
  }
  if (kind === 'video') {
    return compressVideoBuffer(params.buffer, params.mimeType, {
      crf: params.crf,
      maxWidth: params.maxWidth,
      audioBitrateKbps: params.audioBitrateKbps,
      forceOutput: params.forceOutput,
    });
  }
  if (kind === 'audio') {
    const audioFormat =
      params.targetFormat === 'mp3' || params.targetFormat === 'opus' || params.targetFormat === 'aac'
        ? params.targetFormat
        : 'aac';
    return compressAudioBuffer(params.buffer, params.mimeType, {
      bitrateKbps: params.audioBitrateKbps,
      format: audioFormat,
      forceOutput: params.forceOutput,
    });
  }
  const imgFormat =
    params.targetFormat === 'jpeg' || params.targetFormat === 'keep' || params.targetFormat === 'webp'
      ? params.targetFormat
      : 'webp';
  return compressImageBuffer(params.buffer, params.mimeType, {
    quality: params.quality,
    maxWidth: params.maxWidth,
    targetFormat: imgFormat,
    forceOutput: params.forceOutput,
  });
}
