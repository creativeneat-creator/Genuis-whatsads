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
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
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
  detectedLang?: string;
  replyLang?: string;
  translatedForAdmin?: string;
  originalContent?: string;
  targetLang?: string;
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
  const [panelError, setPanelError] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  const loadChatDetail = useCallback(async (id: string) => {
    setSelectedChatId(id);
    try {
      const res = await apiRequest<{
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
      }>(`/api/v1/advisor/admin/conversation/${id}`);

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
    } catch {}
  }, []);

  const fetchConversations = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await apiRequest<{ conversations: ConversationSummary[] }>(
          '/api/v1/advisor/admin/conversations'
        );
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
      } catch {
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
    } catch {}
  }, []);

  useEffect(() => {
    void fetchConversations();
    void fetchKnowledge();

    const interval = setInterval(() => {
      void fetchConversations(true);
      if (selectedChatId) {
        void loadChatDetail(selectedChatId);
      }
    }, 8000);

    return () => clearInterval(interval);
  }, [selectedChatId, fetchConversations, loadChatDetail, fetchKnowledge]);

  // Listen to real-time WebSocket advisor events for immediate UI + sound reaction
  useEffect(() => {
    const onAdvisorEvent = (e: Event) => {
      const custom = e as CustomEvent<{ type?: string; data?: Record<string, unknown> }>;
      const evt = custom.detail;
      if (!evt?.type) return;

      if (evt.type === 'advisor:human_requested' || evt.type === 'advisor:user_message') {
        if (soundEnabled && evt.type === 'advisor:human_requested') {
          playHumanHandoffChime();
        }
        void fetchConversations(true);
        const eventTicketId = typeof evt.data?.ticketId === 'string' ? evt.data.ticketId : null;
        if (selectedChatId && eventTicketId === selectedChatId) {
          void loadChatDetail(selectedChatId);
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
        void fetchConversations(true);
      }
    } catch {}
  };

  const handleReleaseToBot = async () => {
    if (!selectedChatId) return;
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
        void fetchConversations(true);
      }
    } catch {}
  };

  const handleSendReply = async () => {
    if (!selectedChatId || !replyText.trim()) return;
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
        void fetchConversations(true);
      }
    } catch {
    } finally {
      setSending(false);
    }
  };

  // Handle Document (PDF, Word, Excel, TXT, MD, CSV; >= 1 Mo routed to Cloudflare R2) and Audio Compression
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

    // 1. Audio files -> Compress in browser + FFmpeg server -> Cloudflare R2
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

    // 2. Binary documents (PDF, Word, Excel) OR ANY heavy document (>= 1 Mo, including TXT/MD/CSV) -> Server parse + Cloudflare R2 offload
    if (['pdf', 'docx', 'doc', 'xlsx', 'xls'].includes(ext) || isHeavyDoc) {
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
      } catch (err: unknown) {
        setPanelError(err instanceof Error ? err.message : 'Extraction du document impossible.');
      } finally {
        setIsParsingFile(false);
      }
      return;
    }

    // 3. Lightweight plain text / Markdown / CSV (< 1 Mo)
    setKnowledgeDocType(ext === 'csv' ? 'file_excel' : 'text');
    const reader = new FileReader();
    reader.onload = (event) => {
      setKnowledgeContent(String(event.target?.result || '').slice(0, 50000));
    };
    reader.readAsText(file);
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
          ? 'Document lourd stocké sur Cloudflare R2 et indexé dans la mémoire du Conseiller !'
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
    try {
      await apiRequest(`/api/v1/advisor/admin/knowledge/${id}`, { method: 'DELETE' });
      void fetchKnowledge();
    } catch {}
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
    if (!searchFilter.trim()) return true;
    const q = searchFilter.toLowerCase();
    return (
      c.userName.toLowerCase().includes(q) ||
      c.userEmail.toLowerCase().includes(q) ||
      c.roleContext.toLowerCase().includes(q) ||
      c.lastMessageSnippet.toLowerCase().includes(q)
    );
  });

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
                Conseiller WhatsAds Intégré (Sans API externe) &amp; Relais Humain
              </h2>
              {urgentCount > 0 && (
                <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-500/20 text-rose-300 border border-rose-500/40 animate-pulse">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {urgentCount} appel(s) urgent(s)
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">
              Moteur interne 100 % local : supervision en direct, relais support humain et enrichissement du cerveau (PDF, Word, Excel, Audio compressé)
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

              <div className="flex items-center gap-1 text-[11px]">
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
                  Appels Humains ({conversations.filter((c) => c.requiresHuman).length})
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

                <button
                  onClick={() => fetchConversations()}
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
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-xs text-white truncate max-w-[130px]">
                                {c.userName}
                              </span>
                              <span className="text-[10px] px-1.5 py-0.2 rounded font-medium bg-slate-700 text-slate-300 uppercase">
                                {c.roleContext}
                              </span>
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
                      {selectedChatDetails.clientLang && selectedChatDetails.clientLang !== 'fr' && (
                        <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-200 border border-indigo-500/40 font-semibold">
                          <Globe className="h-3 w-3" />
                          Langue client : {selectedChatDetails.clientLang}
                        </span>
                      )}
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

                  <div className="flex items-center gap-2">
                    {!selectedChatDetails.assignedAgentId ? (
                      <button
                        onClick={handleTakeOver}
                        className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-md flex items-center gap-1.5 transition-all"
                      >
                        <UserCheck className="h-4 w-4" />
                        Prendre la main
                      </button>
                    ) : (
                      <button
                        onClick={handleReleaseToBot}
                        className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-emerald-400 border border-emerald-500/30 flex items-center gap-1.5 transition-all"
                      >
                        <Bot className="h-4 w-4" />
                        Rendre la main au Bot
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
                  <div ref={chatBottomRef} />
                </div>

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
                    onChange={(e) => setReplyText(e.target.value)}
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
          <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-5">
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
                      onClick={() => {
                        setUploadFileName('');
                        setKnowledgeContent('');
                        setAudioFileUrl(null);
                        setAudioSavedPercent(0);
                        setDocFileUrl(null);
                        setDocSizeBytes(0);
                        setDocHeavyCloudflare(false);
                      }}
                      className="text-slate-400 hover:text-white shrink-0"
                    >
                      Retirer
                    </button>
                  </div>
                  {docHeavyCloudflare && docFileUrl && (
                    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-sky-500/10 border border-sky-500/30 text-sky-300 text-[11px]">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Cloud className="h-3.5 w-3.5" />
                        Document ≥ 1 Mo stocké sur Cloudflare R2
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
                          <span>Cloudflare R2 (Document lourd)</span>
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
        </div>
      )}
    </div>
  );
}
