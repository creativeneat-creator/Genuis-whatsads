import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';
import { getDb, withTransaction } from './client.ts';
import { getPgPool, isPgCircuitBreakerError, isPgCircuitOpen, pgQuery } from './postgres.ts';
import { verifyLedgerIntegrity } from '../modules/finance/ledger.service.ts';
import { invalidateSiteSettingsRamCache } from '../modules/site/siteConfig.service.ts';

interface DynamicTableSpec {
  name: string;
  pk: string;
  versionExpr: string;
  reconcileDeletions: boolean;
}

const DYNAMIC_CONFIG_TABLES: readonly DynamicTableSpec[] = [
  {
    name: 'system_settings',
    pk: 'key',
    versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text`,
    reconcileDeletions: false,
  },
  {
    name: 'faq_items',
    pk: 'id',
    versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text`,
    reconcileDeletions: true,
  },
  {
    name: 'pricing_rules',
    pk: 'id',
    versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text`,
    reconcileDeletions: true,
  },
  {
    name: 'countries_compliance',
    pk: 'country_code',
    versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text`,
    reconcileDeletions: false,
  },
  {
    name: 'publisher_tier_configs',
    pk: 'tier_key',
    versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text`,
    reconcileDeletions: false,
  },
  {
    name: 'advertiser_payment_methods',
    pk: 'id',
    versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text`,
    reconcileDeletions: true,
  },
  {
    name: 'tips_and_tricks',
    pk: 'id',
    versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text`,
    reconcileDeletions: true,
  },
  {
    name: 'platform_feature_flags',
    pk: 'flag_key',
    versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text`,
    reconcileDeletions: false,
  },
];

const OPERATIONAL_VERSION_EXPR: Record<string, { pk: string; versionExpr: string; reconcileDeletions?: boolean }> = {
  users: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  sessions: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COALESCE(MAX(revoked_at)::text, '') || '|' || COUNT(*)::text` },
  otp_challenges: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COALESCE(MAX(verified_at)::text, '') || '|' || COUNT(*)::text` },
  consents: { pk: 'id', versionExpr: `COALESCE(MAX(recorded_at)::text, '') || '|' || COUNT(*)::text` },
  oauth_accounts: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  push_subscriptions: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  webauthn_credentials: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COALESCE(MAX(last_used_at)::text, '') || '|' || COUNT(*)::text` },
  webauthn_challenges: { pk: 'token', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  notification_preferences: { pk: 'user_id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  notifications: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COALESCE(MAX(read_at)::text, '') || '|' || COUNT(*)::text` },
  organizations: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  organization_members: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text`, reconcileDeletions: true },
  agency_clients: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text`, reconcileDeletions: true },
  advertiser_profiles: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  publisher_profiles: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  publisher_channels: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text`, reconcileDeletions: true },
  reputation_history: { pk: 'id', versionExpr: `COALESCE(MAX(computed_at)::text, '') || '|' || COUNT(*)::text` },
  media_assets: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  campaign_drafts: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text`, reconcileDeletions: true },
  campaigns: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  campaign_ab_variants: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  worth_campaign_profiles: { pk: 'campaign_id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  forecasts: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  reservations: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  worth_policy_versions: { pk: 'version_code', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  worth_media_variants: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  worth_watermark_registry: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  worth_device_attestations: { pk: 'id', versionExpr: `COALESCE(MAX(verified_at)::text, '') || '|' || COUNT(*)::text` },
  worth_proof_sessions: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  worth_challenges: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COALESCE(MAX(used_at)::text, '') || '|' || COUNT(*)::text` },
  worth_proofs: { pk: 'id', versionExpr: `COALESCE(MAX(submitted_at)::text, '') || '|' || COUNT(*)::text` },
  worth_proof_analysis: { pk: 'id', versionExpr: `COALESCE(MAX(analyzed_at)::text, '') || '|' || COUNT(*)::text` },
  worth_counter_observations: { pk: 'id', versionExpr: `COALESCE(MAX(observed_at)::text, '') || '|' || COUNT(*)::text` },
  worth_risk_signals: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  worth_fraud_relations: { pk: 'id', versionExpr: `COALESCE(MAX(last_seen_at)::text, '') || '|' || COUNT(*)::text` },
  worth_evidence_scores: { pk: 'id', versionExpr: `COALESCE(MAX(computed_at)::text, '') || '|' || COUNT(*)::text` },
  worth_decisions: { pk: 'id', versionExpr: `COALESCE(MAX(decided_at)::text, '') || '|' || COUNT(*)::text` },
  worth_cases: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  worth_audit_logs: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  tiktok_connected_accounts: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text`, reconcileDeletions: true },
  tiktok_video_associations: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  tiktok_metric_snapshots: { pk: 'id', versionExpr: `COALESCE(MAX(captured_at)::text, '') || '|' || COUNT(*)::text` },
  tiktok_fraud_signals: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  tiktok_attribution_events: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  youtube_action_protections: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  tracking_links: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  tracking_events: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COALESCE(MAX(validated_at)::text, '') || '|' || COUNT(*)::text` },
  conversion_postback_configs: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text`, reconcileDeletions: true },
  wallets: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  ledger_transactions: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  ledger_entries: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  payments: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COALESCE(MAX(confirmed_at)::text, '') || '|' || COUNT(*)::text` },
  payouts: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  invoices: { pk: 'id', versionExpr: `COALESCE(MAX(issued_at)::text, '') || '|' || COUNT(*)::text` },
  agency_invoices: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  disputes: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COALESCE(MAX(resolved_at)::text, '') || '|' || COUNT(*)::text` },
  fraud_alerts: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  support_tickets: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  contact_messages: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  referrals: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  brand_safety_rules: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text`, reconcileDeletions: true },
  webhook_events: { pk: 'id', versionExpr: `COALESCE(MAX(received_at)::text, '') || '|' || COALESCE(MAX(processed_at)::text, '') || '|' || COUNT(*)::text` },
  seo_keywords_radar: { pk: 'id', versionExpr: `COALESCE(MAX(last_checked_at)::text, '') || '|' || COUNT(*)::text`, reconcileDeletions: true },
  seo_competitors: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COALESCE(MAX(last_crawled_at)::text, '') || '|' || COUNT(*)::text`, reconcileDeletions: true },
  seo_daily_audits: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  seo_bot_crawl_logs: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  seo_google_trends: { pk: 'id', versionExpr: `COALESCE(MAX(detected_at)::text, '') || '|' || COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text`, reconcileDeletions: true },
  genuis_analytics_events: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  legal_forensic_incidents: { pk: 'id', versionExpr: `COALESCE(MAX(occurred_at)::text, '') || '|' || COALESCE(MAX(judged_at)::text, '') || '|' || COUNT(*)::text` },
  legal_user_dossiers: { pk: 'user_id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  community_profiles: { pk: 'user_id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  community_challenges: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  community_challenge_claims: { pk: 'id', versionExpr: `COALESCE(MAX(claimed_at)::text, '') || '|' || COUNT(*)::text` },
  community_rewards: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  community_reward_redemptions: { pk: 'id', versionExpr: `COALESCE(MAX(redeemed_at)::text, '') || '|' || COUNT(*)::text` },
  community_certifications: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  community_user_certifications: { pk: 'id', versionExpr: `COALESCE(MAX(issued_at)::text, '') || '|' || COUNT(*)::text` },
  audit_logs: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  ga4_comparison_snapshots: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  ai_studio_jobs: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COALESCE(MAX(completed_at)::text, '') || '|' || COUNT(*)::text` },
  ai_studio_wallets: { pk: 'user_id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  ai_studio_transactions: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  ai_studio_assets: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COALESCE(MAX(purged_at)::text, '') || '|' || COUNT(*)::text`, reconcileDeletions: true },
  ai_studio_audio_tracks: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text`, reconcileDeletions: true },
  ai_studio_templates: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COALESCE(MAX(remix_count)::text, '0') || '|' || COUNT(*)::text` },
  ai_studio_custom_backdrops: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text`, reconcileDeletions: true },
  oauth_bridge_clients: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text`, reconcileDeletions: true },
  oauth_bridge_codes: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COALESCE(MAX(consumed_at)::text, '') || '|' || COUNT(*)::text` },
  oauth_bridge_tokens: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COALESCE(MAX(revoked_at)::text, '') || '|' || COUNT(*)::text` },
  bridge_checkout_intents: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  bridge_webhook_deliveries: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COALESCE(MAX(delivered_at)::text, '') || '|' || COUNT(*)::text` },
  bridge_autopilot_proposals: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  bridge_sso_tickets: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COALESCE(MAX(used_at)::text, '') || '|' || COUNT(*)::text` },
  canonical_assets: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  asset_mappings: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  asset_integration_events: { pk: 'id', versionExpr: `COALESCE(MAX(occurred_at)::text, '') || '|' || COALESCE(MAX(delivered_at)::text, '') || '|' || COUNT(*)::text` },
  daily_traffic_rollups: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  businesses: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text`, reconcileDeletions: true },
  business_products: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text`, reconcileDeletions: true },
  business_orders: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  business_events: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  campaign_creative_links: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text`, reconcileDeletions: true },
  websites: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  web_placements: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text`, reconcileDeletions: true },
  web_campaigns: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  web_deals: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  web_ad_events: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  web_revenue_policies: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  web_placement_suggestions: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COALESCE(MAX(decided_at)::text, '') || '|' || COUNT(*)::text` },
  ad_seo_guard_alerts: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COALESCE(MAX(resolved_at)::text, '') || '|' || COUNT(*)::text` },
  web_score_contestations: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COALESCE(MAX(resolved_at)::text, '') || '|' || COUNT(*)::text` },
  sdk_apps: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text` },
  sdk_app_events: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
  smart_links: { pk: 'id', versionExpr: `COALESCE(MAX(updated_at)::text, '') || '|' || COUNT(*)::text`, reconcileDeletions: true },
  smart_link_events: { pk: 'id', versionExpr: `COALESCE(MAX(created_at)::text, '') || '|' || COUNT(*)::text` },
};

const BOOLEAN_COLS_BY_TABLE: Record<string, Set<string>> = {
  worth_policy_versions: new Set(['is_active']),
  worth_campaign_profiles: new Set(['auto_settle_enabled']),
  worth_device_attestations: new Set(['is_rooted_or_emulator']),
  worth_proof_analysis: new Set(['magic_bytes_valid', 'watermark_detected', 'watermark_matched_variant', 'challenge_detected']),
  worth_counter_observations: new Set(['monotony_valid']),
  tiktok_attribution_events: new Set(['postback_verified']),
  pricing_rules: new Set(['active', 'is_agency_rate']),
  advertiser_payment_methods: new Set(['active']),
  publisher_tier_configs: new Set(['active', 'requires_technical_review']),
  tips_and_tricks: new Set(['active']),
  users: new Set(['email_verified', 'phone_verified', 'mfa_enabled']),
  sessions: new Set(['mfa_verified']),
  consents: new Set(['accepted']),
  push_subscriptions: new Set(['active']),
  organizations: new Set(['verified', 'public_showcase_enabled']),
  agency_clients: new Set(['share_active']),
  advertiser_profiles: new Set(['verified_business', 'public_showcase_enabled']),
  publisher_profiles: new Set(['is_premium', 'onboarding_completed', 'auto_payout_enabled', 'public_showcase_enabled']),
  publisher_channels: new Set(['active']),
  reputation_history: new Set(['contested']),
  countries_compliance: new Set(['allow_gender_targeting', 'feexpay_supported', 'crypto_allowed']),
  campaigns: new Set(['is_local_business', 'is_live_campaign', 'is_admin_sponsored', 'is_flash_brief', 'ab_test_enabled', 'ab_auto_allocate']),
  campaign_ab_variants: new Set(['is_winner']),
  reservations: new Set(['auto_renew']),
  forecasts: new Set(['insufficient_data']),
  tracking_events: new Set(['is_bot_flagged']),
  payouts: new Set(['requires_dual_approval', 'fast_track', 'sla_late_waiver_applied']),
  notification_preferences: new Set(['in_app', 'email', 'sms', 'web_push', 'marketing']),
  brand_safety_rules: new Set(['active']),
  webhook_events: new Set(['signature_valid']),
  conversion_postback_configs: new Set(['active']),
  faq_items: new Set(['active']),
  seo_bot_crawl_logs: new Set(['rendered_ssr']),
  community_challenges: new Set(['active']),
  community_rewards: new Set(['active']),
  community_certifications: new Set(['active']),
  community_user_certifications: new Set(['passed']),
  legal_forensic_incidents: new Set(['webrtc_leak']),
  media_assets: new Set(['storage_purged']),
  ai_studio_wallets: new Set(['auto_renew']),
  ai_studio_jobs: new Set(['preserve_product_pixels', 'is_free_trial']),
  ai_studio_assets: new Set(['is_free_preview', 'storage_purged']),
  ai_studio_audio_tracks: new Set(['is_official', 'active']),
  ai_studio_templates: new Set(['is_community_remix', 'is_admin_curated', 'active']),
  ai_studio_custom_backdrops: new Set(['is_light', 'active']),
  oauth_bridge_clients: new Set(['active']),
  platform_feature_flags: new Set(['enabled']),
};

const CONFIG_TTL_MS = 30_000;
const GEO_TTL_MS = 60_000;
const CREATOR_TTL_MS = 20_000;
const MARKETPLACE_TTL_MS = 30_000;
const TRUST_CACHE_TTL_MS = 60_000;
const SESSION_CACHE_TTL_MS = 45_000;
const INVENTORY_CACHE_TTL_MS = 60_000;

let lastConfigCheckAt = 0;
let lastGeoCheckAt = 0;
let lastMarketplaceCheckAt = 0;
let lastKnownGeoVersion: string | null = null;
const DELTA_TS_COL_BY_TABLE: Record<string, string> = {
  faq_items: 'updated_at',
  pricing_rules: 'updated_at',
  advertiser_payment_methods: 'updated_at',
  tips_and_tricks: 'updated_at',
  users: 'updated_at',
  consents: 'recorded_at',
  oauth_accounts: 'created_at',
  push_subscriptions: 'updated_at',
  webauthn_challenges: 'created_at',
  notification_preferences: 'updated_at',
  organizations: 'created_at',
  organization_members: 'created_at',
  agency_clients: 'updated_at',
  advertiser_profiles: 'updated_at',
  publisher_profiles: 'updated_at',
  publisher_channels: 'created_at',
  reputation_history: 'computed_at',
  media_assets: 'created_at',
  campaign_drafts: 'updated_at',
  campaigns: 'updated_at',
  campaign_ab_variants: 'updated_at',
  worth_campaign_profiles: 'updated_at',
  worth_challenges: 'COALESCE(used_at, created_at)',
  forecasts: 'created_at',
  reservations: 'updated_at',
  worth_policy_versions: 'created_at',
  worth_media_variants: 'created_at',
  worth_watermark_registry: 'created_at',
  worth_device_attestations: 'verified_at',
  worth_proof_sessions: 'updated_at',
  worth_proofs: 'submitted_at',
  worth_proof_analysis: 'analyzed_at',
  worth_counter_observations: 'observed_at',
  worth_risk_signals: 'created_at',
  worth_fraud_relations: 'last_seen_at',
  worth_evidence_scores: 'computed_at',
  worth_decisions: 'decided_at',
  worth_cases: 'updated_at',
  worth_audit_logs: 'created_at',
  tiktok_connected_accounts: 'updated_at',
  tiktok_video_associations: 'updated_at',
  tiktok_metric_snapshots: 'captured_at',
  tiktok_fraud_signals: 'created_at',
  tiktok_attribution_events: 'created_at',
  youtube_action_protections: 'updated_at',
  tracking_links: 'created_at',
  conversion_postback_configs: 'updated_at',
  wallets: 'updated_at',
  ledger_transactions: 'created_at',
  ledger_entries: 'created_at',
  payments: 'COALESCE(confirmed_at, created_at)',
  payouts: 'updated_at',
  invoices: 'issued_at',
  agency_invoices: 'created_at',
  disputes: 'COALESCE(resolved_at, created_at)',
  fraud_alerts: 'created_at',
  support_tickets: 'updated_at',
  contact_messages: 'COALESCE(updated_at, created_at)',
  referrals: 'created_at',
  brand_safety_rules: 'created_at',
  webhook_events: 'COALESCE(processed_at, received_at)',
  seo_keywords_radar: 'COALESCE(last_checked_at, created_at)',
  seo_competitors: 'COALESCE(last_crawled_at, created_at)',
  seo_google_trends: 'COALESCE(detected_at, created_at)',
  legal_forensic_incidents: 'COALESCE(judged_at, occurred_at)',
  legal_user_dossiers: 'updated_at',
  community_profiles: 'updated_at',
  community_challenges: 'created_at',
  community_challenge_claims: 'claimed_at',
  community_rewards: 'created_at',
  community_reward_redemptions: 'redeemed_at',
  community_certifications: 'created_at',
  community_user_certifications: 'issued_at',
  audit_logs: 'created_at',
  ga4_comparison_snapshots: 'created_at',
  ai_studio_wallets: 'updated_at',
  ai_studio_transactions: 'created_at',
  ai_studio_jobs: 'COALESCE(completed_at, created_at)',
  ai_studio_assets: 'COALESCE(purged_at, created_at)',
  ai_studio_audio_tracks: 'created_at',
  ai_studio_custom_backdrops: 'created_at',
  sessions: 'COALESCE(revoked_at, created_at)',
  otp_challenges: 'COALESCE(verified_at, created_at)',
  notifications: 'COALESCE(read_at, created_at)',
  seo_daily_audits: 'created_at',
  seo_bot_crawl_logs: 'created_at',
  genuis_analytics_events: 'created_at',
  oauth_bridge_clients: 'updated_at',
  oauth_bridge_codes: 'COALESCE(consumed_at, created_at)',
  oauth_bridge_tokens: 'COALESCE(revoked_at, created_at)',
  bridge_checkout_intents: 'updated_at',
  bridge_webhook_deliveries: 'COALESCE(delivered_at, created_at)',
  bridge_autopilot_proposals: 'updated_at',
  bridge_sso_tickets: 'COALESCE(used_at, created_at)',
  canonical_assets: 'updated_at',
  asset_mappings: 'updated_at',
  asset_integration_events: 'COALESCE(delivered_at, occurred_at)',
  daily_traffic_rollups: 'updated_at',
  businesses: 'updated_at',
  business_products: 'updated_at',
  business_orders: 'updated_at',
  business_events: 'created_at',
  campaign_creative_links: 'created_at',
  websites: 'updated_at',
  web_placements: 'updated_at',
  web_campaigns: 'updated_at',
  web_deals: 'updated_at',
  web_ad_events: 'created_at',
  web_revenue_policies: 'updated_at',
  web_placement_suggestions: 'COALESCE(decided_at, created_at)',
  ad_seo_guard_alerts: 'COALESCE(resolved_at, created_at)',
  web_score_contestations: 'COALESCE(resolved_at, created_at)',
  sdk_apps: 'updated_at',
  sdk_app_events: 'created_at',
  smart_links: 'updated_at',
  smart_link_events: 'created_at',
};

function formatDeltaTsExpr(exprOrCol: string): string {
  return exprOrCol.includes('(') ? exprOrCol : `"${exprOrCol}"`;
}

const CAPPED_COLD_EVENT_TABLES = new Set([
  'web_ad_events',
  'smart_link_events',
  'sdk_app_events',
  'business_events',
  'asset_integration_events',
  'seo_bot_crawl_logs',
  'genuis_analytics_events',
  'tracking_events',
  'audit_logs',
  'legal_forensic_incidents',
  'worth_proofs',
  'worth_proof_analysis',
  'worth_audit_logs',
  'ledger_entries',
  'ledger_transactions',
  'notifications',
  'ai_studio_jobs',
  'webhook_events',
  'reputation_history',
]);

function extractCountFromVersion(version: string): number {
  const parts = String(version || '|0').split('|');
  const last = Number(parts[parts.length - 1]);
  return Number.isFinite(last) ? last : 0;
}

function extractMaxTsMsFromVersion(version: string): number | null {
  const parts = String(version || '').split('|');
  let maxMs: number | null = null;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const raw = parts[i]?.trim();
    if (!raw) continue;
    const ms = Date.parse(raw);
    if (Number.isFinite(ms) && (maxMs === null || ms > maxMs)) {
      maxMs = ms;
    }
  }
  return maxMs;
}

const lastKnownVersions = new Map<string, string>();
const lastKnownConfigCount = new Map<string, number>();
const lastConfigSyncAtByTable = new Map<string, number>();
const lastConfigRemoteTsByTable = new Map<string, number>();
const lastKnownOpVersions = new Map<string, string>();
const lastKnownOpCount = new Map<string, number>();
const lastOpSyncAtByTable = new Map<string, number>();
const lastOpRemoteTsByTable = new Map<string, number>();
const opScopeTimestamps = new Map<string, number>();
let inFlightConfigRefresh: Promise<void> | null = null;
let inFlightGeoRefresh: Promise<void> | null = null;
let inFlightMarketplaceRefresh: Promise<void> | null = null;
const inFlightOpScopes = new Map<string, Promise<void>>();
let inFlightTrustRefresh: Promise<Omit<PublicTrustCacheSnapshot, 'expiresAt'>> | null = null;

const creatorCacheTimestamps = new Map<string, number>();
const sessionFreshCache = new Map<string, { userId: string; cachedAt: number }>();
const userIdentifierLookupCache = new Map<string, number>();
const advisorThreadCacheTimestamps = new Map<string, number>();
const inFlightAdvisorThreads = new Map<string, Promise<void>>();

interface PublicTrustCacheSnapshot {
  ledgerBalanced: boolean;
  ledgerTransactionsCount: number;
  fraudBlockedCount: number;
  activeChannelsCount: number;
  campaignsTotal: number;
  expiresAt: number;
}

let cachedTrustSnapshot: PublicTrustCacheSnapshot | null = null;
let cachedInventoryOverlay: {
  expiresAt: number;
  countsByTable: Record<string, number>;
  recentSyncRuns: Array<Record<string, unknown>>;
} | null = null;

export function invalidatePublicTrustCache(): void {
  cachedTrustSnapshot = null;
  cachedInventoryOverlay = null;
}

export async function getCachedPublicTrustCounters(
  forceRefresh = false
): Promise<Omit<PublicTrustCacheSnapshot, 'expiresAt'>> {
  const now = Date.now();
  if (!forceRefresh && cachedTrustSnapshot && cachedTrustSnapshot.expiresAt > now) {
    return {
      ledgerBalanced: cachedTrustSnapshot.ledgerBalanced,
      ledgerTransactionsCount: cachedTrustSnapshot.ledgerTransactionsCount,
      fraudBlockedCount: cachedTrustSnapshot.fraudBlockedCount,
      activeChannelsCount: cachedTrustSnapshot.activeChannelsCount,
      campaignsTotal: cachedTrustSnapshot.campaignsTotal,
    };
  }

  if (!forceRefresh && inFlightTrustRefresh) {
    return inFlightTrustRefresh;
  }

  inFlightTrustRefresh = (async () => {
    try {
      if (getPgPool()) {
        try {
          const res = await pgQuery<{
            ledger_diff: string | number;
            tx_count: string | number;
            blocked_events: string | number;
            active_channels: string | number;
            campaigns_total: string | number;
          }>(`
            SELECT
              (SELECT COALESCE(SUM(CASE WHEN direction = 'DEBIT' THEN amount_minor ELSE -amount_minor END), 0) FROM ledger_entries) AS ledger_diff,
              (SELECT COUNT(*) FROM ledger_transactions) AS tx_count,
              (SELECT COUNT(*) FROM tracking_events WHERE status = 'rejected' OR is_bot_flagged = TRUE) AS blocked_events,
              (SELECT COUNT(*) FROM publisher_channels WHERE active = TRUE) AS active_channels,
              (SELECT COUNT(*) FROM campaigns) AS campaigns_total
          `);
          const r = res.rows[0];
          if (r) {
            cachedTrustSnapshot = {
              ledgerBalanced: Number(r.ledger_diff || 0) === 0,
              ledgerTransactionsCount: Number(r.tx_count || 0),
              fraudBlockedCount: Number(r.blocked_events || 0),
              activeChannelsCount: Number(r.active_channels || 0),
              campaignsTotal: Number(r.campaigns_total || 0),
              expiresAt: Date.now() + TRUST_CACHE_TTL_MS,
            };
            return {
              ledgerBalanced: cachedTrustSnapshot.ledgerBalanced,
              ledgerTransactionsCount: cachedTrustSnapshot.ledgerTransactionsCount,
              fraudBlockedCount: cachedTrustSnapshot.fraudBlockedCount,
              activeChannelsCount: cachedTrustSnapshot.activeChannelsCount,
              campaignsTotal: cachedTrustSnapshot.campaignsTotal,
            };
          }
        } catch {
          // Fallback cleanly to SQLite below
        }
      }

      const db = getDb();
      const ledger = verifyLedgerIntegrity();
      const blockedEvents = (
        db.prepare("SELECT COUNT(*) as cnt FROM tracking_events WHERE status = 'rejected' OR is_bot_flagged = 1").get() as {
          cnt: number;
        }
      ).cnt;
      const activeChannels = (
        db.prepare('SELECT COUNT(*) as cnt FROM publisher_channels WHERE active = 1').get() as { cnt: number }
      ).cnt;
      const campaignsTotal = (db.prepare('SELECT COUNT(*) as cnt FROM campaigns').get() as { cnt: number }).cnt;

      cachedTrustSnapshot = {
        ledgerBalanced: ledger.balanced,
        ledgerTransactionsCount: ledger.transactionCount,
        fraudBlockedCount: Number(blockedEvents || 0),
        activeChannelsCount: Number(activeChannels || 0),
        campaignsTotal: Number(campaignsTotal || 0),
        expiresAt: Date.now() + TRUST_CACHE_TTL_MS,
      };

      return {
        ledgerBalanced: cachedTrustSnapshot.ledgerBalanced,
        ledgerTransactionsCount: cachedTrustSnapshot.ledgerTransactionsCount,
        fraudBlockedCount: cachedTrustSnapshot.fraudBlockedCount,
        activeChannelsCount: cachedTrustSnapshot.activeChannelsCount,
        campaignsTotal: cachedTrustSnapshot.campaignsTotal,
      };
    } finally {
      inFlightTrustRefresh = null;
    }
  })();

  return inFlightTrustRefresh;
}

export function invalidateSessionCache(tokenHash?: string, userId?: string): void {
  if (!tokenHash && !userId) {
    sessionFreshCache.clear();
    return;
  }
  if (tokenHash) {
    sessionFreshCache.delete(tokenHash);
  }
  if (userId) {
    for (const [k, val] of sessionFreshCache.entries()) {
      if (val.userId === userId) {
        sessionFreshCache.delete(k);
      }
    }
  }
}

export function invalidateDynamicConfigCache(tables?: string[]): void {
  lastConfigCheckAt = 0;
  cachedInventoryOverlay = null;
  if (!tables || tables.length === 0) {
    lastKnownVersions.clear();
    lastKnownOpVersions.clear();
    lastKnownOpCount.clear();
    lastOpSyncAtByTable.clear();
    opScopeTimestamps.clear();
    lastKnownGeoVersion = null;
    lastGeoCheckAt = 0;
    lastMarketplaceCheckAt = 0;
    creatorCacheTimestamps.clear();
    invalidateSiteSettingsRamCache();
  } else {
    for (const t of tables) {
      lastKnownOpVersions.delete(t);
      lastKnownOpCount.delete(t);
      lastOpSyncAtByTable.delete(t);
      if (t === 'system_settings') {
        invalidateSiteSettingsRamCache();
      }
      if (t === 'geo_locations') {
        lastKnownGeoVersion = null;
        lastGeoCheckAt = 0;
      } else if (t === 'publisher_profiles' || t === 'publisher_channels') {
        lastMarketplaceCheckAt = 0;
        creatorCacheTimestamps.clear();
      } else {
        lastKnownVersions.delete(t);
      }
    }
    opScopeTimestamps.clear();
  }
  invalidatePublicTrustCache();
}

export function markDynamicConfigBootSynced(): void {
  const now = Date.now();
  lastConfigCheckAt = now;
  lastGeoCheckAt = now;
  lastMarketplaceCheckAt = now;
  invalidateSiteSettingsRamCache();
}

function normalizeRemoteValue(tableName: string, col: string, val: unknown): string | number | null {
  if (val === undefined || val === null) return null;
  const boolCols = BOOLEAN_COLS_BY_TABLE[tableName];
  if (boolCols?.has(col)) {
    return val === true || Number(val) === 1 || val === 'true' ? 1 : 0;
  }
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'bigint') return Number(val);
  if (typeof val === 'object') return JSON.stringify(val);
  if (typeof val === 'boolean') return val ? 1 : 0;
  return val as string | number;
}

function upsertRemoteRowsIntoSqlite(
  tableName: string,
  pkCol: string,
  remoteRows: Array<Record<string, unknown>>,
  reconcileDeletions: boolean
): void {
  const db = getDb();
  const safeName = tableName.replace(/"/g, '""');
  const localCols = db.prepare(`PRAGMA table_info("${safeName}")`).all() as Array<{
    name: string;
    notnull: number;
    dflt_value: string | null;
  }>;
  if (localCols.length === 0) return;
  const localColSet = new Set(localCols.map((c) => c.name));
  const requiredNotNullCols = new Set(
    localCols.filter((c) => c.notnull === 1 && c.dflt_value === null).map((c) => c.name)
  );

  withTransaction((database) => {
    database.exec('PRAGMA foreign_keys = OFF;');
    try {
      if (remoteRows.length > 0) {
        const firstKeys = Object.keys(remoteRows[0]);
        const sharedCols = firstKeys.filter((k) => localColSet.has(k));
        if (sharedCols.length > 0 && sharedCols.includes(pkCol)) {
          const quotedCols = sharedCols.map((c) => `"${c}"`).join(', ');
          const nonPkCols = sharedCols.filter((c) => c !== pkCol);
          const updateClause =
            nonPkCols.length > 0
              ? `ON CONFLICT("${pkCol}") DO UPDATE SET ${nonPkCols.map((c) => `"${c}" = excluded."${c}"`).join(', ')}`
              : `ON CONFLICT("${pkCol}") DO NOTHING`;
          const sql = `INSERT INTO "${safeName}" (${quotedCols}) VALUES (${sharedCols.map(() => '?').join(', ')}) ${updateClause}`;
          const stmt = database.prepare(sql);

          const remoteIds: Array<string | number> = [];
          for (const row of remoteRows) {
            const vals = sharedCols.map((col) => normalizeRemoteValue(tableName, col, row[col]));
            const violatesNotNull = sharedCols.some(
              (col, idx) => requiredNotNullCols.has(col) && (vals[idx] === null || vals[idx] === undefined)
            );
            if (violatesNotNull) {
              continue;
            }
            stmt.run(...vals);
            const pkVal = normalizeRemoteValue(tableName, pkCol, row[pkCol]);
            if (pkVal !== null) remoteIds.push(pkVal);
          }

          if (reconcileDeletions && remoteIds.length > 0) {
            const localIds = database.prepare(`SELECT "${pkCol}" AS pk FROM "${safeName}"`).all() as Array<{
              pk: string | number;
            }>;
            const remoteSet = new Set(remoteIds.map((x) => String(x)));
            const delStmt = database.prepare(`DELETE FROM "${safeName}" WHERE "${pkCol}" = ?`);
            for (const lr of localIds) {
              if (!remoteSet.has(String(lr.pk))) {
                delStmt.run(lr.pk);
              }
            }
          }
        }
      } else if (reconcileDeletions) {
        database.prepare(`DELETE FROM "${safeName}"`).run();
      }
    } finally {
      database.exec('PRAGMA foreign_keys = ON;');
    }
  });

  if (tableName === 'system_settings') {
    invalidateSiteSettingsRamCache();
  }
}

function reconcilePrimaryKeysWithSqlite(
  tableName: string,
  pkCol: string,
  remotePks: Array<string | number>
): void {
  const db = getDb();
  const safeName = tableName.replace(/"/g, '""');
  const remoteSet = new Set(remotePks.map((x) => String(x)));
  withTransaction((database) => {
    database.exec('PRAGMA foreign_keys = OFF;');
    try {
      const localIds = database.prepare(`SELECT "${pkCol}" AS pk FROM "${safeName}"`).all() as Array<{
        pk: string | number;
      }>;
      const delStmt = database.prepare(`DELETE FROM "${safeName}" WHERE "${pkCol}" = ?`);
      for (const lr of localIds) {
        if (!remoteSet.has(String(lr.pk))) {
          delStmt.run(lr.pk);
        }
      }
    } finally {
      database.exec('PRAGMA foreign_keys = ON;');
    }
  });
}

async function probeRemoteDynamicVersions(): Promise<Record<string, string> | null> {
  if (!getPgPool() || isPgCircuitOpen()) return null;

  try {
    const selectParts = DYNAMIC_CONFIG_TABLES.map(
      (t) => `(SELECT ${t.versionExpr} FROM "${t.name}") AS "${t.name}"`
    );
    const sql = `SELECT ${selectParts.join(', ')}`;
    const res = await pgQuery<Record<string, string>>(sql);
    const row = res.rows[0] || {};
    const out: Record<string, string> = {};
    for (const t of DYNAMIC_CONFIG_TABLES) {
      out[t.name] = String(row[t.name] || '|0');
    }
    return out;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err || '');
    if (!msg.includes('does not exist') && !msg.includes('42P01') && !isPgCircuitBreakerError(err)) {
      console.warn('[WhatsAds Supabase Cache] Version probe warning:', msg);
    }
    return null;
  }
}

export async function refreshDynamicTablesFromSupabaseNow(tableNames: string[]): Promise<void> {
  if (!getPgPool() || tableNames.length === 0) return;

  const targetSpecs = DYNAMIC_CONFIG_TABLES.filter((s) => tableNames.includes(s.name));
  if (targetSpecs.length === 0) return;

  const versions = await probeRemoteDynamicVersions();
  if (!versions) return;

  for (const spec of targetSpecs) {
    const remoteVersion = versions[spec.name];
    if (!remoteVersion || remoteVersion.endsWith('|0')) {
      if (spec.reconcileDeletions) {
        upsertRemoteRowsIntoSqlite(spec.name, spec.pk, [], true);
        lastKnownVersions.set(spec.name, remoteVersion || '|0');
      }
      continue;
    }
    try {
      const remoteRes = await pgQuery<Record<string, unknown>>(`SELECT * FROM "${spec.name}"`);
      upsertRemoteRowsIntoSqlite(spec.name, spec.pk, remoteRes.rows, spec.reconcileDeletions);
      lastKnownVersions.set(spec.name, remoteVersion);
    } catch (err) {
      console.warn(
        `[WhatsAds Supabase Cache] Refresh failed for ${spec.name}:`,
        err instanceof Error ? err.message : err
      );
    }
  }
  lastConfigCheckAt = Date.now();
}

/**
 * Ensures hot dynamic config & catalog tables (system_settings, faq_items, pricing_rules,
 * countries_compliance, publisher_tier_configs, advertiser_payment_methods, tips_and_tricks)
 * match Supabase using a tiny (~150 byte) version-gated probe with 25s RAM cache.
 */
export async function ensureDynamicConfigFreshFromSupabase(force = false): Promise<void> {
  if (!getPgPool() || isPgCircuitOpen()) return;

  const now = Date.now();
  if (!force && now - lastConfigCheckAt < CONFIG_TTL_MS && lastKnownVersions.size === DYNAMIC_CONFIG_TABLES.length) {
    return;
  }

  if (inFlightConfigRefresh) {
    return inFlightConfigRefresh;
  }

  inFlightConfigRefresh = (async () => {
    try {
      const remoteVersions = await probeRemoteDynamicVersions();
      if (!remoteVersions) {
        lastConfigCheckAt = Date.now();
        return;
      }

      const staleTables: DynamicTableSpec[] = [];
      for (const spec of DYNAMIC_CONFIG_TABLES) {
        const remoteVer = remoteVersions[spec.name] || '|0';
        const localKnownVer = lastKnownVersions.get(spec.name);
        if (force || localKnownVer !== remoteVer) {
          staleTables.push(spec);
        }
      }

      for (const spec of staleTables) {
        const remoteVer = remoteVersions[spec.name] || '|0';
        const isEmpty = remoteVer.endsWith('|0');
        const remoteCount = extractCountFromVersion(remoteVer);
        const prevVer = lastKnownVersions.get(spec.name);
        const prevCount = lastKnownConfigCount.get(spec.name);
        const prevSyncAt = lastConfigSyncAtByTable.get(spec.name);
        const deltaTsCol = DELTA_TS_COL_BY_TABLE[spec.name];

        if (isEmpty && !spec.reconcileDeletions) {
          lastKnownVersions.set(spec.name, remoteVer);
          continue;
        }
        try {
          if (isEmpty) {
            upsertRemoteRowsIntoSqlite(spec.name, spec.pk, [], true);
          } else {
            const canDelta = Boolean(!force && deltaTsCol && prevVer && (lastConfigRemoteTsByTable.has(spec.name) || prevSyncAt));
            if (canDelta && deltaTsCol) {
              const anchorMs = lastConfigRemoteTsByTable.get(spec.name) ?? prevSyncAt!;
              const sinceIso = new Date(anchorMs - 5_000).toISOString();
              const remoteRes = await pgQuery<Record<string, unknown>>(
                `SELECT * FROM "${spec.name}" WHERE ${formatDeltaTsExpr(deltaTsCol)} >= $1`,
                [sinceIso]
              );
              if (remoteRes.rows.length > 0) {
                upsertRemoteRowsIntoSqlite(spec.name, spec.pk, remoteRes.rows, false);
              }
              const mayHaveDeletions =
                spec.reconcileDeletions &&
                (prevCount === undefined || remoteCount <= prevCount || remoteRes.rows.length !== remoteCount - prevCount);
              if (mayHaveDeletions) {
                const pkRes = await pgQuery<{ pk: string | number }>(`SELECT "${spec.pk}" AS pk FROM "${spec.name}"`);
                reconcilePrimaryKeysWithSqlite(
                  spec.name,
                  spec.pk,
                  pkRes.rows.map((r) => r.pk)
                );
              }
            } else {
              const remoteRes = await pgQuery<Record<string, unknown>>(`SELECT * FROM "${spec.name}"`);
              if (remoteRes.rows.length > 0 || spec.reconcileDeletions) {
                upsertRemoteRowsIntoSqlite(spec.name, spec.pk, remoteRes.rows, spec.reconcileDeletions);
              }
            }
          }
          lastKnownVersions.set(spec.name, remoteVer);
          lastKnownConfigCount.set(spec.name, remoteCount);
          lastConfigSyncAtByTable.set(spec.name, Date.now());
          const remoteTsMs = extractMaxTsMsFromVersion(remoteVer);
          if (remoteTsMs !== null) {
            lastConfigRemoteTsByTable.set(spec.name, remoteTsMs);
          }
        } catch (err) {
          console.warn(
            `[WhatsAds Supabase Cache] Table pull skipped (${spec.name}):`,
            err instanceof Error ? err.message : err
          );
        }
      }

      lastConfigCheckAt = Date.now();
    } finally {
      inFlightConfigRefresh = null;
    }
  })();

  return inFlightConfigRefresh;
}

export async function recordPushedTablesVersionFromPg(tableNames: string[]): Promise<void> {
  if (!getPgPool() || isPgCircuitOpen() || tableNames.length === 0) return;
  const relevantConfig = DYNAMIC_CONFIG_TABLES.filter((s) => tableNames.includes(s.name));
  if (relevantConfig.length > 0) {
    const versions = await probeRemoteDynamicVersions();
    if (versions) {
      for (const spec of relevantConfig) {
        if (versions[spec.name]) {
          lastKnownVersions.set(spec.name, versions[spec.name]);
          const remoteTsMs = extractMaxTsMsFromVersion(versions[spec.name]);
          if (remoteTsMs !== null) {
            lastConfigRemoteTsByTable.set(spec.name, remoteTsMs);
          }
        }
      }
      lastConfigCheckAt = Date.now();
    }
  }

  const relevantOp = tableNames.filter((t) => Boolean(OPERATIONAL_VERSION_EXPR[t]));
  if (relevantOp.length > 0) {
    try {
      const parts = relevantOp.map(
        (t) => `(SELECT ${OPERATIONAL_VERSION_EXPR[t].versionExpr} FROM "${t}") AS "${t}"`
      );
      const res = await pgQuery<Record<string, string>>(`SELECT ${parts.join(', ')}`);
      const row = res.rows[0] || {};
      const syncedNow = Date.now();
      for (const t of relevantOp) {
        if (row[t] !== undefined) {
          const ver = String(row[t] || '|0');
          lastKnownOpVersions.set(t, ver);
          lastKnownOpCount.set(t, extractCountFromVersion(ver));
          lastOpSyncAtByTable.set(t, syncedNow);
          const remoteTsMs = extractMaxTsMsFromVersion(ver);
          if (remoteTsMs !== null) {
            lastOpRemoteTsByTable.set(t, remoteTsMs);
          }
        }
      }
    } catch {
      // non-blocking
    }
  }
}

export async function ensureReferenceAndGeoFreshFromSupabase(force = false): Promise<void> {
  await ensureDynamicConfigFreshFromSupabase(force);
  if (!getPgPool()) return;

  const now = Date.now();
  if (!force && now - lastGeoCheckAt < GEO_TTL_MS && lastKnownGeoVersion !== null) {
    return;
  }

  if (inFlightGeoRefresh) {
    return inFlightGeoRefresh;
  }

  inFlightGeoRefresh = (async () => {
    try {
      const probe = await pgQuery<{ ver: string }>(
        `SELECT COUNT(*)::text || '|' || COALESCE(SUM(estimated_publishers), 0)::text || '|' || COALESCE(SUM(estimated_audience), 0)::text AS ver FROM geo_locations`
      );
      const remoteVer = String(probe.rows[0]?.ver || '0|0|0');
      if (!force && lastKnownGeoVersion === remoteVer) {
        lastGeoCheckAt = Date.now();
        return;
      }
      if (!remoteVer.startsWith('0|')) {
        const remoteRes = await pgQuery<Record<string, unknown>>('SELECT * FROM geo_locations');
        if (remoteRes.rows.length > 0) {
          upsertRemoteRowsIntoSqlite('geo_locations', 'id', remoteRes.rows, false);
        }
      }
      lastKnownGeoVersion = remoteVer;
      lastGeoCheckAt = Date.now();
    } catch {
      lastGeoCheckAt = Date.now();
    } finally {
      inFlightGeoRefresh = null;
    }
  })();

  return inFlightGeoRefresh;
}

/**
 * Keeps publisher marketplace directory (publisher_profiles, publisher_channels, users)
 * fresh across containers via a 30s version-gated probe.
 */
export async function ensureMarketplaceFreshFromSupabase(force = false): Promise<void> {
  if (!getPgPool()) return;
  const now = Date.now();
  if (!force && now - lastMarketplaceCheckAt < MARKETPLACE_TTL_MS) {
    return;
  }
  if (inFlightMarketplaceRefresh) {
    return inFlightMarketplaceRefresh;
  }

  inFlightMarketplaceRefresh = (async () => {
    try {
      await ensureOperationalTablesFreshFromSupabase(
        'marketplace_directory',
        ['users', 'publisher_profiles', 'publisher_channels'],
        force ? 0 : MARKETPLACE_TTL_MS
      );
      lastMarketplaceCheckAt = Date.now();
    } finally {
      inFlightMarketplaceRefresh = null;
    }
  })();

  return inFlightMarketplaceRefresh;
}

/**
 * Cross-instance Auth Session hydration from Supabase with 15s RAM cache.
 * Zero PG egress for active cached sessions within 15s; 1 small JOIN query on cache miss.
 */
export async function ensureUserSessionFreshFromSupabase(tokenHash: string): Promise<void> {
  if (!getPgPool() || isPgCircuitOpen() || !tokenHash) return;
  const now = Date.now();
  const cached = sessionFreshCache.get(tokenHash);
  if (cached && now - cached.cachedAt < SESSION_CACHE_TTL_MS) {
    return;
  }

  try {
    const res = await pgQuery<{
      session_row: Record<string, unknown> | null;
      user_row: Record<string, unknown> | null;
    }>(
      `SELECT row_to_json(s.*) AS session_row,
              (to_jsonb(u.*) - 'advisor_memory_json' - 'geo_matrix_prefs_json') AS user_row
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1
       LIMIT 1`,
      [tokenHash]
    );
    const row = res.rows[0];
    if (row?.user_row && row?.session_row) {
      upsertRemoteRowsIntoSqlite('users', 'id', [row.user_row], false);
      upsertRemoteRowsIntoSqlite('sessions', 'id', [row.session_row], false);
      const userId = String(row.user_row.id || '');
      if (sessionFreshCache.size > 2000) {
        sessionFreshCache.clear();
      }
      sessionFreshCache.set(tokenHash, { userId, cachedAt: Date.now() });
    }
  } catch (err) {
    if (!isPgCircuitBreakerError(err)) {
      console.warn(
        '[WhatsAds Supabase Cache] Session lookup warning:',
        err instanceof Error ? err.message : err
      );
    }
  }
}

/**
 * Hydrates a single user (+ linked profiles/credentials) from Supabase on-demand
 * before login, password reset, MFA, or WebAuthn lookup.
 */
export async function ensureUserByIdentifierFreshFromSupabase(identifier: {
  email?: string;
  phone?: string;
  id?: string;
}): Promise<void> {
  if (!getPgPool() || isPgCircuitOpen()) return;
  const cleanEmail = identifier.email?.trim().toLowerCase() || '';
  const cleanPhone = identifier.phone?.trim() || '';
  const cleanId = identifier.id?.trim() || '';
  if (!cleanEmail && !cleanPhone && !cleanId) return;

  const lookupKey = cleanId ? `id:${cleanId}` : cleanEmail ? `email:${cleanEmail}` : `phone:${cleanPhone}`;
  const db = getDb();
  const existsLocally = Boolean(
    cleanId
      ? db.prepare('SELECT id FROM users WHERE id = ?').get(cleanId)
      : cleanEmail
        ? db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(cleanEmail)
        : db.prepare('SELECT id FROM users WHERE phone = ?').get(cleanPhone)
  );

  const now = Date.now();
  const lastCheck = userIdentifierLookupCache.get(lookupKey) || 0;
  if (existsLocally && now - lastCheck < 4000) {
    return;
  }

  try {
    let userRes;
    const slimUserCols = `(to_jsonb(u.*) - 'advisor_memory_json' - 'geo_matrix_prefs_json') AS user_row`;
    if (cleanId) {
      userRes = await pgQuery<{ user_row: Record<string, unknown> }>(
        `SELECT ${slimUserCols} FROM users u WHERE u.id = $1 LIMIT 1`,
        [cleanId]
      );
    } else if (cleanEmail && cleanPhone) {
      userRes = await pgQuery<{ user_row: Record<string, unknown> }>(
        `SELECT ${slimUserCols} FROM users u WHERE LOWER(u.email) = $1 OR u.phone = $2 LIMIT 1`,
        [cleanEmail, cleanPhone]
      );
    } else if (cleanEmail) {
      userRes = await pgQuery<{ user_row: Record<string, unknown> }>(
        `SELECT ${slimUserCols} FROM users u WHERE LOWER(u.email) = $1 LIMIT 1`,
        [cleanEmail]
      );
    } else {
      userRes = await pgQuery<{ user_row: Record<string, unknown> }>(
        `SELECT ${slimUserCols} FROM users u WHERE u.phone = $1 LIMIT 1`,
        [cleanPhone]
      );
    }

    if (userRes.rows.length > 0) {
      const userRow = userRes.rows[0].user_row;
      if (userRow) {
        const userId = String(userRow.id || '');
        upsertRemoteRowsIntoSqlite('users', 'id', [userRow], false);

        if (userId) {
          const [advRes, pubRes, webauthnRes, oauthRes] = await Promise.all([
            pgQuery<Record<string, unknown>>('SELECT * FROM advertiser_profiles WHERE user_id = $1', [userId]).catch(() => ({ rows: [] })),
            pgQuery<Record<string, unknown>>('SELECT * FROM publisher_profiles WHERE user_id = $1', [userId]).catch(() => ({ rows: [] })),
            pgQuery<Record<string, unknown>>('SELECT * FROM webauthn_credentials WHERE user_id = $1', [userId]).catch(() => ({ rows: [] })),
            pgQuery<Record<string, unknown>>('SELECT * FROM oauth_accounts WHERE user_id = $1', [userId]).catch(() => ({ rows: [] })),
          ]);
          if (advRes.rows.length > 0) upsertRemoteRowsIntoSqlite('advertiser_profiles', 'id', advRes.rows, false);
          if (pubRes.rows.length > 0) upsertRemoteRowsIntoSqlite('publisher_profiles', 'id', pubRes.rows, false);
          if (webauthnRes.rows.length > 0) upsertRemoteRowsIntoSqlite('webauthn_credentials', 'id', webauthnRes.rows, false);
          if (oauthRes.rows.length > 0) upsertRemoteRowsIntoSqlite('oauth_accounts', 'id', oauthRes.rows, false);
        }
      }
    }

    if (userIdentifierLookupCache.size > 2000) {
      userIdentifierLookupCache.clear();
    }
    userIdentifierLookupCache.set(lookupKey, now);
  } catch (err) {
    if (!isPgCircuitBreakerError(err)) {
      console.warn(
        '[WhatsAds Supabase Cache] User identifier refresh skipped:',
        err instanceof Error ? err.message : err
      );
    }
  }
}

/**
 * Version-gated operational table freshness helper.
 * Sends 1 tiny aggregate probe for the requested table scope, then ONLY pulls tables whose version changed.
 */
export async function ensureOperationalTablesFreshFromSupabase(
  scopeKey: string,
  tableNames: string[],
  ttlMs = 15_000
): Promise<void> {
  if (!getPgPool() || isPgCircuitOpen() || tableNames.length === 0) return;

  const validTables = tableNames.filter((t) => Boolean(OPERATIONAL_VERSION_EXPR[t]));
  if (validTables.length === 0) return;

  const now = Date.now();
  const lastAt = opScopeTimestamps.get(scopeKey) || 0;
  if (ttlMs > 0 && now - lastAt < ttlMs && validTables.every((t) => lastKnownOpVersions.has(t))) {
    return;
  }

  const existingFlight = inFlightOpScopes.get(scopeKey);
  if (existingFlight) {
    return existingFlight;
  }

  const task = (async () => {
    try {
      const selectParts = validTables.map(
        (t) => `(SELECT ${OPERATIONAL_VERSION_EXPR[t].versionExpr} FROM "${t}") AS "${t}"`
      );
      const probeRes = await pgQuery<Record<string, string>>(`SELECT ${selectParts.join(', ')}`);
      const row = probeRes.rows[0] || {};

      for (const tableName of validTables) {
        const spec = OPERATIONAL_VERSION_EXPR[tableName];
        const remoteVer = String(row[tableName] || '|0');
        const prevVer = lastKnownOpVersions.get(tableName);
        if (prevVer === remoteVer) continue;

        const isEmpty = remoteVer.endsWith('|0');
        if (isEmpty && !spec.reconcileDeletions) {
          lastKnownOpVersions.set(tableName, remoteVer);
          continue;
        }

        try {
          let rows: Array<Record<string, unknown>> = [];
          const remoteCount = extractCountFromVersion(remoteVer);
          const prevCount = lastKnownOpCount.get(tableName);
          const prevSyncAt = lastOpSyncAtByTable.get(tableName);
          const deltaTsCol = DELTA_TS_COL_BY_TABLE[tableName];
          const useDeltaQuery = Boolean(
            !isEmpty &&
              deltaTsCol &&
              prevVer &&
              prevCount !== undefined &&
              prevSyncAt &&
              (lastOpRemoteTsByTable.has(tableName) || prevSyncAt)
          );

          if (!isEmpty) {
            let selectClause = '*';
            if (
              tableName === 'media_assets' ||
              tableName === 'ai_studio_assets' ||
              tableName === 'ai_studio_jobs' ||
              tableName === 'ai_studio_audio_tracks' ||
              tableName === 'ai_studio_custom_backdrops' ||
              tableName === 'tracking_links'
            ) {
              const db = getDb();
              const localCols = db.prepare(`PRAGMA table_info("${tableName}")`).all() as Array<{ name: string }>;
              selectClause = localCols
                .map((c) => {
                  if (tableName === 'media_assets' && c.name === 'data_base64') {
                    return `NULL AS "data_base64"`;
                  }
                  if (
                    tableName === 'ai_studio_assets' &&
                    (c.name === 'preview_data_base64' ||
                      c.name === 'clean_data_base64' ||
                      c.name === 'thumbnail_preview_base64')
                  ) {
                    return `NULL AS "${c.name}"`;
                  }
                  if (tableName === 'ai_studio_jobs' && c.name === 'result_json') {
                    return `CASE WHEN "result_json" LIKE '%"data:image/%' THEN regexp_replace("result_json", '"thumbnailPreviewDataUrl":"data:image/[^"]*"', '"thumbnailPreviewDataUrl":null', 'g') ELSE "result_json" END AS "result_json"`;
                  }
                  if ((tableName === 'ai_studio_audio_tracks' || tableName === 'ai_studio_custom_backdrops') && c.name === 'data_base64') {
                    return `NULL AS "data_base64"`;
                  }
                  if (tableName === 'tracking_links' && c.name === 'qr_data_url') {
                    return `NULL AS "qr_data_url"`;
                  }
                  return `"${c.name}"`;
                })
                .join(', ');
            }

            if (useDeltaQuery && deltaTsCol) {
              const anchorMs = lastOpRemoteTsByTable.get(tableName) ?? prevSyncAt!;
              const sinceIso = new Date(anchorMs - 5_000).toISOString();
              const res = await pgQuery<Record<string, unknown>>(
                `SELECT ${selectClause} FROM "${tableName}" WHERE ${formatDeltaTsExpr(deltaTsCol)} >= $1`,
                [sinceIso]
              );
              rows = res.rows;
            } else if (CAPPED_COLD_EVENT_TABLES.has(tableName) && deltaTsCol) {
              const res = await pgQuery<Record<string, unknown>>(
                `SELECT ${selectClause} FROM "${tableName}" ORDER BY ${formatDeltaTsExpr(deltaTsCol)} DESC LIMIT 3000`
              );
              rows = res.rows;
            } else if (tableName === 'support_tickets') {
              const cutoff14d = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
              const res = await pgQuery<Record<string, unknown>>(
                `SELECT ${selectClause} FROM "support_tickets"
                 WHERE status != 'closed' OR COALESCE(updated_at, created_at) >= $1
                 ORDER BY updated_at DESC LIMIT 400`,
                [cutoff14d]
              );
              rows = res.rows;
            } else if (tableName === 'contact_messages') {
              const cutoff14d = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
              const res = await pgQuery<Record<string, unknown>>(
                `SELECT ${selectClause} FROM "contact_messages"
                 WHERE status != 'closed' OR COALESCE(updated_at, created_at) >= $1
                 ORDER BY COALESCE(updated_at, created_at) DESC LIMIT 400`,
                [cutoff14d]
              );
              rows = res.rows;
            } else {
              const res = await pgQuery<Record<string, unknown>>(`SELECT ${selectClause} FROM "${tableName}"`);
              rows = res.rows;
            }
          }

          if (rows.length > 0 || (spec.reconcileDeletions && !useDeltaQuery)) {
            upsertRemoteRowsIntoSqlite(tableName, spec.pk, rows, Boolean(spec.reconcileDeletions && !useDeltaQuery));
          }
          if (!isEmpty && spec.reconcileDeletions && useDeltaQuery) {
            const mayHaveDeletions =
              prevCount === undefined || remoteCount <= prevCount || rows.length !== remoteCount - prevCount;
            if (mayHaveDeletions) {
              const pkRes = await pgQuery<{ pk: string | number }>(`SELECT "${spec.pk}" AS pk FROM "${tableName}"`);
              reconcilePrimaryKeysWithSqlite(
                tableName,
                spec.pk,
                pkRes.rows.map((r) => r.pk)
              );
            }
          }
          lastKnownOpVersions.set(tableName, remoteVer);
          lastKnownOpCount.set(tableName, remoteCount);
          lastOpSyncAtByTable.set(tableName, Date.now());
          const remoteTsMs = extractMaxTsMsFromVersion(remoteVer);
          if (remoteTsMs !== null) {
            lastOpRemoteTsByTable.set(tableName, remoteTsMs);
          }
          if (tableName === 'publisher_profiles' || tableName === 'publisher_channels') {
            creatorCacheTimestamps.clear();
          }
        } catch (err) {
          console.warn(
            `[WhatsAds Supabase Cache] Operational pull skipped (${tableName}):`,
            err instanceof Error ? err.message : err
          );
        }
      }

      opScopeTimestamps.set(scopeKey, Date.now());
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || '');
      if (!msg.includes('does not exist') && !msg.includes('42P01') && !isPgCircuitBreakerError(err)) {
        console.warn(`[WhatsAds Supabase Cache] Operational probe (${scopeKey}) skipped:`, msg);
      }
      opScopeTimestamps.set(scopeKey, Date.now());
    } finally {
      inFlightOpScopes.delete(scopeKey);
    }
  })();

  inFlightOpScopes.set(scopeKey, task);
  return task;
}

export async function fetchSingleMediaAssetFromSupabase(assetId: string): Promise<boolean> {
  if (!getPgPool() || isPgCircuitOpen() || !assetId) return false;
  try {
    const db = getDb();
    const localCols = db.prepare('PRAGMA table_info("media_assets")').all() as Array<{ name: string }>;
    const colSql = localCols
      .map((c) =>
        c.name === 'data_base64'
          ? `CASE WHEN provider IN ('backblaze_b2', 'cloudflare_r2', 'local_ephemeral') THEN NULL ELSE "data_base64" END AS "data_base64"`
          : `"${c.name}"`
      )
      .join(', ');
    const res = await pgQuery<Record<string, unknown>>(`SELECT ${colSql} FROM media_assets WHERE id = $1 LIMIT 1`, [assetId]);
    if (res.rows.length > 0) {
      upsertRemoteRowsIntoSqlite('media_assets', 'id', res.rows, false);
      return true;
    }
  } catch {
    // non-blocking
  }
  return false;
}

export function invalidateAdvisorConversationCache(userId?: string): void {
  if (!userId) return;
  advisorThreadCacheTimestamps.delete(`visitor:${userId}`);
  advisorThreadCacheTimestamps.delete(`user:${userId}`);
}

/**
 * Targeted single-tenant Supabase lookup for active advisor conversations + cross-container user memory.
 * Replaces multi-tenant table scans on support_tickets / contact_messages / users during chat traffic.
 */
export async function ensureAdvisorConversationFreshFromSupabase(params: {
  userId: string;
  isVisitor: boolean;
  ttlMs?: number;
}): Promise<void> {
  if (!getPgPool() || isPgCircuitOpen() || !params.userId) return;
  const ttlMs = params.ttlMs ?? 20_000;
  const key = `${params.isVisitor ? 'visitor' : 'user'}:${params.userId}`;
  const now = Date.now();
  const cachedAt = advisorThreadCacheTimestamps.get(key) || 0;
  if (ttlMs > 0 && now - cachedAt < ttlMs) return;

  const existing = inFlightAdvisorThreads.get(key);
  if (existing) return existing;

  const task = (async () => {
    try {
      if (params.isVisitor) {
        const visitorEmail = `${params.userId}@visitor.whatsads.local`;
        const res = await pgQuery<Record<string, unknown>>(
          `SELECT * FROM contact_messages
           WHERE email = $1 AND topic = 'advisor_visitor_chat' AND status != 'closed'
           ORDER BY created_at DESC LIMIT 1`,
          [visitorEmail]
        );
        if (res.rows.length > 0) {
          upsertRemoteRowsIntoSqlite('contact_messages', 'id', res.rows, false);
        }
      } else {
        const memHash = `advisor_user_memory:${params.userId}`;
        const [ticketRes, memRes] = await Promise.all([
          pgQuery<Record<string, unknown>>(
            `SELECT * FROM support_tickets
             WHERE user_id = $1 AND is_live_chat = 1 AND status IN ('open', 'in_progress')
             ORDER BY created_at DESC LIMIT 1`,
            [params.userId]
          ),
          pgQuery<Record<string, unknown>>(
            'SELECT * FROM ai_cache_logs WHERE prompt_hash = $1 LIMIT 1',
            [memHash]
          ).catch(() => ({ rows: [] })),
        ]);
        if (ticketRes.rows.length > 0) {
          upsertRemoteRowsIntoSqlite('support_tickets', 'id', ticketRes.rows, false);
        }
        if (memRes.rows.length > 0) {
          upsertRemoteRowsIntoSqlite('ai_cache_logs', 'prompt_hash', memRes.rows, false);
        }
      }
      if (advisorThreadCacheTimestamps.size > 1500) {
        advisorThreadCacheTimestamps.clear();
      }
      advisorThreadCacheTimestamps.set(key, Date.now());
    } catch (err) {
      if (!isPgCircuitBreakerError(err)) {
        console.warn(
          `[WhatsAds Supabase Cache] Advisor thread refresh skipped (${key}):`,
          err instanceof Error ? err.message : err
        );
      }
    } finally {
      inFlightAdvisorThreads.delete(key);
    }
  })();

  inFlightAdvisorThreads.set(key, task);
  return task;
}

/**
 * Fetches a single public creator showcase + channels on-demand from Supabase (with 20s RAM TTL)
 * so new or updated creator storefronts work immediately across Cloud Run instances without pulling full tables.
 */
export async function refreshPublicCreatorFromSupabaseIfNeeded(slugOrId: string): Promise<void> {
  if (!getPgPool() || isPgCircuitOpen()) return;
  const clean = String(slugOrId || '').trim().toLowerCase();
  if (!clean) return;

  const now = Date.now();
  const cachedAt = creatorCacheTimestamps.get(clean);
  if (cachedAt && now - cachedAt < CREATOR_TTL_MS) {
    return;
  }

  try {
    const profileRes = await pgQuery<Record<string, unknown>>(
      `SELECT * FROM publisher_profiles WHERE LOWER(public_slug) = $1 OR LOWER(id) = $1 LIMIT 1`,
      [clean]
    );
    if (profileRes.rows.length === 0) {
      creatorCacheTimestamps.set(clean, now);
      return;
    }

    const profileRow = profileRes.rows[0];
    const userId = String(profileRow.user_id || '');
    const publisherId = String(profileRow.id || '');

    if (userId) {
      const userRes = await pgQuery<{ user_row: Record<string, unknown> }>(
        `SELECT (to_jsonb(u.*) - 'advisor_memory_json' - 'geo_matrix_prefs_json' - 'password_hash' - 'mfa_secret_enc' - 'mfa_recovery_codes_hash') AS user_row
         FROM users u WHERE u.id = $1 LIMIT 1`,
        [userId]
      );
      if (userRes.rows[0]?.user_row) {
        upsertRemoteRowsIntoSqlite('users', 'id', [userRes.rows[0].user_row], false);
      }
    }

    upsertRemoteRowsIntoSqlite('publisher_profiles', 'id', [profileRow], false);

    if (publisherId) {
      const channelsRes = await pgQuery<Record<string, unknown>>(
        'SELECT * FROM publisher_channels WHERE publisher_id = $1',
        [publisherId]
      );
      if (channelsRes.rows.length > 0) {
        upsertRemoteRowsIntoSqlite('publisher_channels', 'id', channelsRes.rows, false);
      }
    }

    if (creatorCacheTimestamps.size > 500) {
      creatorCacheTimestamps.clear();
    }
    creatorCacheTimestamps.set(clean, now);
  } catch (err) {
    if (!isPgCircuitBreakerError(err)) {
      console.warn(
        `[WhatsAds Supabase Cache] Creator refresh skipped (${clean}):`,
        err instanceof Error ? err.message : err
      );
    }
  }
}

/**
 * Direct Supabase query for cold genuis_analytics_events & contact_messages (no full table sync needed).
 */
export async function queryGenuisAnalyticsFromSupabase(
  since7d: string,
  since30d: string
): Promise<Record<string, unknown> | null> {
  if (!getPgPool()) return null;

  try {
    const [
      summary7dRes,
      summary30dRes,
      topPagesRes,
      byDeviceRes,
      byCountryRes,
      byCityRes,
      byOsRes,
      byBrowserRes,
      bySourceRes,
      topServicesRes,
      flowsRes,
      dailyTrendRes,
      contactRes,
    ] = await Promise.all([
      pgQuery<{
        totalEvents: string | number;
        pageviews: string | number;
        contactSubmits: string | number;
        uniqueVisitors: string | number;
      }>(
        `SELECT
           COUNT(*) AS "totalEvents",
           SUM(CASE WHEN event_type = 'pageview' THEN 1 ELSE 0 END) AS "pageviews",
           SUM(CASE WHEN event_type = 'contact_submit' THEN 1 ELSE 0 END) AS "contactSubmits",
           COUNT(DISTINCT session_hash) AS "uniqueVisitors"
         FROM genuis_analytics_events
         WHERE created_at >= $1`,
        [since7d]
      ),
      pgQuery<{
        totalEvents: string | number;
        pageviews: string | number;
        uniqueVisitors: string | number;
      }>(
        `SELECT
           COUNT(*) AS "totalEvents",
           SUM(CASE WHEN event_type = 'pageview' THEN 1 ELSE 0 END) AS "pageviews",
           COUNT(DISTINCT session_hash) AS "uniqueVisitors"
         FROM genuis_analytics_events
         WHERE created_at >= $1`,
        [since30d]
      ),
      pgQuery(
        `SELECT page_path AS "pagePath", COUNT(*)::int AS hits,
                ROUND(AVG(CASE WHEN duration_ms > 0 THEN duration_ms / 1000.0 END)::numeric, 1)::float AS "avgDwellSec",
                ROUND(AVG(CASE WHEN scroll_depth > 0 THEN scroll_depth END)::numeric, 0)::int AS "avgScrollPct"
         FROM genuis_analytics_events
         WHERE created_at >= $1
         GROUP BY page_path
         ORDER BY hits DESC
         LIMIT 10`,
        [since30d]
      ),
      pgQuery(
        `SELECT COALESCE(device_type, 'desktop') AS "deviceType", COUNT(*)::int AS hits
         FROM genuis_analytics_events
         WHERE created_at >= $1
         GROUP BY device_type
         ORDER BY hits DESC`,
        [since30d]
      ),
      pgQuery(
        `SELECT COALESCE(country_code, 'BJ') AS "countryCode", COUNT(*)::int AS hits
         FROM genuis_analytics_events
         WHERE created_at >= $1
         GROUP BY country_code
         ORDER BY hits DESC
         LIMIT 10`,
        [since30d]
      ),
      pgQuery(
        `SELECT COALESCE(city, 'Cotonou') AS city, COALESCE(country_code, 'BJ') AS "countryCode", COUNT(*)::int AS hits
         FROM genuis_analytics_events
         WHERE created_at >= $1
         GROUP BY city, country_code
         ORDER BY hits DESC
         LIMIT 10`,
        [since30d]
      ),
      pgQuery(
        `SELECT COALESCE(os_name, 'Inconnu') AS "osName", COUNT(*)::int AS hits
         FROM genuis_analytics_events
         WHERE created_at >= $1
         GROUP BY os_name
         ORDER BY hits DESC
         LIMIT 8`,
        [since30d]
      ),
      pgQuery(
        `SELECT COALESCE(browser_name, 'Navigateur') AS "browserName", COUNT(*)::int AS hits
         FROM genuis_analytics_events
         WHERE created_at >= $1
         GROUP BY browser_name
         ORDER BY hits DESC
         LIMIT 8`,
        [since30d]
      ),
      pgQuery(
        `SELECT COALESCE(traffic_source, 'direct') AS source, COUNT(*)::int AS hits
         FROM genuis_analytics_events
         WHERE created_at >= $1
         GROUP BY traffic_source
         ORDER BY hits DESC
         LIMIT 8`,
        [since30d]
      ),
      pgQuery(
        `SELECT COALESCE(service_tag, page_path) AS "serviceTag", COUNT(*)::int AS hits,
                ROUND(AVG(CASE WHEN duration_ms > 0 THEN duration_ms / 1000.0 END)::numeric, 1)::float AS "avgDwellSec"
         FROM genuis_analytics_events
         WHERE created_at >= $1 AND service_tag IS NOT NULL AND LENGTH(service_tag) > 0
         GROUP BY COALESCE(service_tag, page_path)
         ORDER BY hits DESC
         LIMIT 8`,
        [since30d]
      ),
      pgQuery(
        `SELECT previous_path AS "fromPath", page_path AS "toPath", COUNT(*)::int AS transitions
         FROM genuis_analytics_events
         WHERE created_at >= $1 AND previous_path IS NOT NULL AND LENGTH(previous_path) > 0 AND previous_path != page_path
         GROUP BY previous_path, page_path
         ORDER BY transitions DESC
         LIMIT 10`,
        [since30d]
      ),
      pgQuery(
        `SELECT TO_CHAR(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
                COUNT(*)::int AS "totalHits",
                COUNT(DISTINCT session_hash)::int AS "uniqueVisitors"
         FROM genuis_analytics_events
         WHERE created_at >= $1
         GROUP BY day
         ORDER BY day ASC`,
        [since7d]
      ),
      pgQuery(
        `SELECT id, name, email, phone, topic, message, status, created_at
         FROM contact_messages
         ORDER BY created_at DESC
         LIMIT 30`
      ),
    ]);

    const s7 = summary7dRes.rows[0] || { totalEvents: 0, pageviews: 0, contactSubmits: 0, uniqueVisitors: 0 };
    const s30 = summary30dRes.rows[0] || { totalEvents: 0, pageviews: 0, uniqueVisitors: 0 };

    return {
      summary7d: {
        totalEvents: Number(s7.totalEvents || 0),
        pageviews: Number(s7.pageviews || 0),
        contactSubmits: Number(s7.contactSubmits || 0),
        uniqueVisitors: Number(s7.uniqueVisitors || 0),
      },
      summary30d: {
        totalEvents: Number(s30.totalEvents || 0),
        pageviews: Number(s30.pageviews || 0),
        uniqueVisitors: Number(s30.uniqueVisitors || 0),
      },
      topPages: topPagesRes.rows,
      byDevice: byDeviceRes.rows,
      byCountry: byCountryRes.rows,
      byCity: byCityRes.rows,
      byOs: byOsRes.rows,
      byBrowser: byBrowserRes.rows,
      bySource: bySourceRes.rows,
      topServices: topServicesRes.rows,
      navigationFlows: flowsRes.rows,
      dailyTrend: dailyTrendRes.rows,
      contactMessages: contactRes.rows,
    };
  } catch (err) {
    if (!isPgCircuitBreakerError(err)) {
      console.warn('[WhatsAds Supabase Cache] Genuis analytics PG fallback:', err instanceof Error ? err.message : err);
    }
    return null;
  }
}

export async function querySeoColdLogsFromSupabase(since30d: string): Promise<{
  botCrawls: Array<Record<string, unknown>>;
  botStats: Array<{ botName: string; hits: number; lastSeen: string }>;
  faqMisses: Array<{ query: string; count: number; lastAskedAt: string }>;
  topCities: Array<{ city: string; countryCode: string; hits: number; avgLcpMs: number }>;
} | null> {
  if (!getPgPool()) return null;
  try {
    const [botCrawlsRes, botStatsRes, faqMissRes, topCitiesRes] = await Promise.all([
      pgQuery<Record<string, unknown>>('SELECT * FROM seo_bot_crawl_logs ORDER BY created_at DESC LIMIT 40'),
      pgQuery<{ botName: string; hits: number; lastSeen: string }>(
        `SELECT bot_name AS "botName", COUNT(*)::int AS hits, MAX(created_at) AS "lastSeen"
         FROM seo_bot_crawl_logs
         WHERE created_at >= $1
         GROUP BY bot_name
         ORDER BY hits DESC`,
        [since30d]
      ),
      pgQuery<{ query: string; count: number; lastAskedAt: string }>(
        `SELECT page_path AS query, COUNT(*)::int AS count, MAX(created_at) AS "lastAskedAt"
         FROM genuis_analytics_events
         WHERE event_type = 'faq_miss' AND created_at >= $1
         GROUP BY page_path
         ORDER BY count DESC
         LIMIT 15`,
        [since30d]
      ),
      pgQuery<{ city: string; countryCode: string; hits: number; avgLcpMs: number }>(
        `SELECT COALESCE(city, 'Cotonou') AS city, COALESCE(country_code, 'BJ') AS "countryCode",
                COUNT(*)::int AS hits, ROUND(AVG(COALESCE(lcp_ms, 0))::numeric)::int AS "avgLcpMs"
         FROM genuis_analytics_events
         WHERE created_at >= $1
         GROUP BY city, country_code
         ORDER BY hits DESC
         LIMIT 12`,
        [since30d]
      ),
    ]);
    return {
      botCrawls: botCrawlsRes.rows,
      botStats: botStatsRes.rows,
      faqMisses: faqMissRes.rows,
      topCities: topCitiesRes.rows,
    };
  } catch {
    return null;
  }
}

export async function queryDatabaseInventoryFromSupabase<
  T extends {
    engine: string;
    totalTables: number;
    expectedEnterpriseTables: number;
    totalRows: number;
    tables: Array<{ name: string; rowCount: number }>;
    recentSyncRuns: unknown[];
    integrations: Record<string, boolean | string | null>;
  },
>(localInventory: T): Promise<T> {
  if (!getPgPool()) return localInventory;

  const now = Date.now();
  if (cachedInventoryOverlay && cachedInventoryOverlay.expiresAt > now) {
    const mergedTables = localInventory.tables.map((t) => ({
      name: t.name,
      rowCount: cachedInventoryOverlay!.countsByTable[t.name] ?? t.rowCount,
    }));
    return {
      ...localInventory,
      engine: 'postgresql_supabase',
      totalRows: mergedTables.reduce((sum, t) => sum + t.rowCount, 0),
      tables: mergedTables,
      recentSyncRuns:
        cachedInventoryOverlay.recentSyncRuns.length > 0
          ? cachedInventoryOverlay.recentSyncRuns
          : localInventory.recentSyncRuns,
    };
  }

  try {
    const tableNames = localInventory.tables.map((t) => t.name);
    const coldStatsTables = new Set([
      'tracking_events',
      'web_ad_events',
      'smart_link_events',
      'sdk_app_events',
      'business_events',
      'asset_integration_events',
      'seo_bot_crawl_logs',
      'genuis_analytics_events',
      'audit_logs',
      'worth_audit_logs',
      'legal_forensic_incidents',
      'webhook_events',
      'ai_cache_logs',
      'translation_cache',
    ]);
    const exactCountTables = tableNames.filter((n) => !coldStatsTables.has(n));
    const coldNames = tableNames.filter((n) => coldStatsTables.has(n));

    const [exactCountsRes, statsCountsRes, runsRes] = await Promise.all([
      exactCountTables.length > 0
        ? pgQuery<{ tbl: string; exact: string | number }>(
            exactCountTables
              .map((name) => `SELECT '${name.replace(/'/g, "''")}' AS tbl, COUNT(*)::bigint AS exact FROM "${name.replace(/"/g, '""')}"`)
              .join(' UNION ALL ')
          )
        : Promise.resolve({ rows: [] as Array<{ tbl: string; exact: string | number }> }),
      coldNames.length > 0
        ? pgQuery<{ tbl: string; approx: string | number }>(
            `SELECT relname AS tbl, COALESCE(n_live_tup, 0)::bigint AS approx FROM pg_stat_user_tables WHERE schemaname = 'public' AND relname = ANY($1::text[])`,
            [coldNames]
          )
        : Promise.resolve({ rows: [] as Array<{ tbl: string; approx: string | number }> }),
      pgQuery<Record<string, unknown>>('SELECT * FROM data_sync_runs ORDER BY started_at DESC LIMIT 15'),
    ]);

    const countsByTable: Record<string, number> = {};
    for (const r of exactCountsRes.rows) {
      countsByTable[String(r.tbl)] = Number(r.exact || 0);
    }
    for (const r of statsCountsRes.rows) {
      countsByTable[String(r.tbl)] = Math.max(0, Number(r.approx || 0));
    }

    cachedInventoryOverlay = {
      expiresAt: now + INVENTORY_CACHE_TTL_MS,
      countsByTable,
      recentSyncRuns: runsRes.rows,
    };

    const mergedTables = localInventory.tables.map((t) => ({
      name: t.name,
      rowCount: countsByTable[t.name] ?? t.rowCount,
    }));

    return {
      ...localInventory,
      engine: 'postgresql_supabase',
      totalRows: mergedTables.reduce((sum, t) => sum + t.rowCount, 0),
      tables: mergedTables,
      recentSyncRuns: runsRes.rows.length > 0 ? runsRes.rows : localInventory.recentSyncRuns,
    };
  } catch {
    return localInventory;
  }
}

/**
 * Sends a JSON response with a weak HTTP ETag and returns 304 Not Modified
 * if the client already holds the exact same payload version.
 */
export function sendJsonWithEtag(req: Request, res: Response, payload: unknown): void {
  const jsonStr = JSON.stringify(payload);
  const hash = createHash('sha1').update(jsonStr).digest('base64url').slice(0, 18);
  const etag = `W/"${hash}"`;

  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', 'no-cache, must-revalidate');
  res.removeHeader('Pragma');
  res.removeHeader('Expires');
  res.setHeader('Vary', 'Accept-Encoding');

  const ifNoneMatch = String(req.headers['if-none-match'] || '').trim();
  if (ifNoneMatch && (ifNoneMatch === etag || ifNoneMatch.split(',').map((s) => s.trim()).includes(etag))) {
    res.status(304).end();
    return;
  }

  res.status(200).type('application/json; charset=utf-8').send(jsonStr);
}
