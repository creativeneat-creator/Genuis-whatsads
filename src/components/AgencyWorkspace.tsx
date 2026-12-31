import React, { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Briefcase,
  Building2,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Globe,
  Layers,
  Lightbulb,
  Percent,
  Plus,
  RefreshCw,
  Save,
  Share2,
  ShieldCheck,
  Trash2,
  TrendingUp,
  Trophy,
  Upload,
  UserPlus,
  Users,
  Wallet,
  X,
  FileText,
  AlertTriangle,
  BookOpen,
  Pause,
  Play,
  Square,
  Store,
  Activity,
  ShoppingBag,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime, formatMoney } from '../lib/formatters.ts';
import { OTHER_COUNTRIES, PRIORITY_COUNTRIES } from '../lib/targetingCatalog.ts';
import { uploadMediaFile } from '../lib/mediaUpload.ts';
import { escapeHtml, exportHtmlToPdf } from '../lib/pdfExport.ts';
import { ConfirmModal, type ConfirmModalState } from './ConfirmModal.tsx';
import { TipInPushBanner, TipsPanel } from './TipsPanel.tsx';
import { AppDownloadLinksBar } from './AppDownloadLinksBar.tsx';
import { SmartFilterBar, matchesSmartQuery } from './SmartFilterBar.tsx';
import { TikTokConnectPanel } from './TikTokConnectPanel.tsx';
import { CommunityWorkspacePanel } from './CommunityWorkspacePanel.tsx';
import { RoleGuidePanel } from './RoleGuidePanel.tsx';
import { AgencySpectatorsPanel } from './AgencySpectatorsPanel.tsx';
import { ExpressProductEditModal } from './ExpressProductEditModal.tsx';
const LazyLocalCommercePanel = React.lazy(() =>
  import('./LocalCommercePanel.tsx').then((m) => ({ default: m.LocalCommercePanel }))
);
import { WorldTrafficMap, type WorldTrafficEvent } from './WorldTrafficMap.tsx';
import { WebTrafficMapAndStats, type WebAnalyticsPayload } from './WebTrafficMapAndStats.tsx';

const LazyWebCampaignStudioPanel = React.lazy(() =>
  import('./WebCampaignStudioPanel.tsx').then((m) => ({ default: m.WebCampaignStudioPanel }))
);

export interface AgencyClientItem {
  id: string;
  name: string;
  company_name: string | null;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  whatsapp_number: string | null;
  country_code: string;
  city: string | null;
  sector: string | null;
  billing_mode: string;
  budget_cap_minor: number;
  custom_fee_bps: number | null;
  effectiveFeeBps?: number;
  currency: string;
  share_token: string;
  share_active: boolean;
  notes: string | null;
  status: string;
  campaignsCount?: number;
  totalBudgetMinor?: number;
  totalSpentMinor?: number;
  spentThisMonthMinor?: number;
  usagePercent?: number;
  capAlertLevel?: 'ok' | 'warning_80' | 'cap_100';
  estimatedFeeMinor?: number;
  validClicks?: number;
  validLeads?: number;
  validConversions?: number;
  reportedViews?: number;
  verifiedViews?: number;
  estimatedViews?: number;
}

export interface AgencyInvoiceItem {
  id: string;
  invoice_number: string;
  client_id: string | null;
  client_name?: string | null;
  invoice_type: 'proforma' | 'monthly_grouped';
  period_month: string;
  currency: string;
  subtotal_minor: number;
  agency_fee_minor: number;
  tax_minor: number;
  total_minor: number;
  line_items_json: string;
  status: string;
  notes?: string | null;
  issued_at: string;
  due_at?: string | null;
}

interface AgencyData {
  organizations: Array<{
    id: string;
    name: string;
    org_type: string;
    country_code: string;
    city?: string | null;
    registration_number?: string | null;
    legal_rep_name?: string | null;
    website_url?: string | null;
    default_currency?: string | null;
    client_fee_bps: number;
    avatar_url?: string | null;
    tax_id?: string | null;
    phone?: string | null;
    billing_address?: string | null;
  }>;
  members: Array<{
    id: string;
    full_name: string;
    email: string;
    member_role: string;
    status: string;
  }>;
  clients?: AgencyClientItem[];
  invoices?: AgencyInvoiceItem[];
  campaigns: Array<{
    id: string;
    title: string;
    client_id?: string | null;
    client_name?: string | null;
    objective: string;
    billing_model?: string;
    channel_type?: string;
    duration_days?: number;
    budget_total_minor: number;
    budget_spent_minor: number;
    currency: string;
    status: string;
    moderation_status?: string;
    moderation_note?: string | null;
    creative_json?: string;
    valid_clicks?: number;
    valid_leads?: number;
    valid_conversions?: number;
    reported_views?: number;
    verified_views?: number;
    estimated_views?: number;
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
  }>;
  webCampaigns?: Array<{
    id: string;
    campaign_id?: string | null;
    title: string;
    objective?: string;
    billing_model?: string;
    currency: string;
    budget_total_minor: number;
    budget_spent_minor: number;
    status: string;
    created_at: string;
    client_id?: string | null;
    client_name?: string | null;
    valid_clicks?: number;
    valid_leads?: number;
    valid_conversions?: number;
    verified_views?: number;
  }>;
  financialSummary?: {
    defaultFeeBps: number;
    totalManagedBudgetMinor: number;
    totalManagedSpentMinor: number;
    totalAgencyFeesEarnedMinor: number;
    walletAvailableMinor: number;
    walletReservedMinor: number;
    currency: string;
  };
}

export function AgencyWorkspace({
  onInspectMap,
  onCreateCampaign,
  onOpenStudio,
  liveIncomingEvent,
  requestedTab,
  requestedTabNonce,
}: {
  onInspectMap?: (opts: { clientId?: string; campaignId?: string; domainScope?: 'all' | 'social' | 'web_ads' | 'smart_links' | 'local_commerce' }) => void;
  onCreateCampaign?: (prefill?: { url?: string; name?: string; imageUrl?: string; clientId?: string }) => void;
  onOpenStudio?: () => void;
  liveIncomingEvent?: WorldTrafficEvent | null;
  requestedTab?: 'clients' | 'overview' | 'web_ads' | 'local_commerce' | 'spectators' | 'map' | 'invoices' | 'guide' | 'community' | 'tips' | 'profile';
  requestedTabNonce?: number;
} = {}) {
  const [activeTab, setActiveTab] = useState<'clients' | 'overview' | 'web_ads' | 'local_commerce' | 'spectators' | 'map' | 'invoices' | 'guide' | 'community' | 'tips' | 'profile'>(
    requestedTab || 'clients'
  );

  useEffect(() => {
    if (requestedTab) {
      setActiveTab(requestedTab);
    }
  }, [requestedTab, requestedTabNonce]);
  const [selectedWorkspaceClientId, setSelectedWorkspaceClientId] = useState<string>('ALL');
  const [selectedWorkspaceCampaignId, setSelectedWorkspaceCampaignId] = useState<string>('ALL');
  const [mapBusinessId, setMapBusinessId] = useState<string | undefined>(undefined);
  const [mapDomainPreset, setMapDomainPreset] = useState<'all' | 'social' | 'web_ads' | 'smart_links' | 'local_commerce'>('all');
  const [expressEditCamp, setExpressEditCamp] = useState<AgencyData['campaigns'][number] | null>(null);
  const [editingRevisionCamp, setEditingRevisionCamp] = useState<AgencyData['campaigns'][number] | null>(null);
  const [revTitle, setRevTitle] = useState('');
  const [revHeadline, setRevHeadline] = useState('');
  const [revBody, setRevBody] = useState('');
  const [revMediaUrl, setRevMediaUrl] = useState('');
  const [revSubmitting, setRevSubmitting] = useState(false);
  const [uploadingRevMedia, setUploadingRevMedia] = useState(false);
  const [webAdsPrefill, setWebAdsPrefill] = useState<{
    url?: string;
    name?: string;
    imageUrl?: string;
    clientId?: string;
    nonce?: number;
  } | null>(null);
  const [selectedTikTokClientId, setSelectedTikTokClientId] = useState<string>('');
  const [data, setData] = useState<AgencyData | null>(null);
  const [invoicesList, setInvoicesList] = useState<AgencyInvoiceItem[]>([]);
  const [genInvoiceType, setGenInvoiceType] = useState<'proforma' | 'monthly_grouped'>('monthly_grouped');
  const [genInvoiceMonth, setGenInvoiceMonth] = useState<string>(() => new Date().toISOString().slice(0, 7));
  const [genInvoiceTax, setGenInvoiceTax] = useState<string>('18');
  const [genInvoiceNotes, setGenInvoiceNotes] = useState<string>('');
  const [generatingInvoice, setGeneratingInvoice] = useState(false);
  const [clientFeePercent, setClientFeePercent] = useState<string>('10');
  const clientFeeBps = String(Math.max(0, Math.min(5000, Math.round((Number(clientFeePercent) || 0) * 100))));
  const [orgName, setOrgName] = useState<string>('');
  const [orgCountryCode, setOrgCountryCode] = useState<string>('BJ');
  const [orgCity, setOrgCity] = useState<string>('');
  const [registrationNumber, setRegistrationNumber] = useState<string>('');
  const [legalRepName, setLegalRepName] = useState<string>('');
  const [websiteUrl, setWebsiteUrl] = useState<string>('');
  const [defaultCurrency, setDefaultCurrency] = useState<string>('XOF');
  const [avatarUrl, setAvatarUrl] = useState<string>('');
  const [taxId, setTaxId] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [billingAddress, setBillingAddress] = useState<string>('');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const [feeSaved, setFeeSaved] = useState<boolean>(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('media_buyer');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [webAnalytics, setWebAnalytics] = useState<WebAnalyticsPayload | null>(null);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  // Client Filter & Modal State
  const [clientSearchQuery, setClientSearchQuery] = useState('');
  const [clientBillingFilter, setClientBillingFilter] = useState('ALL');
  const [showClientModal, setShowClientModal] = useState(false);
  const [editingClient, setEditingClient] = useState<AgencyClientItem | null>(null);

  // Client Form Draft
  const [clientNameInput, setClientNameInput] = useState('');
  const [clientCompanyInput, setClientCompanyInput] = useState('');
  const [clientContactInput, setClientContactInput] = useState('');
  const [clientEmailInput, setClientEmailInput] = useState('');
  const [clientPhoneInput, setClientPhoneInput] = useState('');
  const [clientWhatsappInput, setClientWhatsappInput] = useState('');
  const [clientCountryInput, setClientCountryInput] = useState('BJ');
  const [clientCityInput, setClientCityInput] = useState('');
  const [clientSectorInput, setClientSectorInput] = useState('Commerce');
  const [clientBillingModeInput, setClientBillingModeInput] = useState('agency_wallet');
  const [clientBudgetCapInput, setClientBudgetCapInput] = useState('100000');
  const [clientCustomFeeInput, setClientCustomFeeInput] = useState('');
  const [clientCurrencyInput, setClientCurrencyInput] = useState('XOF');
  const [clientNotesInput, setClientNotesInput] = useState('');

  // Campaign Filter in Overview
  const [campaignSearchQuery, setCampaignSearchQuery] = useState('');
  const [campaignStatusFilter, setCampaignStatusFilter] = useState('ALL');
  const [campaignClientFilter, setCampaignClientFilter] = useState('ALL');

  const [confirmModal, setConfirmModal] = useState<ConfirmModalState>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });
  const askConfirm = (opts: Omit<ConfirmModalState, 'isOpen'>) => {
    setConfirmModal({ ...opts, isOpen: true });
  };

  const handleStopAgencyCampaign = async (c: AgencyData['campaigns'][number]) => {
    setErr(null);
    let preview: {
      currency: string;
      lockedCommitmentMinor: number;
      releasableNowMinor: number;
      acceptedOrPublishedCount: number;
    } | null = null;
    try {
      preview = await apiRequest(`/api/v1/campaigns/${c.id}/escrow-status`);
    } catch (previewErr) {
      console.warn('[WhatsAds Agency] Impossible de prévisualiser le séquestre:', previewErr);
    }
    const curr = preview?.currency || c.currency;
    const releasable = preview?.releasableNowMinor ?? Math.max(0, c.budget_total_minor - c.budget_spent_minor);
    const locked = preview?.lockedCommitmentMinor ?? 0;
    const detail = [
      releasable > 0
        ? `• ${formatMoney(releasable, curr)} non engagés seront immédiatement replacés sur le solde disponible.`
        : null,
      locked > 0
        ? `• ${formatMoney(locked, curr)} restent sécurisés sous séquestre pour ${preview?.acceptedOrPublishedCount || 0} mission(s) déjà acceptée(s) ou preuve(s) en attente.`
        : null,
    ]
      .filter(Boolean)
      .join('\n');

    askConfirm({
      title: `Arrêter « ${c.title} » ?`,
      message: detail || 'Confirmer l’arrêt définitif de cette campagne client ?',
      confirmLabel: releasable > 0 ? 'Arrêter & Récupérer' : 'Confirmer l’arrêt',
      danger: true,
      onConfirm: async () => {
        try {
          const res = await apiRequest<{ releasedMinor: number; lockedCommitmentMinor: number; finalStatus: string }>(
            `/api/v1/campaigns/${c.id}/stop`,
            { method: 'POST' }
          );
          setMsg(
            res.finalStatus === 'stopping'
              ? `Arrêt enregistré pour « ${c.title} » : ${formatMoney(res.releasedMinor, curr)} débloqués, ${formatMoney(
                  res.lockedCommitmentMinor,
                  curr
                )} maintenus sous séquestre.`
              : `Campagne « ${c.title} » arrêtée (${formatMoney(res.releasedMinor, curr)} restitués au solde disponible).`
          );
          loadAgency();
        } catch (e: unknown) {
          setErr(e instanceof Error ? e.message : 'Erreur lors de l’arrêt de la campagne.');
        }
      },
    });
  };

  const handleToggleAgencyCampaignStatus = (c: AgencyData['campaigns'][number]) => {
    const next = c.status === 'active' ? 'paused' : 'active';
    askConfirm({
      title: next === 'paused' ? 'Mettre la campagne en pause' : 'Réactiver la campagne',
      message:
        next === 'paused'
          ? `Suspendre temporairement la diffusion de « ${c.title} » ?`
          : `Relancer la diffusion de « ${c.title} » ?`,
      confirmLabel: next === 'paused' ? 'Mettre en pause' : 'Réactiver',
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/campaigns/${c.id}/status`, {
            method: 'PATCH',
            body: { status: next },
          });
          setMsg(next === 'paused' ? `Campagne « ${c.title} » mise en pause.` : `Campagne « ${c.title} » réactivée.`);
          loadAgency();
        } catch (e: unknown) {
          setErr(e instanceof Error ? e.message : 'Erreur lors du changement de statut.');
        }
      },
    });
  };

  const handleStartAgencyRevision = (c: AgencyData['campaigns'][number]) => {
    setEditingRevisionCamp(c);
    setRevTitle(c.title);
    let parsedCreative = { headline: '', bodyText: '', mediaUrl: '' };
    try {
      if (c.creative_json) parsedCreative = JSON.parse(c.creative_json);
    } catch {
      parsedCreative = { headline: '', bodyText: '', mediaUrl: '' };
    }
    setRevHeadline(parsedCreative.headline || c.title);
    setRevBody(parsedCreative.bodyText || '');
    setRevMediaUrl(parsedCreative.mediaUrl || '');
  };

  const handleUploadAgencyRevMedia = async (file: File) => {
    setUploadingRevMedia(true);
    setErr(null);
    try {
      const uploaded = await uploadMediaFile(file);
      setRevMediaUrl(uploaded.secureUrl);
      setMsg('Média de révision importé.');
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Impossible d’importer le média.');
    } finally {
      setUploadingRevMedia(false);
    }
  };

  const handleSubmitAgencyRevision = (e: FormEvent) => {
    e.preventDefault();
    if (!editingRevisionCamp) return;
    askConfirm({
      title: 'Renvoyer la campagne corrigée',
      message: 'Transmettre cette version corrigée à l’équipe de modération WhatsAds ?',
      confirmLabel: 'Envoyer pour validation',
      onConfirm: async () => {
        setRevSubmitting(true);
        setErr(null);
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
          setMsg('Campagne corrigée et renvoyée pour modération.');
          loadAgency();
        } catch (e: unknown) {
          setErr(e instanceof Error ? e.message : 'Erreur lors du renvoi pour modération.');
        } finally {
          setRevSubmitting(false);
        }
      },
    });
  };

  const handleStopAgencyWebCampaign = (wc: NonNullable<AgencyData['webCampaigns']>[number]) => {
    askConfirm({
      title: `Arrêter la campagne Web « ${wc.title} » ?`,
      message:
        'La diffusion sur les sites partenaires sera immédiatement stoppée et le reliquat non consommé sera restitué sur le solde disponible.',
      confirmLabel: 'Arrêter & Restituer',
      danger: true,
      onConfirm: async () => {
        setErr(null);
        setMsg(null);
        try {
          const res = await apiRequest<{ unlockedEscrowMinor?: number }>(`/api/v1/web-ads/campaigns/${wc.id}/status`, {
            method: 'PATCH',
            body: { status: 'cancelled' },
          });
          const unlocked = Number(res.unlockedEscrowMinor || 0);
          setMsg(
            unlocked > 0
              ? `Campagne Web « ${wc.title} » arrêtée : ${formatMoney(unlocked, wc.currency)} restitués sur le solde disponible.`
              : `Campagne Web « ${wc.title} » arrêtée définitivement.`
          );
          loadAgency();
        } catch (e: unknown) {
          setErr(e instanceof Error ? e.message : 'Erreur lors de l’arrêt de la campagne Web.');
        }
      },
    });
  };

  const loadAgency = useCallback(() => {
    apiRequest<AgencyData>('/api/v1/agency/overview')
      .then((res) => {
        setData(res);
        setInvoicesList(res.invoices || []);
        if (res.organizations?.[0]) {
          const org0 = res.organizations[0];
          const pct = Number(((org0.client_fee_bps ?? 1000) / 100).toFixed(2));
          setClientFeePercent(String(pct));
          setOrgName(org0.name);
          setOrgCountryCode(org0.country_code || 'BJ');
          setOrgCity(org0.city || '');
          setRegistrationNumber(org0.registration_number || '');
          setLegalRepName(org0.legal_rep_name || '');
          setWebsiteUrl(org0.website_url || '');
          setDefaultCurrency(org0.default_currency || res.financialSummary?.currency || 'XOF');
          setAvatarUrl(org0.avatar_url || '');
          setTaxId(org0.tax_id || '');
          setPhone(org0.phone || '');
          setBillingAddress(org0.billing_address || '');
        }
      })
      .catch((loadErr: unknown) => {
        setErr(loadErr instanceof Error ? loadErr.message : 'Erreur chargement espace agence.');
      });
    apiRequest<WebAnalyticsPayload>('/api/v1/web-ads/agency/analytics')
      .then((aRes) => {
        if (aRes) setWebAnalytics(aRes);
      })
      .catch((analyticsErr: unknown) => {
        console.warn('[WhatsAds Agency] Erreur chargement analytics Web:', analyticsErr);
      });
  }, []);

  const handleGenerateInvoice = async (e: FormEvent) => {
    e.preventDefault();
    setGeneratingInvoice(true);
    setMsg(null);
    setErr(null);
    try {
      const targetCid = selectedWorkspaceClientId !== 'ALL' ? selectedWorkspaceClientId : undefined;
      await apiRequest('/api/v1/agency/invoices/generate', {
        method: 'POST',
        body: {
          invoiceType: genInvoiceType,
          clientId: targetCid,
          periodMonth: genInvoiceMonth,
          taxRatePercent: Number(genInvoiceTax || 0),
          notes: genInvoiceNotes.trim() || undefined,
        },
      });
      const invRes = await apiRequest<{ invoices: AgencyInvoiceItem[] }>('/api/v1/agency/invoices');
      setInvoicesList(invRes.invoices || []);
      setGenInvoiceNotes('');
      setMsg(genInvoiceType === 'proforma' ? 'Facture proforma générée avec succès.' : 'Facture mensuelle groupée générée avec succès.');
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur génération facture.');
    } finally {
      setGeneratingInvoice(false);
    }
  };

  const handleExportInvoicePdf = (inv: AgencyInvoiceItem) => {
    let items: Array<{ title: string; clientName?: string; billingModel: string; channelType: string; amountMinor: number }> = [];
    try {
      items = JSON.parse(inv.line_items_json || '[]');
    } catch {}
    const rowsHtml = items
      .map(
        (li) =>
          `<tr><td>${escapeHtml(li.title)}</td><td>${escapeHtml(li.clientName || inv.client_name || 'Client')}</td><td>${escapeHtml(li.channelType)} · ${escapeHtml(li.billingModel)}</td><td style="text-align:right"><strong>${escapeHtml(formatMoney(li.amountMinor, inv.currency))}</strong></td></tr>`
      )
      .join('');
    exportHtmlToPdf(
      `${inv.invoice_type === 'proforma' ? 'FACTURE PROFORMA' : 'FACTURE MENSUELLE AGENCE'} — ${inv.invoice_number}`,
      `
        <p><strong>Agence émettrice :</strong> ${escapeHtml(orgName || 'Agence WhatsAds')}${taxId ? ` · IFU : ${escapeHtml(taxId)}` : ''}${billingAddress ? ` · ${escapeHtml(billingAddress)}` : ''}</p>
        <p><strong>Client :</strong> ${escapeHtml(inv.client_name || 'Consolidé Multi-Clients')} · <strong>Période :</strong> ${escapeHtml(inv.period_month)} · <strong>Émise le :</strong> ${escapeHtml(formatDateTime(inv.issued_at))}</p>
        <table>
          <thead><tr><th>Campagne</th><th>Client</th><th>Canal / Modèle</th><th style="text-align:right">Montant</th></tr></thead>
          <tbody>${rowsHtml || '<tr><td colspan="4">Aucune campagne facturée sur cette période.</td></tr>'}</tbody>
        </table>
        <table style="margin-top:14px">
          <tbody>
            <tr><td>Sous-total média</td><td style="text-align:right">${escapeHtml(formatMoney(inv.subtotal_minor, inv.currency))}</td></tr>
            <tr><td>Honoraires gestion agence</td><td style="text-align:right">${escapeHtml(formatMoney(inv.agency_fee_minor, inv.currency))}</td></tr>
            <tr><td>TVA / Taxes</td><td style="text-align:right">${escapeHtml(formatMoney(inv.tax_minor, inv.currency))}</td></tr>
            <tr><td><strong>Total TTC</strong></td><td style="text-align:right"><strong>${escapeHtml(formatMoney(inv.total_minor, inv.currency))}</strong></td></tr>
          </tbody>
        </table>
        ${inv.notes ? `<p style="margin-top:10px"><strong>Notes :</strong> ${escapeHtml(inv.notes)}</p>` : ''}
      `
    );
  };

  useEffect(() => {
    loadAgency();
  }, [loadAgency]);

  const handleUploadAgencyAvatar = async (file: File) => {
    setUploadingAvatar(true);
    setErr(null);
    try {
      const uploaded = await uploadMediaFile(file);
      setAvatarUrl(uploaded.secureUrl);
      setMsg('Logo / Avatar agence importé.');
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur import logo.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleUpdateAgencySettings = (e: FormEvent) => {
    e.preventDefault();
    if (!data?.organizations?.[0]) return;
    askConfirm({
      title: 'Enregistrer le profil & barème Agence',
      message: `Mettre à jour les informations de « ${orgName} » et votre commission de gestion (${(Number(clientFeeBps) / 100).toFixed(2)}%) ?`,
      confirmLabel: 'Enregistrer',
      onConfirm: async () => {
        setMsg(null);
        setErr(null);
        try {
            await apiRequest('/api/v1/agency/organization', {
            method: 'PUT',
            body: {
              organizationId: data.organizations[0].id,
              clientFeeBps: Number(clientFeeBps),
              name: orgName.trim(),
              countryCode: orgCountryCode,
              city: orgCity.trim() || null,
              registrationNumber: registrationNumber.trim() || null,
              legalRepName: legalRepName.trim() || null,
              websiteUrl: websiteUrl.trim() || null,
              defaultCurrency,
              avatarUrl: avatarUrl.trim() || null,
              taxId: taxId.trim() || null,
              billingAddress: billingAddress.trim() || null,
              phone: phone.trim() || null,
            },
          });
          setFeeSaved(true);
          setTimeout(() => setFeeSaved(false), 3000);
          setMsg('Profil d’agence et commission de gestion enregistrés avec succès.');
          loadAgency();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur mise à jour agence.');
        }
      },
    });
  };

  const openCreateClientModal = () => {
    setEditingClient(null);
    setClientNameInput('');
    setClientCompanyInput('');
    setClientContactInput('');
    setClientEmailInput('');
    setClientPhoneInput('');
    setClientWhatsappInput('');
    setClientCountryInput(data?.organizations[0]?.country_code || 'BJ');
    setClientCityInput('');
    setClientSectorInput('Commerce');
    setClientBillingModeInput('agency_wallet');
    setClientBudgetCapInput('100000');
    setClientCustomFeeInput('');
    setClientCurrencyInput(data?.campaigns[0]?.currency || 'XOF');
    setClientNotesInput('');
    setShowClientModal(true);
  };

  const openEditClientModal = (client: AgencyClientItem) => {
    setEditingClient(client);
    setClientNameInput(client.name);
    setClientCompanyInput(client.company_name || '');
    setClientContactInput(client.contact_name || '');
    setClientEmailInput(client.email || '');
    setClientPhoneInput(client.phone || '');
    setClientWhatsappInput(client.whatsapp_number || '');
    setClientCountryInput(client.country_code || 'BJ');
    setClientCityInput(client.city || '');
    setClientSectorInput(client.sector || 'Commerce');
    setClientBillingModeInput(client.billing_mode || 'agency_wallet');
    setClientBudgetCapInput(String(client.budget_cap_minor || 0));
    setClientCustomFeeInput(client.custom_fee_bps !== null && client.custom_fee_bps !== undefined ? String(client.custom_fee_bps) : '');
    setClientCurrencyInput(client.currency || 'XOF');
    setClientNotesInput(client.notes || '');
    setShowClientModal(true);
  };

  const handleSaveClient = (e: FormEvent) => {
    e.preventDefault();
    if (!clientNameInput.trim()) return;
    const isEdit = Boolean(editingClient);
    askConfirm({
      title: isEdit ? 'Modifier le client agence' : 'Créer un nouveau client agence',
      message: isEdit
        ? `Confirmer la modification des paramètres pour « ${clientNameInput} » ?`
        : `Ajouter le client « ${clientNameInput} » à votre agence et générer son lien de suivi en direct ?`,
      confirmLabel: isEdit ? 'Modifier' : 'Créer le client',
      onConfirm: async () => {
        setMsg(null);
        setErr(null);
        try {
          if (isEdit && editingClient) {
            await apiRequest(`/api/v1/agency/clients/${editingClient.id}`, {
              method: 'PUT',
              body: {
                name: clientNameInput.trim(),
                companyName: clientCompanyInput.trim() || null,
                contactName: clientContactInput.trim() || null,
                email: clientEmailInput.trim() || null,
                phone: clientPhoneInput.trim() || null,
                whatsappNumber: clientWhatsappInput.trim() || null,
                countryCode: clientCountryInput,
                city: clientCityInput.trim() || null,
                sector: clientSectorInput,
                billingMode: clientBillingModeInput,
                budgetCapMinor: Number(clientBudgetCapInput || 0),
                customFeeBps: clientCustomFeeInput ? Number(clientCustomFeeInput) : null,
                currency: clientCurrencyInput,
                notes: clientNotesInput.trim() || null,
              },
            });
            setMsg(`Client « ${clientNameInput} » mis à jour avec succès.`);
          } else {
            await apiRequest('/api/v1/agency/clients', {
              method: 'POST',
              body: {
                organizationId: data?.organizations[0]?.id,
                name: clientNameInput.trim(),
                companyName: clientCompanyInput.trim() || null,
                contactName: clientContactInput.trim() || null,
                email: clientEmailInput.trim() || null,
                phone: clientPhoneInput.trim() || null,
                whatsappNumber: clientWhatsappInput.trim() || null,
                countryCode: clientCountryInput,
                city: clientCityInput.trim() || null,
                sector: clientSectorInput,
                billingMode: clientBillingModeInput,
                budgetCapMinor: Number(clientBudgetCapInput || 0),
                customFeeBps: clientCustomFeeInput ? Number(clientCustomFeeInput) : null,
                currency: clientCurrencyInput,
                notes: clientNotesInput.trim() || null,
              },
            });
            setMsg(`Client « ${clientNameInput} » créé avec lien de suivi temps réel dédié.`);
          }
          setShowClientModal(false);
          loadAgency();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur enregistrement client.');
        }
      },
    });
  };

  const handleDeleteClient = (client: AgencyClientItem) => {
    askConfirm({
      title: 'Supprimer le client agence',
      message: `Supprimer définitivement le client « ${client.name} » ? Ses campagnes associées resteront dans votre historique WhatsAds.`,
      confirmLabel: 'Supprimer le client',
      danger: true,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/agency/clients/${client.id}`, { method: 'DELETE' });
          setMsg(`Client « ${client.name} » supprimé.`);
          loadAgency();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur suppression client.');
        }
      },
    });
  };

  const handleRotateShareToken = (client: AgencyClientItem) => {
    askConfirm({
      title: 'Régénérer le lien client en direct',
      message: `Générer un nouveau lien de suivi sécurisé pour « ${client.name} » ? L’ancien lien sera immédiatement invalidé.`,
      confirmLabel: 'Régénérer le lien',
      onConfirm: async () => {
        try {
          const res = await apiRequest<{ shareToken: string }>(`/api/v1/agency/clients/${client.id}/rotate-token`, {
            method: 'POST',
          });
          const fullUrl = `${window.location.origin}/?clientReport=${res.shareToken}`;
          await navigator.clipboard.writeText(fullUrl).catch(() => {});
          setMsg(`Nouveau lien client copié dans le presse-papiers.`);
          loadAgency();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur régénération lien.');
        }
      },
    });
  };

  const copyClientShareUrl = async (token: string) => {
    const fullUrl = `${window.location.origin}/?clientReport=${token}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedToken(token);
      setMsg(`Lien de suivi client temps réel copié : ${fullUrl}`);
      setTimeout(() => setCopiedToken(null), 3000);
    } catch {
      setMsg(`Lien de suivi client : ${fullUrl}`);
    }
  };

  const handleAddMember = (e: FormEvent) => {
    e.preventDefault();
    if (!data?.organizations?.[0]) return;
    askConfirm({
      title: 'Ajouter un collaborateur',
      message: `Donner accès à « ${inviteEmail} » avec le rôle ${inviteRole} dans votre agence ?`,
      confirmLabel: 'Confirmer l’ajout',
      onConfirm: async () => {
        setMsg(null);
        setErr(null);
        try {
          await apiRequest('/api/v1/agency/members', {
            method: 'POST',
            body: {
              organizationId: data.organizations[0].id,
              email: inviteEmail,
              memberRole: inviteRole,
            },
          });
          setInviteEmail('');
          setMsg('Collaborateur ajouté à l’organisation avec succès.');
          loadAgency();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur ajout collaborateur.');
        }
      },
    });
  };

  const exportAgencyReport = (format: 'json' | 'pdf') => {
    if (!data) return;
    askConfirm({
      title: `Télécharger le rapport d'agence (${format.toUpperCase()})`,
      message: `Exporter l'historique complet de vos ${data.campaigns.length} campagnes clients et honoraires ?`,
      confirmLabel: `Télécharger ${format.toUpperCase()}`,
      onConfirm: () => {
        if (format === 'json') {
          const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `whatsads-agence-${data.organizations[0]?.name.toLowerCase().replace(/\s+/g, '-') || 'rapport'}.json`;
          a.click();
          URL.revokeObjectURL(url);
        } else {
          const rowsHtml = data.campaigns
            .map(
              (c) => `
              <tr>
                <td><strong>${escapeHtml(c.title)}</strong></td>
                <td>${escapeHtml(c.client_name || 'Compte propre')}</td>
                <td>${escapeHtml(c.status)}</td>
                <td style="text-align:right">${Number(c.budget_total_minor)} ${escapeHtml(c.currency)}</td>
                <td style="text-align:right"><strong>${Number(c.budget_spent_minor)} ${escapeHtml(c.currency)}</strong></td>
              </tr>
            `
            )
            .join('');
          exportHtmlToPdf(
            `Rapport Agence — ${data.organizations[0]?.name || 'WhatsAds'}`,
            `
            <p><strong>Commission Agence :</strong> ${(Number(clientFeeBps) / 100).toFixed(2)}% · <strong>Date :</strong> ${escapeHtml(new Date().toLocaleDateString('fr-FR'))}</p>
            <p><strong>Budget Total Géré :</strong> ${Number(totalBudget)} ${escapeHtml(primaryCurrency)} · <strong>Dépensé :</strong> ${Number(totalSpent)} ${escapeHtml(primaryCurrency)}</p>
            <table>
              <thead>
                <tr>
                  <th>Campagne</th>
                  <th>Client</th>
                  <th>Statut</th>
                  <th style="text-align:right">Budget engagé</th>
                  <th style="text-align:right">Dépensé</th>
                </tr>
              </thead>
              <tbody>
                ${rowsHtml || '<tr><td colspan="5">Aucune campagne.</td></tr>'}
              </tbody>
            </table>
            `
          );
        }
      },
    });
  };

  if (!data) {
    return <div className="text-xs text-slate-500">Chargement de l’espace Agence...</div>;
  }

  const org = data.organizations[0];
  const primaryCurrency = data.campaigns[0]?.currency || 'XOF';
  const totalBudget = data.financialSummary?.totalManagedBudgetMinor ?? data.campaigns.reduce((acc, c) => acc + c.budget_total_minor, 0);
  const totalSpent = data.financialSummary?.totalManagedSpentMinor ?? data.campaigns.reduce((acc, c) => acc + c.budget_spent_minor, 0);
  const clientsList = data.clients || [];
  const capAlertClients = clientsList.filter((cl) => cl.capAlertLevel === 'warning_80' || cl.capAlertLevel === 'cap_100');

  const filteredClients = clientsList.filter((cl) => {
    if (selectedWorkspaceClientId !== 'ALL' && cl.id !== selectedWorkspaceClientId) return false;
    if (clientBillingFilter !== 'ALL' && cl.billing_mode !== clientBillingFilter) return false;
    return matchesSmartQuery(
      clientSearchQuery,
      cl.name,
      cl.company_name,
      cl.contact_name,
      cl.email,
      cl.phone,
      cl.whatsapp_number,
      cl.city,
      cl.sector,
      cl.country_code
    );
  });

  const filteredCampaigns = data.campaigns.filter((c) => {
    if (selectedWorkspaceClientId !== 'ALL' && c.client_id !== selectedWorkspaceClientId) return false;
    if (campaignStatusFilter !== 'ALL' && c.status !== campaignStatusFilter) return false;
    if (campaignClientFilter !== 'ALL' && (c.client_id || 'DIRECT') !== campaignClientFilter) return false;
    return matchesSmartQuery(campaignSearchQuery, c.title, c.client_name, c.objective, c.status);
  });

  const filteredWebCampaigns = (data.webCampaigns || []).filter((wc) => {
    if (selectedWorkspaceClientId !== 'ALL' && wc.client_id !== selectedWorkspaceClientId) return false;
    if (campaignStatusFilter !== 'ALL' && wc.status !== campaignStatusFilter) return false;
    if (campaignClientFilter !== 'ALL' && (wc.client_id || 'DIRECT') !== campaignClientFilter) return false;
    return matchesSmartQuery(campaignSearchQuery, wc.title, wc.client_name, wc.objective, wc.status);
  });

  const filteredInvoices = invoicesList.filter(
    (inv) => selectedWorkspaceClientId === 'ALL' || inv.client_id === selectedWorkspaceClientId
  );

  const feePercentage = (Number(clientFeeBps) / 100).toFixed(2);
  const estimatedAgencyMargin =
    data.financialSummary?.totalAgencyFeesEarnedMinor ?? Math.round((totalSpent * Number(clientFeeBps)) / 10000);

  return (
    <div className="space-y-4 sm:space-y-6">
      <TipInPushBanner onOpenTips={() => setActiveTab('tips')} />
      <AppDownloadLinksBar compact />

      {/* Top Header Bar & Sub-navigation */}
      <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 shadow-sm">
        <div className="flex items-center gap-3 min-w-0">
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={org?.name || 'Agence'}
              className="w-12 h-12 rounded-2xl object-cover border border-slate-200 shrink-0"
            />
          ) : (
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-slate-900 to-slate-800 text-white flex items-center justify-center font-bold text-lg shadow-sm shrink-0">
              <Building2 className="w-6 h-6 text-emerald-400" />
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">{org?.name || 'Organisation Agence'}</h3>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 dark:bg-emerald-950/75 text-emerald-800 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-700/50 shrink-0">
                Agence Certifiée
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              Pays : {org?.country_code || 'BJ'} · Clients, Campagnes &amp; Liens de suivi direct
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 max-w-full">
          {/* Quick Client Switcher without reload */}
          <select
            value={selectedWorkspaceClientId}
            onChange={(e) => {
              const cid = e.target.value;
              setSelectedWorkspaceClientId(cid);
              setCampaignClientFilter(cid === 'ALL' ? 'ALL' : cid);
              if (cid !== 'ALL') setSelectedTikTokClientId(cid);
            }}
            aria-label="Basculer rapidement de client"
            className="h-9 px-3 rounded-xl border border-emerald-200 bg-emerald-50/70 text-emerald-950 text-xs font-bold cursor-pointer outline-none"
          >
            <option value="ALL">Tous mes clients ({clientsList.length})</option>
            {clientsList.map((cl) => (
              <option key={cl.id} value={cl.id}>
                Client : {cl.name}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/90 dark:border dark:border-slate-700/80 rounded-2xl overflow-x-auto max-w-full">
          <button
            type="button"
            data-guide-target="tab-clients"
            onClick={() => setActiveTab('clients')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-all ${
              activeTab === 'clients'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Clients ({clientsList.length})
          </button>
          <button
            type="button"
            data-guide-target="tab-overview"
            onClick={() => setActiveTab('overview')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-all ${
              activeTab === 'overview'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Campagnes ({data.campaigns.length})
          </button>
          <button
            type="button"
            data-guide-target="tab-web_ads"
            onClick={() => setActiveTab('web_ads')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all cursor-pointer ${
              activeTab === 'web_ads'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Globe className="w-3.5 h-3.5 text-sky-600" /> Campagnes Web
          </button>
          <span aria-hidden="true" className="h-5 w-px bg-slate-300 dark:bg-slate-700 mx-0.5 shrink-0" />
          <button
            type="button"
            data-guide-target="tab-local_commerce"
            onClick={() => setActiveTab('local_commerce')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all cursor-pointer ${
              activeTab === 'local_commerce'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Store className="w-3.5 h-3.5 text-emerald-600" /> Vitrines &amp; Local
          </button>
          <button
            type="button"
            data-guide-target="tab-spectators"
            onClick={() => setActiveTab('spectators')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all ${
              activeTab === 'spectators'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Activity className="w-3.5 h-3.5 text-emerald-600" /> Spectateurs &amp; Trafic
          </button>
          <button
            type="button"
            data-guide-target="tab-map"
            onClick={() => {
              setMapDomainPreset('all');
              setMapBusinessId(undefined);
              setActiveTab('map');
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all ${
              activeTab === 'map'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Globe className="w-3.5 h-3.5 text-indigo-600" /> Carte en direct
          </button>
          <button
            type="button"
            data-guide-target="tab-invoices"
            onClick={() => setActiveTab('invoices')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all ${
              activeTab === 'invoices'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <FileText className="w-3.5 h-3.5 text-emerald-600" /> Factures ({invoicesList.length})
          </button>
          <button
            type="button"
            data-guide-target="tab-guide"
            onClick={() => setActiveTab('guide')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all ${
              activeTab === 'guide'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 text-emerald-600" /> Guide Agence
          </button>
          <button
            type="button"
            data-guide-target="tab-community"
            onClick={() => setActiveTab('community')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all ${
              activeTab === 'community'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Trophy className="w-3.5 h-3.5 text-emerald-600" /> Community &amp; Parrainage
          </button>
          <button
            type="button"
            data-guide-target="tab-tips"
            onClick={() => setActiveTab('tips')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all ${
              activeTab === 'tips'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Lightbulb className="w-3.5 h-3.5 text-amber-500" /> Astuces
          </button>
          <button
            type="button"
            data-guide-target="tab-profile"
            onClick={() => setActiveTab('profile')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-all ${
              activeTab === 'profile'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Configuration &amp; Honoraires
          </button>
        </div>
        </div>
      </div>

      {capAlertClients.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 text-amber-950 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              Alerte plafond budgétaire mensuel :{' '}
              {capAlertClients.map((c) => `${c.name} (${c.usagePercent ?? 0}%)`).join(', ')}
            </span>
          </div>
          <span className="font-mono text-[11px] font-bold text-amber-800">
            Cloisonnement strict actif
          </span>
        </div>
      )}

      {/* Executive Agency KPI Strip — 2 rows of 2 on mobile, 1 row of 4 on desktop */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-3 sm:p-4 space-y-1 min-w-0">
          <div className="flex items-center justify-between gap-1.5 text-[11px] sm:text-xs text-slate-500">
            <span className="truncate">Clients sous gestion</span>
            <Briefcase className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-400 shrink-0" />
          </div>
          <div className="text-base sm:text-xl font-bold font-mono tabular-nums text-slate-900 truncate">
            {clientsList.length}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-3 sm:p-4 space-y-1 min-w-0">
          <div className="flex items-center justify-between gap-1.5 text-[11px] sm:text-xs text-slate-500">
            <span className="truncate">Campagnes gérées</span>
            <Layers className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600 shrink-0" />
          </div>
          <div className="text-base sm:text-xl font-bold font-mono tabular-nums text-slate-900 truncate">
            {data.campaigns.length}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-3 sm:p-4 space-y-1 min-w-0">
          <div className="flex items-center justify-between gap-1.5 text-[11px] sm:text-xs text-slate-500">
            <span className="truncate">Budget clients total</span>
            <Wallet className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-400 shrink-0" />
          </div>
          <div className="text-base sm:text-xl font-bold font-mono tabular-nums text-slate-900 truncate">
            {formatMoney(totalBudget, primaryCurrency)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-3 sm:p-4 space-y-1 min-w-0">
          <div className="flex items-center justify-between gap-1.5 text-[11px] sm:text-xs text-slate-500">
            <span className="truncate">Honoraires agence ({feePercentage}%)</span>
            <TrendingUp className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600 shrink-0" />
          </div>
          <div className="text-base sm:text-xl font-bold font-mono tabular-nums text-emerald-700 truncate">
            {formatMoney(estimatedAgencyMargin, primaryCurrency)}
          </div>
        </div>
      </div>

      {msg && <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-2xl p-3.5">{msg}</div>}
      {err && <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-2xl p-3.5">{err}</div>}

      {/* TAB 1: CLIENTS MANAGEMENT (Creation, Tracking Link, Financial Controls) */}
      {activeTab === 'clients' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                Gestion des Clients &amp; Liens de Suivi Temps Réel
              </h3>
              <p className="text-xs text-slate-500">
                Créez vos clients, définissez leurs honoraires et transmettez-leur leur lien de suivi en direct sécurisé.
              </p>
            </div>
            <button
              type="button"
              onClick={openCreateClientModal}
              className="h-11 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
            >
              <Plus className="w-4 h-4" /> Nouveau Client
            </button>
          </div>

          <SmartFilterBar
            query={clientSearchQuery}
            onQueryChange={setClientSearchQuery}
            placeholder="Rechercher un client par nom, société, WhatsApp, email, ville..."
            facets={[
              {
                id: 'billing',
                label: 'Mode de facturation',
                value: clientBillingFilter,
                onChange: setClientBillingFilter,
                options: [
                  { value: 'ALL', label: 'Tous modes' },
                  { value: 'agency_wallet', label: 'Portefeuille Agence' },
                  { value: 'client_direct', label: 'Direct Client' },
                  { value: 'retainer', label: 'Forfait Mensuel' },
                ],
              },
            ]}
            totalCount={clientsList.length}
            filteredCount={filteredClients.length}
            unitLabel="client(s)"
            onReset={() => {
              setClientSearchQuery('');
              setClientBillingFilter('ALL');
            }}
          />

          {filteredClients.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center space-y-3">
              <Briefcase className="w-10 h-10 text-slate-300 mx-auto" />
              <div className="text-sm font-bold text-slate-900">Aucun client trouvé</div>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Créez votre premier client agence pour lui affecter des campagnes publicitaires et lui donner son lien de suivi en direct.
              </p>
              <button
                type="button"
                onClick={openCreateClientModal}
                className="h-11 px-5 rounded-2xl bg-slate-900 text-white text-xs font-bold"
              >
                Créer un client maintenant
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredClients.map((client) => {
                const shareLink = `${window.location.origin}/?clientReport=${client.share_token}`;
                return (
                  <div
                    key={client.id}
                    className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4 shadow-2xs hover:border-slate-300 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-base font-extrabold text-slate-900 truncate">{client.name}</h4>
                          {client.company_name && (
                            <span className="text-xs font-semibold text-slate-500 truncate">
                              ({client.company_name})
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                            {client.country_code}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-2">
                          {client.sector && <span>{client.sector}</span>}
                          {client.whatsapp_number && (
                            <span className="font-mono text-emerald-700">WA: {client.whatsapp_number}</span>
                          )}
                          {client.email && <span>{client.email}</span>}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0 flex-wrap justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedWorkspaceClientId(client.id);
                            setCampaignClientFilter(client.id);
                            setActiveTab('spectators');
                          }}
                          title="Inspecter tous les spectateurs de ce client"
                          className="px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <Users className="w-3.5 h-3.5" /> Spectateurs
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedWorkspaceClientId(client.id);
                            setSelectedWorkspaceCampaignId('ALL');
                            setMapBusinessId(undefined);
                            setMapDomainPreset('all');
                            setActiveTab('map');
                          }}
                          title="Voir ce client sur la Carte Trafic Monde"
                          className="px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <Globe className="w-3.5 h-3.5" /> Carte
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditClientModal(client)}
                          aria-label="Modifier le client"
                          className="p-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteClient(client)}
                          aria-label="Supprimer le client"
                          className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Financial & Performance Tiles */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <div className="bg-slate-50 border border-slate-100 rounded-2xl p-2.5">
                        <div className="text-[10px] text-slate-500">Campagnes</div>
                        <div className="font-mono font-extrabold text-slate-900 text-sm mt-0.5">
                          {client.campaignsCount ?? 0}
                        </div>
                      </div>
                      <div className="bg-slate-50 border border-slate-100 rounded-2xl p-2.5">
                        <div className="text-[10px] text-slate-500">Vues / Clics</div>
                        <div className="font-mono font-bold text-slate-900 text-xs mt-0.5 truncate">
                          {(client.verifiedViews || client.reportedViews || client.estimatedViews || 0).toLocaleString('fr-FR')} vues · {client.validClicks ?? 0} clics
                        </div>
                      </div>
                      <div className="bg-slate-50 border border-slate-100 rounded-2xl p-2.5">
                        <div className="text-[10px] text-slate-500">
                          Dépensé / Plafond ({client.billing_mode === 'client_direct' ? 'Direct' : client.billing_mode === 'retainer' ? 'Forfait' : 'Agence'})
                        </div>
                        <div className="font-mono font-bold text-slate-800 text-xs mt-0.5 truncate">
                          {formatMoney(client.totalSpentMinor ?? 0, client.currency)}
                          {client.budget_cap_minor > 0 ? ` / ${formatMoney(client.budget_cap_minor, client.currency)}` : ''}
                        </div>
                      </div>
                      <div className="bg-emerald-50/60 border border-emerald-100 rounded-2xl p-2.5">
                        <div className="text-[10px] text-emerald-800">Honoraires Agence</div>
                        <div className="font-mono font-bold text-emerald-700 text-xs mt-0.5 truncate">
                          {formatMoney(client.estimatedFeeMinor ?? 0, client.currency)} (
                          {((client.effectiveFeeBps ?? 1000) / 100).toFixed(1)}%)
                        </div>
                      </div>
                    </div>

                    {client.budget_cap_minor > 0 && (
                      <div className="space-y-1.5 text-[11px]">
                        <div className="flex items-center justify-between">
                          <span className="text-slate-600 font-semibold">
                            Consommation mensuelle : {formatMoney(client.spentThisMonthMinor ?? 0, client.currency)} / {formatMoney(client.budget_cap_minor, client.currency)}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full font-mono font-bold ${
                              client.capAlertLevel === 'cap_100'
                                ? 'bg-rose-100 text-rose-800'
                                : client.capAlertLevel === 'warning_80'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {client.capAlertLevel === 'cap_100'
                              ? 'Plafond 100 % atteint'
                              : client.capAlertLevel === 'warning_80'
                              ? `Alerte ${client.usagePercent ?? 80} %`
                              : `${client.usagePercent ?? 0} %`}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              client.capAlertLevel === 'cap_100'
                                ? 'bg-rose-500'
                                : client.capAlertLevel === 'warning_80'
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                            }`}
                            style={{ width: `${Math.min(100, client.usagePercent ?? 0)}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Live Tracking Link Box */}
                    <div className="bg-slate-50 border border-slate-200/90 rounded-2xl p-3 space-y-2">
                      <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                        <span className="flex items-center gap-1.5 text-emerald-800">
                          <Share2 className="w-3.5 h-3.5 text-emerald-600" /> Lien Client Temps Réel
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRotateShareToken(client)}
                          className="text-[11px] text-slate-500 hover:text-slate-800 underline"
                        >
                          Régénérer
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          readOnly
                          value={shareLink}
                          className="flex-1 min-w-0 h-9 text-[11px] font-mono bg-white border border-slate-200 rounded-xl px-2.5 text-slate-700"
                        />
                        <button
                          type="button"
                          onClick={() => copyClientShareUrl(client.share_token)}
                          className="h-9 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1 shrink-0"
                        >
                          <Copy className="w-3 h-3" />
                          <span>{copiedToken === client.share_token ? 'Copié !' : 'Copier'}</span>
                        </button>
                        <a
                          href={shareLink}
                          target="_blank"
                          rel="noreferrer"
                          aria-label="Ouvrir le portail client"
                          className="h-9 w-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 flex items-center justify-center shrink-0"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                      <p className="text-[10px] text-slate-500 leading-snug">
                        Partagez ce lien avec votre client : il suit ses campagnes, clics et trafic mondial en lecture seule sans identifiant.
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB: PROFORMA & GROUPED MONTHLY INVOICES */}
      {activeTab === 'invoices' && (
        <div className="space-y-5">
          <form onSubmit={handleGenerateInvoice} className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-emerald-600" />
                  Générer une Facture Proforma ou Facture Mensuelle Groupée
                </h3>
                <p className="text-xs text-slate-500">
                  Regroupe automatiquement les campagnes du mois ({selectedWorkspaceClientId === 'ALL' ? 'tous les clients' : clientsList.find((c) => c.id === selectedWorkspaceClientId)?.name || 'client sélectionné'}), vos honoraires agence et la TVA.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Type de document</label>
                <select
                  value={genInvoiceType}
                  onChange={(e) => setGenInvoiceType(e.target.value as 'proforma' | 'monthly_grouped')}
                  className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white font-semibold"
                >
                  <option value="monthly_grouped">Facture mensuelle groupée</option>
                  <option value="proforma">Facture Proforma (Budget engagé)</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Mois (AAAA-MM)</label>
                <input
                  type="month"
                  value={genInvoiceMonth}
                  onChange={(e) => setGenInvoiceMonth(e.target.value)}
                  className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">TVA / Taxe (%)</label>
                <input
                  type="number"
                  min={0}
                  max={30}
                  value={genInvoiceTax}
                  onChange={(e) => setGenInvoiceTax(e.target.value)}
                  className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={generatingInvoice}
                  className="w-full h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold"
                >
                  {generatingInvoice ? 'Génération...' : 'Émettre la facture'}
                </button>
              </div>
            </div>
            <input
              type="text"
              value={genInvoiceNotes}
              onChange={(e) => setGenInvoiceNotes(e.target.value)}
              placeholder="Notes ou mentions comptables facultatives (ex: Bon de commande #BC-2026)"
              className="w-full h-10 text-xs border border-slate-300 rounded-xl px-3"
            />
          </form>

          <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-3 shadow-sm">
            <h4 className="text-sm font-bold text-slate-900">
              Historique des Factures Agence ({filteredInvoices.length})
            </h4>
            {filteredInvoices.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                Aucune facture émise pour le moment. Utilisez le formulaire ci-dessus pour générer votre première proforma ou clôture mensuelle.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2.5 px-3">Numéro</th>
                      <th className="py-2.5 px-3">Type</th>
                      <th className="py-2.5 px-3">Client</th>
                      <th className="py-2.5 px-3">Période</th>
                      <th className="py-2.5 px-3 text-right">Sous-total</th>
                      <th className="py-2.5 px-3 text-right">Honoraires</th>
                      <th className="py-2.5 px-3 text-right">Total TTC</th>
                      <th className="py-2.5 px-3 text-right">PDF</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredInvoices.map((inv) => (
                      <tr key={inv.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono font-bold text-slate-900">{inv.invoice_number}</td>
                        <td className="py-2.5 px-3">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${inv.invoice_type === 'proforma' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
                            {inv.invoice_type === 'proforma' ? 'Proforma' : 'Mensuelle'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-700">{inv.client_name || 'Consolidé Agence'}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-600">{inv.period_month}</td>
                        <td className="py-2.5 px-3 text-right font-mono">{formatMoney(inv.subtotal_minor, inv.currency)}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-emerald-700">{formatMoney(inv.agency_fee_minor, inv.currency)}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-extrabold text-slate-900">{formatMoney(inv.total_minor, inv.currency)}</td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleExportInvoicePdf(inv)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold"
                          >
                            <Download className="w-3 h-3" /> PDF
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB: CAMPAGNES WEB (SIMULATION & LANCEMENT) */}
      {activeTab === 'web_ads' && (
        <React.Suspense fallback={<div className="py-12 text-center text-xs text-slate-500">Chargement Web Campaign Studio…</div>}>
          <LazyWebCampaignStudioPanel
            initialPrefill={webAdsPrefill}
            currency={data?.financialSummary?.currency || defaultCurrency || 'XOF'}
            clients={clientsList}
            selectedClientId={selectedWorkspaceClientId !== 'ALL' ? selectedWorkspaceClientId : undefined}
            onCampaignUpdated={loadAgency}
          />
        </React.Suspense>
      )}

      {/* TAB: VITRINES & COMMERCE LOCAL CLIENTS (HUB DE CONVERSION) */}
      {activeTab === 'local_commerce' && (
        <React.Suspense fallback={<div className="py-12 text-center text-xs text-slate-500">Chargement Vitrines &amp; Commerce Local…</div>}>
          <LazyLocalCommercePanel
            roleLabel="agency"
            defaultCurrency={data?.financialSummary?.currency || defaultCurrency || 'XOF'}
            agencyClients={clientsList}
            selectedClientId={selectedWorkspaceClientId !== 'ALL' ? selectedWorkspaceClientId : undefined}
            onOpenStudio={onOpenStudio}
            onOpenTrafficMap={(bizId) => {
              setMapDomainPreset('local_commerce');
              setMapBusinessId(bizId || 'ALL');
              setActiveTab('map');
            }}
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

      {/* TAB: SPECTATEURS & TRAFIC TEMPS RÉEL PAR CLIENT */}
      {activeTab === 'spectators' && (
        <AgencySpectatorsPanel
          selectedClientId={selectedWorkspaceClientId}
          onSelectClientId={(cid) => {
            setSelectedWorkspaceClientId(cid);
            setCampaignClientFilter(cid);
          }}
          onInspectMap={(opts) => {
            if (opts.clientId) setSelectedWorkspaceClientId(opts.clientId);
            if (opts.campaignId) setSelectedWorkspaceCampaignId(opts.campaignId);
            setMapBusinessId(undefined);
            setMapDomainPreset('all');
            setActiveTab('map');
          }}
          liveIncomingEvent={liveIncomingEvent}
        />
      )}

      {/* TAB: CARTE DES VISITES EN DIRECT PAR CLIENT & CAMPAGNE */}
      {activeTab === 'map' && (
        <div className="space-y-4">
          <WorldTrafficMap
            compactMobile
            initialClientId={selectedWorkspaceClientId !== 'ALL' ? selectedWorkspaceClientId : undefined}
            initialCampaignId={
              mapDomainPreset === 'local_commerce'
                ? mapBusinessId
                : selectedWorkspaceCampaignId !== 'ALL'
                  ? selectedWorkspaceCampaignId
                  : undefined
            }
            initialDomainScope={mapDomainPreset}
            liveIncomingEvent={liveIncomingEvent}
          />
          {webAnalytics && mapDomainPreset !== 'local_commerce' && (
            <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-5">
              <WebTrafficMapAndStats
                mode="web_ads"
                viewerRole="agency"
                ipVisibleToViewer={webAnalytics.ipVisibleToViewer ?? true}
                title="Campagnes Sites Web & Smart Links — Geo-Matrix Pro (IP & SHA-256 inclus)"
                byCountry={webAnalytics.byCountry}
                byCity={webAnalytics.byCity}
                byDistrict={webAnalytics.byDistrict}
                byCampaign={webAnalytics.byCampaign}
                bySite={webAnalytics.bySite}
                byDevice={webAnalytics.byDevice}
                byOs={webAnalytics.byOs}
                byBrowser={webAnalytics.byBrowser}
                byLanguage={webAnalytics.byLanguage}
                byObjective={webAnalytics.byObjective}
                byAgeBracket={webAnalytics.byAgeBracket}
                byGender={webAnalytics.byGender}
                byFormat={webAnalytics.byFormat}
                botAlerts={webAnalytics.botAlerts}
                dailySeries={webAnalytics.dailySeries}
                summary={webAnalytics.summary}
                recentEvents={webAnalytics.recentEvents}
              />
            </div>
          )}
        </div>
      )}

      {/* TAB: GUIDE AGENCE */}
      {activeTab === 'guide' && (
        <RoleGuidePanel
          role="agency"
          onNavigateTab={(t) => {
            if (t === 'clients' || t === 'overview' || t === 'web_ads' || t === 'spectators' || t === 'map' || t === 'invoices' || t === 'guide' || t === 'community' || t === 'tips' || t === 'profile') {
              setActiveTab(t);
            }
          }}
        />
      )}

      {/* TAB: COMMUNITY & PARRAINAGE */}
      {activeTab === 'community' && (
        <CommunityWorkspacePanel
          mode="agency"
          currency={data?.financialSummary?.currency || 'XOF'}
          onWalletUpdated={loadAgency}
        />
      )}

      {/* TAB 2: TIPS PANEL */}
      {activeTab === 'tips' && <TipsPanel onNavigateAgencyTab={(nextTab) => setActiveTab(nextTab)} />}

      {/* TAB 3: PROFILE & AGENCY FINANCIAL SETTINGS */}
      {activeTab === 'profile' && (
        <form
          onSubmit={handleUpdateAgencySettings}
          className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-6 space-y-5 shadow-sm max-w-4xl"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <span className="p-2 rounded-xl bg-emerald-50 text-emerald-700">
                <Building2 className="w-4 h-4" />
              </span>
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Profil Agence, Localisation &amp; Frais de Gestion Clients
                </h4>
                <p className="text-[11px] text-slate-500">
                  Complétez vos informations légales et votre pays d’exercice pour vos factures clients et votre conformité.
                </p>
              </div>
            </div>
            {feeSaved && (
              <span className="flex items-center gap-1 text-xs font-bold text-emerald-700 animate-in fade-in">
                <CheckCircle2 className="w-4 h-4" /> Enregistré !
              </span>
            )}
          </div>

          {(!orgCountryCode || !orgCity.trim() || !phone.trim() || !billingAddress.trim() || !legalRepName.trim()) && (
            <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold">Profil agence incomplet :</span> renseignez votre pays d’exercice, ville,
                responsable légal, téléphone et adresse de facturation pour émettre des factures clients conformes.
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Raison sociale de l'Agence *</label>
              <input
                type="text"
                required
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                className="w-full h-11 border border-slate-300 rounded-2xl px-3.5 font-medium"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Avatar / Logo Agence (Upload mobile &amp; web)
              </label>
              <div className="flex items-center gap-2 min-w-0">
                <input
                  type="text"
                  value={avatarUrl}
                  onChange={(e) => setAvatarUrl(e.target.value)}
                  placeholder="https://... ou importer"
                  className="flex-1 min-w-0 h-11 border border-slate-300 rounded-2xl px-3.5"
                />
                <label className="inline-flex items-center justify-center gap-1.5 h-11 px-3.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer shrink-0 whitespace-nowrap">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingAvatar ? '...' : 'Upload'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadAgencyAvatar(f);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Pays d’exercice / de résidence *
              </label>
              <select
                required
                value={orgCountryCode}
                onChange={(e) => setOrgCountryCode(e.target.value)}
                className="w-full h-11 border border-slate-300 rounded-2xl px-3.5 bg-white font-medium"
              >
                <optgroup label="Marchés prioritaires">
                  {PRIORITY_COUNTRIES.map((c) => (
                    <option key={c.countryCode} value={c.countryCode}>
                      {c.countryName} ({c.countryCode})
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Autres pays">
                  {OTHER_COUNTRIES.map((c) => (
                    <option key={c.countryCode} value={c.countryCode}>
                      {c.countryName} ({c.countryCode})
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Ville / Siège d'activité *</label>
              <input
                type="text"
                required
                value={orgCity}
                onChange={(e) => setOrgCity(e.target.value)}
                placeholder="Ex : Cotonou, Abidjan, Dakar, Paris..."
                className="w-full h-11 border border-slate-300 rounded-2xl px-3.5"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Responsable légal / Gérant *</label>
              <input
                type="text"
                required
                value={legalRepName}
                onChange={(e) => setLegalRepName(e.target.value)}
                placeholder="Nom et prénoms du dirigeant"
                className="w-full h-11 border border-slate-300 rounded-2xl px-3.5"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Devise de facturation par défaut *</label>
              <select
                value={defaultCurrency}
                onChange={(e) => setDefaultCurrency(e.target.value)}
                className="w-full h-11 border border-slate-300 rounded-2xl px-3.5 bg-white font-mono font-bold"
              >
                {['XOF', 'XAF', 'EUR', 'USD', 'CAD', 'MAD', 'GNF', 'NGN', 'GHS', 'CDF'].map((cur) => (
                  <option key={cur} value={cur}>
                    {cur}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">N° RCCM / Registre du Commerce</label>
              <input
                type="text"
                value={registrationNumber}
                onChange={(e) => setRegistrationNumber(e.target.value)}
                placeholder="Ex : RB/COT/24 B 12345"
                className="w-full h-11 border border-slate-300 rounded-2xl px-3.5 font-mono"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Identifiant Fiscal (IFU / Tax ID)</label>
              <input
                type="text"
                value={taxId}
                onChange={(e) => setTaxId(e.target.value)}
                placeholder="Ex : 3201912345678"
                className="w-full h-11 border border-slate-300 rounded-2xl px-3.5 font-mono"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Téléphone / WhatsApp Agence *</label>
              <input
                type="text"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+229 97 00 00 00"
                className="w-full h-11 border border-slate-300 rounded-2xl px-3.5 font-mono"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Site web officiel</label>
              <input
                type="text"
                value={websiteUrl}
                onChange={(e) => setWebsiteUrl(e.target.value)}
                placeholder="https://mon-agence.com"
                className="w-full h-11 border border-slate-300 rounded-2xl px-3.5"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">Adresse de facturation complète *</label>
              <input
                type="text"
                required
                value={billingAddress}
                onChange={(e) => setBillingAddress(e.target.value)}
                placeholder="Quartier, rue, boîte postale, ville, pays"
                className="w-full h-11 border border-slate-300 rounded-2xl px-3.5"
              />
            </div>

            <div className="sm:col-span-2 rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="font-bold text-slate-800 flex items-center gap-1.5">
                  <Percent className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Honoraires / frais de gestion facturés à vos clients (%)</span>
                </label>
                <span className="text-[11px] font-mono font-bold text-emerald-700">
                  Appliqué sur vos factures clients : {feePercentage}%
                </span>
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="number"
                  min="0"
                  max="50"
                  step="0.5"
                  required
                  value={clientFeePercent}
                  onChange={(e) => setClientFeePercent(e.target.value)}
                  className="w-36 h-10 border border-slate-300 rounded-xl px-3 font-mono bg-white"
                />
                <span className="text-[11px] text-slate-600 leading-snug">
                  Taux librement fixé par votre agence pour la gestion de vos mandats clients (0% à 50%). Les frais
                  techniques de la plateforme WhatsAds restent définis par le barème officiel.
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-3 pt-3 border-t border-slate-100">
            <button
              type="submit"
              className="w-full h-11 px-5 bg-slate-900 hover:bg-slate-800 text-white rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm"
            >
              <Save className="w-3.5 h-3.5" /> Enregistrer profil &amp; honoraires d'agence
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => exportAgencyReport('json')}
                className="h-11 w-full rounded-2xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-800 flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>Télécharger JSON</span>
              </button>
              <button
                type="button"
                onClick={() => exportAgencyReport('pdf')}
                className="h-11 w-full rounded-2xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>Télécharger PDF</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {activeTab === 'profile' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  Mandats OAuth TikTok par Client (Cloisonnement strict)
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Sélectionnez un client mandaté pour connecter uniquement son compte TikTok officiel. Les statistiques privées de créateurs tiers restent strictement inaccessibles.
                </p>
              </div>
              <select
                value={selectedTikTokClientId || (clientsList[0]?.id ?? '')}
                onChange={(e) => setSelectedTikTokClientId(e.target.value)}
                className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
              >
                {clientsList.length === 0 ? (
                  <option value="">Aucun client créé</option>
                ) : (
                  clientsList.map((cl) => (
                    <option key={cl.id} value={cl.id}>
                      {cl.name} ({cl.currency})
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>
          {(() => {
            const effectiveClientId = selectedTikTokClientId || clientsList[0]?.id || undefined;
            const effectiveClient = clientsList.find((c) => c.id === effectiveClientId);
            return (
              <TikTokConnectPanel
                mode="agency"
                clientId={effectiveClientId}
                clientName={effectiveClient?.name}
                onUpdated={loadAgency}
              />
            );
          })()}

          {/* Guide Agence : TikTok Relais, Brief UGC, Validation 24h & Attribution */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
            <div>
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Guide Agence : Campagnes TikTok Relais, Brief Créateur (UGC) &amp; Attribution Client
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Comment orchestrer des créateurs TikTok pour vos comptes clients tout en garantissant l’image de marque et le cloisonnement des données.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="font-extrabold text-slate-900 dark:text-white">1. Production UGC &amp; Contrôle Brand-Safety (24h)</div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Si votre client n’a pas encore de vidéo 9:16 montée, choisissez <strong>Brief Créateur (UGC)</strong> avec vos photos produit et consignes, et activez la <strong>Pré-validation brouillon 24h</strong>. Votre équipe agence valide ou demande une retouche avant toute mise en ligne publique sur TikTok.
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="font-extrabold text-slate-900 dark:text-white">2. Lien en bio, 1er commentaire épinglé &amp; Pont WhatsApp</div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Chaque créateur reçoit un lien <code className="font-mono">/t/...</code> en bio, un Sticker QR PNG et un code unique à épingler manuellement en 1er commentaire. Depuis le détail de campagne client, cliquez sur <strong>+1 client</strong> dès qu’un prospect transmis par le client cite ce code.
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="font-extrabold text-slate-900 dark:text-white">3. Cloisonnement strict des mandats OAuth</div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Le sélecteur ci-dessus associe uniquement le compte TikTok officiel du client mandaté. Aucun autre client de votre portefeuille ni aucun créateur tiers ne partage ses jetons ou statistiques privées.
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="font-extrabold text-slate-900 dark:text-white">4. Rapports certifiés (sans exposer vos marges)</div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Les liens de rapport public affichent à votre client les vues TikTok documentées P3 et les clics/ventes P4 séparément, tout en gardant vos honoraires et les reversements créateurs strictement confidentiels.
                </p>
              </div>
            </div>
          </div>

          {/* Rapports Certifiés & Badge Agence Partenaire */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  Rapports Certifiés &amp; Kits Offres Locales Clients
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Accélérez la signature de vos contrats locaux grâce à vos preuves vérifiables en direct et votre badge officiel d’agence.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-emerald-50/50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 space-y-1.5">
                <div className="font-extrabold text-emerald-950 dark:text-emerald-300">Vos avantages agence</div>
                <ul className="space-y-1 text-emerald-900 dark:text-emerald-200 leading-relaxed">
                  <li>· Convainquez vos prospects plus rapidement avec des rapports clients vérifiables en temps réel.</li>
                  <li>· Valorisez votre statut d’Agence Partenaire Certifiée sur vos devis, propositions commerciales et portails clients.</li>
                  <li>· Présentez des kits d’offres adaptés au pays et aux canaux préférés de chaque entreprise cliente.</li>
                </ul>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="font-extrabold text-slate-900 dark:text-white">Comment faire (3 étapes simples)</div>
                <ol className="space-y-1 text-slate-700 dark:text-slate-300 leading-relaxed">
                  <li>1. Générez et partagez un lien de rapport client vérifiable depuis l’onglet Portefeuille Clients.</li>
                  <li>2. Copiez le code de votre badge officiel d’agence ci-dessous pour l’afficher sur votre site web ou vos devis.</li>
                  <li>3. Présentez les pages d’offres locales par pays &amp; canal à vos prospects lors de vos rendez-vous commerciaux.</li>
                </ol>
              </div>
            </div>

            {data?.organizations?.[0]?.id && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    const orgId = data.organizations[0].id;
                    const origin = window.location.origin;
                    const html = `<img src="${origin}/badge/${encodeURIComponent(orgId)}.svg" alt="Agence Partenaire Certifiée" />`;
                    navigator.clipboard?.writeText(html).catch(() => {});
                    setMsg('Code HTML du badge officiel Agence Certifiée copié.');
                  }}
                  className="h-9 px-3.5 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 text-white font-bold inline-flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copier code Badge Agence Certifiée
                </button>
                <a
                  href="/pub/bj/whatsapp-status"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-9 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 font-semibold inline-flex items-center gap-1.5"
                >
                  Voir exemple d’offre locale <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: OVERVIEW (Campaigns, Team, Financial Summary) */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Collaborators & Roles */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-3xl p-5 space-y-4 shadow-sm">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-slate-700" />
                <h4 className="text-sm font-bold text-slate-900">Équipe &amp; Autorisations</h4>
              </div>

              <form onSubmit={handleAddMember} className="space-y-3">
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="Email d'un collaborateur inscrit"
                  className="w-full text-xs border border-slate-300 rounded-2xl px-3.5 py-2.5"
                />
                <div className="flex gap-2">
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value)}
                    className="flex-1 text-xs border border-slate-300 rounded-2xl px-3 py-2 bg-white"
                  >
                    <option value="media_buyer">Media Buyer (Acheteur Média)</option>
                    <option value="manager">Manager Client</option>
                    <option value="finance">Responsable Facturation</option>
                    <option value="viewer">Lecteur Rapports</option>
                  </select>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-2xl shadow-xs shrink-0"
                  >
                    <UserPlus className="w-3.5 h-3.5" /> Inviter
                  </button>
                </div>
              </form>

              <div className="divide-y divide-slate-100 text-xs pt-2">
                {data.members.map((m) => (
                  <div key={m.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">{m.full_name}</div>
                      <div className="text-slate-500 truncate">{m.email}</div>
                    </div>
                    <span className="font-mono text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full text-[10px] shrink-0">
                      {m.member_role}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Client Portfolios Overview */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-3xl p-5 space-y-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-slate-900">
                  Campagnes Gérées ({data.campaigns.length} Social · {data.webCampaigns?.length || 0} Web)
                </h4>
                <button
                  type="button"
                  onClick={() => setActiveTab('web_ads')}
                  className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold cursor-pointer"
                >
                  + Campagne Web
                </button>
              </div>

              <SmartFilterBar
                query={campaignSearchQuery}
                onQueryChange={setCampaignSearchQuery}
                placeholder="Filtrer les campagnes par titre, client, statut..."
                facets={[
                  {
                    id: 'client',
                    label: 'Client',
                    value: campaignClientFilter,
                    onChange: setCampaignClientFilter,
                    options: [
                      { value: 'ALL', label: 'Tous clients' },
                      { value: 'DIRECT', label: 'Compte propre Agence' },
                      ...clientsList.map((cl) => ({ value: cl.id, label: cl.name })),
                    ],
                  },
                  {
                    id: 'status',
                    label: 'Statut',
                    value: campaignStatusFilter,
                    onChange: setCampaignStatusFilter,
                    options: [
                      { value: 'ALL', label: 'Tous statuts' },
                      { value: 'active', label: 'Actives' },
                      { value: 'draft', label: 'Brouillons' },
                      { value: 'completed', label: 'Terminées' },
                    ],
                  },
                ]}
                totalCount={data.campaigns.length}
                filteredCount={filteredCampaigns.length}
                unitLabel="campagne(s)"
                onReset={() => {
                  setCampaignSearchQuery('');
                  setCampaignStatusFilter('ALL');
                  setCampaignClientFilter('ALL');
                }}
              />

              <div className="rounded-2xl bg-indigo-50/70 border border-indigo-200 p-3.5 text-xs space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-extrabold text-indigo-950 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0" />
                    Charte de Confiance Clients · Anti-Monopole &amp; Budget Protégé
                  </span>
                  <span className="font-mono text-[10px] font-bold text-indigo-800 bg-white border border-indigo-200 px-2 py-0.5 rounded-full">
                    Vague 2 Auto · Clôture 100 % · 0 Capture = 0 F
                  </span>
                </div>
                <p className="text-[11px] text-indigo-900/85 leading-relaxed">
                  Chaque campagne client bénéficie d’une diffusion diversifiée multi-éditeurs (fenêtre solidaire adaptative de 6h à 24h selon le modèle et la durée, 0h en Forfait/CPD), du remplacement automatique Vague 2 sur refus et d’une clôture atomique dès 100 % de l’objectif ou du plafond client atteint.
                </p>
              </div>

              {filteredCampaigns.length === 0 ? (
                <div className="p-8 text-xs text-slate-500 text-center">
                  Aucune campagne trouvée pour cette recherche.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-3 px-3">Campagne / Client</th>
                        <th className="py-3 px-2">Statut &amp; Confiance</th>
                        <th className="py-3 px-3 text-right">Vues / Clics</th>
                        <th className="py-3 px-3 text-right">Budget engagé</th>
                        <th className="py-3 px-3 text-right">Dépensé</th>
                        <th className="py-3 px-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredCampaigns.map((c) => {
                        const views = c.verified_views || c.reported_views || c.estimated_views || 0;
                        return (
                        <tr key={c.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-900">{c.title}</div>
                            <div className="text-slate-500 font-mono text-[11px]">
                              {c.client_name || 'Compte propre'}
                              {c.billing_model ? ` · ${c.billing_model}` : ''}
                              {c.duration_days ? ` · ${c.duration_days}j max` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 font-mono">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                c.status === 'stopping'
                                  ? 'bg-amber-100 text-amber-800'
                                  : c.status === 'cancelled'
                                  ? 'bg-rose-100 text-rose-800'
                                  : c.status === 'active'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {c.status === 'stopping'
                                ? 'Arrêt en cours'
                                : c.status === 'cancelled'
                                ? 'Arrêtée'
                                : c.status === 'paused'
                                ? 'En pause'
                                : c.status}
                            </span>
                            {c.moderation_status === 'needs_revision' && (
                              <div className="mt-1">
                                <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 font-sans">
                                  À corriger
                                </span>
                              </div>
                            )}
                            {c.collectiveGoal && (
                              <div className="mt-1 text-[10px] text-slate-600 font-sans">
                                {c.collectiveGoal.activePublishersCount} éditeur(s) · {c.collectiveGoal.progressPercent}% · Clôture 100 %
                                {c.collectiveGoal.solidarityHoldActive && (
                                  <span className="ml-1 inline-block px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200">
                                    Solidaire {c.collectiveGoal.graceHoursRemaining ?? c.collectiveGoal.graceHours}h
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                            {views.toLocaleString('fr-FR')} v · {c.valid_clicks ?? 0} cl
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                            {formatMoney(c.budget_total_minor, c.currency)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 font-bold">
                            {formatMoney(c.budget_spent_minor, c.currency)}
                          </td>
                          <td className="py-2.5 px-2 text-right">
                            <div className="inline-flex flex-wrap justify-end items-center gap-1.5">
                              {c.moderation_status === 'needs_revision' && (
                                <button
                                  type="button"
                                  onClick={() => handleStartAgencyRevision(c)}
                                  className="px-2 py-1 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Edit3 className="w-3 h-3" /> Corriger
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setExpressEditCamp(c)}
                                title="Modifier le produit express et le stock"
                                className="px-2 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <ShoppingBag className="w-3 h-3" /> Produit
                              </button>
                              {(c.status === 'active' || c.status === 'paused') && (
                                <button
                                  type="button"
                                  onClick={() => handleToggleAgencyCampaignStatus(c)}
                                  className="px-2 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  {c.status === 'active' ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                                  {c.status === 'active' ? 'Pause' : 'Réactiver'}
                                </button>
                              )}
                              {['active', 'paused', 'draft'].includes(c.status) && (
                                <button
                                  type="button"
                                  onClick={() => handleStopAgencyCampaign(c)}
                                  className="px-2 py-1 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Square className="w-3 h-3" /> Arrêter
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  if (c.client_id) {
                                    setSelectedWorkspaceClientId(c.client_id);
                                  }
                                  setSelectedWorkspaceCampaignId(c.id);
                                  setMapBusinessId(undefined);
                                  setMapDomainPreset('social');
                                  setActiveTab('map');
                                }}
                                title="Voir cette campagne sur la Carte Trafic Monde"
                                className="px-2.5 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-[11px] font-bold inline-flex items-center gap-1"
                              >
                                <Globe className="w-3 h-3" /> Carte
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (c.client_id) {
                                    setSelectedWorkspaceClientId(c.client_id);
                                    setCampaignClientFilter(c.client_id);
                                  }
                                  setActiveTab('spectators');
                                }}
                                className="px-2.5 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-bold inline-flex items-center gap-1"
                              >
                                <Activity className="w-3 h-3" /> Spectateurs
                              </button>
                            </div>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {filteredWebCampaigns.length > 0 && (
                <div className="pt-3 border-t border-slate-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <h5 className="text-xs font-extrabold text-slate-800">
                      Campagnes Sites Web gérées ({filteredWebCampaigns.length})
                    </h5>
                    <button
                      type="button"
                      onClick={() => setActiveTab('web_ads')}
                      className="text-[11px] font-bold text-emerald-700 hover:underline cursor-pointer"
                    >
                      Ouvrir Web Studio →
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="py-2.5 px-3">Campagne Web / Client</th>
                          <th className="py-2.5 px-2">Statut</th>
                          <th className="py-2.5 px-3 text-right">Imp. / Clics</th>
                          <th className="py-2.5 px-3 text-right">Budget engagé</th>
                          <th className="py-2.5 px-3 text-right">Dépensé</th>
                          <th className="py-2.5 px-2 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredWebCampaigns.map((wc) => (
                          <tr key={wc.id} className="hover:bg-slate-50">
                            <td className="py-2 px-3">
                              <div className="font-semibold text-slate-900">{wc.title}</div>
                              <div className="text-slate-500 font-mono text-[11px]">
                                {wc.client_name || 'Compte propre'} · Web Ads ({wc.billing_model || 'CPM'})
                              </div>
                            </td>
                            <td className="py-2 px-2 font-mono">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  wc.status === 'cancelled' || wc.status === 'stopped'
                                    ? 'bg-rose-100 text-rose-800'
                                    : wc.status === 'active'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {wc.status === 'cancelled' ? 'Arrêtée' : wc.status}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                              {Number(wc.verified_views || 0).toLocaleString('fr-FR')} imp · {Number(wc.valid_clicks || 0)} cl
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold">
                              {formatMoney(wc.budget_total_minor, wc.currency)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-700 font-bold">
                              {formatMoney(wc.budget_spent_minor, wc.currency)}
                            </td>
                            <td className="py-2 px-2 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                {['active', 'paused', 'draft'].includes(wc.status) && (
                                  <button
                                    type="button"
                                    onClick={() => handleStopAgencyWebCampaign(wc)}
                                    className="px-2 py-1 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Square className="w-3 h-3" /> Arrêter
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (wc.client_id) setSelectedWorkspaceClientId(wc.client_id);
                                    setSelectedWorkspaceCampaignId(wc.id);
                                    setMapBusinessId(undefined);
                                    setMapDomainPreset('web_ads');
                                    setActiveTab('map');
                                  }}
                                  className="px-2.5 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Globe className="w-3 h-3" /> Carte
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CREATE / EDIT CLIENT MODAL */}
      {showClientModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveClient}
            className="bg-white border border-slate-200 rounded-3xl max-w-xl w-full p-5 sm:p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">
                {editingClient ? 'Modifier le client' : 'Nouveau client agence'}
              </h3>
              <button
                type="button"
                onClick={() => setShowClientModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Nom du client / Marque *</label>
                <input
                  type="text"
                  required
                  value={clientNameInput}
                  onChange={(e) => setClientNameInput(e.target.value)}
                  placeholder="Ex: Boutique Moderne"
                  className="w-full h-10 border border-slate-300 rounded-xl px-3"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Raison sociale / Société</label>
                <input
                  type="text"
                  value={clientCompanyInput}
                  onChange={(e) => setClientCompanyInput(e.target.value)}
                  placeholder="Ex: Moderne SARL"
                  className="w-full h-10 border border-slate-300 rounded-xl px-3"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Nom du contact</label>
                <input
                  type="text"
                  value={clientContactInput}
                  onChange={(e) => setClientContactInput(e.target.value)}
                  placeholder="Ex: Jean Dupont"
                  className="w-full h-10 border border-slate-300 rounded-xl px-3"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">WhatsApp du client</label>
                <input
                  type="text"
                  value={clientWhatsappInput}
                  onChange={(e) => setClientWhatsappInput(e.target.value)}
                  placeholder="+229 97 00 00 00"
                  className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Email du client</label>
                <input
                  type="email"
                  value={clientEmailInput}
                  onChange={(e) => setClientEmailInput(e.target.value)}
                  placeholder="contact@client.com"
                  className="w-full h-10 border border-slate-300 rounded-xl px-3"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Pays / Ville</label>
                <div className="flex gap-2">
                  <select
                    value={clientCountryInput}
                    onChange={(e) => setClientCountryInput(e.target.value)}
                    className="w-36 h-10 border border-slate-300 rounded-xl px-2.5 bg-white font-bold text-xs"
                  >
                    <optgroup label="Marchés principaux">
                      {PRIORITY_COUNTRIES.map((c) => (
                        <option key={c.countryCode} value={c.countryCode}>
                          {c.countryCode} · {c.countryName}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Tous les pays (A–Z)">
                      {OTHER_COUNTRIES.map((c) => (
                        <option key={c.countryCode} value={c.countryCode}>
                          {c.countryCode} · {c.countryName}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                  <input
                    type="text"
                    value={clientCityInput}
                    onChange={(e) => setClientCityInput(e.target.value)}
                    placeholder="Ville (Cotonou...)"
                    className="flex-1 min-w-0 h-10 border border-slate-300 rounded-xl px-3"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Mode de facturation</label>
                <select
                  value={clientBillingModeInput}
                  onChange={(e) => setClientBillingModeInput(e.target.value)}
                  className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white"
                >
                  <option value="agency_wallet">Portefeuille Agence (Avance &amp; refacturation)</option>
                  <option value="client_direct">Direct Client (Facture directe)</option>
                  <option value="retainer">Forfait Mensuel (Retainer)</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Commission personnalisée (bps, optionnel)
                </label>
                <input
                  type="number"
                  min="0"
                  max="5000"
                  value={clientCustomFeeInput}
                  onChange={(e) => setClientCustomFeeInput(e.target.value)}
                  placeholder={`Défaut agence (${(Number(clientFeeBps) / 100).toFixed(1)}%)`}
                  className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">
                  Plafond de budget alloué (unités mineures {clientCurrencyInput})
                </label>
                <input
                  type="number"
                  min="0"
                  value={clientBudgetCapInput}
                  onChange={(e) => setClientBudgetCapInput(e.target.value)}
                  className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Notes internes agence</label>
                <textarea
                  rows={2}
                  value={clientNotesInput}
                  onChange={(e) => setClientNotesInput(e.target.value)}
                  placeholder="Objectifs du client, contraintes ou accord tarifaire..."
                  className="w-full border border-slate-300 rounded-xl p-2.5"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowClientModal(false)}
                className="h-11 px-4 rounded-xl border border-slate-200 text-slate-700 text-xs font-semibold"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="h-11 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
              >
                {editingClient ? 'Enregistrer les modifications' : 'Créer le client'}
              </button>
            </div>
          </form>
        </div>
      )}

      {editingRevisionCamp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-2xl overflow-hidden">
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-amber-50 dark:bg-amber-950/40">
              <div>
                <h3 className="font-bold text-slate-900 dark:text-white text-sm flex items-center gap-2">
                  <Edit3 className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  Corriger et resoumettre la campagne client
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-300 mt-0.5">
                  Appliquez les remarques de la modération avant réévaluation.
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

            <form onSubmit={handleSubmitAgencyRevision} className="p-6 space-y-4 text-xs">
              {editingRevisionCamp.moderation_note && (
                <div className="p-3 rounded-2xl bg-amber-100/60 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700/60 text-amber-900 dark:text-amber-200">
                  <span className="font-bold block">Remarque de l’équipe de modération :</span>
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
                <label className="block font-bold text-slate-700 mb-1">Média corrigé (Image ou vidéo)</label>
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
                        if (f) void handleUploadAgencyRevMedia(f);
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
        clientId={expressEditCamp?.client_id}
        clientName={expressEditCamp?.client_name}
        onClose={() => setExpressEditCamp(null)}
        onSaved={() => {
          setMsg('Produit express et stock du client mis à jour.');
          loadAgency();
        }}
      />

      <ConfirmModal {...confirmModal} onClose={() => setConfirmModal((c) => ({ ...c, isOpen: false }))} />
    </div>
  );
}
