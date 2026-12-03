import { Moon, Sun, Smartphone, Sparkles } from 'lucide-react';
import { useTheme } from '../lib/theme.ts';

interface ThemeSwitcherProps {
  className?: string;
  variant?: 'default' | 'compact' | 'drawer';
}

export function ThemeSwitcher({ className = '', variant = 'default' }: ThemeSwitcherProps) {
  const { themeMode, isDark, phoneDarkPreferred, setTheme, toggleTheme } = useTheme();

  // Drawer layout for mobile sliding sheet
  if (variant === 'drawer') {
    return (
      <div className={`p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 space-y-2 ${className}`}>
        <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200">
          <span className="flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            Thème d'affichage
          </span>
          <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
            {themeMode === 'auto'
              ? `Auto (Téléphone : ${phoneDarkPreferred ? 'Sombre' : 'Clair'})`
              : isDark
              ? 'Mode Sombre'
              : 'Mode Clair'}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1.5 p-1 bg-white dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setTheme('light')}
            className={`min-h-[40px] px-2 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
              themeMode === 'light'
                ? 'bg-amber-500 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Sun className="w-4 h-4" />
            <span>Clair</span>
          </button>
          <button
            type="button"
            onClick={() => setTheme('auto')}
            className={`min-h-[40px] px-2 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
              themeMode === 'auto'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Smartphone className="w-4 h-4" />
            <span>Auto</span>
          </button>
          <button
            type="button"
            onClick={() => setTheme('dark')}
            className={`min-h-[40px] px-2 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
              themeMode === 'dark'
                ? 'bg-slate-900 dark:bg-emerald-500 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Moon className="w-4 h-4" />
            <span>Sombre</span>
          </button>
        </div>
      </div>
    );
  }

  const hasHiddenClass = /\bhidden\b/.test(className);
  const displayClass = hasHiddenClass ? '' : 'inline-flex';

  // Compact variant: just the interactive sliding toggle
  if (variant === 'compact') {
    return (
      <button
        type="button"
        onClick={toggleTheme}
        title={isDark ? 'Passer en Mode Clair' : 'Passer en Mode Sombre'}
        aria-label={isDark ? 'Passer en Mode Clair' : 'Passer en Mode Sombre'}
        className={`relative ${displayClass} items-center w-14 h-8 min-w-[56px] min-h-[32px] rounded-full p-1 transition-colors duration-300 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 cursor-pointer ${
          isDark
            ? 'bg-slate-900 border border-indigo-500/40 shadow-inner'
            : 'bg-amber-100 border border-amber-300 shadow-2xs'
        } ${className}`.trim()}
      >
        <span
          className={`flex items-center justify-center w-6 h-6 rounded-full transition-transform duration-300 ease-out shadow-xs ${
            isDark
              ? 'translate-x-6 bg-slate-950 text-indigo-300 border border-indigo-400/30'
              : 'translate-x-0 bg-white text-amber-600 border border-amber-200'
          }`}
        >
          {isDark ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
        </span>
      </button>
    );
  }

  // Default variant: Master sliding toggle + quick Auto phone sync button
  return (
    <div
      role="group"
      aria-label="Contrôle du thème WhatsAds"
      className={`${displayClass} items-center gap-1 p-0.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900/90 shadow-2xs ${className}`.trim()}
    >
      {/* 1-Click Interactive Sliding Toggle Switch */}
      <button
        type="button"
        onClick={toggleTheme}
        title={isDark ? 'Basculer en Mode Clair (Actuellement Sombre)' : 'Basculer en Mode Sombre (Actuellement Clair)'}
        aria-label={isDark ? 'Basculer en Mode Clair' : 'Basculer en Mode Sombre'}
        className={`group relative inline-flex items-center h-8 px-1.5 rounded-lg transition-all duration-300 cursor-pointer ${
          isDark
            ? 'bg-slate-950/80 text-indigo-200 hover:bg-slate-950 border border-indigo-500/30'
            : 'bg-white text-amber-700 hover:bg-amber-50/60 border border-amber-200 shadow-2xs'
        }`}
      >
        <div className="flex items-center gap-1.5">
          <span
            className={`w-5 h-5 rounded-md flex items-center justify-center transition-transform duration-300 ${
              isDark ? 'bg-indigo-950 text-indigo-300' : 'bg-amber-100 text-amber-600'
            }`}
          >
            {isDark ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
          </span>
          <span className="text-[11px] font-bold tracking-tight">
            {isDark ? 'Sombre' : 'Clair'}
          </span>
        </div>
      </button>

      {/* Auto Phone-Sync Button */}
      <button
        type="button"
        onClick={() => setTheme('auto')}
        title={`Mode Automatique : synchronisé avec votre téléphone (${phoneDarkPreferred ? 'Téléphone Sombre' : 'Téléphone Clair'})`}
        aria-pressed={themeMode === 'auto'}
        className={`h-8 px-2 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
          themeMode === 'auto'
            ? 'bg-emerald-600 text-white shadow-xs'
            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-white/60 dark:hover:bg-slate-800/60'
        }`}
      >
        <Smartphone className="w-3.5 h-3.5" />
        <span className="hidden sm:inline text-[11px]">Auto</span>
      </button>
    </div>
  );
}
