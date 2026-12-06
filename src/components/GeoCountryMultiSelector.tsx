import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, Globe2, Plus, Search, ShieldCheck, Sparkles, Users, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { convertMoney, getDefaultCurrencyForCountry } from '../lib/formatters.ts';
import {
  CONTINENT_CATALOG,
  COUNTRY_PREFIX_CATALOG,
  LANGUAGE_CATALOG,
  REGIONAL_COUNTRY_PACKS,
  getContinentMeta,
  getCountryMeta,
  type ContinentId,
  type CountryPrefixOption,
} from '../lib/targetingCatalog.ts';

export interface GeoCountryAvailability {
  publishersCount: number;
  totalReach: number;
  feexpaySupported?: boolean;
  minLegalAge?: number;
  restrictedSectors?: string[];
}

export interface GeoCountryMultiSelectorProps {
  selectedCountries: string[];
  primaryCountry: string;
  onChangeCountries: (nextCountries: string[], nextPrimaryCountry: string) => void;
  billingCurrency: string;
  billingCountryCode: string;
  channelType?: string;
  countryAvailability?: Record<string, GeoCountryAvailability>;
  fxSummaryText?: string;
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

function formatLanguageLabels(codes: string[]): string {
  return codes
    .map((code) => LANGUAGE_CATALOG.find((l) => l.value === code)?.label || code.toUpperCase())
    .join(', ');
}

function buildFxAdviceText(
  targetMarketCurrency: string,
  billingCurrency: string,
  isPrimaryAndHasServerSummary: boolean,
  serverSummaryText?: string
): { converted: boolean; headline: string; detail: string } {
  const from = targetMarketCurrency.toUpperCase();
  const to = billingCurrency.toUpperCase();
  if (from === to) {
    return {
      converted: false,
      headline: `Même devise (${to}) · Zéro conversion`,
      detail: `Ce marché utilise la même devise que votre zone de facturation (${to}). Vos planchers CPV/CPM et votre budget s’appliquent directement sans écart de change.`,
    };
  }
  if (isPrimaryAndHasServerSummary && serverSummaryText) {
    return {
      converted: true,
      headline: `Conversion automatique ${from} → ${to}`,
      detail: `Votre portefeuille et vos paiements restent en ${to}. Le tarif de ce marché (${from}) est converti automatiquement (${serverSummaryText}).`,
    };
  }
  const sample = convertMoney(1, from, to);
  const formattedRate = sample >= 10
    ? Math.round(sample).toLocaleString('fr-FR')
    : sample.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  return {
    converted: true,
    headline: `Marché ${from} facturé chez vous en ${to}`,
    detail: `Vous payez toujours en ${to} avec vos moyens de paiement locaux. Barème cible converti automatiquement (1 ${from} ≈ ${formattedRate} ${to}).`,
  };
}

export function GeoCountryMultiSelector({
  selectedCountries,
  primaryCountry,
  onChangeCountries,
  billingCurrency,
  billingCountryCode,
  channelType,
  countryAvailability: externalAvailability,
  fxSummaryText,
  label = 'Pays ciblé(s) · Monde entier',
  open: controlledOpen,
  onOpenChange,
  hideTrigger = false,
}: GeoCountryMultiSelectorProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setIsOpen = (next: boolean) => {
    if (onOpenChange) onOpenChange(next);
    if (controlledOpen === undefined) setInternalOpen(next);
  };

  const [fetchedAvailability, setFetchedAvailability] = useState<Record<string, GeoCountryAvailability>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [activeContinent, setActiveContinent] = useState<'all' | ContinentId>('all');
  const [inspectedCode, setInspectedCode] = useState<string>(primaryCountry || selectedCountries[0] || 'BJ');

  const availability = externalAvailability ?? fetchedAvailability;

  useEffect(() => {
    if (externalAvailability) return;
    apiRequest<{ countryAvailability: Record<string, GeoCountryAvailability> }>('/api/v1/reference/country-availability')
      .then((res) => {
        if (res?.countryAvailability) setFetchedAvailability(res.countryAvailability);
      })
      .catch(() => {});
  }, [externalAvailability]);

  useEffect(() => {
    if (isOpen) {
      setInspectedCode(primaryCountry || selectedCountries[0] || 'BJ');
    }
  }, [isOpen, primaryCountry, selectedCountries]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const continentCounts = useMemo(() => {
    const counts: Record<'all' | ContinentId, number> = {
      all: COUNTRY_PREFIX_CATALOG.length,
      africa: 0,
      europe: 0,
      americas: 0,
      asia_middle_east: 0,
      oceania: 0,
    };
    for (const c of COUNTRY_PREFIX_CATALOG) {
      counts[c.continent] += 1;
    }
    return counts;
  }, []);

  const filteredCountries = useMemo(() => {
    const q = normalizeSearchText(searchQuery);
    return COUNTRY_PREFIX_CATALOG.filter((c) => {
      if (activeContinent !== 'all' && c.continent !== activeContinent) return false;
      if (!q) return true;
      const nameNorm = normalizeSearchText(c.countryName);
      const codeNorm = c.countryCode.toLowerCase();
      const subNorm = normalizeSearchText(c.subregion);
      const curNorm = getDefaultCurrencyForCountry(c.countryCode).toLowerCase();
      return (
        nameNorm.includes(q) ||
        codeNorm.includes(q) ||
        c.prefix.toLowerCase().includes(q) ||
        subNorm.includes(q) ||
        curNorm.includes(q)
      );
    });
  }, [activeContinent, searchQuery]);

  const groupedCountries = useMemo(() => {
    const groups = new Map<string, CountryPrefixOption[]>();
    for (const c of filteredCountries) {
      const key = c.subregion;
      const arr = groups.get(key) || [];
      arr.push(c);
      groups.set(key, arr);
    }
    return Array.from(groups.entries());
  }, [filteredCountries]);

  const toggleCountry = (code: string) => {
    const upper = code.toUpperCase();
    setInspectedCode(upper);
    const exists = selectedCountries.includes(upper);
    if (exists) {
      if (selectedCountries.length <= 1) return;
      const next = selectedCountries.filter((c) => c !== upper);
      const nextPrimary = primaryCountry === upper ? next[0] : primaryCountry;
      onChangeCountries(next, nextPrimary);
      return;
    }
    const next = [...selectedCountries, upper];
    onChangeCountries(next, primaryCountry || upper);
  };

  const makePrimary = (code: string) => {
    const upper = code.toUpperCase();
    setInspectedCode(upper);
    const next = selectedCountries.includes(upper)
      ? [upper, ...selectedCountries.filter((c) => c !== upper)]
      : [upper, ...selectedCountries];
    onChangeCountries(next, upper);
  };

  const applyRegionalPack = (codes: string[]) => {
    const validCodes = codes.map((c) => c.toUpperCase());
    const allAlreadySelected = validCodes.every((c) => selectedCountries.includes(c));
    if (allAlreadySelected) {
      const remaining = selectedCountries.filter((c) => !validCodes.includes(c));
      if (remaining.length > 0) {
        onChangeCountries(remaining, remaining.includes(primaryCountry) ? primaryCountry : remaining[0]);
      } else {
        onChangeCountries([validCodes[0]], validCodes[0]);
      }
      return;
    }
    const merged = Array.from(new Set([...selectedCountries, ...validCodes]));
    const nextPrimary = merged.includes(primaryCountry) ? primaryCountry : validCodes[0];
    onChangeCountries(merged, nextPrimary);
    setInspectedCode(validCodes[0]);
  };

  const selectAllVisible = () => {
    const visibleCodes = filteredCountries.map((c) => c.countryCode);
    if (visibleCodes.length === 0) return;
    const merged = Array.from(new Set([...selectedCountries, ...visibleCodes]));
    onChangeCountries(merged, primaryCountry || visibleCodes[0]);
  };

  const primaryMeta = getCountryMeta(primaryCountry || selectedCountries[0] || 'BJ');
  const billingMeta = getCountryMeta(billingCountryCode);
  const inspectedMeta = getCountryMeta(inspectedCode) || primaryMeta || COUNTRY_PREFIX_CATALOG[0];
  const inspectedContinentMeta = getContinentMeta(inspectedMeta.continent);
  const inspectedMarketCurrency = getDefaultCurrencyForCountry(inspectedMeta.countryCode);
  const inspectedAvail = availability[inspectedMeta.countryCode];
  const inspectedPubCount = inspectedAvail?.publishersCount ?? 0;
  const inspectedReach = inspectedAvail?.totalReach ?? 0;

  const fxAdvice = buildFxAdviceText(
    inspectedMarketCurrency,
    billingCurrency,
    inspectedMeta.countryCode === primaryCountry,
    fxSummaryText
  );

  const combinedSelectionStats = useMemo(() => {
    let publishers = 0;
    let reach = 0;
    for (const cc of selectedCountries) {
      const item = availability[cc];
      if (item) {
        publishers += item.publishersCount;
        reach += item.totalReach;
      }
    }
    return { publishers, reach };
  }, [selectedCountries, availability]);

  const triggerText = useMemo(() => {
    if (selectedCountries.length <= 1) {
      const single = getCountryMeta(selectedCountries[0] || primaryCountry || 'BJ');
      const cur = getDefaultCurrencyForCountry(single?.countryCode || 'BJ');
      return single ? `${single.countryName} (${single.countryCode}) · ${cur}` : primaryCountry;
    }
    const firstNames = selectedCountries
      .slice(0, 2)
      .map((cc) => getCountryMeta(cc)?.countryName || cc)
      .join(', ');
    const extra = selectedCountries.length > 2 ? ` +${selectedCountries.length - 2}` : '';
    return `${firstNames}${extra} (${selectedCountries.length} pays)`;
  }, [selectedCountries, primaryCountry]);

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
            className="w-full h-10 px-2.5 border border-slate-300 rounded-xl bg-white flex items-center justify-between gap-1.5 text-left hover:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 transition-colors"
          >
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <Globe2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="truncate text-xs font-semibold text-slate-900">{triggerText}</span>
            </span>
            <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
          </button>
        </>
      )}

      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Sélection géographique par continent"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-2.5 sm:p-5"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setIsOpen(false);
          }}
        >
          <div className="w-full max-w-4xl max-h-[90vh] flex flex-col bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-white">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                  Sélection géographique par continent ({COUNTRY_PREFIX_CATALOG.length} pays)
                </h3>
                <p className="text-[11px] text-slate-500 truncate">
                  Facturation ancrée chez vous ({billingMeta?.countryName || billingCountryCode} · {billingCurrency}) · Sélectionnez un ou plusieurs pays cibles (Pays Y)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Fermer le sélecteur de pays"
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 shrink-0 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Search, Continent Tabs & Regional Packs */}
            <div className="px-4 sm:px-5 py-3 border-b border-slate-200 bg-slate-50/70 space-y-2.5">
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Rechercher un pays, code ISO (FR, BJ, US), indicatif (+229) ou devise (EUR)..."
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
                    onClick={selectAllVisible}
                    className="px-3 py-1.5 text-[11px] font-semibold rounded-lg border border-slate-300 bg-white text-slate-700 hover:border-emerald-500 hover:text-emerald-700 whitespace-nowrap transition-colors"
                  >
                    + Tout ajouter ({filteredCountries.length})
                  </button>
                  {selectedCountries.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onChangeCountries([primaryCountry || selectedCountries[0]], primaryCountry || selectedCountries[0])}
                      className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-rose-700 hover:border-rose-300 whitespace-nowrap transition-colors"
                    >
                      Garder 1 pays
                    </button>
                  )}
                </div>
              </div>

              {/* Continent Segmented Tabs */}
              <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => setActiveContinent('all')}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    activeContinent === 'all'
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Monde entier ({continentCounts.all})
                </button>
                {CONTINENT_CATALOG.map((cont) => (
                  <button
                    key={cont.id}
                    type="button"
                    onClick={() => setActiveContinent(cont.id)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      activeContinent === cont.id
                        ? 'bg-slate-900 text-white'
                        : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {cont.shortLabel} ({continentCounts[cont.id]})
                  </button>
                ))}
              </div>

              {/* Quick Regional Packs */}
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-slate-500 font-medium mr-1">Packs rapides :</span>
                {REGIONAL_COUNTRY_PACKS.map((pack) => {
                  const fullyActive = pack.countryCodes.every((cc) => selectedCountries.includes(cc));
                  return (
                    <button
                      key={pack.id}
                      type="button"
                      title={pack.description}
                      onClick={() => applyRegionalPack(pack.countryCodes)}
                      className={`px-2.5 py-1 rounded-md border font-semibold whitespace-nowrap transition-colors ${
                        fullyActive
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-emerald-400'
                      }`}
                    >
                      {fullyActive ? '✓ ' : '+ '}
                      {pack.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Body: Country List (Left) + Live Strategic Advice (Right) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 min-h-0 overflow-hidden">
              {/* Country Multi-Select List */}
              <div className="lg:col-span-7 overflow-y-auto p-3 sm:p-4 border-b lg:border-b-0 lg:border-r border-slate-200 max-h-[38vh] lg:max-h-[54vh] space-y-4">
                {groupedCountries.length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-500">
                    Aucun pays trouvé pour « {searchQuery} ».
                  </div>
                ) : (
                  groupedCountries.map(([subregion, items]) => (
                    <div key={subregion} className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 px-1">
                        <span>{subregion}</span>
                        <span className="font-mono tabular-nums">{items.length}</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {items.map((c) => {
                          const isSelected = selectedCountries.includes(c.countryCode);
                          const isPrimary = primaryCountry === c.countryCode;
                          const isInspected = inspectedMeta.countryCode === c.countryCode;
                          const av = availability[c.countryCode];
                          const pubCount = av?.publishersCount ?? 0;
                          const marketCurrency = getDefaultCurrencyForCountry(c.countryCode);

                          return (
                            <div
                              key={c.countryCode}
                              onMouseEnter={() => setInspectedCode(c.countryCode)}
                              onFocus={() => setInspectedCode(c.countryCode)}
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
                                onClick={() => toggleCountry(c.countryCode)}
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
                                    {c.countryName}
                                  </span>
                                  <span className="block text-[10.5px] text-slate-500 truncate">
                                    {c.countryCode} · {c.prefix} · {marketCurrency}
                                    {' · '}
                                    <span className={pubCount > 0 ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                                      {pubCount > 0 ? `${pubCount} éditeur${pubCount > 1 ? 's' : ''}` : 'Émergent'}
                                    </span>
                                  </span>
                                </span>
                              </button>
                              {isSelected && !isPrimary && (
                                <button
                                  type="button"
                                  onClick={() => makePrimary(c.countryCode)}
                                  title="Définir comme pays de référence principal"
                                  className="text-[10px] font-semibold text-slate-500 hover:text-emerald-700 px-1.5 py-0.5 rounded border border-slate-200 bg-white shrink-0"
                                >
                                  Principal
                                </button>
                              )}
                              {isPrimary && (
                                <span className="text-[10px] font-bold text-emerald-700 shrink-0">
                                  Principal
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Right Column: Live Advice & Impact Panel */}
              <div className="lg:col-span-5 overflow-y-auto p-4 bg-slate-50/70 space-y-3.5 max-h-[38vh] lg:max-h-[54vh]">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-emerald-700 inline-flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5" />
                      Conseils &amp; Ce qui va se passer
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">
                      {inspectedMeta.countryCode} · {inspectedMeta.prefix}
                    </span>
                  </div>
                  <h4 className="text-base font-bold text-slate-900">
                    {inspectedMeta.countryName}
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    {inspectedContinentMeta.label} · {inspectedMeta.subregion}
                  </p>
                </div>

                {/* 1. Impact Devise & Facturation */}
                <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-1">
                  <div className="text-xs font-bold text-slate-900">
                    1. Facturation &amp; Devise · {fxAdvice.headline}
                  </div>
                  <p className="text-[11.5px] text-slate-600 leading-relaxed">
                    {fxAdvice.detail}
                  </p>
                </div>

                {/* 2. Disponibilité Réelle Éditeurs */}
                <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 inline-flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-emerald-600" />
                      2. Capacité réelle du réseau
                    </span>
                    <span className="text-[11px] font-mono tabular-nums font-bold text-slate-700">
                      {inspectedPubCount} éditeur{inspectedPubCount > 1 ? 's' : ''} actif{inspectedPubCount > 1 ? 's' : ''}
                    </span>
                  </div>
                  {inspectedPubCount > 0 ? (
                    <p className="text-[11.5px] text-slate-600 leading-relaxed">
                      Diffusion prête sur {inspectedMeta.countryName} (portée cumulée déclarée :{' '}
                      <strong className="font-mono tabular-nums text-slate-900">
                        {inspectedReach.toLocaleString('fr-FR')}
                      </strong>{' '}
                      pers.). Matching méritocratique actif dès validation.
                    </p>
                  ) : (
                    <p className="text-[11.5px] text-slate-600 leading-relaxed">
                      Marché émergent (0 éditeur local enregistré pour l’instant).{' '}
                      <strong className="text-slate-900">Conseil :</strong> cochez aussi un pack régional (UEMOA, CEMAC ou Diaspora) pour lancer la diffusion immédiatement sans attendre le recrutement local.
                    </p>
                  )}
                </div>

                {/* 3. Canaux, Langues & Conformité */}
                <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-1.5">
                  <div className="text-xs font-bold text-slate-900 inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    3. Stratégie &amp; Conformité locale
                  </div>
                  <p className="text-[11.5px] text-slate-600 leading-relaxed">
                    {inspectedContinentMeta.marketNote}
                  </p>
                  <div className="text-[11px] text-slate-700 space-y-1 pt-1 border-t border-slate-100">
                    <div>
                      <span className="text-slate-500">Canaux recommandés :</span>{' '}
                      <strong>{inspectedContinentMeta.recommendedChannels.join(' · ')}</strong>
                      {channelType ? ` (actuel : ${channelType})` : ''}
                    </div>
                    <div>
                      <span className="text-slate-500">Langues conseillées :</span>{' '}
                      <strong>{formatLanguageLabels(inspectedMeta.recommendedLanguages)}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Âge minimum &amp; sécurité :</span>{' '}
                      <span>
                        {inspectedAvail?.minLegalAge ?? 18}+ ans requis · Protection anti-VPN et anti-proxy active pour garantir une audience authentique.
                      </span>
                    </div>
                  </div>
                </div>

                {/* Combined Multi-Country Summary when >1 selected */}
                {selectedCountries.length > 1 && (
                  <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 text-[11px] text-emerald-950 space-y-1">
                    <div className="font-bold">
                      Diffusion multi-pays activée ({selectedCountries.length} pays)
                    </div>
                    <p className="leading-relaxed">
                      Votre budget en <strong>{billingCurrency}</strong> sera réparti automatiquement sur {selectedCountries.length} marchés selon la disponibilité des éditeurs ({combinedSelectionStats.publishers} éditeur{combinedSelectionStats.publishers > 1 ? 's' : ''} actif{combinedSelectionStats.publishers > 1 ? 's' : ''} cumulés).
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-600 truncate">
                <strong className="text-slate-900">{selectedCountries.length}</strong> pays sélectionné{selectedCountries.length > 1 ? 's' : ''}{' '}
                <span aria-hidden="true">·</span>{' '}
                Principal : <strong className="text-slate-900">{primaryMeta?.countryName || primaryCountry}</strong>{' '}
                <span aria-hidden="true">·</span>{' '}
                Paiement en <strong className="text-emerald-700">{billingCurrency}</strong>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
              >
                Appliquer la sélection ({selectedCountries.length})
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface GeoMultiCountryBarProps {
  selectedCountries: string[];
  primaryCountry: string;
  onChangeCountries: (nextCountries: string[], nextPrimaryCountry: string) => void;
  onOpenExplorer: () => void;
  billingCurrency: string;
  billingCountryCode: string;
  variant?: 'compact' | 'card';
}

export function GeoMultiCountryBar({
  selectedCountries,
  primaryCountry,
  onChangeCountries,
  onOpenExplorer,
  billingCurrency,
  billingCountryCode,
  variant = 'compact',
}: GeoMultiCountryBarProps) {
  const removeCountry = (code: string) => {
    if (selectedCountries.length <= 1) return;
    const next = selectedCountries.filter((c) => c !== code);
    const nextPrimary = primaryCountry === code ? next[0] : primaryCountry;
    onChangeCountries(next, nextPrimary);
  };

  const togglePack = (codes: string[]) => {
    const upperCodes = codes.map((c) => c.toUpperCase());
    const allActive = upperCodes.every((c) => selectedCountries.includes(c));
    if (allActive) {
      const remaining = selectedCountries.filter((c) => !upperCodes.includes(c));
      if (remaining.length > 0) {
        onChangeCountries(remaining, remaining.includes(primaryCountry) ? primaryCountry : remaining[0]);
      } else {
        onChangeCountries([upperCodes[0]], upperCodes[0]);
      }
      return;
    }
    const merged = Array.from(new Set([...selectedCountries, ...upperCodes]));
    onChangeCountries(merged, primaryCountry || upperCodes[0]);
  };

  const visibleSelected = selectedCountries.slice(0, 7);
  const hiddenCount = Math.max(0, selectedCountries.length - visibleSelected.length);

  if (variant === 'card') {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 space-y-2 text-[11px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold text-emerald-950">
            Paiement ancré chez vous ({billingCountryCode} · {billingCurrency}) — Diffusion multi-pays mondiale :
          </span>
          <span className="font-mono text-emerald-800 font-semibold tabular-nums">
            {selectedCountries.length} pays ciblé{selectedCountries.length > 1 ? 's' : ''}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {visibleSelected.map((cc) => {
            const meta = getCountryMeta(cc);
            const canRemove = selectedCountries.length > 1;
            return (
              <button
                key={`multi-selected-${cc}`}
                type="button"
                onClick={() => (canRemove ? removeCountry(cc) : onOpenExplorer())}
                title={canRemove ? `Retirer ${meta?.countryName || cc}` : 'Modifier la sélection géographique'}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700 transition-colors"
              >
                <span>{cc} · {meta?.countryName || cc}</span>
                {canRemove && <X className="w-3 h-3" />}
              </button>
            );
          })}
          {hiddenCount > 0 && (
            <button
              type="button"
              onClick={onOpenExplorer}
              className="px-2.5 py-1 rounded-lg bg-emerald-100 border border-emerald-300 text-emerald-900 font-semibold hover:bg-emerald-200 transition-colors"
            >
              +{hiddenCount} autre{hiddenCount > 1 ? 's' : ''}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenExplorer}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-800 font-semibold hover:border-emerald-500 hover:text-emerald-700 transition-colors"
          >
            <Plus className="w-3 h-3" />
            <span>Explorer par continent (200+ pays)</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="text-emerald-900/80 font-medium">Zones rapides :</span>
          {REGIONAL_COUNTRY_PACKS.slice(0, 4).map((pack) => {
            const active = pack.countryCodes.every((cc) => selectedCountries.includes(cc));
            return (
              <button
                key={`card-pack-${pack.id}`}
                type="button"
                onClick={() => togglePack(pack.countryCodes)}
                className={`px-2 py-0.5 rounded-md border font-semibold transition-colors ${
                  active
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'bg-white border-emerald-200 text-emerald-900 hover:border-emerald-400'
                }`}
              >
                {active ? '✓ ' : '+ '}
                {pack.shortLabel}
              </button>
            );
          })}
        </div>

        <p className="text-[10.5px] text-emerald-900/90 leading-relaxed">
          Votre facturation et vos modes de paiement locaux restent toujours en <strong>{billingCurrency}</strong>, même si vous ciblez l’international. WhatsAds lutte activement contre l’usage de VPN et proxys pour préserver l’équité tarifaire.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80 text-[11px]">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-semibold text-slate-700 mr-0.5">Diffusion multi-pays :</span>
        {visibleSelected.map((cc) => {
          const meta = getCountryMeta(cc);
          const canRemove = selectedCountries.length > 1;
          return (
            <button
              key={`sim-sel-${cc}`}
              type="button"
              onClick={() => (canRemove ? removeCountry(cc) : onOpenExplorer())}
              title={canRemove ? `Retirer ${meta?.countryName || cc}` : 'Choisir un autre pays'}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 text-white border border-emerald-600 font-semibold hover:bg-emerald-700 transition-colors"
            >
              <span>{cc} · {meta?.countryName || cc}</span>
              {canRemove && <X className="w-3 h-3" />}
            </button>
          );
        })}
        {hiddenCount > 0 && (
          <button
            type="button"
            onClick={onOpenExplorer}
            className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold hover:bg-emerald-100 transition-colors"
          >
            +{hiddenCount} autres
          </button>
        )}
        {REGIONAL_COUNTRY_PACKS.slice(0, 3).map((pack) => {
          const active = pack.countryCodes.every((cc) => selectedCountries.includes(cc));
          return (
            <button
              key={`sim-pack-${pack.id}`}
              type="button"
              onClick={() => togglePack(pack.countryCodes)}
              className={`px-2 py-0.5 rounded-md border font-semibold transition-colors ${
                active
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200 hover:border-emerald-400 hover:text-emerald-700'
              }`}
            >
              {active ? '✓ ' : '+ '}
              {pack.shortLabel}
            </button>
          );
        })}
        <button
          type="button"
          onClick={onOpenExplorer}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-300 bg-white text-slate-800 font-semibold hover:border-emerald-500 hover:text-emerald-700 transition-colors"
        >
          <Globe2 className="w-3 h-3 text-emerald-600" />
          <span>Tous les continents</span>
        </button>
      </div>
      <span className="text-[10.5px] text-slate-500 ml-auto">
        Payez en <strong className="text-slate-700">{billingCurrency}</strong> ({billingCountryCode}) · diffusez sur{' '}
        <strong className="text-slate-700">{selectedCountries.length}</strong> pays
      </span>
    </div>
  );
}
