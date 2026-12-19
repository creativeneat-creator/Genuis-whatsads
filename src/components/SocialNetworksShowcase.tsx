import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Globe,
  MessageCircle,
  Pause,
  Play,
  Radio,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatSmartMoney } from '../lib/formatters.ts';
import { useSiteConfig } from '../lib/siteConfig.ts';

export interface ChannelPricingRule {
  country_code: string;
  channel_type: string;
  billing_model: string;
  min_rate_minor: number;
  recommended_rate_minor: number;
  max_rate_minor: number;
  currency: string;
}

interface SocialNetworksShowcaseProps {
  rules?: ChannelPricingRule[];
  defaultCurrency?: string;
}

export function SocialNetworksShowcase({ rules: initialRules, defaultCurrency }: SocialNetworksShowcaseProps) {
  const { pricing } = useSiteConfig();
  const activeCurrency = defaultCurrency || pricing.currency || 'XOF';
  const [liveRules, setLiveRules] = useState<ChannelPricingRule[]>(initialRules || []);
  const [ytPricePer1000, setYtPricePer1000] = useState<{ pricePer1000ViewsMinor: number; subscriberPriceMinor: number; baseCurrency: string } | null>(null);

  useEffect(() => {
    if (initialRules && initialRules.length > 0) {
      setLiveRules(initialRules);
    }
    apiRequest<{
      rules: ChannelPricingRule[];
      youtubeConfig?: { pricePer1000ViewsMinor: number; subscriberPriceMinor: number; baseCurrency: string };
    }>(`/api/v1/reference/simulator-benchmarks?currency=${encodeURIComponent(activeCurrency)}`)
      .then((res) => {
        if ((!initialRules || initialRules.length === 0) && res.rules && res.rules.length > 0) {
          setLiveRules(res.rules);
        }
        if (res.youtubeConfig) {
          setYtPricePer1000(res.youtubeConfig);
        }
      })
      .catch(() => {});
  }, [initialRules, activeCurrency]);

  const resolvePrice = useCallback(
    (channelId: string, fallbackText: string) => {
      if (channelId === 'youtube' && ytPricePer1000) {
        return `${formatSmartMoney(ytPricePer1000.pricePer1000ViewsMinor, ytPricePer1000.baseCurrency)} / 1 000 vues YT (prorata)`;
      }

      if (!liveRules || liveRules.length === 0) return fallbackText;

      const alias =
        channelId === 'whatsapp_channels'
          ? 'whatsapp_channel'
          : channelId === 'web_media'
          ? 'web_partner'
          : channelId;

      const matchingAll = liveRules.filter(
        (r) => r.channel_type === alias || r.channel_type === channelId
      );
      const matchingInCurrency = matchingAll.filter(
        (r) => r.currency.toUpperCase() === activeCurrency.toUpperCase()
      );
      const matching = matchingInCurrency.length > 0 ? matchingInCurrency : [];

      if (matching.length === 0) return fallbackText;

      const cpv = matching.find((r) => r.billing_model.toLowerCase() === 'cpv');
      const cpc = matching.find((r) => r.billing_model.toLowerCase() === 'cpc');
      const cpd = matching.find((r) => r.billing_model.toLowerCase() === 'cpd');
      const cpm = matching.find((r) => r.billing_model.toLowerCase() === 'cpm');
      const curr = cpv?.currency || cpc?.currency || cpd?.currency || activeCurrency;

      if (channelId === 'whatsapp_status') {
        const cpvMinor = cpv ? cpv.min_rate_minor : pricing.minCpvMinor;
        const cpcMinor = cpc ? cpc.recommended_rate_minor || cpc.min_rate_minor : pricing.minCpcMinor;
        return `${formatSmartMoney(cpvMinor, curr)}/vue ou ${formatSmartMoney(cpcMinor, curr)}/clic`;
      }

      if (channelId === 'tiktok') {
        const cpvMinor = cpv ? cpv.min_rate_minor : pricing.minCpvMinor;
        const cpcMinor = cpc ? cpc.min_rate_minor : pricing.minCpcMinor;
        return `${formatSmartMoney(cpvMinor, curr)}/vue · ${formatSmartMoney(cpcMinor, curr)}/clic`;
      }

      if (channelId === 'youtube') {
        const cpa = matching.find((r) => r.billing_model.toLowerCase() === 'cpa');
        const cpvMinor = cpv ? cpv.min_rate_minor : pricing.minCpvMinor * 2;
        const cpaMinor = cpa ? cpa.min_rate_minor : pricing.minCpcMinor * 2;
        return `${formatSmartMoney(cpvMinor, curr)}/vue YT · ${formatSmartMoney(cpaMinor, curr)}/action`;
      }

      if (cpc && cpd) {
        return `${formatSmartMoney(cpc.min_rate_minor, curr)}/clic · ${formatSmartMoney(cpd.min_rate_minor, curr)}/j`;
      }

      if (cpc) {
        return `${formatSmartMoney(cpc.min_rate_minor, curr)}/clic`;
      }

      if (cpd) {
        return `${formatSmartMoney(cpd.min_rate_minor, curr)}/jour`;
      }

      if (cpm) {
        return `${formatSmartMoney(cpm.min_rate_minor, curr)}/1 000 vues`;
      }

      return formatSmartMoney(matching[0].min_rate_minor, curr);
    },
    [liveRules, activeCurrency, pricing.minCpvMinor, pricing.minCpcMinor, ytPricePer1000]
  );

  const networks = [
    {
      id: 'whatsapp_status',
      name: 'Statut WhatsApp',
      type: 'Diffusion éphémère 24h',
      icon: MessageCircle,
      color:
        'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800/60',
      badge: 'Le plus populaire',
      description:
        `Vos annonces visuelles et textuelles s’affichent directement sur les statuts WhatsApp de créateurs certifiés en CPV (dès ${pricing.formatted.minCpv}/vue), CPD (Par Jour) ou CPC/CPA.`,
      metrics: `Dès ${pricing.formatted.minPublisherNetCpv}/vue net vérifié`,
      cpcIndicatif: resolvePrice('whatsapp_status', `${pricing.formatted.minCpv}/vue ou ${pricing.formatted.minCpc}/clic`),
    },
    {
      id: 'whatsapp_channels',
      name: 'Chaînes WhatsApp',
      type: 'Message sponsorisé & épinglé',
      icon: Zap,
      color:
        'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-400 dark:border-teal-800/60',
      badge: 'Engagement élevé',
      description:
        'Diffusion ciblée au sein des chaînes d’information et de bons plans suivies par des communautés fidèles.',
      metrics: 'Audience abonnée vérifiée',
      cpcIndicatif: resolvePrice('whatsapp_channels', `${pricing.formatted.minCpc}/clic · ${pricing.formatted.minCpd}/j`),
    },
    {
      id: 'telegram',
      name: 'Canaux Telegram',
      type: 'Publication ciblée',
      icon: Radio,
      color: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-400 dark:border-sky-800/60',
      badge: 'International',
      description:
        'Idéal pour le ciblage thématique (tech, crypto, commerce, mode) avec validation de clic en temps réel.',
      metrics: 'Audience active instantanée',
      cpcIndicatif: resolvePrice('telegram', `${pricing.formatted.minCpc}/clic · ${pricing.formatted.minCpd}/j`),
    },
    {
      id: 'instagram',
      name: 'Stories Instagram',
      type: 'Visuel & swipe-up direct',
      icon: Sparkles,
      color:
        'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200 dark:bg-fuchsia-950/40 dark:text-fuchsia-400 dark:border-fuchsia-800/60',
      badge: 'Mode & Lifestyle',
      description:
        'Mise en valeur visuelle de vos produits auprès des influenceurs et créateurs de contenu de votre région.',
      metrics: 'Impact visuel maximal',
      cpcIndicatif: resolvePrice('instagram', `${pricing.formatted.minCpc}/clic · ${pricing.formatted.minCpd}/j`),
    },
    {
      id: 'facebook',
      name: 'Stories & Pages Facebook',
      type: 'Partage local & communautaire',
      icon: ShieldCheck,
      color:
        'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-400 dark:border-blue-800/60',
      badge: 'Grand public',
      description:
        'Diffusion sur des pages communautaires locales et des stories géolocalisées pour toucher les acheteurs de proximité.',
      metrics: 'Portée locale ciblée',
      cpcIndicatif: resolvePrice('facebook', `${pricing.formatted.minCpc}/clic · ${pricing.formatted.minCpd}/j`),
    },
    {
      id: 'tiktok',
      name: 'TikTok Vidéos & Créateurs',
      type: 'Vidéo virale · Lien en bio & QR',
      icon: Sparkles,
      renderCustomIcon: () => (
        <svg className="w-7 h-7" viewBox="0 0 32 32" aria-hidden="true">
          <rect x="1" y="1" width="30" height="30" rx="8" fill="#0F172A" />
          <path
            fill="#25F4EE"
            d="M19.8 8.2c.9 1.3 2.2 2.2 3.8 2.4v3c-1.4-.1-2.8-.6-3.9-1.4v6.3a5.5 5.5 0 1 1-4.8-5.4v3a2.5 2.5 0 1 0 1.8 2.4V7.5h3.1v.7Z"
            transform="translate(-0.7 -0.4)"
          />
          <path
            fill="#FE2C55"
            d="M19.8 8.2c.9 1.3 2.2 2.2 3.8 2.4v3c-1.4-.1-2.8-.6-3.9-1.4v6.3a5.5 5.5 0 1 1-4.8-5.4v3a2.5 2.5 0 1 0 1.8 2.4V7.5h3.1v.7Z"
            transform="translate(0.7 0.5)"
          />
          <path
            fill="#FFFFFF"
            d="M19.8 8.2c.9 1.3 2.2 2.2 3.8 2.4v3c-1.4-.1-2.8-.6-3.9-1.4v6.3a5.5 5.5 0 1 1-4.8-5.4v3a2.5 2.5 0 1 0 1.8 2.4V7.5h3.1v.7Z"
          />
        </svg>
      ),
      color:
        'bg-slate-950 text-white border-slate-800 dark:bg-slate-950 dark:text-white dark:border-slate-700',
      badge: 'Viralité & Découverte',
      description:
        'Vidéos courtes de créateurs avec lien personnel en bio, QR Code incrusté et facturation sécurisée au CPD (Par Jour), Forfait, CPV, CPC, CPL, CPA ou Hybride.',
      metrics: 'Portée organique 9:16',
      cpcIndicatif: resolvePrice('tiktok', `${pricing.formatted.minCpv}/vue · ${pricing.formatted.minCpc}/clic`),
    },
    {
      id: 'youtube',
      name: 'YouTube Vidéos & Chaînes',
      type: 'Vues ≥ 30s (CPV YT) & Actions 30j',
      icon: Play,
      renderCustomIcon: () => (
        <svg className="w-7 h-7" viewBox="0 0 32 32" aria-hidden="true">
          <rect x="1" y="5" width="30" height="22" rx="6.5" fill="#FF0000" />
          <path fill="#FFFFFF" d="M13 11.2v9.6l8.4-4.8-8.4-4.8Z" />
        </svg>
      ),
      color:
        'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-800/60',
      badge: 'Anti-Désabonnement 30j',
      description:
        'Boostez vos vidéos, Shorts et chaînes (vues ≥ 30s, abonnés, likes, commentaires). Le CPV YouTube mesure uniquement la vidéo YouTube (sans lien avec les vues Statut WhatsApp) et protège les abonnements 30 jours.',
      metrics: 'Preuves P1–P4 & Verrou 30j',
      cpcIndicatif: resolvePrice('youtube', `${formatSmartMoney(pricing.minCpvMinor * 2, pricing.currency)}/vue YT · ${formatSmartMoney(pricing.minCpcMinor * 2, pricing.currency)}/action`),
    },
    {
      id: 'web_media',
      name: 'Réseau Web & Médias',
      type: 'Bannières & articles sponsorisés',
      icon: Globe,
      color:
        'bg-slate-100 text-slate-800 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700',
      badge: 'Brand Safety & SHA-256',
      description: 'Sites d’actualités, blogs spécialisés et médias indépendants vérifiés avec filtrage anti-bot, anti-VPN/WebRTC et carte Geo-Matrix Pro.',
      metrics: 'Trafic web certifié & visibilité réelle',
      cpcIndicatif: resolvePrice('web_media', `${pricing.formatted.minCpc}/clic · ${pricing.formatted.minCpd}/j`),
    },
  ];

  // Mobile-only horizontal carousel state & smooth R->L infinite loop
  const mobileContainerRef = useRef<HTMLDivElement>(null);
  const mobileTrackRef = useRef<HTMLDivElement>(null);
  const floatScrollRef = useRef(0);
  const manualCooldownUntilRef = useRef(0);
  const isTouchingRef = useRef(false);

  const [isPaused, setIsPaused] = useState(false);
  const [activeMobileIdx, setActiveMobileIdx] = useState(0);

  const loopNetworks = [
    ...networks.map((net) => ({ ...net, loopKey: `a-${net.id}` })),
    ...networks.map((net) => ({ ...net, loopKey: `b-${net.id}` })),
  ];

  const handleMobileScrollSync = useCallback(() => {
    const el = mobileContainerRef.current;
    const track = mobileTrackRef.current;
    if (!el || !track) return;

    const halfWidth = track.scrollWidth / 2;
    if (halfWidth <= 0) return;

    if (Math.abs(el.scrollLeft - floatScrollRef.current) > 2) {
      floatScrollRef.current = el.scrollLeft;
    }

    if (el.scrollLeft >= halfWidth) {
      const wrapped = el.scrollLeft - halfWidth;
      el.scrollLeft = wrapped;
      floatScrollRef.current = wrapped;
    }

    const cardWidth = halfWidth / networks.length;
    if (cardWidth > 0) {
      const normalized = ((el.scrollLeft % halfWidth) + halfWidth) % halfWidth;
      const nextIdx = Math.round(normalized / cardWidth) % networks.length;
      setActiveMobileIdx(nextIdx);
    }
  }, [networks.length]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;

    let rafId = 0;
    let lastTime = performance.now();
    const SPEED_PX_PER_SEC = 36;

    const tick = (now: number) => {
      const dt = Math.min(now - lastTime, 64);
      lastTime = now;

      const el = mobileContainerRef.current;
      const track = mobileTrackRef.current;

      if (
        el &&
        track &&
        !isPaused &&
        !isTouchingRef.current &&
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
  }, [isPaused]);

  const stepMobileCarousel = (direction: 'left' | 'right') => {
    const el = mobileContainerRef.current;
    const track = mobileTrackRef.current;
    if (!el || !track) return;

    manualCooldownUntilRef.current = performance.now() + 4000;
    const halfWidth = track.scrollWidth / 2;
    const cardWidth = halfWidth > 0 ? halfWidth / networks.length : 300;
    const step = Math.max(240, Math.round(cardWidth));

    if (direction === 'left') {
      if (halfWidth > 0 && el.scrollLeft < step) {
        const jumped = el.scrollLeft + halfWidth;
        el.scrollLeft = jumped;
        floatScrollRef.current = jumped;
      }
      el.scrollBy({ left: -step, behavior: 'smooth' });
    } else {
      el.scrollBy({ left: step, behavior: 'smooth' });
    }
  };

  const jumpToMobileIndex = (idx: number) => {
    const el = mobileContainerRef.current;
    const track = mobileTrackRef.current;
    if (!el || !track) return;

    manualCooldownUntilRef.current = performance.now() + 4500;
    const halfWidth = track.scrollWidth / 2;
    const cardWidth = halfWidth > 0 ? halfWidth / networks.length : 300;
    const targetLeft = idx * cardWidth;
    floatScrollRef.current = targetLeft;
    setActiveMobileIdx(idx);
    el.scrollTo({ left: targetLeft, behavior: 'smooth' });
  };

  const renderCard = (net: (typeof networks)[number] & { renderCustomIcon?: () => ReactNode }, key: string, extraClass = '') => {
    const Icon = net.icon;
    return (
      <div
        key={key}
        className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 shadow-xs hover:border-emerald-500 dark:hover:border-emerald-500 transition-all flex flex-col justify-between gap-4 group ${extraClass}`}
      >
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className={`w-12 h-12 rounded-2xl border flex items-center justify-center shrink-0 overflow-hidden ${net.color}`}>
              {net.renderCustomIcon ? net.renderCustomIcon() : <Icon className="w-6 h-6" />}
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-bold">
              {net.badge}
            </span>
          </div>

          <div className="space-y-1">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
              {net.name}
            </h3>
            <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">{net.type}</div>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{net.description}</p>
        </div>

        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs font-mono font-bold">
          <span className="text-slate-500 dark:text-slate-400">{net.metrics}</span>
          <span className="text-emerald-700 dark:text-emerald-400">Dès {net.cpcIndicatif}</span>
        </div>
      </div>
    );
  };

  return (
    <section id="reseaux" className="max-w-7xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
      <div className="space-y-6">
        <div className="text-center max-w-3xl mx-auto space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-400/30 text-emerald-700 dark:text-emerald-400 text-xs font-bold">
            <Radio className="w-3.5 h-3.5 animate-pulse" />
            <span>Écosystème de diffusion multi-plateforme</span>
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Où vos publicités sont-elles diffusées ?
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            WhatsAds connecte vos campagnes par matching méritocratique (sans enchères RTB opaques) dès {pricing.formatted.minCpv}/vue ou au Coût par Jour (CPD) sur WhatsApp, TikTok, YouTube, Telegram, Facebook, Instagram et Web.
          </p>
        </div>

        {/* Mobile Only (< md): Modern Sleek Horizontal Auto-Scrolling & Touch Carousel (Right → Left) */}
        <div className="md:hidden space-y-3">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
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
              <span>{isPaused ? 'En pause · Glissez librement' : 'Défilement fluide · Glissez ou touchez'}</span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsPaused((prev) => !prev)}
                aria-label={isPaused ? 'Reprendre le défilement automatique' : 'Mettre en pause le défilement'}
                className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-emerald-400 inline-flex items-center justify-center transition-all active:scale-95"
              >
                {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => stepMobileCarousel('left')}
                aria-label="Plateforme précédente"
                className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-emerald-400 inline-flex items-center justify-center transition-all active:scale-95"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => stepMobileCarousel('right')}
                aria-label="Plateforme suivante"
                className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-emerald-400 inline-flex items-center justify-center transition-all active:scale-95"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="relative -mx-4 px-4">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 w-6 bg-gradient-to-r from-slate-50 dark:from-[#090d16] to-transparent z-10"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-slate-50 dark:from-[#090d16] to-transparent z-10"
            />

            <div
              ref={mobileContainerRef}
              onScroll={handleMobileScrollSync}
              onTouchStart={() => {
                isTouchingRef.current = true;
                manualCooldownUntilRef.current = performance.now() + 4000;
              }}
              onTouchEnd={() => {
                isTouchingRef.current = false;
                manualCooldownUntilRef.current = performance.now() + 3500;
              }}
              onWheel={() => {
                manualCooldownUntilRef.current = performance.now() + 3500;
              }}
              className="no-scrollbar overflow-x-auto py-1.5 select-none"
            >
              <div ref={mobileTrackRef} className="flex items-stretch gap-3.5 w-max px-1">
                {loopNetworks.map((net) =>
                  renderCard(net, net.loopKey, 'w-[80vw] max-w-[310px] shrink-0 h-auto')
                )}
              </div>
            </div>
          </div>

          {/* Interactive Progress Indicator Dots */}
          <div className="flex items-center justify-center gap-1.5 pt-0.5">
            {networks.map((net, idx) => (
              <button
                key={net.id}
                type="button"
                onClick={() => jumpToMobileIndex(idx)}
                aria-label={`Afficher ${net.name}`}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  activeMobileIdx === idx
                    ? 'w-6 bg-emerald-500'
                    : 'w-1.5 bg-slate-300 dark:bg-slate-700 hover:bg-emerald-400/60'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Tablet & Desktop (>= md): Balanced 4x2 Grid (8 networks) */}
        <div className="hidden md:grid md:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
          {networks.map((net) => renderCard(net, net.id))}
        </div>
      </div>
    </section>
  );
}
