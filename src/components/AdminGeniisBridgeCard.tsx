import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Link2,
  RefreshCw,
  ShieldCheck,
  Webhook,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { toFrenchErrorMessage } from '../lib/errorMessages.ts';
import { formatSmartMoney } from '../lib/formatters.ts';
import type {
  SharedBridgeAdminConfig,
  SharedRevealedBridgeSecrets,
} from './AdminBridgeSection.tsx';

interface AdminGeniisBridgeCardProps {
  data: SharedBridgeAdminConfig | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  revealedSecrets: SharedRevealedBridgeSecrets | null;
  onRevealedSecrets: (secrets: SharedRevealedBridgeSecrets | null) => void;
}

export function AdminGeniisBridgeCard({
  data,
  loading,
  error,
  onRefresh,
  revealedSecrets,
  onRevealedSecrets,
}: AdminGeniisBridgeCardProps) {
  const [rotating, setRotating] = useState(false);
  const [localErr, setLocalErr] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [editingUris, setEditingUris] = useState(false);
  const [urisDraft, setUrisDraft] = useState('');
  const [savingUris, setSavingUris] = useState(false);
  const [uriSuccess, setUriSuccess] = useState<string | null>(null);
  const [selectedRedirectUri, setSelectedRedirectUri] = useState<string>('');

  useEffect(() => {
    const uris = data?.client?.redirectUris || [];
    if (uris.length > 0) {
      setUrisDraft(uris.join('\n'));
      setSelectedRedirectUri((prev) => (prev && uris.includes(prev) ? prev : uris[0]));
    }
  }, [data?.client?.redirectUris]);

  const err = localErr || error;

  const copyValue = async (label: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(label);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {}
  };

  const handleSaveRedirectUris = async () => {
    setSavingUris(true);
    setLocalErr(null);
    setUriSuccess(null);
    try {
      const res = await apiRequest<{ ok: boolean; redirectUris: string[] }>(
        '/api/v1/bridge/admin/redirect-uris',
        {
          method: 'PUT',
          body: { redirectUris: urisDraft },
        }
      );
      setUrisDraft(res.redirectUris.join('\n'));
      setEditingUris(false);
      setUriSuccess(`${res.redirectUris.length} URI(s) de rappel enregistrée(s).`);
      setTimeout(() => setUriSuccess(null), 3000);
      onRefresh();
    } catch (e) {
      setLocalErr(toFrenchErrorMessage(e));
    } finally {
      setSavingUris(false);
    }
  };

  const handleRotateSecrets = async (
    rotateClientSecret = true,
    rotateWebhookSecret = true
  ) => {
    setRotating(true);
    setLocalErr(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        clientId: string;
        clientSecret: string | null;
        webhookSecret: string | null;
      }>('/api/v1/bridge/admin/rotate-secrets', {
        method: 'POST',
        body: { rotateClientSecret, rotateWebhookSecret },
      });
      onRevealedSecrets({
        clientSecret: res.clientSecret,
        webhookSecret: res.webhookSecret,
      });
      onRefresh();
    } catch (e) {
      setLocalErr(toFrenchErrorMessage(e));
    } finally {
      setRotating(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-5 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-slate-900 text-emerald-400 flex items-center justify-center shrink-0">
            <Link2 className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              Geniis — Pont Natif (OAuth 2.0 PKCE + Studio + Checkout + Webhooks)
            </h3>
            <p className="text-xs text-slate-500">
              Pont natif reliant la plateforme <strong>Geniis</strong> aux campagnes, au Studio IA et au Wallet WhatsAds.
            </p>
          </div>
        </div>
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

      {err && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium">
          {err}
        </div>
      )}

      {(data?.envOverrides?.clientSecretRotated ||
        data?.envOverrides?.webhookSecretRotated ||
        data?.envOverrides?.redirectUrisManaged) && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-950 font-medium">
          {[
            (data.envOverrides.clientSecretRotated || data.envOverrides.webhookSecretRotated) &&
              'Secrets régénérés depuis cette interface (prioritaires sur d’anciennes valeurs .env).',
            data.envOverrides.redirectUrisManaged &&
              'Redirect URIs gérées manuellement depuis cette interface (les anciennes URIs .env ne sont plus réinjectées).',
          ]
            .filter(Boolean)
            .join(' ')}{' '}
          Pensez à garder Geniis et Genuis SEO synchronisés.
        </div>
      )}

      {revealedSecrets && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-3 text-xs">
          <div className="flex items-center gap-2 font-extrabold text-amber-950">
            <KeyRound className="w-4 h-4 text-amber-700" />
            Nouveaux secrets générés (affichés une seule fois — à copier dans Geniis)
          </div>
          {revealedSecrets.clientSecret && (
            <div className="flex items-center justify-between gap-2 bg-white border border-amber-200 rounded-xl px-3 py-2">
              <div className="min-w-0">
                <span className="text-[11px] font-bold text-slate-500 block">GENIIS_OAUTH_CLIENT_SECRET</span>
                <code className="font-mono text-slate-900 break-all">{revealedSecrets.clientSecret}</code>
              </div>
              <button
                type="button"
                onClick={() => copyValue('clientSecret', revealedSecrets.clientSecret!)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-900 text-white font-bold shrink-0 inline-flex items-center gap-1"
              >
                {copiedKey === 'clientSecret' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                Copier
              </button>
            </div>
          )}
          {revealedSecrets.webhookSecret && (
            <div className="flex items-center justify-between gap-2 bg-white border border-amber-200 rounded-xl px-3 py-2">
              <div className="min-w-0">
                <span className="text-[11px] font-bold text-slate-500 block">WHATSADS_WEBHOOK_SECRET</span>
                <code className="font-mono text-slate-900 break-all">{revealedSecrets.webhookSecret}</code>
              </div>
              <button
                type="button"
                onClick={() => copyValue('webhookSecret', revealedSecrets.webhookSecret!)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-900 text-white font-bold shrink-0 inline-flex items-center gap-1"
              >
                {copiedKey === 'webhookSecret' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                Copier
              </button>
            </div>
          )}
        </div>
      )}

      {data?.client && (() => {
        const liveBaseUrl =
          data.baseUrl || (typeof window !== 'undefined' ? window.location.origin : '');
        const effectiveRedirectUri =
          selectedRedirectUri || data.client.redirectUris[0] || '';
        const scopesString = data.client.scopes.join(' ');
        const clientSecretDisplay =
          revealedSecrets?.clientSecret ||
          (data.client.hasClientSecretConfigured
            ? '<VALEUR_DE_GENIIS_OAUTH_CLIENT_SECRET>'
            : '<NON_GENERE>');
        const webhookSecretDisplay =
          revealedSecrets?.webhookSecret ||
          (data.client.hasWebhookSecretConfigured
            ? '<VALEUR_DE_WHATSADS_WEBHOOK_SECRET>'
            : '<NON_GENERE>');
        const geniisEnvRows: Array<{
          id: string;
          label: string;
          hint: string;
          value: string;
          copyable: boolean;
          statusTag?: string;
        }> = [
          {
            id: 'baseUrl',
            label: 'URL de base WhatsAds (pour Geniis)',
            hint: 'URL active de ce serveur WhatsAds',
            value: liveBaseUrl,
            copyable: Boolean(liveBaseUrl),
          },
          {
            id: 'clientId',
            label: 'Client ID Geniis',
            hint: 'Identique à GENIIS_OAUTH_CLIENT_ID',
            value: data.client.clientId,
            copyable: true,
          },
          {
            id: 'clientSecret',
            label: 'Client Secret Geniis',
            hint: revealedSecrets?.clientSecret
              ? 'Nouveau secret affiché une seule fois — copiez-le maintenant dans Geniis'
              : 'Identique à GENIIS_OAUTH_CLIENT_SECRET (masqué — régénérez ci-dessous pour en afficher un nouveau)',
            value: clientSecretDisplay,
            copyable: Boolean(revealedSecrets?.clientSecret),
            statusTag: revealedSecrets?.clientSecret
              ? 'Prêt à copier'
              : data.client.hasClientSecretConfigured
                ? 'Configuré'
                : 'À générer',
          },
          {
            id: 'redirectUri',
            label: 'Redirect URI Geniis',
            hint: 'Identique à une des URLs de GENIIS_REDIRECT_URIS (partagée avec les origines autorisées du modal Genuis SEO)',
            value: effectiveRedirectUri || '<GENIIS_ORIGIN>/auth/whatsads/callback',
            copyable: Boolean(effectiveRedirectUri),
          },
          {
            id: 'webhookSecret',
            label: 'Webhook Secret Geniis',
            hint: revealedSecrets?.webhookSecret
              ? 'Nouveau secret HMAC affiché une seule fois — copiez-le maintenant dans Geniis'
              : 'Identique à WHATSADS_WEBHOOK_SECRET (alias GENIIS_WEBHOOK_SECRET accepté côté serveur)',
            value: webhookSecretDisplay,
            copyable: Boolean(revealedSecrets?.webhookSecret),
            statusTag: revealedSecrets?.webhookSecret
              ? 'Prêt à copier'
              : data.client.hasWebhookSecretConfigured
                ? 'Configuré'
                : 'À générer',
          },
          {
            id: 'scopes',
            label: 'Scopes OAuth Geniis',
            hint: 'Liste complète séparée par des espaces',
            value: scopesString,
            copyable: Boolean(scopesString),
          },
        ];
        const copyAllText = [
          `# Variables serveur Geniis uniquement -> WhatsAds`,
          `GENIIS_WHATSADS_BASE_URL=${liveBaseUrl}`,
          `GENIIS_OAUTH_CLIENT_ID=${data.client.clientId}`,
          `GENIIS_OAUTH_CLIENT_SECRET=${clientSecretDisplay}`,
          `GENIIS_REDIRECT_URI=${effectiveRedirectUri || '<GENIIS_ORIGIN>/auth/whatsads/callback'}`,
          `WHATSADS_WEBHOOK_SECRET=${webhookSecretDisplay}`,
          `GENIIS_OAUTH_SCOPES="${scopesString}"`,
        ].join('\n');

        return (
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-extrabold text-slate-900">
                  Variables à copier dans Geniis uniquement (serveur)
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Paramètres strictement réservés à la plateforme <strong>Geniis</strong> (OAuth PKCE, Studio, Checkout, Vitrines, Autopilot, Webhooks).
                </p>
              </div>
              <button
                type="button"
                onClick={() => void copyValue('geniisAllEnv', copyAllText)}
                className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1.5 shrink-0"
              >
                {copiedKey === 'geniisAllEnv' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" /> Copié
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" /> Tout copier
                  </>
                )}
              </button>
            </div>

            {data.client.redirectUris.length > 1 && (
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="font-semibold text-slate-600">Redirect URI Geniis :</span>
                <select
                  value={effectiveRedirectUri}
                  onChange={(e) => setSelectedRedirectUri(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] text-slate-800"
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
              {geniisEnvRows.map((row) => (
                <div
                  key={row.id}
                  className="bg-white border border-slate-200 rounded-xl px-3 py-2 flex items-start sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-slate-900">{row.label}</span>
                      {row.statusTag && (
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                            row.statusTag === 'Prêt à copier'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : row.statusTag === 'Configuré'
                                ? 'bg-slate-50 text-slate-600 border-slate-200'
                                : 'bg-amber-50 text-amber-700 border-amber-200'
                          }`}
                        >
                          {row.statusTag}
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
                      onClick={() => void copyValue(`genv_${row.id}`, row.value)}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold shrink-0 inline-flex items-center gap-1"
                    >
                      {copiedKey === `genv_${row.id}` ? (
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
        );
      })()}

      {data?.client && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-700">Client ID OAuth 2.0</span>
              <span className="font-mono font-extrabold text-emerald-700">{data.client.clientId}</span>
            </div>
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="font-bold text-slate-700">
                  Redirect URIs de Geniis autorisées (Callback OAuth2)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setEditingUris((v) => !v);
                    setUrisDraft((data.client?.redirectUris || []).join('\n'));
                  }}
                  className="text-[11px] font-bold text-emerald-700 hover:text-emerald-800 underline"
                >
                  {editingUris ? 'Annuler' : 'Modifier'}
                </button>
              </div>
              <p className="text-[11px] text-slate-500 mb-1.5">
                URL(s) de votre plateforme Geniis (dev &amp; serveur de prod) vers lesquelles WhatsAds renvoie le code OAuth2.
              </p>

              {uriSuccess && (
                <div className="mb-2 px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800">
                  {uriSuccess}
                </div>
              )}

              {editingUris ? (
                <div className="space-y-2">
                  <textarea
                    rows={4}
                    value={urisDraft}
                    onChange={(e) => setUrisDraft(e.target.value)}
                    placeholder="https://app.geniis.io/auth/whatsads/callback"
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 font-mono text-[11px] text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] text-slate-500">Une URL HTTPS complète par ligne.</span>
                    <button
                      type="button"
                      disabled={savingUris}
                      onClick={() => void handleSaveRedirectUris()}
                      className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-[11px] font-bold"
                    >
                      {savingUris ? 'Enregistrement...' : 'Enregistrer les URIs'}
                    </button>
                  </div>
                </div>
              ) : (
                <ul className="space-y-1 font-mono text-[11px] text-slate-600 break-all">
                  {data.client.redirectUris.map((u) => (
                    <li key={u} className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5">
                      {u}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="flex items-center justify-between pt-1">
              <span className="text-slate-600">
                Client Secret :{' '}
                <strong className={data.client.hasClientSecretConfigured ? 'text-emerald-700' : 'text-amber-700'}>
                  {data.client.hasClientSecretConfigured ? 'Configuré (hash scrypt)' : 'Non généré'}
                </strong>
              </span>
              <span className="text-slate-600">
                Webhook HMAC :{' '}
                <strong className={data.client.hasWebhookSecretConfigured ? 'text-emerald-700' : 'text-amber-700'}>
                  {data.client.hasWebhookSecretConfigured ? 'Actif' : 'Inactif'}
                </strong>
              </span>
            </div>
            <div className="space-y-2">
              <button
                type="button"
                disabled={rotating}
                onClick={() => void handleRotateSecrets(true, true)}
                className="w-full h-10 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold inline-flex items-center justify-center gap-2"
              >
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                {rotating ? 'Génération...' : 'Régénérer Client Secret & Webhook Secret'}
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={rotating}
                  onClick={() => void handleRotateSecrets(true, false)}
                  className="h-8 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 font-bold text-[11px]"
                >
                  Client Secret seul
                </button>
                <button
                  type="button"
                  disabled={rotating}
                  onClick={() => void handleRotateSecrets(false, true)}
                  className="h-8 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 font-bold text-[11px]"
                >
                  Webhook Secret seul
                </button>
              </div>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
            <span className="font-bold text-slate-700 block">
              Endpoints actifs de ce serveur WhatsAds
            </span>
            <div className="space-y-1.5 font-mono text-[11px] text-slate-700">
              {Object.entries(data.endpoints).map(([k, url]) => (
                <div
                  key={k}
                  className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2"
                  title={url}
                >
                  <span className="truncate">
                    <span className="text-slate-400 mr-1.5">{k}:</span>
                    {url}
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyValue(`ep_${k}`, url)}
                    className="text-slate-400 hover:text-slate-700 shrink-0"
                    title="Copier"
                  >
                    {copiedKey === `ep_${k}` ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              ))}
            </div>
            <div className="pt-1 text-[11px] text-slate-500">
              Scopes : <span className="font-mono">{data.client.scopes.join(', ')}</span>
            </div>
            {data.autopilotSummary && (
              <div className="pt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-semibold">
                  Autopilot Agents : {data.autopilotSummary.pending} en attente · {data.autopilotSummary.applied} appliquée(s)
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {data && (data.intents.length > 0 || data.deliveries.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs pt-2">
          <div className="border border-slate-200 rounded-2xl p-4 space-y-2">
            <h4 className="font-extrabold text-slate-800">Dernières intentions Checkout Geniis</h4>
            {data.intents.length === 0 ? (
              <p className="text-slate-500">Aucune intention enregistrée.</p>
            ) : (
              <div className="divide-y divide-slate-100 max-h-48 overflow-y-auto">
                {data.intents.map((it) => (
                  <div key={it.id} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">{it.title}</p>
                      <p className="text-[11px] text-slate-500">
                        {it.channel_type} · {it.billing_model} · {it.status}
                      </p>
                    </div>
                    <span className="font-mono tabular-nums font-bold text-slate-800 shrink-0">
                      {formatSmartMoney(it.estimated_cost_minor, it.currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="border border-slate-200 rounded-2xl p-4 space-y-2">
            <h4 className="font-extrabold text-slate-800 flex items-center gap-1.5">
              <Webhook className="w-3.5 h-3.5 text-emerald-600" /> Journaux Webhooks HMAC-SHA256
            </h4>
            {data.deliveries.length === 0 ? (
              <p className="text-slate-500">Aucun webhook émis pour le moment.</p>
            ) : (
              <div className="divide-y divide-slate-100 max-h-48 overflow-y-auto">
                {data.deliveries.map((del) => (
                  <div key={del.id} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono font-bold text-slate-900 truncate">{del.event_name}</p>
                      <p className="text-[11px] text-slate-500 truncate">{del.target_url}</p>
                    </div>
                    <span
                      className={`font-mono font-bold px-2 py-0.5 rounded shrink-0 ${
                        del.status === 'sent'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {del.http_status || del.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
