export type TipCategoryId =
  | 'audience_growth'
  | 'engagement'
  | 'validation_rules'
  | 'multichannel'
  | 'toolkit_payments'
  | 'offer_creative'
  | 'whatsapp_conversion'
  | 'campaign_setup'
  | 'budget_protection'
  | 'agency_roi'
  | 'agency_ops'
  | 'agency_margin'
  | 'agency_kit'
  | 'general';

export interface TipCategoryMeta {
  id: TipCategoryId;
  label: string;
  shortLabel: string;
  description: string;
  badgeClass: string;
}

export const TIP_CATEGORIES: TipCategoryMeta[] = [
  {
    id: 'audience_growth',
    label: 'Croissance d’audience propre',
    shortLabel: 'Audience',
    description: 'Obtenir plus de contacts réels et actifs sans spammer ni utiliser de fausses vues.',
    badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  {
    id: 'engagement',
    label: 'Engagement & Horaires',
    shortLabel: 'Engagement',
    description: 'Règle du 3 pour 1, créneaux de forte audience et interactions sur vos statuts.',
    badgeClass: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  },
  {
    id: 'validation_rules',
    label: 'Preuves & Règles d’or',
    shortLabel: 'Validation',
    description: 'Captures originales non retouchées, cycle complet 20h–24h et bouclier anti-VPN.',
    badgeClass: 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300',
  },
  {
    id: 'multichannel',
    label: 'Multi-Canaux (TikTok / YT)',
    shortLabel: 'Multi-Canaux',
    description: 'Procédures officielles TikTok (bio + 1er commentaire) et YouTube (≥ 30s, verrou 30j).',
    badgeClass: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300',
  },
  {
    id: 'toolkit_payments',
    label: 'Boîte à outils & Gains',
    shortLabel: 'Outils & Gains',
    description: 'Messages prêts à copier, Code PIN financier 4 chiffres et seuils de retrait.',
    badgeClass: 'bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-300',
  },
  {
    id: 'offer_creative',
    label: 'Offre & Visuel 9:16',
    shortLabel: 'Offre & Visuel',
    description: 'Prix clair, appel à l’action direct, visuel vertical 9:16 et Brief UGC.',
    badgeClass: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
  },
  {
    id: 'whatsapp_conversion',
    label: 'Conversion WhatsApp',
    shortLabel: 'Conversion WA',
    description: 'Message pré-rempli, réactivité < 5 min, catalogue et attribution +1 client.',
    badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  {
    id: 'campaign_setup',
    label: 'Paramétrage & A/B',
    shortLabel: 'Paramétrage & A/B',
    description: 'A/B Testing 80/20, CPV vs CPC/CPA, jours de paie et ciblage Geo-Matrix.',
    badgeClass: 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300',
  },
  {
    id: 'budget_protection',
    label: 'Budget, Preuves & Kit',
    shortLabel: 'Budget & Kit',
    description: 'Séquestre #ESC, bouclier anti-VPN 0 F, transparence P1–P4 et mémo express.',
    badgeClass: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  },
  {
    id: 'agency_roi',
    label: 'Preuve & ROI Client',
    shortLabel: 'Preuve & ROI',
    description: 'Rapports anti-fraude 0 F, Cockpit Spectateurs, offre test + montée en puissance.',
    badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  {
    id: 'agency_ops',
    label: 'Gestion Multi-Clients',
    shortLabel: 'Multi-Clients',
    description: 'Plafonds budget_cap_minor, A/B Testing 80/20, CAPI S2S et mandats OAuth cloisonnés.',
    badgeClass: 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300',
  },
  {
    id: 'agency_margin',
    label: 'Marge & Marque Blanche',
    shortLabel: 'Marge & Factures',
    description: 'Packs CM récurrents, rapports marque blanche, honoraires bps et temps forts.',
    badgeClass: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300',
  },
  {
    id: 'agency_kit',
    label: 'Kit Prospection Agence',
    shortLabel: 'Kit Agence',
    description: 'Scripts de prospection et argumentaires prêts à copier pour agences et CM.',
    badgeClass: 'bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-300',
  },
  {
    id: 'general',
    label: 'Conseils généraux',
    shortLabel: 'Général',
    description: 'Bonnes pratiques transversales WhatsAds.',
    badgeClass: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  },
];

export const TIP_CATEGORY_MAP: Record<string, TipCategoryMeta> = Object.fromEntries(
  TIP_CATEGORIES.map((c) => [c.id, c])
);

export function getTipCategoryMeta(category?: string | null): TipCategoryMeta {
  return (category && TIP_CATEGORY_MAP[category]) || TIP_CATEGORY_MAP.general;
}

export function isTipPriorityActive(pinnedPriorityUntil?: string | null, nowMs = Date.now()): boolean {
  if (!pinnedPriorityUntil) return false;
  const untilMs = Date.parse(pinnedPriorityUntil);
  return Number.isFinite(untilMs) && untilMs > nowMs;
}

export function formatRemainingPriority(pinnedPriorityUntil?: string | null, nowMs = Date.now()): string | null {
  if (!pinnedPriorityUntil) return null;
  const diffSec = Math.floor((Date.parse(pinnedPriorityUntil) - nowMs) / 1000);
  if (!Number.isFinite(diffSec) || diffSec <= 0) return null;
  const hours = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  if (hours >= 1) return `${hours}h${mins > 0 ? String(mins).padStart(2, '0') : ''} rest.`;
  return `${Math.max(1, mins)} min rest.`;
}

export function isWhatsAppPeakHourNow(date = new Date()): { active: boolean; slotLabel?: string } {
  const mins = date.getHours() * 60 + date.getMinutes();
  if (mins >= 7 * 60 + 30 && mins <= 9 * 60) {
    return { active: true, slotLabel: 'Créneau fort en cours (7h30–9h)' };
  }
  if (mins >= 12 * 60 + 30 && mins <= 14 * 60) {
    return { active: true, slotLabel: 'Créneau fort en cours (12h30–14h)' };
  }
  if (mins >= 19 * 60 + 30 && mins <= 22 * 60) {
    return { active: true, slotLabel: 'Créneau fort en cours (19h30–22h)' };
  }
  return { active: false };
}

export function isHighPurchaseWindowNow(date = new Date()): { active: boolean; slotLabel?: string } {
  const day = date.getDay(); // 0 = Sun, 5 = Fri, 6 = Sat
  const dom = date.getDate();
  const isWeekend = day === 0 || day === 5 || day === 6;
  const isPaydayWindow = dom >= 28 || dom <= 5;
  if (isWeekend && isPaydayWindow) {
    return { active: true, slotLabel: 'Week-end + période de paie en cours' };
  }
  if (isWeekend) {
    return { active: true, slotLabel: 'Fenêtre week-end favorable (Ven–Dim)' };
  }
  if (isPaydayWindow) {
    return { active: true, slotLabel: 'Période début/fin de mois favorable' };
  }
  return { active: false };
}

export function isMonthlyCycleWindowNow(date = new Date()): { active: boolean; slotLabel?: string } {
  const dom = date.getDate();
  if (dom >= 25 || dom <= 5) {
    return { active: true, slotLabel: 'Clôture mensuelle & temps forts clients en cours' };
  }
  return { active: false };
}

export function isSafeMediaUrl(url?: string | null): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
