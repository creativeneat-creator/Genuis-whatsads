import { useState } from 'react';
import { Monitor, Smartphone, Eye, CheckCircle2, XCircle } from 'lucide-react';

export interface SimPlacementSuggestion {
  id: string;
  suggestedName: string;
  suggestedFormat: string;
  width: number;
  height: number;
  domZone: string;
  uxRiskLevel: string;
  rationale: string;
  status: string;
}

interface SmartPlacementSimulatorProps {
  siteDomain: string;
  suggestions: SimPlacementSuggestion[];
  onDecide?: (suggestionId: string, decision: 'accepted' | 'rejected') => void;
  decidingId?: string | null;
}

export function SmartPlacementSimulator({
  siteDomain,
  suggestions,
  onDecide,
  decidingId,
}: SmartPlacementSimulatorProps) {
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const active = suggestions.filter((s) => s.status === 'proposed' || s.status === 'accepted');
  if (active.length === 0) return null;

  const findZone = (zone: string) => active.filter((s) => s.domZone === zone);

  const renderSlot = (s: SimPlacementSuggestion) => {
    const isAccepted = s.status === 'accepted';
    return (
      <div
        key={s.id}
        className={`rounded-xl border-2 border-dashed p-2.5 transition ${
          isAccepted
            ? 'border-emerald-500 bg-emerald-50/90 dark:bg-emerald-950/40'
            : 'border-indigo-400 bg-indigo-50/80 dark:bg-indigo-950/40'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Eye className="w-3 h-3 text-indigo-600 shrink-0" />
              {s.suggestedName}
              <span className="font-mono font-normal text-slate-500">
                {s.suggestedFormat} · {s.width}×{s.height}
              </span>
            </div>
            <p className="text-[9px] text-slate-600 dark:text-slate-300 mt-0.5">{s.rationale}</p>
          </div>
          {onDecide && s.status === 'proposed' && (
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={decidingId === s.id}
                onClick={() => onDecide(s.id, 'accepted')}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[9px] font-bold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-3 h-3" /> Valider
              </button>
              <button
                type="button"
                disabled={decidingId === s.id}
                onClick={() => onDecide(s.id, 'rejected')}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-1 text-[9px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                <XCircle className="w-3 h-3" /> Ignorer
              </button>
            </div>
          )}
          {isAccepted && (
            <span className="rounded-md bg-emerald-600 px-2 py-0.5 text-[9px] font-bold text-white">
              Validé
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="rounded-2xl border border-indigo-200 dark:border-indigo-800/70 bg-white dark:bg-slate-900 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-extrabold text-slate-900 dark:text-white">
            Simulation visuelle Smart Ad Placement — <span className="font-mono">{siteDomain}</span>
          </div>
          <p className="text-[10px] text-slate-500">
            Visualisez chaque zone avant validation. Aucun emplacement n’est publié sans votre accord.
          </p>
        </div>
        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5">
          <button
            type="button"
            onClick={() => setViewport('desktop')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[10px] font-bold cursor-pointer ${
              viewport === 'desktop'
                ? 'bg-slate-900 text-white dark:bg-indigo-600'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Monitor className="w-3 h-3" /> Desktop
          </button>
          <button
            type="button"
            onClick={() => setViewport('mobile')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[10px] font-bold cursor-pointer ${
              viewport === 'mobile'
                ? 'bg-slate-900 text-white dark:bg-indigo-600'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Smartphone className="w-3 h-3" /> Mobile
          </button>
        </div>
      </div>

      {/* Wireframe Page Simulation */}
      <div
        className={`mx-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 space-y-2.5 transition-all ${
          viewport === 'mobile' ? 'max-w-[360px]' : 'w-full'
        }`}
      >
        <div className="h-6 rounded-md bg-slate-200/80 dark:bg-slate-800 px-3 flex items-center text-[9px] font-bold text-slate-500">
          EN-TÊTE / MENU DU SITE
        </div>

        {findZone('below_header').map(renderSlot)}

        <div className={`grid gap-2.5 ${viewport === 'desktop' && findZone('sidebar').length > 0 ? 'grid-cols-3' : 'grid-cols-1'}`}>
          <div className={`${viewport === 'desktop' && findZone('sidebar').length > 0 ? 'col-span-2' : ''} space-y-2`}>
            <div className="space-y-1.5 rounded-lg bg-white dark:bg-slate-900 p-2.5 border border-slate-200/70 dark:border-slate-800">
              <div className="h-2.5 w-3/4 rounded bg-slate-200 dark:bg-slate-700" />
              <div className="h-2 w-full rounded bg-slate-100 dark:bg-slate-800" />
              <div className="h-2 w-5/6 rounded bg-slate-100 dark:bg-slate-800" />
            </div>

            {findZone('article_body').map(renderSlot)}

            <div className="space-y-1.5 rounded-lg bg-white dark:bg-slate-900 p-2.5 border border-slate-200/70 dark:border-slate-800">
              <div className="h-2 w-full rounded bg-slate-100 dark:bg-slate-800" />
              <div className="h-2 w-2/3 rounded bg-slate-100 dark:bg-slate-800" />
            </div>
          </div>

          {findZone('sidebar').length > 0 && (
            <div className="space-y-2">
              {findZone('sidebar').map(renderSlot)}
            </div>
          )}
        </div>

        {findZone('above_footer').map(renderSlot)}

        <div className="h-5 rounded-md bg-slate-200/70 dark:bg-slate-800 px-3 flex items-center text-[9px] font-bold text-slate-500">
          PIED DE PAGE
        </div>
      </div>
    </div>
  );
}
