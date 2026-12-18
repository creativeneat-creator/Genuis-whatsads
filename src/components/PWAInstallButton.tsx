import React, { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ compact?: boolean; className?: string }> = ({
  compact = false,
  className = '',
}) => {
  const { canInstall, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const btnCls =
    className ||
    (compact
      ? 'inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 h-[38px] text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-900/60 whitespace-nowrap shrink-0'
      : 'inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700 whitespace-nowrap shrink-0');

  // Keep header geometry identical before and after `beforeinstallprompt` fires -> 0 CLS
  if (!compact && !canInstall && !isIOS) return null;

  const handleClick = () => {
    if (canInstall) {
      void promptInstall();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={btnCls}
        title={isIOS ? 'Installer WhatsAds sur iPhone ou iPad' : 'Installer l’application WhatsAds sur votre appareil'}
      >
        {isIOS && !canInstall ? (
          <Smartphone className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <Download className="h-3.5 w-3.5 shrink-0" />
        )}
        <span>{compact ? (isIOS && !canInstall ? 'App iOS' : 'Installer App') : isIOS ? 'Installer sur iPhone / iPad' : 'Installer l’application WhatsAds'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowGuide(false);
          }}
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {isIOS ? 'Installer WhatsAds sur iPhone / iPad' : 'Installer l’application WhatsAds'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Accédez à WhatsAds en plein écran et même avec une connexion instable.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Fermer"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-200">
                <li className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/70">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[11px] font-bold text-white">
                    1
                  </span>
                  <span>
                    Appuyez sur le bouton <strong className="inline-flex items-center gap-1"><Share className="h-3.5 w-3.5 text-emerald-600" /> Partager</strong> dans la barre de Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/70">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[11px] font-bold text-white">
                    2
                  </span>
                  <span>
                    Faites défiler et choisissez <strong>Sur l’écran d’accueil</strong> puis validez <strong>Ajouter</strong>.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-200">
                <li className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/70">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[11px] font-bold text-white">
                    1
                  </span>
                  <span>
                    Cliquez sur l’icône d’installation dans la barre d’adresse ou ouvrez le menu du navigateur (<strong>⋮</strong>).
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/70">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[11px] font-bold text-white">
                    2
                  </span>
                  <span>
                    Sélectionnez <strong>Installer WhatsAds</strong> (ou <strong>Ajouter à l’écran d’accueil</strong>).
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[42px] rounded-xl bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700 transition-colors"
            >
              Compris
            </button>
          </div>
        </div>
      )}
    </>
  );
};
