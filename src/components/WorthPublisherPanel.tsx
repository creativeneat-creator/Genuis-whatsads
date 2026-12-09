import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileCheck2,
  KeyRound,
  Lock,
  MessageSquareWarning,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime, formatMoney } from '../lib/formatters.ts';
import {
  analyzeImageFileEdge,
  computeFileSha256,
  fileToDataUrl,
  getLightweightDeviceFingerprint,
  renderCampaignVisualCardAsPngBase64,
  renderCreativeAsPngBase64,
} from '../lib/worthEdge.ts';
import type { CreativeData, WorthCaptureType, WorthDecisionCode } from '../types/whatsads.ts';

export interface WorthPublisherPanelProps {
  reservationId: string;
  campaignId: string;
  campaignTitle: string;
  billingModel: string;
  channelType?: string;
  currency: string;
  creativeMediaUrl?: string;
  creative?: CreativeData;
  trackingShortUrl?: string;
  onSettled?: () => void;
}

interface WorthSessionRow {
  id: string;
  reservation_id: string;
  campaign_id: string;
  session_code: string;
  sequence_index: number;
  window_label: string;
  scheduled_after: string;
  scheduled_before: string;
  required_capture_type: string;
  status: string;
}

interface WorthProofRow {
  id: string;
  campaign_id: string;
  reservation_id: string;
  capture_type: string;
  declared_views_count: number;
  validated_billable_views: number;
  proof_level: string;
  decision_code: WorthDecisionCode;
  appeal_status: string | null;
  submitted_at: string;
  public_reason: string | null;
  publisher_net_minor: number | null;
  currency: string;
}

interface WorthScheduleResponse {
  consentAccepted: boolean;
  consentVersion: string;
  officialWhatsappNumber?: string;
  policyPersistence?: {
    enforceSessionScheduleWindow: boolean;
    minimumFinalWindowHours: number;
    maxCaptureAgeMinutes: number;
  };
  sessions: WorthSessionRow[];
  proofs: WorthProofRow[];
}

interface WorthChallengeResult {
  challengeId: string;
  sessionId: string;
  challengeCode: string;
  promptInstruction: string;
  ttlMinutes: number;
  maxCaptureAgeMinutes: number;
  expiresAt: string;
}

interface WorthVariantResult {
  variantId: string;
  variantReferenceCode: string;
  variantMediaUrl: string | null;
  watermarkedPngBase64: string | null;
}

interface WorthSubmitResult {
  proofId: string;
  proofLevel: string;
  decisionCode: WorthDecisionCode;
  publicReason: string;
  observedViewsCount: number;
  validatedBillableViews: number;
  publisherNetMinor: number;
  currency: string;
}

const DECISION_BADGE: Record<WorthDecisionCode, { label: string; cls: string }> = {
  A: { label: 'Décision A · Validée intégralement', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  B: { label: 'Décision B · Validée (ajustée)', cls: 'bg-teal-100 text-teal-800 border-teal-200' },
  C: { label: 'Décision C · Complément requis', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  D: { label: 'Décision D · Gains retenus (audit)', cls: 'bg-orange-100 text-orange-800 border-orange-200' },
  E: { label: 'Décision E · Preuve rejetée', cls: 'bg-rose-100 text-rose-800 border-rose-200' },
};

export function WorthPublisherPanel({
  reservationId,
  campaignId,
  campaignTitle,
  billingModel,
  channelType,
  currency,
  creativeMediaUrl,
  creative,
  trackingShortUrl,
  onSettled,
}: WorthPublisherPanelProps) {
  const [loading, setLoading] = useState(true);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [consentVersion, setConsentVersion] = useState('V1.0');
  const [acceptingConsent, setAcceptingConsent] = useState(false);
  const [sessions, setSessions] = useState<WorthSessionRow[]>([]);
  const [proofs, setProofs] = useState<WorthProofRow[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [activeChallenge, setActiveChallenge] = useState<WorthChallengeResult | null>(null);
  const [issuingChallenge, setIssuingChallenge] = useState(false);
  const [variant, setVariant] = useState<WorthVariantResult | null>(null);
  const [preparingVariant, setPreparingVariant] = useState(false);

  const [captureType, setCaptureType] = useState<WorthCaptureType>('SCREENSHOT_PRIMARY');
  const [declaredViews, setDeclaredViews] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [submittingProof, setSubmittingProof] = useState(false);
  const [lastResult, setLastResult] = useState<WorthSubmitResult | null>(null);

  const [appealProofId, setAppealProofId] = useState<string | null>(null);
  const [appealReason, setAppealReason] = useState('');
  const [submittingAppeal, setSubmittingAppeal] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadSchedule = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<WorthScheduleResponse>('/api/v1/worth/publisher/schedule');
      setConsentAccepted(Boolean(data.consentAccepted));
      if (data.consentVersion) setConsentVersion(data.consentVersion);

      let resSessions = (data.sessions || []).filter((s) => s.reservation_id === reservationId);
      if (resSessions.length === 0) {
        try {
          const created = await apiRequest<{ sessions: WorthSessionRow[] }>('/api/v1/worth/sessions', {
            method: 'POST',
            body: { reservationId },
          });
          resSessions = created.sessions || [];
        } catch {
          // Reservation might not be in an active state yet
        }
      }
      setSessions(resSessions);
      setProofs((data.proofs || []).filter((p) => p.reservation_id === reservationId));

      const firstOpen = resSessions.find((s) => s.status === 'pending' || s.status === 'needs_retry') || resSessions[0];
      if (firstOpen) {
        setSelectedSessionId((prev) => prev || firstOpen.id);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Impossible de charger les sessions WhatsAds Proof.');
    } finally {
      setLoading(false);
    }
  }, [reservationId]);

  useEffect(() => {
    void loadSchedule();
  }, [loadSchedule]);

  const selectedSession = useMemo(
    () => sessions.find((s) => s.id === selectedSessionId) || null,
    [sessions, selectedSessionId]
  );

  const handleAcceptConsent = async () => {
    setAcceptingConsent(true);
    setError(null);
    try {
      await apiRequest('/api/v1/worth/consent', {
        method: 'POST',
        body: { accepted: true },
      });
      setConsentAccepted(true);
      setNotice(`Politique de validation des vues (${consentVersion}) acceptée.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la validation du consentement.');
    } finally {
      setAcceptingConsent(false);
    }
  };

  const handlePrepareVariant = async () => {
    setPreparingVariant(true);
    setError(null);
    try {
      let basePngBase64: string | null = null;
      if (creativeMediaUrl) {
        basePngBase64 = await renderCreativeAsPngBase64(creativeMediaUrl);
      }
      if (!basePngBase64) {
        basePngBase64 = renderCampaignVisualCardAsPngBase64({
          title: campaignTitle,
          brandName: creative?.brandName,
          headline: creative?.headline,
          bodyText: creative?.bodyText,
          ctaText: creative?.ctaText,
          destinationUrl: creative?.destinationUrl,
          trackingShortUrl,
        });
      }
      const res = await apiRequest<WorthVariantResult>(`/api/v1/worth/campaigns/${campaignId}/media-variants`, {
        method: 'POST',
        body: basePngBase64 ? { basePngBase64 } : {},
      });
      setVariant(res);
      setNotice(`Visuel certifié (${res.variantReferenceCode}) prêt pour publication.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Impossible de préparer le visuel certifié.');
    } finally {
      setPreparingVariant(false);
    }
  };

  const handleDownloadVariant = () => {
    if (!variant) return;
    const href = variant.watermarkedPngBase64
      ? `data:image/png;base64,${variant.watermarkedPngBase64}`
      : variant.variantMediaUrl;
    if (!href) return;
    const a = document.createElement('a');
    a.href = href;
    a.download = `whatsads-${variant.variantReferenceCode || campaignId.slice(0, 8)}.png`;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleIssueChallenge = async (sessionId: string) => {
    setIssuingChallenge(true);
    setError(null);
    setNotice(null);
    try {
      const ch = await apiRequest<WorthChallengeResult>('/api/v1/worth/challenges', {
        method: 'POST',
        body: { sessionId },
      });
      setActiveChallenge(ch);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Impossible de générer le code session.');
    } finally {
      setIssuingChallenge(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] || null;
    setSelectedFile(f);
    setError(null);
  };

  const handleSubmitProof = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const viewsCount = Math.max(0, Math.round(Number(declaredViews || 0)));
    if (viewsCount <= 0) {
      setError('Veuillez saisir le nombre exact de vues observées sur votre capture.');
      return;
    }
    if (!selectedFile) {
      setError('Veuillez sélectionner la capture brute de votre statut ou vidéo.');
      return;
    }

    setSubmittingProof(true);
    try {
      const [dataBase64, clientSha256, clientEdgeHints] = await Promise.all([
        fileToDataUrl(selectedFile),
        computeFileSha256(selectedFile),
        analyzeImageFileEdge(selectedFile, creativeMediaUrl),
      ]);

      const result = await apiRequest<WorthSubmitResult>('/api/v1/worth/proofs', {
        method: 'POST',
        body: {
          campaignId,
          reservationId,
          sessionId: selectedSession?.id || undefined,
          challengeCode:
            activeChallenge && activeChallenge.sessionId === selectedSession?.id
              ? activeChallenge.challengeCode
              : undefined,
          captureType,
          declaredViewsCount: viewsCount,
          dataBase64,
          mimeType: selectedFile.type || 'image/png',
          fileName: selectedFile.name || 'whatsads_capture.png',
          clientSha256,
          clientFileLastModifiedMs: Number.isFinite(selectedFile.lastModified) ? selectedFile.lastModified : null,
          clientTimezoneOffsetMinutes: new Date().getTimezoneOffset(),
          deviceFingerprint: getLightweightDeviceFingerprint(),
          clientEdgeHints,
        },
      });

      setLastResult(result);
      setDeclaredViews('');
      setSelectedFile(null);
      setActiveChallenge(null);
      setNotice(result.publicReason || 'Preuve enregistrée.');
      await loadSchedule();
      onSettled?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erreur lors du dépôt de la preuve.');
    } finally {
      setSubmittingProof(false);
    }
  };

  const handleAppealSubmit = async (proofId: string) => {
    if (appealReason.trim().length < 10) {
      setError('Veuillez détailler votre motif de recours (au moins 10 caractères).');
      return;
    }
    setSubmittingAppeal(true);
    setError(null);
    try {
      await apiRequest(`/api/v1/worth/proofs/${proofId}/appeal`, {
        method: 'POST',
        body: { reason: appealReason.trim() },
      });
      setAppealProofId(null);
      setAppealReason('');
      setNotice('Recours transmis à l’équipe de modération WhatsAds.');
      await loadSchedule();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la soumission du recours.');
    } finally {
      setSubmittingAppeal(false);
    }
  };

  return (
    <div className="mt-3 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xs font-extrabold text-slate-900">
              WhatsAds Proof Intelligence · {billingModel.toUpperCase()}
              {channelType ? ` (${channelType === 'youtube' ? 'YouTube' : 'WhatsApp Status'})` : ''}
            </p>
            <p className="text-[11px] text-slate-600">
              Validation documentée des vues et règlement automatique sur votre portefeuille
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadSchedule()}
          disabled={loading}
          className="h-8 px-2.5 rounded-lg border border-emerald-200 bg-white hover:bg-emerald-50 text-emerald-700 text-[11px] font-bold inline-flex items-center gap-1"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Actualiser
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs text-emerald-900 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
          <span>{notice}</span>
        </div>
      )}

      {!consentAccepted ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2">
          <div className="flex items-start gap-2">
            <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-950 space-y-1">
              <p className="font-bold">Consentement requis · Politique de validation des vues ({consentVersion})</p>
              <p className="text-[11px] text-amber-900 leading-relaxed">
                En acceptant, vous vous engagez à publier le visuel officiel sans modification, à déposer des captures
                brutes non retouchées dans le créneau horaire prévu et à respecter les 10 clauses anti-fraude WhatsAds.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={acceptingConsent}
            onClick={() => void handleAcceptConsent()}
            className="h-9 px-3.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {acceptingConsent ? 'Validation...' : 'Accepter les 10 clauses et activer le dépôt'}
          </button>
        </div>
      ) : (
        <>
          {/* Marked visual kit */}
          <div className="rounded-xl border border-slate-200 bg-white p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs">
              <p className="font-bold text-slate-900 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                Visuel certifié WhatsAds (filigrane éditeur)
              </p>
              <p className="text-[11px] text-slate-500">
                {variant
                  ? `Variante ${variant.variantReferenceCode} prête à être publiée en statut.`
                  : 'Générez votre copie marquée pour accélérer la validation automatique.'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {!variant ? (
                <button
                  type="button"
                  disabled={preparingVariant}
                  onClick={() => void handlePrepareVariant()}
                  className="h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-[11px] font-bold inline-flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {preparingVariant ? 'Génération...' : 'Préparer mon visuel'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleDownloadVariant}
                  className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  Télécharger PNG
                </button>
              )}
            </div>
          </div>

          {/* Proof sessions */}
          {sessions.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Créneaux de pointage ({sessions.length})
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {sessions.map((s) => {
                  const isSelected = s.id === selectedSessionId;
                  const isLockedFuture =
                    Number(s.sequence_index || 1) > 1 &&
                    s.scheduled_after &&
                    new Date(s.scheduled_after).getTime() > Date.now();
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSelectedSessionId(s.id)}
                      className={`text-left rounded-xl border p-2.5 transition ${
                        isSelected
                          ? 'border-emerald-500 bg-white ring-2 ring-emerald-500/20'
                          : 'border-slate-200 bg-white/80 hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-[10px] font-bold text-slate-600">{s.session_code}</span>
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                            s.status === 'validated'
                              ? 'bg-emerald-100 text-emerald-700'
                              : s.status === 'flagged'
                              ? 'bg-rose-100 text-rose-700'
                              : isLockedFuture
                              ? 'bg-slate-100 text-slate-600'
                              : 'bg-amber-100 text-amber-700'
                          }`}
                        >
                          {s.status === 'validated'
                            ? 'Validée'
                            : s.status === 'flagged'
                            ? 'Signalée'
                            : isLockedFuture
                            ? 'Verrouillée'
                            : 'Ouverte'}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-slate-900 mt-1 truncate">{s.window_label}</p>
                      <p className="text-[10px] text-slate-500 mt-0.5 flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {formatDateTime(s.scheduled_after)}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Challenge generator for selected session */}
          {selectedSession && selectedSession.status !== 'validated' && (
            <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs">
                  <p className="font-bold text-slate-900">
                    Code session éphémère · {selectedSession.window_label}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Générez le code avant votre capture d’écran pour obtenir le niveau de preuve P3.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={issuingChallenge}
                  onClick={() => void handleIssueChallenge(selectedSession.id)}
                  className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-bold inline-flex items-center gap-1.5"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  {issuingChallenge ? 'Génération...' : 'Obtenir le code session'}
                </button>
              </div>
              {activeChallenge && activeChallenge.sessionId === selectedSession.id && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-extrabold text-sm text-emerald-900 tracking-wider">
                      {activeChallenge.challengeCode}
                    </span>
                    <span className="text-[10px] font-semibold text-emerald-700">
                      Expire le {formatDateTime(activeChallenge.expiresAt)}
                    </span>
                  </div>
                  <p className="text-[11px] text-emerald-900">{activeChallenge.promptInstruction}</p>
                </div>
              )}
            </div>
          )}

          {/* Proof Submission Form */}
          <form onSubmit={handleSubmitProof} className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
            <p className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5 text-emerald-600" />
              Déposer une capture justificative brute
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <select
                value={captureType}
                onChange={(e) => setCaptureType(e.target.value as WorthCaptureType)}
                className="sm:col-span-4 h-9 px-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800"
              >
                <option value="SCREENSHOT_PRIMARY">Capture d’écran brute</option>
                <option value="NATIVE_VIDEO">Enregistrement vidéo natif</option>
                <option value="MANUAL_OBSERVED">Compteur observé (complément)</option>
              </select>
              <input
                type="number"
                min={1}
                value={declaredViews}
                onChange={(e) => setDeclaredViews(e.target.value)}
                placeholder="Vues observées (ex: 420)"
                className="sm:col-span-4 h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-mono"
              />
              <label className="sm:col-span-4 h-9 px-3 rounded-xl border border-dashed border-emerald-300 bg-emerald-50/50 hover:bg-emerald-50 text-xs font-semibold text-emerald-800 flex items-center justify-center gap-1.5 cursor-pointer truncate">
                <FileCheck2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{selectedFile ? selectedFile.name : 'Choisir PNG/JPG/MP4'}</span>
                <input
                  type="file"
                  accept="image/*,video/mp4,video/quicktime"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={submittingProof}
              className="h-9 w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
            >
              <ShieldCheck className="w-4 h-4" />
              {submittingProof ? 'Analyse forensique & règlement en cours...' : 'Soumettre la preuve pour validation'}
            </button>
          </form>

          {lastResult && (
            <div className="rounded-xl border border-emerald-300 bg-white p-3 text-xs space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${
                    DECISION_BADGE[lastResult.decisionCode]?.cls || 'bg-slate-100 text-slate-800 border-slate-200'
                  }`}
                >
                  {DECISION_BADGE[lastResult.decisionCode]?.label || `Décision ${lastResult.decisionCode}`} ·{' '}
                  {lastResult.proofLevel}
                </span>
                {lastResult.publisherNetMinor > 0 && (
                  <span className="font-mono font-extrabold text-emerald-700">
                    +{formatMoney(lastResult.publisherNetMinor, lastResult.currency || currency)}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-700">{lastResult.publicReason}</p>
              <p className="text-[11px] text-slate-500 font-mono">
                Vues observées : {lastResult.observedViewsCount.toLocaleString('fr-FR')} · Vues facturables validées :{' '}
                {lastResult.validatedBillableViews.toLocaleString('fr-FR')}
              </p>
            </div>
          )}

          {/* Proof History */}
          {proofs.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Historique des preuves ({proofs.length})
              </p>
              <div className="space-y-1.5">
                {proofs.map((p) => {
                  const badge = DECISION_BADGE[p.decision_code];
                  const canAppeal =
                    ['C', 'D', 'E'].includes(p.decision_code) && p.appeal_status !== 'appealed';
                  return (
                    <div
                      key={p.id}
                      className="rounded-xl border border-slate-200 bg-white p-2.5 text-xs space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                            badge?.cls || 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {badge?.label || `Décision ${p.decision_code}`} · {p.proof_level}
                        </span>
                        <div className="flex items-center gap-2 font-mono text-[11px]">
                          <span className="inline-flex items-center gap-1 text-slate-700">
                            <Eye className="w-3 h-3" />
                            {Number(p.validated_billable_views || 0).toLocaleString('fr-FR')} /{' '}
                            {Number(p.declared_views_count || 0).toLocaleString('fr-FR')}
                          </span>
                          {Number(p.publisher_net_minor || 0) > 0 && (
                            <span className="font-bold text-emerald-700 inline-flex items-center gap-0.5">
                              <Award className="w-3 h-3" />
                              +{formatMoney(Number(p.publisher_net_minor || 0), p.currency || currency)}
                            </span>
                          )}
                        </div>
                      </div>
                      {p.public_reason && <p className="text-[11px] text-slate-600">{p.public_reason}</p>}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
                        <span>Soumis le {formatDateTime(p.submitted_at)}</span>
                        {p.appeal_status === 'appealed' ? (
                          <span className="text-amber-700 font-bold">Recours en cours d’examen</span>
                        ) : canAppeal ? (
                          <button
                            type="button"
                            onClick={() => {
                              setAppealProofId(appealProofId === p.id ? null : p.id);
                              setAppealReason('');
                            }}
                            className="text-amber-700 hover:text-amber-800 font-bold inline-flex items-center gap-1"
                          >
                            <MessageSquareWarning className="w-3 h-3" />
                            Contester / Faire appel
                          </button>
                        ) : null}
                      </div>

                      {appealProofId === p.id && (
                        <div className="pt-1.5 border-t border-slate-100 space-y-1.5">
                          <textarea
                            rows={2}
                            value={appealReason}
                            onChange={(e) => setAppealReason(e.target.value)}
                            placeholder="Expliquez pourquoi cette preuve est légitime (min. 10 caractères)..."
                            className="w-full rounded-lg border border-slate-200 p-2 text-xs"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setAppealProofId(null)}
                              className="h-7 px-2.5 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-600"
                            >
                              Annuler
                            </button>
                            <button
                              type="button"
                              disabled={submittingAppeal}
                              onClick={() => void handleAppealSubmit(p.id)}
                              className="h-7 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-[11px] font-bold"
                            >
                              {submittingAppeal ? 'Envoi...' : 'Envoyer le recours'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
