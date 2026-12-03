import React, { useEffect, useState } from 'react';
import {
  X,
  User,
  Shield,
  ShieldCheck,
  ShieldAlert,
  Wallet,
  Megaphone,
  Clock,
  AlertTriangle,
  Building2,
  Phone,
  Mail,
  MapPin,
  CheckCircle2,
  Ban,
  Trash2,
  RefreshCw,
  ExternalLink,
  DollarSign,
  FileText,
  BadgeCheck,
  CreditCard,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { PayoutPreference } from '../types/whatsads.ts';
import { ConfirmModal, type ConfirmModalState } from './ConfirmModal.tsx';

interface UserDossier {
  user: {
    id: string;
    email: string;
    phone?: string | null;
    role: string;
    full_name: string;
    country_code: string;
    preferred_language: string;
    email_verified: boolean;
    phone_verified: boolean;
    mfa_enabled: boolean;
    kyc_status: string;
    status: string;
    created_at: string;
    updated_at: string;
  };
  publisherProfile?: {
    id: string;
    public_name: string;
    avatar_url?: string | null;
    bio?: string | null;
    country_code: string;
    city?: string | null;
    declared_audience_size: number;
    trust_score: number;
    base_rate_cpc_minor: number;
    base_rate_cpl_minor: number;
    base_rate_cpa_minor: number;
    base_rate_forfait_minor: number;
    currency: string;
    verification_status: string;
    is_premium: boolean;
    publisher_tier?: string;
    publisher_tier_label?: string;
    tier_price_percent?: number;
    influencer_status?: string;
    influencer_requested_tier?: string | null;
    influencer_review_note?: string | null;
    influencer_evidence?: {
      socialLinks?: Array<{ platform: string; url: string; handle: string; followers: number }>;
      proofUrl?: string;
      audienceNote?: string;
    } | null;
  } | null;
  publisherChannels?: Array<{
    id: string;
    channel_type: string;
    handle_or_name: string;
    declared_reach: number;
    active: boolean;
  }>;
  reputationHistory?: Array<{
    id: string;
    score: number;
    factors_json: string;
    computed_at: string;
  }>;
  advertiserProfile?: {
    id: string;
    company_name: string;
    sector: string;
    website_url?: string | null;
    logo_url?: string | null;
    brand_color?: string | null;
    tax_id?: string | null;
    billing_address?: string | null;
    phone?: string | null;
    verified_business: boolean;
  } | null;
  organizations?: Array<{
    id: string;
    name: string;
    org_type: string;
    member_role: string;
    client_fee_bps?: number;
  }>;
  wallets: Array<{
    id: string;
    currency: string;
    owner_type?: string;
    balance_available_minor: number;
    balance_escrow_minor: number;
    balance_pending_maturation_minor: number;
    spent_minor?: number;
    paid_minor?: number;
    locked_dispute_minor?: number;
  }>;
  ledgerEntries: Array<{
    id: string;
    transaction_id: string;
    entry_type?: string;
    direction?: string;
    bucket?: string;
    description?: string;
    amount_minor: number;
    tx_type: string;
    reference_type: string;
    reference_id: string;
    created_at: string;
  }>;
  campaigns?: Array<{
    id: string;
    title: string;
    billing_model: string;
    budget_total_minor: number;
    budget_spent_minor: number;
    currency: string;
    status: string;
    moderation_status: string;
    created_at: string;
  }>;
  reservations?: Array<{
    id: string;
    campaign_title: string;
    billing_model: string;
    unit_price_minor: number;
    status: string;
    payout_minor?: number;
    allocated_budget_minor?: number;
    created_at: string;
  }>;
  auditLogs?: Array<{
    id: string;
    action: string;
    created_at: string;
    details_json?: string;
  }>;
  fraudAlerts?: Array<{
    id: string;
    alert_type: string;
    severity: string;
    reason: string;
    status: string;
    created_at: string;
  }>;
  payoutPreference?: PayoutPreference | null;
  payouts?: Array<{
    id: string;
    provider: string;
    payout_method_type?: string | null;
    payout_account_name?: string | null;
    destination_masked: string;
    net_minor: number;
    currency: string;
    status: string;
    created_at: string;
  }>;
}

interface UserInspectorModalProps {
  userId: string;
  onClose: () => void;
  onActionComplete: () => void;
}

export const UserInspectorModal: React.FC<UserInspectorModalProps> = ({
  userId,
  onClose,
  onActionComplete,
}) => {
  const [dossier, setDossier] = useState<UserDossier | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'profile' | 'wallets' | 'activity' | 'security'>('profile');
  const [actionLoading, setActionLoading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [confirmState, setConfirmState] = useState<ConfirmModalState>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });

  const fetchDossier = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<UserDossier>(`/api/v1/admin/users/${userId}/dossier`);
      setDossier(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Impossible de charger le dossier utilisateur.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDossier();
  }, [userId]);

  const executeUserAction = async (action: 'suspend' | 'activate' | 'sanction' | 'verify_kyc') => {
    setActionLoading(true);
    try {
      await apiRequest(`/api/v1/admin/users/${userId}/action`, {
        method: 'POST',
        body: {
          action,
          kycStatus: action === 'verify_kyc' ? 'verified' : undefined,
        },
      });
      await fetchDossier();
      onActionComplete();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erreur action administrative.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleUserAction = (action: 'suspend' | 'activate' | 'sanction' | 'verify_kyc') => {
    const labels: Record<typeof action, { title: string; message: string; danger?: boolean }> = {
      verify_kyc: {
        title: 'Certifier le KYC utilisateur',
        message: `Confirmez-vous la certification KYC de ${dossier?.user.full_name || 'cet utilisateur'} ?`,
      },
      suspend: {
        title: 'Suspendre le compte',
        message: `Voulez-vous suspendre temporairement le compte de ${dossier?.user.full_name || 'cet utilisateur'} ?`,
        danger: true,
      },
      sanction: {
        title: 'Sanctionner le compte',
        message: `Confirmez-vous la sanction du compte de ${dossier?.user.full_name || 'cet utilisateur'} ?`,
        danger: true,
      },
      activate: {
        title: 'Réactiver le compte',
        message: `Confirmez-vous la réactivation du compte de ${dossier?.user.full_name || 'cet utilisateur'} ?`,
      },
    };
    const meta = labels[action];
    setConfirmState({
      isOpen: true,
      title: meta.title,
      message: meta.message,
      danger: meta.danger,
      onConfirm: () => executeUserAction(action),
    });
  };

  const handleDeleteUser = () => {
    setConfirmState({
      isOpen: true,
      title: 'Supprimer définitivement cet utilisateur',
      message: `Cette action supprimera définitivement le compte ${dossier?.user.email || ''} et ses données associées. Continuer ?`,
      confirmLabel: 'Supprimer définitivement',
      danger: true,
      onConfirm: async () => {
        setActionLoading(true);
        try {
          await apiRequest(`/api/v1/admin/users/${userId}`, { method: 'DELETE' });
          onActionComplete();
          onClose();
        } catch (err: unknown) {
          setError(err instanceof Error ? err.message : 'Erreur suppression utilisateur.');
        } finally {
          setActionLoading(false);
        }
      },
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-6 bg-slate-950/70 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200">
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Top Header Bar */}
        <div className="p-4 md:p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50/80">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-500 text-white flex items-center justify-center font-bold text-lg shadow-sm overflow-hidden shrink-0">
              {dossier?.publisherProfile?.avatar_url || dossier?.advertiserProfile?.logo_url ? (
                <img
                  src={dossier?.publisherProfile?.avatar_url || dossier?.advertiserProfile?.logo_url || ''}
                  alt={dossier.user.full_name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span>{(dossier?.user.full_name || 'U').charAt(0).toUpperCase()}</span>
              )}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg md:text-xl font-bold text-slate-900 tracking-tight">
                  {dossier?.user.full_name || 'Chargement...'}
                </h2>
                {dossier && (
                  <div className="flex items-center gap-1.5 bg-emerald-50 rounded-xl px-2.5 py-1 border border-emerald-200">
                    <span className="text-[10px] text-emerald-800 font-extrabold uppercase">Rôle :</span>
                    <select
                      value={dossier.user.role}
                      disabled={actionLoading}
                      onChange={(e) => {
                        const nextRole = e.target.value;
                        if (nextRole === dossier.user.role) return;
                        setConfirmState({
                          isOpen: true,
                          title: 'Changer le rôle utilisateur',
                          message: `Confirmez-vous l’attribution du rôle « ${nextRole} » à ${dossier.user.full_name} ?`,
                          onConfirm: async () => {
                            setActionLoading(true);
                            try {
                              await apiRequest(`/api/v1/admin/users/${userId}/action`, {
                                method: 'POST',
                                body: { role: nextRole },
                              });
                              await fetchDossier();
                              onActionComplete();
                            } catch (err: unknown) {
                              setError(err instanceof Error ? err.message : 'Erreur modification de rôle.');
                            } finally {
                              setActionLoading(false);
                            }
                          },
                        });
                      }}
                      className="text-xs font-bold text-emerald-950 bg-transparent border-none outline-none cursor-pointer"
                    >
                      <option value="super_admin">Super Administrateur</option>
                      <option value="advertiser">Annonceur</option>
                      <option value="publisher">Éditeur WhatsApp</option>
                      <option value="agency">Agence Partenaire</option>
                      <option value="financier">Financier (Limité Trésorerie)</option>
                      <option value="superviseur">Superviseur (Limité Opérations)</option>
                      <option value="moderator">Modérateur Campagnes</option>
                      <option value="finance_admin">Admin Finance</option>
                      <option value="ops_admin">Admin Opérations</option>
                      <option value="support">Support Client</option>
                      <option value="compliance_officer">Conformité & KYC</option>
                      <option value="analyst">Analyste Télémétrie</option>
                    </select>
                  </div>
                )}
                {dossier?.user.kyc_status === 'verified' && (
                  <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                    <BadgeCheck className="w-3.5 h-3.5" />
                    KYC Certifié
                  </span>
                )}
                {dossier?.user.status === 'suspended' && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                    Suspendu
                  </span>
                )}
                {dossier?.user.status === 'sanctioned' && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                    Sanctionné
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 font-mono mt-0.5">{userId}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2.5 rounded-2xl bg-white hover:bg-slate-100 text-slate-400 hover:text-slate-700 border border-slate-200 transition-all"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-slate-100 dark:border-slate-800 px-4 md:px-6 bg-white dark:bg-slate-900 overflow-x-auto gap-2 py-2">
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className={`px-3.5 py-2 rounded-2xl text-xs font-bold transition-all whitespace-nowrap flex items-center gap-1.5 ${
              activeTab === 'profile'
                ? 'bg-slate-900 dark:bg-emerald-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <User className="w-3.5 h-3.5" />
            Profil 360°
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('wallets')}
            className={`px-3.5 py-2 rounded-2xl text-xs font-bold transition-all whitespace-nowrap flex items-center gap-1.5 ${
              activeTab === 'wallets'
                ? 'bg-slate-900 dark:bg-emerald-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Wallet className="w-3.5 h-3.5" />
            Trésorerie & Grand Livre ({dossier?.wallets?.length || 0})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('activity')}
            className={`px-3.5 py-2 rounded-2xl text-xs font-bold transition-all whitespace-nowrap flex items-center gap-1.5 ${
              activeTab === 'activity'
                ? 'bg-slate-900 dark:bg-emerald-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Megaphone className="w-3.5 h-3.5" />
            Campagnes & Diffusions
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('security')}
            className={`px-3.5 py-2 rounded-2xl text-xs font-bold transition-all whitespace-nowrap flex items-center gap-1.5 ${
              activeTab === 'security'
                ? 'bg-slate-900 dark:bg-emerald-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            Sécurité & Audit ({dossier?.auditLogs?.length || 0})
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-6">
          {loading && (
            <div className="py-16 text-center text-slate-500 flex flex-col items-center gap-3">
              <RefreshCw className="w-8 h-8 animate-spin text-emerald-600" />
              <span>Chargement du dossier utilisateur...</span>
            </div>
          )}

          {error && (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">
              {error}
            </div>
          )}

          {!loading && dossier && (
            <>
              {/* TAB 1: PROFILE */}
              {activeTab === 'profile' && (
                <div className="space-y-6">
                  {/* Account Basics Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/70">
                      <span className="text-[11px] font-semibold text-slate-500 uppercase block">Contact & Email</span>
                      <p className="font-semibold text-slate-900 mt-1 flex items-center gap-1.5 text-sm">
                        <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                        {dossier.user.email}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        {dossier.user.phone || 'Non renseigné'}
                      </p>
                    </div>

                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/70">
                      <span className="text-[11px] font-semibold text-slate-500 uppercase block">Localisation & Sécurité</span>
                      <p className="font-semibold text-slate-900 mt-1 flex items-center gap-1.5 text-sm">
                        <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
                        Pays : {dossier.user.country_code} ({(dossier.user.preferred_language || 'fr').toUpperCase()})
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Double facteur 2FA : {dossier.user.mfa_enabled ? 'Activé (Sécurisé)' : 'Désactivé'}
                      </p>
                    </div>

                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/70">
                      <span className="text-[11px] font-semibold text-slate-500 uppercase block">Date d'inscription</span>
                      <p className="font-semibold text-slate-900 mt-1 flex items-center gap-1.5 text-sm">
                        <Clock className="w-4 h-4 text-slate-400 shrink-0" />
                        {new Date(dossier.user.created_at).toLocaleDateString('fr-FR', {
                          day: 'numeric',
                          month: 'long',
                          year: 'numeric',
                        })}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">Statut actuel : {dossier.user.status}</p>
                    </div>
                  </div>

                  {/* Role Specific Details: Publisher */}
                  {dossier.user.role === 'publisher' && dossier.publisherProfile && (
                    <div className="p-5 rounded-3xl bg-emerald-50/50 border border-emerald-200/70 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-bold text-emerald-950 text-sm flex items-center gap-2">
                          <BadgeCheck className="w-4 h-4 text-emerald-600" />
                          Détails du Profil Éditeur
                        </h3>
                        <div className="flex flex-wrap items-center gap-2">
                          {dossier.publisherProfile.publisher_tier_label && (
                            <span className="px-3 py-1 rounded-full text-xs font-extrabold bg-white border border-emerald-200 text-emerald-900">
                              {dossier.publisherProfile.publisher_tier_label} ({dossier.publisherProfile.tier_price_percent ?? 100}%)
                            </span>
                          )}
                          <span className="px-3 py-1 rounded-full text-xs font-extrabold bg-emerald-600 text-white shadow-sm">
                            Score de confiance : {dossier.publisherProfile.trust_score}/100
                          </span>
                        </div>
                      </div>

                      {dossier.publisherProfile.influencer_status && dossier.publisherProfile.influencer_status !== 'none' && (
                        <div className="p-3 rounded-2xl bg-white border border-emerald-200 text-xs space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-slate-800">
                              Audit Technique Influenceur :{' '}
                              <span className="font-mono uppercase text-emerald-700">
                                {dossier.publisherProfile.influencer_status}
                              </span>
                            </span>
                            {dossier.publisherProfile.influencer_requested_tier && (
                              <span className="text-[11px] text-slate-500">
                                Rang demandé : {dossier.publisherProfile.influencer_requested_tier}
                              </span>
                            )}
                          </div>
                          {dossier.publisherProfile.influencer_evidence?.socialLinks &&
                            dossier.publisherProfile.influencer_evidence.socialLinks.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {dossier.publisherProfile.influencer_evidence.socialLinks.map((lnk, idx) => (
                                  <span
                                    key={idx}
                                    className="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-medium text-slate-700"
                                  >
                                    {lnk.platform} · {lnk.handle || lnk.url} ({Number(lnk.followers || 0).toLocaleString('fr-FR')})
                                  </span>
                                ))}
                              </div>
                            )}
                          {dossier.publisherProfile.influencer_review_note && (
                            <p className="text-[11px] text-slate-600">
                              Note technique : {dossier.publisherProfile.influencer_review_note}
                            </p>
                          )}
                        </div>
                      )}

                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        <div className="p-3 rounded-2xl bg-white border border-emerald-100">
                          <span className="text-[10px] text-slate-400 font-bold uppercase">Audience certifiée</span>
                          <p className="font-extrabold text-base text-slate-900 mt-0.5">
                            {Number(dossier.publisherProfile.declared_audience_size ?? 0).toLocaleString('fr-FR')} abonnés
                          </p>
                        </div>
                        <div className="p-3 rounded-2xl bg-white border border-emerald-100">
                          <span className="text-[10px] text-slate-400 font-bold uppercase">Tarif de base CPC</span>
                          <p className="font-extrabold text-base text-slate-900 mt-0.5">
                            {Number(dossier.publisherProfile.base_rate_cpc_minor ?? 0).toLocaleString('fr-FR')} {dossier.publisherProfile.currency}
                          </p>
                        </div>
                        <div className="p-3 rounded-2xl bg-white border border-emerald-100">
                          <span className="text-[10px] text-slate-400 font-bold uppercase">Tarif Forfait Statut</span>
                          <p className="font-extrabold text-base text-slate-900 mt-0.5">
                            {Number(dossier.publisherProfile.base_rate_forfait_minor ?? 0).toLocaleString('fr-FR')}{' '}
                            {dossier.publisherProfile.currency}
                          </p>
                        </div>
                        <div className="p-3 rounded-2xl bg-white border border-emerald-100">
                          <span className="text-[10px] text-slate-400 font-bold uppercase">Canaux enregistrés</span>
                          <p className="font-extrabold text-base text-slate-900 mt-0.5">
                            {dossier.publisherChannels?.length || 0} canal(aux)
                          </p>
                        </div>
                      </div>

                      {dossier.publisherChannels && dossier.publisherChannels.length > 0 && (
                        <div className="space-y-2">
                          <span className="text-xs font-bold text-slate-700 block">Canaux WhatsApp déclarés :</span>
                          <div className="space-y-1.5">
                            {dossier.publisherChannels.map((c) => (
                              <div
                                key={c.id}
                                className="p-2.5 rounded-xl bg-white border border-slate-200/80 flex items-center justify-between text-xs"
                              >
                                <span className="font-semibold text-slate-900">{c.handle_or_name}</span>
                                <span className="text-slate-500 font-mono">
                                  {Number(c.declared_reach ?? 0).toLocaleString('fr-FR')} vues moyennes
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Role Specific Details: Advertiser */}
                  {(dossier.user.role === 'advertiser' || dossier.user.role === 'agency') && (
                    <div className="p-5 rounded-3xl bg-blue-50/50 border border-blue-200/70 space-y-4">
                      <h3 className="font-bold text-blue-950 text-sm flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-blue-600" />
                        Données Entreprise & Facturation
                      </h3>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div className="p-3 rounded-2xl bg-white border border-blue-100">
                          <span className="text-[10px] text-slate-400 font-bold uppercase">Entreprise / Marque</span>
                          <p className="font-bold text-slate-900 text-sm mt-0.5">
                            {dossier.advertiserProfile?.company_name || dossier.user.full_name}
                          </p>
                          <span className="text-xs text-slate-500">{dossier.advertiserProfile?.sector || 'Commerce'}</span>
                        </div>
                        <div className="p-3 rounded-2xl bg-white border border-blue-100">
                          <span className="text-[10px] text-slate-400 font-bold uppercase">Identifiant Fiscal (IFU)</span>
                          <p className="font-mono font-bold text-slate-900 text-sm mt-0.5">
                            {dossier.advertiserProfile?.tax_id || 'Non renseigné'}
                          </p>
                          <span className="text-xs text-slate-500">Obligatoire pour factures officielles</span>
                        </div>
                        <div className="p-3 rounded-2xl bg-white border border-blue-100">
                          <span className="text-[10px] text-slate-400 font-bold uppercase">Adresse de facturation</span>
                          <p className="font-semibold text-slate-900 text-xs mt-0.5">
                            {dossier.advertiserProfile?.billing_address || 'Non renseignée'}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Configured Payout Payment Method (Synchronized from User Profile) */}
                  <div className="p-5 rounded-3xl bg-slate-50 border border-slate-200 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                        <CreditCard className="w-4 h-4 text-emerald-600" />
                        Mode de paiement choisi par l’utilisateur (Retraits / Remboursements)
                      </h3>
                      {dossier.payoutPreference ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                          Configuré
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-200 text-slate-600">
                          Non configuré
                        </span>
                      )}
                    </div>

                    {dossier.payoutPreference ? (
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                        <div className="p-3 rounded-2xl bg-white border border-slate-200">
                          <span className="text-[10px] text-slate-400 font-bold uppercase">Type</span>
                          <p className="font-bold text-slate-900 mt-0.5">{dossier.payoutPreference.methodType}</p>
                        </div>
                        <div className="p-3 rounded-2xl bg-white border border-slate-200">
                          <span className="text-[10px] text-slate-400 font-bold uppercase">Opérateur / Banque</span>
                          <p className="font-bold text-emerald-700 mt-0.5">{dossier.payoutPreference.provider}</p>
                        </div>
                        <div className="p-3 rounded-2xl bg-white border border-slate-200">
                          <span className="text-[10px] text-slate-400 font-bold uppercase">Compte / Numéro / IBAN</span>
                          <p className="font-mono font-bold text-slate-900 mt-0.5 break-all">{dossier.payoutPreference.account}</p>
                        </div>
                        <div className="p-3 rounded-2xl bg-white border border-slate-200">
                          <span className="text-[10px] text-slate-400 font-bold uppercase">Titulaire</span>
                          <p className="font-semibold text-slate-900 mt-0.5">
                            {dossier.payoutPreference.accountName || dossier.user.full_name}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500">
                        Cet utilisateur n’a pas encore défini de mode de paiement préféré dans son profil.
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 2: WALLETS & LEDGER */}
              {activeTab === 'wallets' && (
                <div className="space-y-6">
                  {/* Wallets */}
                  {(dossier.wallets || []).length === 0 ? (
                    <div className="p-6 rounded-3xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">
                      Aucun portefeuille actif trouvé pour cet utilisateur pour le moment.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                      {(dossier.wallets || []).map((w) => (
                        <div
                          key={w.id}
                          className="p-4 rounded-3xl bg-gradient-to-br from-slate-900 to-slate-800 text-white shadow-md space-y-3"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                              Portefeuille {w.currency} {w.owner_type ? `(${w.owner_type})` : ''}
                            </span>
                            <Wallet className="w-4 h-4 text-emerald-400" />
                          </div>
                          <div>
                            <span className="text-[11px] text-slate-400 block">Solde disponible</span>
                            <p className="text-2xl font-extrabold text-white">
                              {Number(w.balance_available_minor ?? 0).toLocaleString('fr-FR')}{' '}
                              <span className="text-sm font-normal text-slate-300">{w.currency}</span>
                            </p>
                          </div>
                          <div className="pt-2 border-t border-slate-700/60 grid grid-cols-2 gap-2 text-xs">
                            <div>
                              <span className="text-[10px] text-slate-400 block">Cantonné / Séquestre</span>
                              <span className="font-mono font-semibold text-amber-300">
                                {Number(w.balance_escrow_minor ?? 0).toLocaleString('fr-FR')}
                              </span>
                            </div>
                            <div>
                              <span className="text-[10px] text-slate-400 block">Maturation / Attente</span>
                              <span className="font-mono font-semibold text-blue-300">
                                {Number(w.balance_pending_maturation_minor ?? 0).toLocaleString('fr-FR')}
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Configured Payout Method + Recent Payouts */}
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2.5">
                      <CreditCard className="w-4 h-4 text-emerald-600 shrink-0" />
                      <div>
                        <div className="font-bold text-slate-900">Mode de paiement enregistré (Profil)</div>
                        <div className="text-slate-600">
                          {dossier.payoutPreference
                            ? `${dossier.payoutPreference.provider} (${dossier.payoutPreference.methodType}) · ${dossier.payoutPreference.account}${
                                dossier.payoutPreference.accountName ? ` · ${dossier.payoutPreference.accountName}` : ''
                              }`
                            : 'Aucun mode configuré sur le profil'}
                        </div>
                      </div>
                    </div>
                  </div>

                  {dossier.payouts && dossier.payouts.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-sm font-bold text-slate-900">Demandes de retrait récentes</h3>
                      <div className="space-y-1.5">
                        {dossier.payouts.slice(0, 8).map((po) => (
                          <div
                            key={po.id}
                            className="p-3 rounded-2xl bg-white border border-slate-200 flex items-center justify-between text-xs"
                          >
                            <div>
                              <div className="font-bold text-slate-900">
                                {po.provider} · {po.destination_masked}
                              </div>
                              <div className="text-[11px] text-slate-500 font-mono">
                                {po.created_at ? new Date(po.created_at).toLocaleString('fr-FR') : '—'}
                              </div>
                            </div>
                            <div className="text-right font-mono">
                              <div className="font-bold text-slate-900">
                                {Number(po.net_minor ?? 0).toLocaleString('fr-FR')} {po.currency}
                              </div>
                              <div className="text-[11px] text-emerald-700 font-bold">{po.status}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Ledger entries table */}
                  <div className="space-y-2">
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <FileText className="w-4 h-4 text-slate-600" />
                      Journal immuable à double entrée (25 dernières écritures)
                    </h3>
                    <div className="border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200">
                            <tr>
                              <th className="py-2.5 px-3">Date</th>
                              <th className="py-2.5 px-3">Type Tx</th>
                              <th className="py-2.5 px-3">Sens</th>
                              <th className="py-2.5 px-3 text-right">Montant</th>
                              <th className="py-2.5 px-3">Référence</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {(dossier.ledgerEntries || []).map((le) => {
                              const rawDirection = String(le.entry_type || le.direction || 'DEBIT').toUpperCase();
                              const isCredit = rawDirection === 'CREDIT';
                              return (
                                <tr key={le.id} className="hover:bg-slate-50/70">
                                  <td className="py-2 px-3 text-slate-500 font-mono text-[11px]">
                                    {le.created_at ? new Date(le.created_at).toLocaleString('fr-FR') : '—'}
                                  </td>
                                  <td className="py-2 px-3 font-semibold text-slate-800">
                                    <div>{le.tx_type || 'OPERATION'}</div>
                                    {le.description && (
                                      <div className="text-[10px] text-slate-400 font-normal truncate max-w-[220px]">
                                        {le.description}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-2 px-3">
                                    <span
                                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                        isCredit
                                          ? 'bg-emerald-100 text-emerald-800'
                                          : 'bg-rose-100 text-rose-800'
                                      }`}
                                    >
                                      {rawDirection}
                                    </span>
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">
                                    {Number(le.amount_minor ?? 0).toLocaleString('fr-FR')}
                                  </td>
                                  <td className="py-2 px-3 text-slate-400 font-mono text-[10px]">
                                    {le.reference_type || 'tx'} #{le.reference_id?.slice(0, 8) || le.id?.slice(0, 8)}
                                  </td>
                                </tr>
                              );
                            })}
                            {(!dossier.ledgerEntries || dossier.ledgerEntries.length === 0) && (
                              <tr>
                                <td colSpan={5} className="py-6 text-center text-slate-400">
                                  Aucune écriture comptable enregistrée.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: ACTIVITY */}
              {activeTab === 'activity' && (
                <div className="space-y-4">
                  {dossier.user.role === 'publisher' ? (
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 mb-3">Diffusions & Réservations assignées</h3>
                      <div className="space-y-2">
                        {dossier.reservations?.map((r) => (
                          <div
                            key={r.id}
                            className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 flex items-center justify-between text-xs"
                          >
                            <div>
                              <span className="font-bold text-slate-900 block">{r.campaign_title}</span>
                              <span className="text-slate-500 font-mono">Modèle : {r.billing_model}</span>
                            </div>
                            <div className="text-right">
                              <span className="font-mono font-bold text-emerald-700 block">
                                {Number(r.payout_minor ?? r.allocated_budget_minor ?? 0).toLocaleString('fr-FR')} XOF
                              </span>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-200 text-slate-700">
                                {r.status}
                              </span>
                            </div>
                          </div>
                        ))}
                        {(!dossier.reservations || dossier.reservations.length === 0) && (
                          <p className="text-center py-8 text-slate-400 text-xs">Aucune diffusion assignée pour le moment.</p>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 mb-3">Campagnes créées</h3>
                      <div className="space-y-2">
                        {dossier.campaigns?.map((c) => (
                          <div
                            key={c.id}
                            className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 flex items-center justify-between text-xs"
                          >
                            <div>
                              <span className="font-bold text-slate-900 block text-sm">{c.title}</span>
                              <span className="text-slate-500 font-mono">
                                Modèle : {c.billing_model} • Budget : {Number(c.budget_total_minor ?? 0).toLocaleString('fr-FR')} {c.currency} (Dépensé : {Number(c.budget_spent_minor ?? 0).toLocaleString('fr-FR')})
                              </span>
                            </div>
                            <div className="text-right space-y-1">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold block ${
                                  c.moderation_status === 'approved'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : c.moderation_status === 'needs_revision'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-slate-200 text-slate-700'
                                }`}
                              >
                                Modération : {c.moderation_status}
                              </span>
                              <span className="text-[10px] text-slate-400 block font-mono">{c.status}</span>
                            </div>
                          </div>
                        ))}
                        {(!dossier.campaigns || dossier.campaigns.length === 0) && (
                          <p className="text-center py-8 text-slate-400 text-xs">Aucune campagne créée par cet utilisateur.</p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: SECURITY & AUDIT */}
              {activeTab === 'security' && (
                <div className="space-y-4">
                  <h3 className="text-sm font-bold text-slate-900">Journal d'audit administratif</h3>
                  <div className="space-y-2">
                    {dossier.auditLogs?.map((log, idx) => (
                      <div
                        key={`${log.id}-${idx}`}
                        className="p-3 rounded-2xl bg-slate-50 border border-slate-200/70 flex items-center justify-between text-xs"
                      >
                        <div>
                          <span className="font-bold text-slate-900 block">{log.action}</span>
                          <span className="text-slate-400 font-mono text-[10px]">
                            {new Date(log.created_at).toLocaleString('fr-FR')}
                          </span>
                        </div>
                        {log.details_json && (
                          <span className="text-[10px] text-slate-500 font-mono max-w-xs truncate">
                            {log.details_json}
                          </span>
                        )}
                      </div>
                    ))}
                    {(!dossier.auditLogs || dossier.auditLogs.length === 0) && (
                      <p className="text-center py-8 text-slate-400 text-xs">Aucun journal d'audit pour cet utilisateur.</p>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Administrative Action Footer */}
        {dossier && (
          <div className="p-4 md:p-6 border-t border-slate-200/80 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              {dossier.user.kyc_status !== 'verified' && (
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => handleUserAction('verify_kyc')}
                  className="px-3.5 py-2 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-all shadow-sm flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Certifier KYC
                </button>
              )}

              {dossier.user.status === 'active' ? (
                <>
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => handleUserAction('suspend')}
                    className="px-3.5 py-2 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold transition-all shadow-sm flex items-center gap-1.5"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    Suspendre
                  </button>
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => handleUserAction('sanction')}
                    className="px-3.5 py-2 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all shadow-sm flex items-center gap-1.5"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Sanctionner
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => handleUserAction('activate')}
                  className="px-3.5 py-2 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-all shadow-sm flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Réactiver le compte
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={actionLoading}
                onClick={handleDeleteUser}
                className={`px-3.5 py-2 rounded-2xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                  confirmDelete
                    ? 'bg-red-700 text-white animate-pulse'
                    : 'bg-white hover:bg-red-50 text-red-600 border border-red-200'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                {confirmDelete ? 'Confirmer la suppression' : 'Supprimer'}
              </button>

              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-2xl bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold border border-slate-200 transition-all"
              >
                Fermer
              </button>
            </div>
          </div>
        )}
      </div>
      <ConfirmModal
        {...confirmState}
        onClose={() => setConfirmState((prev) => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
};
