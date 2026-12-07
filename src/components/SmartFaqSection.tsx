import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  HelpCircle,
  Megaphone,
  MessageSquare,
  Search,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { trackGenuisEvent, type FaqCategory, type PublicFaqItem } from '../lib/siteConfig.ts';

interface SmartFaqSectionProps {
  faqs: PublicFaqItem[];
  onOpenContact?: (prefillQuestion?: string) => void;
}

const CATEGORY_META: Record<
  FaqCategory,
  { label: string; shortLabel: string; badgeCls: string; icon: typeof Sparkles }
> = {
  general: {
    label: 'Essentiel',
    shortLabel: 'Essentiel',
    badgeCls: 'bg-slate-100 text-slate-700 border-slate-200',
    icon: Sparkles,
  },
  advertiser: {
    label: 'Annonceurs',
    shortLabel: 'Annonceur',
    badgeCls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    icon: Megaphone,
  },
  publisher: {
    label: 'Éditeurs & Créateurs',
    shortLabel: 'Éditeur',
    badgeCls: 'bg-sky-50 text-sky-800 border-sky-200',
    icon: Users,
  },
  agency: {
    label: 'Agences',
    shortLabel: 'Agence',
    badgeCls: 'bg-amber-50 text-amber-800 border-amber-200',
    icon: Building2,
  },
};

const QUICK_TOPICS = ['WhatsApp', 'YouTube', 'TikTok', 'Carte & Geo-Matrix', 'Retrait & PIN', '195+ Pays', 'Mobile Money', 'Anti-fraude', 'Agence'];

function normalizeSearchText(str: string): string {
  return (str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function renderHighlightedText(text: string, query: string): ReactNode {
  const cleanQuery = query.trim();
  if (!cleanQuery || cleanQuery.length < 2) return text;

  const escaped = cleanQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try {
    const regex = new RegExp(`(${escaped})`, 'ig');
    const parts = text.split(regex);
    if (parts.length <= 1) return text;
    return parts.map((part, idx) =>
      idx % 2 === 1 ? (
        <mark key={idx} className="bg-emerald-100 text-emerald-950 font-semibold px-0.5 rounded">
          {part}
        </mark>
      ) : (
        <span key={idx}>{part}</span>
      )
    );
  } catch {
    return text;
  }
}

export function SmartFaqSection({ faqs, onOpenContact }: SmartFaqSectionProps) {
  const [activeCategory, setActiveCategory] = useState<FaqCategory>('general');
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [showAllInCategory, setShowAllInCategory] = useState(false);
  const [votedMap, setVotedMap] = useState<Record<string, 'yes' | 'no'>>({});

  const viewedIdsRef = useRef<Set<string>>(new Set());
  const missTrackedRef = useRef<string>('');

  const availableCategories = useMemo(() => {
    const order: FaqCategory[] = ['general', 'advertiser', 'publisher', 'agency'];
    return order.filter((cat) => faqs.some((f) => f.category === cat));
  }, [faqs]);

  useEffect(() => {
    if (availableCategories.length > 0 && !availableCategories.includes(activeCategory)) {
      setActiveCategory(availableCategories[0]);
    }
  }, [availableCategories, activeCategory]);

  const normalizedQuery = normalizeSearchText(query.trim());
  const isSearching = normalizedQuery.length > 0;

  const categoryFaqs = useMemo(() => {
    return faqs.filter((item) => item.category === activeCategory);
  }, [faqs, activeCategory]);

  const visibleFaqs = useMemo(() => {
    if (isSearching) {
      const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
      return faqs
        .map((item) => {
          const hayQ = normalizeSearchText(item.question);
          const hayA = normalizeSearchText(item.answer);
          const hayT = normalizeSearchText(item.tags);
          const full = `${hayQ} ${hayT} ${hayA}`;
          const matchesAll = tokens.every((t) => full.includes(t));
          if (!matchesAll) return null;
          let score = 0;
          for (const t of tokens) {
            if (hayQ.includes(t)) score += 3;
            if (hayT.includes(t)) score += 2;
            if (hayA.includes(t)) score += 1;
          }
          return { item, score };
        })
        .filter((x): x is { item: PublicFaqItem; score: number } => x !== null)
        .sort((a, b) => b.score - a.score || a.item.sortOrder - b.item.sortOrder)
        .slice(0, 10)
        .map((x) => x.item);
    }

    return showAllInCategory ? categoryFaqs : categoryFaqs.slice(0, 8);
  }, [faqs, isSearching, normalizedQuery, categoryFaqs, showAllInCategory]);

  // Track missed searches silently once per search string
  useEffect(() => {
    if (isSearching && visibleFaqs.length === 0 && normalizedQuery.length >= 3) {
      if (missTrackedRef.current !== normalizedQuery) {
        missTrackedRef.current = normalizedQuery;
        trackGenuisEvent('faq_miss', `/#faq?q=${encodeURIComponent(query.trim().slice(0, 60))}`);
      }
    }
  }, [isSearching, visibleFaqs.length, normalizedQuery, query]);

  if (faqs.length === 0) {
    return null;
  }

  const handleToggleItem = (id: string) => {
    const nextOpen = openId === id ? null : id;
    setOpenId(nextOpen);

    if (nextOpen && !viewedIdsRef.current.has(nextOpen)) {
      viewedIdsRef.current.add(nextOpen);
      apiRequest(`/api/v1/public/faqs/${encodeURIComponent(nextOpen)}/feedback`, {
        method: 'POST',
        offlineQueueable: true,
        body: { action: 'view' },
      }).catch(() => {});
      trackGenuisEvent('faq_open', '/#faq');
    }
  };

  const handleVote = (id: string, vote: 'yes' | 'no') => {
    if (votedMap[id]) return;
    setVotedMap((prev) => ({ ...prev, [id]: vote }));
    apiRequest(`/api/v1/public/faqs/${encodeURIComponent(id)}/feedback`, {
      method: 'POST',
      offlineQueueable: true,
      body: { action: vote },
    }).catch(() => {});
  };

  return (
    <section id="faq" className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
      <div className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-8 shadow-sm space-y-5">
        {/* Compact Header + Direct Support Link */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="border-l-4 border-emerald-600 pl-3.5 space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-700">
              <HelpCircle className="w-3.5 h-3.5" />
              <span>Aide instantanée</span>
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight bg-gradient-to-r from-slate-950 via-emerald-950 to-emerald-700 bg-clip-text text-transparent">
              Questions fréquentes &amp; Réponses intelligentes
            </h2>
            <p className="text-xs text-slate-500">
              Trouvez une réponse immédiate selon votre profil ou recherchez un mot-clé.
            </p>
          </div>

          {onOpenContact && (
            <button
              type="button"
              onClick={() => onOpenContact()}
              className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3.5 min-h-[38px] rounded-xl border border-slate-200 hover:border-emerald-400 bg-slate-50 hover:bg-emerald-50/70 text-xs font-semibold text-slate-800 hover:text-emerald-800 transition-colors whitespace-nowrap"
            >
              <MessageSquare className="w-3.5 h-3.5 text-emerald-600" />
              <span>Contacter le support</span>
            </button>
          )}
        </div>

        {/* Smart Search Bar + Quick Topics */}
        <div className="space-y-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setOpenId(null);
              }}
              placeholder="Rechercher une question (ex : YouTube, WhatsApp, retrait PIN, 195+ pays, Mobile Money, litige...)"
              className="w-full h-11 pl-10 pr-10 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-emerald-500 focus:outline-none text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 transition-colors"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Effacer la recherche"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg hover:bg-slate-200/70 text-slate-500 inline-flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-slate-400 font-medium mr-1">Sujets fréquents :</span>
            {QUICK_TOPICS.map((topic) => {
              const active = normalizeSearchText(query.trim()) === normalizeSearchText(topic);
              return (
                <button
                  key={topic}
                  type="button"
                  onClick={() => {
                    setQuery(active ? '' : topic);
                    setOpenId(null);
                  }}
                  className={`px-2.5 py-1 rounded-lg border font-medium transition-colors ${
                    active
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-white border-slate-200 text-slate-600 hover:border-emerald-300 hover:text-emerald-800'
                  }`}
                >
                  {topic}
                </button>
              );
            })}
          </div>
        </div>

        {/* Role Tabs (shown when not actively typing a search query) */}
        {!isSearching ? (
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 border-b border-slate-100 pb-3">
            {availableCategories.map((cat) => {
              const meta = CATEGORY_META[cat];
              const Icon = meta.icon;
              const isActive = activeCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setActiveCategory(cat);
                    setOpenId(null);
                    setShowAllInCategory(false);
                  }}
                  className={`inline-flex items-center justify-center sm:justify-start gap-1.5 px-3.5 min-h-[38px] rounded-xl text-xs font-bold transition-all ${
                    isActive
                      ? 'bg-slate-900 dark:bg-emerald-600 text-white shadow-sm'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-emerald-400' : 'text-slate-500'}`} />
                  <span>{meta.label}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 text-xs text-slate-600 border-b border-slate-100 pb-2.5">
            <span>
              <strong className="text-slate-900">{visibleFaqs.length}</strong> réponse(s) trouvée(s) dans toutes les catégories
            </span>
            <button
              type="button"
              onClick={() => setQuery('')}
              className="text-emerald-700 font-semibold hover:underline"
            >
              Revenir aux onglets
            </button>
          </div>
        )}

        {/* Accordion List or Smart Contact Fallback */}
        {visibleFaqs.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center space-y-3">
            <p className="text-sm font-bold text-slate-900">
              Aucune réponse exacte trouvée pour « {query.trim()} »
            </p>
            <p className="text-xs text-slate-600 max-w-md mx-auto">
              Notre équipe basée sur place peut vous répondre rapidement par message direct, email ou WhatsApp.
            </p>
            {onOpenContact && (
              <button
                type="button"
                onClick={() => onOpenContact(query.trim())}
                className="inline-flex items-center gap-2 px-4 min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
              >
                <span>Poser cette question au support</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden bg-white">
            {visibleFaqs.map((item) => {
              const isOpen = openId === item.id;
              const meta = CATEGORY_META[item.category];
              const vote = votedMap[item.id];
              return (
                <div key={item.id} className={`transition-colors ${isOpen ? 'bg-emerald-50/25' : 'bg-white'}`}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => handleToggleItem(item.id)}
                    className="w-full px-4 sm:px-5 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors"
                  >
                    <div className="space-y-1 min-w-0">
                      {isSearching && (
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold ${meta.badgeCls}`}
                        >
                          {meta.shortLabel}
                        </span>
                      )}
                      <div className={`text-xs sm:text-sm font-bold leading-snug ${isOpen ? 'text-emerald-900' : 'text-slate-900'}`}>
                        {renderHighlightedText(item.question, query)}
                      </div>
                    </div>
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-emerald-600' : 'text-slate-400'
                      }`}
                    />
                  </button>

                  {isOpen && (
                    <div className="px-4 sm:px-5 pb-4 pt-0.5 space-y-3">
                      <p className="text-xs sm:text-[13px] text-slate-600 leading-relaxed">
                        {renderHighlightedText(item.answer, query)}
                      </p>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                        {vote ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-700 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Merci pour votre retour !
                          </span>
                        ) : (
                          <div className="flex items-center gap-2">
                            <span>Cette réponse vous aide ?</span>
                            <button
                              type="button"
                              onClick={() => handleVote(item.id, 'yes')}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 hover:border-emerald-400 hover:text-emerald-700 bg-white font-semibold transition-colors"
                            >
                              <ThumbsUp className="w-3 h-3" />
                              <span>Oui</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleVote(item.id, 'no')}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 hover:border-slate-300 hover:text-slate-800 bg-white font-semibold transition-colors"
                            >
                              <ThumbsDown className="w-3 h-3" />
                              <span>À préciser</span>
                            </button>
                          </div>
                        )}

                        {onOpenContact && (
                          <button
                            type="button"
                            onClick={() => onOpenContact(item.question)}
                            className="text-emerald-700 hover:text-emerald-800 font-semibold hover:underline"
                          >
                            Besoin de plus de détails ? Contacter →
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {!isSearching && categoryFaqs.length > 8 && (
          <div className="pt-2 text-center">
            <button
              type="button"
              onClick={() => setShowAllInCategory((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-4 min-h-[38px] rounded-xl border border-slate-200 hover:border-emerald-500 bg-slate-50 hover:bg-emerald-50/70 text-xs font-bold text-slate-700 hover:text-emerald-800 transition-colors"
            >
              <span>{showAllInCategory ? 'Afficher moins de questions' : `Voir toutes les questions de cette rubrique (${categoryFaqs.length})`}</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${showAllInCategory ? 'rotate-180' : ''}`} />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
