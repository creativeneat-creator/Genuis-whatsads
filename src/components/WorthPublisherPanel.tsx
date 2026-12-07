import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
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
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime, formatMoney } from '../lib/formatters.ts';
import { useSiteConfig } from '../lib/siteConfig.ts';
import {
  analyzeImageFileEdge,
  computeFileSha256,
  fileToDataUrl,
  getLightweightDeviceFingerprint,
  renderCampaignVisualCardAsPngBase64,
  renderCreativeAsPngBase64,
} from '../lib/worthEdge.ts';

interface WorthSession {
  id: string;
  reservation_id: string;
  campaign_id: string;
  session_code: string;
  sequence_index?: number;
  window_label: string;
  scheduled_after: string;
  scheduled_before: string;
  status: string;
}

interface WorthProofItem {
  id: string;
  campaign_id: string;
  reservation_id: string;
  capture_type: 'NATIVE_VIDEO' | 'SCREENSHOT_PRIMARY' | 'MANUAL_OBSERVED';
  declared_views_count: number;
  validated_billable_views: number;
  proof_level: 'P1' | 'P2' | 'P3' | 'P4';
  decision_code: 'A' | 'B' | 'C' | 'D' | 'E';
  appeal_status: string | null;
  submitted_at: string;
  public_reason: string;
  publisher_net_minor: number;
  campaign_title: string;
  currency: string;
}

function getTenClausesSummary(officialNumber: string): string[] {
  const numText = officialNumber ? ` (${officialNumber})` : '';
  return [
    `01 · Enregistrement obligatoire du numéro WhatsApp officiel WhatsAds${numText} & Acceptation V1.0 : avant toute publication, enregistrez impérativement ce numéro officiel dans les contacts de votre téléphone pour activer les liens cliquables de vos statuts, recevoir les alertes campagnes et permettre le contrôle de présence 24h.`,
    '02 · Publication obligatoire du visuel officiel WhatsAds sans recadrage ni altération du visuel tatoué.',
    '03 · Maintien en ligne 24h obligatoire : le statut doit rester public et actif pendant 24h entières sans suppression précoce.',
    '04 · Jalons de pointage cadencés (T+0h mise en ligne, pointage intermédiaire, T+18h/T+24h clôture) avec code session éphémère.',
    '05 · Fraîcheur immédiate (< 20 min) : la capture d’écran doit être prise et envoyée dans les 20 minutes suivant la génération du code session (horodatage PNG/EXIF certifié).',
    '06 · Barre d’état et heure visibles : l’heure de votre smartphone en haut de l’écran doit rester visible (capture complète non rognée au ras du texte).',
    '07 · Audit de présence Sentinelle & Sonde de trafic : WhatsAds vérifie le maintien réel sur 24h grâce au numéro officiel enregistré dans vos contacts et à la régularité des clics, sans aucun robot automatique.',
    '08 · Rémunération incrémentale & Objectif collectif : seules les vues nettes réelles sont rémunérées dans la limite de l’objectif (rattrapage au pointage suivant si créneau raté).',
    '09 · Décisions transparentes & Recours en 1 clic : A/B = paiement immédiat, C = revue assistée, D = gel ciblé sur ce seul pointage avec contestation en 1 clic, E = rejet motivé pour falsification ou suppression.',
    '10 · Confidentialité absolue : aucun message privé, aucun contact ni carnet d’adresses WhatsApp n’est lu ; seuls l’heure et le compteur de vues sont analysés.',
  ];
}

interface WorthPublisherPanelProps {
  reservationId: string;
  campaignId: string;
  campaignTitle?: string;
  billingModel: string;
  channelType?: string;
  currency: string;
  creativeMediaUrl?: string;
  creative?: {
    headline?: string;
    bodyText?: string;
    ctaText?: string;
    brandName?: string;
    destinationUrl?: string;
    mediaUrl?: string;
  };
  trackingShortUrl?: string;
  onSettled?: () => void;
}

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
  const isYouTube = channelType === 'youtube';
  const isWorthViewsCampaign =
    ((channelType || 'whatsapp_status') === 'whatsapp_status' || isYouTube) &&
    ['CPV', 'CPM'].includes(billingModel.toUpperCase());

  const [consentAccepted, setConsentAccepted] = useState<boolean>(true);
  const [showConsentModal, setShowConsentModal] = useState(false);
  const [consentSubmitting, setConsentSubmitting] = useState(false);

  const [sessions, setSessions] = useState<WorthSession[]>([]);
  const [proofs, setProofs] = useState<WorthProofItem[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [activeChallenge, setActiveChallenge] = useState<{
    challengeCode: string;
    expiresAt: string;
    instructions: string;
  } | null>(null);

  const [variantLoading, setVariantLoading] = useState(false);
  const [variantInfo, setVariantInfo] = useState<{
    variantReferenceCode: string;
    variantMediaUrl: string | null;
    watermarkedPngBase64: string | null;
    previewSrc: string | null;
  } | null>(null);
  const [showVisualPreviewModal, setShowVisualPreviewModal] = useState(false);

  const [observedViews, setObservedViews] = useState<string>('');
  const [captureType, setCaptureType] = useState<'SCREENSHOT_PRIMARY' | 'NATIVE_VIDEO'>('SCREENSHOT_PRIMARY');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [submittingProof, setSubmittingProof] = useState(false);

  const [appealProofId, setAppealProofId] = useState<string | null>(null);
  const [appealReason, setAppealReason] = useState('');
  const [appealing, setAppealing] = useState(false);

  const { config: siteConfig } = useSiteConfig();
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [statusErr, setStatusErr] = useState<string | null>(null);
  const [officialWhatsappNumber, setOfficialWhatsappNumber] = useState<string>('');
  const effectiveWhatsappNumber = officialWhatsappNumber || siteConfig.contactWhatsapp || '';
  const tenClausesSummary = getTenClausesSummary(effectiveWhatsappNumber);
  const [policyPersistence, setPolicyPersistence] = useState<{
    enforceSessionScheduleWindow: boolean;
    minimumFinalWindowHours: number;
    maxCaptureAgeMinutes: number;
  } | null>(null);

  const loadWorthSchedule = useCallback(async () => {
    try {
      const [sched, consent] = await Promise.all([
        apiRequest<{
          consentAccepted: boolean;
          officialWhatsappNumber?: string;
          policyPersistence?: {
            enforceSessionScheduleWindow: boolean;
            minimumFinalWindowHours: number;
            maxCaptureAgeMinutes: number;
          };
          sessions: WorthSession[];
          proofs: WorthProofItem[];
        }>('/api/v1/worth/publisher/schedule'),
        apiRequest<{ accepted: boolean }>('/api/v1/worth/consent/status'),
      ]);
      setConsentAccepted(Boolean(consent.accepted && sched.consentAccepted));
      if (sched.officialWhatsappNumber !== undefined) {
        setOfficialWhatsappNumber(sched.officialWhatsappNumber || '');
      }
      if (sched.policyPersistence) {
        setPolicyPersistence(sched.policyPersistence);
      }
      let resSessions = (sched.sessions || []).filter((s) => s.reservation_id === reservationId);
      if (resSessions.length === 0) {
        const created = await apiRequest<{ sessions: WorthSession[] }>('/api/v1/worth/sessions', {
          method: 'POST',
          body: { reservationId },
        }).catch(() => ({ sessions: [] }));
        resSessions = created.sessions || [];
      }
      setSessions(resSessions);
      const nextPending = resSessions.find((s) => s.status === 'pending') || resSessions[0];
      if (nextPending && !selectedSessionId) {
        setSelectedSessionId(nextPending.id);
      }
      setProofs((sched.proofs || []).filter((p) => p.reservation_id === reservationId));
    } catch {
      // Ignore silent load errors on non-WORTH missions
    }
  }, [reservationId, selectedSessionId]);

  useEffect(() => {
    void loadWorthSchedule();
    // Lightweight device attestation with non-penalizing web fallback
    void apiRequest('/api/v1/worth/device/attest', {
      method: 'POST',
      body: {
        platform: 'web',
        deviceFingerprint: getLightweightDeviceFingerprint(),
      },
    }).catch(() => {});
  }, [loadWorthSchedule]);

  const handleAcceptConsent = async () => {
    setConsentSubmitting(true);
    setStatusErr(null);
    try {
      await apiRequest('/api/v1/worth/consent', {
        method: 'POST',
        body: { accepted: true },
      });
      setConsentAccepted(true);
      setShowConsentModal(false);
      setStatusMsg('Politique WhatsAds (10 clauses · V1.0) acceptée. Vous pouvez soumettre vos preuves.');
    } catch (e: unknown) {
      setStatusErr(e instanceof Error ? e.message : 'Erreur d’enregistrement du consentement.');
    } finally {
      setConsentSubmitting(false);
    }
  };

  const triggerBrowserPngDownload = async (
    base64Png: string | null,
    mediaUrl: string | null,
    fallbackDataUrl: string | null,
    filename: string
  ): Promise<boolean> => {
    try {
      let blob: Blob | null = null;
      const b64Source = base64Png
        ? base64Png.includes(',')
          ? base64Png.split(',')[1]
          : base64Png
        : fallbackDataUrl && fallbackDataUrl.includes(',')
        ? fallbackDataUrl.split(',')[1]
        : null;

      if (b64Source) {
        const binary = atob(b64Source);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        blob = new Blob([bytes], { type: 'image/png' });
      } else if (mediaUrl) {
        const resp = await fetch(mediaUrl).catch(() => null);
        if (resp && resp.ok) {
          blob = await resp.blob();
        }
      }

      if (blob) {
        const objUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = objUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(objUrl), 2500);
        return true;
      }

      if (mediaUrl) {
        const a = document.createElement('a');
        a.href = mediaUrl;
        a.download = filename;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  const handleDownloadWorthVariant = async () => {
    if (variantInfo?.previewSrc) {
      const downloaded = await triggerBrowserPngDownload(
        variantInfo.watermarkedPngBase64,
        variantInfo.variantMediaUrl,
        variantInfo.previewSrc,
        `whatsads-visuel-${variantInfo.variantReferenceCode}.png`
      );
      if (downloaded) {
        setStatusMsg(
          `Téléchargement lancé : whatsads-visuel-${variantInfo.variantReferenceCode}.png. Publiez exactement ce média sur votre Statut.`
        );
        return;
      }
    }

    setVariantLoading(true);
    setStatusErr(null);
    try {
      const effectiveMediaUrl = creativeMediaUrl || creative?.mediaUrl || '';
      let basePngBase64 = effectiveMediaUrl ? await renderCreativeAsPngBase64(effectiveMediaUrl) : null;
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

      const res = await apiRequest<{
        variantId: string;
        variantReferenceCode: string;
        variantMediaUrl: string | null;
        watermarkedPngBase64: string | null;
      }>(`/api/v1/worth/campaigns/${campaignId}/media-variants`, {
        method: 'POST',
        body: { basePngBase64 },
      });

      const resolvedPreviewSrc = res.watermarkedPngBase64
        ? `data:image/png;base64,${res.watermarkedPngBase64}`
        : res.variantMediaUrl || basePngBase64 || null;

      setVariantInfo({
        variantReferenceCode: res.variantReferenceCode,
        variantMediaUrl: res.variantMediaUrl,
        watermarkedPngBase64: res.watermarkedPngBase64,
        previewSrc: resolvedPreviewSrc,
      });

      const downloaded = await triggerBrowserPngDownload(
        res.watermarkedPngBase64,
        res.variantMediaUrl,
        resolvedPreviewSrc,
        `whatsads-visuel-${res.variantReferenceCode}.png`
      );

      if (!downloaded && !resolvedPreviewSrc) {
        setStatusErr('Aucun média disponible pour cette campagne. Contactez l’annonceur ou le support.');
        return;
      }

      setStatusMsg(
        isYouTube
          ? `Visuel officiel WhatsAds YouTube prêt (${res.variantReferenceCode}). Associez-le à votre preuve vidéo YouTube.`
          : `Visuel officiel WhatsAds prêt (${res.variantReferenceCode}) et téléchargé. Publiez exactement ce média sur votre Statut WhatsApp.`
      );
    } catch (e: unknown) {
      setStatusErr(e instanceof Error ? e.message : 'Impossible de générer le visuel officiel WhatsAds.');
    } finally {
      setVariantLoading(false);
    }
  };

  const handleRequestChallenge = async () => {
    if (!selectedSessionId) {
      setStatusErr('Sélectionnez d’abord un jalon de capture.');
      return;
    }
    setStatusErr(null);
    try {
      const ch = await apiRequest<{
        challengeCode: string;
        expiresAt: string;
        instructions?: string;
        promptInstruction?: string;
      }>('/api/v1/worth/challenges', {
        method: 'POST',
        body: { sessionId: selectedSessionId },
      });
      setActiveChallenge({
        challengeCode: ch.challengeCode,
        expiresAt: ch.expiresAt,
        instructions: ch.instructions || ch.promptInstruction || '',
      });
      setStatusMsg(`Code session éphémère généré : ${ch.challengeCode}`);
    } catch (e: unknown) {
      setStatusErr(e instanceof Error ? e.message : 'Impossible de générer le code session.');
    }
  };

  const handleFilePicked = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] || null;
    setSelectedFile(f);
    if (f?.type.startsWith('video/')) {
      setCaptureType('NATIVE_VIDEO');
    } else if (f) {
      setCaptureType('SCREENSHOT_PRIMARY');
    }
  };

  const handleSubmitWorthProof = async () => {
    if (!consentAccepted) {
      setShowConsentModal(true);
      return;
    }
    const views = Math.round(Number(observedViews));
    if (!Number.isFinite(views) || views <= 0) {
      setStatusErr('Saisissez le nombre exact de vues observées (> 0) sur votre capture.');
      return;
    }
    if (!selectedFile) {
      setStatusErr('Sélectionnez la capture brute (image PNG/JPG ou vidéo native MP4).');
      return;
    }

    setSubmittingProof(true);
    setStatusErr(null);
    setStatusMsg(null);
    try {
      const [clientSha256, dataBase64, edgeHints] = await Promise.all([
        computeFileSha256(selectedFile),
        fileToDataUrl(selectedFile),
        analyzeImageFileEdge(selectedFile, creativeMediaUrl),
      ]);

      const res = await apiRequest<{
        proofId: string;
        proofLevel: string;
        decisionCode: string;
        decisionLabel: string;
        publicReason: string;
        validatedBillableViews: number;
        publisherNetMinor: number;
        currency: string;
      }>('/api/v1/worth/proofs', {
        method: 'POST',
        body: {
          campaignId,
          reservationId,
          sessionId: selectedSessionId || undefined,
          challengeCode: activeChallenge?.challengeCode || undefined,
          captureType,
          declaredViewsCount: views,
          fileName: selectedFile.name,
          mimeType: selectedFile.type || 'image/png',
          dataBase64,
          clientSha256,
          clientFileLastModifiedMs: Number.isFinite(selectedFile.lastModified) ? selectedFile.lastModified : undefined,
          clientTimezoneOffsetMinutes: new Date().getTimezoneOffset(),
          deviceFingerprint: getLightweightDeviceFingerprint(),
          clientEdgeHints: edgeHints,
        },
      });

      setStatusMsg(
        `Preuve évaluée : Décision ${res.decisionCode} (${res.proofLevel}) · +${res.validatedBillableViews} vue(s) documentée(s) P3${
          res.publisherNetMinor > 0 ? ` · Gain crédité : ${formatMoney(res.publisherNetMinor, res.currency)}` : ''
        } — ${res.publicReason}`
      );
      setSelectedFile(null);
      setActiveChallenge(null);
      setObservedViews('');
      await loadWorthSchedule();
      onSettled?.();
    } catch (e: unknown) {
      setStatusErr(e instanceof Error ? e.message : 'Erreur lors du dépôt de preuve WhatsAds.');
    } finally {
      setSubmittingProof(false);
    }
  };

  const handleAppealSubmit = async () => {
    if (!appealProofId || appealReason.trim().length < 10) {
      setStatusErr('Décrivez votre motif de recours en 10 caractères minimum.');
      return;
    }
    setAppealing(true);
    setStatusErr(null);
    try {
      await apiRequest(`/api/v1/worth/proofs/${appealProofId}/appeal`, {
        method: 'POST',
        body: { reason: appealReason.trim() },
      });
      setStatusMsg('Recours transmis au service Conformité WhatsAds pour réexamen humain.');
      setAppealProofId(null);
      setAppealReason('');
      await loadWorthSchedule();
    } catch (e: unknown) {
      setStatusErr(e instanceof Error ? e.message : 'Erreur lors de la soumission du recours.');
    } finally {
      setAppealing(false);
    }
  };

  return (
    <div className="mt-3 rounded-2xl border border-emerald-500/35 bg-slate-950 text-white p-3.5 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-extrabold text-emerald-300">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>
            Protocole WhatsAds {isYouTube ? 'YouTube P3' : 'P3'}{' '}
            {isWorthViewsCampaign ? `(${billingModel} Facturé à la Vue${isYouTube ? ' YouTube' : ''})` : '(Preuve Renforcée)'}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowConsentModal(true)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300 hover:text-amber-200 underline cursor-pointer"
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            <span>{consentAccepted ? '10 clauses (Acceptées)' : 'Lire les 10 clauses'}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadWorthSchedule()}
            className="inline-flex items-center gap-1 text-[11px] text-slate-300 hover:text-white cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" /> Actualiser
          </button>
        </div>
      </div>

      {!consentAccepted && (
        <div className="rounded-xl border border-amber-400/50 bg-amber-950/50 p-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] text-amber-100">
            <strong>Action requise :</strong> acceptez la Politique de Validation des Vues WhatsAds (10 clauses) avant de
            déposer une capture CPV/CPM.
          </div>
          <button
            type="button"
            onClick={() => setShowConsentModal(true)}
            className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-[11px] shrink-0 cursor-pointer"
          >
            Lire &amp; Accepter (10 clauses)
          </button>
        </div>
      )}

      {/* Step 1: Download Marked Variant + Challenge */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <button
          type="button"
          disabled={variantLoading}
          onClick={handleDownloadWorthVariant}
          className="h-10 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">
            {variantLoading
              ? 'Préparation visuel...'
              : variantInfo
              ? `Télécharger ${variantInfo.variantReferenceCode}`
              : 'Télécharger visuel officiel'}
          </span>
        </button>

        <button
          type="button"
          onClick={handleRequestChallenge}
          className="h-10 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-bold flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <KeyRound className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="truncate">
            {activeChallenge ? `Code : ${activeChallenge.challengeCode}` : 'Générer code session'}
          </span>
        </button>
      </div>

      {variantInfo?.previewSrc && (
        <div className="rounded-xl bg-slate-900/90 border border-emerald-500/35 p-2.5 flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowVisualPreviewModal(true)}
            className="w-16 h-20 rounded-lg overflow-hidden border border-slate-700 bg-slate-950 shrink-0 cursor-pointer hover:ring-2 hover:ring-emerald-400 transition"
            title="Agrandir le visuel officiel"
          >
            <img
              src={variantInfo.previewSrc}
              alt={`Visuel officiel ${variantInfo.variantReferenceCode}`}
              className="w-full h-full object-cover"
            />
          </button>
          <div className="flex-1 min-w-0 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono font-bold text-emerald-300 text-[11px] truncate">
                Visuel officiel · {variantInfo.variantReferenceCode}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() =>
                  void triggerBrowserPngDownload(
                    variantInfo.watermarkedPngBase64,
                    variantInfo.variantMediaUrl,
                    variantInfo.previewSrc,
                    `whatsads-visuel-${variantInfo.variantReferenceCode}.png`
                  )
                }
                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3 h-3" />
                <span>Télécharger PNG</span>
              </button>
              <button
                type="button"
                onClick={() => setShowVisualPreviewModal(true)}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer"
              >
                <Eye className="w-3 h-3" />
                <span>Afficher</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {activeChallenge && (
        <div className="rounded-xl bg-slate-900 border border-emerald-500/40 p-2.5 text-[11px] space-y-1">
          <div className="flex items-center justify-between gap-2 font-mono text-emerald-300 font-bold">
            <span>CODE SESSION ACTIF : {activeChallenge.challengeCode}</span>
            <span className="text-slate-400">Expire {formatDateTime(activeChallenge.expiresAt)}</span>
          </div>
          <p className="text-slate-300">{activeChallenge.instructions}</p>
        </div>
      )}

      {/* Official WhatsAds Sentinelle & Alerts Contact */}
      {effectiveWhatsappNumber && (
        <div className="rounded-xl bg-emerald-950/50 border border-emerald-500/35 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="space-y-0.5 min-w-0">
            <div className="font-bold text-emerald-300">
              Numéro Officiel WhatsAds Alertes &amp; Sentinelle :{' '}
              <span className="font-mono text-white">{effectiveWhatsappNumber}</span>
            </div>
            <p className="text-slate-300">
              Enregistrez ce numéro dans vos contacts pour activer les liens cliquables de vos statuts, recevoir les alertes campagnes et valider les contrôles de présence 24h.
            </p>
          </div>
          {effectiveWhatsappNumber.replace(/[^\d]/g, '') && (
            <a
              href={`https://wa.me/${effectiveWhatsappNumber.replace(/[^\d]/g, '')}?text=${encodeURIComponent('Bonjour WhatsAds, je souhaite enregistrer le canal officiel Alertes & Sentinelle.')}`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold shrink-0"
            >
              Ouvrir sur WhatsApp
            </a>
          )}
        </div>
      )}

      {/* Sessions Selector */}
      {sessions.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold text-slate-300 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-emerald-400" />
              <span>Jalons adaptatifs de capture :</span>
            </span>
            {policyPersistence && (
              <span className="text-[10px] font-mono text-slate-400">
                Pointage final ≥ T+{policyPersistence.minimumFinalWindowHours}h · Capture &lt; {policyPersistence.maxCaptureAgeMinutes} min
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {sessions.map((s) => {
              const selected = s.id === selectedSessionId;
              const isLocked =
                (policyPersistence?.enforceSessionScheduleWindow ?? true) &&
                Number(s.sequence_index || 1) > 1 &&
                Boolean(s.scheduled_after) &&
                new Date(s.scheduled_after).getTime() > Date.now();
              const statusTag =
                s.status === 'submitted' || s.status === 'validated'
                  ? 'validée ✓'
                  : isLocked
                  ? `ouvre ${formatDateTime(s.scheduled_after)}`
                  : 'débloqué ✓';
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedSessionId(s.id)}
                  className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-mono transition-colors ${
                    selected
                      ? isLocked
                        ? 'bg-amber-500/15 border-amber-400 text-amber-200 font-bold'
                        : 'bg-emerald-500/20 border-emerald-400 text-emerald-200 font-bold'
                      : isLocked
                      ? 'bg-slate-900/70 border-slate-800 text-slate-400 hover:border-slate-700'
                      : 'bg-slate-900 border-slate-800 text-slate-200 hover:border-slate-700'
                  }`}
                >
                  {isLocked ? '🔒 ' : ''}
                  {s.window_label} ({statusTag})
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 4-Point Visual Checklist for 100% Guaranteed Approval */}
      <div className="rounded-2xl bg-gradient-to-br from-slate-900 to-slate-950 border border-emerald-500/35 p-3.5 space-y-2.5 text-xs text-slate-200 shadow-md">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-emerald-400">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Checklist pour que votre capture soit validée à 100% :</span>
          </div>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/20 font-bold">
            Garantie Paiement
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
          <div className="flex items-start gap-2 bg-slate-800/70 rounded-xl p-2.5 border border-slate-700/60">
            <span className="font-extrabold text-emerald-400 shrink-0">1.</span>
            <div>
              <strong className="text-white">Statut 24h en ligne :</strong> Maintenez le statut public sans suppression précoce (vérification de persistance 24h et audits Sentinelle).
            </div>
          </div>
          <div className="flex items-start gap-2 bg-slate-800/70 rounded-xl p-2.5 border border-slate-700/60">
            <span className="font-extrabold text-emerald-400 shrink-0">2.</span>
            <div>
              <strong className="text-white">Capture récente (&lt; 20 min) :</strong> Prenez la capture d’écran juste après avoir généré le code session (fraîcheur certifiée).
            </div>
          </div>
          <div className="flex items-start gap-2 bg-slate-800/70 rounded-xl p-2.5 border border-slate-700/60">
            <span className="font-extrabold text-emerald-400 shrink-0">3.</span>
            <div>
              <strong className="text-white">Heure en haut visible :</strong> Ne rognez pas la barre d’état de votre smartphone ; l’heure du téléphone doit rester visible en haut.
            </div>
          </div>
          <div className="flex items-start gap-2 bg-slate-800/70 rounded-xl p-2.5 border border-slate-700/60">
            <span className="font-extrabold text-emerald-400 shrink-0">4.</span>
            <div>
              <strong className="text-white">Capture brute originale :</strong> Envoyez le fichier sans filtre, sans montage ni retouche pour être payé immédiatement.
            </div>
          </div>
        </div>
        <div className="text-[10px] text-slate-400 leading-relaxed pt-1 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-1">
          <span>
            💡 <strong>Créneau raté ?</strong> 0 capture envoyée = 0 FCFA. Mais si vous envoyez une capture nette au créneau suivant avant clôture, vos vues cumulées sont rattrapées sur le budget restant.
          </span>
          <span className="text-emerald-400 font-semibold">
            Tolérance horaire : aucune pénalité si l’heure est illisible, seules les incohérences flagrantes sont examinées.
          </span>
        </div>
      </div>

      {/* Proof Submission Form */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1">
        <input
          type="number"
          min={1}
          value={observedViews}
          onChange={(e) => setObservedViews(e.target.value)}
          placeholder="Vues observées (ex: 340)"
          className="sm:col-span-4 h-10 px-3 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono placeholder:text-slate-500"
        />
        <select
          value={captureType}
          onChange={(e) => setCaptureType(e.target.value as 'SCREENSHOT_PRIMARY' | 'NATIVE_VIDEO')}
          className="sm:col-span-3 h-10 px-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white"
        >
          <option value="SCREENSHOT_PRIMARY">Capture brute</option>
          <option value="NATIVE_VIDEO">Vidéo native</option>
        </select>
        <label className="sm:col-span-3 h-10 px-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer truncate">
          <Upload className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="truncate">{selectedFile ? selectedFile.name : 'Fichier brut'}</span>
          <input type="file" accept="image/png,image/jpeg,image/webp,video/mp4" className="hidden" onChange={handleFilePicked} />
        </label>
        <button
          type="button"
          disabled={submittingProof}
          onClick={handleSubmitWorthProof}
          className="sm:col-span-2 h-10 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-extrabold"
        >
          {submittingProof ? '...' : 'Valider'}
        </button>
      </div>

      {statusMsg && (
        <div className="rounded-xl bg-emerald-950/70 border border-emerald-500/40 text-emerald-200 p-2.5 text-[11px]">
          {statusMsg}
        </div>
      )}
      {statusErr && (
        <div className="rounded-xl bg-rose-950/70 border border-rose-500/40 text-rose-200 p-2.5 text-[11px]">
          {statusErr}
        </div>
      )}

      {/* Recent WhatsAds Proofs + Appeal Action */}
      {proofs.length > 0 && (
        <div className="space-y-1.5 pt-2 border-t border-slate-800">
          <div className="text-[11px] font-bold text-slate-300">Historique des preuves WhatsAds ({proofs.length})</div>
          <div className="space-y-1.5 max-h-48 overflow-y-auto">
            {proofs.map((pf) => (
              <div
                key={pf.id}
                className="rounded-xl bg-slate-900 border border-slate-800 p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 font-mono font-bold">
                    <span
                      className={
                        pf.decision_code === 'A' || pf.decision_code === 'B'
                          ? 'text-emerald-400'
                          : pf.decision_code === 'C'
                          ? 'text-amber-300'
                          : 'text-rose-400'
                      }
                    >
                      Décision {pf.decision_code} · {pf.proof_level}
                    </span>
                    <span className="text-slate-300">
                      {pf.declared_views_count} obs. → +{pf.validated_billable_views} vues P3
                    </span>
                    {pf.publisher_net_minor > 0 && (
                      <span className="text-emerald-300">+{formatMoney(pf.publisher_net_minor, pf.currency || currency)}</span>
                    )}
                  </div>
                  <div className="text-slate-400 truncate">{pf.public_reason}</div>
                </div>
                {['C', 'D', 'E'].includes(pf.decision_code) && pf.appeal_status !== 'appealed' && (
                  <button
                    type="button"
                    onClick={() => setAppealProofId(pf.id)}
                    className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-200 font-bold hover:bg-amber-500/30 shrink-0"
                  >
                    Contester / Recours
                  </button>
                )}
                {pf.appeal_status === 'appealed' && (
                  <span className="font-mono text-amber-300 shrink-0">Recours en cours</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 10-Clause Consent Modal (rendered via Portal to avoid container clipping) */}
      {showConsentModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Politique de Validation des Vues WhatsAds (10 clauses)"
          >
            <div className="bg-white text-slate-900 rounded-3xl max-w-xl w-full max-h-[88vh] flex flex-col shadow-2xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 text-emerald-700 font-extrabold text-sm">
                  <FileCheck2 className="w-5 h-5 shrink-0" />
                  <span>Politique de Validation des Vues WhatsAds (V1.0 · 10 clauses)</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowConsentModal(false)}
                  className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer"
                  aria-label="Fermer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-6 overflow-y-auto space-y-4">
                {effectiveWhatsappNumber && (
                  <div className="rounded-2xl bg-emerald-50 border border-emerald-300 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="font-extrabold text-emerald-900">
                        Étape préalable indispensable · Enregistrez le numéro WhatsApp WhatsAds :{' '}
                        <span className="font-mono text-emerald-700 bg-white px-2 py-0.5 rounded border border-emerald-200">
                          {effectiveWhatsappNumber}
                        </span>
                      </div>
                      <p className="text-[11px] text-emerald-950/80 leading-relaxed">
                        Ajoutez ce numéro officiel dans les contacts de votre téléphone avant de publier votre statut afin d’activer vos liens cliquables, recevoir nos alertes et valider la présence 24h (Sentinelle).
                      </p>
                    </div>
                    {effectiveWhatsappNumber.replace(/[^\d]/g, '') && (
                      <a
                        href={`https://wa.me/${effectiveWhatsappNumber.replace(/[^\d]/g, '')}?text=${encodeURIComponent('Bonjour WhatsAds, je souhaite enregistrer le numéro officiel Alertes & Sentinelle.')}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] shrink-0"
                      >
                        Ajouter sur WhatsApp
                      </a>
                    )}
                  </div>
                )}
                <p className="text-xs text-slate-600 leading-relaxed">
                  Pour protéger l’équité entre annonceurs et éditeurs honnêtes sur Statut WhatsApp, veuillez lire
                  attentivement ces 10 engagements contractuels (V1.0) :
                </p>
                <ul className="space-y-2.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-2xl p-4">
                  {tenClausesSummary.map((line) => (
                    <li key={line} className="flex items-start gap-2.5 leading-relaxed">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>

                {/* Acceptance Conditions & Consequences Matrix */}
                <div className="space-y-2 pt-2 border-t border-slate-200">
                  <div className="text-xs font-bold text-slate-900">
                    Conditions d’approbation des captures &amp; Conséquences pour l’Éditeur :
                  </div>
                  <div className="space-y-2 text-[11px]">
                    <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950">
                      <strong className="text-emerald-800">Décision A &amp; B (Approbation Immédiate) :</strong>
                      <p className="mt-0.5 text-slate-700">
                        <strong>Condition :</strong> Capture nette originale, prise dans les 20 min suivant le code session, barre d’état visible et vues authentiques.
                        <br />
                        <strong>Conséquence :</strong> Vos gains sont crédités immédiatement dans votre portefeuille WhatsAds.
                      </p>
                    </div>

                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950">
                      <strong className="text-amber-800">Décision C (Revue Intermédiaire Assistée) :</strong>
                      <p className="mt-0.5 text-slate-700">
                        <strong>Condition :</strong> Divergence mineure de lecture ou léger flou sur le compteur.
                        <br />
                        <strong>Conséquence :</strong> Analyse automatique complémentaire sans blocage arbitraire de votre compte.
                      </p>
                    </div>

                    <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-200 text-sky-950">
                      <strong className="text-sky-900">Décision D (Gel Ciblé Temporaire pour Vérification) :</strong>
                      <p className="mt-0.5 text-slate-700">
                        <strong>Condition :</strong> Décalage d’horodatage (&gt; 20 min), anomalie de persistance (statut suspecté supprimé tôt) ou rafale atypique de clics.
                        <br />
                        <strong>Conséquence :</strong> Seul le montant de ce pointage est mis temporairement sous vérification. <em>Vos autres gains restent 100% libres</em> et vous disposez d’un bouton de recours en 1 clic pour expliquer votre contexte.
                      </p>
                    </div>

                    <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-950">
                      <strong className="text-rose-800">Décision E (Rejet Motivé) :</strong>
                      <p className="mt-0.5 text-slate-700">
                        <strong>Condition :</strong> Falsification graphique avérée (Photoshop, retouche compteur), suppression prouvée du statut après quelques minutes ou réutilisation d’une ancienne capture.
                        <br />
                        <strong>Conséquence :</strong> 0 FCFA pour ce pointage, note explicative transmise et baisse du score de confiance.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
              <div className="px-6 py-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0 bg-slate-50/70">
                {consentAccepted ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                    <CheckCircle2 className="w-4 h-4" /> Politique acceptée
                  </span>
                ) : (
                  <span className="text-[11px] text-slate-500">Acceptation requise avant dépôt de preuve</span>
                )}
                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={() => setShowConsentModal(false)}
                    className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Fermer
                  </button>
                  {!consentAccepted && (
                    <button
                      type="button"
                      disabled={consentSubmitting}
                      onClick={handleAcceptConsent}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                    >
                      {consentSubmitting ? 'Validation...' : 'J’accepte les 10 clauses WhatsAds'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Official Visual Lightbox Modal */}
      {showVisualPreviewModal &&
        variantInfo?.previewSrc &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Aperçu du visuel officiel WhatsAds"
          >
            <div className="bg-slate-900 border border-slate-700 text-white rounded-3xl max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
              <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
                <span className="font-mono font-bold text-xs text-emerald-300">
                  Visuel officiel · {variantInfo.variantReferenceCode}
                </span>
                <button
                  type="button"
                  onClick={() => setShowVisualPreviewModal(false)}
                  className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center cursor-pointer"
                  aria-label="Fermer l'aperçu"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 overflow-y-auto flex items-center justify-center bg-slate-950">
                <img
                  src={variantInfo.previewSrc}
                  alt={`Visuel officiel ${variantInfo.variantReferenceCode}`}
                  className="max-h-[65vh] w-auto rounded-2xl border border-slate-800 object-contain"
                />
              </div>
              <div className="px-5 py-3.5 border-t border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowVisualPreviewModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-700 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Fermer
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void triggerBrowserPngDownload(
                      variantInfo.watermarkedPngBase64,
                      variantInfo.variantMediaUrl,
                      variantInfo.previewSrc,
                      `whatsads-visuel-${variantInfo.variantReferenceCode}.png`
                    )
                  }
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Télécharger le fichier PNG</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Appeal Modal */}
      {appealProofId &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[9999] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white text-slate-900 rounded-3xl max-w-md w-full p-5 space-y-4 shadow-2xl">
              <div className="flex items-center gap-2 text-amber-700 font-extrabold text-sm">
                <MessageSquareWarning className="w-5 h-5 shrink-0" />
                <span>Recours &amp; Réexamen Humain WhatsAds</span>
              </div>
              <p className="text-xs text-slate-600">
                Expliquez pourquoi votre capture brute reflète une diffusion authentique (contexte de publication, modèle
                d’appareil, horaire). Seul ce dossier est mis en examen sans bloquer vos autres gains.
              </p>
              <textarea
                rows={4}
                value={appealReason}
                onChange={(e) => setAppealReason(e.target.value)}
                placeholder="Ex: Capture prise directement à 18h30 sur mon Android Samsung sans retouche..."
                className="w-full rounded-xl border border-slate-300 p-3 text-xs"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAppealProofId(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={appealing}
                  onClick={handleAppealSubmit}
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
                >
                  {appealing ? 'Envoi...' : 'Soumettre le recours'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
