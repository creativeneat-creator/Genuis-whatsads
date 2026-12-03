import { useEffect, useState } from 'react';
import { ArrowLeft, Award, CheckCircle2, Printer, ShieldCheck, XCircle } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime } from '../lib/formatters.ts';
import { BrandLogo } from './BrandLogo.tsx';

interface PublicCertificateData {
  valid: boolean;
  certificateCode: string;
  holderName: string;
  countryCode: string;
  city: string | null;
  publisherTier: string;
  trustScore: number;
  certificationTitle: string;
  certificationSubtitle: string;
  track: string;
  scorePercent: number;
  issuedAt: string;
}

export function CertificateVerificationView({
  certificateCode,
  onExitToHome,
}: {
  certificateCode: string;
  onExitToHome: () => void;
}) {
  const [cert, setCert] = useState<PublicCertificateData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    apiRequest<PublicCertificateData>(
      `/api/v1/community/public/certificates/${encodeURIComponent(certificateCode)}`
    )
      .then((res) => setCert(res))
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message : 'Certificat introuvable ou invalide.')
      )
      .finally(() => setLoading(false));
  }, [certificateCode]);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 p-4 sm:p-8 flex flex-col items-center justify-center">
      <div className="max-w-2xl w-full space-y-4">
        <div className="flex items-center justify-between gap-3 print:hidden">
          <button
            type="button"
            onClick={onExitToHome}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200"
          >
            <ArrowLeft className="w-4 h-4" />
            Retour à WhatsAds
          </button>
          {cert && (
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
            >
              <Printer className="w-4 h-4" />
              Imprimer / PDF
            </button>
          )}
        </div>

        {loading ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-10 text-center text-sm text-slate-500">
            Vérification cryptographique du certificat {certificateCode}...
          </div>
        ) : error || !cert ? (
          <div className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900 rounded-3xl p-8 text-center space-y-3">
            <XCircle className="w-10 h-10 text-rose-600 mx-auto" />
            <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">
              Certificat non vérifié
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {error || `Aucun certificat valide trouvé pour le code « ${certificateCode} ».`}
            </p>
          </div>
        ) : (
          <div className="bg-white dark:bg-slate-900 border-2 border-emerald-600/40 rounded-3xl p-6 sm:p-10 shadow-xl space-y-6 relative overflow-hidden">
            <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
              <BrandLogo size="md" subtitle="WhatsAds Academy Official Registry" />
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 text-xs font-extrabold">
                <CheckCircle2 className="w-4 h-4" />
                Certificat Authentique
              </div>
            </div>

            <div className="text-center space-y-3 py-4">
              <div className="w-16 h-16 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center mx-auto">
                <Award className="w-8 h-8 text-emerald-600" />
              </div>
              <div className="text-xs font-bold uppercase tracking-widest text-emerald-700 dark:text-emerald-400">
                {cert.certificationSubtitle}
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
                {cert.certificationTitle}
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Décerné officiellement à{' '}
                <strong className="text-slate-900 dark:text-white text-base">{cert.holderName}</strong>
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-[10px] text-slate-500">Code Vérification</div>
                <div className="font-mono font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {cert.certificateCode}
                </div>
              </div>
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-[10px] text-slate-500">Score Examen</div>
                <div className="font-mono font-extrabold text-emerald-700 dark:text-emerald-400 mt-0.5">
                  {cert.scorePercent}%
                </div>
              </div>
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-[10px] text-slate-500">Zone &amp; Score Confiance</div>
                <div className="font-bold text-slate-900 dark:text-white mt-0.5">
                  {cert.countryCode}
                  {cert.city ? ` (${cert.city})` : ''} · {cert.trustScore}/100
                </div>
              </div>
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-[10px] text-slate-500">Délivré le</div>
                <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                  {formatDateTime(cert.issuedAt)}
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                Registre public WhatsAds Community
              </span>
              <span className="font-mono">{cert.track}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
