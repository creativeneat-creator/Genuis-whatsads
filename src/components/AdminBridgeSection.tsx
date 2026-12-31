import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api.ts';
import { toFrenchErrorMessage } from '../lib/errorMessages.ts';
import { AdminGenuisSeoBridgeCard } from './AdminGenuisSeoBridgeCard.tsx';
import { AdminGeniisBridgeCard } from './AdminGeniisBridgeCard.tsx';

export interface SharedBridgeAdminConfig {
  baseUrl?: string;
  allowedOrigins?: string[];
  genuisSeoAppUrl?: string | null;
  envOverrides?: {
    clientSecretRotated: boolean;
    webhookSecretRotated: boolean;
    redirectUrisManaged: boolean;
    envClientSecretSet: boolean;
    envWebhookSecretSet: boolean;
  };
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
  genuisSeoEndpoints?: Record<string, string>;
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

export interface SharedRevealedBridgeSecrets {
  clientSecret: string | null;
  webhookSecret: string | null;
}

/**
 * Loads /api/v1/bridge/admin/config ONCE and shares it across the separate
 * Genuis SEO and Geniis cards (halves network calls & Supabase egress).
 */
export function AdminBridgeSection() {
  const [data, setData] = useState<SharedBridgeAdminConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [revealedSecrets, setRevealedSecrets] = useState<SharedRevealedBridgeSecrets | null>(null);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const res = await apiRequest<SharedBridgeAdminConfig>('/api/v1/bridge/admin/config');
      setData(res);
    } catch (e) {
      setErr(toFrenchErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  return (
    <div className="space-y-6">
      <AdminGenuisSeoBridgeCard
        data={data}
        loading={loading}
        error={err}
        onRefresh={() => void loadConfig()}
        revealedSecrets={revealedSecrets}
      />
      <AdminGeniisBridgeCard
        data={data}
        loading={loading}
        error={err}
        onRefresh={() => void loadConfig()}
        revealedSecrets={revealedSecrets}
        onRevealedSecrets={setRevealedSecrets}
      />
    </div>
  );
}
