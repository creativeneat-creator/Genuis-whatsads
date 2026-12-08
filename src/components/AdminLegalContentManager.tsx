import { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  FileText,
  Layers,
  Megaphone,
  Plus,
  RefreshCw,
  Save,
  Scale,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import {
  refreshLegalContent,
  refreshSiteConfig,
  type AboutPlatformItem,
  type AntiMonopolyContent,
  type AntiMonopolyItem,
  type ArchitecturePillarItem,
  type DynamicLegalContent,
  type DynamicPageCopies,
  type LegalRuleItem,
  type PrivacyArticle,
  type PrivacyStepItem,
  type SupportedChannelItem,
  type TenClauseItem,
  type UniversalRuleItem,
} from '../lib/siteConfig.ts';

interface AdminLegalContentManagerProps {
  onMessage: (msg: string | null) => void;
  onError: (err: string | null) => void;
}

type LegalSectionKey =
  | 'privacyArticles'
  | 'privacySteps'
  | 'universalRules'
  | 'antiMonopoly'
  | 'publisherRules'
  | 'advertiserRules'
  | 'agencyRules'
  | 'tenClauses'
  | 'aboutPlatforms'
  | 'architecturePillars'
  | 'supportedChannels'
  | 'pageCopies';

const SECTION_TABS: Array<{
  key: LegalSectionKey;
  label: string;
  desc: string;
  icon: typeof ShieldCheck;
  isObject?: boolean;
}> = [
  {
    key: 'privacyArticles',
    label: 'Confidentialité (Articles)',
    desc: 'Articles détaillés de la Politique de Confidentialité.',
    icon: ShieldCheck,
  },
  {
    key: 'privacySteps',
    label: 'Confidentialité (3 Étapes)',
    desc: 'Blocs visuels expliquant l’architecture Privacy-by-Design.',
    icon: ShieldCheck,
  },
  {
    key: 'universalRules',
    label: 'CGU : Socle Universel',
    desc: 'Dispositions communes affichées en tête des Conditions d’utilisation.',
    icon: Scale,
  },
  {
    key: 'antiMonopoly',
    label: 'CGU : Anti-Monopole',
    desc: 'Bloc Politique Anti-Monopole, solidarité adaptative et exemple chiffré.',
    icon: Scale,
    isObject: true,
  },
  {
    key: 'publisherRules',
    label: 'Règles Éditeurs',
    desc: 'Conditions générales applicables aux éditeurs & influenceurs.',
    icon: Users,
  },
  {
    key: 'advertiserRules',
    label: 'Règles Annonceurs',
    desc: 'Conditions générales applicables aux marques & annonceurs.',
    icon: Megaphone,
  },
  {
    key: 'agencyRules',
    label: 'Règles Agences',
    desc: 'Conditions de mandat multi-comptes et reporting agences.',
    icon: Building2,
  },
  {
    key: 'tenClauses',
    label: '10 Clauses Fondamentales',
    desc: 'Clauses juridiques communes affichées dans les CGU.',
    icon: Scale,
  },
  {
    key: 'aboutPlatforms',
    label: 'À Propos : Écosystème',
    desc: 'Cartes de présentation des plateformes du groupe.',
    icon: Layers,
  },
  {
    key: 'architecturePillars',
    label: 'À Propos : Piliers',
    desc: 'Piliers technologiques et de confiance.',
    icon: Sparkles,
  },
  {
    key: 'supportedChannels',
    label: 'À Propos : Canaux',
    desc: 'Canaux de diffusion supportés et modèles de facturation.',
    icon: FileText,
  },
  {
    key: 'pageCopies',
    label: 'Textes Pages (Hero & SLA)',
    desc: 'Titres, sous-titres et encarts dynamiques des pages Contact, À Propos, Confidentialité & CGU.',
    icon: FileText,
    isObject: true,
  },
];

const SUPPORTED_TOKENS = [
  '{siteName}',
  '{companyLegalName}',
  '{developerCreditName}',
  '{countriesCount}',
  '{supportedCurrencies}',
  '{channelsCount}',
  '{billingModelsCount}',
  '{minCpv}',
  '{sampleBudget}',
  '{sampleBudgetViews}',
  '{currency}',
  '{withdrawalSla}',
  '{withdrawalFeeGracePct}',
  '{privacyEmail}',
  '{legalEmail}',
  '{contactPhone}',
  '{contactEmail}',
  '{contactAddress}',
  '{contactHours}',
  '{slaResponseTime}',
  '{directLineResponseTime}',
  '{year}',
];

const EMPTY_ANTI_MONOPOLY: AntiMonopolyContent = {
  badge: '',
  title: '',
  subtitle: '',
  summaryTag: '',
  items: [],
  exampleTitle: '',
  exampleBody: '',
};

const EMPTY_PAGE_COPIES: DynamicPageCopies = {
  contactHeroTitle: '',
  contactHeroSubtitle: '',
  contactPhonesSubtitle: '',
  contactHoursSubtitle: '',
  contactFormSubtitle: '',
  aboutHeroBadge: '',
  aboutHeroTitle: '',
  aboutHeroLead1: '',
  aboutHeroLead2: '',
  aboutSlaTitle: '',
  aboutSlaBody: '',
  privacyHeroTitle: '',
  privacyHeroSubtitle: '',
  privacyBadges: [],
  termsHeroBadge: '',
  termsHeroVersionTag: '',
  termsHeroTitle: '',
  termsHeroSubtitle: '',
};

export function AdminLegalContentManager({ onMessage, onError }: AdminLegalContentManagerProps) {
  const [content, setContent] = useState<DynamicLegalContent | null>(null);
  const [activeSection, setActiveSection] = useState<LegalSectionKey>('privacyArticles');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadContent = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ content: DynamicLegalContent }>('/api/v1/admin/legal-content');
      if (res?.content) {
        setContent(res.content);
      }
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Impossible de charger les contenus légaux et À propos.');
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    void loadContent();
  }, [loadContent]);

  const handleSave = async () => {
    if (!content) return;
    setSaving(true);
    onMessage(null);
    onError(null);
    try {
      const res = await apiRequest<{ updated: boolean; content: DynamicLegalContent }>('/api/v1/admin/legal-content', {
        method: 'PUT',
        body: { content },
      });
      if (res?.content) {
        setContent(res.content);
      }
      await Promise.all([refreshLegalContent(), refreshSiteConfig(true)]);
      onMessage('Contenus des pages Légales & À propos enregistrés et publiés en direct.');
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde des contenus légaux.');
    } finally {
      setSaving(false);
    }
  };

  if (loading && !content) {
    return (
      <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center text-xs text-slate-500">
        Chargement de l’éditeur dynamique des pages Légales &amp; À propos...
      </div>
    );
  }

  if (!content) {
    return (
      <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center space-y-3">
        <p className="text-xs text-rose-600 font-semibold">Impossible de charger les données.</p>
        <button
          type="button"
          onClick={() => void loadContent()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Réessayer
        </button>
      </div>
    );
  }

  const updatePrivacyArticle = (idx: number, patch: Partial<PrivacyArticle>) => {
    setContent((prev) => {
      if (!prev) return prev;
      const next = [...prev.privacyArticles];
      next[idx] = { ...next[idx], ...patch };
      return { ...prev, privacyArticles: next };
    });
  };

  const updateRule = (
    key: 'publisherRules' | 'advertiserRules' | 'agencyRules',
    idx: number,
    patch: Partial<LegalRuleItem>
  ) => {
    setContent((prev) => {
      if (!prev) return prev;
      const next = [...prev[key]];
      next[idx] = { ...next[idx], ...patch };
      return { ...prev, [key]: next };
    });
  };

  const updateClause = (idx: number, patch: Partial<TenClauseItem>) => {
    setContent((prev) => {
      if (!prev) return prev;
      const next = [...prev.tenClauses];
      next[idx] = { ...next[idx], ...patch };
      return { ...prev, tenClauses: next };
    });
  };

  const updatePlatform = (idx: number, patch: Partial<AboutPlatformItem>) => {
    setContent((prev) => {
      if (!prev) return prev;
      const next = [...prev.aboutPlatforms];
      next[idx] = { ...next[idx], ...patch };
      return { ...prev, aboutPlatforms: next };
    });
  };

  const updatePillar = (idx: number, patch: Partial<ArchitecturePillarItem>) => {
    setContent((prev) => {
      if (!prev) return prev;
      const next = [...prev.architecturePillars];
      next[idx] = { ...next[idx], ...patch };
      return { ...prev, architecturePillars: next };
    });
  };

  const updateChannel = (idx: number, patch: Partial<SupportedChannelItem>) => {
    setContent((prev) => {
      if (!prev) return prev;
      const next = [...prev.supportedChannels];
      next[idx] = { ...next[idx], ...patch };
      return { ...prev, supportedChannels: next };
    });
  };

  const updatePrivacyStep = (idx: number, patch: Partial<PrivacyStepItem>) => {
    setContent((prev) => {
      if (!prev) return prev;
      const current = [...(prev.privacySteps || [])];
      current[idx] = { ...current[idx], ...patch };
      return { ...prev, privacySteps: current };
    });
  };

  const updateUniversalRule = (idx: number, patch: Partial<UniversalRuleItem>) => {
    setContent((prev) => {
      if (!prev) return prev;
      const current = [...(prev.universalRules || [])];
      current[idx] = { ...current[idx], ...patch };
      return { ...prev, universalRules: current };
    });
  };

  const updateAntiMonopoly = (patch: Partial<AntiMonopolyContent>) => {
    setContent((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        antiMonopoly: { ...(prev.antiMonopoly || EMPTY_ANTI_MONOPOLY), ...patch },
      };
    });
  };

  const updateAntiMonopolyItem = (idx: number, patch: Partial<AntiMonopolyItem>) => {
    setContent((prev) => {
      if (!prev) return prev;
      const current = prev.antiMonopoly || EMPTY_ANTI_MONOPOLY;
      const items = [...current.items];
      items[idx] = { ...items[idx], ...patch };
      return { ...prev, antiMonopoly: { ...current, items } };
    });
  };

  const updatePageCopies = (patch: Partial<DynamicPageCopies>) => {
    setContent((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        pageCopies: { ...(prev.pageCopies || EMPTY_PAGE_COPIES), ...patch },
      };
    });
  };

  const activeMeta = SECTION_TABS.find((t) => t.key === activeSection) || SECTION_TABS[0];

  return (
    <div className="space-y-5">
      {/* Header & Token Guide */}
      <div className="bg-slate-900 text-white rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold flex items-center gap-2">
              <Scale className="w-4 h-4 text-emerald-400" />
              Gestion Dynamique — Confidentialité, CGU &amp; À Propos
            </h3>
            <p className="text-xs text-slate-300 mt-1">
              Modifiez librement chaque article, règle métier et carte d’écosystème sans toucher au code.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadContent()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 border border-slate-700"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Recharger
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-xs font-bold text-white"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Publication...' : 'Enregistrer et Publier'}
            </button>
          </div>
        </div>

        <div className="p-3 rounded-2xl bg-slate-800/80 border border-slate-700 space-y-1.5">
          <div className="text-[11px] font-bold text-emerald-300">
            Variables dynamiques supportées (remplacées automatiquement selon la devise, le pays et vos coordonnées) :
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SUPPORTED_TOKENS.map((tok) => (
              <code
                key={tok}
                className="px-2 py-0.5 rounded-md bg-slate-950/80 border border-slate-700 text-[11px] font-mono text-slate-200"
              >
                {tok}
              </code>
            ))}
          </div>
        </div>
      </div>

      {/* Section Tabs */}
      <div className="bg-white border border-slate-200 rounded-2xl p-2 flex flex-wrap gap-1.5 shadow-2xs">
        {SECTION_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeSection === tab.key;
          const rawVal = content[tab.key];
          const count = Array.isArray(rawVal)
            ? rawVal.length
            : tab.key === 'antiMonopoly'
            ? (content.antiMonopoly?.items?.length ?? 0)
            : null;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveSection(tab.key)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-colors ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
              {count !== null && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono ${
                    active ? 'bg-emerald-500 text-slate-950' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Section Editor */}
      <div className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 space-y-5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h4 className="text-sm font-extrabold text-slate-900">{activeMeta.label}</h4>
            <p className="text-[11px] text-slate-500">{activeMeta.desc}</p>
          </div>
          {!activeMeta.isObject && (
            <button
              type="button"
              onClick={() => {
                setContent((prev) => {
                  if (!prev) return prev;
                  if (activeSection === 'privacyArticles') {
                    const num = String(prev.privacyArticles.length + 1).padStart(2, '0');
                    return {
                      ...prev,
                      privacyArticles: [
                        ...prev.privacyArticles,
                        {
                          id: `article-${Date.now()}`,
                          num,
                          title: 'Nouvel article de confidentialité',
                          summary: 'Résumé court de cet article.',
                          bullets: ['Point détaillé à compléter.'],
                          highlight: false,
                        },
                      ],
                    };
                  }
                  if (activeSection === 'privacySteps') {
                    const current = prev.privacySteps || [];
                    const num = String(current.length + 1).padStart(2, '0');
                    return {
                      ...prev,
                      privacySteps: [
                        ...current,
                        {
                          id: `step-${Date.now()}`,
                          indexLabel: `${num} · NOUVELLE ÉTAPE`,
                          title: 'Nouvelle étape de protection',
                          text: 'Explication détaillée de cette étape.',
                        },
                      ],
                    };
                  }
                  if (activeSection === 'universalRules') {
                    const current = prev.universalRules || [];
                    return {
                      ...prev,
                      universalRules: [
                        ...current,
                        {
                          id: `rule-${Date.now()}`,
                          title: `${current.length + 1}. Nouvelle disposition commune`,
                          text: 'Contenu de la disposition applicable à tous les utilisateurs.',
                        },
                      ],
                    };
                  }
                  if (
                    activeSection === 'publisherRules' ||
                    activeSection === 'advertiserRules' ||
                    activeSection === 'agencyRules'
                  ) {
                    return {
                      ...prev,
                      [activeSection]: [
                        ...prev[activeSection],
                        {
                          title: `${prev[activeSection].length + 1}. Nouvelle règle`,
                          body: 'Description détaillée de la règle.',
                        },
                      ],
                    };
                  }
                  if (activeSection === 'tenClauses') {
                    const num = String(prev.tenClauses.length + 1).padStart(2, '0');
                    return {
                      ...prev,
                      tenClauses: [
                        ...prev.tenClauses,
                        { num, title: 'Nouvelle clause', body: 'Contenu de la clause juridique.' },
                      ],
                    };
                  }
                  if (activeSection === 'aboutPlatforms') {
                    const index = String(prev.aboutPlatforms.length + 1).padStart(2, '0');
                    return {
                      ...prev,
                      aboutPlatforms: [
                        ...prev.aboutPlatforms,
                        {
                          id: `platform-${Date.now()}`,
                          index,
                          name: 'Nouvelle plateforme',
                          shortLabel: 'Plateforme',
                          role: 'Rôle dans le groupe',
                          audience: 'Public cible',
                          synergyStep: 'Étape de synergie',
                          description: 'Description détaillée.',
                          capabilities: ['Capacité clé 1'],
                          highlight: false,
                        },
                      ],
                    };
                  }
                  if (activeSection === 'architecturePillars') {
                    const index = String(prev.architecturePillars.length + 1).padStart(2, '0');
                    return {
                      ...prev,
                      architecturePillars: [
                        ...prev.architecturePillars,
                        { index, title: 'Nouveau pilier', text: 'Explication du pilier technologique.' },
                      ],
                    };
                  }
                  return {
                    ...prev,
                    supportedChannels: [
                      ...prev.supportedChannels,
                      { name: 'Nouveau canal', models: 'CPV · CPC', detail: 'Détail de diffusion et validation.' },
                    ],
                  };
                });
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
            >
              <Plus className="w-3.5 h-3.5" />
              Ajouter un élément
            </button>
          )}
        </div>

        {/* 1. Privacy Articles */}
        {activeSection === 'privacyArticles' && (
          <div className="space-y-4">
            {content.privacyArticles.map((art, idx) => (
              <div key={`${art.id}-${idx}`} className="border border-slate-200 rounded-2xl p-4 space-y-3 bg-slate-50/60">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900">
                    <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white font-mono">{art.num}</span>
                    <span>{art.title || 'Sans titre'}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(art.highlight)}
                        onChange={(e) => updatePrivacyArticle(idx, { highlight: e.target.checked })}
                        className="rounded text-emerald-600"
                      />
                      Mettre en avant
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setContent((prev) =>
                          prev
                            ? { ...prev, privacyArticles: prev.privacyArticles.filter((_, i) => i !== idx) }
                            : prev
                        )
                      }
                      className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                      title="Supprimer cet article"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs">
                  <div className="sm:col-span-2">
                    <label className="block font-bold text-slate-700 mb-1">N°</label>
                    <input
                      type="text"
                      value={art.num}
                      onChange={(e) => updatePrivacyArticle(idx, { num: e.target.value })}
                      className="w-full h-9 font-mono border border-slate-300 rounded-xl px-2.5 bg-white"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block font-bold text-slate-700 mb-1">Identifiant (slug)</label>
                    <input
                      type="text"
                      value={art.id}
                      onChange={(e) => updatePrivacyArticle(idx, { id: e.target.value })}
                      className="w-full h-9 font-mono border border-slate-300 rounded-xl px-2.5 bg-white"
                    />
                  </div>
                  <div className="sm:col-span-7">
                    <label className="block font-bold text-slate-700 mb-1">Titre de l’article</label>
                    <input
                      type="text"
                      value={art.title}
                      onChange={(e) => updatePrivacyArticle(idx, { title: e.target.value })}
                      className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white font-semibold"
                    />
                  </div>
                </div>

                <div className="text-xs">
                  <label className="block font-bold text-slate-700 mb-1">Résumé</label>
                  <input
                    type="text"
                    value={art.summary}
                    onChange={(e) => updatePrivacyArticle(idx, { summary: e.target.value })}
                    className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>

                <div className="text-xs">
                  <label className="block font-bold text-slate-700 mb-1">
                    Paragraphes / Points clés (un paragraphe par ligne)
                  </label>
                  <textarea
                    rows={4}
                    value={art.bullets.join('\n')}
                    onChange={(e) =>
                      updatePrivacyArticle(idx, {
                        bullets: e.target.value.split('\n').filter((line) => line.trim().length > 0),
                      })
                    }
                    className="w-full border border-slate-300 rounded-xl p-3 bg-white leading-relaxed"
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* 2. Publisher / Advertiser / Agency Rules */}
        {(activeSection === 'publisherRules' ||
          activeSection === 'advertiserRules' ||
          activeSection === 'agencyRules') && (
          <div className="space-y-3">
            {content[activeSection].map((rule, idx) => (
              <div key={idx} className="border border-slate-200 rounded-2xl p-4 space-y-2.5 bg-slate-50/60 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-bold text-slate-700">Titre de la règle #{idx + 1}</label>
                  <button
                    type="button"
                    onClick={() =>
                      setContent((prev) =>
                        prev
                          ? { ...prev, [activeSection]: prev[activeSection].filter((_, i) => i !== idx) }
                          : prev
                      )
                    }
                    className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                    title="Supprimer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <input
                  type="text"
                  value={rule.title}
                  onChange={(e) => updateRule(activeSection, idx, { title: e.target.value })}
                  className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white font-semibold"
                />
                <textarea
                  rows={3}
                  value={rule.body}
                  onChange={(e) => updateRule(activeSection, idx, { body: e.target.value })}
                  className="w-full border border-slate-300 rounded-xl p-3 bg-white leading-relaxed"
                />
              </div>
            ))}
          </div>
        )}

        {/* 3. Ten Clauses */}
        {activeSection === 'tenClauses' && (
          <div className="space-y-3">
            {content.tenClauses.map((clause, idx) => (
              <div key={idx} className="border border-slate-200 rounded-2xl p-4 space-y-2.5 bg-slate-50/60 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">Clause #{idx + 1}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setContent((prev) =>
                        prev ? { ...prev, tenClauses: prev.tenClauses.filter((_, i) => i !== idx) } : prev
                      )
                    }
                    className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                    title="Supprimer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <div className="sm:col-span-2">
                    <label className="block font-bold text-slate-700 mb-1">N°</label>
                    <input
                      type="text"
                      value={clause.num}
                      onChange={(e) => updateClause(idx, { num: e.target.value })}
                      className="w-full h-9 font-mono border border-slate-300 rounded-xl px-2.5 bg-white"
                    />
                  </div>
                  <div className="sm:col-span-10">
                    <label className="block font-bold text-slate-700 mb-1">Titre</label>
                    <input
                      type="text"
                      value={clause.title}
                      onChange={(e) => updateClause(idx, { title: e.target.value })}
                      className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white font-semibold"
                    />
                  </div>
                </div>
                <textarea
                  rows={3}
                  value={clause.body}
                  onChange={(e) => updateClause(idx, { body: e.target.value })}
                  className="w-full border border-slate-300 rounded-xl p-3 bg-white leading-relaxed"
                />
              </div>
            ))}
          </div>
        )}

        {/* 4. About Platforms */}
        {activeSection === 'aboutPlatforms' && (
          <div className="space-y-4">
            {content.aboutPlatforms.map((plat, idx) => (
              <div key={`${plat.id}-${idx}`} className="border border-slate-200 rounded-2xl p-4 space-y-3 bg-slate-50/60 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-extrabold text-slate-900">
                    <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white font-mono">{plat.index}</span>
                    <span>{plat.name}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(plat.highlight)}
                        onChange={(e) => updatePlatform(idx, { highlight: e.target.checked })}
                        className="rounded text-emerald-600"
                      />
                      Mise en avant
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setContent((prev) =>
                          prev
                            ? { ...prev, aboutPlatforms: prev.aboutPlatforms.filter((_, i) => i !== idx) }
                            : prev
                        )
                      }
                      className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                      title="Supprimer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Index</label>
                    <input
                      type="text"
                      value={plat.index}
                      onChange={(e) => updatePlatform(idx, { index: e.target.value })}
                      className="w-full h-9 font-mono border border-slate-300 rounded-xl px-2.5 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">ID (slug)</label>
                    <input
                      type="text"
                      value={plat.id}
                      onChange={(e) => updatePlatform(idx, { id: e.target.value })}
                      className="w-full h-9 font-mono border border-slate-300 rounded-xl px-2.5 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Nom complet</label>
                    <input
                      type="text"
                      value={plat.name}
                      onChange={(e) => updatePlatform(idx, { name: e.target.value })}
                      className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Label court</label>
                    <input
                      type="text"
                      value={plat.shortLabel}
                      onChange={(e) => updatePlatform(idx, { shortLabel: e.target.value })}
                      className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Rôle</label>
                    <input
                      type="text"
                      value={plat.role}
                      onChange={(e) => updatePlatform(idx, { role: e.target.value })}
                      className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Cible</label>
                    <input
                      type="text"
                      value={plat.audience}
                      onChange={(e) => updatePlatform(idx, { audience: e.target.value })}
                      className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Synergie</label>
                    <input
                      type="text"
                      value={plat.synergyStep}
                      onChange={(e) => updatePlatform(idx, { synergyStep: e.target.value })}
                      className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Description</label>
                  <textarea
                    rows={3}
                    value={plat.description}
                    onChange={(e) => updatePlatform(idx, { description: e.target.value })}
                    className="w-full border border-slate-300 rounded-xl p-3 bg-white"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Capacités clés (une par ligne)</label>
                  <textarea
                    rows={3}
                    value={plat.capabilities.join('\n')}
                    onChange={(e) =>
                      updatePlatform(idx, {
                        capabilities: e.target.value.split('\n').filter((line) => line.trim().length > 0),
                      })
                    }
                    className="w-full border border-slate-300 rounded-xl p-3 bg-white"
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* 5. Architecture Pillars */}
        {activeSection === 'architecturePillars' && (
          <div className="space-y-3">
            {content.architecturePillars.map((pillar, idx) => (
              <div key={idx} className="border border-slate-200 rounded-2xl p-4 space-y-2.5 bg-slate-50/60 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">Pilier #{idx + 1}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setContent((prev) =>
                        prev
                          ? { ...prev, architecturePillars: prev.architecturePillars.filter((_, i) => i !== idx) }
                          : prev
                      )
                    }
                    className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                    title="Supprimer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <div className="sm:col-span-2">
                    <label className="block font-bold text-slate-700 mb-1">Index</label>
                    <input
                      type="text"
                      value={pillar.index}
                      onChange={(e) => updatePillar(idx, { index: e.target.value })}
                      className="w-full h-9 font-mono border border-slate-300 rounded-xl px-2.5 bg-white"
                    />
                  </div>
                  <div className="sm:col-span-10">
                    <label className="block font-bold text-slate-700 mb-1">Titre</label>
                    <input
                      type="text"
                      value={pillar.title}
                      onChange={(e) => updatePillar(idx, { title: e.target.value })}
                      className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white font-semibold"
                    />
                  </div>
                </div>
                <textarea
                  rows={3}
                  value={pillar.text}
                  onChange={(e) => updatePillar(idx, { text: e.target.value })}
                  className="w-full border border-slate-300 rounded-xl p-3 bg-white"
                />
              </div>
            ))}
          </div>
        )}

        {/* 6. Supported Channels */}
        {activeSection === 'supportedChannels' && (
          <div className="space-y-3">
            {content.supportedChannels.map((ch, idx) => (
              <div key={idx} className="border border-slate-200 rounded-2xl p-4 space-y-2.5 bg-slate-50/60 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">Canal #{idx + 1}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setContent((prev) =>
                        prev
                          ? { ...prev, supportedChannels: prev.supportedChannels.filter((_, i) => i !== idx) }
                          : prev
                      )
                    }
                    className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                    title="Supprimer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Nom du canal</label>
                    <input
                      type="text"
                      value={ch.name}
                      onChange={(e) => updateChannel(idx, { name: e.target.value })}
                      className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Modèles supportés</label>
                    <input
                      type="text"
                      value={ch.models}
                      onChange={(e) => updateChannel(idx, { models: e.target.value })}
                      className="w-full h-9 font-mono border border-slate-300 rounded-xl px-3 bg-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Description technique</label>
                  <input
                    type="text"
                    value={ch.detail}
                    onChange={(e) => updateChannel(idx, { detail: e.target.value })}
                    className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* 7. Privacy Steps */}
        {activeSection === 'privacySteps' && (
          <div className="space-y-3">
            {(content.privacySteps || []).map((step, idx) => (
              <div key={`${step.id}-${idx}`} className="border border-slate-200 rounded-2xl p-4 space-y-2.5 bg-slate-50/60 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">Étape #{idx + 1}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setContent((prev) =>
                        prev
                          ? { ...prev, privacySteps: (prev.privacySteps || []).filter((_, i) => i !== idx) }
                          : prev
                      )
                    }
                    className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                    title="Supprimer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <div className="sm:col-span-3">
                    <label className="block font-bold text-slate-700 mb-1">ID (icône)</label>
                    <input
                      type="text"
                      value={step.id}
                      onChange={(e) => updatePrivacyStep(idx, { id: e.target.value })}
                      className="w-full h-9 font-mono border border-slate-300 rounded-xl px-2.5 bg-white"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block font-bold text-slate-700 mb-1">Badge d’étape</label>
                    <input
                      type="text"
                      value={step.indexLabel}
                      onChange={(e) => updatePrivacyStep(idx, { indexLabel: e.target.value })}
                      className="w-full h-9 font-mono border border-slate-300 rounded-xl px-3 bg-white"
                    />
                  </div>
                  <div className="sm:col-span-5">
                    <label className="block font-bold text-slate-700 mb-1">Titre</label>
                    <input
                      type="text"
                      value={step.title}
                      onChange={(e) => updatePrivacyStep(idx, { title: e.target.value })}
                      className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white font-semibold"
                    />
                  </div>
                </div>
                <textarea
                  rows={3}
                  value={step.text}
                  onChange={(e) => updatePrivacyStep(idx, { text: e.target.value })}
                  className="w-full border border-slate-300 rounded-xl p-3 bg-white leading-relaxed"
                />
              </div>
            ))}
          </div>
        )}

        {/* 8. Universal Rules */}
        {activeSection === 'universalRules' && (
          <div className="space-y-3">
            {(content.universalRules || []).map((rule, idx) => (
              <div key={`${rule.id}-${idx}`} className="border border-slate-200 rounded-2xl p-4 space-y-2.5 bg-slate-50/60 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">Disposition commune #{idx + 1}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setContent((prev) =>
                        prev
                          ? { ...prev, universalRules: (prev.universalRules || []).filter((_, i) => i !== idx) }
                          : prev
                      )
                    }
                    className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                    title="Supprimer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <div className="sm:col-span-3">
                    <label className="block font-bold text-slate-700 mb-1">ID (icône)</label>
                    <input
                      type="text"
                      value={rule.id}
                      onChange={(e) => updateUniversalRule(idx, { id: e.target.value })}
                      className="w-full h-9 font-mono border border-slate-300 rounded-xl px-2.5 bg-white"
                    />
                  </div>
                  <div className="sm:col-span-9">
                    <label className="block font-bold text-slate-700 mb-1">Titre</label>
                    <input
                      type="text"
                      value={rule.title}
                      onChange={(e) => updateUniversalRule(idx, { title: e.target.value })}
                      className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white font-semibold"
                    />
                  </div>
                </div>
                <textarea
                  rows={3}
                  value={rule.text}
                  onChange={(e) => updateUniversalRule(idx, { text: e.target.value })}
                  className="w-full border border-slate-300 rounded-xl p-3 bg-white leading-relaxed"
                />
              </div>
            ))}
          </div>
        )}

        {/* 9. Anti-Monopoly Block */}
        {activeSection === 'antiMonopoly' && (() => {
          const anti = content.antiMonopoly || EMPTY_ANTI_MONOPOLY;
          return (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Badge d’en-tête</label>
                  <input
                    type="text"
                    value={anti.badge}
                    onChange={(e) => updateAntiMonopoly({ badge: e.target.value })}
                    className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Étiquette synthèse (à droite)</label>
                  <input
                    type="text"
                    value={anti.summaryTag}
                    onChange={(e) => updateAntiMonopoly({ summaryTag: e.target.value })}
                    className="w-full h-9 font-mono border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Titre principal</label>
                <input
                  type="text"
                  value={anti.title}
                  onChange={(e) => updateAntiMonopoly({ title: e.target.value })}
                  className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white font-semibold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Sous-titre</label>
                <textarea
                  rows={2}
                  value={anti.subtitle}
                  onChange={(e) => updateAntiMonopoly({ subtitle: e.target.value })}
                  className="w-full border border-slate-300 rounded-xl p-3 bg-white"
                />
              </div>

              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-slate-900">Cartes de mécanisme ({anti.items.length})</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateAntiMonopoly({
                        items: [
                          ...anti.items,
                          {
                            id: `item-${Date.now()}`,
                            title: `${anti.items.length + 1}. Nouveau mécanisme`,
                            body: 'Description détaillée du mécanisme.',
                          },
                        ],
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-bold"
                  >
                    <Plus className="w-3 h-3" /> Ajouter une carte
                  </button>
                </div>

                {anti.items.map((item, idx) => (
                  <div key={`${item.id}-${idx}`} className="border border-slate-200 rounded-2xl p-3.5 space-y-2 bg-slate-50/60">
                    <div className="flex items-center justify-between gap-2">
                      <input
                        type="text"
                        value={item.title}
                        onChange={(e) => updateAntiMonopolyItem(idx, { title: e.target.value })}
                        className="flex-1 h-9 border border-slate-300 rounded-xl px-3 bg-white font-semibold"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateAntiMonopoly({
                            items: anti.items.filter((_, i) => i !== idx),
                          })
                        }
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                        title="Supprimer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <textarea
                      rows={3}
                      value={item.body}
                      onChange={(e) => updateAntiMonopolyItem(idx, { body: e.target.value })}
                      className="w-full border border-slate-300 rounded-xl p-3 bg-white leading-relaxed"
                    />
                  </div>
                ))}
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Titre de l’exemple concret</label>
                  <input
                    type="text"
                    value={anti.exampleTitle}
                    onChange={(e) => updateAntiMonopoly({ exampleTitle: e.target.value })}
                    className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Texte de l’exemple concret</label>
                  <textarea
                    rows={3}
                    value={anti.exampleBody}
                    onChange={(e) => updateAntiMonopoly({ exampleBody: e.target.value })}
                    className="w-full border border-slate-300 rounded-xl p-3 bg-white leading-relaxed"
                  />
                </div>
              </div>
            </div>
          );
        })()}

        {/* 10. Page Copies (Contact, About, Privacy, Terms) */}
        {activeSection === 'pageCopies' && (() => {
          const copies = content.pageCopies || EMPTY_PAGE_COPIES;
          return (
            <div className="space-y-5 text-xs">
              {/* Contact */}
              <div className="border border-slate-200 rounded-2xl p-4 space-y-3 bg-slate-50/50">
                <div className="font-extrabold text-slate-900">Page Contact</div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Titre Hero Contact</label>
                  <input
                    type="text"
                    value={copies.contactHeroTitle}
                    onChange={(e) => updatePageCopies({ contactHeroTitle: e.target.value })}
                    className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Sous-titre Hero Contact</label>
                  <textarea
                    rows={2}
                    value={copies.contactHeroSubtitle}
                    onChange={(e) => updatePageCopies({ contactHeroSubtitle: e.target.value })}
                    className="w-full border border-slate-300 rounded-xl p-3 bg-white"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Mention Téléphones</label>
                    <input
                      type="text"
                      value={copies.contactPhonesSubtitle}
                      onChange={(e) => updatePageCopies({ contactPhonesSubtitle: e.target.value })}
                      className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Mention Horaires</label>
                    <input
                      type="text"
                      value={copies.contactHoursSubtitle}
                      onChange={(e) => updatePageCopies({ contactHoursSubtitle: e.target.value })}
                      className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Mention Formulaire</label>
                    <input
                      type="text"
                      value={copies.contactFormSubtitle}
                      onChange={(e) => updatePageCopies({ contactFormSubtitle: e.target.value })}
                      className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white"
                    />
                  </div>
                </div>
              </div>

              {/* About */}
              <div className="border border-slate-200 rounded-2xl p-4 space-y-3 bg-slate-50/50">
                <div className="font-extrabold text-slate-900">Page À Propos</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Badge Hero À Propos</label>
                    <input
                      type="text"
                      value={copies.aboutHeroBadge}
                      onChange={(e) => updatePageCopies({ aboutHeroBadge: e.target.value })}
                      className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Titre Encart Retraits SLA</label>
                    <input
                      type="text"
                      value={copies.aboutSlaTitle}
                      onChange={(e) => updatePageCopies({ aboutSlaTitle: e.target.value })}
                      className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Titre Principal Hero À Propos</label>
                  <input
                    type="text"
                    value={copies.aboutHeroTitle}
                    onChange={(e) => updatePageCopies({ aboutHeroTitle: e.target.value })}
                    className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Paragraphe d’introduction 1</label>
                  <textarea
                    rows={2}
                    value={copies.aboutHeroLead1}
                    onChange={(e) => updatePageCopies({ aboutHeroLead1: e.target.value })}
                    className="w-full border border-slate-300 rounded-xl p-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Paragraphe d’introduction 2</label>
                  <textarea
                    rows={2}
                    value={copies.aboutHeroLead2}
                    onChange={(e) => updatePageCopies({ aboutHeroLead2: e.target.value })}
                    className="w-full border border-slate-300 rounded-xl p-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Texte Politique de Retraits &amp; SLA</label>
                  <textarea
                    rows={3}
                    value={copies.aboutSlaBody}
                    onChange={(e) => updatePageCopies({ aboutSlaBody: e.target.value })}
                    className="w-full border border-slate-300 rounded-xl p-3 bg-white"
                  />
                </div>
              </div>

              {/* Privacy & Terms */}
              <div className="border border-slate-200 rounded-2xl p-4 space-y-3 bg-slate-50/50">
                <div className="font-extrabold text-slate-900">Pages Confidentialité &amp; Conditions d’Utilisation</div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Titre Hero Confidentialité</label>
                  <input
                    type="text"
                    value={copies.privacyHeroTitle}
                    onChange={(e) => updatePageCopies({ privacyHeroTitle: e.target.value })}
                    className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Sous-titre Hero Confidentialité</label>
                  <textarea
                    rows={2}
                    value={copies.privacyHeroSubtitle}
                    onChange={(e) => updatePageCopies({ privacyHeroSubtitle: e.target.value })}
                    className="w-full border border-slate-300 rounded-xl p-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Badges Hero Confidentialité (un par ligne)</label>
                  <textarea
                    rows={3}
                    value={(copies.privacyBadges || []).join('\n')}
                    onChange={(e) =>
                      updatePageCopies({
                        privacyBadges: e.target.value.split('\n').filter((line) => line.trim().length > 0),
                      })
                    }
                    className="w-full border border-slate-300 rounded-xl p-3 bg-white"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Badge Hero CGU</label>
                    <input
                      type="text"
                      value={copies.termsHeroBadge}
                      onChange={(e) => updatePageCopies({ termsHeroBadge: e.target.value })}
                      className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Tag Version Hero CGU</label>
                    <input
                      type="text"
                      value={copies.termsHeroVersionTag}
                      onChange={(e) => updatePageCopies({ termsHeroVersionTag: e.target.value })}
                      className="w-full h-9 font-mono border border-slate-300 rounded-xl px-3 bg-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Titre Hero CGU</label>
                  <input
                    type="text"
                    value={copies.termsHeroTitle}
                    onChange={(e) => updatePageCopies({ termsHeroTitle: e.target.value })}
                    className="w-full h-9 border border-slate-300 rounded-xl px-3 bg-white font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Sous-titre Hero CGU</label>
                  <textarea
                    rows={2}
                    value={copies.termsHeroSubtitle}
                    onChange={(e) => updatePageCopies({ termsHeroSubtitle: e.target.value })}
                    className="w-full border border-slate-300 rounded-xl p-3 bg-white"
                  />
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
}
