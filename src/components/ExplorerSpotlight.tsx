import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, MapPin, Search, Sparkles, Store, Tag, Truck, X } from 'lucide-react';

interface ExplorerBusinessItem {
  id: string;
  slug: string;
  businessName: string;
  category: string;
  tagline: string;
  countryCode: string;
  city: string;
  logoUrl: string;
  coverImageUrl: string;
  allowsDelivery: boolean;
  allowsPickup: boolean;
  hasPromo: boolean;
  productCount: number;
  confirmedOrdersCount: number;
  url: string;
}

interface ExplorerProductItem {
  id: string;
  businessSlug: string;
  businessName: string;
  city: string;
  title: string;
  priceMinor: number;
  comparePriceMinor: number | null;
  currency: string;
  imageUrl: string;
  hasPromo: boolean;
  url: string;
}

interface ExplorerSearchPayload {
  businesses: ExplorerBusinessItem[];
  products: ExplorerProductItem[];
  fallbackBusinesses: ExplorerBusinessItem[];
  isSparseLocalResult: boolean;
  stats: { matchedBusinesses: number; matchedProducts: number };
}

interface ExplorerSpotlightProps {
  open: boolean;
  onClose: () => void;
  defaultCountry?: string;
}

export function ExplorerSpotlight({ open, onClose, defaultCountry }: ExplorerSpotlightProps) {
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'delivery' | 'free' | 'pickup' | 'promo'>('all');
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<ExplorerSearchPayload | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 40);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const sp = new URLSearchParams();
        if (query.trim()) sp.set('q', query.trim());
        if (defaultCountry) sp.set('country', defaultCountry);
        if (filterMode === 'promo') sp.set('promo', '1');
        else if (filterMode !== 'all') sp.set('delivery', filterMode);
        sp.set('limit', '8');
        const res = await fetch(`/api/v1/local-commerce/public/search?${sp.toString()}`, {
          signal: controller.signal,
        });
        if (res.ok) {
          const json = (await res.json()) as ExplorerSearchPayload;
          setData(json);
        }
      } catch {
        // Ignore abort errors
      } finally {
        setLoading(false);
      }
    }, query.trim() ? 180 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query, filterMode, defaultCountry]);

  if (!open) return null;

  const explorerHref = (() => {
    const sp = new URLSearchParams();
    if (query.trim()) sp.set('q', query.trim());
    if (filterMode === 'promo') sp.set('promo', '1');
    else if (filterMode !== 'all') sp.set('delivery', filterMode);
    const qs = sp.toString();
    return qs ? `/explorer?${qs}` : '/explorer';
  })();

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-start justify-center pt-14 sm:pt-20 px-3"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Recherche de vitrines et services locaux"
    >
      <div
        className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-3 sm:p-4 border-b border-slate-200 flex items-center gap-2.5">
          <Search className="w-5 h-5 text-emerald-600 shrink-0" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher un produit, service ou commerce (ex : resto Cotonou, promo...)"
            className="flex-1 min-w-0 bg-transparent text-sm sm:text-base text-slate-900 placeholder:text-slate-400 outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center shrink-0"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-3 sm:px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto">
          {[
            { id: 'all', label: 'Tout' },
            { id: 'delivery', label: 'Livraison' },
            { id: 'free', label: 'Livraison gratuite' },
            { id: 'pickup', label: 'Retrait' },
            { id: 'promo', label: 'En promo' },
          ].map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setFilterMode(chip.id as typeof filterMode)}
              className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap border transition-colors ${
                filterMode === chip.id
                  ? 'bg-emerald-600 border-emerald-600 text-white'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>

        <div className="p-3 sm:p-4 overflow-y-auto space-y-4">
          {loading && !data && (
            <div className="py-8 text-center text-sm text-slate-500">Recherche en cours...</div>
          )}

          {data && data.products.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-slate-500">
                <span>Produits & services</span>
                <span>{data.stats.matchedProducts} trouvé(s)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {data.products.slice(0, 6).map((p) => (
                  <a
                    key={p.id}
                    href={p.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2.5 p-2 rounded-xl border border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/40 transition-colors"
                  >
                    {p.imageUrl ? (
                      <img src={p.imageUrl} alt={p.title} className="w-12 h-12 rounded-lg object-cover shrink-0 border border-slate-200" />
                    ) : (
                      <div className="w-12 h-12 rounded-lg bg-slate-100 text-slate-500 font-black flex items-center justify-center shrink-0">
                        {p.title.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-slate-900 truncate flex items-center gap-1">
                        <span className="truncate">{p.title}</span>
                        {p.hasPromo && <Tag className="w-3 h-3 text-rose-500 shrink-0" />}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {p.businessName}
                        {p.city ? ` · ${p.city}` : ''}
                      </div>
                      <div className="text-xs font-extrabold text-emerald-700">
                        {p.priceMinor > 0 ? `${p.priceMinor.toLocaleString('fr-FR')} ${p.currency}` : 'Sur devis'}
                      </div>
                    </div>
                  </a>
                ))}
              </div>
            </div>
          )}

          {data && data.businesses.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-slate-500">
                <span>Vitrines vérifiées</span>
                <span>{data.stats.matchedBusinesses} vitrine(s)</span>
              </div>
              <div className="space-y-1.5">
                {data.businesses.slice(0, 6).map((b) => (
                  <a
                    key={b.id}
                    href={b.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-3 p-2.5 rounded-xl border border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/40 transition-colors"
                  >
                    {b.logoUrl || b.coverImageUrl ? (
                      <img
                        src={b.logoUrl || b.coverImageUrl}
                        alt={b.businessName}
                        className="w-10 h-10 rounded-xl object-cover shrink-0 border border-slate-200"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                        <Store className="w-4 h-4" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold text-slate-900 truncate">{b.businessName}</div>
                      <div className="text-xs text-slate-500 flex items-center gap-2 truncate">
                        <span>{b.category}</span>
                        {b.city && (
                          <span className="inline-flex items-center gap-0.5">
                            <MapPin className="w-3 h-3" />
                            {b.city}
                          </span>
                        )}
                        {b.allowsDelivery && (
                          <span className="inline-flex items-center gap-0.5 text-emerald-700 font-semibold">
                            <Truck className="w-3 h-3" />
                            Livraison
                          </span>
                        )}
                      </div>
                    </div>
                    <ArrowUpRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </a>
                ))}
              </div>
            </div>
          )}

          {data && data.isSparseLocalResult && data.fallbackBusinesses.length > 0 && (
            <div className="space-y-2 pt-1 border-t border-slate-100">
              <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                Aussi disponibles (livraison nationale / en ligne)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {data.fallbackBusinesses.slice(0, 4).map((b) => (
                  <a
                    key={b.id}
                    href={b.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 hover:bg-emerald-50 border border-slate-200 text-xs font-semibold text-slate-800"
                  >
                    <span className="truncate">
                      {b.businessName} · <span className="text-slate-500">{b.category}</span>
                    </span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  </a>
                ))}
              </div>
            </div>
          )}

          {data && data.businesses.length === 0 && data.products.length === 0 && (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-center space-y-2">
              <p className="text-sm font-bold text-emerald-900">Aucun résultat exact pour cette recherche.</p>
              <p className="text-xs text-emerald-700">
                Vous proposez ce service ici ? Créez votre vitrine et prenez la 1ʳᵉ place.
              </p>
            </div>
          )}
        </div>

        <div className="px-3 sm:px-4 py-2.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2 text-xs">
          <span className="text-slate-500 hidden sm:inline">Astuce : Ctrl+K / Cmd+K pour rechercher vite</span>
          <a
            href={explorerHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-bold text-emerald-700 hover:text-emerald-800 ml-auto"
          >
            Ouvrir l’explorateur complet
            <ArrowUpRight className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
}
