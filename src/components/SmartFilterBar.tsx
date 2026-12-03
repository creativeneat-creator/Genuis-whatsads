import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, SlidersHorizontal, X } from 'lucide-react';

export interface SmartFilterFacetOption {
  value: string | boolean;
  label: string;
}

export interface SmartFilterFacet {
  id?: string;
  key?: string;
  label: string;
  value?: string;
  onChange?: (value: string) => void;
  options?: SmartFilterFacetOption[];
}

interface SmartFilterBarProps<T = Record<string, unknown>> {
  query?: string;
  onQueryChange?: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  facets?: SmartFilterFacet[];
  totalCount?: number;
  filteredCount?: number;
  unitLabel?: string;
  onReset?: () => void;
  className?: string;
  data?: T[];
  searchKeys?: string[];
  onFiltered?: (filtered: T[]) => void;
}

export function normalizeSearchText(input: unknown): string {
  return String(input ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function matchesSmartQuery(query: string, ...fields: unknown[]): boolean {
  const normalized = normalizeSearchText(query);
  if (!normalized) return true;
  const tokens = normalized.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = fields.map((f) => normalizeSearchText(f)).join(' ');
  return tokens.every((tok) => haystack.includes(tok));
}

export function SmartFilterBar<T = Record<string, unknown>>({
  query: controlledQuery,
  onQueryChange,
  placeholder,
  searchPlaceholder,
  facets = [],
  totalCount: controlledTotalCount,
  filteredCount: controlledFilteredCount,
  unitLabel = 'résultat(s)',
  onReset,
  className = '',
  data,
  searchKeys,
  onFiltered,
}: SmartFilterBarProps<T>) {
  const [internalQuery, setInternalQuery] = useState('');
  const [internalFacetValues, setInternalFacetValues] = useState<Record<string, string>>({});

  const isDataMode = Array.isArray(data);
  const query = controlledQuery !== undefined ? controlledQuery : internalQuery;
  const handleQueryChange = (val: string) => {
    if (onQueryChange) {
      onQueryChange(val);
    } else {
      setInternalQuery(val);
    }
  };

  const resolvedPlaceholder =
    placeholder ||
    searchPlaceholder ||
    'Recherche intelligente (nom, ville, pays, statut, modèle, mot-clé...)';

  const searchKeysSig = (searchKeys || []).join('|');
  const searchKeysRef = useRef(searchKeys);
  searchKeysRef.current = searchKeys;

  const normalizedFacets = useMemo(() => {
    return facets.map((facet, idx) => {
      const facetId = facet.id || facet.key || `facet_${idx}`;
      let options = facet.options;
      if (!options && isDataMode && facet.key) {
        const distinct = Array.from(
          new Set(
            (data || [])
              .map((item) => (item as Record<string, unknown>)[facet.key!])
              .filter((v) => v !== null && v !== undefined && String(v).trim() !== '')
              .map((v) => String(v))
          )
        ).sort();
        options = [
          { value: 'ALL', label: `${facet.label}: Tous` },
          ...distinct.map((v) => ({ value: v, label: v })),
        ];
      } else if (options && isDataMode && !options.some((o) => String(o.value) === 'ALL' || String(o.value) === 'all')) {
        options = [{ value: 'ALL', label: `${facet.label}: Tous` }, ...options];
      }
      const value = facet.value !== undefined ? facet.value : internalFacetValues[facetId] ?? 'ALL';
      const onChange =
        facet.onChange ||
        ((val: string) => {
          setInternalFacetValues((prev) => ({ ...prev, [facetId]: val }));
        });
      return {
        ...facet,
        facetId,
        options: options || [{ value: 'ALL', label: `${facet.label}: Tous` }],
        value,
        onChange,
      };
    });
  }, [facets, isDataMode, data, internalFacetValues]);

  const activeFacetFilters = normalizedFacets.map((f) => ({
    fieldKey: f.key || f.id || '',
    value: f.value,
  }));
  const activeFacetSig = activeFacetFilters.map((f) => `${f.fieldKey}=${f.value}`).join('&');
  const activeFacetFiltersRef = useRef(activeFacetFilters);
  activeFacetFiltersRef.current = activeFacetFilters;

  const computedFiltered = useMemo(() => {
    if (!isDataMode || !data) return null;
    const keysList = searchKeysRef.current;
    const filtersList = activeFacetFiltersRef.current;
    return data.filter((item) => {
      const rec = item as Record<string, unknown>;
      if (query.trim()) {
        const keys = keysList && keysList.length > 0 ? keysList : Object.keys(rec);
        const fields = keys.map((k) => rec[k]);
        if (!matchesSmartQuery(query, ...fields)) return false;
      }
      for (const facet of filtersList) {
        if (!facet.value || facet.value === 'ALL' || facet.value === 'all') continue;
        const fieldKey = facet.fieldKey;
        if (!fieldKey) continue;
        const rawVal = rec[fieldKey];
        const normalizedVal =
          typeof rawVal === 'boolean' ? String(rawVal) : rawVal === 1 || rawVal === 0 ? String(Boolean(rawVal)) : String(rawVal ?? '');
        if (normalizedVal !== facet.value && String(rawVal ?? '') !== facet.value) {
          return false;
        }
      }
      return true;
    });
  }, [isDataMode, data, query, searchKeysSig, activeFacetSig]);

  const onFilteredRef = useRef(onFiltered);
  onFilteredRef.current = onFiltered;
  const lastEmittedRef = useRef<T[] | null>(null);

  useEffect(() => {
    if (!isDataMode || !computedFiltered || !onFilteredRef.current) return;
    const prev = lastEmittedRef.current;
    if (
      prev &&
      prev.length === computedFiltered.length &&
      prev.every((item, idx) => item === computedFiltered[idx])
    ) {
      return;
    }
    lastEmittedRef.current = computedFiltered;
    onFilteredRef.current(computedFiltered);
  }, [isDataMode, computedFiltered]);

  const totalCount = controlledTotalCount !== undefined ? controlledTotalCount : data?.length;
  const filteredCount = controlledFilteredCount !== undefined ? controlledFilteredCount : computedFiltered?.length;

  const hasActiveFacet = normalizedFacets.some((f) => f.value && f.value !== 'ALL' && f.value !== 'all');
  const hasFilter = Boolean(query.trim()) || hasActiveFacet;

  return (
    <div
      className={`bg-white border border-slate-200/90 rounded-2xl p-3 flex flex-wrap items-center gap-2.5 shadow-2xs ${className}`}
    >
      <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[210px]">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={query}
          onChange={(e) => handleQueryChange(e.target.value)}
          placeholder={resolvedPlaceholder}
          className="w-full h-10 pl-9 pr-8 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 transition-colors"
        />
        {query && (
          <button
            type="button"
            onClick={() => handleQueryChange('')}
            aria-label="Effacer la recherche"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {normalizedFacets.length > 0 && (
        <div className="w-full sm:w-auto flex flex-nowrap items-center gap-1.5 sm:gap-2">
          <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 shrink-0">
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </span>
          {normalizedFacets.map((facet) => (
            <select
              key={facet.facetId}
              aria-label={facet.label}
              value={facet.value}
              onChange={(e) => facet.onChange(e.target.value)}
              className="flex-1 min-w-0 sm:flex-none h-10 px-2 sm:px-3 text-[11px] sm:text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/40 truncate"
            >
              {facet.options.map((opt) => (
                <option key={String(opt.value)} value={String(opt.value)}>
                  {opt.label}
                </option>
              ))}
            </select>
          ))}
        </div>
      )}

      {typeof totalCount === 'number' && typeof filteredCount === 'number' && (
        <div className="text-[11px] font-mono font-bold text-slate-500 px-2 whitespace-nowrap">
          {filteredCount} / {totalCount} {unitLabel}
        </div>
      )}

      {hasFilter && (
        <button
          type="button"
          onClick={() => {
            handleQueryChange('');
            if (onReset) {
              onReset();
            } else {
              normalizedFacets.forEach((f) => {
                const defaultOpt =
                  f.options.find((o) => String(o.value) === 'ALL' || String(o.value) === 'all') || f.options[0];
                if (defaultOpt) f.onChange(String(defaultOpt.value));
              });
            }
          }}
          className="h-9 px-3 rounded-xl border border-slate-200 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1"
        >
          <X className="w-3 h-3" /> Réinitialiser
        </button>
      )}
    </div>
  );
}
