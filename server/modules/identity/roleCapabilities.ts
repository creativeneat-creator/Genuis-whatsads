import { getDb } from '../../db/client.ts';

export interface RoleCapabilityDefinition {
  label: string;
  description: string;
  capabilities: Record<string, boolean>;
}

export const DEFAULT_ROLE_CAPABILITIES: Record<string, RoleCapabilityDefinition> = {
  super_admin: {
    label: 'Super Administrateur',
    description: 'Accès sans restriction à l’intégralité des modules, de la trésorerie et de la configuration système.',
    capabilities: {
      view_treasury: true,
      approve_payouts: true,
      manage_payment_methods: true,
      moderate_campaigns: true,
      inspect_users: true,
      manage_user_roles: true,
      resolve_disputes: true,
      view_telemetry_traffic: true,
      manage_pricing_matrix: true,
      verify_influencers: true,
      system_settings_oauth: true,
    },
  },
  financier: {
    label: 'Responsable Financier',
    description: 'Gestion exclusive des flux financiers : trésorerie, retraits éditeurs/agences, modes de paiement et litiges.',
    capabilities: {
      view_treasury: true,
      approve_payouts: true,
      manage_payment_methods: true,
      moderate_campaigns: false,
      inspect_users: false,
      manage_user_roles: false,
      resolve_disputes: true,
      view_telemetry_traffic: false,
      manage_pricing_matrix: false,
      verify_influencers: false,
      system_settings_oauth: false,
    },
  },
  superviseur: {
    label: 'Superviseur Opérationnel',
    description: 'Contrôle opérationnel des campagnes, inspection des utilisateurs, audit influenceurs et monitoring de trafic.',
    capabilities: {
      view_treasury: false,
      approve_payouts: false,
      manage_payment_methods: false,
      moderate_campaigns: true,
      inspect_users: true,
      manage_user_roles: false,
      resolve_disputes: true,
      view_telemetry_traffic: true,
      manage_pricing_matrix: false,
      verify_influencers: true,
      system_settings_oauth: false,
    },
  },
  ops_admin: {
    label: 'Administrateur Opérations',
    description: 'Supervision technique et opérationnelle avec gestion des rôles et modération des campagnes.',
    capabilities: {
      view_treasury: true,
      approve_payouts: true,
      manage_payment_methods: true,
      moderate_campaigns: true,
      inspect_users: true,
      manage_user_roles: true,
      resolve_disputes: true,
      view_telemetry_traffic: true,
      manage_pricing_matrix: true,
      verify_influencers: true,
      system_settings_oauth: false,
    },
  },
  finance_admin: {
    label: 'Administrateur Finance',
    description: 'Pilotage financier approfondi incluant la grille tarifaire et les arbitrages de trésorerie.',
    capabilities: {
      view_treasury: true,
      approve_payouts: true,
      manage_payment_methods: true,
      moderate_campaigns: false,
      inspect_users: true,
      manage_user_roles: false,
      resolve_disputes: true,
      view_telemetry_traffic: false,
      manage_pricing_matrix: true,
      verify_influencers: false,
      system_settings_oauth: false,
    },
  },
  moderator: {
    label: 'Modérateur de Campagnes',
    description: 'Vérification de conformité des visuels et liens de diffusion WhatsApp.',
    capabilities: {
      view_treasury: false,
      approve_payouts: false,
      manage_payment_methods: false,
      moderate_campaigns: true,
      inspect_users: false,
      manage_user_roles: false,
      resolve_disputes: false,
      view_telemetry_traffic: false,
      manage_pricing_matrix: false,
      verify_influencers: true,
      system_settings_oauth: false,
    },
  },
  support: {
    label: 'Support Client & Médiation',
    description: 'Accompagnement des utilisateurs et traitement des litiges.',
    capabilities: {
      view_treasury: false,
      approve_payouts: false,
      manage_payment_methods: false,
      moderate_campaigns: false,
      inspect_users: true,
      manage_user_roles: false,
      resolve_disputes: true,
      view_telemetry_traffic: false,
      manage_pricing_matrix: false,
      verify_influencers: false,
      system_settings_oauth: false,
    },
  },
  compliance_officer: {
    label: 'Officier de Conformité',
    description: 'Contrôle KYC, audit des statuts WhatsApp et certification des influenceurs.',
    capabilities: {
      view_treasury: false,
      approve_payouts: false,
      manage_payment_methods: false,
      moderate_campaigns: false,
      inspect_users: true,
      manage_user_roles: false,
      resolve_disputes: true,
      view_telemetry_traffic: false,
      manage_pricing_matrix: false,
      verify_influencers: true,
      system_settings_oauth: false,
    },
  },
  analyst: {
    label: 'Analyste Données & Trafic',
    description: 'Consultation des tableaux de bord télémétrie et cartes de trafic mondial.',
    capabilities: {
      view_treasury: false,
      approve_payouts: false,
      manage_payment_methods: false,
      moderate_campaigns: false,
      inspect_users: false,
      manage_user_roles: false,
      resolve_disputes: false,
      view_telemetry_traffic: true,
      manage_pricing_matrix: false,
      verify_influencers: false,
      system_settings_oauth: false,
    },
  },
};

export function getEffectiveRoleCapabilities(role: string): Record<string, boolean> {
  const defaults = DEFAULT_ROLE_CAPABILITIES[role]?.capabilities;
  if (!defaults) return {};
  if (role === 'super_admin') return { ...defaults };

  try {
    const db = getDb();
    const row = db
      .prepare('SELECT value FROM system_settings WHERE key = ?')
      .get(`role_caps_${role}`) as { value: string } | undefined;
    if (row?.value) {
      const parsed = JSON.parse(row.value) as Record<string, unknown>;
      const merged: Record<string, boolean> = { ...defaults };
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'boolean') merged[k] = v;
      }
      return merged;
    }
  } catch {
    // Fallback to defaults if system_settings unavailable or malformed JSON
  }
  return { ...defaults };
}
