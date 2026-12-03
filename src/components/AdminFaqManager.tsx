import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  HelpCircle,
  Pencil,
  Plus,
  RefreshCw,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { refreshSiteConfig, type FaqCategory } from '../lib/siteConfig.ts';

interface AdminFaqRecord {
  id: string;
  category: FaqCategory;
  question: string;
  answer: string;
  tags: string;
  sortOrder: number;
  active: boolean;
  helpfulYes: number;
  helpfulNo: number;
  viewsCount: number;
  createdAt: string;
  updatedAt: string;
}

interface AdminFaqManagerProps {
  onMessage: (msg: string | null) => void;
  onError: (err: string | null) => void;
}

const CATEGORY_LABELS: Record<FaqCategory, string> = {
  general: 'Essentiel',
  advertiser: 'Annonceurs',
  publisher: 'Éditeurs',
  agency: 'Agences',
};

const DYNAMIC_TOKENS = [
  { token: '{{site_name}}', label: 'Nom du site' },
  { token: '{{support_phone}}', label: 'Téléphone support' },
  { token: '{{support_email}}', label: 'Email support' },
  { token: '{{support_address}}', label: 'Adresse' },
];

export function AdminFaqManager({ onMessage, onError }: AdminFaqManagerProps) {
  const [faqs, setFaqs] = useState<AdminFaqRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterCat, setFilterCat] = useState<'all' | FaqCategory>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Form fields
  const [category, setCategory] = useState<FaqCategory>('general');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [tags, setTags] = useState('');
  const [sortOrder, setSortOrder] = useState<number>(1);
  const [active, setActive] = useState<boolean>(true);

  const loadFaqs = useCallback(() => {
    setLoading(true);
    apiRequest<{ faqs: AdminFaqRecord[] }>('/api/v1/admin/faqs')
      .then((res) => setFaqs(res.faqs || []))
      .catch((err: unknown) => {
        onError(err instanceof Error ? err.message : 'Impossible de charger les questions FAQ.');
      })
      .finally(() => setLoading(false));
  }, [onError]);

  useEffect(() => {
    loadFaqs();
  }, [loadFaqs]);

  const resetForm = () => {
    setEditingId(null);
    setCategory('general');
    setQuestion('');
    setAnswer('');
    setTags('');
    setSortOrder(faqs.length + 1);
    setActive(true);
  };

  const startEdit = (item: AdminFaqRecord) => {
    setEditingId(item.id);
    setCategory(item.category);
    setQuestion(item.question);
    setAnswer(item.answer);
    setTags(item.tags);
    setSortOrder(item.sortOrder);
    setActive(item.active);
    onMessage(null);
    onError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    onMessage(null);
    onError(null);
    try {
      const payload = { category, question, answer, tags, sortOrder, active };
      if (editingId) {
        await apiRequest(`/api/v1/admin/faqs/${encodeURIComponent(editingId)}`, {
          method: 'PUT',
          body: payload,
        });
        onMessage('Question FAQ mise à jour et publiée en direct.');
      } else {
        await apiRequest('/api/v1/admin/faqs', {
          method: 'POST',
          body: payload,
        });
        onMessage('Nouvelle question FAQ ajoutée et publiée en direct.');
      }
      resetForm();
      loadFaqs();
      await refreshSiteConfig(true);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde de la FAQ.');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (item: AdminFaqRecord) => {
    onError(null);
    try {
      await apiRequest(`/api/v1/admin/faqs/${encodeURIComponent(item.id)}`, {
        method: 'PUT',
        body: { active: !item.active },
      });
      loadFaqs();
      await refreshSiteConfig(true);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Impossible de changer le statut de cette question.');
    }
  };

  const handleDelete = async (id: string) => {
    onError(null);
    try {
      await apiRequest(`/api/v1/admin/faqs/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      if (editingId === id) resetForm();
      onMessage('Question FAQ supprimée.');
      loadFaqs();
      await refreshSiteConfig(true);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Suppression impossible.');
    }
  };

  const filtered = useMemo(
    () => (filterCat === 'all' ? faqs : faqs.filter((f) => f.category === filterCat)),
    [faqs, filterCat]
  );

  const stats = useMemo(() => {
    const total = faqs.length;
    const activeCount = faqs.filter((f) => f.active).length;
    const views = faqs.reduce((s, f) => s + f.viewsCount, 0);
    const yes = faqs.reduce((s, f) => s + f.helpfulYes, 0);
    const no = faqs.reduce((s, f) => s + f.helpfulNo, 0);
    const satisfaction = yes + no > 0 ? Math.round((yes / (yes + no)) * 100) : null;
    return { total, activeCount, views, satisfaction };
  }, [faqs]);

  return (
    <div className="space-y-6">
      {/* KPI Summary Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-[11px] font-semibold text-slate-500">Questions enregistrées</div>
          <div className="text-xl font-extrabold text-slate-900 mt-1">{stats.total}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-[11px] font-semibold text-slate-500">Actives sur l’accueil</div>
          <div className="text-xl font-extrabold text-emerald-700 mt-1">{stats.activeCount}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-[11px] font-semibold text-slate-500">Ouvertures cumulées</div>
          <div className="text-xl font-extrabold text-slate-900 mt-1">{stats.views}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-[11px] font-semibold text-slate-500">Utilité déclarée</div>
          <div className="text-xl font-extrabold text-slate-900 mt-1">
            {stats.satisfaction !== null ? `${stats.satisfaction}%` : '—'}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Create / Edit Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 space-y-4 h-fit shadow-2xs"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
                {editingId ? <Pencil className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  {editingId ? 'Modifier la question FAQ' : 'Ajouter une question FAQ'}
                </h3>
                <p className="text-[11px] text-slate-500">Mise à jour immédiate + balisage FAQPage SEO</p>
              </div>
            </div>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs font-semibold text-slate-500 hover:text-slate-900 inline-flex items-center gap-1"
              >
                <X className="w-3.5 h-3.5" /> Annuler
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Profil / Onglet</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as FaqCategory)}
                className="w-full h-10 border border-slate-300 rounded-xl px-2.5 bg-white font-semibold"
              >
                <option value="general">Essentiel</option>
                <option value="advertiser">Annonceurs</option>
                <option value="publisher">Éditeurs &amp; Créateurs</option>
                <option value="agency">Agences</option>
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Ordre</label>
              <input
                type="number"
                min={0}
                max={999}
                value={sortOrder}
                onChange={(e) => setSortOrder(Number(e.target.value) || 0)}
                className="w-full h-10 border border-slate-300 rounded-xl px-3"
              />
            </div>
          </div>

          <div className="text-xs">
            <label className="block font-bold text-slate-700 mb-1">Question</label>
            <input
              type="text"
              required
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ex : Quand et comment puis-je retirer mes gains ?"
              className="w-full h-10 border border-slate-300 rounded-xl px-3"
            />
          </div>

          <div className="text-xs space-y-1.5">
            <label className="block font-bold text-slate-700">Réponse claire</label>
            <textarea
              required
              rows={4}
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder="Réponse concise, rassurante et sans jargon..."
              className="w-full border border-slate-300 rounded-xl p-3 leading-relaxed"
            />
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] text-slate-400">Variables dynamiques :</span>
              {DYNAMIC_TOKENS.map((item) => (
                <button
                  key={item.token}
                  type="button"
                  onClick={() => setAnswer((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${item.token}`)}
                  className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-emerald-50 hover:text-emerald-800 text-[10px] font-mono text-slate-600 border border-slate-200 transition-colors"
                >
                  +{item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="text-xs">
            <label className="block font-bold text-slate-700 mb-1">Mots-clés de recherche (tags)</label>
            <input
              type="text"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="retrait mobile money xof delai mtn moov"
              className="w-full h-10 border border-slate-300 rounded-xl px-3"
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              className="rounded text-emerald-600"
            />
            <span>Afficher cette question sur la page d’accueil</span>
          </label>

          <button
            type="submit"
            disabled={saving}
            className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <CheckCircle2 className="w-4 h-4" />
            {saving ? 'Enregistrement...' : editingId ? 'Enregistrer les modifications' : 'Publier la question FAQ'}
          </button>
        </form>

        {/* Right: Existing Questions List */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-emerald-600" />
              <h3 className="text-sm font-extrabold text-slate-900">Questions publiées ({filtered.length})</h3>
            </div>
            <button
              type="button"
              onClick={loadFaqs}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-600"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Actualiser
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(['all', 'general', 'advertiser', 'publisher', 'agency'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilterCat(cat)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-colors ${
                  filterCat === cat
                    ? 'bg-slate-900 dark:bg-emerald-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                }`}
              >
                {cat === 'all' ? 'Toutes' : CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="py-8 text-center text-xs text-slate-500">Chargement des questions FAQ...</div>
          ) : filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-2xl">
              Aucune question dans cette catégorie pour le moment.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[620px] overflow-y-auto pr-1">
              {filtered.map((item) => (
                <div
                  key={item.id}
                  className={`rounded-2xl border p-4 space-y-2 transition-colors ${
                    item.active ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50 opacity-70'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold">
                        {CATEGORY_LABELS[item.category]}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-slate-500 font-mono text-[10px]">
                        #{item.sortOrder}
                      </span>
                      {!item.active && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
                          Masquée
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1 font-mono" title="Consultations">
                        <Eye className="w-3 h-3" /> {item.viewsCount}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono text-emerald-700" title="Utile">
                        <ThumbsUp className="w-3 h-3" /> {item.helpfulYes}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono text-rose-600" title="À préciser">
                        <ThumbsDown className="w-3 h-3" /> {item.helpfulNo}
                      </span>
                    </div>
                  </div>

                  <div className="text-xs sm:text-sm font-bold text-slate-900">{item.question}</div>
                  <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">{item.answer}</p>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => void toggleActive(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-700"
                    >
                      {item.active ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                      {item.active ? 'Masquer' : 'Publier'}
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:border-emerald-400 hover:text-emerald-700 text-[11px] font-semibold text-slate-700"
                    >
                      <Pencil className="w-3 h-3" />
                      Modifier
                    </button>
                    {confirmDeleteId === item.id ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleDelete(item.id)}
                          className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold"
                        >
                          Confirmer
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 rounded-lg border border-slate-200 text-[11px] text-slate-600"
                        >
                          Annuler
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(item.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-[11px] font-semibold"
                      >
                        <Trash2 className="w-3 h-3" />
                        Supprimer
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
