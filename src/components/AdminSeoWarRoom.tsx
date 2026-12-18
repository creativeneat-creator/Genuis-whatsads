import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Activity,
  ArrowRight,
  Bot,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  ExternalLink,
  Eye,
  Gauge,
  Globe,
  HelpCircle,
  Image as ImageIcon,
  MapPin,
  Monitor,
  MousePointerClick,
  Plus,
  RefreshCw,
  Search,
  Send,
  Shield,
  Sliders,
  Smartphone,
  Sparkles,
  Trash2,
  TrendingUp,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  Wand2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime } from '../lib/formatters.ts';
import { refreshSiteConfig, setSiteConfigSnapshot, type PublicSiteConfig } from '../lib/siteConfig.ts';
import { PRIORITY_COUNTRIES } from '../lib/targetingCatalog.ts';

interface WarRoomKeyword {
  id: string;
  keyword: string;
  country_code: string;
  channel_type: string;
  language: string;
  source: string;
  search_volume_score: number;
  difficulty_score: number;
  opportunity_score: number;
  monthly_search_volume?: number | null;
  gsc_impressions_30d?: number;
  gsc_clicks_30d?: number;
  gsc_ctr?: number;
  gsc_position?: number | null;
  volume_source?: 'estimated' | 'search_console' | 'google_ads' | string;
  recommended_action?: string | null;
  status: string;
  linked_faq_id: string | null;
  last_checked_at: string;
}

interface GscAdminConfig {
  enabled: boolean;
  authMode: 'service_account' | 'oauth_refresh';
  siteUrl: string;
  serviceAccountEmail: string;
  serviceAccountKeyConfigured: boolean;
  oauthClientId: string;
  oauthClientSecretConfigured: boolean;
  oauthRefreshTokenConfigured: boolean;
  lastSyncAt: string | null;
  lastSyncSummary: {
    ok: boolean;
    syncedRows?: number;
    countriesCount?: number;
    siteUrl?: string;
    message?: string;
  } | null;
}

interface WarRoomCompetitor {
  id: string;
  domain: string;
  name: string;
  country_code: string;
  last_title: string | null;
  last_description: string | null;
  last_h1: string | null;
  last_response_ms: number;
  keyword_overlap_score: number;
  target_keywords_json: string;
  last_crawled_at: string | null;
  status: string;
}

interface WarRoomDecision {
  id: string;
  priority: 'high' | 'medium' | 'low';
  category: string;
  title: string;
  insight: string;
  recommendedAction: string;
  actionType?: string;
  actionLabel?: string;
  actionTargetId?: string;
}

interface WarRoomAuditCheck {
  key: string;
  label: string;
  ok: boolean;
  score: number;
  currentSummary?: string;
  currentValue?: string;
  issueDetail?: string;
  fixable?: boolean;
  minLength?: number;
  maxLength?: number;
  proposals?: Array<{ label: string; value: string; note: string }>;
}

interface WarRoomAudit {
  id: string;
  audit_date: string;
  overall_score: number;
  technical_score: number;
  speed_score: number;
  content_score: number;
  indexability_score: number;
  checks: WarRoomAuditCheck[];
  created_at: string;
}

interface ScannedSpeedAsset {
  id: string;
  sourceType: 'local_file' | 'media_asset';
  mediaType: 'image' | 'video';
  url: string;
  format: string;
  sizeKb: number;
  isHeavy: boolean;
  isInUseByConfig: boolean;
  storedInCloudflare: boolean;
  recommendation: string;
}

interface SpeedDiagnosticPayload {
  vitals7d: { avgLcpMs: number; avgInpMs: number; avgCls: number; avgTtfbMs: number };
  totalScannedAssets: number;
  heavyAssetsCount: number;
  heavyImagesCount?: number;
  heavyVideosCount?: number;
  heavyAssets: ScannedSpeedAsset[];
  topAssets: ScannedSpeedAsset[];
  lighterWebpCandidates: Array<{ url: string; format: string; sizeKb: number }>;
  swStatusNote: string;
  recommendations: string[];
}

interface FaqPreviewPayload {
  keywordId: string;
  keyword: string;
  countryCode: string;
  channelType: string;
  suggestedQuestion: string;
  suggestedAnswer: string;
  activeFaqCount: number;
  maxRecommendedFaqCount: number;
}

interface WarRoomResponse {
  keywords: WarRoomKeyword[];
  competitors: WarRoomCompetitor[];
  audits: WarRoomAudit[];
  liveChecks?: WarRoomAuditCheck[];
  autoPilotEnabled?: boolean;
  activeFaqCount?: number;
  botCrawls: Array<{
    id: string;
    bot_name: string;
    path: string;
    status_code: number;
    render_ms: number;
    created_at: string;
  }>;
  botStats: Array<{ botName: string; hits: number; lastSeen: string }>;
  ga4Snapshots: Array<{
    id: string;
    period_label: string;
    ga_sessions: number;
    ga_users: number;
    ga_pageviews: number;
    ga_conversions: number;
    ga_bounce_rate: number;
    genuis_sessions: number;
    genuis_pageviews: number;
    discrepancy_pct: number;
    created_at: string;
  }>;
  liveComparison: {
    ga4Configured: boolean;
    gaMeasurementId: string | null;
    gtmConfigured: boolean;
    hasSnapshot: boolean;
    snapshotAt?: string;
    genuisSessions7d: number;
    genuisPageviews7d: number;
    genuisConversions7d: number;
    avgDwellSeconds: number;
    avgScrollPercent: number;
    gaSessions?: number;
    gaUsers?: number;
    gaPageviews?: number;
    gaConversions?: number;
    gaBounceRate?: number;
    recoveredSessions?: number;
    trafficDiscrepancyPct?: number;
  };
  liveDecisions: WarRoomDecision[];
  vitals7d: { avgLcpMs: number; avgInpMs: number; avgCls: number; avgTtfbMs: number };
  showcaseCreators: Array<{
    id: string;
    publicName: string;
    publicSlug: string;
    countryCode: string;
    city: string | null;
    trustScore: number;
    showcaseViews: number;
    badgeEmbedCount: number;
    showcaseEnabled: number;
  }>;
  faqMisses: Array<{ query: string; count: number; lastAskedAt: string }>;
  topCities: Array<{ city: string; countryCode: string; hits: number; avgDwellSec: number | null }>;
  topServices: Array<{ serviceTag: string; hits: number; avgDwellSec: number | null; avgScrollPct: number | null }>;
  navigationFlows: Array<{ fromPath: string; toPath: string; transitions: number }>;
  visitorIntelligence?: VisitorIntelligencePayload;
  indexNowKey: string;
  programmaticPagesCount: number;
  channelsCatalog: Array<{ slug: string; channelType: string; label: string; shortLabel: string }>;
  gscConfig?: GscAdminConfig;
  googleTrends?: GoogleTrendItem[];
}

interface GoogleTrendItem {
  id: string;
  trendTopic: string;
  countryCode: string;
  category: string;
  channelType: string;
  velocityScore: number;
  trafficLabel: string;
  status: string;
  source: string;
  relatedQueries: string[];
  adAngleSuggestion: string;
  studioPromptSuggestion: string;
  linkedKeywordId: string | null;
  detectedAt: string;
}

interface GooglePageSpeedResult {
  checkedUrl: string;
  strategy: 'mobile' | 'desktop';
  source: 'google_pagespeed_api' | 'local_preflight_verifier';
  apiUsed: boolean;
  apiMessage?: string;
  scores: {
    performance: number;
    seo: number;
    accessibility: number;
    bestPractices: number;
  };
  metrics: {
    lcpMs: number;
    fcpMs: number;
    cls: number;
    tbtMs: number;
    ttfbMs: number;
    speedIndexMs: number;
  };
  preflightChecks: Array<{
    key: string;
    label: string;
    ok: boolean;
    detail: string;
  }>;
  checkedAt: string;
}

interface TrendBriefDraft {
  trendTopic: string;
  countryCode: string;
  channelType: string;
  campaignTitle: string;
  adAngle: string;
  studioPrompt: string;
  recommendedChannel: string;
}

interface VisitorPageDwellItem {
  pagePath: string;
  impressions: number;
  timeSec: number;
  maxScrollPct: number;
}

interface VisitorActionTimelineItem {
  id: string;
  timestamp: string;
  eventType: string;
  actionLabel: string;
  actionCategory: string;
  pagePath: string;
  durationSec: number;
  scrollDepth: number;
  target: string | null;
}

interface WarRoomVisitorProfile {
  visitorKey: string;
  displayLabel: string;
  userId: string | null;
  userEmail: string | null;
  userName: string | null;
  userRole: string | null;
  segment: 'new' | 'returning' | 'old_returning';
  ipAddress: string;
  ipAddresses: string[];
  countryCode: string;
  city: string;
  region: string;
  deviceType: string;
  osName: string;
  browserName: string;
  trafficSource: string;
  isGeniisOrigin?: boolean;
  referrerHost: string | null;
  utmSource: string | null;
  utmCampaign: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  sessionsCount: number;
  impressionsCount: number;
  actionsCount: number;
  totalTimeSec: number;
  avgTimePerPageSec: number;
  maxScrollPct: number;
  pagesVisited: VisitorPageDwellItem[];
  actionsTimeline: VisitorActionTimelineItem[];
  behaviorAnalysis: {
    primaryObjective: string;
    whatTheyReallyWant: string;
    probablePersona: string;
    intentTemperature: 'brulant' | 'chaud' | 'tiede' | 'froid';
    intentScore: number;
    detectedSignals: string[];
    frictionPoint: string | null;
    recommendedNextAction: string;
  };
}

interface VisitorIntelligencePayload {
  days: number;
  sinceIso: string;
  summary: {
    siteImpressions: number;
    publicImpressions: number;
    workspaceImpressions: number;
    gscImpressions30d: number;
    totalImpressions: number;
    uniqueVisitors: number;
    newVisitors: number;
    returningVisitors: number;
    oldVisitorsReturned: number;
    oldVisitorsHistoricalTotal: number;
    oldVisitorsInactive: number;
    totalSessions: number;
    uniqueIps: number;
    totalSiteTimeSec: number;
    avgSiteTimeSec: number;
    totalActionsCount: number;
    geniisVisitorsCount?: number;
    hotBuyersCount?: number;
  };
  pageMetrics: Array<{
    pagePath: string;
    impressions: number;
    uniqueVisitors: number;
    totalTimeSec: number;
    avgTimeSec: number;
    avgScrollPct: number;
    bounceRatePct: number;
  }>;
  actionMetrics: Array<{
    actionLabel: string;
    actionCategory: string;
    count: number;
    uniqueVisitors: number;
    totalTimeSec: number;
    avgTimeSec: number;
  }>;
  visitors: WarRoomVisitorProfile[];
  totalMatchedVisitors: number;
}

interface VisitorAiDeepAnalysisResult {
  visitorKey: string;
  model: string;
  deepObjective: string;
  hiddenMotivation: string;
  conversionBlockers: string[];
  recommendedCopyOrAction: string;
}

function formatDurationHuman(seconds: number): string {
  const s = Math.max(0, Math.round(seconds || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return `${m}m ${String(rem).padStart(2, '0')}s`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return `${h}h ${String(remM).padStart(2, '0')}m`;
}

interface AdminSeoWarRoomProps {
  onMessage: (msg: string | null) => void;
  onError: (err: string | null) => void;
  onNavigateSubTab?: (subTab: 'identity' | 'seo' | 'war_room' | 'analytics' | 'smtp_otp' | 'faq') => void;
  onSettingsUpdated?: () => void;
}

export function AdminSeoWarRoom({ onMessage, onError, onNavigateSubTab, onSettingsUpdated }: AdminSeoWarRoomProps) {
  const [data, setData] = useState<WarRoomResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningAudit, setRunningAudit] = useState(false);
  const [pingingIndexNow, setPingingIndexNow] = useState(false);
  const [togglingAutoPilot, setTogglingAutoPilot] = useState(false);

  // Audit check auto/manual fixer modal
  const [fixingCheck, setFixingCheck] = useState<WarRoomAuditCheck | null>(null);
  const [manualFixValue, setManualFixValue] = useState('');
  const [applyingFix, setApplyingFix] = useState(false);

  // LCP & Speed / Image & Video Compression modal
  const [speedDiag, setSpeedDiag] = useState<SpeedDiagnosticPayload | null>(null);
  const [loadingSpeedDiag, setLoadingSpeedDiag] = useState(false);
  const [mediaFilterType, setMediaFilterType] = useState<'all' | 'image' | 'video'>('all');
  const [compressingTargetId, setCompressingTargetId] = useState<string | null>(null);
  const [bulkCompressing, setBulkCompressing] = useState(false);
  const [manualMediaAsset, setManualMediaAsset] = useState<ScannedSpeedAsset | null>(null);
  const [manualImgQuality, setManualImgQuality] = useState(72);
  const [manualMaxWidth, setManualMaxWidth] = useState(1280);
  const [manualImgFormat, setManualImgFormat] = useState<'keep' | 'webp' | 'jpeg'>('keep');
  const [manualVideoCrf, setManualVideoCrf] = useState(27);
  const [manualVideoWidth, setManualVideoWidth] = useState(720);

  // FAQ Draft/Publish Preview modal
  const [faqPreview, setFaqPreview] = useState<FaqPreviewPayload | null>(null);
  const [faqDraftQuestion, setFaqDraftQuestion] = useState('');
  const [faqDraftAnswer, setFaqDraftAnswer] = useState('');
  const [loadingFaqPreview, setLoadingFaqPreview] = useState(false);
  const [savingFaqPreview, setSavingFaqPreview] = useState(false);

  // Keyword discovery form
  const [kwCountry, setKwCountry] = useState('BJ');
  const [kwChannel, setKwChannel] = useState('whatsapp_status');
  const [kwSeed, setKwSeed] = useState('');
  const [kwFilterCountry, setKwFilterCountry] = useState('ALL');
  const [kwFilterStatus, setKwFilterStatus] = useState<'active' | 'integrated' | 'covered' | 'ignored' | 'all'>('active');
  const [kwFilterQuery, setKwFilterQuery] = useState('');
  const [discoveringKw, setDiscoveringKw] = useState(false);
  const [convertingKwId, setConvertingKwId] = useState<string | null>(null);

  // Competitor form
  const [compDomain, setCompDomain] = useState('');
  const [compName, setCompName] = useState('');
  const [compCountry, setCompCountry] = useState('BJ');
  const [addingComp, setAddingComp] = useState(false);
  const [crawlingCompId, setCrawlingCompId] = useState<string | null>(null);

  // GA4 snapshot sync form
  const [gaPeriod, setGaPeriod] = useState<'7d' | '30d'>('7d');
  const [gaSessions, setGaSessions] = useState('');
  const [gaUsers, setGaUsers] = useState('');
  const [gaPageviews, setGaPageviews] = useState('');
  const [gaConversions, setGaConversions] = useState('');
  const [gaBounceRate, setGaBounceRate] = useState('');
  const [syncingGa4, setSyncingGa4] = useState(false);
  const ga4FormRef = useRef<HTMLDivElement | null>(null);
  const gaSessionsInputRef = useRef<HTMLInputElement | null>(null);

  // Google Search Console & Real Volume CSV Import Modals
  const [showGscModal, setShowGscModal] = useState(false);
  const [gscEnabled, setGscEnabled] = useState(true);
  const [gscAuthMode, setGscAuthMode] = useState<'service_account' | 'oauth_refresh'>('service_account');
  const [gscSiteUrl, setGscSiteUrl] = useState('');
  const [gscServiceAccountJson, setGscServiceAccountJson] = useState('');
  const [gscServiceAccountEmail, setGscServiceAccountEmail] = useState('');
  const [gscServiceAccountKey, setGscServiceAccountKey] = useState('');
  const [gscOauthClientId, setGscOauthClientId] = useState('');
  const [gscOauthClientSecret, setGscOauthClientSecret] = useState('');
  const [gscOauthRefreshToken, setGscOauthRefreshToken] = useState('');
  const [savingGsc, setSavingGsc] = useState(false);
  const [testingGsc, setTestingGsc] = useState(false);
  const [syncingGsc, setSyncingGsc] = useState(false);
  const [gscTestSites, setGscTestSites] = useState<Array<{ siteUrl: string; permissionLevel: string }>>([]);

  const [showCsvImportModal, setShowCsvImportModal] = useState(false);
  const [csvSourceType, setCsvSourceType] = useState<'google_ads' | 'search_console'>('google_ads');
  const [csvCountryCode, setCsvCountryCode] = useState('BJ');
  const [csvText, setCsvText] = useState('');
  const [importingCsv, setImportingCsv] = useState(false);

  // Visitor & Behavioral Intelligence state
  const [visitorIntel, setVisitorIntel] = useState<VisitorIntelligencePayload | null>(null);
  const [visitorDays, setVisitorDays] = useState<1 | 7 | 30 | 90>(30);
  const [visitorSegment, setVisitorSegment] = useState<'all' | 'new' | 'returning' | 'old_returning' | 'geniis' | 'hot_buyers'>('all');
  const [visitorSearch, setVisitorSearch] = useState('');
  const [visitorIncludeAdmins, setVisitorIncludeAdmins] = useState(true);
  const [loadingVisitors, setLoadingVisitors] = useState(false);
  const [selectedVisitorKey, setSelectedVisitorKey] = useState<string | null>(null);
  const [visitorSubView, setVisitorSubView] = useState<'users' | 'pages' | 'actions'>('users');
  const [aiDeepMap, setAiDeepMap] = useState<Record<string, VisitorAiDeepAnalysisResult>>({});
  const [loadingAiVisitorKey, setLoadingAiVisitorKey] = useState<string | null>(null);

  // Google PageSpeed Insights v5 Verifier state
  const [psiUrl, setPsiUrl] = useState(() => (typeof window !== 'undefined' ? window.location.origin : ''));
  const [psiStrategy, setPsiStrategy] = useState<'mobile' | 'desktop'>('mobile');
  const [runningPsi, setRunningPsi] = useState(false);
  const [psiResult, setPsiResult] = useState<GooglePageSpeedResult | null>(null);

  // Google Trends Domain Radar & Trend-to-Ad state
  const [trendCountry, setTrendCountry] = useState('BJ');
  const [syncingTrends, setSyncingTrends] = useState(false);
  const [actioningTrendId, setActioningTrendId] = useState<string | null>(null);
  const [trendBrief, setTrendBrief] = useState<TrendBriefDraft | null>(null);

  const hasLoadedRef = useRef(false);
  const onErrorRef = useRef(onError);
  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  const applyGscConfigToForm = useCallback((cfg?: GscAdminConfig) => {
    if (!cfg) return;
    setGscEnabled(cfg.enabled);
    setGscAuthMode(cfg.authMode);
    setGscSiteUrl(cfg.siteUrl || '');
    setGscServiceAccountEmail(cfg.serviceAccountEmail || '');
    setGscOauthClientId(cfg.oauthClientId || '');
  }, []);

  const loadVisitorIntelligence = useCallback(
    (opts?: {
      days?: 1 | 7 | 30 | 90;
      segment?: 'all' | 'new' | 'returning' | 'old_returning' | 'geniis' | 'hot_buyers';
      search?: string;
      includeAdmins?: boolean;
    }) => {
      const d = opts?.days ?? visitorDays;
      const seg = opts?.segment ?? visitorSegment;
      const q = opts?.search ?? visitorSearch;
      const incAdmins = opts?.includeAdmins ?? visitorIncludeAdmins;
      setLoadingVisitors(true);
      const sp = new URLSearchParams({
        days: String(d),
        segment: seg,
        search: q,
        includeAdmins: incAdmins ? 'true' : 'false',
      });
      apiRequest<VisitorIntelligencePayload>(`/api/v1/admin/seo/visitors?${sp.toString()}`)
        .then((intel) => {
          setVisitorIntel(intel);
          setSelectedVisitorKey((prev) => {
            if (prev && intel.visitors.some((v) => v.visitorKey === prev)) return prev;
            return intel.visitors[0]?.visitorKey || null;
          });
        })
        .catch((err: unknown) => {
          onErrorRef.current(err instanceof Error ? err.message : 'Erreur chargement analyse visiteurs.');
        })
        .finally(() => setLoadingVisitors(false));
    },
    [visitorDays, visitorSegment, visitorSearch, visitorIncludeAdmins]
  );

  const handleRunVisitorAiAnalysis = async (visitorKey: string) => {
    setLoadingAiVisitorKey(visitorKey);
    onError(null);
    try {
      const res = await apiRequest<VisitorAiDeepAnalysisResult>(
        `/api/v1/admin/seo/visitors/${encodeURIComponent(visitorKey)}/ai-analysis`,
        {
          method: 'POST',
          body: { days: visitorDays },
        }
      );
      setAiDeepMap((prev) => ({ ...prev, [visitorKey]: res }));
      onMessage(`Analyse IA approfondie (${res.model}) générée pour ce visiteur.`);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Analyse IA indisponible.');
    } finally {
      setLoadingAiVisitorKey(null);
    }
  };

  const loadWarRoom = useCallback(
    (silent = false) => {
      if (!silent && !hasLoadedRef.current) setLoading(true);
      apiRequest<WarRoomResponse>(`/api/v1/admin/seo/war-room?days=${visitorDays}&includeAdmins=${visitorIncludeAdmins ? 'true' : 'false'}`)
        .then((res) => {
          const isFirst = !hasLoadedRef.current;
          hasLoadedRef.current = true;
          setData(res);
          if (res.visitorIntelligence && visitorSegment === 'all' && !visitorSearch.trim()) {
            setVisitorIntel(res.visitorIntelligence);
            setSelectedVisitorKey((prev) => {
              if (prev && res.visitorIntelligence?.visitors.some((v) => v.visitorKey === prev)) return prev;
              return res.visitorIntelligence?.visitors[0]?.visitorKey || null;
            });
          }
          if (isFirst && res.gscConfig) {
            applyGscConfigToForm(res.gscConfig);
          }
        })
        .catch((err: unknown) => {
          onErrorRef.current(err instanceof Error ? err.message : 'Impossible de charger la War Room SEO.');
        })
        .finally(() => {
          setLoading(false);
        });
    },
    [applyGscConfigToForm, visitorDays, visitorIncludeAdmins, visitorSegment, visitorSearch]
  );

  useEffect(() => {
    loadWarRoom(false);
  }, [loadWarRoom]);

  const handleRunAudit = async () => {
    setRunningAudit(true);
    onError(null);
    try {
      await apiRequest('/api/v1/admin/seo/audit/run', { method: 'POST', body: {} });
      onMessage('Audit SEO complet & comparatif GA4 actualisés avec succès.');
      loadWarRoom(true);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Erreur lors de l’audit SEO.');
    } finally {
      setRunningAudit(false);
    }
  };

  const handlePingIndexNow = async () => {
    setPingingIndexNow(true);
    onError(null);
    try {
      const res = await apiRequest<{ ok: boolean; submittedUrlsCount: number; message?: string }>(
        '/api/v1/admin/seo/indexnow',
        { method: 'POST', body: {} }
      );
      onMessage(res.message || `Ping IndexNow envoyé (${res.submittedUrlsCount} URLs prioritaires).`);
      loadWarRoom(true);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Échec du ping IndexNow.');
    } finally {
      setPingingIndexNow(false);
    }
  };

  const handleRunPageSpeedCheck = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    setRunningPsi(true);
    onError(null);
    try {
      const res = await apiRequest<GooglePageSpeedResult>('/api/v1/admin/seo/pagespeed/check', {
        method: 'POST',
        body: { url: psiUrl.trim() || undefined, strategy: psiStrategy },
      });
      setPsiResult(res);
      onMessage(
        res.apiUsed
          ? `Audit Google PageSpeed (${res.strategy}) terminé : Performance ${res.scores.performance}/100 · SEO ${res.scores.seo}/100.`
          : `Vérification technique HTTP/Schema.org (${res.strategy}) exécutée : SEO ${res.scores.seo}/100.`
      );
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Impossible de lancer l’analyse Google PageSpeed.');
    } finally {
      setRunningPsi(false);
    }
  };

  const handleSyncGoogleTrends = async () => {
    setSyncingTrends(true);
    onError(null);
    try {
      const res = await apiRequest<{
        countryCode: string;
        syncedCount: number;
        rssCount: number;
        suggestCount: number;
        trends: GoogleTrendItem[];
      }>('/api/v1/admin/seo/trends/sync', {
        method: 'POST',
        body: { countryCode: trendCountry },
      });
      setData((prev) => {
        if (!prev) return prev;
        const others = (prev.googleTrends || []).filter((t) => t.countryCode !== res.countryCode);
        return { ...prev, googleTrends: [...res.trends, ...others] };
      });
      onMessage(
        `Google Trends synchronisé pour ${res.countryCode} : ${res.syncedCount} tendance(s) métier retenue(s).`
      );
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Erreur lors de la synchronisation Google Trends.');
    } finally {
      setSyncingTrends(false);
    }
  };

  const handleTrendAction = async (
    trendId: string,
    action: 'inject_seo' | 'create_faq' | 'generate_brief'
  ) => {
    setActioningTrendId(trendId);
    onError(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        action: string;
        message?: string;
        question?: string;
        trendTopic?: string;
        countryCode?: string;
        channelType?: string;
        campaignTitle?: string;
        adAngle?: string;
        studioPrompt?: string;
        recommendedChannel?: string;
      }>(`/api/v1/admin/seo/trends/${trendId}/action`, {
        method: 'POST',
        body: { action },
      });
      if (action === 'generate_brief' && res.campaignTitle) {
        setTrendBrief({
          trendTopic: res.trendTopic || '',
          countryCode: res.countryCode || trendCountry,
          channelType: res.channelType || 'whatsapp_status',
          campaignTitle: res.campaignTitle,
          adAngle: res.adAngle || '',
          studioPrompt: res.studioPrompt || '',
          recommendedChannel: res.recommendedChannel || 'whatsapp_status',
        });
      } else {
        onMessage(
          res.message ||
            (res.question ? `FAQ SEO publiée depuis Google Trends : « ${res.question} »` : 'Tendance traitée.')
        );
        void refreshSiteConfig(true);
        onSettingsUpdated?.();
        loadWarRoom(true);
      }
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Action impossible sur cette tendance.');
    } finally {
      setActioningTrendId(null);
    }
  };

  const handleDiscoverKeywords = async (e: FormEvent) => {
    e.preventDefault();
    setDiscoveringKw(true);
    onError(null);
    try {
      const res = await apiRequest<{ discovered: number; filteredOut?: number }>(
        '/api/v1/admin/seo/keywords/discover',
        {
          method: 'POST',
          body: { countryCode: kwCountry, channelType: kwChannel, seed: kwSeed.trim() || undefined },
        }
      );
      const filteredSuffix = res.filteredOut ? ` (${res.filteredOut} hors-sujet ou autres pays écartés)` : '';
      onMessage(`${res.discovered} mots-clés pertinents retenus et scorés pour ${kwCountry}${filteredSuffix}.`);
      setKwSeed('');
      loadWarRoom(true);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Erreur lors de la découverte de mots-clés.');
    } finally {
      setDiscoveringKw(false);
    }
  };

  const handleOpenGscModal = () => {
    if (data?.gscConfig) applyGscConfigToForm(data.gscConfig);
    setGscServiceAccountJson('');
    setGscServiceAccountKey('');
    setGscOauthClientSecret('');
    setGscOauthRefreshToken('');
    setShowGscModal(true);
  };

  const handleSaveGscConfig = async (e: FormEvent, clearCredentials = false) => {
    e.preventDefault();
    setSavingGsc(true);
    onError(null);
    try {
      const res = await apiRequest<{ ok: boolean; config: GscAdminConfig }>('/api/v1/admin/seo/search-console', {
        method: 'PUT',
        body: clearCredentials
          ? { clearCredentials: true }
          : {
              enabled: gscEnabled,
              authMode: gscAuthMode,
              siteUrl: gscSiteUrl.trim(),
              serviceAccountJson: gscServiceAccountJson.trim() || undefined,
              serviceAccountEmail: gscServiceAccountEmail.trim(),
              serviceAccountPrivateKey: gscServiceAccountKey.trim() || undefined,
              oauthClientId: gscOauthClientId.trim(),
              oauthClientSecret: gscOauthClientSecret.trim() || undefined,
              oauthRefreshToken: gscOauthRefreshToken.trim() || undefined,
            },
      });
      applyGscConfigToForm(res.config);
      setGscServiceAccountJson('');
      setGscServiceAccountKey('');
      setGscOauthClientSecret('');
      setGscOauthRefreshToken('');
      setData((prev) => (prev ? { ...prev, gscConfig: res.config } : prev));
      onMessage(
        clearCredentials
          ? 'Identifiants Google Search Console effacés.'
          : 'Configuration Google Search Console enregistrée et chiffrée côté serveur.'
      );
      loadWarRoom(true);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Impossible d’enregistrer la configuration Search Console.');
    } finally {
      setSavingGsc(false);
    }
  };

  const handleTestGscConnection = async () => {
    setTestingGsc(true);
    onError(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        sites: Array<{ siteUrl: string; permissionLevel: string }>;
        configuredSiteUrl: string;
      }>('/api/v1/admin/seo/search-console/test', { method: 'POST', body: {} });
      setGscTestSites(res.sites || []);
      if (!gscSiteUrl && res.configuredSiteUrl) {
        setGscSiteUrl(res.configuredSiteUrl);
      }
      onMessage(
        res.sites.length > 0
          ? `Connexion Search Console réussie (${res.sites.length} propriété(s) détectée(s)).`
          : 'Jeton Google valide, mais aucune propriété Search Console n’est associée à ce compte.'
      );
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Échec du test de connexion Google Search Console.');
    } finally {
      setTestingGsc(false);
    }
  };

  const handleSyncGscData = async (days = 30) => {
    setSyncingGsc(true);
    onError(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        siteUrl: string;
        syncedRows: number;
        countriesCount: number;
        config: GscAdminConfig;
      }>('/api/v1/admin/seo/search-console/sync', {
        method: 'POST',
        body: { days, siteUrl: gscSiteUrl.trim() || undefined },
      });
      setData((prev) => (prev ? { ...prev, gscConfig: res.config } : prev));
      onMessage(
        `Google Search Console synchronisé : ${res.syncedRows} requête(s) réelle(s) importée(s) sur ${res.countriesCount} pays.`
      );
      loadWarRoom(true);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Échec de synchronisation Google Search Console.');
    } finally {
      setSyncingGsc(false);
    }
  };

  const handleImportExternalMetrics = async (e: FormEvent) => {
    e.preventDefault();
    setImportingCsv(true);
    onError(null);
    try {
      const res = await apiRequest<{ importedCount: number; sourceType: 'google_ads' | 'search_console' }>(
        '/api/v1/admin/seo/keywords/import-metrics',
        {
          method: 'POST',
          body: {
            sourceType: csvSourceType,
            defaultCountryCode: csvCountryCode,
            csvText,
          },
        }
      );
      onMessage(
        `${res.importedCount} mot(s)-clé(s) enrichi(s) avec les volumes réels (${
          res.sourceType === 'google_ads' ? 'Google Ads' : 'Search Console CSV'
        }).`
      );
      setCsvText('');
      setShowCsvImportModal(false);
      loadWarRoom(true);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Impossible d’importer le fichier CSV.');
    } finally {
      setImportingCsv(false);
    }
  };

  const handleOpenFixCheck = (check: WarRoomAuditCheck) => {
    setFixingCheck(check);
    setManualFixValue(check.currentValue || check.proposals?.[0]?.value || '');
  };

  const handleApplyAuditFix = async (mode: 'auto' | 'manual', proposalIndex = 0) => {
    if (!fixingCheck) return;
    setApplyingFix(true);
    onError(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        checkKey: string;
        mode: string;
        appliedValue: string;
        audit?: WarRoomAudit;
        liveChecks?: WarRoomAuditCheck[];
        liveDecisions?: WarRoomDecision[];
        publicConfig?: Partial<PublicSiteConfig>;
      }>('/api/v1/admin/seo/audit/apply-fix', {
        method: 'POST',
        body: {
          checkKey: fixingCheck.key,
          mode,
          proposalIndex,
          customValue: mode === 'manual' ? manualFixValue : undefined,
        },
      });

      // Immediate in-memory update from server response so check and decision update without extra reload
      if (res?.liveChecks || res?.liveDecisions || res?.audit) {
        setData((prev) => {
          if (!prev) return prev;
          const normalizedAudit = res.audit
            ? {
                ...res.audit,
                checks: Array.isArray(res.audit.checks)
                  ? res.audit.checks
                  : res.liveChecks || prev.audits?.[0]?.checks || [],
              }
            : undefined;
          const nextAudits = normalizedAudit
            ? [normalizedAudit, ...prev.audits.filter((a) => a.id !== normalizedAudit.id && a.audit_date !== normalizedAudit.audit_date)]
            : prev.audits;
          return {
            ...prev,
            audits: nextAudits,
            liveChecks: res.liveChecks || prev.liveChecks,
            liveDecisions: res.liveDecisions || prev.liveDecisions,
          };
        });
      }

      if (res?.publicConfig) {
        setSiteConfigSnapshot(res.publicConfig);
      }
      void refreshSiteConfig(true);
      onSettingsUpdated?.();
      onMessage(
        mode === 'auto'
          ? `Correction automatique appliquée pour « ${fixingCheck.label} » et verrouillée en base.`
          : `Correction manuelle enregistrée pour « ${fixingCheck.label} » et verrouillée en base.`
      );
      setFixingCheck(null);
      if (!res?.liveChecks || !res?.liveDecisions || !res?.audit) {
        loadWarRoom(true);
      }
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Impossible d’appliquer la correction.');
    } finally {
      setApplyingFix(false);
    }
  };

  const handleToggleAutoPilot = async (enabled: boolean) => {
    setTogglingAutoPilot(true);
    onError(null);
    try {
      await apiRequest('/api/v1/admin/seo/auto-pilot', { method: 'POST', body: { enabled } });
      onMessage(
        enabled
          ? 'Auto-pilote activé : les écarts SEO mineurs seront corrigés automatiquement lors des audits.'
          : 'Auto-pilote désactivé : le système vous proposera toujours les corrections avant application.'
      );
      loadWarRoom(true);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Impossible de modifier le mode auto-pilote.');
    } finally {
      setTogglingAutoPilot(false);
    }
  };

  const handleOpenSpeedDiagnostic = async () => {
    setLoadingSpeedDiag(true);
    onError(null);
    try {
      const diag = await apiRequest<SpeedDiagnosticPayload>('/api/v1/admin/seo/speed-diagnostic');
      setSpeedDiag(diag);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Impossible d’analyser la vitesse LCP et les médias.');
    } finally {
      setLoadingSpeedDiag(false);
    }
  };

  const handleOpenManualMediaConfig = (asset: ScannedSpeedAsset) => {
    setManualMediaAsset(asset);
    if (asset.mediaType === 'video') {
      setManualVideoCrf(27);
      setManualVideoWidth(720);
    } else {
      setManualImgQuality(72);
      setManualMaxWidth(1280);
      setManualImgFormat(asset.url.startsWith('/src/assets/images/') ? 'keep' : 'webp');
    }
  };

  const handleCompressSingleMedia = async (asset: ScannedSpeedAsset, mode: 'auto' | 'manual') => {
    setCompressingTargetId(asset.id);
    onError(null);
    try {
      const body =
        mode === 'auto'
          ? { sourceType: asset.sourceType, target: asset.id, mode: 'auto' }
          : asset.mediaType === 'video'
          ? {
              sourceType: asset.sourceType,
              target: asset.id,
              mode: 'manual',
              crf: manualVideoCrf,
              maxWidth: manualVideoWidth,
            }
          : {
              sourceType: asset.sourceType,
              target: asset.id,
              mode: 'manual',
              quality: manualImgQuality,
              maxWidth: manualMaxWidth,
              targetFormat: manualImgFormat,
            };

      const res = await apiRequest<{
        ok: boolean;
        mediaType: 'image' | 'video';
        originalKb: number;
        compressedKb: number;
        savedPercent: number;
        compressed: boolean;
        newFormat: string;
      }>('/api/v1/admin/seo/media/compress', { method: 'POST', body });

      if (res.compressed && res.compressedKb < res.originalKb) {
        onMessage(
          `Média ${res.mediaType === 'video' ? 'vidéo' : 'image'} compressé (${mode === 'auto' ? 'Auto' : 'Manuel'}) : ${res.originalKb} Ko → ${res.compressedKb} Ko (-${res.savedPercent}%, ${res.newFormat}).`
        );
      } else {
        onMessage(
          `Média déjà au poids optimal (${res.compressedKb} Ko, ${res.newFormat}). Essayez une qualité ou résolution plus basse en mode Manuel si besoin.`
        );
      }

      if (mode === 'manual') setManualMediaAsset(null);
      await refreshSiteConfig(true);
      const diag = await apiRequest<SpeedDiagnosticPayload>('/api/v1/admin/seo/speed-diagnostic');
      setSpeedDiag(diag);
      loadWarRoom(true);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Erreur lors de la compression du média.');
    } finally {
      setCompressingTargetId(null);
    }
  };

  const handleCompressAllHeavyMedia = async () => {
    setBulkCompressing(true);
    onError(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        scannedHeavyCount: number;
        optimizedCount: number;
        totalSavedKb: number;
      }>('/api/v1/admin/seo/media/compress', {
        method: 'POST',
        body: { compressAllHeavy: true },
      });
      onMessage(
        `${res.optimizedCount}/${res.scannedHeavyCount} média(s) lourd(s) optimisé(s) automatiquement (-${res.totalSavedKb} Ko économisés au total).`
      );
      await refreshSiteConfig(true);
      const diag = await apiRequest<SpeedDiagnosticPayload>('/api/v1/admin/seo/speed-diagnostic');
      setSpeedDiag(diag);
      loadWarRoom(true);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Impossible d’exécuter la compression globale.');
    } finally {
      setBulkCompressing(false);
    }
  };

  const handleOpenFaqPreview = async (keywordId: string) => {
    setLoadingFaqPreview(true);
    setConvertingKwId(keywordId);
    onError(null);
    try {
      const prev = await apiRequest<FaqPreviewPayload>(`/api/v1/admin/seo/keywords/${keywordId}/preview-faq`);
      setFaqPreview(prev);
      setFaqDraftQuestion(prev.suggestedQuestion);
      setFaqDraftAnswer(prev.suggestedAnswer);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Impossible de préparer l’aperçu FAQ.');
    } finally {
      setLoadingFaqPreview(false);
      setConvertingKwId(null);
    }
  };

  const handleConfirmFaqFromPreview = async (publishImmediately: boolean) => {
    if (!faqPreview) return;
    setSavingFaqPreview(true);
    onError(null);
    try {
      const res = await apiRequest<{ faqId: string; question: string; published: boolean }>(
        `/api/v1/admin/seo/keywords/${faqPreview.keywordId}/create-faq`,
        {
          method: 'POST',
          body: {
            question: faqDraftQuestion.trim(),
            answer: faqDraftAnswer.trim(),
            publishImmediately,
          },
        }
      );
      onMessage(
        res.published
          ? `FAQ SEO publiée en direct : « ${res.question} »`
          : `Brouillon FAQ enregistré (non visible publiquement tant qu'il reste inactif) : « ${res.question} »`
      );
      setFaqPreview(null);
      void refreshSiteConfig(true);
      onSettingsUpdated?.();
      loadWarRoom(true);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Impossible d’enregistrer la FAQ SEO.');
    } finally {
      setSavingFaqPreview(false);
    }
  };

  const handleIntegrateKeyword = async (
    keywordId: string,
    target: 'local_page' | 'global_seo' | 'genuis_focus' | 'ignore'
  ) => {
    setConvertingKwId(keywordId);
    onError(null);
    try {
      const res = await apiRequest<{ message: string }>(`/api/v1/admin/seo/keywords/${keywordId}/integrate`, {
        method: 'POST',
        body: { target },
      });
      await refreshSiteConfig(true);
      onSettingsUpdated?.();
      onMessage(res.message);
      loadWarRoom(true);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Impossible d’intégrer ce mot-clé.');
    } finally {
      setConvertingKwId(null);
    }
  };

  const handleCopyTopKeywords = async () => {
    const list = filteredKeywords.slice(0, 20).map((k) => k.keyword).join(', ');
    if (!list) return;
    try {
      await navigator.clipboard.writeText(list);
      onMessage(`${Math.min(20, filteredKeywords.length)} mots-clés copiés dans le presse-papiers.`);
    } catch {
      onError('Copie automatique bloquée par le navigateur.');
    }
  };

  const handleAddCompetitor = async (e: FormEvent) => {
    e.preventDefault();
    if (!compDomain.trim()) return;
    setAddingComp(true);
    onError(null);
    try {
      await apiRequest('/api/v1/admin/seo/competitors', {
        method: 'POST',
        body: {
          domain: compDomain.trim(),
          name: compName.trim() || compDomain.trim(),
          countryCode: compCountry,
        },
      });
      onMessage('Concurrent ajouté et analysé en direct.');
      setCompDomain('');
      setCompName('');
      loadWarRoom(true);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Domaine concurrent invalide ou inaccessible.');
    } finally {
      setAddingComp(false);
    }
  };

  const handleCrawlCompetitor = async (id: string) => {
    setCrawlingCompId(id);
    onError(null);
    try {
      await apiRequest(`/api/v1/admin/seo/competitors/${id}/crawl`, { method: 'POST', body: {} });
      onMessage('Analyse concurrentielle mise à jour.');
      loadWarRoom(true);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Impossible d’analyser ce concurrent.');
    } finally {
      setCrawlingCompId(null);
    }
  };

  const handleDeleteCompetitor = async (id: string) => {
    onError(null);
    try {
      await apiRequest(`/api/v1/admin/seo/competitors/${id}`, { method: 'DELETE' });
      onMessage('Concurrent retiré de la veille.');
      loadWarRoom(true);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Erreur suppression concurrent.');
    }
  };

  const handleSaveGa4Snapshot = async (e: FormEvent) => {
    e.preventDefault();
    setSyncingGa4(true);
    onError(null);
    try {
      await apiRequest('/api/v1/admin/seo/ga4-snapshot', {
        method: 'POST',
        body: {
          periodLabel: gaPeriod,
          gaSessions: Number(gaSessions || 0),
          gaUsers: Number(gaUsers || 0),
          gaPageviews: Number(gaPageviews || 0),
          gaConversions: Number(gaConversions || 0),
          gaBounceRate: Number(gaBounceRate || 0),
        },
      });
      onMessage('Relevé GA4 croisé avec Genuis Analytics et décisions automatiques recalculées.');
      loadWarRoom(true);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Erreur lors du croisement GA4.');
    } finally {
      setSyncingGa4(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-xs text-slate-500">
        Chargement de la War Room Genuis SEO &amp; Audit Automatique...
      </div>
    );
  }

  const latestAudit = data?.audits?.[0];
  const displayChecks = data?.liveChecks?.length ? data.liveChecks : latestAudit?.checks || [];

  const filteredKeywords = (data?.keywords || []).filter((kw) => {
    if (kwFilterCountry !== 'ALL' && kw.country_code !== kwFilterCountry) return false;
    if (kwFilterStatus === 'active' && !['opportunity', 'gap_urgent'].includes(kw.status)) return false;
    if (
      kwFilterStatus === 'integrated' &&
      !['integrated_local', 'integrated_meta', 'integrated_focus'].includes(kw.status)
    )
      return false;
    if (kwFilterStatus === 'covered' && !['covered', 'faq_draft'].includes(kw.status)) return false;
    if (kwFilterStatus === 'ignored' && kw.status !== 'ignored') return false;
    if (kwFilterQuery.trim()) {
      const q = kwFilterQuery.toLowerCase();
      if (!kw.keyword.toLowerCase().includes(q) && !kw.channel_type.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const kwCountries = Array.from(new Set((data?.keywords || []).map((k) => k.country_code))).sort();

  const handleDecisionAction = (dec: WarRoomDecision) => {
    switch (dec.actionType) {
      case 'create_faq_keyword':
        if (dec.actionTargetId) void handleOpenFaqPreview(dec.actionTargetId);
        break;
      case 'ping_indexnow':
        void handlePingIndexNow();
        break;
      case 'open_ga4_import':
        ga4FormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => gaSessionsInputRef.current?.focus(), 300);
        break;
      case 'open_gsc_config':
        handleOpenGscModal();
        break;
      case 'open_analytics_tab':
        onNavigateSubTab?.('analytics');
        break;
      case 'diagnose_lcp':
        void handleOpenSpeedDiagnostic();
        break;
      case 'fix_seo_check': {
        const target =
          displayChecks.find((c) => c.key === dec.actionTargetId) ||
          displayChecks.find((c) => !c.ok && c.fixable) ||
          displayChecks.find((c) => c.fixable);
        if (target) handleOpenFixCheck(target);
        else onNavigateSubTab?.('seo');
        break;
      }
      default:
        break;
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Daily Auto-Doctor SEO */}
      <section className="bg-slate-900 text-white rounded-2xl border border-slate-800 p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles className="w-5 h-5 text-emerald-400" />
              <h3 className="text-base font-extrabold">
                Genuis SEO War Room — Souveraineté, Audit Quotidien &amp; Croisement GA4
              </h3>
            </div>
            <p className="text-xs text-slate-300">
              {data?.programmaticPagesCount ?? 105} pages locales géo×canal indexables · SSR bots actifs · Vos réglages SEO enregistrés sont verrouillés contre toute réinitialisation au démarrage
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="h-9 px-3 rounded-xl border border-slate-700 bg-slate-800/90 text-xs font-semibold text-slate-200 inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                disabled={togglingAutoPilot}
                checked={Boolean(data?.autoPilotEnabled)}
                onChange={(e) => void handleToggleAutoPilot(e.target.checked)}
                className="rounded text-emerald-500"
              />
              <span>Auto-pilote écarts mineurs</span>
            </label>
            <button
              type="button"
              disabled={loadingSpeedDiag}
              onClick={() => void handleOpenSpeedDiagnostic()}
              className="h-9 px-3 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs font-bold inline-flex items-center gap-1.5"
            >
              <ImageIcon className="w-3.5 h-3.5 text-amber-400" />
              {loadingSpeedDiag ? 'Scan...' : 'Images, Vidéos & LCP'}
            </button>
            <button
              type="button"
              disabled={pingingIndexNow}
              onClick={handlePingIndexNow}
              className="h-9 px-3.5 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5 text-emerald-400" />
              {pingingIndexNow ? 'Ping...' : 'Ping IndexNow'}
            </button>
            <button
              type="button"
              disabled={runningAudit}
              onClick={handleRunAudit}
              className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${runningAudit ? 'animate-spin' : ''}`} />
              {runningAudit ? 'Audit...' : 'Lancer audit complet'}
            </button>
          </div>
        </div>

        {/* Scores + Core Web Vitals Strip */}
        {(() => {
          const speedScoreVal = latestAudit?.speed_score ?? 92;
          const lcpVal = data?.vitals7d.avgLcpMs || 0;
          const inpVal = data?.vitals7d.avgInpMs || 0;
          const clsVal = data?.vitals7d.avgCls ?? 0;
          const ttfbVal = data?.vitals7d.avgTtfbMs || 0;
          const speedCls =
            speedScoreVal >= 90 ? 'text-emerald-400' : speedScoreVal >= 60 ? 'text-amber-300' : 'text-rose-400';
          const lcpCls =
            !lcpVal ? 'text-slate-300' : lcpVal <= 2500 ? 'text-emerald-300' : lcpVal <= 4000 ? 'text-amber-300' : 'text-rose-400';
          const inpCls =
            !inpVal ? 'text-slate-300' : inpVal <= 200 ? 'text-emerald-300' : inpVal <= 500 ? 'text-amber-300' : 'text-rose-400';
          const clsColor =
            clsVal <= 0.1 ? 'text-emerald-300' : clsVal <= 0.25 ? 'text-amber-300' : 'text-rose-400';
          const ttfbCls =
            !ttfbVal ? 'text-slate-300' : ttfbVal <= 800 ? 'text-emerald-300' : ttfbVal <= 1800 ? 'text-amber-300' : 'text-rose-400';
          return (
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-slate-800/80 border border-slate-700/80">
                <div className="text-slate-400">Score Global</div>
                <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-400 mt-0.5">
                  {latestAudit?.overall_score ?? 90}/100
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-800/80 border border-slate-700/80">
                <div className="text-slate-400">Technique</div>
                <div className="text-xl font-extrabold font-mono tabular-nums text-white mt-0.5">
                  {latestAudit?.technical_score ?? 100}/100
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-800/80 border border-slate-700/80">
                <div className="text-slate-400">Vitesse</div>
                <div className={`text-xl font-extrabold font-mono tabular-nums mt-0.5 ${speedCls}`}>
                  {speedScoreVal}/100
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-800/80 border border-slate-700/80">
                <div className="text-slate-400">Indexabilité</div>
                <div className="text-xl font-extrabold font-mono tabular-nums text-white mt-0.5">
                  {latestAudit?.indexability_score ?? 95}/100
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-800/50 border border-slate-700/60">
                <div className="text-slate-400">LCP moyen</div>
                <div className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${lcpCls}`}>
                  {lcpVal ? `${lcpVal} ms` : '—'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-800/50 border border-slate-700/60">
                <div className="text-slate-400">INP moyen</div>
                <div className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${inpCls}`}>
                  {inpVal ? `${inpVal} ms` : '—'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-800/50 border border-slate-700/60">
                <div className="text-slate-400">CLS</div>
                <div className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${clsColor}`}>
                  {clsVal}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-800/50 border border-slate-700/60">
                <div className="text-slate-400">TTFB moyen</div>
                <div className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${ttfbCls}`}>
                  {ttfbVal ? `${ttfbVal} ms` : '—'}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Technical Audit Checklist with Interactive Auto/Manual Corrector */}
        {displayChecks.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
            {displayChecks.map((c) => (
              <div
                key={c.key}
                className={`px-3 py-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                  c.ok
                    ? 'bg-slate-800/60 border-slate-700/70'
                    : 'bg-amber-950/40 border-amber-500/50'
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate text-slate-100 font-semibold">{c.label}</div>
                  {c.currentSummary && (
                    <div className={`text-[10px] font-mono ${c.ok ? 'text-slate-400' : 'text-amber-300'}`}>
                      {c.currentSummary}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {c.fixable && !c.ok && (
                    <button
                      type="button"
                      onClick={() => handleOpenFixCheck(c)}
                      className="px-2 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] font-extrabold inline-flex items-center gap-1"
                    >
                      <Wrench className="w-3 h-3" />
                      Corriger
                    </button>
                  )}
                  {c.fixable && c.ok && (
                    <button
                      type="button"
                      onClick={() => handleOpenFixCheck(c)}
                      className="text-[11px] font-semibold text-slate-300 hover:text-white underline"
                      title="Modifier manuellement ou via proposition"
                    >
                      Éditer
                    </button>
                  )}
                  <CheckCircle2 className={`w-4 h-4 shrink-0 ${c.ok ? 'text-emerald-400' : 'text-amber-400'}`} />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Google PageSpeed Insights v5 & Rich Results Live Verifier */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Gauge className="w-4 h-4 text-emerald-600" />
              Vérificateur Google PageSpeed Insights &amp; Rich Results
            </h4>
            <p className="text-[11px] text-slate-500">
              Mesurez en direct vos 4 scores Google Lighthouse (Mobile &amp; Desktop) ainsi que la reconnaissance réelle des balises HTML et Schema.org JSON-LD.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl text-xs">
            <button
              type="button"
              onClick={() => setPsiStrategy('mobile')}
              className={`h-7 px-2.5 rounded-lg font-bold inline-flex items-center gap-1 whitespace-nowrap ${
                psiStrategy === 'mobile'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              Mobile
            </button>
            <button
              type="button"
              onClick={() => setPsiStrategy('desktop')}
              className={`h-7 px-2.5 rounded-lg font-bold inline-flex items-center gap-1 whitespace-nowrap ${
                psiStrategy === 'desktop'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              Desktop
            </button>
          </div>
        </div>

        <form onSubmit={(e) => void handleRunPageSpeedCheck(e)} className="flex flex-col sm:flex-row gap-2.5 text-xs">
          <input
            type="text"
            value={psiUrl}
            onChange={(e) => setPsiUrl(e.target.value)}
            placeholder="https://whatsads.onrender.com/"
            className="flex-1 h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
          />
          <button
            type="submit"
            disabled={runningPsi}
            className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${runningPsi ? 'animate-spin' : ''}`} />
            {runningPsi ? 'Analyse Google...' : 'Tester Google PageSpeed'}
          </button>
        </form>

        {psiResult && (
          <div className="space-y-4 pt-1">
            {psiResult.apiMessage && (
              <div className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 text-[11px] text-slate-600 dark:text-slate-300">
                {psiResult.apiMessage}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              {(
                [
                  { label: 'Performance', value: psiResult.scores.performance },
                  { label: 'SEO Google', value: psiResult.scores.seo },
                  { label: 'Accessibilité', value: psiResult.scores.accessibility },
                  { label: 'Bonnes pratiques', value: psiResult.scores.bestPractices },
                ] as const
              ).map((gauge) => (
                <div
                  key={gauge.label}
                  className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between"
                >
                  <span className="font-semibold text-slate-600 dark:text-slate-300">{gauge.label}</span>
                  <span
                    className={`text-lg font-extrabold font-mono tabular-nums ${
                      gauge.value >= 90
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : gauge.value >= 70
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {gauge.value}/100
                  </span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-xs">
              <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] text-slate-500">LCP</div>
                <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                  {psiResult.metrics.lcpMs} ms
                </div>
              </div>
              <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] text-slate-500">FCP</div>
                <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                  {psiResult.metrics.fcpMs} ms
                </div>
              </div>
              <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] text-slate-500">CLS</div>
                <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                  {psiResult.metrics.cls}
                </div>
              </div>
              <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] text-slate-500">TBT</div>
                <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                  {psiResult.metrics.tbtMs} ms
                </div>
              </div>
              <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] text-slate-500">TTFB</div>
                <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                  {psiResult.metrics.ttfbMs} ms
                </div>
              </div>
              <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] text-slate-500">Speed Index</div>
                <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                  {psiResult.metrics.speedIndexMs} ms
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
              {psiResult.preflightChecks.map((chk) => (
                <div
                  key={chk.key}
                  className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">{chk.label}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{chk.detail}</div>
                  </div>
                  <CheckCircle2
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      chk.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-500'
                    }`}
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* GA4 <-> Genuis Analytics Comparator & Auto-Decisions */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div
          ref={ga4FormRef}
          className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Gauge className="w-4 h-4 text-emerald-600" />
                Comparateur Google Analytics ↔ Genuis
              </h4>
              <p className="text-[11px] text-slate-500">
                GA4 reste actif en parallèle ({data?.liveComparison.gaMeasurementId || 'non renseigné'}). Synchronisez un relevé GA4 pour croiser les chiffres.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500">Sessions Genuis (7j)</div>
              <div className="text-lg font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
                {data?.liveComparison.genuisSessions7d ?? 0}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                {data?.liveComparison.genuisPageviews7d ?? 0} vues · {data?.liveComparison.avgDwellSeconds ?? 0}s moy.
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500">Dernier relevé GA4</div>
              <div className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                {data?.liveComparison.hasSnapshot ? data.liveComparison.gaSessions : '—'}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                {data?.liveComparison.hasSnapshot
                  ? `Écart : ${Number(data.liveComparison.trafficDiscrepancyPct || 0) >= 0 ? '+' : ''}${data.liveComparison.trafficDiscrepancyPct}%`
                  : 'Aucun relevé importé'}
              </div>
            </div>
          </div>

          <form onSubmit={handleSaveGa4Snapshot} className="space-y-2.5 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-700 dark:text-slate-200">Importer relevé Google Analytics</span>
              <select
                value={gaPeriod}
                onChange={(e) => setGaPeriod(e.target.value as '7d' | '30d')}
                className="h-8 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-[11px]"
              >
                <option value="7d">7 jours</option>
                <option value="30d">30 jours</option>
              </select>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <input
                ref={gaSessionsInputRef}
                type="number"
                min={0}
                required
                value={gaSessions}
                onChange={(e) => setGaSessions(e.target.value)}
                placeholder="Sessions GA4"
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
              <input
                type="number"
                min={0}
                value={gaUsers}
                onChange={(e) => setGaUsers(e.target.value)}
                placeholder="Utilisateurs GA4"
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
              <input
                type="number"
                min={0}
                value={gaPageviews}
                onChange={(e) => setGaPageviews(e.target.value)}
                placeholder="Pages vues GA4"
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
              <input
                type="number"
                min={0}
                value={gaConversions}
                onChange={(e) => setGaConversions(e.target.value)}
                placeholder="Conversions GA4"
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
              <input
                type="number"
                min={0}
                max={100}
                step="0.1"
                value={gaBounceRate}
                onChange={(e) => setGaBounceRate(e.target.value)}
                placeholder="Rebond % GA4"
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
              <button
                type="submit"
                disabled={syncingGa4}
                className="h-9 px-3 rounded-lg bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 text-white font-bold"
              >
                {syncingGa4 ? 'Calcul...' : 'Croiser GA4'}
              </button>
            </div>
          </form>
        </div>

        {/* Auto-Decisions Engine */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Zap className="w-4 h-4 text-emerald-600" />
              Décisions Stratégiques Automatiques ({data?.liveDecisions.length ?? 0})
            </h4>
            <span className="text-[11px] text-slate-500">Générées en direct depuis GA4 + Genuis + Vitals</span>
          </div>

          <div className="space-y-2.5">
            {!data?.liveDecisions?.length ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                Aucune anomalie détectée. Les signaux SEO et analytiques sont nominaux.
              </p>
            ) : (
              data.liveDecisions.map((dec) => (
                <div
                  key={dec.id}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`font-mono text-[10px] font-bold uppercase ${
                          dec.priority === 'high'
                            ? 'text-rose-600 dark:text-rose-400'
                            : dec.priority === 'medium'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        [{dec.priority}]
                      </span>
                      <span className="font-extrabold text-slate-900 dark:text-white">{dec.title}</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{dec.insight}</p>
                    <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                      Action : {dec.recommendedAction}
                    </div>
                  </div>

                  {dec.actionType && (
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={
                          (dec.actionType === 'ping_indexnow' && pingingIndexNow) ||
                          (dec.actionType === 'diagnose_lcp' && loadingSpeedDiag) ||
                          (dec.actionType === 'create_faq_keyword' && loadingFaqPreview)
                        }
                        onClick={() => handleDecisionAction(dec)}
                        className={`px-3 py-2 rounded-xl font-bold shrink-0 whitespace-nowrap text-xs ${
                          dec.actionType === 'create_faq_keyword' || dec.actionType === 'fix_seo_check'
                            ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                            : dec.actionType === 'diagnose_lcp'
                            ? 'bg-amber-500 hover:bg-amber-600 text-slate-950'
                            : 'bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 text-white'
                        }`}
                      >
                        {dec.actionLabel || 'Exécuter'}
                      </button>
                      {dec.actionType === 'open_ga4_import' && !data?.liveComparison.ga4Configured && onNavigateSubTab && (
                        <button
                          type="button"
                          onClick={() => onNavigateSubTab('analytics')}
                          className="px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold whitespace-nowrap text-[11px]"
                        >
                          Saisir ID GA4
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* Google Trends Domain Radar & Trend-to-Ad Innovation Studio */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-600" />
              Radar Google Trends Métier &amp; Studio Trend-to-Ad (
              {(data?.googleTrends || []).filter((t) => t.countryCode === trendCountry).length ||
                (data?.googleTrends || []).length}
              )
            </h4>
            <p className="text-[11px] text-slate-500">
              Détecte les recherches montantes (WhatsApp, TikTok, YouTube, Mobile Money, IA/Geniis) et les convertit en 1 clic en Focus SEO, FAQ ou Brief Publicitaire Studio IA.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={trendCountry}
              onChange={(e) => setTrendCountry(e.target.value)}
              className="h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold"
            >
              {PRIORITY_COUNTRIES.map((c) => (
                <option key={c.countryCode} value={c.countryCode}>
                  {c.countryName} ({c.countryCode})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={syncingTrends}
              onClick={() => void handleSyncGoogleTrends()}
              className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingTrends ? 'animate-spin' : ''}`} />
              {syncingTrends ? 'Synchronisation...' : 'Synchroniser Google Trends'}
            </button>
          </div>
        </div>

        {(() => {
          const allTrends = data?.googleTrends || [];
          const scopedTrends = allTrends.filter((t) => t.countryCode === trendCountry);
          const visibleTrends = scopedTrends.length > 0 ? scopedTrends : allTrends;

          if (visibleTrends.length === 0) {
            return (
              <div className="py-6 text-center text-xs text-slate-500">
                Aucune tendance captée pour ce pays pour le moment. Cliquez sur « Synchroniser Google Trends » pour interroger les signaux montants en direct.
              </div>
            );
          }

          return (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-2 pr-3">Tendance &amp; Angle</th>
                    <th className="py-2 px-3">Pays · Canal · Source</th>
                    <th className="py-2 px-3 text-right">Vélocité</th>
                    <th className="py-2 pl-3 text-right">Actions Trend-to-Ad</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visibleTrends.slice(0, 15).map((tr) => (
                    <tr key={tr.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-slate-900 dark:text-white">{tr.trendTopic}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">
                          {tr.adAngleSuggestion}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {tr.countryCode} · {tr.channelType} · {tr.trafficLabel}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-extrabold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                        {tr.velocityScore}/100
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={actioningTrendId === tr.id}
                            onClick={() => void handleTrendAction(tr.id, 'inject_seo')}
                            className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-bold whitespace-nowrap"
                          >
                            Injecter SEO
                          </button>
                          <button
                            type="button"
                            disabled={actioningTrendId === tr.id}
                            onClick={() => void handleTrendAction(tr.id, 'create_faq')}
                            className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 text-white text-[11px] font-bold whitespace-nowrap"
                          >
                            Créer FAQ
                          </button>
                          <button
                            type="button"
                            disabled={actioningTrendId === tr.id}
                            onClick={() => void handleTrendAction(tr.id, 'generate_brief')}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <Wand2 className="w-3 h-3" />
                            Brief Studio
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })()}
      </section>

      {/* Country-by-Country Keyword Radar & Generator */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Search className="w-4 h-4 text-emerald-600" />
              Générateur &amp; Radar de Mots-Clés par Pays et Canal ({filteredKeywords.length})
            </h4>
            <p className="text-[11px] text-slate-500">
              Filtrage géographique strict (hors-sujet &amp; autres pays écartés) · Volumes hybrides : Estimations locales + Google Search Console / Google Ads · {data?.activeFaqCount ?? 0} FAQ actives.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleOpenGscModal}
              className={`h-8 px-3 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1.5 ${
                data?.gscConfig?.enabled && data?.gscConfig?.siteUrl
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                  : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              {data?.gscConfig?.enabled && data?.gscConfig?.siteUrl ? 'Search Console : Connecté' : 'Google Search Console'}
            </button>
            {data?.gscConfig?.enabled && data?.gscConfig?.siteUrl && (
              <button
                type="button"
                disabled={syncingGsc}
                onClick={() => void handleSyncGscData(30)}
                className="h-8 px-3 rounded-lg bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3 h-3 ${syncingGsc ? 'animate-spin' : ''}`} />
                {syncingGsc ? 'Sync...' : 'Sync GSC (30j)'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowCsvImportModal(true)}
              className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-bold inline-flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" />
              Importer CSV Ads/GSC
            </button>
            <button
              type="button"
              onClick={() => void handleCopyTopKeywords()}
              className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-bold inline-flex items-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5" />
              Copier Top 20
            </button>
          </div>
        </div>

        <form onSubmit={handleDiscoverKeywords} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 text-xs">
          <select
            value={kwCountry}
            onChange={(e) => setKwCountry(e.target.value)}
            className="sm:col-span-3 h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold"
          >
            {PRIORITY_COUNTRIES.map((c) => (
              <option key={c.countryCode} value={c.countryCode}>
                {c.countryName} ({c.countryCode})
              </option>
            ))}
          </select>
          <select
            value={kwChannel}
            onChange={(e) => setKwChannel(e.target.value)}
            className="sm:col-span-3 h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold"
          >
            <option value="whatsapp_status">Statut WhatsApp</option>
            <option value="whatsapp_channel">Chaîne WhatsApp</option>
            <option value="youtube">YouTube Power-Boost</option>
            <option value="tiktok">TikTok</option>
            <option value="instagram">Instagram</option>
            <option value="facebook">Facebook</option>
            <option value="telegram">Telegram</option>
          </select>
          <input
            type="text"
            value={kwSeed}
            onChange={(e) => setKwSeed(e.target.value)}
            placeholder="Graine optionnelle (ex: monétiser audience)"
            className="sm:col-span-4 h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <button
            type="submit"
            disabled={discoveringKw}
            className="sm:col-span-2 h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center justify-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {discoveringKw ? 'Analyse...' : 'Découvrir'}
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="text"
            value={kwFilterQuery}
            onChange={(e) => setKwFilterQuery(e.target.value)}
            placeholder="Filtrer mots-clés..."
            className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 w-52"
          />
          <select
            value={kwFilterCountry}
            onChange={(e) => setKwFilterCountry(e.target.value)}
            className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
          >
            <option value="ALL">Tous pays</option>
            {kwCountries.map((cc) => (
              <option key={cc} value={cc}>
                {cc}
              </option>
            ))}
          </select>
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
            {(
              [
                { id: 'active', label: 'À traiter' },
                { id: 'integrated', label: 'Pages & Meta SEO' },
                { id: 'covered', label: 'FAQ' },
                { id: 'ignored', label: 'Archivés' },
                { id: 'all', label: 'Tous' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setKwFilterStatus(f.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                  kwFilterStatus === f.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
                <th className="py-2 pr-3">Mot-clé</th>
                <th className="py-2 px-3">Pays · Canal</th>
                <th className="py-2 px-3 text-right">Volume</th>
                <th className="py-2 px-3 text-right">Diff.</th>
                <th className="py-2 px-3 text-right">Opport.</th>
                <th className="py-2 pl-3 text-right">Intégration (FAQ ou Pages / Meta)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredKeywords.slice(0, 25).map((kw) => (
                <tr key={kw.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                  <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-white">
                    {kw.keyword}
                    <div className="text-[10px] text-slate-400 font-normal">
                      Source : {kw.source}{kw.recommended_action ? ` · ${kw.recommended_action}` : ''}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                    {kw.country_code} · {kw.channel_type}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {kw.volume_source === 'search_console' ? (
                      <div>
                        <div className="font-bold text-emerald-700 dark:text-emerald-400">
                          {Number(kw.gsc_impressions_30d ?? kw.monthly_search_volume ?? 0).toLocaleString('fr-FR')} imp.
                        </div>
                        <div className="text-[10px] text-emerald-600 dark:text-emerald-300">
                          {Number(kw.gsc_clicks_30d ?? 0)} clics · Pos. {kw.gsc_position ?? '—'} · GSC réel
                        </div>
                      </div>
                    ) : kw.volume_source === 'google_ads' ? (
                      <div>
                        <div className="font-bold text-sky-700 dark:text-sky-400">
                          {Number(kw.monthly_search_volume ?? 0).toLocaleString('fr-FR')}/mois
                        </div>
                        <div className="text-[10px] text-sky-600 dark:text-sky-300">Google Ads réel</div>
                      </div>
                    ) : (
                      <div>
                        <div className="font-bold">{Number(kw.search_volume_score || 0).toLocaleString('fr-FR')}/100</div>
                        <div className="text-[10px] text-slate-400">Estimé (algo)</div>
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {kw.difficulty_score}/100
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-extrabold text-emerald-700 dark:text-emerald-400">
                    {kw.opportunity_score}/100
                  </td>
                  <td className="py-2.5 pl-3 text-right">
                    {kw.status === 'covered' || kw.linked_faq_id ? (
                      <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                        {kw.status === 'faq_draft' ? 'Brouillon FAQ' : 'FAQ publiée'}
                      </span>
                    ) : kw.status === 'integrated_local' ? (
                      <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                        Page /pub/{kw.country_code.toLowerCase()}
                      </span>
                    ) : kw.status === 'integrated_meta' || kw.status === 'integrated_focus' ? (
                      <span className="text-[11px] font-bold text-sky-700 dark:text-sky-400">
                        Meta SEO global
                      </span>
                    ) : kw.status === 'ignored' ? (
                      <span className="text-[11px] text-slate-400">Archivé</span>
                    ) : (
                      <div className="inline-flex flex-wrap justify-end gap-1">
                        <button
                          type="button"
                          disabled={convertingKwId === kw.id}
                          onClick={() => void handleIntegrateKeyword(kw.id, 'local_page')}
                          className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
                          title="Injecter dans la page locale /pub/:pays/:canal sans encombrer la FAQ"
                        >
                          Page locale
                        </button>
                        <button
                          type="button"
                          disabled={convertingKwId === kw.id}
                          onClick={() => void handleIntegrateKeyword(kw.id, 'global_seo')}
                          className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-bold"
                          title="Ajouter aux balises Meta Keywords du site"
                        >
                          Meta SEO
                        </button>
                        <button
                          type="button"
                          disabled={convertingKwId === kw.id}
                          onClick={() => void handleOpenFaqPreview(kw.id)}
                          className="px-2 py-1 rounded-lg bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 text-white text-[11px] font-bold"
                          title="Prévisualiser et choisir brouillon ou publication FAQ"
                        >
                          FAQ...
                        </button>
                        <button
                          type="button"
                          disabled={convertingKwId === kw.id}
                          onClick={() => void handleIntegrateKeyword(kw.id, 'ignore')}
                          className="px-2 py-1 rounded-lg text-slate-400 hover:text-rose-600 text-[11px] font-semibold"
                          title="Archiver ce mot-clé"
                        >
                          Ignorer
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Competitor Spy Engine */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Globe className="w-4 h-4 text-emerald-600" />
              Veille Concurrentielle Automatique ({data?.competitors.length ?? 0})
            </h4>
            <p className="text-[11px] text-slate-500">
              Surveille en direct les balises Title, H1, temps de réponse TTFB et chevauchement de mots-clés (protection SSRF active).
            </p>
          </div>
        </div>

        <form onSubmit={handleAddCompetitor} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 text-xs">
          <input
            type="text"
            required
            value={compDomain}
            onChange={(e) => setCompDomain(e.target.value)}
            placeholder="https://concurrent.com"
            className="sm:col-span-5 h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
          />
          <input
            type="text"
            value={compName}
            onChange={(e) => setCompName(e.target.value)}
            placeholder="Nom du concurrent"
            className="sm:col-span-3 h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <select
            value={compCountry}
            onChange={(e) => setCompCountry(e.target.value)}
            className="sm:col-span-2 h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold"
          >
            {PRIORITY_COUNTRIES.map((c) => (
              <option key={c.countryCode} value={c.countryCode}>
                {c.countryCode} · {c.countryName}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={addingComp}
            className="sm:col-span-2 h-10 px-4 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 text-white font-bold inline-flex items-center justify-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            {addingComp ? 'Crawl...' : 'Surveiller'}
          </button>
        </form>

        {!data?.competitors?.length ? (
          <p className="text-xs text-slate-500 py-3 text-center">
            Aucun concurrent ajouté pour le moment. Ajoutez un domaine public HTTPS pour lancer l’analyse.
          </p>
        ) : (
          <div className="space-y-2.5">
            {data.competitors.map((comp) => {
              let tokens: string[] = [];
              try {
                tokens = JSON.parse(comp.target_keywords_json || '[]');
              } catch {
                tokens = [];
              }
              return (
                <div
                  key={comp.id}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                      <span className="font-extrabold text-slate-900 dark:text-white text-xs font-sans">
                        {comp.name}
                      </span>
                      <span className="text-emerald-700 dark:text-emerald-400">{comp.domain}</span>
                      <span>· {comp.country_code}</span>
                      <span className="tabular-nums">· TTFB {comp.last_response_ms ?? 0} ms</span>
                      <span className="tabular-nums text-emerald-700 dark:text-emerald-400">
                        · Recouvrement {comp.keyword_overlap_score ?? 0}%
                      </span>
                    </div>
                    {comp.last_title && (
                      <div className="text-slate-700 dark:text-slate-200 truncate">
                        Title : <span className="font-semibold">{comp.last_title}</span>
                      </div>
                    )}
                    {comp.last_h1 && (
                      <div className="text-slate-500 dark:text-slate-400 truncate">H1 : {comp.last_h1}</div>
                    )}
                    {tokens.length > 0 && (
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                        Mots-clés détectés : {tokens.slice(0, 8).join(', ')}
                      </div>
                    )}
                    {comp.status === 'unreachable' && (
                      <div className="text-[11px] text-amber-700 dark:text-amber-400">
                        Domaine temporairement injoignable lors du dernier crawl.
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={crawlingCompId === comp.id}
                      onClick={() => void handleCrawlCompetitor(comp.id)}
                      className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800 font-semibold inline-flex items-center gap-1"
                    >
                      <RefreshCw className={`w-3 h-3 ${crawlingCompId === comp.id ? 'animate-spin' : ''}`} />
                      Analyser
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteCompetitor(comp.id)}
                      className="h-8 w-8 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center justify-center"
                      title="Supprimer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Impressions, Visiteurs (Nouveaux / Anciens / Revenus), IP, Temps & Analyse Comportementale */}
      {(() => {
        const intel = visitorIntel || data?.visitorIntelligence;
        const s = intel?.summary;
        const selectedVisitor =
          intel?.visitors.find((v) => v.visitorKey === selectedVisitorKey) || intel?.visitors[0] || null;
        const selectedAi = selectedVisitor ? aiDeepMap[selectedVisitor.visitorKey] : undefined;

        const segmentBadge = (seg: 'new' | 'returning' | 'old_returning') => {
          if (seg === 'new') {
            return (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                Nouveau visiteur
              </span>
            );
          }
          if (seg === 'old_returning') {
            return (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                Ancien revenu
              </span>
            );
          }
          return (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
              Visiteur revenu
            </span>
          );
        };

        const intentBadge = (temp: 'brulant' | 'chaud' | 'tiede' | 'froid', score: number) => {
          const cls =
            temp === 'brulant'
              ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
              : temp === 'chaud'
              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
              : temp === 'tiede'
              ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
              : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
          const lbl =
            temp === 'brulant' ? 'Brûlant' : temp === 'chaud' ? 'Chaud' : temp === 'tiede' ? 'Tiède' : 'Froid';
          return (
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${cls}`}>
              {lbl} · {score}/100
            </span>
          );
        };

        return (
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div className="space-y-1">
                <h4 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Eye className="w-4 h-4 text-emerald-600" />
                  Impressions, Visiteurs (Nouveaux / Anciens / Revenus), IP &amp; Analyse Comportementale
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Suivi en direct des impressions, IP, temps passé sur le site, sur chaque page et chaque action, avec diagnostic de l’objectif réel de chaque utilisateur.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800">
                  {([1, 7, 30, 90] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => {
                        setVisitorDays(d);
                        loadVisitorIntelligence({ days: d });
                      }}
                      className={`px-2.5 py-1 rounded-lg font-bold transition-colors ${
                        visitorDays === d
                          ? 'bg-slate-900 dark:bg-emerald-600 text-white'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                      }`}
                    >
                      {d === 1 ? '24h' : `${d}j`}
                    </button>
                  ))}
                </div>

                <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={visitorIncludeAdmins}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setVisitorIncludeAdmins(next);
                      loadVisitorIntelligence({ includeAdmins: next });
                    }}
                    className="rounded text-emerald-600"
                  />
                  <span>Inclure sessions Admin</span>
                </label>

                <button
                  type="button"
                  disabled={loadingVisitors}
                  onClick={() => loadVisitorIntelligence()}
                  className="h-8 px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-bold inline-flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingVisitors ? 'animate-spin' : ''}`} />
                  Actualiser
                </button>
              </div>
            </div>

            {/* KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 space-y-1">
                <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 font-semibold">
                  <span>Impressions</span>
                  <Eye className="w-3.5 h-3.5 text-emerald-600" />
                </div>
                <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                  {(s?.totalImpressions ?? 0).toLocaleString('fr-FR')}
                </div>
                <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                  {s?.siteImpressions ?? 0} site ({s?.publicImpressions ?? 0} pub · {s?.workspaceImpressions ?? 0} app) + {s?.gscImpressions30d ?? 0} GSC
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-800/60 space-y-1">
                <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-300 font-semibold">
                  <span>Nouveaux visiteurs</span>
                  <UserPlus className="w-3.5 h-3.5" />
                </div>
                <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-800 dark:text-emerald-200">
                  {(s?.newVisitors ?? 0).toLocaleString('fr-FR')}
                </div>
                <div className="text-[10.5px] text-emerald-700/80 dark:text-emerald-300/80">
                  Sur {s?.uniqueVisitors ?? 0} visiteur(s) actifs ({visitorDays === 1 ? '24h' : `${visitorDays}j`})
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/60 space-y-1">
                <div className="flex items-center justify-between text-amber-700 dark:text-amber-300 font-semibold">
                  <span>Visiteurs revenus</span>
                  <UserCheck className="w-3.5 h-3.5" />
                </div>
                <div className="text-xl font-extrabold font-mono tabular-nums text-amber-800 dark:text-amber-200">
                  {(s?.returningVisitors ?? 0).toLocaleString('fr-FR')}
                </div>
                <div className="text-[10.5px] text-amber-700/80 dark:text-amber-300/80">
                  Multi-visites sur la période
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/25 border border-indigo-200/80 dark:border-indigo-800/60 space-y-1">
                <div className="flex items-center justify-between text-indigo-700 dark:text-indigo-300 font-semibold">
                  <span>Anciens visiteurs</span>
                  <Users className="w-3.5 h-3.5" />
                </div>
                <div className="text-xl font-extrabold font-mono tabular-nums text-indigo-800 dark:text-indigo-200">
                  {(s?.oldVisitorsReturned ?? 0).toLocaleString('fr-FR')}
                  <span className="text-xs font-semibold text-indigo-500"> / {s?.oldVisitorsHistoricalTotal ?? 0}</span>
                </div>
                <div className="text-[10.5px] text-indigo-700/80 dark:text-indigo-300/80">
                  {s?.oldVisitorsReturned ?? 0} revenus · {s?.oldVisitorsInactive ?? 0} inactifs
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 space-y-1">
                <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 font-semibold">
                  <span>Adresses IP uniques</span>
                  <Shield className="w-3.5 h-3.5 text-slate-500" />
                </div>
                <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                  {(s?.uniqueIps ?? 0).toLocaleString('fr-FR')}
                </div>
                <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                  {s?.totalSessions ?? 0} session(s) enregistrée(s)
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 space-y-1">
                <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 font-semibold">
                  <span>Temps moyen / site</span>
                  <Clock className="w-3.5 h-3.5 text-emerald-600" />
                </div>
                <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                  {formatDurationHuman(s?.avgSiteTimeSec ?? 0)}
                </div>
                <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                  Cumul : {formatDurationHuman(s?.totalSiteTimeSec ?? 0)} · {s?.totalActionsCount ?? 0} actions
                </div>
              </div>
            </div>

            {/* Sub-view Switcher: Utilisateurs & Comportements | Temps par Page | Temps par Action */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-1 bg-slate-100/80 dark:bg-slate-800 text-xs">
                <button
                  type="button"
                  onClick={() => setVisitorSubView('users')}
                  className={`px-3 py-1.5 rounded-lg font-bold inline-flex items-center gap-1.5 transition-colors ${
                    visitorSubView === 'users'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Users className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Utilisateurs, IP &amp; Objectifs ({intel?.totalMatchedVisitors ?? 0})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setVisitorSubView('pages')}
                  className={`px-3 py-1.5 rounded-lg font-bold inline-flex items-center gap-1.5 transition-colors ${
                    visitorSubView === 'pages'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Temps &amp; Impressions par Page ({intel?.pageMetrics.length ?? 0})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setVisitorSubView('actions')}
                  className={`px-3 py-1.5 rounded-lg font-bold inline-flex items-center gap-1.5 transition-colors ${
                    visitorSubView === 'actions'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <MousePointerClick className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Temps &amp; Fréquence par Action ({intel?.actionMetrics.length ?? 0})</span>
                </button>
              </div>

              {visitorSubView === 'users' && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    value={visitorSegment}
                    onChange={(e) => {
                      const seg = e.target.value as 'all' | 'new' | 'returning' | 'old_returning' | 'geniis' | 'hot_buyers';
                      setVisitorSegment(seg);
                      loadVisitorIntelligence({ segment: seg });
                    }}
                    className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold"
                  >
                    <option value="all">Tous les visiteurs</option>
                    <option value="geniis">Provenance Geniis ({s?.geniisVisitorsCount ?? 0})</option>
                    <option value="hot_buyers">Acheteurs Chauds Score ≥ 75 ({s?.hotBuyersCount ?? 0})</option>
                    <option value="new">Nouveaux visiteurs</option>
                    <option value="returning">Visiteurs revenus</option>
                    <option value="old_returning">Anciens visiteurs revenus</option>
                  </select>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={visitorSearch}
                      onChange={(e) => {
                        const q = e.target.value;
                        setVisitorSearch(q);
                        loadVisitorIntelligence({ search: q });
                      }}
                      placeholder="Filtrer IP, pays, nom, objectif..."
                      className="h-9 pl-8 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs w-56"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* VIEW 1: USERS MASTER-DETAIL INSPECTOR */}
            {visitorSubView === 'users' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Visitor List */}
                <div className="lg:col-span-5 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col max-h-[620px]">
                  <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center justify-between">
                    <span>Visiteurs &amp; Utilisateurs tracés</span>
                    <span className="font-mono">{intel?.visitors.length ?? 0} affichés</span>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 overflow-y-auto flex-1">
                    {!intel?.visitors.length ? (
                      <div className="p-6 text-center text-xs text-slate-500">
                        Aucun visiteur correspondant aux filtres sur cette période.
                      </div>
                    ) : (
                      intel.visitors.map((v) => {
                        const isSelected = selectedVisitor?.visitorKey === v.visitorKey;
                        return (
                          <button
                            key={v.visitorKey}
                            type="button"
                            onClick={() => setSelectedVisitorKey(v.visitorKey)}
                            className={`w-full text-left p-3.5 transition-colors space-y-1.5 ${
                              isSelected
                                ? 'bg-emerald-50/70 dark:bg-emerald-950/35 border-l-4 border-l-emerald-600'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="font-bold text-xs text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                                <span className="truncate">{v.displayLabel}</span>
                                {v.isGeniisOrigin && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200 text-[9.5px] font-extrabold shrink-0">
                                    Geniis
                                  </span>
                                )}
                              </div>
                              {segmentBadge(v.segment)}
                            </div>

                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              <span>IP: {v.ipAddress}</span>
                              <span>· {v.city} ({v.countryCode})</span>
                              <span>· {v.deviceType}</span>
                            </div>

                            <div className="text-[11px] text-slate-700 dark:text-slate-300 line-clamp-1 font-medium">
                              Objectif : {v.behaviorAnalysis.primaryObjective}
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
                              <span className="font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                                ⏱ {formatDurationHuman(v.totalTimeSec)} · {v.impressionsCount} imp. · {v.actionsCount} act.
                              </span>
                              {intentBadge(v.behaviorAnalysis.intentTemperature, v.behaviorAnalysis.intentScore)}
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Selected Visitor Deep Behavioral Inspector */}
                <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 bg-slate-50/40 dark:bg-slate-950/40 space-y-4 max-h-[620px] overflow-y-auto">
                  {!selectedVisitor ? (
                    <div className="py-12 text-center text-xs text-slate-500">
                      Sélectionnez un visiteur à gauche pour voir son adresse IP, son temps par page, chaque action et son objectif réel.
                    </div>
                  ) : (
                    <>
                      {/* Header identity + IP */}
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3.5">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                              {selectedVisitor.displayLabel}
                            </span>
                            {segmentBadge(selectedVisitor.segment)}
                            {selectedVisitor.userRole && (
                              <span className="px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-800 text-[10px] font-bold uppercase text-slate-700 dark:text-slate-300">
                                {selectedVisitor.userRole}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-slate-600 dark:text-slate-400">
                            <span>
                              IP : <strong className="text-slate-900 dark:text-white">{selectedVisitor.ipAddresses.join(', ') || selectedVisitor.ipAddress}</strong>
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-emerald-600" />
                              {selectedVisitor.city}, {selectedVisitor.countryCode}
                            </span>
                            <span>
                              {selectedVisitor.deviceType} · {selectedVisitor.osName} · {selectedVisitor.browserName}
                            </span>
                            <span>Source : {selectedVisitor.trafficSource}</span>
                          </div>
                          <div className="text-[10.5px] text-slate-500">
                            1ère visite : {formatDateTime(selectedVisitor.firstSeenAt)} · Dernière activité : {formatDateTime(selectedVisitor.lastSeenAt)}
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={loadingAiVisitorKey === selectedVisitor.visitorKey}
                          onClick={() => void handleRunVisitorAiAnalysis(selectedVisitor.visitorKey)}
                          className="h-8 px-3 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1.5 shrink-0"
                        >
                          <Sparkles className={`w-3.5 h-3.5 ${loadingAiVisitorKey === selectedVisitor.visitorKey ? 'animate-spin' : ''}`} />
                          {loadingAiVisitorKey === selectedVisitor.visitorKey ? 'Analyse IA...' : 'Analyse IA Gemini'}
                        </button>
                      </div>

                      {/* Visitor Time & Activity Strip */}
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px]">
                        <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                          <div className="text-slate-500">Temps total site</div>
                          <div className="font-mono font-extrabold text-sm text-emerald-700 dark:text-emerald-400">
                            {formatDurationHuman(selectedVisitor.totalTimeSec)}
                          </div>
                        </div>
                        <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                          <div className="text-slate-500">Temps moy./page</div>
                          <div className="font-mono font-extrabold text-sm text-slate-900 dark:text-white">
                            {formatDurationHuman(selectedVisitor.avgTimePerPageSec)}
                          </div>
                        </div>
                        <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                          <div className="text-slate-500">Impressions</div>
                          <div className="font-mono font-extrabold text-sm text-slate-900 dark:text-white">
                            {selectedVisitor.impressionsCount}
                          </div>
                        </div>
                        <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                          <div className="text-slate-500">Actions tracées</div>
                          <div className="font-mono font-extrabold text-sm text-slate-900 dark:text-white">
                            {selectedVisitor.actionsCount}
                          </div>
                        </div>
                        <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                          <div className="text-slate-500">Scroll max</div>
                          <div className="font-mono font-extrabold text-sm text-slate-900 dark:text-white">
                            {selectedVisitor.maxScrollPct}%
                          </div>
                        </div>
                      </div>

                      {/* Behavioral Diagnosis: Objective & What they really want */}
                      <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/50 dark:bg-emerald-950/20 p-3.5 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-extrabold text-emerald-900 dark:text-emerald-200">
                            Analyse Comportementale · {selectedVisitor.behaviorAnalysis.probablePersona}
                          </span>
                          {intentBadge(
                            selectedVisitor.behaviorAnalysis.intentTemperature,
                            selectedVisitor.behaviorAnalysis.intentScore
                          )}
                        </div>
                        <div>
                          <span className="font-bold text-slate-800 dark:text-slate-100">Objectif détecté : </span>
                          <span className="text-slate-700 dark:text-slate-300">
                            {selectedVisitor.behaviorAnalysis.primaryObjective}
                          </span>
                        </div>
                        <div>
                          <span className="font-bold text-slate-800 dark:text-slate-100">Ce qu’il veut vraiment : </span>
                          <span className="text-slate-700 dark:text-slate-300">
                            {selectedVisitor.behaviorAnalysis.whatTheyReallyWant}
                          </span>
                        </div>
                        {selectedVisitor.behaviorAnalysis.frictionPoint && (
                          <div className="text-amber-800 dark:text-amber-300 font-semibold">
                            Point de friction : {selectedVisitor.behaviorAnalysis.frictionPoint}
                          </div>
                        )}
                        <div className="text-[11px] text-emerald-800 dark:text-emerald-300 font-semibold">
                          Prochaine action recommandée : {selectedVisitor.behaviorAnalysis.recommendedNextAction}
                        </div>
                        {selectedVisitor.behaviorAnalysis.detectedSignals.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {selectedVisitor.behaviorAnalysis.detectedSignals.map((sig) => (
                              <span
                                key={sig}
                                className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 text-[10px] font-semibold text-slate-700 dark:text-slate-300"
                              >
                                {sig}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      {selectedAi && (
                        <div className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/60 dark:bg-indigo-950/30 p-3.5 space-y-1.5 text-xs">
                          <div className="font-extrabold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5" />
                            Synthèse IA Approfondie ({selectedAi.model})
                          </div>
                          <div>
                            <strong>Objectif profond :</strong> {selectedAi.deepObjective}
                          </div>
                          <div>
                            <strong>Motivation réelle :</strong> {selectedAi.hiddenMotivation}
                          </div>
                          {selectedAi.conversionBlockers.length > 0 && (
                            <div>
                              <strong>Freins identifiés :</strong> {selectedAi.conversionBlockers.join(' · ')}
                            </div>
                          )}
                          <div className="font-semibold text-indigo-800 dark:text-indigo-300">
                            Action suggérée : {selectedAi.recommendedCopyOrAction}
                          </div>
                        </div>
                      )}

                      {/* Time spent on each page visited */}
                      <div className="space-y-2">
                        <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                          Temps passé sur chaque page ({selectedVisitor.pagesVisited.length})
                        </div>
                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                          <table className="w-full text-[11px]">
                            <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 text-left">
                              <tr>
                                <th className="py-2 px-3">Page</th>
                                <th className="py-2 px-2 text-right">Impressions</th>
                                <th className="py-2 px-2 text-right">Temps passé</th>
                                <th className="py-2 px-3 text-right">Scroll max</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                              {selectedVisitor.pagesVisited.map((pg) => (
                                <tr key={pg.pagePath}>
                                  <td className="py-1.5 px-3 text-slate-800 dark:text-slate-200 truncate max-w-[200px]">
                                    {pg.pagePath}
                                  </td>
                                  <td className="py-1.5 px-2 text-right tabular-nums">{pg.impressions}</td>
                                  <td className="py-1.5 px-2 text-right font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                    {formatDurationHuman(pg.timeSec)}
                                  </td>
                                  <td className="py-1.5 px-3 text-right tabular-nums">{pg.maxScrollPct}%</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      {/* Chronological action timeline + time per action */}
                      <div className="space-y-2">
                        <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                          Détail de chaque action &amp; temps passé ({selectedVisitor.actionsTimeline.length})
                        </div>
                        {selectedVisitor.actionsTimeline.length === 0 ? (
                          <p className="text-[11px] text-slate-500">
                            Aucune action interactive enregistrée pour cet utilisateur sur cette période.
                          </p>
                        ) : (
                          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                            {selectedVisitor.actionsTimeline.map((act) => (
                              <div
                                key={act.id}
                                className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px]"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <div className="font-bold text-slate-900 dark:text-white truncate">
                                    {act.actionLabel}
                                  </div>
                                  <div className="text-[10px] font-mono text-slate-500 truncate">
                                    {formatDateTime(act.timestamp)} · {act.pagePath} · [{act.actionCategory}]
                                  </div>
                                </div>
                                <div className="text-right shrink-0 font-mono">
                                  <div className="font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                    {act.durationSec > 0 ? `${act.durationSec}s` : '<1s'}
                                  </div>
                                  <div className="text-[10px] text-slate-400 tabular-nums">scroll {act.scrollDepth}%</div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* VIEW 2: GLOBAL TIME & IMPRESSIONS PER PAGE */}
            {visitorSubView === 'pages' && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 text-left">
                    <tr>
                      <th className="py-2.5 px-3">Page</th>
                      <th className="py-2.5 px-3 text-right">Impressions</th>
                      <th className="py-2.5 px-3 text-right">Visiteurs uniques</th>
                      <th className="py-2.5 px-3 text-right">Temps cumulé</th>
                      <th className="py-2.5 px-3 text-right">Temps moyen</th>
                      <th className="py-2.5 px-3 text-right">Scroll moyen</th>
                      <th className="py-2.5 px-3 text-right">Rebond est.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                    {!intel?.pageMetrics.length ? (
                      <tr>
                        <td colSpan={7} className="py-6 text-center text-slate-500 font-sans">
                          Aucune page enregistrée sur cette période.
                        </td>
                      </tr>
                    ) : (
                      intel.pageMetrics.map((pg) => (
                        <tr key={pg.pagePath} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-2 px-3 font-bold text-slate-900 dark:text-white">{pg.pagePath}</td>
                          <td className="py-2 px-3 text-right tabular-nums">{pg.impressions}</td>
                          <td className="py-2 px-3 text-right tabular-nums">{pg.uniqueVisitors}</td>
                          <td className="py-2 px-3 text-right font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                            {formatDurationHuman(pg.totalTimeSec)}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums">{formatDurationHuman(pg.avgTimeSec)}</td>
                          <td className="py-2 px-3 text-right tabular-nums">{pg.avgScrollPct}%</td>
                          <td className="py-2 px-3 text-right tabular-nums">{pg.bounceRatePct}%</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* VIEW 3: GLOBAL TIME & FREQUENCY PER ACTION */}
            {visitorSubView === 'actions' && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 text-left">
                    <tr>
                      <th className="py-2.5 px-3">Action utilisateur</th>
                      <th className="py-2.5 px-3">Catégorie</th>
                      <th className="py-2.5 px-3 text-right">Occurrences</th>
                      <th className="py-2.5 px-3 text-right">Utilisateurs</th>
                      <th className="py-2.5 px-3 text-right">Temps cumulé</th>
                      <th className="py-2.5 px-3 text-right">Temps moy. / action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {!intel?.actionMetrics.length ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-slate-500">
                          Aucune action utilisateur enregistrée sur cette période.
                        </td>
                      </tr>
                    ) : (
                      intel.actionMetrics.map((act) => (
                        <tr key={`${act.actionCategory}-${act.actionLabel}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-2 px-3 font-semibold text-slate-900 dark:text-white">{act.actionLabel}</td>
                          <td className="py-2 px-3">
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-mono text-[10px] font-bold">
                              {act.actionCategory}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{act.count}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{act.uniqueVisitors}</td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                            {formatDurationHuman(act.totalTimeSec)}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{act.avgTimeSec}s</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })()}

      {/* Behavioral Radar (Cities, Services, Flows, FAQ Misses) + Creator Badges + Bot Crawls */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <Activity className="w-4 h-4 text-emerald-600" />
            Comportements Utilisateurs : Villes, Services &amp; Parcours
          </h4>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="space-y-2">
              <div className="font-bold text-slate-700 dark:text-slate-200">Villes détectées (30j)</div>
              {!data?.topCities?.length ? (
                <p className="text-slate-400">Aucune donnée ville encore enregistrée.</p>
              ) : (
                <ul className="space-y-1.5">
                  {data.topCities.map((c, idx) => (
                    <li key={`${c.city}-${c.countryCode}-${idx}`} className="flex justify-between font-mono text-[11px] tabular-nums">
                      <span className="truncate text-slate-700 dark:text-slate-300">
                        {c.city} ({c.countryCode})
                      </span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {c.hits} {c.avgDwellSec ? `· ${c.avgDwellSec}s` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="space-y-2">
              <div className="font-bold text-slate-700 dark:text-slate-200">Services les plus consultés</div>
              {!data?.topServices?.length ? (
                <p className="text-slate-400">En attente de navigation.</p>
              ) : (
                <ul className="space-y-1.5">
                  {data.topServices.map((s) => (
                    <li key={s.serviceTag} className="flex justify-between font-mono text-[11px] tabular-nums">
                      <span className="truncate text-slate-700 dark:text-slate-300">{s.serviceTag}</span>
                      <span className="font-bold text-emerald-700 dark:text-emerald-400">
                        {s.hits} {s.avgScrollPct ? `· ${s.avgScrollPct}%` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
            <div className="font-bold text-slate-700 dark:text-slate-200">Parcours de navigation fréquents</div>
            {!data?.navigationFlows?.length ? (
              <p className="text-slate-400">Pas encore de transitions enregistrées.</p>
            ) : (
              <div className="space-y-1">
                {data.navigationFlows.slice(0, 6).map((f, idx) => (
                  <div key={`${f.fromPath}-${f.toPath}-${idx}`} className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                    <span className="truncate text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
                      {f.fromPath} <ArrowRight className="w-3 h-3 shrink-0" /> {f.toPath}
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white">{f.transitions}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {data?.faqMisses && data.faqMisses.length > 0 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
              <div className="font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                <HelpCircle className="w-3.5 h-3.5" />
                Recherches FAQ sans réponse (Opportunités directes)
              </div>
              <ul className="space-y-1">
                {data.faqMisses.slice(0, 6).map((m) => (
                  <li key={m.query} className="flex justify-between font-mono text-[11px] tabular-nums">
                    <span className="truncate text-slate-700 dark:text-slate-300">{m.query}</span>
                    <span className="font-bold text-amber-700 dark:text-amber-400">{m.count}×</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Creator Vitrines, Programmatic Pages & Bot Crawls */}
        <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Bot className="w-4 h-4 text-emerald-600" />
              Indexation Robots SSR &amp; Traçabilité Vitrines Créateurs
            </h4>
            <a
              href="/pub/bj/whatsapp-status"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1 hover:underline"
            >
              Tester /pub/bj/whatsapp-status <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          {/* Bot Crawls Summary */}
          <div className="space-y-2 text-xs">
            <div className="font-bold text-slate-700 dark:text-slate-200">
              Robots &amp; Moteurs IA détectés (30j)
            </div>
            {!data?.botStats?.length ? (
              <p className="text-slate-400">
                Aucun passage Googlebot / Bingbot / GPTBot journalisé sur cette instance pour l’instant.
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {data.botStats.map((b) => (
                  <div
                    key={b.botName}
                    className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 font-mono text-[11px]"
                  >
                    <div className="font-bold text-slate-900 dark:text-white truncate">{b.botName}</div>
                    <div className="text-emerald-700 dark:text-emerald-400 tabular-nums">{b.hits} passages</div>
                  </div>
                ))}
              </div>
            )}

            {data?.botCrawls && data.botCrawls.length > 0 && (
              <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 pt-1">
                {data.botCrawls.slice(0, 10).map((log) => (
                  <div key={log.id} className="py-1.5 flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                    <span className="truncate text-slate-700 dark:text-slate-300">
                      {log.bot_name} · {log.path}
                    </span>
                    <span className="text-slate-500 shrink-0">
                      {log.status_code} · {log.render_ms}ms · {formatDateTime(log.created_at)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Creator Showcases & Badge Embeds Trace */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
            <div className="font-bold text-slate-700 dark:text-slate-200">
              Vitrines Créateurs &amp; Badges Intégrés (Portée organique)
            </div>
            {!data?.showcaseCreators?.length ? (
              <p className="text-slate-400">Aucune vitrine créateur active.</p>
            ) : (
              <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {data.showcaseCreators.slice(0, 10).map((cr) => (
                  <div key={cr.id} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 dark:text-white truncate">
                        {cr.publicName} ({cr.countryCode})
                      </div>
                      <div className="font-mono text-[10px] text-slate-500 truncate">/createur/{cr.publicSlug}</div>
                    </div>
                    <div className="text-right font-mono text-[11px] tabular-nums shrink-0">
                      <span className="text-emerald-700 dark:text-emerald-400 font-bold">{cr.showcaseViews} vues</span>
                      <span className="text-slate-400"> · {cr.badgeEmbedCount} badges</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* MODAL 1: AUTO / MANUAL AUDIT CORRECTOR */}
      {fixingCheck && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full p-5 sm:p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-emerald-600" />
                  Correcteur SEO : {fixingCheck.label}
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{fixingCheck.issueDetail}</p>
              </div>
              <button
                type="button"
                onClick={() => setFixingCheck(null)}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {fixingCheck.proposals && fixingCheck.proposals.length > 0 && (
              <div className="space-y-2.5 text-xs">
                <div className="font-bold text-slate-800 dark:text-slate-200">
                  Option 1 · Application automatique (propositions optimisées)
                </div>
                <div className="space-y-2">
                  {fixingCheck.proposals.map((prop, idx) => (
                    <div
                      key={`${fixingCheck.key}-prop-${idx}`}
                      className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-bold text-slate-900 dark:text-white">{prop.label}</div>
                        <div className="text-slate-600 dark:text-slate-300 break-words font-mono text-[11px]">
                          {prop.value}
                        </div>
                        <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold">
                          {prop.note}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={applyingFix}
                        onClick={() => void handleApplyAuditFix('auto', idx)}
                        className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shrink-0 whitespace-nowrap"
                      >
                        {applyingFix ? 'Application...' : 'Appliquer automatiquement'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800 dark:text-slate-200">
                  Option 2 · Correction manuelle personnalisée
                </span>
                {fixingCheck.minLength !== undefined && fixingCheck.maxLength !== undefined && (
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      manualFixValue.trim().length >= fixingCheck.minLength &&
                      manualFixValue.trim().length <= fixingCheck.maxLength
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {manualFixValue.trim().length} car. (cible : {fixingCheck.minLength}–{fixingCheck.maxLength})
                  </span>
                )}
              </div>
              <textarea
                rows={3}
                value={manualFixValue}
                onChange={(e) => setManualFixValue(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 font-mono text-xs"
              />
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFixingCheck(null)}
                  className="h-9 px-4 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={applyingFix || !manualFixValue.trim()}
                  onClick={() => void handleApplyAuditFix('manual')}
                  className="h-9 px-4 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 text-white font-bold"
                >
                  {applyingFix ? 'Enregistrement...' : 'Appliquer ma correction manuelle'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: LCP, IMAGES & VIDEOS COMPRESSION (AUTO + MANUAL) */}
      {speedDiag && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-3xl w-full p-5 sm:p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <ImageIcon className="w-4 h-4 text-amber-500" />
                  Compression Images &amp; Vidéos · Vitesse LCP ({speedDiag.vitals7d.avgLcpMs || '—'} ms)
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">{speedDiag.swStatusNote}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSpeedDiag(null);
                  setManualMediaAsset(null);
                }}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5 text-xs">
              {speedDiag.recommendations.map((rec, i) => (
                <div
                  key={i}
                  className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200"
                >
                  {rec}
                </div>
              ))}
            </div>

            {/* Filter tabs + 1-click Auto Bulk Optimizer */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                {(
                  [
                    { id: 'all', label: `Tous (${speedDiag.topAssets.length})` },
                    {
                      id: 'image',
                      label: `Images (${speedDiag.topAssets.filter((x) => x.mediaType === 'image').length})`,
                    },
                    {
                      id: 'video',
                      label: `Vidéos (${speedDiag.topAssets.filter((x) => x.mediaType === 'video').length})`,
                    },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setMediaFilterType(t.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                      mediaFilterType === t.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {speedDiag.heavyAssetsCount > 0 && (
                <button
                  type="button"
                  disabled={bulkCompressing || compressingTargetId !== null}
                  onClick={() => void handleCompressAllHeavyMedia()}
                  className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold inline-flex items-center gap-1.5"
                >
                  <Zap className="w-3.5 h-3.5" />
                  {bulkCompressing
                    ? 'Compression globale...'
                    : `Tout compresser automatiquement (${speedDiag.heavyAssetsCount})`}
                </button>
              )}
            </div>

            {/* Manual Compression Editor Panel */}
            {manualMediaAsset && (
              <div className="p-4 rounded-xl border border-emerald-500/40 bg-emerald-50/60 dark:bg-emerald-950/20 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-extrabold text-slate-900 dark:text-white truncate">
                    Compression manuelle ({manualMediaAsset.mediaType === 'video' ? 'Vidéo' : 'Image'}) :{' '}
                    <span className="font-mono text-emerald-700 dark:text-emerald-400">{manualMediaAsset.url}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setManualMediaAsset(null)}
                    className="text-[11px] font-semibold text-slate-500 hover:text-slate-800"
                  >
                    Fermer
                  </button>
                </div>

                {manualMediaAsset.mediaType === 'image' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                        Qualité ({manualImgQuality}%)
                      </label>
                      <input
                        type="range"
                        min={40}
                        max={95}
                        value={manualImgQuality}
                        onChange={(e) => setManualImgQuality(Number(e.target.value))}
                        className="w-full"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">Largeur max</label>
                      <select
                        value={manualMaxWidth}
                        onChange={(e) => setManualMaxWidth(Number(e.target.value))}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value={640}>640 px (Mobile ultra-rapide)</option>
                        <option value={960}>960 px (Standard léger)</option>
                        <option value={1280}>1280 px (HD équilibré)</option>
                        <option value={1600}>1600 px (Haute définition)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">Format de sortie</label>
                      <select
                        value={manualImgFormat}
                        onChange={(e) => setManualImgFormat(e.target.value as 'keep' | 'webp' | 'jpeg')}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="keep">Conserver format / URL (recommandé)</option>
                        <option value="webp">Convertir en WebP</option>
                        <option value="jpeg">Convertir en JPEG progressif</option>
                      </select>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                        Compression H.264 CRF ({manualVideoCrf} — plus bas = plus net)
                      </label>
                      <input
                        type="range"
                        min={22}
                        max={34}
                        value={manualVideoCrf}
                        onChange={(e) => setManualVideoCrf(Number(e.target.value))}
                        className="w-full"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">Résolution max (MP4)</label>
                      <select
                        value={manualVideoWidth}
                        onChange={(e) => setManualVideoWidth(Number(e.target.value))}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value={480}>480p (WhatsApp Status léger)</option>
                        <option value={720}>720p HD (Équilibre optimal)</option>
                        <option value={1080}>1080p Full HD</option>
                      </select>
                    </div>
                  </div>
                )}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={compressingTargetId === manualMediaAsset.id}
                    onClick={() => void handleCompressSingleMedia(manualMediaAsset, 'manual')}
                    className="h-9 px-4 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 text-white font-bold"
                  >
                    {compressingTargetId === manualMediaAsset.id ? 'Compression...' : 'Appliquer compression manuelle'}
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-2 text-xs">
              <div className="font-bold text-slate-800 dark:text-slate-200">
                Médias analysés ({speedDiag.totalScannedAssets} — Images &amp; Vidéos locales / Cloudflare)
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
                {speedDiag.topAssets
                  .filter((a) => mediaFilterType === 'all' || a.mediaType === mediaFilterType)
                  .map((a) => (
                    <div key={`${a.sourceType}:${a.id}`} className="p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="min-w-0">
                        <div className="font-mono text-[11px] truncate text-slate-900 dark:text-white">
                          [{a.mediaType === 'video' ? 'VIDÉO' : 'IMAGE'}] {a.url}
                          {a.isInUseByConfig ? ' · Site' : ''}
                          {a.storedInCloudflare ? ' · R2' : ''}
                        </div>
                        <div
                          className={`text-[11px] ${
                            a.isHeavy ? 'text-amber-700 dark:text-amber-400 font-semibold' : 'text-slate-500'
                          }`}
                        >
                          {a.recommendation}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`font-mono font-bold tabular-nums ${
                            a.isHeavy ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {a.sizeKb} Ko ({a.format})
                        </span>
                        {a.format !== 'SVG' && (
                          <>
                            <button
                              type="button"
                              disabled={compressingTargetId === a.id || bulkCompressing}
                              onClick={() => void handleCompressSingleMedia(a, 'auto')}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-bold"
                            >
                              {compressingTargetId === a.id ? '...' : 'Auto'}
                            </button>
                            <button
                              type="button"
                              disabled={compressingTargetId === a.id || bulkCompressing}
                              onClick={() => handleOpenManualMediaConfig(a)}
                              className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-bold"
                            >
                              Manuel
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
              </div>
            </div>

            <div className="flex flex-wrap justify-between items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              {onNavigateSubTab && (
                <button
                  type="button"
                  onClick={() => {
                    setSpeedDiag(null);
                    setManualMediaAsset(null);
                    onNavigateSubTab('identity');
                  }}
                  className="h-9 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 font-bold"
                >
                  Remplacer logo / visuels d’accueil
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSpeedDiag(null);
                  setManualMediaAsset(null);
                }}
                className="h-9 px-4 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white font-bold ml-auto"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: FAQ PREVIEW / DRAFT OR PUBLISH */}
      {faqPreview && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-xl w-full p-5 sm:p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <HelpCircle className="w-4 h-4 text-emerald-600" />
                  Prévisualisation FAQ pour « {faqPreview.keyword} »
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Actuellement {faqPreview.activeFaqCount} FAQ actives (recommandé : max {faqPreview.maxRecommendedFaqCount} pour garder une page lisible).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFaqPreview(null)}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {faqPreview.activeFaqCount >= faqPreview.maxRecommendedFaqCount && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
                Vous avez déjà {faqPreview.activeFaqCount} FAQ publiques. Conseil : pour des mots-clés locaux, préférez « Page locale » ou « Meta SEO » plutôt que d’allonger la FAQ.
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">Question proposée</label>
                <input
                  type="text"
                  value={faqDraftQuestion}
                  onChange={(e) => setFaqDraftQuestion(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">Réponse optimisée SEO</label>
                <textarea
                  rows={4}
                  value={faqDraftAnswer}
                  onChange={(e) => setFaqDraftAnswer(e.target.value)}
                  className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <button
                type="button"
                disabled={savingFaqPreview}
                onClick={() => void handleConfirmFaqFromPreview(false)}
                className="h-9 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 font-bold"
              >
                Enregistrer en brouillon
              </button>
              <button
                type="button"
                disabled={savingFaqPreview || !faqDraftQuestion.trim() || !faqDraftAnswer.trim()}
                onClick={() => void handleConfirmFaqFromPreview(true)}
                className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              >
                {savingFaqPreview ? 'Publication...' : 'Publier dans la FAQ'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: GOOGLE SEARCH CONSOLE CONFIG & SYNC */}
      {showGscModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full p-5 sm:p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Database className="w-4 h-4 text-emerald-600" />
                  Intégration Google Search Console (Volumes, Clics &amp; Positions Réelles)
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Synchronisez directement vos requêtes Google réelles par pays dans le Radar Mots-Clés. Clés privées chiffrées côté serveur.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGscModal(false)}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {data?.gscConfig?.lastSyncAt && (
              <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Dernière synchro ({formatDateTime(data.gscConfig.lastSyncAt)}) :{' '}
                  <strong>{data.gscConfig.lastSyncSummary?.message || 'Effectuée'}</strong>
                </span>
              </div>
            )}

            <form onSubmit={(e) => void handleSaveGscConfig(e, false)} className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
                <label className="inline-flex items-center gap-2 font-bold text-slate-800 dark:text-slate-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={gscEnabled}
                    onChange={(e) => setGscEnabled(e.target.checked)}
                    className="rounded text-emerald-600"
                  />
                  <span>Activer Google Search Console</span>
                </label>

                <div className="flex items-center gap-1 p-1 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => setGscAuthMode('service_account')}
                    className={`px-2.5 py-1 rounded-md font-bold ${
                      gscAuthMode === 'service_account'
                        ? 'bg-slate-900 dark:bg-emerald-600 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Compte de Service (JSON)
                  </button>
                  <button
                    type="button"
                    onClick={() => setGscAuthMode('oauth_refresh')}
                    className={`px-2.5 py-1 rounded-md font-bold ${
                      gscAuthMode === 'oauth_refresh'
                        ? 'bg-slate-900 dark:bg-emerald-600 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    OAuth 2.0 (Refresh Token)
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Propriété Search Console (Site URL)
                </label>
                <input
                  type="text"
                  value={gscSiteUrl}
                  onChange={(e) => setGscSiteUrl(e.target.value)}
                  placeholder="sc-domain:whatsads.com ou https://whatsads.com/"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Astuce : utilisez <code className="font-mono">sc-domain:votredomaine.com</code> pour agréger tous les sous-domaines, ou cliquez sur « Tester » pour lister vos propriétés.
                </p>
              </div>

              {gscAuthMode === 'service_account' ? (
                <div className="space-y-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30">
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    <strong>Guide rapide :</strong> 1) Dans Google Cloud Console, activez <em>Google Search Console API</em> et créez un Compte de Service avec clé JSON. 2) Ajoutez l’email <code className="font-mono">...@...gserviceaccount.com</code> comme utilisateur dans <strong>Search Console → Paramètres → Utilisateurs</strong>. 3) Collez le fichier JSON ci-dessous.
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">
                        Importer ou coller le JSON du compte de service (recommandé)
                      </label>
                      <label className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 cursor-pointer hover:underline">
                        Charger fichier .json
                        <input
                          type="file"
                          accept=".json,application/json"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            void file.text().then((txt) => setGscServiceAccountJson(txt));
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                    <textarea
                      rows={3}
                      value={gscServiceAccountJson}
                      onChange={(e) => setGscServiceAccountJson(e.target.value)}
                      placeholder={
                        data?.gscConfig?.serviceAccountKeyConfigured
                          ? 'Clé privée déjà configurée et chiffrée (collez un nouveau JSON uniquement pour la remplacer)'
                          : '{"type":"service_account","client_email":"...","private_key":"-----BEGIN PRIVATE KEY-----..."}'
                      }
                      className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-[11px]"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                        Email compte de service (si saisie séparée)
                      </label>
                      <input
                        type="text"
                        value={gscServiceAccountEmail}
                        onChange={(e) => setGscServiceAccountEmail(e.target.value)}
                        placeholder="seo-sync@projet.iam.gserviceaccount.com"
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-[11px]"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                        Clé privée PEM {data?.gscConfig?.serviceAccountKeyConfigured ? '(configurée)' : ''}
                      </label>
                      <input
                        type="password"
                        value={gscServiceAccountKey}
                        onChange={(e) => setGscServiceAccountKey(e.target.value)}
                        placeholder={
                          data?.gscConfig?.serviceAccountKeyConfigured ? '•••••••• (chiffrée serveur)' : '-----BEGIN PRIVATE KEY-----'
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-[11px]"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30">
                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">OAuth Client ID</label>
                    <input
                      type="text"
                      value={gscOauthClientId}
                      onChange={(e) => setGscOauthClientId(e.target.value)}
                      placeholder="123456-abc.apps.googleusercontent.com"
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-[11px]"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                        Client Secret {data?.gscConfig?.oauthClientSecretConfigured ? '(configuré)' : ''}
                      </label>
                      <input
                        type="password"
                        value={gscOauthClientSecret}
                        onChange={(e) => setGscOauthClientSecret(e.target.value)}
                        placeholder={data?.gscConfig?.oauthClientSecretConfigured ? '••••••••' : 'GOCSPX-...'}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-[11px]"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                        Refresh Token {data?.gscConfig?.oauthRefreshTokenConfigured ? '(configuré)' : ''}
                      </label>
                      <input
                        type="password"
                        value={gscOauthRefreshToken}
                        onChange={(e) => setGscOauthRefreshToken(e.target.value)}
                        placeholder={data?.gscConfig?.oauthRefreshTokenConfigured ? '••••••••' : '1//0e...'}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-[11px]"
                      />
                    </div>
                  </div>
                </div>
              )}

              {gscTestSites.length > 0 && (
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="font-bold text-slate-700 dark:text-slate-200">Propriétés détectées (cliquez pour sélectionner) :</div>
                  <div className="flex flex-wrap gap-1.5">
                    {gscTestSites.map((s) => (
                      <button
                        key={s.siteUrl}
                        type="button"
                        onClick={() => setGscSiteUrl(s.siteUrl)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 font-mono text-[11px] font-bold text-emerald-800 dark:text-emerald-300"
                      >
                        {s.siteUrl} ({s.permissionLevel})
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2">
                  {(data?.gscConfig?.serviceAccountKeyConfigured || data?.gscConfig?.oauthRefreshTokenConfigured) && (
                    <button
                      type="button"
                      disabled={savingGsc}
                      onClick={(e) => void handleSaveGscConfig(e, true)}
                      className="h-9 px-3 rounded-xl border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 font-bold"
                    >
                      Effacer clés
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    disabled={savingGsc}
                    className="h-9 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 font-bold"
                  >
                    {savingGsc ? 'Enregistrement...' : 'Enregistrer'}
                  </button>
                  <button
                    type="button"
                    disabled={testingGsc}
                    onClick={() => void handleTestGscConnection()}
                    className="h-9 px-3.5 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 text-white font-bold"
                  >
                    {testingGsc ? 'Test...' : 'Tester connexion'}
                  </button>
                  <button
                    type="button"
                    disabled={syncingGsc}
                    onClick={() => void handleSyncGscData(30)}
                    className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingGsc ? 'animate-spin' : ''}`} />
                    {syncingGsc ? 'Synchronisation...' : 'Synchroniser (30j)'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 5: CSV IMPORT GOOGLE ADS / SEARCH CONSOLE */}
      {showCsvImportModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-xl w-full p-5 sm:p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Upload className="w-4 h-4 text-emerald-600" />
                  Importer Volumes Réels (Google Ads Keyword Planner ou Search Console CSV)
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Enrichissez instantanément votre Radar Mots-Clés avec des volumes mensuels exacts sans même attendre l’API.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCsvImportModal(false)}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleImportExternalMetrics(e)} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">Source des données</label>
                  <select
                    value={csvSourceType}
                    onChange={(e) => setCsvSourceType(e.target.value as 'google_ads' | 'search_console')}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold"
                  >
                    <option value="google_ads">Google Ads Keyword Planner</option>
                    <option value="search_console">Google Search Console (Export CSV)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Pays par défaut (si absent du CSV)
                  </label>
                  <select
                    value={csvCountryCode}
                    onChange={(e) => setCsvCountryCode(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold"
                  >
                    {PRIORITY_COUNTRIES.map((c) => (
                      <option key={c.countryCode} value={c.countryCode}>
                        {c.countryName} ({c.countryCode})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold text-slate-700 dark:text-slate-200">Contenu CSV / TSV</label>
                  <label className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 cursor-pointer hover:underline">
                    Charger un fichier .csv / .tsv
                    <input
                      type="file"
                      accept=".csv,.tsv,.txt"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        void file.text().then((txt) => setCsvText(txt));
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
                <textarea
                  rows={6}
                  required
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder={
                    csvSourceType === 'google_ads'
                      ? 'Keyword,Avg. monthly searches,Competition\npublicité whatsapp bénin,1200,Low\nmonétiser statut whatsapp cotonou,480,Low'
                      : 'Query,Clicks,Impressions,CTR,Position\npublicité whatsapp cotonou,38,940,4.0%,6.2'
                  }
                  className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-[11px]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCsvImportModal(false)}
                  className="h-9 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={importingCsv || !csvText.trim()}
                  className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                >
                  {importingCsv ? 'Importation...' : 'Importer les volumes réels'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 6: TREND-TO-AD CAMPAIGN BRIEF & STUDIO IA PROMPT */}
      {trendBrief && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-xl w-full p-5 sm:p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Wand2 className="w-4 h-4 text-emerald-600" />
                  Brief Trend-to-Ad &amp; Prompt Studio IA
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
                  {trendBrief.countryCode} · Canal recommandé : {trendBrief.recommendedChannel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTrendBrief(null)}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <div className="font-bold text-slate-700 dark:text-slate-200 mb-1">Titre de campagne suggéré</div>
                <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 font-semibold text-slate-900 dark:text-white">
                  {trendBrief.campaignTitle}
                </div>
              </div>
              <div>
                <div className="font-bold text-slate-700 dark:text-slate-200 mb-1">Angle publicitaire &amp; accroche</div>
                <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 leading-relaxed">
                  {trendBrief.adAngle}
                </div>
              </div>
              <div>
                <div className="font-bold text-slate-700 dark:text-slate-200 mb-1">Prompt prêt pour Studio IA WhatsAds</div>
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 font-mono text-[11px] text-slate-800 dark:text-slate-100 leading-relaxed">
                  {trendBrief.studioPrompt}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(trendBrief.studioPrompt).then(
                    () => onMessage('Prompt Studio IA copié dans le presse-papiers.'),
                    () => onError('Copie bloquée par le navigateur.')
                  );
                }}
                className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                Copier le prompt Studio IA
              </button>
              <button
                type="button"
                onClick={() => setTrendBrief(null)}
                className="h-9 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
