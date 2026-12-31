// Real-time lightweight UX telemetry & friction bus for WhatsAds Concierge 360° + Visual GPS.
// Strictly client-side UX state ONLY — never records passwords, tokens, PINs, or private secrets.

import { getAdvisorStrings } from './advisorI18n.ts';

export interface TelemetryErrorEvent {
  code?: string | number;
  message?: string;
  area?: string;
  at: string;
}

export interface CopilotUiSnapshot {
  view: string;
  activeTab: string;
  subTab: string;
  adminSection: string;
  modal: string | null;
  builderStep: number | null;
  stagedMediaCount: number;
  recentErrors: TelemetryErrorEvent[];
  lastActions: string[];
  dwellSeconds: number;
  rageClicks: number;
  urlPath: string;
  draftSummary: {
    channel?: string;
    billingModel?: string;
    budget?: number;
    title?: string;
  } | null;
}

export interface FrictionHint {
  id: string;
  title: string;
  message: string;
  suggestedPrompt?: string;
  gpsTourId?: string;
  ctaLabel?: string;
  severity: 'info' | 'tip' | 'warning';
}

type SnapshotListener = (snapshot: CopilotUiSnapshot) => void;
type FrictionListener = (hint: FrictionHint) => void;

const MAX_ERRORS = 6;
const MAX_ACTIONS = 15;
const RAGE_WINDOW_MS = 1800;
const RAGE_THRESHOLD = 4;

class CopilotTelemetryBus {
  private snapshot: CopilotUiSnapshot = {
    view: 'public',
    activeTab: '',
    subTab: '',
    adminSection: '',
    modal: null,
    builderStep: null,
    stagedMediaCount: 0,
    recentErrors: [],
    lastActions: [],
    dwellSeconds: 0,
    rageClicks: 0,
    urlPath: typeof window !== 'undefined' ? window.location.pathname : '/',
    draftSummary: null,
  };

  private lastTabEnteredAt = Date.now();
  private recentClickTimestamps: number[] = [];
  private listeners = new Set<SnapshotListener>();
  private frictionListeners = new Set<FrictionListener>();
  private emittedHintIds = new Set<string>();
  private lastFrictionEmitAt = 0;
  private lastBeaconAt: Record<string, number> = {};
  private activeLanguage = 'fr';

  setLanguage(lang: string): void {
    if (lang && lang.trim()) this.activeLanguage = lang.trim();
  }

  private emitBeaconThrottled(eventType: 'error' | 'rage_click', screen: string, detail?: string): void {
    const key = `${eventType}:${screen}`;
    const now = Date.now();
    if (now - (this.lastBeaconAt[key] || 0) < 20_000) return;
    this.lastBeaconAt[key] = now;
    reportFrictionBeacon({ eventType, screen, detail });
  }

  private notify(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach((cb) => {
      try {
        cb(snap);
      } catch {}
    });
  }

  private emitFriction(hint: FrictionHint, force = false): void {
    const now = Date.now();
    // Rate-limit proactive hints so they remain calm & non-intrusive
    if (!force && (this.emittedHintIds.has(hint.id) || now - this.lastFrictionEmitAt < 45_000)) {
      return;
    }
    this.emittedHintIds.add(hint.id);
    this.lastFrictionEmitAt = now;
    this.frictionListeners.forEach((cb) => {
      try {
        cb(hint);
      } catch {}
    });
  }

  getSnapshot(): CopilotUiSnapshot {
    const dwellSeconds = Math.max(0, Math.round((Date.now() - this.lastTabEnteredAt) / 1000));
    return {
      ...this.snapshot,
      dwellSeconds,
      urlPath: typeof window !== 'undefined' ? window.location.pathname : '/',
      recentErrors: [...this.snapshot.recentErrors],
      lastActions: [...this.snapshot.lastActions],
      draftSummary: this.snapshot.draftSummary ? { ...this.snapshot.draftSummary } : null,
    };
  }

  subscribe(cb: SnapshotListener): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  subscribeFriction(cb: FrictionListener): () => void {
    this.frictionListeners.add(cb);
    return () => {
      this.frictionListeners.delete(cb);
    };
  }

  updateContext(partial: Partial<Omit<CopilotUiSnapshot, 'recentErrors' | 'lastActions' | 'dwellSeconds'>>): void {
    const prevKey = `${this.snapshot.view}:${this.snapshot.activeTab}:${this.snapshot.adminSection}:${this.snapshot.subTab}`;
    this.snapshot = {
      ...this.snapshot,
      ...partial,
    };
    const nextKey = `${this.snapshot.view}:${this.snapshot.activeTab}:${this.snapshot.adminSection}:${this.snapshot.subTab}`;
    if (prevKey !== nextKey) {
      this.lastTabEnteredAt = Date.now();
      this.snapshot.rageClicks = 0;
      this.recordAction(`navigation:${nextKey}`);
    }
    this.notify();
  }

  recordAction(label: string): void {
    const clean = String(label || '').trim().slice(0, 80);
    if (!clean) return;
    this.snapshot.lastActions = [clean, ...this.snapshot.lastActions.filter((a) => a !== clean)].slice(0, MAX_ACTIONS);
    this.notify();
  }

  recordDraftMediaCount(count: number): void {
    const safe = Math.max(0, Math.round(count));
    const prev = this.snapshot.stagedMediaCount;
    this.snapshot.stagedMediaCount = safe;
    if (safe > 0 && prev === 0) {
      const s = getAdvisorStrings(this.activeLanguage);
      this.emitFriction({
        id: 'staged_media_ready',
        title: s.frictionHints.stagedTitle,
        message: s.frictionHints.stagedMsg,
        suggestedPrompt: s.frictionHints.stagedPrompt,
        severity: 'tip',
      });
    }
    this.notify();
  }

  recordError(err: { code?: string | number; message?: string; area?: string }): void {
    const entry: TelemetryErrorEvent = {
      code: err.code,
      // Keep error snippet short and strip obvious secret patterns client-side too
      message: String(err.message || '')
        .replace(/Bearer\s+\S+/gi, '[masqué]')
        .slice(0, 140),
      area: err.area || this.snapshot.activeTab || this.snapshot.view,
      at: new Date().toISOString(),
    };
    this.snapshot.recentErrors = [entry, ...this.snapshot.recentErrors].slice(0, MAX_ERRORS);
    this.notify();
    this.emitBeaconThrottled('error', entry.area || this.snapshot.view, String(entry.code || 'err'));

    const s = getAdvisorStrings(this.activeLanguage);
    const numeric = Number(err.code || 0);
    const rawMsg = String(err.message || '').toLowerCase();
    if (numeric === 503 || /indisponible|storage_unavailable/.test(rawMsg)) {
      this.emitFriction({
        id: `err_503_${entry.area}`,
        title: s.frictionHints.err503Title,
        message: s.frictionHints.err503Msg,
        suggestedPrompt: s.frictionHints.err503Prompt,
        severity: 'warning',
      });
    } else if (/1\s*000|minimum|budget|solde/.test(rawMsg)) {
      this.emitFriction({
        id: `err_budget_${entry.area}`,
        title: s.frictionHints.errBudgetTitle,
        message: s.frictionHints.errBudgetMsg,
        suggestedPrompt: s.frictionHints.errBudgetPrompt,
        severity: 'tip',
      });
    }
  }

  recordClickPulse(targetLabel?: string): void {
    const now = Date.now();
    this.recentClickTimestamps = [...this.recentClickTimestamps.filter((t) => now - t < RAGE_WINDOW_MS), now];
    if (this.recentClickTimestamps.length >= RAGE_THRESHOLD) {
      this.snapshot.rageClicks += 1;
      this.recentClickTimestamps = [];
      this.notify();
      const screen = this.snapshot.activeTab || this.snapshot.view;
      this.emitBeaconThrottled('rage_click', screen, targetLabel?.slice(0, 60));
      const s = getAdvisorStrings(this.activeLanguage);
      this.emitFriction({
        id: `rage_${screen}`,
        title: s.frictionHints.rageTitle,
        message: s.frictionHints.rageMsg,
        gpsTourId: this.inferRecommendedTourId(),
        ctaLabel: s.frictionHints.gpsCta,
        severity: 'tip',
      });
    }
  }

  inferRecommendedTourId(): string {
    const tab = this.snapshot.activeTab;
    const sec = this.snapshot.adminSection;
    if (tab === 'admin') {
      if (sec === 'advisor_supervision') return 'admin_advisor';
      if (sec === 'web_center') return 'admin_web';
      if (sec === 'seo_war_room') return 'admin_seo';
      if (sec === 'legal_forensics' || sec === 'compliance') return 'admin_compliance';
      if (sec === 'payout_requests' || sec === 'finance') return 'admin_finance';
      return 'admin_overview';
    }
    if (tab === 'builder') return 'campaign_builder';
    if (tab === 'web_ads' || tab === 'web_monetization') return 'web_ads_tour';
    if (tab === 'local_commerce') return 'local_express_tour';
    if (tab === 'smart_links') return 'smart_links_tour';
    if (tab === 'ai_studio') return 'ai_studio_tour';
    if (tab === 'wallet') return 'wallet_tour';
    if (tab === 'agency' || tab === 'agency_clients') return 'agency_tour';
    if (tab === 'channels') return 'publisher_channels_tour';
    if (tab === 'campaigns') return 'publisher_missions_tour';
    if (this.snapshot.view === 'public') return 'visitor_tour';
    return 'workspace_overview';
  }
}

export const copilotTelemetry = new CopilotTelemetryBus();

/**
 * Fires a lightweight fire-and-forget friction beacon for admins to visualize blocked screens.
 */
export function reportFrictionBeacon(payload: {
  eventType: 'chat_open' | 'error' | 'rage_click' | 'gps_start' | 'gps_complete';
  screen: string;
  detail?: string;
}): void {
  try {
    void fetch('/api/v1/advisor/telemetry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify(payload),
    }).catch(() => {});
  } catch {}
}
