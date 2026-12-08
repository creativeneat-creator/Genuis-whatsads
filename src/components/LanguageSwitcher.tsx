import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Globe, Search, Sparkles } from 'lucide-react';
import {
  SUPPORTED_LANGUAGES,
  detectBrowserLanguage,
  getLanguageMeta,
  type AppLanguage,
} from '../lib/i18n.ts';

interface LanguageSwitcherProps {
  language: AppLanguage;
  isAutoMode?: boolean;
  onChange: (lang: AppLanguage, autoMode?: boolean) => void;
  variant?: 'light' | 'subtle';
  compact?: boolean;
}

export function LanguageSwitcher({
  language,
  isAutoMode = false,
  onChange,
  variant = 'light',
  compact = false,
}: LanguageSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [geoLang, setGeoLang] = useState<string>(() => {
    try {
      const stored = window.localStorage.getItem('whatsads_detected_lang');
      if (stored) return stored;
    } catch {}
    return detectBrowserLanguage();
  });
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onGeo = (e: Event) => {
      const detail = (e as CustomEvent<{ detectedLanguage?: string }>)?.detail;
      if (detail?.detectedLanguage) {
        setGeoLang(detail.detectedLanguage);
      }
    };
    window.addEventListener('whatsads:geo_detected', onGeo);
    return () => window.removeEventListener('whatsads:geo_detected', onGeo);
  }, []);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const current = getLanguageMeta(language);

  const filteredLanguages = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return SUPPORTED_LANGUAGES;
    return SUPPORTED_LANGUAGES.filter(
      (item) =>
        item.nativeName.toLowerCase().includes(q) ||
        item.code.toLowerCase().includes(q) ||
        item.short.toLowerCase().includes(q)
    );
  }, [search]);

  return (
    <div ref={containerRef} className="relative inline-block shrink-0" data-no-translate="true">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Language"
        aria-expanded={open}
        className={`inline-flex items-center gap-1 sm:gap-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'px-2 sm:px-2.5 h-9 sm:h-10' : 'px-2.5 py-2'
        } ${
          variant === 'light'
            ? 'bg-slate-100 hover:bg-slate-200/80 text-slate-800 border border-slate-200/80'
            : 'bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 shadow-xs'
        }`}
      >
        <Globe className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
        <span>{current.short}</span>
        <ChevronDown className={`w-3 h-3 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-1.5 w-60 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-50"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onChange(geoLang || detectBrowserLanguage(), true);
              setOpen(false);
              setSearch('');
            }}
            className={`w-full flex items-center justify-between px-3 py-2 text-xs border-b border-slate-100 mb-1 transition-colors ${
              isAutoMode ? 'bg-emerald-50 text-emerald-800 font-semibold' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <span className="flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
              <span>Auto ({String(geoLang || detectBrowserLanguage()).toUpperCase()})</span>
            </span>
            {isAutoMode && <Check className="w-3.5 h-3.5 text-emerald-600" />}
          </button>

          <div className="px-2 pb-1.5 border-b border-slate-100">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher une langue..."
                className="w-full pl-7 pr-2 py-1 text-xs rounded-lg border border-slate-200 bg-slate-50 text-slate-800 placeholder-slate-400 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto py-1">
            {filteredLanguages.length === 0 ? (
              <div className="px-3 py-2 text-[11px] text-slate-400 text-center">Aucune langue trouvée</div>
            ) : (
              filteredLanguages.map((item) => {
                const active = !isAutoMode && item.code === language;
                return (
                  <button
                    key={item.code}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onChange(item.code, false);
                      setOpen(false);
                      setSearch('');
                    }}
                    className={`w-full flex items-center justify-between px-3 py-1.5 text-xs transition-colors ${
                      active ? 'bg-emerald-50 text-emerald-800 font-semibold' : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-[10px] text-slate-400 w-7 shrink-0">{item.short}</span>
                      <span className="truncate">{item.nativeName}</span>
                    </span>
                    {active && <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
