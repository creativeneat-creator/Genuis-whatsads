import { Moon, Sun, Monitor } from 'lucide-react';
import { useTheme } from '../lib/theme.ts';

interface ThemeToggleProps {
  className?: string;
}

export function ThemeToggle({ className = '' }: ThemeToggleProps) {
  const { themeMode, setTheme } = useTheme();

  return (
    <div
      className={`inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 shadow-2xs ${className}`}
    >
      <button
        type="button"
        title="Mode Clair"
        onClick={() => setTheme('light')}
        className={`p-1.5 rounded-lg text-xs font-semibold transition-all ${
          themeMode === 'light'
            ? 'bg-white dark:bg-slate-900 text-amber-500 shadow-xs'
            : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
        }`}
      >
        <Sun className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        title="Mode Automatique (Téléphone / Système)"
        onClick={() => setTheme('auto')}
        className={`p-1.5 rounded-lg text-xs font-semibold transition-all ${
          themeMode === 'auto'
            ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs'
            : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
        }`}
      >
        <Monitor className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        title="Mode Sombre"
        onClick={() => setTheme('dark')}
        className={`p-1.5 rounded-lg text-xs font-semibold transition-all ${
          themeMode === 'dark'
            ? 'bg-white dark:bg-slate-900 text-indigo-400 shadow-xs'
            : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
        }`}
      >
        <Moon className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
