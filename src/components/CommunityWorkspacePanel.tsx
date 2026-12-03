import { useCallback, useEffect, useState } from 'react';
import {
  Award,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  ExternalLink,
  Flame,
  Gift,
  GraduationCap,
  Medal,
  Share2,
  Sparkles,
  Target,
  Trophy,
  UserPlus,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime, formatMoney } from '../lib/formatters.ts';

type CommunityLevel = 'bronze' | 'silver' | 'gold' | 'platinum' | 'legend';
type CommunitySubTab = 'challenges' | 'leaderboard' | 'rewards' | 'academy' | 'referrals';

interface ChallengeItem {
  id: string;
  code: string;
  title: string;
  description: string;
  category: string;
  metricKey: string;
  currentValue: number;
  targetValue: number;
  progressPercent: number;
  rewardXp: number;
  rewardBonusMinor: number;
  rewardCommissionDiscountBps: number;
  period: string;
  completed: boolean;
  claimed: boolean;
  claimedAt: string | null;
}

interface RewardItem {
  id: string;
  code: string;
  title: string;
  description: string;
  reward_type: string;
  cost_xp: number;
  value_minor: number;
  duration_days: number;
}

interface CertificationItem {
  id: string;
  code: string;
  title: string;
  subtitle: string;
  description: string;
  track: string;
  passingScore: number;
  rewardXp: number;
  questions: Array<{ id: string; prompt: string; options: string[] }>;
  earned: {
    certificateCode: string;
    scorePercent: number;
    passed: boolean;
    issuedAt: string;
  } | null;
}

interface LeaderboardEntry {
  rank: number;
  publisherId: string;
  userId: string;
  publicName: string;
  avatarUrl: string | null;
  countryCode: string;
  city: string | null;
  trustScore: number;
  publisherTier: string;
  xpPoints: number;
  communityLevel: CommunityLevel;
  streakWeeks: number;
  missionsCount: number;
  certificationsCount: number;
  boosted: boolean;
  communityScore: number;
}

interface ReferralItem {
  id: string;
  maskedName: string;
  role: string;
  countryCode: string;
  bonusMinor: number;
  currency: string;
  status: string;
  createdAt: string;
}

interface CommunityWorkspaceResponse {
  profile: {
    xpPoints: number;
    communityLevel: CommunityLevel;
    currentStreakWeeks: number;
    longestStreakWeeks: number;
    commissionDiscountBps: number;
    freeWithdrawalsRemaining: number;
    marketplaceBoostUntil: string | null;
    discountExpiresAt: string | null;
  };
  metrics: Record<string, number>;
  challenges: ChallengeItem[];
  rewards: RewardItem[];
  redemptions: Array<{
    id: string;
    title: string;
    reward_type: string;
    cost_xp: number;
    status: string;
    expires_at: string | null;
    redeemed_at: string;
  }>;
  certifications: CertificationItem[];
  leaderboard: LeaderboardEntry[];
  referrals: {
    referralCode: string;
    totalReferrals: number;
    rewardedCount: number;
    totalEarnedMinor: number;
    referrals: ReferralItem[];
  };
}

const LEVEL_META: Record<
  CommunityLevel,
  { label: string; nextXp: number | null; badgeCls: string; barCls: string }
> = {
  bronze: {
    label: 'Bronze',
    nextXp: 250,
    badgeCls: 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700',
    barCls: 'bg-amber-600',
  },
  silver: {
    label: 'Argent',
    nextXp: 700,
    badgeCls: 'bg-slate-200 text-slate-900 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600',
    barCls: 'bg-slate-500',
  },
  gold: {
    label: 'Or',
    nextXp: 1500,
    badgeCls: 'bg-yellow-100 text-yellow-900 border-yellow-300 dark:bg-yellow-950/60 dark:text-yellow-300 dark:border-yellow-700',
    barCls: 'bg-yellow-500',
  },
  platinum: {
    label: 'Platine',
    nextXp: 3000,
    badgeCls: 'bg-cyan-100 text-cyan-900 border-cyan-300 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-700',
    barCls: 'bg-cyan-600',
  },
  legend: {
    label: 'Légende WhatsAds',
    nextXp: null,
    badgeCls: 'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700',
    barCls: 'bg-emerald-600',
  },
};

export function CommunityWorkspacePanel({
  mode = 'publisher',
  currency = 'XOF',
  onWalletUpdated,
}: {
  mode?: 'publisher' | 'advertiser' | 'agency';
  currency?: string;
  onWalletUpdated?: () => void;
}) {
  const [subTab, setSubTab] = useState<CommunitySubTab>(mode === 'publisher' ? 'challenges' : 'referrals');
  const [data, setData] = useState<CommunityWorkspaceResponse | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [countryFilter, setCountryFilter] = useState('ALL');
  const [channelFilter, setChannelFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Interactive Quiz Modal state
  const [activeCert, setActiveCert] = useState<CertificationItem | null>(null);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizSubmitting, setQuizSubmitting] = useState(false);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<CommunityWorkspaceResponse>('/api/v1/community/workspace');
      setData(res);
      setLeaderboard(res.leaderboard || []);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Erreur de chargement WhatsAds Community.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const loadFilteredLeaderboard = async (nextCountry: string, nextChannel: string) => {
    try {
      const qs = new URLSearchParams();
      if (nextCountry !== 'ALL') qs.set('countryCode', nextCountry);
      if (nextChannel !== 'ALL') qs.set('channelType', nextChannel);
      const res = await apiRequest<{ leaderboard: LeaderboardEntry[] }>(
        `/api/v1/community/leaderboard?${qs.toString()}`
      );
      setLeaderboard(res.leaderboard || []);
    } catch {}
  };

  const handleClaimChallenge = async (ch: ChallengeItem) => {
    setBusyId(ch.id);
    setMsg(null);
    setErr(null);
    try {
      const res = await apiRequest<{
        xpAwarded: number;
        creditedBonusMinor: number;
        currency: string;
        newLevel: string;
      }>(`/api/v1/community/challenges/${ch.id}/claim`, { method: 'POST' });
      setMsg(
        `Défi « ${ch.title} » validé ! +${res.xpAwarded} XP${
          res.creditedBonusMinor > 0 ? ` et +${formatMoney(res.creditedBonusMinor, res.currency)} crédités` : ''
        }.`
      );
      await loadWorkspace();
      onWalletUpdated?.();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Impossible de réclamer ce défi.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRedeemReward = async (rw: RewardItem) => {
    setBusyId(rw.id);
    setMsg(null);
    setErr(null);
    try {
      const res = await apiRequest<{
        creditedMinor: number;
        currency: string;
        remainingXp: number;
      }>(`/api/v1/community/rewards/${rw.id}/redeem`, { method: 'POST' });
      setMsg(
        `Récompense « ${rw.title} » activée !${
          res.creditedMinor > 0 ? ` +${formatMoney(res.creditedMinor, res.currency)} crédités sur votre portefeuille.` : ''
        } Solde XP : ${res.remainingXp} XP.`
      );
      await loadWorkspace();
      onWalletUpdated?.();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Impossible d’échanger cette récompense.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitQuiz = async () => {
    if (!activeCert) return;
    setQuizSubmitting(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await apiRequest<{
        passed: boolean;
        scorePercent: number;
        passingScore: number;
        xpAwarded: number;
        certificateCode: string | null;
      }>(`/api/v1/community/certifications/${activeCert.id}/submit`, {
        method: 'POST',
        body: { answers: quizAnswers },
      });
      if (res.passed) {
        setMsg(
          `Félicitations ! Certification obtenue (${res.scorePercent}%) · Code ${res.certificateCode}${
            res.xpAwarded > 0 ? ` · +${res.xpAwarded} XP` : ''
          }.`
        );
        setActiveCert(null);
        setQuizAnswers({});
        await loadWorkspace();
      } else {
        setErr(
          `Score obtenu : ${res.scorePercent}% (minimum requis : ${res.passingScore}%). Révisez vos réponses et réessayez.`
        );
      }
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Erreur lors de la validation du quiz.');
    } finally {
      setQuizSubmitting(false);
    }
  };

  const copyText = (key: string, value: string, label: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setMsg(`${label} copié dans le presse-papier.`);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  if (loading && !data) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 text-center text-xs text-slate-500">
        Chargement de WhatsAds Community...
      </div>
    );
  }

  const profile = data?.profile;
  const levelKey = profile?.communityLevel || 'bronze';
  const levelInfo = LEVEL_META[levelKey];
  const nextXpTarget = levelInfo.nextXp;
  const progressToNext = nextXpTarget
    ? Math.min(100, Math.round(((profile?.xpPoints || 0) / nextXpTarget) * 100))
    : 100;

  const referralCode = data?.referrals.referralCode || 'WA-MEMBER';
  const referralUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/?ref=${encodeURIComponent(referralCode)}` : `/?ref=${referralCode}`;

  const tabs: Array<{ id: CommunitySubTab; label: string; icon: typeof Trophy }> = [
    { id: 'challenges', label: 'Défis & Séries', icon: Target },
    { id: 'leaderboard', label: 'Classement', icon: Trophy },
    { id: 'rewards', label: 'Boutique XP', icon: Gift },
    { id: 'academy', label: 'Academy & Certifs', icon: GraduationCap },
    { id: 'referrals', label: 'Parrainage', icon: UserPlus },
  ];

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Community Hero Banner */}
      <div className="rounded-3xl bg-slate-950 text-white p-5 sm:p-6 border border-slate-800 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-[11px] font-bold text-emerald-300">
              <Sparkles className="w-3.5 h-3.5" />
              WhatsAds Community &amp; Programme de Fidélité
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight">
              Niveau {levelInfo.label} · {(profile?.xpPoints || 0).toLocaleString('fr-FR')} XP
            </h2>
            <p className="text-xs text-slate-300 max-w-2xl">
              Complétez des défis hebdomadaires, décrochez vos certifications WhatsAds Academy, grimpez dans le classement national et convertissez vos XP en bonus cash, retraits sans frais ou boost Marketplace.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 shrink-0">
            <div className="rounded-2xl bg-white/10 border border-white/10 px-3.5 py-2.5">
              <div className="text-[10px] text-slate-300 flex items-center gap-1">
                <Flame className="w-3.5 h-3.5 text-amber-400" /> Série active
              </div>
              <div className="text-base font-extrabold font-mono mt-0.5">
                {profile?.currentStreakWeeks || 0} sem.
              </div>
            </div>
            <div className="rounded-2xl bg-white/10 border border-white/10 px-3.5 py-2.5">
              <div className="text-[10px] text-slate-300 flex items-center gap-1">
                <Award className="w-3.5 h-3.5 text-emerald-400" /> Retraits gratuits
              </div>
              <div className="text-base font-extrabold font-mono mt-0.5">
                {profile?.freeWithdrawalsRemaining || 0}
              </div>
            </div>
            <div className="rounded-2xl bg-white/10 border border-white/10 px-3.5 py-2.5 col-span-2 sm:col-span-1">
              <div className="text-[10px] text-slate-300 flex items-center gap-1">
                <Zap className="w-3.5 h-3.5 text-cyan-400" /> Remise comm.
              </div>
              <div className="text-base font-extrabold font-mono mt-0.5">
                -{((profile?.commissionDiscountBps || 0) / 100).toFixed(1)}%
              </div>
            </div>
          </div>
        </div>

        {/* XP Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-slate-300">
            <span>Progression vers le palier suivant</span>
            <span className="font-mono font-bold">
              {nextXpTarget ? `${profile?.xpPoints || 0} / ${nextXpTarget} XP` : 'Palier maximum atteint'}
            </span>
          </div>
          <div className="h-2.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${levelInfo.barCls}`}
              style={{ width: `${progressToNext}%` }}
            />
          </div>
        </div>

        {/* Active Perks Strip */}
        {(profile?.marketplaceBoostUntil || (profile?.freeWithdrawalsRemaining || 0) > 0 || (profile?.commissionDiscountBps || 0) > 0) && (
          <div className="flex flex-wrap gap-2 pt-1 text-[11px]">
            {profile?.marketplaceBoostUntil && new Date(profile.marketplaceBoostUntil).getTime() > Date.now() && (
              <span className="px-2.5 py-1 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-semibold">
                Boost Marketplace actif jusqu’au {formatDateTime(profile.marketplaceBoostUntil)}
              </span>
            )}
            {(profile?.freeWithdrawalsRemaining || 0) > 0 && (
              <span className="px-2.5 py-1 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-200 font-semibold">
                {profile?.freeWithdrawalsRemaining} retrait(s) sans frais disponible(s)
              </span>
            )}
          </div>
        )}
      </div>

      {/* Sub-navigation */}
      <div className="flex items-center gap-1.5 p-1.5 bg-slate-200/70 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 rounded-2xl overflow-x-auto">
        {tabs.map((tabItem) => {
          const Icon = tabItem.icon;
          const active = subTab === tabItem.id;
          return (
            <button
              key={tabItem.id}
              type="button"
              onClick={() => setSubTab(tabItem.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-all ${
                active
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${active ? 'text-emerald-600' : ''}`} />
              {tabItem.label}
            </button>
          );
        })}
      </div>

      {msg && (
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs font-medium text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{msg}</span>
        </div>
      )}
      {err && (
        <div className="rounded-2xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs font-medium text-rose-900 dark:text-rose-200">
          {err}
        </div>
      )}

      {/* SUBTAB 1: CHALLENGES */}
      {subTab === 'challenges' && data && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {data.challenges.map((ch) => (
            <div
              key={ch.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3 flex flex-col justify-between"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="inline-block px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 mb-1">
                      {ch.category} · {ch.period === 'weekly' ? 'Hebdo' : ch.period === 'monthly' ? 'Mensuel' : 'Palier'}
                    </span>
                    <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">{ch.title}</h4>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-extrabold font-mono">
                      +{ch.rewardXp} XP
                    </span>
                  </div>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{ch.description}</p>
              </div>

              <div className="space-y-2.5 pt-2">
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] font-mono">
                    <span className="text-slate-500">Progression</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200">
                      {Math.min(ch.currentValue, ch.targetValue).toLocaleString('fr-FR')} /{' '}
                      {ch.targetValue.toLocaleString('fr-FR')} ({ch.progressPercent}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${ch.claimed ? 'bg-emerald-500' : ch.completed ? 'bg-amber-500' : 'bg-slate-900 dark:bg-emerald-600'}`}
                      style={{ width: `${ch.progressPercent}%` }}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    {ch.rewardBonusMinor > 0 && `+${formatMoney(ch.rewardBonusMinor, currency)} cash `}
                    {ch.rewardCommissionDiscountBps > 0 && `· -${(ch.rewardCommissionDiscountBps / 100).toFixed(1)}% comm.`}
                  </div>

                  {ch.claimed ? (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-4 h-4" /> Réclamé
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={!ch.completed || busyId === ch.id}
                      onClick={() => void handleClaimChallenge(ch)}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-bold transition-colors"
                    >
                      {busyId === ch.id ? 'Validation...' : ch.completed ? 'Réclamer la prime' : 'En cours'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* SUBTAB 2: LEADERBOARD */}
      {subTab === 'leaderboard' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Trophy className="w-4 h-4 text-amber-500" />
                Classement Officiel des Éditeurs &amp; Créateurs
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Score calculé en temps réel selon la fiabilité, l’XP, les missions réussies, les séries et les certifications.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={countryFilter}
                onChange={(e) => {
                  const val = e.target.value;
                  setCountryFilter(val);
                  void loadFilteredLeaderboard(val, channelFilter);
                }}
                className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
              >
                <option value="ALL">Tous pays</option>
                <option value="BJ">Bénin (BJ)</option>
                <option value="CI">Côte d’Ivoire (CI)</option>
                <option value="SN">Sénégal (SN)</option>
                <option value="TG">Togo (TG)</option>
                <option value="CM">Cameroun (CM)</option>
                <option value="FR">France (FR)</option>
              </select>
              <select
                value={channelFilter}
                onChange={(e) => {
                  const val = e.target.value;
                  setChannelFilter(val);
                  void loadFilteredLeaderboard(countryFilter, val);
                }}
                className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
              >
                <option value="ALL">Tous canaux</option>
                <option value="whatsapp_status">Statut WhatsApp</option>
                <option value="tiktok">TikTok</option>
                <option value="youtube">YouTube</option>
                <option value="telegram">Telegram</option>
                <option value="instagram">Instagram</option>
              </select>
            </div>
          </div>

          {leaderboard.length === 0 ? (
            <div className="text-center py-8 text-xs text-slate-500">
              Aucun éditeur classé pour ce filtre pour le moment.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              {leaderboard.map((entry) => {
                const lvl = LEVEL_META[entry.communityLevel] || LEVEL_META.bronze;
                return (
                  <div
                    key={entry.publisherId}
                    className="p-3.5 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl font-extrabold text-xs flex items-center justify-center shrink-0 ${
                          entry.rank === 1
                            ? 'bg-yellow-400 text-slate-950'
                            : entry.rank === 2
                            ? 'bg-slate-300 text-slate-950'
                            : entry.rank === 3
                            ? 'bg-amber-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        #{entry.rank}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                            {entry.publicName}
                          </span>
                          <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${lvl.badgeCls}`}>
                            {lvl.label}
                          </span>
                          {entry.boosted && (
                            <span className="px-1.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold">
                              Boosted
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {entry.countryCode}
                          {entry.city ? ` · ${entry.city}` : ''} · Trust {entry.trustScore}/100 · {entry.missionsCount} mission(s) · {entry.certificationsCount} certif(s)
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-sm font-extrabold font-mono text-emerald-700 dark:text-emerald-400">
                        {entry.communityScore.toLocaleString('fr-FR')} pts
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {entry.xpPoints} XP · {entry.streakWeeks} sem.
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 3: XP REWARDS STORE */}
      {subTab === 'rewards' && data && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {data.rewards.map((rw) => {
              const canAfford = (profile?.xpPoints || 0) >= rw.cost_xp;
              return (
                <div
                  key={rw.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <Crown className="w-4 h-4 text-amber-500 shrink-0" />
                        <span>{rw.title}</span>
                      </h4>
                      <span className="px-2.5 py-1 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-extrabold font-mono shrink-0">
                        {rw.cost_xp} XP
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{rw.description}</p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <span className="text-[11px] font-mono text-slate-500">
                      {rw.reward_type === 'wallet_bonus'
                        ? `Valeur : ${formatMoney(rw.value_minor, currency)}`
                        : `Durée / Validité : ${rw.duration_days} j`}
                    </span>
                    <button
                      type="button"
                      disabled={!canAfford || busyId === rw.id}
                      onClick={() => void handleRedeemReward(rw)}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-bold transition-colors"
                    >
                      {busyId === rw.id ? 'Activation...' : canAfford ? 'Échanger mes XP' : 'XP insuffisant'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {data.redemptions.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2">
              <div className="text-xs font-bold text-slate-900 dark:text-white">Mes échanges récents</div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {data.redemptions.map((red) => (
                  <div key={red.id} className="py-2 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-white">{red.title}</span>
                      <span className="text-slate-500 ml-2 font-mono">-{red.cost_xp} XP</span>
                    </div>
                    <span className="text-[11px] font-mono text-slate-500">{formatDateTime(red.redeemed_at)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 4: ACADEMY & CERTIFICATIONS */}
      {subTab === 'academy' && data && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {data.certifications.map((cert) => {
            const verifyUrl =
              cert.earned && typeof window !== 'undefined'
                ? `${window.location.origin}/?cert=${encodeURIComponent(cert.earned.certificateCode)}`
                : '';
            return (
              <div
                key={cert.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-3 flex flex-col justify-between"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                        <GraduationCap className="w-3.5 h-3.5" />
                        {cert.subtitle}
                      </span>
                      <h4 className="text-base font-extrabold text-slate-900 dark:text-white">{cert.title}</h4>
                    </div>
                    <span className="px-2.5 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-extrabold font-mono shrink-0">
                      +{cert.rewardXp} XP
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{cert.description}</p>
                  <div className="text-[11px] font-mono text-slate-500">
                    {cert.questions.length} questions · Score minimum requis : {cert.passingScore}%
                  </div>
                </div>

                {cert.earned && cert.earned.passed ? (
                  <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-900 dark:text-emerald-200">
                        <Medal className="w-4 h-4 text-emerald-600" />
                        Certifié ({cert.earned.scorePercent}%)
                      </span>
                      <span className="font-mono text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                        {cert.earned.certificateCode}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => copyText(cert.id, verifyUrl, 'Lien de vérification du certificat')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-700 text-[11px] font-bold text-emerald-800 dark:text-emerald-300"
                      >
                        {copiedKey === cert.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        Copier lien public
                      </button>
                      <a
                        href={`/?cert=${encodeURIComponent(cert.earned.certificateCode)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-600 text-white text-[11px] font-bold"
                      >
                        <span>Voir certificat</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveCert(cert);
                      setQuizAnswers({});
                      setErr(null);
                    }}
                    className="h-11 w-full rounded-2xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 text-white text-xs font-bold"
                  >
                    Passer l’examen de certification
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* SUBTAB 5: REFERRALS */}
      {subTab === 'referrals' && data && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Users className="w-4 h-4 text-emerald-600" />
                  Programme Parrainage WhatsAds
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 max-w-xl">
                  Invitez des commerçants, créateurs ou agences avec votre code personnel. Dès la première campagne lancée ou publication validée par votre filleul, recevez automatiquement{' '}
                  <strong className="text-emerald-700 dark:text-emerald-400">
                    +{formatMoney(500, currency)} et +100 XP
                  </strong>
                  .
                </p>
              </div>
              <div className="flex items-center gap-3">
                <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 px-3.5 py-2 text-right">
                  <div className="text-[10px] text-emerald-800 dark:text-emerald-300 font-semibold">Gains parrainage</div>
                  <div className="text-sm font-extrabold font-mono text-emerald-700 dark:text-emerald-300">
                    {formatMoney(data.referrals.totalEarnedMinor, currency)}
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-3.5 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[10px] font-bold uppercase text-slate-500">Votre code parrain</div>
                  <div className="text-base font-extrabold font-mono text-slate-900 dark:text-white">{referralCode}</div>
                </div>
                <button
                  type="button"
                  onClick={() => copyText('refCode', referralCode, 'Code parrain')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold"
                >
                  {copiedKey === 'refCode' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  Copier
                </button>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-3.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Lien d’invitation direct</div>
                  <div className="text-xs font-mono text-slate-700 dark:text-slate-300 truncate">{referralUrl}</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => copyText('refUrl', referralUrl, 'Lien de parrainage')}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                  >
                    {copiedKey === 'refUrl' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    Copier lien
                  </button>
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(`Rejoins WhatsAds avec mon code parrain ${referralCode} : ${referralUrl}`)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="p-2 rounded-xl bg-slate-900 text-white"
                    title="Partager sur WhatsApp"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                Filleuls parrainés ({data.referrals.totalReferrals} · {data.referrals.rewardedCount} qualifié(s))
              </div>
              {data.referrals.referrals.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-6 text-center text-xs text-slate-500">
                  Aucun filleul inscrit avec votre code pour le moment.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                  {data.referrals.referrals.map((ref) => (
                    <div key={ref.id} className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="font-bold text-slate-900 dark:text-white">
                          {ref.maskedName} · <span className="uppercase text-[10px] text-slate-500">{ref.role}</span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {ref.countryCode} · Inscrit le {formatDateTime(ref.createdAt)}
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-xl text-[11px] font-bold ${
                          ref.status === 'rewarded'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        }`}
                      >
                        {ref.status === 'rewarded' ? `+${formatMoney(ref.bonusMinor, ref.currency)} crédité` : 'En attente 1ère action'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CERTIFICATION QUIZ MODAL */}
      {activeCert && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-xl w-full max-h-[88vh] overflow-y-auto p-5 sm:p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">{activeCert.subtitle}</div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">{activeCert.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveCert(null)}
                className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              {activeCert.questions.map((q, qIdx) => (
                <div key={q.id} className="space-y-2 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    {qIdx + 1}. {q.prompt}
                  </div>
                  <div className="space-y-1.5">
                    {q.options.map((opt, optIdx) => {
                      const checked = quizAnswers[q.id] === optIdx;
                      return (
                        <label
                          key={optIdx}
                          className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-xs cursor-pointer transition-colors ${
                            checked
                              ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-200 font-semibold'
                              : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <input
                            type="radio"
                            name={`quiz_${q.id}`}
                            checked={checked}
                            onChange={() => setQuizAnswers((prev) => ({ ...prev, [q.id]: optIdx }))}
                            className="text-emerald-600 focus:ring-emerald-500"
                          />
                          <span>{opt}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setActiveCert(null)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={quizSubmitting || Object.keys(quizAnswers).length < activeCert.questions.length}
                onClick={() => void handleSubmitQuiz()}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold"
              >
                {quizSubmitting ? 'Correction...' : 'Valider mes réponses'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
