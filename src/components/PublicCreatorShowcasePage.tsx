import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Award,
  CheckCircle2,
  Globe,
  MapPin,
  Radio,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { trackBehaviorEvent } from '../lib/siteConfig.ts';
import { formatChannelTypeLabel } from './PublisherMarketplaceCard.tsx';
import { BrandLogo } from './BrandLogo.tsx';

interface PublicCreatorPayload {
  id: string;
  slug: string;
  publicName: string;
  avatarUrl: string | null;
  bio: string;
  countryCode: string;
  region: string | null;
  city: string | null;
  district?: string | null;
  languages: string[];
  categories: string[];
  declaredAudienceSize: number;
  verificationStatus: string;
  trustScore: number;
  publisherTier: string;
  showcaseViews: number;
  badgeEmbedCount: number;
  certifiedDistrictBadges?: Array<{
    badgeLabel: string;
    district: string;
    city: string;
    countryCode: string;
    sharePct: number;
    interactionsCount: number;
    certifiedAt: string;
  }>;
  channels: Array<{
    channel_type: string;
    handle_or_name: string;
    declared_reach: number;
  }>;
}

interface PublicCreatorShowcasePageProps {
  slug: string;
  onExitToHome: () => void;
  onLaunchCampaign: (creatorName: string) => void;
}

export function PublicCreatorShowcasePage({
  slug,
  onExitToHome,
  onLaunchCampaign,
}: PublicCreatorShowcasePageProps) {
  const [creator, setCreator] = useState<PublicCreatorPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setNotFound(false);
    apiRequest<{ creator: PublicCreatorPayload }>(`/api/v1/publishers/public/${encodeURIComponent(slug)}`)
      .then((res) => {
        if (!active) return;
        setCreator(res.creator);
        trackBehaviorEvent({
          eventType: 'creator_showcase_view',
          pagePath: `/createur/${slug}`,
          serviceTag: 'creator_showcase',
        });
      })
      .catch(() => {
        if (!active) return;
        setNotFound(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onExitToHome}
            className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Accueil WhatsAds</span>
          </button>
          <BrandLogo size="sm" subtitle="Vitrine Créateur Vérifié" />
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-8 sm:py-10 space-y-6">
        {loading ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-xs text-slate-500">
            Chargement de la vitrine créateur...
          </div>
        ) : notFound || !creator ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-4">
            <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">
              Vitrine créateur indisponible
            </h1>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Ce profil public est introuvable ou a été temporairement masqué par son créateur.
            </p>
            <button
              type="button"
              onClick={onExitToHome}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
            >
              Découvrir WhatsAds
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Profile Hero Card */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-7">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="flex items-start gap-4 min-w-0">
                  {creator.avatarUrl ? (
                    <img
                      src={creator.avatarUrl}
                      alt={creator.publicName}
                      className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                  ) : (
                    <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-slate-900 dark:bg-emerald-700 text-white text-xl font-extrabold flex items-center justify-center shrink-0">
                      {creator.publicName.slice(0, 2).toUpperCase()}
                    </div>
                  )}

                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                        {creator.publicName}
                      </h1>
                      {creator.verificationStatus === 'verified' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-4 h-4" />
                          Profil Vérifié
                        </span>
                      )}
                    </div>

                    <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        {creator.district ? `${creator.district}, ` : ''}
                        {creator.city ? `${creator.city}, ` : ''}
                        {creator.countryCode}
                      </span>
                      <span>·</span>
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {creator.publisherTier === 'influencer'
                          ? 'Influenceur Certifié'
                          : creator.publisherTier === 'creator'
                          ? 'Micro-Créateur'
                          : 'Diffuseur WhatsAds'}
                      </span>
                      {creator.languages.length > 0 && (
                        <>
                          <span>·</span>
                          <span>Langues : {creator.languages.join(', ').toUpperCase()}</span>
                        </>
                      )}
                    </div>

                    {creator.certifiedDistrictBadges && creator.certifiedDistrictBadges.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {creator.certifiedDistrictBadges.map((badge) => (
                          <span
                            key={badge.badgeLabel}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-[11px] font-bold"
                          >
                            <Award className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            <span>
                              {badge.badgeLabel} · {badge.sharePct}% ({badge.interactionsCount} clics)
                            </span>
                          </span>
                        ))}
                      </div>
                    )}

                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl pt-1">
                      {creator.bio}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row md:flex-col gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onLaunchCampaign(creator.publicName)}
                    className="h-11 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <span>Sponsoriser ce créateur</span>
                    <ArrowUpRight className="w-4 h-4" />
                  </button>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
                    Coordonnées privées protégées · Paiement sous séquestre
                  </div>
                </div>
              </div>

              {/* Metrics Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
                  <div className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-emerald-600" />
                    Audience déclarée
                  </div>
                  <div className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                    {creator.declaredAudienceSize.toLocaleString('fr-FR')}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
                  <div className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Award className="w-3.5 h-3.5 text-emerald-600" />
                    Score de fiabilité
                  </div>
                  <div className="text-lg font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                    {Math.round(creator.trustScore)} / 100
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
                  <div className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Radio className="w-3.5 h-3.5 text-emerald-600" />
                    Canaux actifs
                  </div>
                  <div className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                    {creator.channels.length}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
                  <div className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-emerald-600" />
                    Consultations vitrine
                  </div>
                  <div className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                    {creator.showcaseViews.toLocaleString('fr-FR')}
                  </div>
                </div>
              </div>
            </section>

            {/* Channels & Certified Badge Preview */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Espaces de diffusion disponibles
                </h2>
                {creator.channels.length === 0 ? (
                  <p className="text-xs text-slate-500">Aucun canal public actif renseigné.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {creator.channels.map((ch, idx) => (
                      <div key={`${ch.channel_type}-${idx}`} className="py-3 flex items-center justify-between gap-3 text-xs">
                        <div>
                          <div className="font-bold text-slate-900 dark:text-white">
                            {formatChannelTypeLabel(ch.channel_type)}
                          </div>
                          <div className="text-slate-500 dark:text-slate-400">
                            {ch.handle_or_name}
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums">
                          <div className="font-bold text-slate-900 dark:text-white">
                            {Number(ch.declared_reach || 0).toLocaleString('fr-FR')}
                          </div>
                          <div className="text-[11px] text-slate-400">portée déclarée</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {creator.categories.length > 0 && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                    <span className="font-bold text-slate-700 dark:text-slate-300">Thématiques éditoriales : </span>
                    <span className="text-slate-600 dark:text-slate-400">
                      {creator.categories.join(' · ')}
                    </span>
                  </div>
                )}
              </section>

              <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Badge d’authenticité WhatsAds
                  </h2>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Toutes les campagnes sponsorisées avec ce créateur bénéficient du suivi des clics filtré anti-bot et de la garantie séquestre jusqu’à preuve de diffusion.
                </p>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex justify-center">
                  <img
                    src={`/badge/${encodeURIComponent(creator.slug)}.svg`}
                    alt={`Badge certifié ${creator.publicName}`}
                    className="max-w-full h-auto"
                  />
                </div>
              </section>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
