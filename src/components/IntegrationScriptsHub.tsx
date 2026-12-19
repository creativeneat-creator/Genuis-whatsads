import { useState } from 'react';
import { Check, Code2, Copy, ShieldCheck, Smartphone } from 'lucide-react';

interface Props {
  placementKey?: string;
  appKey?: string;
  baseUrl?: string;
}

type PlatformTab =
  | 'html'
  | 'wordpress'
  | 'react'
  | 'vue_shopify'
  | 'android'
  | 'ios'
  | 'flutter'
  | 'react_native'
  | 'consent';

const TABS: Array<{ id: PlatformTab; label: string; group: string }> = [
  { id: 'html', label: 'HTML / Site statique', group: 'Web' },
  { id: 'wordpress', label: 'WordPress / PHP', group: 'Web' },
  { id: 'react', label: 'React / Next.js', group: 'Web' },
  { id: 'vue_shopify', label: 'Vue / Shopify / Webflow', group: 'Web' },
  { id: 'android', label: 'Android (Kotlin)', group: 'Mobile' },
  { id: 'ios', label: 'iOS (Swift)', group: 'Mobile' },
  { id: 'flutter', label: 'Flutter (Dart)', group: 'Mobile' },
  { id: 'react_native', label: 'React Native', group: 'Mobile' },
  { id: 'consent', label: 'Consentement (CMP)', group: 'RGPD' },
];

export function IntegrationScriptsHub({ placementKey = '', appKey = '', baseUrl }: Props) {
  const [tab, setTab] = useState<PlatformTab>('html');
  const [copied, setCopied] = useState(false);
  const origin = (baseUrl || (typeof window !== 'undefined' ? window.location.origin : 'https://whatsads.onrender.com')).replace(/\/+$/, '');
  const activePlacementKey = placementKey.trim() || 'CREEZ_UN_EMPLACEMENT_DANS_GERER';
  const activeAppKey = appKey.trim() || 'CREEZ_UNE_APP_DANS_APP_SDK';

  const snippets: Record<PlatformTab, { title: string; desc: string; code: string }> = {
    html: {
      title: 'Intégration HTML universelle (Zéro-CLS & asynchrone)',
      desc: 'Collez ce bloc là où vous souhaitez afficher l’annonce. Compatible Blogger, Wix, sites HTML, PHP, Laravel, Django.',
      code: `<!-- Emplacement WhatsAds (aucun saut visuel CLS) -->
<div data-whatsads-placement="${activePlacementKey}" data-consent="granted"></div>
<script async src="${origin}/whatsads.js"></script>`,
    },
    wordpress: {
      title: 'WordPress / WooCommerce / PHP',
      desc: 'Ajoutez un bloc "HTML personnalisé" dans Gutenberg/Elementor ou dans functions.php pour injecter automatiquement après le contenu.',
      code: `<?php
// Dans functions.php de votre thème enfant WordPress
add_action('wp_enqueue_scripts', function () {
  wp_enqueue_script('whatsads-tag', '${origin}/whatsads.js', [], '3.0', ['strategy' => 'async']);
});

add_filter('the_content', function ($content) {
  if (is_single()) {
    $slot = '<div data-whatsads-placement="${activePlacementKey}" style="margin:18px 0;"></div>';
    return $content . $slot;
  }
  return $content;
});`,
    },
    react: {
      title: 'React / Next.js (App Router ou Pages)',
      desc: 'Composant prêt à l’emploi qui charge le script une seule fois et respecte le mode consentement.',
      code: `import { useEffect } from 'react';

export function WhatsAdsSlot({ placementKey = '${activePlacementKey}', consentGranted = true }) {
  useEffect(() => {
    (window as any).WhatsAdsConsent = { granted: consentGranted };
    if (!document.querySelector('script[data-whatsads-tag]')) {
      const s = document.createElement('script');
      s.src = '${origin}/whatsads.js';
      s.async = true;
      s.setAttribute('data-whatsads-tag', '1');
      document.head.appendChild(s);
    } else {
      (window as any).WhatsAdsWeb?.refresh?.();
    }
  }, [consentGranted]);

  return (
    <div
      data-whatsads-placement={placementKey}
      data-consent={consentGranted ? 'granted' : 'denied'}
    />
  );
}`,
    },
    vue_shopify: {
      title: 'Vue 3 / Nuxt / Shopify Liquid / Webflow',
      desc: 'Ajoutez le script global dans <head> puis insérez la balise <div> dans n’importe quelle section Liquid, Embed Webflow ou template Vue.',
      code: `<!-- 1. Dans <head> (Shopify theme.liquid / Webflow Custom Code / index.html) -->
<script async src="${origin}/whatsads.js"></script>

<!-- 2. Dans la section souhaitée (Sidebar, Produit, Article) -->
<div data-whatsads-placement="${placementKey}" data-consent="granted"></div>`,
    },
    android: {
      title: 'Android natif (Kotlin) — App Growth & Events',
      desc: 'Envoyez les événements install, open, signup, purchase, ad_impression, ad_click ou rewarded_complete vers WhatsAds.',
      code: `// Ajoutez OkHttp dans build.gradle : implementation("com.squareup.okhttp3:okhttp:4.12.0")
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody

fun trackWhatsAdsEvent(eventName: String, format: String = "none", consentGranted: Boolean = true) {
  val json = """
    {"appKey":"${appKey}","eventName":"$eventName","format":"$format","consentGranted":$consentGranted,"deviceOs":"android","deviceType":"mobile"}
  """.trimIndent()
  val body = json.toRequestBody("application/json".toMediaType())
  val req = Request.Builder().url("${origin}/api/v1/sdk/events").post(body).build()
  OkHttpClient().newCall(req).enqueue(object : Callback {
    override fun onFailure(call: Call, e: java.io.IOException) {}
    override fun onResponse(call: Call, response: Response) { response.close() }
  })
}`,
    },
    ios: {
      title: 'iOS natif (Swift) — App Growth & Events',
      desc: 'Intégration légère via URLSession (zéro dépendance externe) respectant l’état ATT / consentement.',
      code: `import Foundation

func trackWhatsAdsEvent(eventName: String, format: String = "none", consentGranted: Bool = true) {
  guard let url = URL(string: "${origin}/api/v1/sdk/events") else { return }
  var request = URLRequest(url: url)
  request.httpMethod = "POST"
  request.setValue("application/json", forHTTPHeaderField: "Content-Type")
  let payload: [String: Any] = [
    "appKey": "${appKey}",
    "eventName": eventName,
    "format": format,
    "consentGranted": consentGranted,
    "deviceOs": "ios",
    "deviceType": "mobile"
  ]
  request.httpBody = try? JSONSerialization.data(withJSONObject: payload)
  URLSession.shared.dataTask(with: request).resume()
}`,
    },
    flutter: {
      title: 'Flutter (Dart) — Android, iOS & Web',
      desc: 'Compatible avec tous les formats applicatifs (banner, interstitial, app_open, rewarded, native).',
      code: `import 'dart:convert';
import 'package:http/http.dart' as http;

Future<void> trackWhatsAdsEvent(
  String eventName, {
  String format = 'none',
  bool consentGranted = true,
  String os = 'android',
}) async {
  await http.post(
    Uri.parse('${origin}/api/v1/sdk/events'),
    headers: {'Content-Type': 'application/json'},
    body: jsonEncode({
      'appKey': '${appKey}',
      'eventName': eventName,
      'format': format,
      'consentGranted': consentGranted,
      'deviceOs': os,
      'deviceType': 'mobile',
    }),
  );
}`,
    },
    react_native: {
      title: 'React Native / Expo',
      desc: 'Hook simple pour suivre les ouvertures, inscriptions, achats et vidéos récompensées.',
      code: `export async function trackWhatsAdsEvent(
  eventName: 'install' | 'open' | 'signup' | 'purchase' | 'ad_impression' | 'ad_click' | 'rewarded_complete',
  format: 'banner' | 'interstitial' | 'app_open' | 'rewarded' | 'native' | 'none' = 'none',
  consentGranted = true,
) {
  await fetch('${origin}/api/v1/sdk/events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      appKey: '${appKey}',
      eventName,
      format,
      consentGranted,
      deviceOs: 'mobile',
      deviceType: 'mobile',
    }),
  });
}`,
    },
    consent: {
      title: 'Bandeau Consentement clé en main (RGPD / UEMOA) & CMP',
      desc: 'Ajoutez un vrai bandeau cookies WhatsAds en 1 ligne (/whatsads-consent.js) qui recharge automatiquement vos publicités dès acceptation, ou branchez Axeptio/Didomi/Complianz.',
      code: `<!-- Option A : Bandeau Consentement WhatsAds clé en main (1 ligne) -->
<script async src="${origin}/whatsads-consent.js"></script>
<script async src="${origin}/whatsads-sdk.js"></script>
<script async src="${origin}/whatsads.js"></script>

<!-- Option B : Brancher votre CMP existante (Axeptio, Didomi, Complianz...) -->
<script>
  window.WhatsAdsConsent = { granted: false };
  function onUserAcceptCookies() {
    window.WhatsAdsWeb?.setConsent(true);
    window.WhatsAdsSDK?.init({ appKey: '${activeAppKey}', consentGranted: true });
    window.WhatsAdsSDK?.track('open', { source: 'cmp_accept' });
  }
</script>`,
    },
  };

  const current = snippets[tab];

  const handleCopy = () => {
    navigator.clipboard?.writeText(current.code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-black text-white flex items-center gap-2">
            <Code2 className="w-4 h-4 text-emerald-400" />
            Scripts & Documentation Multi-Plateformes
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Sites HTML, WordPress, React, Shopify, Android, iOS, Flutter, React Native & Consentement CMP.
          </p>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-emerald-400 font-semibold">
          <ShieldCheck className="w-4 h-4" /> Tag &lt; 4 Ko • Consent-First
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition ${
              tab === t.id
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-slate-950 text-slate-300 border border-slate-800 hover:border-slate-600'
            }`}
          >
            {t.group === 'Mobile' && <Smartphone className="w-3 h-3 inline mr-1 -mt-0.5" />}
            {t.label}
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between gap-2">
          <div>
            <div className="text-xs font-bold text-white">{current.title}</div>
            <div className="text-[11px] text-slate-400">{current.desc}</div>
          </div>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white shrink-0"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copié' : 'Copier'}
          </button>
        </div>
        <pre className="p-4 text-[11px] leading-relaxed text-emerald-300 font-mono overflow-x-auto">{current.code}</pre>
      </div>
    </div>
  );
}
