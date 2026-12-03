import { useCallback, useEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play, Sparkles } from 'lucide-react';
import type { MarketplacePublisher } from '../types/whatsads.ts';
import { PublisherCard } from './PublisherMarketplaceCard.tsx';

interface PublisherCarouselProps {
  publishers: MarketplacePublisher[];
  locale?: string;
  onSelect: (publisher: MarketplacePublisher) => void;
  onJoinCreator: () => void;
}

export function PublisherCarousel({
  publishers,
  locale = 'fr-FR',
  onSelect,
  onJoinCreator,
}: PublisherCarouselProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  const [isPaused, setIsPaused] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const floatScrollRef = useRef(0);
  const manualCooldownUntilRef = useRef(0);
  const dragStartXRef = useRef(0);
  const dragStartScrollLeftRef = useRef(0);
  const dragMovedRef = useRef(false);
  const suppressClickRef = useRef(false);

  // Build base slides from filtered publishers (add 1 real CTA card only when 1 publisher is shown so the track can glide smoothly)
  const baseItems: Array<{ key: string; node: ReactNode }> = publishers.map((pub) => ({
    key: pub.id,
    node: <PublisherCard publisher={pub} locale={locale} onSelect={onSelect} />,
  }));

  if (baseItems.length === 1) {
    baseItems.push({
      key: 'creator-cta-card',
      node: (
        <div className="h-full bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950 text-white border border-slate-800 hover:border-emerald-500/70 rounded-2xl p-5 flex flex-col justify-between gap-4 shadow-sm hover:shadow-lg hover:-translate-y-0.5 transition-all duration-300">
          <div className="space-y-3">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[11px] font-bold">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Rejoindre la vitrine publique</span>
            </div>
            <h3 className="font-display text-base sm:text-lg font-extrabold tracking-tight text-white leading-snug">
              Monétisez vos statuts WhatsApp, chaînes &amp; réseaux
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Inscrivez vos canaux en 2 minutes, fixez vos créneaux de diffusion et encaissez vos gains validés sans jamais exporter vos contacts.
            </p>
          </div>
          <button
            type="button"
            onClick={onJoinCreator}
            className="w-full min-h-[42px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <span>Inscrire mon canal</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      ),
    });
  }

  // Guarantee each half-track spans wider than max-w-7xl (1280px) so infinite scroll never stalls before halfWidth
  const unitRepeat = baseItems.length >= 5 ? 1 : Math.ceil(5 / Math.max(1, baseItems.length));
  const unitItems = Array.from({ length: unitRepeat }, (_, repIdx) =>
    baseItems.map((item) => ({ ...item, unitKey: `u${repIdx}-${item.key}` }))
  ).flat();

  // Seamless infinite right-to-left loop by duplicating the unit track
  const loopItems =
    baseItems.length >= 2
      ? [
          ...unitItems.map((item) => ({ ...item, loopKey: `a-${item.unitKey}` })),
          ...unitItems.map((item) => ({ ...item, loopKey: `b-${item.unitKey}` })),
        ]
      : baseItems.map((item) => ({ ...item, loopKey: `single-${item.key}` }));

  // Sync float accumulator if user scrolls manually via touch, wheel or trackpad
  const handleScrollSync = useCallback(() => {
    const el = containerRef.current;
    const track = trackRef.current;
    if (!el || !track) return;

    if (Math.abs(el.scrollLeft - floatScrollRef.current) > 2) {
      floatScrollRef.current = el.scrollLeft;
    }

    if (baseItems.length >= 2) {
      const halfWidth = track.scrollWidth / 2;
      if (halfWidth > 0 && el.scrollLeft >= halfWidth) {
        const wrapped = el.scrollLeft - halfWidth;
        el.scrollLeft = wrapped;
        floatScrollRef.current = wrapped;
      }
    }
  }, [baseItems.length]);

  const publishersKey = publishers.map((p) => p.id).join('|');
  useEffect(() => {
    floatScrollRef.current = 0;
    if (containerRef.current) {
      containerRef.current.scrollLeft = 0;
    }
  }, [publishersKey]);

  // Continuous silky right-to-left auto-scroll using requestAnimationFrame
  useEffect(() => {
    if (baseItems.length < 2) return;
    if (typeof window === 'undefined') return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;

    let rafId = 0;
    let lastTime = performance.now();
    const SPEED_PX_PER_SEC = 42;

    const tick = (now: number) => {
      const dt = Math.min(now - lastTime, 64);
      lastTime = now;

      const el = containerRef.current;
      const track = trackRef.current;

      if (
        el &&
        track &&
        !isPaused &&
        !isHovered &&
        !isDragging &&
        now >= manualCooldownUntilRef.current &&
        el.scrollWidth > el.clientWidth + 4
      ) {
        const halfWidth = track.scrollWidth / 2;
        if (halfWidth > 0) {
          floatScrollRef.current += (dt / 1000) * SPEED_PX_PER_SEC;
          if (floatScrollRef.current >= halfWidth) {
            floatScrollRef.current -= halfWidth;
          }
          el.scrollLeft = floatScrollRef.current;
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [baseItems.length, isPaused, isHovered, isDragging]);

  const stepCarousel = (direction: 'left' | 'right') => {
    const el = containerRef.current;
    const track = trackRef.current;
    if (!el || !track) return;

    manualCooldownUntilRef.current = performance.now() + 4000;
    const step = Math.min(380, Math.max(280, Math.round(el.clientWidth * 0.78)));
    const halfWidth = track.scrollWidth / 2;

    if (direction === 'left') {
      if (baseItems.length >= 2 && halfWidth > 0 && el.scrollLeft < step) {
        const jumped = el.scrollLeft + halfWidth;
        el.scrollLeft = jumped;
        floatScrollRef.current = jumped;
      }
      el.scrollBy({ left: -step, behavior: 'smooth' });
    } else {
      el.scrollBy({ left: step, behavior: 'smooth' });
    }
  };

  const handleMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
    const el = containerRef.current;
    if (!el || e.button !== 0) return;
    setIsDragging(true);
    dragMovedRef.current = false;
    dragStartXRef.current = e.pageX;
    dragStartScrollLeftRef.current = el.scrollLeft;
    manualCooldownUntilRef.current = performance.now() + 3500;
  };

  const handleMouseMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    const el = containerRef.current;
    if (!isDragging || !el) return;
    const dx = e.pageX - dragStartXRef.current;
    if (Math.abs(dx) > 6) {
      dragMovedRef.current = true;
    }
    if (dragMovedRef.current) {
      e.preventDefault();
      const nextScroll = dragStartScrollLeftRef.current - dx;
      el.scrollLeft = nextScroll;
      floatScrollRef.current = nextScroll;
    }
  };

  const handleMouseUpOrLeave = () => {
    if (!isDragging) return;
    if (dragMovedRef.current) {
      suppressClickRef.current = true;
      setTimeout(() => {
        suppressClickRef.current = false;
      }, 120);
    }
    setIsDragging(false);
    manualCooldownUntilRef.current = performance.now() + 3000;
  };

  return (
    <div
      className="space-y-3"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => {
        setIsHovered(false);
        handleMouseUpOrLeave();
      }}
    >
      {/* Sleek Carousel Status & Manual Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 text-[11px] font-medium text-slate-600">
          <span className="relative flex h-2 w-2">
            {!isPaused && (
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            )}
            <span
              className={`relative inline-flex rounded-full h-2 w-2 ${
                isPaused ? 'bg-slate-400' : 'bg-emerald-500'
              }`}
            />
          </span>
          <span>
            {isPaused
              ? 'Défilement en pause · Glissez manuellement'
              : 'Défilement fluide droite → gauche · Glissez ou cliquez'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setIsPaused((prev) => !prev)}
            aria-label={isPaused ? 'Reprendre le défilement automatique' : 'Mettre en pause le défilement'}
            className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg border border-slate-200 bg-white hover:border-emerald-400 hover:text-emerald-700 text-[11px] font-semibold text-slate-700 transition-colors"
          >
            {isPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
            <span className="hidden sm:inline">{isPaused ? 'Reprendre' : 'Pause'}</span>
          </button>
          <button
            type="button"
            onClick={() => stepCarousel('left')}
            aria-label="Éditeur précédent"
            className="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-700 text-slate-700 inline-flex items-center justify-center transition-all active:scale-95"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => stepCarousel('right')}
            aria-label="Éditeur suivant"
            className="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-700 text-slate-700 inline-flex items-center justify-center transition-all active:scale-95"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Horizontal Animated & Manually Scrollable Carousel Track */}
      <div className="relative">
        {/* Soft gradient edge masks on tablet/desktop */}
        <div
          aria-hidden="true"
          className="hidden sm:block pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-[#f8fafc] to-transparent z-10"
        />
        <div
          aria-hidden="true"
          className="hidden sm:block pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-[#f8fafc] to-transparent z-10"
        />

        <div
          ref={containerRef}
          onScroll={handleScrollSync}
          onTouchStart={() => {
            manualCooldownUntilRef.current = performance.now() + 4000;
          }}
          onWheel={() => {
            manualCooldownUntilRef.current = performance.now() + 3500;
          }}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUpOrLeave}
          onClickCapture={(e) => {
            if (suppressClickRef.current) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
          className={`no-scrollbar overflow-x-auto py-1.5 select-none ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <div ref={trackRef} className="flex items-stretch gap-4 w-max px-0.5 sm:px-2">
            {loopItems.map((item) => (
              <div
                key={item.loopKey}
                className="w-[84vw] max-w-[335px] sm:w-[355px] sm:max-w-none lg:w-[385px] shrink-0"
              >
                {item.node}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
