import { useEffect, useState } from 'react';
import { Plus, ShieldCheck, Trash2, AlertCircle } from 'lucide-react';
import type { TargetingCondition, TargetingGroup, TargetingOperator } from '../types/whatsads.ts';
import { apiRequest } from '../lib/api.ts';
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
  type CatalogOption,
} from '../lib/targetingCatalog.ts';

interface TargetingBuilderProps {
  countryCode: string;
  value: TargetingGroup;
  onChange: (next: TargetingGroup) => void;
}

const ALLOWED_FIELDS: Array<{ value: TargetingCondition['field']; label: string; placeholder: string }> = [
  { value: 'country', label: 'Pays cible', placeholder: 'Ex: BJ, TG, CI, SN' },
  { value: 'contact_prefix', label: 'Préfixes contacts téléphone', placeholder: 'Ex: +229, +228, +225' },
  { value: 'city', label: 'Ville / Commune', placeholder: 'Ex: Cotonou, Abidjan, Dakar' },
  { value: 'district', label: 'Quartier (si disponible)', placeholder: 'Ex: Akpakpa, Cocody' },
  { value: 'channel', label: 'Canal de diffusion', placeholder: 'Ex: whatsapp_status, facebook' },
  { value: 'format', label: 'Format publicitaire', placeholder: 'Ex: story_status, video, image' },
  { value: 'language', label: 'Langue parlée', placeholder: 'Ex: fr, en, fon, yoruba' },
  { value: 'interest', label: "Centres d'intérêt & Catégories", placeholder: 'Ex: e-commerce, tech, mode, commerce' },
  { value: 'age_bracket', label: "Tranche d'âge légale", placeholder: 'Ex: 18-24, 25-34, 35-44' },
  { value: 'education_level', label: "Niveau d'études déclaré", placeholder: 'Ex: universitaire, lycee' },
  { value: 'profession_family', label: 'Profession audience', placeholder: 'Ex: commercant, etudiant, entrepreneur' },
  { value: 'gender', label: 'Genre déclaré (si autorisé)', placeholder: 'Ex: femme, homme' },
];

function getPresetOptionsForField(field: TargetingCondition['field']): CatalogOption[] {
  switch (field) {
    case 'country':
      return COUNTRY_PREFIX_CATALOG.map((c) => ({ value: c.countryCode, label: `${c.countryCode} · ${c.countryName}` }));
    case 'contact_prefix':
      return COUNTRY_PREFIX_CATALOG.map((c) => ({ value: c.prefix, label: c.label }));
    case 'channel':
      return CHANNEL_TYPE_CATALOG;
    case 'format':
      return AD_FORMAT_CATALOG;
    case 'language':
      return LANGUAGE_CATALOG;
    case 'interest':
      return [
        ...INTEREST_CATALOG,
        ...CONTENT_CATEGORY_CATALOG.filter((c) => !INTEREST_CATALOG.some((i) => i.value === c.value)),
      ];
    case 'age_bracket':
      return AGE_BRACKET_CATALOG;
    case 'education_level':
      return EDUCATION_LEVEL_CATALOG;
    case 'profession_family':
      return PROFESSION_CATALOG;
    case 'gender':
      return [
        { value: 'femme', label: 'Femme' },
        { value: 'homme', label: 'Homme' },
      ];
    default:
      return [];
  }
}

export function TargetingBuilder({ countryCode, value, onChange }: TargetingBuilderProps) {
  const [validation, setValidation] = useState<{
    valid: boolean;
    errors: string[];
    warnings: string[];
    naturalLanguageSummary: string;
    estimatedAudience: number;
    matchedPublishersCount?: number;
    privacyThresholdMet: boolean;
    privacyMinAudience: number;
  } | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      apiRequest<typeof validation>('/api/v1/campaigns/targeting/validate', {
        method: 'POST',
        body: { countryCode, targeting: value },
      })
        .then((res) => setValidation(res))
        .catch(() => {});
    }, 250);
    return () => clearTimeout(timer);
  }, [countryCode, value]);

  const addCondition = () => {
    const newCond: TargetingCondition = {
      id: `cond_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      field: 'city',
      operator: 'in',
      values: ['Cotonou'],
    };
    onChange({
      ...value,
      conditions: [...value.conditions, newCond],
    });
  };

  const updateCondition = (id: string, patch: Partial<TargetingCondition>) => {
    onChange({
      ...value,
      conditions: value.conditions.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    });
  };

  const togglePresetValue = (cond: TargetingCondition, val: string) => {
    const lower = val.toLowerCase();
    const exists = cond.values.some((v) => v.toLowerCase() === lower);
    const nextValues = exists
      ? cond.values.filter((v) => v.toLowerCase() !== lower)
      : [...cond.values, val];
    updateCondition(cond.id, { values: nextValues });
  };

  const removeCondition = (id: string) => {
    onChange({
      ...value,
      conditions: value.conditions.filter((c) => c.id !== id),
    });
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold text-slate-900">Qui doit voir votre publicité ?</h4>
          <p className="text-xs text-slate-500">
            Choisissez les pays, villes, langues, âges ou centres d’intérêt de vos futurs clients.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label className="text-xs font-medium text-slate-600">Règle :</label>
          <select
            value={value.logic}
            onChange={(e) => onChange({ ...value, logic: e.target.value as TargetingOperator })}
            className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white text-slate-900"
          >
            <option value="AND">Tous ces critères (ET)</option>
            <option value="OR">Au moins un critère (OU)</option>
            <option value="NOT">Exclure ces personnes</option>
          </select>
          <button
            type="button"
            onClick={addCondition}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Ajouter critère
          </button>
        </div>
      </div>

      {value.conditions.length === 0 ? (
        <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-3">
          Aucun filtre restrictif ajouté : la campagne ciblera l’audience générale conforme du pays {countryCode}.
        </p>
      ) : (
        <div className="space-y-2.5">
          {value.conditions.map((cond) => {
            const meta = ALLOWED_FIELDS.find((f) => f.value === cond.field);
            const presets = getPresetOptionsForField(cond.field);
            return (
              <div key={cond.id} className="bg-slate-50 p-2.5 rounded-lg border border-slate-200 space-y-2">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                  <select
                    value={cond.field}
                    onChange={(e) => {
                      const nextField = e.target.value as TargetingCondition['field'];
                      const nextPresets = getPresetOptionsForField(nextField);
                      updateCondition(cond.id, {
                        field: nextField,
                        values: nextPresets.length > 0 ? [nextPresets[0].value] : [],
                      });
                    }}
                    className="md:col-span-4 text-xs border border-slate-300 rounded-md px-2.5 py-2 bg-white"
                  >
                    {ALLOWED_FIELDS.map((f) => (
                      <option key={f.value} value={f.value}>
                        {f.label}
                      </option>
                    ))}
                  </select>

                  <select
                    value={cond.operator}
                    onChange={(e) => updateCondition(cond.id, { operator: e.target.value as 'in' | 'not_in' })}
                    className="md:col-span-2 text-xs border border-slate-300 rounded-md px-2 py-2 bg-white"
                  >
                    <option value="in">Inclut</option>
                    <option value="not_in">Exclut</option>
                  </select>

                  <input
                    type="text"
                    value={cond.values.join(', ')}
                    placeholder={meta?.placeholder || 'Valeurs séparées par virgule'}
                    onChange={(e) =>
                      updateCondition(cond.id, {
                        values: e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    className="md:col-span-5 text-xs border border-slate-300 rounded-md px-2.5 py-2 bg-white"
                  />

                  <button
                    type="button"
                    onClick={() => removeCondition(cond.id)}
                    aria-label="Supprimer critère"
                    className="md:col-span-1 flex items-center justify-center p-2 text-slate-500 hover:text-rose-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {presets.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {presets.map((opt) => {
                      const selected = cond.values.some((v) => v.toLowerCase() === opt.value.toLowerCase());
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => togglePresetValue(cond, opt.value)}
                          className={`px-2 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                            selected
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'bg-white border-slate-200 text-slate-700 hover:border-emerald-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {validation && (
        <div className="space-y-2 text-xs border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-slate-600">
              <strong className="text-slate-900">Résumé :</strong> {validation.naturalLanguageSummary}
            </span>
            <span className="font-mono tabular-nums text-slate-600">
              {typeof validation.matchedPublishersCount === 'number'
                ? `${validation.matchedPublishersCount} éditeur(s) · `
                : ''}
              Audience estimée : {validation.estimatedAudience.toLocaleString('fr-FR')}
            </span>
          </div>

          {!validation.valid && (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-lg p-2.5 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>{validation.errors.join(' ')}</div>
            </div>
          )}

          {validation.valid && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg p-2.5 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Critères validés et respectueux de la vie privée (minimum {validation.privacyMinAudience} personnes).
                {validation.warnings.length > 0 ? ` Note : ${validation.warnings[0]}` : ''}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
