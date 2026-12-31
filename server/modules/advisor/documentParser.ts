import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync, inflateSync } from 'node:zlib';

interface ZipEntry {
  name: string;
  compressionMethod: number;
  compressedData: Buffer;
}

/**
 * Pure Node built-in ZIP parser (uses node:zlib inflateRawSync).
 * Supports standard DOCX and XLSX OpenXML archives without external packages.
 */
function parseZipEntries(zipBuffer: Buffer): ZipEntry[] {
  const entries: ZipEntry[] = [];
  let offset = 0;

  while (offset + 30 <= zipBuffer.length) {
    const signature = zipBuffer.readUInt32LE(offset);
    if (signature !== 0x04034b50) {
      // If we hit Central Directory (0x02014b50) or End, stop scanning local headers
      break;
    }

    const flags = zipBuffer.readUInt16LE(offset + 6);
    const compressionMethod = zipBuffer.readUInt16LE(offset + 8);
    let compressedSize = zipBuffer.readUInt32LE(offset + 18);
    const fileNameLen = zipBuffer.readUInt16LE(offset + 26);
    const extraLen = zipBuffer.readUInt16LE(offset + 28);

    const nameStart = offset + 30;
    const nameEnd = nameStart + fileNameLen;
    if (nameEnd + extraLen > zipBuffer.length) break;

    const name = zipBuffer.subarray(nameStart, nameEnd).toString('utf8');
    const dataStart = nameEnd + extraLen;

    // Handle data descriptor bit (flag bit 3) when compressedSize is 0 in local header
    if ((flags & 0x08) !== 0 && compressedSize === 0) {
      const nextSig = zipBuffer.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]), dataStart);
      const cdSig = zipBuffer.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), dataStart);
      const bound = nextSig !== -1 && cdSig !== -1 ? Math.min(nextSig, cdSig) : Math.max(nextSig, cdSig);
      if (bound === -1) break;
      // Data descriptor can be 12 or 16 bytes before next header
      compressedSize = Math.max(0, bound - dataStart - 16);
      entries.push({
        name,
        compressionMethod,
        compressedData: zipBuffer.subarray(dataStart, dataStart + compressedSize),
      });
      offset = bound;
      continue;
    }

    const dataEnd = Math.min(zipBuffer.length, dataStart + compressedSize);
    entries.push({
      name,
      compressionMethod,
      compressedData: zipBuffer.subarray(dataStart, dataEnd),
    });
    offset = dataEnd;
  }

  // Fallback: scan Central Directory if local headers used data descriptors or offset misalignment
  if (entries.length === 0) {
    let cdOffset = zipBuffer.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    while (cdOffset !== -1 && cdOffset + 46 <= zipBuffer.length) {
      if (zipBuffer.readUInt32LE(cdOffset) !== 0x02014b50) break;
      const compressionMethod = zipBuffer.readUInt16LE(cdOffset + 10);
      const compressedSize = zipBuffer.readUInt32LE(cdOffset + 20);
      const fileNameLen = zipBuffer.readUInt16LE(cdOffset + 28);
      const extraLen = zipBuffer.readUInt16LE(cdOffset + 30);
      const commentLen = zipBuffer.readUInt16LE(cdOffset + 32);
      const localHeaderOffset = zipBuffer.readUInt32LE(cdOffset + 42);
      const name = zipBuffer.subarray(cdOffset + 46, cdOffset + 46 + fileNameLen).toString('utf8');

      if (localHeaderOffset + 30 <= zipBuffer.length && zipBuffer.readUInt32LE(localHeaderOffset) === 0x04034b50) {
        const lhNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
        const lhExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
        const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
        const dataEnd = Math.min(zipBuffer.length, dataStart + compressedSize);
        entries.push({
          name,
          compressionMethod,
          compressedData: zipBuffer.subarray(dataStart, dataEnd),
        });
      }

      cdOffset += 46 + fileNameLen + extraLen + commentLen;
    }
  }

  return entries;
}

function readZipEntryText(entry: ZipEntry): string {
  try {
    if (entry.compressionMethod === 0) {
      return entry.compressedData.toString('utf8');
    }
    if (entry.compressionMethod === 8) {
      return inflateRawSync(entry.compressedData).toString('utf8');
    }
  } catch {
    // ignore corrupt entry
  }
  return '';
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function extractXmlTagTexts(xml: string, tagName: string): string[] {
  const results: string[] = [];
  const regex = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'gi');
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xml)) !== null) {
    const cleaned = decodeXmlEntities(match[1].replace(/<[^>]+>/g, ' ')).trim();
    if (cleaned) results.push(cleaned);
  }
  return results;
}

export function extractTextFromDocxBuffer(buf: Buffer): string {
  const entries = parseZipEntries(buf);
  const parts: string[] = [];

  for (const entry of entries) {
    if (
      entry.name === 'word/document.xml' ||
      /^word\/(header|footer)\d*\.xml$/i.test(entry.name)
    ) {
      const xml = readZipEntryText(entry);
      if (!xml) continue;
      const paragraphs = xml.split(/<\/w:p>/i);
      for (const p of paragraphs) {
        const texts = extractXmlTagTexts(p, 'w:t');
        if (texts.length > 0) {
          parts.push(texts.join(''));
        }
      }
    }
  }

  if (parts.length > 0) {
    return parts.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  // Fallback for legacy binary .doc files: extract printable ASCII/Latin sequences
  const ascii = buf.toString('latin1').replace(/[^\x20-\x7E\xC0-\xFF\n\r\t]/g, ' ');
  return ascii.replace(/[ \t]{2,}/g, ' ').trim();
}

export function extractTextFromXlsxBuffer(buf: Buffer): string {
  const entries = parseZipEntries(buf);
  const sharedStrings: string[] = [];
  const rowsOut: string[] = [];

  const ssEntry = entries.find((e) => e.name === 'xl/sharedStrings.xml');
  if (ssEntry) {
    const ssXml = readZipEntryText(ssEntry);
    const siMatches = ssXml.split(/<\/si>/i);
    for (const si of siMatches) {
      const texts = extractXmlTagTexts(si, 't');
      if (texts.length > 0) {
        sharedStrings.push(texts.join(''));
      }
    }
  }

  const sheetEntries = entries
    .filter((e) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(e.name))
    .sort((a, b) => a.name.localeCompare(b.name));

  for (const sheet of sheetEntries) {
    const sheetXml = readZipEntryText(sheet);
    if (!sheetXml) continue;
    const rowBlocks = sheetXml.split(/<\/row>/i);
    for (const rb of rowBlocks) {
      const cellVals: string[] = [];
      const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/gi;
      let cm: RegExpExecArray | null;
      while ((cm = cellRegex.exec(rb)) !== null) {
        const attrs = cm[1] || '';
        const body = cm[2] || '';
        const isShared = /\bt=["']s["']/i.test(attrs);
        const inlineTexts = extractXmlTagTexts(body, 't');
        if (inlineTexts.length > 0) {
          cellVals.push(inlineTexts.join(' '));
          continue;
        }
        const vMatch = /<v[^>]*>([\s\S]*?)<\/v>/i.exec(body);
        if (vMatch) {
          const rawVal = vMatch[1].trim();
          if (isShared) {
            const idx = Number(rawVal);
            if (Number.isInteger(idx) && sharedStrings[idx] !== undefined) {
              cellVals.push(sharedStrings[idx]);
            }
          } else {
            cellVals.push(decodeXmlEntities(rawVal));
          }
        }
      }
      if (cellVals.length > 0) {
        rowsOut.push(cellVals.join(' | '));
      }
    }
  }

  if (rowsOut.length > 0) {
    return rowsOut.join('\n').trim();
  }
  return sharedStrings.join(' | ').trim();
}

function unescapePdfLiteral(raw: string): string {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\');
}

function extractPdfOperatorsText(content: string): string {
  const chunks: string[] = [];
  // Match Tj: (text) Tj
  const tjRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g;
  let m: RegExpExecArray | null;
  while ((m = tjRegex.exec(content)) !== null) {
    const val = unescapePdfLiteral(m[1]).trim();
    if (val) chunks.push(val);
  }
  // Match TJ arrays: [(a) -10 (b)] TJ
  const tjArrRegex = /\[([^\]]+)\]\s*TJ/g;
  while ((m = tjArrRegex.exec(content)) !== null) {
    const inner = m[1];
    const litRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
    let lm: RegExpExecArray | null;
    const parts: string[] = [];
    while ((lm = litRegex.exec(inner)) !== null) {
      parts.push(unescapePdfLiteral(lm[1]));
    }
    const joined = parts.join('').trim();
    if (joined) chunks.push(joined);
  }
  return chunks.join(' ');
}

function extractPdfViaGhostscript(buf: Buffer): string {
  let dir = '';
  try {
    dir = mkdtempSync(join(tmpdir(), 'wa-pdf-'));
    const inPath = join(dir, 'input.pdf');
    const outPath = join(dir, 'output.txt');
    writeFileSync(inPath, buf);
    execFileSync(
      'gs',
      [
        '-q',
        '-dNOPAUSE',
        '-dBATCH',
        '-dSAFER',
        '-sDEVICE=txtwrite',
        `-sOutputFile=${outPath}`,
        inPath,
      ],
      { timeout: 15_000, stdio: 'ignore' }
    );
    const text = readFileSync(outPath, 'utf8')
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    return text;
  } catch {
    return '';
  } finally {
    if (dir) {
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {}
    }
  }
}

export function extractTextFromPdfBuffer(buf: Buffer): string {
  // 1. Best accuracy: Ghostscript txtwrite handles modern CID fonts, ObjStm & ToUnicode CMaps
  const gsText = extractPdfViaGhostscript(buf);
  if (gsText.length >= 20) {
    return gsText.slice(0, 50_000);
  }

  // 2. Pure Node fallback: inflate FlateDecode streams & parse Tj/TJ operators
  const latin = buf.toString('latin1');
  const extractedParts: string[] = [];

  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let sm: RegExpExecArray | null;
  while ((sm = streamRegex.exec(latin)) !== null) {
    const rawStream = Buffer.from(sm[1], 'latin1');
    let textStream = '';
    try {
      textStream = inflateSync(rawStream).toString('latin1');
    } catch {
      try {
        textStream = inflateRawSync(rawStream).toString('latin1');
      } catch {
        textStream = sm[1];
      }
    }
    const opText = extractPdfOperatorsText(textStream);
    if (opText) extractedParts.push(opText);
  }

  const directOps = extractPdfOperatorsText(latin);
  if (directOps && extractedParts.length === 0) {
    extractedParts.push(directOps);
  }

  const combined = extractedParts.join('\n').replace(/\s{2,}/g, ' ').trim();
  if (combined.length >= 10) {
    return combined.slice(0, 50_000);
  }

  // If no readable text exists (e.g. scanned image PDF), return empty string instead of binary garbage
  return '';
}

export function extractDocumentTextFromBase64(filename: string, fileBase64: string): string {
  const rawBase64 = fileBase64.includes(',') ? fileBase64.slice(fileBase64.indexOf(',') + 1) : fileBase64;
  const buffer = Buffer.from(rawBase64, 'base64');
  const ext = filename.split('.').pop()?.toLowerCase() || '';

  if (ext === 'docx' || ext === 'doc') {
    return extractTextFromDocxBuffer(buffer);
  }
  if (ext === 'xlsx' || ext === 'xls') {
    return extractTextFromXlsxBuffer(buffer);
  }
  if (ext === 'pdf') {
    return extractTextFromPdfBuffer(buffer);
  }
  return buffer.toString('utf8').trim();
}
