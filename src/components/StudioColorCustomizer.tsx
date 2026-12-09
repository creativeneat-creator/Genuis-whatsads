import { ChevronDown, ChevronUp, Palette, RotateCcw } from 'lucide-react';
import { useState } from 'react';

export interface StudioColorPalette {
  primaryColor: string;
  secondaryColor: string;
  cardColor: string;
  accentColor: string;
  textColor: string;
  ctaBgColor: string;
  ctaTextColor: string;
}

interface StudioColorCustomizerProps {
  colors: StudioColorPalette;
  onChange: (next: Partial<StudioColorPalette>) => void;
  onResetToBackdrop: () => void;
  defaultOpen?: boolean;
  contextLabel?: string;
}

export const BRAND_COLOR_PRESETS: Array<{
  id: string;
  label: string;
  palette: StudioColorPalette;
}> = [
  {
    id: 'emerald_prestige',
    label: 'Émeraude Prestige',
    palette: {
      primaryColor: '#041f18',
      secondaryColor: '#02120e',
      cardColor: '#072b21',
      accentColor: '#10b981',
      textColor: '#f8fafc',
      ctaBgColor: '#10b981',
      ctaTextColor: '#022c22',
    },
  },
  {
    id: 'obsidian_gold',
    label: 'Obsidienne & Or',
    palette: {
      primaryColor: '#0b0a09',
      secondaryColor: '#050404',
      cardColor: '#171411',
      accentColor: '#e2be52',
      textColor: '#fafaf9',
      ctaBgColor: '#e2be52',
      ctaTextColor: '#14110e',
    },
  },
  {
    id: 'travertine_chic',
    label: 'Travertin & Ivoire',
    palette: {
      primaryColor: '#f5f0e8',
      secondaryColor: '#d6c8b4',
      cardColor: '#ffffff',
      accentColor: '#9a7137',
      textColor: '#1c1917',
      ctaBgColor: '#1c1917',
      ctaTextColor: '#f5f0e8',
    },
  },
  {
    id: 'botanical_fresh',
    label: 'Lin & Botanique',
    palette: {
      primaryColor: '#f3efe8',
      secondaryColor: '#d0c9ba',
      cardColor: '#ffffff',
      accentColor: '#15803d',
      textColor: '#14261c',
      ctaBgColor: '#15803d',
      ctaTextColor: '#ffffff',
    },
  },
  {
    id: 'cyber_cobalt',
    label: 'Tech Verre & Cyan',
    palette: {
      primaryColor: '#090f17',
      secondaryColor: '#05080d',
      cardColor: '#101926',
      accentColor: '#38bdf8',
      textColor: '#f8fafc',
      ctaBgColor: '#38bdf8',
      ctaTextColor: '#08121f',
    },
  },
  {
    id: 'terracotta_flame',
    label: 'Gourmet & Cuivre',
    palette: {
      primaryColor: '#23140d',
      secondaryColor: '#120905',
      cardColor: '#2f1a10',
      accentColor: '#f59e0b',
      textColor: '#fffbeb',
      ctaBgColor: '#f59e0b',
      ctaTextColor: '#1a0c06',
    },
  },
];

const COLOR_ROLES: Array<{ key: keyof StudioColorPalette; label: string; shortLabel: string }> = [
  { key: 'primaryColor', label: 'Fond principal', shortLabel: 'Fond haut' },
  { key: 'secondaryColor', label: 'Fond dégradé', shortLabel: 'Fond bas' },
  { key: 'cardColor', label: 'Cartes & badges', shortLabel: 'Cartes' },
  { key: 'accentColor', label: 'Couleur accent', shortLabel: 'Accent' },
  { key: 'textColor', label: 'Textes & titres', shortLabel: 'Texte' },
  { key: 'ctaBgColor', label: 'Fond bouton CTA', shortLabel: 'Bouton' },
  { key: 'ctaTextColor', label: 'Texte du CTA', shortLabel: 'Texte CTA' },
];

export function StudioColorCustomizer({
  colors,
  onChange,
  onResetToBackdrop,
  defaultOpen = false,
  contextLabel = 'Palette & Couleurs du modèle',
}: StudioColorCustomizerProps) {
  const [expanded, setExpanded] = useState(defaultOpen);

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 overflow-hidden">
      {/* Header Row — 44px+ Touch Target */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full min-h-[46px] px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Palette className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100 truncate">
            {contextLabel}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Compact 7-Swatch Preview Strip */}
          <div className="flex items-center -space-x-1">
            {[
              colors.primaryColor,
              colors.secondaryColor,
              colors.cardColor,
              colors.accentColor,
              colors.textColor,
              colors.ctaBgColor,
            ].map((hex, i) => (
              <span
                key={i}
                className="w-4 h-4 rounded-full border border-white dark:border-slate-900 shadow-2xs"
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
          <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 hidden sm:inline">
            {expanded ? 'Masquer' : 'Personnaliser'}
          </span>
          {expanded ? (
            <ChevronUp className="w-4 h-4 text-slate-500" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-500" />
          )}
        </div>
      </button>

      {expanded && (
        <div className="px-3 pb-3 pt-2 border-t border-slate-200/80 dark:border-slate-700/80 space-y-3">
          {/* Curated 1-Click Brand Palettes */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Palettes 1-clic
              </span>
              <button
                type="button"
                onClick={onResetToBackdrop}
                className="text-[10px] font-bold text-slate-600 dark:text-slate-300 hover:text-emerald-700 flex items-center gap-1 py-1 px-1.5 rounded-lg"
              >
                <RotateCcw className="w-3 h-3" />
                Couleurs du décor
              </button>
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {BRAND_COLOR_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onChange(preset.palette)}
                  className="px-2.5 py-1.5 min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-500 text-[10px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  <span
                    className="w-3.5 h-3.5 rounded-full border border-slate-300 shrink-0"
                    style={{
                      background: `linear-gradient(135deg, ${preset.palette.primaryColor} 50%, ${preset.palette.accentColor} 50%)`,
                    }}
                  />
                  <span>{preset.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Individual Editable Color Roles (Mobile 2-col, Desktop 3-4 col) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {COLOR_ROLES.map((role) => {
              const value = colors[role.key];
              return (
                <label
                  key={role.key}
                  className="flex items-center gap-2 p-1.5 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer hover:border-emerald-500 transition-colors"
                >
                  <input
                    type="color"
                    value={value}
                    onChange={(e) => onChange({ [role.key]: e.target.value })}
                    className="w-7 h-7 rounded-lg cursor-pointer border-0 p-0 bg-transparent shrink-0"
                    aria-label={role.label}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-bold text-slate-800 dark:text-slate-100 truncate">
                      {role.shortLabel}
                    </div>
                    <div className="text-[9px] font-mono uppercase text-slate-400 truncate">
                      {value}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
