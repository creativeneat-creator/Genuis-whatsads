import { useState, useEffect } from 'react';
import { ShieldCheck, AlertTriangle, FileText, CheckCircle2, X, Lock, Check } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

export interface CollectiveGoalModalInfo {
  isViewGoal?: boolean;
  targetViews?: number;
  totalVerifiedViews?: number;
  remainingViews?: number | null;
  progressPercent?: number;
  budgetTotalMinor?: number;
  currency?: string;
  activePublishersCount?: number;
  clauseText?: string;
}

export function CampaignAcceptanceModal({
  campaignId,
  campaignTitle,
  billingModel,
  collectiveGoal,
  onClose,
  onApproved,
}: {
  campaignId: string;
  campaignTitle: string;
  billingModel: string;
  collectiveGoal?: CollectiveGoalModalInfo | null;
  onClose: () => void;
  onApproved: () => void;
}) {
  const [timeLeft, setTimeLeft] = useState(10);
  const [canApprove, setCanApprove] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [signerName, setSignerName] = useState('');
  const [mentionApprouve, setMentionApprouve] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [certificateResult, setCertificateResult] = useState<{ agreementId: string; witnessHtml: string } | null>(null);

  useEffect(() => {
    if (timeLeft <= 0) {
      setCanApprove(true);
      return;
    }
    const t = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(t);
          setCanApprove(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [timeLeft]);

  const isMentionValid = mentionApprouve.trim().toUpperCase() === 'APPROUVÉ' || mentionApprouve.trim().toUpperCase() === 'APPROUVE';

  const handleSubmitApproval = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agreed) {
      setError('Veuillez cocher la case d’acceptation des sanctions et conditions de contrôle.');
      return;
    }
    if (!signerName.trim() || signerName.trim().length < 2) {
      setError('Veuillez saisir votre prénom et nom pour sceller votre signature.');
      return;
    }
    if (!isMentionValid) {
      setError('Veuillez saisir exactement le mot "APPROUVÉ" dans le champ dédié pour confirmer votre engagement.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<{ agreementId: string; witnessHtml: string }>(
        '/api/v1/compliance/approve-terms',
        {
          method: 'POST',
          body: {
            campaignId,
            signerName: `${signerName.trim()} [Mention: APPROUVÉ]`,
          },
        }
      );
      setCertificateResult(res);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Erreur lors de l’enregistrement de votre accord.');
      setSubmitting(false);
    }
  };

  if (certificateResult) {
    return (
      <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-5 shadow-2xl border border-slate-200 animate-in fade-in zoom-in duration-200">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h3 className="text-base font-extrabold text-slate-950">Accord Contractuel Enregistré avec Succès</h3>
            <p className="text-xs text-slate-500">
              Votre mention <strong>APPROUVÉ</strong> et votre signature numérique ont généré un <strong>Certificat Témoin Officiel</strong> infalsifiable archivé dans le centre de conformité WhatsAds.
            </p>
          </div>
          <div className="bg-emerald-50/50 border border-emerald-200 rounded-2xl p-4 text-[11px] text-emerald-950 space-y-1.5 font-mono">
            <div><strong>Référence Accord :</strong> {certificateResult.agreementId}</div>
            <div><strong>Statut Légal :</strong> Valide &amp; Opposable aux tiers</div>
            <div><strong>Sceau d'Intégrité :</strong> Conforme aux règles d'audit Forensics</div>
          </div>
          <button
            type="button"
            onClick={onApproved}
            className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-2xl text-xs transition-colors flex items-center justify-center gap-2 shadow-md"
          >
            <Check className="w-4 h-4" />
            Poursuivre vers la diffusion de la campagne
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-xl w-full p-6 sm:p-8 space-y-5 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-50 text-amber-700 border border-amber-200 flex items-center justify-center">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">Engagement &amp; Conditions d'Attribution</h3>
              <p className="text-[11px] text-slate-500">
                Campagne : <strong className="text-slate-800">{campaignTitle}</strong> (Modèle : <span className="uppercase text-emerald-700 font-bold">{billingModel}</span>)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-2xl p-3.5">
            {error}
          </div>
        )}

        {/* Clauses Contractuelles & Risques Explicités */}
        <div className="space-y-3.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-2xl p-4">
          <div className="font-bold text-slate-900 flex items-center gap-1.5 text-[13px]">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            Clauses Essentielles sur les Vues, Pointages &amp; Sanctions
          </div>

          <div className="space-y-2 text-[11px] leading-relaxed">
            <div className="p-2.5 rounded-xl bg-white border border-slate-200">
              <strong className="text-slate-900">1. Jalons de Pointage &amp; Créneau Raté :</strong> Pour les diffusions sur Statut WhatsApp en CPV/CPM, transmettez vos captures aux jalons fixés (T+6h, T+18h, T+24h). Toute capture non envoyée vaut <strong>0 FCFA</strong> : si vous ratez un créneau mais envoyez une capture nette au suivant <em>avant la clôture collective</em>, vos vues cumulées restent rattrapées par différentiel net (en CPD, la journée sans preuve reste non payée).
            </div>

            <div className="p-2.5 rounded-xl bg-white border border-slate-200">
              <strong className="text-slate-900">2. Interdiction des Photos Floues &amp; Recadrées :</strong> Les captures doivent être d'une netteté absolue. Les captures jugées floues par l'IA Forensics ou nos vérificateurs humains seront rejetées et minorées de 20% à 50%.
            </div>

            <div className="p-2.5 rounded-xl bg-white border border-slate-200">
              <strong className="text-slate-900">3. Séquestre Annonceur Universel :</strong> L'annonceur a consigné son budget en séquestre. Les fonds ne sont libérés en votre faveur que lorsque la réalisation exacte de vos indicateurs de performance est prouvée.
            </div>

            <div className="p-2.5 rounded-xl bg-white border border-slate-200">
              <strong className="text-slate-900">4. Échelle des Sanctions &amp; Trafic Authentique (Anti-VPN/Proxy) :</strong> WhatsAds lutte activement contre les VPN, proxys et trafics non authentiques : tout événement issu d’un proxy/VPN est rejeté (0 gain), et chaque mission internationale est réglée automatiquement dans votre devise locale. Sanctions : Avertissement &rarr; Déduction &rarr; Suspension 14j &rarr; Bannissement et saisie des gains en cas de fraude.
            </div>

            <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200">
              <strong className="text-emerald-950">5. Objectif Collectif, Solidarité Adaptative &amp; Clôture Automatique (tous canaux) :</strong>{' '}
              {collectiveGoal?.clauseText ||
                'Cette annonce est diffusée en parallèle par plusieurs éditeurs éligibles pour atteindre un objectif collectif global (vues ou budget) avec partage solidaire adaptatif (65 % / 60 % pendant 6h–24h selon modèle et durée ; 0h en Forfait/CPD). Aucun quota individuel bloquant n’est garanti : dès que l’objectif collectif global est atteint, la campagne est automatiquement clôturée et vous percevez exactement les gains des vues ou actions validées générées jusqu’à la clôture.'}
              {collectiveGoal && collectiveGoal.targetViews && collectiveGoal.targetViews > 0 ? (
                <div className="mt-1.5 font-mono text-[10px] font-bold text-emerald-900">
                  Progression actuelle : {(collectiveGoal.totalVerifiedViews || 0).toLocaleString('fr-FR')} /{' '}
                  {collectiveGoal.targetViews.toLocaleString('fr-FR')} vues ({collectiveGoal.progressPercent ?? 0}%)
                  {collectiveGoal.activePublishersCount ? ` · ${collectiveGoal.activePublishersCount} éditeur(s)` : ''}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmitApproval} className="space-y-4 text-xs">
          {/* Signer full name */}
          <div className="space-y-1.5">
            <label className="font-semibold text-slate-800">
              Prénom et Nom de l'Éditeur <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={signerName}
              onChange={(e) => setSignerName(e.target.value)}
              placeholder="Ex : Koffi Mensah"
              required
              className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 font-medium focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {/* Mention Approuvé obligatoire */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="font-semibold text-slate-800">
                Mention Manuscrite Électronique <span className="text-rose-500">*</span>
              </label>
              <span className="text-[10px] text-slate-500">
                Tapez exactement : <code className="font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">APPROUVÉ</code>
              </span>
            </div>
            <input
              type="text"
              value={mentionApprouve}
              onChange={(e) => setMentionApprouve(e.target.value)}
              placeholder='Saisissez "APPROUVÉ"'
              required
              className={`w-full border rounded-xl px-3.5 py-2.5 font-bold uppercase tracking-wider transition-colors ${
                isMentionValid
                  ? 'border-emerald-500 bg-emerald-50/30 text-emerald-950 focus:ring-emerald-500'
                  : 'border-slate-300 focus:ring-amber-500'
              }`}
            />
            {mentionApprouve && !isMentionValid && (
              <p className="text-[10px] text-amber-700">Veuillez orthographier exactement le mot APPROUVÉ.</p>
            )}
          </div>

          {/* Checkbox reading confirmation */}
          <label
            className={`flex items-start gap-2.5 p-3.5 rounded-2xl border cursor-pointer transition-colors ${
              canApprove
                ? 'border-emerald-300 bg-emerald-50/40 text-slate-900'
                : 'border-slate-200 bg-slate-100 text-slate-400'
            }`}
          >
            <input
              type="checkbox"
              disabled={!canApprove}
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              className="w-4 h-4 text-emerald-600 rounded mt-0.5"
            />
            <span className="font-semibold leading-relaxed">
              J'ai lu et j'accepte sans réserve les critères de contrôle de diffusion, le barème des sanctions encourues et la séquestration préalable des fonds.
            </span>
          </label>

          {/* Reading timer */}
          {!canApprove && (
            <div className="text-center text-[11px] font-medium text-amber-700 bg-amber-50 py-2.5 rounded-xl flex items-center justify-center gap-1.5 border border-amber-200">
              <Lock className="w-3.5 h-3.5 animate-pulse" />
              Lecture obligatoire des clauses et des risques de sanction ({timeLeft}s restantes)...
            </div>
          )}

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold rounded-2xl transition-colors"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={!canApprove || !agreed || !isMentionValid || submitting}
              className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold rounded-2xl shadow-md transition-all flex items-center justify-center gap-2"
            >
              {submitting ? 'Génération du certificat...' : 'Signer & Mentionner APPROUVÉ'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
