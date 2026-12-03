import { useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark' | 'auto';

const THEME_STORAGE_KEY = 'whatsads_theme_mode';

export function getStoredTheme(): ThemeMode | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY) as ThemeMode | null;
    if (saved === 'light' || saved === 'dark' || saved === 'auto') {
      return saved;
    }
  } catch {}
  return null;
}

export function isPhoneDarkPreferred(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

export function resolveIsDark(mode: ThemeMode): boolean {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  // 'auto': check phone / system OS preference
  return isPhoneDarkPreferred();
}

let currentThemeMode: ThemeMode = getStoredTheme() || 'light';
const listeners = new Set<(mode: ThemeMode, isDark: boolean) => void>();

export function applyThemeToDOM(isDark: boolean): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const body = document.body;

  if (isDark) {
    root.classList.add('dark');
    root.setAttribute('data-theme', 'dark');
    root.style.colorScheme = 'dark';
    if (body) {
      body.classList.add('dark');
      body.setAttribute('data-theme', 'dark');
    }
  } else {
    root.classList.remove('dark');
    root.setAttribute('data-theme', 'light');
    root.style.colorScheme = 'light';
    if (body) {
      body.classList.remove('dark');
      body.setAttribute('data-theme', 'light');
    }
  }

  // Dispatch custom window event so external components can react instantly
  try {
    window.dispatchEvent(new CustomEvent('whatsads-theme-change', { detail: { isDark, mode: currentThemeMode } }));
  } catch {}
}

function notifyThemeListeners() {
  const isDark = resolveIsDark(currentThemeMode);
  applyThemeToDOM(isDark);
  for (const fn of listeners) {
    fn(currentThemeMode, isDark);
  }
}

export function setThemeMode(mode: ThemeMode): void {
  currentThemeMode = mode;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {}
  notifyThemeListeners();
}

export function getThemeMode(): ThemeMode {
  return currentThemeMode;
}

export function getIsDark(): boolean {
  return resolveIsDark(currentThemeMode);
}

export function toggleTheme(): void {
  const isCurrentlyDark = resolveIsDark(currentThemeMode);
  setThemeMode(isCurrentlyDark ? 'light' : 'dark');
}

export function initDefaultThemeIfUnset(adminDefault: ThemeMode): void {
  const stored = getStoredTheme();
  if (!stored) {
    currentThemeMode = adminDefault;
    notifyThemeListeners();
  }
}

export function useTheme(): {
  themeMode: ThemeMode;
  isDark: boolean;
  phoneDarkPreferred: boolean;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
} {
  const [mode, setMode] = useState<ThemeMode>(currentThemeMode);
  const [isDark, setIsDark] = useState<boolean>(() => resolveIsDark(currentThemeMode));
  const [phoneDark, setPhoneDark] = useState<boolean>(() => isPhoneDarkPreferred());

  useEffect(() => {
    const handler = (nextMode: ThemeMode, nextIsDark: boolean) => {
      setMode(nextMode);
      setIsDark(nextIsDark);
      setPhoneDark(isPhoneDarkPreferred());
    };
    listeners.add(handler);
    // sync initial
    handler(currentThemeMode, resolveIsDark(currentThemeMode));

    // listen to system media change (phone dark/light change in real-time)
    let mediaQuery: MediaQueryList | null = null;
    try {
      mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    } catch {}

    const handleMediaChange = (e: MediaQueryListEvent) => {
      setPhoneDark(e.matches);
      if (currentThemeMode === 'auto') {
        notifyThemeListeners();
      }
    };

    if (mediaQuery) {
      if (mediaQuery.addEventListener) {
        mediaQuery.addEventListener('change', handleMediaChange);
      } else {
        mediaQuery.addListener(handleMediaChange);
      }
    }

    return () => {
      listeners.delete(handler);
      if (mediaQuery) {
        if (mediaQuery.removeEventListener) {
          mediaQuery.removeEventListener('change', handleMediaChange);
        } else {
          mediaQuery.removeListener(handleMediaChange);
        }
      }
    };
  }, []);

  return {
    themeMode: mode,
    isDark,
    phoneDarkPreferred: phoneDark,
    setTheme: setThemeMode,
    toggleTheme,
  };
}

// Immediately apply theme on initial module execution
if (typeof document !== 'undefined') {
  applyThemeToDOM(resolveIsDark(currentThemeMode));
}
