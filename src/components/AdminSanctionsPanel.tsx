import { useEffect, useState, useCallback } from 'react';
import {
  ShieldAlert,
  CheckCircle2,
  Sliders,
  FileText,
  UserX,
  AlertTriangle,
  RefreshCw,
  Zap,
  Clock,
  Eye,
  Scale,
  RotateCcw,
  ExternalLink,
  Info,
  Award,
  CheckCircle,
  HelpCircle,
  Lock,
} from 'lucide-react';
import { apiRequest, getAuthToken } from '../lib/api.ts';
import { formatDateTime } from '../lib/formatters.ts';

interface SanctionRules {
  autoEnforcementEnabled: boolean;
  missedCheckpointPenaltyPercent: number;
  blurredPhotoPenaltyPercent: number;
  autoWarnOnFirstMiss: boolean;
  autoSuspendOnThirdInfraction: boolean;
  gracePeriodMinutes: number;
}

interface DetectedViolation {
  id: string;
  publisherUserId: string;
  publisherName: string;
  publisherEmail: string;
  campaignId: string;
  campaignTitle: string;
  billingModel: string;
  caseType: 'missed_checkpoint' | 'blurred_photo' | 'hash_collision' | 'untimely_deletion' | 'fraud_signal';
  severity: 'low' | 'medium' | 'high' | 'critical';
  sharpnessScore?: number;
  checkpointHour?: number;
  summary: string;
  heldAmountMinor: number;
  currency: string;
  proofMediaUrl?: string;
  suggestedSanction: 'warning' | 'earnings_penalty' | 'temporary_ban' | 'permanent_ban';
  suggestedSeverity: 1 | 2 | 3 | 4;
  createdAt: string;
}

interface SanctionAuditItem {
  id: string;
  action: string;
  targetUserId: string;
  publisherName: string;
  publisherEmail: string;
  details: {
    sanctionType?: string;
    severityLevel?: number;
    reason?: string;
    campaignId?: string;
  };
  createdAt: string;
  actorUserId: string;
  actorRole: string;
}

interface WitnessAgreement {
  id: string;
  userId: string;
  publisherName: string;
  publisherEmail: string;
  campaignId: string;
  campaignTitle: string;
  billingModel: string;
  ipAddress: string | null;
  recordedAt: string;
}

interface SanctionedWebsiteItem {
  id: string;
  domain: string;
  siteName: string;
  publisherUserId: string;
  publisherName: string;
  publisherEmail: string;
  status: string;
  sanctionStatus: string;
  botStrikeCount: number;
  qualityScore: number;
  verificationStatus: string;
  lastBotSanctionAt: string | null;
  lastCheckNote: string | null;
  updatedAt: string;
}

type PanelTab = 'guide' | 'auto_mode' | 'semi_auto' | 'manual' | 'agreements' | 'websites';

export function AdminSanctionsPanel({
  onMessage,
  onError,
}: {
  onMessage: (msg: string) => void;
  onError: (err: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<PanelTab>('guide');
  const [loading, setLoading] = useState(true);
  const [savingRules, setSavingRules] = useState(false);
  const [runningSweep, setRunningSweep] = useState(false);

  // Configuration rules state
  const [rules, setRules] = useState<SanctionRules>({
    autoEnforcementEnabled: true,
    missedCheckpointPenaltyPercent: 20,
    blurredPhotoPenaltyPercent: 50,
    autoWarnOnFirstMiss: true,
    autoSuspendOnThirdInfraction: true,
    gracePeriodMinutes: 120,
  });

  // Data lists
  const [violationsQueue, setViolationsQueue] = useState<DetectedViolation[]>([]);
  const [historyList, setHistoryList] = useState<SanctionAuditItem[]>([]);
  const [agreementsList, setAgreementsList] = useState<WitnessAgreement[]>([]);
  const [sanctionedWebsites, setSanctionedWebsites] = useState<SanctionedWebsiteItem[]>([]);
  const [webActionBusyId, setWebActionBusyId] = useState<string | null>(null);

  // Selected witness document modal
  const [selectedWitnessDoc, setSelectedWitnessDoc] = useState<{ id: string; html: string } | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(false);

  // Manual execution form
  const [targetUserId, setTargetUserId] = useState('');
  const [sanctionType, setSanctionType] = useState<'warning' | 'earnings_penalty' | 'temporary_ban' | 'tier_demotion' | 'permanent_ban'>('warning');
  const [severityLevel, setSeverityLevel] = useState<1 | 2 | 3 | 4>(1);
  const [reason, setReason] = useState('');
  const [executing, setExecuting] = useState(false);

  // Revoke modal / state
  const [revokeUserId, setRevokeUserId] = useState('');
  const [revokeReason, setRevokeReason] = useState('');
  const [revoking, setRevoking] = useState(false);

  const fetchAllData = useCallback(async () => {
    try {
      const [rulesRes, queueRes, histRes, agreeRes, webRes] = await Promise.all([
        apiRequest<{ rules: SanctionRules }>('/api/v1/compliance/sanction-rules').catch(() => ({ rules })),
        apiRequest<{ queue: DetectedViolation[] }>('/api/v1/compliance/violations-queue').catch(() => ({ queue: [] })),
        apiRequest<{ history: SanctionAuditItem[] }>('/api/v1/compliance/sanctions/history').catch(() => ({ history: [] })),
        apiRequest<{ agreements: WitnessAgreement[] }>('/api/v1/compliance/witness-agreements').catch(() => ({ agreements: [] })),
        apiRequest<{ websites: SanctionedWebsiteItem[] }>('/api/v1/compliance/sanctioned-websites').catch(() => ({ websites: [] })),
      ]);

      if (rulesRes?.rules) setRules(rulesRes.rules);
      if (queueRes?.queue) setViolationsQueue(queueRes.queue);
      if (histRes?.history) setHistoryList(histRes.history);
      if (agreeRes?.agreements) setAgreementsList(agreeRes.agreements);
      if (webRes?.websites) setSanctionedWebsites(webRes.websites);
    } catch {
      // silently proceed with cached state
    } finally {
      setLoading(false);
    }
  }, []);

  const handleWebsiteSanctionAction = async (
    site: SanctionedWebsiteItem,
    action: 'warning' | 'freeze_payout' | 'suspend' | 'ban' | 'rehabilitate'
  ) => {
    setWebActionBusyId(site.id);
    onError('');
    try {
      await apiRequest(`/api/v1/web-ads/admin/sites/${encodeURIComponent(site.id)}/sanction`, {
        method: 'POST',
        body: {
          action,
          reason:
            action === 'rehabilitate'
              ? `Réhabilitation administrative depuis le Centre de Conformité (${site.domain}).`
              : `Action Web Shield (${action}) appliquée sur ${site.domain} depuis le Centre de Conformité.`,
        },
      });
      onMessage(`Action « ${action} » appliquée sur le site ${site.domain}.`);
      await fetchAllData();
    } catch (e: unknown) {
      onError(e instanceof Error ? e.message : 'Erreur lors de la sanction du site Web.');
    } finally {
      setWebActionBusyId(null);
    }
  };

  useEffect(() => {
    fetchAllData();
  }, [fetchAllData]);

  // Save rules
  const handleSaveRules = async () => {
    setSavingRules(true);
    onError('');
    try {
      const res = await apiRequest<{ rules: SanctionRules }>('/api/v1/compliance/sanction-rules', {
        method: 'PUT',
        body: rules,
      });
      if (res.rules) setRules(res.rules);
      onMessage('Règles de sanctions et d’arbitrage mises à jour avec succès.');
    } catch (e: unknown) {
      onError(e instanceof Error ? e.message : 'Erreur lors de la sauvegarde des règles.');
    } finally {
      setSavingRules(false);
    }
  };

  // Run automated sweep
  const handleRunAutoSweep = async () => {
    setRunningSweep(true);
    onError('');
    try {
      const res = await apiRequest<{
        success: boolean;
        scannedCount: number;
        sanctionsApplied: number;
        warningsSent: number;
        penaltiesDeducted: number;
      }>('/api/v1/compliance/sanctions/auto-sweep', { method: 'POST' });
      onMessage(
        `Audit automatique terminé : ${res.scannedCount} cas analysés, ${res.sanctionsApplied} sanctions exécutées (${res.warningsSent} avertissements, ${res.penaltiesDeducted} déductions financières).`
      );
      fetchAllData();
    } catch (e: unknown) {
      onError(e instanceof Error ? e.message : 'Erreur lors du scan automatique.');
    } finally {
      setRunningSweep(false);
    }
  };

  // One-click apply from semi-auto queue
  const handleApplySuggested = async (item: DetectedViolation) => {
    try {
      await apiRequest('/api/v1/compliance/sanctions/apply', {
        method: 'POST',
        body: {
          publisherUserId: item.publisherUserId,
          campaignId: item.campaignId,
          sanctionType: item.suggestedSanction,
          severityLevel: item.suggestedSeverity,
          reason: `[Auto-Assisté 1-Clic] ${item.summary}`,
          automatic: false,
        },
      });
      onMessage(`Sanction [${item.suggestedSanction}] appliquée avec succès sur ${item.publisherName}.`);
      setViolationsQueue((prev) => prev.filter((v) => v.id !== item.id));
      fetchAllData();
    } catch (e: unknown) {
      onError(e instanceof Error ? e.message : 'Échec de l’application de la sanction.');
    }
  };

  // Dismiss / pardon case
  const handleDismissViolation = (item: DetectedViolation) => {
    setViolationsQueue((prev) => prev.filter((v) => v.id !== item.id));
    onMessage(`Le cas de l'éditeur ${item.publisherName} a été gracié / classé sans suite.`);
  };

  // Manual execution submit
  const handleExecuteSanction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetUserId.trim() || !reason.trim()) {
      onError('Veuillez renseigner l’ID de l’éditeur et le motif explicatif.');
      return;
    }
    setExecuting(true);
    onError('');
    try {
      await apiRequest('/api/v1/compliance/sanctions/apply', {
        method: 'POST',
        body: {
          publisherUserId: targetUserId.trim(),
          sanctionType,
          severityLevel,
          reason: reason.trim(),
          automatic: false,
        },
      });
      onMessage(`Sanction manuelle [${sanctionType}] appliquée immédiatement.`);
      setTargetUserId('');
      setReason('');
      fetchAllData();
    } catch (e: unknown) {
      onError(e instanceof Error ? e.message : 'Échec de l’application de la sanction.');
    } finally {
      setExecuting(false);
    }
  };

  // Revoke sanction / rehabilitate publisher
  const handleRevokeSanction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revokeUserId.trim() || !revokeReason.trim()) {
      onError('ID éditeur et motif de réhabilitation requis.');
      return;
    }
    setRevoking(true);
    onError('');
    try {
      await apiRequest('/api/v1/compliance/sanctions/revoke', {
        method: 'POST',
        body: {
          publisherUserId: revokeUserId.trim(),
          reason: revokeReason.trim(),
        },
      });
      onMessage('Éditeur réhabilité avec succès. Statut actif restauré et score crédité.');
      setRevokeUserId('');
      setRevokeReason('');
      fetchAllData();
    } catch (e: unknown) {
      onError(e instanceof Error ? e.message : 'Échec de la réhabilitation.');
    } finally {
      setRevoking(false);
    }
  };

  // Open witness certificate in modal
  const handleViewWitnessDoc = async (agreementId: string) => {
    setLoadingDoc(true);
    try {
      const token = getAuthToken();
      const raw = await fetch(`/api/v1/compliance/witness-document/${encodeURIComponent(agreementId)}`, {
        credentials: 'include',
        headers: {
          'X-Requested-With': 'WhatsAds-SPA',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      if (!raw.ok) {
        throw new Error('Impossible de récupérer le document témoin.');
      }
      const html = await raw.text();
      if (html) {
        setSelectedWitnessDoc({ id: agreementId, html });
      }
    } catch {
      onError('Impossible de récupérer le document témoin.');
    } finally {
      setLoadingDoc(false);
    }
  };

  // Helper template reasons
  const applyPresetReason = (text: string) => {
    setReason(text);
  };

  if (loading) {
    return (
      <div className="p-12 text-center text-xs text-slate-500 flex flex-col items-center justify-center gap-2">
        <RefreshCw className="w-5 h-5 text-emerald-600 animate-spin" />
        Chargement du centre de conformité et des sanctions...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Banner Header */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-emerald-950 text-white rounded-3xl p-6 shadow-xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-400">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-extrabold">Espace Conformité, Surveillance &amp; Sanctions Éditeurs</h3>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 uppercase">
                  WhatsAds AI Forensics V2
                </span>
              </div>
              <p className="text-xs text-slate-300">
                Maîtrise complète des étapes de sanction, du barème des pénalités, des preuves de statuts WhatsApp et de l’arbitrage séquestre universel.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRunAutoSweep}
              disabled={runningSweep}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-md transition-colors"
            >
              <Zap className={`w-3.5 h-3.5 ${runningSweep ? 'animate-spin' : ''}`} />
              {runningSweep ? 'Scan en cours...' : 'Exécuter l’Audit Automatique (Sweep)'}
            </button>
            <button
              type="button"
              onClick={fetchAllData}
              className="p-2.5 rounded-2xl bg-white/10 hover:bg-white/20 text-white transition-colors"
              title="Rafraîchir"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab('guide')}
            className={`px-3.5 py-2 rounded-xl font-bold transition-all flex items-center gap-1.5 ${
              activeTab === 'guide'
                ? 'bg-white text-slate-900 shadow-md'
                : 'text-slate-300 hover:text-white hover:bg-white/10'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            1. Guide Détaillé des Étapes &amp; Sanctions
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('auto_mode')}
            className={`px-3.5 py-2 rounded-xl font-bold transition-all flex items-center gap-1.5 ${
              activeTab === 'auto_mode'
                ? 'bg-white text-slate-900 shadow-md'
                : 'text-slate-300 hover:text-white hover:bg-white/10'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            2. Mode Automatique &amp; Règles
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('semi_auto')}
            className={`px-3.5 py-2 rounded-xl font-bold transition-all flex items-center gap-1.5 ${
              activeTab === 'semi_auto'
                ? 'bg-white text-slate-900 shadow-md'
                : 'text-slate-300 hover:text-white hover:bg-white/10'
            }`}
          >
            <Zap className="w-3.5 h-3.5 text-amber-500" />
            3. File Semi-Automatique ({violationsQueue.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('manual')}
            className={`px-3.5 py-2 rounded-xl font-bold transition-all flex items-center gap-1.5 ${
              activeTab === 'manual'
                ? 'bg-white text-slate-900 shadow-md'
                : 'text-slate-300 hover:text-white hover:bg-white/10'
            }`}
          >
            <UserX className="w-3.5 h-3.5 text-rose-400" />
            4. Exécution Manuelle &amp; Recours
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('agreements')}
            className={`px-3.5 py-2 rounded-xl font-bold transition-all flex items-center gap-1.5 ${
              activeTab === 'agreements'
                ? 'bg-white text-slate-900 shadow-md'
                : 'text-slate-300 hover:text-white hover:bg-white/10'
            }`}
          >
            <Lock className="w-3.5 h-3.5 text-emerald-400" />
            5. Certificats Témoins ({agreementsList.length}) &amp; Journal
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('websites')}
            className={`px-3.5 py-2 rounded-xl font-bold transition-all flex items-center gap-1.5 ${
              activeTab === 'websites'
                ? 'bg-white text-slate-900 shadow-md'
                : 'text-slate-300 hover:text-white hover:bg-white/10'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
            6. Sites Web Sanctionnés ({sanctionedWebsites.length})
          </button>
        </div>
      </div>

      {/* TAB 1: GUIDE DÉTAILLÉ DES ÉTAPES DE SANCTION */}
      {activeTab === 'guide' && (
        <div className="space-y-6">
          {/* Cycle de Vie d'une Sanction */}
          <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Scale className="w-5 h-5 text-emerald-600" />
              <h4 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                Cycle de Vie Complet &amp; Procédure Disciplinaire d'une Sanction
              </h4>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Pour garantir la crédibilité de WhatsAds auprès des annonceurs et la confiance des éditeurs sérieux, toute infraction aux exigences de diffusion (particulièrement sur WhatsApp Statuts et les modèles au résultat CPV / CPM) est gérée selon une procédure graduelle et équitable.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-5 gap-3 pt-2 text-xs">
              <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50 space-y-2">
                <span className="w-6 h-6 rounded-full bg-slate-200 text-slate-700 font-bold flex items-center justify-center text-[11px]">1</span>
                <div className="font-bold text-slate-800">Détection d'Anomalie</div>
                <p className="text-slate-500 text-[11px] leading-relaxed">
                  L'IA WhatsAds Forensics ou l'auditeur repère un retard de pointage (6h, 18h, 24h), une netteté insuffisante (photo floue) ou un pHash en doublon.
                </p>
              </div>

              <div className="border border-amber-200 rounded-2xl p-4 bg-amber-50/50 space-y-2">
                <span className="w-6 h-6 rounded-full bg-amber-200 text-amber-800 font-bold flex items-center justify-center text-[11px]">2</span>
                <div className="font-bold text-amber-800">Délai de Grâce &amp; Push</div>
                <p className="text-slate-600 text-[11px] leading-relaxed">
                  L'éditeur dispose d'un délai de grâce (ex : 120 min). Un push in-app et SMS l'avertit de soumettre la capture avant sanction.
                </p>
              </div>

              <div className="border border-orange-200 rounded-2xl p-4 bg-orange-50/50 space-y-2">
                <span className="w-6 h-6 rounded-full bg-orange-200 text-orange-800 font-bold flex items-center justify-center text-[11px]">3</span>
                <div className="font-bold text-orange-800">Arbitrage &amp; Gravité</div>
                <p className="text-slate-600 text-[11px] leading-relaxed">
                  Le système évalue l'infraction (Niveau 1 Mineur à Niveau 4 Fraude). Le montant ou le compte est qualifié pour sanction.
                </p>
              </div>

              <div className="border border-rose-200 rounded-2xl p-4 bg-rose-50/50 space-y-2">
                <span className="w-6 h-6 rounded-full bg-rose-200 text-rose-800 font-bold flex items-center justify-center text-[11px]">4</span>
                <div className="font-bold text-rose-800">Exécution de la Sanction</div>
                <p className="text-slate-600 text-[11px] leading-relaxed">
                  Application automatique ou manuelle : retenue financière, rétrogradation de statut, suspension 14J ou bannissement définitif.
                </p>
              </div>

              <div className="border border-emerald-200 rounded-2xl p-4 bg-emerald-50/50 space-y-2">
                <span className="w-6 h-6 rounded-full bg-emerald-200 text-emerald-800 font-bold flex items-center justify-center text-[11px]">5</span>
                <div className="font-bold text-emerald-800">Séquestre &amp; Recours</div>
                <p className="text-slate-600 text-[11px] leading-relaxed">
                  Les fonds non justifiés retournent dans le séquestre de l'annonceur. L'éditeur dispose de 24h pour contester avec preuve HD.
                </p>
              </div>
            </div>
          </div>

          {/* Grille des 4 Niveaux de Gravité */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            {/* Niveau 1 */}
            <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-3 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="px-2.5 py-1 rounded-xl bg-amber-100 text-amber-800 font-bold text-[10px] uppercase">
                  Niveau 1 · Mineur
                </span>
                <AlertTriangle className="w-4 h-4 text-amber-600" />
              </div>
              <h5 className="font-extrabold text-slate-900 text-sm">Avertissement Formel</h5>
              <div className="space-y-1.5 text-slate-600 text-[11px]">
                <p><strong>Causes :</strong> 1er jalon de pointage en retard (&gt;120 min), capture légèrement rognée mais lisible.</p>
                <p><strong>Impact Financier :</strong> 0 FCFA déduit (tolérance 1re fois).</p>
                <p><strong>Impact Réputation :</strong> -5 points sur le Trust Score.</p>
                <p><strong>Notification :</strong> Message d'alerte direct dans le tableau de bord éditeur.</p>
              </div>
            </div>

            {/* Niveau 2 */}
            <div className="bg-white border border-orange-200 rounded-3xl p-5 space-y-3 shadow-xs bg-orange-50/20">
              <div className="flex items-center justify-between">
                <span className="px-2.5 py-1 rounded-xl bg-orange-100 text-orange-800 font-bold text-[10px] uppercase">
                  Niveau 2 · Modéré
                </span>
                <ShieldAlert className="w-4 h-4 text-orange-600" />
              </div>
              <h5 className="font-extrabold text-slate-900 text-sm">Pénalité sur Gains (Escrow)</h5>
              <div className="space-y-1.5 text-slate-600 text-[11px]">
                <p><strong>Causes :</strong> Capture jugée floue par l'IA (&lt;65% netteté), jalon 18h complètement ignoré.</p>
                <p><strong>Impact Financier :</strong> Retrait automatique de 20% à 50% sur le montant du lot concerné.</p>
                <p><strong>Impact Réputation :</strong> -15 points sur le Trust Score.</p>
                <p><strong>Bénéficiaire :</strong> Fonds restitués à l'annonceur.</p>
              </div>
            </div>

            {/* Niveau 3 */}
            <div className="bg-white border border-rose-200 rounded-3xl p-5 space-y-3 shadow-xs bg-rose-50/20">
              <div className="flex items-center justify-between">
                <span className="px-2.5 py-1 rounded-xl bg-rose-100 text-rose-800 font-bold text-[10px] uppercase">
                  Niveau 3 · Grave
                </span>
                <UserX className="w-4 h-4 text-rose-600" />
              </div>
              <h5 className="font-extrabold text-slate-900 text-sm">Suspension 14J &amp; Rétrogradation</h5>
              <div className="space-y-1.5 text-slate-600 text-[11px]">
                <p><strong>Causes :</strong> Récidive (3 infractions cumulées), suppression anticipée du statut avant 24h.</p>
                <p><strong>Impact Statut :</strong> Perte immédiate du statut VIP/Elite (rétrogradé au rang Standard).</p>
                <p><strong>Impact Accès :</strong> Compte gelé pendant 14 jours (aucune nouvelle campagne accessible).</p>
                <p><strong>Impact Réputation :</strong> -35 points sur le Trust Score.</p>
              </div>
            </div>

            {/* Niveau 4 */}
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-3 text-white shadow-md">
              <div className="flex items-center justify-between">
                <span className="px-2.5 py-1 rounded-xl bg-rose-500/20 text-rose-400 border border-rose-500/30 font-bold text-[10px] uppercase">
                  Niveau 4 · Critique
                </span>
                <CheckCircle2 className="w-4 h-4 text-rose-400" />
              </div>
              <h5 className="font-extrabold text-white text-sm">Bannissement Définitif &amp; Saisie</h5>
              <div className="space-y-1.5 text-slate-300 text-[11px]">
                <p><strong>Causes :</strong> Fraude avérée, retouche Photoshop, capture d'écran volée à un tiers (hash collision).</p>
                <p><strong>Mesure Radicale :</strong> Clôture définitive du compte et mise sur liste noire (IP/Phone/IBAN).</p>
                <p><strong>Saisie :</strong> Confiscation des gains frauduleux et restitution 100% à l'annonceur lésé.</p>
              </div>
            </div>
          </div>

          {/* Séquestre Annonceur Universel & Modèles de facturation */}
          <div className="bg-emerald-50/70 border border-emerald-200 rounded-3xl p-6 space-y-3 text-xs">
            <div className="flex items-center gap-2 text-emerald-900 font-bold text-sm">
              <Lock className="w-4 h-4 text-emerald-700" />
              Protection Universelle de l'Annonceur sur TOUS les Modèles de Facturation
            </div>
            <p className="text-emerald-800 leading-relaxed">
              Pour chaque campagne (qu'elle soit souscrite au <strong>CPV, CPM, CPC, CPL, CPA ou Forfait Fixe</strong>), le budget de l'annonceur est immédiatement verrouillé sur un sous-compte séquestre infalsifiable. Les fonds ne sont débloqués et versés sur le portefeuille de l'éditeur qu'après passage réussi des contrôles Forensics. Si un éditeur est sanctionné, les sommes correspondant au manquement sont automatiquement reversées dans le solde disponible de l'annonceur pour refinancer de nouveaux créateurs honnêtes.
            </p>
          </div>
        </div>
      )}

      {/* TAB 2: MODE AUTOMATIQUE & RÈGLES */}
      {activeTab === 'auto_mode' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-3xl p-6 space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-emerald-600" />
                  Moteur d'Exécution Automatique des Sanctions (IA &amp; Système)
                </h4>
                <p className="text-xs text-slate-500">
                  Définissez comment le système traite automatiquement les preuves soumises sans intervention humaine quotidienne.
                </p>
              </div>
              <span className={`text-[11px] font-bold px-3 py-1 rounded-xl ${
                rules.autoEnforcementEnabled ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
              }`}>
                {rules.autoEnforcementEnabled ? '● Mode Auto Activé' : '○ Mode Manuel Forcé'}
              </span>
            </div>

            <div className="space-y-4 text-xs">
              <label className="flex items-center justify-between p-4 rounded-2xl border border-slate-200 hover:bg-slate-50 cursor-pointer">
                <div className="space-y-0.5">
                  <div className="font-bold text-slate-900">Activer l'application automatique des sanctions</div>
                  <div className="text-[11px] text-slate-500">
                    Si activé, le robot applique les pénalités dès dépassement du délai de grâce ou confirmation du flou.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={rules.autoEnforcementEnabled}
                  onChange={(e) => setRules({ ...rules, autoEnforcementEnabled: e.target.checked })}
                  className="w-5 h-5 text-emerald-600 rounded"
                />
              </label>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5 p-3.5 rounded-2xl border border-slate-200 bg-slate-50">
                  <label className="font-bold text-slate-800 flex items-center justify-between">
                    <span>Pénalité Pointage Raté (%)</span>
                    <span className="font-mono text-emerald-700">{rules.missedCheckpointPenaltyPercent}%</span>
                  </label>
                  <p className="text-[11px] text-slate-500">Déduction sur le lot si le pointage T+6h, T+18h ou T+24h n'est pas envoyé.</p>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={rules.missedCheckpointPenaltyPercent}
                    onChange={(e) => setRules({ ...rules, missedCheckpointPenaltyPercent: Number(e.target.value) })}
                    className="w-full accent-emerald-600"
                  />
                </div>

                <div className="space-y-1.5 p-3.5 rounded-2xl border border-slate-200 bg-slate-50">
                  <label className="font-bold text-slate-800 flex items-center justify-between">
                    <span>Pénalité Photo Floue (%)</span>
                    <span className="font-mono text-emerald-700">{rules.blurredPhotoPenaltyPercent}%</span>
                  </label>
                  <p className="text-[11px] text-slate-500">Déduction si l'indice de netteté Forensics est inférieur à 65%.</p>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={rules.blurredPhotoPenaltyPercent}
                    onChange={(e) => setRules({ ...rules, blurredPhotoPenaltyPercent: Number(e.target.value) })}
                    className="w-full accent-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5 p-3.5 rounded-2xl border border-slate-200 bg-slate-50">
                  <label className="font-bold text-slate-800 flex items-center justify-between">
                    <span>Délai de grâce autorisé</span>
                    <span className="font-mono text-emerald-700">{rules.gracePeriodMinutes} min</span>
                  </label>
                  <p className="text-[11px] text-slate-500">Délai accordé à l'éditeur après l'heure du jalon avant déclenchement de pénalité.</p>
                  <input
                    type="number"
                    min={15}
                    max={360}
                    value={rules.gracePeriodMinutes}
                    onChange={(e) => setRules({ ...rules, gracePeriodMinutes: Number(e.target.value) })}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 font-mono"
                  />
                </div>

                <div className="space-y-2 p-3.5 rounded-2xl border border-slate-200 bg-slate-50 flex flex-col justify-center">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rules.autoWarnOnFirstMiss}
                      onChange={(e) => setRules({ ...rules, autoWarnOnFirstMiss: e.target.checked })}
                      className="w-4 h-4 text-emerald-600 rounded"
                    />
                    <span className="font-semibold text-slate-800">Avertissement tolérant sur la 1re omission</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rules.autoSuspendOnThirdInfraction}
                      onChange={(e) => setRules({ ...rules, autoSuspendOnThirdInfraction: e.target.checked })}
                      className="w-4 h-4 text-emerald-600 rounded"
                    />
                    <span className="font-semibold text-slate-800">Suspension auto à la 3e infraction (Récidive)</span>
                  </label>
                </div>
              </div>

              <button
                type="button"
                disabled={savingRules}
                onClick={handleSaveRules}
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-2xl shadow-xs transition-colors flex items-center justify-center gap-2"
              >
                {savingRules ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                Enregistrer la configuration du moteur
              </button>
            </div>
          </div>

          {/* Panneau de Déclenchement Immédiat */}
          <div className="bg-slate-900 text-white border border-slate-800 rounded-3xl p-6 space-y-4 flex flex-col justify-between">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm">
                <Zap className="w-4 h-4" />
                Déclencheur d'Audit Manuel Immédiat
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Le bouton ci-dessous force un balayage complet de toutes les réservations actives, compare les horodatages réels avec les délais de grâce, analyse les scores de netteté des photos transmises et applique les sanctions selon les pourcentages enregistrés.
              </p>
              <div className="p-3 bg-white/5 border border-white/10 rounded-2xl text-[11px] space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-400">Cas en attente dans la file :</span>
                  <span className="font-mono text-emerald-400 font-bold">{violationsQueue.length}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Dernier audit exécuté :</span>
                  <span className="text-slate-200">Aujourd'hui</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={runningSweep}
              onClick={handleRunAutoSweep}
              className="w-full py-3.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-extrabold rounded-2xl shadow-lg transition-all flex items-center justify-center gap-2"
            >
              <Zap className={`w-4 h-4 ${runningSweep ? 'animate-spin' : ''}`} />
              {runningSweep ? 'Audit en cours d’exécution...' : 'Lancer l’Audit Global Maintenant'}
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: FILE SEMI-AUTOMATIQUE (1-CLIC) */}
      {activeTab === 'semi_auto' && (
        <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Zap className="w-4 h-4 text-amber-500" />
                File d'Attente Semi-Automatique : Infractions Détectées par l'IA
              </h4>
              <p className="text-xs text-slate-500">
                L'IA WhatsAds Forensics a pré-analysé ces cas. Vérifiez l'élément de preuve et appliquez la sanction suggérée en un seul clic ou accordez une grâce.
              </p>
            </div>
            <span className="text-xs font-mono font-bold px-3 py-1 bg-amber-50 text-amber-800 rounded-xl border border-amber-200">
              {violationsQueue.length} cas nécessitant arbitrage
            </span>
          </div>

          {violationsQueue.length === 0 ? (
            <div className="p-12 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-2xl">
              <CheckCircle className="w-8 h-8 text-emerald-600 mx-auto mb-2" />
              Aucune infraction détectée en attente. Tous les statuts et pointages soumis sont conformes.
            </div>
          ) : (
            <div className="space-y-3">
              {violationsQueue.map((item) => (
                <div
                  key={item.id}
                  className="p-4 rounded-2xl border border-slate-200 hover:border-slate-300 bg-slate-50/50 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 text-xs transition-all"
                >
                  <div className="space-y-1.5 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900 text-sm">{item.publisherName}</span>
                      <span className="font-mono text-slate-400 text-[11px]">({item.publisherEmail || item.publisherUserId})</span>
                      <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] uppercase ${
                        item.caseType === 'blurred_photo'
                          ? 'bg-orange-100 text-orange-800'
                          : item.caseType === 'missed_checkpoint'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}>
                        {item.caseType === 'blurred_photo' ? 'Photo Floue Forensics' : item.caseType === 'missed_checkpoint' ? 'Pointage Raté' : 'Suspicion Fraude'}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 font-bold text-[10px]">
                        Modèle : {item.billingModel}
                      </span>
                    </div>

                    <p className="text-slate-600 leading-relaxed font-medium">
                      {item.summary}
                    </p>

                    <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500">
                      <span>Campagne : <strong>{item.campaignTitle}</strong></span>
                      {item.sharpnessScore !== undefined && (
                        <span>Score Netteté : <strong className={item.sharpnessScore < 0.65 ? 'text-rose-600' : 'text-emerald-600'}>{Math.round(item.sharpnessScore * 100)}%</strong> (Requis &ge; 65%)</span>
                      )}
                      <span>Montant Séquestre : <strong>{item.heldAmountMinor.toLocaleString()} {item.currency}</strong></span>
                      <span>Détecté : {formatDateTime(item.createdAt)}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleApplySuggested(item)}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs transition-colors flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Appliquer [{item.suggestedSanction}] en 1-Clic
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDismissViolation(item)}
                      className="px-3.5 py-2 rounded-xl border border-slate-300 hover:bg-slate-100 text-slate-700 font-semibold text-xs transition-colors"
                    >
                      Gracier / Ignorer
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: EXÉCUTION MANUELLE & RECOURS */}
      {activeTab === 'manual' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Exécution Manuelle */}
          <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
            <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <UserX className="w-4 h-4 text-rose-600" />
              Exécuter une Sanction Manuelle
            </h4>
            <p className="text-xs text-slate-500">
              Formulaire pour appliquer une sanction disciplinaire ou financière personnalisée avec notification immédiate.
            </p>

            <form onSubmit={handleExecuteSanction} className="space-y-4 text-xs">
              <div className="space-y-1.5">
                <label className="font-semibold text-slate-700">ID Utilisateur de l'Éditeur</label>
                <input
                  type="text"
                  value={targetUserId}
                  onChange={(e) => setTargetUserId(e.target.value)}
                  placeholder="Ex : usr_01h8abc..."
                  required
                  className="w-full border border-slate-300 rounded-xl px-3 py-2.5 font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="font-semibold text-slate-700">Mesure à Prendre</label>
                  <select
                    value={sanctionType}
                    onChange={(e) => setSanctionType(e.target.value as any)}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2.5 bg-white font-medium"
                  >
                    <option value="warning">Niveau 1 : Avertissement Formel</option>
                    <option value="earnings_penalty">Niveau 2 : Pénalité Financière (Escrow)</option>
                    <option value="tier_demotion">Niveau 3 : Rétrogradation au rang Standard</option>
                    <option value="temporary_ban">Niveau 3 : Suspension Temporaire 14 Jours</option>
                    <option value="permanent_ban">Niveau 4 : Bannissement &amp; Clôture Définitive</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="font-semibold text-slate-700">Niveau de Gravité</label>
                  <select
                    value={severityLevel}
                    onChange={(e) => setSeverityLevel(Number(e.target.value) as any)}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2.5 bg-white font-medium"
                  >
                    <option value={1}>Gravité 1 (Légère)</option>
                    <option value={2}>Gravité 2 (Modérée)</option>
                    <option value={3}>Gravité 3 (Élevée)</option>
                    <option value={4}>Gravité 4 (Critique / Fraude)</option>
                  </select>
                </div>
              </div>

              {/* Templates de motifs prédéfinis */}
              <div className="space-y-1.5">
                <label className="font-semibold text-slate-700">Modèles de motifs pré-remplis :</label>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyPresetReason("Capture d'écran du jalon 18h manifestement floue et compteur de vues illisible après contrôle Forensics.")}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px]"
                  >
                    Capture Floue (18h)
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPresetReason("Pointage T+6h non effectué après expiration du délai de grâce réglementaire de 120 minutes.")}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px]"
                  >
                    Pointage Raté (6h)
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPresetReason("Dépublication prématurée constatée avant la durée minimale obligatoire de 24h sur WhatsApp Statut.")}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px]"
                  >
                    Suppression Anticipée
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPresetReason("Fraude avérée: tentative de soumission de captures d'écran modifiées ou appartenant à un autre créateur.")}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px]"
                  >
                    Fraude / Retouche
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="font-semibold text-slate-700">Motif Détaillé de la Sanction</label>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Rédigez le motif contractuel qui sera notifié à l'éditeur..."
                  rows={3}
                  required
                  className="w-full border border-slate-300 rounded-xl px-3 py-2.5"
                />
              </div>

              <button
                type="submit"
                disabled={executing}
                className="w-full py-3 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-2xl shadow-xs transition-colors flex items-center justify-center gap-2"
              >
                {executing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ShieldAlert className="w-4 h-4" />}
                Appliquer la sanction immédiatement
              </button>
            </form>
          </div>

          {/* Réhabilitation & Levée de Sanction */}
          <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
            <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-emerald-600" />
              Réhabilitation &amp; Annulation de Sanction (Droit de Recours)
            </h4>
            <p className="text-xs text-slate-500 leading-relaxed">
              Si un éditeur a apporté des preuves contradictoires convaincantes (ex: capture HD originale non compressée par WhatsApp, vidéo du compteur de vues réelles), réhabilitez-le ici en rétablissant son compte et son score de confiance.
            </p>

            <form onSubmit={handleRevokeSanction} className="space-y-4 text-xs">
              <div className="space-y-1.5">
                <label className="font-semibold text-slate-700">ID Utilisateur de l'Éditeur</label>
                <input
                  type="text"
                  value={revokeUserId}
                  onChange={(e) => setRevokeUserId(e.target.value)}
                  placeholder="Ex : usr_01h8abc..."
                  required
                  className="w-full border border-slate-300 rounded-xl px-3 py-2.5 font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <label className="font-semibold text-slate-700">Motif de Réhabilitation &amp; Justification de Clémence</label>
                <textarea
                  value={revokeReason}
                  onChange={(e) => setRevokeReason(e.target.value)}
                  placeholder="Ex : Examen de la preuve vidéo HD complémentaire démontrant la véracité des vues et absence d'intention de fraude..."
                  rows={4}
                  required
                  className="w-full border border-slate-300 rounded-xl px-3 py-2.5"
                />
              </div>

              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl text-[11px] text-emerald-800 space-y-1">
                <strong>Effets automatiques de la réhabilitation :</strong>
                <div>• Statut utilisateur remis à "Actif".</div>
                <div>• Bonus réparateur de +20 points sur le score de réputation.</div>
                <div>• Envoi d'une notification officielle de réhabilitation in-app.</div>
              </div>

              <button
                type="submit"
                disabled={revoking}
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-2xl shadow-xs transition-colors flex items-center justify-center gap-2"
              >
                {revoking ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                Annuler la sanction &amp; Réhabiliter l'éditeur
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB 5: CERTIFICATS TÉMOINS & REGISTRE LÉGAL */}
      {activeTab === 'agreements' && (
        <div className="space-y-6">
          {/* Witness Agreements Table */}
          <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Lock className="w-4 h-4 text-emerald-600" />
                  Registre des Certificats Témoins d'Approbation (Preuves Légales)
                </h4>
                <p className="text-xs text-slate-500">
                  Chaque fois qu'un éditeur accepte une campagne exigeant des preuves (CPV/CPM/Statuts), sa signature numérique et son accord exprès sont archivés avec valeur probante.
                </p>
              </div>
              <span className="text-xs font-mono font-bold px-3 py-1 bg-emerald-50 text-emerald-800 rounded-xl border border-emerald-200">
                {agreementsList.length} accords certifiés
              </span>
            </div>

            {agreementsList.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-2xl">
                Aucun accord de campagne enregistré pour le moment.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2.5 px-3">Réf Accord</th>
                      <th className="py-2.5 px-3">Éditeur Signataire</th>
                      <th className="py-2.5 px-3">Campagne &amp; Modèle</th>
                      <th className="py-2.5 px-3">Horodatage UTC</th>
                      <th className="py-2.5 px-3">IP Enregistrée</th>
                      <th className="py-2.5 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {agreementsList.map((agree) => (
                      <tr key={agree.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">
                          {agree.id.slice(0, 8)}...
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-900">
                          {agree.publisherName}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="font-medium text-slate-800">{agree.campaignTitle}</span>{' '}
                          <span className="font-mono text-[10px] text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                            {agree.billingModel}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-500 text-[11px]">
                          {formatDateTime(agree.recordedAt)}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500">
                          {agree.ipAddress || '127.0.0.1'}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleViewWitnessDoc(agree.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-[11px] transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Voir Certificat
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Audit Log Table */}
          <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
            <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <FileText className="w-4 h-4 text-slate-700" />
              Journal d'Audit des Sanctions Appliquées (Historique Récent)
            </h4>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 px-3">Action</th>
                    <th className="py-2.5 px-3">Éditeur Ciblé</th>
                    <th className="py-2.5 px-3">Type &amp; Gravité</th>
                    <th className="py-2.5 px-3">Motif Notifié</th>
                    <th className="py-2.5 px-3">Horodatage</th>
                    <th className="py-2.5 px-3">Acteur</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {historyList.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        Aucun journal de sanction enregistré.
                      </td>
                    </tr>
                  ) : (
                    historyList.map((hist) => (
                      <tr key={hist.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-2.5 px-3">
                          <span className={`px-2 py-0.5 rounded-md font-mono text-[10px] font-bold ${
                            hist.action === 'AUTO_SANCTION_APPLIED'
                              ? 'bg-amber-100 text-amber-800'
                              : hist.action === 'SANCTION_REVOKED'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}>
                            {hist.action}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-900">
                          {hist.publisherName}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="font-semibold text-slate-700">
                            {hist.details?.sanctionType || 'N/A'}
                          </span>{' '}
                          {hist.details?.severityLevel && (
                            <span className="text-[10px] text-slate-500">
                              (Niv. {hist.details.severityLevel})
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 max-w-xs truncate" title={hist.details?.reason || ''}>
                          {hist.details?.reason || 'Non précisé'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-500 text-[11px]">
                          {formatDateTime(hist.createdAt)}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[10px] text-slate-400">
                          {hist.actorRole}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: SITES WEB SANCTIONNÉS (WEB SHIELD) */}
      {activeTab === 'websites' && (
        <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-600" />
                Sites Web sanctionnés ou signalés par le Bouclier Anti-Bot (`/whatsads.js`)
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">
                Synchronisé avec le Service Juridique : avertissements, gel des gains à 0 FCFA, suspensions, bannissements et réhabilitations.
              </p>
            </div>
            <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-xl bg-rose-50 border border-rose-200 text-rose-800">
              {sanctionedWebsites.length} site(s) suivi(s)
            </span>
          </div>

          {sanctionedWebsites.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-2xl">
              Aucun site Web actuellement sous sanction ou avec strikes anti-bot.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 px-3">Domaine &amp; Éditeur</th>
                    <th className="py-2.5 px-3">Statut Sanction</th>
                    <th className="py-2.5 px-3">Strikes &amp; Qualité</th>
                    <th className="py-2.5 px-3">Dernier Motif</th>
                    <th className="py-2.5 px-3 text-right">Actions Admin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sanctionedWebsites.map((site) => {
                    const busy = webActionBusyId === site.id;
                    return (
                      <tr key={site.id} className="hover:bg-slate-50">
                        <td className="py-3 px-3">
                          <div className="font-bold text-slate-900">{site.domain}</div>
                          <div className="text-[11px] text-slate-500">
                            {site.siteName} · {site.publisherName} ({site.publisherEmail || site.publisherUserId.slice(0, 8)})
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`px-2 py-0.5 rounded-md font-mono text-[10px] font-bold ${
                              site.sanctionStatus === 'banned' || site.sanctionStatus === 'suspended' || site.status === 'suspended'
                                ? 'bg-rose-100 text-rose-800'
                                : site.sanctionStatus === 'payout_frozen'
                                ? 'bg-orange-100 text-orange-800'
                                : site.sanctionStatus === 'warned'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {site.sanctionStatus} ({site.status})
                          </span>
                        </td>
                        <td className="py-3 px-3 font-mono text-[11px]">
                          <div className="font-bold text-rose-700">{site.botStrikeCount} strike(s)</div>
                          <div className="text-slate-500">Score {site.qualityScore}/100</div>
                        </td>
                        <td className="py-3 px-3 text-[11px] text-slate-600 max-w-xs">
                          <div className="line-clamp-2">{site.lastCheckNote || 'Détection anti-bot / trafic artificiel'}</div>
                          {site.lastBotSanctionAt && (
                            <div className="text-[10px] text-slate-400 mt-0.5">{formatDateTime(site.lastBotSanctionAt)}</div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleWebsiteSanctionAction(site, 'warning')}
                              className="px-2 py-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold text-[10px]"
                            >
                              Avertir
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleWebsiteSanctionAction(site, 'freeze_payout')}
                              className="px-2 py-1 rounded-lg border border-orange-300 bg-orange-50 hover:bg-orange-100 text-orange-800 font-bold text-[10px]"
                            >
                              Geler gains
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleWebsiteSanctionAction(site, 'suspend')}
                              className="px-2 py-1 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 font-bold text-[10px]"
                            >
                              Suspendre
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleWebsiteSanctionAction(site, 'rehabilitate')}
                              className="px-2 py-1 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-[10px]"
                            >
                              Réhabiliter
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal Certificat Témoin Officiel */}
      {selectedWitnessDoc && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-emerald-600" />
                <span className="font-bold text-slate-900 text-sm">
                  Preuve Électronique Certifiée WhatsAds (Accord {selectedWitnessDoc.id.slice(0, 8)})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedWitnessDoc(null)}
                className="px-3 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 font-bold text-xs text-slate-700"
              >
                Fermer
              </button>
            </div>
            <div className="p-6 overflow-y-auto flex-1">
              <iframe
                title="Certificat Témoin"
                sandbox=""
                srcDoc={selectedWitnessDoc.html}
                className="w-full h-[520px] border border-slate-200 rounded-2xl shadow-inner"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
