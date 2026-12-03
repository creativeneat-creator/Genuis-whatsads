import { useSiteConfig } from '../lib/siteConfig.ts';

export const WHATSADS_LOGO_URL = '/assets/aistudio/Ic_ne_verte_de_publicit__et_stories_032c8545.webp';

interface BrandLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  surface?: 'light' | 'dark';
  iconOnly?: boolean;
  animated?: boolean;
  label?: string;
  subtitle?: string;
  className?: string;
  labelClassName?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandLogoProps['size']>, string> = {
  xs: 'w-7 h-7 rounded-lg',
  sm: 'w-8 h-8 rounded-xl',
  md: 'w-8 h-8 sm:w-9 sm:h-9 rounded-xl',
  lg: 'w-12 h-12 rounded-2xl',
};

export function BrandLogo({
  size = 'md',
  surface = 'light',
  iconOnly = false,
  animated = false,
  label,
  subtitle,
  className = '',
  labelClassName = '',
}: BrandLogoProps) {
  const { config } = useSiteConfig();
  const resolvedLabel = label ?? config.siteName ?? 'WhatsAds';
  const resolvedLogoUrl = config.siteLogoUrl || WHATSADS_LOGO_URL;

  const frameClass =
    surface === 'dark'
      ? 'bg-white/95 border border-white/20 shadow-sm'
      : 'bg-emerald-50/80 border border-emerald-200/70 shadow-2xs';

  return (
    <span className={`group inline-flex items-center gap-2 sm:gap-2.5 min-w-0 ${className}`}>
      <span className={`relative inline-flex items-center justify-center shrink-0 ${animated ? 'whatsads-logo-float' : ''}`}>
        {animated && (
          <span
            aria-hidden="true"
            className={`absolute inset-0 ${SIZE_CLASSES[size]} bg-emerald-400/40 whatsads-logo-halo pointer-events-none`}
          />
        )}
        <span
          className={`relative ${SIZE_CLASSES[size]} ${frameClass} p-0.5 flex items-center justify-center overflow-hidden transition-transform duration-300 group-hover:scale-105`}
        >
          <img
            src={resolvedLogoUrl}
            alt={`Logo ${resolvedLabel}`}
            className="w-full h-full object-contain relative z-10"
          />
          <span
            aria-hidden="true"
            className="absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/70 to-transparent whatsads-logo-sheen pointer-events-none z-20"
          />
        </span>
      </span>
      {!iconOnly && (
        <span className="min-w-0 leading-tight">
          <span
            className={`block font-display font-extrabold tracking-tight truncate ${
              surface === 'dark' ? 'text-white' : 'text-slate-900'
            } ${labelClassName}`}
          >
            {resolvedLabel}
          </span>
          {subtitle && (
            <span
              className={`block text-[10px] sm:text-[11px] font-medium truncate ${
                surface === 'dark' ? 'text-slate-300' : 'text-slate-400'
              }`}
            >
              {subtitle}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
