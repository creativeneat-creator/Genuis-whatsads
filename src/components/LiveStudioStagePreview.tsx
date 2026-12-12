import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  ArrowDownToLine,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  Move,
  Palette,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { StudioColorPalette } from './StudioColorCustomizer.tsx';
import { useAuthorizedMediaSrc } from './ai-studio/StudioProtectedMedia.tsx';
import {
  buildTextContourShadow,
  clampStudioLayerPositions,
  DEFAULT_STUDIO_LAYER_POSITIONS,
  DEFAULT_STUDIO_TEXT_STYLE,
  getTextFontCss,
  type MotionTextEffectId,
  type StudioLayerPositions,
  type StudioTextStyleConfig,
} from '../lib/studioMotionCatalog.ts';
import {
  extractDominantBrandColor,
  removeWhiteBackgroundFromLogo,
} from '../lib/logoProcessor.ts';
import {
  STUDIO_LAYER_ROLE_META,
  type StudioEditableLayer,
} from '../types/studioLayers.ts';

export type CatalogLayoutStyle =
  | 'grid_glass'
  | 'editorial_magazine'
  | 'luxe_showcase'
  | 'bento_modern'
  | 'service_menu'
  | 'promo_mosaic';

export interface StudioProductTransform {
  offsetX: number; // -45 .. +45 (% of stage width)
  offsetY: number; // -45 .. +45 (% of stage height)
  scale: number; // 0.4 .. 2.0 (1 = 100%)
  fitMode: 'contain' | 'cover';
}

export const DEFAULT_STUDIO_PRODUCT_TRANSFORM: StudioProductTransform = {
  offsetX: 0,
  offsetY: 0,
  scale: 1,
  fitMode: 'contain',
};

export interface LiveCatalogPreviewItem {
  id: string;
  title: string;
  priceLabel: string;
  tagLabel?: string;
  imageBase64?: string;
}

interface LiveStudioStagePreviewProps {
  mode: 'single' | 'catalog';
  aspectRatio: '9:16' | '1:1' | '16:9';
  backdropImage?: string;
  backdropLabel?: string;
  colors: StudioColorPalette;
  brandName?: string;
  headline?: string;
  subtitle?: string;
  priceTag?: string;
  badgeText?: string;
  ctaLabel?: string;
  hideTextOverlay?: boolean;
  productImageBase64?: string;
  productTransform?: StudioProductTransform;
  onProductTransformChange?: (next: StudioProductTransform) => void;
  onResetProductTransform?: () => void;
  catalogLayout?: CatalogLayoutStyle;
  catalogItems?: LiveCatalogPreviewItem[];
  destinationUrl?: string;
  isVideoTab?: boolean;
  videoMode?: '25d' | 'storyboard' | 'pure_ai';
  videoMotionPreset?: string;
  videoDurationSec?: number;
  hasActiveAsset?: boolean;
  generateHdLabel?: string;
  onGenerateHd?: () => void;
  generating?: boolean;
  generatingLabel?: string | null;
  textStyle?: StudioTextStyleConfig;
  layerPositions?: StudioLayerPositions;
  onLayerPositionsChange?: (next: StudioLayerPositions) => void;
  motionText?: MotionTextEffectId;
  decomposedLayers?: StudioEditableLayer[];
  onChangeDecomposedLayers?: (next: StudioEditableLayer[]) => void;
  advertiserLogoBase64?: string;
  onUploadAdvertiserLogo?: (dataUrl: string) => void;
  onExtractLogoDominantColor?: (hex: string) => void;
  onTriggerProductUpload?: () => void;
  onSyncCampaignFieldsToLayers?: () => void;
}

function hexWithOpacity(hex: string, opacityPct: number): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#020617';
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, opacityPct / 100)).toFixed(2)})`;
}

function getMotionTextPreviewClass(effect?: MotionTextEffectId): string {
  switch (effect) {
    case 'pop_elastic':
    case 'price_punch':
    case 'flash_promo':
      return 'wa-txt-punch';
    case 'cta_beacon':
      return 'wa-txt-beacon';
    case 'slide_mask':
    case 'bottom_rise':
      return 'wa-txt-slide';
    case 'synchronized_fade':
    case 'luxury_fade':
    case 'stagger_pro':
    default:
      return effect ? 'wa-txt-stagger' : '';
  }
}

type DraggableTextRole = 'header' | 'title' | 'price' | 'cta';

export function LiveStudioStagePreview({
  mode,
  aspectRatio,
  backdropImage,
  colors,
  brandName,
  headline,
  subtitle,
  priceTag,
  badgeText,
  ctaLabel,
  hideTextOverlay,
  productImageBase64,
  productTransform = DEFAULT_STUDIO_PRODUCT_TRANSFORM,
  onProductTransformChange,
  onResetProductTransform,
  catalogLayout = 'grid_glass',
  catalogItems = [],
  destinationUrl,
  isVideoTab,
  videoMode,
  videoMotionPreset,
  videoDurationSec,
  hasActiveAsset = false,
  generateHdLabel,
  onGenerateHd,
  generating,
  generatingLabel,
  textStyle = DEFAULT_STUDIO_TEXT_STYLE,
  layerPositions = DEFAULT_STUDIO_LAYER_POSITIONS,
  onLayerPositionsChange,
  motionText,
  decomposedLayers,
  onChangeDecomposedLayers,
  advertiserLogoBase64,
  onUploadAdvertiserLogo,
  onExtractLogoDominantColor,
  onTriggerProductUpload,
  onSyncCampaignFieldsToLayers,
}: LiveStudioStagePreviewProps) {
  const authorizedProductSrc = useAuthorizedMediaSrc(productImageBase64);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const productBoxRef = useRef<HTMLDivElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const [isDraggingProduct, setIsDraggingProduct] = useState(false);
  const [draggingLayer, setDraggingLayer] = useState<DraggableTextRole | null>(null);
  const [spotlightActive, setSpotlightActive] = useState(true);
  const [selectedCustomLayerId, setSelectedCustomLayerId] = useState<string | null>(null);
  const [stageDims, setStageDims] = useState<{ width: number; height: number }>({ width: 340, height: 340 });

  const hasDecomposedScene = Boolean(
    mode === 'single' && decomposedLayers && decomposedLayers.length > 0
  );
  const editableCustomCount = decomposedLayers ? decomposedLayers.filter((l) => !l.locked).length : 0;
  const selectedCustomLayer =
    hasDecomposedScene && selectedCustomLayerId
      ? decomposedLayers?.find((l) => l.id === selectedCustomLayerId) || null
      : null;

  const customDragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  const transformRef = useRef<StudioProductTransform>(productTransform);
  transformRef.current = productTransform;
  const onTransformChangeRef = useRef(onProductTransformChange);
  onTransformChangeRef.current = onProductTransformChange;
  const layerPosRef = useRef<StudioLayerPositions>(layerPositions);
  layerPosRef.current = layerPositions;

  const updateCustomLayer = (id: string, patch: Partial<StudioEditableLayer>) => {
    if (!decomposedLayers || !onChangeDecomposedLayers) return;
    onChangeDecomposedLayers(
      decomposedLayers.map((l) => (l.id === id ? { ...l, ...patch } : l))
    );
  };

  const handleCustomLayerPointerDown =
    (layer: StudioEditableLayer) => (e: React.PointerEvent<HTMLDivElement>) => {
      if (layer.locked) return;
      e.preventDefault();
      e.stopPropagation();
      setSelectedCustomLayerId(layer.id);
      if (!onChangeDecomposedLayers) return;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      customDragRef.current = {
        id: layer.id,
        startX: e.clientX,
        startY: e.clientY,
        origX: layer.xPct,
        origY: layer.yPct,
        moved: false,
      };
    };

  const handleCustomLayerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = customDragRef.current;
    const stage = stageBoxRef.current;
    if (!st || !stage || !decomposedLayers || !onChangeDecomposedLayers) return;
    const dxPx = e.clientX - st.startX;
    const dyPx = e.clientY - st.startY;
    if (Math.abs(dxPx) > 3 || Math.abs(dyPx) > 3) {
      st.moved = true;
    }
    if (!st.moved) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;
    const dxPct = (dxPx / rect.width) * 100;
    const dyPct = (dyPx / rect.height) * 100;
    const target = decomposedLayers.find((l) => l.id === st.id);
    if (!target) return;
    const nextX = Math.max(0, Math.min(100 - target.wPct, Math.round((st.origX + dxPct) * 10) / 10));
    const nextY = Math.max(0, Math.min(100 - target.hPct, Math.round((st.origY + dyPct) * 10) / 10));
    updateCustomLayer(st.id, { xPct: nextX, yPct: nextY });
  };

  const handleCustomLayerPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = customDragRef.current;
    if (!st) return;
    customDragRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

  const handleLogoFileInput = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onUploadAdvertiserLogo) return;
    if (file.size > 5 * 1024 * 1024) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      onUploadAdvertiserLogo(dataUrl);
      if (onExtractLogoDominantColor) {
        const dominant = await extractDominantBrandColor(dataUrl);
        if (dominant) {
          onExtractLogoDominantColor(dominant);
        }
      }
    };
    reader.readAsDataURL(file);
  };

  useEffect(() => {
    const el = stageBoxRef.current;
    if (!el) return;
    const syncSize = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 40 && r.height > 40) {
        setStageDims({ width: r.width, height: r.height });
      }
    };
    syncSize();
    if (typeof ResizeObserver !== 'undefined') {
      const obs = new ResizeObserver(syncSize);
      obs.observe(el);
      return () => obs.disconnect();
    }
    return undefined;
  }, [aspectRatio, mode]);

  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origOffsetX: number;
    origOffsetY: number;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    origOffsetX: 0,
    origOffsetY: 0,
  });

  const layerDragRef = useRef<{
    role: DraggableTextRole | null;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({
    role: null,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  const handleLayerPointerDown = (role: DraggableTextRole) => (e: React.PointerEvent<HTMLElement>) => {
    if (!onLayerPositionsChange) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const cur = layerPosRef.current;
    const origX =
      role === 'header'
        ? cur.headerOffsetX
        : role === 'title'
        ? cur.titleOffsetX
        : role === 'price'
        ? cur.priceOffsetX
        : cur.ctaOffsetX;
    const origY =
      role === 'header'
        ? cur.headerOffsetY
        : role === 'title'
        ? cur.titleOffsetY
        : role === 'price'
        ? cur.priceOffsetY
        : cur.ctaOffsetY;
    layerDragRef.current = {
      role,
      startX: e.clientX,
      startY: e.clientY,
      origX,
      origY,
    };
    setDraggingLayer(role);
  };

  const handleLayerPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const st = layerDragRef.current;
    if (!st.role || !onLayerPositionsChange) return;
    const rect = stageBoxRef.current?.getBoundingClientRect();
    const stageW = Math.max(120, rect?.width || 340);
    const stageH = Math.max(120, rect?.height || 340);
    const dxPct = ((e.clientX - st.startX) / stageW) * 100;
    const dyPct = ((e.clientY - st.startY) / stageH) * 100;
    const nextX = st.origX + dxPct;
    const nextY = st.origY + dyPct;
    const cur = layerPosRef.current;
    const patched: StudioLayerPositions =
      st.role === 'header'
        ? { ...cur, headerOffsetX: nextX, headerOffsetY: nextY }
        : st.role === 'title'
        ? { ...cur, titleOffsetX: nextX, titleOffsetY: nextY }
        : st.role === 'price'
        ? { ...cur, priceOffsetX: nextX, priceOffsetY: nextY }
        : { ...cur, ctaOffsetX: nextX, ctaOffsetY: nextY };
    onLayerPositionsChange(clampStudioLayerPositions(patched));
  };

  const handleLayerPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    if (!layerDragRef.current.role) return;
    layerDragRef.current.role = null;
    setDraggingLayer(null);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

  const getLayerTransformStyle = (role: DraggableTextRole): React.CSSProperties => {
    const xPct =
      role === 'header'
        ? layerPositions.headerOffsetX
        : role === 'title'
        ? layerPositions.titleOffsetX
        : role === 'price'
        ? layerPositions.priceOffsetX
        : layerPositions.ctaOffsetX;
    const yPct =
      role === 'header'
        ? layerPositions.headerOffsetY
        : role === 'title'
        ? layerPositions.titleOffsetY
        : role === 'price'
        ? layerPositions.priceOffsetY
        : layerPositions.ctaOffsetY;
    const scl =
      role === 'header'
        ? layerPositions.headerScale
        : role === 'title'
        ? layerPositions.titleScale
        : role === 'price'
        ? layerPositions.priceScale
        : layerPositions.ctaScale;
    const dxPx = (xPct / 100) * stageDims.width;
    const dyPx = (yPct / 100) * stageDims.height;
    return {
      transform: `translate3d(${dxPx.toFixed(1)}px, ${dyPx.toFixed(1)}px, 0) scale(${scl})`,
      transformOrigin: 'center center',
    };
  };

  const layerInteractiveClass = (role: DraggableTextRole) =>
    onLayerPositionsChange
      ? `pointer-events-auto touch-none select-none transition-shadow ${
          draggingLayer === role
            ? 'cursor-grabbing ring-1 ring-emerald-400/80 rounded-lg'
            : 'cursor-grab hover:ring-1 hover:ring-dashed hover:ring-emerald-400/60 rounded-lg'
        }`
      : '';

  const textFontCss = getTextFontCss(textStyle.fontFamily);
  const textShadowCss = buildTextContourShadow(
    textStyle.strokeColor,
    textStyle.strokeWidth,
    textStyle.shadowEnabled,
    textStyle.shadowColor
  );
  const textAnimClass = getMotionTextPreviewClass(motionText);
  const titleBackdropStyle: React.CSSProperties =
    textStyle.titleBgOpacity > 0
      ? {
          backgroundColor: hexWithOpacity(textStyle.titleBgColor, textStyle.titleBgOpacity),
          padding: '5px 8px',
          borderRadius: '10px',
          border: '1px solid rgba(255,255,255,0.14)',
        }
      : {};
  const resolvedBadgeBg = textStyle.badgeBgColor || colors.cardColor;
  const resolvedBadgeText = textStyle.badgeTextColor || colors.accentColor;
  const resolvedBrandText = textStyle.brandColor || colors.textColor;
  const resolvedHeadColor = textStyle.headlineColor || colors.textColor;
  const resolvedSubColor = textStyle.subtitleColor || colors.textColor;
  const resolvedPriceBg = textStyle.priceBgColor || colors.cardColor;
  const resolvedPriceText = textStyle.priceTextColor || colors.accentColor;
  const resolvedCtaBg = textStyle.ctaBgColor || colors.ctaBgColor;
  const resolvedCtaText = textStyle.ctaTextColor || colors.ctaTextColor;

  const clampTransform = (t: StudioProductTransform): StudioProductTransform => ({
    offsetX: Math.max(-45, Math.min(45, Math.round(t.offsetX))),
    offsetY: Math.max(-45, Math.min(45, Math.round(t.offsetY))),
    scale: Math.max(0.4, Math.min(2.0, Math.round(t.scale * 100) / 100)),
    fitMode: t.fitMode === 'cover' ? 'cover' : 'contain',
  });

  useEffect(() => {
    const el = productBoxRef.current;
    if (!el || !onTransformChangeRef.current) return;
    const handleWheel = (e: WheelEvent) => {
      if (!onTransformChangeRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      const rawDelta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (!rawDelta) return;
      const step = -Math.sign(rawDelta) * Math.min(0.12, Math.max(0.03, Math.abs(rawDelta) * 0.0008));
      const cur = transformRef.current;
      onTransformChangeRef.current(
        clampTransform({
          ...cur,
          scale: cur.scale + step,
        })
      );
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
    };
  }, [authorizedProductSrc, mode]);

  const handleProductPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!onProductTransformChange) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origOffsetX: productTransform.offsetX,
      origOffsetY: productTransform.offsetY,
    };
    setIsDraggingProduct(true);
  };

  const handleProductPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st.active || !onProductTransformChange) return;
    const rect = stageBoxRef.current?.getBoundingClientRect();
    const stageW = Math.max(120, rect?.width || 340);
    const stageH = Math.max(120, rect?.height || 340);
    const dxPct = ((e.clientX - st.startX) / stageW) * 100;
    const dyPct = ((e.clientY - st.startY) / stageH) * 100;
    onProductTransformChange(
      clampTransform({
        ...productTransform,
        offsetX: st.origOffsetX + dxPct,
        offsetY: st.origOffsetY + dyPct,
      })
    );
  };

  const handleProductPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return;
    dragStateRef.current.active = false;
    setIsDraggingProduct(false);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

  const motionHintLabel =
    videoMotionPreset === 'zoom_in'
      ? 'Zoom avant'
      : videoMotionPreset === 'zoom_out'
      ? 'Zoom arrière'
      : videoMotionPreset === 'pan_left'
      ? 'Travelling G.'
      : videoMotionPreset === 'pan_right'
      ? 'Travelling D.'
      : videoMotionPreset === 'pulse_beat'
      ? 'Pulse Beat'
      : 'Parallaxe';
  const motionStageClass = !isVideoTab
    ? ''
    : videoMotionPreset === 'zoom_in'
    ? 'scale-[1.04] transition-transform duration-700'
    : videoMotionPreset === 'zoom_out'
    ? 'scale-95 transition-transform duration-700'
    : videoMotionPreset === 'pan_left'
    ? '-translate-x-1 transition-transform duration-700'
    : videoMotionPreset === 'pan_right'
    ? 'translate-x-1 transition-transform duration-700'
    : videoMotionPreset === 'pulse_beat'
    ? 'animate-pulse'
    : 'transition-transform duration-700';

  const aspectFrameClass =
    aspectRatio === '1:1'
      ? 'aspect-square max-w-[380px] w-full'
      : aspectRatio === '16:9'
      ? 'aspect-video max-w-[520px] w-full'
      : 'aspect-[9/16] max-h-[460px] w-auto max-w-[270px]';

  const isLandscape = aspectRatio === '16:9';

  // Exact geometry parity with server composition in studioMediaEngine.service.ts
  const defaultAnchorX = isLandscape ? (hideTextOverlay ? 50 : 72) : 50;
  const defaultAnchorY = isLandscape
    ? hideTextOverlay
      ? 52
      : 54
    : hideTextOverlay
    ? 52
    : aspectRatio === '9:16'
    ? 46
    : 50;
  const baseBoxW = isLandscape ? (hideTextOverlay ? 78 : 46) : hideTextOverlay ? 82 : 74;
  const baseBoxH = isLandscape
    ? hideTextOverlay
      ? 80
      : 76
    : hideTextOverlay
    ? 78
    : aspectRatio === '9:16'
    ? 44
    : 56;

  const productLeftPct = defaultAnchorX + productTransform.offsetX;
  const productTopPct = defaultAnchorY + productTransform.offsetY;
  const productWidthPct = baseBoxW * productTransform.scale;
  const productHeightPct = baseBoxH * productTransform.scale;

  const itemsToShow = catalogItems.slice(0, 6);

  return (
    <div
      className="w-full flex flex-col items-center justify-center gap-3 p-1 select-none"
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      {/* Click-to-Edit Spotlight Toolbar for Decomposed Custom Templates */}
      {hasDecomposedScene && (
        <div className="w-full max-w-[520px] flex flex-wrap items-center justify-between gap-2 px-1">
          <button
            type="button"
            onClick={() => setSpotlightActive((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              spotlightActive
                ? 'bg-emerald-600/20 border-emerald-400/60 text-emerald-200'
                : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800'
            }`}
          >
            {spotlightActive ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            Surbrillance zones ({editableCustomCount})
          </button>
          {onSyncCampaignFieldsToLayers && (
            <button
              type="button"
              onClick={onSyncCampaignFieldsToLayers}
              className="px-2.5 py-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 text-[11px] font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0"
              title="Injecter votre Titre, Prix, Sous-titre et Bouton dans les zones cliquables"
            >
              <Wand2 className="w-3.5 h-3.5" />
              Remplir avec mon annonce
            </button>
          )}
        </div>
      )}

      <input
        ref={logoInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        onChange={handleLogoFileInput}
        className="hidden"
      />

      <div
        ref={stageBoxRef}
        onClick={() => {
          if (hasDecomposedScene) setSelectedCustomLayerId(null);
        }}
        className={`relative mx-auto rounded-2xl overflow-hidden shadow-2xl border flex flex-col justify-between transition-all select-none ${aspectFrameClass}`}
        style={{
          background: `linear-gradient(155deg, ${colors.primaryColor} 0%, ${colors.secondaryColor} 100%)`,
          borderColor: `${colors.accentColor}55`,
          color: colors.textColor,
          WebkitTouchCallout: 'none',
        }}
      >
        {/* Photorealistic Backdrop Plate + Color Tinting Overlay */}
        {backdropImage && (
          <>
            <img
              src={backdropImage}
              alt=""
              draggable={false}
              className={`absolute inset-0 w-full h-full object-cover pointer-events-none select-none ${
                hasDecomposedScene ? 'opacity-100' : 'opacity-55'
              }`}
            />
            {!hasDecomposedScene && (
              <div
                className="absolute inset-0 pointer-events-none"
                style={{
                  background: `linear-gradient(180deg, ${colors.primaryColor}b8 0%, ${colors.primaryColor}55 48%, ${colors.secondaryColor}e0 100%)`,
                }}
              />
            )}
          </>
        )}

        {/* Ambient Studio Glow */}
        {!hasDecomposedScene && (
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background: `radial-gradient(circle at ${defaultAnchorX}% 36%, ${colors.accentColor}2e 0%, transparent 60%)`,
            }}
          />
        )}

        {/* Universal Diagonal Watermark Protection Layer */}
        <div className="pointer-events-none select-none absolute inset-0 z-30 overflow-hidden flex flex-col justify-around items-center opacity-35">
          {[-28, -28, -28].map((deg, idx) => (
            <div
              key={idx}
              className="whitespace-nowrap font-mono font-black text-[10px] tracking-[0.22em] text-white/85 drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]"
              style={{ transform: `rotate(${deg}deg)` }}
            >
              WHATSADS STUDIO · BROUILLON PROTÉGÉ
            </div>
          ))}
        </div>
        <div className="pointer-events-none select-none absolute bottom-1.5 inset-x-2 z-30 flex justify-center">
          <span className="px-2 py-0.5 rounded bg-slate-950/80 border border-white/15 text-[8px] font-bold text-white/95 tracking-wide">
            {hasDecomposedScene
              ? 'Cliquez sur une zone en surbrillance pour modifier texte, couleur ou logo'
              : hasActiveAsset
              ? 'Filigrane actif · Téléchargement 1x après publication'
              : 'Maquette Live (non générée) · Ajustez le sujet ou cliquez sur « Générer HD »'}
          </span>
        </div>

        {/* Architectural Editorial Inset Hairline & Corner L-Brackets */}
        {!hideTextOverlay && !hasDecomposedScene && (
          <div className="pointer-events-none absolute inset-2.5 sm:inset-3 rounded-xl border border-white/10 z-15">
            <span className="absolute top-0 left-0 w-3 h-3 border-t-2 border-l-2" style={{ borderColor: `${colors.accentColor}b3` }} />
            <span className="absolute top-0 right-0 w-3 h-3 border-t-2 border-r-2" style={{ borderColor: `${colors.accentColor}b3` }} />
            <span className="absolute bottom-0 left-0 w-3 h-3 border-b-2 border-l-2" style={{ borderColor: `${colors.accentColor}b3` }} />
            <span className="absolute bottom-0 right-0 w-3 h-3 border-b-2 border-r-2" style={{ borderColor: `${colors.accentColor}b3` }} />
          </div>
        )}

        {mode === 'catalog' ? (
          <div className="relative z-10 flex-1 min-h-0 flex flex-col justify-between p-3 sm:p-3.5 gap-2 overflow-hidden">
            {/* Catalog Top Header */}
            {!hideTextOverlay && (
              <div
                onPointerDown={handleLayerPointerDown('header')}
                onPointerMove={handleLayerPointerMove}
                onPointerUp={handleLayerPointerUp}
                onPointerCancel={handleLayerPointerUp}
                style={{
                  ...getLayerTransformStyle('header'),
                  textAlign: textStyle.textAlign,
                }}
                className={`space-y-1 shrink-0 ${layerInteractiveClass('header')}`}
              >
                <div className="flex items-center justify-between gap-2">
                  {brandName ? (
                    <span
                      className="text-[9px] font-black uppercase tracking-widest truncate"
                      style={{ color: textStyle.brandColor || colors.accentColor, fontFamily: textFontCss }}
                    >
                      {brandName}
                    </span>
                  ) : (
                    <span
                      className="text-[9px] font-black uppercase tracking-widest"
                      style={{ color: textStyle.brandColor || colors.accentColor, fontFamily: textFontCss }}
                    >
                      SÉLECTION CATALOGUE
                    </span>
                  )}
                  <span
                    className="px-1.5 py-0.5 rounded text-[8px] font-extrabold uppercase shrink-0"
                    style={{
                      backgroundColor: resolvedBadgeBg,
                      color: resolvedBadgeText,
                      border: `1px solid ${colors.accentColor}66`,
                    }}
                  >
                    {badgeText?.trim()
                      ? badgeText.trim()
                      : catalogLayout === 'service_menu'
                      ? 'MENU SERVICES'
                      : catalogLayout === 'editorial_magazine'
                      ? 'ÉDITORIAL'
                      : catalogLayout === 'luxe_showcase'
                      ? 'GALERIE LUXE'
                      : catalogLayout === 'bento_modern'
                      ? 'BENTO'
                      : catalogLayout === 'promo_mosaic'
                      ? 'PROMO'
                      : 'VITRINE'}
                  </span>
                </div>
                <div
                  className={`font-extrabold leading-tight line-clamp-1 ${textAnimClass}`}
                  style={{
                    color: resolvedHeadColor,
                    fontFamily: textFontCss,
                    fontSize: `${Math.round(13 * textStyle.titleSizeScale)}px`,
                    textTransform: textStyle.uppercaseHeadline ? 'uppercase' : 'none',
                    textShadow: textShadowCss,
                  }}
                >
                  {headline || 'Collection Produits & Services'}
                </div>
                {subtitle?.trim() && (
                  <div
                    className="text-[10px] font-medium leading-tight line-clamp-1 opacity-90"
                    style={{ color: resolvedSubColor, fontFamily: textFontCss, textShadow: textShadowCss }}
                  >
                    {subtitle.trim()}
                  </div>
                )}
              </div>
            )}

            {/* Catalog Items Grid — Responsive to Selected Layout */}
            <div
              className={`flex-1 min-h-0 gap-1.5 overflow-hidden ${
                catalogLayout === 'service_menu'
                  ? 'flex flex-col justify-center'
                  : catalogLayout === 'bento_modern' && itemsToShow.length >= 4
                  ? 'grid grid-cols-6'
                  : aspectRatio === '16:9' && itemsToShow.length >= 4 && catalogLayout !== 'editorial_magazine'
                  ? 'grid grid-cols-3'
                  : 'grid grid-cols-2'
              }`}
            >
              {itemsToShow.map((item, idx) => {
                const isBentoActive = catalogLayout === 'bento_modern' && itemsToShow.length >= 4;
                const isFirstHero =
                  catalogLayout === 'editorial_magazine' && idx === 0 && itemsToShow.length >= 3;
                const bentoSpanClass = isBentoActive
                  ? idx < 2
                    ? 'col-span-3'
                    : itemsToShow.length - 2 >= 3
                    ? 'col-span-2'
                    : 'col-span-3'
                  : isFirstHero
                  ? 'col-span-2'
                  : '';
                const isServiceRow = catalogLayout === 'service_menu';

                return (
                  <div
                    key={item.id}
                    className={`relative rounded-xl border overflow-hidden flex ${bentoSpanClass} ${
                      isServiceRow
                        ? 'flex-row items-center gap-2 px-2 py-1.5'
                        : isFirstHero
                        ? 'flex-row items-center gap-2 p-2'
                        : 'flex-col justify-between p-1.5'
                    }`}
                    style={{
                      backgroundColor: `${colors.cardColor}e6`,
                      borderColor: `${colors.accentColor}44`,
                    }}
                  >
                    {item.tagLabel && !hideTextOverlay && (
                      <span
                        className="absolute top-1 right-1 px-1.5 py-0.5 rounded text-[7px] font-black uppercase shadow-2xs z-10"
                        style={{
                          backgroundColor: colors.accentColor,
                          color: colors.ctaTextColor,
                        }}
                      >
                        {item.tagLabel}
                      </span>
                    )}

                    {item.imageBase64 ? (
                      <div
                        className={`rounded-lg overflow-hidden bg-white/5 flex items-center justify-center shrink-0 ${
                          isServiceRow
                            ? 'w-9 h-9'
                            : isFirstHero
                            ? 'w-16 h-16'
                            : 'w-full h-14 sm:h-16'
                        }`}
                      >
                        <img
                          src={item.imageBase64}
                          alt={item.title}
                          className="w-full h-full object-contain"
                        />
                      </div>
                    ) : (
                      <div
                        className={`rounded-lg flex items-center justify-center font-mono font-black shrink-0 ${
                          isServiceRow
                            ? 'w-8 h-8 text-[10px]'
                            : isFirstHero
                            ? 'w-14 h-14 text-sm'
                            : 'w-full h-12 text-xs'
                        }`}
                        style={{
                          backgroundColor: `${colors.accentColor}22`,
                          color: colors.accentColor,
                        }}
                      >
                        {String(idx + 1).padStart(2, '0')}
                      </div>
                    )}

                    {!hideTextOverlay && (
                      <div className={`min-w-0 ${isServiceRow || isFirstHero ? 'flex-1' : 'pt-1'}`}>
                        <div
                          className="text-[10px] font-bold leading-tight truncate"
                          style={{ color: colors.textColor }}
                        >
                          {item.title || `Offre ${idx + 1}`}
                        </div>
                        {item.priceLabel && (
                          <div
                            className="text-[10px] font-black font-mono tabular-nums truncate mt-0.5"
                            style={{ color: colors.accentColor }}
                          >
                            {item.priceLabel}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Catalog Bottom CTA Bar */}
            {!hideTextOverlay && (
              <div
                onPointerDown={handleLayerPointerDown('cta')}
                onPointerMove={handleLayerPointerMove}
                onPointerUp={handleLayerPointerUp}
                onPointerCancel={handleLayerPointerUp}
                style={getLayerTransformStyle('cta')}
                className={`shrink-0 pt-1 pb-4 flex items-center justify-between gap-2 ${layerInteractiveClass('cta')}`}
              >
                <div
                  className={`flex-1 text-center py-2 px-3 rounded-xl text-[10px] font-extrabold shadow-md truncate ${
                    motionText === 'cta_beacon' ? 'wa-txt-beacon' : ''
                  }`}
                  style={{
                    backgroundColor: resolvedCtaBg,
                    color: resolvedCtaText,
                    fontFamily: textFontCss,
                  }}
                >
                  {ctaLabel || 'Commander sur WhatsApp'}
                </div>
                {Boolean(destinationUrl?.trim()) && (
                  <div
                    className="w-7 h-7 rounded-lg bg-white text-slate-900 flex items-center justify-center text-[7px] font-black shrink-0"
                    title={`QR Code vers ${destinationUrl}`}
                  >
                    QR
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          /* Single Visual / Template / Video / Product Preview */
          <div className="relative z-10 flex-1 min-h-0 h-full overflow-hidden">
            {/* Layer 1: Directly Draggable & Resizable Product / Subject Layer */}
            {authorizedProductSrc ? (
              <div
                ref={productBoxRef}
                onPointerDown={handleProductPointerDown}
                onPointerMove={handleProductPointerMove}
                onPointerUp={handleProductPointerUp}
                onPointerCancel={handleProductPointerUp}
                title="Glissez pour déplacer · Molette pour agrandir/réduire"
                className={`group absolute z-20 flex items-center justify-center touch-none select-none ${
                  onProductTransformChange
                    ? isDraggingProduct
                      ? 'cursor-grabbing'
                      : 'cursor-grab'
                    : 'pointer-events-none'
                }`}
                style={{
                  left: `${productLeftPct}%`,
                  top: `${productTopPct}%`,
                  width: `${productWidthPct}%`,
                  height: `${productHeightPct}%`,
                  transform: 'translate(-50%, -50%)',
                }}
              >
                {/* Grounded studio contact shadow directly under subject */}
                <div
                  className="pointer-events-none absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-[78%] h-4 rounded-full blur-md opacity-60"
                  style={{ background: 'radial-gradient(ellipse at center, rgba(2,6,23,0.75) 0%, transparent 72%)' }}
                />

                <img
                  src={authorizedProductSrc}
                  alt="Aperçu produit"
                  draggable={false}
                  className={`relative z-10 w-full h-full pointer-events-none select-none drop-shadow-xl ${
                    productTransform.fitMode === 'cover' ? 'object-cover rounded-xl' : 'object-contain'
                  } ${motionStageClass}`}
                />

                {onProductTransformChange && (
                  <div
                    className={`pointer-events-none absolute inset-0 rounded-xl border transition-opacity ${
                      isDraggingProduct
                        ? 'border-emerald-400 bg-emerald-500/10 opacity-100'
                        : 'border-dashed border-emerald-400/70 opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-slate-950/90 border border-emerald-400/50 text-[8px] font-bold text-emerald-300 whitespace-nowrap flex items-center gap-1 shadow">
                      <Move className="w-2.5 h-2.5" />
                      {Math.round(productTransform.scale * 100)}%
                    </span>
                  </div>
                )}
              </div>
            ) : !hasDecomposedScene ? (
              <div
                className="pointer-events-none absolute z-10 flex items-center justify-center"
                style={{
                  left: `${defaultAnchorX}%`,
                  top: `${defaultAnchorY}%`,
                  transform: 'translate(-50%, -50%)',
                }}
              >
                <div
                  className={`w-28 h-28 rounded-2xl border flex flex-col items-center justify-center text-center p-3 shadow-lg ${motionStageClass}`}
                  style={{
                    backgroundColor: `${colors.cardColor}cc`,
                    borderColor: `${colors.accentColor}66`,
                  }}
                >
                  <Sparkles className="w-6 h-6 mb-1.5" style={{ color: colors.accentColor }} />
                  <span className="text-[10px] font-bold leading-snug" style={{ color: colors.textColor }}>
                    Aperçu Temps Réel
                  </span>
                </div>
              </div>
            ) : null}

            {/* Layer 2A: Click-to-Edit Spotlight Decomposed Layers (when custom decomposed backdrop is active) */}
            {hasDecomposedScene && !hideTextOverlay && decomposedLayers && (
              <div className="absolute inset-0 z-25 pointer-events-none">
                {[...decomposedLayers]
                  .sort((a, b) => (a.zIndex ?? 10) - (b.zIndex ?? 10))
                  .map((layer) => {
                    const meta = STUDIO_LAYER_ROLE_META[layer.role];
                    const isSelected = selectedCustomLayerId === layer.id;
                    const isLocked = Boolean(layer.locked);
                    const isTextRole =
                      layer.role === 'title' ||
                      layer.role === 'subtitle' ||
                      layer.role === 'price_badge' ||
                      layer.role === 'cta_button';
                    const fontPx = Math.max(
                      9,
                      Math.round(((layer.fontSizePct ?? (layer.role === 'title' ? 4.5 : 2.8)) / 100) * stageDims.height)
                    );
                    const showFrame = !isLocked && (spotlightActive || isSelected);
                    const slotLogoSrc =
                      layer.role === 'logo_slot' ? advertiserLogoBase64 || layer.assetDataUrl : undefined;

                    if (layer.role === 'product_slot' && authorizedProductSrc && !showFrame) {
                      return null;
                    }

                    return (
                      <div
                        key={layer.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!isLocked) {
                            setSelectedCustomLayerId(layer.id);
                          }
                        }}
                        onPointerDown={handleCustomLayerPointerDown(layer)}
                        onPointerMove={handleCustomLayerPointerMove}
                        onPointerUp={handleCustomLayerPointerUp}
                        onPointerCancel={handleCustomLayerPointerUp}
                        title={isLocked ? undefined : `Cliquez ou glissez pour modifier : ${layer.label}`}
                        className={`group absolute flex items-center justify-center transition-shadow ${
                          isLocked ? 'pointer-events-none' : 'pointer-events-auto cursor-pointer touch-none'
                        }`}
                        style={{
                          left: `${layer.xPct}%`,
                          top: `${layer.yPct}%`,
                          width: `${layer.wPct}%`,
                          height: `${layer.hPct}%`,
                          opacity: layer.opacity ?? 1,
                          zIndex: isSelected ? 40 : layer.zIndex ?? 20,
                          backgroundColor:
                            isTextRole || layer.role === 'accent_shape'
                              ? layer.bgColor || 'transparent'
                              : undefined,
                          borderRadius:
                            layer.borderRadiusPct !== undefined
                              ? `${Math.min(20, layer.borderRadiusPct)}%`
                              : layer.role === 'cta_button' || layer.role === 'price_badge'
                              ? '10px'
                              : '6px',
                          outline: showFrame
                            ? isSelected
                              ? `2px solid ${meta.accentHex}`
                              : `1.5px dashed ${meta.accentHex}cc`
                            : 'none',
                          outlineOffset: '1px',
                          backgroundImage:
                            showFrame && !isTextRole && !slotLogoSrc && layer.role !== 'accent_shape'
                              ? `linear-gradient(135deg, ${meta.accentHex}24 0%, ${meta.accentHex}10 100%)`
                              : undefined,
                        }}
                      >
                        {showFrame && (
                          <span
                            className={`pointer-events-none absolute -top-3.5 left-0 px-1.5 py-0.5 rounded text-[8px] font-bold leading-none whitespace-nowrap shadow ${
                              isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                            } transition-opacity`}
                            style={{
                              backgroundColor: meta.accentHex,
                              color: '#ffffff',
                            }}
                          >
                            {meta.shortFr}
                          </span>
                        )}

                        {isTextRole && (
                          <div
                            className="w-full h-full px-1 flex items-center overflow-hidden leading-tight"
                            style={{
                              justifyContent:
                                layer.align === 'left'
                                  ? 'flex-start'
                                  : layer.align === 'right'
                                  ? 'flex-end'
                                  : 'center',
                              textAlign: layer.align || 'center',
                              color: layer.color || '#ffffff',
                              fontSize: `${fontPx}px`,
                              fontWeight: layer.fontWeight === 'normal' ? 500 : 800,
                              fontFamily: textFontCss,
                              textShadow: !layer.bgColor ? '0 1px 4px rgba(0,0,0,0.65)' : undefined,
                            }}
                          >
                            <span className="line-clamp-3 break-words w-full">{layer.text || layer.label}</span>
                          </div>
                        )}

                        {layer.role === 'logo_slot' &&
                          (slotLogoSrc ? (
                            <img
                              src={slotLogoSrc}
                              alt="Logo"
                              draggable={false}
                              className="w-full h-full object-contain pointer-events-none"
                            />
                          ) : (
                            <span className="text-[9px] font-bold text-white px-1.5 py-0.5 rounded bg-slate-950/70 whitespace-nowrap">
                              + Logo
                            </span>
                          ))}

                        {layer.role === 'product_slot' && !authorizedProductSrc && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedCustomLayerId(layer.id);
                              onTriggerProductUpload?.();
                            }}
                            className="px-2 py-1 rounded-lg bg-slate-950/75 border border-emerald-400/70 text-[9px] font-bold text-emerald-200 hover:bg-slate-900 whitespace-nowrap"
                          >
                            + Importer Produit
                          </button>
                        )}

                        {layer.role === 'decor_image' && layer.assetDataUrl && (
                          <img
                            src={layer.assetDataUrl}
                            alt={layer.label}
                            draggable={false}
                            className="w-full h-full object-contain pointer-events-none"
                          />
                        )}
                      </div>
                    );
                  })}
              </div>
            )}

            {/* Layer 2B: Format-Aware Typography & CTA Overlay (Standard Backdrops) */}
            {!hasDecomposedScene && (isLandscape ? (
              <div className="pointer-events-none relative z-20 h-full w-full flex flex-col justify-between p-4 pb-6">
                {isVideoTab && (
                  <div className="flex justify-end">
                    <div
                      className="px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-wide border shadow-xs"
                      style={{
                        backgroundColor: `${colors.cardColor}e6`,
                        color: colors.accentColor,
                        borderColor: `${colors.accentColor}66`,
                      }}
                    >
                      {videoMode === 'pure_ai'
                        ? `Wan 2.1 IA · ${videoDurationSec || 5}s`
                        : videoMode === 'storyboard'
                        ? `Storyboard 3× · ${motionHintLabel} · ${videoDurationSec || 12}s`
                        : `Vidéo 2.5D · ${motionHintLabel} · ${videoDurationSec || 12}s`}
                    </div>
                  </div>
                )}

                {!hideTextOverlay && (
                  <div className="w-[48%] h-full flex flex-col justify-between py-1">
                    <div className="space-y-1.5">
                      <div
                        onPointerDown={handleLayerPointerDown('header')}
                        onPointerMove={handleLayerPointerMove}
                        onPointerUp={handleLayerPointerUp}
                        onPointerCancel={handleLayerPointerUp}
                        style={getLayerTransformStyle('header')}
                        className={`flex flex-wrap items-center gap-1.5 ${layerInteractiveClass('header')}`}
                      >
                        {badgeText && (
                          <span
                            className="px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-wider shadow-sm truncate max-w-full"
                            style={{
                              backgroundColor: resolvedBadgeBg,
                              color: resolvedBadgeText,
                              border: `1.5px solid ${colors.accentColor}`,
                              fontFamily: textFontCss,
                            }}
                          >
                            {badgeText}
                          </span>
                        )}
                        {brandName && (
                          <span
                            className="px-2 py-0.5 rounded-full text-[8px] font-extrabold uppercase tracking-wider truncate max-w-full"
                            style={{
                              backgroundColor: `${colors.cardColor}d9`,
                              color: resolvedBrandText,
                              border: `1px solid ${colors.accentColor}66`,
                              fontFamily: textFontCss,
                            }}
                          >
                            {brandName}
                          </span>
                        )}
                      </div>
                      <div
                        onPointerDown={handleLayerPointerDown('title')}
                        onPointerMove={handleLayerPointerMove}
                        onPointerUp={handleLayerPointerUp}
                        onPointerCancel={handleLayerPointerUp}
                        style={{
                          ...getLayerTransformStyle('title'),
                          ...titleBackdropStyle,
                          textAlign: textStyle.textAlign,
                        }}
                        className={`space-y-1 ${layerInteractiveClass('title')}`}
                      >
                        <div
                          className={`font-extrabold leading-tight line-clamp-2 ${textAnimClass}`}
                          style={{
                            color: resolvedHeadColor,
                            fontFamily: textFontCss,
                            fontSize: `${Math.round(14 * textStyle.titleSizeScale)}px`,
                            textTransform: textStyle.uppercaseHeadline ? 'uppercase' : 'none',
                            textShadow: textShadowCss,
                          }}
                        >
                          {headline || 'Votre titre publicitaire ici'}
                        </div>
                        {subtitle?.trim() && (
                          <div
                            className="text-[10px] font-medium leading-tight line-clamp-2 opacity-90"
                            style={{
                              color: resolvedSubColor,
                              fontFamily: textFontCss,
                              textShadow: textShadowCss,
                            }}
                          >
                            {subtitle.trim()}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      {priceTag && (
                        <div
                          onPointerDown={handleLayerPointerDown('price')}
                          onPointerMove={handleLayerPointerMove}
                          onPointerUp={handleLayerPointerUp}
                          onPointerCancel={handleLayerPointerUp}
                          className={`inline-block px-2.5 py-0.5 rounded-xl font-mono font-black text-[11px] shadow-sm ${
                            motionText === 'price_punch' ? 'wa-txt-punch' : ''
                          } ${layerInteractiveClass('price')}`}
                          style={{
                            ...getLayerTransformStyle('price'),
                            backgroundColor: resolvedPriceBg,
                            color: resolvedPriceText,
                            border: `1.5px solid ${colors.accentColor}`,
                          }}
                        >
                          {priceTag}
                        </div>
                      )}
                      <div
                        onPointerDown={handleLayerPointerDown('cta')}
                        onPointerMove={handleLayerPointerMove}
                        onPointerUp={handleLayerPointerUp}
                        onPointerCancel={handleLayerPointerUp}
                        style={getLayerTransformStyle('cta')}
                        className={`flex items-center gap-1.5 ${layerInteractiveClass('cta')}`}
                      >
                        <div
                          className={`flex-1 py-1.5 px-2.5 rounded-xl text-[10px] font-extrabold shadow-md truncate text-center ${
                            motionText === 'cta_beacon' ? 'wa-txt-beacon' : ''
                          }`}
                          style={{
                            backgroundColor: resolvedCtaBg,
                            color: resolvedCtaText,
                            fontFamily: textFontCss,
                          }}
                        >
                          {ctaLabel || 'Commander sur WhatsApp'}
                        </div>
                        {Boolean(destinationUrl?.trim()) && (
                          <div
                            className="w-7 h-7 rounded-lg bg-white text-slate-900 border border-white/60 flex items-center justify-center text-[7px] font-black shrink-0 shadow-md"
                            title={`QR Code vers ${destinationUrl}`}
                          >
                            QR
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="pointer-events-none relative z-20 h-full w-full flex flex-col justify-between px-4 pt-3.5 pb-6 gap-2">
                <div>
                  {!hideTextOverlay && (
                    <div
                      onPointerDown={handleLayerPointerDown('header')}
                      onPointerMove={handleLayerPointerMove}
                      onPointerUp={handleLayerPointerUp}
                      onPointerCancel={handleLayerPointerUp}
                      style={getLayerTransformStyle('header')}
                      className={`flex items-center justify-between gap-2 ${layerInteractiveClass('header')}`}
                    >
                      {badgeText ? (
                        <span
                          className="px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider shadow-sm truncate"
                          style={{
                            backgroundColor: resolvedBadgeBg,
                            color: resolvedBadgeText,
                            border: `1.5px solid ${colors.accentColor}`,
                            fontFamily: textFontCss,
                          }}
                        >
                          {badgeText}
                        </span>
                      ) : (
                        <span />
                      )}
                      {brandName && (
                        <span
                          className="text-[10px] font-extrabold uppercase tracking-wider truncate"
                          style={{ color: resolvedBrandText, fontFamily: textFontCss }}
                        >
                          {brandName}
                        </span>
                      )}
                    </div>
                  )}
                  {isVideoTab && (
                    <div className="mt-1.5 flex justify-center">
                      <div
                        className="px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-wide border shadow-xs shrink-0"
                        style={{
                          backgroundColor: `${colors.cardColor}e6`,
                          color: colors.accentColor,
                          borderColor: `${colors.accentColor}66`,
                        }}
                      >
                        {videoMode === 'pure_ai'
                          ? `Wan 2.1 IA · ${videoDurationSec || 5}s`
                          : videoMode === 'storyboard'
                          ? `Storyboard 3× · ${motionHintLabel} · ${videoDurationSec || 12}s`
                          : `Vidéo 2.5D · ${motionHintLabel} · ${videoDurationSec || 12}s`}
                      </div>
                    </div>
                  )}
                </div>

                {!hideTextOverlay && (
                  <div className="space-y-1.5 pb-0.5">
                    {priceTag && (
                      <div className="flex justify-center">
                        <div
                          onPointerDown={handleLayerPointerDown('price')}
                          onPointerMove={handleLayerPointerMove}
                          onPointerUp={handleLayerPointerUp}
                          onPointerCancel={handleLayerPointerUp}
                          className={`inline-block px-3 py-1 rounded-xl font-mono font-black text-xs shadow-sm ${
                            motionText === 'price_punch' ? 'wa-txt-punch' : ''
                          } ${layerInteractiveClass('price')}`}
                          style={{
                            ...getLayerTransformStyle('price'),
                            backgroundColor: resolvedPriceBg,
                            color: resolvedPriceText,
                            border: `1.5px solid ${colors.accentColor}`,
                          }}
                        >
                          {priceTag}
                        </div>
                      </div>
                    )}
                    <div
                      onPointerDown={handleLayerPointerDown('title')}
                      onPointerMove={handleLayerPointerMove}
                      onPointerUp={handleLayerPointerUp}
                      onPointerCancel={handleLayerPointerUp}
                      style={{
                        ...getLayerTransformStyle('title'),
                        ...titleBackdropStyle,
                        textAlign: textStyle.textAlign,
                      }}
                      className={`space-y-0.5 ${layerInteractiveClass('title')}`}
                    >
                      <div
                        className={`font-extrabold leading-tight line-clamp-2 ${textAnimClass}`}
                        style={{
                          color: resolvedHeadColor,
                          fontFamily: textFontCss,
                          fontSize: `${Math.round(14 * textStyle.titleSizeScale)}px`,
                          textTransform: textStyle.uppercaseHeadline ? 'uppercase' : 'none',
                          textShadow: textShadowCss,
                        }}
                      >
                        {headline || 'Votre titre publicitaire ici'}
                      </div>
                      {subtitle?.trim() && (
                        <div
                          className="text-[10px] font-medium leading-tight line-clamp-1 opacity-90"
                          style={{
                            color: resolvedSubColor,
                            fontFamily: textFontCss,
                            textShadow: textShadowCss,
                          }}
                        >
                          {subtitle.trim()}
                        </div>
                      )}
                    </div>
                    <div
                      onPointerDown={handleLayerPointerDown('cta')}
                      onPointerMove={handleLayerPointerMove}
                      onPointerUp={handleLayerPointerUp}
                      onPointerCancel={handleLayerPointerUp}
                      style={getLayerTransformStyle('cta')}
                      className={`flex items-center justify-between gap-2 ${layerInteractiveClass('cta')}`}
                    >
                      <div
                        className={`flex-1 py-2 px-3 rounded-xl text-[11px] font-extrabold shadow-md truncate text-center ${
                          motionText === 'cta_beacon' ? 'wa-txt-beacon' : ''
                        }`}
                        style={{
                          backgroundColor: resolvedCtaBg,
                          color: resolvedCtaText,
                          fontFamily: textFontCss,
                        }}
                      >
                        {ctaLabel || 'Commander sur WhatsApp'}
                      </div>
                      {Boolean(destinationUrl?.trim()) && (
                        <div
                          className="w-8 h-8 rounded-lg bg-white text-slate-900 border border-white/60 flex items-center justify-center text-[8px] font-black shrink-0 shadow-md"
                          title={`QR Code vers ${destinationUrl}`}
                        >
                          QR
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Direct Click-to-Edit Layer Inspector Dock (appears when advertiser clicks a highlighted zone) */}
      {hasDecomposedScene && selectedCustomLayer && onChangeDecomposedLayers && (
        <div className="w-full max-w-[520px] rounded-xl bg-slate-900/95 border border-emerald-500/40 p-3 space-y-2.5 text-slate-100">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: STUDIO_LAYER_ROLE_META[selectedCustomLayer.role].accentHex }}
              />
              <span>Édition directe : {selectedCustomLayer.label}</span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedCustomLayerId(null)}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              aria-label="Fermer l'éditeur de zone"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {(selectedCustomLayer.role === 'title' ||
            selectedCustomLayer.role === 'subtitle' ||
            selectedCustomLayer.role === 'price_badge' ||
            selectedCustomLayer.role === 'cta_button') && (
            <div className="space-y-2">
              <input
                type="text"
                value={selectedCustomLayer.text || ''}
                onChange={(e) => updateCustomLayer(selectedCustomLayer.id, { text: e.target.value })}
                placeholder="Saisissez votre texte..."
                className="w-full h-9 rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs text-white focus:border-emerald-400 focus:outline-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1 text-slate-300">
                    <span>Texte</span>
                    <input
                      type="color"
                      value={selectedCustomLayer.color || '#ffffff'}
                      onChange={(e) => updateCustomLayer(selectedCustomLayer.id, { color: e.target.value })}
                      className="w-6 h-6 rounded border border-slate-700 bg-transparent cursor-pointer"
                    />
                  </label>
                  <label className="flex items-center gap-1 text-slate-300">
                    <span>Fond</span>
                    <input
                      type="color"
                      value={selectedCustomLayer.bgColor || '#0f172a'}
                      onChange={(e) => updateCustomLayer(selectedCustomLayer.id, { bgColor: e.target.value })}
                      className="w-6 h-6 rounded border border-slate-700 bg-transparent cursor-pointer"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      updateCustomLayer(selectedCustomLayer.id, {
                        bgColor: selectedCustomLayer.bgColor ? null : '#0f172a',
                      })
                    }
                    className="px-2 py-1 rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 text-[10px] font-semibold"
                  >
                    {selectedCustomLayer.bgColor ? 'Retirer fond' : 'Ajouter fond'}
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      updateCustomLayer(selectedCustomLayer.id, {
                        fontSizePct: Math.max(1.5, Math.round(((selectedCustomLayer.fontSizePct || 3.5) - 0.5) * 10) / 10),
                      })
                    }
                    className="w-7 h-7 rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 font-bold"
                    title="Réduire la taille"
                  >
                    A-
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateCustomLayer(selectedCustomLayer.id, {
                        fontSizePct: Math.min(18, Math.round(((selectedCustomLayer.fontSizePct || 3.5) + 0.5) * 10) / 10),
                      })
                    }
                    className="w-7 h-7 rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 font-bold"
                    title="Agrandir la taille"
                  >
                    A+
                  </button>
                  {(['left', 'center', 'right'] as const).map((al) => (
                    <button
                      key={al}
                      type="button"
                      onClick={() => updateCustomLayer(selectedCustomLayer.id, { align: al })}
                      className={`w-6 h-7 rounded border text-[10px] font-bold uppercase ${
                        (selectedCustomLayer.align || 'center') === al
                          ? 'bg-emerald-600 border-emerald-500 text-white'
                          : 'bg-slate-800 border-slate-700 text-slate-300'
                      }`}
                    >
                      {al === 'left' ? 'G' : al === 'center' ? 'C' : 'D'}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {selectedCustomLayer.role === 'logo_slot' && (
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-bold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                {advertiserLogoBase64 ? 'Changer le logo' : 'Importer mon logo'}
              </button>
              {advertiserLogoBase64 && (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!onUploadAdvertiserLogo) return;
                      const clean = await removeWhiteBackgroundFromLogo(advertiserLogoBase64);
                      onUploadAdvertiserLogo(clean);
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold flex items-center gap-1 whitespace-nowrap"
                  >
                    <Sparkles className="w-3 h-3 text-emerald-400" />
                    Retirer fond blanc
                  </button>
                  {onExtractLogoDominantColor && (
                    <button
                      type="button"
                      onClick={async () => {
                        const hex = await extractDominantBrandColor(advertiserLogoBase64);
                        if (hex) onExtractLogoDominantColor(hex);
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold flex items-center gap-1 whitespace-nowrap"
                    >
                      <Palette className="w-3 h-3 text-amber-400" />
                      Harmoniser couleur marque
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onUploadAdvertiserLogo?.('')}
                    className="px-2 py-1.5 rounded-lg border border-rose-500/40 bg-rose-950/50 text-rose-200 font-semibold flex items-center gap-1 whitespace-nowrap"
                  >
                    <Trash2 className="w-3 h-3" />
                    Retirer
                  </button>
                </>
              )}
            </div>
          )}

          {selectedCustomLayer.role === 'product_slot' && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-300">
                Cliquez ci-contre pour charger ou remplacer la photo du produit dans cette zone.
              </span>
              {onTriggerProductUpload && (
                <button
                  type="button"
                  onClick={onTriggerProductUpload}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Importer photo produit
                </button>
              )}
            </div>
          )}

          {(selectedCustomLayer.role === 'accent_shape' || selectedCustomLayer.role === 'decor_image') && (
            <div className="flex flex-wrap items-center gap-3 text-[11px]">
              {selectedCustomLayer.role === 'accent_shape' && (
                <label className="flex items-center gap-1.5 text-slate-300">
                  <span>Couleur forme</span>
                  <input
                    type="color"
                    value={selectedCustomLayer.bgColor || colors.accentColor}
                    onChange={(e) => updateCustomLayer(selectedCustomLayer.id, { bgColor: e.target.value })}
                    className="w-6 h-6 rounded border border-slate-700 bg-transparent cursor-pointer"
                  />
                </label>
              )}
              <label className="flex items-center gap-2 flex-1 min-w-[140px] text-slate-300">
                <span>Opacité</span>
                <input
                  type="range"
                  min={15}
                  max={100}
                  value={Math.round((selectedCustomLayer.opacity ?? 1) * 100)}
                  onChange={(e) =>
                    updateCustomLayer(selectedCustomLayer.id, { opacity: Number(e.target.value) / 100 })
                  }
                  className="flex-1 accent-emerald-500 h-1.5"
                />
                <span className="font-mono tabular-nums">{Math.round((selectedCustomLayer.opacity ?? 1) * 100)}%</span>
              </label>
            </div>
          )}
        </div>
      )}

      {/* Interactive Image Framing, Scale & Position Bar */}
      {mode === 'single' && authorizedProductSrc && onProductTransformChange && (
        <div className="w-full max-w-[520px] rounded-xl bg-slate-900/95 border border-slate-800 px-3 py-2.5 space-y-2 text-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] font-bold text-slate-300 flex items-center gap-1.5">
              <Move className="w-3.5 h-3.5 text-emerald-400" />
              Ajuster le sujet sur le décor (glissez l’image ou réglez)
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  onProductTransformChange(
                    clampTransform({
                      ...productTransform,
                      fitMode: productTransform.fitMode === 'contain' ? 'cover' : 'contain',
                    })
                  )
                }
                className={`px-2 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 transition-colors ${
                  productTransform.fitMode === 'cover'
                    ? 'bg-emerald-600 text-white border-emerald-500'
                    : 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
                }`}
                title="Basculer entre ajustement entier (Contenir) ou cadrage plein cadre (Remplir)"
              >
                {productTransform.fitMode === 'cover' ? (
                  <>
                    <Minimize2 className="w-3 h-3" /> Remplir
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-3 h-3" /> Contenir
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() =>
                  onProductTransformChange(
                    clampTransform({
                      ...productTransform,
                      offsetY: isLandscape ? 10 : 12,
                    })
                  )
                }
                className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-bold text-slate-200 flex items-center gap-1"
                title="Poser le sujet plus bas sur le support / sol du décor"
              >
                <ArrowDownToLine className="w-3 h-3 text-emerald-400" />
                Poser au sol
              </button>
              <button
                type="button"
                onClick={() =>
                  onResetProductTransform
                    ? onResetProductTransform()
                    : onProductTransformChange(DEFAULT_STUDIO_PRODUCT_TRANSFORM)
                }
                className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-bold text-slate-300 flex items-center gap-1"
                title="Recentrer et remettre la taille par défaut"
              >
                <RotateCcw className="w-3 h-3" />
                Recentrer
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-center">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onProductTransformChange(
                    clampTransform({ ...productTransform, scale: productTransform.scale - 0.1 })
                  )
                }
                className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 flex items-center justify-center shrink-0"
                title="Réduire la taille"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <label className="flex-1 min-w-0 text-[10px] font-semibold">
                <div className="flex justify-between text-slate-400 mb-0.5">
                  <span>Échelle</span>
                  <span className="font-mono text-emerald-300 tabular-nums">
                    {Math.round(productTransform.scale * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={40}
                  max={200}
                  step={5}
                  value={Math.round(productTransform.scale * 100)}
                  onChange={(e) =>
                    onProductTransformChange(
                      clampTransform({ ...productTransform, scale: Number(e.target.value) / 100 })
                    )
                  }
                  className="w-full accent-emerald-500 h-1.5"
                />
              </label>
              <button
                type="button"
                onClick={() =>
                  onProductTransformChange(
                    clampTransform({ ...productTransform, scale: productTransform.scale + 0.1 })
                  )
                }
                className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 flex items-center justify-center shrink-0"
                title="Agrandir la taille"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>

            <label className="block text-[10px] font-semibold">
              <div className="flex justify-between text-slate-400 mb-0.5">
                <span>Position G / D</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {productTransform.offsetX > 0 ? `+${productTransform.offsetX}` : productTransform.offsetX}%
                </span>
              </div>
              <input
                type="range"
                min={-45}
                max={45}
                step={1}
                value={productTransform.offsetX}
                onChange={(e) =>
                  onProductTransformChange(
                    clampTransform({ ...productTransform, offsetX: Number(e.target.value) })
                  )
                }
                className="w-full accent-emerald-500 h-1.5"
              />
            </label>

            <label className="block text-[10px] font-semibold">
              <div className="flex justify-between text-slate-400 mb-0.5">
                <span>Hauteur / Sol</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {productTransform.offsetY > 0 ? `+${productTransform.offsetY}` : productTransform.offsetY}%
                </span>
              </div>
              <input
                type="range"
                min={-45}
                max={45}
                step={1}
                value={productTransform.offsetY}
                onChange={(e) =>
                  onProductTransformChange(
                    clampTransform({ ...productTransform, offsetY: Number(e.target.value) })
                  )
                }
                className="w-full accent-emerald-500 h-1.5"
              />
            </label>
          </div>
        </div>
      )}

      {onGenerateHd && (
        <button
          type="button"
          disabled={generating}
          onClick={onGenerateHd}
          className="px-4 py-2 min-h-[40px] rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-extrabold flex items-center gap-1.5 shadow-lg transition-colors"
        >
          <Sparkles className="w-3.5 h-3.5" />
          {generating
            ? generatingLabel || 'Rendu HD en cours...'
            : generateHdLabel || 'Générer l’aperçu HD avec ces réglages'}
        </button>
      )}
    </div>
  );
}
