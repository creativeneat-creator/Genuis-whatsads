import { useCallback, useEffect, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  Film,
  Link2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime } from '../lib/formatters.ts';

interface TikTokAccountItem {
  id: string;
  user_id: string;
  owner_role: string;
  authorized_client_id: string | null;
  tiktok_open_id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  scopes_granted: string | null;
  follower_count: number;
  following_count: number;
  likes_count: number;
  video_count: number;
  token_expires_at: string | null;
  status: string;
  last_synced_at: string | null;
}

interface TikTokVideoItem {
  id: string;
  title: string | null;
  video_description?: string | null;
  share_url: string | null;
  cover_image_url: string | null;
  create_time?: number | null;
  duration?: number | null;
  view_count: number;
  like_count: number;
  comment_count: number;
  share_count: number;
}

interface TikTokAssociationRow {
  id: string;
  tiktok_video_id: string;
  video_url: string | null;
  cover_image_url: string | null;
  title: string | null;
  mark_code: string;
  source_sha256: string | null;
  connected_account_id: string | null;
  status: string;
  created_at: string;
}

interface TikTokSnapshotRow {
  id: string;
  association_id: string;
  snapshot_window: string;
  source_type: string;
  view_count: number;
  like_count: number;
  comment_count: number;
  share_count: number;
  follower_count: number;
  delta_views: number;
  delta_followers: number;
  billable_delta_views: number;
  decision_code: string | null;
  proof_level: string | null;
  public_reason: string | null;
  captured_at: string;
}

interface TikTokLiveProofRow {
  id: string;
  proof_media_url: string;
  declared_views_count: number;
  validated_billable_views: number;
  proof_level: string;
  decision_code: string;
  public_reason: string | null;
  submitted_at: string;
}

interface ReservationTikTokWorkspace {
  reservation: {
    id: string;
    campaignId: string;
    billingModel: string;
    currency: string;
    reportedViews: number;
    verifiedViews: number;
    verificationStatus: string;
  };
  associations: TikTokAssociationRow[];
  separatedFamilies: {
    tiktokApiData: {
      snapshots: TikTokSnapshotRow[];
      latestSnapshot: TikTokSnapshotRow | null;
    };
    complementaryProofs: {
      marks: Array<{ associationId: string; tiktokVideoId: string; markCode: string; sourceSha256: string | null }>;
      liveScreenshots: TikTokLiveProofRow[];
    };
    whatsadsAttribution: {
      clicks: number;
      leads: number;
      conversions: number;
      attributionEvents: Array<{
        id: string;
        event_type: string;
        amount_minor: number;
        currency: string;
        postback_verified: number;
        created_at: string;
      }>;
    };
  };
}

interface TikTokConnectPanelProps {
  mode: 'publisher' | 'advertiser' | 'agency';
  clientId?: string;
  clientName?: string;
  reservationId?: string;
  campaignId?: string;
  billingModel?: string;
  currency?: string;
  compact?: boolean;
  onUpdated?: () => void;
}

export function TikTokConnectPanel({
  mode,
  clientId,
  clientName,
  reservationId,
  billingModel,
  compact = false,
  onUpdated,
}: TikTokConnectPanelProps) {
  const [configured, setConfigured] = useState(false);
  const [callbackUrl, setCallbackUrl] = useState('');
  const [accounts, setAccounts] = useState<TikTokAccountItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [copiedCallback, setCopiedCallback] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [oauthFallbackUrl, setOauthFallbackUrl] = useState<string | null>(null);

  // Video picker for connected account
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [videos, setVideos] = useState<TikTokVideoItem[]>([]);
  const [loadingVideos, setLoadingVideos] = useState(false);

  // Reservation TikTok Proof Workspace
  const [workspace, setWorkspace] = useState<ReservationTikTokWorkspace | null>(null);
  const [manualVideoUrl, setManualVideoUrl] = useState('');
  const [manualVideoTitle, setManualVideoTitle] = useState('');
  const [associating, setAssociating] = useState(false);

  // Snapshot & Live proof submission
  const [snapshotWindow, setSnapshotWindow] = useState<'T+2h' | 'T+6h' | 'T+12h' | 'T+24h'>('T+6h');
  const [manualViewCount, setManualViewCount] = useState('');
  const [manualLikeCount, setManualLikeCount] = useState('');
  const [manualCommentCount, setManualCommentCount] = useState('');
  const [manualShareCount, setManualShareCount] = useState('');
  const [manualFollowerCount, setManualFollowerCount] = useState('');
  const [submittingSnapshot, setSubmittingSnapshot] = useState(false);

  const [liveViewsCount, setLiveViewsCount] = useState('');
  const [uploadingLiveProof, setUploadingLiveProof] = useState(false);
  const [copiedMark, setCopiedMark] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = clientId ? `?clientId=${encodeURIComponent(clientId)}` : '';
      const statusRes = await apiRequest<{
        configured: boolean;
        callbackUrl: string;
        accounts: TikTokAccountItem[];
      }>(`/api/v1/tiktok/oauth/status${qs}`);

      setConfigured(Boolean(statusRes.configured));
      setCallbackUrl(statusRes.callbackUrl || '');
      const list = statusRes.accounts || [];
      setAccounts(list);
      if (list.length > 0 && !selectedAccountId) {
        setSelectedAccountId(list[0].id);
      }

      if (reservationId) {
        const ws = await apiRequest<ReservationTikTokWorkspace>(
          `/api/v1/tiktok/reservations/${reservationId}/workspace`
        );
        setWorkspace(ws);
      }
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Erreur de chargement TikTok Proof.');
    } finally {
      setLoading(false);
    }
  }, [clientId, reservationId, selectedAccountId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Listen for OAuth popup postMessage
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const origin = event.origin || '';
      const trusted = Boolean(origin) && origin === window.location.origin;
      if (!trusted) return;

      if (event.data?.type === 'WHATSADS_TIKTOK_OAUTH_SUCCESS') {
        const acc = event.data?.account as { displayName?: string; username?: string } | undefined;
        setErrorMsg(null);
        setOauthFallbackUrl(null);
        setStatusMsg(
          `Compte TikTok ${acc?.username ? `@${acc.username}` : acc?.displayName || ''} connecté à WhatsAds.`
        );
        void loadData();
        onUpdated?.();
      } else if (event.data?.type === 'WHATSADS_TIKTOK_OAUTH_ERROR') {
        setOauthFallbackUrl(null);
        setErrorMsg(String(event.data?.error || 'Autorisation TikTok annulée ou échouée.'));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [loadData, onUpdated]);

  const handleConnectOAuth = async () => {
    setConnecting(true);
    setErrorMsg(null);
    setOauthFallbackUrl(null);
    setStatusMsg(null);
    try {
      const qs = clientId ? `?clientId=${encodeURIComponent(clientId)}` : '';
      const res = await apiRequest<{ configured: boolean; url?: string; error?: string }>(
        `/api/v1/tiktok/oauth/url${qs}`
      );
      if (!res.configured || !res.url) {
        setErrorMsg(res.error || 'OAuth TikTok non configuré sur la plateforme.');
        return;
      }
      const popup = window.open(res.url, 'whatsads_tiktok_oauth', 'width=620,height=740');
      if (!popup) {
        setOauthFallbackUrl(res.url);
        setErrorMsg('Fenêtre bloquée par votre navigateur. Cliquez ci-dessous pour autoriser TikTok dans un nouvel onglet.');
      }
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Impossible d’ouvrir la connexion TikTok.');
    } finally {
      setConnecting(false);
    }
  };

  const handleRefreshAccount = async (accountId: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await apiRequest(`/api/v1/tiktok/accounts/${accountId}/refresh`, { method: 'POST' });
      setStatusMsg('Profil et compteurs TikTok synchronisés via Display API.');
      await loadData();
      onUpdated?.();
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Erreur synchronisation TikTok.');
    }
  };

  const handleDisconnectAccount = async (accountId: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await apiRequest(`/api/v1/tiktok/accounts/${accountId}`, { method: 'DELETE' });
      setStatusMsg('Compte TikTok révoqué et déconnecté.');
      if (selectedAccountId === accountId) {
        setSelectedAccountId('');
        setVideos([]);
      }
      await loadData();
      onUpdated?.();
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Erreur déconnexion TikTok.');
    }
  };

  const handleLoadVideos = async (accountId: string) => {
    if (!accountId) return;
    setLoadingVideos(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ videos: TikTokVideoItem[] }>(`/api/v1/tiktok/accounts/${accountId}/videos`);
      setVideos(res.videos || []);
      if (!res.videos || res.videos.length === 0) {
        setStatusMsg('Aucune vidéo renvoyée pour ce compte (vérifiez que le scope video.list est accordé).');
      }
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Impossible de lister les vidéos TikTok.');
    } finally {
      setLoadingVideos(false);
    }
  };

  const handleAssociateVideo = async (payload: {
    connectedAccountId?: string;
    tiktokVideoId?: string;
    videoUrl?: string;
    coverImageUrl?: string | null;
    title?: string | null;
  }) => {
    if (!reservationId) return;
    setAssociating(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiRequest<{ association: TikTokAssociationRow }>('/api/v1/tiktok/associations', {
        method: 'POST',
        body: {
          reservationId,
          ...payload,
        },
      });
      setStatusMsg(
        `Vidéo TikTok associée avec code WhatsAds TikTok Mark ${res.association.mark_code}.`
      );
      setManualVideoUrl('');
      setManualVideoTitle('');
      await loadData();
      onUpdated?.();
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Impossible d’associer cette vidéo TikTok.');
    } finally {
      setAssociating(false);
    }
  };

  const primaryAssociation = workspace?.associations?.[0] || null;

  const handleRecordSnapshot = async () => {
    if (!primaryAssociation) return;
    setSubmittingSnapshot(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const body: Record<string, unknown> = { snapshotWindow };
      if (manualViewCount.trim()) body.viewCount = Number(manualViewCount);
      if (manualLikeCount.trim()) body.likeCount = Number(manualLikeCount);
      if (manualCommentCount.trim()) body.commentCount = Number(manualCommentCount);
      if (manualShareCount.trim()) body.shareCount = Number(manualShareCount);
      if (manualFollowerCount.trim()) body.followerCount = Number(manualFollowerCount);

      const res = await apiRequest<{
        decision: string;
        proofLevel: string;
        billableDeltaViews: number;
        publicReason: string;
      }>(`/api/v1/tiktok/associations/${primaryAssociation.id}/snapshot`, {
        method: 'POST',
        body,
      });
      setStatusMsg(
        `Relevé ${snapshotWindow} enregistré · Décision ${res.decision} (${res.proofLevel}) · +${res.billableDeltaViews} vues documentées · ${res.publicReason}`
      );
      await loadData();
      onUpdated?.();
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Erreur enregistrement relevé TikTok.');
    } finally {
      setSubmittingSnapshot(false);
    }
  };

  const handleUploadLiveProof = async (file: File | undefined) => {
    if (!file || !primaryAssociation) return;
    setUploadingLiveProof(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Lecture fichier impossible.'));
        reader.readAsDataURL(file);
      });

      const fallbackViews =
        Number(liveViewsCount || manualViewCount || workspace?.separatedFamilies.tiktokApiData.latestSnapshot?.view_count || 0);

      const res = await apiRequest<{
        proofUrl: string;
        decision: string;
        proofLevel: string;
      }>(`/api/v1/tiktok/associations/${primaryAssociation.id}/live-proof`, {
        method: 'POST',
        body: {
          declaredViewsCount: fallbackViews,
          imageBase64: base64,
          fileName: file.name,
          mimeType: file.type || 'image/png',
        },
      });
      setStatusMsg(
        `Preuve complémentaire archivée sur le stockage sécurisé (${res.proofLevel} · Décision ${res.decision}).`
      );
      await loadData();
      onUpdated?.();
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Échec archivage preuve TikTok.');
    } finally {
      setUploadingLiveProof(false);
    }
  };

  const roleHeadline =
    mode === 'publisher'
      ? 'Compte TikTok Créateur & Preuves WhatsAds'
      : mode === 'agency'
      ? `Connexion TikTok Client${clientName ? ` · ${clientName}` : ''}`
      : 'Compte TikTok Entreprise (Annonceur)';

  const roleSubline =
    mode === 'publisher'
      ? 'OAuth officiel TikTok Login Kit · Lecture limitée aux statistiques vidéo autorisées'
      : mode === 'agency'
      ? 'Cloisonnement strict par mandat client : aucune statistique privée d’un créateur tiers n’est exposée'
      : 'Connectez uniquement le compte officiel de votre marque · Les statistiques privées des créateurs restent isolées';

  const latestSnap = workspace?.separatedFamilies.tiktokApiData.latestSnapshot || null;

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 p-4 sm:p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>WhatsAds TikTok Proof · OAuth Officiel</span>
          </div>
          <h4 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
            {roleHeadline}
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {roleSubline}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={connecting || (mode === 'agency' && !clientId)}
            onClick={() => void handleConnectOAuth()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 dark:bg-emerald-500 hover:bg-slate-800 dark:hover:bg-emerald-400 disabled:opacity-50 text-white dark:text-slate-950 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
          >
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            <span>{connecting ? 'Ouverture...' : 'Connecter TikTok'}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadData()}
            aria-label="Actualiser statut TikTok"
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Feedback messages */}
      {statusMsg && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
          <span>{statusMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-900 dark:text-rose-200 space-y-2">
          <div>{errorMsg}</div>
          {oauthFallbackUrl && (
            <a
              href={oauthFallbackUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold"
            >
              Ouvrir dans un nouvel onglet
            </a>
          )}
        </div>
      )}

      {/* Config notice when TikTok Client Key / Secret not set yet */}
      {!configured && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 space-y-2 text-xs text-amber-900 dark:text-amber-200">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="font-semibold">
              OAuth TikTok en attente des clés TikTok for Developers (Admin → Paramètres OAuth)
            </span>
            {callbackUrl && (
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(callbackUrl);
                  setCopiedCallback(true);
                  setTimeout(() => setCopiedCallback(false), 1800);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-[11px] font-semibold whitespace-nowrap shrink-0"
              >
                {copiedCallback ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedCallback ? 'Callback copié' : 'Copier Callback URL'}</span>
              </button>
            )}
          </div>
          {callbackUrl && (
            <div className="font-mono text-[11px] break-all text-slate-700 dark:text-slate-300">
              {callbackUrl}
            </div>
          )}
          <p className="text-[11px] text-amber-800 dark:text-amber-300/90">
            En attendant l’approbation de l’application TikTok, l’association par lien vidéo public et les preuves complémentaires WhatsAds restent opérationnelles ci-dessous.
          </p>
        </div>
      )}

      {/* Agency missing client mandate guard */}
      {mode === 'agency' && !clientId && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 text-xs text-slate-600 dark:text-slate-400">
          Sélectionnez d’abord un client mandaté ci-dessus pour connecter ou consulter son compte TikTok autorisé.
        </div>
      )}

      {/* Connected Accounts List */}
      {accounts.length === 0 ? (
        !compact && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-4 text-xs text-slate-600 dark:text-slate-400 space-y-1">
            <div className="font-semibold text-slate-800 dark:text-slate-200">
              Aucun compte TikTok connecté pour cet espace
            </div>
            <p>
              Permissions demandées lors de l’autorisation OAuth : lecture du profil public (`user.info.basic`, `user.info.profile`), statistiques du compte (`user.info.stats`) et liste des vidéos (`video.list`). Vos jetons restent chiffrés AES-256-GCM exclusivement côté serveur.
            </p>
          </div>
        )
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {accounts.map((acc) => (
            <div
              key={acc.id}
              className="p-3.5 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900"
            >
              <div className="flex items-center gap-3 min-w-0">
                {acc.avatar_url ? (
                  <img
                    src={acc.avatar_url}
                    alt={acc.display_name || acc.username || 'TikTok'}
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                    <Film className="w-4 h-4" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {acc.display_name || acc.username || 'Compte TikTok'}
                    {acc.username ? ` (@${acc.username})` : ''}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                    {Number(acc.follower_count || 0).toLocaleString('fr-FR')} abonnés ·{' '}
                    {Number(acc.video_count || 0).toLocaleString('fr-FR')} vidéos ·{' '}
                    Scopes : {acc.scopes_granted || 'user.info.basic'}
                  </div>
                  {acc.token_expires_at && (
                    <div className="text-[11px] text-slate-400 dark:text-slate-500 font-mono tabular-nums">
                      Expiration jeton : {formatDateTime(acc.token_expires_at)}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {reservationId && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedAccountId(acc.id);
                      void handleLoadVideos(acc.id);
                    }}
                    disabled={loadingVideos}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold whitespace-nowrap shrink-0"
                  >
                    <Film className="w-3.5 h-3.5" />
                    <span>{loadingVideos ? 'Chargement...' : 'Choisir vidéo'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleRefreshAccount(acc.id)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Synchroniser</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDisconnectAccount(acc.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800/70 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs font-semibold whitespace-nowrap shrink-0"
                  title="Révoquer et déconnecter"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Révoquer</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Video Picker from Connected Account (when reservationId active) */}
      {reservationId && videos.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5 bg-slate-50/70 dark:bg-slate-950/50">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Sélectionnez la vidéo TikTok de votre campagne ({videos.length})
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-64 overflow-y-auto">
            {videos.map((v) => (
              <button
                key={v.id}
                type="button"
                disabled={associating}
                onClick={() =>
                  void handleAssociateVideo({
                    connectedAccountId: selectedAccountId,
                    tiktokVideoId: v.id,
                    videoUrl: v.share_url || undefined,
                    coverImageUrl: v.cover_image_url,
                    title: v.title || v.video_description || null,
                  })
                }
                className="text-left p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-emerald-500 flex items-center gap-2.5 transition-colors"
              >
                {v.cover_image_url ? (
                  <img
                    src={v.cover_image_url}
                    alt={v.title || 'Vidéo TikTok'}
                    referrerPolicy="no-referrer"
                    className="w-10 h-14 rounded-lg object-cover shrink-0 bg-slate-100 dark:bg-slate-800"
                  />
                ) : (
                  <div className="w-10 h-14 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                    <Film className="w-4 h-4 text-slate-500" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate text-slate-900 dark:text-white">
                    {v.title || v.video_description || `Vidéo #${v.id.slice(-6)}`}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {v.view_count.toLocaleString('fr-FR')} vues · {v.like_count.toLocaleString('fr-FR')} likes
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Publisher Reservation TikTok Proof Section */}
      {mode === 'publisher' && reservationId && (
        <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          {/* Step 1: Associate Video + WhatsAds TikTok Mark */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                1. Association vidéo &amp; WhatsAds TikTok Mark {billingModel ? `(${billingModel})` : ''}
              </span>
              {primaryAssociation && (
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(primaryAssociation.mark_code);
                    setCopiedMark(primaryAssociation.mark_code);
                    setTimeout(() => setCopiedMark(null), 1800);
                  }}
                  className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
                >
                  {copiedMark === primaryAssociation.mark_code ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>Code Mark : {primaryAssociation.mark_code}</span>
                </button>
              )}
            </div>

            {primaryAssociation ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 dark:text-white truncate">
                    {primaryAssociation.title || `Vidéo TikTok #${primaryAssociation.tiktok_video_id}`}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    ID : {primaryAssociation.tiktok_video_id} · Mark : {primaryAssociation.mark_code}
                  </div>
                </div>
                {primaryAssociation.video_url && (
                  <a
                    href={primaryAssociation.video_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
                  >
                    <span>Voir la vidéo</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="url"
                  value={manualVideoUrl}
                  onChange={(e) => setManualVideoUrl(e.target.value)}
                  placeholder="Lien public vidéo TikTok (https://www.tiktok.com/@compte/video/...)"
                  className="sm:col-span-6 h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
                <input
                  type="text"
                  value={manualVideoTitle}
                  onChange={(e) => setManualVideoTitle(e.target.value)}
                  placeholder="Titre ou note courte (optionnel)"
                  className="sm:col-span-3 h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
                <button
                  type="button"
                  disabled={associating || !manualVideoUrl.trim()}
                  onClick={() =>
                    void handleAssociateVideo({
                      connectedAccountId: selectedAccountId || undefined,
                      videoUrl: manualVideoUrl.trim(),
                      title: manualVideoTitle.trim() || undefined,
                    })
                  }
                  className="sm:col-span-3 h-10 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  {associating ? 'Association...' : 'Associer la vidéo'}
                </button>
              </div>
            )}
          </div>

          {/* Step 2: Snapshots & Live Proof when video is associated */}
          {primaryAssociation && (
            <div className="space-y-3">
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                2. Relevé périodique API / Analytics &amp; Preuve complémentaire
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
                <select
                  value={snapshotWindow}
                  onChange={(e) => setSnapshotWindow(e.target.value as 'T+2h' | 'T+6h' | 'T+12h' | 'T+24h')}
                  className="h-10 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs"
                >
                  <option value="T+2h">T+2h</option>
                  <option value="T+6h">T+6h</option>
                  <option value="T+12h">T+12h</option>
                  <option value="T+24h">T+24h</option>
                </select>
                <input
                  type="number"
                  min={0}
                  value={manualViewCount}
                  onChange={(e) => setManualViewCount(e.target.value)}
                  placeholder="Vues (auto API)"
                  className="h-10 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs"
                />
                <input
                  type="number"
                  min={0}
                  value={manualLikeCount}
                  onChange={(e) => setManualLikeCount(e.target.value)}
                  placeholder="Likes"
                  className="h-10 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs"
                />
                <input
                  type="number"
                  min={0}
                  value={manualCommentCount}
                  onChange={(e) => setManualCommentCount(e.target.value)}
                  placeholder="Commentaires"
                  className="h-10 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs"
                />
                <input
                  type="number"
                  min={0}
                  value={manualShareCount}
                  onChange={(e) => setManualShareCount(e.target.value)}
                  placeholder="Partages"
                  className="h-10 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs"
                />
                <button
                  type="button"
                  disabled={submittingSnapshot}
                  onClick={() => void handleRecordSnapshot()}
                  className="h-10 px-3 rounded-xl bg-slate-900 dark:bg-emerald-500 hover:bg-slate-800 dark:hover:bg-emerald-400 disabled:opacity-50 text-white dark:text-slate-950 text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  {submittingSnapshot ? 'Analyse...' : 'Capturer relevé'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center text-xs">
                <input
                  type="number"
                  min={0}
                  value={manualFollowerCount}
                  onChange={(e) => setManualFollowerCount(e.target.value)}
                  placeholder="Abonnés actuels du compte (optionnel)"
                  className="sm:col-span-4 h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs"
                />
                <input
                  type="number"
                  min={0}
                  value={liveViewsCount}
                  onChange={(e) => setLiveViewsCount(e.target.value)}
                  placeholder="Vues visibles sur capture"
                  className="sm:col-span-4 h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs"
                />
                <label className="sm:col-span-4 h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap">
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {uploadingLiveProof ? 'Envoi sécurisé...' : 'Capture Live Analytics'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => void handleUploadLiveProof(e.target.files?.[0])}
                  />
                </label>
              </div>
            </div>
          )}

          {/* 3 Strictly Separated Data Families */}
          {workspace && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
              {/* Family A: TikTok API Data */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-1.5 bg-slate-50/50 dark:bg-slate-950/40">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  <Eye className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                  <span>A. Données API TikTok</span>
                </div>
                <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                  {Number(latestSnap?.view_count || workspace.reservation.reportedViews || 0).toLocaleString('fr-FR')} vues
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {Number(latestSnap?.like_count || 0).toLocaleString('fr-FR')} likes ·{' '}
                  {Number(latestSnap?.comment_count || 0).toLocaleString('fr-FR')} com. ·{' '}
                  {Number(latestSnap?.share_count || 0).toLocaleString('fr-FR')} partages
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                  Vues TikTok rapportées (non certifiées comme spectateurs humains uniques). Delta abonnés = croissance nette du compte.
                </p>
              </div>

              {/* Family B: Complementary Proofs */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-1.5 bg-slate-50/50 dark:bg-slate-950/40">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  <Camera className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>B. Preuves complémentaires</span>
                </div>
                <div className="text-base font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  {workspace.reservation.verifiedViews.toLocaleString('fr-FR')} vues P3
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {workspace.associations.length} vidéo(s) · {workspace.separatedFamilies.complementaryProofs.liveScreenshots.length} capture(s) archivée(s)
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                  Tolérance ré-encodage TikTok active · Archivage sécurisé.
                </p>
              </div>

              {/* Family C: WhatsAds Interactions */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-1.5 bg-slate-50/50 dark:bg-slate-950/40">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>C. Interactions WhatsAds</span>
                </div>
                <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                  {workspace.separatedFamilies.whatsadsAttribution.clicks.toLocaleString('fr-FR')} clics
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {workspace.separatedFamilies.whatsadsAttribution.leads} leads ·{' '}
                  {workspace.separatedFamilies.whatsadsAttribution.conversions} conversions
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                  Attribution mesurée directement par WhatsAds (lien bio, QR et postbacks).
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
