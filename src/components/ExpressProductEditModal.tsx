import React, { useEffect, useState } from 'react';
import { X, ShoppingBag, Save, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { ExpressProductEditor } from './ExpressProductEditor.tsx';
import {
  createDefaultExpressCheckoutConfig,
  type ExpressCheckoutConfig,
} from '../../shared/expressCheckout.ts';

interface ExpressProductEditModalProps {
  isOpen: boolean;
  campaignId: string;
  campaignTitle: string;
  currency: string;
  creativeJson?: string;
  clientId?: string | null;
  clientName?: string | null;
  onClose: () => void;
  onSaved: (updated: ExpressCheckoutConfig) => void;
}

export const ExpressProductEditModal: React.FC<ExpressProductEditModalProps> = ({
  isOpen,
  campaignId,
  campaignTitle,
  currency,
  creativeJson,
  clientId,
  clientName,
  onClose,
  onSaved,
}) => {
  const [config, setConfig] = useState<ExpressCheckoutConfig>(() =>
    createDefaultExpressCheckoutConfig(currency)
  );
  const [destinationUrl, setDestinationUrl] = useState('');
  const [adMediaUrl, setAdMediaUrl] = useState('');
  const [adHeadline, setAdHeadline] = useState('');
  const [adBody, setAdBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [loadingConfig, setLoadingConfig] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setError(null);
    setSavedMsg(null);

    const applyCreativeJson = (raw?: string) => {
      let parsed: Record<string, unknown> = {};
      try {
        if (raw) parsed = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        parsed = {};
      }
      const existingExpress = parsed.expressCheckout as Partial<ExpressCheckoutConfig> | undefined;
      const base = createDefaultExpressCheckoutConfig(currency);
      setConfig({
        ...base,
        ...(existingExpress || {}),
        currency: existingExpress?.currency || currency,
        enabled: existingExpress?.enabled !== undefined ? Boolean(existingExpress.enabled) : true,
      });
      const dest = typeof parsed.destinationUrl === 'string' ? parsed.destinationUrl : '';
      setDestinationUrl(dest === 'https://exemple-boutique.com' ? '' : dest);
      setAdMediaUrl(typeof parsed.mediaUrl === 'string' ? parsed.mediaUrl : '');
      setAdHeadline(typeof parsed.headline === 'string' ? parsed.headline : '');
      setAdBody(typeof parsed.bodyText === 'string' ? parsed.bodyText : '');
    };

    if (creativeJson) {
      setLoadingConfig(false);
      applyCreativeJson(creativeJson);
    } else {
      setLoadingConfig(true);
      apiRequest<{ creativeJson?: string }>(`/api/v1/campaigns/${campaignId}/express-product`)
        .then((res) => {
          if (active) applyCreativeJson(res.creativeJson);
        })
        .catch((err: unknown) => {
          if (active) {
            setError(
              err instanceof Error
                ? err.message
                : 'Impossible de charger les réglages actuels du produit express.'
            );
          }
        })
        .finally(() => {
          if (active) setLoadingConfig(false);
        });
    }
    return () => {
      active = false;
    };
  }, [isOpen, campaignId, creativeJson, currency]);

  if (!isOpen) return null;

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      const payload: ExpressCheckoutConfig = {
        ...config,
        currency: config.currency || currency,
        externalBuyUrl: config.externalBuyUrl || destinationUrl || '',
      };
      const res = await apiRequest<{ ok: boolean; expressCheckout: ExpressCheckoutConfig }>(
        `/api/v1/campaigns/${campaignId}/express-product`,
        {
          method: 'PATCH',
          body: { expressCheckout: payload },
        }
      );
      setSavedMsg('Produit express et stock mis à jour.');
      onSaved(res.expressCheckout);
      setTimeout(() => {
        onClose();
      }, 650);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Impossible de mettre à jour le produit express.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-5">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="express-edit-modal-title"
        className="w-full max-w-3xl max-h-[92vh] bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <ShoppingBag className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="express-edit-modal-title"
                className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate"
              >
                Produit express &amp; stock — {campaignTitle}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Modifiez le prix, le stock, les variantes ou les modes de paiement sans recréer la campagne.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {error && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 text-rose-800 px-3.5 py-2.5 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {savedMsg && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-800 px-3.5 py-2.5 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{savedMsg}</span>
            </div>
          )}
          {loadingConfig ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2.5 text-xs text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
              <span>Chargement de la fiche produit express…</span>
            </div>
          ) : (
            <ExpressProductEditor
              value={config}
              currency={currency}
              destinationUrl={destinationUrl}
              adMediaUrl={adMediaUrl}
              adHeadline={adHeadline}
              adBody={adBody}
              campaignTitle={campaignTitle}
              clientId={clientId || undefined}
              clientName={clientName || undefined}
              onChange={setConfig}
              onDestinationUrlChange={setDestinationUrl}
            />
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5 bg-slate-50/80 dark:bg-slate-900/80 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || loadingConfig}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Enregistrer les modifications
          </button>
        </div>
      </div>
    </div>
  );
};
