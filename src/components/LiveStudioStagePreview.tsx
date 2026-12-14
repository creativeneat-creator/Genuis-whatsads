import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  ArrowDownToLine,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  Move,
  Palette,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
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
  BACKDROP_TINT_SWATCHES,
  buildCssFilterFromColorSettings,
  COLOR_GRADE_PRESETS,
  recolorBackdropPlateInBrowser,
  recolorSpriteColorInBrowser,
  warpImageToPerspectiveQuadDataUrl,
} from '../lib/studioImageEffects.ts';
import {
  extractObjectByMagicClick,
  markBackgroundRegionTransparent,
} from '../lib/interactiveMagicExtract.ts';
import { STUDIO_OBJECT_PRESETS } from '../lib/studioObjectPresets.ts';
import {
  DEFAULT_STUDIO_SCENE_COLOR_SETTINGS,
  defaultQuadForBox,
  STUDIO_LAYER_ROLE_META,
  type StudioEditableLayer,
  type StudioPerspectivePoint,
  type StudioSceneColorSettings,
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
  rotationDeg?: number; // -180 .. 180
}

export const DEFAULT_STUDIO_PRODUCT_TRANSFORM: StudioProductTransform = {
  offsetX: 0,
  offsetY: 0,
  scale: 1,
  fitMode: 'contain',
  rotationDeg: 0,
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
  shadowLayerDataUrl?: string;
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
  sceneColorSettings?: StudioSceneColorSettings;
  onChangeSceneColorSettings?: (next: StudioSceneColorSettings) => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onResetSceneEdits?: () => void;
  hasAlphaBackdrop?: boolean;
  onUpdateCleanPlate?: (cleanPlateDataUrl: string, opts?: { hasAlphaBackdrop?: boolean }) => void;
}

function fileToOptimizedLayerDataUrl(file: File, maxSide = 720): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve('');
    reader.onload = () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      if (!raw) {
        resolve('');
        return;
      }
      if (file.type === 'image/svg+xml') {
        resolve(raw);
        return;
      }
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(16, Math.round((img.width || 1) * scale));
        const h = Math.max(16, Math.round((img.height || 1) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(raw);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const keepAlpha = file.type === 'image/png' || file.type === 'image/webp';
        resolve(canvas.toDataURL(keepAlpha ? 'image/png' : 'image/jpeg', 0.88));
      };
      img.onerror = () => resolve(raw);
      img.src = raw;
    };
    reader.readAsDataURL(file);
  });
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
  shadowLayerDataUrl,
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
  sceneColorSettings = DEFAULT_STUDIO_SCENE_COLOR_SETTINGS,
  onChangeSceneColorSettings,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onResetSceneEdits,
  hasAlphaBackdrop,
  onUpdateCleanPlate,
}: LiveStudioStagePreviewProps) {
  const authorizedProductSrc = useAuthorizedMediaSrc(productImageBase64);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const productBoxRef = useRef<HTMLDivElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const screenAssetInputRef = useRef<HTMLInputElement | null>(null);
  const objectAssetInputRef = useRef<HTMLInputElement | null>(null);
  const [isDraggingProduct, setIsDraggingProduct] = useState(false);
  const [draggingLayer, setDraggingLayer] = useState<DraggableTextRole | null>(null);
  const [spotlightActive, setSpotlightActive] = useState(true);
  const [selectedCustomLayerId, setSelectedCustomLayerId] = useState<string | null>(null);
  const [showColorProPanel, setShowColorProPanel] = useState(false);
  const [magicWandActive, setMagicWandActive] = useState(false);
  const [magicWandMode, setMagicWandMode] = useState<'extract' | 'bg_erase'>('extract');
  const [isWandExtracting, setIsWandExtracting] = useState(false);
  const [wandFeedback, setWandFeedback] = useState<string | null>(null);
  const [recoloredBackdropSrc, setRecoloredBackdropSrc] = useState<string | null>(null);
  const [recoloredSpritesMap, setRecoloredSpritesMap] = useState<Record<string, string>>({});
  const [warpedScreensMap, setWarpedScreensMap] = useState<Record<string, string>>({});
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

  const customResizeRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const customRotateRef = useRef<{
    id: string;
    centerX: number;
    centerY: number;
  } | null>(null);

  const customQuadPinRef = useRef<{
    id: string;
    cornerIdx: 0 | 1 | 2 | 3;
  } | null>(null);

  const transformRef = useRef<StudioProductTransform>(productTransform);
  transformRef.current = productTransform;
  const onTransformChangeRef = useRef(onProductTransformChange);
  onTransformChangeRef.current = onProductTransformChange;
  const layerPosRef = useRef<StudioLayerPositions>(layerPositions);
  layerPosRef.current = layerPositions;

  const effectiveBgTop = sceneColorSettings?.backdropTintColor || colors.primaryColor;
  const effectiveBgBot = sceneColorSettings?.backdropTintSecondaryColor || colors.secondaryColor;
  const stageCssFilter = buildCssFilterFromColorSettings(sceneColorSettings);
  const effectiveBackdropSrc =
    sceneColorSettings?.backdropTintColor && recoloredBackdropSrc
      ? recoloredBackdropSrc
      : backdropImage;

  useEffect(() => {
    if (!wandFeedback) return;
    const t = window.setTimeout(() => setWandFeedback(null), 4200);
    return () => window.clearTimeout(t);
  }, [wandFeedback]);

  useEffect(() => {
    const tint = sceneColorSettings?.backdropTintColor;
    if (!backdropImage || !tint || hasAlphaBackdrop) {
      setRecoloredBackdropSrc(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      recolorBackdropPlateInBrowser(
        backdropImage,
        tint,
        sceneColorSettings?.backdropTintStrength ?? 96,
        sceneColorSettings?.backdropTintSecondaryColor || colors.secondaryColor
      )
        .then((res) => {
          if (!cancelled) setRecoloredBackdropSrc(res);
        })
        .catch(() => {
          if (!cancelled) setRecoloredBackdropSrc(null);
        });
    }, 25);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    backdropImage,
    hasAlphaBackdrop,
    sceneColorSettings?.backdropTintColor,
    sceneColorSettings?.backdropTintSecondaryColor,
    sceneColorSettings?.backdropTintStrength,
    colors.secondaryColor,
  ]);

  useEffect(() => {
    if (!decomposedLayers || decomposedLayers.length === 0) {
      setRecoloredSpritesMap({});
      return;
    }
    const targets = decomposedLayers.filter(
      (l) => (l.role === 'object_slot' || l.role === 'decor_image') && l.assetDataUrl && l.colorTargetHex
    );
    if (targets.length === 0) {
      setRecoloredSpritesMap({});
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const nextMap: Record<string, string> = {};
      for (const l of targets) {
        if (!l.assetDataUrl || !l.colorTargetHex) continue;
        try {
          const recolored = await recolorSpriteColorInBrowser(l.assetDataUrl, l.colorTargetHex);
          nextMap[`${l.id}::${l.colorTargetHex}`] = recolored;
        } catch {
          // ignore
        }
      }
      if (!cancelled) setRecoloredSpritesMap(nextMap);
    }, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [decomposedLayers]);

  useEffect(() => {
    if (!decomposedLayers || decomposedLayers.length === 0) {
      setWarpedScreensMap({});
      return;
    }
    const screenLayers = decomposedLayers.filter(
      (l) => l.role === 'screen_slot' && l.assetDataUrl && l.perspectiveQuad?.length === 4
    );
    if (screenLayers.length === 0) {
      setWarpedScreensMap({});
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const nextMap: Record<string, string> = {};
      for (const sl of screenLayers) {
        if (!sl.assetDataUrl || !sl.perspectiveQuad) continue;
        try {
          const warped = await warpImageToPerspectiveQuadDataUrl({
            src: sl.assetDataUrl,
            width: Math.max(240, Math.round(stageDims.width * 1.4)),
            height: Math.max(240, Math.round(stageDims.height * 1.4)),
            quad: sl.perspectiveQuad,
            borderRadiusPct: sl.borderRadiusPct ?? 4,
            glassSheen: sl.glassSheen,
          });
          nextMap[sl.id] = warped;
        } catch {
          // fallback ignored
        }
      }
      if (!cancelled) {
        setWarpedScreensMap(nextMap);
      }
    }, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [decomposedLayers, stageDims.width, stageDims.height]);

  const updateCustomLayer = (id: string, patch: Partial<StudioEditableLayer>) => {
    if (!decomposedLayers || !onChangeDecomposedLayers) return;
    onChangeDecomposedLayers(
      decomposedLayers.map((l) => {
        if (l.id !== id) return l;
        let nextLayer = { ...l, ...patch };
        if (
          l.role === 'screen_slot' &&
          typeof patch.rotationDeg === 'number' &&
          !patch.perspectiveQuad &&
          l.perspectiveQuad?.length === 4
        ) {
          const prevRot = l.rotationDeg ?? 0;
          const deltaDeg = patch.rotationDeg - prevRot;
          if (Math.abs(deltaDeg) >= 0.1) {
            const rad = (deltaDeg * Math.PI) / 180;
            const cos = Math.cos(rad);
            const sin = Math.sin(rad);
            const q = l.perspectiveQuad;
            const cx = (q[0].xPct + q[1].xPct + q[2].xPct + q[3].xPct) / 4;
            const cy = (q[0].yPct + q[1].yPct + q[2].yPct + q[3].yPct) / 4;
            const aspect = Math.max(0.3, stageDims.width / Math.max(1, stageDims.height));
            const rotatedQuad = q.map((pt) => {
              const dx = (pt.xPct - cx) * aspect;
              const dy = pt.yPct - cy;
              const rx = dx * cos - dy * sin;
              const ry = dx * sin + dy * cos;
              return {
                xPct: Math.round((cx + rx / aspect) * 100) / 100,
                yPct: Math.round((cy + ry) * 100) / 100,
              };
            }) as [
              StudioPerspectivePoint,
              StudioPerspectivePoint,
              StudioPerspectivePoint,
              StudioPerspectivePoint
            ];
            nextLayer = { ...nextLayer, perspectiveQuad: rotatedQuad };
          }
        }
        return nextLayer;
      })
    );
  };

  const deleteCustomLayer = (id: string) => {
    if (!decomposedLayers || !onChangeDecomposedLayers) return;
    const target = decomposedLayers.find((l) => l.id === id);
    if (!target || target.removable === false || target.locked) return;
    onChangeDecomposedLayers(decomposedLayers.filter((l) => l.id !== id));
    if (selectedCustomLayerId === id) {
      setSelectedCustomLayerId(null);
    }
  };

  const addCustomTextLayer = () => {
    if (!decomposedLayers || !onChangeDecomposedLayers) return;
    const newId = `txt_${Date.now().toString(36)}`;
    const nextLayer: StudioEditableLayer = {
      id: newId,
      role: 'subtitle',
      label: 'Nouveau texte',
      text: 'Offre Spéciale',
      xPct: 18,
      yPct: 44,
      wPct: 64,
      hPct: 11,
      rotationDeg: 0,
      fontSizePct: 3.4,
      fontWeight: 'bold',
      align: 'center',
      color: '#ffffff',
      bgColor: null,
      opacity: 1,
      removable: true,
      zIndex: (decomposedLayers.length || 1) + 12,
    };
    onChangeDecomposedLayers([...decomposedLayers, nextLayer]);
    setSelectedCustomLayerId(newId);
    setSpotlightActive(true);
  };

  const addCustomObjectLayer = () => {
    if (!decomposedLayers || !onChangeDecomposedLayers) return;
    const preset = STUDIO_OBJECT_PRESETS[0];
    const newId = `obj_${Date.now().toString(36)}`;
    const nextLayer: StudioEditableLayer = {
      id: newId,
      role: 'object_slot',
      label: preset.label,
      xPct: 30,
      yPct: 26,
      wPct: 40,
      hPct: 42,
      rotationDeg: 0,
      opacity: 1,
      hueRotateDeg: 0,
      brightnessPct: 100,
      saturatePct: 100,
      blendMode: 'normal',
      assetDataUrl: preset.dataUrl,
      removable: true,
      zIndex: (decomposedLayers.length || 1) + 10,
    };
    onChangeDecomposedLayers([...decomposedLayers, nextLayer]);
    setSelectedCustomLayerId(newId);
    setSpotlightActive(true);
  };

  const handleStagePointerClick = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (!magicWandActive || !backdropImage || isWandExtracting || !stageBoxRef.current) return;
    const rect = stageBoxRef.current.getBoundingClientRect();
    const clickXPct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    const clickYPct = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
    setIsWandExtracting(true);
    setWandFeedback(
      magicWandMode === 'bg_erase'
        ? 'Rendu du fond transparent...'
        : 'Découpage de la forme sélectionnée...'
    );
    try {
      if (magicWandMode === 'bg_erase') {
        const res = await markBackgroundRegionTransparent({
          plateSrc: backdropImage,
          clickXPct,
          clickYPct,
        });
        if (!res) {
          setWandFeedback('Zone non détectée — cliquez directement sur l’arrière-plan à recolorer.');
          return;
        }
        onUpdateCleanPlate?.(res.updatedCleanPlateDataUrl, { hasAlphaBackdrop: true });
        setWandFeedback(
          `Fond rendu recolorable (${Math.round(res.punchedRatio * 100)}%) — changez les couleurs à gauche !`
        );
        setMagicWandActive(false);
        return;
      }

      const res = await extractObjectByMagicClick({
        plateSrc: backdropImage,
        clickXPct,
        clickYPct,
        existingLayerCount: (decomposedLayers || []).filter((l) => l.role === 'object_slot').length,
        hasAlphaBackdrop,
      });
      if (!res) {
        setWandFeedback('Zone trop uniforme ou vide. Cliquez bien au centre de la forme.');
        return;
      }
      const nextLayers = [...(decomposedLayers || []), res.layer];
      onChangeDecomposedLayers?.(nextLayers);
      setSelectedCustomLayerId(res.layer.id);
      onUpdateCleanPlate?.(res.updatedCleanPlateDataUrl);
      setWandFeedback(`Forme « ${res.layer.label} » découpée et sélectionnée !`);
      setMagicWandActive(false);
    } catch {
      setWandFeedback('Impossible d’appliquer la baguette magique à cet endroit.');
    } finally {
      setIsWandExtracting(false);
    }
  };

  useEffect(() => {
    if (mode !== 'single') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (!isInput && canUndo && onUndo) {
          e.preventDefault();
          onUndo();
        }
      } else if (
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'z')
      ) {
        if (!isInput && canRedo && onRedo) {
          e.preventDefault();
          onRedo();
        }
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !isInput && selectedCustomLayer) {
        if (selectedCustomLayer.removable !== false && !selectedCustomLayer.locked) {
          e.preventDefault();
          deleteCustomLayer(selectedCustomLayer.id);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, canUndo, canRedo, onUndo, onRedo, selectedCustomLayer, decomposedLayers]);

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
    const nextX = Math.max(-10, Math.min(100 - target.wPct * 0.4, Math.round((st.origX + dxPct) * 10) / 10));
    const nextY = Math.max(-10, Math.min(100 - target.hPct * 0.4, Math.round((st.origY + dyPct) * 10) / 10));
    if (target.role === 'screen_slot' && target.perspectiveQuad?.length === 4) {
      const deltaX = nextX - target.xPct;
      const deltaY = nextY - target.yPct;
      const shiftedQuad = target.perspectiveQuad.map((p) => ({
        xPct: Math.round((p.xPct + deltaX) * 100) / 100,
        yPct: Math.round((p.yPct + deltaY) * 100) / 100,
      })) as [StudioPerspectivePoint, StudioPerspectivePoint, StudioPerspectivePoint, StudioPerspectivePoint];
      updateCustomLayer(st.id, { xPct: nextX, yPct: nextY, perspectiveQuad: shiftedQuad });
    } else {
      updateCustomLayer(st.id, { xPct: nextX, yPct: nextY });
    }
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

  const handleRotateHandlePointerDown =
    (layer: StudioEditableLayer) => (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      const stage = stageBoxRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      const centerX = rect.left + ((layer.xPct + layer.wPct / 2) / 100) * rect.width;
      const centerY = rect.top + ((layer.yPct + layer.hPct / 2) / 100) * rect.height;
      customRotateRef.current = { id: layer.id, centerX, centerY };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };

  const handleRotateHandlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = customRotateRef.current;
    if (!st) return;
    e.stopPropagation();
    const rad = Math.atan2(e.clientY - st.centerY, e.clientX - st.centerX);
    let deg = Math.round((rad * 180) / Math.PI + 90);
    while (deg > 180) deg -= 360;
    while (deg < -180) deg += 360;
    updateCustomLayer(st.id, { rotationDeg: deg });
  };

  const handleRotateHandlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!customRotateRef.current) return;
    customRotateRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

  const handleResizeHandlePointerDown =
    (layer: StudioEditableLayer) => (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      customResizeRef.current = {
        id: layer.id,
        startX: e.clientX,
        startY: e.clientY,
        origW: layer.wPct,
        origH: layer.hPct,
      };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };

  const handleResizeHandlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = customResizeRef.current;
    const stage = stageBoxRef.current;
    if (!st || !stage) return;
    e.stopPropagation();
    const rect = stage.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;
    const dxPct = ((e.clientX - st.startX) / rect.width) * 100;
    const dyPct = ((e.clientY - st.startY) / rect.height) * 100;
    const nextW = Math.max(6, Math.min(100, Math.round((st.origW + dxPct) * 10) / 10));
    const nextH = Math.max(4, Math.min(100, Math.round((st.origH + dyPct) * 10) / 10));
    const target = decomposedLayers?.find((l) => l.id === st.id);
    if (target?.role === 'screen_slot' && target.perspectiveQuad?.length === 4 && target.wPct > 1 && target.hPct > 1) {
      const sx = nextW / target.wPct;
      const sy = nextH / target.hPct;
      const scaledQuad = target.perspectiveQuad.map((p) => ({
        xPct: Math.round((target.xPct + (p.xPct - target.xPct) * sx) * 100) / 100,
        yPct: Math.round((target.yPct + (p.yPct - target.yPct) * sy) * 100) / 100,
      })) as [StudioPerspectivePoint, StudioPerspectivePoint, StudioPerspectivePoint, StudioPerspectivePoint];
      updateCustomLayer(st.id, {
        wPct: nextW,
        hPct: nextH,
        perspectiveQuad: scaledQuad,
      });
    } else {
      updateCustomLayer(st.id, {
        wPct: nextW,
        hPct: nextH,
      });
    }
  };

  const handleResizeHandlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!customResizeRef.current) return;
    customResizeRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

  const handleQuadPinPointerDown =
    (layerId: string, cornerIdx: 0 | 1 | 2 | 3) => (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      customQuadPinRef.current = { id: layerId, cornerIdx };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };

  const handleQuadPinPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = customQuadPinRef.current;
    const stage = stageBoxRef.current;
    if (!st || !stage || !decomposedLayers) return;
    e.stopPropagation();
    const rect = stage.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;
    const xPct = Math.max(-5, Math.min(105, Math.round((((e.clientX - rect.left) / rect.width) * 100) * 10) / 10));
    const yPct = Math.max(-5, Math.min(105, Math.round((((e.clientY - rect.top) / rect.height) * 100) * 10) / 10));
    const layer = decomposedLayers.find((l) => l.id === st.id);
    if (!layer) return;
    const baseQuad =
      layer.perspectiveQuad && layer.perspectiveQuad.length === 4
        ? [...layer.perspectiveQuad]
        : defaultQuadForBox(layer.xPct, layer.yPct, layer.wPct, layer.hPct);
    baseQuad[st.cornerIdx] = { xPct, yPct };
    updateCustomLayer(st.id, {
      perspectiveQuad: [baseQuad[0], baseQuad[1], baseQuad[2], baseQuad[3]],
    });
  };

  const handleQuadPinPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!customQuadPinRef.current) return;
    customQuadPinRef.current = null;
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
    if (file.size > 10 * 1024 * 1024) {
      setWandFeedback('Logo trop volumineux (max 10 Mo).');
      return;
    }
    const dataUrl = await fileToOptimizedLayerDataUrl(file, 520);
    if (!dataUrl) {
      setWandFeedback('Logo illisible ou format non supporté.');
      return;
    }
    onUploadAdvertiserLogo(dataUrl);
    if (onExtractLogoDominantColor) {
      const dominant = await extractDominantBrandColor(dataUrl);
      if (dominant) {
        onExtractLogoDominantColor(dominant);
      }
    }
  };

  const handleScreenFileInput = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedCustomLayer || selectedCustomLayer.role !== 'screen_slot') return;
    if (file.size > 20 * 1024 * 1024) {
      setWandFeedback('Visuel écran trop volumineux (max 20 Mo).');
      return;
    }
    const dataUrl = await fileToOptimizedLayerDataUrl(file, 760);
    if (!dataUrl) {
      setWandFeedback('Visuel écran illisible ou format non supporté.');
      return;
    }
    updateCustomLayer(selectedCustomLayer.id, {
      assetDataUrl: dataUrl,
      perspectiveQuad:
        selectedCustomLayer.perspectiveQuad ||
        defaultQuadForBox(
          selectedCustomLayer.xPct,
          selectedCustomLayer.yPct,
          selectedCustomLayer.wPct,
          selectedCustomLayer.hPct
        ),
    });
  };

  const handleObjectFileInput = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedCustomLayer) return;
    if (file.size > 20 * 1024 * 1024) {
      setWandFeedback('Image objet trop volumineuse (max 20 Mo).');
      return;
    }
    const dataUrl = await fileToOptimizedLayerDataUrl(file, 680);
    if (!dataUrl) {
      setWandFeedback('Image objet illisible ou format non supporté.');
      return;
    }
    updateCustomLayer(selectedCustomLayer.id, { assetDataUrl: dataUrl });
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

  const clampTransform = (t: StudioProductTransform): StudioProductTransform => {
    const rawRot = Number(t.rotationDeg ?? 0);
    const clampedRot = Number.isFinite(rawRot)
      ? Math.max(-180, Math.min(180, Math.round(rawRot)))
      : 0;
    return {
      offsetX: Math.max(-45, Math.min(45, Math.round(t.offsetX))),
      offsetY: Math.max(-45, Math.min(45, Math.round(t.offsetY))),
      scale: Math.max(0.4, Math.min(2.0, Math.round(t.scale * 100) / 100)),
      fitMode: t.fitMode === 'cover' ? 'cover' : 'contain',
      rotationDeg: clampedRot,
    };
  };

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
      : 'aspect-[9/16] w-full max-w-[260px]';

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
      {/* Pro Studio Toolbar: Undo/Redo, Reset, Spotlight, Add Layer & Color Grading */}
      {mode === 'single' && (
        <div className="w-full max-w-[520px] flex flex-wrap items-center justify-between gap-1.5 px-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {onUndo && (
              <button
                type="button"
                disabled={!canUndo}
                onClick={onUndo}
                title="Annuler la dernière action (Ctrl+Z)"
                className="px-2 py-1.5 rounded-lg border border-slate-700 bg-slate-800/90 hover:bg-slate-700 disabled:opacity-40 text-slate-200 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap"
              >
                <Undo2 className="w-3.5 h-3.5" />
                Annuler
              </button>
            )}
            {onRedo && (
              <button
                type="button"
                disabled={!canRedo}
                onClick={onRedo}
                title="Rétablir (Ctrl+Y)"
                className="px-2 py-1.5 rounded-lg border border-slate-700 bg-slate-800/90 hover:bg-slate-700 disabled:opacity-40 text-slate-200 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            )}
            {onResetSceneEdits && (
              <button
                type="button"
                onClick={onResetSceneEdits}
                title="Réinitialiser les modifications du décor"
                className="px-2 py-1.5 rounded-lg border border-slate-700 bg-slate-800/90 hover:bg-slate-700 text-slate-300 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" />
                Réinit.
              </button>
            )}
            {hasDecomposedScene && (
              <button
                type="button"
                onClick={() => setSpotlightActive((v) => !v)}
                className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 transition-colors whitespace-nowrap ${
                  spotlightActive
                    ? 'bg-emerald-600/20 border-emerald-400/60 text-emerald-200'
                    : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {spotlightActive ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                Zones ({editableCustomCount})
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {hasDecomposedScene && onChangeDecomposedLayers && (
              <>
                <button
                  type="button"
                  onClick={addCustomTextLayer}
                  className="px-2 py-1.5 rounded-lg border border-indigo-400/40 bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-200 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap"
                >
                  <Plus className="w-3 h-3" />
                  Texte
                </button>
                <button
                  type="button"
                  onClick={addCustomObjectLayer}
                  className="px-2 py-1.5 rounded-lg border border-pink-400/40 bg-pink-500/15 hover:bg-pink-500/25 text-pink-200 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap"
                >
                  <Plus className="w-3 h-3" />
                  Objet
                </button>
                <button
                  type="button"
                  onClick={() => setMagicWandActive((v) => !v)}
                  className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 transition-colors whitespace-nowrap ${
                    magicWandActive
                      ? 'bg-purple-600/30 border-purple-400 text-purple-200 ring-2 ring-purple-400/40 shadow-sm'
                      : 'border-purple-400/40 bg-purple-500/15 hover:bg-purple-500/25 text-purple-200'
                  }`}
                  title="Baguette Magique : cliquez sur n'importe quel élément ou support du décor pour le découper"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {magicWandActive ? 'Cliquez une forme...' : 'Découper'}
                </button>
              </>
            )}
            {hasDecomposedScene && onSyncCampaignFieldsToLayers && (
              <button
                type="button"
                onClick={onSyncCampaignFieldsToLayers}
                className="px-2 py-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap"
                title="Injecter votre Titre, Prix, Sous-titre et Bouton dans les zones cliquables"
              >
                <Wand2 className="w-3.5 h-3.5" />
                Remplir
              </button>
            )}
            {onChangeSceneColorSettings && (
              <button
                type="button"
                onClick={() => setShowColorProPanel((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 transition-colors whitespace-nowrap ${
                  showColorProPanel || sceneColorSettings.backdropTintColor || sceneColorSettings.preset !== 'original'
                    ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                    : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Couleurs & Pro
              </button>
            )}
          </div>
        </div>
      )}

      {/* 1-Click Layer Switcher Strip so overlapping/stacked decomposed elements are always directly selectable */}
      {mode === 'single' && hasDecomposedScene && decomposedLayers && decomposedLayers.length > 0 && (
        <div className="w-full max-w-[520px] flex flex-wrap items-center gap-1 px-1">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mr-1">
            Éléments ({editableCustomCount}) :
          </span>
          {decomposedLayers
            .filter((l) => !l.locked)
            .map((l) => {
              const meta = STUDIO_LAYER_ROLE_META[l.role];
              const isSelected = selectedCustomLayerId === l.id;
              return (
                <button
                  key={`chip_${l.id}`}
                  type="button"
                  onClick={() => setSelectedCustomLayerId(isSelected ? null : l.id)}
                  title={`Sélectionner : ${l.label}`}
                  className={`px-2 py-1 rounded-md border text-[10px] font-bold flex items-center gap-1.5 transition-colors max-w-[160px] ${
                    isSelected
                      ? 'bg-emerald-500/20 border-emerald-400 text-white shadow-xs'
                      : 'bg-slate-900/90 border-slate-700/80 text-slate-300 hover:border-slate-500 hover:text-white'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: meta.accentHex }}
                  />
                  <span className="truncate">{l.label || meta.shortFr}</span>
                </button>
              );
            })}
        </div>
      )}

      <input
        ref={logoInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        onChange={handleLogoFileInput}
        className="hidden"
      />
      <input
        ref={screenAssetInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        onChange={handleScreenFileInput}
        className="hidden"
      />
      <input
        ref={objectAssetInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        onChange={handleObjectFileInput}
        className="hidden"
      />

      <div
        ref={stageBoxRef}
        onClick={(e) => {
          if (magicWandActive) {
            handleStagePointerClick(e);
          } else if (hasDecomposedScene) {
            setSelectedCustomLayerId(null);
          }
        }}
        className={`relative mx-auto rounded-2xl overflow-hidden shadow-2xl border flex flex-col justify-between transition-all select-none ${aspectFrameClass} ${
          magicWandActive ? 'cursor-crosshair ring-2 ring-purple-400' : ''
        }`}
        style={{
          background: `linear-gradient(155deg, ${effectiveBgTop} 0%, ${effectiveBgBot} 100%)`,
          borderColor: `${colors.accentColor}55`,
          color: colors.textColor,
          WebkitTouchCallout: 'none',
        }}
      >
        {/* Magic Wand Active Notification & Mode Switcher */}
        {magicWandActive && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute top-3 inset-x-3 z-50 px-2.5 py-1.5 rounded-xl bg-purple-950/95 border border-purple-400/80 text-purple-100 text-[10px] font-bold flex flex-wrap items-center justify-between gap-1.5 shadow-2xl backdrop-blur-xs pointer-events-auto"
          >
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setMagicWandMode('extract')}
                className={`px-2 py-0.5 rounded-md transition ${
                  magicWandMode === 'extract'
                    ? 'bg-purple-500 text-white'
                    : 'bg-purple-900/60 text-purple-200 hover:bg-purple-800'
                }`}
              >
                Extraire forme
              </button>
              <button
                type="button"
                onClick={() => setMagicWandMode('bg_erase')}
                className={`px-2 py-0.5 rounded-md transition ${
                  magicWandMode === 'bg_erase'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'bg-purple-900/60 text-purple-200 hover:bg-purple-800'
                }`}
              >
                Fond recolorable
              </button>
            </div>
            <div className="flex items-center gap-1">
              <span className="truncate opacity-90">
                {isWandExtracting ? 'Traitement...' : 'Cliquez sur le visuel'}
              </span>
              <button
                type="button"
                onClick={() => setMagicWandActive(false)}
                className="p-0.5 rounded-md hover:bg-purple-800 text-purple-200"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}

        {/* Temporary Wand Feedback Toast */}
        {wandFeedback && (
          <div className="absolute top-12 left-1/2 -translate-x-1/2 z-50 px-3 py-1 rounded-lg bg-slate-900/90 border border-emerald-400/70 text-emerald-200 text-[10px] font-bold shadow-lg animate-fade-in pointer-events-none">
            {wandFeedback}
          </div>
        )}

        {/* Photorealistic Backdrop Plate + Color Tinting Overlay + Global Color Grade Filter */}
        {effectiveBackdropSrc && (
          <>
            <img
              src={effectiveBackdropSrc}
              alt=""
              draggable={false}
              className={`absolute inset-0 w-full h-full object-cover pointer-events-none select-none ${
                hasDecomposedScene ? 'opacity-100' : 'opacity-55'
              }`}
              style={{ filter: stageCssFilter }}
            />
            {shadowLayerDataUrl && (
              <img
                src={shadowLayerDataUrl}
                alt=""
                draggable={false}
                className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none mix-blend-multiply opacity-85"
              />
            )}
            {/* Immediate responsive color tint overlay for opaque decomposed backdrops while CIE Lab plate compiles */}
            {hasDecomposedScene &&
              !hasAlphaBackdrop &&
              sceneColorSettings?.backdropTintColor &&
              !recoloredBackdropSrc && (
                <div
                  className="absolute inset-0 pointer-events-none mix-blend-color opacity-80"
                  style={{
                    background: `linear-gradient(155deg, ${sceneColorSettings.backdropTintColor} 0%, ${
                      sceneColorSettings.backdropTintSecondaryColor || sceneColorSettings.backdropTintColor
                    } 100%)`,
                  }}
                />
              )}
            {!hasDecomposedScene && (
              <div
                className="absolute inset-0 pointer-events-none"
                style={{
                  background: `linear-gradient(180deg, ${colors.primaryColor}b8 0%, ${colors.primaryColor}55 48%, ${colors.secondaryColor}e0 100%)`,
                  filter: stageCssFilter,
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
              filter: stageCssFilter,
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
                  transform: `translate(-50%, -50%) rotate(${productTransform.rotationDeg || 0}deg)`,
                  filter: stageCssFilter,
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

            {/* Layer 2A: Click-to-Edit Spotlight Decomposed Layers + 4-Corner Perspective Screens + Objects */}
            {hasDecomposedScene && decomposedLayers && (
              <div
                className="absolute inset-0 z-25 pointer-events-none"
                style={{ filter: stageCssFilter }}
              >
                {/* Rendered Perspective Warped Screens (full-stage transparent quads) */}
                {decomposedLayers
                  .filter((l) => l.role === 'screen_slot' && warpedScreensMap[l.id])
                  .sort((a, b) => (a.zIndex ?? 10) - (b.zIndex ?? 10))
                  .map((sl) => (
                    <img
                      key={`warped_${sl.id}`}
                      src={warpedScreensMap[sl.id]}
                      alt=""
                      draggable={false}
                      className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
                      style={{
                        opacity: sl.opacity ?? 1,
                        zIndex: sl.zIndex ?? 16,
                      }}
                    />
                  ))}

                {[...decomposedLayers]
                  .filter((layer) => {
                    if (!hideTextOverlay) return true;
                    return (
                      layer.role !== 'title' &&
                      layer.role !== 'subtitle' &&
                      layer.role !== 'price_badge' &&
                      layer.role !== 'cta_button'
                    );
                  })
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
                    const hasPerLayerColorFilter =
                      (layer.hueRotateDeg ?? 0) !== 0 ||
                      (layer.brightnessPct ?? 100) !== 100 ||
                      (layer.saturatePct ?? 100) !== 100;
                    const perLayerCssFilter = hasPerLayerColorFilter
                      ? `hue-rotate(${layer.hueRotateDeg ?? 0}deg) brightness(${((layer.brightnessPct ?? 100) / 100).toFixed(2)}) saturate(${((layer.saturatePct ?? 100) / 100).toFixed(2)})`
                      : undefined;

                    if (layer.role === 'product_slot' && authorizedProductSrc && !showFrame) {
                      return null;
                    }

                    const activeQuad =
                      layer.role === 'screen_slot'
                        ? layer.perspectiveQuad || defaultQuadForBox(layer.xPct, layer.yPct, layer.wPct, layer.hPct)
                        : null;

                    return (
                      <div key={layer.id}>
                        <div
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
                          title={isLocked ? undefined : `Cliquez, glissez ou pivotez : ${layer.label}`}
                          className={`group absolute flex items-center justify-center transition-shadow ${
                            isLocked ? 'pointer-events-none' : 'pointer-events-auto cursor-pointer touch-none'
                          }`}
                          style={{
                            left: `${layer.xPct}%`,
                            top: `${layer.yPct}%`,
                            width: `${layer.wPct}%`,
                            height: `${layer.hPct}%`,
                            transform: layer.rotationDeg ? `rotate(${layer.rotationDeg}deg)` : undefined,
                            transformOrigin: 'center center',
                            opacity: layer.opacity ?? 1,
                            mixBlendMode: layer.blendMode || 'normal',
                            filter: perLayerCssFilter,
                            zIndex: isSelected ? 40 : layer.zIndex ?? 20,
                            backgroundColor:
                              isTextRole || layer.role === 'accent_shape'
                                ? layer.bgColor || 'transparent'
                                : undefined,
                            borderRadius:
                              layer.borderRadiusPct !== undefined
                                ? `${Math.min(24, layer.borderRadiusPct)}%`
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
                              showFrame &&
                              !isTextRole &&
                              !slotLogoSrc &&
                              !layer.assetDataUrl &&
                              layer.role !== 'accent_shape'
                                ? `linear-gradient(135deg, ${meta.accentHex}24 0%, ${meta.accentHex}10 100%)`
                                : undefined,
                          }}
                        >
                          {showFrame && (
                            <span
                              className={`pointer-events-none absolute -top-4 left-0 px-1.5 py-0.5 rounded text-[8px] font-bold leading-none whitespace-nowrap shadow ${
                                isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                              } transition-opacity`}
                              style={{
                                backgroundColor: meta.accentHex,
                                color: '#ffffff',
                              }}
                            >
                              {meta.shortFr}
                              {layer.rotationDeg ? ` · ${Math.round(layer.rotationDeg)}°` : ''}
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
                            ) : showFrame ? (
                              <span className="text-[9px] font-bold text-white px-1.5 py-0.5 rounded bg-slate-950/70 whitespace-nowrap">
                                + Logo
                              </span>
                            ) : null)}

                          {layer.role === 'product_slot' && !authorizedProductSrc && showFrame && (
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

                          {layer.role === 'screen_slot' && !layer.assetDataUrl && showFrame && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedCustomLayerId(layer.id);
                                screenAssetInputRef.current?.click();
                              }}
                              className="px-2 py-1 rounded-lg bg-slate-950/80 border border-cyan-400/70 text-[9px] font-bold text-cyan-200 hover:bg-slate-900 whitespace-nowrap"
                            >
                              + Remplacer Écran
                            </button>
                          )}

                          {(layer.role === 'decor_image' || layer.role === 'object_slot') &&
                            (layer.assetDataUrl ? (
                              <img
                                src={
                                  (layer.colorTargetHex &&
                                    recoloredSpritesMap[`${layer.id}::${layer.colorTargetHex}`]) ||
                                  layer.assetDataUrl
                                }
                                alt={layer.label}
                                draggable={false}
                                className="w-full h-full object-contain pointer-events-none"
                              />
                            ) : showFrame ? (
                              <span className="text-[9px] font-bold text-white px-1.5 py-0.5 rounded bg-slate-950/70 whitespace-nowrap">
                                Remplacer objet
                              </span>
                            ) : null)}

                          {/* 360° Rotate Handle & Corner Resize Handle when layer is selected */}
                          {isSelected && !isLocked && onChangeDecomposedLayers && (
                            <>
                              <button
                                type="button"
                                onPointerDown={handleRotateHandlePointerDown(layer)}
                                onPointerMove={handleRotateHandlePointerMove}
                                onPointerUp={handleRotateHandlePointerUp}
                                onPointerCancel={handleRotateHandlePointerUp}
                                onClick={(e) => e.stopPropagation()}
                                title="Glissez pour pivoter à 360°"
                                className="absolute -top-6 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-slate-950 border border-emerald-400 text-emerald-300 flex items-center justify-center shadow-lg cursor-grab active:cursor-grabbing"
                              >
                                <RotateCw className="w-2.5 h-2.5" />
                              </button>
                              <div
                                onPointerDown={handleResizeHandlePointerDown(layer)}
                                onPointerMove={handleResizeHandlePointerMove}
                                onPointerUp={handleResizeHandlePointerUp}
                                onPointerCancel={handleResizeHandlePointerUp}
                                onClick={(e) => e.stopPropagation()}
                                title="Glissez pour redimensionner"
                                className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 rounded-sm bg-white border-2 border-emerald-500 shadow cursor-nwse-resize"
                              />
                            </>
                          )}
                        </div>

                        {/* 4-Corner Perspective Quad Pins for selected screen_slot */}
                        {isSelected && activeQuad && !isLocked && onChangeDecomposedLayers && (
                          <>
                            <svg
                              viewBox="0 0 100 100"
                              preserveAspectRatio="none"
                              className="absolute inset-0 w-full h-full pointer-events-none z-45"
                            >
                              <polygon
                                points={activeQuad.map((p) => `${p.xPct},${p.yPct}`).join(' ')}
                                fill="rgba(6, 182, 212, 0.10)"
                                stroke="#22d3ee"
                                strokeWidth="0.7"
                                strokeDasharray="1.8 1.2"
                              />
                            </svg>
                            {([0, 1, 2, 3] as const).map((cIdx) => (
                              <button
                                key={`pin_${layer.id}_${cIdx}`}
                                type="button"
                                onPointerDown={handleQuadPinPointerDown(layer.id, cIdx)}
                                onPointerMove={handleQuadPinPointerMove}
                                onPointerUp={handleQuadPinPointerUp}
                                onPointerCancel={handleQuadPinPointerUp}
                                onClick={(e) => e.stopPropagation()}
                                title={`Coin perspective ${cIdx + 1} — glissez pour caler sur l'écran`}
                                className="pointer-events-auto absolute z-50 w-4 h-4 -ml-2 -mt-2 rounded-full bg-cyan-500 border-2 border-white text-[8px] font-black text-slate-950 flex items-center justify-center shadow-lg cursor-move touch-none"
                                style={{
                                  left: `${activeQuad[cIdx].xPct}%`,
                                  top: `${activeQuad[cIdx].yPct}%`,
                                }}
                              >
                                {cIdx + 1}
                              </button>
                            ))}
                          </>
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

      {/* Direct Click-to-Edit Layer Inspector Dock */}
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
            <div className="flex items-center gap-1.5">
              {selectedCustomLayer.removable !== false && !selectedCustomLayer.locked && (
                <button
                  type="button"
                  onClick={() => deleteCustomLayer(selectedCustomLayer.id)}
                  className="px-2 py-1 rounded-lg border border-rose-500/40 bg-rose-950/60 hover:bg-rose-900/70 text-rose-200 text-[10px] font-bold flex items-center gap-1"
                  title="Supprimer cet élément (Suppr)"
                >
                  <Trash2 className="w-3 h-3" />
                  Supprimer
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedCustomLayerId(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
                aria-label="Fermer l'éditeur de zone"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* 360° Free Rotation Control (all elements) */}
          <div className="flex items-center gap-2 text-[11px] bg-slate-950/70 border border-slate-800 rounded-lg px-2.5 py-1.5">
            <RotateCw className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="text-slate-300 font-semibold whitespace-nowrap">Rotation 360°</span>
            <input
              type="range"
              min={-180}
              max={180}
              step={1}
              value={Math.round(selectedCustomLayer.rotationDeg ?? 0)}
              onChange={(e) =>
                updateCustomLayer(selectedCustomLayer.id, { rotationDeg: Number(e.target.value) })
              }
              className="flex-1 accent-emerald-500 h-1.5"
            />
            <span className="font-mono text-emerald-300 tabular-nums w-10 text-right">
              {Math.round(selectedCustomLayer.rotationDeg ?? 0)}°
            </span>
            <button
              type="button"
              onClick={() => updateCustomLayer(selectedCustomLayer.id, { rotationDeg: 0 })}
              className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300"
            >
              0°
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

          {selectedCustomLayer.role === 'screen_slot' && (
            <div className="space-y-2 text-[11px]">
              <p className="text-slate-300">
                Déplacez les <strong className="text-cyan-300">4 points (1–4)</strong> sur la scène pour épouser l’angle de l’écran, puis importez votre visuel.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => screenAssetInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-bold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {selectedCustomLayer.assetDataUrl ? 'Changer visuel écran' : 'Importer visuel écran'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateCustomLayer(selectedCustomLayer.id, { glassSheen: !selectedCustomLayer.glassSheen })
                  }
                  className={`px-2.5 py-1.5 rounded-lg border font-semibold whitespace-nowrap ${
                    selectedCustomLayer.glassSheen
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                      : 'bg-slate-800 border-slate-700 text-slate-300'
                  }`}
                >
                  Reflet vitré {selectedCustomLayer.glassSheen ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateCustomLayer(selectedCustomLayer.id, {
                      perspectiveQuad: defaultQuadForBox(
                        selectedCustomLayer.xPct,
                        selectedCustomLayer.yPct,
                        selectedCustomLayer.wPct,
                        selectedCustomLayer.hPct
                      ),
                    })
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold whitespace-nowrap"
                >
                  Réinit. 4 coins
                </button>
                {selectedCustomLayer.assetDataUrl && (
                  <button
                    type="button"
                    onClick={() => updateCustomLayer(selectedCustomLayer.id, { assetDataUrl: undefined })}
                    className="px-2 py-1.5 rounded-lg border border-rose-500/40 bg-rose-950/50 text-rose-200 font-semibold whitespace-nowrap"
                  >
                    Effacer écran
                  </button>
                )}
              </div>
              <label className="flex items-center gap-2 text-slate-300">
                <span>Coins arrondis</span>
                <input
                  type="range"
                  min={0}
                  max={20}
                  value={selectedCustomLayer.borderRadiusPct ?? 4}
                  onChange={(e) =>
                    updateCustomLayer(selectedCustomLayer.id, { borderRadiusPct: Number(e.target.value) })
                  }
                  className="flex-1 accent-cyan-400 h-1.5"
                />
                <span className="font-mono tabular-nums">{selectedCustomLayer.borderRadiusPct ?? 4}%</span>
              </label>
            </div>
          )}

          {selectedCustomLayer.role === 'object_slot' && (
            <div className="space-y-2.5 text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5">
                {STUDIO_OBJECT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      updateCustomLayer(selectedCustomLayer.id, {
                        assetDataUrl: preset.dataUrl,
                        label: preset.label,
                      })
                    }
                    className={`px-2 py-1.5 rounded-lg border flex items-center gap-1.5 transition-colors ${
                      selectedCustomLayer.assetDataUrl === preset.dataUrl
                        ? 'bg-pink-600/25 border-pink-400 text-white'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <img src={preset.dataUrl} alt="" className="w-4 h-4 object-contain" />
                    <span className="font-semibold whitespace-nowrap">{preset.label}</span>
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => objectAssetInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-500 text-white font-bold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Importer mon objet (PNG/JPG)
                </button>
                {selectedCustomLayer.assetDataUrl &&
                  !selectedCustomLayer.assetDataUrl.startsWith('data:image/svg') && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (!selectedCustomLayer.assetDataUrl) return;
                        const clean = await removeWhiteBackgroundFromLogo(selectedCustomLayer.assetDataUrl);
                        updateCustomLayer(selectedCustomLayer.id, { assetDataUrl: clean });
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold flex items-center gap-1 whitespace-nowrap"
                    >
                      <Sparkles className="w-3 h-3 text-emerald-400" />
                      Retirer fond blanc
                    </button>
                  )}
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

          {(selectedCustomLayer.role === 'accent_shape' ||
            selectedCustomLayer.role === 'decor_image' ||
            selectedCustomLayer.role === 'object_slot' ||
            selectedCustomLayer.role === 'logo_slot') && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] pt-1 border-t border-slate-800">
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
              {(selectedCustomLayer.role === 'object_slot' ||
                selectedCustomLayer.role === 'decor_image' ||
                selectedCustomLayer.role === 'logo_slot') && (
                <>
                  {(selectedCustomLayer.role === 'object_slot' || selectedCustomLayer.role === 'decor_image') &&
                    selectedCustomLayer.assetDataUrl && (
                      <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 bg-slate-950/60 border border-slate-800 rounded-lg px-2 py-1.5">
                        <label className="flex items-center gap-2 text-slate-200 font-semibold cursor-pointer">
                          <span>Couleur exacte</span>
                          <input
                            type="color"
                            value={selectedCustomLayer.colorTargetHex || colors.accentColor}
                            onChange={(e) =>
                              updateCustomLayer(selectedCustomLayer.id, { colorTargetHex: e.target.value })
                            }
                            className="w-6 h-6 rounded border border-slate-700 bg-transparent cursor-pointer"
                          />
                        </label>
                        {selectedCustomLayer.colorTargetHex && (
                          <button
                            type="button"
                            onClick={() =>
                              updateCustomLayer(selectedCustomLayer.id, { colorTargetHex: null })
                            }
                            className="px-2 py-0.5 rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 text-[10px] font-bold text-slate-300"
                          >
                            Couleur d’origine
                          </button>
                        )}
                      </div>
                    )}
                  <label className="flex items-center gap-2 text-slate-300">
                    <span>Teinte</span>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      value={selectedCustomLayer.hueRotateDeg ?? 0}
                      onChange={(e) =>
                        updateCustomLayer(selectedCustomLayer.id, { hueRotateDeg: Number(e.target.value) })
                      }
                      className="flex-1 accent-pink-400 h-1.5"
                    />
                    <span className="font-mono tabular-nums w-9 text-right">
                      {selectedCustomLayer.hueRotateDeg ?? 0}°
                    </span>
                  </label>
                  <label className="flex items-center gap-2 text-slate-300">
                    <span>Lumière</span>
                    <input
                      type="range"
                      min={60}
                      max={140}
                      value={selectedCustomLayer.brightnessPct ?? 100}
                      onChange={(e) =>
                        updateCustomLayer(selectedCustomLayer.id, { brightnessPct: Number(e.target.value) })
                      }
                      className="flex-1 accent-amber-400 h-1.5"
                    />
                    <span className="font-mono tabular-nums w-9 text-right">
                      {selectedCustomLayer.brightnessPct ?? 100}%
                    </span>
                  </label>
                </>
              )}
              <label className="flex items-center gap-2 text-slate-300">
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

      {/* Global Studio Color Grading + Luminance-Preserving Backdrop Recoloring Drawer */}
      {mode === 'single' && showColorProPanel && onChangeSceneColorSettings && (
        <div className="w-full max-w-[520px] rounded-xl bg-slate-900/95 border border-amber-500/40 p-3 space-y-3 text-slate-100">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-amber-200 flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5" />
              Couleur d’arrière-plan & Amélioration Studio Pro
            </span>
            <button
              type="button"
              onClick={() => onChangeSceneColorSettings({ ...DEFAULT_STUDIO_SCENE_COLOR_SETTINGS })}
              className="text-[10px] font-bold text-slate-300 hover:text-white px-2 py-1 rounded bg-slate-800 border border-slate-700"
            >
              Réinitialiser couleurs
            </button>
          </div>

          {backdropImage && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-300 font-semibold">
                <span>Recolorer le fond du décor (garde les ombres intactes)</span>
                {sceneColorSettings.backdropTintColor && (
                  <span className="font-mono text-amber-300 tabular-nums">
                    {sceneColorSettings.backdropTintStrength ?? 96}%
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {BACKDROP_TINT_SWATCHES.map((sw) => {
                  const active =
                    (sceneColorSettings.backdropTintColor || null) === sw.hex;
                  return (
                    <button
                      key={sw.label}
                      type="button"
                      onClick={() =>
                        onChangeSceneColorSettings({
                          ...sceneColorSettings,
                          backdropTintColor: sw.hex,
                        })
                      }
                      className={`px-2 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 ${
                        active
                          ? 'border-amber-400 bg-amber-500/20 text-white'
                          : 'border-slate-700 bg-slate-950 text-slate-300'
                      }`}
                    >
                      <span
                        className="w-3 h-3 rounded-full border border-white/30"
                        style={{
                          background: sw.hex || 'linear-gradient(135deg,#64748b,#0f172a)',
                        }}
                      />
                      {sw.label}
                    </button>
                  );
                })}
                <label className="flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-700 bg-slate-950 text-[10px] font-bold cursor-pointer">
                  <span>Libre</span>
                  <input
                    type="color"
                    value={sceneColorSettings.backdropTintColor || '#10b981'}
                    onChange={(e) =>
                      onChangeSceneColorSettings({
                        ...sceneColorSettings,
                        backdropTintColor: e.target.value,
                      })
                    }
                    className="w-4 h-4 bg-transparent border-0 cursor-pointer"
                  />
                </label>
              </div>
              {sceneColorSettings.backdropTintColor && (
                <label className="flex items-center gap-2 text-[10px] text-slate-300">
                  <span>Intensité teinte</span>
                  <input
                    type="range"
                    min={15}
                    max={100}
                    value={sceneColorSettings.backdropTintStrength ?? 96}
                    onChange={(e) =>
                      onChangeSceneColorSettings({
                        ...sceneColorSettings,
                        backdropTintStrength: Number(e.target.value),
                      })
                    }
                    className="flex-1 accent-amber-400 h-1.5"
                  />
                </label>
              )}
            </div>
          )}

          <div className="space-y-2 pt-2 border-t border-slate-800">
            <div className="text-[11px] text-slate-300 font-semibold">
              Étalonnage global (décor + objets ajoutés)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {COLOR_GRADE_PRESETS.map((pr) => (
                <button
                  key={pr.id}
                  type="button"
                  onClick={() =>
                    onChangeSceneColorSettings({
                      ...sceneColorSettings,
                      preset: pr.id,
                      brightnessPct: pr.brightnessPct,
                      contrastPct: pr.contrastPct,
                      saturatePct: pr.saturatePct,
                      warmthPct: pr.warmthPct,
                    })
                  }
                  className={`px-2.5 py-1 rounded-lg border text-[10px] font-bold ${
                    sceneColorSettings.preset === pr.id
                      ? 'bg-emerald-600 border-emerald-400 text-white'
                      : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {pr.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2 text-[10px]">
              <label className="space-y-0.5">
                <div className="flex justify-between text-slate-400">
                  <span>Luminosité</span>
                  <span className="font-mono tabular-nums text-slate-200">{sceneColorSettings.brightnessPct ?? 100}%</span>
                </div>
                <input
                  type="range"
                  min={75}
                  max={125}
                  value={sceneColorSettings.brightnessPct ?? 100}
                  onChange={(e) =>
                    onChangeSceneColorSettings({
                      ...sceneColorSettings,
                      preset: 'studio_pro',
                      brightnessPct: Number(e.target.value),
                    })
                  }
                  className="w-full accent-emerald-500 h-1.5"
                />
              </label>
              <label className="space-y-0.5">
                <div className="flex justify-between text-slate-400">
                  <span>Contraste</span>
                  <span className="font-mono tabular-nums text-slate-200">{sceneColorSettings.contrastPct ?? 100}%</span>
                </div>
                <input
                  type="range"
                  min={80}
                  max={135}
                  value={sceneColorSettings.contrastPct ?? 100}
                  onChange={(e) =>
                    onChangeSceneColorSettings({
                      ...sceneColorSettings,
                      preset: 'studio_pro',
                      contrastPct: Number(e.target.value),
                    })
                  }
                  className="w-full accent-emerald-500 h-1.5"
                />
              </label>
              <label className="space-y-0.5">
                <div className="flex justify-between text-slate-400">
                  <span>Saturation</span>
                  <span className="font-mono tabular-nums text-slate-200">{sceneColorSettings.saturatePct ?? 100}%</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={150}
                  value={sceneColorSettings.saturatePct ?? 100}
                  onChange={(e) =>
                    onChangeSceneColorSettings({
                      ...sceneColorSettings,
                      preset: 'studio_pro',
                      saturatePct: Number(e.target.value),
                    })
                  }
                  className="w-full accent-emerald-500 h-1.5"
                />
              </label>
              <label className="space-y-0.5">
                <div className="flex justify-between text-slate-400">
                  <span>Chaleur</span>
                  <span className="font-mono tabular-nums text-slate-200">
                    {(sceneColorSettings.warmthPct ?? 0) > 0 ? `+${sceneColorSettings.warmthPct}` : sceneColorSettings.warmthPct ?? 0}
                  </span>
                </div>
                <input
                  type="range"
                  min={-25}
                  max={25}
                  value={sceneColorSettings.warmthPct ?? 0}
                  onChange={(e) =>
                    onChangeSceneColorSettings({
                      ...sceneColorSettings,
                      preset: 'luxe_warm',
                      warmthPct: Number(e.target.value),
                    })
                  }
                  className="w-full accent-amber-400 h-1.5"
                />
              </label>
            </div>
            <label className="flex items-center gap-2 text-[11px] text-slate-300 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={sceneColorSettings.autoHarmonizeAddedAssets !== false}
                onChange={(e) =>
                  onChangeSceneColorSettings({
                    ...sceneColorSettings,
                    autoHarmonizeAddedAssets: e.target.checked,
                  })
                }
                className="accent-emerald-500 rounded"
              />
              <span>Harmoniser automatiquement l’éclairage des produits et objets importés avec le décor</span>
            </label>
          </div>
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

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 items-center">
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

            <label className="block text-[10px] font-semibold">
              <div className="flex justify-between text-slate-400 mb-0.5">
                <span>Rotation 360°</span>
                <span className="font-mono text-emerald-300 tabular-nums">
                  {Math.round(productTransform.rotationDeg ?? 0)}°
                </span>
              </div>
              <input
                type="range"
                min={-180}
                max={180}
                step={1}
                value={Math.round(productTransform.rotationDeg ?? 0)}
                onChange={(e) =>
                  onProductTransformChange(
                    clampTransform({ ...productTransform, rotationDeg: Number(e.target.value) })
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
