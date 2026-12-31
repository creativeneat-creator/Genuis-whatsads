import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Cpu,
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

interface BlueprintAiConfig {
  enabled: boolean;
  creditsCost: number;
  model: string;
  modelPrices?: Record<string, number>;
  defaultMode: 'local' | 'ai';
  fluxConfigured?: boolean;
}

interface StudioBlueprintDirectorProps {
  sourceDurationSec?: number;
  aspectRatio: BlueprintAspectRatio;
  brandName: string;
  headline: string;
  subtitle: string;
  badgeText: string;
  priceTag: string;
  ctaLabel: string;
  aiConfigOverride?: Partial<BlueprintAiConfig>;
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
  aiConfigOverride,
  onApplyBlueprint,
}: StudioBlueprintDirectorProps) {
  const [recipes, setRecipes] = useState(VIDEO_BLUEPRINT_RECIPES);
  const [aiConfig, setAiConfig] = useState<BlueprintAiConfig>({
    enabled: aiConfigOverride?.enabled !== false,
    creditsCost: aiConfigOverride?.creditsCost ?? 1,
    model: aiConfigOverride?.model || 'openai/gpt-4o-mini',
    modelPrices: aiConfigOverride?.modelPrices,
    defaultMode: aiConfigOverride?.defaultMode === 'ai' ? 'ai' : 'local',
    fluxConfigured: aiConfigOverride?.fluxConfigured,
  });
  const [engineMode, setEngineMode] = useState<'local' | 'ai'>(
    aiConfigOverride?.defaultMode === 'ai' && aiConfigOverride?.enabled !== false ? 'ai' : 'local'
  );
  const [prompt, setPrompt] = useState('');
  const [selectedRecipeId, setSelectedRecipeId] = useState<string>(VIDEO_BLUEPRINT_RECIPES[0].id);
  const [blueprint, setBlueprint] = useState<StudioVideoBlueprint | null>(null);
  const [summary, setSummary] = useState<string>('');
  const [aiReasoning, setAiReasoning] = useState<string | null>(null);
  const [lastEngineUsed, setLastEngineUsed] = useState<'local' | 'ai' | null>(null);
  const [busy, setBusy] = useState(false);
  const [showJson, setShowJson] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiRequest<{
      recipes?: typeof VIDEO_BLUEPRINT_RECIPES;
      aiConfig?: Partial<BlueprintAiConfig>;
    }>('/api/v1/ai-studio/video/blueprint-recipes')
      .then((res) => {
        if (!active) return;
        if (Array.isArray(res?.recipes) && res.recipes.length > 0) {
          setRecipes(res.recipes);
        }
        if (res?.aiConfig) {
          const nextCfg: BlueprintAiConfig = {
            enabled: res.aiConfig.enabled !== false,
            creditsCost: Math.max(0, Math.round(Number(res.aiConfig.creditsCost ?? 1))),
            model: res.aiConfig.model || 'openai/gpt-4o-mini',
            modelPrices: res.aiConfig.modelPrices,
            defaultMode: res.aiConfig.defaultMode === 'ai' ? 'ai' : 'local',
            fluxConfigured: res.aiConfig.fluxConfigured,
          };
          setAiConfig(nextCfg);
          if (!nextCfg.enabled) {
            setEngineMode('local');
          } else if (nextCfg.defaultMode === 'ai' && nextCfg.fluxConfigured !== false) {
            setEngineMode('ai');
          }
        }
      })
      .catch(() => {
        // Keep bundled deterministic recipes as seamless fallback for local mode
      });
    return () => {
      active = false;
    };
  }, []);

  const runDirector = async (recipeOverride?: string, promptOverride?: string, forceEngine?: 'local' | 'ai') => {
    const recId = recipeOverride ?? selectedRecipeId;
    const text = (promptOverride ?? prompt).trim();
    const chosenEngine: 'local' | 'ai' =
      forceEngine ?? (engineMode === 'ai' && aiConfig.enabled ? 'ai' : 'local');

    setBusy(true);
    setNotice(null);
    setErrorMsg(null);
    setAiReasoning(null);

    try {
      const res = await apiRequest<{
        blueprint: StudioVideoBlueprint;
        summary: string;
        recommendedAudioTrackId?: string | null;
        engineUsed?: 'local' | 'ai';
        modelUsed?: string | null;
        creditsSpent?: number;
        aiReasoning?: string | null;
      }>('/api/v1/ai-studio/video/blueprint', {
        method: 'POST',
        body: {
          engine: chosenEngine,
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
      setLastEngineUsed(res.engineUsed || chosenEngine);
      setAiReasoning(res.aiReasoning || null);
      onApplyBlueprint(res.blueprint, res.recommendedAudioTrackId);

      if (chosenEngine === 'ai') {
        const costInfo = res.creditsSpent ? ` · ${res.creditsSpent} cr. utilisé(s)` : ' · gratuit';
        setNotice(`Plan créé via FLUX (${res.modelUsed || aiConfig.model})${costInfo} et appliqué à tout le studio !`);
      } else {
        setNotice('Plan de montage gratuit (local) appliqué en direct dans l’éditeur et le Storyboard.');
      }
    } catch (err) {
      if (chosenEngine === 'ai') {
        // NEVER silently fake AI output when the user explicitly clicked AI mode
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Le Réalisateur IA FLUX (fal.ai) est indisponible pour le moment. Réessayez ou basculez en mode Gratuit (Local).'
        );
        return;
      }
      // Instant client-side fallback strictly for FREE local mode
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
      setLastEngineUsed('local');
      onApplyBlueprint(local.blueprint, null);
      setNotice('Plan de montage généré localement (0 Mo serveur) et appliqué.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runDirector(undefined, prompt, engineMode);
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

  const aiUnavailable = !aiConfig.enabled || aiConfig.fluxConfigured === false;
  const activeModelShort = aiConfig.model.includes('/')
    ? aiConfig.model.split('/').pop() || aiConfig.model
    : aiConfig.model;

  return (
    <div className="rounded-2xl border border-indigo-200 dark:border-indigo-800/70 bg-gradient-to-br from-indigo-50/60 via-white to-emerald-50/40 dark:from-indigo-950/30 dark:via-slate-900 dark:to-emerald-950/20 p-3.5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
            <Wand2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            Réalisateur IA (Blueprint JSON)
            <span className="rounded-md bg-indigo-100 dark:bg-indigo-900/60 px-1.5 py-0.5 text-[9px] font-bold text-indigo-700 dark:text-indigo-200">
              {engineMode === 'ai' ? 'FLUX (fal.ai)' : 'Local 0 Mo'}
            </span>
          </div>
          <p className="text-[10px] text-slate-500 mt-0.5">
            Choisissez le mode gratuit instantané (recettes intelligentes) ou le mode IA FLUX / fal.ai (scénario, textes &amp; rythme sur mesure).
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

      {/* Engine Choice: Free Local vs AI */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => {
            setEngineMode('local');
            setErrorMsg(null);
          }}
          className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition cursor-pointer ${
            engineMode === 'local'
              ? 'border-emerald-500 bg-emerald-50/90 dark:bg-emerald-950/50 text-emerald-950 dark:text-emerald-100 shadow-sm'
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-emerald-300'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Cpu className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-[11px] font-extrabold truncate">Gratuit (Local)</div>
              <div className="text-[9px] text-slate-500 dark:text-slate-400 truncate">Instantané · 0 crédit</div>
            </div>
          </div>
          <span className="rounded-md bg-emerald-600 px-1.5 py-0.5 text-[9px] font-extrabold text-white shrink-0">
            0 cr.
          </span>
        </button>

        <button
          type="button"
          disabled={!aiConfig.enabled}
          onClick={() => {
            setEngineMode('ai');
            setErrorMsg(null);
          }}
          className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
            engineMode === 'ai'
              ? 'border-indigo-500 bg-indigo-50/90 dark:bg-indigo-950/50 text-indigo-950 dark:text-indigo-100 shadow-sm'
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-indigo-300'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Bot className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-[11px] font-extrabold truncate" title={aiConfig.model}>
                Via IA FLUX ({activeModelShort})
              </div>
              <div className="text-[9px] text-slate-500 dark:text-slate-400 truncate">
                {!aiConfig.enabled
                  ? 'Désactivé par l’admin'
                  : aiConfig.fluxConfigured === false
                  ? 'Clé FAL_KEY non configurée'
                  : 'Direction artistique via fal.ai'}
              </div>
            </div>
          </div>
          <span className="rounded-md bg-indigo-600 px-1.5 py-0.5 text-[9px] font-extrabold text-white shrink-0">
            {aiConfig.creditsCost > 0 ? `${aiConfig.creditsCost} cr.` : 'Gratuit'}
          </span>
        </button>
      </div>

      {/* 6 Viral Recipes (always fast local apply) */}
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
                void runDirector(rec.id, prompt, 'local');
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
          placeholder={
            engineMode === 'ai'
              ? 'Décrivez librement votre pub, cible, ton et accroche : l’IA conçoit tout le plan…'
              : 'Ex. : Montage très dynamique 12s pour statut WhatsApp, style promo afro, prix bien visible…'
          }
          className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-[11px] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        <button
          type="submit"
          disabled={busy || (engineMode === 'ai' && aiUnavailable)}
          className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-[11px] font-extrabold text-white shrink-0 cursor-pointer disabled:opacity-50 ${
            engineMode === 'ai' ? 'bg-indigo-600 hover:bg-indigo-700' : 'bg-emerald-600 hover:bg-emerald-700'
          }`}
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : engineMode === 'ai' ? <Sparkles className="w-3.5 h-3.5" /> : <Cpu className="w-3.5 h-3.5" />}
          {engineMode === 'ai'
            ? `Réaliser via FLUX (${aiConfig.creditsCost > 0 ? `${aiConfig.creditsCost} cr.` : 'Gratuit'})`
            : 'Réaliser (Gratuit)'}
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

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 flex items-start gap-2 text-[10px] font-semibold text-rose-800 dark:text-rose-200">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <div className="flex-1 space-y-1">
            <p>{errorMsg}</p>
            <button
              type="button"
              onClick={() => void runDirector(undefined, prompt, 'local')}
              className="underline font-extrabold hover:text-rose-950 cursor-pointer"
            >
              Essayer en mode Gratuit (Local)
            </button>
          </div>
        </div>
      )}

      {/* Applied Blueprint Summary */}
      {(summary || notice) && (
        <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 px-3 py-2 space-y-1">
          {notice && (
            <div className="text-[10px] font-bold text-emerald-800 dark:text-emerald-200 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{notice}</span>
            </div>
          )}
          {aiReasoning && lastEngineUsed === 'ai' && (
            <p className="text-[10px] italic text-indigo-900 dark:text-indigo-200 bg-white/70 dark:bg-slate-900/60 rounded-lg px-2 py-1 border border-indigo-100 dark:border-indigo-900/50">
              « {aiReasoning} »
            </p>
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
