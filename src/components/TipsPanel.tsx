import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  Image as ImageIcon,
  Lightbulb,
  Pin,
  PlayCircle,
  Shuffle,
  Sparkles,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime } from '../lib/formatters.ts';
import {
  formatRemainingPriority,
  getTipCategoryMeta,
  isHighPurchaseWindowNow,
  isMonthlyCycleWindowNow,
  isSafeMediaUrl,
  isTipPriorityActive,
  isWhatsAppPeakHourNow,
  TIP_CATEGORIES,
} from '../lib/tipCategories.ts';
import { SmartFilterBar, matchesSmartQuery } from './SmartFilterBar.tsx';

export interface TipItem {
  id: string;
  target_role: string;
  category?: string;
  title: string;
  badge_label?: string | null;
  content_type: 'text' | 'image' | 'video';
  media_url?: string | null;
  body_text: string;
  copy_template?: string | null;
  active: number | boolean;
  pinned_priority_until?: string | null;
  created_at: string;
  updated_at?: string | null;
}

interface TipsApiResponse {
  tips: TipItem[];
  pinnedTip?: TipItem | null;
  isPriorityPinned?: boolean;
  priorityRemainingSeconds?: number;
}

const APPLIED_TIPS_STORAGE_KEY = 'whatsads_applied_tips_v1';

function readAppliedTipIds(): string[] {
  try {
    const raw = window.localStorage.getItem(APPLIED_TIPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function TipInPushBanner({ onOpenTips }: { onOpenTips?: () => void }) {
  const [tips, setTips] = useState<TipItem[]>([]);
  const [featuredTip, setFeaturedTip] = useState<TipItem | null>(null);
  const [isPriorityPinned, setIsPriorityPinned] = useState(false);
  const [copiedBanner, setCopiedBanner] = useState(false);
  const [dismissedId, setDismissedId] = useState<string | null>(() => {
    try {
      return window.sessionStorage.getItem('whatsads_dismissed_tip');
    } catch {
      return null;
    }
  });

  useEffect(() => {
    apiRequest<TipsApiResponse>('/api/v1/tips')
      .then((res) => {
        const list = res.tips || [];
        setTips(list);
        if (res.pinnedTip) {
          setFeaturedTip(res.pinnedTip);
          setIsPriorityPinned(Boolean(res.isPriorityPinned));
        } else if (list.length > 0) {
          setFeaturedTip(list[Math.floor(Math.random() * list.length)]);
          setIsPriorityPinned(false);
        }
      })
      .catch(() => {});
  }, []);

  const pickAnotherRandomTip = () => {
    if (tips.length <= 1) return;
    const pool = tips.filter((t) => t.id !== featuredTip?.id);
    const next = pool[Math.floor(Math.random() * pool.length)] || tips[0];
    setFeaturedTip(next);
    setIsPriorityPinned(isTipPriorityActive(next.pinned_priority_until));
    setCopiedBanner(false);
  };

  const handleCopyTemplate = async () => {
    if (!featuredTip?.copy_template) return;
    try {
      await navigator.clipboard.writeText(featuredTip.copy_template);
      setCopiedBanner(true);
      window.setTimeout(() => setCopiedBanner(false), 2000);
    } catch {}
  };

  if (!featuredTip || featuredTip.id === dismissedId) return null;

  const priorityActive = isPriorityPinned || isTipPriorityActive(featuredTip.pinned_priority_until);
  const remainingLabel = priorityActive ? formatRemainingPriority(featuredTip.pinned_priority_until) : null;
  const categoryMeta = getTipCategoryMeta(featuredTip.category);

  const dismiss = () => {
    setDismissedId(featuredTip.id);
    try {
      window.sessionStorage.setItem('whatsads_dismissed_tip', featuredTip.id);
    } catch {}
  };

  return (
    <div
      className={`rounded-2xl p-3.5 sm:p-4 shadow-xs flex items-start justify-between gap-3 border transition-colors ${
        priorityActive
          ? 'bg-gradient-to-r from-emerald-50 via-white to-amber-50 dark:from-emerald-950/50 dark:via-[#121c30] dark:to-amber-950/40 border-emerald-300 dark:border-emerald-700/60'
          : 'bg-gradient-to-r from-amber-50 via-white to-emerald-50 dark:from-slate-900 dark:via-[#121c30] dark:to-emerald-950/40 border-amber-200 dark:border-amber-700/45'
      }`}
    >
      <div className="flex items-start gap-3 min-w-0 flex-1">
        <div
          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
            priorityActive
              ? 'bg-emerald-600 text-white shadow-xs'
              : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
          }`}
        >
          {priorityActive ? <BellRing className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
        </div>
        <div className="min-w-0 space-y-1.5 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            {priorityActive ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-extrabold uppercase tracking-wider">
                <Sparkles className="w-3 h-3" />
                Nouveauté · Épinglé 24h{remainingLabel ? ` (${remainingLabel})` : ''}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500 text-white text-[10px] font-extrabold uppercase tracking-wider">
                <Pin className="w-2.5 h-2.5" />
                Épinglé · Aléatoire
              </span>
            )}
            <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${categoryMeta.badgeClass}`}>
              {categoryMeta.shortLabel}
            </span>
            {featuredTip.badge_label && (
              <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-semibold">
                {featuredTip.badge_label}
              </span>
            )}
          </div>

          <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-snug">
            {featuredTip.title}
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
            {featuredTip.body_text}
          </p>

          <div className="flex items-center flex-wrap gap-3 pt-0.5">
            {onOpenTips && (
              <button
                type="button"
                onClick={onOpenTips}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300"
              >
                Voir toutes les astuces ({tips.length}) <ArrowRight className="w-3 h-3" />
              </button>
            )}
            {featuredTip.copy_template && (
              <button
                type="button"
                onClick={() => void handleCopyTemplate()}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-300 bg-white/80 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 px-2 py-0.5 rounded-lg"
              >
                {copiedBanner ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-600" />
                    Modèle copié
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    Copier le modèle
                  </>
                )}
              </button>
            )}
            {tips.length > 1 && !priorityActive && (
              <button
                type="button"
                onClick={pickAnotherRandomTip}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <Shuffle className="w-3 h-3" />
                Autre astuce
              </button>
            )}
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={dismiss}
        aria-label="Masquer cette astuce"
        className="w-7 h-7 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center shrink-0"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

export type AgencyTipShortcutTab = 'clients' | 'overview' | 'spectators' | 'invoices' | 'profile';

export function TipsPanel({
  onCreateCampaign,
  onNavigateAgencyTab,
}: {
  onCreateCampaign?: () => void;
  onNavigateAgencyTab?: (tab: AgencyTipShortcutTab) => void;
} = {}) {
  const [tips, setTips] = useState<TipItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState<'all' | 'text' | 'image' | 'video'>('all');
  const [filterCategory, setFilterCategory] = useState<string>('ALL');
  const [onlyPending, setOnlyPending] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [appliedIds, setAppliedIds] = useState<string[]>(() => readAppliedTipIds());

  useEffect(() => {
    setLoading(true);
    apiRequest<TipsApiResponse>('/api/v1/tips')
      .then((res) => setTips(res.tips || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const toggleApplied = useCallback((tipId: string) => {
    setAppliedIds((prev) => {
      const next = prev.includes(tipId) ? prev.filter((id) => id !== tipId) : [...prev, tipId];
      try {
        window.localStorage.setItem(APPLIED_TIPS_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const handleCopy = async (tipId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(tipId);
      window.setTimeout(() => setCopiedId((curr) => (curr === tipId ? null : curr)), 2200);
    } catch {}
  };

  const peakStatus = useMemo(() => isWhatsAppPeakHourNow(), []);
  const purchaseWindowStatus = useMemo(() => isHighPurchaseWindowNow(), []);
  const monthlyCycleStatus = useMemo(() => isMonthlyCycleWindowNow(), []);

  const availableCategories = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const t of tips) {
      const cat = t.category || 'general';
      counts[cat] = (counts[cat] || 0) + 1;
    }
    return TIP_CATEGORIES.filter((c) => (counts[c.id] || 0) > 0).map((c) => ({
      ...c,
      count: counts[c.id] || 0,
    }));
  }, [tips]);

  const appliedCountInTips = useMemo(
    () => tips.filter((t) => appliedIds.includes(t.id)).length,
    [tips, appliedIds]
  );

  const filtered = useMemo(() => {
    const nowMs = Date.now();
    return tips
      .filter((t) => {
        if (filterType !== 'all' && t.content_type !== filterType) return false;
        if (filterCategory !== 'ALL' && (t.category || 'general') !== filterCategory) return false;
        if (onlyPending && appliedIds.includes(t.id)) return false;
        return matchesSmartQuery(
          searchQuery,
          t.title,
          t.body_text,
          t.copy_template || '',
          t.badge_label || '',
          getTipCategoryMeta(t.category).label,
          t.content_type,
          t.target_role
        );
      })
      .sort((a, b) => {
        const aPrio = isTipPriorityActive(a.pinned_priority_until, nowMs) ? 1 : 0;
        const bPrio = isTipPriorityActive(b.pinned_priority_until, nowMs) ? 1 : 0;
        if (aPrio !== bPrio) return bPrio - aPrio;
        return Date.parse(b.created_at) - Date.parse(a.created_at);
      });
  }, [tips, filterType, filterCategory, onlyPending, appliedIds, searchQuery]);

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
              <Lightbulb className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                Astuces &amp; Guides Pratiques
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Conseils officiels WhatsAds classés par thématique pour booster vos vues réelles et vos gains.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {tips.length > 0 && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>
                  {appliedCountInTips} / {tips.length} appliquée(s)
                </span>
              </div>
            )}

            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 dark:border dark:border-slate-700 rounded-xl text-xs">
              {(
                [
                  { id: 'all', label: 'Tout' },
                  { id: 'text', label: 'Texte' },
                  { id: 'image', label: 'Images' },
                  { id: 'video', label: 'Vidéos' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilterType(f.id)}
                  className={`px-2.5 py-1.5 rounded-lg font-bold transition-colors ${
                    filterType === f.id
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Category Filter Tabs */}
        {availableCategories.length > 1 && (
          <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setFilterCategory('ALL')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                filterCategory === 'ALL'
                  ? 'bg-slate-900 dark:bg-emerald-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Toutes ({tips.length})
            </button>
            {availableCategories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setFilterCategory(cat.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                  filterCategory === cat.id
                    ? 'bg-slate-900 dark:bg-emerald-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {cat.shortLabel} ({cat.count})
              </button>
            ))}
            <button
              type="button"
              onClick={() => setOnlyPending((prev) => !prev)}
              className={`ml-auto px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                onlyPending
                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              À appliquer uniquement
            </button>
          </div>
        )}
      </div>

      <SmartFilterBar
        query={searchQuery}
        onQueryChange={setSearchQuery}
        placeholder="Rechercher une astuce, un horaire, un modèle à copier..."
        totalCount={tips.length}
        filteredCount={filtered.length}
        unitLabel="astuce(s)"
        onReset={() => {
          setSearchQuery('');
          setFilterType('all');
          setFilterCategory('ALL');
          setOnlyPending(false);
        }}
      />

      {loading ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          Chargement des astuces...
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          Aucune astuce disponible dans cette catégorie pour le moment.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((tip) => {
            const catMeta = getTipCategoryMeta(tip.category);
            const isPriority = isTipPriorityActive(tip.pinned_priority_until);
            const priorityRemaining = isPriority ? formatRemainingPriority(tip.pinned_priority_until) : null;
            const isApplied = appliedIds.includes(tip.id);
            const isPeakTip =
              peakStatus.active &&
              (tip.id.includes('heures_forte_audience') ||
                tip.title.toLowerCase().includes('forte audience') ||
                tip.body_text.includes('7h30–9h'));
            const isPurchaseWindowTip =
              purchaseWindowStatus.active &&
              (tip.id.includes('fin_semaine_paie') ||
                tip.title.toLowerCase().includes('fin de semaine') ||
                tip.body_text.toLowerCase().includes('jours de paie'));
            const isMonthlyCycleTip =
              monthlyCycleStatus.active &&
              (tip.id.includes('synchroniser_temps_forts') ||
                tip.id.includes('honoraires_bps_factures') ||
                tip.title.toLowerCase().includes('temps forts') ||
                tip.title.toLowerCase().includes('factures'));
            const canLaunchCampaign =
              Boolean(onCreateCampaign) &&
              (tip.category === 'offer_creative' || tip.category === 'campaign_setup');

            let agencyShortcut: { tab: AgencyTipShortcutTab; label: string } | null = null;
            if (onNavigateAgencyTab && tip.target_role === 'agency') {
              if (tip.id.includes('spectateurs') || tip.category === 'agency_roi') {
                agencyShortcut = { tab: 'spectators', label: 'Ouvrir Spectateurs & Trafic' };
              } else if (tip.id.includes('plafond_budget') || tip.id.includes('marque_blanche')) {
                agencyShortcut = { tab: 'clients', label: 'Ouvrir Clients & Plafonds' };
              } else if (tip.id.includes('honoraires_bps') || tip.id.includes('pack_mensuel')) {
                agencyShortcut = { tab: 'invoices', label: 'Ouvrir Factures' };
              } else if (tip.category === 'agency_ops' || tip.category === 'agency_margin') {
                agencyShortcut = { tab: 'overview', label: 'Ouvrir Campagnes' };
              }
            }
            const safeMedia = isSafeMediaUrl(tip.media_url);

            return (
              <article
                key={tip.id}
                className={`bg-white dark:bg-slate-900 rounded-3xl overflow-hidden shadow-2xs flex flex-col justify-between border transition-colors ${
                  isPriority
                    ? 'border-emerald-300 dark:border-emerald-700/70 ring-1 ring-emerald-500/15'
                    : isApplied
                    ? 'border-emerald-200/80 dark:border-emerald-900/60'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div>
                  {tip.content_type === 'image' && safeMedia && tip.media_url && (
                    <div className="aspect-video bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <img src={tip.media_url} alt={tip.title} className="w-full h-full object-cover" />
                    </div>
                  )}
                  {tip.content_type === 'video' && safeMedia && tip.media_url && (
                    <div className="aspect-video bg-slate-950 overflow-hidden">
                      <video src={tip.media_url} controls preload="metadata" className="w-full h-full object-contain" />
                    </div>
                  )}

                  <div className="p-4 sm:p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {isPriority && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-600 text-white text-[10px] font-extrabold uppercase">
                            <Sparkles className="w-3 h-3" />
                            Nouveau · Épinglé{priorityRemaining ? ` (${priorityRemaining})` : ''}
                          </span>
                        )}
                        <span className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${catMeta.badgeClass}`}>
                          {catMeta.label}
                        </span>
                        {tip.badge_label && (
                          <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-semibold">
                            {tip.badge_label}
                          </span>
                        )}
                        {tip.content_type !== 'text' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-bold uppercase">
                            {tip.content_type === 'video' ? (
                              <PlayCircle className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <ImageIcon className="w-3 h-3 text-emerald-600" />
                            )}
                            {tip.content_type === 'video' ? 'Vidéo' : 'Image'}
                          </span>
                        )}
                      </div>
                      <span className="inline-flex items-center gap-1 text-[10px] font-mono text-slate-400">
                        <FileText className="w-3 h-3" />
                        {formatDateTime(tip.updated_at || tip.created_at)}
                      </span>
                    </div>

                    {isPeakTip && peakStatus.slotLabel && (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                        <Clock className="w-3.5 h-3.5 text-amber-600" />
                        {peakStatus.slotLabel}
                      </div>
                    )}

                    {isPurchaseWindowTip && purchaseWindowStatus.slotLabel && (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                        <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                        {purchaseWindowStatus.slotLabel}
                      </div>
                    )}

                    {isMonthlyCycleTip && monthlyCycleStatus.slotLabel && (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 text-[11px] font-bold text-indigo-800 dark:text-indigo-300">
                        <Clock className="w-3.5 h-3.5 text-indigo-600" />
                        {monthlyCycleStatus.slotLabel}
                      </div>
                    )}

                    <h4 className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug">{tip.title}</h4>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                      {tip.body_text}
                    </p>

                    {tip.copy_template && (
                      <div className="rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            Modèle prêt à copier-coller
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopy(tip.id, tip.copy_template!)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition-colors"
                          >
                            {copiedId === tip.id ? (
                              <>
                                <Check className="w-3 h-3" />
                                Copié !
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                Copier le texte
                              </>
                            )}
                          </button>
                        </div>
                        <p className="text-xs text-slate-800 dark:text-slate-200 whitespace-pre-line leading-relaxed select-all">
                          {tip.copy_template}
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                <div className="px-4 sm:px-5 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 flex items-center justify-between gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => toggleApplied(tip.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                      isApplied
                        ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                        : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <CheckCircle2 className={`w-3.5 h-3.5 ${isApplied ? 'text-emerald-600' : 'text-slate-400'}`} />
                    {isApplied ? 'Appliquée' : 'Marquer comme appliquée'}
                  </button>

                  {canLaunchCampaign && onCreateCampaign && (
                    <button
                      type="button"
                      onClick={onCreateCampaign}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
                    >
                      <span>Lancer une campagne</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {agencyShortcut && onNavigateAgencyTab && (
                    <button
                      type="button"
                      onClick={() => onNavigateAgencyTab(agencyShortcut.tab)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
                    >
                      <span>{agencyShortcut.label}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
