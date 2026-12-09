import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { getDb, withTransaction } from '../../db/client.ts';
import { invalidateDynamicConfigCache } from '../../db/supabaseCache.service.ts';
import { deleteRemotePostgresRow, schedulePostgresTablesSync } from '../../db/sync.service.ts';
import { ensureUserWallet } from '../identity/auth.service.ts';
import {
  convertCurrencyMinor,
  formatSmartCurrencyAmount,
  getCurrencyMeta,
  normalizeCurrencyCode,
  type SupportedCurrencyCode,
} from '../finance/currencyPricing.service.ts';
import { getUserPrimaryCurrency, postDoubleEntryTransaction } from '../finance/ledger.service.ts';
import { deleteFromCloudflareR2, getCloudflareStorageStatus } from '../media/cloudflare.service.ts';

const execFileAsync = promisify(execFile);

export type AiStudioPackId = 'pack_1' | 'pack_10' | 'pack_50';
export type AiStudioPlanId = 'free' | 'starter' | 'pro';
export type AiStudioProviderRoutingMode =
  | 'hybrid_flux_gemini'
  | 'flux_first'
  | 'gemini_first'
  | 'local_zero_cost';

export type AiStudioMode =
  | 'prompt'
  | 'enhance'
  | 'bg_replace'
  | 'cutout_zero_loss'
  | 'studio_shot'
  | 'mannequin'
  | 'catalog'
  | 'audio'
  | 'video_compose'
  | 'video_pure_ai'
  | 'prompt_rewrite_ai';

export interface AiStudioPackConfig {
  id: AiStudioPackId;
  label: string;
  credits: number;
  basePriceXofMinor: number;
  badge?: string;
  active: boolean;
}

export interface AiStudioPlanConfig {
  id: Exclude<AiStudioPlanId, 'free'>;
  label: string;
  monthlyCredits: number;
  baseMonthlyPriceXofMinor: number;
  includesUnlimitedAudio: boolean;
  includesUnlimitedVideoCompose: boolean;
  badge?: string;
  active: boolean;
}

export interface AiStudioUsageRule {
  mode: AiStudioMode;
  label: string;
  description: string;
  isFree: boolean;
  creditsCost: number;
  enabled: boolean;
}

export type AiStudioUsagePricingMap = Record<AiStudioMode, AiStudioUsageRule>;

export interface AiStudioAdminConfig {
  enabled: boolean;
  freeTrialUnlocks: number;
  requireVerifiedAccountForFreeTrial: boolean;
  freeCatalogAndAudioEnabled: boolean;
  freeVideoComposeForSubscribers: boolean;
  allowGeminiCopyEnrichment: boolean;
  providerRoutingMode: AiStudioProviderRoutingMode;
  retentionDays: number;
  pureAiVideoEnabled: boolean;
  pureAiVideoCredits: number;
  autoPublishMutatedTemplates: boolean;
  maxMonthlyGenerationsPerUser: number;
  campaignCashbackThresholdXofMinor: number;
  campaignCashbackCredits: number;
  usagePricing: AiStudioUsagePricingMap;
  packs: AiStudioPackConfig[];
  plans: AiStudioPlanConfig[];
  updatedAt: string;
}

export const DEFAULT_USAGE_PRICING: AiStudioUsagePricingMap = {
  prompt: {
    mode: 'prompt',
    label: 'Création depuis prompt texte',
    description: 'Visuel publicitaire HD généré depuis une description commerciale',
    isFree: false,
    creditsCost: 1,
    enabled: true,
  },
  enhance: {
    mode: 'enhance',
    label: 'Retouche HD produit réel',
    description: 'Amélioration luminosité, contraste et netteté sans modifier le produit',
    isFree: false,
    creditsCost: 1,
    enabled: true,
  },
  bg_replace: {
    mode: 'bg_replace',
    label: 'Détourage & Nouveau décor',
    description: 'Suppression propre de l’arrière-plan et incrustation sur décor pro',
    isFree: false,
    creditsCost: 1,
    enabled: true,
  },
  cutout_zero_loss: {
    mode: 'cutout_zero_loss',
    label: 'Détourage Studio Zéro-Perte & Retouche Pro',
    description: 'Suppression d’arrière-plan locale neuronale + pinceaux Protéger/Effacer (0 crédit par défaut, configurable par l’admin)',
    isFree: true,
    creditsCost: 0,
    enabled: true,
  },
  studio_shot: {
    mode: 'studio_shot',
    label: 'Shoot publicitaire studio',
    description: 'Mise en scène commerciale studio + cadrage, badge et prix',
    isFree: false,
    creditsCost: 1,
    enabled: true,
  },
  mannequin: {
    mode: 'mannequin',
    label: 'Mise en scène mannequin / modèle',
    description: 'Présentation avec mannequin réaliste portant ou utilisant le produit',
    isFree: false,
    creditsCost: 1,
    enabled: true,
  },
  catalog: {
    mode: 'catalog',
    label: 'Planche catalogue (2 à 6 articles)',
    description: 'Grille catalogue organisée avec QR code et tarifs',
    isFree: true,
    creditsCost: 0,
    enabled: true,
  },
  audio: {
    mode: 'audio',
    label: 'Musique & Jingle publicitaire IA',
    description: '530+ pistes libres de droits et création jingle MP3/AAC',
    isFree: true,
    creditsCost: 0,
    enabled: true,
  },
  video_compose: {
    mode: 'video_compose',
    label: 'Animation Vidéo 2.5D HD (MP4)',
    description: 'Animation fluide Ken Burns, parallaxe et musique sur image ou prompt',
    isFree: true,
    creditsCost: 0,
    enabled: true,
  },
  video_pure_ai: {
    mode: 'video_pure_ai',
    label: 'Vidéo IA Pure Avancée',
    description: 'Option vidéo IA avancée de bout en bout (coût crédits premium)',
    isFree: false,
    creditsCost: 10,
    enabled: true,
  },
  prompt_rewrite_ai: {
    mode: 'prompt_rewrite_ai',
    label: 'Réécriture Prompt par IA (Coach Gemini)',
    description: 'Reformulation publicitaire intelligente par IA (vs Optimiseur interne gratuit)',
    isFree: false,
    creditsCost: 1,
    enabled: true,
  },
};

const ALL_USAGE_MODES: readonly AiStudioMode[] = [
  'prompt',
  'enhance',
  'bg_replace',
  'cutout_zero_loss',
  'studio_shot',
  'mannequin',
  'catalog',
  'audio',
  'video_compose',
  'video_pure_ai',
  'prompt_rewrite_ai',
];

function cloneDefaultUsagePricing(): AiStudioUsagePricingMap {
  const out = {} as AiStudioUsagePricingMap;
  for (const mode of ALL_USAGE_MODES) {
    out[mode] = { ...DEFAULT_USAGE_PRICING[mode] };
  }
  return out;
}

export const DEFAULT_AI_STUDIO_CONFIG: AiStudioAdminConfig = {
  enabled: true,
  freeTrialUnlocks: 1,
  requireVerifiedAccountForFreeTrial: true,
  freeCatalogAndAudioEnabled: true,
  freeVideoComposeForSubscribers: true,
  allowGeminiCopyEnrichment: true,
  providerRoutingMode: 'hybrid_flux_gemini',
  retentionDays: 30,
  pureAiVideoEnabled: true,
  pureAiVideoCredits: 10,
  autoPublishMutatedTemplates: true,
  maxMonthlyGenerationsPerUser: 400,
  campaignCashbackThresholdXofMinor: 25000,
  campaignCashbackCredits: 2,
  usagePricing: cloneDefaultUsagePricing(),
  packs: [
    {
      id: 'pack_1',
      label: '1 Crédit Studio (à l’unité)',
      credits: 1,
      basePriceXofMinor: 150,
      badge: 'Souple',
      active: true,
    },
    {
      id: 'pack_10',
      label: 'Pack 10 Visuels IA',
      credits: 10,
      basePriceXofMinor: 1000,
      badge: 'Populaire (-33%)',
      active: true,
    },
    {
      id: 'pack_50',
      label: 'Pack 50 Visuels Boutique / Agence',
      credits: 50,
      basePriceXofMinor: 4000,
      badge: 'Meilleur tarif',
      active: true,
    },
  ],
  plans: [
    {
      id: 'starter',
      label: 'Studio Starter Mensuel',
      monthlyCredits: 30,
      baseMonthlyPriceXofMinor: 2500,
      includesUnlimitedAudio: true,
      includesUnlimitedVideoCompose: false,
      badge: 'Créateurs',
      active: true,
    },
    {
      id: 'pro',
      label: 'Studio Pro & Agence Mensuel',
      monthlyCredits: 120,
      baseMonthlyPriceXofMinor: 7500,
      includesUnlimitedAudio: true,
      includesUnlimitedVideoCompose: true,
      badge: 'Illimité Audio + Vidéo',
      active: true,
    },
  ],
  updatedAt: new Date().toISOString(),
};

const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com',
  'tempmail.com',
  'guerrillamail.com',
  '10minutemail.com',
  'yopmail.com',
  'trashmail.com',
  'sharklasers.com',
]);

function normalizeUsagePricingMap(
  rawUsage: Partial<Record<AiStudioMode, Partial<AiStudioUsageRule>>> | undefined,
  legacyFlags?: {
    freeCatalogAndAudioEnabled?: boolean;
    pureAiVideoEnabled?: boolean;
    pureAiVideoCredits?: number;
  }
): AiStudioUsagePricingMap {
  const out = cloneDefaultUsagePricing();
  for (const mode of ALL_USAGE_MODES) {
    const def = DEFAULT_USAGE_PRICING[mode];
    const incoming = rawUsage?.[mode];
    if (incoming) {
      const isFree = Boolean(incoming.isFree);
      const rawCost = Math.max(0, Math.min(100, Math.round(Number(incoming.creditsCost ?? def.creditsCost))));
      out[mode] = {
        mode,
        label: String(incoming.label || def.label),
        description: String(incoming.description || def.description),
        isFree: isFree || rawCost === 0,
        creditsCost: isFree ? 0 : Math.max(1, rawCost),
        enabled: incoming.enabled !== false,
      };
    } else if (legacyFlags) {
      if ((mode === 'catalog' || mode === 'audio' || mode === 'video_compose') && legacyFlags.freeCatalogAndAudioEnabled === false) {
        out[mode].isFree = false;
        out[mode].creditsCost = 1;
      }
      if (mode === 'video_pure_ai') {
        if (legacyFlags.pureAiVideoEnabled !== undefined) {
          out[mode].enabled = Boolean(legacyFlags.pureAiVideoEnabled);
        }
        if (legacyFlags.pureAiVideoCredits !== undefined) {
          const c = Math.max(1, Math.min(100, Math.round(Number(legacyFlags.pureAiVideoCredits))));
          out[mode].creditsCost = c;
          out[mode].isFree = false;
        }
      }
    }
  }
  return out;
}

export function getAiStudioAdminConfig(): AiStudioAdminConfig {
  const db = getDb();
  const row = db
    .prepare("SELECT value, updated_at FROM system_settings WHERE key = 'ai_studio_config_json'")
    .get() as { value: string; updated_at?: string } | undefined;

  if (!row?.value) {
    return DEFAULT_AI_STUDIO_CONFIG;
  }

  try {
    const parsed = JSON.parse(row.value) as Partial<AiStudioAdminConfig>;
    const validRouting: AiStudioProviderRoutingMode =
      parsed.providerRoutingMode === 'flux_first' ||
      parsed.providerRoutingMode === 'gemini_first' ||
      parsed.providerRoutingMode === 'local_zero_cost'
        ? parsed.providerRoutingMode
        : 'hybrid_flux_gemini';

    const usagePricing = normalizeUsagePricingMap(parsed.usagePricing, {
      freeCatalogAndAudioEnabled: parsed.freeCatalogAndAudioEnabled,
      pureAiVideoEnabled: parsed.pureAiVideoEnabled,
      pureAiVideoCredits: parsed.pureAiVideoCredits,
    });

    return {
      enabled: parsed.enabled !== false,
      freeTrialUnlocks: Math.max(0, Math.min(20, Math.round(Number(parsed.freeTrialUnlocks ?? DEFAULT_AI_STUDIO_CONFIG.freeTrialUnlocks)))),
      requireVerifiedAccountForFreeTrial: parsed.requireVerifiedAccountForFreeTrial !== false,
      freeCatalogAndAudioEnabled: parsed.freeCatalogAndAudioEnabled !== false,
      freeVideoComposeForSubscribers: parsed.freeVideoComposeForSubscribers !== false,
      allowGeminiCopyEnrichment: parsed.allowGeminiCopyEnrichment !== false,
      providerRoutingMode: validRouting,
      retentionDays: Math.max(7, Math.min(180, Math.round(Number(parsed.retentionDays ?? 30)))),
      pureAiVideoEnabled: usagePricing.video_pure_ai.enabled,
      pureAiVideoCredits: usagePricing.video_pure_ai.isFree ? 0 : usagePricing.video_pure_ai.creditsCost,
      autoPublishMutatedTemplates: parsed.autoPublishMutatedTemplates !== false,
      maxMonthlyGenerationsPerUser: Math.max(20, Math.min(5000, Math.round(Number(parsed.maxMonthlyGenerationsPerUser ?? DEFAULT_AI_STUDIO_CONFIG.maxMonthlyGenerationsPerUser)))),
      campaignCashbackThresholdXofMinor: Math.max(0, Math.round(Number(parsed.campaignCashbackThresholdXofMinor ?? DEFAULT_AI_STUDIO_CONFIG.campaignCashbackThresholdXofMinor))),
      campaignCashbackCredits: Math.max(0, Math.min(50, Math.round(Number(parsed.campaignCashbackCredits ?? DEFAULT_AI_STUDIO_CONFIG.campaignCashbackCredits)))),
      usagePricing,
      packs:
        Array.isArray(parsed.packs) && parsed.packs.length > 0
          ? parsed.packs.map((p, idx) => ({
              id: (p.id || DEFAULT_AI_STUDIO_CONFIG.packs[idx]?.id || 'pack_1') as AiStudioPackId,
              label: String(p.label || DEFAULT_AI_STUDIO_CONFIG.packs[idx]?.label || 'Pack Studio'),
              credits: Math.max(1, Math.round(Number(p.credits || 1))),
              basePriceXofMinor: Math.max(25, Math.round(Number(p.basePriceXofMinor || 150))),
              badge: p.badge ? String(p.badge) : undefined,
              active: p.active !== false,
            }))
          : DEFAULT_AI_STUDIO_CONFIG.packs,
      plans:
        Array.isArray(parsed.plans) && parsed.plans.length > 0
          ? parsed.plans.map((p, idx) => ({
              id: (p.id === 'pro' ? 'pro' : 'starter') as Exclude<AiStudioPlanId, 'free'>,
              label: String(p.label || DEFAULT_AI_STUDIO_CONFIG.plans[idx]?.label || 'Abonnement Studio'),
              monthlyCredits: Math.max(5, Math.round(Number(p.monthlyCredits || 30))),
              baseMonthlyPriceXofMinor: Math.max(100, Math.round(Number(p.baseMonthlyPriceXofMinor || 2500))),
              includesUnlimitedAudio: p.includesUnlimitedAudio !== false,
              includesUnlimitedVideoCompose: Boolean(p.includesUnlimitedVideoCompose),
              badge: p.badge ? String(p.badge) : undefined,
              active: p.active !== false,
            }))
          : DEFAULT_AI_STUDIO_CONFIG.plans,
      updatedAt: row.updated_at || parsed.updatedAt || new Date().toISOString(),
    };
  } catch {
    return DEFAULT_AI_STUDIO_CONFIG;
  }
}

export function updateAiStudioAdminConfig(updates: Partial<AiStudioAdminConfig>): AiStudioAdminConfig {
  const db = getDb();
  const current = getAiStudioAdminConfig();
  const now = new Date().toISOString();

  const validRouting: AiStudioProviderRoutingMode =
    updates.providerRoutingMode === 'flux_first' ||
    updates.providerRoutingMode === 'gemini_first' ||
    updates.providerRoutingMode === 'local_zero_cost' ||
    updates.providerRoutingMode === 'hybrid_flux_gemini'
      ? updates.providerRoutingMode
      : current.providerRoutingMode;

  let mergedUsage = normalizeUsagePricingMap(
    updates.usagePricing ? { ...current.usagePricing, ...updates.usagePricing } : current.usagePricing
  );

  // Sync legacy shortcut fields bidirectionally with the granular matrix
  if (updates.usagePricing?.video_pure_ai) {
    mergedUsage.video_pure_ai = normalizeUsagePricingMap({ ...mergedUsage }).video_pure_ai;
  } else {
    if (updates.pureAiVideoEnabled !== undefined) {
      mergedUsage.video_pure_ai.enabled = Boolean(updates.pureAiVideoEnabled);
    }
    if (updates.pureAiVideoCredits !== undefined) {
      const credits = Math.max(0, Math.min(100, Math.round(Number(updates.pureAiVideoCredits))));
      mergedUsage.video_pure_ai.isFree = credits === 0;
      mergedUsage.video_pure_ai.creditsCost = credits;
    }
  }

  if (!updates.usagePricing && updates.freeCatalogAndAudioEnabled !== undefined) {
    const isFreeFlag = Boolean(updates.freeCatalogAndAudioEnabled);
    mergedUsage.catalog.isFree = isFreeFlag;
    mergedUsage.catalog.creditsCost = isFreeFlag ? 0 : Math.max(1, mergedUsage.catalog.creditsCost || 1);
    mergedUsage.audio.isFree = isFreeFlag;
    mergedUsage.audio.creditsCost = isFreeFlag ? 0 : Math.max(1, mergedUsage.audio.creditsCost || 1);
  }

  const nextFreeCatAndAudio =
    updates.usagePricing !== undefined
      ? Boolean(mergedUsage.catalog.isFree && mergedUsage.audio.isFree)
      : updates.freeCatalogAndAudioEnabled !== undefined
      ? Boolean(updates.freeCatalogAndAudioEnabled)
      : current.freeCatalogAndAudioEnabled;

  const next: AiStudioAdminConfig = {
    enabled: updates.enabled !== undefined ? Boolean(updates.enabled) : current.enabled,
    freeTrialUnlocks:
      updates.freeTrialUnlocks !== undefined
        ? Math.max(0, Math.min(20, Math.round(Number(updates.freeTrialUnlocks))))
        : current.freeTrialUnlocks,
    requireVerifiedAccountForFreeTrial:
      updates.requireVerifiedAccountForFreeTrial !== undefined
        ? Boolean(updates.requireVerifiedAccountForFreeTrial)
        : current.requireVerifiedAccountForFreeTrial,
    freeCatalogAndAudioEnabled: nextFreeCatAndAudio,
    freeVideoComposeForSubscribers:
      updates.freeVideoComposeForSubscribers !== undefined
        ? Boolean(updates.freeVideoComposeForSubscribers)
        : current.freeVideoComposeForSubscribers,
    allowGeminiCopyEnrichment:
      updates.allowGeminiCopyEnrichment !== undefined
        ? Boolean(updates.allowGeminiCopyEnrichment)
        : current.allowGeminiCopyEnrichment,
    providerRoutingMode: validRouting,
    retentionDays:
      updates.retentionDays !== undefined
        ? Math.max(7, Math.min(180, Math.round(Number(updates.retentionDays))))
        : current.retentionDays,
    pureAiVideoEnabled: mergedUsage.video_pure_ai.enabled,
    pureAiVideoCredits: mergedUsage.video_pure_ai.isFree ? 0 : mergedUsage.video_pure_ai.creditsCost,
    autoPublishMutatedTemplates:
      updates.autoPublishMutatedTemplates !== undefined
        ? Boolean(updates.autoPublishMutatedTemplates)
        : current.autoPublishMutatedTemplates,
    maxMonthlyGenerationsPerUser:
      updates.maxMonthlyGenerationsPerUser !== undefined
        ? Math.max(20, Math.min(5000, Math.round(Number(updates.maxMonthlyGenerationsPerUser))))
        : current.maxMonthlyGenerationsPerUser,
    campaignCashbackThresholdXofMinor:
      updates.campaignCashbackThresholdXofMinor !== undefined
        ? Math.max(0, Math.round(Number(updates.campaignCashbackThresholdXofMinor)))
        : current.campaignCashbackThresholdXofMinor,
    campaignCashbackCredits:
      updates.campaignCashbackCredits !== undefined
        ? Math.max(0, Math.min(50, Math.round(Number(updates.campaignCashbackCredits))))
        : current.campaignCashbackCredits,
    usagePricing: mergedUsage,
    packs: Array.isArray(updates.packs) && updates.packs.length > 0 ? updates.packs : current.packs,
    plans: Array.isArray(updates.plans) && updates.plans.length > 0 ? updates.plans : current.plans,
    updatedAt: now,
  };

  db.prepare(`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES ('ai_studio_config_json', ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(JSON.stringify(next), now);

  invalidateDynamicConfigCache(['system_settings']);
  schedulePostgresTablesSync(['system_settings'], 250);
  return next;
}

export function ensureAiStudioWallet(userId: string): {
  userId: string;
  freeTrialUsed: number;
  creditsBalance: number;
  planCode: AiStudioPlanId;
  monthlyQuota: number;
  monthlyUsed: number;
  subscriptionRenewsAt: string | null;
  totalGenerations: number;
  totalUnlocked: number;
} {
  const db = getDb();
  const now = new Date().toISOString();
  let row = db
    .prepare('SELECT * FROM ai_studio_wallets WHERE user_id = ?')
    .get(userId) as
    | {
        user_id: string;
        free_trial_used: number;
        credits_balance: number;
        plan_code: string;
        monthly_quota: number;
        monthly_used: number;
        subscription_renews_at: string | null;
        total_generations: number;
        total_unlocked: number;
      }
    | undefined;

  if (!row) {
    db.prepare(`
      INSERT INTO ai_studio_wallets (
        user_id, free_trial_used, credits_balance, plan_code, monthly_quota, monthly_used,
        subscription_renews_at, total_generations, total_unlocked, created_at, updated_at
      ) VALUES (?, 0, 0, 'free', 0, 0, NULL, 0, 0, ?, ?)
    `).run(userId, now, now);
    schedulePostgresTablesSync(['ai_studio_wallets'], 250);
    row = {
      user_id: userId,
      free_trial_used: 0,
      credits_balance: 0,
      plan_code: 'free',
      monthly_quota: 0,
      monthly_used: 0,
      subscription_renews_at: null,
      total_generations: 0,
      total_unlocked: 0,
    };
  }

  // Expire monthly subscription automatically if past renewal window
  if (row.plan_code !== 'free' && row.subscription_renews_at) {
    const expMs = Date.parse(row.subscription_renews_at);
    if (Number.isFinite(expMs) && expMs < Date.now()) {
      db.prepare(`
        UPDATE ai_studio_wallets
        SET plan_code = 'free', monthly_quota = 0, monthly_used = 0, subscription_renews_at = NULL, updated_at = ?
        WHERE user_id = ?
      `).run(now, userId);
      schedulePostgresTablesSync(['ai_studio_wallets'], 250);
      row.plan_code = 'free';
      row.monthly_quota = 0;
      row.monthly_used = 0;
      row.subscription_renews_at = null;
    }
  }

  return {
    userId: row.user_id,
    freeTrialUsed: Number(row.free_trial_used || 0),
    creditsBalance: Number(row.credits_balance || 0),
    planCode: (row.plan_code === 'starter' || row.plan_code === 'pro' ? row.plan_code : 'free') as AiStudioPlanId,
    monthlyQuota: Number(row.monthly_quota || 0),
    monthlyUsed: Number(row.monthly_used || 0),
    subscriptionRenewsAt: row.subscription_renews_at,
    totalGenerations: Number(row.total_generations || 0),
    totalUnlocked: Number(row.total_unlocked || 0),
  };
}

export function checkFreeTrialEligibility(userId: string): {
  eligible: boolean;
  reason?: string;
  remaining: number;
} {
  const db = getDb();
  const cfg = getAiStudioAdminConfig();
  const studioWallet = ensureAiStudioWallet(userId);
  const remaining = Math.max(0, cfg.freeTrialUnlocks - studioWallet.freeTrialUsed);

  if (remaining <= 0) {
    return { eligible: false, remaining: 0, reason: 'Essai gratuit déjà utilisé.' };
  }

  if (cfg.requireVerifiedAccountForFreeTrial) {
    const userRow = db
      .prepare('SELECT email, email_verified, phone_verified, role FROM users WHERE id = ?')
      .get(userId) as
      | { email: string; email_verified: number; phone_verified: number; role: string }
      | undefined;

    if (!userRow) {
      return { eligible: false, remaining: 0, reason: 'Compte introuvable.' };
    }

    const emailDomain = String(userRow.email || '').split('@')[1]?.toLowerCase() || '';
    if (DISPOSABLE_DOMAINS.has(emailDomain)) {
      return {
        eligible: false,
        remaining: 0,
        reason: 'Domaine e-mail temporaire non éligible à l’essai gratuit.',
      };
    }

    const isAdmin = userRow.role?.includes('admin') || ['superviseur', 'moderator', 'support'].includes(userRow.role);
    if (!isAdmin && userRow.email_verified !== 1 && userRow.phone_verified !== 1) {
      return {
        eligible: false,
        remaining: 0,
        reason: 'Vérifiez votre e-mail ou téléphone pour débloquer votre création gratuite.',
      };
    }
  }

  return { eligible: true, remaining };
}

export function getStudioPricingCatalogForCurrency(currencyInput?: string | null): {
  currency: SupportedCurrencyCode;
  currencySymbol: string;
  packs: Array<AiStudioPackConfig & { priceMinor: number; formattedPrice: string; formattedUnitPrice: string }>;
  plans: Array<AiStudioPlanConfig & { monthlyPriceMinor: number; formattedMonthlyPrice: string }>;
} {
  const currency = normalizeCurrencyCode(currencyInput || 'XOF');
  const meta = getCurrencyMeta(currency);
  const cfg = getAiStudioAdminConfig();

  const packs = cfg.packs
    .filter((p) => p.active)
    .map((p) => {
      const priceMinor = convertCurrencyMinor(p.basePriceXofMinor, 'XOF', currency, { minOneIfPositive: true });
      const unitMinor = Math.max(1, Math.round(priceMinor / Math.max(1, p.credits)));
      return {
        ...p,
        priceMinor,
        formattedPrice: formatSmartCurrencyAmount(priceMinor, currency),
        formattedUnitPrice: formatSmartCurrencyAmount(unitMinor, currency),
      };
    });

  const plans = cfg.plans
    .filter((p) => p.active)
    .map((p) => {
      const monthlyPriceMinor = convertCurrencyMinor(p.baseMonthlyPriceXofMinor, 'XOF', currency, { minOneIfPositive: true });
      return {
        ...p,
        monthlyPriceMinor,
        formattedMonthlyPrice: formatSmartCurrencyAmount(monthlyPriceMinor, currency),
      };
    });

  return {
    currency,
    currencySymbol: meta.symbol,
    packs,
    plans,
  };
}

export function getFullStudioWalletStatus(userId: string, requestedCurrency?: string | null) {
  const db = getDb();
  const cfg = getAiStudioAdminConfig();
  const wallet = ensureAiStudioWallet(userId);
  const trial = checkFreeTrialEligibility(userId);
  const currency = normalizeCurrencyCode(requestedCurrency || getUserPrimaryCurrency(userId, 'XOF'));
  const pricing = getStudioPricingCatalogForCurrency(currency);

  const advWalletId = ensureUserWallet('advertiser', userId, currency);
  const advWallet = db
    .prepare('SELECT available_minor, currency FROM wallets WHERE id = ?')
    .get(advWalletId) as { available_minor: number; currency: string } | undefined;

  const monthlyRemaining = Math.max(0, wallet.monthlyQuota - wallet.monthlyUsed);
  const totalAvailableUnlocks = trial.remaining + monthlyRemaining + wallet.creditsBalance;

  const startOfMonth = `${new Date().toISOString().slice(0, 7)}-01T00:00:00.000Z`;
  const monthJobs = db
    .prepare('SELECT COUNT(*) as cnt FROM ai_studio_jobs WHERE user_id = ? AND created_at >= ?')
    .get(userId, startOfMonth) as { cnt: number };

  const transactions = db
    .prepare('SELECT id, tx_kind, pack_or_plan_code, credits_delta, amount_minor, currency, note, created_at FROM ai_studio_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 20')
    .all(userId);

  const effectiveUsagePricing = {} as Record<
    AiStudioMode,
    AiStudioUsageRule & { effectiveCreditsCost: number }
  >;
  for (const mode of ALL_USAGE_MODES) {
    const rule = cfg.usagePricing[mode];
    const effectiveCreditsCost = computeUnlockCreditCost({
      mode,
      assetKind: mode === 'audio' ? 'audio' : mode === 'video_compose' || mode === 'video_pure_ai' ? 'video' : 'image',
      planCode: wallet.planCode,
    });
    effectiveUsagePricing[mode] = {
      ...rule,
      effectiveCreditsCost,
    };
  }

  return {
    enabled: cfg.enabled,
    wallet: {
      ...wallet,
      freeTrialRemaining: trial.remaining,
      freeTrialEligible: trial.eligible,
      freeTrialReason: trial.reason || null,
      monthlyRemaining,
      totalAvailableUnlocks,
      monthlyGenerationsUsed: Number(monthJobs.cnt || 0),
      monthlyGenerationsCap: cfg.maxMonthlyGenerationsPerUser,
    },
    advertiserCashWallet: {
      currency,
      availableMinor: Number(advWallet?.available_minor || 0),
      formattedAvailable: formatSmartCurrencyAmount(Number(advWallet?.available_minor || 0), currency),
    },
    policies: {
      freeCatalogAndAudioEnabled: cfg.freeCatalogAndAudioEnabled,
      freeVideoComposeForSubscribers: cfg.freeVideoComposeForSubscribers,
      campaignCashbackThresholdXofMinor: cfg.campaignCashbackThresholdXofMinor,
      campaignCashbackCredits: cfg.campaignCashbackCredits,
      retentionDays: cfg.retentionDays,
      pureAiVideoEnabled: cfg.usagePricing.video_pure_ai.enabled,
      pureAiVideoCredits: cfg.usagePricing.video_pure_ai.isFree ? 0 : cfg.usagePricing.video_pure_ai.creditsCost,
      providerRoutingMode: cfg.providerRoutingMode,
      autoPublishMutatedTemplates: cfg.autoPublishMutatedTemplates,
    },
    usagePricing: effectiveUsagePricing,
    pricing,
    transactions,
  };
}

export function computeUnlockCreditCost(params: {
  mode: string;
  assetKind: string;
  planCode: AiStudioPlanId;
}): number {
  const cfg = getAiStudioAdminConfig();
  const modeKey = (ALL_USAGE_MODES.includes(params.mode as AiStudioMode)
    ? params.mode
    : params.assetKind === 'audio'
    ? 'audio'
    : params.assetKind === 'video'
    ? 'video_compose'
    : 'prompt') as AiStudioMode;

  const rule = cfg.usagePricing[modeKey];
  if (!rule) return 1;
  if (rule.isFree || rule.creditsCost <= 0) return 0;

  if (modeKey === 'audio' || params.assetKind === 'audio') {
    const activePlan = cfg.plans.find((p) => p.id === params.planCode);
    if (activePlan?.includesUnlimitedAudio) return 0;
  }
  if (modeKey === 'video_compose' && cfg.freeVideoComposeForSubscribers && (params.planCode === 'starter' || params.planCode === 'pro')) {
    return 0;
  }

  return Math.max(1, Math.round(rule.creditsCost));
}

export function consumeStudioUnlockBalance(params: {
  userId: string;
  mode: string;
  assetKind: string;
  assetId: string;
  userRole?: string;
}): {
  usedSource: 'free_included' | 'admin_exempt' | 'free_trial' | 'subscription' | 'credits';
  creditsCost: number;
} {
  const wallet = ensureAiStudioWallet(params.userId);
  const cost = computeUnlockCreditCost({
    mode: params.mode,
    assetKind: params.assetKind,
    planCode: wallet.planCode,
  });

  if (cost === 0) {
    return { usedSource: 'free_included', creditsCost: 0 };
  }

  const isAdmin = Boolean(
    params.userRole && (params.userRole.includes('admin') || ['super_admin', 'ops_admin'].includes(params.userRole))
  );
  if (isAdmin) {
    return { usedSource: 'admin_exempt', creditsCost: 0 };
  }

  const trial = checkFreeTrialEligibility(params.userId);
  const db = getDb();
  const now = new Date().toISOString();

  if (trial.eligible && trial.remaining > 0) {
    withTransaction((database) => {
      database
        .prepare('UPDATE ai_studio_wallets SET free_trial_used = free_trial_used + 1, total_unlocked = total_unlocked + 1, updated_at = ? WHERE user_id = ?')
        .run(now, params.userId);
      database
        .prepare(`
          INSERT INTO ai_studio_transactions (id, user_id, tx_kind, pack_or_plan_code, credits_delta, amount_minor, currency, reference_id, note, created_at)
          VALUES (?, ?, 'free_trial', 'trial_1', 0, 0, 'XOF', ?, ?, ?)
        `)
        .run(randomUUID(), params.userId, params.assetId, '1ère création offerte AI Studio validée', now);
    });
    schedulePostgresTablesSync(['ai_studio_wallets', 'ai_studio_transactions'], 250);
    return { usedSource: 'free_trial', creditsCost: 0 };
  }

  const monthlyRemaining = Math.max(0, wallet.monthlyQuota - wallet.monthlyUsed);
  if (wallet.planCode !== 'free' && monthlyRemaining >= cost) {
    withTransaction((database) => {
      database
        .prepare('UPDATE ai_studio_wallets SET monthly_used = monthly_used + ?, total_unlocked = total_unlocked + 1, updated_at = ? WHERE user_id = ?')
        .run(cost, now, params.userId);
      database
        .prepare(`
          INSERT INTO ai_studio_transactions (id, user_id, tx_kind, pack_or_plan_code, credits_delta, amount_minor, currency, reference_id, note, created_at)
          VALUES (?, ?, 'unlock_consume', ?, 0, 0, 'XOF', ?, ?, ?)
        `)
        .run(randomUUID(), params.userId, wallet.planCode, params.assetId, `Déblocage inclus (${wallet.planCode})`, now);
    });
    schedulePostgresTablesSync(['ai_studio_wallets', 'ai_studio_transactions'], 250);
    return { usedSource: 'subscription', creditsCost: 0 };
  }

  if (wallet.creditsBalance >= cost) {
    withTransaction((database) => {
      const updated = database
        .prepare('UPDATE ai_studio_wallets SET credits_balance = credits_balance - ?, total_unlocked = total_unlocked + 1, updated_at = ? WHERE user_id = ? AND credits_balance >= ?')
        .run(cost, now, params.userId, cost);
      if (updated.changes === 0) {
        throw new Error('Crédits AI Studio insuffisants.');
      }
      database
        .prepare(`
          INSERT INTO ai_studio_transactions (id, user_id, tx_kind, pack_or_plan_code, credits_delta, amount_minor, currency, reference_id, note, created_at)
          VALUES (?, ?, 'unlock_consume', 'credits', ?, 0, 'XOF', ?, ?, ?)
        `)
        .run(randomUUID(), params.userId, -cost, params.assetId, `Déblocage création AI Studio (-${cost} crédit)`, now);
    });
    schedulePostgresTablesSync(['ai_studio_wallets', 'ai_studio_transactions'], 250);
    return { usedSource: 'credits', creditsCost: cost };
  }

  throw new Error(
    trial.reason && trial.remaining === 0
      ? `Quota gratuit épuisé et solde AI Studio insuffisant (${wallet.creditsBalance} crédit). Rechargez un pack à partir de 150 FCFA ou activez un abonnement Studio.`
      : trial.reason || 'Crédits AI Studio insuffisants pour débloquer cette création.'
  );
}

export function purchaseAiStudioWithWallet(params: {
  userId: string;
  purchaseType: 'pack' | 'plan';
  code: string;
  currency?: string | null;
}): {
  ok: boolean;
  ledgerTxId: string;
  amountMinor: number;
  currency: SupportedCurrencyCode;
  creditsAdded: number;
  planActivated: AiStudioPlanId | null;
} {
  const requestedCur = normalizeCurrencyCode(params.currency || getUserPrimaryCurrency(params.userId, 'XOF'));
  const catalog = getStudioPricingCatalogForCurrency(requestedCur);

  let amountMinor = 0;
  let creditsToAdd = 0;
  let planToActivate: Exclude<AiStudioPlanId, 'free'> | null = null;
  let monthlyQuota = 0;
  let description = '';

  if (params.purchaseType === 'pack') {
    const pack = catalog.packs.find((p) => p.id === params.code);
    if (!pack) {
      throw new Error('Pack de crédits AI Studio introuvable ou désactivé.');
    }
    amountMinor = pack.priceMinor;
    creditsToAdd = pack.credits;
    description = `Achat AI Studio : ${pack.label} (${pack.credits} crédits)`;
  } else {
    const plan = catalog.plans.find((p) => p.id === params.code);
    if (!plan) {
      throw new Error('Abonnement AI Studio introuvable ou désactivé.');
    }
    amountMinor = plan.monthlyPriceMinor;
    monthlyQuota = plan.monthlyCredits;
    planToActivate = plan.id;
    description = `Abonnement AI Studio 30j : ${plan.label} (${plan.monthlyCredits} crédits/mois)`;
  }

  // Ensure both wallets exist in the target currency
  const advWalletId = ensureUserWallet('advertiser', params.userId, requestedCur);
  const platWalletId = ensureUserWallet('platform', 'whatsads_platform', requestedCur);
  ensureAiStudioWallet(params.userId);

  const db = getDb();
  const advRow = db.prepare('SELECT available_minor FROM wallets WHERE id = ?').get(advWalletId) as
    | { available_minor: number }
    | undefined;
  const available = Number(advRow?.available_minor || 0);
  if (available < amountMinor) {
    throw new Error(
      `Solde portefeuille insuffisant (${formatSmartCurrencyAmount(available, requestedCur)} disponibles, ${formatSmartCurrencyAmount(amountMinor, requestedCur)} requis). Rechargez votre portefeuille puis réessayez.`
    );
  }

  const purchaseId = randomUUID();
  const ledgerRes = postDoubleEntryTransaction({
    idempotencyKey: `ai_studio_buy_${params.userId}_${purchaseId}`,
    txType: 'AI_STUDIO_PURCHASE',
    referenceType: params.purchaseType === 'pack' ? 'ai_studio_pack' : 'ai_studio_plan',
    referenceId: purchaseId,
    currency: requestedCur,
    description,
    createdBy: params.userId,
    postings: [
      {
        walletId: advWalletId,
        bucket: 'available_minor',
        direction: 'DEBIT',
        amountMinor,
      },
      {
        walletId: platWalletId,
        bucket: 'fees_minor',
        direction: 'CREDIT',
        amountMinor,
      },
    ],
  });

  const now = new Date().toISOString();
  const renewsAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

  withTransaction((database) => {
    if (params.purchaseType === 'pack') {
      database
        .prepare('UPDATE ai_studio_wallets SET credits_balance = credits_balance + ?, updated_at = ? WHERE user_id = ?')
        .run(creditsToAdd, now, params.userId);
    } else if (planToActivate) {
      database
        .prepare(`
          UPDATE ai_studio_wallets
          SET plan_code = ?, monthly_quota = ?, monthly_used = 0, subscription_renews_at = ?, updated_at = ?
          WHERE user_id = ?
        `)
        .run(planToActivate, monthlyQuota, renewsAt, now, params.userId);
    }

    database
      .prepare(`
        INSERT INTO ai_studio_transactions (id, user_id, tx_kind, pack_or_plan_code, credits_delta, amount_minor, currency, ledger_tx_id, reference_id, note, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        randomUUID(),
        params.userId,
        params.purchaseType === 'pack' ? 'credit_pack' : 'subscription',
        params.code,
        creditsToAdd || monthlyQuota,
        amountMinor,
        requestedCur,
        ledgerRes.transactionId,
        purchaseId,
        description,
        now
      );
  });

  schedulePostgresTablesSync(
    ['wallets', 'ledger_transactions', 'ledger_entries', 'ai_studio_wallets', 'ai_studio_transactions'],
    250
  );

  return {
    ok: true,
    ledgerTxId: ledgerRes.transactionId,
    amountMinor,
    currency: requestedCur,
    creditsAdded: creditsToAdd || monthlyQuota,
    planActivated: planToActivate,
  };
}

export function grantCampaignStudioCashbackIfEligible(params: {
  userId: string;
  campaignId: string;
  budgetTotalMinor: number;
  currency: string;
}): number {
  const cfg = getAiStudioAdminConfig();
  if (cfg.campaignCashbackCredits <= 0 || cfg.campaignCashbackThresholdXofMinor <= 0) return 0;

  const equivalentXof = convertCurrencyMinor(params.budgetTotalMinor, normalizeCurrencyCode(params.currency), 'XOF');
  if (equivalentXof < cfg.campaignCashbackThresholdXofMinor) return 0;

  const db = getDb();
  const already = db
    .prepare("SELECT id FROM ai_studio_transactions WHERE user_id = ? AND tx_kind = 'campaign_refund' AND reference_id = ?")
    .get(params.userId, params.campaignId) as { id: string } | undefined;
  if (already) return 0;

  ensureAiStudioWallet(params.userId);
  const now = new Date().toISOString();
  withTransaction((database) => {
    database
      .prepare('UPDATE ai_studio_wallets SET credits_balance = credits_balance + ?, updated_at = ? WHERE user_id = ?')
      .run(cfg.campaignCashbackCredits, now, params.userId);
    database
      .prepare(`
        INSERT INTO ai_studio_transactions (id, user_id, tx_kind, pack_or_plan_code, credits_delta, amount_minor, currency, reference_id, note, created_at)
        VALUES (?, ?, 'campaign_refund', 'cashback_campaign', ?, 0, ?, ?, ?, ?)
      `)
      .run(
        randomUUID(),
        params.userId,
        cfg.campaignCashbackCredits,
        normalizeCurrencyCode(params.currency),
        params.campaignId,
        `Bonus fidélité : +${cfg.campaignCashbackCredits} crédit(s) offerts suite au lancement campagne`,
        now
      );
  });

  schedulePostgresTablesSync(['ai_studio_wallets', 'ai_studio_transactions'], 250);
  return cfg.campaignCashbackCredits;
}

export function consumePureAiVideoCredits(params: {
  userId: string;
  assetId: string;
  userRole?: string;
}): { creditsCost: number; usedSource: 'free_included' | 'admin_exempt' | 'credits' } {
  const cfg = getAiStudioAdminConfig();
  const rule = cfg.usagePricing.video_pure_ai;
  if (!rule.enabled || !cfg.pureAiVideoEnabled) {
    throw new Error('La génération Vidéo IA pure est temporairement désactivée par l’administrateur.');
  }
  const isAdmin = Boolean(
    params.userRole && (params.userRole.includes('admin') || ['super_admin', 'ops_admin'].includes(params.userRole))
  );
  if (isAdmin) {
    return { creditsCost: 0, usedSource: 'admin_exempt' };
  }

  const wallet = ensureAiStudioWallet(params.userId);
  const cost = computeUnlockCreditCost({
    mode: 'video_pure_ai',
    assetKind: 'video',
    planCode: wallet.planCode,
  });

  if (cost === 0) {
    return { creditsCost: 0, usedSource: 'free_included' };
  }

  if (wallet.creditsBalance < cost) {
    throw new Error(
      `La Vidéo IA Pure nécessite ${cost} crédits (solde actuel : ${wallet.creditsBalance}). Utilisez l’animation Studio 2.5D ou rechargez un pack.`
    );
  }

  const now = new Date().toISOString();
  withTransaction((database) => {
    const updated = database
      .prepare(
        'UPDATE ai_studio_wallets SET credits_balance = credits_balance - ?, total_unlocked = total_unlocked + 1, updated_at = ? WHERE user_id = ? AND credits_balance >= ?'
      )
      .run(cost, now, params.userId, cost);
    if (updated.changes === 0) {
      throw new Error('Crédits insuffisants pour Vidéo IA Pure.');
    }
    database
      .prepare(`
        INSERT INTO ai_studio_transactions (id, user_id, tx_kind, pack_or_plan_code, credits_delta, amount_minor, currency, reference_id, note, created_at)
        VALUES (?, ?, 'unlock_consume', 'pure_ai_video', ?, 0, 'XOF', ?, ?, ?)
      `)
      .run(randomUUID(), params.userId, -cost, params.assetId, `Génération Vidéo IA Pure (-${cost} crédits)`, now);
  });

  schedulePostgresTablesSync(['ai_studio_wallets', 'ai_studio_transactions'], 250);
  return { creditsCost: cost, usedSource: 'credits' };
}

export function assertCanAffordPromptRewriteAi(params: {
  userId: string;
  userRole?: string;
}): { cost: number; exempt: boolean } {
  const cfg = getAiStudioAdminConfig();
  const rule = cfg.usagePricing.prompt_rewrite_ai;
  if (rule && rule.enabled === false) {
    throw new Error(
      'La réécriture de prompt par IA avancée est désactivée par l’administrateur. Utilisez l’Optimiseur Interne Gratuit.'
    );
  }
  const isAdmin = Boolean(
    params.userRole && (params.userRole.includes('admin') || ['super_admin', 'ops_admin'].includes(params.userRole))
  );
  if (isAdmin) {
    return { cost: 0, exempt: true };
  }

  const wallet = ensureAiStudioWallet(params.userId);
  const cost = computeUnlockCreditCost({
    mode: 'prompt_rewrite_ai',
    assetKind: 'text',
    planCode: wallet.planCode,
  });

  if (cost === 0) {
    return { cost: 0, exempt: false };
  }

  const monthlyRemaining = Math.max(0, wallet.monthlyQuota - wallet.monthlyUsed);
  if (wallet.planCode !== 'free' && monthlyRemaining >= cost) {
    return { cost, exempt: false };
  }

  if (wallet.creditsBalance >= cost) {
    return { cost, exempt: false };
  }

  throw new Error(
    `La réécriture par IA avancée nécessite ${cost} crédit(s) (solde actuel : ${wallet.creditsBalance}). Utilisez l’Optimiseur Interne Gratuit (0 cr.) ou rechargez un pack.`
  );
}

export function consumePromptRewriteAiCredits(params: {
  userId: string;
  userRole?: string;
  referenceId: string;
}): {
  creditsSpent: number;
  usedSource: 'free_included' | 'admin_exempt' | 'subscription' | 'credits';
  remainingCredits: number;
} {
  const wallet = ensureAiStudioWallet(params.userId);
  const check = assertCanAffordPromptRewriteAi({ userId: params.userId, userRole: params.userRole });
  if (check.exempt) {
    return { creditsSpent: 0, usedSource: 'admin_exempt', remainingCredits: wallet.creditsBalance };
  }
  if (check.cost === 0) {
    return { creditsSpent: 0, usedSource: 'free_included', remainingCredits: wallet.creditsBalance };
  }

  const now = new Date().toISOString();
  const cost = check.cost;
  const monthlyRemaining = Math.max(0, wallet.monthlyQuota - wallet.monthlyUsed);

  if (wallet.planCode !== 'free' && monthlyRemaining >= cost) {
    withTransaction((database) => {
      database
        .prepare('UPDATE ai_studio_wallets SET monthly_used = monthly_used + ?, updated_at = ? WHERE user_id = ?')
        .run(cost, now, params.userId);
      database
        .prepare(`
          INSERT INTO ai_studio_transactions (id, user_id, tx_kind, pack_or_plan_code, credits_delta, amount_minor, currency, reference_id, note, created_at)
          VALUES (?, ?, 'unlock_consume', 'prompt_rewrite_ai', 0, 0, 'XOF', ?, ?, ?)
        `)
        .run(
          randomUUID(),
          params.userId,
          params.referenceId,
          `Réécriture Prompt IA avancée (inclus abonnement ${wallet.planCode})`,
          now
        );
    });
    schedulePostgresTablesSync(['ai_studio_wallets', 'ai_studio_transactions'], 250);
    return { creditsSpent: 0, usedSource: 'subscription', remainingCredits: wallet.creditsBalance };
  }

  withTransaction((database) => {
    const updated = database
      .prepare(
        'UPDATE ai_studio_wallets SET credits_balance = credits_balance - ?, updated_at = ? WHERE user_id = ? AND credits_balance >= ?'
      )
      .run(cost, now, params.userId, cost);
    if (updated.changes === 0) {
      throw new Error('Crédits insuffisants pour la réécriture Prompt IA.');
    }
    database
      .prepare(`
        INSERT INTO ai_studio_transactions (id, user_id, tx_kind, pack_or_plan_code, credits_delta, amount_minor, currency, reference_id, note, created_at)
        VALUES (?, ?, 'unlock_consume', 'prompt_rewrite_ai', ?, 0, 'XOF', ?, ?, ?)
      `)
      .run(
        randomUUID(),
        params.userId,
        -cost,
        params.referenceId,
        `Réécriture Prompt IA avancée (-${cost} crédit${cost > 1 ? 's' : ''})`,
        now
      );
  });

  schedulePostgresTablesSync(['ai_studio_wallets', 'ai_studio_transactions'], 250);
  return {
    creditsSpent: cost,
    usedSource: 'credits',
    remainingCredits: Math.max(0, wallet.creditsBalance - cost),
  };
}

export function assertCanAffordCutoutZeroLoss(params: {
  userId: string;
  userRole?: string;
}): { cost: number; exempt: boolean } {
  const cfg = getAiStudioAdminConfig();
  const rule = cfg.usagePricing?.cutout_zero_loss;
  if (rule && rule.enabled === false) {
    throw new Error('La fonctionnalité de détourage est temporairement suspendue par l’administrateur.');
  }

  if (params.userRole === 'super_admin') {
    return { cost: 0, exempt: true };
  }

  const cost = rule ? Math.max(0, rule.creditsCost) : 0;
  if (!rule || rule.isFree || cost === 0) {
    return { cost: 0, exempt: false };
  }

  const wallet = ensureAiStudioWallet(params.userId);
  const monthlyRemaining = Math.max(0, wallet.monthlyQuota - wallet.monthlyUsed);
  if (wallet.planCode !== 'free' && monthlyRemaining >= cost) {
    return { cost, exempt: false };
  }

  if (wallet.creditsBalance >= cost) {
    return { cost, exempt: false };
  }

  throw new Error(
    `Le détourage avancé requiert ${cost} crédit(s) (solde actuel : ${wallet.creditsBalance}). Rechargez votre solde AI Studio ou souscrivez un forfait.`
  );
}

export function consumeCutoutZeroLossCredits(params: {
  userId: string;
  userRole?: string;
  referenceId: string;
}): {
  creditsSpent: number;
  usedSource: 'free_included' | 'admin_exempt' | 'subscription' | 'credits';
  remainingCredits: number;
} {
  const wallet = ensureAiStudioWallet(params.userId);
  const check = assertCanAffordCutoutZeroLoss({ userId: params.userId, userRole: params.userRole });
  if (check.exempt) {
    return { creditsSpent: 0, usedSource: 'admin_exempt', remainingCredits: wallet.creditsBalance };
  }
  if (check.cost === 0) {
    return { creditsSpent: 0, usedSource: 'free_included', remainingCredits: wallet.creditsBalance };
  }

  const now = new Date().toISOString();
  const cost = check.cost;
  const monthlyRemaining = Math.max(0, wallet.monthlyQuota - wallet.monthlyUsed);

  if (wallet.planCode !== 'free' && monthlyRemaining >= cost) {
    withTransaction((database) => {
      database
        .prepare('UPDATE ai_studio_wallets SET monthly_used = monthly_used + ?, updated_at = ? WHERE user_id = ?')
        .run(cost, now, params.userId);
      database
        .prepare(`
          INSERT INTO ai_studio_transactions (id, user_id, tx_kind, pack_or_plan_code, credits_delta, amount_minor, currency, reference_id, note, created_at)
          VALUES (?, ?, 'unlock_consume', 'cutout_zero_loss', 0, 0, 'XOF', ?, ?, ?)
        `)
        .run(
          randomUUID(),
          params.userId,
          params.referenceId,
          `Détourage Studio Zéro-Perte (inclus abonnement ${wallet.planCode})`,
          now
        );
    });
    schedulePostgresTablesSync(['ai_studio_wallets', 'ai_studio_transactions'], 250);
    return { creditsSpent: 0, usedSource: 'subscription', remainingCredits: wallet.creditsBalance };
  }

  withTransaction((database) => {
    const updated = database
      .prepare(
        'UPDATE ai_studio_wallets SET credits_balance = credits_balance - ?, updated_at = ? WHERE user_id = ? AND credits_balance >= ?'
      )
      .run(cost, now, params.userId, cost);
    if (updated.changes === 0) {
      throw new Error('Crédits insuffisants pour le détourage.');
    }
    database
      .prepare(`
        INSERT INTO ai_studio_transactions (id, user_id, tx_kind, pack_or_plan_code, credits_delta, amount_minor, currency, reference_id, note, created_at)
        VALUES (?, ?, 'unlock_consume', 'cutout_zero_loss', ?, 0, 'XOF', ?, ?, ?)
      `)
      .run(
        randomUUID(),
        params.userId,
        -cost,
        params.referenceId,
        `Détourage Studio Zéro-Perte (-${cost} crédit${cost > 1 ? 's' : ''})`,
        now
      );
  });

  schedulePostgresTablesSync(['ai_studio_wallets', 'ai_studio_transactions'], 250);
  return {
    creditsSpent: cost,
    usedSource: 'credits',
    remainingCredits: Math.max(0, wallet.creditsBalance - cost),
  };
}

let cachedBinaryHealth: { ffmpegReady: boolean; imageMagickReady: boolean; checkedAt: number } | null = null;

export async function getProviderHealthStatus(): Promise<{
  geminiConfigured: boolean;
  fluxConfigured: boolean;
  cloudflareConfigured: boolean;
  ffmpegReady: boolean;
  imageMagickReady: boolean;
  routingMode: AiStudioProviderRoutingMode;
}> {
  const cfg = getAiStudioAdminConfig();
  const geminiKey = process.env.GEMINI_API_KEY?.trim() || '';
  const fluxKey = process.env.FAL_KEY?.trim() || process.env.FLUX_API_KEY?.trim() || '';
  const cfStatus = getCloudflareStorageStatus();

  const now = Date.now();
  if (!cachedBinaryHealth || now - cachedBinaryHealth.checkedAt > 30_000) {
    let ffmpegReady = false;
    let imageMagickReady = false;
    try {
      await execFileAsync('ffmpeg', ['-version'], { timeout: 3000 });
      ffmpegReady = true;
    } catch {}
    try {
      await execFileAsync('convert', ['-version'], { timeout: 3000 });
      imageMagickReady = true;
    } catch {}
    cachedBinaryHealth = { ffmpegReady, imageMagickReady, checkedAt: now };
  }

  return {
    geminiConfigured: Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY'),
    fluxConfigured: Boolean(fluxKey),
    cloudflareConfigured: cfStatus.configured,
    ffmpegReady: cachedBinaryHealth.ffmpegReady,
    imageMagickReady: cachedBinaryHealth.imageMagickReady,
    routingMode: cfg.providerRoutingMode,
  };
}

/**
 * Purges heavy binary payloads AND Cloudflare R2 objects of AI Studio creations older than retentionDays (default 30 days)
 * and deletes unused media_assets rows from both SQLite and Supabase PostgreSQL to free database + R2 storage,
 * while preserving only the tiny lightweight JPEG thumbnail preview (`thumbnail_preview_base64`) and metadata.
 */
export async function purgeExpiredAiStudioMediaFiles(): Promise<{
  purgedAssets: number;
  purgedMediaBlobs: number;
  purgedR2Objects: number;
}> {
  const db = getDb();
  const cfg = getAiStudioAdminConfig();
  const retentionDays = Math.max(7, cfg.retentionDays || 30);
  const nowIso = new Date().toISOString();
  const fallbackCutoffIso = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();

  const expiredRows = db
    .prepare(
      `SELECT id, unlocked_media_asset_id, r2_preview_key, r2_clean_key
       FROM ai_studio_assets
       WHERE COALESCE(storage_purged, 0) = 0
         AND (
           (expires_at IS NOT NULL AND expires_at <= ?)
           OR (expires_at IS NULL AND created_at <= ?)
         )
       LIMIT 300`
    )
    .all(nowIso, fallbackCutoffIso) as Array<{
    id: string;
    unlocked_media_asset_id: string | null;
    r2_preview_key: string | null;
    r2_clean_key: string | null;
  }>;

  if (expiredRows.length === 0) {
    return { purgedAssets: 0, purgedMediaBlobs: 0, purgedR2Objects: 0 };
  }

  const checkActiveCampaignStmt = db.prepare(`
    SELECT id FROM campaigns
    WHERE status IN ('active', 'pending_review', 'paused')
      AND creative_json LIKE ?
    LIMIT 1
  `);
  const getMediaRowStmt = db.prepare(
    'SELECT id, provider, public_id FROM media_assets WHERE id = ?'
  );

  const r2KeysToDelete = new Set<string>();
  const mediaIdsToDelete: string[] = [];

  for (const row of expiredRows) {
    if (row.r2_preview_key) r2KeysToDelete.add(row.r2_preview_key);
    if (row.r2_clean_key) r2KeysToDelete.add(row.r2_clean_key);

    if (row.unlocked_media_asset_id) {
      const pattern = `%${row.unlocked_media_asset_id}%`;
      const usedInActiveCampaign = checkActiveCampaignStmt.get(pattern);
      if (!usedInActiveCampaign) {
        const mediaRow = getMediaRowStmt.get(row.unlocked_media_asset_id) as
          | { id: string; provider: string; public_id: string }
          | undefined;
        if (mediaRow) {
          if (mediaRow.provider === 'cloudflare_r2' && mediaRow.public_id) {
            r2KeysToDelete.add(mediaRow.public_id);
          }
          mediaIdsToDelete.push(mediaRow.id);
        }
      }
    }
  }

  // 1. Delete expired objects from Cloudflare R2 storage
  let purgedR2Objects = 0;
  for (const r2Key of r2KeysToDelete) {
    const deleted = await deleteFromCloudflareR2(r2Key);
    if (deleted) purgedR2Objects += 1;
  }

  // 2. Clear blobs + references on ai_studio_assets (preserving tiny JPEG thumbnail_preview_base64) and delete unused media_assets rows
  let purgedAssets = 0;
  let purgedMediaBlobs = 0;

  withTransaction((database) => {
    const markPurgedStmt = database.prepare(`
      UPDATE ai_studio_assets
      SET storage_purged = 1,
          purged_at = ?,
          clean_data_base64 = NULL,
          preview_data_base64 = NULL,
          r2_preview_key = NULL,
          r2_clean_key = NULL,
          unlocked_media_asset_id = NULL,
          unlocked_url = NULL
      WHERE id = ?
    `);

    const deleteMediaStmt = database.prepare('DELETE FROM media_assets WHERE id = ?');

    for (const row of expiredRows) {
      markPurgedStmt.run(nowIso, row.id);
      purgedAssets += 1;
    }

    for (const mediaId of mediaIdsToDelete) {
      const res = deleteMediaStmt.run(mediaId);
      if (res.changes > 0) purgedMediaBlobs += 1;
    }
  });

  // 3. Remove deleted media_assets records from Supabase PostgreSQL to keep DB clean & slim
  for (const mediaId of mediaIdsToDelete) {
    await deleteRemotePostgresRow('media_assets', mediaId).catch(() => {});
  }

  schedulePostgresTablesSync(['ai_studio_assets'], 500);
  return { purgedAssets, purgedMediaBlobs, purgedR2Objects };
}

