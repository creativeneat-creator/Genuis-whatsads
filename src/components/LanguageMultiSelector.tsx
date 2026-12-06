import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, Languages, Plus, Search, Sparkles, Users, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import {
  LANGUAGE_CATALOG,
  LANGUAGE_GROUPS,
  getCountryMeta,
  getLanguageMeta,
  getLanguagesForCountries,
  type LanguageGroupId,
  type LanguageOption,
} from '../lib/targetingCatalog.ts';

export interface LanguageAvailabilityData {
  publishersCount: number;
  totalReach: number;
}

export interface LanguageMultiSelectorProps {
  selectedLanguages: string[];
  primaryLanguage?: string;
  onChangeLanguages: (nextLanguages: string[], nextPrimary: string) => void;
  targetCountries?: string[];
  languageAvailability?: Record<string, LanguageAvailabilityData>;
  label?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
}

function normalizeSearchText(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function LanguageMultiSelector({
  selectedLanguages,
  primaryLanguage,
  onChangeLanguages,
  targetCountries = [],
  languageAvailability: externalAvailability,
  label = 'Langue(s) cible(s)',
  open: controlledOpen,
  onOpenChange,
  hideTrigger = false,
}: LanguageMultiSelectorProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setIsOpen = (next: boolean) => {
    if (onOpenChange) onOpenChange(next);
    if (controlledOpen === undefined) setInternalOpen(next);
  };

  const [fetchedAvailability, setFetchedAvailability] = useState<Record<string, LanguageAvailabilityData>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [activeGroup, setActiveGroup] = useState<'all' | LanguageGroupId>('all');

  const availability = externalAvailability ?? fetchedAvailability;

  useEffect(() => {
    if (externalAvailability) return;
    apiRequest<{ languageAvailability: Record<string, LanguageAvailabilityData> }>('/api/v1/reference/language-availability')
      .then((res) => {
        if (res?.languageAvailability) setFetchedAvailability(res.languageAvailability);
      })
      .catch(() => {});
  }, [externalAvailability]);

  const recommendedLanguages = useMemo(() => {
    if (!targetCountries || targetCountries.length === 0) return [];
    return getLanguagesForCountries(targetCountries);
  }, [targetCountries]);

  const targetCountryNames = useMemo(() => {
    return targetCountries
      .slice(0, 3)
      .map((cc) => getCountryMeta(cc)?.countryName || cc)
      .join(', ');
  }, [targetCountries]);

  const [inspectedCode, setInspectedCode] = useState<string>(
    primaryLanguage && primaryLanguage !== 'ALL'
      ? primaryLanguage
      : selectedLanguages[0] && selectedLanguages[0] !== 'ALL'
      ? selectedLanguages[0]
      : 'fr'
  );

  useEffect(() => {
    if (!isOpen) return;
    const initial =
      primaryLanguage && primaryLanguage !== 'ALL'
        ? primaryLanguage
        : selectedLanguages.find((l) => l !== 'ALL') || 'fr';
    setInspectedCode(initial);
  }, [isOpen, primaryLanguage, selectedLanguages]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const isAllSelected = selectedLanguages.length === 0 || selectedLanguages.includes('ALL');

  const filteredLanguages = useMemo(() => {
    const q = normalizeSearchText(searchQuery);
    return LANGUAGE_CATALOG.filter((lang) => {
      if (activeGroup !== 'all' && lang.groupId !== activeGroup) return false;
      if (!q) return true;
      const labelNorm = normalizeSearchText(lang.label);
      const nativeNorm = normalizeSearchText(lang.nativeName);
      const codeNorm = lang.value.toLowerCase();
      return labelNorm.includes(q) || nativeNorm.includes(q) || codeNorm.includes(q);
    });
  }, [activeGroup, searchQuery]);

  const toggleLanguage = (code: string) => {
    setInspectedCode(code);
    if (code === 'ALL') {
      onChangeLanguages(['ALL'], 'ALL');
      return;
    }
    const currentClean = selectedLanguages.filter((l) => l !== 'ALL');
    const exists = currentClean.includes(code);
    if (exists) {
      const next = currentClean.filter((l) => l !== code);
      if (next.length === 0) {
        onChangeLanguages(['ALL'], 'ALL');
      } else {
        const nextPrimary = primaryLanguage === code ? next[0] : (primaryLanguage || next[0]);
        onChangeLanguages(next, nextPrimary);
      }
      return;
    }
    const next = [...currentClean, code];
    onChangeLanguages(next, primaryLanguage && primaryLanguage !== 'ALL' ? primaryLanguage : code);
  };

  const selectAll = () => {
    onChangeLanguages(['ALL'], 'ALL');
  };

  const applyRecommendedLanguages = () => {
    if (recommendedLanguages.length === 0) return;
    const codes = recommendedLanguages.map((l) => l.value);
    onChangeLanguages(codes, codes[0]);
    setInspectedCode(codes[0]);
  };

  const inspectedMeta: LanguageOption =
    getLanguageMeta(inspectedCode) || LANGUAGE_CATALOG[0];
  const inspectedGroupMeta =
    LANGUAGE_GROUPS.find((g) => g.id === inspectedMeta.groupId) || LANGUAGE_GROUPS[0];
  const inspectedAvail = availability[inspectedMeta.value];
  const inspectedPubCount = inspectedAvail?.publishersCount ?? 0;
  const inspectedReach = inspectedAvail?.totalReach ?? 0;

  const triggerLabel = useMemo(() => {
    if (isAllSelected) return 'Toutes langues';
    if (selectedLanguages.length === 1) {
      const single = getLanguageMeta(selectedLanguages[0]);
      return single ? `${single.label} (${single.value.toUpperCase()})` : selectedLanguages[0];
    }
    const firstNames = selectedLanguages
      .slice(0, 2)
      .map((code) => getLanguageMeta(code)?.label || code.toUpperCase())
      .join(', ');
    const extra = selectedLanguages.length > 2 ? ` +${selectedLanguages.length - 2}` : '';
    return `${firstNames}${extra} (${selectedLanguages.length} langues)`;
  }, [isAllSelected, selectedLanguages]);

  return (
    <div className="min-w-0">
      {!hideTrigger && (
        <>
          {label && (
            <label className="block text-[11px] font-bold text-slate-700 mb-1 truncate">
              {label}
            </label>
          )}
          <button
            type="button"
            onClick={() => setIsOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={isOpen}
            className="w-full h-10 px-2.5 border border-slate-300 rounded-xl bg-white flex items-center justify-between gap-1.5 text-left hover:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 transition-colors truncate"
          >
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <Languages className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="truncate text-xs font-semibold text-slate-900">{triggerLabel}</span>
            </span>
            <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
          </button>
        </>
      )}

      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Sélection des langues de diffusion"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-2.5 sm:p-5"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setIsOpen(false);
          }}
        >
          <div className="w-full max-w-4xl max-h-[90vh] flex flex-col bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden">
            {/* Header */}
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-white">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                  Sélection linguistique mondiale ({LANGUAGE_CATALOG.length} langues)
                </h3>
                <p className="text-[11px] text-slate-500 truncate">
                  Choisissez les langues de diffusion de vos créateurs et audiences
                  {targetCountryNames ? ` · Pays ciblés : ${targetCountryNames}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Fermer le sélecteur de langues"
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 shrink-0 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Top Toolbar: Search & Contextual Auto-Recommendations */}
            <div className="px-4 sm:px-5 py-3 border-b border-slate-200 bg-slate-50/70 space-y-2.5">
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Rechercher une langue (Français, Fon, Wolof, Swahili, English...)"
                    className="w-full h-9 pl-9 pr-8 text-xs border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Effacer la recherche"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={selectAll}
                    className={`px-3 py-1.5 text-[11px] font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                      isAllSelected
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-300 text-slate-700 hover:border-emerald-500 hover:text-emerald-700'
                    }`}
                  >
                    Toutes langues (Inclusif)
                  </button>
                  {!isAllSelected && selectedLanguages.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onChangeLanguages([selectedLanguages[0]], selectedLanguages[0])}
                      className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-rose-700 hover:border-rose-300 whitespace-nowrap transition-colors"
                    >
                      Garder 1 langue
                    </button>
                  )}
                </div>
              </div>

              {/* Geo-Language Contextual Auto-Recommendation Banner */}
              {recommendedLanguages.length > 0 && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-emerald-950 inline-flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                      Langues recommandées pour {targetCountryNames} :
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      {recommendedLanguages.map((l) => {
                        const active = selectedLanguages.includes(l.value);
                        return (
                          <button
                            key={`rec-${l.value}`}
                            type="button"
                            onClick={() => toggleLanguage(l.value)}
                            className={`px-2 py-0.5 rounded-md font-semibold text-[10.5px] border transition-colors ${
                              active
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'bg-white border-emerald-200 text-emerald-800 hover:border-emerald-400'
                            }`}
                          >
                            {active ? '✓ ' : '+ '}
                            {l.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={applyRecommendedLanguages}
                    className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white font-bold text-[10.5px] hover:bg-emerald-800 transition-colors whitespace-nowrap ml-auto"
                  >
                    + Activer toutes les recommandées ({recommendedLanguages.length})
                  </button>
                </div>
              )}

              {/* Group Tabs */}
              <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => setActiveGroup('all')}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    activeGroup === 'all'
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Toutes les zones ({LANGUAGE_CATALOG.length})
                </button>
                {LANGUAGE_GROUPS.map((grp) => {
                  const count = LANGUAGE_CATALOG.filter((l) => l.groupId === grp.id).length;
                  return (
                    <button
                      key={grp.id}
                      type="button"
                      onClick={() => setActiveGroup(grp.id)}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                        activeGroup === grp.id
                          ? 'bg-slate-900 text-white'
                          : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {grp.shortLabel} ({count})
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Body: Left Languages Grid + Right Strategic Advice */}
            <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 min-h-0 overflow-hidden">
              {/* Language Options List */}
              <div className="lg:col-span-7 overflow-y-auto p-3 sm:p-4 border-b lg:border-b-0 lg:border-r border-slate-200 max-h-[38vh] lg:max-h-[54vh] space-y-2">
                {filteredLanguages.length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-500">
                    Aucune langue trouvée pour « {searchQuery} ».
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {filteredLanguages.map((lang) => {
                      const isSelected = !isAllSelected && selectedLanguages.includes(lang.value);
                      const isInspected = inspectedMeta.value === lang.value;
                      const av = availability[lang.value];
                      const pubCount = av?.publishersCount ?? 0;

                      return (
                        <div
                          key={lang.value}
                          onMouseEnter={() => setInspectedCode(lang.value)}
                          onFocus={() => setInspectedCode(lang.value)}
                          className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border text-left transition-colors ${
                            isSelected
                              ? 'bg-emerald-50/70 border-emerald-400'
                              : isInspected
                              ? 'bg-slate-50 border-slate-300'
                              : 'bg-white border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleLanguage(lang.value)}
                            className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                          >
                            <span
                              className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                                isSelected
                                  ? 'bg-emerald-600 border-emerald-600 text-white'
                                  : 'bg-white border-slate-300 group-hover:border-slate-400'
                              }`}
                            >
                              {isSelected && <Check className="w-3 h-3" />}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-xs font-semibold text-slate-900 truncate">
                                {lang.label} <span className="font-normal text-slate-500 text-[11px]">({lang.nativeName})</span>
                              </span>
                              <span className="block text-[10.5px] text-slate-500 truncate">
                                Code : {lang.value.toUpperCase()} ·{' '}
                                <span className={pubCount > 0 ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                                  {pubCount > 0 ? `${pubCount} éditeur${pubCount > 1 ? 's' : ''}` : 'Émergent'}
                                </span>
                              </span>
                            </span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right Column: Live Strategic Linguistic Advice */}
              <div className="lg:col-span-5 overflow-y-auto p-4 bg-slate-50/70 space-y-3.5 max-h-[38vh] lg:max-h-[54vh]">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-emerald-700 inline-flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5" />
                      Conseils &amp; Ce qui va se passer
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">
                      ISO : {inspectedMeta.value.toUpperCase()}
                    </span>
                  </div>
                  <h4 className="text-base font-bold text-slate-900">
                    {inspectedMeta.label} ({inspectedMeta.nativeName})
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Groupe : {inspectedGroupMeta.label}
                  </p>
                </div>

                {/* 1. Vivier réel d'éditeurs */}
                <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 inline-flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-emerald-600" />
                      1. Vivier d’éditeurs en {inspectedMeta.label}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums font-bold text-slate-700">
                      {inspectedPubCount} éditeur{inspectedPubCount > 1 ? 's' : ''}
                    </span>
                  </div>
                  {inspectedPubCount > 0 ? (
                    <p className="text-[11.5px] text-slate-600 leading-relaxed">
                      Éditeurs actifs déclarés maîtrisant cette langue (portée réseau estimée :{' '}
                      <strong className="font-mono tabular-nums text-slate-900">
                        {inspectedReach.toLocaleString('fr-FR')}
                      </strong>{' '}
                      personnes). Vos annonces seront attribuées en priorité aux créateurs bilingues ou natifs.
                    </p>
                  ) : (
                    <p className="text-[11.5px] text-slate-600 leading-relaxed">
                      Vivier en cours d’expansion dans cette langue.{' '}
                      <strong className="text-slate-900">Conseil :</strong> cochez également le{' '}
                      <strong>Français</strong> ou l’<strong>Anglais</strong> en parallèle pour assurer une vitesse de diffusion immédiate.
                    </p>
                  )}
                </div>

                {/* 2. Conseil Format & Canal */}
                <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-1.5">
                  <div className="text-xs font-bold text-slate-900">
                    2. Recommandation format &amp; conversion
                  </div>
                  <p className="text-[11.5px] text-slate-600 leading-relaxed">
                    {inspectedMeta.strategicAdvice}
                  </p>
                </div>

                {/* 3. Pays où cette langue est commune */}
                {inspectedMeta.commonInCountries.length > 0 && (
                  <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-1 text-[11px]">
                    <div className="font-bold text-slate-700">Territoires fréquents :</div>
                    <div className="flex flex-wrap gap-1 text-slate-600">
                      {inspectedMeta.commonInCountries.slice(0, 8).map((cc) => (
                        <span key={`common-${cc}`} className="bg-slate-100 px-1.5 py-0.5 rounded text-[10.5px]">
                          {getCountryMeta(cc)?.countryName || cc}
                        </span>
                      ))}
                      {inspectedMeta.commonInCountries.length > 8 && (
                        <span className="text-slate-400 text-[10.5px]">
                          +{inspectedMeta.commonInCountries.length - 8}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {/* Active Selection Summary */}
                {!isAllSelected && selectedLanguages.length > 1 && (
                  <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 text-[11px] text-emerald-950 space-y-1">
                    <div className="font-bold">
                      Multi-sélection linguistique ({selectedLanguages.length} langues)
                    </div>
                    <p className="leading-relaxed">
                      Règle inclusive : tout éditeur parlant au moins une de ces langues sera éligible à la diffusion de votre campagne.
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-600 truncate">
                {isAllSelected ? (
                  <span className="font-semibold text-slate-900">Toutes langues acceptées (Recommandé)</span>
                ) : (
                  <>
                    <strong className="text-slate-900">{selectedLanguages.length}</strong> langue{selectedLanguages.length > 1 ? 's' : ''} sélectionnée{selectedLanguages.length > 1 ? 's' : ''} :{' '}
                    <span className="font-medium text-slate-800">
                      {selectedLanguages.map((code) => getLanguageMeta(code)?.label || code).join(', ')}
                    </span>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
              >
                Valider ({isAllSelected ? 'Toutes' : selectedLanguages.length})
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface LanguageChipsBarProps {
  selectedLanguages: string[];
  onChangeLanguages: (nextLanguages: string[], nextPrimary: string) => void;
  onOpenSelector: () => void;
}

export function LanguageChipsBar({
  selectedLanguages,
  onChangeLanguages,
  onOpenSelector,
}: LanguageChipsBarProps) {
  const isAll = selectedLanguages.length === 0 || selectedLanguages.includes('ALL');
  if (isAll) return null;

  const removeLanguage = (code: string) => {
    const next = selectedLanguages.filter((l) => l !== code);
    if (next.length === 0) {
      onChangeLanguages(['ALL'], 'ALL');
    } else {
      onChangeLanguages(next, next[0]);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
      <span className="text-slate-500 font-medium">Langues actives :</span>
      {selectedLanguages.map((code) => {
        const meta = getLanguageMeta(code);
        return (
          <button
            key={`chip-${code}`}
            type="button"
            onClick={() => removeLanguage(code)}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold hover:bg-emerald-100 transition-colors"
          >
            <span>{meta?.label || code.toUpperCase()}</span>
            <X className="w-3 h-3" />
          </button>
        );
      })}
      <button
        type="button"
        onClick={onOpenSelector}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:border-slate-300 transition-colors"
      >
        <Plus className="w-3 h-3" />
        <span>Ajouter langue</span>
      </button>
    </div>
  );
}
