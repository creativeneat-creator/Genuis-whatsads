import { useCallback, useEffect, useState } from 'react';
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

interface BridgeAdminConfigResponse {
  client: {
    clientId: string;
    name: string;
    redirectUris: string[];
    scopes: string[];
    hasClientSecretConfigured: boolean;
    hasWebhookSecretConfigured: boolean;
    active: boolean;
    updatedAt: string;
  } | null;
  endpoints: Record<string, string>;
  autopilotSummary?: {
    total: number;
    pending: number;
    applied: number;
  };
  intents: Array<{
    id: string;
    title: string;
    channel_type: string;
    billing_model: string;
    estimated_cost_minor: number;
    currency: string;
    status: string;
    campaign_id: string | null;
    created_at: string;
  }>;
  deliveries: Array<{
    id: string;
    campaign_id: string;
    event_name: string;
    target_url: string;
    status: string;
    http_status: number;
    created_at: string;
  }>;
}

export function AdminGeniisBridgeCard() {
  const [data, setData] = useState<BridgeAdminConfigResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [rotating, setRotating] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [editingUris, setEditingUris] = useState(false);
  const [urisDraft, setUrisDraft] = useState('');
  const [savingUris, setSavingUris] = useState(false);
  const [uriSuccess, setUriSuccess] = useState<string | null>(null);
  const [revealedSecrets, setRevealedSecrets] = useState<{
    clientSecret: string | null;
    webhookSecret: string | null;
  } | null>(null);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const res = await apiRequest<BridgeAdminConfigResponse>('/api/v1/bridge/admin/config');
      setData(res);
      if (res.client?.redirectUris) {
        setUrisDraft(res.client.redirectUris.join('\n'));
      }
    } catch (e) {
      setErr(toFrenchErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const copyValue = async (label: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(label);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {}
  };

  const handleSaveRedirectUris = async () => {
    setSavingUris(true);
    setErr(null);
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
      setUriSuccess(`${res.redirectUris.length} URI(s) de rappel Geniis enregistrée(s).`);
      setTimeout(() => setUriSuccess(null), 3000);
      await loadConfig();
    } catch (e) {
      setErr(toFrenchErrorMessage(e));
    } finally {
      setSavingUris(false);
    }
  };

  const handleRotateSecrets = async () => {
    setRotating(true);
    setErr(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        clientId: string;
        clientSecret: string | null;
        webhookSecret: string | null;
      }>('/api/v1/bridge/admin/rotate-secrets', {
        method: 'POST',
        body: { rotateClientSecret: true, rotateWebhookSecret: true },
      });
      setRevealedSecrets({
        clientSecret: res.clientSecret,
        webhookSecret: res.webhookSecret,
      });
      await loadConfig();
    } catch (e) {
      setErr(toFrenchErrorMessage(e));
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
              Geniis Native Bridge (OAuth 2.0 PKCE + Studio + Checkout + Webhooks)
            </h3>
            <p className="text-xs text-slate-500">
              Pont natif reliant les entreprises de la plateforme Geniis aux campagnes, au Studio IA et au Wallet WhatsAds.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadConfig()}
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
                    placeholder="https://geniis.onrender.com/auth/whatsads/callback"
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
            <button
              type="button"
              disabled={rotating}
              onClick={handleRotateSecrets}
              className="w-full h-10 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold inline-flex items-center justify-center gap-2"
            >
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              {rotating ? 'Génération...' : 'Générer / Régénérer Client Secret & Webhook Secret'}
            </button>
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
