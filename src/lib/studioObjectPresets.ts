/**
 * Built-in crisp SVG-rendered replacement object presets (100% local, zero AI)
 * allowing advertisers to swap a phone, laptop, packaging box, or podium in 1 click.
 */

export interface StudioObjectPreset {
  id: string;
  label: string;
  category: 'device' | 'podium' | 'packaging';
  dataUrl: string;
}

function svgToDataUrl(svg: string): string {
  const clean = svg.trim();
  if (typeof btoa === 'function') {
    return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(clean)))}`;
  }
  return `data:image/svg+xml;utf8,${encodeURIComponent(clean)}`;
}

export const STUDIO_OBJECT_PRESETS: StudioObjectPreset[] = [
  {
    id: 'smartphone_obsidian',
    label: 'Smartphone Noir Pro',
    category: 'device',
    dataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 720">
        <defs>
          <linearGradient id="bodyDark" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#334155"/>
            <stop offset="50%" stop-color="#0f172a"/>
            <stop offset="100%" stop-color="#1e293b"/>
          </linearGradient>
          <linearGradient id="scrGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#059669"/>
            <stop offset="50%" stop-color="#0f172a"/>
            <stop offset="100%" stop-color="#6366f1"/>
          </linearGradient>
        </defs>
        <rect x="20" y="14" width="320" height="692" rx="52" fill="url(#bodyDark)" stroke="#64748b" stroke-width="6"/>
        <rect x="34" y="28" width="292" height="664" rx="40" fill="#020617"/>
        <rect x="42" y="36" width="276" height="648" rx="34" fill="url(#scrGrad)"/>
        <rect x="128" y="48" width="104" height="22" rx="11" fill="#020617"/>
        <path d="M42 40 L200 40 L110 684 L42 684 Z" fill="#ffffff" fill-opacity="0.08"/>
      </svg>
    `),
  },
  {
    id: 'smartphone_titanium',
    label: 'Smartphone Titane Or',
    category: 'device',
    dataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 720">
        <defs>
          <linearGradient id="bodyGold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fef3c7"/>
            <stop offset="45%" stop-color="#d97706"/>
            <stop offset="100%" stop-color="#78350f"/>
          </linearGradient>
          <linearGradient id="scrLight" x1="0" y1="0" x2="0.4" y2="1">
            <stop offset="0%" stop-color="#f8fafc"/>
            <stop offset="100%" stop-color="#e2e8f0"/>
          </linearGradient>
        </defs>
        <rect x="20" y="14" width="320" height="692" rx="52" fill="url(#bodyGold)" stroke="#fde68a" stroke-width="5"/>
        <rect x="34" y="28" width="292" height="664" rx="40" fill="#0f172a"/>
        <rect x="42" y="36" width="276" height="648" rx="34" fill="url(#scrLight)"/>
        <rect x="135" y="48" width="90" height="20" rx="10" fill="#0f172a"/>
      </svg>
    `),
  },
  {
    id: 'laptop_studio',
    label: 'PC Portable Studio',
    category: 'device',
    dataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 460">
        <defs>
          <linearGradient id="lid" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#334155"/>
            <stop offset="100%" stop-color="#0f172a"/>
          </linearGradient>
          <linearGradient id="lscr" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#0ea5e9"/>
            <stop offset="100%" stop-color="#065f46"/>
          </linearGradient>
        </defs>
        <rect x="88" y="26" width="544" height="346" rx="18" fill="url(#lid)" stroke="#64748b" stroke-width="5"/>
        <rect x="106" y="44" width="508" height="310" rx="8" fill="url(#lscr)"/>
        <path d="M24 378 L696 378 L668 416 C662 424 652 428 640 428 L80 428 C68 428 58 424 52 416 Z" fill="#94a3b8"/>
        <rect x="290" y="384" width="140" height="10" rx="5" fill="#475569"/>
      </svg>
    `),
  },
  {
    id: 'podium_cube',
    label: 'Podium 3D Minimal',
    category: 'podium',
    dataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 360">
        <polygon points="180,36 312,96 180,156 48,96" fill="#34d399"/>
        <polygon points="48,96 180,156 180,324 48,264" fill="#065f46"/>
        <polygon points="180,156 312,96 312,264 180,324" fill="#047857"/>
      </svg>
    `),
  },
  {
    id: 'packaging_box',
    label: 'Coffret Produit Luxe',
    category: 'packaging',
    dataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 360">
        <polygon points="180,44 300,104 180,164 60,104" fill="#fde68a"/>
        <polygon points="60,104 180,164 180,312 60,252" fill="#0f172a"/>
        <polygon points="180,164 300,104 300,252 180,312" fill="#1e293b"/>
        <polygon points="122,73 242,133 242,281 222,291 222,143 102,83" fill="#f59e0b"/>
      </svg>
    `),
  },
];
