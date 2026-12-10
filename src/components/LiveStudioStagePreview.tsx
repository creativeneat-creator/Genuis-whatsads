import { Sparkles } from 'lucide-react';
import type { StudioColorPalette } from './StudioColorCustomizer.tsx';
import { useAuthorizedMediaSrc } from './ai-studio/StudioProtectedMedia.tsx';

export type CatalogLayoutStyle =
  | 'grid_glass'
  | 'editorial_magazine'
  | 'luxe_showcase'
  | 'bento_modern'
  | 'service_menu'
  | 'promo_mosaic';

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
}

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
}: LiveStudioStagePreviewProps) {
  const authorizedProductSrc = useAuthorizedMediaSrc(productImageBase64);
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
      ? 'aspect-video max-w-[500px] w-full'
      : 'aspect-[9/16] max-h-[460px] w-auto max-w-[270px]';

  const itemsToShow = catalogItems.slice(0, 6);

  return (
    <div
      className="w-full flex flex-col items-center justify-center gap-3 p-1 select-none"
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      <div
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
              className="absolute inset-0 w-full h-full object-cover opacity-55 pointer-events-none select-none"
            />
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                background: `linear-gradient(180deg, ${colors.primaryColor}b8 0%, ${colors.primaryColor}55 48%, ${colors.secondaryColor}e0 100%)`,
              }}
            />
          </>
        )}

        {/* Ambient Studio Glow */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: `radial-gradient(circle at 50% 30%, ${colors.accentColor}2e 0%, transparent 60%)`,
          }}
        />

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
            {hasActiveAsset
              ? 'Filigrane actif · Téléchargement 1x après publication'
              : 'Maquette Live (non générée) · Cliquez sur « Générer l’aperçu HD » ci-dessous'}
          </span>
        </div>

        {mode === 'catalog' ? (
          <div className="relative z-10 flex-1 flex flex-col justify-between p-3 sm:p-3.5 gap-2 overflow-hidden">
            {/* Catalog Top Header */}
            {!hideTextOverlay && (
              <div className="space-y-1 text-center shrink-0">
                <div className="flex items-center justify-between gap-2">
                  {brandName ? (
                    <span
                      className="text-[9px] font-black uppercase tracking-widest truncate"
                      style={{ color: colors.accentColor }}
                    >
                      {brandName}
                    </span>
                  ) : (
                    <span
                      className="text-[9px] font-black uppercase tracking-widest"
                      style={{ color: colors.accentColor }}
                    >
                      SÉLECTION CATALOGUE
                    </span>
                  )}
                  <span
                    className="px-1.5 py-0.5 rounded text-[8px] font-extrabold uppercase shrink-0"
                    style={{ backgroundColor: colors.cardColor, color: colors.accentColor, border: `1px solid ${colors.accentColor}66` }}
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
                  className="text-xs sm:text-sm font-extrabold leading-tight line-clamp-1"
                  style={{ color: colors.textColor }}
                >
                  {headline || 'Collection Produits & Services'}
                </div>
                {subtitle?.trim() && (
                  <div
                    className="text-[10px] font-medium leading-tight line-clamp-1 opacity-85"
                    style={{ color: colors.textColor }}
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
              <div className="shrink-0 pt-1 flex items-center justify-between gap-2">
                <div
                  className="flex-1 text-center py-2 px-3 rounded-xl text-[10px] font-extrabold shadow-md truncate"
                  style={{
                    backgroundColor: colors.ctaBgColor,
                    color: colors.ctaTextColor,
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
          <div className="relative z-10 flex-1 flex flex-col justify-between px-4 pt-3.5 pb-6 gap-2">
            {!hideTextOverlay && (
              <div className="flex items-center justify-between gap-2">
                {badgeText ? (
                  <span
                    className="px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider shadow-sm truncate"
                    style={{
                      backgroundColor: colors.cardColor,
                      color: colors.accentColor,
                      border: `1.5px solid ${colors.accentColor}`,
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
                    style={{ color: colors.textColor }}
                  >
                    {brandName}
                  </span>
                )}
              </div>
            )}

            {/* Center Stage Product or Abstract Pedestal */}
            <div className="flex-1 flex flex-col items-center justify-center min-h-0 py-1 gap-1.5 relative">
              {isVideoTab && (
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
              )}
              {authorizedProductSrc ? (
                <img
                  src={authorizedProductSrc}
                  alt="Aperçu produit"
                  className={`max-h-full max-w-full object-contain drop-shadow-2xl rounded-xl ${motionStageClass}`}
                />
              ) : (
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
              )}
            </div>

            {!hideTextOverlay && (
              <div className="space-y-1.5 text-center pb-0.5">
                {priceTag && (
                  <div
                    className="inline-block px-3 py-1 rounded-xl font-mono font-black text-xs shadow-sm"
                    style={{
                      backgroundColor: colors.cardColor,
                      color: colors.accentColor,
                      border: `1.5px solid ${colors.accentColor}`,
                    }}
                  >
                    {priceTag}
                  </div>
                )}
                <div
                  className="text-sm font-extrabold leading-tight line-clamp-2 drop-shadow-xs"
                  style={{ color: colors.textColor }}
                >
                  {headline || 'Votre titre publicitaire ici'}
                </div>
                {subtitle?.trim() && (
                  <div
                    className="text-[10px] font-medium leading-tight line-clamp-1 opacity-85"
                    style={{ color: colors.textColor }}
                  >
                    {subtitle.trim()}
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <div
                    className="flex-1 py-2 px-3 rounded-xl text-[11px] font-extrabold shadow-md truncate text-center"
                    style={{
                      backgroundColor: colors.ctaBgColor,
                      color: colors.ctaTextColor,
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
        )}
      </div>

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
