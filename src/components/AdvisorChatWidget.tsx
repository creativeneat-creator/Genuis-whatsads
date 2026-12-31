import { useState, useEffect, useRef, useCallback, type ReactNode } from 'react';
import {
  X,
  Send,
  Bot,
  User,
  UserCheck,
  Sparkles,
  HelpCircle,
  AlertTriangle,
  RotateCcw,
  Copy,
  Check,
  ArrowRight,
  Clock,
  Lightbulb,
  Brain,
  Trash2,
  Globe,
  Compass,
  Mic,
  MicOff,
  Paperclip,
  Languages,
  ThumbsUp,
  ThumbsDown,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { apiRequest, getAuthToken } from '../lib/api.ts';
import { getLanguageMeta, type AppLanguage } from '../lib/i18n.ts';
import { detectLiveLanguage, getFastLangMeta, isRtlLang } from '../lib/liveLangDetect.ts';
import { getAdvisorStrings } from '../lib/advisorI18n.ts';
import { playHumanHandoffChime, playMessageSentChime } from '../lib/advisorAudioChime.ts';
import {
  copilotTelemetry,
  reportFrictionBeacon,
  type FrictionHint,
} from '../lib/copilotTelemetry.ts';
import {
  resolveClientEdgeAtlasIntent,
  mapUiContextToGpsTourId,
} from '../../shared/advisorMicroAtlas.ts';

export interface AdvisorQuickAction {
  label: string;
  action: string;
  intentId?: string;
  prompt?: string;
  copyText?: string;
  variant?: 'primary' | 'copy' | 'secondary' | 'warning';
}

export interface AdvisorCopyableTemplate {
  id: string;
  title: string;
  badge?: string;
  text: string;
}

export interface AdvisorChatWidgetProps {
  userRole?: string;
  userName?: string;
  userId?: string;
  language?: AppLanguage;
  onOpenGuide?: () => void;
  onNavigateAction?: (action: string) => void;
  onStartGpsTour?: (tourId: string) => void;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  onUnreadChange?: (unread: boolean) => void;
  hideMobileFloating?: boolean;
}

interface ChatMessage {
  id: string;
  senderRole: 'user' | 'advisor' | 'human_agent';
  content: string;
  createdAt: string;
  agentName?: string;
  attachmentUrl?: string;
  suggestedQuickActions?: AdvisorQuickAction[];
  copyableTemplates?: AdvisorCopyableTemplate[];
  contextualBadges?: string[];
  detectedLang?: string;
  replyLang?: string;
  targetLang?: string;
  originalContent?: string;
  translatedText?: string;
  showTranslated?: boolean;
  showOriginal?: boolean;
  feedback?: 'up' | 'down';
  isEdgeInstant?: boolean;
  retryPayload?: {
    text: string;
    attachmentUrl?: string;
    intentId?: string;
  };
}

type ReplyLangChoice = 'auto' | 'fr' | 'en' | 'es' | 'de' | 'pt' | 'it' | 'ar' | 'sw';

const REPLY_LANG_OPTIONS: Array<{ value: ReplyLangChoice; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: 'fr', label: 'FR' },
  { value: 'en', label: 'EN' },
  { value: 'es', label: 'ES' },
  { value: 'de', label: 'DE' },
  { value: 'pt', label: 'PT' },
  { value: 'it', label: 'IT' },
  { value: 'ar', label: 'AR' },
  { value: 'sw', label: 'SW' },
];

function isSafeAttachmentUrl(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const NAVIGATION_ACTIONS = new Set([
  'open_tips',
  'open_builder',
  'open_ai_studio',
  'open_admin_ai_studio',
  'open_guide',
  'open_role_guide',
  'open_dashboard',
  'open_channels',
  'open_publisher_contacts',
  'open_wallet',
  'open_security',
  'open_community',
  'open_local_commerce',
  'open_web_ads',
  'open_web_monetization',
  'open_smart_links',
  'open_traffic_map',
  'open_marketplace',
  'open_profile',
  'open_billing_guide',
  'open_agency_clients',
  'open_agency_spectators',
  'open_agency_invoices',
  'open_admin_settings',
  'open_admin_tips',
  'open_admin_advisor',
  'open_admin_web_center',
  'open_admin_ecosystem',
  'open_admin_seo',
  'open_admin_sanctions',
  'open_admin_forensics',
  'open_admin_payouts',
  'open_admin_finance',
  'open_admin_moderation',
  'open_admin_worth',
  'open_admin_users',
  'open_admin_database',
  'open_admin_apps',
  'view_legal',
  'view_stats',
]);

const ACTION_TO_PROMPT: Record<string, string> = {
  ask_tiktok: 'Comment fonctionnent les annonces TikTok ?',
  ask_anti_monopoly: 'Explique-moi la politique anti-monopole et la clôture automatique',
  compare_tiktok_yt: 'Quelle est la différence entre TikTok et YouTube Power-Boost ?',
  view_pricing: 'Quels sont les tarifs officiels et le minimum 1 000 vues ?',
  view_payout: 'Quel est le seuil et la procédure de retrait Mobile Money ?',
  view_payments: 'Quels moyens de paiement et de retrait sont disponibles ?',
  proof_rules: 'Quelles sont les règles de capture et de preuve officielle ?',
  publisher_guide: 'Comment fonctionne le guide étape par étape éditeur ?',
  publisher_tips: 'Quelles sont les meilleures astuces éditeur pour avoir plus de vues et de gains ?',
  marketing_advice: 'Quelles sont les bonnes pratiques marketing et quel réseau choisir ?',
  ask_tips_copy_kits: 'Montre-moi les astuces essentielles et les modèles prêts à copier-coller',
  ask_tips: 'Quelles sont les bonnes pratiques officielles pour mon espace ?',
  ask_ai_studio: 'Comment fonctionne Studio Créa et ses différents onglets ?',
  ai_studio_engines: 'Quelle est la différence entre le mode Local et le moteur IA FLUX dans Studio Créa ?',
  ai_studio_retouch: 'Comment utiliser Retouche & Décor et le détourage zéro-perte dans Studio Créa ?',
  ai_studio_video_audio: 'Comment fonctionnent les vidéos 2.5D, Storyboard, Wan 2.1, musiques et voix off dans Studio Créa ?',
  ai_studio_pricing: 'Quels sont les coûts en crédits, packs, abonnements et conditions de téléchargement 1× dans Studio Créa ?',
  ask_media_protection: 'Comment mes médias et documents sont-ils protégés ?',
  check_blocker: 'Peux-tu vérifier si mon compte est bloqué ou a un problème ?',
  check_my_status: 'Où en est mon compte actuellement ?',
  call_human: 'Parler à un conseiller humain',
  satisfied: 'C’est clair, merci !',
};

const ACTION_TO_INTENT_ID: Record<string, string> = {
  view_pricing: 'pricing_min_views',
  ask_pricing: 'pricing_min_views',
  view_payout: 'payout_momo',
  ask_payout: 'payout_momo',
  ask_anti_monopoly: 'anti_monopoly',
  ask_ai_studio: 'studio_crea_overview',
  ask_studio: 'studio_crea_overview',
  ask_media_protection: 'media_protection',
  call_human: 'human_handoff',
  ask_human: 'human_handoff',
  proof_rules: 'proof_rules',
  check_blocker: 'account_blockers',
  ask_tiktok: 'tiktok_vs_youtube',
  compare_tiktok_yt: 'tiktok_vs_youtube',
  ask_web_ads: 'web_ads_overview',
  ask_local_express: 'local_express_checkout',
  ask_smart_links: 'smart_links_overview',
};

function renderFormattedMessageText(text: string): ReactNode {
  const tokenRegex = /(\*\*[^*\n]+\*\*|`[^`\n]+`|_[^_\n]+_|\/(?:explorer\?q=[^\s)]+|vitrine\/[a-zA-Z0-9_-]+|createur\/[a-zA-Z0-9_-]+|s\/[a-zA-Z0-9_-]+))/g;
  const parts = String(text || '').split(tokenRegex);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-bold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="px-1 py-0.5 rounded bg-slate-900/90 border border-slate-700/80 text-emerald-300 font-mono text-[11px]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('_') && part.endsWith('_') && part.length > 2) {
      return (
        <em key={idx} className="italic text-slate-300/90">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (/^\/(explorer\?q=|vitrine\/|createur\/|s\/)/.test(part)) {
      return (
        <a
          key={idx}
          href={part}
          className="underline decoration-emerald-400/70 text-emerald-300 hover:text-emerald-200 font-medium break-all"
        >
          {part}
        </a>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function getOrCreateVisitorId(): string {
  try {
    const existing = window.localStorage.getItem('whatsads_advisor_visitor_id');
    if (existing && /^visitor_[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const generated = `visitor_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
    window.localStorage.setItem('whatsads_advisor_visitor_id', generated);
    return generated;
  } catch {
    return `visitor_${Date.now().toString(36)}`;
  }
}

export function AdvisorChatWidget({
  userRole = 'visitor',
  userName = 'Partenaire',
  userId,
  language = 'fr',
  onOpenGuide,
  onNavigateAction,
  onStartGpsTour,
  isOpen: controlledOpen,
  onOpenChange,
  onUnreadChange,
  hideMobileFloating = false,
}: AdvisorChatWidgetProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const [activeFrictionHint, setActiveFrictionHint] = useState<FrictionHint | null>(null);
  const [uploadingShot, setUploadingShot] = useState(false);
  const [pendingShot, setPendingShot] = useState<{ file: File; previewUrl: string; caption: string } | null>(null);
  const [remoteTyping, setRemoteTyping] = useState(false);
  const [isListeningVoice, setIsListeningVoice] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const lastTypingEmitRef = useRef(0);
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;

  // Listen for proactive non-intrusive friction hints from the telemetry bus
  useEffect(() => {
    const unsub = copilotTelemetry.subscribeFriction((hint) => {
      setActiveFrictionHint(hint);
      window.setTimeout(() => {
        setActiveFrictionHint((curr) => (curr?.id === hint.id ? null : curr));
      }, 12_000);
    });
    return unsub;
  }, []);

  // Subtle global rage-click observer (captures repeated frustrated clicks cleanly)
  useEffect(() => {
    const onGlobalClick = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      if (!target) return;
      const btn = target.closest('button, a');
      if (btn) {
        const label = (btn.getAttribute('aria-label') || btn.textContent || '').trim().slice(0, 40);
        copilotTelemetry.recordClickPulse(label);
      }
    };
    window.addEventListener('click', onGlobalClick, true);
    return () => window.removeEventListener('click', onGlobalClick, true);
  }, []);

  const setIsOpen = useCallback(
    (next: boolean) => {
      if (controlledOpen === undefined) {
        setInternalOpen(next);
      }
      onOpenChange?.(next);
    },
    [controlledOpen, onOpenChange]
  );

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const draftStorageKey = `whatsads_advisor_draft_${userId || 'visitor'}`;
  const [inputMessage, setInputMessage] = useState<string>(() => {
    try {
      return window.sessionStorage.getItem(draftStorageKey) || '';
    } catch {
      return '';
    }
  });
  const [replyLangOverride, setReplyLangOverride] = useState<ReplyLangChoice>('auto');
  const [translatingMsgId, setTranslatingMsgId] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [requiresHuman, setRequiresHuman] = useState(false);
  const [assignedAgent, setAssignedAgent] = useState<string | null>(null);
  const [ticketId, setTicketId] = useState<string | null>(null);
  const [hasUnread, setHasUnread] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [advisorMemory, setAdvisorMemory] = useState<{
    preferredChannels?: string[];
    preferredBillingModels?: string[];
    businessSector?: string | null;
    recentSummary?: string | null;
    interactionCount?: number;
    pastSessionsCount?: number;
  } | null>(null);

  // Live 0ms client-side language detection as the user types + sticky conversation turn language
  const detectedLive = inputMessage.trim().length >= 2 ? detectLiveLanguage(inputMessage) : null;
  let lastConversationLang: string | undefined;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m?.senderRole === 'user' && m.detectedLang) {
      lastConversationLang = m.detectedLang;
      break;
    }
    if (m?.senderRole === 'advisor' && m.replyLang) {
      lastConversationLang = m.replyLang;
      break;
    }
  }
  const activeReplyLang =
    replyLangOverride !== 'auto'
      ? replyLangOverride
      : detectedLive?.lang || lastConversationLang || language;
  const activeLangMeta = getFastLangMeta(activeReplyLang);
  const strings = getAdvisorStrings(activeReplyLang);

  // Keep telemetry bus aligned with the user's active reply language for localized hints
  useEffect(() => {
    copilotTelemetry.setLanguage(activeReplyLang);
  }, [activeReplyLang]);

  // Escape key closes chat cleanly
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, setIsOpen]);

  // Unified creative UX states: scroll-aware opacity, draggable vertical right-edge position, swipe-down close
  const [isScrolling, setIsScrolling] = useState(false);
  const [showEphemeralHint, setShowEphemeralHint] = useState(false);
  const [edgeTopPercent, setEdgeTopPercent] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem('whatsads_advisor_tab_top'));
      if (Number.isFinite(saved) && saved >= 20 && saved <= 82) return saved;
    } catch {}
    return 66;
  });
  const [sheetDragY, setSheetDragY] = useState(0);

  const visitorIdRef = useRef<string>(getOrCreateVisitorId());
  const sessionEtagRef = useRef<string | null>(null);
  const memorySummaryTextRef = useRef<string | undefined>(undefined);
  const languageRef = useRef(language);
  const snippetTransCacheRef = useRef<Map<string, string>>(new Map());
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollTimerRef = useRef<number | null>(null);
  const tabDragRef = useRef<{ startY: number; startTop: number; moved: boolean } | null>(null);
  const justDraggedRef = useRef(false);
  const edgeTopRef = useRef(edgeTopPercent);
  const sheetTouchStartYRef = useRef<number | null>(null);

  useEffect(() => {
    languageRef.current = language;
  }, [language]);

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(draftStorageKey) || '';
      setInputMessage((prev) => prev || saved);
    } catch {}
  }, [draftStorageKey]);

  useEffect(() => {
    try {
      if (inputMessage) {
        window.sessionStorage.setItem(draftStorageKey, inputMessage.slice(0, 2000));
      } else {
        window.sessionStorage.removeItem(draftStorageKey);
      }
    } catch {}
  }, [draftStorageKey, inputMessage]);

  useEffect(() => {
    if (!isOpen && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      setSpeakingMsgId(null);
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    edgeTopRef.current = edgeTopPercent;
  }, [edgeTopPercent]);

  useEffect(() => {
    onUnreadChange?.(hasUnread);
  }, [hasUnread, onUnreadChange]);

  // Scroll-aware opacity dimming on mobile so edge tab fades silently while user reads
  useEffect(() => {
    const onScroll = () => {
      setIsScrolling(true);
      if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = window.setTimeout(() => {
        setIsScrolling(false);
      }, 1100);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current);
    };
  }, []);

  // Ephemeral 3.5s whisper hint on first mobile visit only
  useEffect(() => {
    if (hideMobileFloating || userId || isOpen) return;
    try {
      if (window.sessionStorage.getItem('whatsads_advisor_hint_seen') === '1') return;
      const showTimer = window.setTimeout(() => {
        setShowEphemeralHint(true);
        try {
          window.sessionStorage.setItem('whatsads_advisor_hint_seen', '1');
        } catch {}
      }, 1200);
      const hideTimer = window.setTimeout(() => {
        setShowEphemeralHint(false);
      }, 4800);
      return () => {
        window.clearTimeout(showTimer);
        window.clearTimeout(hideTimer);
      };
    } catch {
      return undefined;
    }
  }, [hideMobileFloating, userId, isOpen]);

  const isAdvertiser = userRole === 'advertiser' || userRole === 'client';
  const isPublisher = userRole === 'publisher' || userRole === 'creator' || userRole === 'influencer';
  const isAgency = userRole === 'agency';
  const isAdmin =
    userRole.includes('admin') ||
    ['support', 'moderator', 'superviseur', 'financier', 'analyst', 'compliance_officer'].includes(userRole);

  const buildWelcomeActions = useCallback((): AdvisorQuickAction[] => {
    if (isPublisher) {
      return [
        { label: strings.actionSuggestions.gps, action: 'start_gps_tour', variant: 'primary' },
        { label: strings.actionSuggestions.withdraw, action: 'view_payout', intentId: 'payout_momo', variant: 'secondary' },
        { label: strings.actionSuggestions.tipsAndModels, action: 'ask_tips_copy_kits', variant: 'secondary' },
        { label: strings.actionSuggestions.human, action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ];
    }
    if (isAgency) {
      return [
        { label: strings.actionSuggestions.studio, action: 'open_ai_studio', variant: 'primary' },
        { label: strings.actionSuggestions.gps, action: 'start_gps_tour', variant: 'secondary' },
        { label: strings.actionSuggestions.clientsAndCaps, action: 'open_agency_clients', variant: 'secondary' },
        { label: strings.actionSuggestions.human, action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ];
    }
    if (isAdmin) {
      return [
        { label: strings.actionSuggestions.adminStudio, action: 'open_admin_ai_studio', variant: 'primary' },
        { label: strings.actionSuggestions.gps, action: 'start_gps_tour', variant: 'secondary' },
        { label: strings.actionSuggestions.frictionRadar, action: 'open_admin_advisor', variant: 'secondary' },
        { label: strings.actionSuggestions.pricing, action: 'view_pricing', intentId: 'pricing_min_views', variant: 'secondary' },
      ];
    }
    return [
      { label: strings.actionSuggestions.gps, action: 'start_gps_tour', variant: 'primary' },
      { label: strings.actionSuggestions.studio, action: 'open_ai_studio', variant: 'secondary' },
      { label: strings.actionSuggestions.builder, action: 'open_builder', variant: 'secondary' },
      { label: strings.actionSuggestions.pricing, action: 'view_pricing', intentId: 'pricing_min_views', variant: 'secondary' },
    ];
  }, [isPublisher, isAgency, isAdmin, strings]);

  const quickSuggestions = strings.quickSuggestions(userRole);

  const persistSessionSnapshot = useCallback(
    (nextMessages: ChatMessage[], overrides?: { ticketId?: string | null; requiresHuman?: boolean; isAssignedToHuman?: boolean; etag?: string | null }) => {
      try {
        const key = `whatsads_advisor_sess_${userId || visitorIdRef.current}`;
        window.sessionStorage.setItem(
          key,
          JSON.stringify({
            etag: overrides?.etag !== undefined ? overrides.etag : sessionEtagRef.current,
            ticketId: overrides?.ticketId !== undefined ? overrides.ticketId : ticketId,
            requiresHuman: overrides?.requiresHuman !== undefined ? overrides.requiresHuman : requiresHuman,
            isAssignedToHuman: overrides?.isAssignedToHuman !== undefined ? overrides.isAssignedToHuman : Boolean(assignedAgent),
            messages: nextMessages.slice(-30),
          })
        );
      } catch {}
    },
    [userId, ticketId, requiresHuman, assignedAgent]
  );

  const appendUniqueMessage = useCallback(
    (incoming: ChatMessage, syncCacheOverrides?: { ticketId?: string | null; requiresHuman?: boolean; isAssignedToHuman?: boolean }) => {
      setMessages((prev) => {
        if (prev.some((m) => m.id === incoming.id)) return prev;
        const next = [...prev, incoming];
        if (syncCacheOverrides) {
          persistSessionSnapshot(next, { ...syncCacheOverrides, etag: null });
        }
        return next;
      });
    },
    [persistSessionSnapshot]
  );

  const handleAdvisorRealtimeEvent = useCallback(
    (msg: { type?: string; data?: Record<string, unknown> }) => {
      const eventType = msg?.type;
      const data = msg?.data;
      if (!data) return;

      if (ticketId && data.ticketId && data.ticketId !== ticketId) {
        return;
      }

      if (eventType === 'advisor:agent_joined') {
        const agentName = typeof data.agentName === 'string' ? data.agentName : 'Responsable WhatsAds';
        sessionEtagRef.current = null;
        setRequiresHuman(true);
        setAssignedAgent(agentName);
        if (data.message && typeof data.message === 'object') {
          appendUniqueMessage(data.message as ChatMessage, { requiresHuman: true, isAssignedToHuman: true });
        }
        if (!isOpen) setHasUnread(true);
        playHumanHandoffChime();
      } else if (eventType === 'advisor:agent_message') {
        const agentName = typeof data.agentName === 'string' ? data.agentName : 'Responsable WhatsAds';
        sessionEtagRef.current = null;
        setRequiresHuman(true);
        setAssignedAgent(agentName);
        if (data.message && typeof data.message === 'object') {
          appendUniqueMessage(data.message as ChatMessage, { requiresHuman: true, isAssignedToHuman: true });
        } else if (typeof data.message === 'string') {
          appendUniqueMessage(
            {
              id: `ag_${Date.now()}`,
              senderRole: 'human_agent',
              content: data.message,
              createdAt: typeof data.createdAt === 'string' ? data.createdAt : new Date().toISOString(),
              agentName,
            },
            { requiresHuman: true, isAssignedToHuman: true }
          );
        }
        if (!isOpen) setHasUnread(true);
        playHumanHandoffChime();
      } else if (eventType === 'advisor:bot_resumed') {
        sessionEtagRef.current = null;
        setRequiresHuman(false);
        setAssignedAgent(null);
        setRemoteTyping(false);
        if (data.message && typeof data.message === 'object') {
          appendUniqueMessage(data.message as ChatMessage, { requiresHuman: false, isAssignedToHuman: false });
        }
        if (!isOpen) setHasUnread(true);
      } else if (eventType === 'advisor:typing' && data.senderRole === 'admin') {
        setRemoteTyping(true);
        if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
        typingTimerRef.current = window.setTimeout(() => setRemoteTyping(false), 3200);
      } else if (eventType === 'advisor:ticket_closed') {
        sessionEtagRef.current = null;
        setRequiresHuman(false);
        setAssignedAgent(null);
        setRemoteTyping(false);
        try {
          window.sessionStorage.removeItem(`whatsads_advisor_sess_${userId || visitorIdRef.current}`);
        } catch {}
      }
    },
    [appendUniqueMessage, isOpen, ticketId, userId]
  );

  const buildWelcomeActionsRef = useRef(buildWelcomeActions);
  useEffect(() => {
    buildWelcomeActionsRef.current = buildWelcomeActions;
  }, [buildWelcomeActions]);

  // Load existing session on mount / user identity change (persisted sessionStorage ETag => true HTTP 304 across reloads!)
  useEffect(() => {
    const controller = new AbortController();
    const sessionCacheKey = `whatsads_advisor_sess_${userId || visitorIdRef.current}`;
    const initLang = languageRef.current;
    const initStrings = getAdvisorStrings(initLang);
    try {
      const cachedRaw = window.sessionStorage.getItem(sessionCacheKey);
      if (cachedRaw) {
        const parsedCache = JSON.parse(cachedRaw) as {
          etag?: string;
          ticketId?: string | null;
          requiresHuman?: boolean;
          isAssignedToHuman?: boolean;
          messages?: ChatMessage[];
        };
        if (parsedCache.etag) sessionEtagRef.current = parsedCache.etag;
        if (Array.isArray(parsedCache.messages) && parsedCache.messages.length > 0) {
          setMessages((prev) => (prev.length === 0 ? parsedCache.messages! : prev));
          if (parsedCache.ticketId) setTicketId(parsedCache.ticketId);
          setRequiresHuman(Boolean(parsedCache.requiresHuman));
          setAssignedAgent(parsedCache.isAssignedToHuman ? initStrings.agentFallback : null);
        }
      }
    } catch {}

    const token = getAuthToken();
    const headers: Record<string, string> = {
      'X-Requested-With': 'WhatsAds-SPA',
      'X-WhatsAds-Visitor-Id': visitorIdRef.current,
      'X-WhatsAds-Language': initLang,
    };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (sessionEtagRef.current) headers['If-None-Match'] = sessionEtagRef.current;

    fetch(`/api/v1/advisor/my-session?lang=${encodeURIComponent(initLang)}`, {
      method: 'GET',
      headers,
      credentials: 'include',
      signal: controller.signal,
    })
      .then(async (resp) => {
        if (resp.status === 304) return null;
        if (!resp.ok) return null;
        const nextEtag = resp.headers.get('etag');
        if (nextEtag) sessionEtagRef.current = nextEtag;
        return (await resp.json()) as {
          ticketId: string | null;
          visitorId?: string;
          messages: ChatMessage[];
          requiresHuman: boolean;
          isAssignedToHuman: boolean;
          advisorMemory?: {
            preferredChannels?: string[];
            preferredBillingModels?: string[];
            businessSector?: string | null;
            recentSummary?: string | null;
            interactionCount?: number;
            pastSessionsCount?: number;
          } | null;
          memorySummaryText?: string;
        };
      })
      .then((res) => {
        if (!res) return;
        const liveLang = languageRef.current;
        const liveStrings = getAdvisorStrings(liveLang);
        if (res?.visitorId && /^visitor_/.test(res.visitorId)) {
          visitorIdRef.current = res.visitorId;
          try {
            window.localStorage.setItem('whatsads_advisor_visitor_id', res.visitorId);
          } catch {}
        }
        if (res?.advisorMemory) {
          setAdvisorMemory(res.advisorMemory);
        }
        if (res?.memorySummaryText) {
          memorySummaryTextRef.current = res.memorySummaryText;
        }
        if (res?.messages && res.messages.length > 0) {
          setMessages(res.messages);
          setTicketId(res.ticketId);
          setRequiresHuman(res.requiresHuman);
          setAssignedAgent(res.isAssignedToHuman ? liveStrings.agentFallback : null);
          try {
            window.sessionStorage.setItem(
              sessionCacheKey,
              JSON.stringify({
                etag: sessionEtagRef.current,
                ticketId: res.ticketId,
                requiresHuman: res.requiresHuman,
                isAssignedToHuman: res.isAssignedToHuman,
                messages: res.messages.slice(-30),
              })
            );
          } catch {}
        } else {
          // Never wipe an active non-empty local conversation when the site language toggles
          setMessages((prev) => {
            const onlyWelcome = prev.length === 0 || prev.every((m) => m.id.startsWith('welcome_'));
            if (!onlyWelcome) return prev;
            const s = getAdvisorStrings(liveLang);
            const hasMemory = Boolean(res?.advisorMemory && (res.advisorMemory.interactionCount || 0) > 0 && res.memorySummaryText);
            const memoryGreetingAddon = hasMemory
              ? `\n\n${s.welcomeMemoryHeader}\n${res?.memorySummaryText}`
              : '';
            const roleIntro = isAdmin
              ? s.welcomeIntroAdmin
              : isAdvertiser
              ? s.welcomeIntroAdvertiser
              : isPublisher
              ? s.welcomeIntroPublisher
              : isAgency
              ? s.welcomeIntroAgency
              : s.welcomeIntroVisitor;
            return [
              {
                id: 'welcome_init',
                senderRole: 'advisor',
                content:
                  `👋 ${userName} ! ${roleIntro}` +
                  memoryGreetingAddon +
                  `\n\n${s.welcomeSuffix}`,
                createdAt: new Date().toISOString(),
                agentName: s.botLabel,
                suggestedQuickActions: buildWelcomeActionsRef.current(),
              },
            ];
          });
        }
      })
      .catch(() => {});

    return () => controller.abort();
  }, [userId, userRole, userName, isAdvertiser, isPublisher, isAgency, isAdmin]);

  // Instant 0-network welcome greeting re-render when site UI language changes on an empty welcome state
  useEffect(() => {
    setMessages((prev) => {
      if (prev.length !== 1 || prev[0]?.id !== 'welcome_init') return prev;
      const s = getAdvisorStrings(language);
      const hasMemory = Boolean(advisorMemory && (advisorMemory.interactionCount || 0) > 0 && memorySummaryTextRef.current);
      const memoryGreetingAddon = hasMemory
        ? `\n\n${s.welcomeMemoryHeader}\n${memorySummaryTextRef.current}`
        : '';
      const roleIntro = isAdmin
        ? s.welcomeIntroAdmin
        : isAdvertiser
        ? s.welcomeIntroAdvertiser
        : isPublisher
        ? s.welcomeIntroPublisher
        : isAgency
        ? s.welcomeIntroAgency
        : s.welcomeIntroVisitor;
      return [
        {
          ...prev[0],
          content: `👋 ${userName} ! ${roleIntro}` + memoryGreetingAddon + `\n\n${s.welcomeSuffix}`,
          agentName: s.botLabel,
          suggestedQuickActions: buildWelcomeActions(),
        },
      ];
    });
  }, [language, userName, isAdmin, isAdvertiser, isPublisher, isAgency, advisorMemory, buildWelcomeActions]);

  // Listen to authenticated WebSocket events forwarded by App.tsx
  useEffect(() => {
    const onGlobalAdvisorEvent = (e: Event) => {
      const custom = e as CustomEvent<{ type?: string; data?: Record<string, unknown> }>;
      if (custom.detail) {
        handleAdvisorRealtimeEvent(custom.detail);
      }
    };
    window.addEventListener('whatsads:advisor_event', onGlobalAdvisorEvent);
    return () => window.removeEventListener('whatsads:advisor_event', onGlobalAdvisorEvent);
  }, [handleAdvisorRealtimeEvent]);

  // Guest visitor WebSocket connection for instant human takeover & replies
  useEffect(() => {
    if (userId) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/notifications?visitorId=${encodeURIComponent(
      visitorIdRef.current
    )}`;
    let ws: WebSocket | null = null;
    try {
      ws = new WebSocket(wsUrl);
      ws.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(ev.data) as { type?: string; data?: Record<string, unknown> };
          handleAdvisorRealtimeEvent(parsed);
        } catch {}
      };
    } catch {}
    return () => {
      ws?.close();
    };
  }, [userId, handleAdvisorRealtimeEvent]);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      setHasUnread(false);
      setShowEphemeralHint(false);
    }
  }, [messages, isOpen]);

  const handleCopySnippet = useCallback(async (key: string, text: string) => {
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {}
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {}
    }
    if (copied) {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 2200);
    }
  }, []);

  const handleToggleTranslateMessage = async (msg: ChatMessage) => {
    if (msg.translatedText) {
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, showTranslated: !m.showTranslated } : m))
      );
      return;
    }
    const targetLang = activeReplyLang !== (msg.replyLang || msg.detectedLang) ? activeReplyLang : language;
    const cacheKey = `${targetLang}::${msg.content.slice(0, 200)}::${msg.content.length}`;
    const ramHit = snippetTransCacheRef.current.get(cacheKey);
    if (ramHit) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msg.id ? { ...m, translatedText: ramHit, showTranslated: true } : m
        )
      );
      return;
    }
    try {
      const ssRaw = window.sessionStorage.getItem('whatsads_snippet_trans_v1');
      if (ssRaw) {
        const ssMap = JSON.parse(ssRaw) as Record<string, string>;
        if (ssMap[cacheKey]) {
          snippetTransCacheRef.current.set(cacheKey, ssMap[cacheKey]);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === msg.id ? { ...m, translatedText: ssMap[cacheKey], showTranslated: true } : m
            )
          );
          return;
        }
      }
    } catch {}

    setTranslatingMsgId(msg.id);
    try {
      const res = await apiRequest<{ ok: boolean; translatedText?: string }>(
        '/api/v1/advisor/translate-snippet',
        {
          method: 'POST',
          body: {
            text: msg.content,
            targetLang,
            sourceLang: msg.replyLang || msg.detectedLang || 'auto',
          },
        }
      );
      if (res?.translatedText) {
        const translated = res.translatedText;
        if (snippetTransCacheRef.current.size > 60) {
          snippetTransCacheRef.current.clear();
        }
        snippetTransCacheRef.current.set(cacheKey, translated);
        try {
          const ssRaw = window.sessionStorage.getItem('whatsads_snippet_trans_v1');
          const ssMap: Record<string, string> = ssRaw ? JSON.parse(ssRaw) : {};
          const keys = Object.keys(ssMap);
          if (keys.length >= 40) delete ssMap[keys[0]];
          ssMap[cacheKey] = translated;
          window.sessionStorage.setItem('whatsads_snippet_trans_v1', JSON.stringify(ssMap));
        } catch {}

        setMessages((prev) =>
          prev.map((m) =>
            m.id === msg.id
              ? { ...m, translatedText: translated, showTranslated: true }
              : m
          )
        );
      }
    } catch {
      // ignore cleanly
    } finally {
      setTranslatingMsgId(null);
    }
  };

  const handleSendFeedback = async (msg: ChatMessage, vote: 'up' | 'down') => {
    if (msg.feedback === vote) return;
    setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, feedback: vote } : m)));
    try {
      const idx = messages.findIndex((m) => m.id === msg.id);
      const prevUserMsg = idx > 0 ? messages.slice(0, idx).reverse().find((m) => m.senderRole === 'user') : undefined;
      await apiRequest('/api/v1/advisor/feedback', {
        method: 'POST',
        headers: { 'X-WhatsAds-Visitor-Id': visitorIdRef.current },
        body: {
          messageId: msg.id,
          vote,
          ticketId,
          questionSnippet: prevUserMsg?.content?.slice(0, 160) || '',
          screen: copilotTelemetry.getSnapshot().activeTab || copilotTelemetry.getSnapshot().view,
        },
      });
    } catch {}
  };

  const emitUserTyping = () => {
    if (!ticketId || !requiresHuman) return;
    const now = Date.now();
    if (now - lastTypingEmitRef.current < 2200) return;
    lastTypingEmitRef.current = now;
    void apiRequest('/api/v1/advisor/typing', {
      method: 'POST',
      headers: { 'X-WhatsAds-Visitor-Id': visitorIdRef.current },
      body: { ticketId },
    }).catch(() => {});
  };

  const handleToggleReadAloud = useCallback(
    (msg: ChatMessage, cleanText: string, langHint?: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      const synth = window.speechSynthesis;
      if (speakingMsgId === msg.id) {
        synth.cancel();
        setSpeakingMsgId(null);
        return;
      }
      synth.cancel();
      const plain = String(cleanText || '')
        .replace(/\*\*([^*\n]+)\*\*/g, '$1')
        .replace(/`([^`\n]+)`/g, '$1')
        .replace(/_([^_\n]+)_/g, '$1')
        .trim();
      if (!plain) return;
      const utterance = new SpeechSynthesisUtterance(plain);
      utterance.lang = getFastLangMeta(langHint || language).speechLocale;
      utterance.rate = 1.02;
      utterance.onend = () => setSpeakingMsgId((curr) => (curr === msg.id ? null : curr));
      utterance.onerror = () => setSpeakingMsgId((curr) => (curr === msg.id ? null : curr));
      setSpeakingMsgId(msg.id);
      synth.speak(utterance);
    },
    [language, speakingMsgId]
  );

  const handleSendMessage = async (textToSend?: string, attachmentUrl?: string, intentId?: string) => {
    const rawText = String(textToSend || inputMessage).trim();
    if (!rawText || loading) return;

    // Fast 0ms client-side slash commands
    const slashMatch = rawText.match(/^\/([a-z]+)(?:\s+(.*))?$/i);
    if (slashMatch && !attachmentUrl) {
      const cmd = slashMatch[1].toLowerCase();
      const arg = (slashMatch[2] || '').trim().toLowerCase();
      setInputMessage('');
      if (cmd === 'gps') {
        const tourId = copilotTelemetry.inferRecommendedTourId();
        onStartGpsTour?.(tourId);
        if (typeof window !== 'undefined' && window.innerWidth < 768) setIsOpen(false);
        return;
      }
      if (cmd === 'lang') {
        const allowed = ['auto', 'fr', 'en', 'es', 'de', 'pt', 'it', 'ar', 'sw'] as const;
        if ((allowed as readonly string[]).includes(arg)) {
          setReplyLangOverride(arg as ReplyLangChoice);
          const meta = arg === 'auto' ? { flag: '🌐', label: 'Auto' } : getFastLangMeta(arg);
          appendUniqueMessage({
            id: 'lang_' + Date.now(),
            senderRole: 'advisor',
            content: `${meta.flag} ${meta.label}`,
            createdAt: new Date().toISOString(),
            agentName: strings.botLabel,
          });
          return;
        }
      }
      if (cmd === 'solde' || cmd === 'balance' || cmd === 'saldo' || cmd === 'guthaben' || cmd === 'salio') {
        return void handleSendMessage(strings.slashPrompts.balance);
      }
      if (cmd === 'retrait' || cmd === 'payout' || cmd === 'retiro' || cmd === 'saque' || cmd === 'prelievo') {
        return void handleSendMessage(strings.slashPrompts.payout, undefined, 'payout_momo');
      }
      if (cmd === 'humain' || cmd === 'human' || cmd === 'humano' || cmd === 'mensch' || cmd === 'umano') {
        return void handleSendMessage(strings.slashPrompts.human, undefined, 'human_handoff');
      }
    }

    const turnDetected = detectLiveLanguage(rawText);
    const chosenOverride = replyLangOverride !== 'auto' ? replyLangOverride : undefined;
    const effectiveTargetLang = chosenOverride || turnDetected?.lang || lastConversationLang || language;
    const effectiveStrings = getAdvisorStrings(effectiveTargetLang);
    const safeAttach = isSafeAttachmentUrl(attachmentUrl) ? attachmentUrl : undefined;
    const uiContext = copilotTelemetry.getSnapshot();

    const userMsg: ChatMessage = {
      id: 'usr_' + Date.now(),
      senderRole: 'user',
      content: rawText,
      createdAt: new Date().toISOString(),
      ...(safeAttach ? { attachmentUrl: safeAttach } : {}),
      ...(turnDetected ? { detectedLang: turnDetected.lang } : {}),
    };

    // 0ms Browser Edge Micro-Atlas: resolves safe universal intents locally with ZERO network & ZERO Supabase egress
    if (!requiresHuman && !assignedAgent && !safeAttach) {
      const recommendedGpsTourId =
        mapUiContextToGpsTourId(uiContext.activeTab, uiContext.view, userRole) ||
        copilotTelemetry.inferRecommendedTourId();
      const edgeHit = resolveClientEdgeAtlasIntent({
        rawMessage: rawText,
        explicitIntentId: intentId,
        targetLang: effectiveTargetLang,
        recommendedGpsTourId,
      });
      if (edgeHit) {
        const edgeBotMsg: ChatMessage = {
          id: `edge_${Date.now()}`,
          senderRole: 'advisor',
          content: edgeHit.reply,
          createdAt: new Date().toISOString(),
          agentName: effectiveStrings.botLabel,
          replyLang: effectiveTargetLang,
          isEdgeInstant: true,
          suggestedQuickActions: edgeHit.suggestedQuickActions,
          contextualBadges: [effectiveStrings.edgeInstantLabel, ...edgeHit.contextualBadges],
        };
        setMessages((prev) => {
          const next = [...prev, userMsg, edgeBotMsg];
          persistSessionSnapshot(next, {
            ticketId,
            requiresHuman,
            isAssignedToHuman: Boolean(assignedAgent),
          });
          return next;
        });
        setInputMessage('');
        if (inputRef.current) inputRef.current.style.height = 'auto';
        playMessageSentChime();
        if (edgeHit.gpsTourId && onStartGpsTour) {
          onStartGpsTour(edgeHit.gpsTourId);
          if (typeof window !== 'undefined' && window.innerWidth < 768) {
            setIsOpen(false);
          }
        }
        return;
      }
    }

    setMessages((prev) => [...prev, userMsg]);
    setInputMessage('');
    if (inputRef.current) inputRef.current.style.height = 'auto';
    setLoading(true);
    playMessageSentChime();

    try {
      const res = await apiRequest<{
        ticketId: string;
        visitorId?: string;
        reply?: string;
        messages?: ChatMessage[];
        deltaMessages?: ChatMessage[];
        requiresHuman?: boolean;
        waitingForHuman?: boolean;
        gpsTourId?: string | null;
        suggestedQuickActions?: AdvisorQuickAction[];
        copyableTemplates?: AdvisorCopyableTemplate[];
        contextualBadges?: string[];
        replyLang?: string;
        advisorMemory?: {
          preferredChannels?: string[];
          preferredBillingModels?: string[];
          businessSector?: string | null;
          recentSummary?: string | null;
          interactionCount?: number;
          pastSessionsCount?: number;
        } | null;
      }>('/api/v1/advisor/chat', {
        method: 'POST',
        headers: {
          'X-WhatsAds-Visitor-Id': visitorIdRef.current,
          'X-WhatsAds-Language': language,
        },
        body: {
          message: rawText,
          ticketId,
          siteLanguage: language,
          preferredReplyLang: chosenOverride || 'auto',
          intentId,
          attachmentUrl: safeAttach,
          uiContext,
          compactResponse: true,
        },
      });

      if (res) {
        sessionEtagRef.current = null;
        if (res.ticketId) setTicketId(res.ticketId);
        if (res.advisorMemory) setAdvisorMemory(res.advisorMemory);
        if (res.visitorId && /^visitor_/.test(res.visitorId)) {
          visitorIdRef.current = res.visitorId;
          try {
            window.localStorage.setItem('whatsads_advisor_visitor_id', res.visitorId);
          } catch {}
        }
        if (res.requiresHuman) setRequiresHuman(true);
        if (Array.isArray(res.deltaMessages) && res.deltaMessages.length > 0) {
          setMessages((prev) => {
            const withoutOptimistic = prev.filter((m) => m.id !== userMsg.id && !m.id.startsWith('err_'));
            const seenIds = new Set(withoutOptimistic.map((m) => m.id));
            const merged = [...withoutOptimistic];
            for (const dm of res.deltaMessages!) {
              if (!seenIds.has(dm.id)) {
                merged.push(dm);
                seenIds.add(dm.id);
              }
            }
            persistSessionSnapshot(merged, {
              etag: null,
              ticketId: res.ticketId || ticketId,
              requiresHuman: Boolean(res.requiresHuman || requiresHuman),
              isAssignedToHuman: Boolean(assignedAgent),
            });
            return merged;
          });
        } else if (Array.isArray(res.messages) && res.messages.length > 0) {
          setMessages(res.messages);
          persistSessionSnapshot(res.messages, {
            etag: null,
            ticketId: res.ticketId || ticketId,
            requiresHuman: Boolean(res.requiresHuman || requiresHuman),
            isAssignedToHuman: Boolean(assignedAgent),
          });
        } else if (res.reply) {
          const botMsg: ChatMessage = {
            id: 'bot_' + Date.now(),
            senderRole: 'advisor',
            content: res.reply,
            createdAt: new Date().toISOString(),
            agentName: effectiveStrings.botLabel,
            replyLang: res.replyLang,
            suggestedQuickActions: res.suggestedQuickActions,
            copyableTemplates: res.copyableTemplates,
            contextualBadges: res.contextualBadges,
          };
          appendUniqueMessage(botMsg, {
            ticketId: res.ticketId || ticketId,
            requiresHuman: Boolean(res.requiresHuman || requiresHuman),
            isAssignedToHuman: Boolean(assignedAgent),
          });
        }
        if (res.gpsTourId && onStartGpsTour) {
          onStartGpsTour(res.gpsTourId);
          if (typeof window !== 'undefined' && window.innerWidth < 768) {
            setIsOpen(false);
          }
        }
      }
    } catch (err) {
      const rawErr = err instanceof Error ? err.message : '';
      const errorMsg: ChatMessage = {
        id: 'err_' + Date.now(),
        senderRole: 'advisor',
        content: isAdmin && rawErr ? `${effectiveStrings.sendError} (${rawErr})` : effectiveStrings.sendError,
        createdAt: new Date().toISOString(),
        retryPayload: {
          text: rawText,
          attachmentUrl: safeAttach,
          intentId,
        },
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setLoading(false);
    }
  };

  const handleRetryErrorMessage = (msg: ChatMessage) => {
    if (!msg.retryPayload || loading) return;
    const payload = msg.retryPayload;
    setMessages((prev) =>
      prev.filter(
        (m) =>
          m.id !== msg.id &&
          !(m.senderRole === 'user' && m.content === payload.text && m.id.startsWith('usr_'))
      )
    );
    void handleSendMessage(payload.text, payload.attachmentUrl, payload.intentId);
  };

  const handleQuickActionClick = (act: AdvisorQuickAction, msgId: string, idx: number) => {
    if (act.copyText) {
      void handleCopySnippet(`act_${msgId}_${idx}`, act.copyText);
      return;
    }

    if (act.action === 'detail_problem') {
      inputRef.current?.focus();
      return;
    }

    if (act.action === 'start_gps_tour' || act.action.startsWith('gps_')) {
      const tourId =
        act.action === 'start_gps_tour'
          ? copilotTelemetry.inferRecommendedTourId()
          : act.action.slice(4);
      onStartGpsTour?.(tourId);
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        setIsOpen(false);
      }
      return;
    }

    if (NAVIGATION_ACTIONS.has(act.action)) {
      if (act.action === 'open_guide' && !onNavigateAction) {
        onOpenGuide?.();
      } else if (onNavigateAction) {
        onNavigateAction(act.action);
      } else if (act.action === 'open_guide') {
        onOpenGuide?.();
      }
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        setIsOpen(false);
      }
      return;
    }

    const resolvedIntentId = act.intentId || ACTION_TO_INTENT_ID[act.action];
    const activeBaseLang = String(
      replyLangOverride !== 'auto' ? replyLangOverride : detectedLive?.lang || language || 'fr'
    )
      .toLowerCase()
      .split('-')[0];
    // Never send hardcoded French ACTION_TO_PROMPT when the user is chatting in another language without an explicit intentId
    const prompt =
      act.prompt ||
      (activeBaseLang === 'fr' ? ACTION_TO_PROMPT[act.action] : undefined) ||
      act.label ||
      ACTION_TO_PROMPT[act.action];
    if (prompt) {
      void handleSendMessage(prompt, undefined, resolvedIntentId);
    }
  };

  const handleScreenshotSelected = (file?: File | null) => {
    if (!file || uploadingShot) return;
    if (!file.type.startsWith('image/')) return;
    const previewUrl = URL.createObjectURL(file);
    setPendingShot((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return { file, previewUrl, caption: '' };
    });
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleCancelPendingShot = () => {
    setPendingShot((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  };

  const handleConfirmPendingShot = async () => {
    if (!pendingShot || uploadingShot) return;
    const { file, caption, previewUrl } = pendingShot;
    setUploadingShot(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Lecture image impossible.'));
        reader.readAsDataURL(file);
      });
      const res = await apiRequest<{ ok: boolean; fileUrl?: string; savedPercent?: number }>(
        '/api/v1/advisor/upload-screenshot',
        {
          method: 'POST',
          headers: { 'X-WhatsAds-Visitor-Id': visitorIdRef.current },
          body: { filename: file.name, fileBase64: base64, mimeType: file.type },
        }
      );
      if (res?.ok) {
        URL.revokeObjectURL(previewUrl);
        setPendingShot(null);
        const note = caption.trim();
        void handleSendMessage(note || strings.screenshotMsg(file.name), res.fileUrl);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      appendUniqueMessage({
        id: 'shot_err_' + Date.now(),
        senderRole: 'advisor',
        content: msg || strings.uploadError,
        createdAt: new Date().toISOString(),
      });
    } finally {
      setUploadingShot(false);
    }
  };

  const handleToggleVoiceInput = () => {
    if (isListeningVoice && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListeningVoice(false);
      return;
    }
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;
    if (!SpeechRec) {
      appendUniqueMessage({
        id: 'voice_na_' + Date.now(),
        senderRole: 'advisor',
        content: strings.voiceUnsupported,
        createdAt: new Date().toISOString(),
      });
      return;
    }
    try {
      const rec = new SpeechRec();
      const targetVoiceLang = detectedLive?.lang || (replyLangOverride !== 'auto' ? replyLangOverride : language);
      rec.lang = getFastLangMeta(targetVoiceLang).speechLocale;
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev: any) => {
        const transcript = ev?.results?.[0]?.[0]?.transcript || '';
        if (transcript) {
          setInputMessage((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => setIsListeningVoice(false);
      rec.onend = () => setIsListeningVoice(false);
      recognitionRef.current = rec;
      setIsListeningVoice(true);
      rec.start();
    } catch {
      setIsListeningVoice(false);
    }
  };

  const handleRestart = async () => {
    const prevTicket = ticketId;
    try {
      await apiRequest('/api/v1/advisor/close-ticket', {
        method: 'POST',
        headers: { 'X-WhatsAds-Visitor-Id': visitorIdRef.current },
        body: { ticketId: prevTicket },
      });
    } catch {}
    sessionEtagRef.current = null;
    try {
      window.sessionStorage.removeItem(`whatsads_advisor_sess_${userId || visitorIdRef.current}`);
    } catch {}
    setTicketId(null);
    setRequiresHuman(false);
    setAssignedAgent(null);
    const welcome: ChatMessage = {
      id: 'welcome_' + Date.now(),
      senderRole: 'advisor',
      content: strings.welcomeNew(userName),
      createdAt: new Date().toISOString(),
      agentName: strings.botLabel,
      suggestedQuickActions: buildWelcomeActions(),
    };
    setMessages([welcome]);
  };

  const handleClearMemory = async () => {
    try {
      await apiRequest('/api/v1/advisor/memory', {
        method: 'DELETE',
        headers: { 'X-WhatsAds-Visitor-Id': visitorIdRef.current },
      });
      setAdvisorMemory(null);
      sessionEtagRef.current = null;
      try {
        window.sessionStorage.removeItem(`whatsads_advisor_sess_${userId || visitorIdRef.current}`);
      } catch {}
    } catch {}
  };

  // Draggable right-edge vertical tab handlers (mouse + touch) for desktop & mobile
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const state = tabDragRef.current;
      if (!state) return;
      const deltaY = e.clientY - state.startY;
      if (Math.abs(deltaY) > 6) {
        state.moved = true;
        const vh = window.innerHeight || 700;
        const nextPercent = Math.max(20, Math.min(82, state.startTop + (deltaY / vh) * 100));
        edgeTopRef.current = nextPercent;
        setEdgeTopPercent(nextPercent);
      }
    };

    const onPointerUp = () => {
      const state = tabDragRef.current;
      if (!state) return;
      tabDragRef.current = null;
      if (state.moved) {
        justDraggedRef.current = true;
        window.setTimeout(() => {
          justDraggedRef.current = false;
        }, 120);
        try {
          window.localStorage.setItem('whatsads_advisor_tab_top', String(Math.round(edgeTopRef.current)));
        } catch {}
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, []);

  const handleTabPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    tabDragRef.current = {
      startY: e.clientY,
      startTop: edgeTopRef.current,
      moved: false,
    };
  };

  // Swipe-down-to-close handlers on mobile bottom sheet header
  const handleSheetTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    sheetTouchStartYRef.current = e.touches[0]?.clientY ?? null;
  };

  const handleSheetTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (sheetTouchStartYRef.current === null) return;
    const currentY = e.touches[0]?.clientY ?? sheetTouchStartYRef.current;
    const delta = Math.max(0, currentY - sheetTouchStartYRef.current);
    setSheetDragY(delta);
  };

  const handleSheetTouchEnd = () => {
    if (sheetDragY > 75) {
      setIsOpen(false);
    }
    setSheetDragY(0);
    sheetTouchStartYRef.current = null;
  };

  return (
    <>
      {!isOpen && (
        <div
          className={`${hideMobileFloating ? 'hidden md:flex' : 'flex'} pointer-events-none fixed right-0 z-[90] items-center gap-2 -translate-y-1/2 select-none group`}
          style={{ top: `${edgeTopPercent}%` }}
        >
          {showEphemeralHint && !isScrolling && (
              <button
                type="button"
                onClick={() => setIsOpen(true)}
                className="md:hidden pointer-events-auto px-2.5 py-1.5 rounded-full bg-slate-900/90 text-white text-[11px] font-semibold shadow-lg border border-emerald-400/30 backdrop-blur-md animate-in fade-in slide-in-from-right-3 duration-200 whitespace-nowrap"
              >
                {strings.whisperQuestion}
              </button>
            )}

            {/* Desktop subtle hover pill (absolute so it takes zero hit-box space when hidden) */}
            <span className="hidden md:inline-flex pointer-events-none absolute right-full mr-2 opacity-0 translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-200 px-2.5 py-1 rounded-full bg-slate-900/95 text-white text-[11px] font-semibold shadow-lg border border-emerald-400/35 whitespace-nowrap">
              {strings.floatingTitle}
            </span>

            {/* Non-intrusive proactive friction / GPS bubble */}
            {activeFrictionHint && !isOpen && (
              <div className="pointer-events-auto absolute right-full mr-2.5 bottom-0 w-64 rounded-2xl bg-slate-900/95 border border-emerald-400/45 p-3 shadow-2xl text-white backdrop-blur-md animate-in fade-in slide-in-from-right-3 duration-200">
                <div className="flex items-start justify-between gap-2 mb-1">
                  <p className="text-[11px] font-bold text-emerald-300 leading-tight">
                    {activeFrictionHint.title}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveFrictionHint(null)}
                    className="text-slate-400 hover:text-white p-0.5"
                    aria-label={strings.closeTipLabel}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
                <p className="text-[10.5px] text-slate-200 leading-relaxed mb-2">
                  {activeFrictionHint.message}
                </p>
                <div className="flex items-center gap-1.5">
                  {activeFrictionHint.gpsTourId && onStartGpsTour ? (
                    <button
                      type="button"
                      onClick={() => {
                        onStartGpsTour(activeFrictionHint.gpsTourId!);
                        setActiveFrictionHint(null);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[10px] font-bold text-white"
                    >
                      <Compass className="w-3 h-3" />
                      {activeFrictionHint.ctaLabel || strings.gpsShortLabel}
                    </button>
                  ) : activeFrictionHint.suggestedPrompt ? (
                    <button
                      type="button"
                      onClick={() => {
                        setIsOpen(true);
                        void handleSendMessage(activeFrictionHint.suggestedPrompt!);
                        setActiveFrictionHint(null);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[10px] font-bold text-white"
                    >
                      {strings.viewAnswerLabel}
                    </button>
                  ) : null}
                </div>
              </div>
            )}

            <button
              type="button"
              data-guide-target="advisor-floating-tab"
              onClick={() => {
                if (justDraggedRef.current) return;
                setIsOpen(true);
                reportFrictionBeacon({
                  eventType: 'chat_open',
                  screen: copilotTelemetry.getSnapshot().activeTab || copilotTelemetry.getSnapshot().view,
                });
              }}
              onPointerDown={handleTabPointerDown}
              aria-label={strings.openAdvisorLabel}
              title={strings.dragTabHint}
            className={`pointer-events-auto w-[38px] md:w-[40px] min-h-[50px] md:py-2.5 pl-1.5 pr-1 flex flex-col items-center justify-center gap-1.5 rounded-l-2xl bg-slate-900/85 hover:bg-slate-900 backdrop-blur-md border border-r-0 border-emerald-400/40 text-white shadow-xl shadow-slate-950/40 transition-[opacity,transform,background-color] duration-300 touch-none cursor-pointer active:scale-95 ${
              isScrolling && !hasUnread
                ? 'opacity-40 translate-x-1.5 hover:opacity-95 hover:translate-x-0'
                : 'opacity-95 translate-x-0'
            }`}
          >
            <span className="w-1 h-3 rounded-full bg-slate-500/70" aria-hidden="true" />
            <div className="relative">
              <Bot className="h-4.5 w-4.5 text-emerald-300 transition-transform group-hover:scale-110" />
              <span
                className={`absolute -top-1 -right-1 h-2 w-2 rounded-full border border-slate-900 ${
                  hasUnread ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400'
                }`}
              />
            </div>
            <span className="hidden md:block text-[10px] font-bold tracking-wide text-emerald-100/95 [writing-mode:vertical-rl] rotate-180 select-none">
              {strings.floatingLabel}
            </span>
          </button>
        </div>
      )}

      {isOpen && (
        <>
          {/* Mobile backdrop overlay for native Bottom Sheet */}
          <div
            className="sm:hidden fixed inset-0 z-[99] bg-slate-950/45 backdrop-blur-[2px] animate-in fade-in duration-200"
            onClick={() => setIsOpen(false)}
          />

          <div
            style={sheetDragY > 0 ? { transform: `translateY(${sheetDragY}px)` } : undefined}
            className="fixed inset-x-0 bottom-0 sm:inset-auto sm:bottom-6 sm:right-6 z-[100] w-full sm:w-[430px] h-[84dvh] sm:h-[600px] sm:max-h-[88vh] bg-slate-900/95 backdrop-blur-xl border-t sm:border border-slate-700/70 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-bottom-5 duration-200 transition-transform"
          >
            {/* Mobile Swipe-Down Drag Handle */}
            <div
              onTouchStart={handleSheetTouchStart}
              onTouchMove={handleSheetTouchMove}
              onTouchEnd={handleSheetTouchEnd}
              className="sm:hidden w-full pt-2.5 pb-1 flex justify-center cursor-grab active:cursor-grabbing bg-slate-900/80 touch-none"
            >
              <div className="w-11 h-1.5 rounded-full bg-slate-600/80" />
            </div>

            {/* Header Bar */}
            <div className="px-4 sm:px-5 py-3 border-b border-slate-800 bg-slate-900/80 flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative shrink-0">
                  <div className="h-9 w-9 rounded-2xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                    {assignedAgent ? <UserCheck className="h-5 w-5" /> : <Bot className="h-5 w-5" />}
                  </div>
                  <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-400 border-2 border-slate-900" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-xs font-bold text-white tracking-tight truncate">
                      {assignedAgent ? assignedAgent : strings.headerTitle}
                    </h3>
                    <span className="text-[10px] px-1.5 py-0.2 rounded font-medium bg-emerald-500/20 text-emerald-300 shrink-0">
                      {assignedAgent ? 'Live' : '360°'}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-400 flex items-center gap-1 truncate">
                    {assignedAgent ? (
                      <span className="text-emerald-400 font-semibold">{strings.humanConnected}</span>
                    ) : requiresHuman ? (
                      <span className="text-amber-400 font-semibold flex items-center gap-1">
                        <AlertTriangle className="h-3 w-3 shrink-0" />
                        {strings.waitingForHuman}
                      </span>
                    ) : (
                      <span>{strings.headerSubtitle}</span>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {onStartGpsTour && (
                  <button
                    type="button"
                    onClick={() => {
                      const tourId = copilotTelemetry.inferRecommendedTourId();
                      onStartGpsTour(tourId);
                      if (typeof window !== 'undefined' && window.innerWidth < 768) {
                        setIsOpen(false);
                      }
                    }}
                    className="p-2 text-emerald-300 hover:text-emerald-200 rounded-lg hover:bg-slate-800 transition-colors"
                    title={strings.gpsHeaderTitle}
                  >
                    <Compass className="h-4 w-4" />
                  </button>
                )}
                {onNavigateAction && (
                  <button
                    type="button"
                    onClick={() => handleQuickActionClick({ label: strings.tipsHeaderTitle, action: 'open_tips' }, 'hdr', 0)}
                    className="p-2 text-amber-300 hover:text-amber-200 rounded-lg hover:bg-slate-800 transition-colors"
                    title={strings.tipsHeaderTitle}
                  >
                    <Lightbulb className="h-4 w-4" />
                  </button>
                )}
                {onOpenGuide && (
                  <button
                    type="button"
                    onClick={onOpenGuide}
                    className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
                    title={strings.guideHeaderTitle}
                  >
                    <HelpCircle className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleRestart()}
                  className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
                  title={strings.newChatTitle}
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
                  title={strings.closeTitle}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {advisorMemory && (advisorMemory.interactionCount || 0) > 0 && (
              <div className="px-4 py-1.5 bg-emerald-950/50 border-b border-emerald-500/20 flex items-center justify-between gap-2 text-[10px] text-emerald-200">
                <div className="flex items-center gap-1.5 min-w-0 truncate">
                  <Brain className="h-3 w-3 text-emerald-400 shrink-0" />
                  <span className="truncate">
                    {strings.memoryActiveLabel(advisorMemory.interactionCount || 0)}
                    {advisorMemory.preferredChannels && advisorMemory.preferredChannels.length > 0
                      ? ` · ${advisorMemory.preferredChannels.slice(0, 2).join(', ')}`
                      : ''}
                    {advisorMemory.businessSector ? ` · ${advisorMemory.businessSector}` : ''}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleClearMemory()}
                  className="inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-rose-300 transition-colors shrink-0"
                  title={strings.clearMemoryTitle}
                >
                  <Trash2 className="h-3 w-3" />
                  <span>{strings.clearMemoryTitle}</span>
                </button>
              </div>
            )}

            {/* Quick Suggestions Chips */}
            <div className="px-4 py-2 bg-slate-900/60 border-b border-slate-800/80 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {quickSuggestions.map((chip, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => void handleSendMessage(chip.prompt, undefined, chip.intentId)}
                  disabled={loading}
                  className="whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-medium bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700 border border-slate-700/80 transition-colors shrink-0 disabled:opacity-50"
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {/* Messages Area */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3.5" aria-live="polite">
              {messages.map((msg) => {
                const isUser = msg.senderRole === 'user';
                const isAgent = msg.senderRole === 'human_agent';
                const badges = !isUser && Array.isArray(msg.contextualBadges) ? msg.contextualBadges : [];
                const templates = !isUser && Array.isArray(msg.copyableTemplates) ? msg.copyableTemplates : [];
                const quickActions =
                  !isUser && Array.isArray(msg.suggestedQuickActions) ? msg.suggestedQuickActions : [];
                const msgLang = msg.replyLang || msg.targetLang || msg.detectedLang;
                const lockFromDomTranslator = isUser || Boolean(!isUser && msgLang);
                const showForeignLangTag = Boolean(msgLang && msgLang !== language);
                const msgRtl = isRtlLang(msg.showTranslated ? activeReplyLang : msgLang);
                const displayContent = msg.showOriginal && msg.originalContent
                  ? msg.originalContent
                  : msg.showTranslated && msg.translatedText
                  ? msg.translatedText
                  : msg.content;
                const canTranslate = !msg.id.startsWith('welcome_') && msg.content.trim().length > 4;
                const isFeedbackEligible =
                  !isUser && !isAgent && !msg.id.startsWith('welcome_') && !msg.id.startsWith('err_') && !msg.id.startsWith('lang_');

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div className="flex items-center gap-1 text-[10px] text-slate-400 mb-1 px-1">
                      {isUser ? (
                        <>
                          <span>{strings.youLabel}</span>
                          <User className="h-3 w-3" />
                        </>
                      ) : isAgent ? (
                        <>
                          <UserCheck className="h-3 w-3 text-emerald-400" />
                          <span className="text-emerald-400 font-bold">
                            {msg.agentName || strings.agentFallback}
                          </span>
                        </>
                      ) : (
                        <>
                          <Bot className="h-3 w-3 text-teal-400" />
                          <span className="text-teal-400 font-semibold">{strings.botLabel}</span>
                        </>
                      )}
                      <span>
                        • {new Date(msg.createdAt).toLocaleTimeString(getLanguageMeta(language).locale, { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      {showForeignLangTag && msgLang && (
                        <span
                          data-no-translate="true"
                          className="inline-flex items-center gap-0.5 ml-1 px-1.5 py-0.2 rounded bg-slate-800 border border-slate-700 text-[9px] text-emerald-300 font-mono"
                        >
                          <Globe className="w-2.5 h-2.5" />
                          {msgLang}
                        </span>
                      )}
                    </div>

                    <div
                      data-no-translate={lockFromDomTranslator ? 'true' : undefined}
                      dir={msgRtl ? 'rtl' : 'ltr'}
                      className={`max-w-[90%] p-3.5 rounded-2xl text-xs sm:text-[13px] leading-relaxed space-y-2.5 ${
                        isUser
                          ? 'bg-emerald-600 text-white rounded-tr-none shadow-md shadow-emerald-950/40'
                          : isAgent
                          ? 'bg-slate-800 text-slate-100 border border-emerald-500/30 rounded-tl-none shadow-md'
                          : 'bg-slate-800/90 text-slate-200 border border-slate-700/80 rounded-tl-none'
                      }`}
                    >
                      {badges.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {badges.map((badge, bIdx) => (
                            <span
                              key={`${msg.id}_b_${bIdx}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/30 text-[10px] font-bold text-amber-300"
                            >
                              {badge.includes('Nouveauté') ? (
                                <Sparkles className="w-2.5 h-2.5 text-emerald-300 shrink-0" />
                              ) : (
                                <Clock className="w-2.5 h-2.5 text-amber-300 shrink-0" />
                              )}
                              <span>{badge}</span>
                            </span>
                          ))}
                        </div>
                      )}

                      {isSafeAttachmentUrl(msg.attachmentUrl) && msg.attachmentUrl && (
                        <a
                          href={msg.attachmentUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block overflow-hidden rounded-xl border border-white/15 bg-slate-950/40"
                        >
                          <img
                            src={msg.attachmentUrl}
                            alt={strings.attachmentAlt}
                            className="max-h-44 w-full object-cover hover:opacity-90 transition-opacity"
                            loading="lazy"
                          />
                        </a>
                      )}

                      <p className="whitespace-pre-wrap">{renderFormattedMessageText(displayContent)}</p>

                      {msg.retryPayload && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => handleRetryErrorMessage(msg)}
                            disabled={loading}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-[11px] font-bold text-white shadow-sm transition-colors"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>{strings.retryLabel}</span>
                          </button>
                        </div>
                      )}

                      {isAgent && msg.originalContent && (
                        <div className="flex items-center justify-between gap-2 text-[10px] text-emerald-300/90 bg-emerald-950/40 border border-emerald-500/20 rounded-lg px-2 py-1">
                          <span>{strings.autoTranslatedLabel}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setMessages((prev) =>
                                prev.map((m) => (m.id === msg.id ? { ...m, showOriginal: !m.showOriginal } : m))
                              )
                            }
                            className="underline hover:text-white font-semibold"
                          >
                            {msg.showOriginal ? strings.autoTranslatedLabel : strings.viewOriginal}
                          </button>
                        </div>
                      )}

                      {(canTranslate || isFeedbackEligible || (!isUser && typeof window !== 'undefined' && 'speechSynthesis' in window)) && (
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <div className="flex items-center gap-1.5">
                            {isFeedbackEligible && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleSendFeedback(msg, 'up')}
                                  className={`p-1 rounded-md transition-colors ${
                                    msg.feedback === 'up'
                                      ? 'bg-emerald-500/25 text-emerald-300'
                                      : 'text-slate-400 hover:text-emerald-300 hover:bg-slate-700/60'
                                  }`}
                                  title={strings.feedbackHelpful}
                                  aria-label={strings.feedbackHelpful}
                                >
                                  <ThumbsUp className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleSendFeedback(msg, 'down')}
                                  className={`p-1 rounded-md transition-colors ${
                                    msg.feedback === 'down'
                                      ? 'bg-rose-500/25 text-rose-300'
                                      : 'text-slate-400 hover:text-rose-300 hover:bg-slate-700/60'
                                  }`}
                                  title={strings.feedbackUnhelpful}
                                  aria-label={strings.feedbackUnhelpful}
                                >
                                  <ThumbsDown className="w-3 h-3" />
                                </button>
                                {msg.feedback && (
                                  <span className="text-[10px] text-emerald-300/90 font-medium">
                                    {strings.feedbackThanks}
                                  </span>
                                )}
                              </>
                            )}
                            {!isUser && typeof window !== 'undefined' && 'speechSynthesis' in window && !msg.id.startsWith('err_') && (
                              <button
                                type="button"
                                onClick={() => handleToggleReadAloud(msg, displayContent, msg.showTranslated ? activeReplyLang : msgLang)}
                                className={`p-1 rounded-md transition-colors ${
                                  speakingMsgId === msg.id
                                    ? 'bg-emerald-500/25 text-emerald-300'
                                    : 'text-slate-400 hover:text-emerald-300 hover:bg-slate-700/60'
                                }`}
                                title={speakingMsgId === msg.id ? strings.readAloudStop : strings.readAloudStart}
                                aria-label={speakingMsgId === msg.id ? strings.readAloudStop : strings.readAloudStart}
                              >
                                {speakingMsgId === msg.id ? (
                                  <VolumeX className="w-3 h-3" />
                                ) : (
                                  <Volume2 className="w-3 h-3" />
                                )}
                              </button>
                            )}
                          </div>
                          {canTranslate && (
                            <button
                              type="button"
                              onClick={() => void handleToggleTranslateMessage(msg)}
                              disabled={translatingMsgId === msg.id}
                              className={`inline-flex items-center gap-1 text-[10px] font-semibold transition-colors disabled:opacity-50 ${
                                isUser
                                  ? 'text-emerald-100/80 hover:text-white'
                                  : 'text-slate-400 hover:text-emerald-300'
                              }`}
                            >
                              <Languages className="w-3 h-3" />
                              <span>
                                {translatingMsgId === msg.id
                                  ? '…'
                                  : msg.showTranslated
                                  ? strings.showOriginalBtn
                                  : strings.translateBtn}
                              </span>
                            </button>
                          )}
                        </div>
                      )}

                      {templates.length > 0 && (
                        <div className="space-y-2 pt-1">
                          {templates.map((tpl) => {
                            const copyKey = `tpl_${msg.id}_${tpl.id}`;
                            const isCopied = copiedKey === copyKey;
                            return (
                              <div
                                key={tpl.id}
                                className="rounded-xl bg-slate-950/80 border border-slate-700/80 p-2.5 space-y-2"
                              >
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-300">
                                      {strings.templateBadge}
                                    </span>
                                    {tpl.badge && (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-semibold">
                                        {tpl.badge}
                                      </span>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => void handleCopySnippet(copyKey, tpl.text)}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors shrink-0 ${
                                      isCopied
                                        ? 'bg-emerald-500 text-white'
                                        : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                    }`}
                                  >
                                    {isCopied ? (
                                      <>
                                        <Check className="w-3 h-3" />
                                        {strings.copiedLabel}
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3 h-3" />
                                        {strings.copyLabel}
                                      </>
                                    )}
                                  </button>
                                </div>
                                <div className="text-[11px] font-semibold text-slate-300">{tpl.title}</div>
                                <p className="text-[11px] text-slate-200 whitespace-pre-line leading-relaxed select-all bg-slate-900/70 rounded-lg p-2 border border-slate-800">
                                  {tpl.text}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {quickActions.length > 0 && (
                      <div
                        data-no-translate={msg.replyLang ? 'true' : undefined}
                        className="max-w-[90%] flex flex-wrap items-center gap-1.5 mt-1.5 px-0.5"
                      >
                        {quickActions.map((act, aIdx) => {
                          const actKey = `act_${msg.id}_${aIdx}`;
                          const isActCopied = copiedKey === actKey;
                          const isPrimary = act.variant === 'primary';
                          const isCopyBtn = Boolean(act.copyText) || act.variant === 'copy';

                          return (
                            <button
                              key={actKey}
                              type="button"
                              disabled={loading}
                              onClick={() => handleQuickActionClick(act, msg.id, aIdx)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition-all active:scale-95 disabled:opacity-50 ${
                                isPrimary
                                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs shadow-emerald-950/60'
                                  : isCopyBtn
                                  ? 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/35'
                                  : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
                              }`}
                            >
                              {isCopyBtn ? (
                                isActCopied ? (
                                  <Check className="w-3 h-3 text-emerald-300 shrink-0" />
                                ) : (
                                  <Copy className="w-3 h-3 shrink-0" />
                                )
                              ) : act.action === 'open_tips' || act.action === 'open_admin_tips' ? (
                                <Lightbulb className="w-3 h-3 shrink-0" />
                              ) : null}
                              <span>{isActCopied ? strings.copiedLabel : act.label}</span>
                              {!isCopyBtn && NAVIGATION_ACTIONS.has(act.action) && (
                                <ArrowRight className="w-3 h-3 shrink-0 opacity-85" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              {loading && (
                <div className="flex items-center gap-2 p-3 rounded-2xl bg-slate-800/50 border border-slate-800 max-w-[260px] text-xs text-slate-300 animate-pulse">
                  <Sparkles className="h-3.5 w-3.5 text-emerald-400 animate-spin shrink-0" />
                  <span className="truncate">{strings.thinkingFast(activeLangMeta.label)}</span>
                </div>
              )}
              {remoteTyping && !loading && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-emerald-950/40 border border-emerald-500/30 max-w-[220px] text-[11px] text-emerald-300">
                  <UserCheck className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{strings.typingIndicator}</span>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Live Language Pill + Dual-Chip Code-Switching + Override Bar & Slash Hint */}
            <div className="px-3 py-1.5 bg-slate-900/95 border-t border-slate-800/80 flex items-center justify-between gap-2 text-[10px]">
              <div className="flex items-center gap-1 min-w-0 flex-wrap">
                {detectedLive && replyLangOverride === 'auto' ? (
                  <>
                    <span
                      data-no-translate="true"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 font-semibold truncate"
                    >
                      {strings.detectedReplyIn(detectedLive.flag, detectedLive.label)}
                    </span>
                    {detectedLive.codeSwitched &&
                      detectedLive.lang.split('-')[0] !== String(language || 'fr').split('-')[0] && (
                        <button
                          type="button"
                          onClick={() => setReplyLangOverride(language as typeof replyLangOverride)}
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 font-semibold"
                        >
                          {getFastLangMeta(language).flag} {String(language || 'fr').toUpperCase()}
                        </button>
                      )}
                  </>
                ) : (
                  <span className="text-slate-400 truncate">{strings.slashHint}</span>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <Globe className="w-3 h-3 text-slate-400" />
                <select
                  aria-label={strings.replyLangAria}
                  value={replyLangOverride}
                  onChange={(e) => setReplyLangOverride(e.target.value as typeof replyLangOverride)}
                  className="bg-slate-800 border border-slate-700 rounded-md px-1.5 py-0.5 text-[10px] font-bold text-slate-200 focus:outline-none focus:border-emerald-500"
                >
                  {REPLY_LANG_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.value === 'auto' ? strings.autoLangLabel : opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Screenshot Preview & Caption Bar (Confirm before upload/send) */}
            {pendingShot && (
              <div className="px-3 py-2.5 bg-slate-800/95 border-t border-emerald-500/30 flex items-center gap-2.5">
                <img
                  src={pendingShot.previewUrl}
                  alt={strings.previewShotTitle}
                  className="h-12 w-12 rounded-xl object-cover border border-slate-600 shrink-0"
                />
                <div className="flex-1 min-w-0 space-y-1">
                  <p className="text-[10px] font-bold text-emerald-300 truncate">{strings.previewShotTitle}</p>
                  <input
                    type="text"
                    value={pendingShot.caption}
                    onChange={(e) => setPendingShot((p) => (p ? { ...p, caption: e.target.value } : null))}
                    placeholder={strings.sendWithNotePlaceholder}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-white placeholder-slate-400 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="flex flex-col gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={uploadingShot}
                    onClick={() => void handleConfirmPendingShot()}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-[10px] font-bold text-white"
                  >
                    {uploadingShot ? '…' : strings.confirmSendShot}
                  </button>
                  <button
                    type="button"
                    disabled={uploadingShot}
                    onClick={handleCancelPendingShot}
                    className="px-2.5 py-0.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-[10px] text-slate-200"
                  >
                    {strings.cancelShot}
                  </button>
                </div>
              </div>
            )}

            {/* Input Bar (RTL-aware auto-expanding textarea) */}
            <div className="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-slate-900/90 border-t border-slate-800/60 flex items-end gap-1.5">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleScreenshotSelected(e.target.files?.[0])}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadingShot || loading}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-300 hover:text-white transition-colors shrink-0"
                title={strings.attachTitle}
              >
                <Paperclip className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleToggleVoiceInput}
                disabled={loading}
                className={`p-2 rounded-xl transition-colors shrink-0 ${
                  isListeningVoice
                    ? 'bg-rose-600 text-white animate-pulse'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white'
                }`}
                title={isListeningVoice ? strings.micStop : strings.micStart}
              >
                {isListeningVoice ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
              <textarea
                ref={inputRef}
                rows={1}
                dir={isRtlLang(detectedLive?.lang || (replyLangOverride !== 'auto' ? replyLangOverride : language)) ? 'rtl' : 'ltr'}
                placeholder={strings.placeholder}
                value={inputMessage}
                onChange={(e) => {
                  setInputMessage(e.target.value);
                  emitUserTyping();
                  e.target.style.height = 'auto';
                  e.target.style.height = `${Math.min(e.target.scrollHeight, 108)}px`;
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSendMessage();
                  }
                }}
                disabled={loading}
                className="flex-1 min-w-0 resize-none max-h-[108px] bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-emerald-500 disabled:opacity-50 leading-relaxed"
              />
              <button
                type="button"
                onClick={() => void handleSendMessage()}
                disabled={!inputMessage.trim() || loading}
                className="p-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white transition-all shadow-md shadow-emerald-950 active:scale-95 shrink-0"
                title={strings.sendTitle}
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
          </div>
        </>
      )}
    </>
  );
}
