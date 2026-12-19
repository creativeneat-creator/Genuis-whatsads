import { getDb, withTransaction } from '../../db/client.ts';
import { sendNotification } from '../notifications/notifications.service.ts';
import { logAudit } from '../audit/audit.service.ts';
import { matchPublishersForCampaign } from '../reputation/reputation.service.ts';
import {
  getCampaignEscrowBreakdown,
  getCampaignReleasedEscrowMinor,
  releaseCampaignUnusedEscrow,
  type CampaignEscrowBreakdown,
} from '../finance/ledger.service.ts';
import { clawbackUnusedCampaignStudioCashback } from '../ai-studio/studioConfigAndBilling.service.ts';
import { schedulePostgresTablesSync } from '../../db/sync.service.ts';
import { convertCurrencyMinor } from '../finance/currencyPricing.service.ts';

export interface CollectiveGoalState {
  campaignId: string;
  title: string;
  status: string;
  billingModel: string;
  channelType: string;
  currency: string;
  budgetTotalMinor: number;
  budgetSpentMinor: number;
  remainingBudgetMinor: number;
  unitPriceMinor: number;
  isAdminSponsored: boolean;
  isViewGoal: boolean;
  targetViews: number;
  totalVerifiedViews: number;
  remainingViews: number | null;
  progressPercent: number;
  totalParticipatingPublishers: number;
  engagedPublishersCount: number;
  pendingSiblingsCount: number;
  solidarityHoldActive: boolean;
  solidarityRatio: number;
  graceHours: number;
  graceHoursRemaining: number;
  durationDays: number;
  gracePolicyLabel: string;
  publisherCurrentVerifiedViews: number;
  publisherCurrentSpentMinor: number;
  maxBillableViewsNowForPublisher: number | null;
  maxBillableBudgetNowForPublisherMinor: number;
  collectiveClauseText: string;
}

export function getAntiMonopolyBaseGraceHours(): number {
  const db = getDb();
  const row = db
    .prepare("SELECT value FROM system_settings WHERE key = 'anti_monopoly_grace_hours'")
    .get() as { value: string } | undefined;
  const parsed = Number(row?.value ?? 12);
  if (!Number.isFinite(parsed)) return 12;
  return Math.max(1, Math.min(72, Math.round(parsed)));
}

export function resolveAdaptiveGraceHours(params: {
  billingModel: string;
  channelType: string;
  durationDays: number;
  configuredBaseHours?: number;
}): { graceHours: number; policyLabel: string } {
  const model = String(params.billingModel || 'CPC').toUpperCase();
  const channel = String(params.channelType || 'whatsapp_status').toLowerCase();
  const days = Math.max(1, Math.round(Number(params.durationDays || 3)));
  const configuredBase = Number.isFinite(Number(params.configuredBaseHours))
    ? Math.max(1, Math.min(72, Math.round(Number(params.configuredBaseHours))))
    : 12;

  if (model === 'FORFAIT' || model === 'CPD') {
    return {
      graceHours: 0,
      policyLabel: '0h (Allocation individuelle dédiée)',
    };
  }

  let baseHours = 12;
  let descriptor = 'Action temps réel';

  if (model === 'CPV' || model === 'CPM') {
    if (channel === 'whatsapp_status') {
      baseHours = days <= 3 ? 18 : 24;
      descriptor = days <= 3 ? 'Statut WhatsApp ≤ 3j (pointages T+6h/T+18h)' : 'Statut WhatsApp ≥ 4j (cycle 24h)';
    } else {
      baseHours = days <= 3 ? 12 : 18;
      descriptor = days <= 3 ? 'Réseaux API/Web ≤ 3j' : 'Réseaux API/Web ≥ 4j';
    }
  } else {
    // CPC, CPL, CPA, HYBRIDE
    baseHours = days <= 2 ? 6 : 12;
    descriptor = days <= 2 ? 'Clics/Actions court terme (1–2j)' : 'Clics/Actions standard (≥ 3j)';
  }

  const effectiveHours =
    configuredBase === 12
      ? baseHours
      : Math.max(1, Math.min(72, Math.round((baseHours * configuredBase) / 12)));

  return {
    graceHours: effectiveHours,
    policyLabel: `${effectiveHours}h (${descriptor})`,
  };
}

export function getAdaptiveSolidarityPolicyMatrix(configuredBaseHours?: number) {
  const base = configuredBaseHours ?? getAntiMonopolyBaseGraceHours();
  return [
    {
      segment: 'CPV / CPM · Statut WhatsApp (1–3j)',
      ...resolveAdaptiveGraceHours({ billingModel: 'CPV', channelType: 'whatsapp_status', durationDays: 3, configuredBaseHours: base }),
      solidarityRatioLabel: '65 % (2 éd.) / 60 % (3+ éd.)',
    },
    {
      segment: 'CPV / CPM · Statut WhatsApp (4+j / 7j)',
      ...resolveAdaptiveGraceHours({ billingModel: 'CPV', channelType: 'whatsapp_status', durationDays: 7, configuredBaseHours: base }),
      solidarityRatioLabel: '65 % (2 éd.) / 60 % (3+ éd.)',
    },
    {
      segment: 'CPV / CPM · TikTok, YouTube, Meta, Telegram, Web',
      ...resolveAdaptiveGraceHours({ billingModel: 'CPV', channelType: 'tiktok', durationDays: 3, configuredBaseHours: base }),
      solidarityRatioLabel: '65 % (2 éd.) / 60 % (3+ éd.) · 18h dès 4j',
    },
    {
      segment: 'CPC / CPL / CPA / HYBRIDE (1–2j vs ≥ 3j)',
      ...resolveAdaptiveGraceHours({ billingModel: 'CPC', channelType: 'whatsapp_status', durationDays: 3, configuredBaseHours: base }),
      solidarityRatioLabel: '6h (1–2j) / 12h (≥ 3j) · 65 % / 60 %',
    },
    {
      segment: 'FORFAIT & CPD (Coût par Jour)',
      ...resolveAdaptiveGraceHours({ billingModel: 'FORFAIT', channelType: 'whatsapp_status', durationDays: 7, configuredBaseHours: base }),
      solidarityRatioLabel: 'Allocation dédiée par éditeur',
    },
  ];
}

function formatSimpleAmount(minor: number, currency: string): string {
  return `${Math.round(minor).toLocaleString('fr-FR')} ${currency}`;
}

export function getCampaignCollectiveGoalState(
  campaignId: string,
  publisherId?: string
): CollectiveGoalState | null {
  const db = getDb();
  const camp = db
    .prepare(`
      SELECT c.id, c.title, c.advertiser_user_id, c.billing_model, c.channel_type, c.currency,
             c.budget_total_minor, c.budget_spent_minor, c.unit_price_minor, c.status,
             COALESCE(c.duration_days, 3) as duration_days,
             COALESCE(c.is_admin_sponsored, 0) as is_admin_sponsored,
             c.created_at,
             wcp.max_billable_views_cap
      FROM campaigns c
      LEFT JOIN worth_campaign_profiles wcp ON wcp.campaign_id = c.id
      WHERE c.id = ?
      LIMIT 1
    `)
    .get(campaignId) as
    | {
        id: string;
        title: string;
        advertiser_user_id: string;
        billing_model: string;
        channel_type: string;
        currency: string;
        budget_total_minor: number;
        budget_spent_minor: number;
        unit_price_minor: number;
        status: string;
        duration_days: number;
        is_admin_sponsored: number;
        created_at: string;
        max_billable_views_cap: number | null;
      }
    | undefined;

  if (!camp) return null;

  const billingModel = String(camp.billing_model || 'CPC').toUpperCase();
  const currency = String(camp.currency || 'XOF');
  const budgetTotalMinor = Math.max(0, Number(camp.budget_total_minor || 0));
  const budgetSpentMinor = Math.max(0, Number(camp.budget_spent_minor || 0));
  const releasedEscrowMinor = getCampaignReleasedEscrowMinor(campaignId);
  const unitPriceMinor = Math.max(0, Number(camp.unit_price_minor || 0));
  const isAdminSponsored = Number(camp.is_admin_sponsored || 0) === 1;
  const remainingBudgetMinor = isAdminSponsored
    ? Number.MAX_SAFE_INTEGER
    : Math.max(0, budgetTotalMinor - budgetSpentMinor - releasedEscrowMinor);

  const explicitCap = Number(camp.max_billable_views_cap || 0);
  const isViewGoal = billingModel === 'CPV' || billingModel === 'CPM' || explicitCap > 0;

  let targetViews = 0;
  if (explicitCap > 0) {
    targetViews = Math.round(explicitCap);
  } else if (billingModel === 'CPV' && unitPriceMinor > 0 && budgetTotalMinor > 0) {
    targetViews = Math.floor(budgetTotalMinor / unitPriceMinor);
  } else if (billingModel === 'CPM' && unitPriceMinor > 0 && budgetTotalMinor > 0) {
    targetViews = Math.floor((budgetTotalMinor * 1000) / unitPriceMinor);
  }

  const resRows = db
    .prepare(`
      SELECT id, publisher_id, status, COALESCE(verified_views, 0) as verified_views, created_at
      FROM reservations
      WHERE campaign_id = ? AND status IN ('proposed', 'accepted', 'published_declared', 'completed')
    `)
    .all(campaignId) as Array<{
    id: string;
    publisher_id: string;
    status: string;
    verified_views: number;
    created_at: string;
  }>;

  const trackImprRow = db
    .prepare(`
      SELECT COUNT(*) as cnt
      FROM tracking_events
      WHERE campaign_id = ? AND event_type = 'impression' AND status = 'validated'
    `)
    .get(campaignId) as { cnt: number } | undefined;

  const resVerifiedViewsSum = resRows
    .filter((r) => ['accepted', 'published_declared', 'completed'].includes(r.status))
    .reduce((acc, r) => acc + Math.max(0, Number(r.verified_views || 0)), 0);
  const totalVerifiedViews = resVerifiedViewsSum + Math.max(0, Number(trackImprRow?.cnt || 0));
  const remainingViews = targetViews > 0 ? Math.max(0, targetViews - totalVerifiedViews) : null;

  let progressPercent = 0;
  if (targetViews > 0) {
    progressPercent = Math.min(100, Math.round((totalVerifiedViews / targetViews) * 100));
  } else if (budgetTotalMinor > 0 && !isAdminSponsored) {
    progressPercent = Math.min(100, Math.round((budgetSpentMinor / budgetTotalMinor) * 100));
  }

  const participatingSet = new Set(resRows.map((r) => r.publisher_id));
  const engagedSet = new Set(
    resRows
      .filter((r) => ['accepted', 'published_declared', 'completed'].includes(r.status))
      .map((r) => r.publisher_id)
  );
  const totalParticipatingPublishers = participatingSet.size;
  const engagedPublishersCount = engagedSet.size;

  // Per-publisher settled tracking spend + verified views
  let publisherCurrentVerifiedViews = 0;
  let publisherCurrentSpentMinor = 0;
  if (publisherId) {
    publisherCurrentVerifiedViews = resRows
      .filter((r) => r.publisher_id === publisherId)
      .reduce((acc, r) => acc + Math.max(0, Number(r.verified_views || 0)), 0);

    const pubTrackRow = db
      .prepare(`
        SELECT
          COALESCE(SUM(payout_minor + commission_minor), 0) as track_gross,
          SUM(CASE WHEN event_type = 'impression' THEN 1 ELSE 0 END) as track_impr
        FROM tracking_events
        WHERE campaign_id = ? AND publisher_id = ? AND status = 'validated'
      `)
      .get(campaignId, publisherId) as { track_gross: number; track_impr: number } | undefined;

    const pubWorthRow = db
      .prepare(`
        SELECT COALESCE(SUM(wd.gross_settlement_minor), 0) as worth_gross
        FROM worth_decisions wd
        JOIN worth_proofs wp ON wp.id = wd.proof_id
        WHERE wp.campaign_id = ? AND wp.publisher_id = ? AND wd.decision_code IN ('A', 'B')
      `)
      .get(campaignId, publisherId) as { worth_gross: number } | undefined;

    publisherCurrentVerifiedViews += Math.max(0, Number(pubTrackRow?.track_impr || 0));
    publisherCurrentSpentMinor =
      Math.max(0, Number(pubTrackRow?.track_gross || 0)) +
      Math.max(0, Number(pubWorthRow?.worth_gross || 0));
  }

  // Check if adaptive solidarity window is active for other pending participating publishers
  const durationDays = Math.max(1, Math.round(Number(camp.duration_days || 3)));
  const configuredBaseHours = getAntiMonopolyBaseGraceHours();
  const { graceHours, policyLabel: gracePolicyLabel } = resolveAdaptiveGraceHours({
    billingModel,
    channelType: camp.channel_type,
    durationDays,
    configuredBaseHours,
  });
  const graceMs = graceHours * 3600 * 1000;
  const nowMs = Date.now();

  const siblingActivityMap = new Map<string, number>();
  if (graceHours > 0 && totalParticipatingPublishers >= 2) {
    const siblingTrackCounts = db
      .prepare(`
        SELECT publisher_id, COUNT(*) as cnt
        FROM tracking_events
        WHERE campaign_id = ? AND status = 'validated' AND payout_minor > 0
        GROUP BY publisher_id
      `)
      .all(campaignId) as Array<{ publisher_id: string; cnt: number }>;
    for (const st of siblingTrackCounts) {
      siblingActivityMap.set(st.publisher_id, Number(st.cnt || 0));
    }
  }

  let pendingSiblingsCount = 0;
  let maxGraceRemainingMs = 0;

  if (graceHours > 0 && totalParticipatingPublishers >= 2) {
    for (const r of resRows) {
      if (publisherId && r.publisher_id === publisherId) continue;
      if (!['proposed', 'accepted', 'published_declared'].includes(r.status)) continue;
      const sibViews = Math.max(0, Number(r.verified_views || 0));
      const sibEvents = siblingActivityMap.get(r.publisher_id) || 0;
      if (sibViews > 0 || sibEvents > 0) continue;

      const createdMs = new Date(r.created_at).getTime();
      if (Number.isNaN(createdMs)) continue;
      const elapsedMs = Math.max(0, nowMs - createdMs);
      if (elapsedMs < graceMs) {
        pendingSiblingsCount += 1;
        maxGraceRemainingMs = Math.max(maxGraceRemainingMs, graceMs - elapsedMs);
      }
    }
  }

  const solidarityHoldActive =
    graceHours > 0 && totalParticipatingPublishers >= 2 && pendingSiblingsCount >= 1;
  const solidarityRatio = !solidarityHoldActive
    ? 1
    : totalParticipatingPublishers === 2
    ? 0.65
    : 0.6;
  const graceHoursRemaining = solidarityHoldActive
    ? Math.max(1, Math.ceil(maxGraceRemainingMs / (3600 * 1000)))
    : 0;

  let maxBillableViewsNowForPublisher: number | null = remainingViews;
  if (remainingViews !== null && solidarityHoldActive && targetViews > 0) {
    const solidarityViewCeiling = Math.max(1, Math.floor(targetViews * solidarityRatio));
    const pubRemainingSolidarityViews = Math.max(0, solidarityViewCeiling - publisherCurrentVerifiedViews);
    maxBillableViewsNowForPublisher = Math.min(remainingViews, pubRemainingSolidarityViews);
  }

  let maxBillableBudgetNowForPublisherMinor = remainingBudgetMinor;
  if (!isAdminSponsored && solidarityHoldActive && budgetTotalMinor > 0) {
    const solidarityBudgetCeiling = Math.max(1, Math.floor(budgetTotalMinor * solidarityRatio));
    const pubRemainingSolidarityBudget = Math.max(0, solidarityBudgetCeiling - publisherCurrentSpentMinor);
    maxBillableBudgetNowForPublisherMinor = Math.min(remainingBudgetMinor, pubRemainingSolidarityBudget);
  }

  const collectiveClauseText =
    billingModel === 'FORFAIT' || billingModel === 'CPD'
      ? `Campagne ${billingModel} sur ${durationDays} jour(s) avec allocation budgétaire dédiée par éditeur. Chaque journée ou forfait n’est libéré qu’après preuve de diffusion valide (0 capture = 0 F), et l’annonce se clôture automatiquement à échéance ou épuisement global.`
      : targetViews > 0
      ? `Objectif collectif de ${targetViews.toLocaleString('fr-FR')} vues partagé entre plusieurs éditeurs (durée max ${durationDays}j, fenêtre solidaire adaptative ${graceHours}h). Aucun quota individuel bloquant : dès que le total validé atteint ${targetViews.toLocaleString('fr-FR')} vues, l’annonce est automatiquement clôturée et vous percevez les gains exacts de vos vues validées jusqu’à la clôture (en cas de créneau raté, envoyez au créneau suivant avant clôture).`
      : `Budget collectif de ${formatSimpleAmount(budgetTotalMinor, currency)} partagé entre les éditeurs éligibles (durée max ${durationDays}j, fenêtre solidaire adaptative ${graceHours}h). Dès que l’objectif ou le budget global de la campagne est atteint, l’annonce se clôture automatiquement et vous percevez les gains exacts de toutes vos actions validées jusqu’à la clôture.`;

  return {
    campaignId: camp.id,
    title: camp.title,
    status: camp.status,
    billingModel,
    channelType: camp.channel_type,
    currency,
    budgetTotalMinor,
    budgetSpentMinor,
    remainingBudgetMinor,
    unitPriceMinor,
    isAdminSponsored,
    isViewGoal,
    targetViews,
    totalVerifiedViews,
    remainingViews,
    progressPercent,
    totalParticipatingPublishers,
    engagedPublishersCount,
    pendingSiblingsCount,
    solidarityHoldActive,
    solidarityRatio,
    graceHours,
    graceHoursRemaining,
    durationDays,
    gracePolicyLabel,
    publisherCurrentVerifiedViews,
    publisherCurrentSpentMinor,
    maxBillableViewsNowForPublisher,
    maxBillableBudgetNowForPublisherMinor,
    collectiveClauseText,
  };
}

export function checkAndAutoCloseCampaignIfGoalReached(campaignId: string): {
  closed: boolean;
  reason: string | null;
  state: CollectiveGoalState | null;
} {
  const state = getCampaignCollectiveGoalState(campaignId);
  if (!state || state.status !== 'active') {
    return { closed: false, reason: null, state };
  }

  const viewsGoalReached = state.targetViews > 0 && state.totalVerifiedViews >= state.targetViews;
  const budgetExhausted =
    !state.isAdminSponsored &&
    state.budgetTotalMinor > 0 &&
    (state.remainingBudgetMinor <= 0 ||
      (state.billingModel === 'CPV' && state.unitPriceMinor > 0 && state.remainingBudgetMinor < state.unitPriceMinor));

  if (!viewsGoalReached && !budgetExhausted) {
    return { closed: false, reason: null, state };
  }

  const closeReason = viewsGoalReached
    ? `Objectif collectif atteint (${state.totalVerifiedViews.toLocaleString('fr-FR')} / ${state.targetViews.toLocaleString('fr-FR')} vues validées).`
    : `Budget global de la campagne entièrement consommé (${state.budgetSpentMinor.toLocaleString('fr-FR')} ${state.currency}).`;

  const db = getDb();
  const campMeta = db
    .prepare('SELECT advertiser_user_id FROM campaigns WHERE id = ?')
    .get(campaignId) as { advertiser_user_id: string } | undefined;

  const engagedPubUsers = db
    .prepare(`
      SELECT DISTINCT pp.user_id, r.status
      FROM reservations r
      JOIN publisher_profiles pp ON pp.id = r.publisher_id
      WHERE r.campaign_id = ? AND r.status IN ('accepted', 'published_declared', 'completed')
    `)
    .all(campaignId) as Array<{ user_id: string; status: string }>;

  const now = new Date().toISOString();
  let actuallyClosed = false;

  withTransaction((database) => {
    const updCamp = database
      .prepare("UPDATE campaigns SET status = 'completed', updated_at = ? WHERE id = ? AND status = 'active'")
      .run(now, campaignId);
    if (updCamp.changes > 0) {
      actuallyClosed = true;
      database
        .prepare("UPDATE reservations SET status = 'completed', updated_at = ? WHERE campaign_id = ? AND status IN ('accepted', 'published_declared')")
        .run(now, campaignId);
      database
        .prepare("UPDATE reservations SET status = 'cancelled', proof_note = COALESCE(proof_note, ?), updated_at = ? WHERE campaign_id = ? AND status = 'proposed'")
        .run('Clôture automatique : objectif collectif de la campagne atteint.', now, campaignId);
    }
  });

  if (actuallyClosed) {
    if (campMeta?.advertiser_user_id) {
      sendNotification({
        userId: campMeta.advertiser_user_id,
        title: `Objectif atteint & Campagne clôturée : ${state.title}`,
        body: `${closeReason} La campagne est désormais terminée et vos rapports finaux sont prêts.`,
        channel: 'in_app',
        linkView: 'advertiser',
        dedupKey: `auto_close_adv_${campaignId}`,
      });
    }

    for (const pubUser of engagedPubUsers) {
      sendNotification({
        userId: pubUser.user_id,
        title: `Campagne clôturée (Objectif atteint) : ${state.title}`,
        body: `${closeReason} Vous percevez l’intégralité des gains validés jusqu’à la clôture.`,
        channel: 'in_app',
        linkView: 'publisher',
        dedupKey: `auto_close_pub_${campaignId}_${pubUser.user_id}`,
      });
    }

    logAudit({
      actorUserId: campMeta?.advertiser_user_id || null,
      actorRole: 'system',
      action: 'CAMPAIGN_COLLECTIVE_GOAL_AUTO_CLOSED',
      targetType: 'campaign',
      targetId: campaignId,
      details: {
        channelType: state.channelType,
        billingModel: state.billingModel,
        targetViews: state.targetViews,
        totalVerifiedViews: state.totalVerifiedViews,
        budgetTotalMinor: state.budgetTotalMinor,
        budgetSpentMinor: state.budgetSpentMinor,
        closeReason,
      },
    });

    try {
      reconcileStoppedCampaignEscrow(campaignId, { forceFinalizeCompleted: true });
    } catch (reconcileErr) {
      console.warn('[WhatsAds CollectiveGoal] Erreur déblocage reliquat séquestre à la clôture:', reconcileErr);
    }
  }

  return {
    closed: actuallyClosed,
    reason: closeReason,
    state: getCampaignCollectiveGoalState(campaignId),
  };
}

export function inviteWaveTwoPublisherOnReject(
  campaignId: string,
  freedBudgetMinor: number
): { invitedPublisherId: string | null } {
  if (freedBudgetMinor <= 0) return { invitedPublisherId: null };
  const db = getDb();
  const camp = db
    .prepare(`
      SELECT id, title, country_code, channel_type, billing_model, unit_price_minor, currency,
             creative_json, targeting_json, status
      FROM campaigns
      WHERE id = ?
      LIMIT 1
    `)
    .get(campaignId) as
    | {
        id: string;
        title: string;
        country_code: string;
        channel_type: string;
        billing_model: string;
        unit_price_minor: number;
        currency: string;
        creative_json: string;
        targeting_json: string;
        status: string;
      }
    | undefined;

  if (!camp || camp.status !== 'active') return { invitedPublisherId: null };

  const escrow = getCampaignEscrowBreakdown(campaignId);
  if (escrow && !escrow.isAdminSponsored && escrow.releasableNowMinor < freedBudgetMinor) {
    return { invitedPublisherId: null };
  }

  let creative: { format?: string; language?: string } = {};
  let targeting: Parameters<typeof matchPublishersForCampaign>[0]['targeting'];
  try {
    creative = JSON.parse(camp.creative_json || '{}');
  } catch (parseErr) {
    console.error(
      `[WhatsAds Wave2] JSON creative invalide pour campagne ${campaignId}:`,
      parseErr instanceof Error ? parseErr.message : parseErr
    );
  }
  try {
    const parsedTargeting = JSON.parse(camp.targeting_json || '{}');
    if (parsedTargeting && Array.isArray(parsedTargeting.conditions)) {
      targeting = parsedTargeting as Parameters<typeof matchPublishersForCampaign>[0]['targeting'];
    }
  } catch (parseErr) {
    console.error(
      `[WhatsAds Wave2] JSON targeting invalide pour campagne ${campaignId}:`,
      parseErr instanceof Error ? parseErr.message : parseErr
    );
  }

  const existingPubRows = db
    .prepare('SELECT DISTINCT publisher_id FROM reservations WHERE campaign_id = ?')
    .all(campaignId) as Array<{ publisher_id: string }>;
  const existingSet = new Set(existingPubRows.map((r) => r.publisher_id));

  const matches = matchPublishersForCampaign({
    countryCode: camp.country_code,
    channelType: camp.channel_type,
    format: creative.format || 'image',
    unitPriceMinor: Number(camp.unit_price_minor || 0),
    language: creative.language || 'fr',
    targeting,
  });

  const campCurrency = String(camp.currency || 'XOF');
  const nextMatch = matches.find((m) => {
    if (existingSet.has(m.publisherId)) return false;
    if (Number(m.remainingSlots || 0) <= 0) return false;
    if (String(camp.billing_model || '').toUpperCase() === 'FORFAIT' && Number(m.effectiveRateForfaitMinor || 0) > 0) {
      const convertedForfait = convertCurrencyMinor(
        Number(m.effectiveRateForfaitMinor),
        String(m.currency || campCurrency),
        campCurrency
      );
      if (convertedForfait > freedBudgetMinor) return false;
    }
    return true;
  });
  if (!nextMatch) return { invitedPublisherId: null };

  const pubUser = db
    .prepare('SELECT user_id FROM publisher_profiles WHERE id = ?')
    .get(nextMatch.publisherId) as { user_id: string } | undefined;
  if (!pubUser) return { invitedPublisherId: null };

  const now = new Date().toISOString();
  const resId = `${campaignId.slice(0, 8)}-${nextMatch.publisherId.slice(0, 8)}-${Date.now()}`;
  const reasons =
    nextMatch.matchReasons.length > 0
      ? nextMatch.matchReasons
      : [`Vague 2 · Compatibilité canal ${camp.channel_type}`];

  db.prepare(`
    INSERT INTO reservations (
      id, campaign_id, publisher_id, channel_type, allocated_budget_minor,
      slots_reserved, status, match_score, match_reasons_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 1, 'proposed', ?, ?, ?, ?)
  `).run(
    resId,
    campaignId,
    nextMatch.publisherId,
    camp.channel_type,
    freedBudgetMinor,
    nextMatch.matchScore,
    JSON.stringify(reasons),
    now,
    now
  );

  sendNotification({
    userId: pubUser.user_id,
    title: 'Nouvelle opportunité de campagne (Vague 2)',
    body: `Une place vient de se libérer sur "${camp.title}" (${camp.billing_model}). Consultez l’objectif collectif et acceptez si disponible.`,
    channel: 'in_app',
    linkView: 'publisher',
  });

  schedulePostgresTablesSync(['reservations', 'notifications'], 400);

  return { invitedPublisherId: nextMatch.publisherId };
}

export interface CampaignStopResult {
  stopped: boolean;
  alreadyStopped: boolean;
  finalStatus: 'stopping' | 'cancelled' | 'completed';
  releasedMinor: number;
  lockedCommitmentMinor: number;
  cancelledProposedCount: number;
  escrowBreakdown: CampaignEscrowBreakdown | null;
}

export function stopCampaignWithEscrowProtection(params: {
  campaignId: string;
  actorUserId: string;
  actorRole: string;
  reason?: string;
}): CampaignStopResult {
  const db = getDb();
  const initialBreakdown = getCampaignEscrowBreakdown(params.campaignId);
  if (!initialBreakdown) {
    throw new Error('Campagne introuvable.');
  }
  if (initialBreakdown.status === 'cancelled') {
    return {
      stopped: true,
      alreadyStopped: true,
      finalStatus: 'cancelled',
      releasedMinor: 0,
      lockedCommitmentMinor: initialBreakdown.lockedCommitmentMinor,
      cancelledProposedCount: 0,
      escrowBreakdown: initialBreakdown,
    };
  }
  if (initialBreakdown.status === 'completed') {
    // Reconcile any unspent remainder on a completed campaign that still holds un-disputed escrow
    const rec = reconcileStoppedCampaignEscrow(params.campaignId, { forceFinalizeCompleted: true });
    return {
      stopped: true,
      alreadyStopped: true,
      finalStatus: 'completed',
      releasedMinor: rec.releasedMinor,
      lockedCommitmentMinor: rec.escrowBreakdown?.lockedCommitmentMinor || 0,
      cancelledProposedCount: 0,
      escrowBreakdown: rec.escrowBreakdown,
    };
  }

  const now = new Date().toISOString();
  const stopMeta = withTransaction((database) => {
    const proposedRows = database
      .prepare(`
        SELECT r.id, pp.user_id
        FROM reservations r
        JOIN publisher_profiles pp ON pp.id = r.publisher_id
        WHERE r.campaign_id = ? AND r.status = 'proposed'
      `)
      .all(params.campaignId) as Array<{ id: string; user_id: string }>;
    const propUids = proposedRows.map((r) => r.user_id);

    const cancelRes = database
      .prepare(`
        UPDATE reservations
        SET status = 'cancelled',
            proof_note = COALESCE(proof_note, 'Campagne arrêtée par l’annonceur avant acceptation.'),
            updated_at = ?
        WHERE campaign_id = ? AND status = 'proposed'
      `)
      .run(now, params.campaignId);
    const cancelledCount = Number(cancelRes.changes || 0);

    const acceptedRows = database
      .prepare(`
        SELECT DISTINCT pp.user_id
        FROM reservations r
        JOIN publisher_profiles pp ON pp.id = r.publisher_id
        WHERE r.campaign_id = ? AND r.status IN ('accepted', 'published_declared', 'disputed')
      `)
      .all(params.campaignId) as Array<{ user_id: string }>;
    const accUids = acceptedRows.map((r) => r.user_id);

    const freshBreakdown = getCampaignEscrowBreakdown(params.campaignId);
    if (!freshBreakdown) {
      throw new Error('Campagne introuvable.');
    }

    const lockedMinor = freshBreakdown.lockedCommitmentMinor;
    let relMinor = 0;
    if (freshBreakdown.releasableNowMinor > 0 && !freshBreakdown.isAdminSponsored) {
      const rel = releaseCampaignUnusedEscrow({
        advertiserUserId: freshBreakdown.advertiserUserId,
        campaignId: params.campaignId,
        currency: freshBreakdown.currency,
        amountMinor: freshBreakdown.releasableNowMinor,
        seq: freshBreakdown.releaseTxCount + 1,
        actorUserId: params.actorUserId,
        reason:
          params.reason ||
          `Arrêt campagne "${freshBreakdown.title}" : restitution séquestre non engagé vers solde disponible`,
      });
      relMinor = rel.releasedMinor;
    }

    const hasPendingObligations =
      freshBreakdown.lockedCommitmentMinor > 0 ||
      freshBreakdown.acceptedOrPublishedCount > 0 ||
      freshBreakdown.openWorthCasesCount > 0 ||
      freshBreakdown.pendingViewsReservationsCount > 0;

    const resolvedStatus: 'stopping' | 'cancelled' = hasPendingObligations ? 'stopping' : 'cancelled';
    database
      .prepare('UPDATE campaigns SET status = ?, updated_at = ? WHERE id = ?')
      .run(resolvedStatus, now, params.campaignId);

    return {
      releasedMinor: relMinor,
      lockedCommitmentMinor: lockedMinor,
      cancelledProposedCount: cancelledCount,
      finalStatus: resolvedStatus,
      acceptedPubUserIds: accUids,
      proposedPubUserIds: propUids,
    };
  });

  const {
    releasedMinor,
    lockedCommitmentMinor,
    cancelledProposedCount,
    finalStatus,
    acceptedPubUserIds,
    proposedPubUserIds,
  } = stopMeta;
  const finalBreakdown = getCampaignEscrowBreakdown(params.campaignId);

  if (
    finalStatus === 'cancelled' &&
    Number(finalBreakdown?.budgetSpentMinor || 0) === 0 &&
    initialBreakdown.acceptedOrPublishedCount === 0
  ) {
    clawbackUnusedCampaignStudioCashback({
      userId: initialBreakdown.advertiserUserId,
      campaignId: params.campaignId,
      currency: initialBreakdown.currency,
    });
  }

  sendNotification({
    userId: initialBreakdown.advertiserUserId,
    title:
      finalStatus === 'stopping'
        ? `Arrêt demandé (séquestre protégé) : ${initialBreakdown.title}`
        : `Campagne arrêtée & solde débloqué : ${initialBreakdown.title}`,
    body:
      finalStatus === 'stopping'
        ? `${releasedMinor > 0 ? `${releasedMinor.toLocaleString('fr-FR')} ${initialBreakdown.currency} ont été replacés sur votre solde disponible. ` : ''}${lockedCommitmentMinor.toLocaleString('fr-FR')} ${initialBreakdown.currency} restent sécurisés sous séquestre pour couvrir les missions déjà acceptées / vues en attente de validation ; tout reliquat non consommé vous sera automatiquement reversé à clôture.`
        : releasedMinor > 0
        ? `Campagne arrêtée. ${releasedMinor.toLocaleString('fr-FR')} ${initialBreakdown.currency} de budget non engagé ont été instantanément replacés sur votre solde disponible.`
        : 'Campagne arrêtée définitivement. Aucun nouvel engagement ne sera accepté.',
    channel: 'in_app',
    linkView: 'advertiser',
    dedupKey: `camp_stop_adv_${params.campaignId}_${finalBreakdown?.releaseTxCount || 0}_${finalStatus}`,
  });

  for (const pubUid of proposedPubUserIds) {
    sendNotification({
      userId: pubUid,
      title: `Proposition annulée : ${initialBreakdown.title}`,
      body: 'L’annonceur a arrêté cette campagne avant acceptation.',
      channel: 'in_app',
      linkView: 'publisher',
      dedupKey: `camp_stop_prop_${params.campaignId}_${pubUid}`,
    });
  }

  for (const pubUid of acceptedPubUserIds) {
    sendNotification({
      userId: pubUid,
      title: `Campagne en clôture (vos droits protégés) : ${initialBreakdown.title}`,
      body: 'L’annonceur a demandé l’arrêt de la campagne pour de nouveaux éditeurs. Votre mission déjà acceptée reste couverte par le séquestre jusqu’à validation de vos preuves.',
      channel: 'in_app',
      linkView: 'publisher',
      dedupKey: `camp_stop_acc_${params.campaignId}_${pubUid}`,
    });
  }

  logAudit({
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: 'CAMPAIGN_STOPPED_ESCROW_PROTECTED',
    targetType: 'campaign',
    targetId: params.campaignId,
    details: {
      finalStatus,
      releasedMinor,
      lockedCommitmentMinor,
      cancelledProposedCount,
      acceptedOrPublishedCount: finalBreakdown?.acceptedOrPublishedCount || 0,
      openWorthCasesCount: finalBreakdown?.openWorthCasesCount || 0,
    },
  });

  return {
    stopped: true,
    alreadyStopped: false,
    finalStatus,
    releasedMinor,
    lockedCommitmentMinor,
    cancelledProposedCount,
    escrowBreakdown: finalBreakdown,
  };
}

export function reconcileStoppedCampaignEscrow(
  campaignId: string,
  options?: { forceFinalizeCompleted?: boolean }
): {
  reconciled: boolean;
  releasedMinor: number;
  finalStatus: string;
  escrowBreakdown: CampaignEscrowBreakdown | null;
} {
  const initial = getCampaignEscrowBreakdown(campaignId);
  if (!initial) {
    return { reconciled: false, releasedMinor: 0, finalStatus: 'unknown', escrowBreakdown: null };
  }
  const allowCompleted = Boolean(options?.forceFinalizeCompleted) && initial.status === 'completed';
  if (initial.status !== 'stopping' && !allowCompleted) {
    return { reconciled: false, releasedMinor: 0, finalStatus: initial.status, escrowBreakdown: initial };
  }

  const now = new Date().toISOString();
  let releasedMinor = 0;
  let finalStatus = initial.status;

  withTransaction((database) => {
    const fresh = getCampaignEscrowBreakdown(campaignId);
    if (!fresh) return;
    const isStopping = fresh.status === 'stopping';
    const isComp = Boolean(options?.forceFinalizeCompleted) && fresh.status === 'completed';
    if (!isStopping && !isComp) return;

    if (fresh.releasableNowMinor > 0 && !fresh.isAdminSponsored) {
      const rel = releaseCampaignUnusedEscrow({
        advertiserUserId: fresh.advertiserUserId,
        campaignId,
        currency: fresh.currency,
        amountMinor: fresh.releasableNowMinor,
        seq: fresh.releaseTxCount + 1,
        actorUserId: fresh.advertiserUserId,
        reason: `Clôture diffusions acceptées "${fresh.title}" : déblocage reliquat séquestre`,
      });
      releasedMinor = rel.releasedMinor;
    }

    const postRelease = getCampaignEscrowBreakdown(campaignId);
    if (!postRelease) return;

    const allDone =
      postRelease.acceptedOrPublishedCount === 0 &&
      postRelease.openWorthCasesCount === 0 &&
      postRelease.pendingViewsReservationsCount === 0 &&
      postRelease.lockedCommitmentMinor === 0;

    if (isStopping && allDone) {
      database
        .prepare("UPDATE campaigns SET status = 'cancelled', updated_at = ? WHERE id = ? AND status = 'stopping'")
        .run(now, campaignId);
      finalStatus = 'cancelled';
    }
  });

  const finalBreakdown = getCampaignEscrowBreakdown(campaignId);
  if (releasedMinor > 0 || finalStatus === 'cancelled') {
    if (releasedMinor > 0) {
      sendNotification({
        userId: initial.advertiserUserId,
        title: `Reliquat séquestre débloqué : ${initial.title}`,
        body: `${releasedMinor.toLocaleString('fr-FR')} ${initial.currency} de séquestre non consommé viennent d’être replacés sur votre solde disponible.`,
        channel: 'in_app',
        linkView: 'advertiser',
        dedupKey: `camp_reconcile_rel_${campaignId}_${finalBreakdown?.releaseTxCount || 0}`,
      });
    }
    logAudit({
      actorUserId: initial.advertiserUserId,
      actorRole: 'system',
      action: 'CAMPAIGN_STOP_ESCROW_RECONCILED',
      targetType: 'campaign',
      targetId: campaignId,
      details: {
        releasedMinor,
        finalStatus,
        remainingLockedMinor: finalBreakdown?.lockedCommitmentMinor || 0,
      },
    });
  }

  return {
    reconciled: releasedMinor > 0 || finalStatus !== initial.status,
    releasedMinor,
    finalStatus,
    escrowBreakdown: finalBreakdown,
  };
}

