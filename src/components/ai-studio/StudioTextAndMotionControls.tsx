import { useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ChevronDown,
  ChevronUp,
  Palette,
  RotateCcw,
  Sparkles,
  Type,
} from 'lucide-react';
import {
  DEFAULT_STUDIO_LAYER_POSITIONS,
  DEFAULT_STUDIO_TEXT_STYLE,
  MOTION_TEXT_EFFECTS,
  TEXT_FONT_OPTIONS,
  type MotionTextEffectId,
  type StudioLayerPositions,
  type StudioTextStyleConfig,
} from '../../lib/studioMotionCatalog.ts';

interface StudioTextAndMotionControlsProps {
  textStyle: StudioTextStyleConfig;
  onChangeTextStyle: (next: StudioTextStyleConfig) => void;
  layerPositions: StudioLayerPositions;
  onChangeLayerPositions: (next: StudioLayerPositions) => void;
  motionText?: MotionTextEffectId;
  onChangeMotionText?: (next: MotionTextEffectId) => void;
  defaultOpen?: boolean;
  showAnimationPicker?: boolean;
  showPositionControls?: boolean;
  contextLabel?: string;
}

export function StudioTextAndMotionControls({
  textStyle,
  onChangeTextStyle,
  layerPositions,
  onChangeLayerPositions,
  motionText = 'stagger_pro',
  onChangeMotionText,
  defaultOpen = false,
  showAnimationPicker = true,
  showPositionControls = true,
  contextLabel = 'Style des textes, contours, couleurs & animations',
}: StudioTextAndMotionControlsProps) {
  const [open, setOpen] = useState(defaultOpen);

  const patchStyle = (patch: Partial<StudioTextStyleConfig>) => {
    onChangeTextStyle({ ...textStyle, ...patch });
  };

  const hasCustomPositions =
    layerPositions.headerOffsetX !== 0 ||
    layerPositions.headerOffsetY !== 0 ||
    layerPositions.titleOffsetX !== 0 ||
    layerPositions.titleOffsetY !== 0 ||
    layerPositions.priceOffsetX !== 0 ||
    layerPositions.priceOffsetY !== 0 ||
    layerPositions.ctaOffsetX !== 0 ||
    layerPositions.ctaOffsetY !== 0 ||
    layerPositions.titleScale !== 1 ||
    layerPositions.priceScale !== 1 ||
    layerPositions.ctaScale !== 1;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-800/40 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Type className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100 truncate">
            {contextLabel}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {textStyle.strokeWidth > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[9px] font-bold">
              Contour {textStyle.strokeWidth}px
            </span>
          )}
          {open ? (
            <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
          )}
        </div>
      </button>

      {open && (
        <div className="p-3 pt-2 border-t border-slate-200/80 dark:border-slate-700/70 space-y-3">
          {/* Font, Alignment, Uppercase & Size */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                Police de caractères
              </label>
              <select
                value={textStyle.fontFamily}
                onChange={(e) => patchStyle({ fontFamily: e.target.value as StudioTextStyleConfig['fontFamily'] })}
                className="w-full h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-[11px] font-semibold"
              >
                {TEXT_FONT_OPTIONS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                Alignement &amp; Casse
              </label>
              <div className="flex items-center gap-1">
                {(['left', 'center', 'right'] as const).map((al) => (
                  <button
                    key={al}
                    type="button"
                    onClick={() => patchStyle({ textAlign: al })}
                    className={`flex-1 h-8 rounded-lg border flex items-center justify-center transition-colors ${
                      textStyle.textAlign === al
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                    }`}
                    title={al === 'left' ? 'Aligner à gauche' : al === 'center' ? 'Centrer' : 'Aligner à droite'}
                  >
                    {al === 'left' ? (
                      <AlignLeft className="w-3.5 h-3.5" />
                    ) : al === 'center' ? (
                      <AlignCenter className="w-3.5 h-3.5" />
                    ) : (
                      <AlignRight className="w-3.5 h-3.5" />
                    )}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => patchStyle({ uppercaseHeadline: !textStyle.uppercaseHeadline })}
                  className={`px-2.5 h-8 rounded-lg border text-[10px] font-black transition-colors ${
                    textStyle.uppercaseHeadline
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
                  }`}
                  title="Mettre le titre en MAJUSCULES"
                >
                  AA
                </button>
              </div>
            </div>
          </div>

          {/* Title Size + Contour Width */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="flex justify-between text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                <span>Taille des Titres</span>
                <span className="font-mono text-emerald-700 dark:text-emerald-400">
                  {Math.round(textStyle.titleSizeScale * 100)}%
                </span>
              </label>
              <input
                type="range"
                min={70}
                max={160}
                step={5}
                value={Math.round(textStyle.titleSizeScale * 100)}
                onChange={(e) => patchStyle({ titleSizeScale: Number(e.target.value) / 100 })}
                className="w-full accent-emerald-600"
              />
            </div>

            <div>
              <label className="flex justify-between text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                <span>Épaisseur Contour</span>
                <span className="font-mono text-emerald-700 dark:text-emerald-400">
                  {textStyle.strokeWidth}px
                </span>
              </label>
              <input
                type="range"
                min={0}
                max={6}
                step={0.5}
                value={textStyle.strokeWidth}
                onChange={(e) => patchStyle({ strokeWidth: Number(e.target.value) })}
                className="w-full accent-emerald-600"
              />
            </div>
          </div>

          {/* Colors: Titre, Sous-titre, Contour, Cartouche Fond */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <label className="flex items-center gap-1.5 p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold cursor-pointer">
              <input
                type="color"
                value={textStyle.headlineColor || '#ffffff'}
                onChange={(e) => patchStyle({ headlineColor: e.target.value })}
                className="w-5 h-5 rounded border-0 bg-transparent p-0 cursor-pointer shrink-0"
              />
              <span className="truncate">Titre</span>
            </label>

            <label className="flex items-center gap-1.5 p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold cursor-pointer">
              <input
                type="color"
                value={textStyle.subtitleColor || '#e2e8f0'}
                onChange={(e) => patchStyle({ subtitleColor: e.target.value })}
                className="w-5 h-5 rounded border-0 bg-transparent p-0 cursor-pointer shrink-0"
              />
              <span className="truncate">Sous-titre</span>
            </label>

            <label className="flex items-center gap-1.5 p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold cursor-pointer">
              <input
                type="color"
                value={textStyle.strokeColor}
                onChange={(e) =>
                  patchStyle({
                    strokeColor: e.target.value,
                    strokeWidth: textStyle.strokeWidth === 0 ? 2 : textStyle.strokeWidth,
                  })
                }
                className="w-5 h-5 rounded border-0 bg-transparent p-0 cursor-pointer shrink-0"
              />
              <span className="truncate">Contour</span>
            </label>

            <label className="flex items-center gap-1.5 p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold cursor-pointer">
              <input
                type="color"
                value={textStyle.shadowColor}
                onChange={(e) => patchStyle({ shadowColor: e.target.value, shadowEnabled: true })}
                className="w-5 h-5 rounded border-0 bg-transparent p-0 cursor-pointer shrink-0"
              />
              <span className="truncate">Ombre</span>
            </label>
          </div>

          {/* Element Colors (Badge / Prix / CTA) + Cartouche Fond */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center">
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1.5 p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold cursor-pointer shrink-0">
                <input
                  type="color"
                  value={textStyle.titleBgColor}
                  onChange={(e) =>
                    patchStyle({
                      titleBgColor: e.target.value,
                      titleBgOpacity: textStyle.titleBgOpacity === 0 ? 75 : textStyle.titleBgOpacity,
                    })
                  }
                  className="w-5 h-5 rounded border-0 bg-transparent p-0 cursor-pointer"
                />
                <span>Fond Titre</span>
              </label>
              <label className="flex-1 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                <div className="flex justify-between mb-0.5">
                  <span>Opacité fond</span>
                  <span className="font-mono">{textStyle.titleBgOpacity}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={95}
                  step={5}
                  value={textStyle.titleBgOpacity}
                  onChange={(e) => patchStyle({ titleBgOpacity: Number(e.target.value) })}
                  className="w-full accent-emerald-600"
                />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <label className="flex items-center gap-1 p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[9px] font-bold cursor-pointer">
                <input
                  type="color"
                  value={textStyle.badgeBgColor || '#10b981'}
                  onChange={(e) => patchStyle({ badgeBgColor: e.target.value })}
                  className="w-4 h-4 rounded border-0 bg-transparent p-0 cursor-pointer shrink-0"
                />
                <span className="truncate">Badge</span>
              </label>
              <label className="flex items-center gap-1 p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[9px] font-bold cursor-pointer">
                <input
                  type="color"
                  value={textStyle.priceBgColor || '#0f172a'}
                  onChange={(e) => patchStyle({ priceBgColor: e.target.value })}
                  className="w-4 h-4 rounded border-0 bg-transparent p-0 cursor-pointer shrink-0"
                />
                <span className="truncate">Prix</span>
              </label>
              <label className="flex items-center gap-1 p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[9px] font-bold cursor-pointer">
                <input
                  type="color"
                  value={textStyle.ctaBgColor || '#10b981'}
                  onChange={(e) => patchStyle({ ctaBgColor: e.target.value })}
                  className="w-4 h-4 rounded border-0 bg-transparent p-0 cursor-pointer shrink-0"
                />
                <span className="truncate">CTA</span>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={textStyle.shadowEnabled}
                onChange={(e) => patchStyle({ shadowEnabled: e.target.checked })}
                className="rounded border-slate-300 text-emerald-600"
              />
              Ombre portée cinéma
            </label>

            <div className="flex items-center gap-1.5">
              {showPositionControls && hasCustomPositions && (
                <button
                  type="button"
                  onClick={() => onChangeLayerPositions(DEFAULT_STUDIO_LAYER_POSITIONS)}
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[10px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  Recentrer textes
                </button>
              )}
              <button
                type="button"
                onClick={() => onChangeTextStyle(DEFAULT_STUDIO_TEXT_STYLE)}
                className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[10px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 flex items-center gap-1"
              >
                <Palette className="w-3 h-3" />
                Style par défaut
              </button>
            </div>
          </div>

          {/* Animation des Titres & Textes */}
          {showAnimationPicker && onChangeMotionText && (
            <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/70">
              <label className="flex items-center gap-1.5 text-[10px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                <Sparkles className="w-3 h-3 text-emerald-600" />
                Animation d’entrée &amp; mouvement des Titres / Prix / CTA
              </label>
              <select
                value={motionText}
                onChange={(e) => onChangeMotionText(e.target.value as MotionTextEffectId)}
                className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-[11px] font-semibold"
              >
                {MOTION_TEXT_EFFECTS.map((tx) => (
                  <option key={tx.id} value={tx.id}>
                    {tx.label} — {tx.desc}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
