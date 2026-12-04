import { useState, useEffect, useRef, useCallback } from 'react';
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
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { playHumanHandoffChime, playMessageSentChime } from '../lib/advisorAudioChime.ts';

export interface AdvisorChatWidgetProps {
  userRole?: string;
  userName?: string;
  userId?: string;
  onOpenGuide?: () => void;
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
  onOpenGuide,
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

  // Mobile creative UX states: scroll-aware opacity, draggable vertical edge position, swipe-down close
  const [isScrolling, setIsScrolling] = useState(false);
  const [showEphemeralHint, setShowEphemeralHint] = useState(false);
  const [edgeTopPercent, setEdgeTopPercent] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem('whatsads_advisor_tab_top'));
      if (Number.isFinite(saved) && saved >= 24 && saved <= 80) return saved;
    } catch {}
    return 72;
  });
  const [sheetDragY, setSheetDragY] = useState(0);

  const visitorIdRef = useRef<string>(getOrCreateVisitorId());
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollTimerRef = useRef<number | null>(null);
  const tabTouchRef = useRef<{ startY: number; startTop: number; moved: boolean } | null>(null);
  const sheetTouchStartYRef = useRef<number | null>(null);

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

  const quickSuggestions = isAdmin
    ? [
        'Politique anti-monopole & clôture auto',
        'Expliquer TikTok UGC à mon équipe',
        'Différence TikTok vs YouTube',
        'Comment l’éditeur épingle le commentaire ?',
        'Comment fonctionne ce chat interne ?',
      ]
    : isAdvertiser
    ? [
        'Politique anti-monopole & clôture auto',
        'Comment marche le Brief Créateur TikTok ?',
        'À quoi sert le 1er commentaire épinglé ?',
        'Combien coûte 1 000 vues ?',
        'Différence TikTok vs YouTube',
        'Parler à un conseiller humain',
      ]
    : isPublisher
    ? [
        'Politique anti-monopole & clôture auto',
        'Comment publier une annonce TikTok ?',
        'Comment épingler le 1er commentaire ?',
        'Comment fonctionne le guide étape par étape ?',
        'Quel est le seuil de retrait ?',
        'Parler à un conseiller humain',
      ]
    : isAgency
    ? [
        'Politique anti-monopole & clôture auto',
        'Comment gérer TikTok UGC pour mes clients ?',
        'Comment gérer mes clients ?',
        'Tarifs agence 1 000 vues min',
        'Parler à un conseiller humain',
      ]
    : [
        'Comment fonctionne WhatsAds ?',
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
    }>('/api/v1/advisor/my-session', {
      headers: { 'X-WhatsAds-Visitor-Id': visitorIdRef.current },
    })
      .then((res) => {
        if (res?.visitorId && /^visitor_/.test(res.visitorId)) {
          visitorIdRef.current = res.visitorId;
          try {
            window.localStorage.setItem('whatsads_advisor_visitor_id', res.visitorId);
          } catch {}
        }
        if (res?.messages && res.messages.length > 0) {
          setMessages(res.messages);
          setTicketId(res.ticketId);
          setRequiresHuman(res.requiresHuman);
          setAssignedAgent(res.isAssignedToHuman ? 'Responsable WhatsAds' : null);
        } else {
          const welcome: ChatMessage = {
            id: 'welcome_init',
            senderRole: 'advisor',
            content:
              `👋 Bonjour ${userName} ! Je suis votre conseiller intégré officiel WhatsAds (100 % interne, sans API externe).\n\n` +
              (isAdmin
                ? "Mode Supervision Équipe & Partenaires prêt : demandez-moi de détailler le mécanisme TikTok Relais/UGC, les commentaires épinglés, YouTube Power-Boost ou la grille tarifaire."
                : isAdvertiser
                ? "Je vous accompagne pour lancer vos campagnes (WhatsApp, TikTok Relais/Brief UGC, YouTube Power-Boost...) dès 1 000 vues en CPV/CPM."
                : isPublisher
                ? "Je vous guide pas à pas pour publier vos missions (WhatsApp, TikTok 1er commentaire, YouTube...), soumettre vos preuves et retirer vos gains."
                : isAgency
                ? "Je vous assiste pour piloter vos comptes clients, valider les brouillons UGC 24h et partager des rapports certifiés."
                : "Je suis à votre disposition pour vous orienter et répondre à toutes vos questions sur la plateforme.") +
              "\n\nComment puis-je vous aider aujourd'hui ?",
            createdAt: new Date().toISOString(),
            agentName: 'Conseiller WhatsAds',
          };
          setMessages([welcome]);
        }
      })
      .catch(() => {});
  }, [userId, userRole, userName, isAdvertiser, isPublisher, isAgency, isAdmin]);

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
      }>('/api/v1/advisor/chat', {
        method: 'POST',
        headers: { 'X-WhatsAds-Visitor-Id': visitorIdRef.current },
        body: { message: text, ticketId },
      });

      if (res) {
        if (res.ticketId) setTicketId(res.ticketId);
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
    };
    setMessages([welcome]);
  };

  // Draggable right-edge tab handlers for mobile public / auth screens
  const handleTabTouchStart = (e: React.TouchEvent<HTMLButtonElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    tabTouchRef.current = {
      startY: touch.clientY,
      startTop: edgeTopPercent,
      moved: false,
    };
  };

  const handleTabTouchMove = (e: React.TouchEvent<HTMLButtonElement>) => {
    const state = tabTouchRef.current;
    const touch = e.touches[0];
    if (!state || !touch) return;
    const deltaY = touch.clientY - state.startY;
    if (Math.abs(deltaY) > 8) {
      state.moved = true;
      const vh = window.innerHeight || 700;
      const nextPercent = Math.max(24, Math.min(80, state.startTop + (deltaY / vh) * 100));
      setEdgeTopPercent(nextPercent);
    }
  };

  const handleTabTouchEnd = () => {
    const state = tabTouchRef.current;
    tabTouchRef.current = null;
    if (!state) return;
    if (state.moved) {
      try {
        window.localStorage.setItem('whatsads_advisor_tab_top', String(Math.round(edgeTopPercent)));
      } catch {}
    } else {
      setIsOpen(true);
    }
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
        <>
          {/* DESKTOP LAUNCHER (>= md): Classic clean pill button */}
          <button
            type="button"
            onClick={() => setIsOpen(true)}
            className="hidden md:flex fixed bottom-5 right-5 z-[90] items-center gap-2.5 px-4 py-3 rounded-full bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-500 hover:from-emerald-500 hover:to-teal-400 text-white shadow-2xl shadow-emerald-950/80 border border-emerald-400/30 transition-all duration-300 hover:scale-105 active:scale-95 group"
            title="Ouvrir le Conseiller WhatsAds"
          >
            <div className="relative">
              <Bot className="h-5 w-5 transition-transform group-hover:rotate-12" />
              <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-emerald-400 border-2 border-slate-950" />
            </div>
            <span className="text-xs font-bold tracking-tight">Conseiller WhatsAds</span>
            {hasUnread && (
              <span className="h-2.5 w-2.5 rounded-full bg-amber-400 animate-pulse" />
            )}
          </button>

          {/* MOBILE VISITOR/AUTH LAUNCHER (< md when not inside dashboard): Translucent Draggable Edge Tab */}
          {!hideMobileFloating && (
            <div
              className="md:hidden fixed right-0 z-[85] flex items-center gap-2 -translate-y-1/2 select-none"
              style={{ top: `${edgeTopPercent}%` }}
            >
              {showEphemeralHint && !isScrolling && (
                <button
                  type="button"
                  onClick={() => setIsOpen(true)}
                  className="px-2.5 py-1.5 rounded-full bg-slate-900/90 text-white text-[11px] font-semibold shadow-lg border border-emerald-400/30 backdrop-blur-md animate-in fade-in slide-in-from-right-3 duration-200 whitespace-nowrap"
                >
                  Une question ?
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  if (!tabTouchRef.current?.moved) setIsOpen(true);
                }}
                onTouchStart={handleTabTouchStart}
                onTouchMove={handleTabTouchMove}
                onTouchEnd={handleTabTouchEnd}
                aria-label="Ouvrir le Conseiller WhatsAds"
                title="Conseiller WhatsAds (glisser pour déplacer)"
                className={`w-[38px] min-h-[50px] pl-1.5 pr-1 flex flex-col items-center justify-center gap-1 rounded-l-2xl bg-slate-900/80 backdrop-blur-md border border-r-0 border-emerald-400/40 text-white shadow-lg shadow-slate-950/35 transition-[opacity,transform] duration-300 touch-none active:scale-95 ${
                  isScrolling && !hasUnread ? 'opacity-35 translate-x-1.5' : 'opacity-95 translate-x-0'
                }`}
              >
                <span className="w-1 h-3 rounded-full bg-slate-500/70" aria-hidden="true" />
                <div className="relative">
                  <Bot className="h-4.5 w-4.5 text-emerald-300" />
                  <span
                    className={`absolute -top-1 -right-1 h-2 w-2 rounded-full border border-slate-900 ${
                      hasUnread ? 'bg-amber-400' : 'bg-emerald-400'
                    }`}
                  />
                </div>
              </button>
            </div>
          )}
        </>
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
            className="fixed inset-x-0 bottom-0 sm:inset-auto sm:bottom-6 sm:right-6 z-[100] w-full sm:w-[420px] h-[84dvh] sm:h-[580px] sm:max-h-[88vh] bg-slate-900/95 backdrop-blur-xl border-t sm:border border-slate-700/70 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-bottom-5 duration-200 transition-transform"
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
                      <span>En ligne • Moteur interne 24/7 (sans API externe)</span>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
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
                  title="Recommencer"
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
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {messages.map((msg) => {
                const isUser = msg.senderRole === 'user';
                const isAgent = msg.senderRole === 'human_agent';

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
                      <span>• {new Date(msg.createdAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span>
                    </div>

                    <div
                      className={`max-w-[85%] p-3.5 rounded-2xl text-xs sm:text-[13px] leading-relaxed ${
                        isUser
                          ? 'bg-emerald-600 text-white rounded-tr-none shadow-md shadow-emerald-950/40'
                          : isAgent
                          ? 'bg-slate-800 text-slate-100 border border-emerald-500/30 rounded-tl-none shadow-md'
                          : 'bg-slate-800/90 text-slate-200 border border-slate-700/80 rounded-tl-none'
                      }`}
                    >
                      <p className="whitespace-pre-wrap">{msg.content}</p>
                    </div>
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
                type="text"
                placeholder="Posez votre question (tarif, règles, retrait...)"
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
