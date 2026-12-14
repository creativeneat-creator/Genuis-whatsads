import type { Layer } from 'ag-psd';
import {
  classifyTextLayerRole,
  defaultQuadForBox,
  inferAspectRatioFromDimensions,
  sanitizeStudioEditableLayers,
  type StudioDecomposedSceneMeta,
  type StudioEditableLayer,
  type StudioSourceFormat,
} from '../types/studioLayers.ts';

export interface BrowserDecomposeResult {
  mode: 'ready_preview' | 'server_decompose';
  sourceFormat: StudioSourceFormat;
  originalBytes: number;
  optimizedBytes?: number;
  cleanPlateDataUrl: string;
  originalPreviewDataUrl?: string;
  payloadForServer?: string;
  needsServerFourPass?: boolean;
  sceneMeta?: StudioDecomposedSceneMeta;
  suggestedLabel: string;
}

function rgbColorObjToHex(color: unknown, fallback = '#ffffff'): string {
  if (!color || typeof color !== 'object') return fallback;
  const rec = color as Record<string, unknown>;
  const r = Number(rec.r ?? rec.R);
  const g = Number(rec.g ?? rec.G);
  const b = Number(rec.b ?? rec.B);
  if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
    return `#${[r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')}`;
  }
  return fallback;
}

function canvasToCompactJpegDataUrl(canvas: HTMLCanvasElement, quality = 0.88): string {
  return canvas.toDataURL('image/jpeg', quality);
}

function canvasToCompactWebpDataUrl(canvas: HTMLCanvasElement, quality = 0.82): string {
  const webp = canvas.toDataURL('image/webp', quality);
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png');
}

function estimateDataUrlBytes(dataUrl: string): number {
  const idx = dataUrl.indexOf(',');
  if (idx < 0) return 0;
  return Math.round(((dataUrl.length - idx - 1) * 3) / 4);
}

/**
 * Auto-trims transparent padding around a small sprite canvas and caps max dimension.
 */
function autoTrimSpriteCanvas(srcCanvas: HTMLCanvasElement, maxDim = 320): string | undefined {
  const ctx = srcCanvas.getContext('2d');
  if (!ctx) return undefined;
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  if (w < 4 || h < 4) return undefined;
  const imgData = ctx.getImageData(0, 0, w, h).data;

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = imgData[(y * w + x) * 4 + 3];
      if (a > 12) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return undefined;
  const trimW = maxX - minX + 1;
  const trimH = maxY - minY + 1;
  const scale = Math.min(1, maxDim / Math.max(trimW, trimH));
  const outW = Math.max(4, Math.round(trimW * scale));
  const outH = Math.max(4, Math.round(trimH * scale));

  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const octx = out.getContext('2d');
  if (!octx) return undefined;
  octx.drawImage(srcCanvas, minX, minY, trimW, trimH, 0, 0, outW, outH);
  return canvasToCompactWebpDataUrl(out, 0.84);
}

function isPlaceholderSlotName(
  name: string
): 'logo_slot' | 'screen_slot' | 'object_slot' | 'product_slot' | null {
  const lower = name.toLowerCase();
  if (/\b(screen|ecran|écran|display|smart[\s_-]?object|insert[\s_-]?design|your[\s_-]?screen)\b/.test(lower)) {
    return 'screen_slot';
  }
  if (/\b(logo|brand|marque|enseigne|emblem|icon)\b/.test(lower)) return 'logo_slot';
  if (/\b(phone|smartphone|laptop|tablet|device|podium|bottle|watch|cup|mug|object|objet|box|pack)\b/.test(lower)) {
    return 'object_slot';
  }
  if (/\b(product|produit|mockup|placeholder|your[\s_-]?design|put[\s_-]?image|insert|packshot|item|article)\b/.test(lower)) {
    return 'product_slot';
  }
  return null;
}

function isDetachedObjectLayerCandidate(layer: Layer, docW: number, docH: number): boolean {
  if (!layer.canvas) return false;
  const lower = (layer.name || '').toLowerCase();
  if (/\b(bg|background|fond|wallpaper|backdrop|canvas)\b/.test(lower)) {
    return false;
  }
  if (layer.canvas.width < 8 || layer.canvas.height < 8) return false;
  const areaRatio = (layer.canvas.width * layer.canvas.height) / Math.max(1, docW * docH);
  return areaRatio >= 0.0018 && areaRatio <= 0.86;
}

function groupContainsTextLayer(group: Layer): boolean {
  for (const child of group.children || []) {
    if (child.hidden) continue;
    if (child.text && typeof child.text.text === 'string' && child.text.text.trim()) return true;
    if (child.children?.length && groupContainsTextLayer(child)) return true;
  }
  return false;
}

function getLayerBoundsPct(
  layer: Layer,
  docW: number,
  docH: number
): { xPct: number; yPct: number; wPct: number; hPct: number } {
  const left = Number(layer.left ?? 0);
  const top = Number(layer.top ?? 0);
  const right = Number(layer.right ?? (layer.canvas ? left + layer.canvas.width : left + docW * 0.3));
  const bottom = Number(layer.bottom ?? (layer.canvas ? top + layer.canvas.height : top + docH * 0.15));
  const xPct = Math.max(0, Math.min(95, (left / docW) * 100));
  const yPct = Math.max(0, Math.min(95, (top / docH) * 100));
  const wPct = Math.max(6, Math.min(100 - xPct, ((right - left) / docW) * 100));
  const hPct = Math.max(4, Math.min(100 - yPct, ((bottom - top) / docH) * 100));
  return { xPct, yPct, wPct, hPct };
}

async function decomposePsdInBrowser(file: File, suggestedLabel: string): Promise<BrowserDecomposeResult> {
  const { readPsd } = await import('ag-psd');
  const buf = await file.arrayBuffer();
  const psd = readPsd(buf, {
    skipThumbnail: true,
    skipCompositeImageData: false,
  });

  const docW = Math.max(16, psd.width || 1080);
  const docH = Math.max(16, psd.height || 1080);
  const scale = Math.min(1, 1400 / Math.max(docW, docH));
  const outW = Math.max(240, Math.round(docW * scale));
  const outH = Math.max(240, Math.round(docH * scale));

  // Render original composite preview (for Admin comparison)
  const origCanvas = document.createElement('canvas');
  origCanvas.width = outW;
  origCanvas.height = outH;
  const origCtx = origCanvas.getContext('2d')!;
  origCtx.fillStyle = '#0f172a';
  origCtx.fillRect(0, 0, outW, outH);

  // Clean plate canvas (draws ONLY background + non-text/non-placeholder visual layers!)
  const cleanCanvas = document.createElement('canvas');
  cleanCanvas.width = outW;
  cleanCanvas.height = outH;
  const cleanCtx = cleanCanvas.getContext('2d')!;
  cleanCtx.fillStyle = '#0f172a';
  cleanCtx.fillRect(0, 0, outW, outH);

  const layers: StudioEditableLayer[] = [];
  let textLayerCount = 0;
  let renderedNonTextCount = 0;

  const walkLayers = (nodes: Layer[] | undefined, depth = 0) => {
    if (!nodes || nodes.length === 0) return;
    // ag-psd stores layers bottom-to-top in child order
    for (const layer of nodes) {
      if (layer.hidden) continue;
      const opacity = typeof layer.opacity === 'number' ? Math.max(0, Math.min(1, layer.opacity)) : 1;
      if (opacity < 0.04) continue;

      if (layer.children && layer.children.length > 0) {
        // If entire group is named logo/screen/object/product placeholder, emit a slot & skip drawing onto clean plate
        const groupSlot = isPlaceholderSlotName(layer.name || '');
        if (groupSlot && depth <= 3) {
          const bounds = getLayerBoundsPct(layer, docW, docH);
          let groupSpriteUrl: string | undefined;
          if (groupSlot === 'object_slot') {
            const grpCanvas = document.createElement('canvas');
            grpCanvas.width = outW;
            grpCanvas.height = outH;
            const grpCtx = grpCanvas.getContext('2d');
            if (grpCtx) {
              drawGroupToContext(layer, grpCtx, scale, 1);
              groupSpriteUrl = autoTrimSpriteCanvas(grpCanvas, 520);
            }
          }
          layers.push({
            id: `psd_slot_${layers.length + 1}`,
            role: groupSlot,
            label:
              groupSlot === 'logo_slot'
                ? 'Votre Logo'
                : groupSlot === 'screen_slot'
                ? 'Écran / Cadre en perspective'
                : groupSlot === 'object_slot'
                ? layer.name?.trim().slice(0, 36) || 'Objet du décor'
                : 'Votre Produit / Visuel',
            ...bounds,
            ...(groupSlot === 'screen_slot'
              ? {
                  perspectiveQuad: defaultQuadForBox(bounds.xPct, bounds.yPct, bounds.wPct, bounds.hPct),
                  borderRadiusPct: 6,
                  glassSheen: true,
                }
              : {}),
            ...(groupSpriteUrl ? { assetDataUrl: groupSpriteUrl } : {}),
            opacity,
            zIndex: groupSlot === 'screen_slot' ? 22 + layers.length : 15 + layers.length,
          });
          // Still draw into original preview
          drawGroupToContext(layer, origCtx, scale, opacity);
          continue;
        }

        // Non-text graphic group (e.g. multi-layer 3D podium, badge, icon) -> extract as cohesive object_slot!
        const lowerGrpName = (layer.name || '').toLowerCase();
        const bounds = getLayerBoundsPct(layer, docW, docH);
        const grpAreaFraction = (bounds.wPct * bounds.hPct) / 10000;
        if (
          depth <= 3 &&
          !groupContainsTextLayer(layer) &&
          !/\b(bg|background|fond|wallpaper|backdrop|canvas)\b/.test(lowerGrpName) &&
          grpAreaFraction >= 0.002 &&
          grpAreaFraction <= 0.85
        ) {
          const grpCanvas = document.createElement('canvas');
          grpCanvas.width = outW;
          grpCanvas.height = outH;
          const grpCtx = grpCanvas.getContext('2d');
          if (grpCtx) {
            drawGroupToContext(layer, grpCtx, scale, 1);
            const grpSprite = autoTrimSpriteCanvas(grpCanvas, 520);
            if (grpSprite) {
              layers.push({
                id: `psd_obj_${layers.length + 1}`,
                role: 'object_slot',
                label: layer.name?.trim().slice(0, 36) || 'Élément du décor',
                ...bounds,
                assetDataUrl: grpSprite,
                opacity,
                removable: true,
                zIndex: 14 + layers.length,
              });
              drawGroupToContext(layer, origCtx, scale, opacity);
              continue;
            }
          }
        }

        walkLayers(layer.children, depth + 1);
        continue;
      }

      // Draw into original comparison canvas
      if (layer.canvas) {
        origCtx.save();
        origCtx.globalAlpha = opacity;
        origCtx.drawImage(
          layer.canvas,
          Math.round((layer.left || 0) * scale),
          Math.round((layer.top || 0) * scale),
          Math.round(layer.canvas.width * scale),
          Math.round(layer.canvas.height * scale)
        );
        origCtx.restore();
      }

      // 1) Editable Text Layer
      if (layer.text && typeof layer.text.text === 'string' && layer.text.text.trim()) {
        textLayerCount++;
        const bounds = getLayerBoundsPct(layer, docW, docH);
        const cleanText = layer.text.text.replace(/\r/g, ' ').replace(/\s+/g, ' ').trim();
        const rawStyle = (layer.text.style || {}) as Record<string, unknown>;
        const rawFontSize = Number(rawStyle.fontSize || (docH * 0.042));
        const transformScaleY = Array.isArray(layer.text.transform) ? Math.abs(Number(layer.text.transform[3] || 1)) : 1;
        const effectiveFontPx = rawFontSize * transformScaleY;
        const fontSizePct = Math.max(1.8, Math.min(16, (effectiveFontPx / docH) * 100));
        const fillHex = rgbColorObjToHex(rawStyle.fillColor, '#ffffff');
        const fontName =
          typeof (rawStyle.font as Record<string, unknown> | undefined)?.name === 'string'
            ? String((rawStyle.font as Record<string, unknown>).name)
            : '';
        const isBold = /bold|black|heavy|semibold|extrabold/i.test(fontName) || Boolean(rawStyle.fauxBold);
        const rawJust = String((layer.text.paragraphStyle as Record<string, unknown> | undefined)?.justification || '');
        const align: 'left' | 'center' | 'right' = rawJust.includes('right')
          ? 'right'
          : rawJust.includes('left')
          ? 'left'
          : 'center';
        const role = classifyTextLayerRole(cleanText, fontSizePct, bounds.yPct, layer.name || '');

        layers.push({
          id: `psd_txt_${textLayerCount}`,
          role,
          label:
            role === 'title'
              ? 'Titre principal'
              : role === 'price_badge'
              ? 'Prix / Promo'
              : role === 'cta_button'
              ? 'Bouton d’action'
              : 'Sous-titre',
          ...bounds,
          text: cleanText.slice(0, 140),
          fontSizePct,
          fontWeight: role === 'title' || role === 'price_badge' ? 'black' : isBold ? 'bold' : 'semibold',
          align,
          color: fillHex,
          bgColor: null,
          opacity,
          zIndex: 25 + layers.length,
        });
        continue; // Do NOT paint text onto clean plate!
      }

      // 2) Named placeholder layer (Screen / Logo / Object / Product mockup)
      const namedSlot = isPlaceholderSlotName(layer.name || '');
      if (namedSlot) {
        const bounds = getLayerBoundsPct(layer, docW, docH);
        const spriteUrl =
          namedSlot === 'object_slot' && layer.canvas ? autoTrimSpriteCanvas(layer.canvas, 480) : undefined;
        layers.push({
          id: `psd_slot_${layers.length + 1}`,
          role: namedSlot,
          label:
            namedSlot === 'screen_slot'
              ? 'Écran / Cadre en perspective'
              : namedSlot === 'logo_slot'
              ? 'Votre Logo'
              : namedSlot === 'object_slot'
              ? layer.name?.trim().slice(0, 36) || 'Objet du décor'
              : 'Votre Produit / Visuel',
          ...bounds,
          ...(namedSlot === 'screen_slot'
            ? {
                perspectiveQuad: defaultQuadForBox(bounds.xPct, bounds.yPct, bounds.wPct, bounds.hPct),
                borderRadiusPct: 6,
                glassSheen: true,
              }
            : {}),
          ...(spriteUrl ? { assetDataUrl: spriteUrl } : {}),
          opacity,
          zIndex: namedSlot === 'screen_slot' ? 22 + layers.length : 12 + layers.length,
        });
        continue; // Skip placeholder / detached replaceable object from clean plate!
      }

      // 3) Detached transparent graphic / device / podium layer -> extract as movable, 360°-rotatable & replaceable object_slot!
      if (layer.canvas && isDetachedObjectLayerCandidate(layer, docW, docH)) {
        const spriteUrl = autoTrimSpriteCanvas(layer.canvas, 480);
        if (spriteUrl) {
          const bounds = getLayerBoundsPct(layer, docW, docH);
          layers.push({
            id: `psd_obj_${layers.length + 1}`,
            role: 'object_slot',
            label: layer.name?.trim().slice(0, 36) || 'Élément du décor',
            ...bounds,
            assetDataUrl: spriteUrl,
            opacity,
            zIndex: 14 + layers.length,
          });
          continue;
        }
      }

      // 4) Background / ambient visual layer -> draw onto Clean Plate!
      if (layer.canvas) {
        renderedNonTextCount++;
        cleanCtx.save();
        cleanCtx.globalAlpha = opacity;
        cleanCtx.drawImage(
          layer.canvas,
          Math.round((layer.left || 0) * scale),
          Math.round((layer.top || 0) * scale),
          Math.round(layer.canvas.width * scale),
          Math.round(layer.canvas.height * scale)
        );
        cleanCtx.restore();
      }
    }
  };

  const drawGroupToContext = (group: Layer, ctx: CanvasRenderingContext2D, s: number, parentOpacity: number) => {
    for (const child of group.children || []) {
      if (child.hidden) continue;
      const op = parentOpacity * (typeof child.opacity === 'number' ? child.opacity : 1);
      if (child.children?.length) {
        drawGroupToContext(child, ctx, s, op);
      } else if (child.canvas) {
        ctx.save();
        ctx.globalAlpha = op;
        ctx.drawImage(
          child.canvas,
          Math.round((child.left || 0) * s),
          Math.round((child.top || 0) * s),
          Math.round(child.canvas.width * s),
          Math.round(child.canvas.height * s)
        );
        ctx.restore();
      }
    }
  };

  walkLayers(psd.children);

  // If psd.canvas existed but individual layer canvases weren't rendered (e.g. flattened composite), paint it
  if (renderedNonTextCount === 0 && psd.canvas) {
    cleanCtx.drawImage(psd.canvas, 0, 0, outW, outH);
    origCtx.drawImage(psd.canvas, 0, 0, outW, outH);
  }

  const cleanPlateDataUrl = canvasToCompactJpegDataUrl(cleanCanvas, 0.88);
  const originalPreviewDataUrl = canvasToCompactJpegDataUrl(origCanvas, 0.85);
  const optimizedBytes = estimateDataUrlBytes(cleanPlateDataUrl);

  // Ensure essential editable slots exist even if PSD had no explicit placeholder name
  if (!layers.some((l) => l.role === 'product_slot')) {
    layers.unshift({
      id: 'psd_product_slot',
      role: 'product_slot',
      label: 'Votre Produit / Visuel',
      xPct: 20,
      yPct: 24,
      wPct: 60,
      hPct: 46,
      zIndex: 10,
    });
  }
  if (!layers.some((l) => l.role === 'logo_slot')) {
    layers.push({
      id: 'psd_logo_slot',
      role: 'logo_slot',
      label: 'Votre Logo',
      xPct: 6,
      yPct: 5,
      wPct: 18,
      hPct: 10,
      zIndex: 15,
    });
  }

  // If PSD had 0 text layers and 0 extracted screen/object layers (flattened PSD), send compact plate to server 4-pass OCR/inpaint!
  const hasExtractedElements =
    textLayerCount > 0 || layers.some((l) => l.role === 'screen_slot' || l.role === 'object_slot');
  if (!hasExtractedElements) {
    return {
      mode: 'server_decompose',
      sourceFormat: 'psd',
      originalBytes: file.size,
      optimizedBytes,
      cleanPlateDataUrl,
      originalPreviewDataUrl,
      payloadForServer: cleanPlateDataUrl,
      needsServerFourPass: true,
      suggestedLabel,
    };
  }

  return {
    mode: 'ready_preview',
    sourceFormat: 'psd',
    originalBytes: file.size,
    optimizedBytes,
    cleanPlateDataUrl,
    originalPreviewDataUrl,
    sceneMeta: {
      sourceFormat: 'psd',
      decompositionMethod: 'psd_layers',
      canvasWidth: outW,
      canvasHeight: outH,
      aspectRatio: inferAspectRatioFromDimensions(outW, outH),
      originalBytes: file.size,
      optimizedBytes,
      cleanPlateGenerated: true,
      layers: sanitizeStudioEditableLayers(layers),
    },
    suggestedLabel,
  };
}

function sanitizeClientSvg(raw: string): string {
  return raw
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:xlink:)?href\s*=\s*(?:"(?:javascript:|https?:\/\/)[^"]*"|'(?:javascript:|https?:\/\/)[^']*')/gi, '')
    .trim();
}

async function rasterizeSvgStringToDataUrl(
  svgString: string,
  outW: number,
  outH: number,
  options: { preserveAlpha?: boolean } = {}
): Promise<string> {
  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Rendu SVG navigateur impossible.'));
      i.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d')!;
    if (!options.preserveAlpha) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, outW, outH);
    } else {
      ctx.clearRect(0, 0, outW, outH);
    }
    ctx.drawImage(img, 0, 0, outW, outH);
    if (options.preserveAlpha) {
      return canvas.toDataURL('image/png');
    }
    return canvasToCompactJpegDataUrl(canvas, 0.88);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function decomposeSvgInBrowser(file: File, suggestedLabel: string): Promise<BrowserDecomposeResult> {
  const rawText = sanitizeClientSvg(await file.text());
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawText, 'image/svg+xml');
  const svgEl = doc.querySelector('svg');
  if (!svgEl) {
    throw new Error('Fichier SVG invalide.');
  }

  const vbAttr = svgEl.getAttribute('viewBox');
  let vbX = 0;
  let vbY = 0;
  let vbW = Number(String(svgEl.getAttribute('width') || '').replace(/[^\d.]/g, '')) || 1000;
  let vbH = Number(String(svgEl.getAttribute('height') || '').replace(/[^\d.]/g, '')) || 1000;
  if (vbAttr) {
    const parts = vbAttr.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      [vbX, vbY, vbW, vbH] = parts;
    }
  }
  const scale = Math.min(1, 1400 / Math.max(vbW, vbH));
  const outW = Math.max(240, Math.round(vbW * scale));
  const outH = Math.max(240, Math.round(vbH * scale));

  // Ensure explicit width/height attributes for reliable offscreen Image rendering
  svgEl.setAttribute('width', String(outW));
  svgEl.setAttribute('height', String(outH));
  if (!svgEl.getAttribute('viewBox')) {
    svgEl.setAttribute('viewBox', `${vbX} ${vbY} ${vbW} ${vbH}`);
  }

  const serializer = new XMLSerializer();
  const origSvgString = serializer.serializeToString(svgEl);

  const layers: StudioEditableLayer[] = [];
  const textEls = Array.from(svgEl.querySelectorAll('text'));
  let txtIdx = 0;
  for (const tEl of textEls) {
    const textVal = (tEl.textContent || '').replace(/\s+/g, ' ').trim();
    if (!textVal) continue;
    txtIdx++;
    const xVal = Number(tEl.getAttribute('x') || vbX + vbW * 0.1);
    const yVal = Number(tEl.getAttribute('y') || vbY + vbH * 0.2);
    const fontRaw = Number(
      (tEl.getAttribute('font-size') || tEl.style.fontSize || String(vbH * 0.045)).replace(/[^\d.]/g, '')
    );
    const fillAttr = tEl.getAttribute('fill') || tEl.style.fill || '#ffffff';
    const colorHex = /^#[0-9a-fA-F]{6}$/.test(fillAttr) ? fillAttr : '#ffffff';
    const anchor = tEl.getAttribute('text-anchor') || tEl.style.textAnchor || 'start';
    const align: 'left' | 'center' | 'right' =
      anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left';
    const fontSizePct = Math.max(1.8, Math.min(16, (fontRaw / vbH) * 100));
    const estWPct = Math.max(16, Math.min(88, textVal.length * fontSizePct * 0.55));
    const rawXPct = ((xVal - vbX) / vbW) * 100;
    const xPct =
      align === 'center'
        ? Math.max(2, Math.min(94 - estWPct, rawXPct - estWPct / 2))
        : align === 'right'
        ? Math.max(2, Math.min(94 - estWPct, rawXPct - estWPct))
        : Math.max(2, Math.min(90, rawXPct));
    const yPct = Math.max(2, Math.min(92, ((yVal - vbY - fontRaw * 0.85) / vbH) * 100));
    const hPct = Math.max(4, Math.min(30, fontSizePct * 1.45));
    const role = classifyTextLayerRole(textVal, fontSizePct, yPct, tEl.getAttribute('id') || '');

    layers.push({
      id: `svg_txt_${txtIdx}`,
      role,
      label:
        role === 'title'
          ? 'Titre principal'
          : role === 'price_badge'
          ? 'Prix / Promo'
          : role === 'cta_button'
          ? 'Bouton CTA'
          : 'Sous-titre',
      xPct,
      yPct,
      wPct: estWPct,
      hPct,
      text: textVal.slice(0, 140),
      fontSizePct,
      fontWeight: role === 'title' || role === 'price_badge' ? 'black' : 'bold',
      align,
      color: colorHex,
      zIndex: 20 + txtIdx,
    });

    // Remove text element from clean plate clone
    tEl.remove();
  }

  // Strip named placeholder groups
  svgEl.querySelectorAll('g[id]').forEach((g) => {
    const slot = isPlaceholderSlotName(g.getAttribute('id') || '');
    if (slot) {
      layers.push({
        id: `svg_slot_${layers.length + 1}`,
        role: slot,
        label:
          slot === 'logo_slot'
            ? 'Votre Logo'
            : slot === 'screen_slot'
            ? 'Écran en perspective'
            : slot === 'object_slot'
            ? 'Objet du décor'
            : 'Votre Produit / Visuel',
        xPct: slot === 'logo_slot' ? 6 : 20,
        yPct: slot === 'logo_slot' ? 5 : 24,
        wPct: slot === 'logo_slot' ? 18 : 60,
        hPct: slot === 'logo_slot' ? 10 : 46,
        ...(slot === 'screen_slot' ? { perspectiveQuad: defaultQuadForBox(20, 24, 60, 46), glassSheen: true } : {}),
        zIndex: 14,
      });
      g.remove();
    }
  });

  // Extract full-canvas background fill colors and unwrap nested Illustrator/Figma wrapper <g> groups
  const extractedBgColors: string[] = [];
  let svgObjCount = 0;
  const defsMarkup = Array.from(svgEl.querySelectorAll('defs, style'))
    .map((d) => serializer.serializeToString(d))
    .join('');

  const svgVisualSelector = new Set(['g', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'path', 'image']);
  const collectCandidateNodes = (parentEl: Element): Element[] => {
    const out: Element[] = [];
    for (const child of Array.from(parentEl.children)) {
      const tag = child.tagName.toLowerCase();
      if (!svgVisualSelector.has(tag)) continue;
      const cid = (child.getAttribute('id') || '').toLowerCase();
      if (/^(?:bg|background|fond|backdrop|canvas)$/.test(cid)) {
        const bgFill = child.getAttribute('fill') || (child as HTMLElement).style?.fill || '';
        if (/^#[0-9a-fA-F]{6}$/.test(bgFill)) extractedBgColors.push(bgFill);
        child.remove();
        continue;
      }
      out.push(child);
    }
    return out;
  };

  let candidates = collectCandidateNodes(svgEl);
  // Recursively unwrap up to 4 levels of single/dual wrapper <g> containers (common in Illustrator/Figma SVGs)
  for (let depth = 0; depth < 4; depth++) {
    if (candidates.length <= 2 && candidates.some((c) => c.tagName.toLowerCase() === 'g')) {
      let unwrappedAny = false;
      const expanded: Element[] = [];
      for (const c of candidates) {
        if (c.tagName.toLowerCase() === 'g') {
          const kids = collectCandidateNodes(c);
          if (kids.length > 0) {
            expanded.push(...kids);
            unwrappedAny = true;
            continue;
          }
        }
        expanded.push(c);
      }
      if (unwrappedAny) {
        candidates = expanded;
      } else {
        break;
      }
    } else {
      break;
    }
  }

  // Mount hidden SVG copy briefly to read exact DOM getBBox() geometry
  const measureHost = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  measureHost.setAttribute('viewBox', `${vbX} ${vbY} ${vbW} ${vbH}`);
  measureHost.setAttribute('width', String(vbW));
  measureHost.setAttribute('height', String(vbH));
  measureHost.style.cssText = 'position:fixed;left:-99999px;top:-99999px;visibility:hidden;pointer-events:none;';
  document.body.appendChild(measureHost);

  try {
    for (const el of candidates) {
      if (svgObjCount >= 18) break;
      const cloneForMeasure = el.cloneNode(true) as SVGGraphicsElement;
      measureHost.replaceChildren(cloneForMeasure);
      let bbox: DOMRect | null = null;
      try {
        bbox = cloneForMeasure.getBBox();
      } catch {
        bbox = null;
      }
      if (!bbox || bbox.width <= 0 || bbox.height <= 0) continue;
      if (bbox.width >= vbW * 0.86 && bbox.height >= vbH * 0.86) {
        // Full-canvas background rect/path: capture its fill color and strip so background is live-recolorable
        const fillVal = el.getAttribute('fill') || (el as HTMLElement).style?.fill || '';
        if (/^#[0-9a-fA-F]{6}$/.test(fillVal) && !extractedBgColors.includes(fillVal)) {
          extractedBgColors.push(fillVal);
        }
        if (el.tagName.toLowerCase() === 'rect' || el.tagName.toLowerCase() === 'path') {
          el.remove();
        }
        continue;
      }
      if ((bbox.width / vbW) * 100 < 2.2 || (bbox.height / vbH) * 100 < 2.2) continue;

      const padX = Math.max(2, bbox.width * 0.04);
      const padY = Math.max(2, bbox.height * 0.04);
      const bx = bbox.x - padX;
      const by = bbox.y - padY;
      const bw = bbox.width + padX * 2;
      const bh = bbox.height + padY * 2;

      const spriteScale = Math.min(1, 520 / Math.max(bw, bh));
      const sw = Math.max(16, Math.round(bw * spriteScale));
      const sh = Math.max(16, Math.round(bh * spriteScale));
      const nodeMarkup = serializer.serializeToString(el);
      const isoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bx} ${by} ${bw} ${bh}" width="${sw}" height="${sh}">${defsMarkup}${nodeMarkup}</svg>`;
      const isoBlob = new Blob([isoSvg], { type: 'image/svg+xml;charset=utf-8' });
      const isoUrl = URL.createObjectURL(isoBlob);
      try {
        const isoImg = await new Promise<HTMLImageElement>((resolve, reject) => {
          const i = new Image();
          i.onload = () => resolve(i);
          i.onerror = () => reject(new Error('SVG element render fail'));
          i.src = isoUrl;
        });
        const sprCanvas = document.createElement('canvas');
        sprCanvas.width = sw;
        sprCanvas.height = sh;
        const sprCtx = sprCanvas.getContext('2d');
        if (sprCtx) {
          sprCtx.drawImage(isoImg, 0, 0, sw, sh);
          const trimmedUrl = autoTrimSpriteCanvas(sprCanvas, 520);
          if (trimmedUrl) {
            svgObjCount++;
            const elId = el.getAttribute('id') || '';
            layers.push({
              id: `svg_obj_${svgObjCount}`,
              role: 'object_slot',
              label: elId ? elId.replace(/[_-]+/g, ' ').slice(0, 32) : `Élément SVG #${svgObjCount}`,
              xPct: Math.max(0, Math.min(96, Math.round(((bx - vbX) / vbW) * 1000) / 10)),
              yPct: Math.max(0, Math.min(96, Math.round(((by - vbY) / vbH) * 1000) / 10)),
              wPct: Math.max(4, Math.min(100, Math.round((bw / vbW) * 1000) / 10)),
              hPct: Math.max(3, Math.min(100, Math.round((bh / vbH) * 1000) / 10)),
              assetDataUrl: trimmedUrl,
              removable: true,
              zIndex: 13 + svgObjCount,
            });
            el.remove();
          }
        }
      } catch {
        // Ignore single element failure
      } finally {
        URL.revokeObjectURL(isoUrl);
      }
    }
  } finally {
    measureHost.remove();
  }

  if (!layers.some((l) => l.role === 'product_slot')) {
    layers.unshift({
      id: 'svg_product_slot',
      role: 'product_slot',
      label: 'Votre Produit / Visuel',
      xPct: 20,
      yPct: 24,
      wPct: 60,
      hPct: 46,
      zIndex: 10,
    });
  }
  if (!layers.some((l) => l.role === 'logo_slot')) {
    layers.push({
      id: 'svg_logo_slot',
      role: 'logo_slot',
      label: 'Votre Logo',
      xPct: 6,
      yPct: 5,
      wPct: 18,
      hPct: 10,
      zIndex: 15,
    });
  }

  const cleanSvgString = serializer.serializeToString(svgEl);
  const originalPreviewDataUrl = await rasterizeSvgStringToDataUrl(origSvgString, outW, outH, { preserveAlpha: false });
  const cleanPlateDataUrl = await rasterizeSvgStringToDataUrl(cleanSvgString, outW, outH, { preserveAlpha: true });
  const optimizedBytes = estimateDataUrlBytes(cleanPlateDataUrl);

  return {
    mode: 'ready_preview',
    sourceFormat: 'svg',
    originalBytes: file.size,
    optimizedBytes,
    cleanPlateDataUrl,
    originalPreviewDataUrl,
    sceneMeta: {
      sourceFormat: 'svg',
      decompositionMethod: 'svg_dom',
      canvasWidth: outW,
      canvasHeight: outH,
      aspectRatio: inferAspectRatioFromDimensions(outW, outH),
      originalBytes: file.size,
      optimizedBytes,
      cleanPlateGenerated: txtIdx > 0 || svgObjCount > 0 || extractedBgColors.length > 0,
      hasAlphaBackdrop: true,
      ...(extractedBgColors.length > 0 ? { extractedBgColors } : {}),
      layers: sanitizeStudioEditableLayers(layers),
    },
    suggestedLabel,
  };
}

async function downscaleRasterForTransport(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Lecture de l’image impossible.'));
      i.src = objectUrl;
    });
    const scale = Math.min(1, 1400 / Math.max(img.naturalWidth || 1000, img.naturalHeight || 1000));
    const w = Math.max(120, Math.round((img.naturalWidth || 1000) * scale));
    const h = Math.max(120, Math.round((img.naturalHeight || 1000) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    // Preserve PNG losslessly so crisp solid/pastel graphic shapes and native alpha reach the server intact
    const isPngInput = file.type === 'image/png' || /\.png$/i.test(file.name);
    if (isPngInput) {
      const pngUrl = canvas.toDataURL('image/png');
      if (pngUrl.length <= 6_000_000) {
        return pngUrl;
      }
    }

    const isAlphaCandidate =
      isPngInput ||
      file.type === 'image/webp' ||
      /\.webp$/i.test(file.name);
    if (isAlphaCandidate) {
      const px = ctx.getImageData(0, 0, w, h).data;
      let transparentSamples = 0;
      let totalSamples = 0;
      const step = Math.max(4, Math.floor((w * h) / 6000));
      for (let i = 3; i < px.length; i += 4 * step) {
        totalSamples++;
        if (px[i] < 245) transparentSamples++;
      }
      if (totalSamples > 0 && transparentSamples / totalSamples >= 0.004) {
        return canvas.toDataURL('image/png');
      }
    }

    return canvasToCompactJpegDataUrl(canvas, 0.91);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function decomposeAssetInBrowser(file: File): Promise<BrowserDecomposeResult> {
  const nameLower = file.name.toLowerCase();
  const extMatch = nameLower.match(/\.([a-z0-9]+)$/);
  const ext = extMatch?.[1] || '';
  const suggestedLabel = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 64);

  if (ext === 'psd' || file.type === 'image/vnd.adobe.photoshop' || file.type === 'application/x-photoshop') {
    if (file.size > 250 * 1024 * 1024) {
      throw new Error('Fichier PSD trop volumineux (> 250 Mo).');
    }
    return decomposePsdInBrowser(file, suggestedLabel);
  }

  if (ext === 'svg' || file.type === 'image/svg+xml') {
    if (file.size > 15 * 1024 * 1024) {
      throw new Error('Fichier SVG supérieur à 15 Mo.');
    }
    return decomposeSvgInBrowser(file, suggestedLabel);
  }

  if (ext === 'ai' || ext === 'eps') {
    if (file.size > 35 * 1024 * 1024) {
      throw new Error(`Fichier .${ext.toUpperCase()} supérieur à 35 Mo.`);
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error(`Lecture du fichier .${ext.toUpperCase()} impossible.`));
      reader.onload = () => resolve(String(reader.result || ''));
      reader.readAsDataURL(file);
    });
    return {
      mode: 'server_decompose',
      sourceFormat: ext,
      originalBytes: file.size,
      cleanPlateDataUrl: '',
      payloadForServer: dataUrl,
      suggestedLabel,
    };
  }

  if (['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || ['png', 'jpg', 'jpeg', 'webp'].includes(ext)) {
    if (file.size > 25 * 1024 * 1024) {
      throw new Error('Fichier image supérieur à 25 Mo.');
    }
    const compactDataUrl = await downscaleRasterForTransport(file);
    const fmt: StudioSourceFormat = ext === 'png' ? 'png' : ext === 'webp' ? 'webp' : 'jpg';
    return {
      mode: 'server_decompose',
      sourceFormat: fmt,
      originalBytes: file.size,
      optimizedBytes: estimateDataUrlBytes(compactDataUrl),
      cleanPlateDataUrl: compactDataUrl,
      originalPreviewDataUrl: compactDataUrl,
      payloadForServer: compactDataUrl,
      needsServerFourPass: true,
      suggestedLabel,
    };
  }

  throw new Error('Format non supporté. Utilisez PSD, SVG, AI, EPS, PNG, JPG ou WebP.');
}

export { autoTrimSpriteCanvas };
