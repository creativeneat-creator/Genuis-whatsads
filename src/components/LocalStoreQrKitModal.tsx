import { Download, Printer, QrCode, Store, X } from 'lucide-react';

interface LocalStoreQrKitModalProps {
  title: string;
  headline?: string;
  bodyText?: string;
  qrDataUrl: string;
  shortUrl: string;
  onClose: () => void;
}

export function LocalStoreQrKitModal({
  title,
  headline,
  bodyText,
  qrDataUrl,
  shortUrl,
  onClose,
}: LocalStoreQrKitModalProps) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-full max-w-md rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
            <Store className="w-4 h-4 text-emerald-600" />
            <span>Kit QR Boutique (Affiche O2O)</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Printable Poster Area */}
        <div className="rounded-3xl border-2 border-emerald-600 bg-white text-slate-900 p-6 text-center space-y-3">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-extrabold uppercase tracking-wider">
            <QrCode className="w-3.5 h-3.5" />
            Scannez pour découvrir l’offre
          </div>
          <h3 className="font-display text-lg font-extrabold text-slate-900 leading-snug">
            {headline || title}
          </h3>
          {bodyText && <p className="text-xs text-slate-600 line-clamp-3">{bodyText}</p>}

          <div className="py-2">
            <img
              src={qrDataUrl}
              alt="QR Code Boutique WhatsAds"
              className="w-48 h-48 mx-auto rounded-2xl border border-slate-200 p-2 bg-white"
            />
          </div>

          <div className="text-[11px] font-mono text-slate-500 break-all">{shortUrl}</div>
          <div className="text-[10px] font-semibold text-emerald-700 pt-1 border-t border-slate-100">
            Offre vérifiée · Mesure de passage WhatsAds O2O
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 print:hidden">
          <button
            type="button"
            onClick={() => window.print()}
            className="h-11 rounded-2xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <Printer className="w-4 h-4" />
            Imprimer l’affiche
          </button>
          <a
            href={qrDataUrl}
            download="whatsads-kit-qr-boutique.png"
            className="h-11 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <Download className="w-4 h-4" />
            Télécharger PNG
          </a>
        </div>
      </div>
    </div>
  );
}
