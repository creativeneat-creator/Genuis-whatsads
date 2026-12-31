import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Globe,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type {
  SharedBridgeAdminConfig,
  SharedRevealedBridgeSecrets,
} from './AdminBridgeSection.tsx';

const GENUIS_SEO_ENDPOINT_LABELS: Record<string, string> = {
  workspaceEmbedUrl: 'Modal embarquable (/bridge/workspace)',
  authorizePopupUrl: 'Autorisation OAuth popup/modal',
  ssoTicket: 'Création ticket SSO 1-clic (serveur)',
  ssoConsume: 'Consommation SSO 1-clic',
  workspaceContext: 'Contexte session du modal',
  workspaceSsoTicket: 'SSO depuis iframe (cookie partitionné)',
  retargetFromSeo: 'Retargeting depuis SEO',
  seoHandshakeVerify: 'Vérification handshake SEO (HMAC)',
  canonicalAssetsList: 'Liste des assets canoniques',
  canonicalAssetsEvents: 'Réception événements SEO',
};

interface AdminGenuisSeoBridgeCardProps {
  data: SharedBridgeAdminConfig | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  revealedSecrets: SharedRevealedBridgeSecrets | null;
}

export function AdminGenuisSeoBridgeCard({
  data,
  loading,
  error,
  onRefresh,
  revealedSecrets,
}: AdminGenuisSeoBridgeCardProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [selectedRedirectUri, setSelectedRedirectUri] = useState('');

  useEffect(() => {
    const uris = data?.client?.redirectUris || [];
    if (uris.length > 0) {
      setSelectedRedirectUri((prev) => (prev && uris.includes(prev) ? prev : uris[0]));
    }
  }, [data?.client?.redirectUris]);

  const copyValue = async (key: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {}
  };

  const liveBaseUrl =
    data?.baseUrl || (typeof window !== 'undefined' ? window.location.origin : '');
  const effectiveRedirectUri =
    selectedRedirectUri || data?.client?.redirectUris[0] || '';
  const scopesString = data?.client?.scopes.join(' ') || '';
  const clientSecretDisplay =
    revealedSecrets?.clientSecret ||
    (data?.client?.hasClientSecretConfigured
      ? '<MEME_VALEUR_QUE_GENIIS_OAUTH_CLIENT_SECRET>'
      : '<A_GENERER_DANS_CARTE_GENIIS>');
  const webhookSecretDisplay =
    revealedSecrets?.webhookSecret ||
    (data?.client?.hasWebhookSecretConfigured
      ? '<MEME_VALEUR_QUE_WHATSADS_WEBHOOK_SECRET>'
      : '<A_GENERER_DANS_CARTE_GENIIS>');

  const rows: Array<{
    id: string;
    label: string;
    hint: string;
    value: string;
    copyable: boolean;
    status?: string;
  }> = data?.client
    ? [
        {
          id: 'baseUrl',
          label: 'URL de base WhatsAds',
          hint: 'URL active de ce serveur (remplacez par votre domaine final de production si différent)',
          value: liveBaseUrl,
          copyable: Boolean(liveBaseUrl),
        },
        {
          id: 'clientId',
          label: 'Client ID',
          hint: 'Identique à GENIIS_OAUTH_CLIENT_ID (client OAuth actuellement partagé avec Geniis)',
          value: data.client.clientId,
          copyable: true,
        },
        {
          id: 'clientSecret',
          label: 'Client Secret',
          hint: revealedSecrets?.clientSecret
            ? 'Nouveau secret prêt à copier (valable une seule fois à l’écran)'
            : 'Identique à GENIIS_OAUTH_CLIENT_SECRET (masqué par sécurité — copiez-le lors de la génération dans la carte Geniis)',
          value: clientSecretDisplay,
          copyable: Boolean(revealedSecrets?.clientSecret),
          status: revealedSecrets?.clientSecret
            ? 'Prêt à copier'
            : data.client.hasClientSecretConfigured
              ? 'Configuré'
              : 'À générer',
        },
        {
          id: 'redirectUri',
          label: 'Redirect URI',
          hint: 'Identique à une des URLs de GENIIS_REDIRECT_URIS (ex. <FRONTEND_BRIDGE_ORIGIN>/auth/whatsads/callback)',
          value: effectiveRedirectUri || '<FRONTEND_BRIDGE_ORIGIN>/auth/whatsads/callback',
          copyable: Boolean(effectiveRedirectUri),
        },
        {
          id: 'webhookSecret',
          label: 'Webhook Secret',
          hint: revealedSecrets?.webhookSecret
            ? 'Nouveau secret HMAC prêt à copier (valable une seule fois à l’écran)'
            : 'Identique à WHATSADS_WEBHOOK_SECRET (alias GENIIS_WEBHOOK_SECRET accepté côté serveur)',
          value: webhookSecretDisplay,
          copyable: Boolean(revealedSecrets?.webhookSecret),
          status: revealedSecrets?.webhookSecret
            ? 'Prêt à copier'
            : data.client.hasWebhookSecretConfigured
              ? 'Actif'
              : 'Inactif',
        },
        {
          id: 'scopes',
          label: 'Scopes OAuth',
          hint: 'Scopes requis pour le modal, Studio Créa, les stats et les vitrines',
          value: scopesString,
          copyable: Boolean(scopesString),
        },
        {
          id: 'embedUrl',
          label: 'URL Modal /bridge/workspace',
          hint: 'À charger dans le grand modal Genuis SEO (et via relais côté plugin WordPress)',
          value: data.genuisSeoEndpoints?.workspaceEmbedUrl || `${liveBaseUrl}/bridge/workspace`,
          copyable: true,
        },
        {
          id: 'ssoTicketUrl',
          label: 'URL SSO Ticket (serveur)',
          hint: 'POST Bearer serveur-à-serveur pour ouvrir WhatsAds sans reconnexion',
          value: data.genuisSeoEndpoints?.ssoTicket || `${liveBaseUrl}/api/v1/bridge/sso-ticket`,
          copyable: true,
        },
      ]
    : [];

  const copyAllBlock = data?.client
    ? [
        `# Variables serveur Genuis SEO (ne jamais exposer dans WordPress ni côté client)`,
        `WHATSADS_BASE_URL=${liveBaseUrl}`,
        `WHATSADS_CLIENT_ID=${data.client.clientId}`,
        `WHATSADS_CLIENT_SECRET=${clientSecretDisplay}`,
        `WHATSADS_REDIRECT_URI=${effectiveRedirectUri || '<FRONTEND_BRIDGE_ORIGIN>/auth/whatsads/callback'}`,
        `WHATSADS_WEBHOOK_SECRET=${webhookSecretDisplay}`,
        `WHATSADS_OAUTH_SCOPES="${scopesString}"`,
        `WHATSADS_MODAL_EMBED_URL=${data.genuisSeoEndpoints?.workspaceEmbedUrl || `${liveBaseUrl}/bridge/workspace`}`,
        `WHATSADS_SSO_TICKET_URL=${data.genuisSeoEndpoints?.ssoTicket || `${liveBaseUrl}/api/v1/bridge/sso-ticket`}`,
      ].join('\n')
    : '';

  return (
    <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-5 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
            <Globe className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              Genuis SEO — Variables, Modal Campagnes &amp; SSO (Web + WordPress)
            </h3>
            <p className="text-xs text-slate-500">
              Configuration dédiée exclusivement à la plateforme <strong>Genuis SEO</strong> et à son relais pour le plugin WordPress.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {copyAllBlock && (
            <button
              type="button"
              onClick={() => void copyValue('gseo_all', copyAllBlock)}
              className="px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              {copiedKey === 'gseo_all' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedKey === 'gseo_all' ? 'Bloc copié' : 'Tout copier'}
            </button>
          )}
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualiser
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium">
          {error}
        </div>
      )}

      {data && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
            <span className="text-[11px] font-bold text-slate-500 block">
              URL Genuis SEO déclarée (GENUIS_SEO_APP_URL / GENIIS_SEO_APP_URL)
            </span>
            <code className="font-mono text-slate-900 break-all block mt-0.5">
              {data.genuisSeoAppUrl || 'Non renseignée'}
            </code>
          </div>
          <div className="p-3.5 rounded-2xl bg-emerald-50/60 border border-emerald-200 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <span className="text-[11px] text-emerald-950">
              <strong>Plugin WordPress :</strong> ne mettez aucune clé ni secret WhatsAds dans WordPress. Le plugin passe uniquement par le relais serveur Genuis SEO.
            </span>
          </div>
        </div>
      )}

      {data?.client && (
        <div className="space-y-3 text-xs">
          {data.client.redirectUris.length > 1 && (
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="font-bold text-slate-700">Redirect URI à copier :</span>
              <select
                value={effectiveRedirectUri}
                onChange={(e) => setSelectedRedirectUri(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-[11px] text-slate-800"
              >
                {data.client.redirectUris.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-2">
            {rows.map((row) => (
              <div
                key={row.id}
                className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 flex items-start sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-slate-900">{row.label}</span>
                    {row.status && (
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                          row.status === 'Prêt à copier' || row.status === 'Configuré' || row.status === 'Actif'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-amber-50 text-amber-700 border-amber-200'
                        }`}
                      >
                        {row.status}
                      </span>
                    )}
                  </div>
                  <code className="block font-mono text-[11px] text-slate-800 break-all mt-0.5">
                    {row.value}
                  </code>
                  <span className="block text-[10px] text-slate-500 mt-0.5">{row.hint}</span>
                </div>
                {row.copyable && (
                  <button
                    type="button"
                    onClick={() => void copyValue(`gseo_row_${row.id}`, row.value)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold shrink-0 inline-flex items-center gap-1"
                  >
                    {copiedKey === `gseo_row_${row.id}` ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    Copier
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {data?.genuisSeoEndpoints && (
        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
          <span className="font-bold text-slate-800 block">
            Liens &amp; Endpoints dédiés Genuis SEO
          </span>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 font-mono text-[11px]">
            {Object.entries(data.genuisSeoEndpoints).map(([key, url]) => (
              <div
                key={key}
                className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2"
                title={url}
              >
                <div className="min-w-0">
                  <span className="block font-sans text-[10px] font-semibold text-slate-500 truncate">
                    {GENUIS_SEO_ENDPOINT_LABELS[key] || key}
                  </span>
                  <span className="block text-slate-800 truncate">{url}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void copyValue(`gseo_ep_${key}`, url)}
                  className="text-slate-400 hover:text-slate-800 shrink-0"
                  title="Copier"
                >
                  {copiedKey === `gseo_ep_${key}` ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
