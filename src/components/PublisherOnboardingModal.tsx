import { useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import {
  AD_FORMAT_CATALOG,
  AGE_BRACKET_CATALOG,
  AVAILABILITY_HOURS_CATALOG,
  CHANNEL_TYPE_CATALOG,
  CONTENT_CATEGORY_CATALOG,
  OTHER_COUNTRIES,
  PRIORITY_COUNTRIES,
  EDUCATION_LEVEL_CATALOG,
  INTEREST_CATALOG,
  LANGUAGE_CATALOG,
  PROFESSION_CATALOG,
  REFUSED_CATEGORY_CATALOG,
  getDefaultPrefixForCountry,
} from '../lib/targetingCatalog.ts';
import { LocalContactPrefixAnalyzer } from './AudienceCalibrationWidgets.tsx';
import { getCulturalPersonaForCountry } from '../lib/culturalLocalization.ts';

export interface PublisherCriteriaDraft {
  publicName: string;
  countryCode: string;
  region: string;
  city: string;
  district: string;
  contactCountryPrefixes: string[];
  audienceCountryWeights: Record<string, number>;
  languages: string[];
  categories: string[];
  interests: string[];
  ageBrackets: string[];
  educationLevels: string[];
  professions: string[];
  acceptedFormats: string[];
  refusedCategories: string[];
  availabilityHours: string;
  availabilitySlotsPerDay: number;
  declaredAudienceSize: number;
  bio: string;
  initialChannels: Array<{ channelType: string; handleOrName: string; declaredReach: number }>;
}

interface PublisherOnboardingModalProps {
  isOpen: boolean;
  canDismiss: boolean;
  initialValues: PublisherCriteriaDraft;
  existingChannelsCount: number;
  onClose: () => void;
  onSave: (draft: PublisherCriteriaDraft) => void;
}

function toggleItem(list: string[], val: string): string[] {
  return list.includes(val) ? list.filter((x) => x !== val) : [...list, val];
}

export function PublisherOnboardingModal({
  isOpen,
  canDismiss,
  initialValues,
  existingChannelsCount,
  onClose,
  onSave,
}: PublisherOnboardingModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [draft, setDraft] = useState<PublisherCriteriaDraft>(initialValues);
  const [chType, setChType] = useState('whatsapp_status');
  const [chName, setChName] = useState('');
  const [chReach, setChReach] = useState(500);
  const [formErr, setFormErr] = useState<string | null>(null);

  if (!isOpen) return null;

  const addDraftChannel = () => {
    if (!chName.trim()) {
      setFormErr('Saisissez le nom ou identifiant de votre canal avant de l’ajouter.');
      return;
    }
    setFormErr(null);
    setDraft((prev) => ({
      ...prev,
      initialChannels: [
        ...prev.initialChannels,
        { channelType: chType, handleOrName: chName.trim(), declaredReach: Math.max(0, chReach) },
      ],
      declaredAudienceSize: Math.max(prev.declaredAudienceSize, chReach),
    }));
    setChName('');
  };

  const handleNext = () => {
    setFormErr(null);
    if (step === 1) {
      if (!draft.city.trim()) {
        setFormErr('Renseignez votre ville principale pour l’attribution locale des annonces.');
        return;
      }
      if (draft.contactCountryPrefixes.length === 0) {
        setFormErr('Sélectionnez au moins un préfixe téléphonique de vos contacts.');
        return;
      }
      if (existingChannelsCount === 0 && draft.initialChannels.length === 0) {
        setFormErr('Déclarez au moins un canal de diffusion (Statut WhatsApp, Chaîne, Facebook, etc.).');
        return;
      }
      setStep(2);
      return;
    }
    if (step === 2) {
      if (draft.languages.length === 0) {
        setFormErr('Sélectionnez au moins une langue.');
        return;
      }
      setStep(3);
    }
  };

  const handleFinish = () => {
    setFormErr(null);
    if (draft.categories.length === 0 && draft.interests.length === 0) {
      setFormErr('Sélectionnez au moins une catégorie de contenu ou un centre d’intérêt.');
      return;
    }
    onSave(draft);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-2xl rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
              Questionnaire Éditeur · Étape {step}/3
            </div>
            <h3 className="text-base font-extrabold text-slate-900">
              Décrivez votre public pour recevoir les bonnes annonces
            </h3>
          </div>
          {canDismiss && (
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-white border border-slate-200 text-slate-600 flex items-center justify-center shrink-0"
              aria-label="Fermer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Progress Bar */}
        <div className="grid grid-cols-3 gap-1 px-5 pt-3 bg-white">
          {[1, 2, 3].map((s) => (
            <div
              key={s}
              className={`h-1.5 rounded-full transition-colors ${step >= s ? 'bg-emerald-600' : 'bg-slate-200'}`}
            />
          ))}
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {formErr && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
              {formErr}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Nom public éditeur</label>
                  <input
                    type="text"
                    value={draft.publicName}
                    onChange={(e) => setDraft({ ...draft, publicName: e.target.value })}
                    placeholder={`Ex: ${getCulturalPersonaForCountry(draft.countryCode).channelTitleExample}`}
                    className="w-full h-11 text-sm border border-slate-300 rounded-xl px-3"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Pays principal du compte</label>
                  <select
                    value={draft.countryCode}
                    onChange={(e) => {
                      const nextCode = e.target.value;
                      const defPrefix = getDefaultPrefixForCountry(nextCode);
                      setDraft((prev) => ({
                        ...prev,
                        countryCode: nextCode,
                        contactCountryPrefixes: prev.contactCountryPrefixes.includes(defPrefix)
                          ? prev.contactCountryPrefixes
                          : [defPrefix, ...prev.contactCountryPrefixes],
                      }));
                    }}
                    className="w-full h-11 text-sm border border-slate-300 rounded-xl px-3 bg-white"
                  >
                    <optgroup label="Marchés principaux">
                      {PRIORITY_COUNTRIES.map((c) => (
                        <option key={c.countryCode} value={c.countryCode}>
                          {c.countryName} ({c.prefix})
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Tous les autres pays (A–Z)">
                      {OTHER_COUNTRIES.map((c) => (
                        <option key={c.countryCode} value={c.countryCode}>
                          {c.countryName} ({c.prefix})
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Région / Département</label>
                  <input
                    type="text"
                    value={draft.region}
                    onChange={(e) => setDraft({ ...draft, region: e.target.value })}
                    placeholder="Ex: Littoral, Lagunes..."
                    className="w-full h-11 text-sm border border-slate-300 rounded-xl px-3"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Ville principale *</label>
                  <input
                    type="text"
                    value={draft.city}
                    onChange={(e) => setDraft({ ...draft, city: e.target.value })}
                    placeholder={`Ex: ${getCulturalPersonaForCountry(draft.countryCode).flagshipCity}`}
                    className="w-full h-11 text-sm border border-slate-300 rounded-xl px-3"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">Quartier / Commune</label>
                  <input
                    type="text"
                    value={draft.district}
                    onChange={(e) => setDraft({ ...draft, district: e.target.value })}
                    placeholder="Ex: Akpakpa, Fidjrossè, Cocody..."
                    className="w-full h-11 text-sm border border-slate-300 rounded-xl px-3"
                  />
                </div>
              </div>

              {/* Phone prefixes & weighted % distribution + 100% local contact analyzer */}
              <LocalContactPrefixAnalyzer
                primaryCountryCode={draft.countryCode}
                contactCountryPrefixes={draft.contactCountryPrefixes}
                audienceCountryWeights={draft.audienceCountryWeights}
                compact
                onChange={(nextPrefixes, nextWeights) =>
                  setDraft((prev) => ({
                    ...prev,
                    contactCountryPrefixes: nextPrefixes,
                    audienceCountryWeights: nextWeights,
                  }))
                }
              />

              {/* Declare Channels */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      Déclarer vos canaux de diffusion {existingChannelsCount === 0 ? '*' : ''}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {existingChannelsCount > 0
                        ? `${existingChannelsCount} canal(aux) déjà enregistré(s). Vous pouvez en ajouter d’autres.`
                        : 'Ajoutez au moins un canal pour recevoir des campagnes.'}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <select
                    value={chType}
                    onChange={(e) => setChType(e.target.value)}
                    className="sm:col-span-4 h-10 text-xs border border-slate-300 rounded-xl px-2.5 bg-white"
                  >
                    {CHANNEL_TYPE_CATALOG.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={chName}
                    onChange={(e) => setChName(e.target.value)}
                    placeholder="Nom du compte ou chaîne (ex: Statut Pro)"
                    className="sm:col-span-4 h-10 text-xs border border-slate-300 rounded-xl px-2.5 bg-white"
                  />
                  <input
                    type="number"
                    min={0}
                    value={chReach}
                    onChange={(e) => setChReach(Number(e.target.value))}
                    placeholder="Audience"
                    className="sm:col-span-2 h-10 text-xs font-mono border border-slate-300 rounded-xl px-2.5 bg-white"
                  />
                  <button
                    type="button"
                    onClick={addDraftChannel}
                    className="sm:col-span-2 h-10 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Ajouter
                  </button>
                </div>

                {draft.initialChannels.length > 0 && (
                  <div className="space-y-1.5">
                    {draft.initialChannels.map((c, idx) => (
                      <div
                        key={`${c.channelType}_${idx}`}
                        className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-bold text-slate-900">{c.handleOrName}</span>
                          <span className="text-slate-500"> · {CHANNEL_TYPE_CATALOG.find((ct) => ct.value === c.channelType)?.label || c.channelType.replace(/_/g, ' ')} · {c.declaredReach} vues/abonnés</span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              initialChannels: prev.initialChannels.filter((_, i) => i !== idx),
                            }))
                          }
                          className="text-slate-400 hover:text-rose-600 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              {/* Languages */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-800">Langues parlées &amp; comprises par votre audience *</label>
                <div className="max-h-44 overflow-y-auto flex flex-wrap gap-1.5 p-1.5 bg-slate-50 border border-slate-200 rounded-xl">
                  {LANGUAGE_CATALOG.map((opt) => {
                    const active = draft.languages.includes(opt.value);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, languages: toggleItem(prev.languages, opt.value) }))}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                          active ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-slate-200 text-slate-700 hover:border-emerald-300'
                        }`}
                      >
                        {opt.label} <span className="opacity-70 text-[10px]">({opt.nativeName})</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Age brackets */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-800">Tranches d’âge majoritaires de votre audience</label>
                <div className="flex flex-wrap gap-1.5">
                  {AGE_BRACKET_CATALOG.map((opt) => {
                    const active = draft.ageBrackets.includes(opt.value);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, ageBrackets: toggleItem(prev.ageBrackets, opt.value) }))}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                          active ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-slate-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Education levels */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-800">Niveaux d’études dominants</label>
                <div className="flex flex-wrap gap-1.5">
                  {EDUCATION_LEVEL_CATALOG.map((opt) => {
                    const active = draft.educationLevels.includes(opt.value);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({ ...prev, educationLevels: toggleItem(prev.educationLevels, opt.value) }))
                        }
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                          active ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-slate-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Professions */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-800">Professions / Profils socio-professionnels</label>
                <div className="flex flex-wrap gap-1.5">
                  {PROFESSION_CATALOG.map((opt) => {
                    const active = draft.professions.includes(opt.value);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, professions: toggleItem(prev.professions, opt.value) }))}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                          active ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-slate-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Legal compliance notice on ethnicity / religion */}
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex items-start gap-2.5 text-xs text-slate-700">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-slate-900">Conformité anti-discrimination :</span> les critères
                  d’origine ethnique et de religion sont légalement bloqués dans le ciblage publicitaire. Utilisez les
                  <strong> langues parlées</strong>, les <strong>préfixes pays</strong> et les{' '}
                  <strong>centres d’intérêt</strong> pour qualifier fidèlement votre audience.
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              {/* Content Categories */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-800">Catégories de contenu publiées *</label>
                <div className="flex flex-wrap gap-1.5">
                  {CONTENT_CATEGORY_CATALOG.map((opt) => {
                    const active = draft.categories.includes(opt.value);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, categories: toggleItem(prev.categories, opt.value) }))}
                        className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border ${
                          active ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-slate-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Selectable Interests List */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-800">
                  Centres d’intérêt de votre audience (sélection multiple) *
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {INTEREST_CATALOG.map((opt) => {
                    const active = draft.interests.includes(opt.value);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, interests: toggleItem(prev.interests, opt.value) }))}
                        className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border ${
                          active ? 'bg-slate-900 border-slate-900 text-white' : 'bg-slate-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Accepted formats & refused sectors */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-800">Formats publicitaires acceptés</label>
                  <div className="flex flex-wrap gap-1.5">
                    {AD_FORMAT_CATALOG.map((opt) => {
                      const active = draft.acceptedFormats.includes(opt.value);
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({ ...prev, acceptedFormats: toggleItem(prev.acceptedFormats, opt.value) }))
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                            active ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-slate-50 border-slate-200 text-slate-700'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-800">Secteurs refusés (préférences)</label>
                  <div className="flex flex-wrap gap-1.5">
                    {REFUSED_CATEGORY_CATALOG.map((opt) => {
                      const active = draft.refusedCategories.includes(opt.value);
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              refusedCategories: toggleItem(prev.refusedCategories, opt.value),
                            }))
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                            active ? 'bg-rose-600 border-rose-600 text-white' : 'bg-slate-50 border-slate-200 text-slate-700'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Availability & optional audience */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Horaires de disponibilité</label>
                  <select
                    value={draft.availabilityHours}
                    onChange={(e) => setDraft({ ...draft, availabilityHours: e.target.value })}
                    className="w-full h-11 text-xs border border-slate-300 rounded-xl px-2.5 bg-white"
                  >
                    {AVAILABILITY_HOURS_CATALOG.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Créneaux / jour (max 20)</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={draft.availabilitySlotsPerDay}
                    onChange={(e) => setDraft({ ...draft, availabilitySlotsPerDay: Math.max(1, Math.min(20, Number(e.target.value))) })}
                    className="w-full h-11 text-sm font-mono border border-slate-300 rounded-xl px-3"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Audience facultative</label>
                  <input
                    type="number"
                    min={0}
                    value={draft.declaredAudienceSize}
                    onChange={(e) => setDraft({ ...draft, declaredAudienceSize: Math.max(0, Number(e.target.value)) })}
                    className="w-full h-11 text-sm font-mono border border-slate-300 rounded-xl px-3"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
              className="h-11 px-4 rounded-xl bg-white border border-slate-300 text-xs font-bold text-slate-800 inline-flex items-center gap-1"
            >
              <ChevronLeft className="w-4 h-4" />
              Précédent
            </button>
          ) : (
            <span className="text-[11px] text-slate-500">Vos préférences sont prises en compte automatiquement</span>
          )}

          {step < 3 ? (
            <button
              type="button"
              onClick={handleNext}
              className="h-11 px-5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              Suivant
              <ChevronRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinish}
              className="h-11 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              Valider mes critères
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
