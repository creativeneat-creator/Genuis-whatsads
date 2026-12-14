import { useRef, useState } from 'react';
import {
  Eraser,
  Eye,
  Layers,
  Lock,
  MousePointer2,
  Move,
  Plus,
  Scissors,
  Sparkles,
  Trash2,
  Unlock,
  Wand2,
} from 'lucide-react';
import {
  extractObjectByMagicClick,
  markBackgroundRegionTransparent,
  mergeObjectLayers,
  splitObjectLayerByCut,
} from '../lib/interactiveMagicExtract.ts';
import {
  defaultQuadForBox,
  STUDIO_LAYER_ROLE_META,
  type StudioDecomposedSceneMeta,
  type StudioEditableLayer,
  type StudioLayerRole,
} from '../types/studioLayers.ts';

interface AdminDecomposedStageCalibratorProps {
  cleanPlateUrl: string;
  originalPreviewUrl?: string;
  sceneMeta: StudioDecomposedSceneMeta;
  onChangeSceneMeta: (next: StudioDecomposedSceneMeta) => void;
  onUpdateCleanPlate?: (nextPlateDataUrl: string, options?: { hasAlphaBackdrop?: boolean }) => void;
  onToggleCleanPlateInpaint?: (cleanTextFromPlate: boolean) => void;
  recomputingCleanPlate?: boolean;
  cleanPlateEnabled?: boolean;
}

function formatBytesHuman(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

export function AdminDecomposedStageCalibrator({
  cleanPlateUrl,
  originalPreviewUrl,
  sceneMeta,
  onChangeSceneMeta,
  onUpdateCleanPlate,
  onToggleCleanPlateInpaint,
  recomputingCleanPlate = false,
  cleanPlateEnabled = true,
}: AdminDecomposedStageCalibratorProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(
    sceneMeta.layers[0]?.id || null
  );
  const [showOriginalCompare, setShowOriginalCompare] = useState(false);
  const [toolMode, setToolMode] = useState<'select' | 'wand_extract' | 'wand_bg_erase' | 'split_cut'>('select');
  const [wandBusy, setWandBusy] = useState(false);
  const [wandFeedback, setWandFeedback] = useState<string | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState<string>('');
  const [splitAnchor, setSplitAnchor] = useState<{ x: number; y: number } | null>(null);

  const dragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const cornerDragRef = useRef<{
    id: string;
    cornerIdx: number;
  } | null>(null);

  const selectedLayer =
    sceneMeta.layers.find((l) => l.id === selectedLayerId) || sceneMeta.layers[0] || null;

  const updateLayer = (id: string, patch: Partial<StudioEditableLayer>) => {
    onChangeSceneMeta({
      ...sceneMeta,
      layers: sceneMeta.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)),
    });
  };

  const removeLayer = (id: string) => {
    const remaining = sceneMeta.layers.filter((l) => l.id !== id);
    onChangeSceneMeta({ ...sceneMeta, layers: remaining });
    if (selectedLayerId === id) {
      setSelectedLayerId(remaining[0]?.id || null);
    }
  };

  const addLayer = (role: StudioLayerRole) => {
    const id = `zone_${Date.now().toString(36).slice(-5)}`;
    const defaults: Record<StudioLayerRole, Partial<StudioEditableLayer>> = {
      title: { xPct: 8, yPct: 10, wPct: 84, hPct: 11, text: 'Titre de l’offre', fontSizePct: 4.5, color: '#ffffff' },
      subtitle: { xPct: 10, yPct: 22, wPct: 80, hPct: 8, text: 'Accroche commerciale', fontSizePct: 2.8, color: '#e2e8f0' },
      price_badge: { xPct: 62, yPct: 68, wPct: 30, hPct: 8, text: '-30% PROMO', fontSizePct: 3.0, color: '#0f172a', bgColor: '#f59e0b', borderRadiusPct: 16 },
      cta_button: { xPct: 20, yPct: 83, wPct: 60, hPct: 8, text: 'Commander', fontSizePct: 2.8, color: '#ffffff', bgColor: '#10b981', borderRadiusPct: 16 },
      logo_slot: { xPct: 6, yPct: 5, wPct: 18, hPct: 10 },
      product_slot: { xPct: 20, yPct: 26, wPct: 60, hPct: 44 },
      screen_slot: {
        xPct: 24,
        yPct: 16,
        wPct: 52,
        hPct: 46,
        perspectiveQuad: defaultQuadForBox(24, 16, 52, 46),
        borderRadiusPct: 6,
        glassSheen: true,
      },
      object_slot: { xPct: 28, yPct: 26, wPct: 44, hPct: 44 },
      accent_shape: { xPct: 8, yPct: 78, wPct: 84, hPct: 12, bgColor: '#0f172a', borderRadiusPct: 12 },
      decor_image: { xPct: 10, yPct: 10, wPct: 25, hPct: 25 },
    };
    const nextLayer: StudioEditableLayer = {
      id,
      role,
      label: STUDIO_LAYER_ROLE_META[role].labelFr,
      xPct: 15,
      yPct: 15,
      wPct: 40,
      hPct: 12,
      rotationDeg: 0,
      fontWeight: 'bold',
      align: 'center',
      opacity: 1,
      locked: false,
      removable: true,
      zIndex: 20 + sceneMeta.layers.length,
      ...defaults[role],
    };
    onChangeSceneMeta({
      ...sceneMeta,
      layers: [...sceneMeta.layers, nextLayer],
    });
    setSelectedLayerId(id);
  };

  const handleZonePointerDown = (layer: StudioEditableLayer) => (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setSelectedLayerId(layer.id);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    dragRef.current = {
      id: layer.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: layer.xPct,
      origY: layer.yPct,
    };
  };

  const handleZonePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    const stage = stageRef.current;
    if (!st || !stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;
    const dxPct = ((e.clientX - st.startX) / rect.width) * 100;
    const dyPct = ((e.clientY - st.startY) / rect.height) * 100;
    const target = sceneMeta.layers.find((l) => l.id === st.id);
    if (!target) return;
    const nextX = Math.max(0, Math.min(100 - target.wPct, Math.round((st.origX + dxPct) * 10) / 10));
    const nextY = Math.max(0, Math.min(100 - target.hPct, Math.round((st.origY + dyPct) * 10) / 10));
    const shiftX = nextX - target.xPct;
    const shiftY = nextY - target.yPct;
    if (target.role === 'screen_slot' && target.perspectiveQuad) {
      updateLayer(st.id, {
        xPct: nextX,
        yPct: nextY,
        perspectiveQuad: target.perspectiveQuad.map((p) => ({
          xPct: Math.round((p.xPct + shiftX) * 10) / 10,
          yPct: Math.round((p.yPct + shiftY) * 10) / 10,
        })) as StudioEditableLayer['perspectiveQuad'],
      });
    } else {
      updateLayer(st.id, { xPct: nextX, yPct: nextY });
    }
  };

  const handleZonePointerUp = () => {
    dragRef.current = null;
  };

  const handleCornerPointerDown = (layerId: string, cornerIdx: number) => (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    cornerDragRef.current = { id: layerId, cornerIdx };
  };

  const handleCornerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = cornerDragRef.current;
    const stage = stageRef.current;
    if (!st || !stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;
    const xPct = Math.max(0, Math.min(100, Math.round(((e.clientX - rect.left) / rect.width) * 1000) / 10));
    const yPct = Math.max(0, Math.min(100, Math.round(((e.clientY - rect.top) / rect.height) * 1000) / 10));
    const target = sceneMeta.layers.find((l) => l.id === st.id);
    if (!target) return;
    const quad = [...(target.perspectiveQuad || defaultQuadForBox(target.xPct, target.yPct, target.wPct, target.hPct))];
    quad[st.cornerIdx] = { xPct, yPct };
    const xs = quad.map((p) => p.xPct);
    const ys = quad.map((p) => p.yPct);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    updateLayer(st.id, {
      perspectiveQuad: quad as StudioEditableLayer['perspectiveQuad'],
      xPct: minX,
      yPct: minY,
      wPct: Math.max(6, Math.max(...xs) - minX),
      hPct: Math.max(6, Math.max(...ys) - minY),
    });
  };

  const handleCornerPointerUp = () => {
    cornerDragRef.current = null;
  };

  const handleStageMagicClick = async (e: React.PointerEvent<HTMLDivElement>) => {
    if (toolMode === 'select' || showOriginalCompare || wandBusy) return;
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;

    e.preventDefault();
    e.stopPropagation();

    const clickXPct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    const clickYPct = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
    setWandBusy(true);
    setWandFeedback(null);

    try {
      if (toolMode === 'wand_extract') {
        const res = await extractObjectByMagicClick({
          plateSrc: cleanPlateUrl,
          clickXPct,
          clickYPct,
          existingLayerCount: sceneMeta.layers.filter((l) => l.role === 'object_slot').length,
          hasAlphaBackdrop: sceneMeta.hasAlphaBackdrop,
        });
        if (!res) {
          setWandFeedback('Zone trop petite ou uniforme — cliquez exactement au centre de la forme à extraire.');
          return;
        }
        onUpdateCleanPlate?.(res.updatedCleanPlateDataUrl);
        onChangeSceneMeta({
          ...sceneMeta,
          cleanPlateGenerated: true,
          layers: [...sceneMeta.layers, res.layer],
        });
        setSelectedLayerId(res.layer.id);
        setWandFeedback(`Objet « ${res.layer.label} » découpé et retiré du fond !`);
      } else if (toolMode === 'wand_bg_erase') {
        const res = await markBackgroundRegionTransparent({
          plateSrc: cleanPlateUrl,
          clickXPct,
          clickYPct,
        });
        if (!res) {
          setWandFeedback('Impossible de percer cette zone — cliquez directement sur le fond uni/dégradé.');
          return;
        }
        onUpdateCleanPlate?.(res.updatedCleanPlateDataUrl, { hasAlphaBackdrop: true });
        onChangeSceneMeta({
          ...sceneMeta,
          cleanPlateGenerated: true,
          hasAlphaBackdrop: true,
        });
        setWandFeedback(
          `Zone de fond rendue transparente (${Math.round(res.punchedRatio * 100)}%) — la palette recolorera cet arrière-plan !`
        );
      } else if (toolMode === 'split_cut') {
        if (!selectedLayer || selectedLayer.role !== 'object_slot' || !selectedLayer.assetDataUrl) {
          setWandFeedback('Sélectionnez d’abord un objet avec image avant de tracer la ligne de découpe.');
          return;
        }
        if (!splitAnchor) {
          setSplitAnchor({ x: clickXPct, y: clickYPct });
          setWandFeedback('Point de départ placé — cliquez sur le 2e point pour couper l’objet en deux.');
          return;
        }
        const splitRes = await splitObjectLayerByCut({
          layer: selectedLayer,
          mode: 'line',
          cutLineStagePct: {
            x1: splitAnchor.x,
            y1: splitAnchor.y,
            x2: clickXPct,
            y2: clickYPct,
          },
        });
        setSplitAnchor(null);
        if (!splitRes) {
          setWandFeedback('Ligne trop courte ou hors de l’objet. Réessayez à travers la forme.');
          return;
        }
        const nextLayers = sceneMeta.layers.flatMap((l) =>
          l.id === selectedLayer.id ? [splitRes[0], splitRes[1]] : [l]
        );
        onChangeSceneMeta({ ...sceneMeta, layers: nextLayers });
        setSelectedLayerId(splitRes[0].id);
        setToolMode('select');
        setWandFeedback(`Objet divisé en 2 calques distincts : « ${splitRes[0].label} » et « ${splitRes[1].label} ».`);
      }
    } catch {
      setWandFeedback('Erreur lors du traitement interactif sur ce visuel.');
    } finally {
      setWandBusy(false);
    }
  };

  const handleQuickSplitSelected = async (direction: 'vertical' | 'horizontal') => {
    if (!selectedLayer || selectedLayer.role !== 'object_slot' || !selectedLayer.assetDataUrl || wandBusy) {
      return;
    }
    setWandBusy(true);
    setWandFeedback(null);
    try {
      const splitRes = await splitObjectLayerByCut({
        layer: selectedLayer,
        mode: direction,
      });
      if (!splitRes) {
        setWandFeedback('Impossible de diviser cet objet (image trop petite ou vide).');
        return;
      }
      const nextLayers = sceneMeta.layers.flatMap((l) =>
        l.id === selectedLayer.id ? [splitRes[0], splitRes[1]] : [l]
      );
      onChangeSceneMeta({ ...sceneMeta, layers: nextLayers });
      setSelectedLayerId(splitRes[0].id);
      setWandFeedback(`Objet divisé en 2 calques (${direction === 'vertical' ? 'gauche/droite' : 'haut/bas'}).`);
    } catch {
      setWandFeedback('Erreur lors de la division de cet objet.');
    } finally {
      setWandBusy(false);
    }
  };

  const handleMergeSelectedWithTarget = async () => {
    if (!selectedLayer || selectedLayer.role !== 'object_slot' || !mergeTargetId || wandBusy) return;
    const targetLayer = sceneMeta.layers.find((l) => l.id === mergeTargetId && l.role === 'object_slot');
    if (!targetLayer || targetLayer.id === selectedLayer.id) return;
    setWandBusy(true);
    setWandFeedback(null);
    try {
      const merged = await mergeObjectLayers({
        layerA: selectedLayer,
        layerB: targetLayer,
        canvasWidth: sceneMeta.canvasWidth,
        canvasHeight: sceneMeta.canvasHeight,
      });
      if (!merged) {
        setWandFeedback('Les deux objets doivent avoir une image extraite pour être fusionnés.');
        return;
      }
      onChangeSceneMeta({
        ...sceneMeta,
        layers: sceneMeta.layers
          .filter((l) => l.id !== targetLayer.id)
          .map((l) => (l.id === selectedLayer.id ? merged : l)),
      });
      setMergeTargetId('');
      setWandFeedback(`Calques fusionnés en « ${merged.label} ».`);
    } catch {
      setWandFeedback('Impossible de fusionner ces deux objets.');
    } finally {
      setWandBusy(false);
    }
  };

  const savingsPct =
    sceneMeta.originalBytes && sceneMeta.optimizedBytes && sceneMeta.originalBytes > sceneMeta.optimizedBytes
      ? Math.round((1 - sceneMeta.optimizedBytes / sceneMeta.originalBytes) * 100)
      : 0;

  const methodLabel =
    sceneMeta.decompositionMethod === 'psd_layers'
      ? 'Calques PSD natifs'
      : sceneMeta.decompositionMethod === 'svg_dom'
      ? 'Vecteurs SVG natifs'
      : sceneMeta.decompositionMethod === 'vector_pdf_eps'
      ? 'Vecteur Ghostscript + OCR'
      : sceneMeta.decompositionMethod === 'negative_space_zones'
      ? 'Zones sur espace calme'
      : 'Algorithme interne 4 passes';

  return (
    <div className="space-y-4">
      {/* Compact unboxed telemetry header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200/80 pb-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2 text-slate-700 font-medium">
          <span className="font-bold text-slate-900 uppercase font-mono">
            {sceneMeta.sourceFormat}
          </span>
          <span aria-hidden="true">·</span>
          <span>{methodLabel}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            {sceneMeta.layers.length} zones cliquables
          </span>
          {sceneMeta.originalBytes && sceneMeta.optimizedBytes && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-emerald-800 font-bold">
                {formatBytesHuman(sceneMeta.originalBytes)} → {formatBytesHuman(sceneMeta.optimizedBytes)}
                {savingsPct > 0 ? ` (−${savingsPct}%)` : ''}
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {originalPreviewUrl && (
            <button
              type="button"
              onClick={() => setShowOriginalCompare((v) => !v)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-800 flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <Eye className="w-3.5 h-3.5" />
              {showOriginalCompare ? 'Voir Fond nettoyé + Zones' : 'Comparer Original'}
            </button>
          )}
          {onToggleCleanPlateInpaint &&
            ['png', 'jpg', 'webp', 'ai', 'eps', 'psd'].includes(sceneMeta.sourceFormat) && (
              <button
                type="button"
                disabled={recomputingCleanPlate}
                onClick={() => onToggleCleanPlateInpaint(!cleanPlateEnabled)}
                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 ${
                  cleanPlateEnabled
                    ? 'border-emerald-400 bg-emerald-50 text-emerald-900'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                {recomputingCleanPlate
                  ? 'Recalcul...'
                  : cleanPlateEnabled
                  ? 'Fond nettoyé auto : Actif'
                  : 'Fond nettoyé auto : Désactivé'}
              </button>
            )}
        </div>
      </div>

      {/* Interactive Magic Wand tools bar */}
      {onUpdateCleanPlate && !showOriginalCompare && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setToolMode('select')}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 border transition ${
                toolMode === 'select'
                  ? 'border-slate-900 bg-slate-900 text-white shadow-xs'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              <MousePointer2 className="w-3.5 h-3.5" />
              Sélectionner / Déplacer
            </button>
            <button
              type="button"
              onClick={() => setToolMode(toolMode === 'wand_extract' ? 'select' : 'wand_extract')}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 border transition ${
                toolMode === 'wand_extract'
                  ? 'border-amber-500 bg-amber-500 text-slate-950 shadow-xs'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-amber-50'
              }`}
            >
              <Wand2 className="w-3.5 h-3.5" />
              Baguette : Extraire objet
            </button>
            <button
              type="button"
              onClick={() => {
                setSplitAnchor(null);
                setToolMode(toolMode === 'wand_bg_erase' ? 'select' : 'wand_bg_erase');
              }}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 border transition ${
                toolMode === 'wand_bg_erase'
                  ? 'border-cyan-500 bg-cyan-500 text-slate-950 shadow-xs'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-cyan-50'
              }`}
            >
              <Eraser className="w-3.5 h-3.5" />
              Baguette : Rendre fond recolorable
            </button>
          </div>
          <span className="text-[11px] text-slate-600 font-medium">
            {wandBusy
              ? 'Traitement en cours...'
              : toolMode === 'wand_extract'
              ? 'Cliquez sur une forme manquée sur l’aperçu pour la découper en objet.'
              : toolMode === 'wand_bg_erase'
              ? 'Cliquez sur une zone du décor de fond pour la rendre transparente & recolorable.'
              : toolMode === 'split_cut'
              ? splitAnchor
                ? 'Cliquez sur le 2e point pour tracer la ligne de coupe sur l’objet.'
                : 'Cliquez sur le 1er point de la ligne de découpe de l’objet sélectionné.'
              : sceneMeta.hasAlphaBackdrop
              ? 'Fond transparent actif : les dégradés s’appliquent derrière les éléments.'
              : 'Glissez les cadres ou utilisez une Baguette pour affiner.'}
          </span>
        </div>
      )}

      {wandFeedback && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-semibold text-emerald-900">
          {wandFeedback}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Interactive calibration canvas */}
        <div className="lg:col-span-6 flex items-center justify-center bg-slate-950 rounded-xl p-3">
          <div
            ref={stageRef}
            onPointerDown={handleStageMagicClick}
            style={
              !showOriginalCompare && sceneMeta.hasAlphaBackdrop && sceneMeta.extractedBgColors?.length
                ? {
                    background: `linear-gradient(155deg, ${sceneMeta.extractedBgColors[0]} 0%, ${
                      sceneMeta.extractedBgColors[1] || sceneMeta.extractedBgColors[0]
                    } 100%)`,
                  }
                : undefined
            }
            className={`relative overflow-hidden rounded-lg border border-white/20 select-none ${
              sceneMeta.hasAlphaBackdrop && !sceneMeta.extractedBgColors?.length
                ? '[background-image:repeating-conic-gradient(#1e293b_0%_25%,#0f172a_0%_50%)] [background-size:16px_16px]'
                : 'bg-slate-900'
            } ${toolMode !== 'select' && !showOriginalCompare ? 'cursor-crosshair ring-2 ring-amber-400' : ''} ${
              sceneMeta.aspectRatio === '9:16'
                ? 'aspect-[9/16] h-[340px] w-auto'
                : sceneMeta.aspectRatio === '16:9'
                ? 'aspect-video w-full max-w-[380px]'
                : 'aspect-square w-full max-w-[300px]'
            }`}
          >
            <img
              src={showOriginalCompare && originalPreviewUrl ? originalPreviewUrl : cleanPlateUrl}
              alt="Aperçu décomposé"
              className="w-full h-full object-cover pointer-events-none"
            />

            {!showOriginalCompare &&
              sceneMeta.layers.map((layer) => {
                const roleMeta = STUDIO_LAYER_ROLE_META[layer.role];
                const isSelected = selectedLayer?.id === layer.id;
                const isTextRole =
                  layer.role === 'title' ||
                  layer.role === 'subtitle' ||
                  layer.role === 'price_badge' ||
                  layer.role === 'cta_button';
                  return (
                    <div
                      key={layer.id}
                      onPointerDown={toolMode === 'select' ? handleZonePointerDown(layer) : undefined}
                      onPointerMove={toolMode === 'select' ? handleZonePointerMove : undefined}
                      onPointerUp={toolMode === 'select' ? handleZonePointerUp : undefined}
                      style={{
                        left: `${layer.xPct}%`,
                        top: `${layer.yPct}%`,
                        width: `${layer.wPct}%`,
                        height: `${layer.hPct}%`,
                        transform: layer.rotationDeg ? `rotate(${layer.rotationDeg}deg)` : undefined,
                        zIndex: isSelected ? 50 : layer.zIndex || 20,
                        backgroundColor: layer.bgColor || undefined,
                        borderRadius: layer.borderRadiusPct ? `${layer.borderRadiusPct}px` : undefined,
                      }}
                      className={`absolute flex items-center justify-center transition-shadow ${
                        toolMode !== 'select' ? 'pointer-events-none opacity-80' : 'cursor-move'
                      } ${
                        layer.role === 'screen_slot' && layer.perspectiveQuad
                          ? 'border-0 bg-transparent'
                          : isSelected
                          ? `border-2 ${roleMeta.borderClass} ring-2 ring-white/80 shadow-lg`
                          : `border border-dashed ${roleMeta.borderClass} bg-slate-950/20 hover:bg-slate-950/35`
                      }`}
                    >
                      <span
                        className={`absolute -top-4 left-0 px-1.5 py-0.5 rounded text-[9px] font-bold leading-none whitespace-nowrap pointer-events-none shadow-xs ${roleMeta.badgeBgClass}`}
                      >
                        {roleMeta.shortFr}
                        {layer.locked ? ' · Verrouillé' : ''}
                      </span>
                      {isTextRole && layer.text && (
                        <span
                          className="px-1 truncate w-full pointer-events-none"
                          style={{
                            color: layer.color || '#ffffff',
                            textAlign: layer.align || 'center',
                            fontWeight:
                              layer.fontWeight === 'black'
                                ? 900
                                : layer.fontWeight === 'bold'
                                ? 700
                                : 600,
                            fontSize: `${Math.max(9, Math.min(20, (layer.fontSizePct || 3.4) * 3.1))}px`,
                            textShadow: layer.bgColor ? undefined : '0 1px 4px rgba(0,0,0,0.65)',
                          }}
                        >
                          {layer.text}
                        </span>
                      )}
                      {layer.role === 'product_slot' && (
                        <span className="text-[10px] font-bold text-emerald-200 pointer-events-none flex items-center gap-1">
                          <Move className="w-3 h-3" /> Zone Produit
                        </span>
                      )}
                      {layer.role === 'logo_slot' && (
                        <span className="text-[9px] font-bold text-violet-200 pointer-events-none">
                          Logo
                        </span>
                      )}
                      {layer.role === 'object_slot' &&
                        (layer.assetDataUrl ? (
                          <img
                            src={layer.assetDataUrl}
                            alt={layer.label}
                            className="w-full h-full object-contain pointer-events-none"
                          />
                        ) : (
                          <span className="text-[9px] font-bold text-pink-200 pointer-events-none">
                            Objet remplaçable
                          </span>
                        ))}
                    </div>
                  );
                })}

            {/* 4-corner perspective screen polygon & draggable pins when screen_slot is selected */}
            {!showOriginalCompare &&
              sceneMeta.layers
                .filter((l) => l.role === 'screen_slot')
                .map((layer) => {
                  const quad =
                    layer.perspectiveQuad ||
                    defaultQuadForBox(layer.xPct, layer.yPct, layer.wPct, layer.hPct);
                  const isSel = selectedLayer?.id === layer.id;
                  const cornerLabels = ['HG', 'HD', 'BD', 'BG'];
                  return (
                    <div key={`${layer.id}_quad`} className="pointer-events-none absolute inset-0 z-55">
                      <svg className="w-full h-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none">
                        <polygon
                          points={quad.map((p) => `${p.xPct},${p.yPct}`).join(' ')}
                          fill="rgba(6, 182, 212, 0.16)"
                          stroke="#06b6d4"
                          strokeWidth={isSel ? '0.9' : '0.5'}
                          strokeDasharray={isSel ? undefined : '2 1.5'}
                        />
                      </svg>
                      {isSel &&
                        quad.map((pt, idx) => (
                          <div
                            key={idx}
                            onPointerDown={handleCornerPointerDown(layer.id, idx)}
                            onPointerMove={handleCornerPointerMove}
                            onPointerUp={handleCornerPointerUp}
                            style={{
                              left: `${pt.xPct}%`,
                              top: `${pt.yPct}%`,
                              transform: 'translate(-50%, -50%)',
                            }}
                            title={`Glisser le coin ${cornerLabels[idx]} de l'écran`}
                            className="pointer-events-auto absolute w-4 h-4 rounded-full bg-cyan-400 border-2 border-slate-950 shadow-md cursor-crosshair flex items-center justify-center text-[7px] font-black text-slate-950 hover:scale-125 transition-transform"
                          >
                            {idx + 1}
                          </div>
                        ))}
                    </div>
                  );
                })}
            {!showOriginalCompare && toolMode === 'split_cut' && splitAnchor && (
              <div
                className="pointer-events-none absolute w-3.5 h-3.5 rounded-full bg-rose-500 border-2 border-white shadow-md z-60"
                style={{
                  left: `${splitAnchor.x}%`,
                  top: `${splitAnchor.y}%`,
                  transform: 'translate(-50%, -50%)',
                }}
              />
            )}
          </div>
        </div>

        {/* Layer inspector & quick-add bar */}
        <div className="lg:col-span-6 space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-700 mr-1">Ajouter zone :</span>
            {(
              [
                { role: 'title', label: '+ Titre' },
                { role: 'price_badge', label: '+ Prix/Promo' },
                { role: 'cta_button', label: '+ Bouton' },
                { role: 'screen_slot', label: '+ Écran 4-coins' },
                { role: 'object_slot', label: '+ Objet' },
                { role: 'logo_slot', label: '+ Logo' },
                { role: 'product_slot', label: '+ Produit' },
              ] as Array<{ role: StudioLayerRole; label: string }>
            ).map((btn) => (
              <button
                key={btn.role}
                type="button"
                onClick={() => addLayer(btn.role)}
                className="px-2 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-800 whitespace-nowrap shrink-0 flex items-center gap-0.5"
              >
                <Plus className="w-3 h-3 text-emerald-600" />
                {btn.label.replace('+ ', '')}
              </button>
            ))}
          </div>

          {/* Layer list */}
          <div className="max-h-40 overflow-y-auto divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
            {sceneMeta.layers.map((layer) => {
              const roleMeta = STUDIO_LAYER_ROLE_META[layer.role];
              const isSelected = selectedLayer?.id === layer.id;
              return (
                <div
                  key={layer.id}
                  onClick={() => setSelectedLayerId(layer.id)}
                  className={`px-3 py-2 flex items-center justify-between gap-2 cursor-pointer text-xs ${
                    isSelected ? 'bg-slate-100 font-bold text-slate-900' : 'hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: roleMeta.accentHex }}
                    />
                    <span className="truncate">
                      {layer.label}
                      {layer.text ? ` — « ${layer.text.slice(0, 26)} »` : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        updateLayer(layer.id, { locked: !layer.locked });
                      }}
                      className="p-1 rounded hover:bg-slate-200 text-slate-600"
                      title={layer.locked ? 'Déverrouiller pour l’annonceur' : 'Verrouiller'}
                    >
                      {layer.locked ? <Lock className="w-3.5 h-3.5 text-amber-600" /> : <Unlock className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeLayer(layer.id);
                      }}
                      className="p-1 rounded hover:bg-rose-100 text-rose-600"
                      title="Supprimer cette zone"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
            {sceneMeta.layers.length === 0 && (
              <div className="p-3 text-xs text-slate-500 text-center">
                Aucune zone. Cliquez sur un bouton ci-dessus pour ajouter une zone modifiable.
              </div>
            )}
          </div>

          {/* Selected layer properties */}
          {selectedLayer && (
            <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Type de zone</label>
                  <select
                    value={selectedLayer.role}
                    onChange={(e) =>
                      updateLayer(selectedLayer.id, {
                        role: e.target.value as StudioLayerRole,
                        label: STUDIO_LAYER_ROLE_META[e.target.value as StudioLayerRole].labelFr,
                      })
                    }
                    className="w-full h-8 rounded-lg border border-slate-300 px-2 font-semibold bg-white"
                  >
                    {Object.entries(STUDIO_LAYER_ROLE_META).map(([k, meta]) => (
                      <option key={k} value={k}>
                        {meta.labelFr}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Libellé affiché</label>
                  <input
                    type="text"
                    value={selectedLayer.label}
                    onChange={(e) => updateLayer(selectedLayer.id, { label: e.target.value })}
                    className="w-full h-8 rounded-lg border border-slate-300 px-2 font-semibold"
                  />
                </div>
              </div>

              {(selectedLayer.role === 'title' ||
                selectedLayer.role === 'subtitle' ||
                selectedLayer.role === 'price_badge' ||
                selectedLayer.role === 'cta_button') && (
                <div className="grid grid-cols-12 gap-2">
                  <div className="col-span-8">
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Texte par défaut</label>
                    <input
                      type="text"
                      value={selectedLayer.text || ''}
                      onChange={(e) => updateLayer(selectedLayer.id, { text: e.target.value })}
                      className="w-full h-8 rounded-lg border border-slate-300 px-2"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Texte</label>
                    <input
                      type="color"
                      value={selectedLayer.color || '#ffffff'}
                      onChange={(e) => updateLayer(selectedLayer.id, { color: e.target.value })}
                      className="w-full h-8 rounded-lg border border-slate-300 cursor-pointer"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Fond</label>
                    <input
                      type="color"
                      value={selectedLayer.bgColor || '#0f172a'}
                      onChange={(e) => updateLayer(selectedLayer.id, { bgColor: e.target.value })}
                      className="w-full h-8 rounded-lg border border-slate-300 cursor-pointer"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-4 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">X %</label>
                  <input
                    type="number"
                    min={0}
                    max={95}
                    value={Math.round(selectedLayer.xPct)}
                    onChange={(e) => updateLayer(selectedLayer.id, { xPct: Number(e.target.value) })}
                    className="w-full h-8 rounded-lg border border-slate-300 px-2 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Y %</label>
                  <input
                    type="number"
                    min={0}
                    max={95}
                    value={Math.round(selectedLayer.yPct)}
                    onChange={(e) => updateLayer(selectedLayer.id, { yPct: Number(e.target.value) })}
                    className="w-full h-8 rounded-lg border border-slate-300 px-2 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Largeur %</label>
                  <input
                    type="number"
                    min={5}
                    max={100}
                    value={Math.round(selectedLayer.wPct)}
                    onChange={(e) => updateLayer(selectedLayer.id, { wPct: Number(e.target.value) })}
                    className="w-full h-8 rounded-lg border border-slate-300 px-2 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Hauteur %</label>
                  <input
                    type="number"
                    min={3}
                    max={100}
                    value={Math.round(selectedLayer.hPct)}
                    onChange={(e) => updateLayer(selectedLayer.id, { hPct: Number(e.target.value) })}
                    className="w-full h-8 rounded-lg border border-slate-300 px-2 font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 items-center pt-1">
                <div>
                  <div className="flex justify-between text-[10px] font-bold text-slate-600 mb-0.5">
                    <span>Rotation 360°</span>
                    <span className="font-mono tabular-nums">{Math.round(selectedLayer.rotationDeg ?? 0)}°</span>
                  </div>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={1}
                    value={Math.round(selectedLayer.rotationDeg ?? 0)}
                    onChange={(e) => updateLayer(selectedLayer.id, { rotationDeg: Number(e.target.value) })}
                    className="w-full accent-emerald-600 h-1.5"
                  />
                </div>
                {selectedLayer.role === 'screen_slot' ? (
                  <div className="flex items-center justify-between gap-2 pt-2">
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedLayer.glassSheen !== false}
                        onChange={(e) => updateLayer(selectedLayer.id, { glassSheen: e.target.checked })}
                        className="accent-cyan-600"
                      />
                      Reflet vitré
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        updateLayer(selectedLayer.id, {
                          perspectiveQuad: defaultQuadForBox(
                            selectedLayer.xPct,
                            selectedLayer.yPct,
                            selectedLayer.wPct,
                            selectedLayer.hPct
                          ),
                        })
                      }
                      className="px-2 py-1 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[10px] font-bold text-slate-700"
                    >
                      Réinitialiser 4 coins
                    </button>
                  </div>
                ) : (
                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      onClick={() => updateLayer(selectedLayer.id, { rotationDeg: 0 })}
                      className="px-2 py-1 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[10px] font-bold text-slate-700"
                    >
                      Remettre à 0°
                    </button>
                  </div>
                )}
              </div>

              {selectedLayer.role === 'object_slot' && selectedLayer.assetDataUrl && (
                <div className="pt-2 border-t border-slate-200 space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-bold text-slate-600 flex items-center gap-1 mr-1">
                      <Scissors className="w-3 h-3 text-slate-500" />
                      Diviser l’objet :
                    </span>
                    <button
                      type="button"
                      disabled={wandBusy}
                      onClick={() => handleQuickSplitSelected('vertical')}
                      className="px-2 py-1 rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 text-[10px] font-bold text-slate-800"
                    >
                      Gauche / Droite
                    </button>
                    <button
                      type="button"
                      disabled={wandBusy}
                      onClick={() => handleQuickSplitSelected('horizontal')}
                      className="px-2 py-1 rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 text-[10px] font-bold text-slate-800"
                    >
                      Haut / Bas
                    </button>
                    <button
                      type="button"
                      disabled={wandBusy}
                      onClick={() => {
                        setSplitAnchor(null);
                        setToolMode(toolMode === 'split_cut' ? 'select' : 'split_cut');
                      }}
                      className={`px-2 py-1 rounded-md border text-[10px] font-bold transition ${
                        toolMode === 'split_cut'
                          ? 'border-rose-500 bg-rose-500 text-white'
                          : 'border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800'
                      }`}
                    >
                      {toolMode === 'split_cut' ? 'Annuler coupe libre' : 'Couper par ligne (2 clics)'}
                    </button>
                  </div>

                  {sceneMeta.layers.some(
                    (l) => l.id !== selectedLayer.id && l.role === 'object_slot' && Boolean(l.assetDataUrl)
                  ) && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[10px] font-bold text-slate-600 flex items-center gap-1">
                        <Layers className="w-3 h-3 text-slate-500" />
                        Fusionner avec :
                      </span>
                      <select
                        value={mergeTargetId}
                        onChange={(e) => setMergeTargetId(e.target.value)}
                        className="flex-1 min-w-[140px] h-7 rounded-lg border border-slate-300 px-2 text-[11px] bg-white"
                      >
                        <option value="">Choisir un autre objet…</option>
                        {sceneMeta.layers
                          .filter(
                            (l) =>
                              l.id !== selectedLayer.id && l.role === 'object_slot' && Boolean(l.assetDataUrl)
                          )
                          .map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.label}
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        disabled={!mergeTargetId || wandBusy}
                        onClick={handleMergeSelectedWithTarget}
                        className="px-2.5 h-7 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-[11px] font-bold whitespace-nowrap"
                      >
                        Fusionner
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
