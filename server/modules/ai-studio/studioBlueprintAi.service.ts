import {
  sanitizeVideoBlueprint,
  VIDEO_BLUEPRINT_RECIPES,
  type BlueprintAspectRatio,
  type StudioVideoBlueprint,
} from '../../../src/lib/studioVideoBlueprint.ts';

export interface FluxBlueprintModelPreset {
  id: string;
  label: string;
  tier: string;
  defaultCredits: number;
}

export const FLUX_BLUEPRINT_MODEL_PRESETS: readonly FluxBlueprintModelPreset[] = [
  { id: 'openai/gpt-4o-mini', label: 'GPT-4o Mini (Rapide & économe)', tier: 'Économique', defaultCredits: 1 },
  { id: 'meta-llama/llama-3.3-70b-instruct', label: 'Llama 3.3 70B (Open-source)', tier: 'Équilibré', defaultCredits: 1 },
  { id: 'deepseek/deepseek-chat', label: 'DeepSeek Chat (Rentable)', tier: 'Économique', defaultCredits: 1 },
  { id: 'anthropic/claude-3.5-sonnet', label: 'Claude 3.5 Sonnet (Créatif)', tier: 'Premium', defaultCredits: 2 },
  { id: 'openai/gpt-4o', label: 'GPT-4o (Direction pro max)', tier: 'Premium', defaultCredits: 2 },
];

export const DEFAULT_FLUX_BLUEPRINT_MODEL = 'openai/gpt-4o-mini';
export const DEFAULT_FLUX_BLUEPRINT_ENDPOINT = 'https://fal.run/fal-ai/any-llm';
const MODEL_ID_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{1,119}$/;

export function normalizeFluxBlueprintModel(raw?: unknown): string {
  const s = String(raw || '').trim();
  if (s && MODEL_ID_REGEX.test(s)) {
    return s;
  }
  return DEFAULT_FLUX_BLUEPRINT_MODEL;
}

export function normalizeFluxBlueprintModelPrices(raw?: unknown): Record<string, number> {
  const defaults: Record<string, number> = {};
  for (const p of FLUX_BLUEPRINT_MODEL_PRESETS) {
    defaults[p.id] = p.defaultCredits;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults;
  }
  const out: Record<string, number> = { ...defaults };
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const modelId = k.trim();
    if (!MODEL_ID_REGEX.test(modelId)) continue;
    const n = Number(v);
    if (Number.isFinite(n)) {
      out[modelId] = Math.max(0, Math.min(50, Math.round(n)));
    }
  }
  return out;
}

export function resolveFluxBlueprintCreditCost(params: {
  model: string;
  fallbackCredits: number;
  modelPrices?: Record<string, number>;
}): number {
  const modelId = normalizeFluxBlueprintModel(params.model);
  if (params.modelPrices && Object.prototype.hasOwnProperty.call(params.modelPrices, modelId)) {
    const v = Number(params.modelPrices[modelId]);
    if (Number.isFinite(v)) {
      return Math.max(0, Math.min(50, Math.round(v)));
    }
  }
  return Math.max(0, Math.min(50, Math.round(Number(params.fallbackCredits ?? 1) || 0)));
}

function normalizeFluxApiKey(raw?: string | null): string {
  let k = String(raw || '').trim();
  if ((k.startsWith('"') && k.endsWith('"')) || (k.startsWith("'") && k.endsWith("'"))) {
    k = k.slice(1, -1).trim();
  }
  k = k.replace(/^(Key|Bearer)\s+/i, '').trim();
  if (!k || k === 'MY_FAL_KEY' || k === 'YOUR_FAL_KEY') return '';
  return k;
}

export function isFluxBlueprintConfigured(): boolean {
  return Boolean(normalizeFluxApiKey(process.env.FAL_KEY) || normalizeFluxApiKey(process.env.FLUX_API_KEY));
}

function extractJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Réponse vide du moteur FLUX / fal.ai Réalisateur.');
  }
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence?.[1]) {
      const parsed = JSON.parse(fence[1].trim()) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    }
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      const parsed = JSON.parse(trimmed.slice(start, end + 1)) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    }
  }
  throw new Error('Le moteur FLUX / fal.ai n’a pas retourné un Blueprint JSON valide.');
}

function sanitizeFluxError(rawText: string, status: number): string {
  const clean = String(rawText || '').replace(/\s+/g, ' ').trim().slice(0, 220);
  if (status === 401 || status === 403) {
    return 'Clé FAL_KEY / FLUX_API_KEY invalide ou non autorisée pour ce modèle.';
  }
  if (status === 402) {
    return 'Solde fal.ai insuffisant pour exécuter ce modèle.';
  }
  if (status === 429) {
    return 'Quota temporairement atteint sur fal.ai. Réessayez dans quelques secondes.';
  }
  return clean || `Erreur HTTP ${status}`;
}

export async function generateAiVideoBlueprintWithFlux(input: {
  model: string;
  prompt?: string;
  recipeId?: string;
  sourceDurationSec?: number;
  aspectRatio?: BlueprintAspectRatio;
  brandName?: string;
  headline?: string;
  subtitle?: string;
  badgeText?: string;
  priceTag?: string;
  ctaLabel?: string;
}): Promise<{
  blueprint: StudioVideoBlueprint;
  summary: string;
  aiReasoning: string;
  modelUsed: string;
  providerUsed: 'fal_flux';
}> {
  const fluxKey = normalizeFluxApiKey(process.env.FAL_KEY) || normalizeFluxApiKey(process.env.FLUX_API_KEY);
  if (!fluxKey) {
    throw new Error(
      'Clé FAL_KEY / FLUX_API_KEY non configurée sur le serveur pour le Réalisateur IA (FLUX). Aucun crédit n’a été prélevé : utilisez le mode Gratuit (Local) ou configurez FAL_KEY côté serveur.'
    );
  }

  const endpoint = process.env.FLUX_BLUEPRINT_ENDPOINT?.trim() || DEFAULT_FLUX_BLUEPRINT_ENDPOINT;
  if (/queue\.fal\.run/i.test(endpoint)) {
    throw new Error(
      'FLUX_BLUEPRINT_ENDPOINT pointe vers queue.fal.run (asynchrone). Utilisez https://fal.run/fal-ai/any-llm.'
    );
  }

  const model = normalizeFluxBlueprintModel(input.model);

  const systemPrompt = [
    'Tu es un directeur artistique et monteur vidéo publicitaire senior spécialisé en formats courts ultra-convertisseurs (WhatsApp Status, Reels, TikTok, Facebook, bannières Web).',
    'Retourne UNIQUEMENT un objet JSON strictement valide (aucun texte avant ni après, aucune balise markdown) respectant exactement cette structure :',
    '{',
    '  "title": string,',
    '  "recipeId": "viral_promo_flash" | "luxury_beauty" | "food_restaurant" | "tech_gadget_demo" | "pro_service_real_estate" | "viral_tiktok_hook",',
    '  "format": { "aspectRatio": "9:16"|"1:1"|"16:9", "targetDurationSec": number (6..45), "targetChannel": "whatsapp_status"|"reel_tiktok"|"feed_square"|"web_banner" },',
    '  "timeline": { "speed": number (0.8..1.45), "autoDetectCuts": boolean },',
    '  "visual": {',
    '    "colorFilter": "none"|"cinema_warm"|"vivid_punch"|"bw_noir"|"luxury_gold"|"fresh_teal",',
    '    "motion": { "motionIn": "fade_glow"|"slide_up"|"slide_left"|"zoom_punch"|"scale_bounce"|"blur_reveal", "motionLoop": "none"|"float_gentle"|"float_energetic"|"pulse_soft"|"pan_slow", "motionText": "sync_clean"|"price_punch"|"type_reveal"|"stagger_bars", "atmosphere": "none"|"specular_sweep"|"floating_bokeh"|"sparkle_dust"|"ocean_waves", "cameraSpeed": number (0.7..1.6) }',
    '  },',
    '  "copy": { "headline": string, "subtitle": string, "badgeText": string, "ctaLabel": string },',
    '  "audio": { "catalogMood": "afrobeats_upbeat"|"trap_urban"|"soft_corporate"|"luxury_lounge"|"energetic_promo", "drumGroove": "afro"|"trap"|"house"|"corporate"|"lounge", "musicVolume": number (0.15..0.85), "originalVolume": number (0..1), "autoDucking": boolean },',
    '  "captions": { "enabled": boolean, "style": "karaoke_bold"|"clean_pill"|"editorial_serif"|"minimal", "position": "bottom_safe"|"center"|"top_safe" },',
    '  "abVariantHint": { "altHookHeadline": string, "altMotionIn": "fade_glow"|"slide_up"|"slide_left"|"zoom_punch"|"scale_bounce"|"blur_reveal" },',
    '  "notes": [string, string],',
    '  "aiReasoning": string',
    '}',
    'Règles : rédige tout en français naturel et vendeur. Ne modifie jamais un prix fourni. Privilégie 9:16 et une accroche forte dès les 2 premières secondes pour WhatsApp Status / Reels / TikTok.',
  ].join('\n');

  const userContext = {
    brief: (input.prompt || '').trim() || 'Montage publicitaire dynamique et vendeur adapté à l’offre.',
    preferredRecipeId: input.recipeId || null,
    preferredAspectRatio: input.aspectRatio || null,
    sourceDurationSec: input.sourceDurationSec || null,
    offer: {
      brandName: (input.brandName || '').trim() || null,
      headline: (input.headline || '').trim() || null,
      subtitle: (input.subtitle || '').trim() || null,
      badgeText: (input.badgeText || '').trim() || null,
      priceTag: (input.priceTag || '').trim() || null,
      ctaLabel: (input.ctaLabel || '').trim() || null,
    },
    availableRecipes: VIDEO_BLUEPRINT_RECIPES.map((r) => ({
      id: r.id,
      label: r.label,
      tag: r.tag,
      durationSec: r.durationSec,
    })),
  };

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Key ${fluxKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      system_prompt: systemPrompt,
      prompt: JSON.stringify(userContext),
    }),
    signal: AbortSignal.timeout(45_000),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Échec FLUX / fal.ai (${resp.status}) : ${sanitizeFluxError(errText, resp.status)}`);
  }

  const data = (await resp.json().catch(() => ({}))) as {
    output?: unknown;
    text?: unknown;
    choices?: Array<{ message?: { content?: string }; text?: string }>;
  };

  const rawOutput =
    typeof data.output === 'string'
      ? data.output
      : typeof data.text === 'string'
      ? data.text
      : typeof data.choices?.[0]?.message?.content === 'string'
      ? data.choices[0].message.content
      : typeof data.choices?.[0]?.text === 'string'
      ? data.choices[0].text
      : '';

  const parsed = extractJsonObject(rawOutput);

  // Preserve explicit brand & price cleanly if omitted
  const rawCopy = (parsed.copy && typeof parsed.copy === 'object' ? parsed.copy : {}) as Record<string, unknown>;
  parsed.copy = {
    ...rawCopy,
    brandName: (input.brandName || '').trim() || rawCopy.brandName || '',
    priceTag: (input.priceTag || '').trim() || rawCopy.priceTag || '',
    headline: rawCopy.headline || input.headline || '',
    subtitle: rawCopy.subtitle || input.subtitle || '',
    badgeText: rawCopy.badgeText || input.badgeText || '',
    ctaLabel: rawCopy.ctaLabel || input.ctaLabel || '',
  };

  const rawFormat = (parsed.format && typeof parsed.format === 'object' ? parsed.format : {}) as Record<string, unknown>;
  if (
    input.aspectRatio &&
    !String(input.prompt || '')
      .toLowerCase()
      .match(/(carre|1:1|16:9|horizontal|youtube|reel|tiktok|9:16|statut)/)
  ) {
    rawFormat.aspectRatio = input.aspectRatio;
    parsed.format = rawFormat;
  }

  const aiReasoning =
    typeof parsed.aiReasoning === 'string' && parsed.aiReasoning.trim()
      ? parsed.aiReasoning.trim().slice(0, 280)
      : 'Plan optimisé par FLUX (fal.ai) selon votre offre, votre canal et la rétention des 3 premières secondes.';

  const blueprint = sanitizeVideoBlueprint(parsed, {
    sourceDurationSec: input.sourceDurationSec,
    fallbackRecipeId: input.recipeId || (typeof parsed.recipeId === 'string' ? parsed.recipeId : 'viral_promo_flash'),
  });

  const summary = `FLUX (${model}) · ${blueprint.title} · ${blueprint.format.aspectRatio} · ${blueprint.format.targetDurationSec}s · ${blueprint.visual.colorFilter} · rythme ${blueprint.timeline.speed}x · audio ${blueprint.audio.drumGroove}`;

  return {
    blueprint,
    summary,
    aiReasoning,
    modelUsed: model,
    providerUsed: 'fal_flux',
  };
}
