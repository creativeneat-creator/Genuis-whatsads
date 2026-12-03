import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Globe,
  MapPin,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { SmartFilterBar, matchesSmartQuery } from './SmartFilterBar.tsx';

interface PublisherCountryContactRow {
  countryCode: string;
  countryName: string;
  continent: string;
  prefix: string;
  pct: number;
  estimatedContacts: number;
  measuredClicks: number;
}

interface PublisherContinentContactRow {
  continent: string;
  pct: number;
  estimatedContacts: number;
  countries: string[];
}

interface PublisherContactRecord {
  publisherId: string;
  userId: string;
  publicName: string;
  fullName: string;
  avatarUrl: string | null;
  email: string;
  phone: string | null;
  countryCode: string;
  countryName: string;
  continent: string;
  region: string | null;
  city: string | null;
  district: string | null;
  trustScore: number;
  verificationStatus: string;
  kycStatus: string;
  audienceSource: string;
  calibrationClicks: number;
  calibratedAt: string | null;
  validatedClicks: number;
  totalContactsGlobal: number;
  whatsappContactsCount: number;
  contactPrefixes: string[];
  contactsByCountry: PublisherCountryContactRow[];
  contactsByContinent: PublisherContinentContactRow[];
  languages: string[];
  categories: string[];
  interests: string[];
  channels: Array<{
    id: string;
    channelType: string;
    handleOrName: string;
    declaredReach: number;
    verifiedReach: number | null;
    reachSource: string;
  }>;
}

interface AdminPublishersContactsPayload {
  publishers: PublisherContactRecord[];
  totals: {
    totalPublishers: number;
    totalWhatsappContacts: number;
    totalGlobalContacts: number;
    calibratedPublishers: number;
  };
}

const CHANNEL_LABELS: Record<string, string> = {
  whatsapp_status: 'Statut WhatsApp',
  whatsapp_channel: 'Chaîne WhatsApp',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  telegram: 'Telegram',
  facebook: 'Facebook',
  instagram: 'Instagram',
  web_partner: 'Site Web',
};

export function AdminPublisherContacts() {
  const [data, setData] = useState<AdminPublishersContactsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [continentFilter, setContinentFilter] = useState('ALL');
  const [calibrationFilter, setCalibrationFilter] = useState<'all' | 'calibrated' | 'uncalibrated'>('all');
  const [selectedPublisher, setSelectedPublisher] = useState<PublisherContactRecord | null>(null);

  const loadContacts = useCallback(() => {
    setLoading(true);
    apiRequest<AdminPublishersContactsPayload>('/api/v1/admin/publishers-contacts')
      .then((res) => setData(res))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadContacts();
  }, [loadContacts]);

  const continents = useMemo(() => {
    const set = new Set<string>();
    for (const p of data?.publishers || []) {
      set.add(p.continent);
      for (const c of p.contactsByContinent) {
        set.add(c.continent);
      }
    }
    return Array.from(set).sort();
  }, [data]);

  const filteredPublishers = useMemo(() => {
    return (data?.publishers || []).filter((p) => {
      if (calibrationFilter === 'calibrated' && !p.calibratedAt) return false;
      if (calibrationFilter === 'uncalibrated' && p.calibratedAt) return false;
      if (
        continentFilter !== 'ALL' &&
        p.continent !== continentFilter &&
        !p.contactsByContinent.some((c) => c.continent === continentFilter)
      ) {
        return false;
      }
      return matchesSmartQuery(
        search,
        p.publicName,
        p.fullName,
        p.city,
        p.region,
        p.countryName,
        p.contactPrefixes.join(' '),
        p.contactsByCountry.map((c) => `${c.countryName} ${c.countryCode} ${c.prefix}`).join(' ')
      );
    });
  }, [data, search, continentFilter, calibrationFilter]);

  return (
    <div className="space-y-4">
      {/* Header & KPI Strip */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <Users className="w-5 h-5 text-emerald-600" />
              Contacts Éditeurs &amp; Répartition WhatsApp
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Vue administrateur consolidée des contacts réels WhatsApp et audiences par pays, région, continent et ville.
            </p>
          </div>
          <button
            type="button"
            onClick={loadContacts}
            className="min-h-[40px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualiser
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 bg-slate-50/60 dark:bg-slate-900/90">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Éditeurs inscrits</div>
            <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
              {data?.totals.totalPublishers ?? 0}
            </div>
          </div>
          <div className="border border-emerald-200 dark:border-emerald-700/50 rounded-xl p-3.5 bg-emerald-50/50 dark:bg-emerald-950/50">
            <div className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">Contacts WhatsApp réels</div>
            <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-300 mt-1">
              {(data?.totals.totalWhatsappContacts ?? 0).toLocaleString('fr-FR')}
            </div>
          </div>
          <div className="border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 bg-slate-50/60 dark:bg-slate-900/90">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Audience Globale (tous canaux)</div>
            <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
              {(data?.totals.totalGlobalContacts ?? 0).toLocaleString('fr-FR')}
            </div>
          </div>
          <div className="border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 bg-slate-50/60 dark:bg-slate-900/90">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Éditeurs calibrés WhatsApp</div>
            <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
              {data?.totals.calibratedPublishers ?? 0}
              <span className="text-xs font-normal text-slate-500 dark:text-slate-400 ml-1">
                / {data?.totals.totalPublishers ?? 0}
              </span>
            </div>
          </div>
        </div>

        <SmartFilterBar
          query={search}
          onQueryChange={setSearch}
          placeholder="Rechercher éditeur, ville, pays, indicatif (+229, Cotonou...)"
          facets={[
            {
              id: 'continent',
              label: 'Continent',
              value: continentFilter,
              onChange: setContinentFilter,
              options: [
                { value: 'ALL', label: 'Tous continents / zones' },
                ...continents.map((c) => ({ value: c, label: c })),
              ],
            },
            {
              id: 'calibration',
              label: 'Calibrage',
              value: calibrationFilter,
              onChange: (val) => setCalibrationFilter(val as 'all' | 'calibrated' | 'uncalibrated'),
              options: [
                { value: 'all', label: 'Tous statuts de calibrage' },
                { value: 'calibrated', label: 'Calibrés (mesure réelle WhatsApp)' },
                { value: 'uncalibrated', label: 'Déclaratifs uniquement' },
              ],
            },
          ]}
          totalCount={data?.publishers.length ?? 0}
          filteredCount={filteredPublishers.length}
          unitLabel="éditeur(s)"
          onReset={() => {
            setSearch('');
            setContinentFilter('ALL');
            setCalibrationFilter('all');
          }}
        />
      </div>

      {/* Publisher Cards Grid */}
      {filteredPublishers.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
          {loading ? 'Chargement des éditeurs et de leurs audiences...' : 'Aucun éditeur ne correspond à ces critères.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredPublishers.map((pub) => {
            const initials =
              pub.publicName
                .split(/\s+/)
                .slice(0, 2)
                .map((p) => p[0]?.toUpperCase() || '')
                .join('') || 'ED';
            return (
              <div
                key={pub.publisherId}
                className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col justify-between gap-4 hover:border-emerald-300 transition-colors"
              >
                <div className="space-y-3">
                  {/* Top identity row */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-center gap-3 min-w-0">
                      {pub.avatarUrl ? (
                        <img
                          src={pub.avatarUrl}
                          alt={pub.publicName}
                          className="w-11 h-11 rounded-xl object-cover border border-slate-200 shrink-0"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center justify-center shrink-0">
                          {initials}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 truncate">{pub.publicName}</div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {pub.countryName} · {pub.region || '-'} {pub.city ? `· ${pub.city}` : ''}
                        </div>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 font-mono text-[11px] font-bold tabular-nums shrink-0">
                      {pub.trustScore}/100
                    </span>
                  </div>

                  {/* Highlighted WhatsApp & Global Contacts Metrics */}
                  <div className="grid grid-cols-2 gap-2.5 bg-slate-50 border border-slate-100 rounded-xl p-3">
                    <div>
                      <div className="text-[10px] font-semibold text-emerald-700 flex items-center gap-1">
                        <MessageCircle className="w-3 h-3" /> Contacts WhatsApp
                      </div>
                      <div className="text-base font-extrabold font-mono tabular-nums text-slate-900 mt-0.5">
                        {pub.whatsappContactsCount.toLocaleString('fr-FR')}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-semibold text-slate-500">Global tous canaux</div>
                      <div className="text-base font-extrabold font-mono tabular-nums text-slate-900 mt-0.5">
                        {pub.totalContactsGlobal.toLocaleString('fr-FR')}
                      </div>
                    </div>
                  </div>

                  {/* Top Countries & Status */}
                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-500">
                        {pub.calibratedAt ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Calibré ({pub.calibrationClicks} clics)
                          </span>
                        ) : (
                          <span>Déclaratif · {pub.validatedClicks} clics trackés</span>
                        )}
                      </span>
                      <span className="font-mono text-slate-500">
                        {pub.contactsByCountry.length} pays
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {pub.contactsByCountry.slice(0, 4).map((c) => (
                        <span
                          key={c.countryCode}
                          className="text-[11px] font-mono bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md tabular-nums"
                        >
                          {c.countryCode} {c.prefix} · {c.pct}%
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedPublisher(pub)}
                  className="w-full min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <Globe className="w-4 h-4" />
                  Contacts détaillés ({pub.whatsappContactsCount.toLocaleString('fr-FR')})
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Responsive Detail Modal (Bottom-Sheet on Mobile < sm, Centered Dialog >= sm) */}
      {selectedPublisher && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pub-contacts-modal-title"
        >
          <div className="bg-white w-full sm:max-w-2xl rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 max-h-[90vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto mb-2 sm:hidden" />
                <h3 id="pub-contacts-modal-title" className="font-display text-base font-extrabold text-slate-900 truncate">
                  Audience &amp; Contacts — {selectedPublisher.publicName}
                </h3>
                <p className="text-xs text-slate-500 truncate mt-0.5">
                  {selectedPublisher.continent} · {selectedPublisher.countryName} · {selectedPublisher.region || '-'}
                  {selectedPublisher.city ? ` · ${selectedPublisher.city}` : ''}
                  {selectedPublisher.district ? ` · ${selectedPublisher.district}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPublisher(null)}
                aria-label="Fermer le modal contacts"
                className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="p-5 overflow-y-auto space-y-5 text-xs">
              {/* Summary Row */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="border border-emerald-200 dark:border-emerald-700/50 bg-emerald-50/50 dark:bg-emerald-950/50 rounded-xl p-3">
                  <div className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">Contacts WhatsApp</div>
                  <div className="text-lg font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-300 mt-0.5">
                    {selectedPublisher.whatsappContactsCount.toLocaleString('fr-FR')}
                  </div>
                </div>
                <div className="border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/90 rounded-xl p-3">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Global tous canaux</div>
                  <div className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                    {selectedPublisher.totalContactsGlobal.toLocaleString('fr-FR')}
                  </div>
                </div>
                <div className="border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/90 rounded-xl p-3">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Clics Tracking</div>
                  <div className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                    {selectedPublisher.validatedClicks.toLocaleString('fr-FR')}
                  </div>
                </div>
                <div className="border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/90 rounded-xl p-3">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Clics Calibrage</div>
                  <div className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                    {selectedPublisher.calibrationClicks.toLocaleString('fr-FR')}
                  </div>
                </div>
              </div>

              {/* Contacts by Continent */}
              <div className="space-y-2">
                <div className="font-bold text-slate-900 flex items-center gap-1.5">
                  <Globe className="w-4 h-4 text-emerald-600" />
                  Répartition par Continent / Zone géographique
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {selectedPublisher.contactsByContinent.map((cont) => (
                    <div key={cont.continent} className="border border-slate-200 rounded-xl p-3 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">{cont.continent}</span>
                        <span className="font-mono font-bold tabular-nums text-emerald-700">
                          {cont.estimatedContacts.toLocaleString('fr-FR')} ({Math.round(cont.pct)}%)
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-emerald-600 rounded-full" style={{ width: `${Math.min(100, Math.max(4, cont.pct))}%` }} />
                      </div>
                      <div className="text-[11px] text-slate-500">Pays : {cont.countries.join(', ')}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Contacts by Country & Indicatif */}
              <div className="space-y-2">
                <div className="font-bold text-slate-900 flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-emerald-600" />
                  Répartition par Pays, Indicatifs &amp; Mesures Réelles
                </div>
                <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
                  {selectedPublisher.contactsByCountry.map((c) => (
                    <div key={c.countryCode} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900">
                          {c.countryName} ({c.countryCode}) · <span className="font-mono text-emerald-700">{c.prefix}</span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {c.continent} · Mesuré sur liens : {c.measuredClicks} clic(s)
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <div className="w-24 h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div className="h-full bg-emerald-600 rounded-full" style={{ width: `${Math.min(100, Math.max(4, c.pct))}%` }} />
                        </div>
                        <div className="text-right font-mono tabular-nums min-w-[92px]">
                          <div className="font-bold text-slate-900">{c.estimatedContacts.toLocaleString('fr-FR')}</div>
                          <div className="text-[10px] text-slate-500">{c.pct}%</div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Local Anchor, Channels & Audience Attributes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="border border-slate-200 rounded-xl p-3.5 space-y-2">
                  <div className="font-bold text-slate-900">Localisation &amp; Critères éditeur</div>
                  <div className="space-y-1 text-slate-600">
                    <div><strong className="text-slate-800">Région :</strong> {selectedPublisher.region || 'Non renseignée'}</div>
                    <div><strong className="text-slate-800">Ville :</strong> {selectedPublisher.city || 'Non renseignée'}</div>
                    <div><strong className="text-slate-800">Quartier :</strong> {selectedPublisher.district || 'Non renseigné'}</div>
                    <div><strong className="text-slate-800">Indicatifs :</strong> {selectedPublisher.contactPrefixes.join(', ')}</div>
                    <div><strong className="text-slate-800">Langues :</strong> {selectedPublisher.languages.join(', ') || 'fr'}</div>
                    <div><strong className="text-slate-800">Centres d'intérêt :</strong> {selectedPublisher.interests.join(', ') || 'Général'}</div>
                  </div>
                </div>

                <div className="border border-slate-200 rounded-xl p-3.5 space-y-2">
                  <div className="font-bold text-slate-900">Canaux connectés ({selectedPublisher.channels.length})</div>
                  {selectedPublisher.channels.length === 0 ? (
                    <p className="text-slate-400">Aucun canal secondaire déclaré.</p>
                  ) : (
                    <div className="space-y-2">
                      {selectedPublisher.channels.map((ch) => (
                        <div key={ch.id} className="flex items-center justify-between gap-2 bg-slate-50 rounded-lg p-2">
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate">
                              {CHANNEL_LABELS[ch.channelType] || ch.channelType}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">{ch.handleOrName}</div>
                          </div>
                          <div className="font-mono font-bold tabular-nums text-emerald-700 shrink-0">
                            {(ch.verifiedReach ?? ch.declaredReach).toLocaleString('fr-FR')}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-start gap-2.5 text-[11px] text-slate-600">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>
                  Conformité &amp; confidentialité WhatsAds : les volumes de contacts WhatsApp, indicatifs et statistiques pays/région/ville sont consolidés sans exposer de numéros privés individuels du répertoire de l'éditeur.
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
