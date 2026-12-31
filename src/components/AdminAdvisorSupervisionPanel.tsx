import { useState, useEffect, useRef, useCallback } from 'react';
import {
  MessageSquare,
  Bot,
  User,
  Send,
  Sparkles,
  FileText,
  Upload,
  Mic,
  Trash2,
  CheckCircle2,
  Volume2,
  RefreshCw,
  Search,
  AlertTriangle,
  UserCheck,
  FileSpreadsheet,
  FileAudio,
  Cloud,
  Download,
  Globe,
  Zap,
  XCircle,
  ThumbsUp,
  ThumbsDown,
  Languages,
} from 'lucide-react';
import { apiRequest, getAuthToken } from '../lib/api.ts';
import { getFastLangMeta } from '../lib/liveLangDetect.ts';
import { uploadMediaFile } from '../lib/mediaUpload.ts';
import { playHumanHandoffChime, playMessageSentChime } from '../lib/advisorAudioChime.ts';

interface ConversationSummary {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  userPhone: string | null;
  roleContext: string;
  status: string;
  requiresHuman: boolean;
  assignedAgentId: string | null;
  unreadAdmin: boolean;
  lastMessageSnippet: string;
  lastMessageSender: string;
  updatedAt: string;
  totalMessages: number;
  clientLang?: string;
}

interface ChatMessage {
  id: string;
  senderRole: 'user' | 'advisor' | 'human_agent';
  content: string;
  createdAt: string;
  agentName?: string;
  attachmentUrl?: string;
  detectedLang?: string;
  replyLang?: string;
  translatedForAdmin?: string;
  originalContent?: string;
  targetLang?: string;
}

function isSafeMediaUrl(url?: string): boolean {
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

interface KnowledgeDoc {
  id: string;
  title: string;
  content: string;
  tags?: string;
  doc_type: string;
  source_filename?: string;
  file_url?: string | null;
  created_at: string;
  updated_at: string;
}

export function AdminAdvisorSupervisionPanel() {
  const [activeTab, setActiveTab] = useState<'chats' | 'knowledge'>('chats');
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [selectedChatMessages, setSelectedChatMessages] = useState<ChatMessage[]>([]);
  const [selectedChatDetails, setSelectedChatDetails] = useState<ConversationSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [searchFilter, setSearchFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'urgent' | 'in_progress'>('all');
  const [langFilter, setLangFilter] = useState<string>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [userTypingChatId, setUserTypingChatId] = useState<string | null>(null);
  const [translatingFaq, setTranslatingFaq] = useState<number | null>(null);

  // Knowledge state
  const [knowledgeList, setKnowledgeList] = useState<KnowledgeDoc[]>([]);
  const [knowledgeTitle, setKnowledgeTitle] = useState('');
  const [knowledgeContent, setKnowledgeContent] = useState('');
  const [knowledgeTags, setKnowledgeTags] = useState('');
  const [knowledgeDocType, setKnowledgeDocType] = useState<
    'text' | 'file_pdf' | 'file_word' | 'file_excel' | 'audio_note'
  >('text');
  const [uploadFileName, setUploadFileName] = useState('');
  const [audioFileUrl, setAudioFileUrl] = useState<string | null>(null);
  const [audioSavedPercent, setAudioSavedPercent] = useState<number>(0);
  const [docFileUrl, setDocFileUrl] = useState<string | null>(null);
  const [docSizeBytes, setDocSizeBytes] = useState<number>(0);
  const [docHeavyCloudflare, setDocHeavyCloudflare] = useState<boolean>(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isParsingFile, setIsParsingFile] = useState(false);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [insights, setInsights] = useState<{
    frictionByScreen: Array<{ screen: string; count: number; errors: number; rageClicks: number; gpsStarts: number }>;
    unansweredQuestions: Array<{ question: string; role: string; screen: string; at: string }>;
    totalEventsTracked: number;
    feedbackUp?: number;
    feedbackDown?: number;
  } | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [cacheStats, setCacheStats] = useState<{
    contextHits: number;
    inbox304: number;
    session304: number;
    skeletonHits: number;
    kbHits?: number;
    intentHits?: number;
    translatorHealth?: Array<{ provider: string; failures: number; open: boolean }>;
  } | null>(null);
  const [isRecording, setIsRecording] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const knowledgeFormRef = useRef<HTMLDivElement>(null);
  const knowledgeContentRef = useRef<HTMLTextAreaElement>(null);
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const listEtagRef = useRef<string | null>(null);
  const detailEtagsRef = useRef<Record<string, string>>({});
  const adminTypingTimerRef = useRef<number | null>(null);
  const lastAdminTypingEmitRef = useRef(0);

  const loadChatDetail = useCallback(async (id: string, force = false) => {
    setSelectedChatId(id);
    try {
      const token = getAuthToken();
      const headers: Record<string, string> = { 'X-Requested-With': 'WhatsAds-SPA' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const cachedEtag = !force ? detailEtagsRef.current[id] : undefined;
      if (cachedEtag) headers['If-None-Match'] = cachedEtag;

      const resp = await fetch(`/api/v1/advisor/admin/conversation/${encodeURIComponent(id)}`, {
        method: 'GET',
        headers,
        credentials: 'include',
      });
      if (resp.status === 304) return;
      if (!resp.ok) {
        const errData = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || `HTTP ${resp.status}`);
      }
      const nextEtag = resp.headers.get('etag');
      if (nextEtag) detailEtagsRef.current[id] = nextEtag;
      const res = (await resp.json()) as {
        conversation: {
          id: string;
          userId: string;
          userName: string;
          userEmail: string;
          userPhone: string | null;
          roleContext: string;
          status: string;
          requiresHuman: boolean;
          assignedAgentId: string | null;
          clientLang?: string;
          messages: ChatMessage[];
          updatedAt: string;
        };
      };

      if (res?.conversation) {
        setSelectedChatMessages(res.conversation.messages || []);
        setSelectedChatDetails({
          id: res.conversation.id,
          userId: res.conversation.userId,
          userName: res.conversation.userName,
          userEmail: res.conversation.userEmail,
          userPhone: res.conversation.userPhone,
          roleContext: res.conversation.roleContext,
          status: res.conversation.status,
          requiresHuman: res.conversation.requiresHuman,
          assignedAgentId: res.conversation.assignedAgentId,
          unreadAdmin: false,
          lastMessageSnippet: '',
          lastMessageSender: '',
          updatedAt: res.conversation.updatedAt,
          totalMessages: res.conversation.messages?.length || 0,
          clientLang: res.conversation.clientLang,
        });

        setConversations((prev) =>
          prev.map((c) => (c.id === id ? { ...c, unreadAdmin: false } : c))
        );
      }
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Impossible de charger la conversation.');
    }
  }, []);

  const fetchCacheStats = useCallback(async () => {
    try {
      const res = await apiRequest<{
        contextHits: number;
        inbox304: number;
        session304: number;
        skeletonHits: number;
        kbHits?: number;
        intentHits?: number;
        translatorHealth?: Array<{ provider: string; failures: number; open: boolean }>;
      }>('/api/v1/advisor/admin/cache-stats');
      if (res) setCacheStats(res);
    } catch {}
  }, []);

  const fetchInsights = useCallback(async () => {
    try {
      const res = await apiRequest<{
        frictionByScreen: Array<{ screen: string; count: number; errors: number; rageClicks: number; gpsStarts: number }>;
        unansweredQuestions: Array<{ question: string; role: string; screen: string; at: string }>;
        totalEventsTracked: number;
        feedbackUp?: number;
        feedbackDown?: number;
      }>('/api/v1/advisor/admin/insights');
      if (res) setInsights(res);
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Erreur lors du chargement du radar.');
    }
  }, []);

  const fetchConversations = useCallback(
    async (silent = false, force = false) => {
      if (!silent) setLoading(true);
      try {
        const token = getAuthToken();
        const headers: Record<string, string> = { 'X-Requested-With': 'WhatsAds-SPA' };
        if (token) headers['Authorization'] = `Bearer ${token}`;
        if (!force && listEtagRef.current) headers['If-None-Match'] = listEtagRef.current;

        const resp = await fetch('/api/v1/advisor/admin/conversations', {
          method: 'GET',
          headers,
          credentials: 'include',
        });
        if (resp.status === 304) return;
        if (!resp.ok) {
          const errData = (await resp.json().catch(() => ({}))) as { error?: string };
          throw new Error(errData.error || `HTTP ${resp.status}`);
        }
        const nextEtag = resp.headers.get('etag');
        if (nextEtag) listEtagRef.current = nextEtag;
        const res = (await resp.json()) as { conversations: ConversationSummary[] };

        if (res?.conversations) {
          const hasUrgent = res.conversations.some((c) => c.requiresHuman && c.unreadAdmin);
          if (hasUrgent && soundEnabled && !silent) {
            playHumanHandoffChime();
          }
          setConversations(res.conversations);

          if (!selectedChatId && res.conversations.length > 0) {
            void loadChatDetail(res.conversations[0].id);
          }
        }
      } catch (err) {
        if (!silent) {
          setPanelError(err instanceof Error ? err.message : 'Erreur lors du chargement des discussions.');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [selectedChatId, soundEnabled, loadChatDetail]
  );

  const fetchKnowledge = useCallback(async () => {
    try {
      const res = await apiRequest<{ items: KnowledgeDoc[] }>('/api/v1/advisor/admin/knowledge');
      if (res?.items) setKnowledgeList(res.items);
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Impossible de charger la base de connaissances.');
    }
  }, []);

  useEffect(() => {
    void fetchConversations();
    void fetchKnowledge();
    void fetchCacheStats();
  }, [fetchConversations, fetchKnowledge, fetchCacheStats]);

  // Auto-refresh Radar & Cache Stats whenever switching to Knowledge tab
  useEffect(() => {
    if (activeTab === 'knowledge') {
      void fetchCacheStats();
      void fetchInsights();
    }
  }, [activeTab, fetchCacheStats, fetchInsights]);

  const lastWsRefreshAtRef = useRef<number>(0);

  // WebSocket-first low-egress safety polling (60s fallback, paused when hidden, on Knowledge tab, or right after WS push)
  useEffect(() => {
    if (activeTab !== 'chats') return;
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (Date.now() - lastWsRefreshAtRef.current < 25_000) return;
      void fetchConversations(true);
      if (selectedChatId) {
        void loadChatDetail(selectedChatId);
      }
    }, 60_000);
    return () => clearInterval(interval);
  }, [activeTab, selectedChatId, fetchConversations, loadChatDetail]);

  // Listen to real-time WebSocket advisor events for immediate UI + sound reaction
  useEffect(() => {
    const onAdvisorEvent = (e: Event) => {
      const custom = e as CustomEvent<{ type?: string; data?: Record<string, unknown> }>;
      const evt = custom.detail;
      if (!evt?.type) return;
      lastWsRefreshAtRef.current = Date.now();

      if (evt.type === 'advisor:typing' && evt.data?.senderRole === 'user') {
        const tId = typeof evt.data.ticketId === 'string' ? evt.data.ticketId : null;
        if (tId) {
          setUserTypingChatId(tId);
          if (adminTypingTimerRef.current) window.clearTimeout(adminTypingTimerRef.current);
          adminTypingTimerRef.current = window.setTimeout(() => setUserTypingChatId(null), 3200);
        }
        return;
      }

      if (
        evt.type === 'advisor:human_requested' ||
        evt.type === 'advisor:user_message' ||
        evt.type === 'advisor:ticket_closed'
      ) {
        if (soundEnabled && evt.type === 'advisor:human_requested') {
          playHumanHandoffChime();
        }
        listEtagRef.current = null;
        void fetchConversations(true, true);
        const eventTicketId = typeof evt.data?.ticketId === 'string' ? evt.data.ticketId : null;
        if (selectedChatId && eventTicketId === selectedChatId) {
          delete detailEtagsRef.current[selectedChatId];
          void loadChatDetail(selectedChatId, true);
        }
      }
    };
    window.addEventListener('whatsads:advisor_event', onAdvisorEvent);
    return () => window.removeEventListener('whatsads:advisor_event', onAdvisorEvent);
  }, [soundEnabled, selectedChatId, fetchConversations, loadChatDetail]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [selectedChatMessages]);

  const handleTakeOver = async () => {
    if (!selectedChatId) return;
    setPanelError(null);
    try {
      const res = await apiRequest<{ ok: boolean; messages: ChatMessage[] }>(
        '/api/v1/advisor/admin/take-over',
        {
          method: 'POST',
          body: { ticketId: selectedChatId },
        }
      );
      if (res?.messages) {
        setSelectedChatMessages(res.messages);
        setSelectedChatDetails((prev) =>
          prev ? { ...prev, requiresHuman: true, assignedAgentId: 'me', status: 'in_progress' } : null
        );
        delete detailEtagsRef.current[selectedChatId];
        listEtagRef.current = null;
        void fetchConversations(true, true);
      }
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Impossible de prendre la main sur cette discussion.');
    }
  };

  const handleReleaseToBot = async () => {
    if (!selectedChatId) return;
    setPanelError(null);
    try {
      const res = await apiRequest<{ ok: boolean; messages: ChatMessage[] }>(
        '/api/v1/advisor/admin/release-to-bot',
        {
          method: 'POST',
          body: { ticketId: selectedChatId },
        }
      );
      if (res?.messages) {
        setSelectedChatMessages(res.messages);
        setSelectedChatDetails((prev) =>
          prev ? { ...prev, requiresHuman: false, assignedAgentId: null, status: 'open' } : null
        );
        delete detailEtagsRef.current[selectedChatId];
        listEtagRef.current = null;
        void fetchConversations(true, true);
      }
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Impossible de rendre la main au bot.');
    }
  };

  const handleSendReply = async () => {
    if (!selectedChatId || !replyText.trim()) return;
    setPanelError(null);
    setSending(true);
    try {
      const res = await apiRequest<{ ok: boolean; messages: ChatMessage[] }>(
        '/api/v1/advisor/admin/reply',
        {
          method: 'POST',
          body: { ticketId: selectedChatId, reply: replyText.trim() },
        }
      );
      if (res?.messages) {
        setSelectedChatMessages(res.messages);
        setReplyText('');
        if (soundEnabled) playMessageSentChime();
        delete detailEtagsRef.current[selectedChatId];
        listEtagRef.current = null;
        void fetchConversations(true, true);
      }
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : "Échec de l'envoi de votre réponse.");
    } finally {
      setSending(false);
    }
  };

  const handleCloseTicket = async (id: string) => {
    setPanelError(null);
    try {
      await apiRequest('/api/v1/advisor/admin/close-ticket', {
        method: 'POST',
        body: { ticketId: id },
      });
      setSelectedChatDetails((prev) =>
        prev && prev.id === id ? { ...prev, status: 'closed', requiresHuman: false, assignedAgentId: null } : prev
      );
      delete detailEtagsRef.current[id];
      listEtagRef.current = null;
      void fetchConversations(true, true);
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Impossible de clôturer cette conversation.');
    }
  };

  const handleDeleteConversation = async (id: string) => {
    setPanelError(null);
    try {
      await apiRequest(`/api/v1/advisor/admin/conversation/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      setConfirmDeleteId(null);
      if (selectedChatId === id) {
        setSelectedChatId(null);
        setSelectedChatDetails(null);
        setSelectedChatMessages([]);
      }
      delete detailEtagsRef.current[id];
      listEtagRef.current = null;
      void fetchConversations(true, true);
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Impossible de supprimer cette conversation.');
    }
  };

  const emitAdminTyping = () => {
    if (!selectedChatId || !selectedChatDetails?.assignedAgentId) return;
    const now = Date.now();
    if (now - lastAdminTypingEmitRef.current < 2000) return;
    lastAdminTypingEmitRef.current = now;
    void apiRequest('/api/v1/advisor/typing', {
      method: 'POST',
      body: { ticketId: selectedChatId, targetUserId: selectedChatDetails.userId },
    }).catch(() => {});
  };

  const handleDiscardUpload = () => {
    const orphanUrl = audioFileUrl || docFileUrl;
    if (orphanUrl) {
      void apiRequest('/api/v1/advisor/admin/discard-upload', {
        method: 'POST',
        body: { fileUrl: orphanUrl },
      }).catch(() => {});
    }
    setUploadFileName('');
    setKnowledgeContent('');
    setAudioFileUrl(null);
    setAudioSavedPercent(0);
    setDocFileUrl(null);
    setDocSizeBytes(0);
    setDocHeavyCloudflare(false);
  };

  const handleTranslateFaqQuestion = async (idx: number, rawQuestion: string) => {
    setTranslatingFaq(idx);
    try {
      const res = await apiRequest<{ ok: boolean; translatedText?: string }>(
        '/api/v1/advisor/translate-snippet',
        {
          method: 'POST',
          body: { text: rawQuestion, targetLang: 'fr', sourceLang: 'auto' },
        }
      );
      if (res?.translatedText) {
        setKnowledgeTitle(res.translatedText.slice(0, 120));
      }
    } catch {} finally {
      setTranslatingFaq(null);
    }
  };

  const QUICK_REPLY_MACROS: Array<{ label: string; text: string }> = [
    {
      label: 'Salutation',
      text: 'Bonjour ! Merci de nous avoir contactés. Je prends immédiatement en charge votre demande.',
    },
    {
      label: 'Demande capture',
      text: 'Pour vous aider plus rapidement, pouvez-vous joindre une capture d’écran du message affiché ?',
    },
    {
      label: 'Confirmation retrait',
      text: 'Votre demande de retrait a bien été vérifiée. Le versement Mobile Money est en cours de traitement.',
    },
    {
      label: 'Transfert technique',
      text: 'Je transmets votre dossier à notre équipe technique prioritaire et je reviens vers vous très vite.',
    },
  ];

  // Handle Document (PDF via Ghostscript, Word, Excel, TXT, MD, CSV -> ALL compressed & routed to Backblaze B2) and Audio Compression
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 32 * 1024 * 1024) {
      setPanelError('Document trop volumineux (maximum 32 Mo).');
      e.target.value = '';
      return;
    }

    setPanelError(null);
    setUploadFileName(file.name);
    setAudioFileUrl(null);
    setAudioSavedPercent(0);
    setDocFileUrl(null);
    setDocSizeBytes(file.size);
    setDocHeavyCloudflare(false);
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    const isHeavyDoc = file.size >= 1024 * 1024;

    setKnowledgeTitle(file.name.replace(/\.[^/.]+$/, ''));

    // 1. Audio files -> Compress in browser + FFmpeg server -> Backblaze B2
    if (['mp3', 'wav', 'm4a', 'ogg', 'webm', 'aac', 'flac'].includes(ext) || file.type.startsWith('audio/')) {
      setKnowledgeDocType('audio_note');
      setIsParsingFile(true);
      try {
        const uploaded = await uploadMediaFile(file, 'ads');
        setAudioFileUrl(uploaded.secureUrl);
        setAudioSavedPercent(uploaded.savedPercent || 0);
        setKnowledgeContent(
          `[Note Audio Compressée${uploaded.savedPercent ? ` -${uploaded.savedPercent}%` : ''}] : ${file.name}. Résumé / directive vocale indexée dans la base de connaissances WhatsAds.`
        );
      } catch (err: unknown) {
        setPanelError(err instanceof Error ? err.message : 'Erreur compression audio.');
      } finally {
        setIsParsingFile(false);
      }
      return;
    }

    // 2. ALL documents (PDF, Word, Excel, TXT, MD, CSV) -> Server parse + Backblaze B2 (zero local storage)
    if (ext === 'pdf') setKnowledgeDocType('file_pdf');
    else if (ext === 'docx' || ext === 'doc') setKnowledgeDocType('file_word');
    else if (['xlsx', 'xls', 'csv'].includes(ext)) setKnowledgeDocType('file_excel');
    else setKnowledgeDocType('text');

    setIsParsingFile(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Impossible de lire le document.'));
        reader.readAsDataURL(file);
      });
      const parsed = await apiRequest<{
        ok: boolean;
        extractedText: string;
        sizeBytes?: number;
        heavyDocumentOffloadedToCloudflare?: boolean;
        fileUrl?: string | null;
        warning?: string;
      }>('/api/v1/advisor/admin/parse-document', {
        method: 'POST',
        body: { filename: file.name, fileBase64: dataUrl, mimeType: file.type || undefined },
      });
      setKnowledgeContent(parsed.extractedText || '');
      if (parsed.sizeBytes) setDocSizeBytes(parsed.sizeBytes);
      if (parsed.heavyDocumentOffloadedToCloudflare && parsed.fileUrl) {
        setDocFileUrl(parsed.fileUrl);
        setDocHeavyCloudflare(true);
      }
      if (parsed.warning) {
        setPanelError(parsed.warning);
      }
    } catch (err: unknown) {
      setPanelError(err instanceof Error ? err.message : 'Extraction du document impossible.');
    } finally {
      setIsParsingFile(false);
    }
    void isHeavyDoc;
  };

  const handleAddKnowledge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!knowledgeTitle.trim() || (!knowledgeContent.trim() && !audioFileUrl && !docFileUrl)) return;

    setPanelError(null);
    setIsUploading(true);
    setUploadSuccess(null);
    try {
      await apiRequest('/api/v1/advisor/admin/upload-knowledge', {
        method: 'POST',
        body: {
          title: knowledgeTitle.trim(),
          content: knowledgeContent.trim(),
          tags: knowledgeTags.trim() || 'connaissance_admin',
          docType: knowledgeDocType,
          sourceFilename: uploadFileName || undefined,
          fileUrl: audioFileUrl || docFileUrl || undefined,
          savedPercent: audioSavedPercent || undefined,
        },
      });

      setUploadSuccess(
        docHeavyCloudflare
          ? 'Document optimisé, stocké sur Backblaze B2 et indexé dans la mémoire du Conseiller !'
          : 'Connaissance indexée avec succès dans la mémoire du Conseiller !'
      );
      setKnowledgeTitle('');
      setKnowledgeContent('');
      setKnowledgeTags('');
      setUploadFileName('');
      setAudioFileUrl(null);
      setAudioSavedPercent(0);
      setDocFileUrl(null);
      setDocSizeBytes(0);
      setDocHeavyCloudflare(false);
      void fetchKnowledge();
      setTimeout(() => setUploadSuccess(null), 4000);
    } catch (err: unknown) {
      setPanelError(err instanceof Error ? err.message : 'Erreur lors de l’ajout.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleDeleteKnowledge = async (id: string) => {
    setPanelError(null);
    try {
      await apiRequest(`/api/v1/advisor/admin/knowledge/${id}`, { method: 'DELETE' });
      void fetchKnowledge();
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Suppression de la connaissance impossible.');
    }
  };

  // Voice Note Recording with immediate compression & Cloudflare upload
  const startRecording = async () => {
    setPanelError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : '';
      const mediaRecorder = mimeType
        ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64_000 })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data);
      };

      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const recordedMime = mediaRecorder.mimeType || 'audio/webm';
        const audioBlob = new Blob(audioChunksRef.current, { type: recordedMime });
        const ext = recordedMime.includes('ogg') ? 'ogg' : 'webm';
        const fileName = `note-vocale-${Date.now()}.${ext}`;
        const audioFile = new File([audioBlob], fileName, { type: recordedMime });

        setKnowledgeDocType('audio_note');
        setUploadFileName(fileName);
        setKnowledgeTitle(`Directive Vocale (${new Date().toLocaleTimeString('fr-FR')})`);
        setIsParsingFile(true);
        try {
          const uploaded = await uploadMediaFile(audioFile, 'ads');
          setAudioFileUrl(uploaded.secureUrl);
          setAudioSavedPercent(uploaded.savedPercent || 0);
          setKnowledgeContent(
            `Instruction vocale administrative enregistrée et compressée (${
              uploaded.savedPercent ? `-${uploaded.savedPercent}%` : 'optimisée'
            }) le ${new Date().toLocaleString('fr-FR')}. Ajoutez ou complétez ici les mots-clés / résumé texte pour le moteur de recherche.`
          );
        } catch (err: unknown) {
          setPanelError(err instanceof Error ? err.message : 'Erreur de compression audio.');
        } finally {
          setIsParsingFile(false);
        }
      };

      mediaRecorder.start();
      setIsRecording(true);
    } catch {
      setPanelError("Impossible d'accéder au microphone sur ce navigateur.");
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  };

  const filteredConversations = conversations.filter((c) => {
    if (statusFilter === 'urgent' && !c.requiresHuman) return false;
    if (statusFilter === 'in_progress' && c.status !== 'in_progress') return false;
    if (langFilter !== 'all' && (c.clientLang || 'fr').toLowerCase() !== langFilter) return false;
    if (!searchFilter.trim()) return true;
    const q = searchFilter.toLowerCase();
    return (
      c.userName.toLowerCase().includes(q) ||
      c.userEmail.toLowerCase().includes(q) ||
      c.roleContext.toLowerCase().includes(q) ||
      c.lastMessageSnippet.toLowerCase().includes(q)
    );
  });

  const openBreakers = (cacheStats?.translatorHealth || []).filter((h) => h.open).length;
  const degradedBreakers = (cacheStats?.translatorHealth || []).filter((h) => !h.open && h.failures > 0).length;

  const urgentCount = conversations.filter((c) => c.requiresHuman && c.unreadAdmin).length;

  return (
    <div className="space-y-6">
      {/* Top Header Card */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-2xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <Bot className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-xl font-bold text-white tracking-tight">
                Concierge 360° Multilingue en direct &amp; Relais Humain
              </h2>
              {urgentCount > 0 && (
                <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-500/20 text-rose-300 border border-rose-500/40 animate-pulse">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {urgentCount} appel(s) urgent(s)
                </span>
              )}
              {cacheStats && (
                <>
                  <span
                    title="Optimisation mémoire vive (économie egress Supabase & disque)"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-500/15 text-sky-300 border border-sky-500/30"
                  >
                    <Zap className="h-3 w-3" />
                    Cache: {cacheStats.contextHits + cacheStats.skeletonHits + (cacheStats.kbHits || 0) + (cacheStats.intentHits || 0)} hits · {cacheStats.inbox304 + cacheStats.session304} × 304
                  </span>
                  <span
                    title="Santé des fournisseurs de traduction gratuits (circuit-breaker)"
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                      openBreakers > 0
                        ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                        : degradedBreakers > 0
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                        : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                    }`}
                  >
                    <Globe className="h-3 w-3" />
                    Traducteur: {openBreakers > 0 ? `${openBreakers} en pause` : degradedBreakers > 0 ? 'Dégradé' : 'Sain'}
                  </span>
                </>
              )}
            </div>
            <p className="text-xs text-slate-400">
              Concierge 360° : supervision multilingue en direct, relais support humain, mémoire cache basse consommation, radar des frictions et enrichissement (PDF, Word, Excel, TXT, Audio → Backblaze B2)
            </p>
          </div>
        </div>

        {/* Tab Switcher & Audio Toggle */}
        <div className="flex items-center gap-2 self-stretch sm:self-auto">
          <button
            onClick={() => setSoundEnabled((v) => !v)}
            className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              soundEnabled
                ? 'bg-emerald-500/20 border-emerald-500/30 text-emerald-300'
                : 'bg-slate-800 border-slate-700 text-slate-400'
            }`}
            title="Activer/Désactiver le carillon d'alerte sonore"
          >
            <Volume2 className="h-4 w-4" />
            <span className="hidden sm:inline">{soundEnabled ? 'Son activé' : 'Muet'}</span>
          </button>

          <div className="flex bg-slate-800/80 p-1 rounded-2xl border border-slate-700/80">
            <button
              onClick={() => setActiveTab('chats')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                activeTab === 'chats'
                  ? 'bg-emerald-600 text-white shadow-md'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <MessageSquare className="h-4 w-4" />
              Chats en Direct
              {conversations.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-900/60">
                  {conversations.length}
                </span>
              )}
            </button>
            <button
              onClick={() => setActiveTab('knowledge')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                activeTab === 'knowledge'
                  ? 'bg-emerald-600 text-white shadow-md'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Sparkles className="h-4 w-4" />
              Nourrir le Cerveau
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-900/60">
                {knowledgeList.length}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Global Admin Error Banner (visible on both tabs) */}
      {panelError && activeTab === 'chats' && (
        <div className="p-3 rounded-2xl bg-rose-500/15 border border-rose-500/35 text-rose-200 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{panelError}</span>
          </div>
          <button
            type="button"
            onClick={() => setPanelError(null)}
            className="text-rose-300 hover:text-white font-bold px-2 py-0.5"
          >
            Fermer
          </button>
        </div>
      )}

      {/* TAB 1 : CHATS EN DIRECT & RELAIS */}
      {activeTab === 'chats' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 h-[720px]">
          <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-3xl p-4 flex flex-col shadow-xl overflow-hidden">
            <div className="space-y-3 mb-3">
              <div className="relative">
                <Search className="h-4 w-4 absolute left-3 top-3 text-slate-400" />
                <input
                  type="text"
                  placeholder="Rechercher par nom, email, rôle..."
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-400 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1 text-[11px]">
                <button
                  onClick={() => setStatusFilter('all')}
                  className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
                    statusFilter === 'all'
                      ? 'bg-slate-700 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Tous ({conversations.length})
                </button>
                <button
                  onClick={() => setStatusFilter('urgent')}
                  className={`px-2.5 py-1 rounded-lg font-medium transition-colors flex items-center gap-1 ${
                    statusFilter === 'urgent'
                      ? 'bg-rose-500/30 text-rose-300 border border-rose-500/40'
                      : 'text-slate-400 hover:text-rose-300'
                  }`}
                >
                  <AlertTriangle className="h-3 w-3" />
                  Appels ({conversations.filter((c) => c.requiresHuman).length})
                </button>
                <button
                  onClick={() => setStatusFilter('in_progress')}
                  className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
                    statusFilter === 'in_progress'
                      ? 'bg-blue-500/30 text-blue-300'
                      : 'text-slate-400 hover:text-blue-300'
                  }`}
                >
                  Pris en main
                </button>

                <select
                  aria-label="Filtrer par langue"
                  value={langFilter}
                  onChange={(e) => setLangFilter(e.target.value)}
                  className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-[10px] font-bold text-slate-200 focus:outline-none focus:border-emerald-500"
                >
                  <option value="all">Toutes langues</option>
                  {['fr', 'en', 'es', 'de', 'pt', 'it', 'ar', 'sw'].map((lg) => (
                    <option key={lg} value={lg}>
                      {lg.toUpperCase()}
                    </option>
                  ))}
                </select>

                <button
                  onClick={() => fetchConversations(false, true)}
                  className="ml-auto p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
                  title="Rafraîchir"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {filteredConversations.length === 0 ? (
                <div className="p-8 text-center text-slate-500 text-xs">
                  Aucune conversation correspondante.
                </div>
              ) : (
                filteredConversations.map((c) => {
                  const isSelected = selectedChatId === c.id;
                  return (
                    <div
                      key={c.id}
                      onClick={() => loadChatDetail(c.id)}
                      className={`p-3 rounded-2xl cursor-pointer transition-all border ${
                        isSelected
                          ? 'bg-emerald-500/10 border-emerald-500/40 shadow-md'
                          : c.requiresHuman && c.unreadAdmin
                          ? 'bg-rose-500/10 border-rose-500/30 hover:border-rose-500/50'
                          : 'bg-slate-800/40 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <div className="h-8 w-8 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300 font-bold text-xs shrink-0">
                            {c.userName.slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold text-xs text-white truncate max-w-[125px]">
                                {c.userName}
                              </span>
                              <span className="text-[10px] px-1.5 py-0.2 rounded font-medium bg-slate-700 text-slate-300 uppercase">
                                {c.roleContext}
                              </span>
                              {c.clientLang && (
                                <span
                                  className="text-[10px] px-1.5 py-0.2 rounded font-semibold bg-indigo-500/20 text-indigo-200 border border-indigo-500/30"
                                  title={getFastLangMeta(c.clientLang).label}
                                >
                                  {getFastLangMeta(c.clientLang).flag} {c.clientLang}
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] text-slate-400 truncate block max-w-[150px]">
                              {c.userEmail}
                            </span>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          {c.requiresHuman ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/40">
                              <AlertTriangle className="h-3 w-3" />
                              Humain
                            </span>
                          ) : c.assignedAgentId ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-blue-500/20 text-blue-300 border border-blue-500/30">
                              Agent actif
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/20 text-emerald-300">
                              Bot IA
                            </span>
                          )}
                        </div>
                      </div>

                      <p className="text-xs text-slate-300 mt-2 truncate line-clamp-1 italic">
                        {c.lastMessageSnippet || 'Conversation initiée'}
                      </p>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-3xl p-5 flex flex-col shadow-xl overflow-hidden">
            {selectedChatDetails ? (
              <>
                <div className="pb-4 border-b border-slate-800 flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-bold text-white">
                        {selectedChatDetails.userName}
                      </h3>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700 font-semibold uppercase">
                        {selectedChatDetails.roleContext}
                      </span>
                      {(() => {
                        const activeLang = selectedChatDetails.clientLang || 'fr';
                        const langMeta = getFastLangMeta(activeLang);
                        const translatedCount = selectedChatMessages.filter((m) => Boolean(m.translatedForAdmin)).length;
                        return (
                          <>
                            <span
                              className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full border font-semibold ${
                                activeLang !== 'fr'
                                  ? 'bg-indigo-500/20 text-indigo-200 border-indigo-500/40'
                                  : 'bg-slate-800 text-slate-300 border-slate-700'
                              }`}
                              title={`Langue active du client : ${langMeta.label}`}
                            >
                              <span>{langMeta.flag}</span>
                              <span className="uppercase">{activeLang}</span>
                              <span className="text-slate-300/80 font-normal">({langMeta.label})</span>
                            </span>
                            {translatedCount > 0 && (
                              <span
                                className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold"
                                title="Messages traduits automatiquement pour le support"
                              >
                                <Languages className="h-3 w-3" />
                                {translatedCount} trad. auto
                              </span>
                            )}
                          </>
                        );
                      })()}
                      {selectedChatDetails.requiresHuman && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 font-bold animate-pulse">
                          🚨 Relais Humain Demandé
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {selectedChatDetails.userEmail} {selectedChatDetails.userPhone ? `• ${selectedChatDetails.userPhone}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap justify-end">
                    {!selectedChatDetails.assignedAgentId ? (
                      <button
                        onClick={handleTakeOver}
                        className="px-3 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-md flex items-center gap-1.5 transition-all"
                      >
                        <UserCheck className="h-4 w-4" />
                        Prendre la main
                      </button>
                    ) : (
                      <button
                        onClick={handleReleaseToBot}
                        className="px-3 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-emerald-400 border border-emerald-500/30 flex items-center gap-1.5 transition-all"
                      >
                        <Bot className="h-4 w-4" />
                        Rendre au Bot
                      </button>
                    )}

                    {selectedChatDetails.status !== 'closed' && (
                      <button
                        type="button"
                        onClick={() => void handleCloseTicket(selectedChatDetails.id)}
                        className="p-2 rounded-xl bg-slate-800 hover:bg-amber-600/25 text-slate-300 hover:text-amber-300 border border-slate-700 transition-colors"
                        title="Clôturer la conversation"
                      >
                        <XCircle className="h-4 w-4" />
                      </button>
                    )}

                    {confirmDeleteId === selectedChatDetails.id ? (
                      <div className="inline-flex items-center gap-1 bg-rose-500/15 border border-rose-500/40 rounded-xl px-2 py-1 text-[10px]">
                        <span className="text-rose-200 font-bold">Supprimer ?</span>
                        <button
                          type="button"
                          onClick={() => void handleDeleteConversation(selectedChatDetails.id)}
                          className="px-1.5 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold"
                        >
                          Oui
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-1.5 py-0.5 rounded bg-slate-700 text-slate-200"
                        >
                          Non
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(selectedChatDetails.id)}
                        className="p-2 rounded-xl bg-slate-800 hover:bg-rose-600/25 text-slate-400 hover:text-rose-300 border border-slate-700 transition-colors"
                        title="Supprimer (spam / obsolète)"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto py-4 space-y-3 pr-2">
                  {selectedChatMessages.map((msg) => {
                    const isUser = msg.senderRole === 'user';
                    const isAgent = msg.senderRole === 'human_agent';

                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                      >
                        <div className="flex items-center gap-1.5 text-[10px] text-slate-400 mb-1 px-1">
                          {isUser ? (
                            <>
                              <span>{selectedChatDetails.userName}</span>
                              <User className="h-3 w-3" />
                            </>
                          ) : isAgent ? (
                            <>
                              <UserCheck className="h-3 w-3 text-emerald-400" />
                              <span className="text-emerald-400 font-bold">
                                {msg.agentName || 'Responsable WhatsAds'} (Support)
                              </span>
                            </>
                          ) : (
                            <>
                              <Bot className="h-3 w-3 text-teal-400" />
                              <span className="text-teal-400 font-semibold">Conseiller Virtuel</span>
                            </>
                          )}
                          <span>• {new Date(msg.createdAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span>
                        </div>

                        <div
                          className={`max-w-[85%] p-3.5 rounded-2xl text-xs sm:text-sm leading-relaxed space-y-1.5 ${
                            isUser
                              ? 'bg-emerald-600 text-white rounded-tr-none'
                              : isAgent
                              ? 'bg-slate-800 text-slate-100 border border-emerald-500/30 rounded-tl-none shadow'
                              : 'bg-slate-800/90 text-slate-200 border border-slate-700 rounded-tl-none'
                          }`}
                        >
                          {isSafeMediaUrl(msg.attachmentUrl) && msg.attachmentUrl && (
                            <a
                              href={msg.attachmentUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="block mb-2 overflow-hidden rounded-xl border border-white/15 bg-slate-950/40"
                            >
                              <img
                                src={msg.attachmentUrl}
                                alt="Capture jointe par l'utilisateur"
                                className="max-h-48 w-full object-cover hover:opacity-90 transition-opacity"
                                loading="lazy"
                              />
                            </a>
                          )}
                          {isUser && msg.translatedForAdmin ? (
                            <>
                              <p className="whitespace-pre-wrap font-medium">{msg.translatedForAdmin}</p>
                              <div
                                data-no-translate="true"
                                className="pt-1.5 border-t border-white/20 text-[11px] text-emerald-100/90"
                              >
                                <span className="font-semibold">
                                  Original ({msg.detectedLang || 'auto'}) :{' '}
                                </span>
                                <span className="whitespace-pre-wrap">{msg.content}</span>
                              </div>
                            </>
                          ) : !isUser && msg.originalContent ? (
                            <>
                              <p className="whitespace-pre-wrap">{msg.originalContent}</p>
                              <div
                                data-no-translate="true"
                                className="pt-1.5 border-t border-slate-700 text-[11px] text-emerald-300/90"
                              >
                                <span className="font-semibold">
                                  Traduit → {msg.targetLang || msg.replyLang || 'client'} :{' '}
                                </span>
                                <span className="whitespace-pre-wrap">{msg.content}</span>
                              </div>
                            </>
                          ) : (
                            <p className="whitespace-pre-wrap">{msg.content}</p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {userTypingChatId === selectedChatDetails.id && (
                    <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-950/40 border border-emerald-500/30 max-w-[200px] text-[11px] text-emerald-300">
                      <User className="h-3.5 w-3.5" />
                      <span>L’utilisateur écrit…</span>
                    </div>
                  )}
                  <div ref={chatBottomRef} />
                </div>

                {selectedChatDetails.assignedAgentId && (
                  <div className="pb-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {QUICK_REPLY_MACROS.map((macro) => (
                      <button
                        key={macro.label}
                        type="button"
                        onClick={() => setReplyText(macro.text)}
                        className="whitespace-nowrap px-2.5 py-1 rounded-full bg-slate-800 hover:bg-emerald-600/25 border border-slate-700 hover:border-emerald-500/40 text-[10px] font-semibold text-slate-300 hover:text-emerald-200 shrink-0 transition-colors"
                      >
                        {macro.label}
                      </button>
                    ))}
                  </div>
                )}

                <div className="pt-3 border-t border-slate-800 flex items-center gap-2">
                  <input
                    type="text"
                    placeholder={
                      selectedChatDetails.assignedAgentId
                        ? selectedChatDetails.clientLang && selectedChatDetails.clientLang !== 'fr'
                          ? `Écrivez en français (traduit automatiquement en ${selectedChatDetails.clientLang})...`
                          : 'Tapez votre réponse humaine en direct...'
                        : 'Cliquez sur "Prendre la main" pour répondre en tant qu’administrateur'
                    }
                    value={replyText}
                    onChange={(e) => {
                      setReplyText(e.target.value);
                      emitAdminTyping();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSendReply();
                      }
                    }}
                    disabled={!selectedChatDetails.assignedAgentId}
                    className="flex-1 bg-slate-800 border border-slate-700 rounded-xl px-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 disabled:opacity-50"
                  />
                  <button
                    onClick={handleSendReply}
                    disabled={!selectedChatDetails.assignedAgentId || !replyText.trim() || sending}
                    className="p-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white transition-all shadow-md"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </div>
              </>
            ) : (
              <div className="h-full flex items-center justify-center text-slate-500 text-xs">
                Sélectionnez une discussion à gauche pour superviser ou intervenir.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2 : NOURRIR LE CERVEAU */}
      {activeTab === 'knowledge' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div ref={knowledgeFormRef} className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-5">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-emerald-400" />
                <h3 className="text-base font-bold text-white">Ajouter une Connaissance au Bot</h3>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Texte saisi, PDF, Word (.docx), Excel (.xlsx/.csv), Markdown (.md), TXT ou Audio (compressé automatiquement avant stockage).
              </p>
            </div>

            {panelError && (
              <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {panelError}
              </div>
            )}

            {uploadSuccess && (
              <div className="p-3 rounded-xl bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {uploadSuccess}
              </div>
            )}

            <form onSubmit={handleAddKnowledge} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Source de Connaissance
                </label>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setKnowledgeDocType('text')}
                    className={`p-2.5 rounded-xl border flex flex-col items-center gap-1 font-medium transition-all ${
                      knowledgeDocType === 'text'
                        ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                        : 'bg-slate-800 border-slate-700 text-slate-400'
                    }`}
                  >
                    <FileText className="h-4 w-4" />
                    Texte Libre
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className={`p-2.5 rounded-xl border flex flex-col items-center gap-1 font-medium transition-all ${
                      knowledgeDocType.startsWith('file_')
                        ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                        : 'bg-slate-800 border-slate-700 text-slate-400'
                    }`}
                  >
                    <Upload className="h-4 w-4" />
                    Fichier / Audio
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!isRecording) void startRecording();
                      else stopRecording();
                    }}
                    className={`p-2.5 rounded-xl border flex flex-col items-center gap-1 font-medium transition-all ${
                      isRecording
                        ? 'bg-rose-500/20 border-rose-500 text-rose-300 animate-pulse'
                        : knowledgeDocType === 'audio_note'
                        ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                        : 'bg-slate-800 border-slate-700 text-slate-400'
                    }`}
                  >
                    <Mic className="h-4 w-4" />
                    {isRecording ? 'Arrêter Enreg.' : 'Dicter Audio'}
                  </button>
                </div>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.md,.pdf,.docx,.doc,.xlsx,.xls,.csv,.mp3,.wav,.m4a,.ogg,.webm"
                onChange={handleFileUpload}
                className="hidden"
              />

              {isParsingFile && (
                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs">
                  Traitement / compression en cours...
                </div>
              )}

              {uploadFileName && (
                <div className="p-2.5 rounded-xl bg-slate-800 border border-slate-700 text-xs text-slate-300 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate max-w-[240px]">
                      📎 {uploadFileName}{' '}
                      {audioSavedPercent > 0
                        ? `(compressé -${audioSavedPercent}%)`
                        : docSizeBytes > 0
                        ? `(${(docSizeBytes / (1024 * 1024)).toFixed(2)} Mo)`
                        : ''}
                    </span>
                    <button
                      type="button"
                      onClick={handleDiscardUpload}
                      className="text-slate-400 hover:text-rose-300 shrink-0"
                    >
                      Retirer
                    </button>
                  </div>
                  {docHeavyCloudflare && docFileUrl && (
                    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-sky-500/10 border border-sky-500/30 text-sky-300 text-[11px]">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Cloud className="h-3.5 w-3.5" />
                        Document optimisé & stocké sur Backblaze B2
                      </span>
                      <a
                        href={docFileUrl}
                        download={uploadFileName || 'document'}
                        className="inline-flex items-center gap-1 text-sky-200 hover:text-white underline"
                      >
                        <Download className="h-3 w-3" />
                        Lien
                      </a>
                    </div>
                  )}
                  {audioFileUrl && (
                    <audio controls src={audioFileUrl} className="w-full h-8" />
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Titre du sujet ou Question
                </label>
                <input
                  type="text"
                  placeholder="Ex : Politique de remboursement ou Note vocale tarifs"
                  value={knowledgeTitle}
                  onChange={(e) => setKnowledgeTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Contenu détaillé / Texte extrait / Résumé audio
                </label>
                <textarea
                  ref={knowledgeContentRef}
                  rows={6}
                  placeholder="Expliquez ici la règle, ou importez un PDF / Word / Excel / Audio..."
                  value={knowledgeContent}
                  onChange={(e) => setKnowledgeContent(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 font-mono"
                  required={!audioFileUrl && !docFileUrl}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Mots-clés / Tags (séparés par virgules)
                </label>
                <input
                  type="text"
                  placeholder="momo, paiement, benin, tarif, 1000 vues"
                  value={knowledgeTags}
                  onChange={(e) => setKnowledgeTags(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <button
                type="submit"
                disabled={isUploading || isParsingFile}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs shadow-lg shadow-emerald-950 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" />
                {isUploading ? 'Indexation en cours...' : 'Enregistrer dans la mémoire du Conseiller'}
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl flex flex-col space-y-4">
            <div>
              <h3 className="text-base font-bold text-white">Mémoire Active du Conseiller</h3>
              <p className="text-xs text-slate-400">
                {knowledgeList.length} documents, règles et audios indexés consultables par le moteur du conseiller
              </p>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 max-h-[580px] pr-2">
              {knowledgeList.length === 0 ? (
                <div className="p-8 text-center text-slate-500 text-xs">
                  Aucun document spécifique ajouté. Le conseiller utilise déjà toute la mémoire native de WhatsAds (tarifs, canaux, sécurité, paiements, juridique).
                </div>
              ) : (
                knowledgeList.map((doc) => (
                  <div
                    key={doc.id}
                    className="p-4 rounded-2xl bg-slate-800/50 border border-slate-800 hover:border-slate-700 transition-all"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2">
                        {doc.doc_type === 'file_pdf' ? (
                          <FileText className="h-4 w-4 text-rose-400" />
                        ) : doc.doc_type === 'file_excel' ? (
                          <FileSpreadsheet className="h-4 w-4 text-emerald-400" />
                        ) : doc.doc_type === 'audio_note' ? (
                          <FileAudio className="h-4 w-4 text-amber-400" />
                        ) : (
                          <FileText className="h-4 w-4 text-blue-400" />
                        )}
                        <h4 className="text-xs font-bold text-white">{doc.title}</h4>
                      </div>

                      <button
                        onClick={() => handleDeleteKnowledge(doc.id)}
                        className="text-slate-400 hover:text-rose-400 p-1 transition-colors"
                        title="Supprimer cette connaissance"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <p className="text-xs text-slate-300 mt-2 line-clamp-3 leading-relaxed">
                      {doc.content}
                    </p>

                    {doc.file_url && doc.doc_type === 'audio_note' && (
                      <div className="mt-2">
                        <audio controls src={doc.file_url} className="w-full h-8" />
                      </div>
                    )}

                    {doc.file_url && doc.doc_type !== 'audio_note' && (
                      <div className="mt-2">
                        <a
                          href={doc.file_url}
                          download={doc.source_filename || doc.title || 'document'}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-500/10 border border-sky-500/30 text-sky-300 hover:text-white text-[11px] font-medium transition-colors"
                        >
                          <Cloud className="h-3.5 w-3.5" />
                          <span>Backblaze B2 (Document)</span>
                          <Download className="h-3 w-3 ml-1" />
                        </a>
                      </div>
                    )}

                    <div className="mt-3 flex items-center justify-between text-[10px] text-slate-500">
                      <span>Indexé le {new Date(doc.created_at).toLocaleDateString('fr-FR')}</span>
                      {doc.tags && (
                        <span className="px-2 py-0.5 rounded bg-slate-700/60 text-slate-300">
                          {doc.tags}
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Radar des Frictions & Besoins (Admin only, FULL WIDTH) */}
          <div className="lg:col-span-12 bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-3 shadow-xl">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h3 className="text-sm font-bold text-white">Radar des Frictions & Questions sans réponse</h3>
                <p className="text-[11px] text-slate-400">
                  Détecte les écrans où les utilisateurs bloquent, lancent le GPS Visuel ou posent une question nouvelle.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  void fetchCacheStats();
                  void fetchInsights();
                }}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white transition-colors"
              >
                Actualiser le Radar
              </button>
            </div>
            {insights ? (
              <div className="space-y-4 pt-2">
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-bold">
                    <ThumbsUp className="w-3.5 h-3.5" />
                    {insights.feedbackUp || 0} utile(s)
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 font-bold">
                    <ThumbsDown className="w-3.5 h-3.5" />
                    {insights.feedbackDown || 0} à améliorer
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-3 space-y-2">
                    <h4 className="text-xs font-bold text-emerald-300">Écrans les plus sollicités ({insights.totalEventsTracked} événements)</h4>
                    {insights.frictionByScreen.length === 0 ? (
                      <p className="text-[11px] text-slate-500">Aucune friction signalée pour le moment.</p>
                    ) : (
                      insights.frictionByScreen.map((row) => (
                        <div key={row.screen} className="flex items-center justify-between text-[11px] text-slate-300 border-b border-slate-800/60 pb-1">
                          <span className="font-semibold text-white truncate">{row.screen}</span>
                          <span className="text-slate-400 shrink-0">
                            {row.count} act. · {row.gpsStarts} GPS · {row.rageClicks} bloc.
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-3 space-y-2">
                    <h4 className="text-xs font-bold text-amber-300">Questions sans réponse ({insights.unansweredQuestions.length})</h4>
                    {insights.unansweredQuestions.length === 0 ? (
                      <p className="text-[11px] text-slate-500">Toutes les questions récentes ont trouvé réponse.</p>
                    ) : (
                      insights.unansweredQuestions.slice(0, 8).map((q, i) => (
                        <div key={i} className="flex items-center justify-between gap-2 text-[11px] border-b border-slate-800/60 pb-1.5">
                          <div className="min-w-0">
                            <p className="text-slate-200 truncate">{q.question}</p>
                            <p className="text-[10px] text-slate-500">{q.role} · {q.screen}</p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={translatingFaq === i}
                              onClick={() => {
                                setKnowledgeTags(`radar,${q.screen}`);
                                void handleTranslateFaqQuestion(i, q.question);
                                knowledgeFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                              }}
                              className="p-1 rounded bg-slate-800 hover:bg-indigo-600 text-indigo-300 hover:text-white disabled:opacity-50"
                              title="Traduire en FR & pré-remplir"
                            >
                              <Languages className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setKnowledgeTitle(q.question.slice(0, 80));
                                setKnowledgeTags(`radar,${q.screen}`);
                                knowledgeFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                                window.setTimeout(() => knowledgeContentRef.current?.focus(), 350);
                              }}
                              className="px-2 py-1 rounded bg-slate-800 hover:bg-emerald-600 text-[10px] font-bold text-emerald-300 hover:text-white"
                            >
                              Pré-remplir FAQ
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">Cliquez sur « Actualiser le Radar » pour charger les données en direct.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
