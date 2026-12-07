import { useState } from 'react';
import {
  Award,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileUp,
  Image as ImageIcon,
  Lock,
  MessageCircle,
  QrCode,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { COUNTRY_PREFIX_CATALOG, PRIORITY_COUNTRIES, getDefaultPrefixForCountry, prefixToCountryCode } from '../lib/targetingCatalog.ts';
import {
  analyzeNativeDeviceContacts,
  analyzeVcfOrCsvText,
  isNativeContactPickerSupported,
  normalizeWeightsMap,
} from '../lib/contactAnalyzer.ts';
import {
  STATUS_TEST_POSTER_BG_URL,
  renderStatusTestPosterAsPngBase64,
} from '../lib/worthEdge.ts';
import { buildStatusTestCopy } from '../lib/culturalLocalization.ts';

interface LocalContactPrefixAnalyzerProps {
  primaryCountryCode: string;
  contactCountryPrefixes: string[];
  audienceCountryWeights: Record<string, number>;
  onChange: (nextPrefixes: string[], nextWeights: Record<string, number>) => void;
  compact?: boolean;
}

export function LocalContactPrefixAnalyzer({
  primaryCountryCode,
  contactCountryPrefixes,
  audienceCountryWeights,
  onChange,
  compact = false,
}: LocalContactPrefixAnalyzerProps) {
  const [consentChecked, setConsentChecked] = useState(false);
  const [analysisSummary, setAnalysisSummary] = useState<string | null>(null);
  const [analysisErr, setAnalysisErr] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  const nativePickerAvailable = isNativeContactPickerSupported();

  // Derive visible countries from current weights or selected prefixes
  const activeCountryCodes = Array.from(
    new Set([
      ...Object.keys(audienceCountryWeights).filter((k) => Number(audienceCountryWeights[k]) > 0),
      ...contactCountryPrefixes
        .map((p) => prefixToCountryCode(p))
        .filter((x): x is string => Boolean(x)),
    ])
  );
  if (activeCountryCodes.length === 0 && primaryCountryCode) {
    activeCountryCodes.push(primaryCountryCode.toUpperCase());
  }

  const applyAnalyzedWeights = (
    res: { totalContactsScanned: number; recognizedCount: number; countryWeights: Record<string, number>; prefixes: string[] }
  ) => {
    if (res.recognizedCount === 0 || Object.keys(res.countryWeights).length === 0) {
      setAnalysisErr(
        `Aucun indicatif pays reconnu sur ${res.totalContactsScanned} contact(s) analysé(s). Vérifiez que le fichier .vcf/.csv contient des numéros.`
      );
      return;
    }
    const mergedPrefixes = Array.from(new Set([...res.prefixes]));
    onChange(mergedPrefixes, res.countryWeights);
    setAnalysisSummary(
      `${res.recognizedCount} contact(s) analysé(s) localement (0 numéro envoyé au serveur) · Répartition pays calculée automatiquement.`
    );
  };

  const handleNativePicker = async () => {
    setAnalysisErr(null);
    if (!consentChecked) {
      setAnalysisErr('Cochez d’abord votre consentement pour lancer l’analyse locale.');
      return;
    }
    setScanning(true);
    try {
      const res = await analyzeNativeDeviceContacts(primaryCountryCode);
      applyAnalyzedWeights(res);
    } catch (e: unknown) {
      setAnalysisErr(e instanceof Error ? e.message : 'Sélection annulée ou impossible.');
    } finally {
      setScanning(false);
    }
  };

  const handleFileUpload = async (file: File) => {
    setAnalysisErr(null);
    if (!consentChecked) {
      setAnalysisErr('Cochez d’abord votre consentement pour analyser ce fichier localement.');
      return;
    }
    setScanning(true);
    try {
      const text = await file.text();
      const res = analyzeVcfOrCsvText(text, primaryCountryCode);
      applyAnalyzedWeights(res);
    } catch (e: unknown) {
      setAnalysisErr(e instanceof Error ? e.message : 'Impossible de lire ce fichier contacts.');
    } finally {
      setScanning(false);
    }
  };

  const togglePrefix = (prefix: string, code: string) => {
    const exists = contactCountryPrefixes.includes(prefix);
    const nextPrefixes = exists
      ? contactCountryPrefixes.filter((p) => p !== prefix)
      : [...contactCountryPrefixes, prefix];

    const nextWeightsRaw: Record<string, number> = { ...audienceCountryWeights };
    if (exists) {
      delete nextWeightsRaw[code];
    } else {
      nextWeightsRaw[code] = nextWeightsRaw[code] || 20;
    }
    const normalized =
      Object.keys(nextWeightsRaw).length > 0
        ? normalizeWeightsMap(nextWeightsRaw)
        : { [primaryCountryCode.toUpperCase()]: 100 };

    onChange(
      nextPrefixes.length > 0 ? nextPrefixes : [getDefaultPrefixForCountry(primaryCountryCode)],
      normalized
    );
  };

  const updateCountryWeight = (code: string, pct: number) => {
    const safePct = Math.max(0, Math.min(100, Math.round(Number(pct || 0))));
    const nextWeights = { ...audienceCountryWeights, [code]: safePct };
    onChange(contactCountryPrefixes, nextWeights);
  };

  const handleNormalizeAll = () => {
    const current: Record<string, number> = {};
    for (const cc of activeCountryCodes) {
      current[cc] = audienceCountryWeights[cc] ?? Math.round(100 / Math.max(1, activeCountryCodes.length));
    }
    const normalized = normalizeWeightsMap(current);
    onChange(contactCountryPrefixes, normalized);
  };

  const totalPct = activeCountryCodes.reduce((sum, cc) => sum + Number(audienceCountryWeights[cc] || 0), 0);

  return (
    <div className="space-y-3">
      {/* Prefix chips */}
      <div className="space-y-2">
        <label className="block text-xs font-bold text-slate-800">
          Indicatifs pays de vos contacts &amp; spectateurs
        </label>
        <div className="flex flex-wrap gap-1.5">
          {Array.from(
            new Map(
              [
                ...PRIORITY_COUNTRIES.slice(0, 12),
                ...COUNTRY_PREFIX_CATALOG.filter((c) => contactCountryPrefixes.includes(c.prefix)),
              ].map((c) => [c.countryCode, c])
            ).values()
          ).map((c) => {
            const active = contactCountryPrefixes.includes(c.prefix);
            return (
              <button
                key={c.countryCode}
                type="button"
                onClick={() => togglePrefix(c.prefix, c.countryCode)}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border transition-colors ${
                  active
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-300 dark:hover:border-emerald-500'
                }`}
              >
                {c.label}
              </button>
            );
          })}
        </div>
        <select
          value=""
          onChange={(e) => {
            const found = COUNTRY_PREFIX_CATALOG.find((c) => c.countryCode === e.target.value);
            if (found && !contactCountryPrefixes.includes(found.prefix)) {
              togglePrefix(found.prefix, found.countryCode);
            }
          }}
          className="w-full sm:w-auto text-[11px] border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 py-1.5 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
        >
          <option value="">+ Ajouter un autre pays / indicatif international...</option>
          {COUNTRY_PREFIX_CATALOG.map((c) => (
            <option key={c.countryCode} value={c.countryCode}>
              {c.countryName} ({c.prefix})
            </option>
          ))}
        </select>
      </div>

      {/* Weighted % Distribution per country */}
      {activeCountryCodes.length > 0 && (
        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                Répartition % estimée de vos contacts par pays
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Évite de compter 100% sur un seul pays si votre audience est multi-pays.
              </div>
            </div>
            <button
              type="button"
              onClick={handleNormalizeAll}
              className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-[11px] font-bold text-slate-700 dark:text-slate-100 hover:border-emerald-500 shrink-0"
            >
              Équilibrer (100%)
            </button>
          </div>

          <div className="space-y-2">
            {activeCountryCodes.map((cc) => {
              const cat = COUNTRY_PREFIX_CATALOG.find((c) => c.countryCode === cc);
              const val = Number(audienceCountryWeights[cc] ?? Math.round(100 / activeCountryCodes.length));
              return (
                <div key={cc} className="flex items-center gap-2.5 text-xs">
                  <div className="w-28 sm:w-36 font-semibold text-slate-800 truncate">
                    {cat ? `${cat.countryName} (${cat.prefix})` : cc}
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={val}
                    onChange={(e) => updateCountryWeight(cc, Number(e.target.value))}
                    className="flex-1 accent-emerald-600"
                  />
                  <div className="flex items-center gap-1 shrink-0">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={val}
                      onChange={(e) => updateCountryWeight(cc, Number(e.target.value))}
                      className="w-14 h-8 text-xs font-mono text-right border border-slate-300 rounded-lg px-1.5 bg-white"
                    />
                    <span className="text-slate-500 font-mono">%</span>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="text-[11px] font-mono text-slate-500 flex items-center justify-between">
            <span>Total déclaré : {totalPct}%</span>
            {totalPct !== 100 && (
              <span className="text-amber-700 font-semibold">Sera normalisé à 100% lors de l’enregistrement</span>
            )}
          </div>
        </div>
      )}

      {/* Privacy-by-design 100% Local Contact Analyzer */}
      <div className={`rounded-2xl border border-emerald-200 dark:border-emerald-700/50 bg-emerald-50/50 dark:bg-emerald-950/45 ${compact ? 'p-3' : 'p-3.5'} space-y-2.5`}>
        <div className="flex items-start gap-2.5">
          <Lock className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="text-xs font-extrabold text-emerald-950 dark:text-emerald-200">
              Détection automatique par pays de vos contacts (100% local)
            </div>
            <p className="text-[11px] text-emerald-900/80 dark:text-slate-200 leading-relaxed">
              Avec votre consentement, votre appareil compte uniquement les préfixes (+229, +228, +33...).{' '}
              <strong className="dark:text-white">Aucun numéro ni nom n’est envoyé ou stocké sur WhatsAds.</strong>
            </p>
          </div>
        </div>

        <label className="flex items-start gap-2 text-[11px] font-semibold text-slate-800 dark:text-slate-100 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={consentChecked}
            onChange={(e) => {
              setConsentChecked(e.target.checked);
              setAnalysisErr(null);
            }}
            className="mt-0.5 w-4 h-4 accent-emerald-600 rounded"
          />
          <span>
            J’accepte d’analyser localement les préfixes pays de mes contacts (aucun numéro ne quitte mon téléphone).
          </span>
        </label>

        <div className="flex flex-wrap gap-2">
          {nativePickerAvailable && (
            <button
              type="button"
              disabled={scanning}
              onClick={handleNativePicker}
              className="h-9 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              <Smartphone className="w-3.5 h-3.5" />
              {scanning ? 'Analyse...' : 'Sélectionner mes contacts (Android)'}
            </button>
          )}
          <label className="h-9 px-3 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-emerald-300 dark:border-emerald-700/60 text-emerald-900 dark:text-emerald-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
            <FileUp className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
            <span>{scanning ? 'Analyse...' : 'Importer fichier contacts (.vcf / .csv)'}</span>
            <input
              type="file"
              accept=".vcf,.csv,.txt,text/vcard,text/csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFileUpload(f);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        {analysisSummary && (
          <div className="p-2 rounded-xl bg-emerald-100/80 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700/60 text-emerald-950 dark:text-emerald-200 text-[11px] font-semibold flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span>{analysisSummary}</span>
          </div>
        )}
        {analysisErr && (
          <div className="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-700/50 text-rose-800 dark:text-rose-200 text-[11px] font-medium">
            {analysisErr}
          </div>
        )}
      </div>
    </div>
  );
}

interface WhatsAppCalibrationCardProps {
  publicName?: string;
  countryCode?: string;
  city?: string | null;
  calibrationUrl?: string;
  calibrationQrDataUrl?: string;
  calibrationClicks: number;
  calibratedAt?: string | null;
  measuredGeo: Record<string, { count: number; pct: number }>;
  measuredHours: Record<string, number>;
  audienceCountryWeights: Record<string, number>;
  effectiveCountryWeights?: Record<string, number>;
  realityMode?: string;
  onOpenQr: (title: string, qrDataUrl: string, shortUrl: string) => void;
  onCopied: (text: string) => void;
}

export function WhatsAppCalibrationCard({
  publicName = 'Mon Audience',
  countryCode,
  city,
  calibrationUrl,
  calibrationQrDataUrl,
  calibrationClicks,
  calibratedAt,
  measuredGeo,
  measuredHours,
  audienceCountryWeights,
  effectiveCountryWeights,
  realityMode,
  onOpenQr,
  onCopied,
}: WhatsAppCalibrationCardProps) {
  const [copied, setCopied] = useState(false);
  const [downloadingPoster, setDownloadingPoster] = useState(false);
  const measuredEntries = Object.entries(measuredGeo).sort((a, b) => b[1].pct - a[1].pct);
  const weightEntries = Object.entries(audienceCountryWeights).sort((a, b) => b[1] - a[1]);
  const effectiveEntries = Object.entries(effectiveCountryWeights || {}).sort((a, b) => b[1] - a[1]);
  const topHours = Object.entries(measuredHours)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([h]) => `${h}h UTC`);

  const statusCopy = buildStatusTestCopy({
    countryCode,
    city,
    publicName,
    calibrationUrl,
  });
  const shareText = statusCopy.shareText;
  const whatsappUrl = shareText ? `https://wa.me/?text=${encodeURIComponent(shareText)}` : '#';
  const displayShortUrl = statusCopy.shortUrl;

  const handleCopy = async () => {
    if (!calibrationUrl) return;
    try {
      await navigator.clipboard.writeText(calibrationUrl);
      setCopied(true);
      onCopied('Lien de vérification copié. Postez-le avec l’affiche sur votre Statut WhatsApp !');
      setTimeout(() => setCopied(false), 2500);
    } catch {
      onCopied(`Lien de vérification : ${calibrationUrl}`);
    }
  };

  const handleDownloadPoster = async () => {
    if (!calibrationUrl || downloadingPoster) return;
    setDownloadingPoster(true);
    try {
      const dataUrl = await renderStatusTestPosterAsPngBase64({
        publicName: statusCopy.displayCreatorName,
        countryCode: statusCopy.countryCode,
        city: statusCopy.activeCity,
        calibrationUrl,
      });
      if (!dataUrl) {
        onCopied('Impossible de générer l’affiche sur ce navigateur. Utilisez le bouton « Publier sur Statut ».');
        return;
      }
      const slug = statusCopy.displayCreatorName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 24) || 'creatif';
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `whatsads-statut-test-${slug}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      onCopied('Affiche Statut Test prête ! Publiez cette image en Statut WhatsApp avec votre lien.');
    } finally {
      setDownloadingPoster(false);
    }
  };

  const realityLabel =
    realityMode === 'telemetry_authoritative'
      ? 'Audience 100% certifiée par trafic réel'
      : realityMode === 'reality_blending'
      ? 'Calibration progressive en cours (Loi de Réalité)'
      : 'Estimation .vcf en attente de Statut Test';

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
              calibratedAt
                ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-400'
                : 'bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-400'
            }`}
          >
            {calibratedAt ? <Award className="w-5 h-5" /> : <Sparkles className="w-5 h-5" />}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Statut Test WhatsAds · Vérifier votre public réel
              </h3>
              {calibratedAt ? (
                <span className="px-2 py-0.5 rounded-lg bg-emerald-600 text-white text-[10px] font-bold">
                  {calibrationClicks} clic{calibrationClicks > 1 ? 's' : ''} vérifié{calibrationClicks > 1 ? 's' : ''}
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 text-[10px] font-bold">
                  Débloque les tarifs Diaspora réels
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Téléchargez l’affiche prête à poster ou partagez votre lien en Statut : chaque clic réel confirme automatiquement les pays de vos spectateurs (aucune vidéo requise).
            </p>
          </div>
        </div>
      </div>

      {/* Two-column layout on desktop: Visual 9:16 Poster Card + Reality Telemetry Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left: Interactive 9:16 Status Test Visual Preview */}
        {calibrationUrl && (
          <div className="lg:col-span-5 flex flex-col justify-between p-3.5 rounded-2xl bg-slate-950 text-white border border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-emerald-400 flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                Affiche Statut Test prête (9:16)
              </span>
              <span className="text-[10px] font-mono text-slate-400">PNG HD</span>
            </div>

            <div className="relative mx-auto w-full max-w-[205px] aspect-[9/16] rounded-2xl overflow-hidden border border-emerald-500/35 shadow-lg bg-emerald-950">
              <img
                src={STATUS_TEST_POSTER_BG_URL}
                alt="Aperçu affiche Statut Test WhatsAds"
                className="absolute inset-0 w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-b from-slate-950/20 via-slate-950/60 to-slate-950/95 p-3 flex flex-col justify-between">
                <div className="inline-flex self-start px-2 py-1 rounded-md bg-emerald-500/20 border border-emerald-400/40 text-[9px] font-extrabold tracking-wide text-emerald-200">
                  {statusCopy.badgeLabel}
                </div>
                <div className="space-y-2">
                  <div className="text-[10px] font-bold text-emerald-300 truncate">
                    {statusCopy.headerBadgeName}
                  </div>
                  <div className="text-sm font-extrabold leading-tight text-white">
                    {statusCopy.headline}
                  </div>
                  <div className="rounded-xl bg-emerald-500 text-slate-950 text-[10px] font-extrabold py-1.5 px-2 text-center">
                    {statusCopy.ctaButtonPreviewLabel}
                  </div>
                  <div className="rounded-lg bg-slate-900/90 border border-emerald-400/30 px-2 py-1 text-[9px] font-mono text-emerald-100 truncate text-center">
                    {displayShortUrl}
                  </div>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleDownloadPoster}
              disabled={downloadingPoster}
              className="w-full min-h-[44px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center justify-center gap-2 px-3 transition-colors disabled:opacity-60"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>{downloadingPoster ? 'Préparation de l’affiche...' : 'Télécharger l’Affiche Statut'}</span>
            </button>
          </div>
        )}

        {/* Right: Measured Reality Bars & Loi de Réalité comparison */}
        <div className={`${calibrationUrl ? 'lg:col-span-7' : 'lg:col-span-12'} flex flex-col justify-between space-y-3`}>
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                {realityLabel}
              </span>
              {topHours.length > 0 && (
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  Pics : {topHours.join(' · ')}
                </span>
              )}
            </div>

            {measuredEntries.length > 0 ? (
              <div className="space-y-2">
                {measuredEntries.map(([code, stat]) => {
                  const cat = COUNTRY_PREFIX_CATALOG.find((c) => c.countryCode === code);
                  return (
                    <div key={code} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800 dark:text-slate-100">
                          {cat ? `${cat.countryName} (${cat.prefix})` : code}
                        </span>
                        <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                          {stat.pct}% ({stat.count} clic{stat.count > 1 ? 's' : ''})
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                        <div className="h-full bg-emerald-600 rounded-full" style={{ width: `${stat.pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : weightEntries.length > 0 ? (
              <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Estimation de départ (.vcf) :{' '}
                <span className="font-bold text-slate-900 dark:text-white">
                  {weightEntries.map(([code, pct]) => `${code} ${pct}%`).join(' · ')}
                </span>
                . Tant qu’aucun clic réel n’est mesuré hors pays local, la part diaspora reste prudemment plafonnée. Postez l’affiche ou le lien pour la débloquer.
              </div>
            ) : (
              <div className="text-xs text-slate-600 dark:text-slate-300">
                Aucun pays mesuré pour l’instant. Postez votre Statut Test WhatsAds pour certifier la géographie réelle de vos vues.
              </div>
            )}

            {effectiveEntries.length > 0 && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  Pondération active de vos paiements CPV :
                </span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">
                  {effectiveEntries.map(([code, pct]) => `${code} ${pct}%`).join(' · ')}
                </span>
              </div>
            )}
          </div>

          {/* Share & Action Buttons */}
          {calibrationUrl && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noreferrer"
                className="min-h-[44px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 px-3"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span>Publier sur Statut</span>
              </a>
              <button
                type="button"
                onClick={handleCopy}
                className="min-h-[44px] rounded-2xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 px-3"
              >
                {copied ? <Check className="w-4 h-4 shrink-0" /> : <Copy className="w-4 h-4 shrink-0" />}
                <span>{copied ? 'Lien copié' : 'Copier le lien'}</span>
              </button>
              {calibrationQrDataUrl && (
                <button
                  type="button"
                  onClick={() => onOpenQr('QR Code · Vérification du public', calibrationQrDataUrl, calibrationUrl)}
                  className="min-h-[44px] rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold flex items-center justify-center gap-1.5 px-3"
                >
                  <QrCode className="w-4 h-4 shrink-0" />
                  <span>QR Code</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
