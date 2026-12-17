import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Activity,
  BarChart3,
  Bot,
  CheckCircle2,
  Copy,
  ExternalLink,
  Flame,
  Globe,
  HelpCircle,
  Image as ImageIcon,
  KeyRound,
  Layers,
  Link2,
  Mail,
  MessageSquare,
  Phone,
  RefreshCw,
  Save,
  Scale,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Upload,
  Users,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime, formatSmartMoney } from '../lib/formatters.ts';
import { uploadMediaFile } from '../lib/mediaUpload.ts';
import {
  DEFAULT_SITE_CONFIG,
  refreshSiteConfig,
  setSiteConfigSnapshot,
  type PublicSiteConfig,
} from '../lib/siteConfig.ts';
import { AdminFaqManager } from './AdminFaqManager.tsx';
import { AdminLegalContentManager } from './AdminLegalContentManager.tsx';
import { AdminSeoWarRoom } from './AdminSeoWarRoom.tsx';

interface AdminSiteSettingsState extends PublicSiteConfig {
  smtpEnabled: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPassConfigured: boolean;
  smtpFromName: string;
  smtpFromEmail: string;
  otpLength: number;
  otpExpiryMinutes: number;
  otpMaxAttempts: number;
  otpSendViaEmail: boolean;
  twilioEnabled: boolean;
  twilioAccountSid: string;
  twilioAuthTokenConfigured: boolean;
  twilioFromNumber: string;
}

interface GenuisAnalyticsSummary {
  summary7d: { totalEvents: number; pageviews: number; contactSubmits: number; uniqueVisitors: number };
  summary30d: { totalEvents: number; pageviews: number; uniqueVisitors: number };
  topPages: Array<{ pagePath: string; hits: number; avgDwellSec?: number | null; avgScrollPct?: number | null }>;
  byDevice: Array<{ deviceType: string; hits: number }>;
  byCountry: Array<{ countryCode: string; hits: number }>;
  byCity?: Array<{ city: string; countryCode: string; hits: number }>;
  byOs?: Array<{ osName: string; hits: number }>;
  byBrowser?: Array<{ browserName: string; hits: number }>;
  bySource?: Array<{ source: string; hits: number }>;
  topServices?: Array<{ serviceTag: string; hits: number; avgDwellSec: number | null }>;
  navigationFlows?: Array<{ fromPath: string; toPath: string; transitions: number }>;
  dailyTrend: Array<{ day: string; totalHits: number; uniqueVisitors: number }>;
  contactMessages: Array<{
    id: string;
    name: string;
    email: string;
    phone: string | null;
    topic: string;
    message: string;
    status: 'new' | 'replied' | 'archived';
    created_at: string;
  }>;
  geniisTraffic?: {
    days: number;
    humanTraffic: {
      visitors30d: number;
      visitors7d: number;
      pageviews30d: number;
      pageviews7d: number;
      newVisitors30d: number;
      returningVisitors30d: number;
      avgDwellSec: number;
      avgScrollPct: number;
      geniisShareOfTrafficPct: number;
      topLandingPages: Array<{ pagePath: string; hits: number; avgDwellSec: number }>;
      byCountry: Array<{ countryCode: string; hits: number }>;
      byDevice: Array<{ deviceType: string; hits: number }>;
      dailyTrend: Array<{ day: string; geniisHits: number; totalSiteHits: number }>;
    };
    bridgeFunnel: {
      oauthStartedCount: number;
      linkedAdvertisersCount: number;
      studioGenerationsCount: number;
      preparedIntentsCount: number;
      submittedCampaignsCount: number;
      overallConversionPct: number;
    };
    organizationsAndAgents: {
      linkedOrganizationsCount: number;
      activeTokensCount: number;
      autopilotPendingCount: number;
      autopilotAppliedCount: number;
      webhooksSentCount: number;
      webhooksFailedCount: number;
      topOrganizations: Array<{
        geniisOrganizationId: string;
        intentsCount: number;
        submittedCount: number;
        budgetReservedMinor: number;
        currency: string;
        lastActivityAt: string;
      }>;
    };
    revenueAttribution: {
      totalEscrowReservedMinor: number;
      totalSpentMinor: number;
      primaryCurrency: string;
      geniisShareOfPlatformBudgetPct: number;
      worthVerifiedViews: number;
      validatedImpressions: number;
      validatedClicks: number;
      leadsCaptured: number;
    };
    hotBuyers: Array<{
      visitorKey: string;
      displayLabel: string;
      isGeniisOrigin: boolean;
      intentScore: number;
      intentTemperature: 'brulant' | 'chaud' | 'tiede' | 'froid';
      probablePersona: string;
      primaryObjective: string;
      frictionPoint: string | null;
      recommendedNextAction: string;
      countryCode: string;
      city: string;
      totalTimeSec: number;
      lastSeenAt: string;
    }>;
  };
}

export type AdminSiteSubTab = 'identity' | 'seo' | 'war_room' | 'analytics' | 'smtp_otp' | 'faq' | 'legal';

interface AdminSiteSettingsPanelProps {
  onMessage: (msg: string | null) => void;
  onError: (err: string | null) => void;
  initialSubTab?: AdminSiteSubTab;
}

const DEFAULT_ADMIN_SITE_STATE: AdminSiteSettingsState = {
  ...DEFAULT_SITE_CONFIG,
  smtpEnabled: false,
  smtpHost: '',
  smtpPort: 587,
  smtpSecure: false,
  smtpUser: '',
  smtpPassConfigured: false,
  smtpFromName: 'WhatsAds Support',
  smtpFromEmail: 'assistance@whatsads.com',
  otpLength: 6,
  otpExpiryMinutes: 5,
  otpMaxAttempts: 5,
  otpSendViaEmail: true,
  twilioEnabled: false,
  twilioAccountSid: '',
  twilioAuthTokenConfigured: false,
  twilioFromNumber: '',
};

const ABOUT_HERO_PRESETS = [
  {
    label: '🏢 Siège Africain Genuis Box (Cotonou)',
    desc: 'Décor d’entreprise africaine, boiseries, art contemporain & baies vitrées tropicales',
    url: '/src/assets/images/african_corporate_team_1795994884519.jpg',
  },
  {
    label: '🎨 Studio & Régie WhatsAds',
    desc: 'Plateau opérationnel et écrans de contrôle de campagnes',
    url: '/src/assets/images/hero_whatsads_studio_1795363462796.jpg',
  },
  {
    label: '📱 Équipe Créative & Médias',
    desc: 'Créateurs et stratèges en séance de travail',
    url: '/src/assets/images/about_genuis_team_1795994640816.jpg',
  },
  {
    label: '🌍 Pôle International Genuis Box',
    desc: 'Équipe multi-culturelle et connectivité internationale',
    url: '/src/assets/images/hero_global_diverse_team_1795364773812.jpg',
  },
];

export function AdminSiteSettingsPanel({
  onMessage,
  onError,
  initialSubTab = 'identity',
}: AdminSiteSettingsPanelProps) {
  const [subTab, setSubTab] = useState<AdminSiteSubTab>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);
  const [form, setForm] = useState<AdminSiteSettingsState>(DEFAULT_ADMIN_SITE_STATE);
  const [smtpPassInput, setSmtpPassInput] = useState('');
  const [clearSmtpPass, setClearSmtpPass] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingOg, setUploadingOg] = useState(false);
  const [uploadingAboutHero, setUploadingAboutHero] = useState(false);

  // Analytics & Contact inbox state
  const [analytics, setAnalytics] = useState<GenuisAnalyticsSummary | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);

  // SMTP & Twilio Test state
  const [testEmailTo, setTestEmailTo] = useState('');
  const [testingSmtp, setTestingSmtp] = useState(false);
  const [twilioTokenInput, setTwilioTokenInput] = useState('');
  const [clearTwilioToken, setClearTwilioToken] = useState(false);
  const [testPhoneTo, setTestPhoneTo] = useState('');
  const [testingTwilio, setTestingTwilio] = useState(false);

  // OTP Generator state
  const [otpTargetEmail, setOtpTargetEmail] = useState('');
  const [otpTargetPhone, setOtpTargetPhone] = useState('');
  const [otpPurpose, setOtpPurpose] = useState('support_verify');
  const [otpDeliverEmail, setOtpDeliverEmail] = useState(false);
  const [otpDeliverSms, setOtpDeliverSms] = useState(false);
  const [generatingOtp, setGeneratingOtp] = useState(false);
  const [generatedOtpResult, setGeneratedOtpResult] = useState<{
    otpCode: string;
    targetEmail: string;
    targetPhone?: string | null;
    targetName: string;
    expiresAt: string;
    emailDelivered: boolean;
    smsDelivered?: boolean;
  } | null>(null);

  const onErrorRef = useRef(onError);
  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  const loadSettings = useCallback((silent = false) => {
    if (!silent) setLoading(true);
    apiRequest<{ settings: AdminSiteSettingsState }>('/api/v1/admin/site-settings')
      .then((res) => {
        if (res.settings) {
          setForm({ ...DEFAULT_ADMIN_SITE_STATE, ...res.settings });
        }
      })
      .catch((err: unknown) => {
        if (!silent) {
          onErrorRef.current(err instanceof Error ? err.message : 'Impossible de charger les réglages du site.');
        }
      })
      .finally(() => {
        if (!silent) setLoading(false);
      });
  }, []);

  const loadAnalytics = useCallback(() => {
    setLoadingAnalytics(true);
    apiRequest<GenuisAnalyticsSummary>('/api/v1/admin/site-settings/genuis-analytics')
      .then(setAnalytics)
      .catch(() => {})
      .finally(() => setLoadingAnalytics(false));
  }, []);

  useEffect(() => {
    loadSettings();
    loadAnalytics();
  }, [loadSettings, loadAnalytics]);

  const handleSave = async (e?: FormEvent) => {
    e?.preventDefault();
    setSaving(true);
    onMessage(null);
    onError(null);
    try {
      const payload: Record<string, unknown> = {
        ...form,
        ...(smtpPassInput.trim() ? { smtpPass: smtpPassInput.trim() } : {}),
        ...(clearSmtpPass ? { clearSmtpPass: true } : {}),
        ...(twilioTokenInput.trim() ? { twilioAuthToken: twilioTokenInput.trim() } : {}),
        ...(clearTwilioToken ? { clearTwilioAuthToken: true } : {}),
      };
      const res = await apiRequest<{ updated: boolean; settings: AdminSiteSettingsState }>(
        '/api/v1/admin/site-settings',
        {
          method: 'PUT',
          body: payload,
        }
      );
      if (res.settings) {
        setForm({ ...DEFAULT_ADMIN_SITE_STATE, ...res.settings });
        setSiteConfigSnapshot(res.settings);
      }
      setSmtpPassInput('');
      setClearSmtpPass(false);
      setTwilioTokenInput('');
      setClearTwilioToken(false);
      await refreshSiteConfig(true);
      onMessage('Réglages du site, coordonnées, SEO, Analytics, SMTP, Twilio et OTP enregistrés et appliqués en direct.');
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde des réglages du site.');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadAsset = async (file: File, target: 'logo' | 'og' | 'about_hero') => {
    if (target === 'logo') setUploadingLogo(true);
    else if (target === 'og') setUploadingOg(true);
    else setUploadingAboutHero(true);
    onError(null);
    try {
      const uploaded = await uploadMediaFile(file);
      if (target === 'logo') {
        setForm((prev) => ({
          ...prev,
          siteLogoUrl: uploaded.secureUrl,
          siteFaviconUrl: uploaded.secureUrl,
        }));
        onMessage('Logo compressé et importé. Cliquez sur « Enregistrer les réglages » pour le publier partout.');
      } else if (target === 'og') {
        setForm((prev) => ({ ...prev, ogImageUrl: uploaded.secureUrl }));
        onMessage('Image OpenGraph importée. Pensez à enregistrer.');
      } else {
        setForm((prev) => ({ ...prev, aboutHeroImageUrl: uploaded.secureUrl }));
        onMessage('Photo d’illustration de la page « À propos » importée. Pensez à enregistrer les réglages.');
      }
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Erreur lors de l’import de l’image.');
    } finally {
      if (target === 'logo') setUploadingLogo(false);
      else if (target === 'og') setUploadingOg(false);
      else setUploadingAboutHero(false);
    }
  };

  const handleTestSmtp = async () => {
    if (!testEmailTo.trim()) {
      onError('Indiquez une adresse email destinataire pour tester l’envoi SMTP.');
      return;
    }
    setTestingSmtp(true);
    onMessage(null);
    onError(null);
    try {
      // Save current settings first so test uses the latest values
      await apiRequest('/api/v1/admin/site-settings', {
        method: 'PUT',
        body: {
          ...form,
          ...(smtpPassInput.trim() ? { smtpPass: smtpPassInput.trim() } : {}),
        },
      });
      const res = await apiRequest<{ sent: boolean; to: string; messageId?: string }>(
        '/api/v1/admin/site-settings/test-smtp',
        {
          method: 'POST',
          body: { to: testEmailTo.trim() },
        }
      );
      onMessage(`Email de test SMTP envoyé avec succès à ${res.to} (ID: ${res.messageId || 'OK'}).`);
      loadSettings();
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Échec du test SMTP.');
    } finally {
      setTestingSmtp(false);
    }
  };

  const handleTestTwilio = async () => {
    if (!testPhoneTo.trim()) {
      onError('Indiquez un numéro mobile E.164 (ex: +2290197000000) pour tester Twilio Lookup & SMS.');
      return;
    }
    setTestingTwilio(true);
    onMessage(null);
    onError(null);
    try {
      await apiRequest('/api/v1/admin/site-settings', {
        method: 'PUT',
        body: {
          ...form,
          ...(twilioTokenInput.trim() ? { twilioAuthToken: twilioTokenInput.trim() } : {}),
        },
      });
      const res = await apiRequest<{
        sent: boolean;
        to: string;
        lineType?: string;
        carrier?: string | null;
        sid?: string;
        reason?: string;
      }>('/api/v1/admin/site-settings/test-twilio', {
        method: 'POST',
        body: { to: testPhoneTo.trim() },
      });
      onMessage(
        `SMS test Twilio envoyé vers ${res.to} (Type: ${res.lineType || 'mobile'}${
          res.carrier ? `, Opérateur: ${res.carrier}` : ''
        }, SID: ${res.sid || 'OK'}).`
      );
      loadSettings();
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Échec du test Twilio Lookup / SMS.');
    } finally {
      setTestingTwilio(false);
    }
  };

  const handleGenerateOtp = async (e: FormEvent) => {
    e.preventDefault();
    setGeneratingOtp(true);
    onMessage(null);
    onError(null);
    setGeneratedOtpResult(null);
    try {
      const res = await apiRequest<{
        otpCode: string;
        targetEmail: string;
        targetPhone?: string | null;
        targetName: string;
        expiresAt: string;
        emailDelivered: boolean;
        smsDelivered?: boolean;
      }>('/api/v1/admin/otp/generate', {
        method: 'POST',
        body: {
          email: otpTargetEmail.trim() || undefined,
          phone: otpTargetPhone.trim() || undefined,
          purpose: otpPurpose,
          sendEmail: otpDeliverEmail,
          sendSms: otpDeliverSms,
        },
      });
      setGeneratedOtpResult(res);
      onMessage(`Code OTP généré pour ${res.targetPhone || res.targetEmail} et notifié dans l’espace utilisateur.`);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Impossible de générer le code OTP.');
    } finally {
      setGeneratingOtp(false);
    }
  };

  const updateContactMessageStatus = async (id: string, status: 'new' | 'replied' | 'archived') => {
    try {
      await apiRequest(`/api/v1/admin/contact-messages/${id}`, {
        method: 'PATCH',
        body: { status },
      });
      loadAnalytics();
    } catch {
      // ignore
    }
  };

  // Genuis SEO live scoring checklist
  const genuisSeoAudit = useMemo(() => {
    const titleLen = form.seoTitle.trim().length;
    const descLen = form.seoDescription.trim().length;
    const checks = [
      {
        label: 'Titre SEO optimal (30 à 75 caractères)',
        ok: titleLen >= 30 && titleLen <= 75,
        detail: `${titleLen} car.`,
      },
      {
        label: 'Meta Description détaillée (110 à 180 caractères)',
        ok: descLen >= 110 && descLen <= 180,
        detail: `${descLen} car.`,
      },
      {
        label: 'Mots-clés cibles & Genuis SEO renseignés',
        ok: form.seoKeywords.trim().length >= 15 && form.genuisSeoFocusKeywords.trim().length >= 8,
        detail: form.genuisSeoEnabled ? 'Genuis SEO Actif' : 'Inactif',
      },
      {
        label: 'OpenGraph & Image sociale configurés',
        ok: Boolean(form.ogTitle.trim() && form.ogImageUrl.trim()),
        detail: form.ogImageUrl ? 'Prêt' : 'Manquant',
      },
      {
        label: 'Données structurées Schema.org (JSON-LD)',
        ok: form.schemaJsonLdEnabled,
        detail: form.schemaJsonLdEnabled ? 'Activé' : 'Désactivé',
      },
      {
        label: 'Directives robots.txt & Sitemap XML',
        ok: form.robotsTxt.includes('User-agent') && form.robotsTxt.toLowerCase().includes('sitemap:'),
        detail: '/robots.txt + /sitemap.xml',
      },
    ];
    const score = Math.round((checks.filter((c) => c.ok).length / checks.length) * 100);
    return { score, checks };
  }, [form]);

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center text-xs text-slate-500">
        Chargement des réglages du site, SEO, Analytics et SMTP/OTP...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Sub-navigation bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-2 flex flex-wrap gap-1.5 shadow-2xs">
        {[
          { id: 'identity', label: 'Identité, Logo & Contact', icon: Globe },
          { id: 'seo', label: 'SEO Complet, robots.txt & Genuis SEO', icon: Search },
          { id: 'war_room', label: 'Genuis SEO War Room & Audit IA', icon: Sparkles },
          { id: 'analytics', label: 'Google Analytics & Genuis Analytics', icon: BarChart3 },
          { id: 'smtp_otp', label: 'SMTP, Mail & Génération OTP', icon: Mail },
          { id: 'faq', label: 'FAQ Dynamique', icon: HelpCircle },
          { id: 'legal', label: 'Pages Légales & À Propos', icon: Scale },
        ].map((item) => {
          const Icon = item.icon;
          const active = subTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubTab(item.id as typeof subTab)}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors ${
                active
                  ? 'bg-slate-900 dark:bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {subTab === 'faq' && <AdminFaqManager onMessage={onMessage} onError={onError} />}
      {subTab === 'legal' && <AdminLegalContentManager onMessage={onMessage} onError={onError} />}
      {subTab === 'war_room' && (
        <AdminSeoWarRoom
          onMessage={onMessage}
          onError={onError}
          onNavigateSubTab={setSubTab}
          onSettingsUpdated={() => loadSettings(true)}
        />
      )}

      {/* Main Form Wrapper */}
      {subTab !== 'faq' && subTab !== 'war_room' && subTab !== 'legal' && (
      <form onSubmit={handleSave} className="space-y-6">
        {/* SUB-TAB 1: IDENTITY, LOGO & CONTACT */}
        {subTab === 'identity' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Brand & Logo Card */}
              <div className="lg:col-span-6 bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xs">
                <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
                  <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                    <ImageIcon className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">Identité, Logo &amp; Description du Site</h3>
                    <p className="text-[11px] text-slate-500">
                      Mise à jour en direct sur l’entête, le footer, les tableaux de bord et le favicon.
                    </p>
                  </div>
                </div>

                {/* Live Logo Preview + Uploader */}
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-14 h-14 rounded-2xl bg-white border border-emerald-200 p-1.5 flex items-center justify-center shrink-0 shadow-2xs">
                      <img
                        src={form.siteLogoUrl || DEFAULT_SITE_CONFIG.siteLogoUrl}
                        alt="Logo du site"
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900 truncate">{form.siteName}</div>
                      <div className="text-[11px] text-slate-500 truncate">{form.siteTagline}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      {uploadingLogo ? 'Compression...' : 'Changer le logo'}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleUploadAsset(f, 'logo');
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          siteLogoUrl: DEFAULT_SITE_CONFIG.siteLogoUrl,
                          siteFaviconUrl: DEFAULT_SITE_CONFIG.siteFaviconUrl,
                        }))
                      }
                      className="px-2.5 py-2 rounded-xl border border-slate-300 text-[11px] font-semibold text-slate-600 hover:bg-white"
                    >
                      Défaut
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Nom du site</label>
                    <input
                      type="text"
                      value={form.siteName}
                      onChange={(e) => setForm({ ...form, siteName: e.target.value })}
                      className="w-full h-10 border border-slate-300 rounded-xl px-3"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Slogan / Signature</label>
                    <input
                      type="text"
                      value={form.siteTagline}
                      onChange={(e) => setForm({ ...form, siteTagline: e.target.value })}
                      className="w-full h-10 border border-slate-300 rounded-xl px-3"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Raison sociale / Entité juridique</label>
                    <input
                      type="text"
                      value={form.companyLegalName}
                      onChange={(e) => setForm({ ...form, companyLegalName: e.target.value })}
                      placeholder="GROUPE GENUIS BOX SARL"
                      className="w-full h-10 border border-slate-300 rounded-xl px-3"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Mention « Développé par » (Footer)</label>
                    <input
                      type="text"
                      value={form.developerCreditName}
                      onChange={(e) => setForm({ ...form, developerCreditName: e.target.value })}
                      placeholder="Genuis Box"
                      className="w-full h-10 border border-slate-300 rounded-xl px-3"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-bold text-slate-700 mb-1">Copyright dynamique (Footer &amp; Pages)</label>
                    <input
                      type="text"
                      value={form.copyrightText}
                      onChange={(e) => setForm({ ...form, copyrightText: e.target.value })}
                      placeholder="Copyright {year} {siteName} / {companyLegalName}."
                      className="w-full h-10 border border-slate-300 rounded-xl px-3"
                    />
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      Tokens : {'{year}'}, {'{siteName}'}, {'{companyLegalName}'}, {'{developerCreditName}'}
                    </p>
                  </div>
                </div>

                <div className="text-xs">
                  <label className="block font-bold text-slate-700 mb-1">URL du Logo (ou chemin local)</label>
                  <input
                    type="text"
                    value={form.siteLogoUrl}
                    onChange={(e) => setForm({ ...form, siteLogoUrl: e.target.value })}
                    className="w-full h-10 font-mono text-[11px] border border-slate-300 rounded-xl px-3"
                  />
                </div>

                <div className="text-xs">
                  <label className="block font-bold text-slate-700 mb-1">Description complète du site</label>
                  <textarea
                    rows={3}
                    value={form.siteDescription}
                    onChange={(e) => setForm({ ...form, siteDescription: e.target.value })}
                    className="w-full border border-slate-300 rounded-xl p-3"
                  />
                </div>

                <div className="text-xs pt-2 border-t border-slate-100">
                  <label className="block font-bold text-slate-700 mb-1">
                    Thème par défaut du site (pour les nouveaux visiteurs)
                  </label>
                  <select
                    value={form.defaultThemeMode || 'light'}
                    onChange={(e) =>
                      setForm({ ...form, defaultThemeMode: e.target.value as 'light' | 'dark' | 'auto' })
                    }
                    className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white font-semibold text-slate-800"
                  >
                    <option value="light">☀️ Mode Clair (Par défaut WhatsAds)</option>
                    <option value="auto">📱 Automatique (Selon le téléphone ou système du visiteur)</option>
                    <option value="dark">🌙 Mode Sombre (Obsidienne &amp; Bleu ardoise de luxe)</option>
                  </select>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Pris en compte automatiquement lors de la première visite. Les utilisateurs peuvent ensuite basculer en 1 clic via le toggle.
                  </p>
                </div>
              </div>

              {/* Public Contact Info Card */}
              <div className="lg:col-span-6 bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xs">
                <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
                  <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                    <Phone className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">Coordonnées Publiques (Page Contact)</h3>
                    <p className="text-[11px] text-slate-500">
                      Affichées sur la page Contact, le bas de page et les fiches légales.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Téléphone Principal</label>
                    <input
                      type="text"
                      value={form.contactPhonePrimary}
                      onChange={(e) => setForm({ ...form, contactPhonePrimary: e.target.value })}
                      placeholder="+2290140355823"
                      className="w-full h-10 font-mono border border-slate-300 rounded-xl px-3"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Téléphone Secondaire</label>
                    <input
                      type="text"
                      value={form.contactPhoneSecondary}
                      onChange={(e) => setForm({ ...form, contactPhoneSecondary: e.target.value })}
                      placeholder="0196567436"
                      className="w-full h-10 font-mono border border-slate-300 rounded-xl px-3"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Email d’Assistance</label>
                    <input
                      type="email"
                      value={form.contactEmail}
                      onChange={(e) => {
                        const nextEmail = e.target.value;
                        setForm((prev) => {
                          const prevMain = prev.contactEmail.trim().toLowerCase();
                          const prevPrivacy = prev.contactPrivacyEmail.trim().toLowerCase();
                          const prevLegal = prev.contactLegalEmail.trim().toLowerCase();
                          const prevSmtp = prev.smtpFromEmail.trim().toLowerCase();
                          const syncPrivacy =
                            !prevPrivacy ||
                            prevPrivacy === DEFAULT_SITE_CONFIG.contactPrivacyEmail.toLowerCase() ||
                            prevPrivacy === prevMain;
                          const syncLegal =
                            !prevLegal ||
                            prevLegal === DEFAULT_SITE_CONFIG.contactLegalEmail.toLowerCase() ||
                            prevLegal === prevMain;
                          const syncSmtp =
                            !prevSmtp ||
                            prevSmtp === DEFAULT_SITE_CONFIG.contactEmail.toLowerCase() ||
                            prevSmtp === prevMain;
                          return {
                            ...prev,
                            contactEmail: nextEmail,
                            contactPrivacyEmail: syncPrivacy ? nextEmail : prev.contactPrivacyEmail,
                            contactLegalEmail: syncLegal ? nextEmail : prev.contactLegalEmail,
                            smtpFromEmail: syncSmtp ? nextEmail : prev.smtpFromEmail,
                          };
                        });
                      }}
                      placeholder="assistance@whatsads.com"
                      className="w-full h-10 font-mono border border-slate-300 rounded-xl px-3"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Numéro WhatsApp Support</label>
                    <input
                      type="text"
                      value={form.contactWhatsapp}
                      onChange={(e) => setForm({ ...form, contactWhatsapp: e.target.value })}
                      placeholder="+2290140355823"
                      className="w-full h-10 font-mono border border-slate-300 rounded-xl px-3"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Adresse Physique / Siège</label>
                    <input
                      type="text"
                      value={form.contactAddress}
                      onChange={(e) => setForm({ ...form, contactAddress: e.target.value })}
                      placeholder="Cotonou (BÉNIN)"
                      className="w-full h-10 border border-slate-300 rounded-xl px-3"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Horaires d’assistance</label>
                    <input
                      type="text"
                      value={form.contactHours}
                      onChange={(e) => setForm({ ...form, contactHours: e.target.value })}
                      className="w-full h-10 border border-slate-300 rounded-xl px-3"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      Email DPO / Confidentialité
                      <span className="ml-1 font-normal text-[10px] text-slate-400">(Pages légales)</span>
                    </label>
                    <input
                      type="email"
                      value={form.contactPrivacyEmail}
                      onChange={(e) => setForm({ ...form, contactPrivacyEmail: e.target.value })}
                      placeholder={form.contactEmail || 'assistance@whatsads.com'}
                      className="w-full h-10 font-mono border border-slate-300 rounded-xl px-3"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      Email Juridique / Litiges
                      <span className="ml-1 font-normal text-[10px] text-slate-400">(Conditions)</span>
                    </label>
                    <input
                      type="email"
                      value={form.contactLegalEmail}
                      onChange={(e) => setForm({ ...form, contactLegalEmail: e.target.value })}
                      placeholder={form.contactEmail || 'assistance@whatsads.com'}
                      className="w-full h-10 font-mono border border-slate-300 rounded-xl px-3"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Délai réponse Support (SLA)</label>
                    <input
                      type="text"
                      value={form.supportSlaResponseTime}
                      onChange={(e) => setForm({ ...form, supportSlaResponseTime: e.target.value })}
                      placeholder="< 2h ouvrées"
                      className="w-full h-10 border border-slate-300 rounded-xl px-3"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Disponibilité Ligne directe / WhatsApp</label>
                    <input
                      type="text"
                      value={form.directLineResponseTime}
                      onChange={(e) => setForm({ ...form, directLineResponseTime: e.target.value })}
                      placeholder="Instantané"
                      className="w-full h-10 border border-slate-300 rounded-xl px-3"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Délai SLA Retraits</label>
                    <input
                      type="text"
                      value={form.withdrawalSlaLabel}
                      onChange={(e) => setForm({ ...form, withdrawalSlaLabel: e.target.value })}
                      placeholder="24h"
                      className="w-full h-10 border border-slate-300 rounded-xl px-3"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Frais retrait si dépassement SLA</label>
                    <input
                      type="text"
                      value={form.withdrawalFeeGracePct}
                      onChange={(e) => setForm({ ...form, withdrawalFeeGracePct: e.target.value })}
                      placeholder="0 %"
                      className="w-full h-10 border border-slate-300 rounded-xl px-3"
                    />
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 space-y-2.5 text-xs">
                  <div className="font-bold text-slate-800">Coordonnées Bancaires Bénéficiaire (Virements UEMOA / SEPA)</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Titulaire du compte</label>
                      <input
                        type="text"
                        value={form.bankTransferAccountHolder}
                        onChange={(e) => setForm({ ...form, bankTransferAccountHolder: e.target.value })}
                        placeholder="GROUPE GENUIS BOX SARL"
                        className="w-full h-10 border border-slate-300 rounded-xl px-3"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Banque bénéficiaire</label>
                      <input
                        type="text"
                        value={form.bankTransferBankName}
                        onChange={(e) => setForm({ ...form, bankTransferBankName: e.target.value })}
                        placeholder="BOA / ECOBANK BÉNIN"
                        className="w-full h-10 border border-slate-300 rounded-xl px-3"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">IBAN / RIB</label>
                      <input
                        type="text"
                        value={form.bankTransferIban}
                        onChange={(e) => setForm({ ...form, bankTransferIban: e.target.value })}
                        placeholder="BJ061 01001 001234567890 12"
                        className="w-full h-10 font-mono border border-slate-300 rounded-xl px-3"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Code BIC / SWIFT</label>
                      <input
                        type="text"
                        value={form.bankTransferSwift}
                        onChange={(e) => setForm({ ...form, bankTransferSwift: e.target.value })}
                        placeholder="ECOCBJBJ"
                        className="w-full h-10 font-mono border border-slate-300 rounded-xl px-3"
                      />
                    </div>
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-950 space-y-1">
                  <div className="font-bold">Aperçu direct sur la page Contact &amp; Fiches Légales :</div>
                  <div className="font-mono text-[11px]">
                    📞 {form.contactPhonePrimary}
                    {form.contactPhoneSecondary ? ` / ${form.contactPhoneSecondary}` : ''} · ✉️ {form.contactEmail} · 📍 {form.contactAddress}
                  </div>
                  <div className="font-mono text-[11px] text-emerald-900">
                    🛡️ DPO : {form.contactPrivacyEmail || form.contactEmail} · ⚖️ Légal : {form.contactLegalEmail || form.contactEmail} · ⏱️ Support : {form.supportSlaResponseTime} · 💸 Retrait : {form.withdrawalSlaLabel} ({form.withdrawalFeeGracePct})
                  </div>
                </div>
              </div>

              {/* About Page Hero Image & Corporate Decor Manager */}
              <div className="lg:col-span-12 bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                      <ImageIcon className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-extrabold text-slate-900">
                        Photo Principale &amp; Décor d'Entreprise (Page « À propos »)
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Choisissez la photo illustrant le siège et l’équipe Genuis Box / WhatsAds avec un décor d’entreprise africaine.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer transition-colors">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploadingAboutHero ? 'Importation...' : 'Téléverser une photo'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        disabled={uploadingAboutHero}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleUploadAsset(f, 'about_hero');
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          aboutHeroImageUrl: DEFAULT_SITE_CONFIG.aboutHeroImageUrl,
                        }))
                      }
                      className="px-2.5 py-2 rounded-xl border border-slate-300 text-[11px] font-semibold text-slate-600 hover:bg-white transition-colors"
                    >
                      Défaut africain
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  <div className="lg:col-span-5 space-y-2">
                    <div className="relative aspect-[4/3] rounded-2xl overflow-hidden border border-slate-300 bg-slate-900 shadow-sm">
                      <img
                        src={form.aboutHeroImageUrl || DEFAULT_SITE_CONFIG.aboutHeroImageUrl}
                        alt="Aperçu décor page À propos"
                        className="w-full h-full object-cover object-center"
                      />
                      <div className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-slate-950/80 text-[10px] font-mono font-bold text-emerald-400 backdrop-blur-xs">
                        Aperçu direct page À propos
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Format recommandé : 4:3 ou 16:9 paysage. L’image s’ajuste automatiquement sur mobile et ordinateur.
                    </p>
                  </div>

                  <div className="lg:col-span-7 space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Sélectionner une photo de référence dans la galerie :
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        {ABOUT_HERO_PRESETS.map((preset) => {
                          const isSelected =
                            (form.aboutHeroImageUrl || DEFAULT_SITE_CONFIG.aboutHeroImageUrl) === preset.url;
                          return (
                            <button
                              key={preset.url}
                              type="button"
                              onClick={() => setForm((prev) => ({ ...prev, aboutHeroImageUrl: preset.url }))}
                              className={`p-2.5 rounded-2xl border text-left transition-all flex items-center gap-2.5 ${
                                isSelected
                                  ? 'border-emerald-600 bg-emerald-50/80 text-emerald-950 ring-2 ring-emerald-600/20'
                                  : 'border-slate-200 bg-slate-50/70 hover:bg-white text-slate-700 hover:border-slate-300'
                              }`}
                            >
                              <img
                                src={preset.url}
                                alt={preset.label}
                                className="w-12 h-12 rounded-xl object-cover shrink-0 border border-slate-200"
                              />
                              <div className="min-w-0">
                                <div className="text-xs font-bold truncate text-slate-900">{preset.label}</div>
                                <div className="text-[11px] text-slate-500 line-clamp-2 leading-tight mt-0.5">
                                  {preset.desc}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="text-xs space-y-1">
                      <label className="block font-bold text-slate-700">URL ou chemin de l’image personnalisée</label>
                      <input
                        type="text"
                        value={form.aboutHeroImageUrl}
                        onChange={(e) => setForm({ ...form, aboutHeroImageUrl: e.target.value })}
                        placeholder="https://... ou /src/assets/images/..."
                        className="w-full h-10 font-mono text-[11px] border border-slate-300 rounded-xl px-3 bg-white"
                      />
                      <p className="text-[11px] text-slate-500">
                        Vous pouvez téléverser votre propre fichier ci-dessus ou saisir une URL externe HTTPS sécurisée.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Received Contact Messages Inbox */}
            <div className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-emerald-600" />
                  <h3 className="text-sm font-extrabold text-slate-900">
                    Messages reçus depuis la page Contact ({analytics?.contactMessages?.length || 0})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={loadAnalytics}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingAnalytics ? 'animate-spin' : ''}`} />
                  Actualiser
                </button>
              </div>

              {!analytics?.contactMessages?.length ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  Aucun message envoyé depuis le formulaire Contact pour le moment.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-80 overflow-y-auto">
                  {analytics.contactMessages.map((m) => (
                    <div
                      key={m.id}
                      className="border border-slate-200 rounded-2xl p-3.5 text-xs flex flex-col sm:flex-row sm:items-start justify-between gap-3 bg-slate-50/50"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-extrabold text-slate-900">{m.name}</span>
                          <span className="font-mono text-emerald-700">{m.email}</span>
                          {m.phone && <span className="font-mono text-slate-500">{m.phone}</span>}
                          <span className="px-2 py-0.5 rounded-md bg-slate-200 text-slate-700 text-[10px] font-bold">
                            {m.topic}
                          </span>
                          <span className="text-[10px] text-slate-400">{formatDateTime(m.created_at)}</span>
                        </div>
                        <p className="text-slate-700 leading-relaxed whitespace-pre-line">{m.message}</p>
                      </div>
                      <select
                        value={m.status}
                        onChange={(e) =>
                          void updateContactMessageStatus(m.id, e.target.value as 'new' | 'replied' | 'archived')
                        }
                        className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-[11px] font-bold shrink-0"
                      >
                        <option value="new">Nouveau</option>
                        <option value="replied">Traité / Répondu</option>
                        <option value="archived">Archivé</option>
                      </select>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* SUB-TAB 2: COMPLETE SEO, ROBOTS.TXT & GENUIS SEO */}
        {subTab === 'seo' && (
          <div className="space-y-6">
            {/* Genuis SEO Live Audit Bar */}
            <div className="bg-slate-900 text-white rounded-3xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 flex items-center justify-center shrink-0">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-extrabold">Genuis SEO — Audit &amp; Référencement Intelligent</h3>
                      <span className="px-2 py-0.5 rounded-md bg-emerald-500 text-slate-950 font-mono text-xs font-extrabold">
                        Score {genuisSeoAudit.score}/100
                      </span>
                    </div>
                    <p className="text-xs text-slate-300">
                      Contrôle en direct des balises Meta, OpenGraph, Twitter Card, Schema.org JSON-LD et robots.txt.
                    </p>
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-xs font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.genuisSeoEnabled}
                    onChange={(e) => setForm({ ...form, genuisSeoEnabled: e.target.checked })}
                    className="rounded text-emerald-500"
                  />
                  <span>Genuis SEO Actif</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                {genuisSeoAudit.checks.map((chk) => (
                  <div
                    key={chk.label}
                    className={`p-3 rounded-xl border flex items-start justify-between gap-2 ${
                      chk.ok
                        ? 'bg-emerald-950/50 border-emerald-500/30 text-emerald-100'
                        : 'bg-amber-950/40 border-amber-500/40 text-amber-100'
                    }`}
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <CheckCircle2
                        className={`w-4 h-4 shrink-0 mt-0.5 ${chk.ok ? 'text-emerald-400' : 'text-amber-400'}`}
                      />
                      <span className="leading-snug">{chk.label}</span>
                    </div>
                    <span className="font-mono text-[10px] font-bold shrink-0 opacity-85">{chk.detail}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Meta Tags & Indexing */}
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xs">
                <h3 className="text-sm font-extrabold text-slate-900 border-b border-slate-100 pb-3 flex items-center gap-2">
                  <Search className="w-4 h-4 text-emerald-600" />
                  Référencement Principal, Balises Meta &amp; Schema.org
                </h3>

                <div className="space-y-3.5 text-xs">
                  <div>
                    <div className="flex justify-between mb-1">
                      <label className="font-bold text-slate-700">Balise Title (&lt;title&gt;)</label>
                      <span className="font-mono text-[11px] text-slate-500">{form.seoTitle.length} / 75 car.</span>
                    </div>
                    <input
                      type="text"
                      value={form.seoTitle}
                      onChange={(e) => setForm({ ...form, seoTitle: e.target.value })}
                      className="w-full h-10 border border-slate-300 rounded-xl px-3 font-medium"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between mb-1">
                      <label className="font-bold text-slate-700">Meta Description (Google SERP)</label>
                      <span className="font-mono text-[11px] text-slate-500">{form.seoDescription.length} / 180 car.</span>
                    </div>
                    <textarea
                      rows={3}
                      value={form.seoDescription}
                      onChange={(e) => setForm({ ...form, seoDescription: e.target.value })}
                      className="w-full border border-slate-300 rounded-xl p-3"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Mots-clés SEO (meta keywords)</label>
                    <input
                      type="text"
                      value={form.seoKeywords}
                      onChange={(e) => setForm({ ...form, seoKeywords: e.target.value })}
                      className="w-full h-10 border border-slate-300 rounded-xl px-3"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Mots-clés Focus Genuis SEO</label>
                    <input
                      type="text"
                      value={form.genuisSeoFocusKeywords}
                      onChange={(e) => setForm({ ...form, genuisSeoFocusKeywords: e.target.value })}
                      placeholder="publicité whatsapp, monétiser statut..."
                      className="w-full h-10 border border-slate-300 rounded-xl px-3"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">
                        Domaine public de production / URL Canonique
                      </label>
                      <input
                        type="url"
                        value={form.seoCanonicalUrl}
                        onChange={(e) => setForm({ ...form, seoCanonicalUrl: e.target.value })}
                        placeholder="https://whatsads.com"
                        className="w-full h-10 font-mono text-[11px] border border-slate-300 rounded-xl px-3"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Directive Indexation (meta robots)</label>
                      <select
                        value={form.seoRobotsMeta}
                        onChange={(e) => setForm({ ...form, seoRobotsMeta: e.target.value })}
                        className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white font-mono"
                      >
                        <option value="index, follow">index, follow (Recommandé)</option>
                        <option value="index, nofollow">index, nofollow</option>
                        <option value="noindex, nofollow">noindex, nofollow (Privé)</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">OpenGraph Titre (og:title)</label>
                      <input
                        type="text"
                        value={form.ogTitle}
                        onChange={(e) => setForm({ ...form, ogTitle: e.target.value })}
                        className="w-full h-10 border border-slate-300 rounded-xl px-3"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Twitter Card &amp; Compte</label>
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={form.twitterCard}
                          onChange={(e) =>
                            setForm({ ...form, twitterCard: e.target.value as 'summary_large_image' | 'summary' })
                          }
                          className="h-10 border border-slate-300 rounded-xl px-2 bg-white text-[11px]"
                        >
                          <option value="summary_large_image">Large Image</option>
                          <option value="summary">Standard</option>
                        </select>
                        <input
                          type="text"
                          value={form.twitterSite}
                          onChange={(e) => setForm({ ...form, twitterSite: e.target.value })}
                          placeholder="@whatsads"
                          className="h-10 border border-slate-300 rounded-xl px-2.5 font-mono text-[11px]"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">OpenGraph Description (og:description)</label>
                    <textarea
                      rows={2}
                      value={form.ogDescription}
                      onChange={(e) => setForm({ ...form, ogDescription: e.target.value })}
                      className="w-full border border-slate-300 rounded-xl p-2.5"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Image Partage Social (og:image)</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={form.ogImageUrl}
                        onChange={(e) => setForm({ ...form, ogImageUrl: e.target.value })}
                        className="flex-1 min-w-0 h-10 font-mono text-[11px] border border-slate-300 rounded-xl px-3"
                      />
                      <label className="inline-flex items-center gap-1.5 px-3 h-10 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer shrink-0">
                        <Upload className="w-3.5 h-3.5" />
                        {uploadingOg ? 'Envoi...' : 'Importer'}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleUploadAsset(f, 'og');
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                  </div>

                  <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.schemaJsonLdEnabled}
                      onChange={(e) => setForm({ ...form, schemaJsonLdEnabled: e.target.checked })}
                      className="rounded text-emerald-600"
                    />
                    <span>
                      <strong className="text-slate-900">Injecter les données structurées Schema.org (Organization JSON-LD)</strong>
                      <span className="block text-[11px] text-slate-500">
                        Améliore l’affichage enrichi Google (nom, logo, téléphone Cotonou, email assistance).
                      </span>
                    </span>
                  </label>
                </div>
              </div>

              {/* robots.txt & Sitemap */}
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xs flex flex-col justify-between">
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                      <Bot className="w-4 h-4 text-emerald-600" />
                      Fichier robots.txt &amp; Sitemap XML
                    </h3>
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, robotsTxt: DEFAULT_SITE_CONFIG.robotsTxt })}
                      className="text-[11px] font-bold text-emerald-700 hover:underline"
                    >
                      Modèle optimal
                    </button>
                  </div>

                  <div className="text-xs space-y-2">
                    <label className="block font-bold text-slate-700">
                      Directives servies dynamiquement sur <code className="font-mono text-emerald-700">/robots.txt</code>
                    </label>
                    <textarea
                      rows={9}
                      value={form.robotsTxt}
                      onChange={(e) => setForm({ ...form, robotsTxt: e.target.value })}
                      className="w-full font-mono text-xs border border-slate-300 rounded-2xl p-3.5 bg-slate-950 text-emerald-300"
                    />
                  </div>

                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs space-y-2">
                    <div className="font-bold text-slate-800">Points d’accès SEO en direct :</div>
                    <div className="flex flex-wrap gap-2">
                      <a
                        href="/robots.txt"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-300 hover:border-emerald-500 font-mono text-[11px] font-bold text-slate-800"
                      >
                        /robots.txt <ExternalLink className="w-3 h-3" />
                      </a>
                      <a
                        href="/sitemap.xml"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-300 hover:border-emerald-500 font-mono text-[11px] font-bold text-slate-800"
                      >
                        /sitemap.xml <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* DEDICATED SECTION: TRAFIC, FUNNEL & ATTRIBUTION ÉCOSYSTÈME GENIIS */}
            <div className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 space-y-5 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-slate-900 text-emerald-400 flex items-center justify-center shrink-0">
                    <Link2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                      Rubrique Trafic &amp; Conversion « Écosystème Geniis »
                    </h3>
                    <p className="text-xs text-slate-500">
                      Mesure dédiée des visites humaines venant de Geniis, du funnel OAuth2 → Séquestre #ESC, des organisations/agents et des acheteurs chauds.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 font-mono font-bold text-emerald-800">
                    Part trafic Geniis : {analytics?.geniisTraffic?.humanTraffic.geniisShareOfTrafficPct ?? 0}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setSubTab('war_room')}
                    className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-[11px]"
                  >
                    Inspecter dans War Room
                  </button>
                </div>
              </div>

              {(() => {
                const gt = analytics?.geniisTraffic;
                const funnel = gt?.bridgeFunnel;
                const rev = gt?.revenueAttribution;
                const orgs = gt?.organizationsAndAgents;
                const human = gt?.humanTraffic;
                const funnelSteps = [
                  { label: '1. Ouverture Bridge OAuth', count: funnel?.oauthStartedCount ?? 0 },
                  { label: '2. Comptes Annonceurs liés', count: funnel?.linkedAdvertisersCount ?? 0 },
                  { label: '3. Créatifs Studio IA Bridge', count: funnel?.studioGenerationsCount ?? 0 },
                  { label: '4. Intentions préparées', count: funnel?.preparedIntentsCount ?? 0 },
                  { label: '5. Campagnes soumises (#ESC)', count: funnel?.submittedCampaignsCount ?? 0 },
                ];
                const maxFunnel = Math.max(1, ...funnelSteps.map((st) => st.count));

                return (
                  <div className="space-y-5">
                    {/* Geniis KPI Strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                      <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200">
                        <div className="text-emerald-800 font-semibold">Visiteurs Geniis (30j)</div>
                        <div className="text-xl font-extrabold font-mono text-emerald-950 mt-0.5 tabular-nums">
                          {(human?.visitors30d ?? 0).toLocaleString('fr-FR')}
                        </div>
                        <div className="text-[10.5px] text-emerald-700 mt-0.5">
                          {human?.newVisitors30d ?? 0} nouv. · {human?.returningVisitors30d ?? 0} rev.
                        </div>
                      </div>

                      <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                        <div className="text-slate-600 font-semibold">Pages vues Geniis</div>
                        <div className="text-xl font-extrabold font-mono text-slate-900 mt-0.5 tabular-nums">
                          {(human?.pageviews30d ?? 0).toLocaleString('fr-FR')}
                        </div>
                        <div className="text-[10.5px] text-slate-500 mt-0.5">
                          ⏱ {human?.avgDwellSec ?? 0}s moy. · scroll {human?.avgScrollPct ?? 0}%
                        </div>
                      </div>

                      <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                        <div className="text-slate-600 font-semibold">Annonceurs liés OAuth</div>
                        <div className="text-xl font-extrabold font-mono text-slate-900 mt-0.5 tabular-nums">
                          {(funnel?.linkedAdvertisersCount ?? 0).toLocaleString('fr-FR')}
                        </div>
                        <div className="text-[10.5px] text-slate-500 mt-0.5">
                          {orgs?.linkedOrganizationsCount ?? 0} org. Geniis actives
                        </div>
                      </div>

                      <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                        <div className="text-slate-600 font-semibold">Campagnes via Geniis</div>
                        <div className="text-xl font-extrabold font-mono text-emerald-700 mt-0.5 tabular-nums">
                          {(funnel?.submittedCampaignsCount ?? 0).toLocaleString('fr-FR')}
                        </div>
                        <div className="text-[10.5px] text-slate-500 mt-0.5">
                          Conversion funnel : {funnel?.overallConversionPct ?? 0}%
                        </div>
                      </div>

                      <div className="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-200">
                        <div className="text-indigo-800 font-semibold">Séquestre Geniis (#ESC)</div>
                        <div className="text-lg font-extrabold font-mono text-indigo-950 mt-0.5 tabular-nums truncate">
                          {formatSmartMoney(rev?.totalEscrowReservedMinor ?? 0, rev?.primaryCurrency || 'XOF')}
                        </div>
                        <div className="text-[10.5px] text-indigo-700 mt-0.5">
                          {rev?.geniisShareOfPlatformBudgetPct ?? 0}% du volume régie
                        </div>
                      </div>

                      <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200">
                        <div className="text-amber-900 font-semibold">Vues WORTH &amp; Clics</div>
                        <div className="text-xl font-extrabold font-mono text-amber-950 mt-0.5 tabular-nums">
                          {(rev?.worthVerifiedViews ?? 0).toLocaleString('fr-FR')}
                        </div>
                        <div className="text-[10.5px] text-amber-800 mt-0.5">
                          {rev?.validatedClicks ?? 0} clics · {rev?.leadsCaptured ?? 0} leads
                        </div>
                      </div>
                    </div>

                    {/* Funnel + Organizations/Agents + Hot Buyers */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
                      {/* 5-step Funnel */}
                      <div className="lg:col-span-4 p-4 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="font-extrabold text-slate-900 flex items-center gap-1.5">
                            <Layers className="w-4 h-4 text-emerald-600" />
                            Funnel Geniis → Campagne Active
                          </span>
                          <span className="font-mono font-bold text-emerald-700">
                            {funnel?.overallConversionPct ?? 0}%
                          </span>
                        </div>
                        <div className="space-y-2.5">
                          {funnelSteps.map((st, idx) => {
                            const pct = Math.max(4, Math.round((st.count / maxFunnel) * 100));
                            const prevCount = idx > 0 ? funnelSteps[idx - 1].count : st.count;
                            const stepConv =
                              idx === 0 || prevCount <= 0
                                ? null
                                : Math.min(100, Math.round((st.count / prevCount) * 100));
                            return (
                              <div key={st.label} className="space-y-1">
                                <div className="flex items-center justify-between text-[11px]">
                                  <span className="font-semibold text-slate-700">{st.label}</span>
                                  <span className="font-mono font-bold text-slate-900 tabular-nums">
                                    {st.count}
                                    {stepConv !== null ? ` (${stepConv}%)` : ''}
                                  </span>
                                </div>
                                <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-emerald-600 transition-all"
                                    style={{ width: `${st.count > 0 ? pct : 0}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-600">
                          <span>Webhooks HMAC : <strong className="text-emerald-700">{orgs?.webhooksSentCount ?? 0} OK</strong> · <strong className="text-rose-700">{orgs?.webhooksFailedCount ?? 0} KO</strong></span>
                          <span>Autopilot : <strong>{orgs?.autopilotAppliedCount ?? 0}</strong>/{(orgs?.autopilotPendingCount ?? 0) + (orgs?.autopilotAppliedCount ?? 0)}</span>
                        </div>
                      </div>

                      {/* Top Geniis Organizations & Sources */}
                      <div className="lg:col-span-4 p-4 rounded-2xl border border-slate-200 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="font-extrabold text-slate-900 flex items-center gap-1.5">
                            <Users className="w-4 h-4 text-emerald-600" />
                            Organisations Geniis &amp; Pages d’entrée
                          </span>
                          <span className="font-mono text-[11px] text-slate-500">
                            {orgs?.activeTokensCount ?? 0} jeton(s) actif(s)
                          </span>
                        </div>
                        {!orgs?.topOrganizations.length ? (
                          <p className="text-slate-400">
                            Aucune organisation Geniis n’a encore préparé d’intention Bridge.
                          </p>
                        ) : (
                          <div className="divide-y divide-slate-100 max-h-40 overflow-y-auto">
                            {orgs.topOrganizations.map((o) => (
                              <div key={o.geniisOrganizationId} className="py-1.5 flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="font-mono font-bold text-slate-900 truncate">
                                    {o.geniisOrganizationId}
                                  </div>
                                  <div className="text-[10.5px] text-slate-500">
                                    {o.intentsCount} intent(s) · {o.submittedCount} soumise(s)
                                  </div>
                                </div>
                                <span className="font-mono font-bold text-emerald-700 shrink-0 tabular-nums">
                                  {formatSmartMoney(o.budgetReservedMinor, o.currency)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="pt-2 border-t border-slate-100 space-y-1">
                          <div className="font-bold text-slate-700 text-[11px]">Pages d’entrée Geniis (30j)</div>
                          {!human?.topLandingPages.length ? (
                            <p className="text-slate-400 text-[11px]">Aucune page vue attribuée à Geniis pour le moment.</p>
                          ) : (
                            <ul className="space-y-1">
                              {human.topLandingPages.slice(0, 4).map((lp) => (
                                <li key={lp.pagePath} className="flex justify-between gap-2 font-mono text-[11px]">
                                  <span className="truncate text-slate-700">{lp.pagePath}</span>
                                  <span className="font-bold text-slate-900 shrink-0">
                                    {lp.hits} · {lp.avgDwellSec}s
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>

                      {/* Score d'Intention "Acheteurs Chauds" (0-100) */}
                      <div className="lg:col-span-4 p-4 rounded-2xl border border-slate-200 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="font-extrabold text-slate-900 flex items-center gap-1.5">
                            <Flame className="w-4 h-4 text-amber-500" />
                            Score d’Intention « Acheteurs Chauds »
                          </span>
                          <span className="text-[11px] font-bold text-slate-500">0–100</span>
                        </div>
                        {!gt?.hotBuyers?.length ? (
                          <p className="text-slate-400">
                            Aucun prospect chaud détecté sur la période.
                          </p>
                        ) : (
                          <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                            {gt.hotBuyers.map((hb) => (
                              <div
                                key={hb.visitorKey}
                                className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="font-bold text-slate-900 truncate flex items-center gap-1.5">
                                    <span className="truncate">{hb.displayLabel}</span>
                                    {hb.isGeniisOrigin && (
                                      <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9.5px] font-extrabold shrink-0">
                                        Geniis
                                      </span>
                                    )}
                                  </div>
                                  <span
                                    className={`px-2 py-0.5 rounded-md font-mono font-extrabold text-[10.5px] shrink-0 ${
                                      hb.intentScore >= 75
                                        ? 'bg-rose-100 text-rose-800'
                                        : 'bg-amber-100 text-amber-800'
                                    }`}
                                  >
                                    {hb.intentScore}/100 · {hb.intentTemperature}
                                  </span>
                                </div>
                                <div className="text-[10.5px] text-slate-600 line-clamp-1">
                                  {hb.primaryObjective}
                                </div>
                                <div className="text-[10px] text-slate-500 flex items-center justify-between gap-2">
                                  <span>{hb.city} ({hb.countryCode}) · ⏱ {hb.totalTimeSec}s</span>
                                  {hb.frictionPoint && (
                                    <span className="text-amber-700 font-semibold truncate max-w-[150px]">
                                      Frein : {hb.frictionPoint}
                                    </span>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {/* SUB-TAB 3: GOOGLE ANALYTICS & GENUIS ANALYTICS */}
        {subTab === 'analytics' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Google Analytics & GTM */}
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xs">
                <h3 className="text-sm font-extrabold text-slate-900 border-b border-slate-100 pb-3 flex items-center gap-2">
                  <Activity className="w-4 h-4 text-emerald-600" />
                  Google Analytics 4 &amp; Tag Manager
                </h3>

                <div className="space-y-3 text-xs">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Google Analytics 4 (Measurement ID)</label>
                    <input
                      type="text"
                      value={form.googleAnalyticsId}
                      onChange={(e) => setForm({ ...form, googleAnalyticsId: e.target.value.toUpperCase() })}
                      placeholder="G-XXXXXXXXXX"
                      className="w-full h-10 font-mono border border-slate-300 rounded-xl px-3"
                    />
                    <p className="text-[11px] text-slate-500 mt-1">
                      Format attendu : <code className="font-mono">G-XXXXXXXXXX</code>. Chargé automatiquement avec anonymisation IP.
                    </p>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Google Tag Manager ID (optionnel)</label>
                    <input
                      type="text"
                      value={form.googleTagManagerId}
                      onChange={(e) => setForm({ ...form, googleTagManagerId: e.target.value.toUpperCase() })}
                      placeholder="GTM-XXXXXXX"
                      className="w-full h-10 font-mono border border-slate-300 rounded-xl px-3"
                    />
                  </div>

                  <label className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.genuisAnalyticsEnabled}
                      onChange={(e) => setForm({ ...form, genuisAnalyticsEnabled: e.target.checked })}
                      className="mt-0.5 rounded text-emerald-600"
                    />
                    <span>
                      <strong className="text-emerald-950">Activer Genuis Analytics (Mesure native sans cookies invasifs)</strong>
                      <span className="block text-[11px] text-emerald-800 mt-0.5">
                        Mesure les pages vues, appareils, pays et soumissions Contact en local dans votre base sécurisée.
                      </span>
                    </span>
                  </label>

                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900">Google Search Console (Impressions &amp; Positions)</div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Connectez votre compte de service Google ou importez vos exports Google Ads / GSC pour obtenir les volumes réels par pays.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSubTab('war_room')}
                      className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold shrink-0 text-[11px]"
                    >
                      Configurer GSC
                    </button>
                  </div>
                </div>
              </div>

              {/* Genuis Analytics Live Stats */}
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xs">
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-emerald-600" />
                    Tableau de Bord Genuis Analytics (Données Réelles)
                  </h3>
                  <button
                    type="button"
                    onClick={loadAnalytics}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingAnalytics ? 'animate-spin' : ''}`} />
                    Actualiser
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                    <div className="text-slate-500">Pages vues (7j)</div>
                    <div className="text-lg font-extrabold font-mono text-slate-900 mt-0.5">
                      {analytics?.summary7d.pageviews ?? 0}
                    </div>
                  </div>
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                    <div className="text-slate-500">Visiteurs (7j)</div>
                    <div className="text-lg font-extrabold font-mono text-emerald-700 mt-0.5">
                      {analytics?.summary7d.uniqueVisitors ?? 0}
                    </div>
                  </div>
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                    <div className="text-slate-500">Messages Contact</div>
                    <div className="text-lg font-extrabold font-mono text-slate-900 mt-0.5">
                      {analytics?.summary7d.contactSubmits ?? 0}
                    </div>
                  </div>
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                    <div className="text-slate-500">Total vues (30j)</div>
                    <div className="text-lg font-extrabold font-mono text-slate-900 mt-0.5">
                      {analytics?.summary30d.pageviews ?? 0}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3.5 rounded-2xl border border-slate-200 space-y-2">
                    <div className="font-bold text-slate-800">Pages les plus vues (30j)</div>
                    {!analytics?.topPages?.length ? (
                      <p className="text-slate-400">Aucune donnée encore enregistrée.</p>
                    ) : (
                      <ul className="space-y-1">
                        {analytics.topPages.map((p) => (
                          <li key={p.pagePath} className="flex justify-between gap-2 font-mono text-[11px] tabular-nums">
                            <span className="truncate text-slate-700">{p.pagePath}</span>
                            <span className="font-bold text-emerald-700 shrink-0">
                              {p.hits}
                              {p.avgDwellSec ? ` · ${p.avgDwellSec}s` : ''}
                              {p.avgScrollPct ? ` · ${p.avgScrollPct}%` : ''}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="p-3.5 rounded-2xl border border-slate-200 space-y-2">
                    <div className="font-bold text-slate-800">Appareils (30j)</div>
                    {!analytics?.byDevice?.length ? (
                      <p className="text-slate-400">Aucune donnée.</p>
                    ) : (
                      <ul className="space-y-1">
                        {analytics.byDevice.map((d) => (
                          <li key={d.deviceType} className="flex justify-between font-mono text-[11px] tabular-nums">
                            <span className="capitalize text-slate-700">{d.deviceType}</span>
                            <span className="font-bold text-slate-900">{d.hits}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="p-3.5 rounded-2xl border border-slate-200 space-y-2">
                    <div className="font-bold text-slate-800">Pays &amp; Villes détectés (30j)</div>
                    {!analytics?.byCountry?.length ? (
                      <p className="text-slate-400">Aucune donnée.</p>
                    ) : (
                      <ul className="space-y-1">
                        {analytics.byCountry.map((c) => (
                          <li key={c.countryCode} className="flex justify-between font-mono text-[11px] tabular-nums">
                            <span className="text-slate-700">{c.countryCode}</span>
                            <span className="font-bold text-slate-900">{c.hits}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {/* Fine Behavioral Grid: Cities, OS, Browsers, Sources, Services, Navigation Flows */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs pt-2 border-t border-slate-100">
                  <div className="p-3.5 rounded-2xl border border-slate-200 space-y-2">
                    <div className="font-bold text-slate-800">Villes principales (30j)</div>
                    {!analytics?.byCity?.length ? (
                      <p className="text-slate-400">Aucune ville détectée.</p>
                    ) : (
                      <ul className="space-y-1">
                        {analytics.byCity.slice(0, 6).map((c, idx) => (
                          <li key={`${c.city}-${c.countryCode}-${idx}`} className="flex justify-between font-mono text-[11px] tabular-nums">
                            <span className="truncate text-slate-700">{c.city} ({c.countryCode})</span>
                            <span className="font-bold text-slate-900">{c.hits}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="p-3.5 rounded-2xl border border-slate-200 space-y-2">
                    <div className="font-bold text-slate-800">Systèmes &amp; Navigateurs</div>
                    {!analytics?.byOs?.length && !analytics?.byBrowser?.length ? (
                      <p className="text-slate-400">Aucune donnée.</p>
                    ) : (
                      <ul className="space-y-1">
                        {(analytics?.byOs || []).slice(0, 3).map((o) => (
                          <li key={`os-${o.osName}`} className="flex justify-between font-mono text-[11px] tabular-nums">
                            <span className="text-slate-700">OS · {o.osName}</span>
                            <span className="font-bold text-slate-900">{o.hits}</span>
                          </li>
                        ))}
                        {(analytics?.byBrowser || []).slice(0, 3).map((b) => (
                          <li key={`br-${b.browserName}`} className="flex justify-between font-mono text-[11px] tabular-nums">
                            <span className="text-slate-700">Nav · {b.browserName}</span>
                            <span className="font-bold text-slate-900">{b.hits}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="p-3.5 rounded-2xl border border-slate-200 space-y-2">
                    <div className="font-bold text-slate-800">Sources, Services &amp; Parcours</div>
                    {!analytics?.bySource?.length && !analytics?.topServices?.length ? (
                      <p className="text-slate-400">Aucune donnée.</p>
                    ) : (
                      <ul className="space-y-1">
                        {(analytics?.bySource || []).slice(0, 3).map((s) => (
                          <li key={`src-${s.source}`} className="flex justify-between font-mono text-[11px] tabular-nums">
                            <span className="truncate text-slate-700">Source · {s.source}</span>
                            <span className="font-bold text-slate-900">{s.hits}</span>
                          </li>
                        ))}
                        {(analytics?.topServices || []).slice(0, 3).map((srv) => (
                          <li key={`srv-${srv.serviceTag}`} className="flex justify-between font-mono text-[11px] tabular-nums">
                            <span className="truncate text-emerald-700">Service · {srv.serviceTag}</span>
                            <span className="font-bold text-emerald-700">{srv.hits}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SUB-TAB 4: SMTP, EMAILS & OTP GENERATION */}
        {subTab === 'smtp_otp' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* SMTP Settings */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-emerald-600" />
                  <h3 className="text-sm font-extrabold text-slate-900">Configuration SMTP &amp; Envoi d’Emails</h3>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.smtpEnabled}
                    onChange={(e) => setForm({ ...form, smtpEnabled: e.target.checked })}
                    className="rounded text-emerald-600"
                  />
                  <span>Activer l’envoi SMTP</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Serveur SMTP (Host)</label>
                  <input
                    type="text"
                    value={form.smtpHost}
                    onChange={(e) => setForm({ ...form, smtpHost: e.target.value })}
                    placeholder="smtp.hostinger.com ou smtp.gmail.com"
                    className="w-full h-10 font-mono border border-slate-300 rounded-xl px-3"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Port</label>
                    <input
                      type="number"
                      value={form.smtpPort}
                      onChange={(e) => setForm({ ...form, smtpPort: Number(e.target.value) })}
                      className="w-full h-10 font-mono border border-slate-300 rounded-xl px-3"
                    />
                  </div>
                  <div className="flex items-end pb-2">
                    <label className="inline-flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.smtpSecure}
                        onChange={(e) => setForm({ ...form, smtpSecure: e.target.checked })}
                        className="rounded text-emerald-600"
                      />
                      <span>SSL/TLS (465)</span>
                    </label>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Identifiant SMTP (User)</label>
                  <input
                    type="text"
                    value={form.smtpUser}
                    onChange={(e) => setForm({ ...form, smtpUser: e.target.value })}
                    placeholder="assistance@whatsads.com"
                    className="w-full h-10 font-mono border border-slate-300 rounded-xl px-3"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-bold text-slate-700">Mot de passe SMTP</label>
                    {form.smtpPassConfigured && !clearSmtpPass && (
                      <span className="text-[10px] font-bold text-emerald-700">Enregistré (chiffré serveur)</span>
                    )}
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type="password"
                      value={smtpPassInput}
                      onChange={(e) => {
                        setSmtpPassInput(e.target.value);
                        setClearSmtpPass(false);
                      }}
                      placeholder={form.smtpPassConfigured ? '•••••••• (laisser vide pour conserver)' : 'Mot de passe SMTP'}
                      className="flex-1 min-w-0 h-10 font-mono border border-slate-300 rounded-xl px-3"
                    />
                    {form.smtpPassConfigured && (
                      <button
                        type="button"
                        onClick={() => {
                          setClearSmtpPass(true);
                          setSmtpPassInput('');
                        }}
                        className="px-2.5 h-10 rounded-xl border border-slate-300 text-[11px] font-semibold text-rose-600 hover:bg-rose-50"
                      >
                        Effacer
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nom de l’expéditeur</label>
                  <input
                    type="text"
                    value={form.smtpFromName}
                    onChange={(e) => setForm({ ...form, smtpFromName: e.target.value })}
                    className="w-full h-10 border border-slate-300 rounded-xl px-3"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Email Expéditeur (From)</label>
                  <input
                    type="email"
                    value={form.smtpFromEmail}
                    onChange={(e) => setForm({ ...form, smtpFromEmail: e.target.value })}
                    className="w-full h-10 font-mono border border-slate-300 rounded-xl px-3"
                  />
                </div>
              </div>

              {/* SMTP Test Tool */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
                <div className="font-bold text-slate-800 flex items-center gap-1.5">
                  <Send className="w-3.5 h-3.5 text-emerald-600" />
                  Tester la configuration SMTP en direct
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="email"
                    value={testEmailTo}
                    onChange={(e) => setTestEmailTo(e.target.value)}
                    placeholder="destinataire@exemple.com"
                    className="flex-1 min-w-0 h-10 border border-slate-300 rounded-xl px-3 bg-white"
                  />
                  <button
                    type="button"
                    disabled={testingSmtp}
                    onClick={handleTestSmtp}
                    className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold whitespace-nowrap"
                  >
                    {testingSmtp ? 'Envoi en cours...' : 'Envoyer un email de test'}
                  </button>
                </div>
              </div>

              {/* Twilio Lookup v2 & SMS OTP Gateway */}
              <div className="pt-4 border-t border-slate-100 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                    <Phone className="w-4 h-4 text-emerald-600" />
                    Passerelle SMS Twilio &amp; Bouclier Anti-VoIP (Lookup v2)
                  </h4>
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.twilioEnabled}
                      onChange={(e) => setForm({ ...form, twilioEnabled: e.target.checked })}
                      className="rounded text-emerald-600"
                    />
                    <span>Activer Twilio SMS &amp; Lookup</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Twilio Account SID</label>
                    <input
                      type="text"
                      value={form.twilioAccountSid}
                      onChange={(e) => setForm({ ...form, twilioAccountSid: e.target.value })}
                      placeholder="ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                      className="w-full h-10 font-mono border border-slate-300 rounded-xl px-3"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="font-bold text-slate-700">Twilio Auth Token</label>
                      {form.twilioAuthTokenConfigured && !clearTwilioToken && (
                        <span className="text-[10px] font-bold text-emerald-700">Enregistré (chiffré serveur)</span>
                      )}
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        type="password"
                        value={twilioTokenInput}
                        onChange={(e) => {
                          setTwilioTokenInput(e.target.value);
                          setClearTwilioToken(false);
                        }}
                        placeholder={form.twilioAuthTokenConfigured ? '•••••••• (conserver)' : 'Auth Token Twilio'}
                        className="flex-1 min-w-0 h-10 font-mono border border-slate-300 rounded-xl px-3"
                      />
                      {form.twilioAuthTokenConfigured && (
                        <button
                          type="button"
                          onClick={() => {
                            setClearTwilioToken(true);
                            setTwilioTokenInput('');
                          }}
                          className="px-2.5 h-10 rounded-xl border border-slate-300 text-[11px] font-semibold text-rose-600 hover:bg-rose-50"
                        >
                          Effacer
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-bold text-slate-700 mb-1">Numéro ou Alphanumeric Sender ID (From)</label>
                    <input
                      type="text"
                      value={form.twilioFromNumber}
                      onChange={(e) => setForm({ ...form, twilioFromNumber: e.target.value })}
                      placeholder="+1xxxxxxxxxx ou WhatsAds"
                      className="w-full h-10 font-mono border border-slate-300 rounded-xl px-3"
                    />
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                  <div className="font-bold text-slate-800 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    Tester Lookup v2 (SIM réelle) &amp; envoi SMS OTP Twilio
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="tel"
                      value={testPhoneTo}
                      onChange={(e) => setTestPhoneTo(e.target.value)}
                      placeholder="+2290197000000"
                      className="flex-1 min-w-0 h-10 font-mono border border-slate-300 rounded-xl px-3 bg-white"
                    />
                    <button
                      type="button"
                      disabled={testingTwilio}
                      onClick={handleTestTwilio}
                      className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold whitespace-nowrap"
                    >
                      {testingTwilio ? 'Vérification...' : 'Tester Twilio Lookup & SMS'}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* OTP Configuration & Live Admin Generator */}
            <div className="lg:col-span-5 space-y-6">
              <div className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xs">
                <h3 className="text-sm font-extrabold text-slate-900 border-b border-slate-100 pb-3 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  Politique de Génération des OTP
                </h3>

                <div className="grid grid-cols-3 gap-2.5 text-xs">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Longueur</label>
                    <select
                      value={form.otpLength}
                      onChange={(e) => setForm({ ...form, otpLength: Number(e.target.value) })}
                      className="w-full h-10 border border-slate-300 rounded-xl px-2.5 bg-white font-mono font-bold"
                    >
                      <option value={4}>4 chiffres</option>
                      <option value={6}>6 chiffres</option>
                      <option value={8}>8 chiffres</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Validité (min)</label>
                    <input
                      type="number"
                      min={2}
                      max={120}
                      value={form.otpExpiryMinutes}
                      onChange={(e) => setForm({ ...form, otpExpiryMinutes: Number(e.target.value) })}
                      className="w-full h-10 border border-slate-300 rounded-xl px-2.5 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Essais max</label>
                    <input
                      type="number"
                      min={2}
                      max={15}
                      value={form.otpMaxAttempts}
                      onChange={(e) => setForm({ ...form, otpMaxAttempts: Number(e.target.value) })}
                      className="w-full h-10 border border-slate-300 rounded-xl px-2.5 font-mono"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.otpSendViaEmail}
                    onChange={(e) => setForm({ ...form, otpSendViaEmail: e.target.checked })}
                    className="rounded text-emerald-600"
                  />
                  <span className="font-semibold text-slate-800">
                    Envoyer aussi les codes OTP par Email SMTP lors de l’inscription / vérification
                  </span>
                </label>
              </div>

              {/* Standalone Admin OTP Generator */}
              <div className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xs">
                <h3 className="text-sm font-extrabold text-slate-900 border-b border-slate-100 pb-3 flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-emerald-600" />
                  Générateur de Code OTP Support
                </h3>

                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Email du compte</label>
                      <input
                        type="email"
                        value={otpTargetEmail}
                        onChange={(e) => setOtpTargetEmail(e.target.value)}
                        placeholder="utilisateur@exemple.com"
                        className="w-full h-10 border border-slate-300 rounded-xl px-3"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Ou téléphone mobile</label>
                      <input
                        type="tel"
                        value={otpTargetPhone}
                        onChange={(e) => setOtpTargetPhone(e.target.value)}
                        placeholder="+2290197000000"
                        className="w-full h-10 font-mono border border-slate-300 rounded-xl px-3"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Motif</label>
                      <select
                        value={otpPurpose}
                        onChange={(e) => setOtpPurpose(e.target.value)}
                        className="w-full h-10 border border-slate-300 rounded-xl px-2.5 bg-white"
                      >
                        <option value="verify_email">Vérification Email</option>
                        <option value="verify_phone">Certification Téléphone</option>
                        <option value="support_verify">Assistance Support</option>
                        <option value="payout_confirm">Confirmation Retrait</option>
                      </select>
                    </div>
                    <div className="flex flex-col justify-center gap-1">
                      <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={otpDeliverEmail}
                          onChange={(e) => setOtpDeliverEmail(e.target.checked)}
                          className="rounded text-emerald-600"
                        />
                        <span>Envoyer par SMTP</span>
                      </label>
                      <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={otpDeliverSms}
                          onChange={(e) => setOtpDeliverSms(e.target.checked)}
                          className="rounded text-emerald-600"
                        />
                        <span>Envoyer par SMS Twilio</span>
                      </label>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={generatingOtp || (!otpTargetEmail.trim() && !otpTargetPhone.trim())}
                    onClick={handleGenerateOtp}
                    className="w-full h-10 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold"
                  >
                    {generatingOtp ? 'Génération...' : 'Générer un code OTP souverain maintenant'}
                  </button>

                  {generatedOtpResult && (
                    <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-emerald-900">Code OTP actif ({generatedOtpResult.targetName})</span>
                        <button
                          type="button"
                          onClick={() => navigator.clipboard?.writeText(generatedOtpResult.otpCode)}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:underline"
                        >
                          <Copy className="w-3 h-3" /> Copier
                        </button>
                      </div>
                      <div className="text-xl font-mono font-extrabold tracking-widest text-emerald-950">
                        {generatedOtpResult.otpCode}
                      </div>
                      <div className="text-[11px] text-emerald-800">
                        Expire : {formatDateTime(generatedOtpResult.expiresAt)} · SMTP :{' '}
                        {generatedOtpResult.emailDelivered ? 'Envoyé' : 'Non'} · SMS :{' '}
                        {generatedOtpResult.smsDelivered ? 'Envoyé' : 'Non'}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Sticky Save Footer */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div className="text-xs text-slate-600">
            Les modifications de logo, coordonnées, SEO, Analytics, SMTP et OTP s’appliquent immédiatement et restent verrouillées contre toute réinitialisation au redémarrage.
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-6 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold shadow-xs transition-colors"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Enregistrement...' : 'Enregistrer tous les réglages du site'}
          </button>
        </div>
      </form>
      )}
    </div>
  );
}
