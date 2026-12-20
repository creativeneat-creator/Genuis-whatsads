import {
  Award,
  BadgeCheck,
  CalendarClock,
  CheckCircle2,
  Crown,
  Globe,
  Languages,
  MapPin,
  Radio,
  ShieldCheck,
  Sparkles,
  Tag,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { formatMoney } from '../lib/formatters.ts';
import {
  AD_FORMAT_CATALOG,
  AGE_BRACKET_CATALOG,
  CHANNEL_TYPE_CATALOG,
  CONTENT_CATEGORY_CATALOG,
  COUNTRY_PREFIX_CATALOG,
  EDUCATION_LEVEL_CATALOG,
  INTEREST_CATALOG,
  LANGUAGE_CATALOG,
  PROFESSION_CATALOG,
} from '../lib/targetingCatalog.ts';
import type { MarketplacePublisher, PublisherTierKey } from '../types/whatsads.ts';

function lookupLabel(catalog: Array<{ value: string; label: string }>, value: string): string {
  return catalog.find((c) => c.value === value)?.label || value;
}

export function formatCountryName(code: string): string {
  const upper = (code || '').toUpperCase();
  const found = COUNTRY_PREFIX_CATALOG.find((c) => c.countryCode === upper);
  return found ? `${found.countryName} (${upper})` : upper;
}

export function formatChannelTypeLabel(channelType: string): string {
  return lookupLabel(CHANNEL_TYPE_CATALOG, channelType);
}

export function getInitials(name: string): string {
  return (
    (name || 'WA')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'WA'
  );
}

const TIER_STYLE_MAP: Record<
  PublisherTierKey,
  { badgeCls: string; ringCls: string; icon: typeof Sparkles; shortLabel: string }
> = {
  standard: {
    badgeCls: 'bg-slate-100 text-slate-700 border-slate-200',
    ringCls: 'ring-slate-200',
    icon: Users,
    shortLabel: 'Particulier Simple',
  },
  creator: {
    badgeCls: 'bg-amber-50 text-amber-800 border-amber-200',
    ringCls: 'ring-amber-300',
    icon: Sparkles,
    shortLabel: 'Micro-Créateur',
  },
  influencer: {
    badgeCls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    ringCls: 'ring-emerald-400',
    icon: Crown,
    shortLabel: 'Influenceur Certifié',
  },
};

export function PublisherTierBadge({
  tier,
  label,
  pricePercent,
}: {
  tier: PublisherTierKey;
  label?: string;
  pricePercent?: number;
}) {
  const meta = TIER_STYLE_MAP[tier] || TIER_STYLE_MAP.standard;
  const Icon = meta.icon;
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-bold tracking-tight ${meta.badgeCls}`}
    >
      <Icon className="w-3 h-3 shrink-0" />
      <span>{label || meta.shortLabel}</span>
      {typeof pricePercent === 'number' && pricePercent !== 100 && (
        <span className="font-mono font-extrabold opacity-90">· {pricePercent}%</span>
      )}
    </span>
  );
}

interface PublisherCardProps {
  publisher: MarketplacePublisher;
  locale?: string;
  onSelect: (publisher: MarketplacePublisher) => void;
}

export function PublisherCard({ publisher, locale = 'fr-FR', onSelect }: PublisherCardProps) {
  const tierMeta = TIER_STYLE_MAP[publisher.publisherTier] || TIER_STYLE_MAP.standard;
  const locationParts = [publisher.city, publisher.district, publisher.region, publisher.countryCode].filter(Boolean);
  const topCriteria = [
    ...publisher.categories.map((c) => lookupLabel(CONTENT_CATEGORY_CATALOG, c)),
    ...publisher.interests.map((i) => lookupLabel(INTEREST_CATALOG, i)),
  ];
  const uniqueCriteria = Array.from(new Set(topCriteria));
  const languageLabels = publisher.languages.map((l) => lookupLabel(LANGUAGE_CATALOG, l));
  const effectiveCpc = publisher.effectiveRateCpcMinor ?? publisher.baseRateCpcMinor;
  const effectiveForfait = publisher.effectiveRateForfaitMinor ?? publisher.baseRateForfaitMinor;

  return (
    <button
      type="button"
      onClick={() => onSelect(publisher)}
      className="group w-full h-full text-left bg-white border border-slate-200 hover:border-emerald-400 hover:shadow-lg hover:-translate-y-0.5 rounded-2xl p-4 sm:p-5 transition-all duration-300 flex flex-col justify-between gap-3.5"
    >
      <div className="space-y-3 w-full">
        {/* Top Row: Avatar + Identity + Trust Score */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {publisher.avatarUrl ? (
              <img
                src={publisher.avatarUrl}
                alt={publisher.publicName}
                className={`w-12 h-12 rounded-2xl object-cover ring-2 ${tierMeta.ringCls} shrink-0 bg-slate-100`}
              />
            ) : (
              <div
                className={`w-12 h-12 rounded-2xl bg-slate-900 text-white text-sm font-extrabold flex items-center justify-center ring-2 ${tierMeta.ringCls} shrink-0`}
              >
                {getInitials(publisher.publicName)}
              </div>
            )}

            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <h3 className="text-sm font-extrabold text-slate-900 truncate group-hover:text-emerald-700 transition-colors">
                  {publisher.publicName}
                </h3>
                {publisher.verificationStatus === 'verified' && (
                  <BadgeCheck className="w-4 h-4 text-emerald-600 shrink-0" aria-label="Éditeur vérifié" />
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <PublisherTierBadge
                  tier={publisher.publisherTier}
                  label={publisher.publisherTierLabel}
                  pricePercent={publisher.tierPricePercent}
                />
                {publisher.isPremium && (
                  <span className="px-1.5 py-0.5 rounded-md bg-slate-900 text-white text-[10px] font-bold">
                    Premium
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className="inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-mono font-extrabold tabular-nums">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              {publisher.trustScore}/100
            </div>
          </div>
        </div>

        {/* Location & Bio */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs text-slate-600 font-medium">
            <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="truncate">{locationParts.join(' · ') || publisher.countryCode}</span>
          </div>
          {publisher.certifiedDistrictBadges && publisher.certifiedDistrictBadges.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {publisher.certifiedDistrictBadges.slice(0, 2).map((badge) => (
                <span
                  key={badge.badgeLabel}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-bold max-w-full truncate"
                >
                  <Award className="w-3 h-3 text-amber-600 shrink-0" />
                  <span className="truncate">
                    {badge.badgeLabel} · {badge.sharePct}%
                  </span>
                </span>
              ))}
            </div>
          )}
          {publisher.hasVerifiedWebsite && (
            <div className="flex flex-wrap gap-1">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-50 border border-sky-200 text-sky-900 text-[10px] font-bold">
                <Globe className="w-3 h-3 text-sky-600 shrink-0" />
                <span>Site Web vérifié{publisher.websitesCount && publisher.websitesCount > 1 ? ` (${publisher.websitesCount})` : ''}</span>
              </span>
              {publisher.webDirectDealAvailable && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
                  <Sparkles className="w-3 h-3 text-emerald-600 shrink-0" />
                  <span>Direct Deal</span>
                </span>
              )}
            </div>
          )}
          {publisher.bio && (
            <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">{publisher.bio}</p>
          )}
        </div>

        {/* Audience & Channels Snapshot */}
        <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-[11px]">
          <div>
            <div className="text-slate-400 font-medium">Audience</div>
            <div className="font-mono font-bold text-slate-900 tabular-nums">
              {publisher.declaredAudienceSize.toLocaleString(locale)}
            </div>
          </div>
          <div>
            <div className="text-slate-400 font-medium">Canaux</div>
            <div className="font-mono font-bold text-slate-900 tabular-nums">
              {publisher.channels.length} actif(s)
            </div>
          </div>
          <div>
            <div className="text-slate-400 font-medium">Vérification</div>
            <div className="font-mono font-bold text-emerald-700 tabular-nums">
              {publisher.calibrationClicks > 0 ? `${publisher.calibrationClicks} clics` : `${publisher.availabilitySlotsPerDay}/j`}
            </div>
          </div>
        </div>

        {/* Active Channels */}
        {publisher.channels.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {publisher.channels.slice(0, 3).map((ch, idx) => (
              <span
                key={`${ch.channel_type}-${idx}`}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[10px] font-semibold text-slate-700"
              >
                <Radio className="w-2.5 h-2.5 text-emerald-600 shrink-0" />
                <span>{formatChannelTypeLabel(ch.channel_type)}</span>
                <span className="font-mono text-slate-400">({ch.declared_reach.toLocaleString(locale)})</span>
              </span>
            ))}
            {publisher.channels.length > 3 && (
              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[10px] font-semibold text-slate-600">
                +{publisher.channels.length - 3}
              </span>
            )}
          </div>
        )}

        {/* Criteria Tags (Languages + Categories + Interests) */}
        {(languageLabels.length > 0 || uniqueCriteria.length > 0) && (
          <div className="flex flex-wrap gap-1">
            {languageLabels.slice(0, 2).map((lang) => (
              <span
                key={lang}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-semibold"
              >
                <Languages className="w-2.5 h-2.5 text-slate-500" />
                {lang}
              </span>
            ))}
            {uniqueCriteria.slice(0, 3).map((crit) => (
              <span
                key={crit}
                className="px-2 py-0.5 rounded-md bg-emerald-50/70 border border-emerald-200/70 text-emerald-900 text-[10px] font-semibold"
              >
                {crit}
              </span>
            ))}
            {uniqueCriteria.length > 3 && (
              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 text-[10px] font-semibold">
                +{uniqueCriteria.length - 3} critères
              </span>
            )}
          </div>
        )}
      </div>

      {/* Footer Rates & CTA */}
      <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 w-full">
        <div className="text-xs">
          <div className="font-mono font-extrabold tabular-nums text-slate-900">
            {formatMoney(effectiveCpc, publisher.currency)}{' '}
            <span className="text-[11px] font-sans font-normal text-slate-500">/ clic</span>
          </div>
          {effectiveForfait > 0 && (
            <div className="text-[10px] font-mono text-slate-500 tabular-nums">
              Forfait : {formatMoney(effectiveForfait, publisher.currency)}
            </div>
          )}
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 group-hover:translate-x-0.5 transition-transform">
          Voir fiche &amp; critères →
        </span>
      </div>
    </button>
  );
}

interface PublisherDetailModalProps {
  publisher: MarketplacePublisher | null;
  onClose: () => void;
  ctaLabel?: string;
  onAction?: (publisher: MarketplacePublisher) => void;
  directDealLabel?: string;
  onDirectDealAction?: (publisher: MarketplacePublisher) => void;
}

export function PublisherDetailModal({
  publisher,
  onClose,
  ctaLabel,
  onAction,
  directDealLabel,
  onDirectDealAction,
}: PublisherDetailModalProps) {
  if (!publisher) return null;

  const tierMeta = TIER_STYLE_MAP[publisher.publisherTier] || TIER_STYLE_MAP.standard;
  const effectiveCpc = publisher.effectiveRateCpcMinor ?? publisher.baseRateCpcMinor;
  const effectiveCpl = publisher.effectiveRateCplMinor ?? publisher.baseRateCplMinor;
  const effectiveCpa = publisher.effectiveRateCpaMinor ?? publisher.baseRateCpaMinor;
  const effectiveForfait = publisher.effectiveRateForfaitMinor ?? publisher.baseRateForfaitMinor;

  const criteriaGroups: Array<{ title: string; items: string[] }> = [
    {
      title: 'Langues parlées',
      items: publisher.languages.map((l) => lookupLabel(LANGUAGE_CATALOG, l)),
    },
    {
      title: 'Thématiques & Catégories',
      items: publisher.categories.map((c) => lookupLabel(CONTENT_CATEGORY_CATALOG, c)),
    },
    {
      title: 'Centres d’intérêt audience',
      items: publisher.interests.map((i) => lookupLabel(INTEREST_CATALOG, i)),
    },
    {
      title: 'Tranches d’âge audience',
      items: publisher.ageBrackets.map((a) => lookupLabel(AGE_BRACKET_CATALOG, a)),
    },
    {
      title: 'Niveaux d’études',
      items: publisher.educationLevels.map((e) => lookupLabel(EDUCATION_LEVEL_CATALOG, e)),
    },
    {
      title: 'Profils socio-professionnels',
      items: publisher.professions.map((p) => lookupLabel(PROFESSION_CATALOG, p)),
    },
    {
      title: 'Formats publicitaires acceptés',
      items: publisher.acceptedFormats.map((f) => lookupLabel(AD_FORMAT_CATALOG, f)),
    },
  ].filter((g) => g.items.length > 0);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white w-full sm:max-w-3xl max-h-[92vh] rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="p-5 sm:p-6 border-b border-slate-100 flex items-start justify-between gap-4 bg-slate-50/70">
          <div className="flex items-center gap-4 min-w-0">
            {publisher.avatarUrl ? (
              <img
                src={publisher.avatarUrl}
                alt={publisher.publicName}
                className={`w-16 h-16 rounded-2xl object-cover ring-2 ${tierMeta.ringCls} shrink-0 bg-white`}
              />
            ) : (
              <div
                className={`w-16 h-16 rounded-2xl bg-slate-900 text-white text-lg font-extrabold flex items-center justify-center ring-2 ${tierMeta.ringCls} shrink-0`}
              >
                {getInitials(publisher.publicName)}
              </div>
            )}

            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-extrabold text-slate-900 truncate">{publisher.publicName}</h2>
                {publisher.verificationStatus === 'verified' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                    <BadgeCheck className="w-3.5 h-3.5" />
                    Vérifié
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <PublisherTierBadge
                  tier={publisher.publisherTier}
                  label={publisher.publisherTierLabel}
                  pricePercent={publisher.tierPricePercent}
                />
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-slate-200 text-xs font-mono font-bold text-emerald-700">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  Confiance {publisher.trustScore}/100
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <Globe className="w-3.5 h-3.5 text-slate-400" />
                  {formatCountryName(publisher.countryCode)}
                  {publisher.region ? ` · ${publisher.region}` : ''}
                  {publisher.city ? ` · ${publisher.city}` : ''}
                  {publisher.district ? ` (${publisher.district})` : ''}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la fiche éditeur"
            className="w-9 h-9 rounded-full bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 text-xs">
          {publisher.bio && (
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                Présentation &amp; Ligne Éditoriale
              </div>
              <p className="text-sm text-slate-800 leading-relaxed">{publisher.bio}</p>
            </div>
          )}

          {/* Key Audience & Calibration Stats */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-2xl border border-slate-200 bg-white">
              <div className="text-[11px] text-slate-500 flex items-center gap-1">
                <Users className="w-3.5 h-3.5 text-emerald-600" />
                Audience déclarée
              </div>
              <div className="text-base font-extrabold font-mono tabular-nums text-slate-900 mt-1">
                {publisher.declaredAudienceSize.toLocaleString('fr-FR')}
              </div>
            </div>
            <div className="p-3.5 rounded-2xl border border-slate-200 bg-white">
              <div className="text-[11px] text-slate-500 flex items-center gap-1">
                <TrendingUp className="w-3.5 h-3.5 text-emerald-600" />
                Clics vérifiés
              </div>
              <div className="text-base font-extrabold font-mono tabular-nums text-emerald-700 mt-1">
                {publisher.calibrationClicks.toLocaleString('fr-FR')} clics
              </div>
            </div>
            <div className="p-3.5 rounded-2xl border border-slate-200 bg-white">
              <div className="text-[11px] text-slate-500 flex items-center gap-1">
                <CalendarClock className="w-3.5 h-3.5 text-slate-500" />
                Créneaux / jour
              </div>
              <div className="text-base font-extrabold font-mono tabular-nums text-slate-900 mt-1">
                {publisher.availabilitySlotsPerDay} créneau(x)
              </div>
            </div>
            <div className="p-3.5 rounded-2xl border border-slate-200 bg-white">
              <div className="text-[11px] text-slate-500 flex items-center gap-1">
                <Award className="w-3.5 h-3.5 text-amber-600" />
                Disponibilité
              </div>
              <div className="text-sm font-bold font-mono text-slate-900 mt-1">
                {publisher.availabilityHours || '08:00-21:00'}
              </div>
            </div>
          </div>

          {/* Certified District Passport */}
          {publisher.certifiedDistrictBadges && publisher.certifiedDistrictBadges.length > 0 && (
            <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-2">
              <div className="text-xs font-extrabold text-amber-950 flex items-center gap-1.5">
                <Award className="w-4 h-4 text-amber-600" />
                Passeport d&apos;Audience Vivant — Quartiers Certifiés
              </div>
              <div className="flex flex-wrap gap-2">
                {publisher.certifiedDistrictBadges.map((b) => (
                  <span
                    key={b.badgeLabel}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white border border-amber-200 text-amber-900 text-[11px] font-bold"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{b.badgeLabel}</span>
                    <span className="font-mono text-emerald-700">
                      {b.sharePct}% ({b.interactionsCount} clics)
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Transparent Pricing Grid */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-emerald-600" />
                Grille Tarifaire Appliquée ({publisher.currency})
              </h3>
              {publisher.tierPricePercent !== 100 && (
                <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-lg">
                  Tarif ajusté {publisher.publisherTierLabel} : {publisher.tierPricePercent}% du barème
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: 'Par clic', eff: effectiveCpc, base: publisher.baseRateCpcMinor },
                { label: 'Par contact reçu', eff: effectiveCpl, base: publisher.baseRateCplMinor },
                { label: 'Par vente réalisée', eff: effectiveCpa, base: publisher.baseRateCpaMinor },
                { label: 'Forfait Statut', eff: effectiveForfait, base: publisher.baseRateForfaitMinor },
              ].map((item) => (
                <div key={item.label} className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                  <div className="text-[11px] text-slate-500">{item.label}</div>
                  <div className="text-sm font-extrabold font-mono tabular-nums text-slate-900 mt-0.5">
                    {formatMoney(item.eff, publisher.currency)}
                  </div>
                  {publisher.tierPricePercent !== 100 && item.base !== item.eff && (
                    <div className="text-[10px] font-mono text-slate-400 line-through">
                      Base : {formatMoney(item.base, publisher.currency)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Active Channels */}
          <div className="space-y-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Radio className="w-3.5 h-3.5 text-emerald-600" />
              Canaux de diffusion déclarés ({publisher.channels.length})
            </h3>
            {publisher.channels.length === 0 ? (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-500">
                Aucun canal détaillé renseigné pour le moment.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {publisher.channels.map((ch, idx) => (
                  <div
                    key={`${ch.channel_type}-${idx}`}
                    className="p-3 rounded-2xl border border-slate-200 bg-white flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 truncate">{ch.handle_or_name}</div>
                      <div className="text-[11px] text-slate-500">{formatChannelTypeLabel(ch.channel_type)}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono font-bold text-slate-900">
                        {ch.declared_reach.toLocaleString('fr-FR')}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {ch.verified_reach ? `${ch.verified_reach.toLocaleString('fr-FR')} vérifiés` : 'Portée'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {publisher.hasVerifiedWebsite && publisher.verifiedWebsiteDomains && publisher.verifiedWebsiteDomains.length > 0 && (
              <div className="mt-3 p-3.5 rounded-2xl bg-sky-50/70 border border-sky-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-sky-900">
                    <Globe className="w-3.5 h-3.5 text-sky-600" />
                    Sites Web vérifiés ({publisher.verifiedWebsiteDomains.length})
                  </span>
                  {publisher.webDirectDealAvailable && (
                    <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                      Direct Deal Express ouvert
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {publisher.verifiedWebsiteDomains.map((dom) => (
                    <span
                      key={dom}
                      className="px-2 py-0.5 rounded-md bg-white border border-sky-200 text-sky-900 font-mono text-[11px] font-semibold"
                    >
                      {dom}
                    </span>
                  ))}
                  {(publisher.webCategories || []).map((cat) => (
                    <span
                      key={cat}
                      className="px-2 py-0.5 rounded-md bg-sky-100/80 text-sky-800 text-[10px] font-semibold"
                    >
                      {lookupLabel(CONTENT_CATEGORY_CATALOG, cat)}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Detailed Criteria */}
          {criteriaGroups.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                Critères d’Audience &amp; Ciblage Éditeur
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {criteriaGroups.map((group) => (
                  <div key={group.title} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="text-[11px] font-bold text-slate-700">{group.title}</div>
                    <div className="flex flex-wrap gap-1.5">
                      {group.items.map((item) => (
                        <span
                          key={item}
                          className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-semibold text-slate-800"
                        >
                          {item}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Privacy & Escrow Notice */}
          <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200 text-emerald-900 flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <strong className="font-bold">Protection des données &amp; Paiement sécurisé WhatsAds :</strong> Les coordonnées privées
              (numéro personnel, e-mail, compte de retrait) ne sont jamais affichées dans le catalogue. Les campagnes
              sont attribuées et payées selon les résultats réellement constatés.
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 sm:p-5 border-t border-slate-100 bg-white flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            Fermer
          </button>
          {directDealLabel && onDirectDealAction && publisher.hasVerifiedWebsite && publisher.webDirectDealAvailable && (
            <button
              type="button"
              onClick={() => onDirectDealAction(publisher)}
              className="px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-xs"
            >
              {directDealLabel}
            </button>
          )}
          {ctaLabel && onAction && (
            <button
              type="button"
              onClick={() => onAction(publisher)}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs"
            >
              {ctaLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
