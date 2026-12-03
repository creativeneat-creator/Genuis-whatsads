import { useEffect, useState } from 'react';
import { BellRing, Image as ImageIcon, Lightbulb, PlayCircle, FileText, X, ArrowRight } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime } from '../lib/formatters.ts';
import { SmartFilterBar, matchesSmartQuery } from './SmartFilterBar.tsx';

export interface TipItem {
  id: string;
  target_role: string;
  title: string;
  content_type: 'text' | 'image' | 'video';
  media_url?: string | null;
  body_text: string;
  active: number | boolean;
  created_at: string;
}

export function TipInPushBanner({ onOpenTips }: { onOpenTips?: () => void }) {
  const [tips, setTips] = useState<TipItem[]>([]);
  const [dismissedId, setDismissedId] = useState<string | null>(() => {
    try {
      return window.sessionStorage.getItem('whatsads_dismissed_tip');
    } catch {
      return null;
    }
  });

  useEffect(() => {
    apiRequest<{ tips: TipItem[] }>('/api/v1/tips')
      .then((res) => setTips(res.tips || []))
      .catch(() => {});
  }, []);

  const latestTip = tips[0];
  if (!latestTip || latestTip.id === dismissedId) return null;

  const dismiss = () => {
    setDismissedId(latestTip.id);
    try {
      window.sessionStorage.setItem('whatsads_dismissed_tip', latestTip.id);
    } catch {}
  };

  return (
    <div className="bg-gradient-to-r from-amber-50 via-white to-emerald-50 dark:from-slate-900 dark:via-[#121c30] dark:to-emerald-950/40 border border-amber-200 dark:border-amber-700/45 rounded-2xl p-3.5 sm:p-4 shadow-xs flex items-start justify-between gap-3">
      <div className="flex items-start gap-3 min-w-0">
        <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0 mt-0.5">
          <BellRing className="w-4 h-4" />
        </div>
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2 py-0.5 rounded-md bg-amber-500 text-white text-[10px] font-extrabold uppercase tracking-wider">
              Conseil du jour
            </span>
            <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">{latestTip.title}</span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">{latestTip.body_text}</p>
          {onOpenTips && (
            <button
              type="button"
              onClick={onOpenTips}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 pt-0.5"
            >
              Voir toutes les astuces ({tips.length}) <ArrowRight className="w-3 h-3" />
            </button>
          )}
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

export function TipsPanel() {
  const [tips, setTips] = useState<TipItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState<'all' | 'text' | 'image' | 'video'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    setLoading(true);
    apiRequest<{ tips: TipItem[] }>('/api/v1/tips')
      .then((res) => setTips(res.tips || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const filtered = tips.filter((t) => {
    if (filterType !== 'all' && t.content_type !== filterType) return false;
    return matchesSmartQuery(searchQuery, t.title, t.body_text, t.content_type, t.target_role);
  });

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
            <Lightbulb className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900">Astuces & Guides Pratiques</h3>
            <p className="text-xs text-slate-500">
              Conseils officiels WhatsAds en texte, image et vidéo pour optimiser vos performances.
            </p>
          </div>
        </div>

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

      <SmartFilterBar
        query={searchQuery}
        onQueryChange={setSearchQuery}
        placeholder="Rechercher une astuce ou un guide par mot-clé..."
        totalCount={tips.length}
        filteredCount={filtered.length}
        unitLabel="astuce(s)"
        onReset={() => {
          setSearchQuery('');
          setFilterType('all');
        }}
      />

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center text-xs text-slate-500">
          Chargement des astuces...
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center text-xs text-slate-500">
          Aucune astuce disponible dans cette catégorie pour le moment.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((tip) => (
            <article
              key={tip.id}
              className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-2xs flex flex-col justify-between"
            >
              <div>
                {tip.content_type === 'image' && tip.media_url && (
                  <div className="aspect-video bg-slate-100 overflow-hidden">
                    <img
                      src={tip.media_url}
                      alt={tip.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
                {tip.content_type === 'video' && tip.media_url && (
                  <div className="aspect-video bg-slate-950 overflow-hidden">
                    <video
                      src={tip.media_url}
                      controls
                      preload="metadata"
                      className="w-full h-full object-contain"
                    />
                  </div>
                )}
                <div className="p-4 sm:p-5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-bold uppercase">
                      {tip.content_type === 'video' ? (
                        <PlayCircle className="w-3 h-3 text-emerald-600" />
                      ) : tip.content_type === 'image' ? (
                        <ImageIcon className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <FileText className="w-3 h-3 text-emerald-600" />
                      )}
                      {tip.content_type === 'video' ? 'Vidéo' : tip.content_type === 'image' ? 'Image' : 'Texte'}
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">{formatDateTime(tip.created_at)}</span>
                  </div>
                  <h4 className="text-sm font-extrabold text-slate-900">{tip.title}</h4>
                  <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">{tip.body_text}</p>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
