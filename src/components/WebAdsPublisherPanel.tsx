import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Code2,
  Copy,
  Eye,
  Film,
  Globe,
  Monitor,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { MyDigitalAssetsCard } from './MyDigitalAssetsCard.tsx';
import { WebTrafficMapAndStats, type WebAnalyticsPayload } from './WebTrafficMapAndStats.tsx';
import { IntegrationScriptsHub } from './IntegrationScriptsHub.tsx';
import { AppGrowthSdkPanel } from './AppGrowthSdkPanel.tsx';
import {
  AD_CONTENT_CATEGORIES,
  AD_MEDIA_TYPES,
  DEFAULT_ALLOWED_MEDIA_TYPES,
  DEFAULT_BLOCKED_AD_CATEGORIES,
  IAB_PLACEMENT_PRESETS,
  MONTHLY_VISITOR_TIERS,
  SITE_CATEGORIES,
  SITE_LANGUAGES,
  getAdCategoryLabel,
  getMediaTypeLabel,
  type AudioAutoplayPolicy,
  type CategoryFilterMode,
  type FallbackBehavior,
  type SiteAgeRating,
  type WebAdMediaType,
} from '../../shared/webAdsTaxonomy.ts';

interface Website {
  id: string;
  domain: string;
  siteName: string;
  category: string;
  subCategories: string[];
  countryCode: string;
  language: string;
  languages: string[];
  audienceCountries: string[];
  monthlyVisitorsTier: string;
  ageRating: SiteAgeRating;
  allowedMediaTypes: WebAdMediaType[];
  categoryFilterMode: CategoryFilterMode;
  allowedAdCategories: string[];
  blockedAdCategories: string[];
  blockedDomains: string[];
  blockedKeywords: string[];
  maxAdsPerPage: number;
  audioAutoplayPolicy: AudioAutoplayPolicy;
  fallbackBehavior: FallbackBehavior;
  allowCompetingAds: boolean;
  adminCategoryLocked: boolean;
  verificationToken: string;
  verificationMethod: 'dns' | 'html_meta' | 'file' | 'manual';
  verificationStatus: 'pending' | 'verified' | 'rejected';
  lastCheckNote: string | null;
  qualityScore: number;
  revenueShareBps: number;
  status: 'active' | 'paused' | 'suspended';
}

interface Placement {
  id: string;
  websiteId: string;
  placementKey: string;
  name: string;
  format: 'banner' | 'native' | 'in_feed' | 'local_offer' | 'video' | 'interstitial';
  width: number;
  height: number;
  isResponsive: boolean;
  allowedDevices: 'all' | 'mobile' | 'desktop';
  acceptedMediaTypes: WebAdMediaType[];
  blockedAdCategories: string[];
  frequencyCapPerUserDay: number;
  refreshIntervalSec: number;
  themeMode: 'auto' | 'light' | 'dark';
  autoplayPolicy: 'inherit' | AudioAutoplayPolicy;
  dealType: 'open' | 'direct_deal' | 'sponsorship';
  floorCpmMinor: number;
  directDealPriceMinor: number;
  directDealDurationDays: number;
  currency: string;
  active: boolean;
}

interface PreviewAd {
  headline: string;
  bodyText: string;
  ctaLabel: string;
  imageUrl: string;
  videoUrl?: string;
  audioUrl?: string;
  brandName?: string;
  creativeMediaType?: WebAdMediaType;
  adCategory?: string;
  isCollapsed?: boolean;
  fallbackBehavior?: FallbackBehavior;
  sponsorBadge: string;
  sourcePriority: string;
}

interface PlacementSuggestion {
  id: string;
  websiteId: string;
  siteDomain?: string;
  suggestedName: string;
  suggestedFormat: Placement['format'];
  width: number;
  height: number;
  domZone: string;
  uxRiskLevel: 'low' | 'medium' | 'high';
  rationale: string;
  status: 'proposed' | 'accepted' | 'rejected';
}

interface PublisherDeal {
  id: string;
  dealType: string;
  priceMinor: number;
  currency: string;
  durationDays: number;
  status: string;
  endsAt: string;
  placementName: string;
  siteDomain: string;
  campaignTitle: string;
}

interface QualityAnalysisResult {
  websiteId: string;
  domain: string;
  analysisScore: number;
  ttfbMs: number;
  httpStatus: number;
  note: string;
  checks: Array<{ key: string; label: string; ok: boolean; detail: string; weight: number }>;
}

interface QualityBreakdownResult {
  websiteId: string;
  domain: string;
  qualityScore: number;
  currentSharePct: number;
  projectedSharePct: number;
  confidencePct: number;
  smallSampleSmoothed: boolean;
  explanation: string;
  weights: Record<string, number>;
  breakdown: Record<string, number>;
  metrics: {
    impressions: number;
    viewableImpressions: number;
    viewabilityPct: number;
    validClicks: number;
    ctrPct: number;
    ecpmMinor: number;
    revenueMinor: number;
  };
  contestations: Array<{ id: string; reason: string; status: string; adminNote: string | null; createdAt: string }>;
}

const CRITERIA_LABELS: Record<string, string> = {
  trafficValidity: 'Validité du trafic',
  engagement: 'Engagement',
  visibility: 'Visibilité',
  regularity: 'Régularité',
  audienceRelevance: 'Pertinence audience',
  adPerformance: 'Performance pub',
  compliance: 'Conformité',
  technicalReliability: 'Fiabilité technique',
};

interface SiteDraft {
  siteName: string;
  category: string;
  countryCode: string;
  language: string;
  audienceCountriesCsv: string;
  monthlyVisitorsTier: string;
  ageRating: SiteAgeRating;
  allowedMediaTypes: WebAdMediaType[];
  categoryFilterMode: CategoryFilterMode;
  allowedAdCategories: string[];
  blockedAdCategories: string[];
  blockedDomainsCsv: string;
  blockedKeywordsCsv: string;
  maxAdsPerPage: number;
  audioAutoplayPolicy: AudioAutoplayPolicy;
  fallbackBehavior: FallbackBehavior;
  allowCompetingAds: boolean;
  status: 'active' | 'paused';
}

interface PlacementDraft {
  name: string;
  format: Placement['format'];
  width: number;
  height: number;
  isResponsive: boolean;
  allowedDevices: 'all' | 'mobile' | 'desktop';
  acceptedMediaTypes: WebAdMediaType[];
  blockedAdCategories: string[];
  frequencyCapPerUserDay: number;
  refreshIntervalSec: number;
  themeMode: 'auto' | 'light' | 'dark';
  autoplayPolicy: 'inherit' | AudioAutoplayPolicy;
  dealType: Placement['dealType'];
  floorCpmMinor: number;
  directDealPriceMinor: number;
  directDealDurationDays: number;
  active: boolean;
}

function splitCsv(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function makeDefaultSiteForm() {
  return {
    domain: '',
    siteName: '',
    category: SITE_CATEGORIES[0].id,
    countryCode: 'BJ',
    language: 'fr',
    audienceCountriesCsv: 'BJ, CI, SN',
    monthlyVisitorsTier: '1k_10k',
    ageRating: 'general' as SiteAgeRating,
    allowedMediaTypes: [...DEFAULT_ALLOWED_MEDIA_TYPES],
    categoryFilterMode: 'blocklist' as CategoryFilterMode,
    allowedAdCategories: [] as string[],
    blockedAdCategories: [...DEFAULT_BLOCKED_AD_CATEGORIES],
    blockedDomainsCsv: '',
    blockedKeywordsCsv: '',
    maxAdsPerPage: 3,
    audioAutoplayPolicy: 'muted_autoplay' as AudioAutoplayPolicy,
    fallbackBehavior: 'local_commerce' as FallbackBehavior,
    allowCompetingAds: true,
    verificationMethod: 'html_meta' as 'dns' | 'html_meta' | 'file',
  };
}

export interface WebOnboardingFlowProps {
  active: boolean;
  prefillDomain?: string;
  prefillName?: string;
  onFinishAndReturn?: () => void;
}

export function WebAdsPublisherPanel({
  currency = 'XOF',
  onboardingFlow,
}: {
  currency?: string;
  onboardingFlow?: WebOnboardingFlowProps;
} = {}) {
  const [sites, setSites] = useState<Website[]>([]);
  const [placements, setPlacements] = useState<Placement[]>([]);
  const [stats, setStats] = useState<{ views: number; clicks: number; revenueMinor: number }>({
    views: 0,
    clicks: 0,
    revenueMinor: 0,
  });
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [previewAd, setPreviewAd] = useState<PreviewAd | null>(null);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<PlacementSuggestion[]>([]);
  const [autoPlacingSiteId, setAutoPlacingSiteId] = useState<string | null>(null);
  const [deals, setDeals] = useState<PublisherDeal[]>([]);
  const [analyzingSiteId, setAnalyzingSiteId] = useState<string | null>(null);
  const [analysisResult, setAnalysisResult] = useState<QualityAnalysisResult | null>(null);
  const [qualityBreakdown, setQualityBreakdown] = useState<QualityBreakdownResult | null>(null);
  const [contestReason, setContestReason] = useState('');
  const [contestEvidence, setContestEvidence] = useState('');
  const [sendingContest, setSendingContest] = useState(false);
  const [subTab, setSubTab] = useState<'manage' | 'analytics' | 'scripts' | 'sdk'>('manage');
  const [webAnalytics, setWebAnalytics] = useState<WebAnalyticsPayload | null>(null);
  const [publisherTerms, setPublisherTerms] = useState<{
    defaultStandardShareBps: number;
    defaultCertifiedShareBps: number;
    defaultPremiumShareBps: number;
    autoBotWarningThreshold: number;
    autoBotFreezeThreshold: number;
    autoBotSuspendThreshold: number;
  } | null>(null);
  const [selectedAppKey, setSelectedAppKey] = useState<string | undefined>(undefined);

  const [showAdvancedSiteAdd, setShowAdvancedSiteAdd] = useState(false);
  const [siteForm, setSiteForm] = useState(makeDefaultSiteForm);

  const [editingSiteId, setEditingSiteId] = useState<string | null>(null);
  const [siteDraft, setSiteDraft] = useState<SiteDraft | null>(null);
  const [savingSitePatch, setSavingSitePatch] = useState(false);

  const [plPresetId, setPlPresetId] = useState('728x90');
  const [showAdvancedPlAdd, setShowAdvancedPlAdd] = useState(false);
  const [plForm, setPlForm] = useState({
    websiteId: '',
    name: 'Bannière Haut de Page',
    format: 'banner' as Placement['format'],
    width: 728,
    height: 90,
    isResponsive: false,
    allowedDevices: 'all' as 'all' | 'mobile' | 'desktop',
    acceptedMediaTypes: [] as WebAdMediaType[],
    frequencyCapPerUserDay: 0,
    refreshIntervalSec: 0,
    themeMode: 'auto' as 'auto' | 'light' | 'dark',
    autoplayPolicy: 'inherit' as 'inherit' | AudioAutoplayPolicy,
    dealType: 'direct_deal' as Placement['dealType'],
    floorCpmMinor: '300',
    directDealPriceMinor: '25000',
    directDealDurationDays: '7',
  });

  const [editingPlacementId, setEditingPlacementId] = useState<string | null>(null);
  const [placementDraft, setPlacementDraft] = useState<PlacementDraft | null>(null);
  const [savingPlacementPatch, setSavingPlacementPatch] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const [res, sugRes, dealsRes, analyticsRes, termsRes] = await Promise.all([
        apiRequest<{
          sites: Website[];
          placements: Placement[];
          stats30d: { views: number; clicks: number; revenueMinor: number };
        }>('/api/v1/web-ads/my-sites'),
        apiRequest<{ suggestions: PlacementSuggestion[] }>('/api/v1/web-intel/placement-suggestions').catch(() => ({
          suggestions: [] as PlacementSuggestion[],
        })),
        apiRequest<{ deals: PublisherDeal[] }>('/api/v1/web-ads/my-deals').catch(() => ({
          deals: [] as PublisherDeal[],
        })),
        apiRequest<WebAnalyticsPayload>('/api/v1/web-ads/my-analytics').catch(() => null),
        apiRequest<{
          defaultStandardShareBps: number;
          defaultCertifiedShareBps: number;
          defaultPremiumShareBps: number;
          autoBotWarningThreshold: number;
          autoBotFreezeThreshold: number;
          autoBotSuspendThreshold: number;
        }>('/api/v1/web-ads/publisher-terms').catch(() => null),
      ]);
      setSites(res.sites || []);
      setPlacements(res.placements || []);
      setSuggestions(sugRes.suggestions || []);
      setDeals(dealsRes.deals || []);
      if (analyticsRes) setWebAnalytics(analyticsRes);
      if (termsRes) setPublisherTerms(termsRes);
      setStats(res.stats30d || { views: 0, clicks: 0, revenueMinor: 0 });
      if (res.sites?.length && !plForm.websiteId) {
        setPlForm((p) => ({ ...p, websiteId: res.sites[0].id }));
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Erreur chargement Publisher Web Center.');
    } finally {
      setLoading(false);
    }
  }, [plForm.websiteId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!onboardingFlow?.active) return;
    setSubTab('manage');
    const cleanDomain = (onboardingFlow.prefillDomain || '')
      .trim()
      .replace(/^https?:\/\//i, '')
      .replace(/\/.*$/, '');
    const cleanName = (onboardingFlow.prefillName || '').trim();
    if (cleanDomain || cleanName) {
      setSiteForm((prev) => ({
        ...prev,
        domain: cleanDomain || prev.domain,
        siteName: cleanName || prev.siteName,
      }));
    }
  }, [onboardingFlow?.active, onboardingFlow?.prefillDomain, onboardingFlow?.prefillName]);

  const handleAddSite = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      await apiRequest('/api/v1/web-ads/sites', {
        method: 'POST',
        body: {
          domain: siteForm.domain,
          siteName: siteForm.siteName,
          category: siteForm.category,
          countryCode: siteForm.countryCode,
          language: siteForm.language,
          languages: [siteForm.language],
          audienceCountries: splitCsv(siteForm.audienceCountriesCsv).map((c) => c.toUpperCase().slice(0, 2)),
          monthlyVisitorsTier: siteForm.monthlyVisitorsTier,
          ageRating: siteForm.ageRating,
          allowedMediaTypes: siteForm.allowedMediaTypes,
          categoryFilterMode: siteForm.categoryFilterMode,
          allowedAdCategories: siteForm.allowedAdCategories,
          blockedAdCategories: siteForm.blockedAdCategories,
          blockedDomains: splitCsv(siteForm.blockedDomainsCsv),
          blockedKeywords: splitCsv(siteForm.blockedKeywordsCsv),
          maxAdsPerPage: siteForm.maxAdsPerPage,
          audioAutoplayPolicy: siteForm.audioAutoplayPolicy,
          fallbackBehavior: siteForm.fallbackBehavior,
          allowCompetingAds: siteForm.allowCompetingAds,
          verificationMethod: siteForm.verificationMethod,
        },
      });
      setSiteForm(makeDefaultSiteForm());
      setShowAdvancedSiteAdd(false);
      setMsg('Site enregistré avec vos préférences de contenus et médias ! Vérifiez la propriété ci-dessous.');
      await load();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Impossible d’ajouter ce site.');
    }
  };

  const openEditSite = (s: Website) => {
    if (editingSiteId === s.id) {
      setEditingSiteId(null);
      setSiteDraft(null);
      return;
    }
    setEditingSiteId(s.id);
    setSiteDraft({
      siteName: s.siteName,
      category: s.category,
      countryCode: s.countryCode,
      language: s.language || 'fr',
      audienceCountriesCsv: (s.audienceCountries || [s.countryCode]).join(', '),
      monthlyVisitorsTier: s.monthlyVisitorsTier || '1k_10k',
      ageRating: s.ageRating || 'general',
      allowedMediaTypes: s.allowedMediaTypes?.length ? s.allowedMediaTypes : [...DEFAULT_ALLOWED_MEDIA_TYPES],
      categoryFilterMode: s.categoryFilterMode || 'blocklist',
      allowedAdCategories: s.allowedAdCategories || [],
      blockedAdCategories: s.blockedAdCategories || [],
      blockedDomainsCsv: (s.blockedDomains || []).join(', '),
      blockedKeywordsCsv: (s.blockedKeywords || []).join(', '),
      maxAdsPerPage: s.maxAdsPerPage || 3,
      audioAutoplayPolicy: s.audioAutoplayPolicy || 'muted_autoplay',
      fallbackBehavior: s.fallbackBehavior || 'local_commerce',
      allowCompetingAds: s.allowCompetingAds !== false,
      status: s.status === 'paused' ? 'paused' : 'active',
    });
  };

  const handleSaveSitePatch = async (siteId: string) => {
    if (!siteDraft) return;
    setSavingSitePatch(true);
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/web-ads/sites/${siteId}`, {
        method: 'PATCH',
        body: {
          siteName: siteDraft.siteName,
          category: siteDraft.category,
          countryCode: siteDraft.countryCode,
          language: siteDraft.language,
          languages: [siteDraft.language],
          audienceCountries: splitCsv(siteDraft.audienceCountriesCsv).map((c) => c.toUpperCase().slice(0, 2)),
          monthlyVisitorsTier: siteDraft.monthlyVisitorsTier,
          ageRating: siteDraft.ageRating,
          allowedMediaTypes: siteDraft.allowedMediaTypes,
          categoryFilterMode: siteDraft.categoryFilterMode,
          allowedAdCategories: siteDraft.allowedAdCategories,
          blockedAdCategories: siteDraft.blockedAdCategories,
          blockedDomains: splitCsv(siteDraft.blockedDomainsCsv),
          blockedKeywords: splitCsv(siteDraft.blockedKeywordsCsv),
          maxAdsPerPage: siteDraft.maxAdsPerPage,
          audioAutoplayPolicy: siteDraft.audioAutoplayPolicy,
          fallbackBehavior: siteDraft.fallbackBehavior,
          allowCompetingAds: siteDraft.allowCompetingAds,
          status: siteDraft.status,
        },
      });
      setEditingSiteId(null);
      setSiteDraft(null);
      setMsg('Préférences éditeur et règles Brand Safety mises à jour en temps réel.');
      await load();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur sauvegarde des préférences du site.');
    } finally {
      setSavingSitePatch(false);
    }
  };

  const handleVerifySite = async (siteId: string, method: 'dns' | 'html_meta' | 'file') => {
    setErr(null);
    setMsg(null);
    try {
      const res = await apiRequest<{ verified: boolean; note: string }>(`/api/v1/web-ads/sites/${siteId}/verify`, {
        method: 'POST',
        body: { method },
      });
      if (res.verified) setMsg(res.note);
      else setErr(res.note);
      await load();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur vérification.');
    }
  };

  const applyPreset = (presetId: string) => {
    setPlPresetId(presetId);
    const preset = IAB_PLACEMENT_PRESETS.find((x) => x.id === presetId);
    if (!preset) return;
    setPlForm((p) => ({
      ...p,
      width: preset.width,
      height: preset.height,
      format: preset.recommendedFormat,
      isResponsive: Boolean(preset.isResponsive),
    }));
  };

  const handleAddPlacement = async (e: FormEvent) => {
    e.preventDefault();
    if (!plForm.websiteId) return;
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/web-ads/sites/${plForm.websiteId}/placements`, {
        method: 'POST',
        body: {
          name: plForm.name,
          format: plForm.format,
          width: Number(plForm.width || 728),
          height: Number(plForm.height || 90),
          isResponsive: plForm.isResponsive,
          allowedDevices: plForm.allowedDevices,
          acceptedMediaTypes: plForm.acceptedMediaTypes,
          frequencyCapPerUserDay: Number(plForm.frequencyCapPerUserDay || 0),
          refreshIntervalSec: Number(plForm.refreshIntervalSec || 0),
          themeMode: plForm.themeMode,
          autoplayPolicy: plForm.autoplayPolicy,
          dealType: plForm.dealType,
          floorCpmMinor: Number(plForm.floorCpmMinor || 300),
          directDealPriceMinor: Number(plForm.directDealPriceMinor || 0),
          directDealDurationDays: Number(plForm.directDealDurationDays || 7),
        },
      });
      setMsg('Emplacement créé ! Copiez le snippet léger whatsads.js (< 4 Ko, anti-CLS) sur votre site.');
      await load();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur création emplacement.');
    }
  };

  const openEditPlacement = (pl: Placement) => {
    if (editingPlacementId === pl.id) {
      setEditingPlacementId(null);
      setPlacementDraft(null);
      return;
    }
    setEditingPlacementId(pl.id);
    setPlacementDraft({
      name: pl.name,
      format: pl.format,
      width: pl.width,
      height: pl.height,
      isResponsive: Boolean(pl.isResponsive),
      allowedDevices: pl.allowedDevices || 'all',
      acceptedMediaTypes: pl.acceptedMediaTypes || [],
      blockedAdCategories: pl.blockedAdCategories || [],
      frequencyCapPerUserDay: pl.frequencyCapPerUserDay || 0,
      refreshIntervalSec: pl.refreshIntervalSec || 0,
      themeMode: pl.themeMode || 'auto',
      autoplayPolicy: pl.autoplayPolicy || 'inherit',
      dealType: pl.dealType,
      floorCpmMinor: pl.floorCpmMinor,
      directDealPriceMinor: pl.directDealPriceMinor,
      directDealDurationDays: pl.directDealDurationDays,
      active: pl.active !== false,
    });
  };

  const handleSavePlacementPatch = async (placementId: string) => {
    if (!placementDraft) return;
    setSavingPlacementPatch(true);
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/web-ads/placements/${placementId}`, {
        method: 'PATCH',
        body: placementDraft,
      });
      setEditingPlacementId(null);
      setPlacementDraft(null);
      setMsg('Configuration de l’emplacement mise à jour.');
      await load();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur modification emplacement.');
    } finally {
      setSavingPlacementPatch(false);
    }
  };

  const handleDeletePlacement = async (id: string) => {
    try {
      await apiRequest(`/api/v1/web-ads/placements/${id}`, { method: 'DELETE' });
      await load();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur suppression.');
    }
  };

  const handlePreview = async (placementKey: string) => {
    setPreviewLoading(true);
    try {
      const res = await apiRequest<{ ad: PreviewAd }>(`/api/v1/web-ads/preview/${encodeURIComponent(placementKey)}`);
      setPreviewAd(res.ad);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Impossible de prévisualiser.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleAutoPlace = async (siteId: string) => {
    setAutoPlacingSiteId(siteId);
    setErr(null);
    setMsg(null);
    try {
      const res = await apiRequest<{ note: string; suggestions: PlacementSuggestion[] }>(
        `/api/v1/web-intel/sites/${encodeURIComponent(siteId)}/auto-place`,
        { method: 'POST', body: {} }
      );
      setSuggestions(res.suggestions || []);
      setMsg(`${res.note} Aucun emplacement n’est publié sans votre validation explicite.`);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur analyse auto-placement.');
    } finally {
      setAutoPlacingSiteId(null);
    }
  };

  const handleDecideSuggestion = async (id: string, decision: 'accepted' | 'rejected') => {
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/web-intel/placement-suggestions/${encodeURIComponent(id)}/decide`, {
        method: 'POST',
        body: { decision },
      });
      setMsg(
        decision === 'accepted'
          ? 'Proposition acceptée et ajoutée à vos emplacements actifs.'
          : 'Proposition refusée.'
      );
      await load();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur décision.');
    }
  };

  const handleAnalyzeSite = async (siteId: string) => {
    setAnalyzingSiteId(siteId);
    setErr(null);
    setMsg(null);
    try {
      const res = await apiRequest<QualityAnalysisResult>(`/api/v1/web-ads/sites/${encodeURIComponent(siteId)}/analyze`, {
        method: 'POST',
        body: {},
      });
      setAnalysisResult(res);
      setMsg(res.note);
      await load();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur analyse qualité.');
    } finally {
      setAnalyzingSiteId(null);
    }
  };

  const handleOpenBreakdown = async (siteId: string) => {
    setErr(null);
    try {
      const res = await apiRequest<QualityBreakdownResult>(
        `/api/v1/web-intel/sites/${encodeURIComponent(siteId)}/quality-breakdown`
      );
      setQualityBreakdown(res);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Impossible de charger le détail qualité.');
    }
  };

  const handleSubmitContest = async (e: FormEvent) => {
    e.preventDefault();
    if (!qualityBreakdown) return;
    setSendingContest(true);
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/web-intel/sites/${encodeURIComponent(qualityBreakdown.websiteId)}/contest`, {
        method: 'POST',
        body: { reason: contestReason, evidenceUrl: contestEvidence || undefined },
      });
      setContestReason('');
      setContestEvidence('');
      setMsg('Contestation enregistrée pour révision humaine par l’équipe WhatsAds.');
      await handleOpenBreakdown(qualityBreakdown.websiteId);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur envoi contestation.');
    } finally {
      setSendingContest(false);
    }
  };

  const copyEmbed = (placementKey: string) => {
    const snippet = `<div data-whatsads-placement="${placementKey}" style="min-height:90px"></div>\n<script async src="${window.location.origin}/whatsads.js"></script>`;
    navigator.clipboard?.writeText(snippet).catch(() => {});
    setCopiedKey(placementKey);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const renderCategoryMatrix = (
    filterMode: CategoryFilterMode,
    allowed: string[],
    blocked: string[],
    onModeChange: (m: CategoryFilterMode) => void,
    onToggleCat: (catId: string) => void,
    onPreset: (preset: 'safe' | 'family' | 'all') => void
  ) => {
    const standardCats = AD_CONTENT_CATEGORIES.filter((c) => c.group !== 'sensitive');
    const sensitiveCats = AD_CONTENT_CATEGORIES.filter((c) => c.group === 'sensitive');
    const activeList = filterMode === 'allowlist' ? allowed : blocked;

    return (
      <div className="space-y-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
              Contrôle des types d’annonces autorisés sur votre site
            </div>
            <div className="text-[11px] text-slate-500">
              {filterMode === 'blocklist'
                ? 'Mode Liste noire : toutes les annonces sont acceptées sauf les catégories cochées ci-dessous.'
                : 'Mode Liste blanche : seules les catégories cochées ci-dessous seront autorisées.'}
            </div>
          </div>
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => onModeChange('blocklist')}
              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border cursor-pointer ${
                filterMode === 'blocklist'
                  ? 'bg-slate-900 text-white border-slate-900 dark:bg-emerald-600 dark:border-emerald-600'
                  : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              Bloquer sélection
            </button>
            <button
              type="button"
              onClick={() => onModeChange('allowlist')}
              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border cursor-pointer ${
                filterMode === 'allowlist'
                  ? 'bg-slate-900 text-white border-slate-900 dark:bg-emerald-600 dark:border-emerald-600'
                  : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              Autoriser uniquement
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 text-[10px]">
          <button
            type="button"
            onClick={() => onPreset('safe')}
            className="px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold cursor-pointer"
          >
            Standard (+18/Casino/Crypto bloqués)
          </button>
          <button
            type="button"
            onClick={() => onPreset('family')}
            className="px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold cursor-pointer"
          >
            Strict Familial
          </button>
          <button
            type="button"
            onClick={() => onPreset('all')}
            className="px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold cursor-pointer"
          >
            Tout accepter (si +18 permis)
          </button>
        </div>

        <div className="space-y-2">
          <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
            Verticales sensibles & soumises à contrôle (Porno +18, Jeux, Spiritualité, Crypto…)
          </div>
          <div className="flex flex-wrap gap-1.5">
            {sensitiveCats.map((cat) => {
              const checked = activeList.includes(cat.id);
              const isDanger = filterMode === 'blocklist' ? checked : !checked;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => onToggleCat(cat.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition ${
                    filterMode === 'blocklist'
                      ? isDanger
                        ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      : checked
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-400 text-emerald-700 dark:text-emerald-300'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500'
                  }`}
                >
                  {filterMode === 'blocklist' ? (checked ? '✕ Bloqué : ' : '✓ ') : checked ? '✓ ' : ''}
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
            Verticales commerciales standards
          </div>
          <div className="flex flex-wrap gap-1.5">
            {standardCats.map((cat) => {
              const checked = activeList.includes(cat.id);
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => onToggleCat(cat.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition ${
                    filterMode === 'blocklist'
                      ? checked
                        ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      : checked
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-400 text-emerald-700 dark:text-emerald-300'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500'
                  }`}
                >
                  {filterMode === 'blocklist' ? (checked ? '✕ Bloqué : ' : '✓ ') : checked ? '✓ ' : ''}
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  if (loading && sites.length === 0) {
    return <div className="p-8 text-center text-sm text-slate-500">Chargement Publisher Web Center…</div>;
  }

  return (
    <div className="space-y-5">
      <div className="bg-slate-900 text-white rounded-3xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-300 mb-1">
            <Globe className="w-4 h-4" />
            WhatsAds Publisher Web Center
          </div>
          <h2 className="text-xl font-extrabold">Monétisez vos sites Web avec contrôle total sur les annonces</h2>
          <p className="text-xs text-slate-300 mt-1">
            Script asynchrone <span className="font-mono text-emerald-300">/whatsads.js</span> (&lt; 4 Ko, zéro CLS), part éditeur{' '}
            <strong>
              {publisherTerms
                ? `${Math.round(publisherTerms.defaultStandardShareBps / 100)}–${Math.round(publisherTerms.defaultPremiumShareBps / 100)} %`
                : 'dynamique selon qualité'}
            </strong>{' '}
            et filtrage Brand Safety temps réel (médias, thématiques, +18, domaines).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start">
          {onboardingFlow?.active && onboardingFlow.onFinishAndReturn && (
            <button
              type="button"
              onClick={onboardingFlow.onFinishAndReturn}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold cursor-pointer transition-colors"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Terminer et revenir à Mes Canaux
            </button>
          )}
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Actualiser
          </button>
        </div>
      </div>

      {onboardingFlow?.active && (
        <div className="rounded-2xl border border-emerald-300 dark:border-emerald-700/60 bg-emerald-50 dark:bg-emerald-950/30 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                Parcours guidé depuis Mes Canaux
              </div>
              <p className="text-xs text-emerald-950 dark:text-emerald-100 font-semibold mt-0.5">
                Finalisez l’ajout et la vérification de votre site Web ici : il apparaîtra automatiquement dans « Mes Canaux ».
              </p>
            </div>
            {onboardingFlow.onFinishAndReturn && (
              <button
                type="button"
                onClick={onboardingFlow.onFinishAndReturn}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
              >
                ✓ Terminer et revenir à Mes Canaux
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {[
              {
                step: '1',
                label: 'Domaine & Catégorie Brand Safety',
                done: sites.length > 0,
              },
              {
                step: '2',
                label: 'Vérification & Emplacement',
                done: sites.some((s) => s.verificationStatus === 'verified') && placements.length > 0,
              },
              {
                step: '3',
                label: 'Script /whatsads.js',
                done: placements.length > 0,
              },
            ].map((item) => (
              <div
                key={item.step}
                className={`rounded-xl border px-3 py-2 flex items-center gap-2.5 text-xs ${
                  item.done
                    ? 'border-emerald-400 bg-white dark:bg-emerald-900/40 text-emerald-900 dark:text-emerald-100 font-bold'
                    : 'border-emerald-200 dark:border-emerald-800 bg-white/70 dark:bg-slate-900/60 text-slate-700 dark:text-slate-300 font-medium'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full text-[11px] font-extrabold flex items-center justify-center shrink-0 ${
                    item.done ? 'bg-emerald-600 text-white' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200'
                  }`}
                >
                  {item.done ? '✓' : item.step}
                </span>
                <span className="truncate">{item.label}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {err && <div className="rounded-2xl border border-rose-200 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-700 dark:text-rose-200">{err}</div>}
      {msg && <div className="rounded-2xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200">{msg}</div>}

      {/* Publisher Web Center Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'manage', label: 'Sites, Filtres & Emplacements', icon: Globe },
          { id: 'analytics', label: 'Trafic, Map & Validations', icon: BarChart3 },
          { id: 'scripts', label: 'Scripts Multi-Sites & Consent', icon: Code2 },
          { id: 'sdk', label: 'App Growth & SDK', icon: Smartphone },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubTab(item.id as 'manage' | 'analytics' | 'scripts' | 'sdk')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                subTab === item.id
                  ? 'bg-emerald-600 text-white'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-emerald-400'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {item.label}
            </button>
          );
        })}
      </div>

      {subTab === 'analytics' && (
        webAnalytics ? (
          <div className="space-y-4">
            {publisherTerms && (
              <div className="rounded-xl border border-emerald-300 dark:border-emerald-700/60 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-emerald-900 dark:text-emerald-200">
                  Grille de partage Éditeur (confidentielle) : Standard {Math.round(publisherTerms.defaultStandardShareBps / 100)}% · Certifié {Math.round(publisherTerms.defaultCertifiedShareBps / 100)}% · Premium {Math.round(publisherTerms.defaultPremiumShareBps / 100)}%
                </span>
                <span className="text-[11px] text-rose-700 dark:text-rose-300 font-semibold">
                  Bots/Boost = 0 {currency} (avertissement dès {publisherTerms.autoBotWarningThreshold}, gel dès {publisherTerms.autoBotFreezeThreshold}, suspension dès {publisherTerms.autoBotSuspendThreshold} strike(s))
                </span>
              </div>
            )}
            <WebTrafficMapAndStats
              mode="web_ads"
              viewerRole="publisher"
              currency={currency}
              ipVisibleToViewer={false}
              title="Votre trafic Web réel — Geo-Matrix Pro & Bouclier Anti-Bot (IP masquée)"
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
        ) : (
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center text-xs text-slate-400">
            Chargement des statistiques Web et de la carte Geo-Matrix Pro…
          </div>
        )
      )}

      {subTab === 'scripts' && (
        <IntegrationScriptsHub
          placementKey={placements[0]?.placementKey || ''}
          appKey={selectedAppKey || ''}
        />
      )}

      {subTab === 'sdk' && (
        <AppGrowthSdkPanel onSelectAppKey={(key) => setSelectedAppKey(key)} />
      )}

      {subTab === 'manage' && (
      <>
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: 'Impressions Web (30j)', val: stats.views.toLocaleString('fr-FR') },
          { label: 'Clics valides', val: stats.clicks.toLocaleString('fr-FR') },
          { label: 'Revenus Web (30j)', val: `${stats.revenueMinor.toLocaleString('fr-FR')} ${currency}` },
        ].map((k) => (
          <div key={k.label} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <div className="text-[11px] font-semibold text-slate-500">{k.label}</div>
            <div className="text-xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">{k.val}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
        {/* Add site + My Sites with inline Brand Safety editor */}
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <form onSubmit={handleAddSite} className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                Ajouter un site / domaine
              </h3>
              <button
                type="button"
                onClick={() => setShowAdvancedSiteAdd((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                {showAdvancedSiteAdd ? 'Masquer filtres avancés' : 'Choisir médias & catégories pub'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                required
                placeholder="Domaine (ex. monblog.com) *"
                value={siteForm.domain}
                onChange={(e) => setSiteForm((p) => ({ ...p, domain: e.target.value }))}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
              />
              <input
                placeholder="Nom du média"
                value={siteForm.siteName}
                onChange={(e) => setSiteForm((p) => ({ ...p, siteName: e.target.value }))}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
              />
              <select
                value={siteForm.category}
                onChange={(e) => setSiteForm((p) => ({ ...p, category: e.target.value }))}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
              >
                {SITE_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
              <select
                value={siteForm.ageRating}
                onChange={(e) => setSiteForm((p) => ({ ...p, ageRating: e.target.value as SiteAgeRating }))}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
              >
                <option value="general">Audience : Tout public</option>
                <option value="16+">Audience : 16+</option>
                <option value="18+">Site réservé +18 (Adulte)</option>
              </select>
              <select
                value={siteForm.language}
                onChange={(e) => setSiteForm((p) => ({ ...p, language: e.target.value }))}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
              >
                {SITE_LANGUAGES.map((l) => (
                  <option key={l.id} value={l.id}>Langue : {l.label}</option>
                ))}
              </select>
              <select
                value={siteForm.verificationMethod}
                onChange={(e) => setSiteForm((p) => ({ ...p, verificationMethod: e.target.value as 'dns' | 'html_meta' | 'file' }))}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
              >
                <option value="html_meta">Vérif : Balise meta HTML</option>
                <option value="dns">Vérif : Enregistrement DNS TXT</option>
                <option value="file">Vérif : Fichier .well-known</option>
              </select>
            </div>

            {showAdvancedSiteAdd && (
              <div className="space-y-3 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    placeholder="Pays principal (BJ)"
                    maxLength={2}
                    value={siteForm.countryCode}
                    onChange={(e) => setSiteForm((p) => ({ ...p, countryCode: e.target.value.toUpperCase() }))}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                  />
                  <input
                    placeholder="Pays audience (BJ,CI,SN)"
                    value={siteForm.audienceCountriesCsv}
                    onChange={(e) => setSiteForm((p) => ({ ...p, audienceCountriesCsv: e.target.value }))}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                  />
                  <select
                    value={siteForm.monthlyVisitorsTier}
                    onChange={(e) => setSiteForm((p) => ({ ...p, monthlyVisitorsTier: e.target.value }))}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                  >
                    {MONTHLY_VISITOR_TIERS.map((t) => (
                      <option key={t.id} value={t.id}>{t.label}</option>
                    ))}
                  </select>
                </div>

                {/* Allowed Media Types */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    Formats médias autorisés sur le site :
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {AD_MEDIA_TYPES.map((m) => {
                      const active = siteForm.allowedMediaTypes.includes(m.id);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() =>
                            setSiteForm((p) => ({
                              ...p,
                              allowedMediaTypes: active
                                ? p.allowedMediaTypes.length > 1
                                  ? p.allowedMediaTypes.filter((x) => x !== m.id)
                                  : p.allowedMediaTypes
                                : [...p.allowedMediaTypes, m.id],
                            }))
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                            active
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'border-slate-300 dark:border-slate-700 text-slate-500'
                          }`}
                        >
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {renderCategoryMatrix(
                  siteForm.categoryFilterMode,
                  siteForm.allowedAdCategories,
                  siteForm.blockedAdCategories,
                  (mode) => setSiteForm((p) => ({ ...p, categoryFilterMode: mode })),
                  (catId) =>
                    setSiteForm((p) => {
                      if (p.categoryFilterMode === 'allowlist') {
                        const exists = p.allowedAdCategories.includes(catId);
                        return {
                          ...p,
                          allowedAdCategories: exists
                            ? p.allowedAdCategories.filter((c) => c !== catId)
                            : [...p.allowedAdCategories, catId],
                        };
                      }
                      const exists = p.blockedAdCategories.includes(catId);
                      return {
                        ...p,
                        blockedAdCategories: exists
                          ? p.blockedAdCategories.filter((c) => c !== catId)
                          : [...p.blockedAdCategories, catId],
                      };
                    }),
                  (preset) =>
                    setSiteForm((p) => {
                      if (preset === 'safe') {
                        return { ...p, categoryFilterMode: 'blocklist', blockedAdCategories: [...DEFAULT_BLOCKED_AD_CATEGORIES] };
                      }
                      if (preset === 'family') {
                        return {
                          ...p,
                          categoryFilterMode: 'blocklist',
                          blockedAdCategories: AD_CONTENT_CATEGORIES.filter((c) => c.group === 'sensitive').map((c) => c.id),
                        };
                      }
                      return { ...p, categoryFilterMode: 'blocklist', blockedAdCategories: [] };
                    })
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    placeholder="Domaines annonceurs bloqués (ex. concurrent.com)"
                    value={siteForm.blockedDomainsCsv}
                    onChange={(e) => setSiteForm((p) => ({ ...p, blockedDomainsCsv: e.target.value }))}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                  />
                  <input
                    placeholder="Mots-clés bannis (ex. casino, crédit)"
                    value={siteForm.blockedKeywordsCsv}
                    onChange={(e) => setSiteForm((p) => ({ ...p, blockedKeywordsCsv: e.target.value }))}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                  />
                  <select
                    value={siteForm.audioAutoplayPolicy}
                    onChange={(e) => setSiteForm((p) => ({ ...p, audioAutoplayPolicy: e.target.value as AudioAutoplayPolicy }))}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                  >
                    <option value="muted_autoplay">Vidéo/Audio : Autoplay muet</option>
                    <option value="click_to_play">Vidéo/Audio : Clic requis</option>
                    <option value="sound_allowed">Vidéo/Audio : Son autorisé</option>
                  </select>
                  <select
                    value={siteForm.fallbackBehavior}
                    onChange={(e) => setSiteForm((p) => ({ ...p, fallbackBehavior: e.target.value as FallbackBehavior }))}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                  >
                    <option value="local_commerce">Fallback si vide : Commerce Local</option>
                    <option value="house_ad">Fallback si vide : Autopromo WhatsAds</option>
                    <option value="collapse">Fallback si vide : Masquer l’emplacement</option>
                  </select>
                </div>
              </div>
            )}

            <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer">
              <Plus className="w-3.5 h-3.5" />
              Enregistrer le domaine
            </button>
          </form>

          {/* Publisher websites list + inline Brand Safety edit */}
          <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            {sites.map((s) => {
              const isEditing = editingSiteId === s.id && siteDraft !== null;
              return (
                <div key={s.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold truncate">
                        {s.siteName} <span className="font-mono text-slate-500">({s.domain})</span>
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                        {s.category} · {s.ageRating === 'general' ? 'Tout public' : s.ageRating} · Langue {s.language?.toUpperCase() || 'FR'} · Score {s.qualityScore}/100 · Part {Math.round(s.revenueShareBps / 100)}%
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        Médias : {(s.allowedMediaTypes || []).map((m) => getMediaTypeLabel(m).split(' ')[0]).join(', ')} ·{' '}
                        {s.categoryFilterMode === 'allowlist'
                          ? `Liste blanche (${s.allowedAdCategories.length} cat.)`
                          : `${s.blockedAdCategories.length} verticale(s) bloquée(s)`}
                        {s.blockedDomains.length > 0 ? ` · ${s.blockedDomains.length} domaine(s) banni(s)` : ''}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className={`text-[10px] font-bold ${s.verificationStatus === 'verified' ? 'text-emerald-600' : 'text-amber-600'}`}>
                        {s.verificationStatus === 'verified' ? 'Vérifié' : 'En attente'} · {s.status}
                      </div>
                    </div>
                  </div>

                  <div className="text-[10px] font-mono bg-slate-50 dark:bg-slate-800 p-2 rounded-lg break-all">
                    {s.verificationMethod === 'dns'
                      ? `TXT: ${s.verificationToken}`
                      : s.verificationMethod === 'file'
                        ? `/.well-known/whatsads-verify.txt → ${s.verificationToken}`
                        : `<meta name="whatsads-verification" content="${s.verificationToken}" />`}
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => openEditSite(s)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold cursor-pointer"
                    >
                      <SlidersHorizontal className="w-3 h-3" />
                      {isEditing ? 'Fermer réglages' : 'Régler pubs & médias'}
                    </button>
                    {s.verificationStatus !== 'verified' && (
                      <>
                        <button type="button" onClick={() => handleVerifySite(s.id, 'html_meta')} className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-[10px] font-bold cursor-pointer">
                          Vérifier Meta
                        </button>
                        <button type="button" onClick={() => handleVerifySite(s.id, 'dns')} className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[10px] font-bold cursor-pointer">
                          DNS
                        </button>
                        <button type="button" onClick={() => handleVerifySite(s.id, 'file')} className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[10px] font-bold cursor-pointer">
                          Fichier
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => handleAutoPlace(s.id)}
                      disabled={autoPlacingSiteId === s.id}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-bold cursor-pointer disabled:opacity-60"
                    >
                      <Sparkles className="w-3 h-3" />
                      {autoPlacingSiteId === s.id ? 'Analyse…' : 'Auto-Place'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAnalyzeSite(s.id)}
                      disabled={analyzingSiteId === s.id}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-[10px] font-bold cursor-pointer disabled:opacity-60"
                    >
                      <Activity className="w-3 h-3" />
                      {analyzingSiteId === s.id ? 'Audit…' : 'Audit qualité'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenBreakdown(s.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-500 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold cursor-pointer"
                    >
                      <BarChart3 className="w-3 h-3" />
                      8 critères
                    </button>
                  </div>

                  {/* Inline Site Preferences Editor */}
                  {isEditing && siteDraft && (
                    <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
                      {s.adminCategoryLocked && (
                        <div className="text-[11px] text-amber-600 dark:text-amber-300 font-semibold">
                          La catégorie et la classification d’âge de ce site sont verrouillées par un administrateur.
                        </div>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          value={siteDraft.siteName}
                          onChange={(e) => setSiteDraft((d) => d ? { ...d, siteName: e.target.value } : d)}
                          placeholder="Nom du site"
                          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs"
                        />
                        <select
                          disabled={s.adminCategoryLocked}
                          value={siteDraft.category}
                          onChange={(e) => setSiteDraft((d) => d ? { ...d, category: e.target.value } : d)}
                          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs disabled:opacity-60"
                        >
                          {SITE_CATEGORIES.map((c) => (
                            <option key={c.id} value={c.id}>{c.label}</option>
                          ))}
                        </select>
                        <select
                          disabled={s.adminCategoryLocked}
                          value={siteDraft.ageRating}
                          onChange={(e) => setSiteDraft((d) => d ? { ...d, ageRating: e.target.value as SiteAgeRating } : d)}
                          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs disabled:opacity-60"
                        >
                          <option value="general">Audience : Tout public</option>
                          <option value="16+">Audience : 16+</option>
                          <option value="18+">Site réservé +18 (Adulte)</option>
                        </select>
                        <select
                          value={siteDraft.language}
                          onChange={(e) => setSiteDraft((d) => d ? { ...d, language: e.target.value } : d)}
                          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs"
                        >
                          {SITE_LANGUAGES.map((l) => (
                            <option key={l.id} value={l.id}>Langue : {l.label}</option>
                          ))}
                        </select>
                        <input
                          value={siteDraft.audienceCountriesCsv}
                          onChange={(e) => setSiteDraft((d) => d ? { ...d, audienceCountriesCsv: e.target.value } : d)}
                          placeholder="Pays audience (BJ, CI)"
                          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs"
                        />
                        <select
                          value={siteDraft.monthlyVisitorsTier}
                          onChange={(e) => setSiteDraft((d) => d ? { ...d, monthlyVisitorsTier: e.target.value } : d)}
                          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs"
                        >
                          {MONTHLY_VISITOR_TIERS.map((t) => (
                            <option key={t.id} value={t.id}>{t.label}</option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-[11px] font-bold">Médias acceptés :</div>
                        <div className="flex flex-wrap gap-1.5">
                          {AD_MEDIA_TYPES.map((m) => {
                            const active = siteDraft.allowedMediaTypes.includes(m.id);
                            return (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() =>
                                  setSiteDraft((d) =>
                                    d
                                      ? {
                                          ...d,
                                          allowedMediaTypes: active
                                            ? d.allowedMediaTypes.length > 1
                                              ? d.allowedMediaTypes.filter((x) => x !== m.id)
                                              : d.allowedMediaTypes
                                            : [...d.allowedMediaTypes, m.id],
                                        }
                                      : d
                                  )
                                }
                                className={`px-2 py-1 rounded-lg text-[10px] font-bold border cursor-pointer ${
                                  active
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : 'border-slate-300 dark:border-slate-700 text-slate-500'
                                }`}
                              >
                                {m.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {renderCategoryMatrix(
                        siteDraft.categoryFilterMode,
                        siteDraft.allowedAdCategories,
                        siteDraft.blockedAdCategories,
                        (mode) => setSiteDraft((d) => (d ? { ...d, categoryFilterMode: mode } : d)),
                        (catId) =>
                          setSiteDraft((d) => {
                            if (!d) return d;
                            if (d.categoryFilterMode === 'allowlist') {
                              const exists = d.allowedAdCategories.includes(catId);
                              return {
                                ...d,
                                allowedAdCategories: exists
                                  ? d.allowedAdCategories.filter((c) => c !== catId)
                                  : [...d.allowedAdCategories, catId],
                              };
                            }
                            const exists = d.blockedAdCategories.includes(catId);
                            return {
                              ...d,
                              blockedAdCategories: exists
                                ? d.blockedAdCategories.filter((c) => c !== catId)
                                : [...d.blockedAdCategories, catId],
                            };
                          }),
                        (preset) =>
                          setSiteDraft((d) => {
                            if (!d) return d;
                            if (preset === 'safe') {
                              return { ...d, categoryFilterMode: 'blocklist', blockedAdCategories: [...DEFAULT_BLOCKED_AD_CATEGORIES] };
                            }
                            if (preset === 'family') {
                              return {
                                ...d,
                                categoryFilterMode: 'blocklist',
                                blockedAdCategories: AD_CONTENT_CATEGORIES.filter((c) => c.group === 'sensitive').map((c) => c.id),
                              };
                            }
                            return { ...d, categoryFilterMode: 'blocklist', blockedAdCategories: [] };
                          })
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          value={siteDraft.blockedDomainsCsv}
                          onChange={(e) => setSiteDraft((d) => (d ? { ...d, blockedDomainsCsv: e.target.value } : d))}
                          placeholder="Domaines annonceurs exclus (CSV)"
                          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs"
                        />
                        <input
                          value={siteDraft.blockedKeywordsCsv}
                          onChange={(e) => setSiteDraft((d) => (d ? { ...d, blockedKeywordsCsv: e.target.value } : d))}
                          placeholder="Mots-clés exclus (CSV)"
                          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs"
                        />
                        <select
                          value={siteDraft.audioAutoplayPolicy}
                          onChange={(e) =>
                            setSiteDraft((d) => (d ? { ...d, audioAutoplayPolicy: e.target.value as AudioAutoplayPolicy } : d))
                          }
                          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs"
                        >
                          <option value="muted_autoplay">Vidéo/Audio : Autoplay muet</option>
                          <option value="click_to_play">Vidéo/Audio : Clic requis</option>
                          <option value="sound_allowed">Vidéo/Audio : Son autorisé</option>
                        </select>
                        <select
                          value={siteDraft.fallbackBehavior}
                          onChange={(e) =>
                            setSiteDraft((d) => (d ? { ...d, fallbackBehavior: e.target.value as FallbackBehavior } : d))
                          }
                          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs"
                        >
                          <option value="local_commerce">Fallback si vide : Commerce Local</option>
                          <option value="house_ad">Fallback si vide : Autopromo</option>
                          <option value="collapse">Fallback si vide : Masquer zone</option>
                        </select>
                        <label className="inline-flex items-center gap-2 text-xs font-semibold">
                          <span>Max pubs/page :</span>
                          <input
                            type="number"
                            min={1}
                            max={10}
                            value={siteDraft.maxAdsPerPage}
                            onChange={(e) => setSiteDraft((d) => (d ? { ...d, maxAdsPerPage: Number(e.target.value) } : d))}
                            className="w-16 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-xs tabular-nums"
                          />
                        </label>
                        {s.status !== 'suspended' && (
                          <select
                            value={siteDraft.status}
                            onChange={(e) =>
                              setSiteDraft((d) => (d ? { ...d, status: e.target.value as 'active' | 'paused' } : d))
                            }
                            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs"
                          >
                            <option value="active">Diffusion site : Active</option>
                            <option value="paused">Diffusion site : En pause</option>
                          </select>
                        )}
                      </div>

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSiteId(null);
                            setSiteDraft(null);
                          }}
                          className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
                        >
                          Annuler
                        </button>
                        <button
                          type="button"
                          disabled={savingSitePatch}
                          onClick={() => handleSaveSitePatch(s.id)}
                          className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                        >
                          {savingSitePatch ? 'Enregistrement…' : 'Enregistrer les préférences'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Placements & Live Ad Preview */}
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold flex items-center gap-2">
              <Code2 className="w-4 h-4 text-emerald-600" />
              Emplacements & Tag <span className="font-mono text-emerald-600">whatsads.js</span>
            </h3>
            {sites.length > 0 && (
              <button
                type="button"
                onClick={() => setShowAdvancedPlAdd((v) => !v)}
                className="text-[11px] font-bold text-emerald-600 cursor-pointer"
              >
                {showAdvancedPlAdd ? 'Masquer options IAB' : 'Options IAB, capping & thème'}
              </button>
            )}
          </div>

          {sites.length > 0 && (
            <form onSubmit={handleAddPlacement} className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={plForm.websiteId}
                  onChange={(e) => setPlForm((p) => ({ ...p, websiteId: e.target.value }))}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                >
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>{s.domain}</option>
                  ))}
                </select>
                <input
                  required
                  placeholder="Nom emplacement"
                  value={plForm.name}
                  onChange={(e) => setPlForm((p) => ({ ...p, name: e.target.value }))}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                />
                <select
                  value={plPresetId}
                  onChange={(e) => applyPreset(e.target.value)}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                >
                  {IAB_PLACEMENT_PRESETS.map((pr) => (
                    <option key={pr.id} value={pr.id}>{pr.label}</option>
                  ))}
                </select>
                <select
                  value={plForm.format}
                  onChange={(e) => setPlForm((p) => ({ ...p, format: e.target.value as Placement['format'] }))}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                >
                  <option value="banner">Bannière</option>
                  <option value="native">Native Ad</option>
                  <option value="in_feed">In-Feed article</option>
                  <option value="local_offer">Local Offer</option>
                  <option value="video">Vidéo</option>
                  <option value="interstitial">Interstitiel</option>
                </select>
                <select
                  value={plForm.dealType}
                  onChange={(e) => setPlForm((p) => ({ ...p, dealType: e.target.value as Placement['dealType'] }))}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                >
                  <option value="direct_deal">Direct Deal Express (prix fixe)</option>
                  <option value="sponsorship">Sponsorship exclusif</option>
                  <option value="open">Open Auction First-Price</option>
                </select>
                <select
                  value={plForm.allowedDevices}
                  onChange={(e) => setPlForm((p) => ({ ...p, allowedDevices: e.target.value as 'all' | 'mobile' | 'desktop' }))}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                >
                  <option value="all">Appareils : Tous (Mobile + Desktop)</option>
                  <option value="mobile">Mobile uniquement</option>
                  <option value="desktop">Desktop uniquement</option>
                </select>
                <input
                  type="number"
                  placeholder={`Floor CPM (${currency})`}
                  value={plForm.floorCpmMinor}
                  onChange={(e) => setPlForm((p) => ({ ...p, floorCpmMinor: e.target.value }))}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs tabular-nums"
                />
                <input
                  type="number"
                  placeholder={`Prix forfait Direct Deal (${currency})`}
                  value={plForm.directDealPriceMinor}
                  onChange={(e) => setPlForm((p) => ({ ...p, directDealPriceMinor: e.target.value }))}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs tabular-nums"
                />
              </div>

              {showAdvancedPlAdd && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-3 space-y-2.5">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <label className="text-[10px] font-semibold">
                      Largeur (px)
                      <input
                        type="number"
                        min={120}
                        max={1400}
                        value={plForm.width}
                        onChange={(e) => setPlForm((p) => ({ ...p, width: Number(e.target.value) }))}
                        className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs tabular-nums"
                      />
                    </label>
                    <label className="text-[10px] font-semibold">
                      Hauteur (px)
                      <input
                        type="number"
                        min={50}
                        max={900}
                        value={plForm.height}
                        onChange={(e) => setPlForm((p) => ({ ...p, height: Number(e.target.value) }))}
                        className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs tabular-nums"
                      />
                    </label>
                    <label className="text-[10px] font-semibold">
                      Cap / visiteur / j (0=illimité)
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={plForm.frequencyCapPerUserDay}
                        onChange={(e) => setPlForm((p) => ({ ...p, frequencyCapPerUserDay: Number(e.target.value) }))}
                        className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs tabular-nums"
                      />
                    </label>
                    <label className="text-[10px] font-semibold">
                      Thème visuel
                      <select
                        value={plForm.themeMode}
                        onChange={(e) => setPlForm((p) => ({ ...p, themeMode: e.target.value as 'auto' | 'light' | 'dark' }))}
                        className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs"
                      >
                        <option value="auto">Auto</option>
                        <option value="light">Clair</option>
                        <option value="dark">Sombre</option>
                      </select>
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={plForm.isResponsive}
                        onChange={(e) => setPlForm((p) => ({ ...p, isResponsive: e.target.checked }))}
                      />
                      100% Responsive
                    </label>
                    <select
                      value={plForm.autoplayPolicy}
                      onChange={(e) =>
                        setPlForm((p) => ({ ...p, autoplayPolicy: e.target.value as 'inherit' | AudioAutoplayPolicy }))
                      }
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs"
                    >
                      <option value="inherit">Autoplay : hériter du site</option>
                      <option value="muted_autoplay">Autoplay muet</option>
                      <option value="click_to_play">Clic requis</option>
                      <option value="sound_allowed">Son autorisé</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <div className="text-[10px] font-bold text-slate-500">
                      Restreindre les médias sur cet emplacement (vide = hérite du site) :
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {AD_MEDIA_TYPES.map((m) => {
                        const active = plForm.acceptedMediaTypes.includes(m.id);
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() =>
                              setPlForm((p) => ({
                                ...p,
                                acceptedMediaTypes: active
                                  ? p.acceptedMediaTypes.filter((x) => x !== m.id)
                                  : [...p.acceptedMediaTypes, m.id],
                              }))
                            }
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold border cursor-pointer ${
                              active
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'border-slate-300 dark:border-slate-700 text-slate-500'
                            }`}
                          >
                            {m.label.split(' ')[0]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-bold cursor-pointer">
                <Plus className="w-3.5 h-3.5" />
                Créer l’emplacement
              </button>
            </form>
          )}

          <div className="space-y-2">
            {placements.map((pl) => {
              const editingPl = editingPlacementId === pl.id && placementDraft !== null;
              return (
                <div key={pl.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold">
                        {pl.name} <span className="font-mono text-[10px] text-emerald-600">{pl.placementKey}</span>
                        {!pl.active && <span className="ml-1.5 text-[10px] text-amber-600">(En pause)</span>}
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {pl.format} · {pl.isResponsive ? 'Responsive' : `${pl.width}×${pl.height}`} · {pl.allowedDevices} · Floor {pl.floorCpmMinor} {pl.currency}
                        {pl.directDealPriceMinor > 0 ? ` · Pack ${pl.directDealPriceMinor.toLocaleString('fr-FR')} ${pl.currency}/${pl.directDealDurationDays}j` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button type="button" onClick={() => openEditPlacement(pl)} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold cursor-pointer">
                        <Pencil className="w-3 h-3" />
                        Modifier
                      </button>
                      <button type="button" onClick={() => handlePreview(pl.placementKey)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold cursor-pointer">
                        <Eye className="w-3 h-3" />
                        Preview
                      </button>
                      <button type="button" onClick={() => copyEmbed(pl.placementKey)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold cursor-pointer">
                        {copiedKey === pl.placementKey ? <CheckCircle2 className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {copiedKey === pl.placementKey ? 'Copié' : 'Code'}
                      </button>
                      <button type="button" onClick={() => handleDeletePlacement(pl.id)} className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {editingPl && placementDraft && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        <input
                          value={placementDraft.name}
                          onChange={(e) => setPlacementDraft((d) => (d ? { ...d, name: e.target.value } : d))}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-xs"
                        />
                        <select
                          value={placementDraft.allowedDevices}
                          onChange={(e) =>
                            setPlacementDraft((d) =>
                              d ? { ...d, allowedDevices: e.target.value as 'all' | 'mobile' | 'desktop' } : d
                            )
                          }
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-xs"
                        >
                          <option value="all">Tous appareils</option>
                          <option value="mobile">Mobile uniquement</option>
                          <option value="desktop">Desktop uniquement</option>
                        </select>
                        <select
                          value={placementDraft.themeMode}
                          onChange={(e) =>
                            setPlacementDraft((d) =>
                              d ? { ...d, themeMode: e.target.value as 'auto' | 'light' | 'dark' } : d
                            )
                          }
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-xs"
                        >
                          <option value="auto">Thème Auto</option>
                          <option value="light">Thème Clair</option>
                          <option value="dark">Thème Sombre</option>
                        </select>
                        <input
                          type="number"
                          min={100}
                          value={placementDraft.floorCpmMinor}
                          onChange={(e) => setPlacementDraft((d) => (d ? { ...d, floorCpmMinor: Number(e.target.value) } : d))}
                          placeholder="Floor CPM"
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-xs tabular-nums"
                        />
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={placementDraft.frequencyCapPerUserDay}
                          onChange={(e) =>
                            setPlacementDraft((d) => (d ? { ...d, frequencyCapPerUserDay: Number(e.target.value) } : d))
                          }
                          placeholder="Cap/j"
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-xs tabular-nums"
                        />
                        <label className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={placementDraft.active}
                            onChange={(e) => setPlacementDraft((d) => (d ? { ...d, active: e.target.checked } : d))}
                          />
                          Actif
                        </label>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {AD_MEDIA_TYPES.map((m) => {
                          const active = placementDraft.acceptedMediaTypes.includes(m.id);
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() =>
                                setPlacementDraft((d) =>
                                  d
                                    ? {
                                        ...d,
                                        acceptedMediaTypes: active
                                          ? d.acceptedMediaTypes.filter((x) => x !== m.id)
                                          : [...d.acceptedMediaTypes, m.id],
                                      }
                                    : d
                                )
                              }
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold border cursor-pointer ${
                                active
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'border-slate-300 dark:border-slate-700 text-slate-500'
                              }`}
                            >
                              {m.label.split(' ')[0]}
                            </button>
                          );
                        })}
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPlacementId(null);
                            setPlacementDraft(null);
                          }}
                          className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold cursor-pointer"
                        >
                          Fermer
                        </button>
                        <button
                          type="button"
                          disabled={savingPlacementPatch}
                          onClick={() => handleSavePlacementPatch(pl.id)}
                          className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold cursor-pointer disabled:opacity-60"
                        >
                          {savingPlacementPatch ? 'Sauvegarde…' : 'Sauvegarder'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {previewAd && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 dark:bg-emerald-950/20 dark:border-emerald-900 p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                  Live Ad Preview (non facturé · source : {previewAd.sourcePriority}
                  {previewAd.adCategory ? ` · ${getAdCategoryLabel(previewAd.adCategory)}` : ''})
                </div>
                <div className="inline-flex gap-1">
                  <button type="button" onClick={() => setPreviewDevice('desktop')} className={`p-1 rounded ${previewDevice === 'desktop' ? 'bg-emerald-600 text-white' : 'text-slate-500'} cursor-pointer`}><Monitor className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={() => setPreviewDevice('mobile')} className={`p-1 rounded ${previewDevice === 'mobile' ? 'bg-emerald-600 text-white' : 'text-slate-500'} cursor-pointer`}><Smartphone className="w-3.5 h-3.5" /></button>
                </div>
              </div>

              {previewAd.isCollapsed ? (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-4 text-center text-xs text-slate-500">
                  Emplacement masqué automatiquement (Fallback : aucune campagne compatible selon vos filtres de marque).
                </div>
              ) : (
                <div className={`mx-auto bg-white border border-slate-200 rounded-xl p-3 space-y-2 ${previewDevice === 'mobile' ? 'max-w-[320px]' : 'w-full'}`}>
                  {previewAd.creativeMediaType === 'video' && previewAd.videoUrl && (
                    <video
                      src={previewAd.videoUrl}
                      poster={previewAd.imageUrl || undefined}
                      controls
                      muted
                      className="w-full max-h-44 rounded-lg bg-slate-950 object-cover"
                    />
                  )}
                  {previewAd.creativeMediaType === 'audio' && previewAd.audioUrl && (
                    <div className="flex items-center gap-2 rounded-lg bg-slate-100 p-2">
                      <Volume2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <audio src={previewAd.audioUrl} controls className="w-full h-8" />
                    </div>
                  )}
                  <div className="flex items-center gap-3">
                    {previewAd.imageUrl && previewAd.creativeMediaType !== 'video' && (
                      <img src={previewAd.imageUrl} alt={previewAd.headline} width={56} height={56} className="w-14 h-14 rounded-lg object-cover shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-[10px] font-bold uppercase text-emerald-600 flex items-center gap-1">
                        {previewAd.creativeMediaType === 'video' && <Film className="w-3 h-3" />}
                        {previewAd.sponsorBadge}{previewAd.brandName ? ` · ${previewAd.brandName}` : ''}
                      </div>
                      <div className="text-xs font-extrabold text-slate-900 truncate">{previewAd.headline}</div>
                      <div className="text-[11px] text-slate-500 truncate">{previewAd.bodyText}</div>
                    </div>
                    <span className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold shrink-0">
                      {previewAd.ctaLabel}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
          {previewLoading && <div className="text-xs text-slate-500">Chargement de l’aperçu…</div>}

          {suggestions.some((sg) => sg.status === 'proposed') && (
            <div className="rounded-2xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/50 dark:bg-indigo-950/20 p-4 space-y-2.5">
              <div className="text-xs font-extrabold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-indigo-600" />
                Propositions d’Auto-Placement (validation requise — jamais auto-publiées)
              </div>
              {suggestions
                .filter((sg) => sg.status === 'proposed')
                .map((sg) => (
                  <div
                    key={sg.id}
                    className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-start justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold">
                        {sg.suggestedName}{' '}
                        <span className="font-mono text-[10px] text-slate-500">
                          ({sg.suggestedFormat} · {sg.width}×{sg.height})
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{sg.rationale}</div>
                      <div className="text-[10px] text-slate-400 mt-1">
                        Zone : {sg.domZone} · Risque UX : {sg.uxRiskLevel}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleDecideSuggestion(sg.id, 'accepted')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold cursor-pointer"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        Accepter
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDecideSuggestion(sg.id, 'rejected')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[10px] font-bold cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                        Refuser
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>

      {/* Booked Direct Deals & Sponsorships */}
      {deals.length > 0 && (
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h3 className="text-sm font-extrabold">Mes Direct Deals & Sponsorings réservés ({deals.length})</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-3">Campagne</th>
                  <th className="py-2 pr-3">Site / Emplacement</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3">Forfait</th>
                  <th className="py-2">Fin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {deals.map((d) => (
                  <tr key={d.id}>
                    <td className="py-2 pr-3 font-bold">{d.campaignTitle}</td>
                    <td className="py-2 pr-3 text-slate-500">{d.siteDomain} · {d.placementName}</td>
                    <td className="py-2 pr-3 font-mono text-[10px]">{d.dealType}</td>
                    <td className="py-2 pr-3 font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {d.priceMinor.toLocaleString('fr-FR')} {d.currency}
                    </td>
                    <td className="py-2 text-slate-500">{new Date(d.endsAt).toLocaleDateString('fr-FR')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Quality Analysis Result */}
      {analysisResult && (
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-600" />
              Audit Qualité Technique — {analysisResult.domain} ({analysisResult.analysisScore}/100)
            </h3>
            <button type="button" onClick={() => setAnalysisResult(null)} className="text-xs text-slate-400 cursor-pointer">
              Fermer
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {analysisResult.checks.map((c) => (
              <div key={c.key} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span>{c.label}</span>
                  <span className={c.ok ? 'text-emerald-600' : 'text-rose-600'}>{c.ok ? 'OK' : 'À corriger'}</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">{c.detail}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 8-Criteria Adaptive Share Transparency & Contestation */}
      {qualityBreakdown && (
        <div className="rounded-3xl border border-emerald-200 dark:border-emerald-900 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-emerald-600" />
                Transparence Score Qualité — {qualityBreakdown.domain} ({qualityBreakdown.qualityScore}/100)
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">{qualityBreakdown.explanation}</p>
            </div>
            <button type="button" onClick={() => setQualityBreakdown(null)} className="text-xs text-slate-400 cursor-pointer">
              Fermer
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-2.5">
              <div className="text-[10px] text-slate-500">Part actuelle / cible</div>
              <div className="font-extrabold">{qualityBreakdown.currentSharePct}% → {qualityBreakdown.projectedSharePct}%</div>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-2.5">
              <div className="text-[10px] text-slate-500">Confiance échantillon</div>
              <div className="font-extrabold">{qualityBreakdown.confidencePct}%</div>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-2.5">
              <div className="text-[10px] text-slate-500">Visibilité / CTR</div>
              <div className="font-extrabold">{qualityBreakdown.metrics.viewabilityPct}% / {qualityBreakdown.metrics.ctrPct}%</div>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-2.5">
              <div className="text-[10px] text-slate-500">eCPM observé</div>
              <div className="font-extrabold">{qualityBreakdown.metrics.ecpmMinor} {currency}</div>
            </div>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            {Object.entries(qualityBreakdown.breakdown).map(([k, val]) => (
              <div key={k} className="rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 text-[11px]">
                <div className="flex justify-between font-bold tabular-nums">
                  <span className="truncate">{CRITERIA_LABELS[k] || k}</span>
                  <span>{val}%</span>
                </div>
                <div className="text-[10px] text-slate-400">Pondération : {qualityBreakdown.weights[k] ?? 0}%</div>
              </div>
            ))}
          </div>
          <form onSubmit={handleSubmitContest} className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 p-3.5 space-y-2">
            <div className="text-xs font-extrabold">Contester ce score (révision humaine)</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                required
                minLength={15}
                placeholder="Motif précis de la contestation (min. 15 car.)"
                value={contestReason}
                onChange={(e) => setContestReason(e.target.value)}
                className="sm:col-span-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
              />
              <input
                placeholder="URL preuve (optionnel)"
                value={contestEvidence}
                onChange={(e) => setContestEvidence(e.target.value)}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={sendingContest}
              className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-[11px] font-bold cursor-pointer disabled:opacity-60"
            >
              {sendingContest ? 'Envoi…' : 'Soumettre la contestation'}
            </button>
          </form>
        </div>
      )}

      {/* User Digital Assets Registry */}
      <MyDigitalAssetsCard />
      </>
      )}
    </div>
  );
}
