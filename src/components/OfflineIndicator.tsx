import React, { useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, WifiOff, X } from 'lucide-react';
import {
  applyPwaUpdate,
  clearLastSyncNotice,
  dismissPwaOfflineReady,
  getPwaState,
  subscribePwaState,
  type PwaRuntimeState,
} from '../lib/pwaManager';

export const OfflineIndicator: React.FC = () => {
  const [pwa, setPwa] = useState<PwaRuntimeState>(() => getPwaState());

  useEffect(() => {
    return subscribePwaState(setPwa);
  }, []);

  useEffect(() => {
    if (!pwa.offlineReady) return;
    const timer = window.setTimeout(() => {
      dismissPwaOfflineReady();
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [pwa.offlineReady]);

  useEffect(() => {
    if (pwa.lastSyncedCount <= 0) return;
    const timer = window.setTimeout(() => {
      clearLastSyncNotice();
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [pwa.lastSyncedCount, pwa.lastSyncedAt]);

  if (!pwa.isOnline) {
    return (
      <div className="fixed bottom-20 md:bottom-4 left-4 z-50 flex items-center gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900 shadow-lg dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200 max-w-[calc(100vw-2rem)]">
        <WifiOff className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <div className="leading-snug">
          <span>Mode hors-ligne actif — données en cache utilisées</span>
          {pwa.pendingSyncCount > 0 && (
            <span className="ml-1.5 inline-flex items-center rounded-md bg-amber-200/80 px-1.5 py-0.5 text-[10px] font-bold text-amber-950 dark:bg-amber-900 dark:text-amber-100">
              {pwa.pendingSyncCount} en attente de synchro
            </span>
          )}
        </div>
      </div>
    );
  }

  if (pwa.needRefresh) {
    return (
      <div className="fixed bottom-20 md:bottom-4 left-4 z-50 flex items-center gap-3 rounded-xl border border-emerald-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-900 shadow-xl dark:border-emerald-700 dark:bg-slate-900 dark:text-white max-w-[calc(100vw-2rem)]">
        <RefreshCw className="h-4 w-4 shrink-0 text-emerald-600" />
        <span>Une nouvelle version de WhatsAds est prête.</span>
        <button
          type="button"
          onClick={() => void applyPwaUpdate()}
          className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 transition-colors whitespace-nowrap"
        >
          Actualiser
        </button>
      </div>
    );
  }

  if (pwa.lastSyncedCount > 0) {
    return (
      <div className="fixed bottom-20 md:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-900 shadow-lg dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-200 max-w-[calc(100vw-2rem)]">
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        <span>
          Connexion rétablie : {pwa.lastSyncedCount} action{pwa.lastSyncedCount > 1 ? 's' : ''} synchronisée
          {pwa.lastSyncedCount > 1 ? 's' : ''}.
        </span>
        <button
          type="button"
          onClick={() => clearLastSyncNotice()}
          aria-label="Fermer"
          className="ml-1 text-emerald-700 hover:text-emerald-900 dark:text-emerald-300"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  if (pwa.offlineReady) {
    return (
      <div className="fixed bottom-20 md:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl border border-emerald-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-lg dark:border-emerald-800 dark:bg-slate-900 dark:text-slate-100 max-w-[calc(100vw-2rem)]">
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
        <span>Application prête pour la consultation hors-ligne</span>
        <button
          type="button"
          onClick={() => dismissPwaOfflineReady()}
          aria-label="Fermer"
          className="ml-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return null;
};
