import { useEffect, useState } from 'react';
import { Download, Globe, Smartphone } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

export interface AppDownloadLinks {
  apk_url: string;
  playstore_url: string;
  appstore_url: string;
}

export function AppDownloadLinksBar({ compact = false }: { compact?: boolean }) {
  const [links, setLinks] = useState<AppDownloadLinks>({
    apk_url: '#',
    playstore_url: '#',
    appstore_url: '#',
  });

  useEffect(() => {
    apiRequest<AppDownloadLinks>('/api/v1/reference/app-links')
      .then(setLinks)
      .catch(() => {});
  }, []);

  const hasAny =
    (links.apk_url && links.apk_url !== '#') ||
    (links.playstore_url && links.playstore_url !== '#') ||
    (links.appstore_url && links.appstore_url !== '#');

  if (compact && !hasAny) {
    return null;
  }

  const items = [
    {
      label: 'APK Direct',
      sub: 'Android',
      url: links.apk_url,
      icon: Download,
    },
    {
      label: 'Google Play',
      sub: 'Play Store',
      url: links.playstore_url,
      icon: Smartphone,
    },
    {
      label: 'App Store',
      sub: 'iPhone / iPad',
      url: links.appstore_url,
      icon: Globe,
    },
  ];

  return (
    <div className="bg-slate-900 text-white rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="text-xs font-extrabold text-emerald-400">Applications Mobiles WhatsAds</div>
        <div className="text-[11px] text-slate-300">
          Téléchargez l’application officielle pour piloter vos campagnes en mobilité.
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 shrink-0">
        {items.map((item) => {
          const Icon = item.icon;
          const configured = Boolean(item.url && item.url !== '#');
          return configured ? (
            <a
              key={item.label}
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-emerald-600 border border-slate-700 hover:border-emerald-500 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Icon className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="truncate">{item.label}</span>
            </a>
          ) : (
            <span
              key={item.label}
              title="Lien non encore configuré par l'administrateur"
              className="px-2.5 py-2 rounded-xl bg-slate-800/50 border border-slate-800 text-slate-500 text-[11px] font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-not-allowed"
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{item.label}</span>
            </span>
          );
        })}
      </div>
    </div>
  );
}
