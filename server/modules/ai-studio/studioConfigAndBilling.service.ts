import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { getDb, withTransaction } from '../../db/client.ts';
import { invalidateDynamicConfigCache } from '../../db/supabaseCache.service.ts';
import { deleteRemotePostgresRow, schedulePostgresRowSync, schedulePostgresTablesSync } from '../../db/sync.service.ts';
import { ensureUserWallet } from '../identity/auth.service.ts';
import {
  convertCurrencyMinor,
  formatSmartCurrencyAmount,
  getCurrencyMeta,
  normalizeCurrencyCode,
  type SupportedCurrencyCode,
} from '../finance/currencyPricing.service.ts';
import { getUserPrimaryCurrency, postDoubleEntryTransaction } from '../finance/ledger.service.ts';
import {
  deleteFromCloudflareR2,
  getBackblazeStorageStatus,
  getCloudflareStorageStatus,
  getStorageRuntimeSettings,
} from '../media/cloudflare.service.ts';

import { isQuickDisposableEmail } from '../security/disposableEmail.service.ts';
import {
  DEFAULT_FLUX_BLUEPRINT_MODEL,
  normalizeFluxBlueprintModel,
  normalizeFluxBlueprintModelPrices,
  resolveFluxBlueprintCreditCost,
} from './studioBlueprintAi.service.ts';

const execFileAsync = promisify(execFile);

export type AiStudioPackId = string;
export type AiStudioPlanId = 'free' | string;

export class StudioInsufficientWalletError extends Error {
  code = 'INSUFFICIENT_WALLET_BALANCE' as const;
  requiredAmountMinor: number;
  availableMinor: number;
  deficitMinor: number;
  gatewayMinMinor: number;
  suggestedDepositMinor: number;
  currency: SupportedCurrencyCode;

  constructor(params: {
    message: string;
    requiredAmountMinor: number;
    availableMinor: number;
    deficitMinor: number;
    gatewayMinMinor: number;
    suggestedDepositMinor: number;
    currency: SupportedCurrencyCode;
  }) {
    super(params.message);
    this.name = 'StudioInsufficientWalletError';
    this.requiredAmountMinor = params.requiredAmountMinor;
    this.availableMinor = params.availableMinor;
    this.deficitMinor = params.deficitMinor;
    this.gatewayMinMinor = params.gatewayMinMinor;
    this.suggestedDepositMinor = params.suggestedDepositMinor;
    this.currency = params.currency;
  }
}
export type AiStudioProviderRoutingMode =
  | 'hybrid_flux_local'
  | 'flux_first'
  | 'local_zero_cost';

export function normalizeProviderRoutingMode(raw?: string | null): AiStudioProviderRoutingMode {
  if (raw === 'flux_first' || raw === 'gemini_first') return 'flux_first';
  if (raw === 'local_zero_cost') return 'local_zero_cost';
  return 'hybrid_flux_local';
}

export const STUDIO_ADMIN_ROLES = new Set([
  'admin',
  'super_admin',
  'ops_admin',
  'finance_admin',
  'financier',
  'superviseur',
  'moderator',
  'support',
  'analyst',
  'compliance_officer',
]);

export function isStudioAdminRole(role?: string | null): boolean {
  if (!role) return false;
  return role.includes('admin') || STUDIO_ADMIN_ROLES.has(role);
}

export type AiStudioMode =
  | 'prompt'
  | 'prompt_local'
  | 'enhance'
  | 'enhance_ai'
  | 'bg_replace'
  | 'bg_replace_local'
  | 'cutout_zero_loss'
  | 'studio_shot'
  | 'studio_shot_local'
  | 'mannequin'
  | 'mannequin_local'
  | 'catalog'
  | 'catalog_ai'
  | 'audio'
  | 'voiceover_tts'
  | 'video_compose'
  | 'video_storyboard'
  | 'video_pure_ai'
  | 'video_editor'
  | 'prompt_rewrite_ai';

export type AiStudioFeatureGroupId =
  | 'internal_retouch'
  | 'visual_ai'
  | 'catalog_audio'
  | 'video_motion';

export interface AiStudioUsageGroupConfig {
  id: AiStudioFeatureGroupId;
  label: string;
  description: string;
  enabled: boolean;
  /** 0 = illimité au niveau du groupe, >0 = plafond mensuel partagé pour l'ensemble des fonctionnalités du groupe */
  monthlyLimit: number;
}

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
  featureGroup: AiStudioFeatureGroupId;
  label: string;
  description: string;
  isFree: boolean;
  creditsCost: number;
  enabled: boolean;
  /** 0 = illimité pour cette fonctionnalité, >0 = plafond mensuel individuel par utilisateur */
  monthlyLimit: number;
}

export type AiStudioUsagePricingMap = Record<AiStudioMode, AiStudioUsageRule>;
export type AiStudioUsageGroupMap = Record<AiStudioFeatureGroupId, AiStudioUsageGroupConfig>;

export interface AiStudioAdminConfig {
  enabled: boolean;
  freeTrialUnlocks: number;
  requireVerifiedAccountForFreeTrial: boolean;
  freeCatalogAndAudioEnabled: boolean;
  freeVideoComposeForSubscribers: boolean;
  allowGeminiCopyEnrichment: boolean;
  allowAiVideoBlueprint: boolean;
  aiVideoBlueprintCredits: number;
  aiVideoBlueprintModel: string;
  aiVideoBlueprintModelPrices: Record<string, number>;
  aiVideoBlueprintDefaultMode: 'local' | 'ai';
  allowHdVideoExport: boolean;
  hdVideoExportExtraCredits: number;
  providerRoutingMode: AiStudioProviderRoutingMode;
  retentionDays: number;
  pureAiVideoEnabled: boolean;
  pureAiVideoCredits: number;
  autoPublishMutatedTemplates: boolean;
  maxMonthlyGenerationsPerUser: number;
  campaignCashbackThresholdXofMinor: number;
  campaignCashbackCredits: number;
  usagePricing: AiStudioUsagePricingMap;
  usageGroups: AiStudioUsageGroupMap;
  packs: AiStudioPackConfig[];
  plans: AiStudioPlanConfig[];
  updatedAt: string;
}

export const DEFAULT_USAGE_GROUPS: AiStudioUsageGroupMap = {
  internal_retouch: {
    id: 'internal_retouch',
    label: 'Système Interne & Détourage Zéro-Perte',
    description: 'Détourage ONNX local, recadrage, pinceaux Protéger/Effacer, flou bokeh et optimiseur interne',
    enabled: true,
    monthlyLimit: 0,
  },
  visual_ai: {
    id: 'visual_ai',
    label: 'Créations Visuelles & Scènes IA',
    description: 'Prompt texte, retouche HD produit, nouveau décor, shoot studio, mannequin et coach prompt IA',
    enabled: true,
    monthlyLimit: 0,
  },
  catalog_audio: {
    id: 'catalog_audio',
    label: 'Catalogues QR & Musiques Libres de Droits',
    description: 'Planches catalogues (2 à 6 articles) et catalogue musical double volet (Instru & Mélodies)',
    enabled: true,
    monthlyLimit: 0,
  },
  video_motion: {
    id: 'video_motion',
    label: 'Animation Vidéo 2.5D & Vidéo IA',
    description: 'Montage vidéo MP4 2.5D fluide et génération Vidéo IA Pure avancée',
    enabled: true,
    monthlyLimit: 0,
  },
};

export const ALL_USAGE_GROUP_IDS: readonly AiStudioFeatureGroupId[] = [
  'internal_retouch',
  'visual_ai',
  'catalog_audio',
  'video_motion',
];

export const DEFAULT_USAGE_PRICING: AiStudioUsagePricingMap = {
  prompt: {
    mode: 'prompt',
    featureGroup: 'visual_ai',
    label: 'Création depuis prompt texte IA (FLUX)',
    description: 'Visuel publicitaire HD photoréaliste généré par FLUX depuis une description commerciale',
    isFree: false,
    creditsCost: 1,
    enabled: true,
    monthlyLimit: 0,
  },
  prompt_local: {
    mode: 'prompt_local',
    featureGroup: 'internal_retouch',
    label: 'Création depuis prompt (Système Interne)',
    description: 'Composition studio sur nos décors HD locaux sans consommation d’API externe (0 crédit par défaut)',
    isFree: true,
    creditsCost: 0,
    enabled: true,
    monthlyLimit: 0,
  },
  enhance: {
    mode: 'enhance',
    featureGroup: 'internal_retouch',
    label: 'Retouche HD produit réel (Interne)',
    description: 'Amélioration luminosité, contraste et netteté sans modifier le produit (moteur local)',
    isFree: false,
    creditsCost: 1,
    enabled: true,
    monthlyLimit: 0,
  },
  enhance_ai: {
    mode: 'enhance_ai',
    featureGroup: 'visual_ai',
    label: 'Retouche & Sublimation créative IA (FLUX)',
    description: 'Sublimation esthétique, rééclairage studio et décor IA personnalisé autour du produit réel',
    isFree: false,
    creditsCost: 1,
    enabled: true,
    monthlyLimit: 0,
  },
  bg_replace_local: {
    mode: 'bg_replace_local',
    featureGroup: 'internal_retouch',
    label: 'Détourage & Décor Studio (Système Interne)',
    description: 'Détourage ONNX local haute précision et placement sur nos décors HD embarqués sans API externe (0 crédit par défaut)',
    isFree: true,
    creditsCost: 0,
    enabled: true,
    monthlyLimit: 0,
  },
  bg_replace: {
    mode: 'bg_replace',
    featureGroup: 'visual_ai',
    label: 'Détourage & Décor créatif IA (FLUX)',
    description: 'Suppression de l’arrière-plan et ré-intégration photoréaliste dans un décor sur-mesure généré par FLUX',
    isFree: false,
    creditsCost: 1,
    enabled: true,
    monthlyLimit: 0,
  },
  cutout_zero_loss: {
    mode: 'cutout_zero_loss',
    featureGroup: 'internal_retouch',
    label: 'Détourage Studio Zéro-Perte (Éditeur Photo)',
    description: 'Passe initiale de détourage IA local dans l’Éditeur Photo (pinceaux Protéger/Effacer gratuits à 0 cr. ; détourage auto lors d’une génération inclus)',
    isFree: true,
    creditsCost: 0,
    enabled: true,
    monthlyLimit: 0,
  },
  studio_shot_local: {
    mode: 'studio_shot_local',
    featureGroup: 'internal_retouch',
    label: 'Shoot publicitaire studio (Système Interne)',
    description: 'Mise en scène commerciale studio locale avec détourage, ombrage et typographie sans API externe (0 crédit par défaut)',
    isFree: true,
    creditsCost: 0,
    enabled: true,
    monthlyLimit: 0,
  },
  studio_shot: {
    mode: 'studio_shot',
    featureGroup: 'visual_ai',
    label: 'Shoot publicitaire studio IA (FLUX)',
    description: 'Mise en scène commerciale studio photoréaliste générée par FLUX autour du produit réel',
    isFree: false,
    creditsCost: 1,
    enabled: true,
    monthlyLimit: 0,
  },
  mannequin: {
    mode: 'mannequin',
    featureGroup: 'visual_ai',
    label: 'Mise en scène mannequin IA (FLUX)',
    description: 'Présentation avec mannequin réaliste généré par FLUX portant ou utilisant le produit',
    isFree: false,
    creditsCost: 1,
    enabled: true,
    monthlyLimit: 0,
  },
  mannequin_local: {
    mode: 'mannequin_local',
    featureGroup: 'internal_retouch',
    label: 'Mannequin / Décor HD (Système Interne)',
    description: 'Détourage ONNX local et incrustation sur décor studio sans API externe (0 crédit par défaut)',
    isFree: true,
    creditsCost: 0,
    enabled: true,
    monthlyLimit: 0,
  },
  catalog: {
    mode: 'catalog',
    featureGroup: 'catalog_audio',
    label: 'Planche catalogue Interne (2 à 6 articles)',
    description: 'Grille catalogue locale avec QR code et tarifs (0 crédit par défaut)',
    isFree: true,
    creditsCost: 0,
    enabled: true,
    monthlyLimit: 0,
  },
  catalog_ai: {
    mode: 'catalog_ai',
    featureGroup: 'visual_ai',
    label: 'Planche catalogue IA (FLUX)',
    description: 'Grille catalogue avec décor studio sur-mesure généré par FLUX IA',
    isFree: false,
    creditsCost: 1,
    enabled: true,
    monthlyLimit: 0,
  },
  audio: {
    mode: 'audio',
    featureGroup: 'catalog_audio',
    label: 'Musique & Jingle publicitaire IA',
    description: '646+ pistes libres de droits et création jingle MP3/AAC',
    isFree: true,
    creditsCost: 0,
    enabled: true,
    monthlyLimit: 0,
  },
  voiceover_tts: {
    mode: 'voiceover_tts',
    featureGroup: 'catalog_audio',
    label: 'Voix Off Studio IA (TTS)',
    description: 'Synthèse vocale publicitaire réaliste (enregistrement micro gratuit à 0 crédit)',
    isFree: false,
    creditsCost: 1,
    enabled: true,
    monthlyLimit: 0,
  },
  video_compose: {
    mode: 'video_compose',
    featureGroup: 'video_motion',
    label: 'Animation Vidéo 2.5D HD (MP4)',
    description: 'Animation fluide Ken Burns, parallaxe et musique sur image ou prompt (incluse pour abonnés Pro)',
    isFree: false,
    creditsCost: 1,
    enabled: true,
    monthlyLimit: 0,
  },
  video_storyboard: {
    mode: 'video_storyboard',
    featureGroup: 'video_motion',
    label: 'Vidéo Storyboard Multi-Scènes (3 plans)',
    description: 'Montage dynamique 3 scènes variées avec transitions xfade et mixage audio à coût réduit',
    isFree: false,
    creditsCost: 2,
    enabled: true,
    monthlyLimit: 0,
  },
  video_pure_ai: {
    mode: 'video_pure_ai',
    featureGroup: 'video_motion',
    label: 'Vidéo IA Pure Wan 2.1',
    description: 'Génération vidéo 100% IA Wan 2.1 (tarif dynamique selon durée 3s–15s et résolution 360p, 480p, 720p, 1080p)',
    isFree: false,
    creditsCost: 2,
    enabled: true,
    monthlyLimit: 0,
  },
  video_editor: {
    mode: 'video_editor',
    featureGroup: 'video_motion',
    label: 'Montage Vidéo Pro (Coupes, Filtres & Mixage)',
    description: 'Découpe multi-segments, suppression auto des silences, recadrage, filtres cinéma et mixage audio sécurisé',
    isFree: false,
    creditsCost: 1,
    enabled: true,
    monthlyLimit: 0,
  },
  prompt_rewrite_ai: {
    mode: 'prompt_rewrite_ai',
    featureGroup: 'visual_ai',
    label: 'Réécriture Prompt par IA (Gemini Flash Lite)',
    description: 'Reformulation publicitaire économique par Gemini 3.5 Flash Lite (vs Optimiseur interne gratuit)',
    isFree: false,
    creditsCost: 1,
    enabled: true,
    monthlyLimit: 0,
  },
};

const ALL_USAGE_MODES: readonly AiStudioMode[] = [
  'prompt',
  'prompt_local',
  'enhance',
  'enhance_ai',
  'bg_replace_local',
  'bg_replace',
  'cutout_zero_loss',
  'studio_shot_local',
  'studio_shot',
  'mannequin',
  'mannequin_local',
  'catalog',
  'catalog_ai',
  'audio',
  'voiceover_tts',
  'video_compose',
  'video_storyboard',
  'video_pure_ai',
  'video_editor',
  'prompt_rewrite_ai',
];

export function resolveVisualBillingMode(
  mode: string,
  renderEngine?: 'internal' | 'ai',
  routingMode?: AiStudioProviderRoutingMode
): AiStudioMode {
  if (mode === 'prompt' || mode === 'prompt_local') {
    if (routingMode === 'local_zero_cost' || renderEngine === 'internal') {
      return 'prompt_local';
    }
    if (renderEngine === 'ai') {
      return 'prompt';
    }
    return mode as AiStudioMode;
  }
  if (mode === 'enhance' || mode === 'enhance_ai') {
    if (routingMode === 'local_zero_cost' || renderEngine === 'internal') {
      return 'enhance';
    }
    if (renderEngine === 'ai') {
      return 'enhance_ai';
    }
    return mode as AiStudioMode;
  }
  if (mode === 'bg_replace' || mode === 'bg_replace_local') {
    if (routingMode === 'local_zero_cost' || renderEngine === 'internal') {
      return 'bg_replace_local';
    }
    if (renderEngine === 'ai') {
      return 'bg_replace';
    }
    return mode as AiStudioMode;
  }
  if (mode === 'studio_shot' || mode === 'studio_shot_local') {
    if (routingMode === 'local_zero_cost' || renderEngine === 'internal') {
      return 'studio_shot_local';
    }
    if (renderEngine === 'ai') {
      return 'studio_shot';
    }
    return mode as AiStudioMode;
  }
  if (mode === 'catalog' || mode === 'catalog_ai') {
    if (routingMode === 'local_zero_cost' || renderEngine === 'internal') {
      return 'catalog';
    }
    if (renderEngine === 'ai') {
      return 'catalog_ai';
    }
    return mode as AiStudioMode;
  }
  if (mode === 'mannequin' || mode === 'mannequin_local') {
    if (routingMode === 'local_zero_cost' || renderEngine === 'internal') {
      return 'mannequin_local';
    }
    return 'mannequin';
  }
  if (ALL_USAGE_MODES.includes(mode as AiStudioMode)) {
    return mode as AiStudioMode;
  }
  return 'prompt';
}

function cloneDefaultUsagePricing(): AiStudioUsagePricingMap {
  const out = {} as AiStudioUsagePricingMap;
  for (const mode of ALL_USAGE_MODES) {
    out[mode] = { ...DEFAULT_USAGE_PRICING[mode] };
  }
  return out;
}

function cloneDefaultUsageGroups(): AiStudioUsageGroupMap {
  const out = {} as AiStudioUsageGroupMap;
  for (const groupId of ALL_USAGE_GROUP_IDS) {
    out[groupId] = { ...DEFAULT_USAGE_GROUPS[groupId] };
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
  allowAiVideoBlueprint: true,
  aiVideoBlueprintCredits: 1,
  aiVideoBlueprintModel: DEFAULT_FLUX_BLUEPRINT_MODEL,
  aiVideoBlueprintModelPrices: normalizeFluxBlueprintModelPrices(),
  aiVideoBlueprintDefaultMode: 'local',
  allowHdVideoExport: true,
  hdVideoExportExtraCredits: 1,
  providerRoutingMode: 'hybrid_flux_local',
  retentionDays: 30,
  pureAiVideoEnabled: true,
  pureAiVideoCredits: 2,
  autoPublishMutatedTemplates: true,
  maxMonthlyGenerationsPerUser: 400,
  campaignCashbackThresholdXofMinor: 25000,
  campaignCashbackCredits: 2,
  usagePricing: cloneDefaultUsagePricing(),
  usageGroups: cloneDefaultUsageGroups(),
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
      const rawLimit = Math.max(0, Math.min(10000, Math.round(Number(incoming.monthlyLimit ?? def.monthlyLimit))));
      const featureGroup: AiStudioFeatureGroupId =
        incoming.featureGroup && ALL_USAGE_GROUP_IDS.includes(incoming.featureGroup)
          ? incoming.featureGroup
          : def.featureGroup;
      out[mode] = {
        mode,
        featureGroup,
        label: String(incoming.label || def.label),
        description: String(incoming.description || def.description),
        isFree: isFree || rawCost === 0,
        creditsCost: isFree ? 0 : Math.max(1, rawCost),
        enabled: incoming.enabled !== false,
        monthlyLimit: rawLimit,
      };
    } else if (legacyFlags) {
      if ((mode === 'catalog' || mode === 'audio') && legacyFlags.freeCatalogAndAudioEnabled === false) {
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

function normalizeUsageGroupsMap(
  rawGroups: Partial<Record<AiStudioFeatureGroupId, Partial<AiStudioUsageGroupConfig>>> | undefined
): AiStudioUsageGroupMap {
  const out = cloneDefaultUsageGroups();
  for (const groupId of ALL_USAGE_GROUP_IDS) {
    const def = DEFAULT_USAGE_GROUPS[groupId];
    const incoming = rawGroups?.[groupId];
    if (incoming) {
      out[groupId] = {
        id: groupId,
        label: String(incoming.label || def.label),
        description: String(incoming.description || def.description),
        enabled: incoming.enabled !== false,
        monthlyLimit: Math.max(0, Math.min(50000, Math.round(Number(incoming.monthlyLimit ?? def.monthlyLimit)))),
      };
    }
  }
  return out;
}

function normalizePacksConfig(rawPacks: unknown, fallbackPacks: AiStudioPackConfig[]): AiStudioPackConfig[] {
  if (!Array.isArray(rawPacks) || rawPacks.length === 0) return fallbackPacks;
  return rawPacks.map((p: Partial<AiStudioPackConfig>, idx) => ({
    id: String(p?.id || fallbackPacks[idx]?.id || `pack_${idx + 1}`).trim() || `pack_${idx + 1}`,
    label: String(p?.label || fallbackPacks[idx]?.label || 'Pack Studio'),
    credits: Math.max(1, Math.round(Number(p?.credits || 1))),
    basePriceXofMinor: Math.max(25, Math.round(Number(p?.basePriceXofMinor || 150))),
    badge: p?.badge ? String(p.badge) : undefined,
    active: p?.active !== false,
  }));
}

function normalizePlansConfig(rawPlans: unknown, fallbackPlans: AiStudioPlanConfig[]): AiStudioPlanConfig[] {
  if (!Array.isArray(rawPlans) || rawPlans.length === 0) return fallbackPlans;
  return rawPlans.map((p: Partial<AiStudioPlanConfig>, idx) => {
    const rawId = String(p?.id || fallbackPlans[idx]?.id || `plan_${idx + 1}`)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '_');
    const safeId = rawId && rawId !== 'free' ? rawId : `plan_${idx + 1}`;
    return {
      id: safeId,
      label: String(p?.label || fallbackPlans[idx]?.label || 'Abonnement Studio'),
      monthlyCredits: Math.max(5, Math.round(Number(p?.monthlyCredits || 30))),
      baseMonthlyPriceXofMinor: Math.max(100, Math.round(Number(p?.baseMonthlyPriceXofMinor || 2500))),
      includesUnlimitedAudio: p?.includesUnlimitedAudio !== false,
      includesUnlimitedVideoCompose: Boolean(p?.includesUnlimitedVideoCompose),
      badge: p?.badge ? String(p.badge) : undefined,
      active: p?.active !== false,
    };
  });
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
    const validRouting: AiStudioProviderRoutingMode = normalizeProviderRoutingMode(parsed.providerRoutingMode);

    const usagePricing = normalizeUsagePricingMap(parsed.usagePricing, {
      freeCatalogAndAudioEnabled: parsed.freeCatalogAndAudioEnabled,
      pureAiVideoEnabled: parsed.pureAiVideoEnabled,
      pureAiVideoCredits: parsed.pureAiVideoCredits,
    });
    const usageGroups = normalizeUsageGroupsMap(parsed.usageGroups);

    return {
      enabled: parsed.enabled !== false,
      freeTrialUnlocks: Math.max(0, Math.min(20, Math.round(Number(parsed.freeTrialUnlocks ?? DEFAULT_AI_STUDIO_CONFIG.freeTrialUnlocks)))),
      requireVerifiedAccountForFreeTrial: parsed.requireVerifiedAccountForFreeTrial !== false,
      freeCatalogAndAudioEnabled: Boolean(usagePricing.catalog.isFree && usagePricing.audio.isFree),
      freeVideoComposeForSubscribers: parsed.freeVideoComposeForSubscribers !== false,
      allowGeminiCopyEnrichment: parsed.allowGeminiCopyEnrichment !== false,
      allowAiVideoBlueprint: parsed.allowAiVideoBlueprint !== false,
      aiVideoBlueprintCredits: Math.max(0, Math.min(50, Math.round(Number(parsed.aiVideoBlueprintCredits ?? DEFAULT_AI_STUDIO_CONFIG.aiVideoBlueprintCredits)))),
      aiVideoBlueprintModel: normalizeFluxBlueprintModel(parsed.aiVideoBlueprintModel),
      aiVideoBlueprintModelPrices: normalizeFluxBlueprintModelPrices(parsed.aiVideoBlueprintModelPrices),
      aiVideoBlueprintDefaultMode: parsed.aiVideoBlueprintDefaultMode === 'ai' ? 'ai' : 'local',
      allowHdVideoExport: parsed.allowHdVideoExport !== false,
      hdVideoExportExtraCredits: Math.max(0, Math.min(20, Math.round(Number(parsed.hdVideoExportExtraCredits ?? DEFAULT_AI_STUDIO_CONFIG.hdVideoExportExtraCredits)))),
      providerRoutingMode: validRouting,
      retentionDays: Math.max(7, Math.min(180, Math.round(Number(parsed.retentionDays ?? 30)))),
      pureAiVideoEnabled: usagePricing.video_pure_ai.enabled,
      pureAiVideoCredits: usagePricing.video_pure_ai.isFree ? 0 : usagePricing.video_pure_ai.creditsCost,
      autoPublishMutatedTemplates: parsed.autoPublishMutatedTemplates !== false,
      maxMonthlyGenerationsPerUser: Math.max(20, Math.min(5000, Math.round(Number(parsed.maxMonthlyGenerationsPerUser ?? DEFAULT_AI_STUDIO_CONFIG.maxMonthlyGenerationsPerUser)))),
      campaignCashbackThresholdXofMinor: Math.max(0, Math.round(Number(parsed.campaignCashbackThresholdXofMinor ?? DEFAULT_AI_STUDIO_CONFIG.campaignCashbackThresholdXofMinor))),
      campaignCashbackCredits: Math.max(0, Math.min(50, Math.round(Number(parsed.campaignCashbackCredits ?? DEFAULT_AI_STUDIO_CONFIG.campaignCashbackCredits)))),
      usagePricing,
      usageGroups,
      packs: normalizePacksConfig(parsed.packs, DEFAULT_AI_STUDIO_CONFIG.packs),
      plans: normalizePlansConfig(parsed.plans, DEFAULT_AI_STUDIO_CONFIG.plans),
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

  const validRouting: AiStudioProviderRoutingMode = updates.providerRoutingMode
    ? normalizeProviderRoutingMode(updates.providerRoutingMode)
    : current.providerRoutingMode;

  let mergedUsage = normalizeUsagePricingMap(
    updates.usagePricing ? { ...current.usagePricing, ...updates.usagePricing } : current.usagePricing
  );
  const mergedGroups = normalizeUsageGroupsMap(
    updates.usageGroups ? { ...current.usageGroups, ...updates.usageGroups } : current.usageGroups
  );

  // Sync legacy shortcut fields bidirectionally with the granular matrix
  const matrixPureChanged =
    updates.usagePricing?.video_pure_ai !== undefined &&
    (updates.usagePricing.video_pure_ai.enabled !== current.usagePricing.video_pure_ai.enabled ||
      updates.usagePricing.video_pure_ai.creditsCost !== current.usagePricing.video_pure_ai.creditsCost ||
      updates.usagePricing.video_pure_ai.isFree !== current.usagePricing.video_pure_ai.isFree);

  if (matrixPureChanged) {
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

  const matrixCatAudioChanged =
    updates.usagePricing !== undefined &&
    (updates.usagePricing.catalog?.isFree !== current.usagePricing.catalog.isFree ||
      updates.usagePricing.audio?.isFree !== current.usagePricing.audio.isFree);

  if (!matrixCatAudioChanged && updates.freeCatalogAndAudioEnabled !== undefined && updates.freeCatalogAndAudioEnabled !== current.freeCatalogAndAudioEnabled) {
    const isFreeFlag = Boolean(updates.freeCatalogAndAudioEnabled);
    mergedUsage.catalog.isFree = isFreeFlag;
    mergedUsage.catalog.creditsCost = isFreeFlag ? 0 : Math.max(1, mergedUsage.catalog.creditsCost || 1);
    mergedUsage.audio.isFree = isFreeFlag;
    mergedUsage.audio.creditsCost = isFreeFlag ? 0 : Math.max(1, mergedUsage.audio.creditsCost || 1);
  }

  const nextFreeCatAndAudio = Boolean(mergedUsage.catalog.isFree && mergedUsage.audio.isFree);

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
    allowAiVideoBlueprint:
      updates.allowAiVideoBlueprint !== undefined
        ? Boolean(updates.allowAiVideoBlueprint)
        : current.allowAiVideoBlueprint,
    aiVideoBlueprintCredits:
      updates.aiVideoBlueprintCredits !== undefined
        ? Math.max(0, Math.min(50, Math.round(Number(updates.aiVideoBlueprintCredits))))
        : current.aiVideoBlueprintCredits,
    aiVideoBlueprintModel:
      updates.aiVideoBlueprintModel !== undefined
        ? normalizeFluxBlueprintModel(updates.aiVideoBlueprintModel)
        : current.aiVideoBlueprintModel,
    aiVideoBlueprintModelPrices:
      updates.aiVideoBlueprintModelPrices !== undefined
        ? normalizeFluxBlueprintModelPrices({
            ...current.aiVideoBlueprintModelPrices,
            ...updates.aiVideoBlueprintModelPrices,
          })
        : current.aiVideoBlueprintModelPrices,
    aiVideoBlueprintDefaultMode:
      updates.aiVideoBlueprintDefaultMode === 'ai' || updates.aiVideoBlueprintDefaultMode === 'local'
        ? updates.aiVideoBlueprintDefaultMode
        : current.aiVideoBlueprintDefaultMode,
    allowHdVideoExport:
      updates.allowHdVideoExport !== undefined
        ? Boolean(updates.allowHdVideoExport)
        : current.allowHdVideoExport,
    hdVideoExportExtraCredits:
      updates.hdVideoExportExtraCredits !== undefined
        ? Math.max(0, Math.min(20, Math.round(Number(updates.hdVideoExportExtraCredits))))
        : current.hdVideoExportExtraCredits,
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
    usageGroups: mergedGroups,
    packs: Array.isArray(updates.packs) && updates.packs.length > 0 ? normalizePacksConfig(updates.packs, current.packs) : current.packs,
    plans: Array.isArray(updates.plans) && updates.plans.length > 0 ? normalizePlansConfig(updates.plans, current.plans) : current.plans,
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

const renewingUsersGuard = new Set<string>();

export function ensureAiStudioWallet(userId: string): {
  userId: string;
  freeTrialUsed: number;
  creditsBalance: number;
  planCode: AiStudioPlanId;
  monthlyQuota: number;
  monthlyUsed: number;
  autoRenew: boolean;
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
        auto_renew?: number;
        subscription_renews_at: string | null;
        total_generations: number;
        total_unlocked: number;
      }
    | undefined;

  if (!row) {
    db.prepare(`
      INSERT INTO ai_studio_wallets (
        user_id, free_trial_used, credits_balance, plan_code, monthly_quota, monthly_used, auto_renew,
        subscription_renews_at, total_generations, total_unlocked, created_at, updated_at
      ) VALUES (?, 0, 0, 'free', 0, 0, 0, NULL, 0, 0, ?, ?)
    `).run(userId, now, now);
    schedulePostgresTablesSync(['ai_studio_wallets'], 250);
    row = {
      user_id: userId,
      free_trial_used: 0,
      credits_balance: 0,
      plan_code: 'free',
      monthly_quota: 0,
      monthly_used: 0,
      auto_renew: 0,
      subscription_renews_at: null,
      total_generations: 0,
      total_unlocked: 0,
    };
  }

  // Handle subscription renewal or graceful expiry + 50% unused quota carryover
  if (row.plan_code !== 'free' && row.subscription_renews_at && !renewingUsersGuard.has(userId)) {
    const expMs = Date.parse(row.subscription_renews_at);
    if (Number.isFinite(expMs) && expMs < Date.now()) {
      let autoRenewed = false;
      if (Number(row.auto_renew || 0) === 1) {
        renewingUsersGuard.add(userId);
        try {
          const cfgCheck = getAiStudioAdminConfig();
          const planActive = cfgCheck.plans.find((p) => p.id === row!.plan_code && p.active);
          if (planActive) {
            const cur = getUserPrimaryCurrency(userId, 'XOF');
            purchaseAiStudioWithWallet({
              userId,
              purchaseType: 'plan',
              code: planActive.id,
              currency: cur,
            });
            autoRenewed = true;
            row = db.prepare('SELECT * FROM ai_studio_wallets WHERE user_id = ?').get(userId) as typeof row;
          }
        } catch {
          autoRenewed = false;
        } finally {
          renewingUsersGuard.delete(userId);
        }
      }

      if (!autoRenewed && row) {
        const unusedMonthly = Math.max(0, Number(row.monthly_quota || 0) - Number(row.monthly_used || 0));
        const carryoverCredits = unusedMonthly > 0 ? Math.ceil(unusedMonthly * 0.5) : 0;
        const userCur = getUserPrimaryCurrency(userId, 'XOF');
        const oldPlan = row.plan_code;
        withTransaction((database) => {
          database
            .prepare(`
              UPDATE ai_studio_wallets
              SET plan_code = 'free',
                  monthly_quota = 0,
                  monthly_used = 0,
                  auto_renew = 0,
                  credits_balance = credits_balance + ?,
                  subscription_renews_at = NULL,
                  updated_at = ?
              WHERE user_id = ?
            `)
            .run(carryoverCredits, now, userId);

          if (carryoverCredits > 0) {
            database
              .prepare(`
                INSERT INTO ai_studio_transactions (
                  id, user_id, tx_kind, pack_or_plan_code, credits_delta, amount_minor, currency, reference_id, note, created_at
                ) VALUES (?, ?, 'subscription_carryover', ?, ?, 0, ?, ?, ?, ?)
              `)
              .run(
                randomUUID(),
                userId,
                oldPlan,
                carryoverCredits,
                userCur,
                oldPlan,
                `Expiration forfait ${oldPlan} : +${carryoverCredits} crédit(s) reportés (50% de vos ${unusedMonthly} crédits inutilisés)`,
                now
              );
          }

          try {
            database
              .prepare(`
                INSERT INTO notifications (id, user_id, title, body, category, read_flag, created_at)
                VALUES (?, ?, ?, ?, 'ai_studio', 0, ?)
              `)
              .run(
                randomUUID(),
                userId,
                'Abonnement AI Studio expiré',
                carryoverCredits > 0
                  ? `Votre forfait ${oldPlan.toUpperCase()} a expiré. 50% de vos crédits mensuels restants (+${carryoverCredits} crédit(s)) ont été convertis en crédits permanents.`
                  : `Votre forfait ${oldPlan.toUpperCase()} a expiré. Vous pouvez le réactiver à tout moment depuis AI Studio.`,
                now
              );
          } catch {
            // ignore if notifications schema varies
          }
        });
        schedulePostgresTablesSync(['ai_studio_wallets', 'ai_studio_transactions', 'notifications'], 250);
        row.plan_code = 'free';
        row.monthly_quota = 0;
        row.monthly_used = 0;
        row.auto_renew = 0;
        row.credits_balance = Number(row.credits_balance || 0) + carryoverCredits;
        row.subscription_renews_at = null;
      }
    }
  }

  const cfg = getAiStudioAdminConfig();
  const validPlanExists = row!.plan_code && row!.plan_code !== 'free' && cfg.plans.some((p) => p.id === row!.plan_code);

  return {
    userId: row!.user_id,
    freeTrialUsed: Number(row!.free_trial_used || 0),
    creditsBalance: Number(row!.credits_balance || 0),
    planCode: (validPlanExists ? row!.plan_code : 'free') as AiStudioPlanId,
    monthlyQuota: Number(row!.monthly_quota || 0),
    monthlyUsed: Number(row!.monthly_used || 0),
    autoRenew: Number(row!.auto_renew || 0) === 1,
    subscriptionRenewsAt: row!.subscription_renews_at,
    totalGenerations: Number(row!.total_generations || 0),
    totalUnlocked: Number(row!.total_unlocked || 0),
  };
}

export function setAiStudioAutoRenew(userId: string, autoRenew: boolean): { autoRenew: boolean } {
  const wallet = ensureAiStudioWallet(userId);
  if (wallet.planCode === 'free' && autoRenew) {
    throw new Error('Aucun abonnement AI Studio actif à renouveler automatiquement.');
  }
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare('UPDATE ai_studio_wallets SET auto_renew = ?, updated_at = ? WHERE user_id = ?').run(
    autoRenew ? 1 : 0,
    now,
    userId
  );
  schedulePostgresTablesSync(['ai_studio_wallets'], 250);
  return { autoRenew: Boolean(autoRenew) };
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

  const userRow = db
    .prepare('SELECT email, phone, email_verified, phone_verified, role FROM users WHERE id = ?')
    .get(userId) as
    | { email: string; phone?: string | null; email_verified: number; phone_verified: number; role: string }
    | undefined;

  if (!userRow) {
    return { eligible: false, remaining: 0, reason: 'Compte introuvable.' };
  }

  const emailCheck = isQuickDisposableEmail(userRow.email || '');
  if (emailCheck.disposable) {
    return {
      eligible: false,
      remaining: 0,
      reason: emailCheck.reason || 'Adresse e-mail temporaire ou alias non éligible à l’essai gratuit.',
    };
  }

  // Anti-abus multi-comptes : vérifie si le même e-mail canonique ou téléphone normalisé a déjà consommé un essai gratuit
  const normalizedPhoneDigits = String(userRow.phone || '').replace(/\D/g, '');
  if (emailCheck.canonicalEmail) {
    const otherSameEmail = db
      .prepare(
        `SELECT u.id
         FROM users u
         JOIN ai_studio_wallets w ON w.user_id = u.id
         WHERE u.id != ? AND LOWER(TRIM(u.email)) = ? AND w.free_trial_used > 0
         LIMIT 1`
      )
      .get(userId, emailCheck.canonicalEmail) as { id: string } | undefined;
    if (otherSameEmail) {
      return {
        eligible: false,
        remaining: 0,
        reason: 'L’essai gratuit a déjà été utilisé avec cette adresse e-mail.',
      };
    }
  }
  if (normalizedPhoneDigits.length >= 8) {
    const otherPhoneRows = db
      .prepare(
        `SELECT u.id, u.phone
         FROM users u
         JOIN ai_studio_wallets w ON w.user_id = u.id
         WHERE u.id != ? AND u.phone IS NOT NULL AND u.phone != '' AND w.free_trial_used > 0`
      )
      .all(userId) as Array<{ id: string; phone: string }>;
    const suffix = normalizedPhoneDigits.slice(-8);
    if (otherPhoneRows.some((r) => String(r.phone || '').replace(/\D/g, '').endsWith(suffix))) {
      return {
        eligible: false,
        remaining: 0,
        reason: 'L’essai gratuit a déjà été utilisé sur ce numéro de téléphone.',
      };
    }
  }

  if (cfg.requireVerifiedAccountForFreeTrial) {
    const isAdmin = isStudioAdminRole(userRow.role);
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

export function getUserMonthlyFeatureUsageCounts(userId: string): {
  byMode: Record<AiStudioMode, number>;
  byGroup: Record<AiStudioFeatureGroupId, number>;
  totalJobs: number;
} {
  const db = getDb();
  const cfg = getAiStudioAdminConfig();
  const startOfMonth = `${new Date().toISOString().slice(0, 7)}-01T00:00:00.000Z`;

  const byMode = {} as Record<AiStudioMode, number>;
  for (const mode of ALL_USAGE_MODES) {
    byMode[mode] = 0;
  }

  const jobRows = db
    .prepare("SELECT mode, COUNT(*) as cnt FROM ai_studio_jobs WHERE user_id = ? AND created_at >= ? AND status != 'failed' GROUP BY mode")
    .all(userId, startOfMonth) as Array<{ mode: string; cnt: number }>;

  let totalJobs = 0;
  for (const row of jobRows) {
    const cnt = Number(row.cnt || 0);
    totalJobs += cnt;
    if (ALL_USAGE_MODES.includes(row.mode as AiStudioMode)) {
      byMode[row.mode as AiStudioMode] += cnt;
    }
  }

  // Also count non-job tool actions (free or paid cutout_zero_loss & prompt_rewrite_ai)
  const txRows = db
    .prepare(
      `SELECT pack_or_plan_code as mode, COUNT(*) as cnt
       FROM ai_studio_transactions
       WHERE user_id = ? AND created_at >= ?
         AND tx_kind IN ('feature_usage', 'unlock_consume')
         AND pack_or_plan_code IN ('cutout_zero_loss', 'prompt_rewrite_ai')
       GROUP BY pack_or_plan_code`
    )
    .all(userId, startOfMonth) as Array<{ mode: string; cnt: number }>;

  for (const row of txRows) {
    if (row.mode === 'cutout_zero_loss' || row.mode === 'prompt_rewrite_ai') {
      byMode[row.mode] = Number(row.cnt || 0);
    }
  }

  const byGroup: Record<AiStudioFeatureGroupId, number> = {
    internal_retouch: 0,
    visual_ai: 0,
    catalog_audio: 0,
    video_motion: 0,
  };
  for (const mode of ALL_USAGE_MODES) {
    const groupId = cfg.usagePricing[mode]?.featureGroup || DEFAULT_USAGE_PRICING[mode].featureGroup;
    byGroup[groupId] += byMode[mode] || 0;
  }

  return { byMode, byGroup, totalJobs };
}

export function recordStudioFeatureUsage(params: {
  userId: string;
  mode: 'cutout_zero_loss' | 'prompt_rewrite_ai';
  referenceId: string;
  note?: string;
}): void {
  const db = getDb();
  const now = new Date().toISOString();
  const userCurrency = getUserPrimaryCurrency(params.userId, 'XOF');
  db.prepare(`
    INSERT INTO ai_studio_transactions (
      id, user_id, tx_kind, pack_or_plan_code, credits_delta, amount_minor, currency, reference_id, note, created_at
    ) VALUES (?, ?, 'feature_usage', ?, 0, 0, ?, ?, ?, ?)
  `).run(
    randomUUID(),
    params.userId,
    params.mode,
    userCurrency,
    params.referenceId,
    params.note || `Utilisation ${params.mode} (0 crédit)`,
    now
  );
  schedulePostgresTablesSync(['ai_studio_transactions'], 400);
}

export function assertStudioFeatureQuotaAvailable(params: {
  userId: string;
  mode: AiStudioMode;
  userRole?: string;
}): void {
  if (isStudioAdminRole(params.userRole)) return;

  const cfg = getAiStudioAdminConfig();
  const rule = cfg.usagePricing[params.mode];
  if (!rule) return;
  if (!rule.enabled) {
    throw new Error(`La fonctionnalité « ${rule.label} » est désactivée par l’administrateur.`);
  }

  const group = cfg.usageGroups?.[rule.featureGroup];
  if (group && !group.enabled) {
    throw new Error(`Le groupe « ${group.label} » est temporairement suspendu par l’administrateur.`);
  }

  const usage = getUserMonthlyFeatureUsageCounts(params.userId);
  const usedIndividually = usage.byMode[params.mode] || 0;
  if (rule.monthlyLimit > 0 && usedIndividually >= rule.monthlyLimit) {
    throw new Error(
      `Limite mensuelle atteinte pour « ${rule.label} » (${usedIndividually}/${rule.monthlyLimit} utilisations ce mois).`
    );
  }

  if (group && group.monthlyLimit > 0) {
    const usedGroup = usage.byGroup[group.id] || 0;
    if (usedGroup >= group.monthlyLimit) {
      throw new Error(
        `Limite mensuelle groupée atteinte pour « ${group.label} » (${usedGroup}/${group.monthlyLimit} utilisations ce mois).`
      );
    }
  }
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

  const usageCounts = getUserMonthlyFeatureUsageCounts(userId);

  const transactions = db
    .prepare('SELECT id, tx_kind, pack_or_plan_code, credits_delta, amount_minor, currency, note, created_at FROM ai_studio_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 20')
    .all(userId);

  const effectiveUsagePricing = {} as Record<
    AiStudioMode,
    AiStudioUsageRule & {
      effectiveCreditsCost: number;
      monthlyUsed: number;
      monthlyRemaining: number | null;
    }
  >;
  for (const mode of ALL_USAGE_MODES) {
    const rule = cfg.usagePricing[mode];
    const effectiveCreditsCost = computeUnlockCreditCost({
      mode,
      assetKind:
        mode === 'audio' || mode === 'voiceover_tts'
          ? 'audio'
          : mode === 'video_compose' || mode === 'video_storyboard' || mode === 'video_pure_ai'
          ? 'video'
          : 'image',
      planCode: wallet.planCode,
    });
    const monthlyUsed = usageCounts.byMode[mode] || 0;
    effectiveUsagePricing[mode] = {
      ...rule,
      effectiveCreditsCost,
      monthlyUsed,
      monthlyRemaining: rule.monthlyLimit > 0 ? Math.max(0, rule.monthlyLimit - monthlyUsed) : null,
    };
  }

  const effectiveUsageGroups = {} as Record<
    AiStudioFeatureGroupId,
    AiStudioUsageGroupConfig & {
      monthlyUsed: number;
      monthlyRemaining: number | null;
    }
  >;
  for (const groupId of ALL_USAGE_GROUP_IDS) {
    const group = cfg.usageGroups[groupId];
    const monthlyUsed = usageCounts.byGroup[groupId] || 0;
    effectiveUsageGroups[groupId] = {
      ...group,
      monthlyUsed,
      monthlyRemaining: group.monthlyLimit > 0 ? Math.max(0, group.monthlyLimit - monthlyUsed) : null,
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
      monthlyGenerationsUsed: usageCounts.totalJobs,
      monthlyGenerationsCap: cfg.maxMonthlyGenerationsPerUser,
    },
    advertiserCashWallet: {
      currency,
      availableMinor: Number(advWallet?.available_minor || 0),
      formattedAvailable: formatSmartCurrencyAmount(Number(advWallet?.available_minor || 0), currency),
    },
    policies: {
      freeTrialUnlocks: cfg.freeTrialUnlocks,
      requireVerifiedAccountForFreeTrial: cfg.requireVerifiedAccountForFreeTrial,
      freeCatalogAndAudioEnabled: cfg.freeCatalogAndAudioEnabled,
      freeVideoComposeForSubscribers: cfg.freeVideoComposeForSubscribers,
      allowGeminiCopyEnrichment: cfg.allowGeminiCopyEnrichment,
      allowAiVideoBlueprint: cfg.allowAiVideoBlueprint,
      aiVideoBlueprintCredits: resolveFluxBlueprintCreditCost({
        model: cfg.aiVideoBlueprintModel,
        fallbackCredits: cfg.aiVideoBlueprintCredits,
        modelPrices: cfg.aiVideoBlueprintModelPrices,
      }),
      aiVideoBlueprintModel: cfg.aiVideoBlueprintModel,
      aiVideoBlueprintModelPrices: cfg.aiVideoBlueprintModelPrices,
      aiVideoBlueprintDefaultMode: cfg.aiVideoBlueprintDefaultMode,
      allowHdVideoExport: cfg.allowHdVideoExport,
      hdVideoExportExtraCredits: cfg.hdVideoExportExtraCredits,
      campaignCashbackThresholdXofMinor: cfg.campaignCashbackThresholdXofMinor,
      campaignCashbackCredits: cfg.campaignCashbackCredits,
      retentionDays: cfg.retentionDays,
      pureAiVideoEnabled: cfg.usagePricing.video_pure_ai.enabled,
      pureAiVideoCredits: cfg.usagePricing.video_pure_ai.isFree ? 0 : cfg.usagePricing.video_pure_ai.creditsCost,
      pureAiVideoPricingMatrix: {
        '360p': {
          3: computePureAiVideoCreditCost({ durationSec: 3, resolution: '360p' }),
          5: computePureAiVideoCreditCost({ durationSec: 5, resolution: '360p' }),
          8: computePureAiVideoCreditCost({ durationSec: 8, resolution: '360p' }),
          10: computePureAiVideoCreditCost({ durationSec: 10, resolution: '360p' }),
          12: computePureAiVideoCreditCost({ durationSec: 12, resolution: '360p' }),
          15: computePureAiVideoCreditCost({ durationSec: 15, resolution: '360p' }),
        },
        '480p': {
          3: computePureAiVideoCreditCost({ durationSec: 3, resolution: '480p' }),
          5: computePureAiVideoCreditCost({ durationSec: 5, resolution: '480p' }),
          8: computePureAiVideoCreditCost({ durationSec: 8, resolution: '480p' }),
          10: computePureAiVideoCreditCost({ durationSec: 10, resolution: '480p' }),
          12: computePureAiVideoCreditCost({ durationSec: 12, resolution: '480p' }),
          15: computePureAiVideoCreditCost({ durationSec: 15, resolution: '480p' }),
        },
        '720p': {
          3: computePureAiVideoCreditCost({ durationSec: 3, resolution: '720p' }),
          5: computePureAiVideoCreditCost({ durationSec: 5, resolution: '720p' }),
          8: computePureAiVideoCreditCost({ durationSec: 8, resolution: '720p' }),
          10: computePureAiVideoCreditCost({ durationSec: 10, resolution: '720p' }),
          12: computePureAiVideoCreditCost({ durationSec: 12, resolution: '720p' }),
          15: computePureAiVideoCreditCost({ durationSec: 15, resolution: '720p' }),
        },
        '1080p': {
          3: computePureAiVideoCreditCost({ durationSec: 3, resolution: '1080p' }),
          5: computePureAiVideoCreditCost({ durationSec: 5, resolution: '1080p' }),
          8: computePureAiVideoCreditCost({ durationSec: 8, resolution: '1080p' }),
          10: computePureAiVideoCreditCost({ durationSec: 10, resolution: '1080p' }),
          12: computePureAiVideoCreditCost({ durationSec: 12, resolution: '1080p' }),
          15: computePureAiVideoCreditCost({ durationSec: 15, resolution: '1080p' }),
        },
      },
      providerRoutingMode: cfg.providerRoutingMode,
      autoPublishMutatedTemplates: cfg.autoPublishMutatedTemplates,
    },
    usagePricing: effectiveUsagePricing,
    usageGroups: effectiveUsageGroups,
    pricing,
    transactions,
  };
}

export type StudioVideoResolution = '360p' | '480p' | '720p' | '1080p';

export function computePureAiVideoCreditCost(params: {
  durationSec: number;
  resolution?: StudioVideoResolution;
}): number {
  const cfg = getAiStudioAdminConfig();
  const rule = cfg.usagePricing.video_pure_ai;
  if (!rule || rule.isFree || rule.creditsCost <= 0) return 0;

  // Base cost for 5s in 720p HD (default: 2 credits for Wan 2.1)
  const base5s720p = Math.max(1, Math.round(rule.creditsCost));
  const dur = Math.max(3, Math.min(15, Math.round(Number(params.durationSec || 5))));
  const durationScale =
    dur <= 3 ? 0.7 : dur <= 5 ? 1.0 : dur <= 8 ? 1.4 : dur <= 10 ? 1.8 : 2.2;
  const resolutionScale =
    params.resolution === '360p'
      ? 0.6
      : params.resolution === '480p'
      ? 0.8
      : params.resolution === '1080p'
      ? 1.6
      : 1.0;
  return Math.max(1, Math.round(base5s720p * durationScale * resolutionScale));
}

export function computeUnlockCreditCost(params: {
  mode: string;
  assetKind: string;
  planCode: AiStudioPlanId;
}): number {
  if (params.mode === 'voiceover_mic') return 0;

  const cfg = getAiStudioAdminConfig();
  const routingMode = normalizeProviderRoutingMode(cfg.providerRoutingMode);
  const rawModeKey = (ALL_USAGE_MODES.includes(params.mode as AiStudioMode)
    ? params.mode
    : params.assetKind === 'audio'
    ? 'audio'
    : params.assetKind === 'video'
    ? 'video_compose'
    : 'prompt') as AiStudioMode;

  if (rawModeKey === 'prompt_rewrite_ai' && routingMode === 'local_zero_cost') {
    return 0;
  }

  const modeKey: AiStudioMode =
    routingMode === 'local_zero_cost' &&
    (rawModeKey === 'prompt' ||
      rawModeKey === 'mannequin' ||
      rawModeKey === 'catalog_ai' ||
      rawModeKey === 'enhance_ai' ||
      rawModeKey === 'bg_replace' ||
      rawModeKey === 'studio_shot')
      ? resolveVisualBillingMode(rawModeKey, undefined, routingMode)
      : rawModeKey;

  const rule = cfg.usagePricing[modeKey];
  if (!rule) return 1;
  if (rule.isFree || rule.creditsCost <= 0) return 0;

  // Subscriber unlimited music/jingles only covers 'audio' (never paid 'voiceover_tts')
  if (modeKey === 'audio') {
    const activePlan = cfg.plans.find((p) => p.id === params.planCode);
    if (activePlan?.includesUnlimitedAudio) return 0;
  }
  if (modeKey === 'video_compose' && cfg.freeVideoComposeForSubscribers) {
    const activePlan = cfg.plans.find((p) => p.id === params.planCode);
    if (activePlan?.includesUnlimitedVideoCompose) return 0;
  }

  return Math.max(1, Math.round(rule.creditsCost));
}

/**
 * Atomically deducts `cost` across monthly subscription quota FIRST, then permanent `credits_balance`,
 * preventing split-balance deadlock when e.g. 4 monthly + 6 permanent >= 10 required.
 */
export function deductCombinedStudioCredits(params: {
  userId: string;
  cost: number;
  txPackOrPlanCode: string;
  referenceId: string;
  notePrefix: string;
  incrementTotalUnlocked?: boolean;
}): {
  usedSource: 'subscription' | 'credits';
  fromMonthly: number;
  fromCredits: number;
  remainingMonthly: number;
  remainingCredits: number;
} {
  const cost = Math.max(1, Math.round(params.cost));
  const wallet = ensureAiStudioWallet(params.userId);
  const monthlyRemaining = wallet.planCode !== 'free' ? Math.max(0, wallet.monthlyQuota - wallet.monthlyUsed) : 0;
  const totalCombined = monthlyRemaining + wallet.creditsBalance;

  if (totalCombined < cost) {
    throw new Error(
      `Solde AI Studio insuffisant (${totalCombined} crédit(s) disponible(s) pour ${cost} requis). Rechargez un pack ou passez à une durée/résolution inférieure.`
    );
  }

  const fromMonthly = Math.min(cost, monthlyRemaining);
  const fromCredits = cost - fromMonthly;
  const userCurrency = getUserPrimaryCurrency(params.userId, 'XOF');
  const now = new Date().toISOString();
  const unlockInc = params.incrementTotalUnlocked ? 1 : 0;

  const noteParts: string[] = [];
  if (fromMonthly > 0) noteParts.push(`${fromMonthly} mensuel(s)`);
  if (fromCredits > 0) noteParts.push(`${fromCredits} permanent(s)`);
  const fullNote = `${params.notePrefix} (-${noteParts.join(' + ')})`;

  withTransaction((database) => {
    const updated = database
      .prepare(
        `UPDATE ai_studio_wallets
         SET monthly_used = monthly_used + ?,
             credits_balance = credits_balance - ?,
             total_unlocked = total_unlocked + ?,
             updated_at = ?
         WHERE user_id = ?
           AND credits_balance >= ?
           AND (? = 0 OR (plan_code != 'free' AND (monthly_quota - monthly_used) >= ?))`
      )
      .run(fromMonthly, fromCredits, unlockInc, now, params.userId, fromCredits, fromMonthly, fromMonthly);

    if (updated.changes === 0) {
      throw new Error('Crédits AI Studio insuffisants lors du débit.');
    }

    database
      .prepare(`
        INSERT INTO ai_studio_transactions (
          id, user_id, tx_kind, pack_or_plan_code, credits_delta, amount_minor, currency, reference_id, note, created_at
        ) VALUES (?, ?, 'unlock_consume', ?, ?, 0, ?, ?, ?, ?)
      `)
      .run(
        randomUUID(),
        params.userId,
        params.txPackOrPlanCode,
        -fromCredits,
        userCurrency,
        params.referenceId,
        fullNote,
        now
      );
  });

  schedulePostgresTablesSync(['ai_studio_wallets', 'ai_studio_transactions'], 250);
  return {
    usedSource: fromMonthly > 0 && fromCredits === 0 ? 'subscription' : 'credits',
    fromMonthly,
    fromCredits,
    remainingMonthly: Math.max(0, monthlyRemaining - fromMonthly),
    remainingCredits: Math.max(0, wallet.creditsBalance - fromCredits),
  };
}

export function assertCanAffordCombinedStudioCost(params: {
  userId: string;
  userRole?: string;
  cost: number;
  allowFreeTrial?: boolean;
  actionLabel?: string;
}): { effectiveCost: number; isAdmin: boolean; coveredByTrial: boolean } {
  const cost = Math.max(0, Math.round(params.cost));
  const isAdmin = isStudioAdminRole(params.userRole);
  if (isAdmin || cost === 0) {
    return { effectiveCost: 0, isAdmin, coveredByTrial: false };
  }

  if (params.allowFreeTrial && cost <= 1) {
    const trial = checkFreeTrialEligibility(params.userId);
    if (trial.eligible && trial.remaining > 0) {
      return { effectiveCost: 0, isAdmin: false, coveredByTrial: true };
    }
  }

  const wallet = ensureAiStudioWallet(params.userId);
  const monthlyRemaining = wallet.planCode !== 'free' ? Math.max(0, wallet.monthlyQuota - wallet.monthlyUsed) : 0;
  const totalCombined = monthlyRemaining + wallet.creditsBalance;
  if (totalCombined >= cost) {
    return { effectiveCost: cost, isAdmin: false, coveredByTrial: false };
  }

  const cur = getUserPrimaryCurrency(params.userId, 'XOF');
  const cfg = getAiStudioAdminConfig();
  const minPack = cfg.packs.filter((p) => p.active).sort((a, b) => a.basePriceXofMinor - b.basePriceXofMinor)[0];
  const minPackPrice = convertCurrencyMinor(minPack?.basePriceXofMinor ?? 150, 'XOF', cur, { minOneIfPositive: true });
  throw new Error(
    `${params.actionLabel || 'Cette action'} nécessite ${cost} crédit(s) (solde actuel : ${totalCombined}). Rechargez un pack dès ${formatSmartCurrencyAmount(minPackPrice, cur)} ou passez à un forfait.`
  );
}

/**
 * Caps un-unlocked external AI image previews to 5/month for zero-balance accounts
 * so free-rider accounts cannot churn external FAL / FLUX image credits without unlocking.
 */
export function assertExternalAiPreviewAllowance(userId: string, userRole?: string): void {
  if (isStudioAdminRole(userRole)) return;

  const cfg = getAiStudioAdminConfig();
  if (cfg.providerRoutingMode === 'local_zero_cost') return;

  const wallet = ensureAiStudioWallet(userId);
  const trial = checkFreeTrialEligibility(userId);
  const monthlyRemaining = wallet.planCode !== 'free' ? Math.max(0, wallet.monthlyQuota - wallet.monthlyUsed) : 0;
  const totalUnlocks = trial.remaining + monthlyRemaining + wallet.creditsBalance;
  if (totalUnlocks > 0) return;

  const db = getDb();
  const startOfMonth = `${new Date().toISOString().slice(0, 7)}-01T00:00:00.000Z`;
  const row = db
    .prepare(
      `SELECT COUNT(*) as cnt
       FROM ai_studio_jobs
       WHERE user_id = ?
         AND created_at >= ?
         AND status = 'completed'
         AND mode IN ('prompt', 'mannequin', 'enhance_ai', 'bg_replace', 'studio_shot', 'catalog_ai', 'catalog')
         AND provider_used LIKE 'flux%'`
    )
    .get(userId, startOfMonth) as { cnt: number } | undefined;

  if (Number(row?.cnt || 0) >= 5) {
    throw new Error(
      'Limite de 5 aperçus IA externes gratuits atteinte ce mois avec solde à 0 crédit. Rechargez 1 crédit ou utilisez les décors studio locaux.'
    );
  }
}

export function consumeStudioUnlockBalance(params: {
  userId: string;
  mode: string;
  assetKind: string;
  assetId: string;
  userRole?: string;
  customCostOverride?: number;
}): {
  usedSource: 'free_included' | 'admin_exempt' | 'free_trial' | 'subscription' | 'credits';
  creditsCost: number;
} {
  const wallet = ensureAiStudioWallet(params.userId);
  const cost =
    typeof params.customCostOverride === 'number'
      ? Math.max(0, Math.round(params.customCostOverride))
      : computeUnlockCreditCost({
          mode: params.mode,
          assetKind: params.assetKind,
          planCode: wallet.planCode,
        });

  if (cost === 0) {
    return { usedSource: 'free_included', creditsCost: 0 };
  }

  if (isStudioAdminRole(params.userRole)) {
    return { usedSource: 'admin_exempt', creditsCost: 0 };
  }

  const trial = checkFreeTrialEligibility(params.userId);
  const userCurrency = getUserPrimaryCurrency(params.userId, 'XOF');
  const now = new Date().toISOString();

  if (trial.eligible && trial.remaining > 0 && cost <= 1) {
    const cfgForTrial = getAiStudioAdminConfig();
    const trialCap = Math.max(0, Number(cfgForTrial.freeTrialUnlocks || 0));
    let claimedTrial = false;
    withTransaction((database) => {
      const upd = database
        .prepare(
          'UPDATE ai_studio_wallets SET free_trial_used = free_trial_used + 1, total_unlocked = total_unlocked + 1, updated_at = ? WHERE user_id = ? AND free_trial_used < ?'
        )
        .run(now, params.userId, trialCap);
      if (upd.changes > 0) {
        claimedTrial = true;
        database
          .prepare(`
            INSERT INTO ai_studio_transactions (id, user_id, tx_kind, pack_or_plan_code, credits_delta, amount_minor, currency, reference_id, note, created_at)
            VALUES (?, ?, 'free_trial', 'trial_1', 0, 0, ?, ?, ?, ?)
          `)
          .run(randomUUID(), params.userId, userCurrency, params.assetId, '1ère création offerte AI Studio validée', now);
      }
    });
    if (claimedTrial) {
      schedulePostgresTablesSync(['ai_studio_wallets', 'ai_studio_transactions'], 250);
      return { usedSource: 'free_trial', creditsCost: 0 };
    }
  }

  const latestWallet = ensureAiStudioWallet(params.userId);
  const monthlyRemaining =
    latestWallet.planCode !== 'free' ? Math.max(0, latestWallet.monthlyQuota - latestWallet.monthlyUsed) : 0;
  const totalAvailable = monthlyRemaining + latestWallet.creditsBalance;

  if (totalAvailable >= cost) {
    const deducted = deductCombinedStudioCredits({
      userId: params.userId,
      cost,
      txPackOrPlanCode: monthlyRemaining >= cost ? latestWallet.planCode : 'credits',
      referenceId: params.assetId,
      notePrefix: `Déblocage création AI Studio (${params.mode})`,
      incrementTotalUnlocked: true,
    });
    return {
      usedSource: deducted.usedSource,
      creditsCost: deducted.fromCredits,
    };
  }

  const cfg = getAiStudioAdminConfig();
  const minPack = cfg.packs.filter((p) => p.active).sort((a, b) => a.basePriceXofMinor - b.basePriceXofMinor)[0];
  const minPackPrice = convertCurrencyMinor(minPack?.basePriceXofMinor ?? 150, 'XOF', userCurrency, { minOneIfPositive: true });
  throw new Error(
    trial.reason && trial.remaining === 0
      ? `Quota gratuit épuisé et solde AI Studio insuffisant (${totalAvailable} crédit pour ${cost} requis). Rechargez un pack à partir de ${formatSmartCurrencyAmount(minPackPrice, userCurrency)} ou activez un abonnement Studio.`
      : trial.reason || 'Crédits AI Studio insuffisants pour débloquer cette création.'
  );
}

/**
 * Atomically deducts all required steps (e.g., pending visual unlock + video synthesis) inside ONE SQLite transaction.
 * Prevents partial free-trial consumption or split-failure when composing videos from locked previews.
 */
export function consumeComposedVideoBillingAtomic(params: {
  userId: string;
  userRole?: string;
  allowFreeTrial?: boolean;
  steps: Array<{
    mode: string;
    assetId: string;
    cost: number;
    notePrefix: string;
    txPackOrPlanCode?: string;
    incrementTotalUnlocked?: boolean;
  }>;
}): {
  usedSource: 'free_included' | 'admin_exempt' | 'free_trial' | 'subscription' | 'credits';
  totalChargedUnits: number;
  totalPermanentCreditsSpent: number;
  totalMonthlySpent: number;
} {
  const paidSteps = params.steps
    .map((s) => ({ ...s, cost: Math.max(0, Math.round(s.cost)) }))
    .filter((s) => s.cost > 0);
  const totalCost = paidSteps.reduce((acc, s) => acc + s.cost, 0);

  if (totalCost === 0) {
    return {
      usedSource: 'free_included',
      totalChargedUnits: 0,
      totalPermanentCreditsSpent: 0,
      totalMonthlySpent: 0,
    };
  }

  if (isStudioAdminRole(params.userRole)) {
    return {
      usedSource: 'admin_exempt',
      totalChargedUnits: 0,
      totalPermanentCreditsSpent: 0,
      totalMonthlySpent: 0,
    };
  }

  const wallet = ensureAiStudioWallet(params.userId);
  const userCurrency = getUserPrimaryCurrency(params.userId, 'XOF');
  const now = new Date().toISOString();

  if (params.allowFreeTrial && totalCost <= 1 && paidSteps.length === 1) {
    const trial = checkFreeTrialEligibility(params.userId);
    if (trial.eligible && trial.remaining > 0) {
      const cfgForTrial = getAiStudioAdminConfig();
      const trialCap = Math.max(0, Number(cfgForTrial.freeTrialUnlocks || 0));
      let claimedTrial = false;
      withTransaction((database) => {
        const upd = database
          .prepare(
            'UPDATE ai_studio_wallets SET free_trial_used = free_trial_used + 1, total_unlocked = total_unlocked + 1, updated_at = ? WHERE user_id = ? AND free_trial_used < ?'
          )
          .run(now, params.userId, trialCap);
        if (upd.changes > 0) {
          claimedTrial = true;
          database
            .prepare(`
              INSERT INTO ai_studio_transactions (id, user_id, tx_kind, pack_or_plan_code, credits_delta, amount_minor, currency, reference_id, note, created_at)
              VALUES (?, ?, 'free_trial', 'trial_1', 0, 0, ?, ?, ?, ?)
            `)
            .run(randomUUID(), params.userId, userCurrency, paidSteps[0].assetId, '1ère création offerte AI Studio validée', now);
        }
      });
      if (claimedTrial) {
        schedulePostgresTablesSync(['ai_studio_wallets', 'ai_studio_transactions'], 250);
        return {
          usedSource: 'free_trial',
          totalChargedUnits: 0,
          totalPermanentCreditsSpent: 0,
          totalMonthlySpent: 0,
        };
      }
    }
  }

  const latestWallet = ensureAiStudioWallet(params.userId);
  const monthlyRemaining =
    latestWallet.planCode !== 'free' ? Math.max(0, latestWallet.monthlyQuota - latestWallet.monthlyUsed) : 0;
  const totalAvailable = monthlyRemaining + latestWallet.creditsBalance;

  if (totalAvailable < totalCost) {
    const cfg = getAiStudioAdminConfig();
    const minPack = cfg.packs.filter((p) => p.active).sort((a, b) => a.basePriceXofMinor - b.basePriceXofMinor)[0];
    const minPackPrice = convertCurrencyMinor(minPack?.basePriceXofMinor ?? 150, 'XOF', userCurrency, { minOneIfPositive: true });
    throw new Error(
      `Solde AI Studio insuffisant (${totalAvailable} crédit(s) disponible(s) pour ${totalCost} requis). Rechargez un pack dès ${formatSmartCurrencyAmount(minPackPrice, userCurrency)} ou activez un abonnement Studio.`
    );
  }

  let remMonthly = monthlyRemaining;
  let totalFromMonthly = 0;
  let totalFromCredits = 0;
  let totalUnlockInc = 0;
  const stepAllocations = paidSteps.map((s) => {
    const stepMonthly = Math.min(s.cost, remMonthly);
    const stepCredits = s.cost - stepMonthly;
    remMonthly -= stepMonthly;
    totalFromMonthly += stepMonthly;
    totalFromCredits += stepCredits;
    if (s.incrementTotalUnlocked !== false) totalUnlockInc += 1;
    const noteParts: string[] = [];
    if (stepMonthly > 0) noteParts.push(`${stepMonthly} mensuel(s)`);
    if (stepCredits > 0) noteParts.push(`${stepCredits} permanent(s)`);
    return {
      ...s,
      stepMonthly,
      stepCredits,
      fullNote: `${s.notePrefix} (-${noteParts.join(' + ')})`,
      packOrPlanCode: s.txPackOrPlanCode || (stepMonthly >= s.cost ? wallet.planCode : 'credits'),
    };
  });

  withTransaction((database) => {
    const updated = database
      .prepare(
        `UPDATE ai_studio_wallets
         SET monthly_used = monthly_used + ?,
             credits_balance = credits_balance - ?,
             total_unlocked = total_unlocked + ?,
             updated_at = ?
         WHERE user_id = ?
           AND credits_balance >= ?
           AND (? = 0 OR (plan_code != 'free' AND (monthly_quota - monthly_used) >= ?))`
      )
      .run(
        totalFromMonthly,
        totalFromCredits,
        totalUnlockInc,
        now,
        params.userId,
        totalFromCredits,
        totalFromMonthly,
        totalFromMonthly
      );

    if (updated.changes === 0) {
      throw new Error('Crédits AI Studio insuffisants lors du débit.');
    }

    const insertTx = database.prepare(`
      INSERT INTO ai_studio_transactions (
        id, user_id, tx_kind, pack_or_plan_code, credits_delta, amount_minor, currency, reference_id, note, created_at
      ) VALUES (?, ?, 'unlock_consume', ?, ?, 0, ?, ?, ?, ?)
    `);
    for (const alloc of stepAllocations) {
      insertTx.run(
        randomUUID(),
        params.userId,
        alloc.packOrPlanCode,
        -alloc.stepCredits,
        userCurrency,
        alloc.assetId,
        alloc.fullNote,
        now
      );
    }
  });

  schedulePostgresTablesSync(['ai_studio_wallets', 'ai_studio_transactions'], 250);
  return {
    usedSource: totalFromMonthly > 0 && totalFromCredits === 0 ? 'subscription' : 'credits',
    totalChargedUnits: totalCost,
    totalPermanentCreditsSpent: totalFromCredits,
    totalMonthlySpent: totalFromMonthly,
  };
}

/**
 * Automatically refunds credits spent on an asynchronous video job (e.g., Wan 2.1) if it fails in the background.
 */
export function refundComposedVideoBilling(params: {
  userId: string;
  userRole?: string;
  referenceId: string;
  creditsToRefund: number;
  monthlyToRefund?: number;
  note?: string;
}): void {
  if (params.creditsToRefund <= 0 && (!params.monthlyToRefund || params.monthlyToRefund <= 0)) {
    return;
  }
  const now = new Date().toISOString();
  const userCurrency = getUserPrimaryCurrency(params.userId, 'XOF');
  withTransaction((database) => {
    database.prepare(`
      UPDATE ai_studio_wallets
      SET credits_balance = credits_balance + ?,
          monthly_used = MAX(0, monthly_used - ?),
          updated_at = ?
      WHERE user_id = ?
    `).run(
      Math.max(0, params.creditsToRefund),
      Math.max(0, params.monthlyToRefund || 0),
      now,
      params.userId
    );
    database.prepare(`
      INSERT INTO ai_studio_transactions (
        id, user_id, tx_kind, pack_or_plan_code, credits_delta, amount_minor, currency, reference_id, note, created_at
      ) VALUES (?, ?, 'campaign_refund', 'pure_ai_video_refund', ?, 0, ?, ?, ?, ?)
    `).run(
      randomUUID(),
      params.userId,
      Math.max(0, params.creditsToRefund),
      userCurrency,
      params.referenceId,
      params.note || 'Remboursement suite à échec de génération vidéo Wan 2.1',
      now
    );
  });
  schedulePostgresTablesSync(['ai_studio_wallets', 'ai_studio_transactions'], 250);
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
  carriedOverCredits: number;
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

  const advWalletId = ensureUserWallet('advertiser', params.userId, requestedCur);
  const platWalletId = ensureUserWallet('platform', 'whatsads_platform', requestedCur);
  const existingStudioWallet = ensureAiStudioWallet(params.userId);

  const db = getDb();
  const advRow = db.prepare('SELECT available_minor FROM wallets WHERE id = ?').get(advWalletId) as
    | { available_minor: number }
    | undefined;
  const available = Number(advRow?.available_minor || 0);
  if (available < amountMinor) {
    const deficitMinor = Math.max(1, amountMinor - available);
    const minGatewayXofRow = db
      .prepare('SELECT MIN(min_amount_minor) as min_amt FROM advertiser_payment_methods WHERE active = 1 AND min_amount_minor > 0')
      .get() as { min_amt: number | null } | undefined;
    const minGatewayXof = Number(minGatewayXofRow?.min_amt || 500);
    const gatewayMinMinor =
      requestedCur === 'XOF'
        ? minGatewayXof
        : convertCurrencyMinor(minGatewayXof, 'XOF', requestedCur, { minOneIfPositive: true });
    const suggestedDepositMinor = Math.max(gatewayMinMinor, deficitMinor);

    throw new StudioInsufficientWalletError({
      message: `Solde portefeuille insuffisant (${formatSmartCurrencyAmount(available, requestedCur)} disponibles, ${formatSmartCurrencyAmount(amountMinor, requestedCur)} requis). Rechargez votre portefeuille (dépôt minimum passerelle : ${formatSmartCurrencyAmount(gatewayMinMinor, requestedCur)}) puis finalisez l’achat.`,
      requiredAmountMinor: amountMinor,
      availableMinor: available,
      deficitMinor,
      gatewayMinMinor,
      suggestedDepositMinor,
      currency: requestedCur,
    });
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
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  let carriedOverCredits = 0;
  let renewsAt = new Date(Date.now() + thirtyDaysMs).toISOString();

  if (planToActivate && existingStudioWallet.planCode !== 'free') {
    const remainingMonthly = Math.max(0, existingStudioWallet.monthlyQuota - existingStudioWallet.monthlyUsed);
    if (remainingMonthly > 0) {
      carriedOverCredits = remainingMonthly;
    }
    if (
      existingStudioWallet.planCode === planToActivate &&
      existingStudioWallet.subscriptionRenewsAt
    ) {
      const existingExpMs = Date.parse(existingStudioWallet.subscriptionRenewsAt);
      if (Number.isFinite(existingExpMs) && existingExpMs > Date.now()) {
        renewsAt = new Date(existingExpMs + thirtyDaysMs).toISOString();
      }
    }
  }

  const finalTxNote =
    carriedOverCredits > 0
      ? `${description} (+${carriedOverCredits} crédit(s) mensuels restants conservés en solde permanent)`
      : description;

  withTransaction((database) => {
    if (params.purchaseType === 'pack') {
      database
        .prepare('UPDATE ai_studio_wallets SET credits_balance = credits_balance + ?, updated_at = ? WHERE user_id = ?')
        .run(creditsToAdd, now, params.userId);
    } else if (planToActivate) {
      database
        .prepare(`
          UPDATE ai_studio_wallets
          SET plan_code = ?,
              monthly_quota = ?,
              monthly_used = 0,
              credits_balance = credits_balance + ?,
              subscription_renews_at = ?,
              updated_at = ?
          WHERE user_id = ?
        `)
        .run(planToActivate, monthlyQuota, carriedOverCredits, renewsAt, now, params.userId);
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
        finalTxNote,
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
    carriedOverCredits,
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

export function clawbackUnusedCampaignStudioCashback(params: {
  userId: string;
  campaignId: string;
  currency?: string;
}): number {
  const db = getDb();
  const grantTx = db
    .prepare(
      "SELECT id, credits_delta, currency FROM ai_studio_transactions WHERE user_id = ? AND tx_kind = 'campaign_refund' AND reference_id = ? LIMIT 1"
    )
    .get(params.userId, params.campaignId) as { id: string; credits_delta: number; currency: string } | undefined;
  if (!grantTx || Number(grantTx.credits_delta || 0) <= 0) return 0;

  const alreadyClawedBack = db
    .prepare(
      "SELECT id FROM ai_studio_transactions WHERE user_id = ? AND tx_kind = 'cashback_clawback' AND reference_id = ? LIMIT 1"
    )
    .get(params.userId, params.campaignId) as { id: string } | undefined;
  if (alreadyClawedBack) return 0;

  const wallet = ensureAiStudioWallet(params.userId);
  const revokeCount = Math.min(wallet.creditsBalance, Math.max(0, Number(grantTx.credits_delta || 0)));
  if (revokeCount <= 0) return 0;

  const now = new Date().toISOString();
  const cur = normalizeCurrencyCode(params.currency || grantTx.currency || getUserPrimaryCurrency(params.userId, 'XOF'));

  withTransaction((database) => {
    database
      .prepare(
        'UPDATE ai_studio_wallets SET credits_balance = MAX(0, credits_balance - ?), updated_at = ? WHERE user_id = ?'
      )
      .run(revokeCount, now, params.userId);
    database
      .prepare(`
        INSERT INTO ai_studio_transactions (id, user_id, tx_kind, pack_or_plan_code, credits_delta, amount_minor, currency, reference_id, note, created_at)
        VALUES (?, ?, 'cashback_clawback', 'cashback_clawback', ?, 0, ?, ?, ?, ?)
      `)
      .run(
        randomUUID(),
        params.userId,
        -revokeCount,
        cur,
        params.campaignId,
        `Annulation bonus fidélité : campagne annulée sans dépense (-${revokeCount} crédit)`,
        now
      );
  });

  schedulePostgresTablesSync(['ai_studio_wallets', 'ai_studio_transactions'], 250);
  return revokeCount;
}

export function consumePureAiVideoCredits(params: {
  userId: string;
  assetId: string;
  userRole?: string;
  durationSec?: number;
  resolution?: StudioVideoResolution;
}): { creditsCost: number; usedSource: 'free_included' | 'admin_exempt' | 'subscription' | 'credits' } {
  const cfg = getAiStudioAdminConfig();
  const rule = cfg.usagePricing.video_pure_ai;
  if (!rule.enabled || !cfg.pureAiVideoEnabled) {
    throw new Error('La génération Vidéo IA pure est temporairement désactivée par l’administrateur.');
  }
  assertStudioFeatureQuotaAvailable({
    userId: params.userId,
    mode: 'video_pure_ai',
    userRole: params.userRole,
  });
  if (isStudioAdminRole(params.userRole)) {
    return { creditsCost: 0, usedSource: 'admin_exempt' };
  }

  const cost = computePureAiVideoCreditCost({
    durationSec: params.durationSec ?? 5,
    resolution: params.resolution ?? '720p',
  });

  if (cost === 0) {
    return { creditsCost: 0, usedSource: 'free_included' };
  }

  const deducted = deductCombinedStudioCredits({
    userId: params.userId,
    cost,
    txPackOrPlanCode: 'pure_ai_video',
    referenceId: params.assetId,
    notePrefix: `Vidéo IA Pure Wan 2.1 (${params.durationSec ?? 5}s · ${params.resolution ?? '720p'})`,
    incrementTotalUnlocked: true,
  });
  return { creditsCost: deducted.fromCredits, usedSource: deducted.usedSource };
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
  assertStudioFeatureQuotaAvailable({
    userId: params.userId,
    mode: 'prompt_rewrite_ai',
    userRole: params.userRole,
  });
  if (isStudioAdminRole(params.userRole)) {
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

  const monthlyRemaining = wallet.planCode !== 'free' ? Math.max(0, wallet.monthlyQuota - wallet.monthlyUsed) : 0;
  const totalCombined = monthlyRemaining + wallet.creditsBalance;
  if (totalCombined >= cost) {
    return { cost, exempt: false };
  }

  throw new Error(
    `La réécriture par IA avancée nécessite ${cost} crédit(s) (solde actuel : ${totalCombined}). Utilisez l’Optimiseur Interne Gratuit (0 cr.) ou rechargez un pack.`
  );
}

export function consumePromptRewriteAiCredits(params: {
  userId: string;
  userRole?: string;
  referenceId: string;
}): {
  creditsSpent: number;
  fromMonthly: number;
  usedSource: 'free_included' | 'admin_exempt' | 'subscription' | 'credits';
  remainingCredits: number;
} {
  const wallet = ensureAiStudioWallet(params.userId);
  const check = assertCanAffordPromptRewriteAi({ userId: params.userId, userRole: params.userRole });
  if (check.exempt) {
    return { creditsSpent: 0, fromMonthly: 0, usedSource: 'admin_exempt', remainingCredits: wallet.creditsBalance };
  }
  if (check.cost === 0) {
    recordStudioFeatureUsage({
      userId: params.userId,
      mode: 'prompt_rewrite_ai',
      referenceId: params.referenceId,
      note: 'Réécriture Prompt par IA (0 crédit)',
    });
    return { creditsSpent: 0, fromMonthly: 0, usedSource: 'free_included', remainingCredits: wallet.creditsBalance };
  }

  const deducted = deductCombinedStudioCredits({
    userId: params.userId,
    cost: check.cost,
    txPackOrPlanCode: 'prompt_rewrite_ai',
    referenceId: params.referenceId,
    notePrefix: 'Réécriture Prompt IA avancée',
    incrementTotalUnlocked: false,
  });
  return {
    creditsSpent: deducted.fromCredits,
    fromMonthly: deducted.fromMonthly,
    usedSource: deducted.usedSource,
    remainingCredits: deducted.remainingCredits,
  };
}

export function assertCanAffordVoiceoverTts(params: {
  userId: string;
  userRole?: string;
}): { cost: number; exempt: boolean } {
  const cfg = getAiStudioAdminConfig();
  const rule = cfg.usagePricing.voiceover_tts;
  if (rule && rule.enabled === false) {
    throw new Error('La synthèse Voix Off IA est temporairement désactivée par l’administrateur.');
  }
  assertStudioFeatureQuotaAvailable({
    userId: params.userId,
    mode: 'voiceover_tts',
    userRole: params.userRole,
  });
  if (isStudioAdminRole(params.userRole)) return { cost: 0, exempt: true };

  const wallet = ensureAiStudioWallet(params.userId);
  const cost = computeUnlockCreditCost({
    mode: 'voiceover_tts',
    assetKind: 'audio',
    planCode: wallet.planCode,
  });
  if (cost === 0) return { cost: 0, exempt: false };

  const monthlyRemaining = wallet.planCode !== 'free' ? Math.max(0, wallet.monthlyQuota - wallet.monthlyUsed) : 0;
  const totalCombined = monthlyRemaining + wallet.creditsBalance;
  if (totalCombined >= cost) {
    return { cost, exempt: false };
  }
  throw new Error(
    `La voix off studio IA nécessite ${cost} crédit(s) (solde actuel : ${totalCombined}). Enregistrez votre propre voix au micro (0 crédit) ou rechargez.`
  );
}

export function consumeVoiceoverTtsCredits(params: {
  userId: string;
  userRole?: string;
  referenceId: string;
}): { creditsSpent: number; fromMonthly: number; usedSource: 'free_included' | 'admin_exempt' | 'subscription' | 'credits' } {
  const check = assertCanAffordVoiceoverTts({ userId: params.userId, userRole: params.userRole });
  if (check.exempt) return { creditsSpent: 0, fromMonthly: 0, usedSource: 'admin_exempt' };
  if (check.cost === 0) return { creditsSpent: 0, fromMonthly: 0, usedSource: 'free_included' };

  const deducted = deductCombinedStudioCredits({
    userId: params.userId,
    cost: check.cost,
    txPackOrPlanCode: 'voiceover_tts',
    referenceId: params.referenceId,
    notePrefix: 'Synthèse Voix Off Studio IA (Gemini TTS)',
    incrementTotalUnlocked: false,
  });
  return {
    creditsSpent: deducted.fromCredits,
    fromMonthly: deducted.fromMonthly,
    usedSource: deducted.usedSource,
  };
}

export function assertCanAffordCutoutZeroLoss(params: {
  userId: string;
  userRole?: string;
  skipQuotaCheck?: boolean;
  isRefinementStroke?: boolean;
}): { cost: number; exempt: boolean } {
  const cfg = getAiStudioAdminConfig();
  const rule = cfg.usagePricing?.cutout_zero_loss;
  if (rule && rule.enabled === false) {
    throw new Error('La fonctionnalité de détourage est temporairement suspendue par l’administrateur.');
  }
  if (!params.skipQuotaCheck && !params.isRefinementStroke) {
    assertStudioFeatureQuotaAvailable({
      userId: params.userId,
      mode: 'cutout_zero_loss',
      userRole: params.userRole,
    });
  }

  if (isStudioAdminRole(params.userRole) || params.isRefinementStroke) {
    return { cost: 0, exempt: true };
  }

  const cost = rule ? Math.max(0, rule.creditsCost) : 0;
  if (!rule || rule.isFree || cost === 0) {
    return { cost: 0, exempt: false };
  }

  const wallet = ensureAiStudioWallet(params.userId);
  const monthlyRemaining = wallet.planCode !== 'free' ? Math.max(0, wallet.monthlyQuota - wallet.monthlyUsed) : 0;
  const totalCombined = monthlyRemaining + wallet.creditsBalance;
  if (totalCombined >= cost) {
    return { cost, exempt: false };
  }

  throw new Error(
    `Le détourage avancé requiert ${cost} crédit(s) (solde actuel : ${totalCombined}). Rechargez votre solde AI Studio ou souscrivez un forfait.`
  );
}

export function consumeCutoutZeroLossCredits(params: {
  userId: string;
  userRole?: string;
  referenceId: string;
  isRefinementStroke?: boolean;
}): {
  creditsSpent: number;
  fromMonthly: number;
  usedSource: 'free_included' | 'admin_exempt' | 'subscription' | 'credits';
  remainingCredits: number;
} {
  const wallet = ensureAiStudioWallet(params.userId);
  const check = assertCanAffordCutoutZeroLoss({
    userId: params.userId,
    userRole: params.userRole,
    skipQuotaCheck: Boolean(params.isRefinementStroke),
    isRefinementStroke: Boolean(params.isRefinementStroke),
  });
  if (check.exempt || params.isRefinementStroke) {
    return { creditsSpent: 0, fromMonthly: 0, usedSource: check.exempt ? 'admin_exempt' : 'free_included', remainingCredits: wallet.creditsBalance };
  }
  if (check.cost === 0) {
    recordStudioFeatureUsage({
      userId: params.userId,
      mode: 'cutout_zero_loss',
      referenceId: params.referenceId,
      note: 'Détourage Studio Zéro-Perte (0 crédit)',
    });
    return { creditsSpent: 0, fromMonthly: 0, usedSource: 'free_included', remainingCredits: wallet.creditsBalance };
  }

  const deducted = deductCombinedStudioCredits({
    userId: params.userId,
    cost: check.cost,
    txPackOrPlanCode: 'cutout_zero_loss',
    referenceId: params.referenceId,
    notePrefix: 'Détourage Studio Zéro-Perte',
    incrementTotalUnlocked: false,
  });

  return {
    creditsSpent: deducted.fromCredits,
    fromMonthly: deducted.fromMonthly,
    usedSource: deducted.usedSource,
    remainingCredits: deducted.remainingCredits,
  };
}

let cachedBinaryHealth: { ffmpegReady: boolean; imageMagickReady: boolean; checkedAt: number } | null = null;

export async function getProviderHealthStatus(): Promise<{
  geminiConfigured: boolean;
  fluxConfigured: boolean;
  wanConfigured: boolean;
  backblazeConfigured: boolean;
  backblazeEnabled: boolean;
  cloudflareConfigured: boolean;
  activeStorageProvider: string;
  ffmpegReady: boolean;
  imageMagickReady: boolean;
  routingMode: AiStudioProviderRoutingMode;
}> {
  const cfg = getAiStudioAdminConfig();
  const geminiKey = process.env.GEMINI_API_KEY?.trim() || '';
  const fluxKey = process.env.FAL_KEY?.trim() || process.env.FLUX_API_KEY?.trim() || '';
  const b2Status = getBackblazeStorageStatus();
  const cfStatus = getCloudflareStorageStatus();
  const storageSettings = getStorageRuntimeSettings();

  const now = Date.now();
  if (!cachedBinaryHealth || now - cachedBinaryHealth.checkedAt > 30_000) {
    let ffmpegReady = false;
    let imageMagickReady = false;
    const ffmpegBin = process.env.FFMPEG_PATH?.trim() || 'ffmpeg';
    const convertBin = process.env.IMAGEMAGICK_CONVERT_PATH?.trim() || 'convert';
    try {
      await execFileAsync(ffmpegBin, ['-version'], { timeout: 3000 });
      ffmpegReady = true;
    } catch {}
    try {
      await execFileAsync(convertBin, ['-version'], { timeout: 3000 });
      imageMagickReady = true;
    } catch {}
    cachedBinaryHealth = { ffmpegReady, imageMagickReady, checkedAt: now };
  }

  return {
    geminiConfigured: Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY'),
    fluxConfigured: Boolean(fluxKey),
    wanConfigured: Boolean(fluxKey),
    backblazeConfigured: b2Status.configured,
    backblazeEnabled: storageSettings.b2Enabled,
    cloudflareConfigured: cfStatus.configured,
    activeStorageProvider: storageSettings.activeProvider,
    ffmpegReady: cachedBinaryHealth.ffmpegReady,
    imageMagickReady: cachedBinaryHealth.imageMagickReady,
    routingMode: cfg.providerRoutingMode,
  };
}

export function assertValidStudioCampaignBinding(params: {
  userId: string;
  userRole: string;
  campaignId?: string | null;
  draftId?: string | null;
}): { resolvedCampaignId: string | null; resolvedDraftId: string | null } {
  const db = getDb();
  const rawCampaignId = typeof params.campaignId === 'string' ? params.campaignId.trim().slice(0, 64) : '';
  const rawDraftId = typeof params.draftId === 'string' ? params.draftId.trim().slice(0, 64) : '';
  const isAdmin = isStudioAdminRole(params.userRole);

  let resolvedCampaignId: string | null = null;
  let resolvedDraftId: string | null = null;

  if (rawCampaignId) {
    const camp = db
      .prepare('SELECT id, advertiser_user_id FROM campaigns WHERE id = ?')
      .get(rawCampaignId) as { id: string; advertiser_user_id: string } | undefined;
    if (!camp) {
      throw new Error('Campagne liée introuvable. Sélectionnez un brouillon ou une campagne valide.');
    }
    if (!isAdmin && camp.advertiser_user_id !== params.userId) {
      throw new Error('Accès refusé : cette campagne ne vous appartient pas.');
    }
    resolvedCampaignId = camp.id;
  }

  if (rawDraftId) {
    const draft = db
      .prepare('SELECT id, user_id FROM campaign_drafts WHERE id = ?')
      .get(rawDraftId) as { id: string; user_id: string } | undefined;
    if (!draft) {
      throw new Error('Brouillon de campagne introuvable. Démarrez un brouillon pour utiliser AI Studio.');
    }
    if (!isAdmin && draft.user_id !== params.userId) {
      throw new Error('Accès refusé : ce brouillon de campagne ne vous appartient pas.');
    }
    resolvedDraftId = draft.id;
  }

  if (!isAdmin && !resolvedCampaignId && !resolvedDraftId) {
    throw new Error(
      'Action refusée : chaque création AI Studio (gratuite ou payante) doit être liée à une campagne ou un brouillon de campagne WhatsAds.'
    );
  }

  return { resolvedCampaignId, resolvedDraftId };
}

export interface AiStudioDownloadEligibility {
  canDownloadOnce: boolean;
  downloadConsumed: boolean;
  downloadCount: number;
  lastDownloadedAt: string | null;
  isAudio: boolean;
  lockReason: string | null;
  campaignId: string | null;
  campaignTitle: string | null;
  campaignStatus: string | null;
  moderationStatus: string | null;
  publishedPostsCount: number;
}

export function getAiStudioAssetDownloadEligibility(asset: {
  id: string;
  user_id: string;
  campaign_id: string | null;
  draft_id: string | null;
  asset_kind: string;
  status: string;
  storage_purged: number;
  unlocked_media_asset_id: string | null;
  download_count?: number | null;
  download_consumed?: number | null;
  last_downloaded_at?: string | null;
}): AiStudioDownloadEligibility {
  const downloadCount = Number(asset.download_count || 0);
  const downloadConsumed = Number(asset.download_consumed || 0) >= 1 || downloadCount >= 1;
  const lastDownloadedAt = asset.last_downloaded_at || null;

  if (asset.asset_kind === 'audio') {
    return {
      canDownloadOnce: false,
      downloadConsumed: false,
      downloadCount: 0,
      lastDownloadedAt: null,
      isAudio: true,
      lockReason:
        'Les pistes audio seules ne sont jamais téléchargeables. Associez votre piste à une vidéo publicitaire : le son mixé (vidéo + audio) sera téléchargeable 1 fois après publication.',
      campaignId: asset.campaign_id,
      campaignTitle: null,
      campaignStatus: null,
      moderationStatus: null,
      publishedPostsCount: 0,
    };
  }

  if (asset.storage_purged) {
    return {
      canDownloadOnce: false,
      downloadConsumed,
      downloadCount,
      lastDownloadedAt,
      isAudio: false,
      lockReason: 'Ce fichier maître a expiré sur le serveur après la durée de conservation.',
      campaignId: asset.campaign_id,
      campaignTitle: null,
      campaignStatus: null,
      moderationStatus: null,
      publishedPostsCount: 0,
    };
  }

  const db = getDb();
  let camp:
    | { id: string; title: string; status: string; moderation_status: string }
    | undefined;

  if (asset.campaign_id) {
    camp = db
      .prepare('SELECT id, title, status, moderation_status FROM campaigns WHERE id = ?')
      .get(asset.campaign_id) as
      | { id: string; title: string; status: string; moderation_status: string }
      | undefined;
  }

  if (!camp && asset.unlocked_media_asset_id) {
    const pattern = `%${asset.unlocked_media_asset_id}%`;
    camp = db
      .prepare(
        `SELECT id, title, status, moderation_status
         FROM campaigns
         WHERE advertiser_user_id = ? AND (creative_json LIKE ? OR variants_json LIKE ?)
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(asset.user_id, pattern, pattern) as
      | { id: string; title: string; status: string; moderation_status: string }
      | undefined;
  }

  if (!camp) {
    return {
      canDownloadOnce: false,
      downloadConsumed,
      downloadCount,
      lastDownloadedAt,
      isAudio: false,
      lockReason:
        'Création en brouillon protégé. Payez et lancez la campagne liée, puis attendez qu’un éditeur la publie pour débloquer le téléchargement unique.',
      campaignId: null,
      campaignTitle: null,
      campaignStatus: null,
      moderationStatus: null,
      publishedPostsCount: 0,
    };
  }

  const resCountRow = db
    .prepare(
      `SELECT COUNT(*) as cnt
       FROM reservations
       WHERE campaign_id = ? AND status IN ('published_declared', 'completed')`
    )
    .get(camp.id) as { cnt: number } | undefined;

  const proofCountRow = db
    .prepare(
      `SELECT COUNT(*) as cnt
       FROM worth_proofs
       WHERE campaign_id = ? AND decision_code IN ('A', 'B', 'C')`
    )
    .get(camp.id) as { cnt: number } | undefined;

  const publishedPostsCount = Number(resCountRow?.cnt || 0) + Number(proofCountRow?.cnt || 0);
  const isApproved = camp.moderation_status === 'approved';
  const isLaunchedStatus = ['active', 'completed', 'paused', 'stopping'].includes(camp.status);

  if (!isApproved || !isLaunchedStatus) {
    return {
      canDownloadOnce: false,
      downloadConsumed,
      downloadCount,
      lastDownloadedAt,
      isAudio: false,
      lockReason:
        camp.moderation_status === 'rejected'
          ? 'Campagne refusée par la modération : téléchargement verrouillé.'
          : 'Campagne non encore validée et lancée. Payez/validez votre campagne puis attendez la publication par un éditeur.',
      campaignId: camp.id,
      campaignTitle: camp.title,
      campaignStatus: camp.status,
      moderationStatus: camp.moderation_status,
      publishedPostsCount,
    };
  }

  if (publishedPostsCount <= 0) {
    return {
      canDownloadOnce: false,
      downloadConsumed,
      downloadCount,
      lastDownloadedAt,
      isAudio: false,
      lockReason:
        'Campagne validée, en attente de publication : le téléchargement unique (1 fois) se débloquera dès qu’un éditeur aura posté votre média.',
      campaignId: camp.id,
      campaignTitle: camp.title,
      campaignStatus: camp.status,
      moderationStatus: camp.moderation_status,
      publishedPostsCount: 0,
    };
  }

  if (downloadConsumed) {
    return {
      canDownloadOnce: false,
      downloadConsumed: true,
      downloadCount: Math.max(1, downloadCount),
      lastDownloadedAt,
      isAudio: false,
      lockReason: 'Téléchargement unique déjà effectué pour ce média.',
      campaignId: camp.id,
      campaignTitle: camp.title,
      campaignStatus: camp.status,
      moderationStatus: camp.moderation_status,
      publishedPostsCount,
    };
  }

  return {
    canDownloadOnce: true,
    downloadConsumed: false,
    downloadCount,
    lastDownloadedAt,
    isAudio: false,
    lockReason: null,
    campaignId: camp.id,
    campaignTitle: camp.title,
    campaignStatus: camp.status,
    moderationStatus: camp.moderation_status,
    publishedPostsCount,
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
  const staleDraftDays = Math.max(retentionDays * 2, 60);
  const nowIso = new Date().toISOString();
  const fallbackCutoffIso = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();
  const staleDraftCutoffIso = new Date(Date.now() - staleDraftDays * 24 * 60 * 60 * 1000).toISOString();

  const expiredBatchStmt = db.prepare(
    `SELECT id, campaign_id, draft_id, status, unlocked_media_asset_id, r2_preview_key, r2_clean_key, created_at
     FROM ai_studio_assets
     WHERE COALESCE(storage_purged, 0) = 0
       AND (
         (expires_at IS NOT NULL AND expires_at <= ?)
         OR (expires_at IS NULL AND created_at <= ?)
       )
       AND (created_at > ? OR (created_at = ? AND id > ?))
     ORDER BY created_at ASC, id ASC
     LIMIT 300`
  );

  const checkActiveCampaignByIdStmt = db.prepare(`
    SELECT id FROM campaigns
    WHERE id = ?
      AND status IN ('active', 'pending_review', 'paused', 'stopping', 'completed')
    LIMIT 1
  `);
  const checkActiveCampaignStmt = db.prepare(`
    SELECT id FROM campaigns
    WHERE status IN ('active', 'pending_review', 'paused', 'stopping', 'completed')
      AND (creative_json LIKE ? OR variants_json LIKE ?)
    LIMIT 1
  `);
  const checkDraftByIdStmt = db.prepare(`
    SELECT id FROM campaign_drafts
    WHERE id = ?
      AND updated_at >= ?
    LIMIT 1
  `);
  const checkDraftStmt = db.prepare(`
    SELECT id FROM campaign_drafts
    WHERE payload_json LIKE ?
      AND updated_at >= ?
    LIMIT 1
  `);
  const getMediaRowStmt = db.prepare(
    'SELECT id, provider, public_id FROM media_assets WHERE id = ?'
  );

  let purgedAssets = 0;
  let purgedMediaBlobs = 0;
  let purgedR2Objects = 0;
  let cursorCreatedAt = '';
  let cursorId = '';

  while (true) {
    const batchRows = expiredBatchStmt.all(nowIso, fallbackCutoffIso, cursorCreatedAt, cursorCreatedAt, cursorId) as Array<{
      id: string;
      campaign_id: string | null;
      draft_id: string | null;
      status: string;
      unlocked_media_asset_id: string | null;
      r2_preview_key: string | null;
      r2_clean_key: string | null;
      created_at: string;
    }>;

    if (batchRows.length === 0) break;
    const lastRow = batchRows[batchRows.length - 1];
    cursorCreatedAt = String(lastRow.created_at || '');
    cursorId = String(lastRow.id || '');

    const objectKeysToDelete = new Map<string, string | null>();
    const mediaIdsToDelete: string[] = [];
    const rowsToPurge: Array<(typeof batchRows)[number]> = [];

    for (const row of batchRows) {
      const assetPattern = `%${row.id}%`;
      const mediaPattern = row.unlocked_media_asset_id ? `%${row.unlocked_media_asset_id}%` : null;

      const usedInActiveCampaign = Boolean(
        (row.campaign_id && checkActiveCampaignByIdStmt.get(row.campaign_id)) ||
          checkActiveCampaignStmt.get(assetPattern, assetPattern) ||
          (mediaPattern && checkActiveCampaignStmt.get(mediaPattern, mediaPattern))
      );
      const usedInDraft = Boolean(
        (row.draft_id && checkDraftByIdStmt.get(row.draft_id, staleDraftCutoffIso)) ||
          checkDraftStmt.get(assetPattern, staleDraftCutoffIso) ||
          (mediaPattern && checkDraftStmt.get(mediaPattern, staleDraftCutoffIso))
      );

      if (usedInActiveCampaign || usedInDraft) {
        continue;
      }

      rowsToPurge.push(row);
      let providerHint: string | null = null;
      if (row.unlocked_media_asset_id) {
        const mediaRow = getMediaRowStmt.get(row.unlocked_media_asset_id) as
          | { id: string; provider: string; public_id: string }
          | undefined;
        if (mediaRow) {
          providerHint = mediaRow.provider || null;
          if (mediaRow.public_id) {
            objectKeysToDelete.set(mediaRow.public_id, providerHint);
          }
          mediaIdsToDelete.push(mediaRow.id);
        }
      }
      if (row.r2_preview_key && !objectKeysToDelete.has(row.r2_preview_key)) {
        objectKeysToDelete.set(row.r2_preview_key, providerHint);
      }
      if (row.r2_clean_key && !objectKeysToDelete.has(row.r2_clean_key)) {
        objectKeysToDelete.set(row.r2_clean_key, providerHint);
      }
    }

    if (rowsToPurge.length > 0) {
      // 1. Commit DB purge FIRST so a DB rollback never leaves broken URLs pointing to deleted B2/R2 objects
      withTransaction((database) => {
        const markPurgedStmt = database.prepare(`
          UPDATE ai_studio_assets
          SET storage_purged = 1,
              purged_at = ?,
              clean_data_base64 = NULL,
              preview_data_base64 = NULL,
              thumbnail_preview_base64 = NULL,
              r2_preview_key = NULL,
              r2_clean_key = NULL,
              unlocked_url = NULL
          WHERE id = ?
        `);

        const deleteMediaStmt = database.prepare('DELETE FROM media_assets WHERE id = ?');

        for (const row of rowsToPurge) {
          markPurgedStmt.run(nowIso, row.id);
          purgedAssets += 1;
        }

        for (const mediaId of mediaIdsToDelete) {
          const res = deleteMediaStmt.run(mediaId);
          if (res.changes > 0) purgedMediaBlobs += 1;
        }
      });

      // 2. Delete expired objects from active object storage (Backblaze B2 / Cloudflare R2) with provider hint
      for (const [key, providerHint] of objectKeysToDelete.entries()) {
        const deleted = await deleteFromCloudflareR2(key, providerHint).catch(() => false);
        if (deleted) purgedR2Objects += 1;
      }

      // 3. Remove deleted media_assets & sync ONLY purged ai_studio_assets rows in Supabase PostgreSQL
      for (const mediaId of mediaIdsToDelete) {
        await deleteRemotePostgresRow('media_assets', mediaId).catch(() => {});
      }
      for (const row of rowsToPurge) {
        schedulePostgresRowSync('ai_studio_assets', row.id, 1500);
      }
    }

    if (batchRows.length < 300) break;
  }

  // 4. Purge expired standalone campaign media_assets (whose 30-day retention or ephemeral window has elapsed)
  const expiredMediaStmt = db.prepare(`
    SELECT id, provider, public_id, storage_tier
    FROM media_assets
    WHERE COALESCE(storage_purged, 0) = 0
      AND expires_at IS NOT NULL
      AND expires_at <= ?
    LIMIT 300
  `);

  const expiredMediaRows = expiredMediaStmt.all(nowIso) as Array<{
    id: string;
    provider: string;
    public_id: string;
    storage_tier: string;
  }>;

  if (expiredMediaRows.length > 0) {
    withTransaction((database) => {
      const purgeMediaRowStmt = database.prepare(`
        UPDATE media_assets
        SET storage_purged = 1,
            purged_at = ?,
            data_base64 = NULL
        WHERE id = ?
      `);
      for (const mRow of expiredMediaRows) {
        purgeMediaRowStmt.run(nowIso, mRow.id);
        purgedMediaBlobs += 1;
      }
    });

    for (const mRow of expiredMediaRows) {
      if (mRow.public_id) {
        const deleted = await deleteFromCloudflareR2(mRow.public_id, mRow.provider).catch(() => false);
        if (deleted) purgedR2Objects += 1;
      }
      schedulePostgresRowSync('media_assets', mRow.id, 1500);
    }
  }

  return { purgedAssets, purgedMediaBlobs, purgedR2Objects };
}

