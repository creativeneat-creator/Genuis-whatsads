import { useId, type ReactElement } from 'react';
import { Eye, Film, Music2, Sparkles, Wand2 } from 'lucide-react';
import type { StudioProMotionConfig } from '../lib/studioMotionCatalog.ts';

export interface AnimatedTemplateItem {
  id: string;
  title: string;
  category: string;
  categoryLabel: string;
  offerType?: 'product' | 'service' | 'both';
  backdropStyle?: string;
  eventType: string;
  eventLabel: string;
  channelScope: string;
  aspectRatio: '9:16' | '1:1' | '16:9';
  motionPreset:
    | 'ken_burns_zoom'
    | 'parallax_float'
    | 'promo_pulse'
    | 'luxury_drift'
    | 'slide_reveal'
    | 'before_after_split';
  transitionStyle: string;
  primaryColor: string;
  accentColor: string;
  badgeText: string;
  ctaLabel: string;
  promptSkeleton: string;
  recommendedMood: string;
  isCommunityRemix: boolean;
  isAdminCurated?: boolean;
  motionConfig?: StudioProMotionConfig | null;
  remixCount: number;
}

interface AnimatedTemplatePreviewProps<T extends AnimatedTemplateItem = AnimatedTemplateItem> {
  template: T;
  size?: 'card' | 'stage';
  isSelected?: boolean;
  isPreviewing?: boolean;
  onPreview?: (template: T) => void;
  onCustomize?: (template: T) => void;
}

const MOTION_LABELS: Record<AnimatedTemplateItem['motionPreset'], string> = {
  ken_burns_zoom: 'Zoom Cinéma',
  parallax_float: 'Parallaxe 2.5D',
  promo_pulse: 'Pulse Flash',
  luxury_drift: 'Glissement Luxe',
  slide_reveal: 'Panoramique',
  before_after_split: 'Avant / Après',
};

function renderCategorySceneSvg(
  category: string,
  primaryColor: string,
  accentColor: string,
  mutedBefore?: boolean,
  svgIdPrefix = 'wa'
): ReactElement {
  const accent = mutedBefore ? '#94a3b8' : accentColor;
  const glowOpacity = mutedBefore ? 0.12 : 0.42;

  switch (category) {
    case 'beaute':
      return (
        <svg viewBox="0 0 180 180" className="w-full h-full drop-shadow-xl">
          <defs>
            <linearGradient id={`bg-${svgIdPrefix}-${category}-${mutedBefore ? 'b' : 'a'}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={accent} stopOpacity="0.95" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0.35" />
            </linearGradient>
          </defs>
          <ellipse cx="90" cy="144" rx="52" ry="12" fill="#000000" fillOpacity="0.45" />
          <ellipse cx="90" cy="140" rx="46" ry="9" fill={accent} fillOpacity={glowOpacity} />
          {/* Luxury Serum Bottle */}
          <rect x="64" y="68" width="52" height="68" rx="12" fill={`url(#bg-${svgIdPrefix}-${category}-${mutedBefore ? 'b' : 'a'})`} stroke="#ffffff" strokeOpacity="0.5" strokeWidth="1.5" />
          <rect x="70" y="84" width="40" height="36" rx="4" fill={primaryColor} fillOpacity="0.92" />
          <line x1="77" y1="97" x2="103" y2="97" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="82" y1="106" x2="98" y2="106" stroke={accent} strokeWidth="2" strokeLinecap="round" />
          <rect x="78" y="54" width="24" height="14" rx="3" fill="#e2e8f0" />
          <rect x="85" y="34" width="10" height="20" rx="4" fill="#f8fafc" />
          <circle cx="132" cy="56" r="5" fill={accent} fillOpacity="0.7" />
          <circle cx="46" cy="78" r="3.5" fill="#ffffff" fillOpacity="0.6" />
        </svg>
      );

    case 'restaurant':
      return (
        <svg viewBox="0 0 180 180" className="w-full h-full drop-shadow-xl">
          <ellipse cx="90" cy="142" rx="58" ry="13" fill="#000000" fillOpacity="0.48" />
          {/* Gourmet Plate & Cloche / Burger Dish */}
          <ellipse cx="90" cy="126" rx="54" ry="16" fill="#f8fafc" stroke={accent} strokeWidth="2.5" />
          <path d="M46 105 C46 78, 134 78, 134 105 Z" fill="#f59e0b" />
          <path d="M44 106 Q62 115 80 106 T116 106 T136 106" fill="none" stroke="#22c55e" strokeWidth="6" strokeLinecap="round" />
          <rect x="46" y="110" width="88" height="10" rx="5" fill="#7c2d12" />
          <rect x="48" y="120" width="84" height="9" rx="4.5" fill="#fbbf24" />
          {/* Rising steam */}
          <path d="M70 68 Q65 56 72 44" fill="none" stroke="#ffffff" strokeOpacity="0.65" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M90 64 Q96 50 88 38" fill="none" stroke={accent} strokeOpacity="0.8" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M110 68 Q105 56 112 44" fill="none" stroke="#ffffff" strokeOpacity="0.65" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      );

    case 'tech':
      return (
        <svg viewBox="0 0 180 180" className="w-full h-full drop-shadow-xl">
          <ellipse cx="90" cy="148" rx="48" ry="10" fill={accent} fillOpacity={glowOpacity} />
          {/* Sleek Smartphone + Floating Soundwave */}
          <g transform="rotate(-7 90 90)">
            <rect x="56" y="34" width="68" height="114" rx="13" fill="#0f172a" stroke={accent} strokeWidth="2.5" />
            <rect x="61" y="40" width="58" height="102" rx="9" fill={primaryColor} />
            <circle cx="90" cy="78" r="18" fill={accent} fillOpacity="0.28" stroke={accent} strokeWidth="2" />
            <polygon points="86,70 100,78 86,86" fill="#ffffff" />
            <rect x="70" y="108" width="40" height="6" rx="3" fill="#ffffff" fillOpacity="0.85" />
            <rect x="75" y="120" width="30" height="10" rx="5" fill={accent} />
            <rect x="81" y="43" width="18" height="3.5" rx="2" fill="#020617" />
          </g>
        </svg>
      );

    case 'mode':
      return (
        <svg viewBox="0 0 180 180" className="w-full h-full drop-shadow-xl">
          <ellipse cx="90" cy="146" rx="50" ry="11" fill="#000000" fillOpacity="0.45" />
          {/* Luxury Fashion Handbag / Editorial Tag */}
          <path d="M68 68 C68 42, 112 42, 112 68" fill="none" stroke={accent} strokeWidth="6" strokeLinecap="round" />
          <path d="M46 68 L134 68 L142 134 C142 139 138 142 132 142 L48 142 C42 142 38 139 38 134 Z" fill={primaryColor} stroke="#ffffff" strokeOpacity="0.4" strokeWidth="2" />
          <path d="M46 68 L90 94 L134 68" fill="none" stroke={accent} strokeWidth="2.5" />
          <rect x="83" y="88" width="14" height="16" rx="3" fill={accent} />
          <circle cx="136" cy="54" r="13" fill={accent} />
          <path d="M131 54 L141 54 M136 49 L136 59" stroke="#0f172a" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      );

    case 'immobilier':
      return (
        <svg viewBox="0 0 180 180" className="w-full h-full drop-shadow-xl">
          <circle cx="132" cy="48" r="16" fill={accent} fillOpacity="0.85" />
          <ellipse cx="90" cy="144" rx="60" ry="10" fill="#000000" fillOpacity="0.45" />
          {/* Modern Architectural Villa */}
          <polygon points="34,86 90,44 146,86" fill={accent} />
          <rect x="44" y="86" width="92" height="54" rx="4" fill="#f8fafc" />
          <rect x="54" y="96" width="32" height="24" rx="2" fill={primaryColor} />
          <rect x="98" y="96" width="26" height="44" rx="2" fill={accent} />
          <line x1="70" y1="96" x2="70" y2="120" stroke="#ffffff" strokeOpacity="0.6" strokeWidth="1.5" />
        </svg>
      );

    case 'sante':
      return (
        <svg viewBox="0 0 180 180" className="w-full h-full drop-shadow-xl">
          <ellipse cx="90" cy="145" rx="46" ry="10" fill={accent} fillOpacity={glowOpacity} />
          <circle cx="90" cy="88" r="44" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="2.5" />
          <path d="M90 54 C112 66, 118 96, 90 122 C62 96, 68 66, 90 54 Z" fill={accent} />
          <rect x="85" y="72" width="10" height="32" rx="3" fill="#ffffff" />
          <rect x="74" y="83" width="32" height="10" rx="3" fill="#ffffff" />
        </svg>
      );

    case 'evenementiel':
      return (
        <svg viewBox="0 0 180 180" className="w-full h-full drop-shadow-xl">
          {/* Spotlight beams + VIP Event Ticket */}
          <polygon points="30,15 78,136 48,136" fill={accent} fillOpacity="0.22" />
          <polygon points="150,15 132,136 102,136" fill="#ffffff" fillOpacity="0.16" />
          <g transform="rotate(-6 90 92)">
            <rect x="34" y="64" width="112" height="56" rx="10" fill={accent} stroke="#ffffff" strokeWidth="2" />
            <circle cx="34" cy="92" r="9" fill={primaryColor} />
            <circle cx="146" cy="92" r="9" fill={primaryColor} />
            <line x1="112" y1="70" x2="112" y2="114" stroke="#ffffff" strokeDasharray="4 4" strokeWidth="2" />
            <text x="54" y="97" fill="#0f172a" fontSize="18" fontWeight="900" fontFamily="sans-serif">
              VIP PASS
            </text>
          </g>
        </svg>
      );

    case 'education':
      return (
        <svg viewBox="0 0 180 180" className="w-full h-full drop-shadow-xl">
          <ellipse cx="90" cy="144" rx="50" ry="10" fill="#000000" fillOpacity="0.4" />
          {/* Graduation Cap & Book */}
          <polygon points="90,42 146,68 90,94 34,68" fill={accent} stroke="#ffffff" strokeWidth="2" />
          <path d="M58 80 L58 106 C58 118, 122 118, 122 106 L122 80" fill={primaryColor} stroke="#ffffff" strokeOpacity="0.6" strokeWidth="2" />
          <line x1="140" y1="71" x2="140" y2="108" stroke="#fbbf24" strokeWidth="3" />
          <circle cx="140" cy="111" r="4.5" fill="#fbbf24" />
        </svg>
      );

    case 'bijoux_luxe':
      return (
        <svg viewBox="0 0 180 180" className="w-full h-full drop-shadow-xl">
          <ellipse cx="90" cy="146" rx="48" ry="10" fill="#000000" fillOpacity="0.45" />
          <polygon points="90,34 128,64 90,118 52,64" fill={accent} fillOpacity="0.88" stroke="#ffffff" strokeWidth="2" />
          <polygon points="90,34 110,64 90,118 70,64" fill="#ffffff" fillOpacity="0.32" />
          <line x1="52" y1="64" x2="128" y2="64" stroke="#ffffff" strokeWidth="1.8" strokeOpacity="0.85" />
          <circle cx="42" cy="48" r="3.5" fill="#ffffff" fillOpacity="0.75" />
          <circle cx="138" cy="44" r="4.5" fill={accent} fillOpacity="0.8" />
        </svg>
      );

    case 'boissons_cafe':
      return (
        <svg viewBox="0 0 180 180" className="w-full h-full drop-shadow-xl">
          <ellipse cx="90" cy="144" rx="52" ry="11" fill="#000000" fillOpacity="0.45" />
          <path d="M58 64 L122 64 L114 134 C114 139 66 139 66 134 Z" fill={primaryColor} stroke="#ffffff" strokeOpacity="0.45" strokeWidth="2" />
          <ellipse cx="90" cy="64" rx="32" ry="8" fill={accent} />
          <path d="M120 78 C140 78, 140 108, 117 110" fill="none" stroke={accent} strokeWidth="6" strokeLinecap="round" />
          <path d="M74 50 Q68 38 76 28 M96 48 Q104 36 94 24" fill="none" stroke="#ffffff" strokeOpacity="0.7" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      );

    case 'agroalimentaire':
    case 'agriculture':
      return (
        <svg viewBox="0 0 180 180" className="w-full h-full drop-shadow-xl">
          <ellipse cx="90" cy="144" rx="54" ry="11" fill="#000000" fillOpacity="0.42" />
          <path d="M44 92 L136 92 L124 134 C122 138 58 138 56 134 Z" fill={accent} stroke="#ffffff" strokeOpacity="0.4" strokeWidth="2" />
          <circle cx="72" cy="82" r="18" fill="#22c55e" />
          <circle cx="106" cy="80" r="19" fill="#f59e0b" />
          <path d="M90 42 C108 46, 112 66, 90 76 C68 66, 72 46, 90 42 Z" fill="#10b981" stroke="#ffffff" strokeWidth="1.5" />
        </svg>
      );

    case 'electromenager':
    case 'saas_digital':
      return (
        <svg viewBox="0 0 180 180" className="w-full h-full drop-shadow-xl">
          <ellipse cx="90" cy="146" rx="56" ry="10" fill={accent} fillOpacity={glowOpacity} />
          <rect x="34" y="44" width="112" height="76" rx="10" fill="#0f172a" stroke={accent} strokeWidth="2.5" />
          <rect x="42" y="52" width="96" height="58" rx="6" fill={primaryColor} />
          <rect x="52" y="64" width="38" height="28" rx="4" fill={accent} fillOpacity="0.85" />
          <rect x="98" y="64" width="30" height="8" rx="3" fill="#ffffff" fillOpacity="0.8" />
          <rect x="98" y="78" width="22" height="8" rx="3" fill="#ffffff" fillOpacity="0.45" />
          <rect x="78" y="120" width="24" height="12" fill="#cbd5e1" />
          <rect x="58" y="132" width="64" height="7" rx="3.5" fill={accent} />
        </svg>
      );

    case 'automobile':
    case 'logistique':
      return (
        <svg viewBox="0 0 180 180" className="w-full h-full drop-shadow-xl">
          <ellipse cx="90" cy="142" rx="64" ry="10" fill="#000000" fillOpacity="0.5" />
          <path d="M36 104 L52 72 L120 72 L144 96 L146 122 L34 122 Z" fill={primaryColor} stroke={accent} strokeWidth="2.5" />
          <path d="M58 76 L114 76 L130 96 L48 96 Z" fill={accent} fillOpacity="0.35" />
          <circle cx="58" cy="124" r="14" fill="#0f172a" stroke="#e2e8f0" strokeWidth="3" />
          <circle cx="122" cy="124" r="14" fill="#0f172a" stroke="#e2e8f0" strokeWidth="3" />
          <circle cx="58" cy="124" r="5" fill={accent} />
          <circle cx="122" cy="124" r="5" fill={accent} />
        </svg>
      );

    case 'artisanat':
    case 'enfants_jouets':
      return (
        <svg viewBox="0 0 180 180" className="w-full h-full drop-shadow-xl">
          <ellipse cx="90" cy="144" rx="50" ry="11" fill="#000000" fillOpacity="0.42" />
          <rect x="48" y="68" width="84" height="66" rx="10" fill={primaryColor} stroke={accent} strokeWidth="2.5" />
          <rect x="44" y="56" width="92" height="18" rx="6" fill={accent} />
          <rect x="83" y="56" width="14" height="78" fill="#ffffff" fillOpacity="0.88" />
          <circle cx="78" cy="48" r="10" fill="none" stroke={accent} strokeWidth="4" />
          <circle cx="102" cy="48" r="10" fill="none" stroke={accent} strokeWidth="4" />
        </svg>
      );

    case 'animalerie':
    case 'bien_etre_spa':
      return (
        <svg viewBox="0 0 180 180" className="w-full h-full drop-shadow-xl">
          <ellipse cx="90" cy="144" rx="50" ry="10" fill={accent} fillOpacity={glowOpacity} />
          <path d="M90 48 C110 68, 114 102, 90 124 C66 102, 70 68, 90 48 Z" fill={accent} />
          <path d="M62 72 C82 78, 88 104, 78 124 C56 112, 48 90, 62 72 Z" fill="#ffffff" fillOpacity="0.45" />
          <path d="M118 72 C98 78, 92 104, 102 124 C124 112, 132 90, 118 72 Z" fill="#ffffff" fillOpacity="0.45" />
          <ellipse cx="90" cy="128" rx="34" ry="8" fill={primaryColor} stroke="#ffffff" strokeOpacity="0.5" strokeWidth="1.5" />
        </svg>
      );

    case 'fitness_sport':
      return (
        <svg viewBox="0 0 180 180" className="w-full h-full drop-shadow-xl">
          <ellipse cx="90" cy="144" rx="54" ry="10" fill={accent} fillOpacity={glowOpacity} />
          <rect x="52" y="84" width="76" height="12" rx="6" fill="#e2e8f0" />
          <rect x="34" y="60" width="16" height="60" rx="6" fill={accent} />
          <rect x="50" y="68" width="12" height="44" rx="4" fill={primaryColor} stroke="#ffffff" strokeWidth="1.5" />
          <rect x="130" y="60" width="16" height="60" rx="6" fill={accent} />
          <rect x="118" y="68" width="12" height="44" rx="4" fill={primaryColor} stroke="#ffffff" strokeWidth="1.5" />
        </svg>
      );

    case 'finance_fintech':
      return (
        <svg viewBox="0 0 180 180" className="w-full h-full drop-shadow-xl">
          <ellipse cx="90" cy="146" rx="52" ry="10" fill={accent} fillOpacity={glowOpacity} />
          <g transform="rotate(-5 90 90)">
            <rect x="34" y="54" width="112" height="72" rx="12" fill={primaryColor} stroke={accent} strokeWidth="2.5" />
            <rect x="46" y="72" width="22" height="16" rx="4" fill={accent} />
            <rect x="46" y="102" width="60" height="8" rx="4" fill="#ffffff" fillOpacity="0.8" />
            <circle cx="122" cy="106" r="10" fill={accent} fillOpacity="0.85" />
            <circle cx="132" cy="106" r="10" fill="#ffffff" fillOpacity="0.45" />
          </g>
        </svg>
      );

    case 'voyages_hotel':
      return (
        <svg viewBox="0 0 180 180" className="w-full h-full drop-shadow-xl">
          <circle cx="128" cy="48" r="18" fill={accent} fillOpacity="0.8" />
          <ellipse cx="90" cy="144" rx="50" ry="10" fill="#000000" fillOpacity="0.45" />
          <rect x="56" y="62" width="68" height="74" rx="12" fill={primaryColor} stroke="#ffffff" strokeOpacity="0.5" strokeWidth="2" />
          <rect x="76" y="42" width="28" height="20" rx="5" fill="none" stroke={accent} strokeWidth="4" />
          <line x1="74" y1="64" x2="74" y2="134" stroke={accent} strokeWidth="4" />
          <line x1="106" y1="64" x2="106" y2="134" stroke={accent} strokeWidth="4" />
        </svg>
      );

    case 'energie_solaire':
      return (
        <svg viewBox="0 0 180 180" className="w-full h-full drop-shadow-xl">
          <circle cx="130" cy="44" r="16" fill={accent} />
          <ellipse cx="90" cy="144" rx="56" ry="10" fill="#000000" fillOpacity="0.45" />
          <polygon points="48,74 132,74 146,126 34,126" fill="#0f172a" stroke={accent} strokeWidth="2.5" />
          <line x1="90" y1="74" x2="90" y2="126" stroke={accent} strokeOpacity="0.6" strokeWidth="2" />
          <line x1="41" y1="100" x2="139" y2="100" stroke={accent} strokeOpacity="0.6" strokeWidth="2" />
          <polygon points="94,40 78,66 90,66 84,88 106,60 93,60" fill={accent} />
        </svg>
      );

    case 'services':
      return (
        <svg viewBox="0 0 180 180" className="w-full h-full drop-shadow-xl">
          <ellipse cx="90" cy="144" rx="52" ry="10" fill={accent} fillOpacity={glowOpacity} />
          {/* Pro Dashboard / Service Shield */}
          <rect x="38" y="48" width="104" height="74" rx="12" fill="#0f172a" stroke={accent} strokeWidth="2.5" />
          <rect x="48" y="60" width="42" height="22" rx="5" fill={accent} fillOpacity="0.85" />
          <rect x="98" y="60" width="34" height="8" rx="3" fill="#ffffff" fillOpacity="0.7" />
          <rect x="98" y="74" width="24" height="8" rx="3" fill="#ffffff" fillOpacity="0.4" />
          <polyline points="50,108 72,95 94,102 128,84" fill="none" stroke={accent} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="128" cy="84" r="4.5" fill="#ffffff" />
        </svg>
      );

    default: // ecommerce & promo podium
      return (
        <svg viewBox="0 0 180 180" className="w-full h-full drop-shadow-xl">
          <ellipse cx="90" cy="144" rx="54" ry="12" fill="#000000" fillOpacity="0.45" />
          <rect x="52" y="122" width="76" height="20" rx="8" fill={accent} fillOpacity="0.28" stroke={accent} strokeWidth="1.5" />
          {/* E-Commerce Hero Box / Sneaker Bag */}
          <polygon points="90,42 134,64 90,86 46,64" fill={accent} />
          <polygon points="46,64 90,86 90,128 46,106" fill={primaryColor} stroke="#ffffff" strokeOpacity="0.35" strokeWidth="1.5" />
          <polygon points="134,64 90,86 90,128 134,106" fill="#0f172a" stroke={accent} strokeOpacity="0.6" strokeWidth="1.5" />
          <circle cx="124" cy="52" r="14" fill="#fbbf24" />
          <text x="115" y="56" fill="#0f172a" fontSize="11" fontWeight="900" fontFamily="sans-serif">
            HOT
          </text>
        </svg>
      );
  }
}

export function AnimatedTemplatePreview<T extends AnimatedTemplateItem>({
  template,
  size = 'card',
  isSelected = false,
  isPreviewing = false,
  onPreview,
  onCustomize,
}: AnimatedTemplatePreviewProps<T>) {
  const svgIdPrefix = useId().replace(/[^a-zA-Z0-9_-]/g, '_');
  const isStage = size === 'stage';

  const frameAspectClass =
    template.aspectRatio === '1:1'
      ? isStage
        ? 'aspect-square max-w-[380px] w-full'
        : 'aspect-square w-[144px]'
      : template.aspectRatio === '16:9'
      ? isStage
        ? 'aspect-video max-w-[480px] w-full'
        : 'aspect-video w-full max-w-[235px]'
      : isStage
      ? 'aspect-[9/16] max-h-[420px] w-auto'
      : 'aspect-[9/16] h-[204px] w-auto';

  const bgMotionClass =
    template.motionPreset === 'parallax_float'
      ? 'wa-tpl-parallax-bg'
      : template.motionPreset === 'ken_burns_zoom'
      ? 'wa-tpl-kenburns'
      : '';

  const productMotionClass =
    template.motionPreset === 'parallax_float'
      ? 'wa-tpl-parallax-fg'
      : template.motionPreset === 'promo_pulse'
      ? 'wa-tpl-pulse'
      : template.motionPreset === 'luxury_drift'
      ? 'wa-tpl-luxury-drift'
      : template.motionPreset === 'slide_reveal'
      ? 'wa-tpl-slide-reveal'
      : template.motionPreset === 'ken_burns_zoom'
      ? 'wa-tpl-kenburns'
      : '';

  const visualSceneStage = (
    <div
      className={`relative mx-auto overflow-hidden rounded-2xl shadow-lg border border-white/15 flex flex-col justify-between ${frameAspectClass}`}
      style={{
        background: `radial-gradient(circle at 50% 34%, ${template.accentColor}44 0%, ${template.primaryColor} 62%, #050811 100%)`,
      }}
    >
      {/* Animated studio backdrop mesh */}
      <div
        className={`absolute inset-0 pointer-events-none ${bgMotionClass}`}
        style={{
          background: `radial-gradient(circle at 25% 20%, ${template.accentColor}38 0%, transparent 48%), radial-gradient(circle at 80% 75%, ${template.accentColor}26 0%, transparent 52%)`,
        }}
      />

      {/* Luxury diagonal light sheen */}
      {(template.motionPreset === 'luxury_drift' || template.motionPreset === 'ken_burns_zoom') && (
        <div
          className="wa-tpl-luxury-sheen absolute inset-y-0 w-1/2 pointer-events-none"
          style={{
            background: 'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.22) 50%, transparent 100%)',
          }}
        />
      )}

      {/* Top Overlay Badge */}
      <div className="relative z-10 px-2.5 pt-2.5 flex items-center justify-between gap-1.5">
        <span
          className={`px-2 py-0.5 rounded-md font-black tracking-wide uppercase shadow-sm text-slate-950 truncate ${
            isStage ? 'text-[10px]' : 'text-[8px]'
          } ${template.motionPreset === 'promo_pulse' ? 'wa-tpl-pulse' : ''}`}
          style={{ backgroundColor: template.accentColor }}
        >
          {template.badgeText}
        </span>
        <span className="px-1.5 py-0.5 rounded bg-black/50 backdrop-blur-xs text-[8px] font-mono text-white/90 shrink-0">
          {template.aspectRatio}
        </span>
      </div>

      {/* Center Animated Product / Scene Artwork */}
      <div className="relative z-10 flex-1 flex items-center justify-center px-3 py-1">
        {template.motionPreset === 'before_after_split' ? (
          <div className="relative w-full h-full flex items-center justify-center">
            {/* After layer (vibrant) */}
            <div className={`${isStage ? 'w-44 h-44' : 'w-24 h-24'}`}>
              {renderCategorySceneSvg(template.category, template.primaryColor, template.accentColor, false, svgIdPrefix)}
            </div>
            {/* Before layer clipped smoothly */}
            <div
              className="wa-tpl-split-wipe absolute inset-0 flex items-center justify-center bg-slate-900/80 backdrop-grayscale"
            >
              <div className={`${isStage ? 'w-44 h-44' : 'w-24 h-24'} opacity-55 grayscale`}>
                {renderCategorySceneSvg(template.category, '#334155', '#94a3b8', true, svgIdPrefix)}
              </div>
              <span className="absolute top-1 left-2 px-1.5 py-0.5 rounded bg-slate-800/90 text-[7px] font-bold text-slate-200 uppercase">
                Avant
              </span>
            </div>
            <span className="absolute top-1 right-2 px-1.5 py-0.5 rounded bg-emerald-500/90 text-[7px] font-bold text-slate-950 uppercase">
              Après
            </span>
            {/* Moving split bar */}
            <div
              className="wa-tpl-split-line absolute top-1 bottom-1 w-0.5 shadow-sm pointer-events-none"
              style={{ backgroundColor: template.accentColor }}
            />
          </div>
        ) : (
          <div
            className={`${productMotionClass} ${
              isStage ? 'w-44 h-44 sm:w-52 sm:h-52' : 'w-24 h-24'
            } flex items-center justify-center`}
          >
            {renderCategorySceneSvg(template.category, template.primaryColor, template.accentColor, false, svgIdPrefix)}
          </div>
        )}
      </div>

      {/* Bottom Commercial Headline + Animated CTA Pill */}
      <div className="relative z-10 px-2.5 pb-2.5 pt-1 bg-gradient-to-t from-black/85 via-black/45 to-transparent space-y-1.5 text-center">
        <div
          className={`font-extrabold text-white leading-tight line-clamp-1 ${
            isStage ? 'text-sm' : 'text-[10px]'
          }`}
        >
          {template.title}
        </div>
        {isStage && (
          <div className="text-[11px] text-slate-200 line-clamp-2 px-2">
            {template.promptSkeleton}
          </div>
        )}
        <div
          className={`wa-tpl-cta-beat inline-flex items-center justify-center rounded-lg font-extrabold text-slate-950 shadow-md ${
            isStage ? 'px-4 py-1.5 text-[11px]' : 'px-2.5 py-1 text-[8px]'
          }`}
          style={{ backgroundColor: template.accentColor }}
        >
          {template.ctaLabel}
        </div>
      </div>
    </div>
  );

  if (isStage) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-3 p-2">
        <div className="flex flex-wrap items-center justify-center gap-2 text-[11px]">
          {template.offerType && (
            <span className="px-2.5 py-1 rounded-lg bg-white/10 border border-white/15 text-white font-bold">
              {template.offerType === 'service'
                ? 'Service'
                : template.offerType === 'both'
                ? 'Produit & Service'
                : 'Produit'}
            </span>
          )}
          <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-bold flex items-center gap-1.5">
            <Film className="w-3.5 h-3.5" />
            Animation : {MOTION_LABELS[template.motionPreset] || template.motionPreset}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-white/10 text-slate-200 font-semibold flex items-center gap-1.5">
            <Music2 className="w-3.5 h-3.5 text-emerald-400" />
            Son conseillé : {template.recommendedMood.replace(/_/g, ' ')}
          </span>
          {template.isAdminCurated && (
            <span className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-200 font-bold flex items-center gap-1">
              <Sparkles className="w-3 h-3" /> Studio Admin Pro
            </span>
          )}
          {template.isCommunityRemix && (
            <span className="px-2.5 py-1 rounded-lg bg-violet-500/20 border border-violet-400/30 text-violet-200 font-bold flex items-center gap-1">
              <Sparkles className="w-3 h-3" /> Remix IA Muté
            </span>
          )}
        </div>

        {visualSceneStage}

        {onCustomize && (
          <button
            type="button"
            onClick={() => onCustomize(template)}
            className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-2 shadow-lg transition-colors"
          >
            <Wand2 className="w-4 h-4" />
            Personnaliser &amp; Créer avec ce modèle animé
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      className={`rounded-2xl border p-2.5 space-y-2.5 transition-all bg-white dark:bg-slate-900/90 ${
        isPreviewing || isSelected
          ? 'border-emerald-500 ring-2 ring-emerald-500/20'
          : 'border-slate-200 dark:border-slate-700 hover:border-emerald-400'
      }`}
    >
      {/* Card Header Meta */}
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300 truncate">
          {template.offerType === 'service'
            ? 'Service'
            : template.offerType === 'both'
            ? 'Mixte'
            : 'Produit'}{' '}
          · {MOTION_LABELS[template.motionPreset] || 'Animation'}
        </span>
        {template.isAdminCurated ? (
          <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[9px] font-extrabold shrink-0">
            Studio Pro
          </span>
        ) : template.isCommunityRemix ? (
          <span className="px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 text-[9px] font-extrabold shrink-0">
            Remix IA
          </span>
        ) : (
          <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-extrabold shrink-0">
            {template.eventLabel}
          </span>
        )}
      </div>

      {/* Live Animated Visual Mini-Canvas */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => (onPreview ? onPreview(template) : onCustomize?.(template))}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (onPreview) onPreview(template);
            else onCustomize?.(template);
          }
        }}
        className="w-full rounded-xl bg-slate-950 py-2.5 px-2 flex items-center justify-center cursor-pointer group"
        title="Cliquer pour voir l’aperçu animé grand format"
      >
        {visualSceneStage}
      </div>

      {/* Card Footer Actions */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-extrabold text-slate-900 dark:text-white line-clamp-1">
          {template.title}
        </div>
        <div className="flex items-center gap-1.5">
          {onPreview && (
            <button
              type="button"
              onClick={() => onPreview(template)}
              className={`px-2.5 py-2 min-h-[40px] sm:min-h-[34px] sm:py-1.5 rounded-lg border text-[11px] sm:text-[10px] font-bold flex items-center justify-center gap-1 transition-colors ${
                isPreviewing
                  ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title="Aperçu animé grand format"
            >
              <Eye className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
              Aperçu
            </button>
          )}
          {onCustomize && (
            <button
              type="button"
              onClick={() => onCustomize(template)}
              className="flex-1 px-2.5 py-2 min-h-[40px] sm:min-h-[34px] sm:py-1.5 rounded-lg bg-slate-900 hover:bg-emerald-600 text-white text-[11px] sm:text-[10px] font-extrabold transition-colors text-center"
            >
              Personnaliser
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
