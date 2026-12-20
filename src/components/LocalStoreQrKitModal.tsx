import { useState } from 'react';
import { Download, Printer, QrCode, Store, X } from 'lucide-react';

interface LocalStoreQrKitModalProps {
  title: string;
  headline?: string;
  bodyText?: string;
  city?: string;
  category?: string;
  qrDataUrl: string;
  shortUrl: string;
  onClose: () => void;
}

export function LocalStoreQrKitModal({
  title,
  headline,
  bodyText,
  city,
  category,
  qrDataUrl,
  shortUrl,
  onClose,
}: LocalStoreQrKitModalProps) {
  const [posterFormat, setPosterFormat] = useState<'a5' | 'a4'>('a5');

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div
        className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-full ${
          posterFormat === 'a4' ? 'max-w-lg' : 'max-w-md'
        } rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto`}
      >
        <div className="flex items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
            <Store className="w-4 h-4 text-emerald-600" />
            <span>Pack Vitrine Express (Affiche Comptoir)</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 print:hidden">
          <button
            type="button"
            onClick={() => setPosterFormat('a5')}
            className={`flex-1 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
              posterFormat === 'a5'
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
            }`}
          >
            Format Comptoir A5
          </button>
          <button
            type="button"
            onClick={() => setPosterFormat('a4')}
            className={`flex-1 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
              posterFormat === 'a4'
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
            }`}
          >
            Format Vitrine A4
          </button>
        </div>

        {/* Printable Poster Area */}
        <div
          className={`rounded-3xl border-2 border-emerald-600 bg-white text-slate-900 text-center space-y-3 ${
            posterFormat === 'a4' ? 'p-8' : 'p-6'
          }`}
        >
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-extrabold uppercase tracking-wider">
            <QrCode className="w-3.5 h-3.5" />
            Scannez pour voir le catalogue
          </div>

          <div className="space-y-1">
            <h3
              className={`font-display font-extrabold text-slate-900 leading-snug ${
                posterFormat === 'a4' ? 'text-2xl' : 'text-lg'
              }`}
            >
              {title}
            </h3>
            {(category || city) && (
              <div className="text-xs font-semibold text-emerald-700">
                {[category, city].filter(Boolean).join(' · ')}
              </div>
            )}
            {headline && headline !== title && (
              <p className="text-xs font-medium text-slate-700">{headline}</p>
            )}
            {bodyText && <p className="text-xs text-slate-600 line-clamp-3">{bodyText}</p>}
          </div>

          <div className="py-2">
            <img
              src={qrDataUrl}
              alt={`QR Code Boutique ${title}`}
              className={`${
                posterFormat === 'a4' ? 'w-56 h-56' : 'w-44 h-44'
              } mx-auto rounded-2xl border border-slate-200 p-2 bg-white`}
            />
          </div>

          <div className="grid grid-cols-3 gap-2 text-[10px] font-bold text-slate-700 pt-1">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-2">
              <div className="text-emerald-700 text-xs font-extrabold">1</div>
              <div>Scannez le QR</div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-2">
              <div className="text-emerald-700 text-xs font-extrabold">2</div>
              <div>Choisissez</div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-2">
              <div className="text-emerald-700 text-xs font-extrabold">3</div>
              <div>Commandez WhatsApp</div>
            </div>
          </div>

          <div className="text-[11px] font-mono text-slate-500 break-all">{shortUrl}</div>
          <div className="text-[10px] font-semibold text-emerald-700 pt-2 border-t border-slate-100">
            Vitrine vérifiée WhatsAds · Commande traquée avec code [WA-XXXX]
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 print:hidden">
          <button
            type="button"
            onClick={() => window.print()}
            className="h-11 rounded-2xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            Imprimer {posterFormat.toUpperCase()}
          </button>
          <a
            href={qrDataUrl}
            download={`whatsads-affiche-${posterFormat}.png`}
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
