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
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { getLanguageMeta, type AppLanguage } from '../lib/i18n.ts';
import { playHumanHandoffChime, playMessageSentChime } from '../lib/advisorAudioChime.ts';

export interface AdvisorQuickAction {
  label: string;
  action: string;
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
  suggestedQuickActions?: AdvisorQuickAction[];
  copyableTemplates?: AdvisorCopyableTemplate[];
  contextualBadges?: string[];
  detectedLang?: string;
  replyLang?: string;
  targetLang?: string;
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
  'open_billing_guide',
  'open_agency_clients',
  'open_agency_spectators',
  'open_agency_invoices',
  'open_admin_settings',
  'open_admin_tips',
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
  check_blocker: 'Peux-tu vérifier si mon compte est bloqué ou a un problème ?',
  check_my_status: 'Où en est mon compte actuellement ?',
  call_human: 'Parler à un conseiller humain',
  satisfied: 'C’est clair, merci !',
};

function renderFormattedMessageText(text: string): ReactNode {
  const parts = String(text || '').split(/(\*\*[^*\n]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-bold text-white">
          {part.slice(2, -2)}
        </strong>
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
  isOpen: controlledOpen,
  onOpenChange,
  onUnreadChange,
  hideMobileFloating = false,
}: AdvisorChatWidgetProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;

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
  const [inputMessage, setInputMessage] = useState('');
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
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollTimerRef = useRef<number | null>(null);
  const tabDragRef = useRef<{ startY: number; startTop: number; moved: boolean } | null>(null);
  const justDraggedRef = useRef(false);
  const edgeTopRef = useRef(edgeTopPercent);
  const sheetTouchStartYRef = useRef<number | null>(null);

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
        { label: 'Ouvrir Astuces & Guides', action: 'open_tips', variant: 'primary' },
        { label: 'Astuces + modèles à copier', action: 'ask_tips_copy_kits', variant: 'secondary' },
        { label: 'Ouvrir Mes Audiences (/c/...)', action: 'open_publisher_contacts', variant: 'secondary' },
        { label: 'Seuil de retrait MoMo', action: 'view_payout', variant: 'secondary' },
      ];
    }
    if (isAgency) {
      return [
        { label: 'Ouvrir Studio Créa', action: 'open_ai_studio', variant: 'primary' },
        { label: 'Ouvrir Astuces Agence', action: 'open_tips', variant: 'secondary' },
        { label: 'Ouvrir Clients & Plafonds', action: 'open_agency_clients', variant: 'secondary' },
        { label: 'Kit Prospection & ROI', action: 'ask_tips_copy_kits', variant: 'secondary' },
      ];
    }
    if (isAdmin) {
      return [
        { label: 'Configurer Studio Créa Admin', action: 'open_admin_ai_studio', variant: 'primary' },
        { label: 'Ouvrir Studio Astuces Admin', action: 'open_admin_tips', variant: 'secondary' },
        { label: 'Politique Anti-Monopole', action: 'ask_anti_monopoly', variant: 'secondary' },
        { label: 'Tarifs & Minimum 1 000 vues', action: 'view_pricing', variant: 'secondary' },
      ];
    }
    return [
      { label: 'Ouvrir Studio Créa', action: 'open_ai_studio', variant: 'primary' },
      { label: 'Ouvrir Astuces & Guides', action: 'open_tips', variant: 'secondary' },
      { label: 'Lancer une campagne', action: 'open_builder', variant: 'secondary' },
      { label: 'Tarifs 1 000 vues min', action: 'view_pricing', variant: 'secondary' },
    ];
  }, [isPublisher, isAgency, isAdmin]);

  const quickSuggestions = isAdmin
    ? [
        'Comment configurer les crédits & moteurs Studio Créa (Admin) ?',
        'Politique anti-monopole & clôture auto',
        'Astuces et modèles à copier',
        'Différence Local vs IA FLUX dans Studio Créa',
        'Comment fonctionne ce chat interne ?',
      ]
    : isAdvertiser
    ? [
        'Comment marche Studio Créa (Retouche Local vs IA, Vidéo, Catalogue) ?',
        'Crédits Studio Créa, filigrane & téléchargement 1×',
        'Astuces & modèles pour vendre plus',
        'Comment marche le Brief Créateur TikTok ?',
        'Combien coûte 1 000 vues ?',
        'Parler à un conseiller humain',
      ]
    : isPublisher
    ? [
        'Astuces pour booster mes vues WhatsApp',
        'Modèles à copier & règle du 3 pour 1',
        'Heures de forte audience & sonde /c/...',
        'Comment épingler le 1er commentaire ?',
        'Quel est le seuil de retrait ?',
        'Parler à un conseiller humain',
      ]
    : isAgency
    ? [
        'Comment utiliser Studio Créa pour nos marques clientes ?',
        'Astuces Agence, ROI & marque blanche',
        'Plafond budget_cap_minor & CAPI',
        'Crédits Studio Créa, packs & abonnements Pro',
        'Tarifs agence 1 000 vues min',
        'Parler à un conseiller humain',
      ]
    : [
        'Comment fonctionne WhatsAds et Studio Créa ?',
        'Bonnes pratiques & modèles à copier',
        'Politique anti-monopole & clôture auto',
        'Comment marchent les annonces TikTok ?',
        'Quels sont les tarifs officiels ?',
        'Parler à un conseiller humain',
      ];

  const appendUniqueMessage = useCallback((incoming: ChatMessage) => {
    setMessages((prev) => {
      if (prev.some((m) => m.id === incoming.id)) return prev;
      return [...prev, incoming];
    });
  }, []);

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
        setRequiresHuman(true);
        setAssignedAgent(agentName);
        if (data.message && typeof data.message === 'object') {
          appendUniqueMessage(data.message as ChatMessage);
        }
        if (!isOpen) setHasUnread(true);
        playHumanHandoffChime();
      } else if (eventType === 'advisor:agent_message') {
        const agentName = typeof data.agentName === 'string' ? data.agentName : 'Responsable WhatsAds';
        setRequiresHuman(true);
        setAssignedAgent(agentName);
        if (data.message && typeof data.message === 'object') {
          appendUniqueMessage(data.message as ChatMessage);
        } else if (typeof data.message === 'string') {
          appendUniqueMessage({
            id: `ag_${Date.now()}`,
            senderRole: 'human_agent',
            content: data.message,
            createdAt: typeof data.createdAt === 'string' ? data.createdAt : new Date().toISOString(),
            agentName,
          });
        }
        if (!isOpen) setHasUnread(true);
        playHumanHandoffChime();
      } else if (eventType === 'advisor:bot_resumed') {
        setRequiresHuman(false);
        setAssignedAgent(null);
        if (data.message && typeof data.message === 'object') {
          appendUniqueMessage(data.message as ChatMessage);
        }
        if (!isOpen) setHasUnread(true);
      }
    },
    [appendUniqueMessage, isOpen, ticketId]
  );

  // Load existing session on mount / role change
  useEffect(() => {
    apiRequest<{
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
    }>(`/api/v1/advisor/my-session?lang=${encodeURIComponent(language)}`, {
      headers: {
        'X-WhatsAds-Visitor-Id': visitorIdRef.current,
        'X-WhatsAds-Language': language,
      },
    })
      .then((res) => {
        if (res?.visitorId && /^visitor_/.test(res.visitorId)) {
          visitorIdRef.current = res.visitorId;
          try {
            window.localStorage.setItem('whatsads_advisor_visitor_id', res.visitorId);
          } catch {}
        }
        if (res?.advisorMemory) {
          setAdvisorMemory(res.advisorMemory);
        }
        if (res?.messages && res.messages.length > 0) {
          setMessages(res.messages);
          setTicketId(res.ticketId);
          setRequiresHuman(res.requiresHuman);
          setAssignedAgent(res.isAssignedToHuman ? 'Responsable WhatsAds' : null);
        } else {
          const hasMemory = Boolean(res?.advisorMemory && (res.advisorMemory.interactionCount || 0) > 0 && res.memorySummaryText);
          const memoryGreetingAddon = hasMemory
            ? `\n\n🧠 **Content de vous retrouver !** J'ai conservé en mémoire nos échanges précédents :\n${res?.memorySummaryText}`
            : '';
          const welcome: ChatMessage = {
            id: 'welcome_init',
            senderRole: 'advisor',
            content:
              `👋 Bonjour ${userName} ! Je suis votre conseiller officiel WhatsAds (doté d'une mémoire active de vos besoins).\n\n` +
              (isAdmin
                ? "Mode Supervision Équipe & Partenaires prêt : je maîtrise l'ensemble du back-office, Studio Créa (tarifs, routage Local/FLUX, crédits & quotas), le funnel, les 8 modèles de facturation, TikTok UGC, le grand livre et la conformité."
                : isAdvertiser
                ? "Je maîtrise tout WhatsAds et Studio Créa (création, retouche Local ou FLUX, mannequinat, catalogues QR, vidéo 2.5D/Wan 2.1, voix off) pour lancer vos campagnes sur 8 canaux dès 1 000 vues et suivre vos performances sous séquestre."
                : isPublisher
                ? "Je vous guide pas à pas sur toutes vos missions (WhatsApp, TikTok 1er commentaire, YouTube...), vos paliers, Community XP, preuves et retraits Mobile Money."
                : isAgency
                ? "Je vous assiste pour piloter vos comptes clients (`budget_cap_minor`), produire vos créas dans Studio Créa, valider les brouillons UGC 24h, prouver le ROI et partager des rapports certifiés."
                : "Je suis à votre disposition pour répondre à toutes vos questions sur la plateforme et notre atelier créatif Studio Créa.") +
              memoryGreetingAddon +
              "\n\nComment puis-je vous aider aujourd'hui ?",
            createdAt: new Date().toISOString(),
            agentName: 'Conseiller WhatsAds',
            suggestedQuickActions: buildWelcomeActions(),
          };
          setMessages([welcome]);
        }
      })
      .catch(() => {});
  }, [userId, userRole, userName, language, isAdvertiser, isPublisher, isAgency, isAdmin, buildWelcomeActions]);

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
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 2200);
    } catch {}
  }, []);

  const handleSendMessage = async (textToSend?: string) => {
    const text = String(textToSend || inputMessage).trim();
    if (!text || loading) return;

    const userMsg: ChatMessage = {
      id: 'usr_' + Date.now(),
      senderRole: 'user',
      content: text,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputMessage('');
    setLoading(true);
    playMessageSentChime();

    try {
      const res = await apiRequest<{
        ticketId: string;
        visitorId?: string;
        reply?: string;
        messages?: ChatMessage[];
        requiresHuman?: boolean;
        waitingForHuman?: boolean;
        suggestedQuickActions?: AdvisorQuickAction[];
        copyableTemplates?: AdvisorCopyableTemplate[];
        contextualBadges?: string[];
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
        body: { message: text, ticketId, siteLanguage: language },
      });

      if (res) {
        if (res.ticketId) setTicketId(res.ticketId);
        if (res.advisorMemory) setAdvisorMemory(res.advisorMemory);
        if (res.visitorId && /^visitor_/.test(res.visitorId)) {
          visitorIdRef.current = res.visitorId;
          try {
            window.localStorage.setItem('whatsads_advisor_visitor_id', res.visitorId);
          } catch {}
        }
        if (res.requiresHuman) setRequiresHuman(true);
        if (Array.isArray(res.messages) && res.messages.length > 0) {
          setMessages(res.messages);
        } else if (res.reply) {
          appendUniqueMessage({
            id: 'bot_' + Date.now(),
            senderRole: 'advisor',
            content: res.reply,
            createdAt: new Date().toISOString(),
            agentName: 'Conseiller WhatsAds',
            suggestedQuickActions: res.suggestedQuickActions,
            copyableTemplates: res.copyableTemplates,
            contextualBadges: res.contextualBadges,
          });
        }
      }
    } catch {
      const errorMsg: ChatMessage = {
        id: 'err_' + Date.now(),
        senderRole: 'advisor',
        content:
          "Désolé, une petite perturbation temporaire est survenue. Veuillez réessayer dans quelques instants.",
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setLoading(false);
    }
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

    const prompt = act.prompt || ACTION_TO_PROMPT[act.action] || act.label;
    if (prompt) {
      void handleSendMessage(prompt);
    }
  };

  const handleRestart = () => {
    setTicketId(null);
    setRequiresHuman(false);
    setAssignedAgent(null);
    const welcome: ChatMessage = {
      id: 'welcome_' + Date.now(),
      senderRole: 'advisor',
      content: `👋 Nouvelle discussion ouverte. Bonjour ${userName} ! Sur quel sujet puis-je vous orienter ?`,
      createdAt: new Date().toISOString(),
      agentName: 'Conseiller WhatsAds',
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
              Une question ?
            </button>
          )}

          {/* Desktop subtle hover pill (absolute so it takes zero hit-box space when hidden) */}
          <span className="hidden md:inline-flex pointer-events-none absolute right-full mr-2 opacity-0 translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-200 px-2.5 py-1 rounded-full bg-slate-900/95 text-white text-[11px] font-semibold shadow-lg border border-emerald-400/35 whitespace-nowrap">
            Conseiller WhatsAds
          </span>

          <button
            type="button"
            onClick={() => {
              if (justDraggedRef.current) return;
              setIsOpen(true);
            }}
            onPointerDown={handleTabPointerDown}
            aria-label="Ouvrir le Conseiller WhatsAds"
            title="Conseiller WhatsAds (glisser verticalement pour déplacer)"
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
              Conseiller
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
                      {assignedAgent ? assignedAgent : 'Conseiller WhatsAds'}
                    </h3>
                    <span className="text-[10px] px-1.5 py-0.2 rounded font-medium bg-emerald-500/20 text-emerald-300 shrink-0">
                      {assignedAgent ? 'Humain en direct' : 'Officiel'}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-400 flex items-center gap-1 truncate">
                    {assignedAgent ? (
                      <span className="text-emerald-400 font-semibold">Conseiller connecté avec vous</span>
                    ) : requiresHuman ? (
                      <span className="text-amber-400 font-semibold flex items-center gap-1">
                        <AlertTriangle className="h-3 w-3 shrink-0" />
                        Responsable alerté • En attente
                      </span>
                    ) : (
                      <span>En ligne • Conseiller &amp; Mémoire 24/7</span>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {onNavigateAction && (
                  <button
                    type="button"
                    onClick={() => handleQuickActionClick({ label: 'Astuces', action: 'open_tips' }, 'hdr', 0)}
                    className="p-2 text-amber-300 hover:text-amber-200 rounded-lg hover:bg-slate-800 transition-colors"
                    title="Ouvrir Astuces & Guides Pratiques"
                  >
                    <Lightbulb className="h-4 w-4" />
                  </button>
                )}
                {onOpenGuide && (
                  <button
                    type="button"
                    onClick={onOpenGuide}
                    className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
                    title="Revoir le guide d’accueil"
                  >
                    <HelpCircle className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleRestart}
                  className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
                  title="Nouvelle discussion"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
                  title="Fermer"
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
                    Mémoire active ({advisorMemory.interactionCount} échange{(advisorMemory.interactionCount || 0) > 1 ? 's' : ''})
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
                  title="Effacer la mémoire persistante"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Effacer</span>
                </button>
              </div>
            )}

            {/* Quick Suggestions Chips */}
            <div className="px-4 py-2 bg-slate-900/60 border-b border-slate-800/80 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {quickSuggestions.map((text, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSendMessage(text)}
                  disabled={loading}
                  className="whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-medium bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700 border border-slate-700/80 transition-colors shrink-0 disabled:opacity-50"
                >
                  {text}
                </button>
              ))}
            </div>

            {/* Messages Area */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
              {messages.map((msg) => {
                const isUser = msg.senderRole === 'user';
                const isAgent = msg.senderRole === 'human_agent';
                const badges = !isUser && Array.isArray(msg.contextualBadges) ? msg.contextualBadges : [];
                const templates = !isUser && Array.isArray(msg.copyableTemplates) ? msg.copyableTemplates : [];
                const quickActions =
                  !isUser && Array.isArray(msg.suggestedQuickActions) ? msg.suggestedQuickActions : [];
                const msgLang = msg.replyLang || msg.targetLang || msg.detectedLang;
                const lockFromDomTranslator =
                  isUser || Boolean(!isUser && msgLang);
                const showForeignLangTag = Boolean(msgLang && msgLang !== language);

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div className="flex items-center gap-1 text-[10px] text-slate-400 mb-1 px-1">
                      {isUser ? (
                        <>
                          <span>Vous</span>
                          <User className="h-3 w-3" />
                        </>
                      ) : isAgent ? (
                        <>
                          <UserCheck className="h-3 w-3 text-emerald-400" />
                          <span className="text-emerald-400 font-bold">
                            {msg.agentName || 'Responsable Support'}
                          </span>
                        </>
                      ) : (
                        <>
                          <Bot className="h-3 w-3 text-teal-400" />
                          <span className="text-teal-400 font-semibold">Conseiller WhatsAds (Interne)</span>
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

                      <p className="whitespace-pre-wrap">{renderFormattedMessageText(msg.content)}</p>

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
                                      Modèle prêt à copier-coller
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
                                        Copié !
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3 h-3" />
                                        Copier le texte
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
                              <span>{isActCopied ? 'Copié !' : act.label}</span>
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
                <div className="flex items-center gap-2 p-3 rounded-2xl bg-slate-800/50 border border-slate-800 max-w-[200px] text-xs text-slate-400 animate-pulse">
                  <Sparkles className="h-3.5 w-3.5 text-emerald-400 animate-spin" />
                  <span>Le conseiller formule sa réponse...</span>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Input Bar */}
            <div className="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-slate-900/90 border-t border-slate-800 flex items-center gap-2">
              <input
                ref={inputRef}
                type="text"
                placeholder="Posez votre question (astuces, tarif, règles, retrait...)"
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage();
                  }
                }}
                disabled={loading}
                className="flex-1 bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-emerald-500 disabled:opacity-50"
              />
              <button
                type="button"
                onClick={() => handleSendMessage()}
                disabled={!inputMessage.trim() || loading}
                className="p-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white transition-all shadow-md shadow-emerald-950 active:scale-95 shrink-0"
                title="Envoyer"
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
