import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Film,
  Loader2,
  SlidersHorizontal,
  Sparkles,
  Wand2,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../../lib/api.ts';
import {
  applyBlueprintQuickTweak,
  buildVideoBlueprintFromPrompt,
  VIDEO_BLUEPRINT_RECIPES,
  type BlueprintAspectRatio,
  type BlueprintQuickTweakId,
  type StudioVideoBlueprint,
} from '../../lib/studioVideoBlueprint.ts';

interface StudioBlueprintDirectorProps {
  sourceDurationSec?: number;
  aspectRatio: BlueprintAspectRatio;
  brandName: string;
  headline: string;
  subtitle: string;
  badgeText: string;
  priceTag: string;
  ctaLabel: string;
  onApplyBlueprint: (blueprint: StudioVideoBlueprint, recommendedAudioTrackId?: string | null) => void;
}

const QUICK_TWEAKS: Array<{ id: BlueprintQuickTweakId; label: string }> = [
  { id: 'faster', label: 'Plus dynamique' },
  { id: 'calmer', label: 'Plus sobre' },
  { id: 'focus_price', label: 'Focus prix' },
  { id: 'trim_12s', label: 'Couper à 12 s' },
  { id: 'afro_vibe', label: 'Style Afro' },
  { id: 'swap_ab_hook', label: 'Variante A/B' },
];

export function StudioBlueprintDirector({
  sourceDurationSec,
  aspectRatio,
  brandName,
  headline,
  subtitle,
  badgeText,
  priceTag,
  ctaLabel,
  onApplyBlueprint,
}: StudioBlueprintDirectorProps) {
  const [recipes, setRecipes] = useState(VIDEO_BLUEPRINT_RECIPES);
  const [prompt, setPrompt] = useState('');
  const [selectedRecipeId, setSelectedRecipeId] = useState<string>(VIDEO_BLUEPRINT_RECIPES[0].id);
  const [blueprint, setBlueprint] = useState<StudioVideoBlueprint | null>(null);
  const [summary, setSummary] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [showJson, setShowJson] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiRequest<{ recipes?: typeof VIDEO_BLUEPRINT_RECIPES }>('/api/v1/ai-studio/video/blueprint-recipes')
      .then((res) => {
        if (active && Array.isArray(res?.recipes) && res.recipes.length > 0) {
          setRecipes(res.recipes);
        }
      })
      .catch(() => {
        // Keep bundled deterministic recipes as seamless fallback
      });
    return () => {
      active = false;
    };
  }, []);

  const runDirector = async (recipeOverride?: string, promptOverride?: string) => {
    const recId = recipeOverride ?? selectedRecipeId;
    const text = (promptOverride ?? prompt).trim();
    setBusy(true);
    setNotice(null);
    try {
      const res = await apiRequest<{
        blueprint: StudioVideoBlueprint;
        summary: string;
        recommendedAudioTrackId?: string | null;
      }>('/api/v1/ai-studio/video/blueprint', {
        method: 'POST',
        body: {
          prompt: text,
          recipeId: recipeOverride ? recId : text ? undefined : recId,
          sourceDurationSec: sourceDurationSec || undefined,
          aspectRatio,
          brandName,
          headline,
          subtitle,
          badgeText,
          priceTag,
          ctaLabel,
        },
      });
      setBlueprint(res.blueprint);
      setSelectedRecipeId(res.blueprint.recipeId);
      setSummary(res.summary);
      onApplyBlueprint(res.blueprint, res.recommendedAudioTrackId);
      setNotice('Plan de montage appliqué en direct dans l’aperçu (0 Mo serveur).');
    } catch {
      // Seamless instant client-side fallback using the exact same deterministic sanitizer
      const local = buildVideoBlueprintFromPrompt({
        prompt: text,
        recipeId: recipeOverride ? recId : text ? undefined : recId,
        sourceDurationSec,
        aspectRatio,
        brandName,
        headline,
        subtitle,
        badgeText,
        priceTag,
        ctaLabel,
      });
      setBlueprint(local.blueprint);
      setSelectedRecipeId(local.blueprint.recipeId);
      setSummary(local.summary);
      onApplyBlueprint(local.blueprint, null);
      setNotice('Plan de montage généré localement et appliqué dans l’aperçu.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runDirector(undefined, prompt);
  };

  const handleTweak = (tweakId: BlueprintQuickTweakId) => {
    const base =
      blueprint ||
      buildVideoBlueprintFromPrompt({
        recipeId: selectedRecipeId,
        sourceDurationSec,
        aspectRatio,
        brandName,
        headline,
        subtitle,
        badgeText,
        priceTag,
        ctaLabel,
      }).blueprint;
    const updated = applyBlueprintQuickTweak(base, tweakId, sourceDurationSec);
    setBlueprint(updated);
    setSummary(
      `${updated.title} · ${updated.format.aspectRatio} · ${updated.format.targetDurationSec}s · ${updated.visual.colorFilter} · rythme ${updated.timeline.speed}x · audio ${updated.audio.drumGroove}`
    );
    onApplyBlueprint(updated, updated.audio.musicTrackId);
    setNotice(updated.notes[0] || 'Ajustement appliqué instantanément.');
  };

  return (
    <div className="rounded-2xl border border-indigo-200 dark:border-indigo-800/70 bg-gradient-to-br from-indigo-50/60 via-white to-emerald-50/40 dark:from-indigo-950/30 dark:via-slate-900 dark:to-emerald-950/20 p-3.5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
            <Wand2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            Réalisateur IA (Blueprint JSON)
            <span className="rounded-md bg-indigo-100 dark:bg-indigo-900/60 px-1.5 py-0.5 text-[9px] font-bold text-indigo-700 dark:text-indigo-200">
              Aperçu 0 Mo
            </span>
          </div>
          <p className="text-[10px] text-slate-500 mt-0.5">
            Décrivez le style voulu ou choisissez une recette virale : découpe, rythme, couleurs et effets se règlent tout seuls.
          </p>
        </div>
        {blueprint && (
          <button
            type="button"
            onClick={() => setShowJson((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-[9px] font-bold text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
          >
            <SlidersHorizontal className="w-3 h-3" />
            {showJson ? 'Masquer JSON' : 'Voir Blueprint'}
          </button>
        )}
      </div>

      {/* 6 Viral Recipes */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
        {recipes.map((rec) => {
          const active = selectedRecipeId === rec.id && blueprint?.recipeId === rec.id;
          return (
            <button
              key={rec.id}
              type="button"
              disabled={busy}
              onClick={() => {
                setSelectedRecipeId(rec.id);
                void runDirector(rec.id, prompt);
              }}
              className={`text-left rounded-xl border px-2.5 py-2 transition cursor-pointer disabled:opacity-50 ${
                active
                  ? 'border-indigo-500 bg-indigo-600 text-white shadow-sm'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-indigo-300 text-slate-800 dark:text-slate-100'
              }`}
            >
              <div className={`text-[8px] font-extrabold uppercase tracking-wider ${active ? 'text-indigo-100' : 'text-indigo-600 dark:text-indigo-400'}`}>
                {rec.tag} · {rec.durationSec}s
              </div>
              <div className="text-[10px] font-extrabold leading-tight mt-0.5 line-clamp-1">{rec.label}</div>
            </button>
          );
        })}
      </div>

      {/* Natural Language Montage Prompt */}
      <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2">
        <input
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Ex. : Montage très dynamique 12s pour statut WhatsApp, style promo afro, prix bien visible…"
          className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-[11px] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-3.5 py-2 text-[11px] font-extrabold text-white shrink-0 cursor-pointer disabled:opacity-50"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
          Réaliser
        </button>
      </form>

      {/* Instant Zero-Cost Refinement Chips */}
      <div className="flex flex-wrap gap-1.5">
        {QUICK_TWEAKS.map((tw) => (
          <button
            key={tw.id}
            type="button"
            disabled={busy}
            onClick={() => handleTweak(tw.id)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white/90 dark:bg-slate-800 px-2 py-1 text-[10px] font-bold text-slate-700 dark:text-slate-200 hover:border-indigo-400 hover:text-indigo-700 cursor-pointer"
          >
            <Zap className="w-2.5 h-2.5 text-amber-500" />
            {tw.label}
          </button>
        ))}
      </div>

      {/* Applied Blueprint Summary */}
      {(summary || notice) && (
        <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 px-3 py-2 space-y-1">
          {notice && (
            <div className="text-[10px] font-bold text-emerald-800 dark:text-emerald-200 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{notice}</span>
            </div>
          )}
          {summary && blueprint && (
            <div className="text-[10px] text-slate-700 dark:text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="inline-flex items-center gap-1 font-semibold">
                <Film className="w-3 h-3 text-indigo-600" />
                {summary}
              </span>
              <span className="text-slate-500">
                · {blueprint.timeline.segments.length} plan{blueprint.timeline.segments.length > 1 ? 's' : ''}
                {' '}· ~{blueprint.format.maxFileSizeMb} Mo estimés
              </span>
            </div>
          )}
        </div>
      )}

      {showJson && blueprint && (
        <pre className="max-h-56 overflow-auto rounded-xl bg-slate-950 p-3 text-[10px] leading-relaxed text-emerald-300 font-mono">
          {JSON.stringify(blueprint, null, 2)}
        </pre>
      )}
    </div>
  );
}
