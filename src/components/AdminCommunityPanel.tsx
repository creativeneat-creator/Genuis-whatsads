import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Award, CheckCircle2, Flame, Gift, Plus, RefreshCw, ShieldCheck, Trophy, Users } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatMoney } from '../lib/formatters.ts';

interface AdminCommunityOverview {
  stats: {
    totalMembersWithXp: number;
    totalChallengesClaimed: number;
    totalRewardsRedeemed: number;
    totalCertificationsIssued: number;
    totalReferrals: number;
    rewardedReferrals: number;
  };
  challenges: Array<{
    id: string;
    code: string;
    title: string;
    description: string;
    category: string;
    metric_key: string;
    target_value: number;
    reward_xp: number;
    reward_bonus_minor: number;
    period: string;
    active: number;
  }>;
  rewards: Array<{
    id: string;
    code: string;
    title: string;
    reward_type: string;
    cost_xp: number;
    value_minor: number;
    duration_days: number;
    active: number;
  }>;
  certifications: Array<{
    id: string;
    code: string;
    title: string;
    subtitle: string;
    track: string;
    passing_score: number;
    reward_xp: number;
    holders_count: number;
  }>;
  leaderboard: Array<{
    rank: number;
    userId: string;
    displayName: string;
    role: string;
    countryCode: string;
    xpPoints: number;
    communityLevel: string;
    currentStreakWeeks: number;
    trustScore: number;
    certificationsCount: number;
  }>;
}

export function AdminCommunityPanel({
  onMessage,
  onError,
}: {
  onMessage?: (msg: string) => void;
  onError?: (err: string) => void;
}) {
  const [data, setData] = useState<AdminCommunityOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('growth');
  const [metricKey, setMetricKey] = useState('completed_reservations');
  const [targetValue, setTargetValue] = useState(5);
  const [rewardXp, setRewardXp] = useState(250);
  const [rewardBonusMinor, setRewardBonusMinor] = useState(1000);
  const [period, setPeriod] = useState('monthly');

  const load = useCallback(() => {
    setLoading(true);
    apiRequest<AdminCommunityOverview>('/api/v1/community/admin/overview')
      .then(setData)
      .catch((e: unknown) => onError?.(e instanceof Error ? e.message : 'Impossible de charger WhatsAds Community.'))
      .finally(() => setLoading(false));
  }, [onError]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreateChallenge = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await apiRequest('/api/v1/community/admin/challenges', {
        method: 'POST',
        body: {
          title,
          description,
          category,
          metricKey,
          targetValue,
          rewardXp,
          rewardBonusMinor,
          period,
        },
      });
      setTitle('');
      setDescription('');
      onMessage?.('Nouveau défi WhatsAds Community créé avec succès.');
      load();
    } catch (err: unknown) {
      onError?.(err instanceof Error ? err.message : 'Erreur création défi.');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleChallenge = async (id: string) => {
    try {
      const res = await apiRequest<{ id: string; active: boolean }>(`/api/v1/community/admin/challenges/${id}/toggle`, {
        method: 'PATCH',
      });
      onMessage?.(`Défi ${res.active ? 'activé' : 'désactivé'} avec succès.`);
      load();
    } catch (err: unknown) {
      onError?.(err instanceof Error ? err.message : 'Erreur mise à jour défi.');
    }
  };

  if (loading && !data) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 text-center text-xs text-slate-500">
        Chargement du pilotage WhatsAds Community...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
            <div className="text-[11px] text-slate-500">Membres XP actifs</div>
            <div className="text-lg font-extrabold font-mono text-slate-900 dark:text-white mt-1">
              {data.stats.totalMembersWithXp}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
            <div className="text-[11px] text-slate-500">Défis réclamés</div>
            <div className="text-lg font-extrabold font-mono text-emerald-700 mt-1">
              {data.stats.totalChallengesClaimed}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
            <div className="text-[11px] text-slate-500">Récompenses XP</div>
            <div className="text-lg font-extrabold font-mono text-amber-700 mt-1">
              {data.stats.totalRewardsRedeemed}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
            <div className="text-[11px] text-slate-500">Certificats délivrés</div>
            <div className="text-lg font-extrabold font-mono text-indigo-700 mt-1">
              {data.stats.totalCertificationsIssued}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
            <div className="text-[11px] text-slate-500">Parrainages totaux</div>
            <div className="text-lg font-extrabold font-mono text-slate-900 dark:text-white mt-1">
              {data.stats.totalReferrals}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
            <div className="text-[11px] text-slate-500">Filleuls récompensés</div>
            <div className="text-lg font-extrabold font-mono text-emerald-700 mt-1">
              {data.stats.rewardedReferrals}
            </div>
          </div>
        </div>
      )}

      {/* Create New Challenge + Active Challenges */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleCreateChallenge}
          className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-3.5 text-xs h-fit"
        >
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Plus className="w-4 h-4 text-emerald-600" />
              Créer un Défi Communautaire
            </h3>
            <button
              type="button"
              onClick={load}
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
              title="Rafraîchir"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>

          <div>
            <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">Titre du défi *</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex: Sprinter 5 campagnes validées"
              className="w-full h-10 border border-slate-300 dark:border-slate-700 rounded-xl px-3 bg-white dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">Description *</label>
            <textarea
              rows={2}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Complétez 5 diffusions ou campagnes sans litige ce mois-ci."
              className="w-full border border-slate-300 dark:border-slate-700 rounded-xl p-2.5 bg-white dark:bg-slate-950"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">Métrique suivie</label>
              <select
                value={metricKey}
                onChange={(e) => setMetricKey(e.target.value)}
                className="w-full h-10 border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 bg-white dark:bg-slate-950"
              >
                <option value="completed_reservations">Diffusions éditeur</option>
                <option value="worth_p3_verified">Preuves WhatsAds P3 vérifiées</option>
                <option value="validated_clicks">Clics validés générés</option>
                <option value="launched_campaigns">Campagnes annonceur lancées</option>
                <option value="rewarded_referrals">Filleuls qualifiés</option>
                <option value="streak_weeks">Semaines de série (Streak)</option>
                <option value="passed_certifications">Certifications réussies</option>
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">Catégorie</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-10 border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 bg-white dark:bg-slate-950"
              >
                <option value="reliability">Fiabilité</option>
                <option value="growth">Croissance</option>
                <option value="worth">Preuves WhatsAds P3</option>
                <option value="social">Social / Créateurs</option>
                <option value="referral">Parrainage</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">Cible</label>
              <input
                type="number"
                min={1}
                value={targetValue}
                onChange={(e) => setTargetValue(Number(e.target.value) || 1)}
                className="w-full h-10 font-mono border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">XP</label>
              <input
                type="number"
                min={10}
                value={rewardXp}
                onChange={(e) => setRewardXp(Number(e.target.value) || 50)}
                className="w-full h-10 font-mono border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">Bonus XOF</label>
              <input
                type="number"
                min={0}
                value={rewardBonusMinor}
                onChange={(e) => setRewardBonusMinor(Number(e.target.value) || 0)}
                className="w-full h-10 font-mono border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">Période</label>
              <select
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
                className="w-full h-10 border border-slate-300 dark:border-slate-700 rounded-xl px-2 bg-white dark:bg-slate-950"
              >
                <option value="weekly">Hebdo</option>
                <option value="monthly">Mensuel</option>
                <option value="lifetime">Global</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={creating}
            className="w-full h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold"
          >
            {creating ? 'Création...' : 'Publier le défi'}
          </button>
        </form>

        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Flame className="w-4 h-4 text-amber-500" />
              Défis configurés ({data?.challenges.length || 0})
            </h3>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[420px] overflow-y-auto">
            {(data?.challenges || []).map((ch) => (
              <div key={ch.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900 dark:text-white truncate">{ch.title}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      {ch.metric_key} &ge; {ch.target_value}
                    </span>
                  </div>
                  <p className="text-slate-500 dark:text-slate-400 truncate">{ch.description}</p>
                  <div className="text-[11px] font-mono text-emerald-700">
                    +{ch.reward_xp} XP{ch.reward_bonus_minor > 0 ? ` · +${formatMoney(ch.reward_bonus_minor, 'XOF')}` : ''} ·{' '}
                    {ch.period}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleChallenge(ch.id)}
                  className={`px-3 py-1.5 rounded-xl font-bold shrink-0 border ${
                    ch.active
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                      : 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {ch.active ? 'Actif' : 'Inactif'}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Certifications & Leaderboard */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Award className="w-4 h-4 text-indigo-600" />
              Certifications Academy ({data?.certifications.length || 0})
            </h3>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {(data?.certifications || []).map((cert) => (
              <div key={cert.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-bold text-slate-900 dark:text-white">{cert.title}</div>
                  <div className="text-slate-500 dark:text-slate-400">{cert.subtitle}</div>
                  <div className="text-[11px] font-mono text-indigo-700 mt-0.5">
                    Score min {cert.passing_score}% · +{cert.reward_xp} XP
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-800 font-bold shrink-0">
                  {cert.holders_count} certifié(s)
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Trophy className="w-4 h-4 text-amber-500" />
              Top Classement Communauté
            </h3>
            <span className="text-[11px] text-slate-400 flex items-center gap-1">
              <Users className="w-3.5 h-3.5" /> Top 20
            </span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[340px] overflow-y-auto">
            {(data?.leaderboard || []).map((row) => (
              <div key={row.userId} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-6 h-6 rounded-lg bg-slate-900 text-white font-mono font-bold text-[11px] flex items-center justify-center shrink-0">
                    #{row.rank}
                  </span>
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 dark:text-white truncate">{row.displayName}</div>
                    <div className="text-[11px] text-slate-500">
                      {row.role} · {row.countryCode} · Série {row.currentStreakWeeks} sem.
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-mono font-extrabold text-emerald-700">{row.xpPoints} XP</div>
                  <div className="text-[10px] text-slate-400 uppercase">{row.communityLevel}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Catalogue Boutique XP */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Gift className="w-4 h-4 text-emerald-600" />
            Catalogue Récompenses Boutique XP
          </h3>
          <span className="text-[11px] text-emerald-700 font-semibold flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5" /> Double entrée Ledger vérifiée
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {(data?.rewards || []).map((rw) => (
            <div key={rw.id} className="border border-slate-200 dark:border-slate-700 rounded-2xl p-3.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-900 dark:text-white truncate">{rw.title}</span>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              </div>
              <div className="font-mono font-extrabold text-amber-700">{rw.cost_xp} XP</div>
              <div className="text-[11px] text-slate-500">
                Type : {rw.reward_type} · {rw.duration_days}j
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
