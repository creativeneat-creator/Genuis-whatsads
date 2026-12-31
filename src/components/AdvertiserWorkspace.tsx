import React, { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  BarChart3,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  MousePointerClick,
  Pause,
  Play,
  PlusCircle,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Wallet,
  Building2,
  FileText,
  AlertTriangle,
  RefreshCw,
  Edit3,
  Save,
  CheckCircle2,
  DollarSign,
  Palette,
  Globe,
  Phone,
  MapPin,
  Lightbulb,
  Upload,
  CreditCard,
  Trophy,
  Zap,
  Layers,
  ShoppingBag,
  Send,
  BookOpen,
  Square,
  Lock,
  Store,
  Film,
  Music2,
  Image as ImageIcon,
  Link2,
} from 'lucide-react';
import { ApiError, apiRequest, getAuthToken } from '../lib/api.ts';
import type { PayoutMethodType, PayoutPreference } from '../types/whatsads.ts';
import { formatDateTime, formatMoney } from '../lib/formatters.ts';
import { uploadMediaFile } from '../lib/mediaUpload.ts';
import { escapeHtml, exportHtmlToPdf } from '../lib/pdfExport.ts';
import { ConfirmModal, type ConfirmModalState } from './ConfirmModal.tsx';
import { SmartFilterBar } from './SmartFilterBar.tsx';
import { TipInPushBanner, TipsPanel } from './TipsPanel.tsx';
import { AppDownloadLinksBar } from './AppDownloadLinksBar.tsx';
import { TikTokConnectPanel } from './TikTokConnectPanel.tsx';
import { CommunityWorkspacePanel } from './CommunityWorkspacePanel.tsx';
import { RoleGuidePanel } from './RoleGuidePanel.tsx';
import { ExpressProductEditModal } from './ExpressProductEditModal.tsx';

const LazyLocalCommercePanel = React.lazy(() =>
  import('./LocalCommercePanel.tsx').then((m) => ({ default: m.LocalCommercePanel }))
);
const LazyWebCampaignStudioPanel = React.lazy(() =>
  import('./WebCampaignStudioPanel.tsx').then((m) => ({ default: m.WebCampaignStudioPanel }))
);
const LazySmartLinksPanel = React.lazy(() =>
  import('./SmartLinksPanel.tsx').then((m) => ({ default: m.SmartLinksPanel }))
);

interface CampaignItem {
  id: string;
  title: string;
  mode: string;
  objective: string;
  billing_model: string;
  channel_type: string;
  currency: string;
  budget_total_minor: number;
  budget_spent_minor: number;
  status: string;
  moderation_status: string;
  moderation_note?: string;
  moderation_reasons_json?: string;
  creative_json?: string;
  targeting_summary: string;
  valid_clicks: number;
  valid_leads: number;
  valid_conversions: number;
  blocked_fraud_events: number;
  reported_views?: number;
  verified_views?: number;
  estimated_views?: number;
  duration_days?: number;
  end_date?: string | null;
  is_flash_brief?: number | boolean;
  collectiveGoal?: {
    isViewGoal: boolean;
    targetViews: number;
    totalVerifiedViews: number;
    remainingViews: number | null;
    progressPercent: number;
    activePublishersCount: number;
    engagedPublishersCount: number;
    pendingSiblingsCount?: number;
    solidarityHoldActive: boolean;
    solidarityRatio?: number;
    graceHours?: number;
    graceHoursRemaining?: number;
    gracePolicyLabel?: string;
    durationDays?: number;
  } | null;
  escrowSummary?: {
    escrowRemainingMinor: number;
    lockedCommitmentMinor: number;
    releasableNowMinor: number;
    alreadyReleasedMinor: number;
    acceptedOrPublishedCount: number;
    openWorthCasesCount: number;
    pendingViewsReservationsCount: number;
  } | null;
}

interface AdvertiserProfile {
  id: string;
  user_id: string;
  company_name: string;
  sector: string;
  website_url?: string | null;
  logo_url?: string | null;
  brand_color?: string | null;
  city?: string | null;
  tax_id?: string | null;
  billing_address?: string | null;
  phone?: string | null;
}

const DEFAULT_ADVERTISER_PROFILE: AdvertiserProfile = {
  id: '',
  user_id: '',
  company_name: '',
  sector: 'Commerce',
  website_url: '',
  logo_url: '',
  brand_color: '#059669',
  city: '',
  tax_id: '',
  billing_address: '',
  phone: '',
};

export function AdvertiserWorkspace({
  onCreateCampaign,
  onEditDraftCampaign,
  onOpenStudio,
  initialTab = 'campaigns',
  requestedTab,
  requestedTabNonce,
  initialWebPrefill,
  onOpenTrafficMap,
  onUserFullNameChange,
}: {
  onCreateCampaign?: (prefill?: { url?: string; name?: string; imageUrl?: string; clientId?: string }) => void;
  onEditDraftCampaign?: (campaignId: string) => void;
  onOpenStudio?: () => void;
  onOpenTrafficMap?: (opts: { domainScope?: 'local_commerce'; campaignId?: string }) => void;
  initialTab?: 'campaigns' | 'web_ads' | 'local_commerce' | 'smart_links' | 'guide' | 'community' | 'profile' | 'tips';
  requestedTab?: 'campaigns' | 'web_ads' | 'local_commerce' | 'smart_links' | 'guide' | 'community' | 'profile' | 'tips';
  requestedTabNonce?: number;
  initialWebPrefill?: { url?: string; name?: string; imageUrl?: string; clientId?: string; nonce?: number } | null;
  onUserFullNameChange?: (fullName: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<'campaigns' | 'web_ads' | 'local_commerce' | 'smart_links' | 'guide' | 'community' | 'profile' | 'tips'>(
    requestedTab && requestedTabNonce && requestedTabNonce > 0 ? requestedTab : initialTab
  );
  const [webAdsPrefill, setWebAdsPrefill] = useState<{
    url?: string;
    name?: string;
    imageUrl?: string;
    clientId?: string;
    nonce?: number;
  } | null>(initialWebPrefill || null);
  const prevInitialTabRef = useRef(initialTab);
  useEffect(() => {
    if (prevInitialTabRef.current !== initialTab) {
      prevInitialTabRef.current = initialTab;
      setActiveTab(initialTab);
    }
  }, [initialTab]);
  useEffect(() => {
    if (requestedTab && requestedTabNonce && requestedTabNonce > 0) {
      setActiveTab(requestedTab);
    }
  }, [requestedTab, requestedTabNonce]);
  useEffect(() => {
    if (initialWebPrefill?.url || initialWebPrefill?.name) {
      setWebAdsPrefill({ ...initialWebPrefill, nonce: initialWebPrefill.nonce ?? Date.now() });
    }
  }, [initialWebPrefill]);

  const [campaigns, setCampaigns] = useState<CampaignItem[]>([]);
  const [filteredCampaigns, setFilteredCampaigns] = useState<CampaignItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [trackingInfo, setTrackingInfo] = useState<{
    links: Array<{ id: string; code: string; qr_data_url: string; destination_url: string }>;
    events: Array<{ id: string; event_type: string; status: string; rejection_reason: string | null; created_at: string }>;
  } | null>(null);
  const [forecastReality, setForecastReality] = useState<{
    initialForecast: { scenarios: Array<{ label: string; estimatedClicks: number; estimatedLeads: number; estimatedConversions: number }> } | null;
    actualResults: {
      clicks: number;
      leads: number;
      conversions: number;
      spendMinor: number;
      revenueMinor: number;
      reportedViews?: number;
      verifiedViews?: number;
      estimatedViews?: number;
    };
  } | null>(null);
  const [worthSummary, setWorthSummary] = useState<{
    worthProfile: { proof_mode: string; required_proof_level: string; schedule_preset: string; max_billable_views_cap: number | null } | null;
    levels: {
      p1DeclaredPublications: number;
      p2MediaAuthenticityChecked: number;
      p3DocumentedDisplayViews: number;
      p3ObservedViewsRaw: number;
      p4VerifiedInteractions: { clicks: number; leads: number; conversions: number };
    };
    proofSummary: { totalProofs: number; acceptedProofs: number; reviewProofs: number; flaggedOrRejectedProofs: number };
    generalDecisions: Array<{ proof_level: string; decision_code: string; public_reason: string; validated_billable_views: number; submitted_at: string }>;
  } | null>(null);
  const [tiktokSummary, setTiktokSummary] = useState<{
    campaignId: string;
    channelType: string;
    billingModel: string;
    currency: string;
    apiData: {
      totalReportedViews: number;
      totalLikes: number;
      totalComments: number;
      totalShares: number;
      totalBillableViews: number;
      note: string;
      associations: Array<{
        id: string;
        tiktok_video_id: string;
        video_url: string | null;
        title: string | null;
        mark_code: string;
        publisher_name: string;
      }>;
    };
    complementaryProofs: {
      associatedVideosCount: number;
      liveScreenshotsCount: number;
    };
    whatsadsAttribution: {
      clicks: number;
      leads: number;
      conversions: number;
      reversalsCount: number;
    };
  } | null>(null);
  const [tiktokUgcData, setTiktokUgcData] = useState<{
    campaignId: string;
    channelType: string;
    briefMode: 'ready_video' | 'creator_ugc';
    ugcFormat: string;
    ugcDurationSec: number;
    ugcConditions: string;
    requirePreApproval: boolean;
    whatsappBridgeEnabled: boolean;
    commentCodeEnabled: boolean;
    creators: Array<{
      reservation_id: string;
      status: string;
      ugc_draft_status: 'none' | 'submitted' | 'approved' | 'revision_requested';
      ugc_draft_video_url: string | null;
      ugc_draft_note: string | null;
      ugc_draft_submitted_at: string | null;
      ugc_draft_reviewed_at: string | null;
      ugc_draft_auto_approve_at: string | null;
      tiktok_comment_code: string | null;
      tiktok_comment_leads: number;
      reported_views: number;
      public_name: string;
      city: string | null;
      validated_clicks: number;
    }>;
  } | null>(null);
  const [ugcFeedbackDrafts, setUgcFeedbackDrafts] = useState<Record<string, string>>({});
  const [ugcActionLoadingId, setUgcActionLoadingId] = useState<string | null>(null);
  const [commentCodeInput, setCommentCodeInput] = useState('');
  const [commentCodeConfirming, setCommentCodeConfirming] = useState(false);
  const [abData, setAbData] = useState<{
    abTestEnabled: boolean;
    abAutoAllocate: boolean;
    winnerVariantId: string | null;
    variants: Array<{
      id: string;
      variant_label: string;
      headline: string;
      body_text: string | null;
      cta_text: string | null;
      weight_percent: number;
      impressions_count: number;
      clicks_count: number;
      conversions_count: number;
      is_winner: number;
    }>;
  } | null>(null);
  const [evaluatingAb, setEvaluatingAb] = useState(false);
  const [capiKit, setCapiKit] = useState<{
    campaignId: string;
    trackingCode: string;
    capiEndpoint: string;
    signatureHeader: string;
    sampleHmacSignature: string;
    ecommerceConfig: { platform?: string; catalogOrStoreUrl?: string; productReference?: string } | null;
    snippets: { whatsappCatalog: string; shopifyWebhook: string; woocommerceHook: string };
  } | null>(null);
  const [testingCapi, setTestingCapi] = useState(false);
  const [expressEditCamp, setExpressEditCamp] = useState<CampaignItem | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [campaignStudioMedia, setCampaignStudioMedia] = useState<{
    campaignId: string;
    hasAudioAssetLinked: boolean;
    audioPolicyNote: string | null;
    assets: Array<{
      id: string;
      assetKind: 'image' | 'video';
      title: string;
      aspectRatio: string;
      width: number | null;
      height: number | null;
      durationSec: number | null;
      sizeBytes: number;
      audioMixedTitle: string | null;
      previewUrl: string;
      thumbnailPreviewDataUrl: string | null;
      storagePurged: boolean;
      downloadStatus: {
        canDownloadOnce: boolean;
        downloadCount: number;
        downloadConsumed: boolean;
        lastDownloadedAt: string | null;
        publishedPostsCount: number;
        lockReason: string | null;
      };
      createdAt: string;
    }>;
  } | null>(null);
  const [downloadingStudioAssetId, setDownloadingStudioAssetId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [confirmModal, setConfirmModal] = useState<ConfirmModalState>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });
  const askConfirm = (opts: Omit<ConfirmModalState, 'isOpen'>) => {
    setConfirmModal({ ...opts, isOpen: true });
  };

  // Advertiser Profile & Personal Info State
  const [profile, setProfile] = useState<AdvertiserProfile>(DEFAULT_ADVERTISER_PROFILE);
  const [personalFullName, setPersonalFullName] = useState('');
  const [personalEmail, setPersonalEmail] = useState('');
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileSuccess, setProfileSuccess] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [payoutPref, setPayoutPref] = useState<PayoutPreference>({
    methodType: 'mobile_money',
    provider: 'MTN Mobile Money',
    account: '',
    accountName: '',
    updatedAt: null,
  });

  // Resubmit correction state
  const [editingRevisionCamp, setEditingRevisionCamp] = useState<CampaignItem | null>(null);
  const [revTitle, setRevTitle] = useState('');
  const [revHeadline, setRevHeadline] = useState('');
  const [revBody, setRevBody] = useState('');
  const [revMediaUrl, setRevMediaUrl] = useState('');
  const [revSubmitting, setRevSubmitting] = useState(false);
  const [uploadingRevMedia, setUploadingRevMedia] = useState(false);

  const loadCampaigns = useCallback(() => {
    apiRequest<{ campaigns: CampaignItem[] }>('/api/v1/campaigns')
      .then((res) => {
        const list = res.campaigns || [];
        setCampaigns(list);
        setFilteredCampaigns(list);
        if (!selectedId && list.length > 0) {
          setSelectedId(list[0].id);
        }
      })
      .catch(() => {});
  }, [selectedId]);

  const loadProfile = useCallback(() => {
    setProfileLoading(true);
    apiRequest<{
      profile: AdvertiserProfile | null;
      user?: { fullName?: string; email?: string; phone?: string | null } | null;
      payoutPreference?: PayoutPreference | null;
    }>('/api/v1/advertiser/profile')
      .then((res) => {
        if (res.profile) {
          setProfile({
            ...DEFAULT_ADVERTISER_PROFILE,
            ...res.profile,
            phone: res.profile.phone || res.user?.phone || '',
          });
        }
        if (res.user) {
          setPersonalFullName(res.user.fullName || '');
          setPersonalEmail(res.user.email || '');
        }
        if (res.payoutPreference) {
          setPayoutPref({
            methodType: res.payoutPreference.methodType || 'mobile_money',
            provider: res.payoutPreference.provider || 'MTN Mobile Money',
            account: res.payoutPreference.account || '',
            accountName: res.payoutPreference.accountName || '',
            updatedAt: res.payoutPreference.updatedAt || null,
          });
        }
      })
      .catch(() => {})
      .finally(() => setProfileLoading(false));
  }, []);

  useEffect(() => {
    loadCampaigns();
    loadProfile();
  }, [loadCampaigns, loadProfile]);

  useEffect(() => {
    if (!selectedId) return;
    apiRequest<typeof trackingInfo>(`/api/v1/campaigns/${selectedId}/tracking`)
      .then(setTrackingInfo)
      .catch((err) => console.warn('[WhatsAds Advertiser] Erreur chargement tracking campagne:', err));
    apiRequest<typeof forecastReality>(`/api/v1/campaigns/${selectedId}/forecast-reality`)
      .then(setForecastReality)
      .catch((err) => console.warn('[WhatsAds Advertiser] Erreur chargement forecast-reality:', err));
    apiRequest<typeof worthSummary>(`/api/v1/worth/campaigns/${selectedId}/summary`).then(setWorthSummary).catch(() => setWorthSummary(null));
    apiRequest<typeof tiktokSummary>(`/api/v1/tiktok/campaigns/${selectedId}/summary`).then(setTiktokSummary).catch(() => setTiktokSummary(null));
    apiRequest<NonNullable<typeof tiktokUgcData>>(`/api/v1/campaigns/${selectedId}/tiktok-ugc`).then(setTiktokUgcData).catch(() => setTiktokUgcData(null));
    apiRequest<NonNullable<typeof abData>>(`/api/v1/campaigns/${selectedId}/ab-variants`).then(setAbData).catch(() => setAbData(null));
    apiRequest<NonNullable<typeof capiKit>>(`/api/v1/campaigns/${selectedId}/capi-kit`).then(setCapiKit).catch(() => setCapiKit(null));
    apiRequest<NonNullable<typeof campaignStudioMedia>>(`/api/v1/campaigns/${selectedId}/studio-media`)
      .then(setCampaignStudioMedia)
      .catch(() => setCampaignStudioMedia(null));
  }, [selectedId]);

  const handleDownloadCampaignStudioMedia = (asset: NonNullable<typeof campaignStudioMedia>['assets'][number]) => {
    if (!asset.downloadStatus?.canDownloadOnce) {
      setActionErr(
        asset.downloadStatus?.lockReason ||
          'Téléchargement verrouillé tant que la campagne n’est pas validée et publiée par nos éditeurs.'
      );
      return;
    }
    askConfirm({
      title: 'Téléchargement unique HD (1 seule fois)',
      message: `Voulez-vous télécharger « ${asset.title} » (${asset.assetKind === 'video' ? 'Vidéo MP4 mixée avec son' : 'Image HD sans filigrane'}) ?\n\nAttention : chaque média de campagne n’est téléchargeable qu’une seule fois après publication.`,
      confirmLabel: 'Télécharger (1/1)',
      onConfirm: async () => {
        setDownloadingStudioAssetId(asset.id);
        setActionErr(null);
        try {
          const token = getAuthToken();
          const headers: Record<string, string> = {};
          if (token) headers['Authorization'] = `Bearer ${token}`;
          const res = await fetch(`/api/v1/ai-studio/assets/${asset.id}/download`, {
            credentials: 'include',
            cache: 'no-store',
            headers,
          });
          if (!res.ok) {
            const errJson = await res.json().catch(() => null);
            throw new Error(errJson?.error || 'Téléchargement refusé.');
          }
          const blob = await res.blob();
          const ext = asset.assetKind === 'video' ? 'mp4' : 'png';
          const safeName = `${asset.title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48) || 'whatsads_media'}.${ext}`;
          const blobUrl = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = blobUrl;
          a.download = safeName;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);

          setActionMsg(`Téléchargement unique HD effectué (${Math.round(blob.size / 1024)} Ko).`);
          if (selectedId) {
            const refreshed = await apiRequest<NonNullable<typeof campaignStudioMedia>>(
              `/api/v1/campaigns/${selectedId}/studio-media`
            ).catch(() => null);
            if (refreshed) setCampaignStudioMedia(refreshed);
          }
        } catch (err: unknown) {
          setActionErr(err instanceof Error ? err.message : 'Erreur téléchargement média.');
        } finally {
          setDownloadingStudioAssetId(null);
        }
      },
    });
  };

  const toggleStatus = (camp: CampaignItem) => {
    const next = camp.status === 'active' ? 'paused' : 'active';
    askConfirm({
      title: next === 'paused' ? 'Mettre en pause la campagne' : 'Réactiver la campagne',
      message: `Voulez-vous ${next === 'paused' ? 'suspendre temporairement' : 'relancer'} la diffusion de « ${camp.title} » ?`,
      confirmLabel: next === 'paused' ? 'Mettre en pause' : 'Réactiver',
      onConfirm: async () => {
        setActionErr(null);
        try {
          await apiRequest(`/api/v1/campaigns/${camp.id}/status`, {
            method: 'PATCH',
            body: { status: next },
          });
          setActionMsg(`Campagne ${next === 'paused' ? 'mise en pause' : 'réactivée'}.`);
          loadCampaigns();
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'Erreur changement statut campagne.';
          setActionErr(msg);
        }
      },
    });
  };

  const handleActivateDraft = (camp: CampaignItem) => {
    askConfirm({
      title: 'Payer et lancer ce brouillon',
      message: `Voulez-vous réserver ${formatMoney(camp.budget_total_minor, camp.currency)} depuis votre portefeuille et lancer « ${camp.title} » ?`,
      confirmLabel: 'Réserver & Lancer',
      onConfirm: async () => {
        setActionErr(null);
        try {
          await apiRequest(`/api/v1/campaigns/${camp.id}/status`, {
            method: 'PATCH',
            body: { status: 'active' },
          });
          setActionMsg(`Brouillon « ${camp.title} » lancé avec succès.`);
          loadCampaigns();
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'Impossible de lancer ce brouillon.';
          setActionErr(
            msg.includes('Solde insuffisant')
              ? `${msg} Rechargez votre portefeuille dans l'onglet Portefeuille ou modifiez le budget du brouillon.`
              : msg
          );
        }
      },
    });
  };

  const handleStopCampaign = async (camp: CampaignItem) => {
    setActionErr(null);
    let preview: {
      currency: string;
      budgetTotalMinor: number;
      budgetSpentMinor: number;
      escrowRemainingMinor: number;
      lockedCommitmentMinor: number;
      releasableNowMinor: number;
      acceptedOrPublishedCount: number;
      openWorthCasesCount: number;
      pendingViewsReservationsCount: number;
      proposedReservationsCount: number;
    } | null = null;

    try {
      preview = await apiRequest(`/api/v1/campaigns/${camp.id}/escrow-status`);
    } catch {
      // Fallback to local summary if preview fails
    }

    const curr = preview?.currency || camp.currency;
    const releasable = preview?.releasableNowMinor ?? camp.escrowSummary?.releasableNowMinor ?? Math.max(0, camp.budget_total_minor - camp.budget_spent_minor);
    const locked = preview?.lockedCommitmentMinor ?? camp.escrowSummary?.lockedCommitmentMinor ?? 0;
    const acceptedCnt = preview?.acceptedOrPublishedCount ?? camp.escrowSummary?.acceptedOrPublishedCount ?? 0;
    const pendingProofsCnt =
      (preview?.openWorthCasesCount ?? camp.escrowSummary?.openWorthCasesCount ?? 0) +
      (preview?.pendingViewsReservationsCount ?? camp.escrowSummary?.pendingViewsReservationsCount ?? 0);

    const detailLines: string[] = [];
    if (releasable > 0) {
      detailLines.push(
        `• ${formatMoney(releasable, curr)} de budget non engagé seront immédiatement débloqués et replacés sur votre solde disponible WhatsAds.`
      );
    }
    if (locked > 0) {
      detailLines.push(
        `• ${formatMoney(locked, curr)} restent temporairement sécurisés sous séquestre pour couvrir ${acceptedCnt} mission(s) déjà acceptée(s)/diffusée(s)${
          pendingProofsCnt > 0 ? ` et ${pendingProofsCnt} preuve(s)/vue(s) en attente de validation` : ''
        }. Tout reliquat non consommé sera automatiquement reversé sur votre solde disponible dès clôture.`
      );
    }
    if (releasable === 0 && locked === 0) {
      detailLines.push('• Aucune nouvelle diffusion ne sera acceptée et la campagne sera clôturée définitivement.');
    }

    askConfirm({
      title: 'Arrêter définitivement la campagne ?',
      message: `Vous êtes sur le point d’arrêter « ${camp.title} ».\n\n${detailLines.join('\n')}`,
      confirmLabel: releasable > 0 ? 'Arrêter & Récupérer le reliquat' : 'Confirmer l’arrêt',
      danger: true,
      onConfirm: async () => {
        setActionErr(null);
        try {
          const res = await apiRequest<{
            finalStatus: string;
            releasedMinor: number;
            lockedCommitmentMinor: number;
          }>(`/api/v1/campaigns/${camp.id}/stop`, {
            method: 'POST',
          });
          if (res.finalStatus === 'stopping') {
            setActionMsg(
              `Arrêt enregistré : ${formatMoney(res.releasedMinor, curr)} replacés sur votre solde disponible · ${formatMoney(
                res.lockedCommitmentMinor,
                curr
              )} restent sécurisés sous séquestre jusqu’à validation des diffusions acceptées.`
            );
          } else {
            setActionMsg(
              res.releasedMinor > 0
                ? `Campagne arrêtée : ${formatMoney(res.releasedMinor, curr)} ont été instantanément replacés sur votre solde disponible.`
                : 'Campagne arrêtée définitivement.'
            );
          }
          loadCampaigns();
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'Erreur lors de l’arrêt de la campagne.';
          setActionErr(msg);
        }
      },
    });
  };

  const copyTrackingUrl = async (code: string) => {
    const fullUrl = `${window.location.origin}/t/${code}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedCode(code);
      setActionMsg(`Lien de suivi copié : ${fullUrl}`);
      setTimeout(() => setCopiedCode(null), 2500);
    } catch {
      setActionMsg(`Lien de suivi : ${fullUrl}`);
    }
  };

  const handleEvaluateAb = async (campaignId: string) => {
    setEvaluatingAb(true);
    setActionErr(null);
    try {
      await apiRequest(`/api/v1/campaigns/${campaignId}/ab-variants/evaluate`, { method: 'POST' });
      const refreshed = await apiRequest<NonNullable<typeof abData>>(`/api/v1/campaigns/${campaignId}/ab-variants`);
      setAbData(refreshed);
      setActionMsg('Évaluation A/B effectuée : allocation 80% mise à jour selon le meilleur taux de conversion/clic.');
    } catch (e: unknown) {
      setActionErr(e instanceof Error ? e.message : 'Erreur évaluation A/B.');
    } finally {
      setEvaluatingAb(false);
    }
  };

  const handleReviewTikTokDraft = async (
    campaignId: string,
    reservationId: string,
    decision: 'approve' | 'request_revision'
  ) => {
    const feedback = (ugcFeedbackDrafts[reservationId] || '').trim();
    if (decision === 'request_revision' && !feedback) {
      setActionErr('Veuillez préciser en une phrase la retouche souhaitée avant d’envoyer.');
      return;
    }
    setUgcActionLoadingId(reservationId);
    setActionErr(null);
    try {
      await apiRequest(`/api/v1/campaigns/${campaignId}/tiktok-ugc/${reservationId}/review`, {
        method: 'POST',
        body: { decision, feedback: feedback || undefined },
      });
      const refreshed = await apiRequest<NonNullable<typeof tiktokUgcData>>(`/api/v1/campaigns/${campaignId}/tiktok-ugc`);
      setTiktokUgcData(refreshed);
      setUgcFeedbackDrafts((prev) => ({ ...prev, [reservationId]: '' }));
      setActionMsg(
        decision === 'approve'
          ? 'Brouillon vidéo approuvé : le créateur est notifié et peut publier sur TikTok.'
          : 'Demande de retouche envoyée au créateur.'
      );
    } catch (e: unknown) {
      setActionErr(e instanceof Error ? e.message : 'Erreur lors de la validation du brouillon.');
    } finally {
      setUgcActionLoadingId(null);
    }
  };

  const handleConfirmTikTokCommentCode = async (campaignId: string, codeOverride?: string) => {
    const code = (codeOverride ?? commentCodeInput).trim().toUpperCase();
    if (!code || code.length < 3) {
      setActionErr('Saisissez un code commentaire créateur valide (ex: AMIN-4F9A).');
      return;
    }
    setCommentCodeConfirming(true);
    setActionErr(null);
    try {
      const res = await apiRequest<{ publisherName: string; commentCode: string; tiktokCommentLeads: number }>(
        `/api/v1/campaigns/${campaignId}/tiktok-ugc/confirm-comment-code`,
        {
          method: 'POST',
          body: { commentCode: code },
        }
      );
      const refreshed = await apiRequest<NonNullable<typeof tiktokUgcData>>(`/api/v1/campaigns/${campaignId}/tiktok-ugc`);
      setTiktokUgcData(refreshed);
      if (!codeOverride) setCommentCodeInput('');
      setActionMsg(`Client attribué à ${res.publisherName} via le code ${res.commentCode} (${res.tiktokCommentLeads} au total).`);
    } catch (e: unknown) {
      setActionErr(e instanceof Error ? e.message : 'Code commentaire introuvable sur cette campagne.');
    } finally {
      setCommentCodeConfirming(false);
    }
  };

  const handleTriggerCapiTest = async (campaignId: string) => {
    setTestingCapi(true);
    setActionErr(null);
    try {
      await apiRequest(`/api/v1/campaigns/${campaignId}/capi-test`, {
        method: 'POST',
        body: {
          eventType: 'conversion',
          conversionValueMinor: 15000,
          platform: capiKit?.ecommerceConfig?.platform || 'whatsapp_catalog',
          source: capiKit?.ecommerceConfig?.platform || 'whatsapp_catalog',
        },
      });
      setActionMsg('Événement test boutique enregistré et attribué en temps réel.');
      loadCampaigns();
      const refreshed = await apiRequest<typeof trackingInfo>(`/api/v1/campaigns/${campaignId}/tracking`);
      setTrackingInfo(refreshed);
    } catch (e: unknown) {
      setActionErr(e instanceof Error ? e.message : 'Erreur test synchronisation boutique.');
    } finally {
      setTestingCapi(false);
    }
  };

  const handleExportCampaignPdf = (camp: CampaignItem) => {
    const views = camp.verified_views || camp.reported_views || camp.estimated_views || 0;
    const ctr = views > 0 ? `${((camp.valid_clicks / views) * 100).toFixed(2)}%` : '—';
    const spendPct = camp.budget_total_minor > 0 ? Math.round((camp.budget_spent_minor / camp.budget_total_minor) * 100) : 0;
    const revenue = forecastReality?.actualResults?.revenueMinor || 0;
    const roas = camp.budget_spent_minor > 0 && revenue > 0 ? `${(revenue / camp.budget_spent_minor).toFixed(2)}x` : '—';
    const abRows = (abData?.variants || [])
      .map(
        (v) =>
          `<tr><td><strong>Variante ${escapeHtml(v.variant_label)}${v.is_winner ? ' ★ Gagnante' : ''}</strong></td><td>${escapeHtml(v.headline)}</td><td style="text-align:right">${Number(v.weight_percent)}%</td><td style="text-align:right">${Number(v.clicks_count)} clics · ${Number(v.conversions_count)} ventes</td></tr>`
      )
      .join('');
    exportHtmlToPdf(
      `Bilan Exécutif Campagne — ${camp.title}`,
      `
        <p><strong>Annonceur :</strong> ${escapeHtml(profile.company_name || personalFullName || 'Annonceur WhatsAds')} · <strong>Canal :</strong> ${escapeHtml(camp.channel_type)} · <strong>Modèle :</strong> ${escapeHtml(camp.billing_model)} · <strong>Statut :</strong> ${escapeHtml(camp.status)}</p>
        <p><strong>Ciblage :</strong> ${escapeHtml(camp.targeting_summary)}</p>
        <table>
          <thead>
            <tr><th>Indicateur Clé</th><th>Valeur Certifiée</th><th>Détail / Efficacité</th></tr>
          </thead>
          <tbody>
            <tr><td>Budget Total / Consommé</td><td><strong>${escapeHtml(formatMoney(camp.budget_total_minor, camp.currency))}</strong> / ${escapeHtml(formatMoney(camp.budget_spent_minor, camp.currency))}</td><td>${spendPct}% consommé</td></tr>
            <tr><td>Vues / Portée Audience</td><td><strong>${views.toLocaleString('fr-FR')}</strong></td><td>${worthSummary ? `${worthSummary.levels.p3DocumentedDisplayViews.toLocaleString('fr-FR')} vues vérifiées` : 'Mesure certifiée'}</td></tr>
            <tr><td>Clics Validés Anti-Bot</td><td><strong>${camp.valid_clicks.toLocaleString('fr-FR')}</strong></td><td>CTR : ${escapeHtml(ctr)} · ${Number(camp.blocked_fraud_events)} bloqués</td></tr>
            <tr><td>Contacts &amp; Ventes</td><td><strong>${Number(camp.valid_leads)} leads / ${Number(camp.valid_conversions)} ventes</strong></td><td>Rentabilité estimée : ${escapeHtml(roas)}</td></tr>
          </tbody>
        </table>
        ${
          abRows
            ? `<h3 style="margin-top:16px">Performance Tests A/B</h3><table><thead><tr><th>Variante</th><th>Accroche</th><th style="text-align:right">Poids Budget</th><th style="text-align:right">Résultats</th></tr></thead><tbody>${abRows}</tbody></table>`
            : ''
        }
      `
    );
  };

  const handleUploadLogo = async (file: File) => {
    if (!profile) return;
    setUploadingLogo(true);
    setActionErr(null);
    try {
      const uploaded = await uploadMediaFile(file);
      setProfile({ ...profile, logo_url: uploaded.secureUrl });
      setActionMsg('Avatar / logo importé. Cliquez sur Enregistrer pour valider.');
    } catch (err: unknown) {
      setActionErr(err instanceof Error ? err.message : 'Impossible d’importer l’image.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSaveProfile = (e: FormEvent) => {
    e.preventDefault();
    askConfirm({
      title: 'Enregistrer votre profil annonceur',
      message: 'Confirmer la mise à jour de vos informations personnelles, entreprise, avatar et facturation ?',
      confirmLabel: 'Enregistrer',
      onConfirm: async () => {
        setProfileLoading(true);
        setProfileSuccess(false);
        setActionErr(null);
        try {
          await apiRequest('/api/v1/advertiser/profile', {
            method: 'PUT',
            body: {
              fullName: personalFullName,
              companyName: profile.company_name,
              sector: profile.sector,
              websiteUrl: profile.website_url,
              logoUrl: profile.logo_url,
              brandColor: profile.brand_color,
              city: profile.city,
              taxId: profile.tax_id,
              billingAddress: profile.billing_address,
              phone: profile.phone,
              payoutPreference:
                payoutPref.account.trim().length >= 3
                  ? {
                      methodType: payoutPref.methodType,
                      provider: payoutPref.provider.trim() || 'Mobile Money',
                      account: payoutPref.account.trim(),
                      accountName: payoutPref.accountName.trim() || personalFullName || profile.company_name,
                    }
                  : undefined,
            },
          });
          if (personalFullName.trim() && onUserFullNameChange) {
            onUserFullNameChange(personalFullName.trim());
          }
          setProfileSuccess(true);
          setTimeout(() => setProfileSuccess(false), 3000);
          loadProfile();
        } catch (err: unknown) {
          setActionErr(err instanceof Error ? err.message : 'Erreur sauvegarde profil.');
        } finally {
          setProfileLoading(false);
        }
      },
    });
  };

  const handleStartRevision = (camp: CampaignItem) => {
    setEditingRevisionCamp(camp);
    setRevTitle(camp.title);
    let parsedCreative = { headline: '', bodyText: '', mediaUrl: '' };
    try {
      if (camp.creative_json) parsedCreative = JSON.parse(camp.creative_json);
    } catch {}
    setRevHeadline(parsedCreative.headline || camp.title);
    setRevBody(parsedCreative.bodyText || '');
    setRevMediaUrl(parsedCreative.mediaUrl || '');
  };

  const handleUploadRevMedia = async (file: File) => {
    setUploadingRevMedia(true);
    setActionErr(null);
    try {
      const uploaded = await uploadMediaFile(file);
      setRevMediaUrl(uploaded.secureUrl);
      const sizeKb = Math.max(1, Math.round(uploaded.sizeBytes / 1024));
      const note = uploaded.compressed && uploaded.savedPercent ? ` (-${uploaded.savedPercent}%, ${sizeKb} Ko)` : ` (${sizeKb} Ko)`;
      setActionMsg(`Média de révision compressé et importé${note}.`);
    } catch (err: unknown) {
      setActionErr(err instanceof Error ? err.message : 'Impossible d’importer le média.');
    } finally {
      setUploadingRevMedia(false);
    }
  };

  const handleSubmitRevision = (e: FormEvent) => {
    e.preventDefault();
    if (!editingRevisionCamp) return;
    askConfirm({
      title: 'Renvoyer la campagne corrigée',
      message: 'Transmettre cette version corrigée à l’équipe de modération WhatsAds ?',
      confirmLabel: 'Envoyer pour validation',
      onConfirm: async () => {
        setRevSubmitting(true);
        setActionErr(null);
        try {
          await apiRequest(`/api/v1/advertiser/campaigns/${editingRevisionCamp.id}/resubmit`, {
            method: 'PUT',
            body: {
              title: revTitle,
              creative: {
                headline: revHeadline,
                bodyText: revBody,
                mediaUrl: revMediaUrl,
              },
            },
          });
          setEditingRevisionCamp(null);
          setActionMsg('Campagne corrigée et renvoyée pour modération.');
          loadCampaigns();
        } catch (err: unknown) {
          setActionErr(err instanceof Error ? err.message : 'Erreur renvoi pour modération.');
        } finally {
          setRevSubmitting(false);
        }
      },
    });
  };

  const exportDataJson = () => {
    askConfirm({
      title: 'Télécharger mes données',
      message: 'Télécharger une copie de sauvegarde de vos campagnes et de votre profil ?',
      confirmLabel: 'Télécharger',
      onConfirm: () => {
        const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify({ campaigns, profile }, null, 2));
        const dl = document.createElement('a');
        dl.setAttribute('href', dataStr);
        dl.setAttribute('download', `whatsads-export-annonceur-${new Date().toISOString().slice(0, 10)}.json`);
        dl.click();
      },
    });
  };

  const exportDataPdf = () => {
    askConfirm({
      title: 'Exporter le rapport PDF',
      message: 'Générer et imprimer votre rapport officiel d’activité Annonceur au format PDF ?',
      confirmLabel: 'Générer PDF',
      onConfirm: () => {
        exportHtmlToPdf(`
          <html>
            <head>
              <title>Rapport d'activité Annonceur WhatsAds</title>
              <style>
                body { font-family: sans-serif; padding: 24px; color: #0f172a; }
                h1 { color: #059669; }
                table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 12px; }
                th, td { border: 1px solid #cbd5e1; padding: 8px; text-align: left; }
                th { background: #f1f5f9; }
              </style>
            </head>
            <body>
              <h1>Rapport Officiel Annonceur — WhatsAds</h1>
              <p><strong>Entreprise :</strong> ${escapeHtml(profile?.company_name || 'Annonceur')}</p>
              <p><strong>Identifiant Fiscal (IFU) :</strong> ${escapeHtml(profile?.tax_id || 'Non renseigné')}</p>
              <p><strong>Campagnes totales :</strong> ${campaigns.length}</p>
              <table>
                <thead>
                  <tr>
                    <th>Titre</th>
                    <th>Canal</th>
                    <th>Modèle</th>
                    <th>Budget Total</th>
                    <th>Dépensé</th>
                    <th>Clics Valides</th>
                    <th>Statut</th>
                  </tr>
                </thead>
                <tbody>
                  ${campaigns
                    .map(
                      (c) => `<tr>
                        <td>${escapeHtml(c.title)}</td>
                        <td>${escapeHtml(c.channel_type)}</td>
                        <td>${escapeHtml(c.billing_model)}</td>
                        <td>${Number(c.budget_total_minor)} ${escapeHtml(c.currency)}</td>
                        <td>${Number(c.budget_spent_minor)} ${escapeHtml(c.currency)}</td>
                        <td>${Number(c.valid_clicks)}</td>
                        <td>${escapeHtml(c.status)} (${escapeHtml(c.moderation_status)})</td>
                      </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
              <hr style="margin-top:24px; border:none; border-top:1px solid #e2e8f0;"/>
              <p style="font-size:11px; color:#64748b;">Généré par WhatsAds le ${escapeHtml(new Date().toLocaleDateString('fr-FR'))}</p>
            </body>
          </html>
        `);
      },
    });
  };

  const selectedCamp = campaigns.find((c) => c.id === selectedId) || null;
  const primaryCurrency = campaigns[0]?.currency || 'XOF';
  const totalBudget = campaigns.reduce((acc, c) => acc + c.budget_total_minor, 0);
  const totalSpent = campaigns.reduce((acc, c) => acc + c.budget_spent_minor, 0);
  const totalViews = campaigns.reduce((acc, c) => acc + (c.verified_views || c.reported_views || c.estimated_views || 0), 0);
  const totalVerifiedViews = campaigns.reduce((acc, c) => acc + (c.verified_views || 0), 0);
  const totalClicks = campaigns.reduce((acc, c) => acc + c.valid_clicks, 0);
  const totalLeads = campaigns.reduce((acc, c) => acc + c.valid_leads, 0);
  const totalConversions = campaigns.reduce((acc, c) => acc + c.valid_conversions, 0);
  const totalBlocked = campaigns.reduce((acc, c) => acc + c.blocked_fraud_events, 0);

  // Check if any campaign needs revision
  const needsRevisionCamps = campaigns.filter((c) => c.moderation_status === 'needs_revision');

  return (
    <div className="space-y-4 sm:space-y-6">
      <TipInPushBanner onOpenTips={() => setActiveTab('tips')} />
      <AppDownloadLinksBar compact />

      {/* Top Navigation Tabs & Export Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/90 dark:border dark:border-slate-700/80 rounded-2xl overflow-x-auto max-w-full">
          <span className="hidden sm:inline-flex items-center px-2 text-[9px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 shrink-0">
            Acquisition
          </span>
          <button
            type="button"
            data-guide-target="tab-campaigns"
            onClick={() => setActiveTab('campaigns')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'campaigns'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            📢 Campagnes Social ({campaigns.length})
          </button>
          <button
            type="button"
            data-guide-target="tab-web_ads"
            onClick={() => setActiveTab('web_ads')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'web_ads'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Globe className="w-3.5 h-3.5 text-sky-600" /> Campagnes Web
          </button>
          <span aria-hidden="true" className="h-5 w-px bg-slate-300 dark:bg-slate-700 mx-0.5 shrink-0" />
          <span className="hidden sm:inline-flex items-center px-2 text-[9px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 shrink-0">
            Conversion
          </span>
          <button
            type="button"
            data-guide-target="tab-local_commerce"
            onClick={() => setActiveTab('local_commerce')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'local_commerce'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Store className="w-3.5 h-3.5 text-emerald-600" /> Vitrines &amp; Local
          </button>
          <button
            type="button"
            data-guide-target="tab-smart_links"
            onClick={() => setActiveTab('smart_links')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'smart_links'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Link2 className="w-3.5 h-3.5 text-emerald-600" /> Smart Links &amp; QR
          </button>
          <span aria-hidden="true" className="h-5 w-px bg-slate-300 dark:bg-slate-700 mx-0.5 shrink-0" />
          <button
            type="button"
            data-guide-target="tab-guide"
            onClick={() => setActiveTab('guide')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'guide'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 text-emerald-600" /> Guide Annonceur
          </button>
          <button
            type="button"
            data-guide-target="tab-community"
            onClick={() => setActiveTab('community')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              activeTab === 'community'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Trophy className="w-3.5 h-3.5 text-emerald-600" /> Community &amp; Parrainage
          </button>
          <button
            type="button"
            data-guide-target="tab-tips"
            onClick={() => setActiveTab('tips')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              activeTab === 'tips'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Lightbulb className="w-3.5 h-3.5 text-amber-500" /> Astuces
          </button>
          <button
            type="button"
            data-guide-target="tab-profile"
            onClick={() => setActiveTab('profile')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              activeTab === 'profile'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" /> Profil & Facturation
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 shrink-0">
          <button
            type="button"
            onClick={exportDataJson}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-100 text-xs font-semibold rounded-xl transition-all shadow-2xs whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 shrink-0" /> Télécharger mes données
          </button>
          <button
            type="button"
            onClick={exportDataPdf}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-700/60 text-emerald-800 dark:text-emerald-300 text-xs font-semibold rounded-xl transition-all shadow-2xs whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" /> Exporter PDF
          </button>
        </div>
      </div>

      {/* Revision Alerts Banner for Campaigns needing correction */}
      {needsRevisionCamps.length > 0 && (
        <div className="p-4 md:p-5 rounded-3xl bg-amber-50 border border-amber-300 shadow-sm space-y-3">
          <div className="flex items-center gap-2.5 text-amber-900 font-bold text-sm">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
            <span>
              {needsRevisionCamps.length} campagne(s) nécessite(nt) des modifications avant approbation :
            </span>
          </div>
          <div className="space-y-2">
            {needsRevisionCamps.map((nc) => {
              let reasons: string[] = [];
              try {
                reasons = JSON.parse(nc.moderation_reasons_json || '[]');
              } catch {}
              return (
                <div
                  key={nc.id}
                  className="p-3.5 rounded-2xl bg-white border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <span className="font-bold text-slate-900 text-sm">{nc.title}</span>
                    {nc.moderation_note && (
                      <p className="text-slate-600 italic">« {nc.moderation_note} »</p>
                    )}
                    {reasons.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {reasons.map((r, i) => (
                          <span
                            key={i}
                            className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-semibold"
                          >
                            {r}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleStartRevision(nc)}
                    className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-sm self-start sm:self-auto shrink-0"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Corriger & Renvoyer
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {actionMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-2xl p-3.5">
          {actionMsg}
        </div>
      )}
      {actionErr && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-2xl p-3.5">
          {actionErr}
        </div>
      )}

      {/* TAB 1: CAMPAIGNS & TRACKING */}
      {activeTab === 'campaigns' && (
        <div className="space-y-6">
          {/* Pre-campaign Local Commerce Maturity Shortcut */}
          <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/80 dark:bg-emerald-950/30 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs text-emerald-950 dark:text-emerald-100">
              <Store className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                <strong>Pas de site e-commerce ?</strong> Créez votre vitrine <strong>Vitrines &amp; Local</strong> en 2 minutes pour convertir vos clics Social &amp; Web en commandes WhatsApp vérifiées et suivre la rentabilité de vos ventes.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('local_commerce')}
              className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shrink-0 cursor-pointer"
            >
              Ouvrir Vitrines &amp; Local →
            </button>
          </div>
          {/* Executive Advertiser KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5 sm:gap-4">
            <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-3 sm:p-4 space-y-1 min-w-0">
              <div className="flex items-center justify-between gap-1.5 text-[11px] sm:text-xs text-slate-500">
                <span className="truncate">Budget total engagé</span>
                <Wallet className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-400 shrink-0" />
              </div>
              <div className="text-base sm:text-xl font-bold font-mono tabular-nums text-slate-900 truncate">
                {formatMoney(totalBudget, primaryCurrency)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-3 sm:p-4 space-y-1 min-w-0">
              <div className="flex items-center justify-between gap-1.5 text-[11px] sm:text-xs text-slate-500">
                <span className="truncate">Dépenses réelles</span>
                <TrendingUp className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600 shrink-0" />
              </div>
              <div className="text-base sm:text-xl font-bold font-mono tabular-nums text-slate-900 truncate">
                {formatMoney(totalSpent, primaryCurrency)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-3 sm:p-4 space-y-1 min-w-0">
              <div className="flex items-center justify-between gap-1.5 text-[11px] sm:text-xs text-slate-500">
                <span className="truncate">Vues campagne</span>
                <Eye className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-600 shrink-0" />
              </div>
              <div className="text-base sm:text-xl font-bold font-mono tabular-nums text-slate-900 truncate">
                {totalViews.toLocaleString('fr-FR')}{' '}
                <span className="text-[11px] font-normal text-slate-500">
                  {totalVerifiedViews > 0 ? `(${totalVerifiedViews.toLocaleString('fr-FR')} vérif.)` : 'vues'}
                </span>
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-3 sm:p-4 space-y-1 min-w-0">
              <div className="flex items-center justify-between gap-1.5 text-[11px] sm:text-xs text-slate-500">
                <span className="truncate">Clics boutons &amp; Contacts</span>
                <MousePointerClick className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600 shrink-0" />
              </div>
              <div className="text-base sm:text-xl font-bold font-mono tabular-nums text-slate-900 truncate">
                {totalClicks} <span className="text-[11px] sm:text-xs font-normal text-slate-500">/ {totalLeads} contacts</span>
              </div>
            </div>
            <div className="col-span-2 lg:col-span-1 bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-3 sm:p-4 space-y-1 min-w-0">
              <div className="flex items-center justify-between gap-1.5 text-[11px] sm:text-xs text-slate-500">
                <span className="truncate">Ventes &amp; Protection</span>
                <ShieldAlert className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-600 shrink-0" />
              </div>
              <div className="text-base sm:text-xl font-bold font-mono tabular-nums text-emerald-700 truncate">
                {totalConversions} <span className="text-[11px] sm:text-xs font-normal text-amber-700">/ {totalBlocked} bloqués</span>
              </div>
            </div>
          </div>

          {campaigns.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center space-y-3">
              <h3 className="text-sm font-bold text-slate-900">Aucune campagne créée pour le moment</h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Lancez une campagne Express en 3 minutes ou Avancée pour activer la diffusion auprès de nos éditeurs vérifiés.
              </p>
              {onCreateCampaign && (
                <button
                  type="button"
                  onClick={() => onCreateCampaign?.()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-2xl transition-colors"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  Créer une campagne
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <SmartFilterBar
                data={campaigns}
                searchPlaceholder="Rechercher une campagne par titre, canal, modèle..."
                searchKeys={['title', 'channel_type', 'billing_model', 'mode']}
                facets={[
                  { key: 'channel_type', label: 'Canal' },
                  { key: 'billing_model', label: 'Modèle' },
                  { key: 'moderation_status', label: 'Statut' },
                ]}
                onFiltered={setFilteredCampaigns}
              />

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Campaign List */}
                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-3xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">
                      Vos campagnes ({filteredCampaigns.length}{filteredCampaigns.length !== campaigns.length ? ` / ${campaigns.length}` : ''})
                    </span>
                    {onCreateCampaign && (
                      <button
                        type="button"
                        onClick={() => onCreateCampaign?.()}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:text-emerald-800"
                      >
                        <PlusCircle className="w-3.5 h-3.5" />
                        Nouvelle
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
                    {filteredCampaigns.map((c) => {
                      const pct = c.budget_total_minor > 0 ? Math.min(100, Math.round((c.budget_spent_minor / c.budget_total_minor) * 100)) : 0;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setSelectedId(c.id)}
                          className={`w-full text-left p-4 transition-colors hover:bg-slate-50 ${
                            selectedId === c.id ? 'bg-emerald-50/60 border-l-4 border-l-emerald-600' : ''
                          }`}
                        >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-900 truncate flex items-center gap-1.5">
                            {Number(c.is_flash_brief) === 1 && <Zap className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
                            <span className="truncate">{c.title}</span>
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            {c.status === 'draft' && (
                              <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-indigo-100 text-indigo-800">
                                Brouillon
                              </span>
                            )}
                            {c.status === 'stopping' && (
                              <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-100 text-amber-800">
                                Arrêt en cours
                              </span>
                            )}
                            {c.status === 'cancelled' && (
                              <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-rose-100 text-rose-800">
                                Arrêtée
                              </span>
                            )}
                            {c.status === 'paused' && (
                              <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-slate-200 text-slate-700">
                                En pause
                              </span>
                            )}
                            {c.status !== 'draft' && (
                              <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                                c.moderation_status === 'approved'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : c.moderation_status === 'needs_revision'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-slate-100 text-slate-700'
                              }`}>
                                {c.moderation_status === 'approved'
                                  ? 'Validée'
                                  : c.moderation_status === 'needs_revision'
                                  ? 'À corriger'
                                  : 'En vérification'}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="text-xs text-slate-500 mt-1">
                          {c.mode === 'express' ? 'Express' : 'Avancée'} · {c.billing_model} · {c.channel_type.replace(/_/g, ' ')} · {c.duration_days || 3}j
                        </div>
                        <div className="mt-2.5 w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div className="h-full bg-emerald-600 rounded-full" style={{ width: `${pct}%` }} />
                        </div>
                        <div className="mt-2 flex items-center justify-between text-xs font-mono tabular-nums gap-2">
                          <span className="text-slate-700">
                            {formatMoney(c.budget_spent_minor, c.currency)} / {formatMoney(c.budget_total_minor, c.currency)}
                          </span>
                          <span className="text-emerald-700">
                            {(c.verified_views || c.reported_views || c.estimated_views || 0).toLocaleString('fr-FR')} vues · {c.valid_clicks} clics · {c.valid_conversions} ventes
                          </span>
                        </div>
                        {c.collectiveGoal && (
                          <div className="mt-1.5 text-[11px] text-slate-600 flex items-center justify-between gap-2">
                            <span>
                              {c.collectiveGoal.activePublishersCount} éditeur(s) · Clôture auto à 100%
                            </span>
                            {c.collectiveGoal.targetViews > 0 && (
                              <span className="font-mono font-bold text-slate-800">
                                {c.collectiveGoal.totalVerifiedViews.toLocaleString('fr-FR')} / {c.collectiveGoal.targetViews.toLocaleString('fr-FR')} vues
                              </span>
                            )}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Selected Campaign Detail, Tracking WhatsAds & Forecast vs Reality */}
              {selectedCamp && (
                <div className="lg:col-span-7 space-y-5">
                  <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="text-base font-bold text-slate-900">{selectedCamp.title}</h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {selectedCamp.targeting_summary} · Durée {selectedCamp.duration_days || 3} jour(s)
                          {selectedCamp.end_date ? ` · Expire le ${formatDateTime(selectedCamp.end_date)}` : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {selectedCamp.moderation_status === 'needs_revision' && (
                          <button
                            type="button"
                            onClick={() => handleStartRevision(selectedCamp)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold"
                          >
                            <Edit3 className="w-3.5 h-3.5" /> Corriger l'annonce
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setExpressEditCamp(selectedCamp)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold cursor-pointer"
                        >
                          <ShoppingBag className="w-3.5 h-3.5" /> Produit express &amp; stock
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportCampaignPdf(selectedCamp)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold"
                        >
                          <FileText className="w-3.5 h-3.5" /> Bilan PDF Campagne
                        </button>
                        {selectedCamp.status === 'draft' && (
                          <>
                            {onEditDraftCampaign && (
                              <button
                                type="button"
                                onClick={() => onEditDraftCampaign(selectedCamp.id)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" /> Reprendre / Modifier
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleActivateDraft(selectedCamp)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5" /> Payer &amp; Lancer
                            </button>
                          </>
                        )}
                        {(selectedCamp.status === 'active' || selectedCamp.status === 'paused') && (
                          <button
                            type="button"
                            onClick={() => toggleStatus(selectedCamp)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 rounded-xl text-xs font-medium hover:bg-slate-50"
                          >
                            {selectedCamp.status === 'active' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                            {selectedCamp.status === 'active' ? 'Mettre en pause' : 'Réactiver'}
                          </button>
                        )}
                        {['active', 'paused', 'draft'].includes(selectedCamp.status) && (
                          <button
                            type="button"
                            onClick={() => handleStopCampaign(selectedCamp)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-rose-300 text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-xl text-xs font-bold"
                          >
                            <Square className="w-3.5 h-3.5" />
                            Arrêter &amp; Récupérer
                          </button>
                        )}
                      </div>
                    </div>

                    {selectedCamp.status === 'stopping' && (
                      <div className="rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
                        <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-bold">Arrêt demandé · Séquestre engagé sécurisé</div>
                          <p className="mt-0.5 text-[11px] leading-relaxed">
                            Les propositions non acceptées ont été annulées et leur part a été libérée.{' '}
                            <strong>
                              {formatMoney(selectedCamp.escrowSummary?.lockedCommitmentMinor || 0, selectedCamp.currency)}
                            </strong>{' '}
                            restent temporairement bloqués pour couvrir les missions déjà acceptées / vues en attente de validation ; tout reliquat non utilisé sera reversé automatiquement sur votre solde disponible à clôture.
                          </p>
                        </div>
                      </div>
                    )}
                    {selectedCamp.status === 'cancelled' && (selectedCamp.escrowSummary?.alreadyReleasedMinor || 0) > 0 && (
                      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 px-4 py-2.5 text-xs text-emerald-900 flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                        <span>
                          Campagne arrêtée ·{' '}
                          <strong>
                            {formatMoney(selectedCamp.escrowSummary?.alreadyReleasedMinor || 0, selectedCamp.currency)}
                          </strong>{' '}
                          reversés sur votre solde disponible WhatsAds.
                        </span>
                      </div>
                    )}

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t border-slate-100 text-xs">
                      <div>
                        <div className="text-slate-500">Vues (Audience)</div>
                        <div className="text-lg font-bold font-mono tabular-nums text-sky-700">
                          {(selectedCamp.verified_views || selectedCamp.reported_views || selectedCamp.estimated_views || 0).toLocaleString('fr-FR')}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {(selectedCamp.verified_views || 0) > 0
                            ? 'Vues vérifiées'
                            : (selectedCamp.reported_views || 0) > 0
                            ? 'Vues déclarées éditeur'
                            : 'Estimation audience'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Clics validés (boutons)</div>
                        <div className="text-lg font-bold font-mono tabular-nums text-slate-900">{selectedCamp.valid_clicks}</div>
                        <div className="text-[10px] text-slate-400">
                          {(() => {
                            const v = selectedCamp.verified_views || selectedCamp.reported_views || selectedCamp.estimated_views || 0;
                            return v > 0 ? `CTR ${((selectedCamp.valid_clicks / v) * 100).toFixed(2)}%` : 'CTR en attente';
                          })()}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Contacts reçus</div>
                        <div className="text-lg font-bold font-mono tabular-nums text-slate-900">{selectedCamp.valid_leads}</div>
                      </div>
                      <div>
                        <div className="text-slate-500">Ventes</div>
                        <div className="text-lg font-bold font-mono tabular-nums text-emerald-700">{selectedCamp.valid_conversions}</div>
                      </div>
                      <div>
                        <div className="text-slate-500 flex items-center gap-1">
                          <ShieldAlert className="w-3 h-3 text-amber-600" /> Clics bloqués
                        </div>
                        <div className="text-lg font-bold font-mono tabular-nums text-amber-700">{selectedCamp.blocked_fraud_events}</div>
                      </div>
                    </div>
                  </div>

                  {/* Coffre-Fort Médias AI Studio (Image & Vidéo séparées · 1 seul téléchargement après publication) */}
                  {campaignStudioMedia &&
                    (campaignStudioMedia.assets.length > 0 || campaignStudioMedia.hasAudioAssetLinked) && (
                      <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                            <ShieldCheck className="w-4 h-4 text-emerald-600" />
                            <span>Coffre-Fort Médias Studio Créa (Image &amp; Vidéo)</span>
                          </div>
                          <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">
                            1 téléchargement HD par média après publication
                          </span>
                        </div>

                        {campaignStudioMedia.audioPolicyNote && (
                          <div className="rounded-2xl bg-indigo-50 border border-indigo-200 px-3.5 py-2.5 text-xs text-indigo-950 flex items-center gap-2">
                            <Music2 className="w-4 h-4 text-indigo-700 shrink-0" />
                            <span>{campaignStudioMedia.audioPolicyNote}</span>
                          </div>
                        )}

                        <div className="grid grid-cols-1 gap-3">
                          {campaignStudioMedia.assets.map((item) => {
                            const ds = item.downloadStatus;
                            return (
                              <div
                                key={item.id}
                                className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 flex flex-wrap items-center justify-between gap-3"
                              >
                                <div className="flex items-center gap-3 min-w-0 flex-1">
                                  <div className="w-12 h-12 rounded-xl overflow-hidden bg-slate-900 border border-slate-200 flex items-center justify-center shrink-0 select-none">
                                    {item.thumbnailPreviewDataUrl ? (
                                      <img
                                        src={item.thumbnailPreviewDataUrl}
                                        alt={item.title}
                                        draggable={false}
                                        onContextMenu={(e) => e.preventDefault()}
                                        className="w-full h-full object-cover"
                                      />
                                    ) : item.assetKind === 'video' ? (
                                      <Film className="w-5 h-5 text-emerald-400" />
                                    ) : (
                                      <ImageIcon className="w-5 h-5 text-emerald-400" />
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="text-xs font-bold text-slate-900 truncate flex flex-wrap items-center gap-1.5">
                                      <span>{item.title}</span>
                                      <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-800 text-[10px] font-bold">
                                        {item.assetKind === 'video' ? 'Vidéo MP4' : 'Image HD'}
                                      </span>
                                    </div>
                                    <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                                      <span>{item.aspectRatio}</span>
                                      <span>·</span>
                                      <span>{Math.max(1, Math.round((item.sizeBytes || 0) / 1024))} Ko</span>
                                      {item.audioMixedTitle && (
                                        <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                          <Music2 className="w-3 h-3" />
                                          Vidéo + son « {item.audioMixedTitle} » mixés
                                        </span>
                                      )}
                                    </div>
                                    {!ds.canDownloadOnce && (
                                      <div className="text-[11px] mt-1 font-medium text-amber-800 flex items-center gap-1">
                                        {ds.downloadConsumed ? (
                                          <>
                                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                            <span className="text-slate-600">
                                              Téléchargement unique déjà consommé (1/1)
                                            </span>
                                          </>
                                        ) : (
                                          <>
                                            <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                            <span>
                                              {ds.lockReason || 'En attente de validation et publication par nos éditeurs'}
                                            </span>
                                          </>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                </div>

                                <div className="shrink-0">
                                  {ds.canDownloadOnce ? (
                                    <button
                                      type="button"
                                      disabled={downloadingStudioAssetId === item.id}
                                      onClick={() => handleDownloadCampaignStudioMedia(item)}
                                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5"
                                    >
                                      <Download className="w-3.5 h-3.5" />
                                      {downloadingStudioAssetId === item.id
                                        ? 'Téléchargement...'
                                        : 'Télécharger HD (1 seule fois)'}
                                    </button>
                                  ) : ds.downloadConsumed ? (
                                    <span className="px-3 py-1.5 rounded-xl bg-slate-200 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1">
                                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                                      Téléchargé (1/1)
                                    </span>
                                  ) : (
                                    <span className="px-3 py-1.5 rounded-xl bg-amber-100 text-amber-900 text-[11px] font-bold inline-flex items-center gap-1">
                                      <Lock className="w-3.5 h-3.5" />
                                      Filigrané ({ds.publishedPostsCount} pub.)
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                  {/* Confiance Annonceur : Répartition Anti-Monopole, Durée Max & Zéro Vue Fantôme */}
                  {selectedCamp.collectiveGoal && (
                    <div className="bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-800/60 rounded-3xl p-4 sm:p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-950 dark:text-emerald-200">
                          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span>Garantie de Confiance &amp; Protection Budgétaire WhatsAds</span>
                        </div>
                        <span className="font-mono text-[10px] font-bold px-2.5 py-1 rounded-full bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300">
                          {selectedCamp.collectiveGoal.solidarityHoldActive
                            ? `Partage solidaire actif · reste ${selectedCamp.collectiveGoal.graceHoursRemaining ?? selectedCamp.collectiveGoal.graceHours ?? 12}h (${Math.round((selectedCamp.collectiveGoal.solidarityRatio || 0.65) * 100)} %)`
                            : selectedCamp.status === 'completed'
                            ? 'Clôturée à 100 % · Budget protégé'
                            : selectedCamp.collectiveGoal.graceHours === 0
                            ? `${selectedCamp.billing_model} · Allocation dédiée`
                            : 'Livraison collective ouverte jusqu’à 100 %'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]">
                        <div className="rounded-2xl bg-white/90 dark:bg-slate-900/85 border border-emerald-100 dark:border-slate-800 p-3 space-y-1">
                          <div className="font-bold text-slate-900 dark:text-white">
                            1. Répartition Anti-Monopole ({selectedCamp.collectiveGoal.activePublishersCount} éditeur(s))
                          </div>
                          <p className="text-slate-600 dark:text-slate-300 leading-snug">
                            {selectedCamp.collectiveGoal.graceHours === 0
                              ? `Modèle ${selectedCamp.billing_model} : allocation individuelle dédiée avec remplacement Vague 2 sur refus.`
                              : `Dès 2 éditeurs, aucun compte ne capte 100 % seul (plafond temporaire 65 % / 60 % pendant ${selectedCamp.collectiveGoal.graceHours ?? 12}h), avec relance Vague 2 sur refus.`}
                          </p>
                        </div>
                        <div className="rounded-2xl bg-white/90 dark:bg-slate-900/85 border border-emerald-100 dark:border-slate-800 p-3 space-y-1">
                          <div className="font-bold text-slate-900 dark:text-white">
                            2. Durée max {selectedCamp.duration_days || 3}j &amp; Clôture 100 %
                          </div>
                          <p className="text-slate-600 dark:text-slate-300 leading-snug">
                            Dès que le budget ou l’objectif collectif est atteint à 100 %, la campagne ferme sans dépassement ; tout reliquat non consommé à échéance reste acquis.
                          </p>
                        </div>
                        <div className="rounded-2xl bg-white/90 dark:bg-slate-900/85 border border-emerald-100 dark:border-slate-800 p-3 space-y-1">
                          <div className="font-bold text-slate-900 dark:text-white">
                            3. Anti-VPN &amp; Zéro Vue Fantôme (0 F)
                          </div>
                          <p className="text-slate-600 dark:text-slate-300 leading-snug">
                            Clics VPN/Proxy/WebRTC, captures manquées et vues hors pays ciblés sont facturés 0 F ; seul l’engagement certifié multi-pays (P3/Télémétrie) validé avant clôture est débité et scellé en preuve SHA-256.
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-emerald-900 dark:text-emerald-300 pt-1">
                        <span>
                          Avancement collectif : {selectedCamp.collectiveGoal.progressPercent}%
                          {selectedCamp.collectiveGoal.targetViews > 0
                            ? ` (${selectedCamp.collectiveGoal.totalVerifiedViews.toLocaleString('fr-FR')} / ${selectedCamp.collectiveGoal.targetViews.toLocaleString('fr-FR')} vues)`
                            : ''}
                        </span>
                        {selectedCamp.collectiveGoal.gracePolicyLabel && (
                          <span className="text-slate-600 dark:text-slate-400">
                            Règle fenêtre : {selectedCamp.collectiveGoal.gracePolicyLabel}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Prévisions -> Résultats réels */}
                  {forecastReality && (
                    <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-3">
                      <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                        <BarChart3 className="w-4 h-4 text-emerald-600" />
                        Prévisions vs Résultats réels
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3">
                          <div className="text-slate-500">Prévision estimée</div>
                          <div className="font-mono font-semibold mt-1">
                            {forecastReality.initialForecast?.scenarios?.[1]?.estimatedClicks ?? '—'} clics
                          </div>
                        </div>
                        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3">
                          <div className="text-slate-500">Résultat réel</div>
                          <div className="font-mono font-semibold text-emerald-700 mt-1">
                            {(forecastReality.actualResults.verifiedViews || forecastReality.actualResults.reportedViews || forecastReality.actualResults.estimatedViews || 0).toLocaleString('fr-FR')} vues · {forecastReality.actualResults.clicks} clics · {forecastReality.actualResults.conversions} ventes
                          </div>
                        </div>
                        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3">
                          <div className="text-slate-500">Dépense réelle</div>
                          <div className="font-mono font-semibold mt-1">
                            {formatMoney(forecastReality.actualResults.spendMinor, selectedCamp.currency)}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* WORTH P1–P4 Quality Synthesis (Confidentiality-safe reporting) */}
                  {worthSummary && (
                    <div className="bg-slate-950 text-white border border-slate-800 rounded-3xl p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                            Protocole WhatsAds · Niveaux de Preuve P1 – P4
                          </div>
                          <h4 className="text-sm font-bold text-white mt-0.5">
                            Synthèse Qualité &amp; Vues Documentées (transparence sans surenchère)
                          </h4>
                        </div>
                        {worthSummary.worthProfile && (
                          <span className="font-mono text-[11px] text-emerald-300 bg-emerald-950/60 border border-emerald-500/30 px-2.5 py-1 rounded-lg">
                            {worthSummary.worthProfile.proof_mode.replace(/WORTH/gi, 'WHATSADS')}
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                        <div className="rounded-2xl bg-slate-900 border border-slate-800 p-3">
                          <div className="text-[10px] font-mono text-slate-400">P1 · DÉCLARATIF</div>
                          <div className="text-lg font-bold font-mono tabular-nums text-white mt-0.5">
                            {worthSummary.levels.p1DeclaredPublications}
                          </div>
                          <div className="text-[11px] text-slate-400">Publications déclarées</div>
                        </div>
                        <div className="rounded-2xl bg-slate-900 border border-slate-800 p-3">
                          <div className="text-[10px] font-mono text-sky-400">P2 · MÉDIA AUTHENTIQUE</div>
                          <div className="text-lg font-bold font-mono tabular-nums text-sky-300 mt-0.5">
                            {worthSummary.levels.p2MediaAuthenticityChecked}
                          </div>
                          <div className="text-[11px] text-slate-400">Captures analysées ({worthSummary.proofSummary.acceptedProofs} validées)</div>
                        </div>
                        <div className="rounded-2xl bg-slate-900 border border-emerald-500/30 p-3">
                          <div className="text-[10px] font-mono text-emerald-400">P3 · VUES DOCUMENTÉES</div>
                          <div className="text-lg font-bold font-mono tabular-nums text-emerald-300 mt-0.5">
                            {worthSummary.levels.p3DocumentedDisplayViews.toLocaleString('fr-FR')}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            Sur {worthSummary.levels.p3ObservedViewsRaw.toLocaleString('fr-FR')} observées
                          </div>
                        </div>
                        <div className="rounded-2xl bg-slate-900 border border-slate-800 p-3">
                          <div className="text-[10px] font-mono text-amber-400">P4 · INTERACTIONS RÉELLES</div>
                          <div className="text-lg font-bold font-mono tabular-nums text-amber-300 mt-0.5">
                            {worthSummary.levels.p4VerifiedInteractions.clicks +
                              worthSummary.levels.p4VerifiedInteractions.leads +
                              worthSummary.levels.p4VerifiedInteractions.conversions}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {worthSummary.levels.p4VerifiedInteractions.clicks} clics · {worthSummary.levels.p4VerifiedInteractions.conversions} ventes
                          </div>
                        </div>
                      </div>

                      {worthSummary.generalDecisions.length > 0 && (
                        <div className="space-y-1.5 pt-2 border-t border-slate-800">
                          <div className="text-[11px] font-semibold text-slate-300">
                            Décisions WhatsAds récentes (motifs généraux conformes)
                          </div>
                          <div className="space-y-1.5 max-h-40 overflow-y-auto">
                            {worthSummary.generalDecisions.slice(0, 6).map((gd, idx) => (
                              <div
                                key={idx}
                                className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-slate-900 border border-slate-800 rounded-xl px-3 py-2"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="font-mono font-bold text-emerald-300">
                                    Décision {gd.decision_code} · {gd.proof_level}
                                  </span>
                                  <span className="text-slate-300 truncate">{gd.public_reason}</span>
                                </div>
                                <span className="font-mono text-slate-400 shrink-0">
                                  +{gd.validated_billable_views.toLocaleString('fr-FR')} vues P3 · {formatDateTime(gd.submitted_at)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* TikTok Proof 3-Family Reporting (strictly separated API Data / Complementary Proofs / Attribution) */}
                  {selectedCamp.channel_type === 'tiktok' && tiktokSummary && (
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                            WhatsAds TikTok Proof · 3 Familles de Preuves Séparées
                          </div>
                          <h4 className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                            Synthèse TikTok transparente (API Display · Preuves · Attribution)
                          </h4>
                        </div>
                        <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                          {tiktokSummary.billingModel}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-1">
                          <div className="font-semibold text-slate-600 dark:text-slate-300">A. Données API TikTok</div>
                          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                            {tiktokSummary.apiData.totalReportedViews.toLocaleString('fr-FR')} vues
                          </div>
                          <div className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                            {tiktokSummary.apiData.totalLikes.toLocaleString('fr-FR')} likes ·{' '}
                            {tiktokSummary.apiData.totalComments.toLocaleString('fr-FR')} com. ·{' '}
                            {tiktokSummary.apiData.totalShares.toLocaleString('fr-FR')} partages
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug pt-1">
                            {tiktokSummary.apiData.note}
                          </p>
                        </div>

                        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-1">
                          <div className="font-semibold text-slate-600 dark:text-slate-300">B. Preuves complémentaires</div>
                          <div className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                            {tiktokSummary.apiData.totalBillableViews.toLocaleString('fr-FR')} vues P3
                          </div>
                          <div className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                            {tiktokSummary.complementaryProofs.associatedVideosCount} vidéo(s) marquée(s) ·{' '}
                            {tiktokSummary.complementaryProofs.liveScreenshotsCount} capture(s) live R2
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug pt-1">
                            Code WhatsAds TikTok Mark et vérification antifraude locale $0.00.
                          </p>
                        </div>

                        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-1">
                          <div className="font-semibold text-slate-600 dark:text-slate-300">C. WhatsAds Attribution</div>
                          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                            {tiktokSummary.whatsadsAttribution.clicks.toLocaleString('fr-FR')} clics
                          </div>
                          <div className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                            {tiktokSummary.whatsadsAttribution.leads} leads ·{' '}
                            {tiktokSummary.whatsadsAttribution.conversions} conversions ·{' '}
                            {tiktokSummary.whatsadsAttribution.reversalsCount} annulation(s)
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug pt-1">
                            Mesure indépendante par lien bio, QR Code et postbacks signés.
                          </p>
                        </div>
                      </div>

                      {tiktokSummary.apiData.associations.length > 0 && (
                        <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden text-xs">
                          {tiktokSummary.apiData.associations.map((assoc) => (
                            <div key={assoc.id} className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-900 dark:text-white truncate">
                                  {assoc.publisher_name} · {assoc.title || `Vidéo #${assoc.tiktok_video_id}`}
                                </div>
                                <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                  Mark {assoc.mark_code}
                                </div>
                              </div>
                              {assoc.video_url && (
                                <a
                                  href={assoc.video_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
                                >
                                  <span>Voir vidéo</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* TikTok UGC Draft Pre-Approval (24h) & Pinned Comment Codes */}
                  {selectedCamp.channel_type === 'tiktok' &&
                    tiktokUgcData &&
                    (tiktokUgcData.creators.length > 0 ||
                      tiktokUgcData.briefMode === 'creator_ugc' ||
                      tiktokUgcData.requirePreApproval ||
                      tiktokUgcData.commentCodeEnabled) && (
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                              Studio UGC TikTok · Brouillons &amp; Codes 1er Commentaire
                            </div>
                            <h4 className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                              {tiktokUgcData.briefMode === 'creator_ugc'
                                ? `Brief Créateur (${tiktokUgcData.ugcDurationSec}s · ${tiktokUgcData.ugcFormat})`
                                : 'Suivi créateurs & codes épinglés'}
                            </h4>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            {tiktokUgcData.requirePreApproval && (
                              <span className="px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-semibold">
                                Pré-validation 24h
                              </span>
                            )}
                            {tiktokUgcData.whatsappBridgeEnabled && (
                              <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
                                Pont WhatsApp actif
                              </span>
                            )}
                          </div>
                        </div>

                        <details className="rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                          <summary className="font-bold text-slate-900 dark:text-white cursor-pointer select-none">
                            Comment piloter vos créateurs TikTok, brouillons 24h et codes commentaire ?
                          </summary>
                          <ul className="mt-2 space-y-1 list-disc pl-4 leading-relaxed text-[11px]">
                            <li>
                              <strong>Pré-validation 24h :</strong> Si activée, le créateur dépose son montage privé ici avant toute publication TikTok. Approuvez pour débloquer sa mise en ligne, ou demandez 1 retouche (auto-validé après 24h sans réponse).
                            </li>
                            <li>
                              <strong>1er commentaire épinglé :</strong> L’éditeur épingle manuellement son code unique sous sa vidéo TikTok (ex. <code className="font-mono">AMIN-4F9A</code>). Lorsqu’un prospect vous écrit en DM ou WhatsApp avec ce code, cliquez sur <strong>+1 client</strong> ci-dessous pour créditer le créateur.
                            </li>
                            <li>
                              <strong>Lien en bio &amp; Pont WhatsApp :</strong> Les clics depuis la bio/QR sont mesurés via <code className="font-mono">/t/...</code>, et si votre destination est WhatsApp, le message client arrive déjà pré-rempli avec le code créateur.
                            </li>
                          </ul>
                        </details>

                        {tiktokUgcData.commentCodeEnabled && (
                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl p-3 text-xs">
                            <span className="font-semibold text-slate-700 dark:text-slate-200 shrink-0">
                              Client reçu via code en commentaire / DM :
                            </span>
                            <div className="flex items-center gap-2 flex-1 min-w-0">
                              <input
                                type="text"
                                value={commentCodeInput}
                                onChange={(e) => setCommentCodeInput(e.target.value.toUpperCase())}
                                placeholder="Ex: AMIN-4F9A"
                                className="flex-1 min-w-0 h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xs uppercase"
                              />
                              <button
                                type="button"
                                disabled={commentCodeConfirming}
                                onClick={() => handleConfirmTikTokCommentCode(selectedCamp.id)}
                                className="h-9 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold whitespace-nowrap shrink-0"
                              >
                                {commentCodeConfirming ? 'Validation...' : 'Attribuer +1 client'}
                              </button>
                            </div>
                          </div>
                        )}

                        {tiktokUgcData.creators.length === 0 ? (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Aucun créateur n’a encore accepté cette mission TikTok. Dès qu’un créateur accepte, son code commentaire et ses brouillons vidéo apparaîtront ici.
                          </p>
                        ) : (
                          <div className="space-y-3">
                            {tiktokUgcData.creators.map((creator) => {
                              const draftStatus = creator.ugc_draft_status || 'none';
                              const isBusy = ugcActionLoadingId === creator.reservation_id;
                              return (
                                <div
                                  key={creator.reservation_id}
                                  className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                      <span className="font-bold text-slate-900 dark:text-white">
                                        {creator.public_name}
                                      </span>
                                      {creator.city && (
                                        <span className="text-slate-500 dark:text-slate-400"> · {creator.city}</span>
                                      )}
                                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                                        {creator.validated_clicks} clic(s) bio · {creator.tiktok_comment_leads} client(s) code ·{' '}
                                        {creator.reported_views.toLocaleString('fr-FR')} vues déclarées
                                      </div>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2">
                                      {creator.tiktok_comment_code && (
                                        <button
                                          type="button"
                                          disabled={commentCodeConfirming}
                                          onClick={() =>
                                            handleConfirmTikTokCommentCode(selectedCamp.id, creator.tiktok_comment_code!)
                                          }
                                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 font-mono font-bold text-[11px]"
                                          title="Attribuer +1 client mentionnant ce code"
                                        >
                                          <span>{creator.tiktok_comment_code}</span>
                                          <span className="font-sans text-[10px] underline">+1 client</span>
                                        </button>
                                      )}
                                      {tiktokUgcData.requirePreApproval && (
                                        <span
                                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                                            draftStatus === 'approved'
                                              ? 'bg-emerald-100 text-emerald-800'
                                              : draftStatus === 'submitted'
                                              ? 'bg-sky-100 text-sky-800'
                                              : draftStatus === 'revision_requested'
                                              ? 'bg-amber-100 text-amber-800'
                                              : 'bg-slate-100 text-slate-600'
                                          }`}
                                        >
                                          {draftStatus === 'approved'
                                            ? 'Brouillon approuvé ✓'
                                            : draftStatus === 'submitted'
                                            ? 'Brouillon à valider'
                                            : draftStatus === 'revision_requested'
                                            ? 'Retouche demandée'
                                            : 'Aucun brouillon envoyé'}
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  {creator.ugc_draft_video_url && (
                                    <div className="space-y-2 pt-1">
                                      <video
                                        src={creator.ugc_draft_video_url}
                                        controls
                                        playsInline
                                        className="w-full max-w-md max-h-60 rounded-xl bg-black border border-slate-200 dark:border-slate-700"
                                      />
                                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                                        {creator.ugc_draft_submitted_at && (
                                          <span>Soumis le {formatDateTime(creator.ugc_draft_submitted_at)}</span>
                                        )}
                                        {draftStatus === 'submitted' && creator.ugc_draft_auto_approve_at && (
                                          <span className="text-amber-700 dark:text-amber-300 font-semibold">
                                            Auto-validé le {formatDateTime(creator.ugc_draft_auto_approve_at)} sans réponse
                                          </span>
                                        )}
                                      </div>
                                      {creator.ugc_draft_note && (
                                        <p className="text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 rounded-xl px-3 py-2">
                                          Note : {creator.ugc_draft_note}
                                        </p>
                                      )}
                                    </div>
                                  )}

                                  {tiktokUgcData.requirePreApproval &&
                                    (draftStatus === 'submitted' || draftStatus === 'revision_requested') && (
                                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() =>
                                            handleReviewTikTokDraft(selectedCamp.id, creator.reservation_id, 'approve')
                                          }
                                          className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold whitespace-nowrap shrink-0"
                                        >
                                          {isBusy ? 'Enregistrement...' : 'Approuver et autoriser publication'}
                                        </button>
                                        <input
                                          type="text"
                                          value={ugcFeedbackDrafts[creator.reservation_id] || ''}
                                          onChange={(e) =>
                                            setUgcFeedbackDrafts((prev) => ({
                                              ...prev,
                                              [creator.reservation_id]: e.target.value,
                                            }))
                                          }
                                          placeholder="Préciser la retouche souhaitée (ex: remonter le QR code)..."
                                          className="flex-1 min-w-0 h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                                        />
                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() =>
                                            handleReviewTikTokDraft(
                                              selectedCamp.id,
                                              creator.reservation_id,
                                              'request_revision'
                                            )
                                          }
                                          className="h-9 px-3.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 text-amber-900 font-bold whitespace-nowrap shrink-0"
                                        >
                                          Demander retouche
                                        </button>
                                      </div>
                                    )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                  {/* A/B Variants & Auto-Allocation 80% */}
                  {abData && abData.variants.length > 0 && (
                    <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                            <Layers className="w-4 h-4 text-emerald-600" />
                            Tests A/B &amp; Allocation Automatique 80 %
                          </div>
                          <p className="text-[11px] text-slate-500">
                            {abData.abAutoAllocate
                              ? 'Allocation automatique active : la variante la plus performante reçoit jusqu’à 80 % du trafic.'
                              : 'Répartition manuelle des variantes créatives.'}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={evaluatingAb}
                          onClick={() => handleEvaluateAb(selectedCamp.id)}
                          className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold"
                        >
                          {evaluatingAb ? 'Analyse...' : 'Évaluer & Basculer 80 %'}
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                        {abData.variants.map((v) => (
                          <div
                            key={v.id}
                            className={`rounded-2xl border p-3 space-y-1.5 ${
                              v.is_winner === 1 ? 'border-emerald-500 bg-emerald-50/70' : 'border-slate-200 bg-slate-50'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-mono font-extrabold text-slate-900">Variante {v.variant_label}</span>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-white border border-slate-200 text-emerald-800">
                                {v.weight_percent}%{v.is_winner === 1 ? ' · Gagnante ★' : ''}
                              </span>
                            </div>
                            <div className="font-semibold text-slate-900 line-clamp-1">{v.headline}</div>
                            {v.cta_text && <div className="text-[11px] text-slate-500">CTA : {v.cta_text}</div>}
                            <div className="pt-1 border-t border-slate-200/70 font-mono text-[11px] text-slate-700 flex justify-between">
                              <span>{v.clicks_count} clics</span>
                              <span>{v.conversions_count} ventes</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Connecteur eCommerce & WhatsApp Catalog CAPI */}
                  {capiKit && (
                    <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                            <ShoppingBag className="w-4 h-4 text-emerald-600" />
                            Connecteur eCommerce, WhatsApp Catalog &amp; Suivi Serveur
                          </div>
                          <p className="text-[11px] text-slate-500">
                            Remontez vos ajouts au panier et achats validés sans dépendre des bloqueurs de pub navigateur.
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={testingCapi}
                          onClick={() => handleTriggerCapiTest(selectedCamp.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold"
                        >
                          <Send className="w-3.5 h-3.5" />
                          {testingCapi ? 'Envoi...' : 'Tester la connexion'}
                        </button>
                      </div>

                      {capiKit.ecommerceConfig?.platform && (
                        <div className="text-[11px] bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 text-emerald-900">
                          Plateforme liée : <strong className="uppercase">{capiKit.ecommerceConfig.platform}</strong>
                          {capiKit.ecommerceConfig.catalogOrStoreUrl ? ` · ${capiKit.ecommerceConfig.catalogOrStoreUrl}` : ''}
                        </div>
                      )}

                      <div className="grid grid-cols-1 gap-2 text-[11px]">
                        <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-bold text-slate-700">Lien Catalogue WhatsApp Business</div>
                            <div className="font-mono text-slate-600 truncate">{capiKit.snippets.whatsappCatalog}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(capiKit.snippets.whatsappCatalog).catch(() => {});
                              setActionMsg('Lien WhatsApp Catalog copié.');
                            }}
                            className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 font-semibold text-slate-700 shrink-0"
                          >
                            Copier
                          </button>
                        </div>
                        <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-700">Synchronisation Boutique Shopify / WooCommerce ({capiKit.signatureHeader})</span>
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(capiKit.snippets.shopifyWebhook).catch(() => {});
                                setActionMsg('Snippet de synchronisation boutique copié.');
                              }}
                              className="px-2 py-0.5 rounded bg-white border border-slate-300 font-semibold text-slate-700"
                            >
                              Copier snippet
                            </button>
                          </div>
                          <pre className="font-mono text-[10px] text-slate-600 overflow-x-auto whitespace-pre-wrap break-all">
                            {capiKit.snippets.shopifyWebhook}
                          </pre>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Tracking WhatsAds Links, QR Codes & Real Recorded Events */}
                  {trackingInfo && trackingInfo.links.length > 0 && (
                    <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4">
                      <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                        <QrCode className="w-4 h-4 text-emerald-600" />
                        Liens &amp; QR Codes de suivi
                      </div>
                      {trackingInfo.links.map((lnk) => (
                        <div key={lnk.id} className="border border-slate-200 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-4">
                          <div className="flex items-center gap-3">
                            {lnk.qr_data_url && (
                              <img src={lnk.qr_data_url} alt="QR Tracking WhatsAds" className="w-16 h-16 border border-slate-200 rounded-xl" />
                            )}
                            <div className="text-xs space-y-1">
                              <div className="font-mono font-semibold text-slate-900">/t/{lnk.code}</div>
                              {selectedCamp.channel_type !== 'whatsapp_status' && (
                                <div className="font-mono text-[11px] text-emerald-700">
                                  Pixel vues : /i/{lnk.code}.gif
                                </div>
                              )}
                              <div className="text-slate-500 flex items-center gap-1">
                                <ExternalLink className="w-3 h-3" /> {lnk.destination_url}
                              </div>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => copyTrackingUrl(lnk.code)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-xl"
                            >
                              {copiedCode === lnk.code ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                              Copier le lien
                            </button>
                            {lnk.qr_data_url && (
                              <a
                                href={lnk.qr_data_url}
                                download={`whatsads-qr-${lnk.code}.png`}
                                className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold rounded-xl border border-emerald-200"
                              >
                                <Download className="w-3.5 h-3.5" />
                                Télécharger QR
                              </a>
                            )}
                          </div>
                        </div>
                      ))}

                      <div className="pt-3 border-t border-slate-100 space-y-2">
                        <div className="text-xs font-bold text-slate-800">
                          Activité récente ({trackingInfo.events?.length || 0})
                        </div>
                        {!trackingInfo.events || trackingInfo.events.length === 0 ? (
                          <p className="text-xs text-slate-500">
                            Aucune visite ou action enregistrée pour cette campagne pour le moment.
                          </p>
                        ) : (
                          <div className="space-y-1.5 max-h-48 overflow-y-auto">
                            {trackingInfo.events.slice(0, 15).map((ev) => (
                              <div key={ev.id} className="flex items-center justify-between text-[11px] border border-slate-100 rounded-xl px-3 py-2 bg-slate-50/70">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-slate-900">
                                    {ev.event_type === 'impression'
                                      ? 'Vue / Impression'
                                      : ev.event_type === 'click'
                                      ? 'Clic'
                                      : ev.event_type === 'lead'
                                      ? 'Contact'
                                      : ev.event_type === 'conversion'
                                      ? 'Vente'
                                      : ev.event_type}
                                  </span>
                                  <span className={`font-medium ${ev.status === 'validated' ? 'text-emerald-700' : 'text-amber-700'}`}>
                                    {ev.status === 'validated' ? 'Validé' : 'Bloqué'}
                                  </span>
                                  {ev.rejection_reason && <span className="text-rose-600">({ev.rejection_reason})</span>}
                                </div>
                                <span className="font-mono text-slate-500">{formatDateTime(ev.created_at)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
            </div>
          )}
        </div>
      )}

      {/* TAB: GUIDE ANNONCEUR */}
      {activeTab === 'guide' && (
        <RoleGuidePanel
          role="advertiser"
          onCreateCampaign={onCreateCampaign}
          onNavigateTab={(t) => {
            if (
              t === 'campaigns' ||
              t === 'local_commerce' ||
              t === 'web_ads' ||
              t === 'smart_links' ||
              t === 'guide' ||
              t === 'community' ||
              t === 'profile' ||
              t === 'tips'
            ) {
              setActiveTab(t);
            }
          }}
        />
      )}

      {/* TAB 2: COMMUNITY & PARRAINAGE */}
      {activeTab === 'community' && (
        <CommunityWorkspacePanel mode="advertiser" onWalletUpdated={loadCampaigns} />
      )}

      {/* TAB: LOCAL COMMERCE NETWORK */}
      {activeTab === 'local_commerce' && (
        <React.Suspense fallback={<div className="py-12 text-center text-xs text-slate-500">Chargement Local Commerce…</div>}>
          <LazyLocalCommercePanel
            onOpenStudio={onOpenStudio}
            onOpenTrafficMap={(bizId) => onOpenTrafficMap?.({ domainScope: 'local_commerce', campaignId: bizId })}
            onPromoteStorefront={(url, name, extra) =>
              onCreateCampaign?.({ url, name, imageUrl: extra?.imageUrl, clientId: extra?.clientId })
            }
            onPromoteStorefrontWeb={(url, name, extra) => {
              setWebAdsPrefill({
                url,
                name,
                imageUrl: extra?.imageUrl,
                clientId: extra?.clientId,
                nonce: Date.now(),
              });
              setActiveTab('web_ads');
            }}
          />
        </React.Suspense>
      )}

      {/* TAB: WHATSADS WEB CAMPAIGN STUDIO (V2) */}
      {activeTab === 'web_ads' && (
        <React.Suspense fallback={<div className="py-12 text-center text-xs text-slate-500">Chargement Web Campaign Studio…</div>}>
          <LazyWebCampaignStudioPanel
            initialPrefill={webAdsPrefill}
            onOpenAiStudio={onOpenStudio}
            currency={primaryCurrency}
          />
        </React.Suspense>
      )}

      {/* TAB: SMART LINKS & QR (LOT 7) */}
      {activeTab === 'smart_links' && (
        <React.Suspense fallback={<div className="py-12 text-center text-xs text-slate-500">Chargement Smart Links &amp; QR…</div>}>
          <LazySmartLinksPanel />
        </React.Suspense>
      )}

      {/* TAB 3: ASTUCES & GUIDES */}
      {activeTab === 'tips' && <TipsPanel onCreateCampaign={() => onCreateCampaign?.()} />}

      {/* TAB 3: PROFIL ANNONCEUR & INFOS PERSONNELLES */}
      {activeTab === 'profile' && (
        <form onSubmit={handleSaveProfile} className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-6 space-y-5 max-w-4xl shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-3 min-w-0">
              {profile.logo_url ? (
                <img
                  src={profile.logo_url}
                  alt={profile.company_name || personalFullName || 'Annonceur'}
                  className="w-12 h-12 rounded-2xl object-cover border border-slate-200 shrink-0"
                />
              ) : (
                <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                  <Building2 className="w-6 h-6" />
                </div>
              )}
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 truncate">Mon Profil Annonceur & Infos Personnelles</h3>
                <p className="text-xs text-slate-500">
                  Configurez vos informations personnelles, avatar/logo d’entreprise et coordonnées de facturation.
                </p>
              </div>
            </div>

            {profileSuccess && (
              <span className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold animate-in fade-in shrink-0">
                <CheckCircle2 className="w-4 h-4" /> Enregistré !
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Nom & Prénom (Personnel) *</label>
              <input
                type="text"
                required
                value={personalFullName}
                onChange={(e) => setPersonalFullName(e.target.value)}
                placeholder="Ex : Jean Dupont"
                className="w-full h-11 border border-slate-300 rounded-2xl px-3.5 font-medium"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Adresse E-mail du compte</label>
              <input
                type="email"
                readOnly
                value={personalEmail}
                className="w-full h-11 border border-slate-200 bg-slate-50 text-slate-600 rounded-2xl px-3.5 font-mono"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Nom de l'entreprise ou Marque commerciale *</label>
              <input
                type="text"
                required
                value={profile.company_name}
                onChange={(e) => setProfile({ ...profile, company_name: e.target.value })}
                className="w-full h-11 border border-slate-300 rounded-2xl px-3.5 font-medium"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Secteur d'activité *</label>
              <select
                value={profile.sector}
                onChange={(e) => setProfile({ ...profile, sector: e.target.value })}
                className="w-full h-11 border border-slate-300 rounded-2xl px-3.5 bg-white font-medium"
              >
                <option value="Commerce">Commerce & Vente au détail</option>
                <option value="E-commerce">E-commerce & Livraison</option>
                <option value="Agroalimentaire">Agroalimentaire & Restauration</option>
                <option value="Immobilier">Immobilier & BTP</option>
                <option value="Services financiers">Services financiers & FinTech</option>
                <option value="Santé">Santé & Bien-être</option>
                <option value="Mode & Beauté">Mode & Cosmétique</option>
                <option value="Éducation">Éducation & Formation</option>
                <option value="Événementiel">Événementiel & Loisirs</option>
                <option value="Technologie">Technologie & SaaS</option>
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Identifiant Fiscal Unique (IFU / Tax ID)</label>
              <input
                type="text"
                placeholder="Ex : 3201912345678"
                value={profile.tax_id || ''}
                onChange={(e) => setProfile({ ...profile, tax_id: e.target.value })}
                className="w-full h-11 border border-slate-300 rounded-2xl px-3.5 font-mono"
              />
              <span className="text-[10px] text-slate-400 mt-0.5 block">Requis pour l'émission des factures fiscales</span>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Numéro de téléphone / WhatsApp de contact</label>
              <input
                type="text"
                placeholder="Ex : +229 97 00 00 00"
                value={profile.phone || ''}
                onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
                className="w-full h-11 border border-slate-300 rounded-2xl px-3.5 font-mono"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Lien de votre site web ou page</label>
              <input
                type="url"
                placeholder="https://votre-site.com"
                value={profile.website_url || ''}
                onChange={(e) => setProfile({ ...profile, website_url: e.target.value })}
                className="w-full h-11 border border-slate-300 rounded-2xl px-3.5"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Logo ou photo de marque</label>
              <div className="flex items-center gap-2 min-w-0">
                <input
                  type="text"
                  placeholder="https://... ou importer"
                  value={profile.logo_url || ''}
                  onChange={(e) => setProfile({ ...profile, logo_url: e.target.value })}
                  className="flex-1 min-w-0 h-11 border border-slate-300 rounded-2xl px-3.5"
                />
                <label className="inline-flex items-center justify-center gap-1.5 h-11 px-3.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer shrink-0 whitespace-nowrap">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingLogo ? '...' : 'Importer'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadLogo(f);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Couleur principale de votre marque</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={profile.brand_color || '#059669'}
                  onChange={(e) => setProfile({ ...profile, brand_color: e.target.value })}
                  className="w-11 h-11 border border-slate-300 rounded-2xl p-1 cursor-pointer shrink-0"
                />
                <input
                  type="text"
                  value={profile.brand_color || '#059669'}
                  onChange={(e) => setProfile({ ...profile, brand_color: e.target.value })}
                  className="flex-1 min-w-0 h-11 border border-slate-300 rounded-2xl px-3.5 font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Ville & Siège social</label>
              <input
                type="text"
                placeholder="Ex : Cotonou, Littoral"
                value={profile.city || ''}
                onChange={(e) => setProfile({ ...profile, city: e.target.value })}
                className="w-full h-11 border border-slate-300 rounded-2xl px-3.5"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">Adresse postale complète de facturation</label>
              <textarea
                rows={2}
                placeholder="Ex : Immeuble Maro, Boulevard Saint-Michel, 01 BP 2450, Cotonou"
                value={profile.billing_address || ''}
                onChange={(e) => setProfile({ ...profile, billing_address: e.target.value })}
                className="w-full border border-slate-300 rounded-2xl p-3"
              />
            </div>
          </div>

          {/* Payout / Refund Preference Config on Profile */}
          <div className="border-t border-slate-100 pt-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                  <CreditCard className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="font-extrabold text-slate-900">Mode de paiement / retrait & remboursement</h4>
                  <p className="text-[11px] text-slate-500">
                    Pré-sélectionné pour tout retrait de solde ou remboursement de litige (modifiable à tout moment).
                  </p>
                </div>
              </div>
              {payoutPref.account.trim() && (
                <span className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
                  Configuré : {payoutPref.provider}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-2xl p-3.5">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Type de compte</label>
                <select
                  value={payoutPref.methodType}
                  onChange={(e) => {
                    const nextType = e.target.value as PayoutMethodType;
                    setPayoutPref((prev) => ({
                      ...prev,
                      methodType: nextType,
                      provider:
                        nextType === 'bank_transfer'
                          ? 'Virement Bancaire (UEMOA / SEPA)'
                          : nextType === 'crypto_wallet'
                          ? 'USDC / USDT'
                          : nextType === 'card'
                          ? 'Carte Bancaire'
                          : 'MTN Mobile Money',
                    }));
                  }}
                  className="w-full h-11 border border-slate-300 rounded-2xl px-3 bg-white font-semibold"
                >
                  <option value="mobile_money">Mobile Money</option>
                  <option value="bank_transfer">Virement Bancaire (RIB / IBAN)</option>
                  <option value="crypto_wallet">Portefeuille numérique (USDC / USDT)</option>
                  <option value="card">Carte Bancaire</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Opérateur / Banque</label>
                {payoutPref.methodType === 'mobile_money' ? (
                  <select
                    value={payoutPref.provider}
                    onChange={(e) => setPayoutPref((prev) => ({ ...prev, provider: e.target.value }))}
                    className="w-full h-11 border border-slate-300 rounded-2xl px-3 bg-white font-semibold"
                  >
                    <option value="MTN Mobile Money">MTN Mobile Money</option>
                    <option value="Moov Money / Flooz">Moov Money / Flooz</option>
                    <option value="Wave Mobile Money">Wave Mobile Money</option>
                    <option value="Orange Money">Orange Money</option>
                    <option value="Mixx by Yas / T-Money">Mixx by Yas / T-Money</option>
                  </select>
                ) : (
                  <input
                    type="text"
                    value={payoutPref.provider}
                    onChange={(e) => setPayoutPref((prev) => ({ ...prev, provider: e.target.value }))}
                    placeholder="Banque ou réseau"
                    className="w-full h-11 border border-slate-300 rounded-2xl px-3 bg-white font-semibold"
                  />
                )}
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Numéro / IBAN / Adresse compte</label>
                <input
                  type="text"
                  value={payoutPref.account}
                  onChange={(e) => setPayoutPref((prev) => ({ ...prev, account: e.target.value }))}
                  placeholder="+229 97 00 00 00 ou IBAN"
                  className="w-full h-11 border border-slate-300 rounded-2xl px-3 bg-white font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Titulaire du compte</label>
                <input
                  type="text"
                  value={payoutPref.accountName}
                  onChange={(e) => setPayoutPref((prev) => ({ ...prev, accountName: e.target.value }))}
                  placeholder={personalFullName || profile.company_name || 'Titulaire'}
                  className="w-full h-11 border border-slate-300 rounded-2xl px-3 bg-white"
                />
              </div>
            </div>
          </div>

          <div className="space-y-3 pt-3 border-t border-slate-100">
            <button
              type="submit"
              disabled={profileLoading}
              className="w-full h-11 px-6 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold rounded-2xl text-xs flex items-center justify-center gap-2 shadow-xs"
            >
              <Save className="w-4 h-4" />
              {profileLoading ? 'Enregistrement...' : 'Enregistrer mon profil entreprise'}
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={exportDataJson}
                className="h-11 w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>Télécharger mes données</span>
              </button>
              <button
                type="button"
                onClick={exportDataPdf}
                className="h-11 w-full rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-700/60 text-emerald-900 dark:text-emerald-300 text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>Exporter PDF</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {activeTab === 'profile' && (
        <div className="mt-6 space-y-6">
          <TikTokConnectPanel mode="advertiser" />

          {/* Kit Conversion Locale & Suivi Fiable Multi-Appareils */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Kit Conversion Locale &amp; Fiabilité de Mesure
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Rassurez vos acheteurs avant le clic et mesurez vos conversions réelles jusque dans les navigateurs mobiles et WhatsApp.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-emerald-50/50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 space-y-1.5">
                <div className="font-extrabold text-emerald-950 dark:text-emerald-300">Vos avantages annonceur</div>
                <ul className="space-y-1 text-emerald-900 dark:text-emerald-200 leading-relaxed">
                  <li>· Protégez votre budget : chaque clic est analysé et filtré contre les robots et les répétitions suspectes.</li>
                  <li>· Mesurez chaque conversion réelle jusqu’à la vente, même lorsque vos clients naviguent depuis WhatsApp ou bloquent les traceurs classiques.</li>
                  <li>· Renforcez la confiance de vos clients locaux avec des preuves de diffusion vérifiées avant libération du séquestre.</li>
                </ul>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="font-extrabold text-slate-900 dark:text-white">Comment faire (3 étapes simples)</div>
                <ol className="space-y-1 text-slate-700 dark:text-slate-300 leading-relaxed">
                  <li>1. Renseignez une destination claire (site, fiche produit ou WhatsApp Business) lors de la création de campagne.</li>
                  <li>2. Utilisez les liens courts ou QR codes de suivi générés sur vos campagnes pour tracer chaque vente en direct.</li>
                  <li>3. Partagez l’aperçu certifié de vos résultats ou vérifiez vos certificats depuis votre historique de campagnes.</li>
                </ol>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal / Form for editing and resubmitting campaign in needs_revision */}
      {editingRevisionCamp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-2xl overflow-hidden animate-in fade-in">
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-amber-50 dark:bg-amber-950/40">
              <div>
                <h3 className="font-bold text-slate-900 dark:text-white text-sm flex items-center gap-2">
                  <Edit3 className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  Corriger et resoumettre la campagne
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-300 mt-0.5">
                  Appliquez les remarques de l'administrateur avant réévaluation.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRevisionCamp(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white font-bold text-sm"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmitRevision} className="p-6 space-y-4 text-xs">
              {editingRevisionCamp.moderation_note && (
                <div className="p-3 rounded-2xl bg-amber-100/60 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700/60 text-amber-900 dark:text-amber-200">
                  <span className="font-bold block">Remarque de l'équipe de modération :</span>
                  <p>{editingRevisionCamp.moderation_note}</p>
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">Titre de la campagne</label>
                <input
                  type="text"
                  required
                  value={revTitle}
                  onChange={(e) => setRevTitle(e.target.value)}
                  className="w-full h-11 border border-slate-300 rounded-2xl px-3.5"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Accroche visuelle (Titre créatif)</label>
                <input
                  type="text"
                  required
                  value={revHeadline}
                  onChange={(e) => setRevHeadline(e.target.value)}
                  className="w-full h-11 border border-slate-300 rounded-2xl px-3.5"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Texte du statut publicitaire</label>
                <textarea
                  rows={3}
                  required
                  value={revBody}
                  onChange={(e) => setRevBody(e.target.value)}
                  className="w-full border border-slate-300 rounded-2xl p-3"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Média corrigé (Image ou vidéo certifiée)</label>
                <div className="flex items-center gap-2 min-w-0">
                  <input
                    type="text"
                    placeholder="https://... ou importer"
                    value={revMediaUrl}
                    onChange={(e) => setRevMediaUrl(e.target.value)}
                    className="flex-1 min-w-0 h-11 border border-slate-300 rounded-2xl px-3.5"
                  />
                  <label className="inline-flex items-center justify-center gap-1.5 h-11 px-3.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer shrink-0">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingRevMedia ? '...' : 'Importer'}</span>
                    <input
                      type="file"
                      accept="image/*,video/*,audio/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleUploadRevMedia(f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingRevisionCamp(null)}
                  className="px-4 py-2.5 border border-slate-300 text-slate-600 rounded-2xl font-semibold hover:bg-slate-50"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={revSubmitting}
                  className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-bold flex items-center gap-2 shadow-sm"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${revSubmitting ? 'animate-spin' : ''}`} />
                  {revSubmitting ? 'Transmission...' : 'Envoyer pour nouvelle vérification'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ExpressProductEditModal
        isOpen={Boolean(expressEditCamp)}
        campaignId={expressEditCamp?.id || ''}
        campaignTitle={expressEditCamp?.title || ''}
        currency={expressEditCamp?.currency || 'XOF'}
        creativeJson={expressEditCamp?.creative_json}
        onClose={() => setExpressEditCamp(null)}
        onSaved={() => {
          setActionMsg('Produit express et stock mis à jour.');
          loadCampaigns();
        }}
      />

      <ConfirmModal
        {...confirmModal}
        onClose={() => setConfirmModal((c) => ({ ...c, isOpen: false }))}
      />
    </div>
  );
}
