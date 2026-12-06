import { inflateSync, deflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import jpeg from 'jpeg-js';

export interface DecodedImageMetrics {
  format: 'png' | 'jpeg' | 'webp' | 'mp4' | 'unknown';
  magicBytesValid: boolean;
  width: number | null;
  height: number | null;
  dhashHex: string | null;
  sharpnessScore: number;
  tamperSoftwareDetected: string | null;
  aiMarkerDetected: string | null;
  osCaptureProfile: string;
  embeddedTimestampIso: string | null;
  embeddedWallClock: string | null;
  textChunks: Array<{ keyword: string; text: string }>;
  pixelsRgb: Uint8Array | null;
  channels: number;
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const AI_GENERATION_SIGNATURES = [
  'c2pa',
  'jumbf',
  'synthid',
  'trainedalgorithmicmedia',
  'generative fill',
  'firefly',
  'midjourney',
  'dall-e',
  'stable diffusion',
  'comfyui',
  'imagen',
  'openai',
];

const EXTENDED_EDITOR_SIGNATURES = [
  'photoshop',
  'adobe',
  'canva',
  'snapseed',
  'picsart',
  'gimp',
  'lightroom',
  'pixlr',
  'capcut',
  'inshot',
  'fotor',
  'remini',
  'facetune',
  'photoroom',
  'photopea',
  'pixelmator',
  'procreate',
  'affinity',
  'paint.net',
  'meitu',
  'kinemaster',
  'remove.bg',
];

// Precompute CRC32 table for valid PNG chunk writing
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function buildPngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function detectImageFormat(buf: Buffer): 'png' | 'jpeg' | 'webp' | 'mp4' | 'unknown' {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(PNG_SIG)) return 'png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  if (buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') return 'mp4';
  return 'unknown';
}

export function parseJpegDimensions(buf: Buffer): { width: number | null; height: number | null } {
  let offset = 2;
  while (offset + 8 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buf[offset + 1];
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      const height = buf.readUInt16BE(offset + 5);
      const width = buf.readUInt16BE(offset + 7);
      return { width, height };
    }
    if (marker === 0xd9 || marker === 0xda) break;
    const segLen = buf.readUInt16BE(offset + 2);
    if (segLen < 2) break;
    offset += 2 + segLen;
  }
  return { width: null, height: null };
}

export function decodePngRaw(buf: Buffer): {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  channels: number;
  pixels: Uint8Array;
  textChunks: Array<{ keyword: string; text: string }>;
  chunks: Array<{ type: string; data: Buffer }>;
} | null {
  if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG_SIG)) return null;

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 2;
  const idatParts: Buffer[] = [];
  const textChunks: Array<{ keyword: string; text: string }> = [];
  const chunks: Array<{ type: string; data: Buffer }> = [];

  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    if (offset + 12 + length > buf.length) break;
    const data = buf.subarray(offset + 8, offset + 8 + length);
    chunks.push({ type, data });

    if (type === 'IHDR' && data.length >= 13) {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatParts.push(data);
    } else if (type === 'tEXt') {
      const nul = data.indexOf(0);
      if (nul > 0) {
        textChunks.push({
          keyword: data.subarray(0, nul).toString('latin1'),
          text: data.subarray(nul + 1).toString('utf8'),
        });
      }
    } else if (type === 'iTXt') {
      const nul = data.indexOf(0);
      if (nul > 0) {
        textChunks.push({
          keyword: data.subarray(0, nul).toString('latin1'),
          text: data.subarray(nul + 1).toString('utf8').replace(/\0/g, ' '),
        });
      }
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }

  if (!width || !height || width > 6000 || height > 6000 || idatParts.length === 0) {
    return null;
  }

  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : colorType === 0 ? 1 : 0;
  if (channels === 0 || bitDepth !== 8) {
    return null;
  }

  let rawDecompressed: Buffer;
  try {
    rawDecompressed = inflateSync(Buffer.concat(idatParts));
  } catch {
    return null;
  }

  const stride = width * channels;
  const expectedLen = (stride + 1) * height;
  if (rawDecompressed.length < expectedLen) return null;

  const pixels = new Uint8Array(width * height * channels);

  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const filter = rawDecompressed[rowStart];
    const outRow = y * stride;
    const prevRow = (y - 1) * stride;

    for (let x = 0; x < stride; x++) {
      const raw = rawDecompressed[rowStart + 1 + x];
      const left = x >= channels ? pixels[outRow + x - channels] : 0;
      const up = y > 0 ? pixels[prevRow + x] : 0;
      const upLeft = y > 0 && x >= channels ? pixels[prevRow + x - channels] : 0;

      let val = raw;
      if (filter === 1) val = (raw + left) & 0xff;
      else if (filter === 2) val = (raw + up) & 0xff;
      else if (filter === 3) val = (raw + Math.floor((left + up) / 2)) & 0xff;
      else if (filter === 4) val = (raw + paethPredictor(left, up, upLeft)) & 0xff;
      pixels[outRow + x] = val;
    }
  }

  return { width, height, bitDepth, colorType, channels, pixels, textChunks, chunks };
}

export function encodePngRgb(
  width: number,
  height: number,
  pixels: Uint8Array,
  channels: 3 | 4 = 3,
  extraText?: Array<{ keyword: string; text: string }>
): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bitDepth
  ihdr[9] = channels === 4 ? 6 : 2; // RGB or RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * channels;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOffset = y * (stride + 1);
    raw[rowOffset] = 0; // filter None for speed & exact LSB preservation
    raw.set(pixels.subarray(y * stride, (y + 1) * stride), rowOffset + 1);
  }
  const compressed = deflateSync(raw, { level: 6 });

  const outChunks: Buffer[] = [PNG_SIG, buildPngChunk('IHDR', ihdr)];
  if (extraText && extraText.length > 0) {
    for (const tc of extraText) {
      const payload = Buffer.concat([Buffer.from(tc.keyword, 'latin1'), Buffer.from([0]), Buffer.from(tc.text, 'utf8')]);
      outChunks.push(buildPngChunk('tEXt', payload));
    }
  }
  outChunks.push(buildPngChunk('IDAT', compressed));
  outChunks.push(buildPngChunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(outChunks);
}

export function computePerceptualDhash(width: number, height: number, pixels: Uint8Array, channels: number): string {
  // Resize into 9x8 grayscale grid for 64-bit difference hash (dHash)
  const cols = 9;
  const rows = 8;
  const gray = new Float64Array(cols * rows);

  for (let gy = 0; gy < rows; gy++) {
    const sy = Math.min(height - 1, Math.floor(((gy + 0.5) * height) / rows));
    for (let gx = 0; gx < cols; gx++) {
      const sx = Math.min(width - 1, Math.floor(((gx + 0.5) * width) / cols));
      const idx = (sy * width + sx) * channels;
      const r = pixels[idx] ?? 0;
      const g = channels >= 3 ? pixels[idx + 1] ?? r : r;
      const b = channels >= 3 ? pixels[idx + 2] ?? r : r;
      gray[gy * cols + gx] = 0.299 * r + 0.587 * g + 0.114 * b;
    }
  }

  let bits = 0n;
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < 8; gx++) {
      const left = gray[gy * cols + gx];
      const right = gray[gy * cols + gx + 1];
      bits = (bits << 1n) | (left > right ? 1n : 0n);
    }
  }
  return bits.toString(16).padStart(16, '0');
}

export function dhashSimilarity(hexA: string | null | undefined, hexB: string | null | undefined): number {
  if (!hexA || !hexB || hexA.length !== 16 || hexB.length !== 16) return 0;
  try {
    let xor = BigInt(`0x${hexA}`) ^ BigInt(`0x${hexB}`);
    let diff = 0;
    while (xor > 0n) {
      diff += Number(xor & 1n);
      xor >>= 1n;
    }
    return Number((1 - diff / 64).toFixed(3));
  } catch {
    return 0;
  }
}

export function computeLaplacianSharpness(width: number, height: number, pixels: Uint8Array, channels: number): number {
  if (width < 8 || height < 8) return 0;
  // Subsample up to 160px grid for fast O(1) ms execution in Node
  const stepX = Math.max(1, Math.floor(width / 160));
  const stepY = Math.max(1, Math.floor(height / 160));

  const lumAt = (x: number, y: number): number => {
    const idx = (y * width + x) * channels;
    const r = pixels[idx] ?? 0;
    const g = channels >= 3 ? pixels[idx + 1] ?? r : r;
    const b = channels >= 3 ? pixels[idx + 2] ?? r : r;
    return 0.299 * r + 0.587 * g + 0.114 * b;
  };

  let sum = 0;
  let sumSq = 0;
  let count = 0;

  for (let y = stepY; y < height - stepY; y += stepY) {
    for (let x = stepX; x < width - stepX; x += stepX) {
      const lap =
        4 * lumAt(x, y) -
        lumAt(x - stepX, y) -
        lumAt(x + stepX, y) -
        lumAt(x, y - stepY) -
        lumAt(x, y + stepY);
      sum += lap;
      sumSq += lap * lap;
      count += 1;
    }
  }
  if (count === 0) return 0;
  const mean = sum / count;
  const variance = Math.max(0, sumSq / count - mean * mean);
  // Normalize log-variance cleanly onto 0..100 scale
  return Number(Math.min(100, Math.max(0, Math.log10(1 + variance) * 26)).toFixed(1));
}

export function scanBufferForTamperTags(
  buf: Buffer,
  blacklist: string[],
  textChunks: Array<{ keyword: string; text: string }> = []
): string | null {
  const headerSlice = buf.subarray(0, Math.min(buf.length, 131072)).toString('latin1').toLowerCase();
  const tailSlice =
    buf.length > 131072 ? buf.subarray(Math.max(0, buf.length - 65536)).toString('latin1').toLowerCase() : '';
  const chunkText = textChunks.map((t) => `${t.keyword}:${t.text}`).join(' ').toLowerCase();
  const combined = `${chunkText} ${headerSlice} ${tailSlice}`;

  const mergedBlacklist = Array.from(new Set([...blacklist, ...EXTENDED_EDITOR_SIGNATURES]));
  for (const rawTool of mergedBlacklist) {
    const tool = rawTool.trim().toLowerCase();
    if (!tool) continue;
    if (combined.includes(tool)) {
      return tool;
    }
  }
  return null;
}

export function scanBufferForAiMarkers(
  buf: Buffer,
  textChunks: Array<{ keyword: string; text: string }> = []
): string | null {
  const headerSlice = buf.subarray(0, Math.min(buf.length, 131072)).toString('latin1').toLowerCase();
  const tailSlice =
    buf.length > 131072 ? buf.subarray(Math.max(0, buf.length - 65536)).toString('latin1').toLowerCase() : '';
  const chunkText = textChunks.map((t) => `${t.keyword}:${t.text}`).join(' ').toLowerCase();
  const combined = `${chunkText} ${headerSlice} ${tailSlice}`;

  for (const sig of AI_GENERATION_SIGNATURES) {
    if (combined.includes(sig)) {
      return sig;
    }
  }
  return null;
}

export function extractEmbeddedTimestamps(
  buf: Buffer,
  pngChunks: Array<{ type: string; data: Buffer }> = [],
  textChunks: Array<{ keyword: string; text: string }> = []
): { embeddedTimestampIso: string | null; embeddedWallClock: string | null } {
  let embeddedTimestampIso: string | null = null;
  let embeddedWallClock: string | null = null;

  // 1. Check PNG tIME chunk (UTC)
  for (const ch of pngChunks) {
    if (ch.type === 'tIME' && ch.data.length === 7) {
      const year = ch.data.readUInt16BE(0);
      const month = ch.data[2];
      const day = ch.data[3];
      const hour = ch.data[4];
      const minute = ch.data[5];
      const second = ch.data[6];
      if (
        year >= 2020 &&
        year <= 2100 &&
        month >= 1 &&
        month <= 12 &&
        day >= 1 &&
        day <= 31 &&
        hour <= 23 &&
        minute <= 59 &&
        second <= 59
      ) {
        embeddedTimestampIso = new Date(Date.UTC(year, month - 1, day, hour, minute, second)).toISOString();
        break;
      }
    }
  }

  // 2. Check PNG text chunks with date/creation keywords
  if (!embeddedTimestampIso) {
    for (const tc of textChunks) {
      const kw = tc.keyword.trim().toLowerCase();
      if (['creation time', 'date:create', 'date:modify', 'timestamp'].includes(kw)) {
        const raw = tc.text.trim();
        if (/(?:z|[+-]\d{2}:?\d{2})$/i.test(raw)) {
          const parsed = Date.parse(raw);
          if (Number.isFinite(parsed)) {
            embeddedTimestampIso = new Date(parsed).toISOString();
            break;
          }
        }
        const exifLike = raw.match(/^(20\d{2})[:-](0[1-9]|1[0-2])[:-](0[1-9]|[12]\d|3[01])[T ](\d{2}):(\d{2}):(\d{2})/);
        if (exifLike) {
          embeddedWallClock = `${exifLike[1]}-${exifLike[2]}-${exifLike[3]}T${exifLike[4]}:${exifLike[5]}:${exifLike[6]}`;
        }
      }
    }
  }

  // 3. Scan JPEG/container EXIF ASCII timestamps (YYYY:MM:DD HH:MM:SS)
  if (!embeddedTimestampIso && !embeddedWallClock) {
    const headerSlice = buf.subarray(0, Math.min(buf.length, 131072)).toString('latin1');
    const exifMatch = headerSlice.match(
      /(20\d{2}):(0[1-9]|1[0-2]):(0[1-9]|[12]\d|3[01]) ([01]\d|2[0-3]):([0-5]\d):([0-5]\d)/
    );
    if (exifMatch) {
      embeddedWallClock = `${exifMatch[1]}-${exifMatch[2]}-${exifMatch[3]}T${exifMatch[4]}:${exifMatch[5]}:${exifMatch[6]}`;
    }
  }

  return { embeddedTimestampIso, embeddedWallClock };
}

export function analyzeImageBufferZeroCost(
  buf: Buffer,
  blacklist: string[],
  declaredFileName?: string
): DecodedImageMetrics {
  const format = detectImageFormat(buf);
  if (format === 'png') {
    const decoded = decodePngRaw(buf);
    const tamper = scanBufferForTamperTags(buf, blacklist, decoded?.textChunks || []);
    const aiMarker = scanBufferForAiMarkers(buf, decoded?.textChunks || []);
    const timestamps = extractEmbeddedTimestamps(buf, decoded?.chunks || [], decoded?.textChunks || []);
    const isLikelyMobileRes =
      decoded && decoded.width >= 320 && decoded.height >= 500 && decoded.height > decoded.width;
    const osProfile = tamper || aiMarker
      ? 'edited_software_detected'
      : declaredFileName?.toLowerCase().includes('screenshot') || isLikelyMobileRes
      ? 'native_mobile_screenshot'
      : 'android_mediaprojection_png';

    if (decoded) {
      return {
        format: 'png',
        magicBytesValid: true,
        width: decoded.width,
        height: decoded.height,
        dhashHex: computePerceptualDhash(decoded.width, decoded.height, decoded.pixels, decoded.channels),
        sharpnessScore: computeLaplacianSharpness(decoded.width, decoded.height, decoded.pixels, decoded.channels),
        tamperSoftwareDetected: tamper,
        aiMarkerDetected: aiMarker,
        osCaptureProfile: osProfile,
        embeddedTimestampIso: timestamps.embeddedTimestampIso,
        embeddedWallClock: timestamps.embeddedWallClock,
        textChunks: decoded.textChunks,
        pixelsRgb: decoded.pixels,
        channels: decoded.channels,
      };
    }

    return {
      format: 'png',
      magicBytesValid: true,
      width: null,
      height: null,
      dhashHex: createHash('sha256').update(buf).digest('hex').slice(0, 16),
      sharpnessScore: 45,
      tamperSoftwareDetected: tamper,
      aiMarkerDetected: aiMarker,
      osCaptureProfile: osProfile,
      embeddedTimestampIso: timestamps.embeddedTimestampIso,
      embeddedWallClock: timestamps.embeddedWallClock,
      textChunks: [],
      pixelsRgb: null,
      channels: 3,
    };
  }

  if (format === 'jpeg') {
    const dims = parseJpegDimensions(buf);
    const tamper = scanBufferForTamperTags(buf, blacklist);
    const aiMarker = scanBufferForAiMarkers(buf);
    const timestamps = extractEmbeddedTimestamps(buf);

    try {
      const decodedJpeg = jpeg.decode(buf, { useTArray: true });
      if (decodedJpeg && decodedJpeg.width > 0 && decodedJpeg.height > 0 && decodedJpeg.data?.length) {
        const rgba = decodedJpeg.data;
        const w = decodedJpeg.width;
        const h = decodedJpeg.height;
        const osProfile = tamper || aiMarker ? 'edited_software_detected' : 'native_mobile_screenshot';
        return {
          format: 'jpeg',
          magicBytesValid: true,
          width: w,
          height: h,
          dhashHex: computePerceptualDhash(w, h, rgba, 4),
          sharpnessScore: computeLaplacianSharpness(w, h, rgba, 4),
          tamperSoftwareDetected: tamper,
          aiMarkerDetected: aiMarker,
          osCaptureProfile: osProfile,
          embeddedTimestampIso: timestamps.embeddedTimestampIso,
          embeddedWallClock: timestamps.embeddedWallClock,
          textChunks: [],
          pixelsRgb: rgba,
          channels: 4,
        };
      }
    } catch {
      // Fallback safely to header metadata if malformed JPEG bitstream
    }

    return {
      format: 'jpeg',
      magicBytesValid: true,
      width: dims.width,
      height: dims.height,
      dhashHex: createHash('sha256').update(buf.subarray(0, Math.min(buf.length, 8192))).digest('hex').slice(0, 16),
      sharpnessScore: 52,
      tamperSoftwareDetected: tamper,
      aiMarkerDetected: aiMarker,
      osCaptureProfile: tamper || aiMarker ? 'edited_software_detected' : 'native_mobile_screenshot',
      embeddedTimestampIso: timestamps.embeddedTimestampIso,
      embeddedWallClock: timestamps.embeddedWallClock,
      textChunks: [],
      pixelsRgb: null,
      channels: 3,
    };
  }

  if (format === 'webp' || format === 'mp4') {
    const tamper = scanBufferForTamperTags(buf, blacklist);
    const aiMarker = scanBufferForAiMarkers(buf);
    const timestamps = extractEmbeddedTimestamps(buf);
    return {
      format,
      magicBytesValid: true,
      width: null,
      height: null,
      dhashHex: createHash('sha256').update(buf.subarray(0, Math.min(buf.length, 8192))).digest('hex').slice(0, 16),
      sharpnessScore: 58,
      tamperSoftwareDetected: tamper,
      aiMarkerDetected: aiMarker,
      osCaptureProfile: tamper || aiMarker ? 'edited_software_detected' : format === 'mp4' ? 'android_mediaprojection_png' : 'native_mobile_screenshot',
      embeddedTimestampIso: timestamps.embeddedTimestampIso,
      embeddedWallClock: timestamps.embeddedWallClock,
      textChunks: [],
      pixelsRgb: null,
      channels: 3,
    };
  }

  return {
    format: 'unknown',
    magicBytesValid: false,
    width: null,
    height: null,
    dhashHex: null,
    sharpnessScore: 0,
    tamperSoftwareDetected: null,
    aiMarkerDetected: null,
    osCaptureProfile: 'unverified_binary',
    embeddedTimestampIso: null,
    embeddedWallClock: null,
    textChunks: [],
    pixelsRgb: null,
    channels: 3,
  };
}
