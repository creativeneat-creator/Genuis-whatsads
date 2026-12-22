import { useState } from 'react';
import {
  Sparkles,
  ChevronRight,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  SearchCheck,
  X,
  Loader2,
  Info,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

export interface CanonicalAssetSeoSnapshot {
  overallScore: number | null;
  pageSpeedScore: number | null;
  mobileFriendly: boolean | null;
  indexedPages: number | null;
  criticalIssues: number;
  warningIssues: number;
  issuesCount: number;
  recommendationsCount: number;
  topKeywords: string[];
  lastCrawledAt: string | null;
  lastEventType: string | null;
  lastIssueSummary: string | null;
  genuisDashboardUrl: string | null;
  updatedAt: string | null;
}

interface LaunchResponse {
  ok: boolean;
  configured: boolean;
  launchUrl: string | null;
  expiresAt: string;
  canonicalSiteId: string;
  assetKind: string;
  label: string;
  seoSyncStatus: string;
  seoSnapshot: CanonicalAssetSeoSnapshot | null;
  message?: string | null;
}

interface GenuisSeoActionWidgetProps {
  canonicalSiteId: string | null | undefined;
  assetKind: 'local_store' | 'website' | 'landing_page' | 'domain' | 'platform' | 'social_profile';
  label: string;
  seoSyncStatus?: string | null;
  seoSnapshot?: CanonicalAssetSeoSnapshot | null;
  compact?: boolean;
  className?: string;
}

function isSafeLaunchUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  try {
    const parsed = new URL(trimmed);
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (parsed.protocol !== 'https:' && !isLocalHttp) return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function GenuisSeoScoreBadge({
  seoSyncStatus,
  seoSnapshot,
}: {
  seoSyncStatus?: string | null;
  seoSnapshot?: CanonicalAssetSeoSnapshot | null;
}) {
  const score = seoSnapshot?.overallScore ?? null;
  const keywordsCount = seoSnapshot?.topKeywords?.length ?? 0;

  if (score !== null && Number.isFinite(score)) {
    const toneClass =
      score >= 75
        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70'
        : score >= 50
          ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70'
          : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70';

    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-0.5 text-[10px] font-bold ${toneClass}`}
        title={
          seoSnapshot?.lastIssueSummary
            ? `Dernier retour Genuis SEO : ${seoSnapshot.lastIssueSummary}`
            : 'Score SEO synchronisé depuis Genuis SEO'
        }
      >
        <SearchCheck className="w-3 h-3 shrink-0" />
        <span>Score SEO : {score}/100</span>
        {keywordsCount > 0 && <span className="opacity-75">· {keywordsCount} mots-clés</span>}
        {seoSnapshot?.criticalIssues ? (
          <span className="opacity-90">· {seoSnapshot.criticalIssues} alerte(s)</span>
        ) : null}
      </span>
    );
  }

  if (seoSyncStatus === 'synced') {
    return (
      <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300">
        <CheckCircle2 className="w-3 h-3 shrink-0" />
        Suivi Genuis SEO actif
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
      <Info className="w-3 h-3 shrink-0" />
      SEO : En attente d’audit
    </span>
  );
}

export function GenuisSeoActionWidget({
  canonicalSiteId,
  assetKind,
  label,
  seoSyncStatus,
  seoSnapshot,
  compact = false,
  className = '',
}: GenuisSeoActionWidgetProps) {
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [launchResult, setLaunchResult] = useState<LaunchResponse | null>(null);

  const ctaLabel =
    assetKind === 'local_store'
      ? 'Dominer les recherches Google locales'
      : 'Propulser mon référencement Google';

  const safeLaunchUrl = isSafeLaunchUrl(launchResult?.launchUrl);
  const safeDashboardUrl = isSafeLaunchUrl(seoSnapshot?.genuisDashboardUrl);

  const handleLaunch = async () => {
    if (!canonicalSiteId || launching) return;
    setLaunching(true);
    setError(null);
    try {
      const res = await apiRequest<LaunchResponse>(
        `/api/v1/v2/assets/${encodeURIComponent(canonicalSiteId)}/genuis-seo-launch`,
        { method: 'POST' }
      );
      setLaunchResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de préparer l’accès Genuis SEO.');
    } finally {
      setLaunching(false);
    }
  };

  if (compact) {
    return (
      <div className={`space-y-1.5 ${className}`}>
        <div className="flex flex-wrap items-center gap-1.5">
          <GenuisSeoScoreBadge seoSyncStatus={seoSyncStatus} seoSnapshot={seoSnapshot} />
          {canonicalSiteId && (
            <button
              type="button"
              disabled={launching}
              onClick={handleLaunch}
              className="group inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-indigo-600 via-violet-600 to-purple-600 px-2.5 py-1 text-[10px] font-extrabold text-white shadow-sm transition hover:brightness-110 disabled:opacity-60 cursor-pointer"
            >
              {launching ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Sparkles className="w-3 h-3 shrink-0" />
              )}
              <span>{ctaLabel}</span>
              <ChevronRight className="w-3 h-3 shrink-0 transition-transform group-hover:translate-x-0.5" />
            </button>
          )}
        </div>

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[10px] text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200 flex items-center justify-between gap-2">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} className="cursor-pointer" aria-label="Fermer">
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        {launchResult && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/90 px-2.5 py-2 text-[10px] text-indigo-950 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-100 space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <div className="font-bold">
                {safeLaunchUrl
                  ? `Session SSO prête pour « ${label} »`
                  : 'Connexion Genuis SEO prête côté WhatsAds'}
              </div>
              <button
                type="button"
                onClick={() => setLaunchResult(null)}
                className="text-indigo-500 hover:text-indigo-800 cursor-pointer"
                aria-label="Fermer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
            {safeLaunchUrl ? (
              <a
                href={safeLaunchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-indigo-700"
              >
                Ouvrir mon espace Genuis SEO
                <ExternalLink className="w-3 h-3" />
              </a>
            ) : (
              <p className="text-[10px] leading-relaxed opacity-85">
                {launchResult.message ||
                  'Configurez GENUIS_SEO_APP_URL sur le serveur pour activer la redirection directe.'}
              </p>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`rounded-2xl border border-indigo-200/80 dark:border-indigo-800/60 bg-gradient-to-br from-indigo-50/90 via-violet-50/70 to-purple-50/60 dark:from-indigo-950/40 dark:via-violet-950/30 dark:to-purple-950/25 p-4 space-y-3 ${className}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-xs font-extrabold text-indigo-950 dark:text-indigo-100">
              <Sparkles className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
              Genuis SEO & Search Console
            </span>
            <GenuisSeoScoreBadge seoSyncStatus={seoSyncStatus} seoSnapshot={seoSnapshot} />
          </div>
          <p className="text-[11px] text-indigo-900/80 dark:text-indigo-200/85 leading-relaxed">
            {assetKind === 'local_store'
              ? '80 % de vos clients locaux vous cherchent sur Google. Activez votre audit gratuit, l’indexation accélérée et votre tableau de bord Genuis Search Console pour suivre chaque visite.'
              : 'Doublez votre trafic organique sur Google. Activez votre audit SEO complet, le suivi Search Console détaillé et les recommandations techniques prioritaires.'}
          </p>
          {seoSnapshot && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-semibold text-indigo-900/75 dark:text-indigo-200/75">
              {seoSnapshot.pageSpeedScore !== null && (
                <span>Vitesse : {seoSnapshot.pageSpeedScore}/100</span>
              )}
              {seoSnapshot.indexedPages !== null && (
                <span>Pages indexées : {seoSnapshot.indexedPages}</span>
              )}
              {seoSnapshot.recommendationsCount > 0 && (
                <span>{seoSnapshot.recommendationsCount} recommandation(s)</span>
              )}
              {seoSnapshot.lastIssueSummary && (
                <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  {seoSnapshot.lastIssueSummary}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col sm:items-end gap-1.5 shrink-0">
          {canonicalSiteId && (
            <button
              type="button"
              disabled={launching}
              onClick={handleLaunch}
              className="group relative inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-purple-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-md shadow-indigo-500/20 transition-all hover:brightness-110 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              {launching ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4 shrink-0" />
              )}
              <span>{ctaLabel}</span>
              <ChevronRight className="w-4 h-4 shrink-0 transition-transform group-hover:translate-x-0.5" />
            </button>
          )}
          {safeDashboardUrl && !launchResult && (
            <a
              href={safeDashboardUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-700 hover:underline dark:text-indigo-300"
            >
              Voir le dernier rapport SEO
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="cursor-pointer" aria-label="Fermer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {launchResult && (
        <div className="rounded-xl border border-indigo-200 bg-white/90 dark:bg-slate-900/90 dark:border-indigo-700 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="text-[11px] text-slate-700 dark:text-slate-200 space-y-0.5">
            <div className="font-extrabold text-indigo-900 dark:text-indigo-200">
              {safeLaunchUrl
                ? `Accès sécurisé prêt pour « ${label} »`
                : 'Passerelle Genuis SEO prête côté WhatsAds'}
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400">
              {safeLaunchUrl
                ? 'Ce lien de connexion unique expire dans 5 minutes et ouvre votre espace Genuis SEO directement sur cet actif.'
                : launchResult.message ||
                  'Ajoutez la variable GENUIS_SEO_APP_URL sur le serveur pour activer l’ouverture directe.'}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {safeLaunchUrl && (
              <a
                href={safeLaunchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700 whitespace-nowrap"
              >
                Ouvrir Genuis SEO
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            <button
              type="button"
              onClick={() => setLaunchResult(null)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              aria-label="Fermer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
