import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  SearchCheck,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

interface LandingPageIssue {
  category: 'speed' | 'technical' | 'mobile' | 'seo' | 'conversion' | 'coherence';
  severity: 'low' | 'medium' | 'high';
  title: string;
  recommendation: string;
}

interface LandingPageReport {
  url: string;
  domain: string;
  fetchSucceeded: boolean;
  httpStatus: number;
  ttfbMs: number;
  score: number;
  coherenceScorePct: number | null;
  formFieldsCount: number;
  readyToLaunch: boolean;
  verdict: string;
  checks: Array<{ key: string; label: string; ok: boolean; detail: string }>;
  issues: LandingPageIssue[];
}

interface LandingPageIntelCardProps {
  destinationUrl: string;
  adHeadline?: string;
  adBody?: string;
  ctaText?: string;
}

export function LandingPageIntelCard({
  destinationUrl,
  adHeadline,
  adBody,
  ctaText,
}: LandingPageIntelCardProps) {
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<LandingPageReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const trimmed = (destinationUrl || '').trim();
  const canAnalyze =
    /^https?:\/\//i.test(trimmed) &&
    !/^https?:\/\/(wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|t\.me|exemple-boutique\.com|example\.com)/i.test(
      trimmed
    );

  if (!canAnalyze) return null;

  const runAnalysis = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<LandingPageReport>('/api/v1/web-intel/landing-page/analyze', {
        method: 'POST',
        body: {
          url: trimmed,
          adHeadline: adHeadline || '',
          adBody: adBody || '',
          ctaText: ctaText || '',
        },
      });
      setReport(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Analyse impossible pour cette URL.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[10px] font-medium text-indigo-700 dark:text-indigo-300">
          Synchronisé automatiquement avec Genuis SEO & Search Console.
        </p>
        <button
          type="button"
          onClick={runAnalysis}
          disabled={loading}
          className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[10px] font-bold text-indigo-800 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-200 cursor-pointer disabled:opacity-60"
        >
          {loading ? <Loader2 className="w-3 h-3 animate-spin" /> : <SearchCheck className="w-3 h-3" />}
          {loading ? 'Analyse…' : 'Diagnostiquer la page avant lancement'}
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[10px] text-rose-700 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="cursor-pointer" aria-label="Fermer">
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {report && (
        <div className="rounded-xl border border-indigo-200/80 bg-white dark:bg-slate-900 dark:border-indigo-800 p-3 space-y-2.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900 dark:text-white">
                <Sparkles className="w-3.5 h-3.5 text-violet-600" />
                Genuis Landing Page Intelligence
                <span
                  className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold ${
                    report.score >= 75
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                      : report.score >= 55
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                  }`}
                >
                  {report.score}/100
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">{report.verdict}</p>
            </div>
            <button
              type="button"
              onClick={() => setReport(null)}
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
              aria-label="Fermer le diagnostic"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {report.checks.map((chk) => (
              <div
                key={chk.key}
                className="flex items-start gap-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 px-2 py-1.5 text-[10px]"
              >
                {chk.ok ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="font-bold text-slate-800 dark:text-slate-100">{chk.label}</div>
                  <div className="text-slate-500 dark:text-slate-400">{chk.detail}</div>
                </div>
              </div>
            ))}
          </div>

          {report.issues.length > 0 && (
            <div className="space-y-1 pt-1 border-t border-slate-100 dark:border-slate-800">
              {report.issues.map((iss, idx) => (
                <div
                  key={`${iss.category}-${idx}`}
                  className="flex items-start gap-1.5 text-[10px] text-slate-700 dark:text-slate-200"
                >
                  <ShieldAlert
                    className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                      iss.severity === 'high' ? 'text-rose-600' : 'text-amber-600'
                    }`}
                  />
                  <span>
                    <strong>{iss.title} :</strong> {iss.recommendation}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
