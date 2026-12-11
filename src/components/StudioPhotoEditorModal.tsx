import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Crop,
  Eraser,
  Eye,
  FlipHorizontal,
  Move,
  Paintbrush,
  Redo2,
  RotateCw,
  Scan,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ApiError, apiRequest } from '../lib/api.ts';
import { runBrowserNeuralCutout } from '../lib/clientCutout.ts';

type EditorTab = 'crop' | 'cutout' | 'adjust' | 'style';
type CropPreset = 'free' | '1:1' | '4:5' | '9:16' | '16:9';
type PhotoStyleId = 'original' | 'studio_hd' | 'luxe_contrast' | 'gourmet_warm' | 'fresh_vibrant' | 'editorial_bw';
type CutoutTool = 'pan' | 'focus' | 'protect' | 'erase';
type StageBackdropMode = 'checker' | 'white' | 'dark' | 'stage';

interface FocusBoxNormalized {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface CutoutHistoryEntry {
  cutoutUrl: string;
  sourceUrl?: string;
  protectMaskUrl?: string;
  eraseMaskUrl?: string;
  hasPendingGuides: boolean;
}

interface StudioPhotoEditorModalProps {
  isOpen: boolean;
  initialImageBase64: string;
  title?: string;
  stagePreviewBgUrl?: string;
  stagePreviewColor?: string;
  campaignId?: string | null;
  draftId?: string | null;
  cutoutCreditsCost?: number;
  cutoutEnabled?: boolean;
  onCreditsChanged?: () => void;
  onInsufficientCredits?: () => void;
  onClose: () => void;
  onApply: (editedImageBase64: string) => void;
}

const CROP_RATIOS: Array<{ id: CropPreset; label: string; ratio: number }> = [
  { id: 'free', label: 'Original', ratio: 1 },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
];

const PHOTO_STYLES: Array<{
  id: PhotoStyleId;
  label: string;
  brightness: number;
  contrast: number;
  saturation: number;
  warmth: number;
  sharpness: number;
  grayscale?: boolean;
}> = [
  { id: 'original', label: 'Original', brightness: 0, contrast: 0, saturation: 0, warmth: 0, sharpness: 0 },
  { id: 'studio_hd', label: 'Studio HD', brightness: 8, contrast: 18, saturation: 12, warmth: 2, sharpness: 42 },
  { id: 'luxe_contrast', label: 'Luxe & Or', brightness: -4, contrast: 28, saturation: 8, warmth: 10, sharpness: 35 },
  { id: 'gourmet_warm', label: 'Gourmet Chaud', brightness: 6, contrast: 16, saturation: 28, warmth: 22, sharpness: 30 },
  { id: 'fresh_vibrant', label: 'Frais & Vif', brightness: 10, contrast: 14, saturation: 34, warmth: -8, sharpness: 28 },
  { id: 'editorial_bw', label: 'Éditorial N&B', brightness: 4, contrast: 32, saturation: -100, warmth: 0, sharpness: 40, grayscale: true },
];

function applyConvolutionSharpen(imgData: ImageData, amount: number): void {
  if (amount <= 0) return;
  const { width, height, data } = imgData;
  const copy = new Uint8ClampedArray(data);
  const strength = Math.min(1.4, (amount / 100) * 1.15);

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = (y * width + x) * 4;
      if (copy[idx + 3] < 8) continue;
      for (let c = 0; c < 3; c++) {
        const center = copy[idx + c];
        const neighbors =
          (copy[((y - 1) * width + x) * 4 + c] +
            copy[((y + 1) * width + x) * 4 + c] +
            copy[(y * width + (x - 1)) * 4 + c] +
            copy[(y * width + (x + 1)) * 4 + c]) *
          0.25;
        const val = center + (center - neighbors) * strength * 1.8;
        data[idx + c] = val < 0 ? 0 : val > 255 ? 255 : val;
      }
    }
  }
}

function applyColorWarmthAndTone(imgData: ImageData, warmth: number): void {
  if (warmth === 0) return;
  const { data } = imgData;
  const delta = warmth * 0.7;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 8) continue;
    const r = data[i] + delta;
    const b = data[i + 2] - delta;
    data[i] = r < 0 ? 0 : r > 255 ? 255 : r;
    data[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
  }
}

function detectOpaqueBounds(canvas: HTMLCanvasElement): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  found: boolean;
} {
  const ctx = canvas.getContext('2d');
  if (!ctx) return { minX: 0, minY: 0, maxX: canvas.width, maxY: canvas.height, found: false };
  const { width, height } = canvas;
  const data = ctx.getImageData(0, 0, width, height).data;
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let found = false;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 24) {
        found = true;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  return { minX, minY, maxX, maxY, found };
}

function drawContactShadowBeneathSubject(
  ctx: CanvasRenderingContext2D,
  bounds: { minX: number; minY: number; maxX: number; maxY: number; found: boolean },
  opacityPct: number
): void {
  if (!bounds.found || opacityPct <= 0) return;
  const subjW = Math.max(20, bounds.maxX - bounds.minX);
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = bounds.maxY + Math.max(2, subjW * 0.015);
  const rx = subjW * 0.42;
  const ry = Math.max(6, subjW * 0.085);
  const alpha = Math.min(0.65, (opacityPct / 100) * 0.52);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ry / Math.max(1, rx));
  const grad = ctx.createRadialGradient(0, 0, rx * 0.05, 0, 0, rx);
  grad.addColorStop(0, `rgba(2, 6, 23, ${alpha.toFixed(3)})`);
  grad.addColorStop(0.55, `rgba(2, 6, 23, ${(alpha * 0.45).toFixed(3)})`);
  grad.addColorStop(1, 'rgba(2, 6, 23, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function StudioPhotoEditorModal({
  isOpen,
  initialImageBase64,
  title = 'Éditeur & Retouche Photo',
  stagePreviewBgUrl,
  stagePreviewColor,
  campaignId,
  draftId,
  cutoutCreditsCost = 0,
  cutoutEnabled = true,
  onCreditsChanged,
  onInsufficientCredits,
  onClose,
  onApply,
}: StudioPhotoEditorModalProps) {
  const [activeTab, setActiveTab] = useState<EditorTab>('crop');
  const [cropPreset, setCropPreset] = useState<CropPreset>('1:1');
  const [zoom, setZoom] = useState<number>(1);
  const [panX, setPanX] = useState<number>(0);
  const [panY, setPanY] = useState<number>(0);
  const [rotationDeg, setRotationDeg] = useState<number>(0);
  const [flipH, setFlipH] = useState<boolean>(false);

  // Adjustments
  const [sharpness, setSharpness] = useState<number>(0);
  const [softBlur, setSoftBlur] = useState<number>(0);
  const [bgBokehBlur, setBgBokehBlur] = useState<number>(0);
  const [brightness, setBrightness] = useState<number>(0);
  const [contrast, setContrast] = useState<number>(0);
  const [saturation, setSaturation] = useState<number>(0);
  const [warmth, setWarmth] = useState<number>(0);
  const [photoStyle, setPhotoStyle] = useState<PhotoStyleId>('original');

  // Studio Cutout Zero-Loss state
  const [cutoutTool, setCutoutTool] = useState<CutoutTool>('pan');
  const [brushSize, setBrushSize] = useState<number>(22);
  const [stageBackdrop, setStageBackdrop] = useState<StageBackdropMode>('checker');
  const [viewZoom, setViewZoom] = useState<number>(1);
  const [viewPan, setViewPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isGestureActive, setIsGestureActive] = useState<boolean>(false);
  const [focusBox, setFocusBox] = useState<FocusBoxNormalized | null>(null);
  const [edgeTightness, setEdgeTightness] = useState<number>(0);
  const [decontaminateColors, setDecontaminateColors] = useState<boolean>(true);
  const [contactShadow, setContactShadow] = useState<number>(0);
  const [smartExpand, setSmartExpand] = useState<boolean>(true);

  const [cutoutHistoryState, setCutoutHistoryState] = useState<{
    entries: CutoutHistoryEntry[];
    index: number;
  }>({ entries: [], index: -1 });
  const cutoutHistory = cutoutHistoryState.entries;
  const historyIndex = cutoutHistoryState.index;
  const [hasPendingGuides, setHasPendingGuides] = useState<boolean>(false);
  const [cutoutEngineStatus, setCutoutEngineStatus] = useState<'idle' | 'ai_ok' | 'fallback_warning'>('idle');
  const [removingBg, setRemovingBg] = useState<boolean>(false);
  const [cutoutStageLabel, setCutoutStageLabel] = useState<string | null>(null);
  const [cutoutError, setCutoutError] = useState<string | null>(null);
  const [showBeforeCompare, setShowBeforeCompare] = useState<boolean>(false);

  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const baseImgRef = useRef<HTMLImageElement | null>(null);
  const workingCutoutCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const framedSourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cutoutSourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const protectMaskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const eraseMaskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cutoutAppliedCropRef = useRef<CropPreset>('1:1');
  const [renderTick, setRenderTick] = useState(0);

  const activeHistoryEntry = historyIndex >= 0 ? cutoutHistory[historyIndex] || null : null;
  const activeCutoutDataUrl = activeHistoryEntry?.cutoutUrl || '';

  const activeTabRef = useRef<EditorTab>(activeTab);
  activeTabRef.current = activeTab;
  const viewZoomRef = useRef<number>(viewZoom);
  viewZoomRef.current = viewZoom;
  const viewPanRef = useRef<{ x: number; y: number }>(viewPan);
  viewPanRef.current = viewPan;
  const zoomRef = useRef<number>(zoom);
  zoomRef.current = zoom;
  const panXRef = useRef<number>(panX);
  panXRef.current = panX;
  const panYRef = useRef<number>(panY);
  panYRef.current = panY;

  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const preStrokeBackupRef = useRef<{
    working: ImageData | null;
    protect: ImageData | null;
    erase: ImageData | null;
    hadPendingGuides: boolean;
  } | null>(null);
  const pinchRef = useRef<{
    startDist: number;
    startZoom: number;
    startCropZoom: number;
    startViewPanX: number;
    startViewPanY: number;
    startMidX: number;
    startMidY: number;
    startCropPanX: number;
    startCropPanY: number;
  }>({
    startDist: 1,
    startZoom: 1,
    startCropZoom: 1,
    startViewPanX: 0,
    startViewPanY: 0,
    startMidX: 0,
    startMidY: 0,
    startCropPanX: 0,
    startCropPanY: 0,
  });

  const pointerRef = useRef<{
    active: boolean;
    mode: 'crop_pan' | 'pinch' | 'pinch_cooldown' | CutoutTool;
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
    origViewPanX: number;
    origViewPanY: number;
    lastCanvasX: number;
    lastCanvasY: number;
    focusStartX: number;
    focusStartY: number;
    paintedAny: boolean;
  }>({
    active: false,
    mode: 'crop_pan',
    startX: 0,
    startY: 0,
    origPanX: 0,
    origPanY: 0,
    origViewPanX: 0,
    origViewPanY: 0,
    lastCanvasX: 0,
    lastCanvasY: 0,
    focusStartX: 0,
    focusStartY: 0,
    paintedAny: false,
  });

  const getCropDimensions = useCallback(
    (maxLongSide: number) => {
      let r = 1;
      if (cropPreset === 'free') {
        if (workingCutoutCanvasRef.current && cutoutSourceCanvasRef.current && cutoutSourceCanvasRef.current.width > 0) {
          r = cutoutSourceCanvasRef.current.width / Math.max(1, cutoutSourceCanvasRef.current.height);
        } else if (baseImgRef.current && baseImgRef.current.width > 0 && baseImgRef.current.height > 0) {
          const rotatedQuarter = rotationDeg % 180 !== 0;
          const bw = rotatedQuarter ? baseImgRef.current.height : baseImgRef.current.width;
          const bh = rotatedQuarter ? baseImgRef.current.width : baseImgRef.current.height;
          r = bw / Math.max(1, bh);
        }
      } else {
        const ratioMeta = CROP_RATIOS.find((item) => item.id === cropPreset) || CROP_RATIOS[1];
        r = ratioMeta.ratio;
      }
      if (r >= 1) {
        return { w: maxLongSide, h: Math.round(maxLongSide / r) };
      }
      return { w: Math.round(maxLongSide * r), h: maxLongSide };
    },
    [cropPreset, rotationDeg]
  );

  const drawImageFramedOnCanvas = useCallback(
    (sourceImg: HTMLImageElement | HTMLCanvasElement, targetCanvas: HTMLCanvasElement, maxLongSide: number) => {
      const { w, h } = getCropDimensions(maxLongSide);
      targetCanvas.width = w;
      targetCanvas.height = h;
      const tCtx = targetCanvas.getContext('2d');
      if (!tCtx) return;

      tCtx.clearRect(0, 0, w, h);
      const rotatedQuarter = rotationDeg % 180 !== 0;
      const srcW = rotatedQuarter ? sourceImg.height : sourceImg.width;
      const srcH = rotatedQuarter ? sourceImg.width : sourceImg.height;
      const baseScale = Math.max(w / Math.max(1, srcW), h / Math.max(1, srcH));
      const finalScale = baseScale * zoom;

      tCtx.save();
      tCtx.translate(w / 2 + (panX / 100) * (w * 0.45), h / 2 + (panY / 100) * (h * 0.45));
      tCtx.rotate((rotationDeg * Math.PI) / 180);
      tCtx.scale((flipH ? -1 : 1) * finalScale, finalScale);
      tCtx.drawImage(sourceImg, -sourceImg.width / 2, -sourceImg.height / 2);
      tCtx.restore();
    },
    [getCropDimensions, zoom, panX, panY, rotationDeg, flipH]
  );

  const ensureMaskCanvasesSized = useCallback((w: number, h: number, clearAll = false) => {
    const ensureCanvas = (ref: React.MutableRefObject<HTMLCanvasElement | null>) => {
      if (!ref.current) {
        ref.current = document.createElement('canvas');
      }
      if (ref.current.width !== w || ref.current.height !== h) {
        ref.current.width = w;
        ref.current.height = h;
      } else if (clearAll) {
        ref.current.getContext('2d')?.clearRect(0, 0, w, h);
      }
    };
    ensureCanvas(protectMaskCanvasRef);
    ensureCanvas(eraseMaskCanvasRef);
    ensureCanvas(framedSourceCanvasRef);
    ensureCanvas(workingCutoutCanvasRef);
    if (clearAll) {
      setHasPendingGuides(false);
    }
  }, []);

  const loadCutoutEntryIntoWorkingCanvases = useCallback(
    (entry: CutoutHistoryEntry | null) => {
      if (!entry?.cutoutUrl) {
        workingCutoutCanvasRef.current = null;
        setHasPendingGuides(false);
        setRenderTick((t) => t + 1);
        return;
      }

      const restoreCanvasDataUrl = (
        url: string | undefined,
        targetRef: React.MutableRefObject<HTMLCanvasElement | null>,
        w: number,
        h: number
      ) => {
        if (!targetRef.current) targetRef.current = document.createElement('canvas');
        targetRef.current.width = w;
        targetRef.current.height = h;
        const c = targetRef.current.getContext('2d');
        if (!c) return;
        c.clearRect(0, 0, w, h);
        if (!url) return;
        const maskImg = new Image();
        maskImg.onload = () => {
          c.clearRect(0, 0, w, h);
          c.drawImage(maskImg, 0, 0, w, h);
          setRenderTick((t) => t + 1);
        };
        maskImg.src = url;
      };

      const img = new Image();
      img.onload = () => {
        const wc = workingCutoutCanvasRef.current || document.createElement('canvas');
        wc.width = img.width;
        wc.height = img.height;
        const ctx = wc.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, img.width, img.height);
          ctx.drawImage(img, 0, 0);
        }
        workingCutoutCanvasRef.current = wc;

        if (entry.sourceUrl) {
          const srcImg = new Image();
          srcImg.onload = () => {
            const sc = cutoutSourceCanvasRef.current || document.createElement('canvas');
            sc.width = img.width;
            sc.height = img.height;
            const sCtx = sc.getContext('2d');
            if (sCtx) {
              sCtx.clearRect(0, 0, img.width, img.height);
              sCtx.drawImage(srcImg, 0, 0, img.width, img.height);
            }
            cutoutSourceCanvasRef.current = sc;
            framedSourceCanvasRef.current = sc;
            setRenderTick((t) => t + 1);
          };
          srcImg.src = entry.sourceUrl;
        } else if (cutoutSourceCanvasRef.current && cutoutSourceCanvasRef.current.width > 0) {
          framedSourceCanvasRef.current = cutoutSourceCanvasRef.current;
        } else if (baseImgRef.current) {
          const fsCanvas = framedSourceCanvasRef.current || document.createElement('canvas');
          drawImageFramedOnCanvas(baseImgRef.current, fsCanvas, Math.max(img.width, img.height));
          framedSourceCanvasRef.current = fsCanvas;
          cutoutSourceCanvasRef.current = fsCanvas;
        }

        restoreCanvasDataUrl(entry.protectMaskUrl, protectMaskCanvasRef, img.width, img.height);
        restoreCanvasDataUrl(entry.eraseMaskUrl, eraseMaskCanvasRef, img.width, img.height);
        setHasPendingGuides(Boolean(entry.hasPendingGuides));
        setRenderTick((t) => t + 1);
      };
      img.src = entry.cutoutUrl;
    },
    [drawImageFramedOnCanvas]
  );

  // Reset editor state cleanly when opening with a new image
  useEffect(() => {
    if (!isOpen || !initialImageBase64) return;
    setActiveTab('crop');
    setCropPreset('1:1');
    cutoutAppliedCropRef.current = '1:1';
    setZoom(1);
    setPanX(0);
    setPanY(0);
    setRotationDeg(0);
    setFlipH(false);
    setSharpness(0);
    setSoftBlur(0);
    setBgBokehBlur(0);
    setBrightness(0);
    setContrast(0);
    setSaturation(0);
    setWarmth(0);
    setPhotoStyle('original');

    setCutoutTool('pan');
    setBrushSize(22);
    setStageBackdrop('checker');
    setViewZoom(1);
    setViewPan({ x: 0, y: 0 });
    setIsGestureActive(false);
    activePointersRef.current.clear();
    preStrokeBackupRef.current = null;
    setFocusBox(null);
    setEdgeTightness(0);
    setDecontaminateColors(true);
    setContactShadow(0);
    setSmartExpand(true);
    setCutoutHistoryState({ entries: [], index: -1 });
    setHasPendingGuides(false);
    setCutoutEngineStatus('idle');
    setCutoutError(null);
    setShowBeforeCompare(false);
    workingCutoutCanvasRef.current = null;
    framedSourceCanvasRef.current = null;
    cutoutSourceCanvasRef.current = null;
    protectMaskCanvasRef.current = null;
    eraseMaskCanvasRef.current = null;

    const img = new Image();
    img.onload = () => {
      baseImgRef.current = img;
      setRenderTick((t) => t + 1);
    };
    img.src = initialImageBase64;
  }, [isOpen, initialImageBase64]);

  useEffect(() => {
    loadCutoutEntryIntoWorkingCanvases(activeHistoryEntry);
  }, [activeHistoryEntry, loadCutoutEntryIntoWorkingCanvases]);

  const pushHistorySnapshot = useCallback(
    (cutoutUrl: string, pendingGuidesOverride?: boolean) => {
      const nextEntry: CutoutHistoryEntry = {
        cutoutUrl,
        sourceUrl: cutoutSourceCanvasRef.current?.toDataURL('image/png'),
        protectMaskUrl: protectMaskCanvasRef.current?.toDataURL('image/png'),
        eraseMaskUrl: eraseMaskCanvasRef.current?.toDataURL('image/png'),
        hasPendingGuides:
          pendingGuidesOverride !== undefined ? pendingGuidesOverride : hasPendingGuides,
      };
      setCutoutHistoryState((prev) => {
        const sliced = prev.entries.slice(0, prev.index + 1);
        const next = [...sliced, nextEntry].slice(-14);
        return {
          entries: next,
          index: next.length - 1,
        };
      });
    },
    [hasPendingGuides]
  );

  const renderToCanvas = useCallback(
    (targetCanvas: HTMLCanvasElement, maxLongSide: number, forceOriginal = false, isInteractivePreview = false) => {
      const baseImg = baseImgRef.current;
      if (!baseImg) return;
      const { w, h } = getCropDimensions(maxLongSide);
      targetCanvas.width = w;
      targetCanvas.height = h;
      const ctx = targetCanvas.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, w, h);

      const drawFramed = (
        img: HTMLImageElement | HTMLCanvasElement,
        targetCtx: CanvasRenderingContext2D,
        filterCss: string
      ) => {
        targetCtx.save();
        targetCtx.filter = filterCss;
        const rotatedQuarter = rotationDeg % 180 !== 0;
        const srcW = rotatedQuarter ? img.height : img.width;
        const srcH = rotatedQuarter ? img.width : img.height;
        const baseScale = Math.max(w / Math.max(1, srcW), h / Math.max(1, srcH));
        const finalScale = baseScale * zoom;

        targetCtx.translate(w / 2 + (panX / 100) * (w * 0.45), h / 2 + (panY / 100) * (h * 0.45));
        targetCtx.rotate((rotationDeg * Math.PI) / 180);
        targetCtx.scale((flipH ? -1 : 1) * finalScale, finalScale);
        targetCtx.drawImage(img, -img.width / 2, -img.height / 2);
        targetCtx.restore();
      };

      const cutoutCanvas = workingCutoutCanvasRef.current;
      const compareOrBokehSource =
        cutoutCanvas && cutoutSourceCanvasRef.current ? cutoutSourceCanvasRef.current : baseImg;

      if (forceOriginal) {
        drawFramed(compareOrBokehSource, ctx, 'none');
        return;
      }

      const stylePreset = PHOTO_STYLES.find((s) => s.id === photoStyle);
      const bVal = 100 + brightness;
      const cVal = 100 + contrast;
      const sVal = Math.max(0, 100 + saturation);
      const blurPx = softBlur > 0 ? ` blur(${(softBlur * 0.4).toFixed(1)}px)` : '';
      const grayCss = stylePreset?.grayscale ? ' grayscale(100%)' : '';
      const filterString = `brightness(${bVal}%) contrast(${cVal}%) saturate(${sVal}%)${grayCss}${blurPx}`;

      if (cutoutCanvas && cutoutCanvas.width > 0) {
        if (bgBokehBlur > 0) {
          drawFramed(
            compareOrBokehSource,
            ctx,
            `brightness(${bVal}%) contrast(${cVal}%) saturate(${sVal}%)${grayCss} blur(${bgBokehBlur}px)`
          );
        }

        // Draw contact shadow directly beneath the opaque subject pixels
        if (contactShadow > 0) {
          const tempResized = document.createElement('canvas');
          tempResized.width = w;
          tempResized.height = h;
          const trCtx = tempResized.getContext('2d');
          if (trCtx) {
            drawFramed(cutoutCanvas, trCtx, 'none');
            const bounds = detectOpaqueBounds(tempResized);
            drawContactShadowBeneathSubject(ctx, bounds, contactShadow);
          }
        }

        // Draw cutout pixels in exact 1:1 synchronized framing with the base image
        drawFramed(cutoutCanvas, ctx, filterString);
      } else {
        drawFramed(baseImg, ctx, filterString);
      }

      if (sharpness > 0 || warmth !== 0) {
        try {
          const imgData = ctx.getImageData(0, 0, w, h);
          applyColorWarmthAndTone(imgData, warmth);
          applyConvolutionSharpen(imgData, sharpness);
          ctx.putImageData(imgData, 0, 0);
        } catch {
          // ignore
        }
      }

      // Draw interactive tool overlays only on preview canvas (never on final exported file!)
      if (isInteractivePreview && activeTab === 'cutout') {
        if (protectMaskCanvasRef.current && hasPendingGuides) {
          ctx.save();
          ctx.globalAlpha = 0.42;
          ctx.drawImage(protectMaskCanvasRef.current, 0, 0, w, h);
          ctx.restore();
        }
        if (eraseMaskCanvasRef.current && hasPendingGuides) {
          ctx.save();
          ctx.globalAlpha = 0.48;
          ctx.drawImage(eraseMaskCanvasRef.current, 0, 0, w, h);
          ctx.restore();
        }
        if (focusBox) {
          const fx = focusBox.x * w;
          const fy = focusBox.y * h;
          const fw = focusBox.w * w;
          const fh = focusBox.h * h;
          ctx.save();
          ctx.fillStyle = 'rgba(2, 6, 23, 0.42)';
          ctx.beginPath();
          ctx.rect(0, 0, w, h);
          ctx.rect(fx, fy, fw, fh);
          ctx.fill('evenodd');
          ctx.strokeStyle = '#10b981';
          ctx.lineWidth = 2.5;
          ctx.setLineDash([7, 5]);
          ctx.strokeRect(fx, fy, fw, fh);
          ctx.restore();
        }
      }

      // Universal interactive preview watermark (never drawn on internal export!)
      if (isInteractivePreview) {
        ctx.save();
        ctx.font = `700 ${Math.max(11, Math.round(w * 0.028))}px ui-monospace, SFMono-Regular, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const fracY of [0.24, 0.5, 0.76]) {
          ctx.save();
          ctx.translate(w / 2, h * fracY);
          ctx.rotate(-0.42);
          ctx.fillStyle = 'rgba(2, 6, 23, 0.42)';
          ctx.fillText('WHATSADS STUDIO · APERÇU PROTÉGÉ', 1, 1);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.46)';
          ctx.fillText('WHATSADS STUDIO · APERÇU PROTÉGÉ', 0, 0);
          ctx.restore();
        }
        ctx.restore();
      }
    },
    [
      getCropDimensions,
      zoom,
      panX,
      panY,
      rotationDeg,
      flipH,
      brightness,
      contrast,
      saturation,
      warmth,
      sharpness,
      softBlur,
      bgBokehBlur,
      contactShadow,
      photoStyle,
      activeTab,
      hasPendingGuides,
      focusBox,
    ]
  );

  useEffect(() => {
    if (!isOpen || !canvasRef.current || !baseImgRef.current) return;
    renderToCanvas(canvasRef.current, 560, showBeforeCompare, true);
  }, [isOpen, renderTick, renderToCanvas, showBeforeCompare]);

  const handleApplyStyle = (styleId: PhotoStyleId) => {
    const found = PHOTO_STYLES.find((s) => s.id === styleId);
    if (!found) return;
    setPhotoStyle(styleId);
    setBrightness(found.brightness);
    setContrast(found.contrast);
    setSaturation(found.saturation);
    setWarmth(found.warmth);
    setSharpness(found.sharpness);
  };

  const handleAutoEnhance = () => {
    handleApplyStyle('studio_hd');
  };

  const runServerCutout = async (opts?: {
    useCurrentCutoutAsBase?: boolean;
    overrideTightness?: number;
    overrideDecontaminate?: boolean;
  }) => {
    if (!baseImgRef.current) return;
    setRemovingBg(true);
    setCutoutError(null);
    try {
      const targetSide = 960;
      const useGuides = Boolean(opts?.useCurrentCutoutAsBase && workingCutoutCanvasRef.current);
      const hasTransformAfterCutout =
        cropPreset !== cutoutAppliedCropRef.current ||
        zoom !== 1 ||
        panX !== 0 ||
        panY !== 0 ||
        rotationDeg !== 0 ||
        flipH;

      const fsCanvas = document.createElement('canvas');
      let baseCutoutBase64: string | undefined;
      let protectMaskBase64: string | undefined;
      let eraseMaskBase64: string | undefined;

      if (useGuides && workingCutoutCanvasRef.current) {
        const srcBase = cutoutSourceCanvasRef.current || baseImgRef.current;
        if (hasTransformAfterCutout) {
          drawImageFramedOnCanvas(srcBase, fsCanvas, targetSide);
          const bakedCutout = document.createElement('canvas');
          drawImageFramedOnCanvas(workingCutoutCanvasRef.current, bakedCutout, targetSide);
          baseCutoutBase64 = bakedCutout.toDataURL('image/png');
          if (hasPendingGuides && protectMaskCanvasRef.current) {
            const bakedProtect = document.createElement('canvas');
            drawImageFramedOnCanvas(protectMaskCanvasRef.current, bakedProtect, targetSide);
            protectMaskBase64 = bakedProtect.toDataURL('image/png');
          }
          if (hasPendingGuides && eraseMaskCanvasRef.current) {
            const bakedErase = document.createElement('canvas');
            drawImageFramedOnCanvas(eraseMaskCanvasRef.current, bakedErase, targetSide);
            eraseMaskBase64 = bakedErase.toDataURL('image/png');
          }
        } else {
          fsCanvas.width = cutoutSourceCanvasRef.current?.width || workingCutoutCanvasRef.current.width;
          fsCanvas.height = cutoutSourceCanvasRef.current?.height || workingCutoutCanvasRef.current.height;
          fsCanvas.getContext('2d')?.drawImage(srcBase, 0, 0, fsCanvas.width, fsCanvas.height);
          baseCutoutBase64 = workingCutoutCanvasRef.current.toDataURL('image/png');
          if (hasPendingGuides) {
            if (protectMaskCanvasRef.current) {
              protectMaskBase64 = protectMaskCanvasRef.current.toDataURL('image/png');
            }
            if (eraseMaskCanvasRef.current) {
              eraseMaskBase64 = eraseMaskCanvasRef.current.toDataURL('image/png');
            }
          }
        }
      } else {
        drawImageFramedOnCanvas(baseImgRef.current, fsCanvas, targetSide);
      }

      // Persist an immutable snapshot of the exact framed source that produced this cutout
      const immutableSource = document.createElement('canvas');
      immutableSource.width = fsCanvas.width;
      immutableSource.height = fsCanvas.height;
      immutableSource.getContext('2d')?.drawImage(fsCanvas, 0, 0);
      cutoutSourceCanvasRef.current = immutableSource;
      framedSourceCanvasRef.current = immutableSource;

      const sourceDataUrl = fsCanvas.toDataURL('image/png');

      const tightnessVal = opts?.overrideTightness ?? edgeTightness;
      const decontamVal = opts?.overrideDecontaminate ?? decontaminateColors;

      let clientCutoutPrecomputed = false;
      if (!useGuides) {
        setCutoutStageLabel('Détourage local dans votre navigateur...');
        const browserRes = await runBrowserNeuralCutout(sourceDataUrl, {
          maxSide: targetSide,
          focusBox: focusBox || null,
          forceRun: true,
          decontaminateColors: decontamVal,
          onStage: (lbl) => setCutoutStageLabel(lbl),
        });
        if (browserRes) {
          // If cutout is free (0 cr.) and tightness is 0, apply instantly without hitting the server
          if (cutoutCreditsCost === 0 && tightnessVal === 0) {
            cutoutAppliedCropRef.current = cropPreset;
            setZoom(1);
            setPanX(0);
            setPanY(0);
            setRotationDeg(0);
            setFlipH(false);

            ensureMaskCanvasesSized(browserRes.width || fsCanvas.width, browserRes.height || fsCanvas.height, true);
            setCutoutEngineStatus('ai_ok');
            setBgBokehBlur(0);
            pushHistorySnapshot(browserRes.cutoutDataUrl, false);
            if (cutoutTool === 'focus') {
              setCutoutTool('pan');
            }
            return;
          }
          // Otherwise send pre-cut transparent PNG to server only for tightness/credit accounting (0 server ONNX)
          baseCutoutBase64 = browserRes.cutoutDataUrl;
          clientCutoutPrecomputed = true;
        }
      }

      setCutoutStageLabel('Finalisation des contours...');
      const res = await apiRequest<{
        cutoutBase64: string;
        width: number;
        height: number;
        engineUsed: string;
        aiSucceeded: boolean;
        creditsSpent?: number;
      }>('/api/v1/ai-studio/remove-background', {
        method: 'POST',
        body: {
          campaignId: campaignId || undefined,
          draftId: draftId || undefined,
          imageBase64: sourceDataUrl,
          focusBox: !useGuides ? focusBox : null,
          baseCutoutBase64,
          protectMaskBase64,
          eraseMaskBase64,
          clientCutoutPrecomputed,
          smartExpand,
          edgeTightness: tightnessVal,
          decontaminateColors: decontamVal,
        },
      });

      // Reset crop transforms because framing is now baked 1:1 into cutoutSource & workingCutout
      cutoutAppliedCropRef.current = cropPreset;
      setZoom(1);
      setPanX(0);
      setPanY(0);
      setRotationDeg(0);
      setFlipH(false);

      ensureMaskCanvasesSized(res.width || fsCanvas.width, res.height || fsCanvas.height, true);
      setCutoutEngineStatus(res.aiSucceeded ? 'ai_ok' : 'fallback_warning');
      setBgBokehBlur(0);
      pushHistorySnapshot(res.cutoutBase64, false);
      if (cutoutTool === 'focus') {
        setCutoutTool('pan');
      }
      if (res.creditsSpent && res.creditsSpent > 0) {
        onCreditsChanged?.();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur lors du détourage.';
      setCutoutError(msg);
      if (
        (err instanceof ApiError && err.status === 402) ||
        msg.toLowerCase().includes('crédit') ||
        msg.toLowerCase().includes('solde') ||
        msg.toLowerCase().includes('essai')
      ) {
        onInsufficientCredits?.();
      }
    } finally {
      setRemovingBg(false);
      setCutoutStageLabel(null);
    }
  };

  const paintBrushSegment = (
    tool: 'protect' | 'erase',
    x0: number,
    y0: number,
    x1: number,
    y1: number
  ) => {
    const wc = workingCutoutCanvasRef.current;
    const fs = cutoutSourceCanvasRef.current || framedSourceCanvasRef.current;
    const previewCanvas = canvasRef.current;
    if (!wc || !fs || !previewCanvas) return;

    // Invert drawFramed affine transform so brush maps 1:1 even if user panned/zoomed/rotated after cutout
    const pw = Math.max(1, previewCanvas.width);
    const ph = Math.max(1, previewCanvas.height);
    const rotatedQuarter = rotationDeg % 180 !== 0;
    const srcW = rotatedQuarter ? wc.height : wc.width;
    const srcH = rotatedQuarter ? wc.width : wc.height;
    const baseScale = Math.max(pw / Math.max(1, srcW), ph / Math.max(1, srcH));
    const finalScale = Math.max(0.01, baseScale * zoom);
    const rad = (-rotationDeg * Math.PI) / 180;
    const cosR = Math.cos(rad);
    const sinR = Math.sin(rad);
    const tx = pw / 2 + (panX / 100) * (pw * 0.45);
    const ty = ph / 2 + (panY / 100) * (ph * 0.45);
    const mapPreviewPointToWorking = (px: number, py: number) => {
      const dx = px - tx;
      const dy = py - ty;
      const rx = dx * cosR - dy * sinR;
      const ry = dx * sinR + dy * cosR;
      return {
        x: rx / ((flipH ? -1 : 1) * finalScale) + wc.width / 2,
        y: ry / finalScale + wc.height / 2,
      };
    };

    const p0 = mapPreviewPointToWorking(x0, y0);
    const p1 = mapPreviewPointToWorking(x1, y1);
    const wx0 = p0.x;
    const wy0 = p0.y;
    const wx1 = p1.x;
    const wy1 = p1.y;
    const radius = Math.max(3, (brushSize / 2) / finalScale);

    const wcCtx = wc.getContext('2d');
    if (!wcCtx) return;

    const steps = Math.max(1, Math.ceil(Math.hypot(wx1 - wx0, wy1 - wy0) / Math.max(2, radius * 0.35)));

    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const cx = wx0 + (wx1 - wx0) * t;
      const cy = wy0 + (wy1 - wy0) * t;

      if (tool === 'protect') {
        // Restore original RGB pixels directly onto working cutout in real time!
        wcCtx.save();
        wcCtx.beginPath();
        wcCtx.arc(cx, cy, radius, 0, Math.PI * 2);
        wcCtx.clip();
        wcCtx.drawImage(fs, 0, 0, wc.width, wc.height);
        wcCtx.restore();

        // Record green guide stroke
        const pCtx = protectMaskCanvasRef.current?.getContext('2d');
        if (pCtx) {
          pCtx.fillStyle = '#22c55e';
          pCtx.beginPath();
          pCtx.arc(cx, cy, radius, 0, Math.PI * 2);
          pCtx.fill();
        }
        // Remove any previous red erase mark under protected stroke
        const eCtx = eraseMaskCanvasRef.current?.getContext('2d');
        if (eCtx) {
          eCtx.save();
          eCtx.globalCompositeOperation = 'destination-out';
          eCtx.beginPath();
          eCtx.arc(cx, cy, radius, 0, Math.PI * 2);
          eCtx.fill();
          eCtx.restore();
        }
      } else {
        // Soft-feathered instant erase on working cutout
        wcCtx.save();
        wcCtx.globalCompositeOperation = 'destination-out';
        const grad = wcCtx.createRadialGradient(cx, cy, radius * 0.55, cx, cy, radius);
        grad.addColorStop(0, 'rgba(0,0,0,1)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        wcCtx.fillStyle = grad;
        wcCtx.beginPath();
        wcCtx.arc(cx, cy, radius, 0, Math.PI * 2);
        wcCtx.fill();
        wcCtx.restore();

        // Record red guide stroke
        const eCtx = eraseMaskCanvasRef.current?.getContext('2d');
        if (eCtx) {
          eCtx.fillStyle = '#ef4444';
          eCtx.beginPath();
          eCtx.arc(cx, cy, radius, 0, Math.PI * 2);
          eCtx.fill();
        }
        // Clear any green mark under erase stroke
        const pCtx = protectMaskCanvasRef.current?.getContext('2d');
        if (pCtx) {
          pCtx.save();
          pCtx.globalCompositeOperation = 'destination-out';
          pCtx.beginPath();
          pCtx.arc(cx, cy, radius, 0, Math.PI * 2);
          pCtx.fill();
          pCtx.restore();
        }
      }
    }

    setHasPendingGuides(true);
    setRenderTick((t) => t + 1);
  };

  const MIN_VIEW_ZOOM = 0.5;
  const MAX_VIEW_ZOOM = 4;

  const clampViewZoom = (z: number) =>
    Math.max(MIN_VIEW_ZOOM, Math.min(MAX_VIEW_ZOOM, Math.round(z * 100) / 100));

  const clampViewPanForZoom = useCallback((nx: number, ny: number, targetZoom: number) => {
    const cw = canvasRef.current?.offsetWidth || 260;
    const ch = canvasRef.current?.offsetHeight || 260;
    const maxPanX = Math.max(90, Math.round((cw * Math.max(1, targetZoom)) / 2 + 40));
    const maxPanY = Math.max(90, Math.round((ch * Math.max(1, targetZoom)) / 2 + 40));
    return {
      x: Math.max(-maxPanX, Math.min(maxPanX, Math.round(nx))),
      y: Math.max(-maxPanY, Math.min(maxPanY, Math.round(ny))),
    };
  }, []);

  const stepViewZoom = (delta: number) => {
    const prevZ = viewZoomRef.current;
    const nextZ = clampViewZoom(prevZ + delta);
    setViewZoom(nextZ);
    if (nextZ === 1) {
      setViewPan({ x: 0, y: 0 });
    } else {
      const ratio = nextZ / Math.max(0.1, prevZ);
      setViewPan((prev) => clampViewPanForZoom(prev.x * ratio, prev.y * ratio, nextZ));
    }
  };

  useEffect(() => {
    const stageEl = stageContainerRef.current;
    if (!isOpen || !stageEl) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const rawDelta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (!rawDelta) return;

      if (activeTabRef.current === 'crop') {
        const step = -Math.sign(rawDelta) * Math.min(0.25, Math.max(0.05, Math.abs(rawDelta) * 0.0015));
        const nextCropZoom = Math.max(1, Math.min(2.6, Math.round((zoomRef.current + step) * 100) / 100));
        setZoom(nextCropZoom);
        return;
      }

      const prevZ = viewZoomRef.current;
      const zoomFactor = Math.exp(-Math.max(-180, Math.min(180, rawDelta)) * 0.0022);
      const nextZ = clampViewZoom(prevZ * zoomFactor);
      if (nextZ === prevZ) return;

      const stageRect = stageEl.getBoundingClientRect();
      const cx0 = stageRect.left + stageRect.width / 2;
      const cy0 = stageRect.top + stageRect.height / 2;
      const dx = e.clientX - cx0;
      const dy = e.clientY - cy0;
      const prevPan = viewPanRef.current;
      const ratio = nextZ / Math.max(0.1, prevZ);
      const nextPanX = dx - (dx - prevPan.x) * ratio;
      const nextPanY = dy - (dy - prevPan.y) * ratio;
      const clampedPan = clampViewPanForZoom(nextPanX, nextPanY, nextZ);

      setViewZoom(nextZ);
      setViewPan(clampedPan);
    };

    stageEl.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      stageEl.removeEventListener('wheel', onWheel);
    };
  }, [isOpen, clampViewPanForZoom]);

  if (!isOpen) return null;

  const capturePreStrokeBackup = () => {
    const captureCanvas = (c: HTMLCanvasElement | null) => {
      if (!c || c.width <= 0 || c.height <= 0) return null;
      try {
        return c.getContext('2d')?.getImageData(0, 0, c.width, c.height) || null;
      } catch {
        return null;
      }
    };
    preStrokeBackupRef.current = {
      working: captureCanvas(workingCutoutCanvasRef.current),
      protect: captureCanvas(protectMaskCanvasRef.current),
      erase: captureCanvas(eraseMaskCanvasRef.current),
      hadPendingGuides: hasPendingGuides,
    };
  };

  const restorePreStrokeBackup = () => {
    const backup = preStrokeBackupRef.current;
    if (!backup) return;
    const restoreCanvas = (c: HTMLCanvasElement | null, data: ImageData | null) => {
      if (!c || !data) return;
      c.getContext('2d')?.putImageData(data, 0, 0);
    };
    restoreCanvas(workingCutoutCanvasRef.current, backup.working);
    restoreCanvas(protectMaskCanvasRef.current, backup.protect);
    restoreCanvas(eraseMaskCanvasRef.current, backup.erase);
    setHasPendingGuides(backup.hadPendingGuides);
    preStrokeBackupRef.current = null;
    setRenderTick((t) => t + 1);
  };

  const getCanvasPointerCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { cx: 0, cy: 0, nx: 0, ny: 0 };
    const rect = canvas.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    return {
      cx: nx * canvas.width,
      cy: ny * canvas.height,
      nx,
      ny,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if browser declines capture
    }
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Multi-touch 2-finger pinch-to-zoom + pan directly inside image
    if (activePointersRef.current.size >= 2) {
      const st = pointerRef.current;
      if ((st.mode === 'protect' || st.mode === 'erase') && st.paintedAny) {
        restorePreStrokeBackup();
        st.paintedAny = false;
      }
      if (st.mode === 'focus' && focusBox && focusBox.w < 0.05 && focusBox.h < 0.05) {
        setFocusBox(null);
      }
      const pts = Array.from(activePointersRef.current.values());
      const p1 = pts[0];
      const p2 = pts[1];
      const dist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      const midX = (p1.x + p2.x) / 2;
      const midY = (p1.y + p2.y) / 2;

      pinchRef.current = {
        startDist: dist,
        startZoom: viewZoomRef.current,
        startCropZoom: zoomRef.current,
        startViewPanX: viewPanRef.current.x,
        startViewPanY: viewPanRef.current.y,
        startMidX: midX,
        startMidY: midY,
        startCropPanX: panXRef.current,
        startCropPanY: panYRef.current,
      };
      pointerRef.current = {
        ...pointerRef.current,
        active: true,
        mode: 'pinch',
        paintedAny: false,
      };
      setIsGestureActive(true);
      return;
    }

    if (activeTab !== 'cutout') {
      if (activeTab === 'crop') {
        pointerRef.current = {
          ...pointerRef.current,
          active: true,
          mode: 'crop_pan',
          startX: e.clientX,
          startY: e.clientY,
          origPanX: panX,
          origPanY: panY,
        };
      } else {
        pointerRef.current = {
          ...pointerRef.current,
          active: true,
          mode: 'pan',
          startX: e.clientX,
          startY: e.clientY,
          origViewPanX: viewPan.x,
          origViewPanY: viewPan.y,
        };
      }
      setIsGestureActive(true);
      return;
    }

    const { cx, cy, nx, ny } = getCanvasPointerCoords(e.clientX, e.clientY);

    if ((cutoutTool === 'protect' || cutoutTool === 'erase') && workingCutoutCanvasRef.current) {
      capturePreStrokeBackup();
      pointerRef.current = {
        ...pointerRef.current,
        active: true,
        mode: cutoutTool,
        lastCanvasX: cx,
        lastCanvasY: cy,
        paintedAny: true,
      };
      paintBrushSegment(cutoutTool, cx, cy, cx, cy);
      return;
    }

    if (cutoutTool === 'focus') {
      pointerRef.current = {
        ...pointerRef.current,
        active: true,
        mode: 'focus',
        focusStartX: nx,
        focusStartY: ny,
      };
      setFocusBox({ x: nx, y: ny, w: 0.02, h: 0.02 });
      return;
    }

    pointerRef.current = {
      ...pointerRef.current,
      active: true,
      mode: 'pan',
      startX: e.clientX,
      startY: e.clientY,
      origViewPanX: viewPan.x,
      origViewPanY: viewPan.y,
    };
    setIsGestureActive(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    const st = pointerRef.current;
    if (!st.active) return;

    if (st.mode === 'pinch' && activePointersRef.current.size >= 2) {
      const pts = Array.from(activePointersRef.current.values());
      const p1 = pts[0];
      const p2 = pts[1];
      const dist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      const midX = (p1.x + p2.x) / 2;
      const midY = (p1.y + p2.y) / 2;
      const g = pinchRef.current;
      const scaleRatio = dist / Math.max(10, g.startDist);

      if (activeTabRef.current === 'crop') {
        const nextCropZ = Math.max(1, Math.min(2.6, Math.round(g.startCropZoom * scaleRatio * 100) / 100));
        const dx = ((midX - g.startMidX) / 140) * 100;
        const dy = ((midY - g.startMidY) / 140) * 100;
        setZoom(nextCropZ);
        setPanX(Math.max(-100, Math.min(100, Math.round(g.startCropPanX + dx))));
        setPanY(Math.max(-100, Math.min(100, Math.round(g.startCropPanY + dy))));
        return;
      }

      const nextZ = clampViewZoom(g.startZoom * scaleRatio);
      const stageRect = stageContainerRef.current?.getBoundingClientRect();
      const cx0 = stageRect ? stageRect.left + stageRect.width / 2 : g.startMidX;
      const cy0 = stageRect ? stageRect.top + stageRect.height / 2 : g.startMidY;
      const dx1 = g.startMidX - cx0;
      const dy1 = g.startMidY - cy0;
      const dx2 = midX - cx0;
      const dy2 = midY - cy0;
      const zRatio = nextZ / Math.max(0.1, g.startZoom);
      const nextPx = dx2 - (dx1 - g.startViewPanX) * zRatio;
      const nextPy = dy2 - (dy1 - g.startViewPanY) * zRatio;

      setViewZoom(nextZ);
      setViewPan(clampViewPanForZoom(nextPx, nextPy, nextZ));
      return;
    }

    if (st.mode === 'pinch_cooldown') return;

    if (st.mode === 'crop_pan') {
      const dx = ((e.clientX - st.startX) / 140) * 100;
      const dy = ((e.clientY - st.startY) / 140) * 100;
      setPanX(Math.max(-100, Math.min(100, Math.round(st.origPanX + dx))));
      setPanY(Math.max(-100, Math.min(100, Math.round(st.origPanY + dy))));
      return;
    }

    if (st.mode === 'pan') {
      const dx = e.clientX - st.startX;
      const dy = e.clientY - st.startY;
      setViewPan(clampViewPanForZoom(st.origViewPanX + dx, st.origViewPanY + dy, viewZoomRef.current));
      return;
    }

    const { cx, cy, nx, ny } = getCanvasPointerCoords(e.clientX, e.clientY);

    if (st.mode === 'focus') {
      const x = Math.min(st.focusStartX, nx);
      const y = Math.min(st.focusStartY, ny);
      const w = Math.max(0.04, Math.abs(nx - st.focusStartX));
      const h = Math.max(0.04, Math.abs(ny - st.focusStartY));
      setFocusBox({ x, y, w, h });
      return;
    }

    if ((st.mode === 'protect' || st.mode === 'erase') && workingCutoutCanvasRef.current) {
      paintBrushSegment(st.mode, st.lastCanvasX, st.lastCanvasY, cx, cy);
      st.lastCanvasX = cx;
      st.lastCanvasY = cy;
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    const st = pointerRef.current;
    if (!st.active) return;

    if (st.mode === 'pinch' || st.mode === 'pinch_cooldown') {
      if (activePointersRef.current.size > 0) {
        st.mode = 'pinch_cooldown';
        return;
      }
      st.active = false;
      setIsGestureActive(false);
      return;
    }

    st.active = false;
    setIsGestureActive(false);
    preStrokeBackupRef.current = null;

    if ((st.mode === 'protect' || st.mode === 'erase') && st.paintedAny && workingCutoutCanvasRef.current) {
      st.paintedAny = false;
      pushHistorySnapshot(workingCutoutCanvasRef.current.toDataURL('image/png'), true);
    }
    if (st.mode === 'focus' && focusBox && (focusBox.w < 0.08 || focusBox.h < 0.08)) {
      setFocusBox(null);
    }
  };

  const handleUndoCutout = () => {
    setCutoutHistoryState((prev) => {
      if (prev.index <= 0) return prev;
      return { ...prev, index: prev.index - 1 };
    });
  };

  const handleRedoCutout = () => {
    setCutoutHistoryState((prev) => {
      if (prev.index >= prev.entries.length - 1) return prev;
      return { ...prev, index: prev.index + 1 };
    });
  };

  const handleResetAll = () => {
    setCropPreset('1:1');
    cutoutAppliedCropRef.current = '1:1';
    setZoom(1);
    setPanX(0);
    setPanY(0);
    setRotationDeg(0);
    setFlipH(false);
    setSharpness(0);
    setSoftBlur(0);
    setBgBokehBlur(0);
    setBrightness(0);
    setContrast(0);
    setSaturation(0);
    setWarmth(0);
    setPhotoStyle('original');
    setCutoutTool('pan');
    setViewZoom(1);
    setViewPan({ x: 0, y: 0 });
    setFocusBox(null);
    setEdgeTightness(0);
    setContactShadow(0);
    setCutoutHistoryState({ entries: [], index: -1 });
    setHasPendingGuides(false);
    setCutoutEngineStatus('idle');
    setCutoutError(null);
    workingCutoutCanvasRef.current = null;
    framedSourceCanvasRef.current = null;
    cutoutSourceCanvasRef.current = null;
    protectMaskCanvasRef.current = null;
    eraseMaskCanvasRef.current = null;
  };

  const handleExportFinal = () => {
    if (!baseImgRef.current) return;
    const exportCanvas = document.createElement('canvas');
    renderToCanvas(exportCanvas, 1080, false, false);
    const keepPng = Boolean(workingCutoutCanvasRef.current && bgBokehBlur === 0);

    if (keepPng) {
      // Trim excess empty transparent margin (leaving 3% breathing space) so the subject fills template cards richly
      const bounds = detectOpaqueBounds(exportCanvas);
      if (bounds.found) {
        const bw = Math.max(40, bounds.maxX - bounds.minX + 1);
        const bh = Math.max(40, bounds.maxY - bounds.minY + 1);
        const padX = Math.round(bw * 0.03);
        const padY = Math.round(bh * 0.03);
        const sx = Math.max(0, bounds.minX - padX);
        const sy = Math.max(0, bounds.minY - padY);
        const sw = Math.min(exportCanvas.width - sx, bw + padX * 2);
        const sh = Math.min(exportCanvas.height - sy, bh + padY * 2);
        const trimmedCanvas = document.createElement('canvas');
        trimmedCanvas.width = sw;
        trimmedCanvas.height = sh;
        const tCtx = trimmedCanvas.getContext('2d');
        if (tCtx) {
          tCtx.drawImage(exportCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
          onApply(trimmedCanvas.toDataURL('image/png'));
          onClose();
          return;
        }
      }
    }

    const outUrl = exportCanvas.toDataURL(keepPng ? 'image/png' : 'image/jpeg', 0.92);
    onApply(outUrl);
    onClose();
  };

  const stageBgStyle: React.CSSProperties =
    stageBackdrop === 'white'
      ? { backgroundColor: '#ffffff' }
      : stageBackdrop === 'dark'
      ? { backgroundColor: '#020617' }
      : stageBackdrop === 'stage'
      ? stagePreviewBgUrl
        ? {
            backgroundImage: `url(${stagePreviewBgUrl})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            backgroundColor: stagePreviewColor || '#0f172a',
          }
        : { backgroundColor: stagePreviewColor || '#0f172a' }
      : {
          backgroundImage:
            'linear-gradient(45deg, #1e293b 25%, transparent 25%), linear-gradient(-45deg, #1e293b 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1e293b 75%), linear-gradient(-45deg, transparent 75%, #1e293b 75%)',
          backgroundSize: '18px 18px',
          backgroundPosition: '0 0, 0 9px, 9px -9px, -9px 0',
          backgroundColor: '#0f172a',
        };

  const cursorClass =
    activeTab === 'cutout' && (cutoutTool === 'protect' || cutoutTool === 'erase' || cutoutTool === 'focus')
      ? 'cursor-crosshair'
      : 'cursor-grab active:cursor-grabbing';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-full sm:max-w-2xl rounded-t-3xl sm:rounded-2xl max-h-[95vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Mobile grab handle */}
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mt-2.5 shrink-0" />

        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">{title}</h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Recadrage · Détourage Zéro-Perte · Netteté · Styles en direct
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleResetAll}
              className="px-2.5 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <Undo2 className="w-3.5 h-3.5" />
              Réinitialiser
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center shrink-0"
              aria-label="Fermer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Interactive Canvas Preview */}
        <div className="relative bg-slate-950 flex flex-col items-center justify-center p-3 sm:p-4 min-h-[240px] sm:min-h-[280px] shrink-0 gap-2.5">
          <div
            ref={stageContainerRef}
            className={`relative max-w-full max-h-[34vh] rounded-xl overflow-hidden border border-slate-700/80 touch-none select-none ${cursorClass}`}
            style={{ ...stageBgStyle, WebkitTouchCallout: 'none' }}
            onContextMenu={(e) => e.preventDefault()}
            onDragStart={(e) => e.preventDefault()}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            title="Molette souris ou pincement à 2 doigts pour zoomer / dézoomer"
          >
            <canvas
              ref={canvasRef}
              onContextMenu={(e) => e.preventDefault()}
              className={`max-h-[33vh] w-auto h-auto block mx-auto origin-center pointer-events-none select-none ${
                isGestureActive ? '' : 'transition-transform duration-75'
              }`}
              style={
                activeTab !== 'crop' && (viewZoom !== 1 || viewPan.x !== 0 || viewPan.y !== 0)
                  ? { transform: `translate(${viewPan.x}px, ${viewPan.y}px) scale(${viewZoom})` }
                  : undefined
              }
            />
          </div>

          {/* Preview Stage Bottom Bar: Background Test Switcher + Zoom -/+ + Compare / Auto HD */}
          <div className="w-full flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 p-1 rounded-xl">
              {[
                { id: 'checker', label: 'Damier' },
                { id: 'white', label: 'Blanc' },
                { id: 'dark', label: 'Sombre' },
                ...(stagePreviewBgUrl || stagePreviewColor ? [{ id: 'stage', label: 'Décor' }] : []),
              ].map((bgOpt) => (
                <button
                  key={bgOpt.id}
                  type="button"
                  onClick={() => setStageBackdrop(bgOpt.id as StageBackdropMode)}
                  className={`px-2.5 min-h-[32px] rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 ${
                    stageBackdrop === bgOpt.id
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {bgOpt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 ml-auto">
              {activeTab !== 'crop' && (
                <div
                  className="flex items-center bg-slate-900 border border-slate-700 rounded-lg overflow-hidden"
                  title="Zoomer / Dézoomer (ou utilisez la molette / 2 doigts sur l’image)"
                >
                  <button
                    type="button"
                    disabled={viewZoom <= MIN_VIEW_ZOOM}
                    onClick={() => stepViewZoom(-0.25)}
                    className="px-2 min-h-[34px] text-slate-200 hover:bg-slate-800 disabled:opacity-40 flex items-center justify-center"
                    aria-label="Dézoomer"
                    title="Dézoomer (-)"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setViewZoom(1);
                      setViewPan({ x: 0, y: 0 });
                    }}
                    className={`px-2 min-h-[34px] text-[11px] font-bold border-x border-slate-700 tabular-nums whitespace-nowrap ${
                      viewZoom !== 1
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-200 hover:bg-slate-800'
                    }`}
                    title="Réinitialiser le zoom à 1x"
                  >
                    {Number(viewZoom.toFixed(2))}x
                  </button>
                  <button
                    type="button"
                    disabled={viewZoom >= MAX_VIEW_ZOOM}
                    onClick={() => stepViewZoom(0.25)}
                    className="px-2 min-h-[34px] text-slate-200 hover:bg-slate-800 disabled:opacity-40 flex items-center justify-center"
                    aria-label="Zoomer"
                    title="Zoomer (+)"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => setShowBeforeCompare((v) => !v)}
                className={`px-2.5 min-h-[34px] rounded-lg text-[11px] font-bold flex items-center gap-1 border transition-colors whitespace-nowrap shrink-0 ${
                  showBeforeCompare
                    ? 'bg-amber-500 text-slate-950 border-amber-400'
                    : 'bg-slate-900 text-white border-slate-700 hover:bg-slate-800'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                {showBeforeCompare ? 'Original' : 'Avant / Après'}
              </button>
              <button
                type="button"
                onClick={handleAutoEnhance}
                className="px-2.5 min-h-[34px] rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Auto HD
              </button>
            </div>
          </div>
        </div>

        {/* Scrollable Tool Controls */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* 4 Thumb-Friendly Editor Tabs */}
          <div className="grid grid-cols-4 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
            {[
              { id: 'crop', label: 'Recadrer', icon: Crop },
              { id: 'cutout', label: 'Détourage', icon: Eraser },
              { id: 'adjust', label: 'Netteté/Coul.', icon: SlidersHorizontal },
              { id: 'style', label: 'Style', icon: Wand2 },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id as EditorTab)}
                  className={`min-h-[42px] px-1.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {activeTab === 'crop' && (
            <div className="space-y-3">
              <div>
                <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Format de recadrage (glissez l’image au doigt pour cadrer)
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {CROP_RATIOS.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setCropPreset(r.id)}
                      className={`min-h-[42px] rounded-xl border text-xs font-bold whitespace-nowrap ${
                        cropPreset === r.id
                          ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  <div className="flex justify-between mb-1">
                    <span>Zoom</span>
                    <span className="font-mono tabular-nums">{zoom.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={2.6}
                    step={0.05}
                    value={zoom}
                    onChange={(e) => setZoom(Number(e.target.value))}
                    className="w-full accent-emerald-600 h-2"
                  />
                </label>

                <div className="flex items-end gap-2">
                  <button
                    type="button"
                    onClick={() => setRotationDeg((d) => (d + 90) % 360)}
                    className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    Pivoter 90°
                  </button>
                  <button
                    type="button"
                    onClick={() => setFlipH((f) => !f)}
                    className={`flex-1 min-h-[44px] rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap ${
                      flipH
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <FlipHorizontal className="w-3.5 h-3.5" />
                    Miroir
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'cutout' && (
            <div className="space-y-3">
              {/* Primary Cutout CTA + Undo / Redo + Keep Background */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={removingBg || !cutoutEnabled}
                  onClick={() => void runServerCutout({ useCurrentCutoutAsBase: false })}
                  className="flex-1 min-h-[46px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-extrabold flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Eraser className="w-4 h-4 shrink-0" />
                  {!cutoutEnabled
                    ? 'Détourage suspendu par l’admin'
                    : removingBg
                    ? cutoutStageLabel || 'Détourage IA en cours...'
                    : `${activeCutoutDataUrl ? 'Re-détourer par IA' : 'Supprimer l’arrière-plan'} (${cutoutCreditsCost > 0 ? `${cutoutCreditsCost} cr.` : 'Gratuit · 0 cr.'})`}
                </button>

                {cutoutHistory.length > 1 && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={historyIndex <= 0}
                      onClick={handleUndoCutout}
                      className="w-11 min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 disabled:opacity-40 text-slate-700 dark:text-slate-200 flex items-center justify-center"
                      aria-label="Annuler"
                      title="Annuler"
                    >
                      <Undo2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={historyIndex >= cutoutHistory.length - 1}
                      onClick={handleRedoCutout}
                      className="w-11 min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 disabled:opacity-40 text-slate-700 dark:text-slate-200 flex items-center justify-center"
                      aria-label="Rétablir"
                      title="Rétablir"
                    >
                      <Redo2 className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {activeCutoutDataUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setCutoutHistoryState({ entries: [], index: -1 });
                      workingCutoutCanvasRef.current = null;
                      framedSourceCanvasRef.current = null;
                      cutoutSourceCanvasRef.current = null;
                      setBgBokehBlur(0);
                      setContactShadow(0);
                      setHasPendingGuides(false);
                      setCutoutEngineStatus('idle');
                    }}
                    className="min-h-[46px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                  >
                    Fond réel
                  </button>
                )}
              </div>

              {/* Focus Subject Box + Protect & Erase Brush Toolbar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={() => setCutoutTool('pan')}
                  className={`min-h-[42px] px-2.5 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 whitespace-nowrap ${
                    cutoutTool === 'pan'
                      ? 'border-slate-900 dark:border-white bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <Move className="w-3.5 h-3.5 shrink-0" />
                  Déplacer
                </button>
                <button
                  type="button"
                  onClick={() => setCutoutTool('focus')}
                  className={`min-h-[42px] px-2.5 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 whitespace-nowrap ${
                    cutoutTool === 'focus'
                      ? 'border-amber-600 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <Scan className="w-3.5 h-3.5 shrink-0" />
                  Cible Sujet
                </button>
                <button
                  type="button"
                  disabled={!activeCutoutDataUrl}
                  onClick={() => setCutoutTool('protect')}
                  className={`min-h-[42px] px-2.5 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-45 ${
                    cutoutTool === 'protect'
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  Protéger (Vert)
                </button>
                <button
                  type="button"
                  disabled={!activeCutoutDataUrl}
                  onClick={() => setCutoutTool('erase')}
                  className={`min-h-[42px] px-2.5 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-45 ${
                    cutoutTool === 'erase'
                      ? 'border-rose-600 bg-rose-600 text-white'
                      : 'border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  <Paintbrush className="w-3.5 h-3.5 shrink-0" />
                  Effacer (Rouge)
                </button>
              </div>

              {focusBox && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200">
                  <span>Cadre « Cible Sujet » actif : cliquez sur Supprimer l’arrière-plan pour cibler cette zone.</span>
                  <button
                    type="button"
                    onClick={() => setFocusBox(null)}
                    className="font-bold underline whitespace-nowrap shrink-0"
                  >
                    Effacer cadre
                  </button>
                </div>
              )}

              {/* Brush Size + Smart Guided Refine CTA when using Green/Red brushes */}
              {(cutoutTool === 'protect' || cutoutTool === 'erase') && activeCutoutDataUrl && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="flex-1 min-w-[160px] text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      <div className="flex justify-between mb-1">
                        <span>Taille du pinceau</span>
                        <span className="font-mono tabular-nums">{brushSize}px</span>
                      </div>
                      <input
                        type="range"
                        min={6}
                        max={56}
                        step={2}
                        value={brushSize}
                        onChange={(e) => setBrushSize(Number(e.target.value))}
                        className="w-full accent-emerald-600 h-2"
                      />
                    </label>
                    <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={smartExpand}
                        onChange={(e) => setSmartExpand(e.target.checked)}
                        className="w-4 h-4 accent-emerald-600 rounded"
                      />
                      Propagation intelligente
                    </label>
                  </div>

                  {hasPendingGuides && (
                    <button
                      type="button"
                      disabled={removingBg || !cutoutEnabled}
                      onClick={() => void runServerCutout({ useCurrentCutoutAsBase: true })}
                      className="w-full min-h-[42px] px-3 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 disabled:opacity-50 text-xs font-extrabold flex items-center justify-center gap-2 whitespace-nowrap"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {removingBg
                        ? 'Affinage IA...'
                        : 'Affiner les contours autour des tracés (0 cr. · inclus)'}
                    </button>
                  )}
                </div>
              )}

              {cutoutError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">
                  {cutoutError}
                </div>
              )}

              {cutoutEngineStatus === 'fallback_warning' && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900">
                  La scène est très complexe : tracez un cadre « Cible Sujet » autour de votre produit ou utilisez les pinceaux Protéger / Effacer pour guider la découpe.
                </div>
              )}

              {activeCutoutDataUrl ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-3">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                    <span>Sujet isolé · Ajustements studio en direct</span>
                    <button
                      type="button"
                      disabled={removingBg}
                      onClick={() => {
                        const nextDecontam = !decontaminateColors;
                        setDecontaminateColors(nextDecontam);
                        void runServerCutout({
                          useCurrentCutoutAsBase: true,
                          overrideDecontaminate: nextDecontam,
                        });
                      }}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold whitespace-nowrap ${
                        decontaminateColors
                          ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Anti-halo : {decontaminateColors ? 'Activé' : 'Désactivé'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      <div className="flex justify-between mb-1">
                        <span>Serrage contour (-3 à +3 px)</span>
                        <span className="font-mono tabular-nums">
                          {edgeTightness > 0 ? `+${edgeTightness}` : edgeTightness}px
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={-3}
                          max={3}
                          step={1}
                          value={edgeTightness}
                          onChange={(e) => setEdgeTightness(Number(e.target.value))}
                          className="w-full accent-emerald-600 h-2"
                        />
                        <button
                          type="button"
                          disabled={removingBg}
                          onClick={() =>
                            void runServerCutout({
                              useCurrentCutoutAsBase: true,
                              overrideTightness: edgeTightness,
                            })
                          }
                          className="px-2.5 min-h-[34px] rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold whitespace-nowrap shrink-0"
                        >
                          Appliquer
                        </button>
                      </div>
                    </label>

                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      <div className="flex justify-between mb-1">
                        <span>Ombre de contact studio</span>
                        <span className="font-mono tabular-nums">{contactShadow}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={contactShadow}
                        onChange={(e) => setContactShadow(Number(e.target.value))}
                        className="w-full accent-emerald-600 h-2"
                      />
                    </label>
                  </div>

                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    <div className="flex justify-between mb-1">
                      <span>Ou flouter l’arrière-plan réel (Effet Bokeh Portrait)</span>
                      <span className="font-mono tabular-nums">
                        {bgBokehBlur === 0 ? 'Transparent' : `${bgBokehBlur}px`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={18}
                      step={1}
                      value={bgBokehBlur}
                      onChange={(e) => setBgBokehBlur(Number(e.target.value))}
                      className="w-full accent-emerald-600 h-2"
                    />
                  </label>
                </div>
              ) : (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Supprime automatiquement les décors complexes sans toucher au sujet. Sur une scène chargée, utilisez « Cible Sujet » pour encadrer votre produit avant de lancer le détourage, puis affinez au besoin avec les pinceaux Protéger (vert) et Effacer (rouge).
                </p>
              )}
            </div>
          )}

          {activeTab === 'adjust' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {[
                { label: 'Netteté (Améliorer le flou)', value: sharpness, setter: setSharpness, min: 0, max: 100, unit: '%' },
                { label: 'Flou doux artistique', value: softBlur, setter: setSoftBlur, min: 0, max: 10, unit: 'px' },
                { label: 'Luminosité', value: brightness, setter: setBrightness, min: -35, max: 35, unit: '' },
                { label: 'Contraste', value: contrast, setter: setContrast, min: -35, max: 45, unit: '' },
                { label: 'Couleur / Saturation', value: saturation, setter: setSaturation, min: -50, max: 75, unit: '' },
                { label: 'Chaleur / Teinte', value: warmth, setter: setWarmth, min: -35, max: 35, unit: '' },
              ].map((ctrl) => (
                <label key={ctrl.label} className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  <div className="flex justify-between mb-1">
                    <span>{ctrl.label}</span>
                    <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {ctrl.value > 0 && ctrl.min < 0 ? `+${ctrl.value}` : ctrl.value}
                      {ctrl.unit}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={ctrl.min}
                    max={ctrl.max}
                    step={1}
                    value={ctrl.value}
                    onChange={(e) => ctrl.setter(Number(e.target.value))}
                    className="w-full accent-emerald-600 h-2"
                  />
                </label>
              ))}
            </div>
          )}

          {activeTab === 'style' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {PHOTO_STYLES.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => handleApplyStyle(st.id)}
                  className={`min-h-[48px] px-3 py-2 rounded-xl border text-left transition-all ${
                    photoStyle === st.id
                      ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-950 dark:text-emerald-200'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="text-xs font-bold truncate">{st.label}</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono truncate tabular-nums">
                    {st.sharpness > 0 ? `Netteté +${st.sharpness}%` : 'Rendu neutre'}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Sticky Bottom Confirm Bar */}
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[46px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={handleExportFinal}
            className="flex-1 min-h-[46px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Check className="w-4 h-4" />
            Appliquer cette photo
          </button>
        </div>
      </div>
    </div>
  );
}
