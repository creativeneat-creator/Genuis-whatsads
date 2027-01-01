-- WhatsAds — Complete Production PostgreSQL / Supabase Schema (48 Tables)
-- Strictly Zero Firebase (Cloudflare R2 + Tracking WhatsAds)
-- All financial amounts are stored in BIGINT minor currency units (never floats).

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  phone TEXT UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL,
  full_name TEXT NOT NULL,
  country_code TEXT NOT NULL DEFAULT 'BJ',
  preferred_language TEXT NOT NULL DEFAULT 'fr',
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
  mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  mfa_secret TEXT,
  kyc_status TEXT NOT NULL DEFAULT 'unverified',
  has_seen_onboarding INTEGER NOT NULL DEFAULT 0,
  deletion_requested_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  device_label TEXT NOT NULL,
  ip_address TEXT,
  mfa_verified BOOLEAN NOT NULL DEFAULT FALSE,
  revoked_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS otp_challenges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  target TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  purpose TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  verified_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS consents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  policy_type TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  accepted BOOLEAN NOT NULL,
  ip_address TEXT,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  org_type TEXT NOT NULL,
  owner_user_id TEXT NOT NULL REFERENCES users(id),
  country_code TEXT NOT NULL,
  city TEXT,
  registration_number TEXT,
  legal_rep_name TEXT,
  website_url TEXT,
  default_currency TEXT DEFAULT 'XOF',
  tax_id TEXT,
  client_fee_bps INTEGER DEFAULT 1000,
  avatar_url TEXT,
  phone TEXT,
  billing_address TEXT,
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS organization_members (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  member_role TEXT NOT NULL,
  client_scope_json TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(organization_id, user_id)
);

CREATE TABLE IF NOT EXISTS advertiser_profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  organization_id TEXT REFERENCES organizations(id),
  company_name TEXT NOT NULL,
  sector TEXT NOT NULL,
  website_url TEXT,
  logo_url TEXT,
  brand_color TEXT DEFAULT '#059669',
  country_code TEXT NOT NULL DEFAULT 'BJ',
  city TEXT,
  tax_id TEXT,
  billing_address TEXT,
  phone TEXT,
  verified_business BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS publisher_profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_name TEXT NOT NULL,
  avatar_url TEXT,
  bio TEXT,
  country_code TEXT NOT NULL DEFAULT 'BJ',
  region TEXT,
  city TEXT,
  district TEXT,
  contact_country_prefixes_json TEXT NOT NULL DEFAULT '[]',
  audience_country_weights_json TEXT NOT NULL DEFAULT '{}',
  measured_geo_json TEXT NOT NULL DEFAULT '{}',
  measured_hours_json TEXT NOT NULL DEFAULT '{}',
  calibration_token TEXT,
  calibration_clicks INTEGER NOT NULL DEFAULT 0,
  calibrated_at TIMESTAMPTZ,
  languages_json TEXT NOT NULL DEFAULT '["fr"]',
  categories_json TEXT NOT NULL DEFAULT '[]',
  interests_json TEXT NOT NULL DEFAULT '[]',
  age_brackets_json TEXT NOT NULL DEFAULT '[]',
  education_levels_json TEXT NOT NULL DEFAULT '[]',
  professions_json TEXT NOT NULL DEFAULT '[]',
  accepted_formats_json TEXT NOT NULL DEFAULT '["image","text_image","story_status"]',
  refused_categories_json TEXT NOT NULL DEFAULT '[]',
  availability_slots_per_day INTEGER NOT NULL DEFAULT 3,
  availability_hours TEXT NOT NULL DEFAULT '08:00-21:00',
  declared_audience_size BIGINT NOT NULL DEFAULT 0,
  audience_source TEXT NOT NULL DEFAULT 'DECLARED_BY_PUBLISHER',
  base_rate_cpc_minor BIGINT NOT NULL DEFAULT 2500,
  base_rate_cpl_minor BIGINT NOT NULL DEFAULT 15000,
  base_rate_cpa_minor BIGINT NOT NULL DEFAULT 50000,
  base_rate_forfait_minor BIGINT NOT NULL DEFAULT 150000,
  currency TEXT NOT NULL DEFAULT 'XOF',
  verification_status TEXT NOT NULL DEFAULT 'pending',
  auto_verified_at TIMESTAMPTZ,
  verification_source TEXT NOT NULL DEFAULT 'manual',
  is_premium BOOLEAN NOT NULL DEFAULT FALSE,
  onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  trust_score INTEGER NOT NULL DEFAULT 50,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS publisher_channels (
  id TEXT PRIMARY KEY,
  publisher_id TEXT NOT NULL REFERENCES publisher_profiles(id) ON DELETE CASCADE,
  channel_type TEXT NOT NULL,
  handle_or_name TEXT NOT NULL,
  declared_reach BIGINT NOT NULL DEFAULT 0,
  verified_reach BIGINT,
  reach_source TEXT NOT NULL DEFAULT 'DECLARED_BY_PUBLISHER',
  metadata_json TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reputation_history (
  id TEXT PRIMARY KEY,
  publisher_id TEXT NOT NULL REFERENCES publisher_profiles(id) ON DELETE CASCADE,
  score INTEGER NOT NULL,
  factors_json TEXT NOT NULL,
  contested BOOLEAN NOT NULL DEFAULT FALSE,
  contest_reason TEXT,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS countries_compliance (
  country_code TEXT PRIMARY KEY,
  country_name TEXT NOT NULL,
  currency TEXT NOT NULL,
  minor_unit_factor INTEGER NOT NULL DEFAULT 1,
  min_legal_age INTEGER NOT NULL DEFAULT 18,
  allow_gender_targeting BOOLEAN NOT NULL DEFAULT TRUE,
  privacy_min_audience BIGINT NOT NULL DEFAULT 500,
  feexpay_supported BOOLEAN NOT NULL DEFAULT FALSE,
  feexpay_methods_json TEXT NOT NULL DEFAULT '[]',
  crypto_allowed BOOLEAN NOT NULL DEFAULT FALSE,
  kyc_threshold_minor BIGINT NOT NULL DEFAULT 10000000,
  high_payout_dual_approval_minor BIGINT NOT NULL DEFAULT 25000000,
  restricted_sectors_json TEXT NOT NULL DEFAULT '[]',
  policy_version TEXT NOT NULL DEFAULT '2026.1',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS geo_locations (
  id TEXT PRIMARY KEY,
  country_code TEXT NOT NULL,
  level TEXT NOT NULL,
  name TEXT NOT NULL,
  parent_id TEXT,
  estimated_publishers BIGINT NOT NULL DEFAULT 0,
  estimated_audience BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS media_assets (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id),
  provider TEXT NOT NULL DEFAULT 'cloudflare_r2',
  public_id TEXT NOT NULL,
  secure_url TEXT NOT NULL,
  thumbnail_url TEXT,
  data_base64 TEXT,
  resource_type TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL,
  width INTEGER,
  height INTEGER,
  duration_sec DOUBLE PRECISION,
  moderation_status TEXT NOT NULL DEFAULT 'approved',
  expires_at TIMESTAMPTZ,
  purged_at TIMESTAMPTZ,
  storage_tier TEXT NOT NULL DEFAULT 'permanent',
  sha256_hash TEXT,
  storage_purged BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS campaign_drafts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mode TEXT NOT NULL,
  current_step INTEGER NOT NULL DEFAULT 1,
  payload_json TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS agency_clients (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  company_name TEXT,
  contact_name TEXT,
  email TEXT,
  phone TEXT,
  whatsapp_number TEXT,
  country_code TEXT NOT NULL DEFAULT 'BJ',
  city TEXT,
  sector TEXT,
  billing_mode TEXT NOT NULL DEFAULT 'agency_wallet',
  budget_cap_minor BIGINT NOT NULL DEFAULT 0,
  custom_fee_bps INTEGER,
  currency TEXT NOT NULL DEFAULT 'XOF',
  share_token TEXT UNIQUE NOT NULL,
  share_active BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  advertiser_user_id TEXT NOT NULL REFERENCES users(id),
  organization_id TEXT REFERENCES organizations(id),
  client_id TEXT REFERENCES agency_clients(id) ON DELETE SET NULL,
  client_name TEXT,
  title TEXT NOT NULL,
  mode TEXT NOT NULL,
  objective TEXT NOT NULL,
  billing_model TEXT NOT NULL,
  channel_type TEXT NOT NULL,
  currency TEXT NOT NULL,
  budget_total_minor BIGINT NOT NULL,
  budget_spent_minor BIGINT NOT NULL DEFAULT 0,
  unit_price_minor DOUBLE PRECISION NOT NULL,
  commission_bps INTEGER NOT NULL DEFAULT 1500,
  country_code TEXT NOT NULL,
  targeting_json TEXT NOT NULL,
  targeting_summary TEXT NOT NULL,
  creative_json TEXT NOT NULL,
  variants_json TEXT NOT NULL DEFAULT '[]',
  is_local_business BOOLEAN NOT NULL DEFAULT FALSE,
  is_live_campaign BOOLEAN NOT NULL DEFAULT FALSE,
  is_admin_sponsored BOOLEAN NOT NULL DEFAULT FALSE,
  live_quota_limit INTEGER,
  moderation_status TEXT NOT NULL DEFAULT 'pending_review',
  moderation_note TEXT,
  moderation_reasons_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft',
  duration_days INTEGER NOT NULL DEFAULT 3,
  start_date TIMESTAMPTZ,
  end_date TIMESTAMPTZ,
  escrow_certificate_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS forecasts (
  id TEXT PRIMARY KEY,
  campaign_id TEXT REFERENCES campaigns(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  model_version TEXT NOT NULL,
  comparable_count INTEGER NOT NULL,
  insufficient_data BOOLEAN NOT NULL,
  confidence_level TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reservations (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  publisher_id TEXT NOT NULL REFERENCES publisher_profiles(id),
  channel_type TEXT NOT NULL,
  allocated_budget_minor BIGINT NOT NULL,
  slots_reserved INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'proposed',
  match_score INTEGER NOT NULL DEFAULT 0,
  match_reasons_json TEXT NOT NULL DEFAULT '[]',
  assisted_share_payload_json TEXT,
  auto_renew BOOLEAN NOT NULL DEFAULT FALSE,
  last_renewed_at TIMESTAMPTZ,
  published_declared_at TIMESTAMPTZ,
  proof_note TEXT,
  reported_views INTEGER NOT NULL DEFAULT 0,
  verified_views INTEGER NOT NULL DEFAULT 0,
  views_proof_url TEXT,
  views_reported_at TIMESTAMPTZ,
  views_verification_status TEXT NOT NULL DEFAULT 'none',
  cpd_days_settled INTEGER NOT NULL DEFAULT 0,
  cpd_last_settled_at TIMESTAMPTZ,
  ugc_draft_status TEXT NOT NULL DEFAULT 'none',
  ugc_draft_video_url TEXT,
  ugc_draft_note TEXT,
  ugc_draft_submitted_at TIMESTAMPTZ,
  ugc_draft_reviewed_at TIMESTAMPTZ,
  ugc_draft_auto_approve_at TIMESTAMPTZ,
  tiktok_comment_code TEXT,
  tiktok_comment_leads INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tracking_links (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  reservation_id TEXT REFERENCES reservations(id) ON DELETE SET NULL,
  publisher_id TEXT REFERENCES publisher_profiles(id),
  destination_url TEXT NOT NULL,
  utm_params TEXT NOT NULL,
  qr_data_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tracking_events (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT UNIQUE NOT NULL,
  tracking_link_id TEXT NOT NULL REFERENCES tracking_links(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  publisher_id TEXT REFERENCES publisher_profiles(id),
  event_type TEXT NOT NULL,
  status TEXT NOT NULL,
  rejection_reason TEXT,
  ip_hash TEXT,
  ua_hash TEXT,
  continent TEXT,
  country_code TEXT,
  region TEXT,
  city TEXT,
  district TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  device_type TEXT,
  os_name TEXT,
  browser_name TEXT,
  connection_type TEXT,
  traffic_source TEXT,
  referrer_host TEXT,
  is_bot_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  attribution_model TEXT NOT NULL DEFAULT 'last_click',
  conversion_value_minor BIGINT NOT NULL DEFAULT 0,
  payout_minor BIGINT NOT NULL DEFAULT 0,
  commission_minor BIGINT NOT NULL DEFAULT 0,
  metadata_json TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  validated_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS wallets (
  id TEXT PRIMARY KEY,
  owner_type TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  currency TEXT NOT NULL,
  available_minor BIGINT NOT NULL DEFAULT 0,
  reserved_minor BIGINT NOT NULL DEFAULT 0,
  spent_minor BIGINT NOT NULL DEFAULT 0,
  disputed_minor BIGINT NOT NULL DEFAULT 0,
  pending_minor BIGINT NOT NULL DEFAULT 0,
  locked_dispute_minor BIGINT NOT NULL DEFAULT 0,
  paid_minor BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(owner_type, owner_id, currency)
);

CREATE TABLE IF NOT EXISTS ledger_transactions (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT UNIQUE NOT NULL,
  tx_type TEXT NOT NULL,
  reference_type TEXT NOT NULL,
  reference_id TEXT NOT NULL,
  currency TEXT NOT NULL,
  description TEXT NOT NULL,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ledger_entries (
  id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL REFERENCES ledger_transactions(id),
  wallet_id TEXT NOT NULL REFERENCES wallets(id),
  bucket TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('DEBIT', 'CREDIT')),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  provider TEXT NOT NULL,
  external_ref TEXT,
  idempotency_key TEXT UNIQUE NOT NULL,
  currency TEXT NOT NULL,
  amount_minor BIGINT NOT NULL,
  status TEXT NOT NULL,
  metadata_json TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  confirmed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS payouts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  publisher_id TEXT NOT NULL REFERENCES publisher_profiles(id),
  provider TEXT NOT NULL,
  destination_masked TEXT NOT NULL,
  country_code TEXT NOT NULL,
  currency TEXT NOT NULL,
  amount_minor BIGINT NOT NULL,
  fee_minor BIGINT NOT NULL DEFAULT 0,
  net_minor BIGINT NOT NULL,
  requires_dual_approval BOOLEAN NOT NULL DEFAULT FALSE,
  first_approved_by TEXT,
  second_approved_by TEXT,
  status TEXT NOT NULL DEFAULT 'requested',
  rejection_reason TEXT,
  external_ref TEXT,
  provider_status TEXT,
  provider_payload_json TEXT,
  fast_track BOOLEAN NOT NULL DEFAULT FALSE,
  processing_started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  sla_late_waiver_applied BOOLEAN NOT NULL DEFAULT FALSE,
  batch_wave_label TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS disputes (
  id TEXT PRIMARY KEY,
  opened_by_user_id TEXT NOT NULL REFERENCES users(id),
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  reservation_id TEXT REFERENCES reservations(id),
  tracking_event_id TEXT REFERENCES tracking_events(id),
  publisher_id TEXT REFERENCES publisher_profiles(id),
  currency TEXT NOT NULL,
  disputed_amount_minor BIGINT NOT NULL,
  reason TEXT NOT NULL,
  evidence_note TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  resolution_note TEXT,
  resolved_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS fraud_alerts (
  id TEXT PRIMARY KEY,
  severity TEXT NOT NULL,
  alert_type TEXT NOT NULL,
  campaign_id TEXT,
  user_id TEXT,
  details_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dedup_key TEXT,
  channel TEXT NOT NULL DEFAULT 'in_app',
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link_view TEXT,
  read_at TIMESTAMPTZ,
  delivery_status TEXT NOT NULL DEFAULT 'delivered',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  in_app BOOLEAN NOT NULL DEFAULT TRUE,
  email BOOLEAN NOT NULL DEFAULT TRUE,
  sms BOOLEAN NOT NULL DEFAULT FALSE,
  web_push BOOLEAN NOT NULL DEFAULT FALSE,
  marketing BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  subject TEXT NOT NULL,
  category TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  admin_reply TEXT,
  conversation_json TEXT,
  role_context TEXT DEFAULT 'visitor',
  is_live_chat INTEGER NOT NULL DEFAULT 0,
  requires_human INTEGER NOT NULL DEFAULT 0,
  assigned_agent_id TEXT,
  unread_admin INTEGER NOT NULL DEFAULT 0,
  unread_user INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS referrals (
  id TEXT PRIMARY KEY,
  referrer_user_id TEXT NOT NULL REFERENCES users(id),
  referred_user_id TEXT UNIQUE NOT NULL REFERENCES users(id),
  referral_code TEXT NOT NULL,
  bonus_minor BIGINT NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'XOF',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS brand_safety_rules (
  id TEXT PRIMARY KEY,
  rule_type TEXT NOT NULL,
  pattern TEXT NOT NULL,
  reason TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT,
  actor_role TEXT,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  details_json TEXT,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_cache_logs (
  prompt_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  task_type TEXT NOT NULL,
  response_json TEXT NOT NULL,
  tokens_estimated INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS oauth_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  provider_user_id TEXT NOT NULL,
  email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(provider, provider_user_id)
);

CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  organization_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,
  campaign_id TEXT REFERENCES campaigns(id) ON DELETE SET NULL,
  invoice_number TEXT UNIQUE NOT NULL,
  currency TEXT NOT NULL,
  subtotal_minor BIGINT NOT NULL,
  tax_minor BIGINT NOT NULL DEFAULT 0,
  total_minor BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'issued',
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS webhook_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  event_type TEXT NOT NULL,
  external_id TEXT,
  signature_valid BOOLEAN NOT NULL DEFAULT FALSE,
  payload_json TEXT NOT NULL,
  processed_status TEXT NOT NULL DEFAULT 'received',
  error_message TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS conversion_postback_configs (
  id TEXT PRIMARY KEY,
  advertiser_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  campaign_id TEXT REFERENCES campaigns(id) ON DELETE CASCADE,
  endpoint_url TEXT NOT NULL,
  secret_hint TEXT,
  attribution_model TEXT NOT NULL DEFAULT 'last_click',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pricing_rules (
  id TEXT PRIMARY KEY,
  country_code TEXT NOT NULL,
  region TEXT NOT NULL DEFAULT 'ALL',
  city TEXT NOT NULL DEFAULT 'ALL',
  age_bracket TEXT NOT NULL DEFAULT 'ALL',
  gender TEXT NOT NULL DEFAULT 'ALL',
  interest TEXT NOT NULL DEFAULT 'ALL',
  channel_type TEXT NOT NULL,
  billing_model TEXT NOT NULL,
  min_rate_minor DOUBLE PRECISION NOT NULL,
  recommended_rate_minor DOUBLE PRECISION NOT NULL,
  max_rate_minor DOUBLE PRECISION NOT NULL,
  is_agency_rate BOOLEAN NOT NULL DEFAULT FALSE,
  agency_price_minor DOUBLE PRECISION,
  currency TEXT NOT NULL,
  tax_rate_percent DOUBLE PRECISION NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tips_and_tricks (
  id TEXT PRIMARY KEY,
  target_role TEXT NOT NULL DEFAULT 'all',
  category TEXT NOT NULL DEFAULT 'general',
  title TEXT NOT NULL,
  badge_label TEXT,
  content_type TEXT NOT NULL DEFAULT 'text',
  media_url TEXT,
  body_text TEXT NOT NULL,
  copy_template TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  pinned_priority_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS data_sync_runs (
  id TEXT PRIMARY KEY,
  sync_type TEXT NOT NULL,
  target_engine TEXT NOT NULL,
  tables_synced INTEGER NOT NULL DEFAULT 0,
  records_synced INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  details_json TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS advertiser_payment_methods (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  provider_type TEXT NOT NULL,
  gateway_provider TEXT NOT NULL DEFAULT 'feexpay',
  supported_countries_json TEXT NOT NULL DEFAULT '["ALL"]',
  supported_currencies_json TEXT NOT NULL DEFAULT '["XOF","XAF","EUR","USD","CAD"]',
  account_details TEXT,
  instructions TEXT,
  fee_percent DOUBLE PRECISION NOT NULL DEFAULT 0,
  min_amount_minor BIGINT NOT NULL DEFAULT 500,
  max_amount_minor BIGINT NOT NULL DEFAULT 10000000,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS publisher_tier_configs (
  tier_key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  price_percent INTEGER NOT NULL DEFAULT 100,
  commission_bps INTEGER NOT NULL DEFAULT 1500,
  min_audience_size INTEGER NOT NULL DEFAULT 0,
  min_calibration_clicks INTEGER NOT NULL DEFAULT 0,
  min_trust_score INTEGER NOT NULL DEFAULT 0,
  min_active_channels INTEGER NOT NULL DEFAULT 1,
  min_account_age_days INTEGER NOT NULL DEFAULT 0,
  universal_rules_json TEXT NOT NULL DEFAULT '[]',
  specific_rules_json TEXT NOT NULL DEFAULT '[]',
  requires_technical_review BOOLEAN NOT NULL DEFAULT TRUE,
  description TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS contact_messages (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  topic TEXT NOT NULL DEFAULT 'general',
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  ip_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS genuis_analytics_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL DEFAULT 'pageview',
  page_path TEXT NOT NULL,
  referrer_host TEXT,
  country_code TEXT,
  device_type TEXT,
  session_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS faq_items (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL DEFAULT 'general',
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  helpful_yes INTEGER NOT NULL DEFAULT 0,
  helpful_no INTEGER NOT NULL DEFAULT 0,
  views_count INTEGER NOT NULL DEFAULT 0,
  doc_type TEXT DEFAULT 'text',
  source_filename TEXT,
  file_url TEXT,
  extracted_tokens TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_campaigns_adv ON campaigns(advertiser_user_id);
CREATE INDEX IF NOT EXISTS idx_campaigns_status ON campaigns(status, moderation_status);
CREATE INDEX IF NOT EXISTS idx_tracking_events_camp ON tracking_events(campaign_id, status);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_tx ON ledger_entries(transaction_id);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_wallet ON ledger_entries(wallet_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, read_at);
CREATE INDEX IF NOT EXISTS idx_oauth_user ON oauth_accounts(user_id);
CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id, status);
CREATE INDEX IF NOT EXISTS idx_payouts_user ON payouts(user_id, status);
CREATE INDEX IF NOT EXISTS idx_reservations_camp ON reservations(campaign_id, publisher_id);
CREATE INDEX IF NOT EXISTS idx_invoices_user ON invoices(user_id, status);
CREATE INDEX IF NOT EXISTS idx_webhook_events_provider ON webhook_events(provider, received_at);
CREATE INDEX IF NOT EXISTS idx_postback_configs_adv ON conversion_postback_configs(advertiser_user_id);
CREATE INDEX IF NOT EXISTS idx_pricing_rules_lookup ON pricing_rules(country_code, channel_type, billing_model);
CREATE INDEX IF NOT EXISTS idx_data_sync_runs_started ON data_sync_runs(started_at);
CREATE INDEX IF NOT EXISTS idx_adv_payment_methods_active ON advertiser_payment_methods(active, sort_order);
CREATE INDEX IF NOT EXISTS idx_contact_messages_created ON contact_messages(created_at, status);
CREATE INDEX IF NOT EXISTS idx_genuis_analytics_created ON genuis_analytics_events(created_at, event_type);
CREATE INDEX IF NOT EXISTS idx_faq_items_cat_order ON faq_items(active, category, sort_order);

-- Safe incremental column migrations for existing PostgreSQL / Supabase tables
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS client_fee_bps INTEGER DEFAULT 1000;
ALTER TABLE advertiser_profiles ADD COLUMN IF NOT EXISTS tax_id TEXT;
ALTER TABLE advertiser_profiles ADD COLUMN IF NOT EXISTS billing_address TEXT;
ALTER TABLE advertiser_profiles ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS moderation_reasons_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS duration_days INTEGER NOT NULL DEFAULT 3;
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS auto_renew BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS last_renewed_at TIMESTAMPTZ;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS billing_address TEXT;
ALTER TABLE media_assets ADD COLUMN IF NOT EXISTS data_base64 TEXT;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS is_admin_sponsored BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS contact_country_prefixes_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS interests_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS age_brackets_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS education_levels_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS professions_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS audience_country_weights_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS measured_geo_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS measured_hours_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS calibration_token TEXT;
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS calibration_clicks INTEGER NOT NULL DEFAULT 0;
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS calibrated_at TIMESTAMPTZ;
ALTER TABLE tracking_events ADD COLUMN IF NOT EXISTS continent TEXT;
ALTER TABLE tracking_events ADD COLUMN IF NOT EXISTS country_code TEXT;
ALTER TABLE tracking_events ADD COLUMN IF NOT EXISTS region TEXT;
ALTER TABLE tracking_events ADD COLUMN IF NOT EXISTS city TEXT;
ALTER TABLE tracking_events ADD COLUMN IF NOT EXISTS district TEXT;
ALTER TABLE tracking_events ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;
ALTER TABLE tracking_events ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;
ALTER TABLE tracking_events ADD COLUMN IF NOT EXISTS device_type TEXT;
ALTER TABLE tracking_events ADD COLUMN IF NOT EXISTS os_name TEXT;
ALTER TABLE tracking_events ADD COLUMN IF NOT EXISTS browser_name TEXT;
ALTER TABLE tracking_events ADD COLUMN IF NOT EXISTS connection_type TEXT;
ALTER TABLE tracking_events ADD COLUMN IF NOT EXISTS traffic_source TEXT;
ALTER TABLE tracking_events ADD COLUMN IF NOT EXISTS referrer_host TEXT;
CREATE INDEX IF NOT EXISTS idx_tracking_events_geo ON tracking_events(continent, country_code, created_at);
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS client_id TEXT;
CREATE INDEX IF NOT EXISTS idx_campaigns_client_id ON campaigns(client_id);
CREATE INDEX IF NOT EXISTS idx_agency_clients_owner ON agency_clients(owner_user_id, share_token);
ALTER TABLE pricing_rules ADD COLUMN IF NOT EXISTS region TEXT NOT NULL DEFAULT 'ALL';
ALTER TABLE pricing_rules ADD COLUMN IF NOT EXISTS city TEXT NOT NULL DEFAULT 'ALL';
ALTER TABLE pricing_rules ADD COLUMN IF NOT EXISTS age_bracket TEXT NOT NULL DEFAULT 'ALL';
ALTER TABLE pricing_rules ADD COLUMN IF NOT EXISTS gender TEXT NOT NULL DEFAULT 'ALL';
ALTER TABLE pricing_rules ADD COLUMN IF NOT EXISTS interest TEXT NOT NULL DEFAULT 'ALL';
ALTER TABLE pricing_rules ADD COLUMN IF NOT EXISTS is_agency_rate BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE pricing_rules ADD COLUMN IF NOT EXISTS agency_price_minor DOUBLE PRECISION;
ALTER TABLE users ADD COLUMN IF NOT EXISTS payout_method_type TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS payout_provider TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS payout_account TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS payout_account_name TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS payout_updated_at TIMESTAMPTZ;
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS payout_method_type TEXT;
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS payout_provider TEXT;
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS payout_account TEXT;
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS payout_account_name TEXT;
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS payout_updated_at TIMESTAMPTZ;
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS payout_method_type TEXT;
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS payout_account_name TEXT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS payment_method_id TEXT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS payment_method_name TEXT;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS payment_method_id TEXT;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS payment_method_name TEXT;
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS publisher_tier TEXT NOT NULL DEFAULT 'standard';
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS influencer_status TEXT NOT NULL DEFAULT 'none';
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS influencer_requested_tier TEXT;
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS influencer_evidence_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS influencer_requested_at TIMESTAMPTZ;
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS influencer_reviewed_at TIMESTAMPTZ;
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS influencer_reviewed_by TEXT;
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS influencer_review_note TEXT;
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS auto_verified_at TIMESTAMPTZ;
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS verification_source TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE worth_proof_analysis ADD COLUMN IF NOT EXISTS manipulation_score INTEGER NOT NULL DEFAULT 0;
ALTER TABLE worth_proof_analysis ADD COLUMN IF NOT EXISTS tamper_verdict TEXT NOT NULL DEFAULT 'CLEAN';

-- WORTH PROOF INTELLIGENCE (16 tables)
CREATE TABLE IF NOT EXISTS worth_policy_versions (
  id TEXT PRIMARY KEY,
  version_code TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  rules_json TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS worth_campaign_profiles (
  id TEXT PRIMARY KEY,
  campaign_id TEXT UNIQUE NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  proof_mode TEXT NOT NULL DEFAULT 'WORTH_P3_ESCROW',
  required_proof_level TEXT NOT NULL DEFAULT 'P3',
  schedule_preset TEXT NOT NULL DEFAULT 'standard_6h_18h_24h',
  max_billable_views_cap INTEGER,
  min_authenticity_score INTEGER NOT NULL DEFAULT 75,
  policy_version TEXT NOT NULL DEFAULT 'v1.0.0',
  escrow_hold_hours INTEGER NOT NULL DEFAULT 24,
  auto_settle_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS worth_media_variants (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  publisher_id TEXT NOT NULL REFERENCES publisher_profiles(id) ON DELETE CASCADE,
  reservation_id TEXT REFERENCES reservations(id) ON DELETE CASCADE,
  base_media_url TEXT,
  variant_media_url TEXT,
  watermark_id TEXT NOT NULL,
  sha256_hash TEXT NOT NULL,
  dhash_hex TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT 'png',
  width INTEGER,
  height INTEGER,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS worth_watermark_registry (
  id TEXT PRIMARY KEY,
  watermark_code TEXT UNIQUE NOT NULL,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  publisher_id TEXT NOT NULL REFERENCES publisher_profiles(id) ON DELETE CASCADE,
  variant_id TEXT NOT NULL REFERENCES worth_media_variants(id) ON DELETE CASCADE,
  payload_hmac TEXT NOT NULL,
  embedding_method TEXT NOT NULL DEFAULT 'LSB_TEXT_DUAL_V1',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS worth_device_attestations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  publisher_id TEXT REFERENCES publisher_profiles(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  device_fingerprint_hash TEXT NOT NULL,
  attestation_provider TEXT NOT NULL DEFAULT 'web_crypto_fallback',
  attestation_status TEXT NOT NULL DEFAULT 'fallback_compatible',
  integrity_score INTEGER NOT NULL DEFAULT 60,
  os_version TEXT,
  app_version TEXT,
  is_rooted_or_emulator BOOLEAN NOT NULL DEFAULT FALSE,
  raw_claims_json TEXT NOT NULL DEFAULT '{}',
  verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS worth_proof_sessions (
  id TEXT PRIMARY KEY,
  reservation_id TEXT NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  publisher_id TEXT NOT NULL REFERENCES publisher_profiles(id) ON DELETE CASCADE,
  session_code TEXT NOT NULL,
  sequence_index INTEGER NOT NULL DEFAULT 1,
  window_label TEXT NOT NULL DEFAULT 'T+6h',
  scheduled_after TIMESTAMPTZ NOT NULL,
  scheduled_before TIMESTAMPTZ NOT NULL,
  required_capture_type TEXT NOT NULL DEFAULT 'SCREENSHOT_PRIMARY',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS worth_challenges (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES worth_proof_sessions(id) ON DELETE CASCADE,
  publisher_id TEXT NOT NULL REFERENCES publisher_profiles(id) ON DELETE CASCADE,
  challenge_code TEXT UNIQUE NOT NULL,
  nonce_hmac TEXT NOT NULL,
  prompt_instruction TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'issued',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS worth_proofs (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  reservation_id TEXT NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  publisher_id TEXT NOT NULL REFERENCES publisher_profiles(id) ON DELETE CASCADE,
  session_id TEXT REFERENCES worth_proof_sessions(id) ON DELETE SET NULL,
  challenge_id TEXT REFERENCES worth_challenges(id) ON DELETE SET NULL,
  media_asset_id TEXT,
  proof_media_url TEXT,
  capture_type TEXT NOT NULL DEFAULT 'SCREENSHOT_PRIMARY',
  declared_views_count INTEGER NOT NULL DEFAULT 0,
  validated_billable_views INTEGER NOT NULL DEFAULT 0,
  client_sha256 TEXT,
  server_sha256 TEXT NOT NULL,
  dhash_hex TEXT,
  mime_type TEXT,
  file_size_bytes BIGINT NOT NULL DEFAULT 0,
  width INTEGER,
  height INTEGER,
  ip_hash TEXT,
  device_fingerprint_hash TEXT,
  proof_level TEXT NOT NULL DEFAULT 'P1',
  decision_code TEXT NOT NULL DEFAULT 'D',
  appeal_status TEXT,
  appeal_reason TEXT,
  appealed_at TIMESTAMPTZ,
  purge_after TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS worth_proof_analysis (
  id TEXT PRIMARY KEY,
  proof_id TEXT UNIQUE NOT NULL REFERENCES worth_proofs(id) ON DELETE CASCADE,
  engine_mode TEXT NOT NULL DEFAULT 'local_zero_cost',
  external_api_cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
  magic_bytes_valid BOOLEAN NOT NULL DEFAULT FALSE,
  os_capture_profile TEXT,
  tamper_software_detected TEXT,
  sharpness_score DOUBLE PRECISION NOT NULL DEFAULT 0,
  creative_similarity_score DOUBLE PRECISION NOT NULL DEFAULT 0,
  watermark_detected BOOLEAN NOT NULL DEFAULT FALSE,
  watermark_matched_variant BOOLEAN NOT NULL DEFAULT FALSE,
  extracted_watermark_code TEXT,
  challenge_detected BOOLEAN NOT NULL DEFAULT FALSE,
  ocr_views_extracted INTEGER,
  ocr_confidence DOUBLE PRECISION NOT NULL DEFAULT 0,
  manipulation_score INTEGER NOT NULL DEFAULT 0,
  tamper_verdict TEXT NOT NULL DEFAULT 'CLEAN',
  forensics_flags_json TEXT NOT NULL DEFAULT '[]',
  raw_analysis_json TEXT NOT NULL DEFAULT '{}',
  analyzed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS worth_counter_observations (
  id TEXT PRIMARY KEY,
  proof_id TEXT NOT NULL REFERENCES worth_proofs(id) ON DELETE CASCADE,
  reservation_id TEXT NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  publisher_id TEXT NOT NULL REFERENCES publisher_profiles(id) ON DELETE CASCADE,
  observed_count INTEGER NOT NULL,
  previous_count INTEGER NOT NULL DEFAULT 0,
  delta_count INTEGER NOT NULL DEFAULT 0,
  billable_delta_count INTEGER NOT NULL DEFAULT 0,
  observation_source TEXT NOT NULL DEFAULT 'LOCAL_ROI_DECLARED_CROSSCHECK',
  monotony_valid BOOLEAN NOT NULL DEFAULT TRUE,
  coherence_with_clicks DOUBLE PRECISION NOT NULL DEFAULT 1,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS worth_risk_signals (
  id TEXT PRIMARY KEY,
  proof_id TEXT REFERENCES worth_proofs(id) ON DELETE CASCADE,
  publisher_id TEXT REFERENCES publisher_profiles(id) ON DELETE CASCADE,
  campaign_id TEXT REFERENCES campaigns(id) ON DELETE CASCADE,
  signal_code TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'low',
  weight INTEGER NOT NULL DEFAULT 0,
  description TEXT NOT NULL,
  evidence_json TEXT NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS worth_fraud_relations (
  id TEXT PRIMARY KEY,
  entity_a_type TEXT NOT NULL,
  entity_a_id TEXT NOT NULL,
  entity_b_type TEXT NOT NULL,
  entity_b_id TEXT NOT NULL,
  relation_type TEXT NOT NULL,
  weight INTEGER NOT NULL DEFAULT 1,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(entity_a_type, entity_a_id, entity_b_type, entity_b_id, relation_type)
);

CREATE TABLE IF NOT EXISTS worth_evidence_scores (
  id TEXT PRIMARY KEY,
  proof_id TEXT UNIQUE NOT NULL REFERENCES worth_proofs(id) ON DELETE CASCADE,
  authenticity_score INTEGER NOT NULL,
  reliability_score INTEGER NOT NULL,
  views_doc_score INTEGER NOT NULL,
  verified_interactions_count INTEGER NOT NULL DEFAULT 0,
  risk_penalty INTEGER NOT NULL DEFAULT 0,
  final_confidence TEXT NOT NULL DEFAULT 'low',
  scoring_version TEXT NOT NULL DEFAULT 'v1.0.0',
  computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS worth_decisions (
  id TEXT PRIMARY KEY,
  proof_id TEXT UNIQUE NOT NULL REFERENCES worth_proofs(id) ON DELETE CASCADE,
  decision_code TEXT NOT NULL,
  proof_level TEXT NOT NULL,
  public_reason TEXT NOT NULL,
  internal_reason TEXT NOT NULL,
  billable_views INTEGER NOT NULL DEFAULT 0,
  gross_settlement_minor BIGINT NOT NULL DEFAULT 0,
  publisher_net_minor BIGINT NOT NULL DEFAULT 0,
  commission_minor BIGINT NOT NULL DEFAULT 0,
  financial_event_type TEXT,
  financial_tx_id TEXT,
  decided_by TEXT NOT NULL DEFAULT 'worth_engine',
  decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS worth_cases (
  id TEXT PRIMARY KEY,
  proof_id TEXT REFERENCES worth_proofs(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  reservation_id TEXT REFERENCES reservations(id) ON DELETE CASCADE,
  publisher_id TEXT NOT NULL REFERENCES publisher_profiles(id) ON DELETE CASCADE,
  case_type TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'open',
  held_amount_minor BIGINT NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'XOF',
  assigned_admin_id TEXT,
  summary TEXT NOT NULL,
  resolution_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS worth_audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT,
  actor_role TEXT,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_worth_variants_pub ON worth_media_variants(campaign_id, publisher_id);
CREATE INDEX IF NOT EXISTS idx_worth_sessions_res ON worth_proof_sessions(reservation_id, status);
CREATE INDEX IF NOT EXISTS idx_worth_proofs_camp ON worth_proofs(campaign_id, publisher_id, decision_code);
CREATE INDEX IF NOT EXISTS idx_worth_proofs_sha ON worth_proofs(server_sha256);
CREATE INDEX IF NOT EXISTS idx_worth_proofs_dhash ON worth_proofs(dhash_hex);
CREATE INDEX IF NOT EXISTS idx_worth_cases_status ON worth_cases(status, severity);
CREATE INDEX IF NOT EXISTS idx_worth_relations_a ON worth_fraud_relations(entity_a_type, entity_a_id);
CREATE INDEX IF NOT EXISTS idx_worth_relations_b ON worth_fraud_relations(entity_b_type, entity_b_id);
CREATE INDEX IF NOT EXISTS idx_worth_audit_created ON worth_audit_logs(created_at);

ALTER TABLE worth_proofs ADD COLUMN IF NOT EXISTS channel_type TEXT NOT NULL DEFAULT 'whatsapp_status';
ALTER TABLE worth_cases ADD COLUMN IF NOT EXISTS channel_type TEXT NOT NULL DEFAULT 'whatsapp_status';

-- WhatsAds TikTok Proof (5 enterprise tables)
CREATE TABLE IF NOT EXISTS tiktok_connected_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  owner_role TEXT NOT NULL,
  authorized_client_id TEXT REFERENCES agency_clients(id) ON DELETE SET NULL,
  tiktok_open_id TEXT NOT NULL,
  tiktok_union_id TEXT,
  username TEXT,
  display_name TEXT,
  avatar_url TEXT,
  scopes_granted TEXT NOT NULL DEFAULT '',
  follower_count BIGINT NOT NULL DEFAULT 0,
  following_count BIGINT NOT NULL DEFAULT 0,
  likes_count BIGINT NOT NULL DEFAULT 0,
  video_count INTEGER NOT NULL DEFAULT 0,
  access_token_enc TEXT NOT NULL,
  refresh_token_enc TEXT,
  token_expires_at TIMESTAMPTZ NOT NULL,
  refresh_expires_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'active',
  last_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, tiktok_open_id, owner_role)
);

CREATE TABLE IF NOT EXISTS tiktok_video_associations (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  reservation_id TEXT NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  publisher_id TEXT NOT NULL REFERENCES publisher_profiles(id) ON DELETE CASCADE,
  connected_account_id TEXT REFERENCES tiktok_connected_accounts(id) ON DELETE SET NULL,
  tiktok_video_id TEXT NOT NULL,
  video_url TEXT,
  cover_image_url TEXT,
  title TEXT,
  mark_code TEXT NOT NULL,
  source_sha256 TEXT,
  source_dhash TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(campaign_id, publisher_id, tiktok_video_id)
);

CREATE TABLE IF NOT EXISTS tiktok_metric_snapshots (
  id TEXT PRIMARY KEY,
  association_id TEXT NOT NULL REFERENCES tiktok_video_associations(id) ON DELETE CASCADE,
  connected_account_id TEXT REFERENCES tiktok_connected_accounts(id) ON DELETE SET NULL,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  reservation_id TEXT NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  publisher_id TEXT NOT NULL REFERENCES publisher_profiles(id) ON DELETE CASCADE,
  snapshot_window TEXT NOT NULL DEFAULT 'T+6h',
  source_type TEXT NOT NULL DEFAULT 'tiktok_api_v2',
  view_count BIGINT NOT NULL DEFAULT 0,
  like_count BIGINT NOT NULL DEFAULT 0,
  comment_count BIGINT NOT NULL DEFAULT 0,
  share_count BIGINT NOT NULL DEFAULT 0,
  follower_count BIGINT NOT NULL DEFAULT 0,
  delta_views BIGINT NOT NULL DEFAULT 0,
  delta_followers BIGINT NOT NULL DEFAULT 0,
  billable_delta_views BIGINT NOT NULL DEFAULT 0,
  proof_id TEXT REFERENCES worth_proofs(id) ON DELETE SET NULL,
  raw_payload_json TEXT NOT NULL DEFAULT '{}',
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tiktok_fraud_signals (
  id TEXT PRIMARY KEY,
  association_id TEXT REFERENCES tiktok_video_associations(id) ON DELETE CASCADE,
  snapshot_id TEXT REFERENCES tiktok_metric_snapshots(id) ON DELETE CASCADE,
  campaign_id TEXT REFERENCES campaigns(id) ON DELETE CASCADE,
  publisher_id TEXT REFERENCES publisher_profiles(id) ON DELETE CASCADE,
  signal_code TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'low',
  weight INTEGER NOT NULL DEFAULT 0,
  description TEXT NOT NULL,
  evidence_json TEXT NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tiktok_attribution_events (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  reservation_id TEXT REFERENCES reservations(id) ON DELETE SET NULL,
  publisher_id TEXT REFERENCES publisher_profiles(id) ON DELETE SET NULL,
  association_id TEXT REFERENCES tiktok_video_associations(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  external_ref TEXT,
  amount_minor BIGINT NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'XOF',
  postback_verified BOOLEAN NOT NULL DEFAULT FALSE,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tiktok_acc_user ON tiktok_connected_accounts(user_id, owner_role, status);
CREATE INDEX IF NOT EXISTS idx_tiktok_assoc_res ON tiktok_video_associations(reservation_id, campaign_id);
CREATE INDEX IF NOT EXISTS idx_tiktok_assoc_vid ON tiktok_video_associations(tiktok_video_id);
CREATE INDEX IF NOT EXISTS idx_tiktok_snap_assoc ON tiktok_metric_snapshots(association_id, captured_at);
CREATE INDEX IF NOT EXISTS idx_tiktok_fraud_camp ON tiktok_fraud_signals(campaign_id, publisher_id, severity);
CREATE INDEX IF NOT EXISTS idx_tiktok_attr_camp ON tiktok_attribution_events(campaign_id, event_type, created_at);

ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS is_flash_brief BOOLEAN NOT NULL DEFAULT FALSE;

-- WhatsAds Community (7 enterprise tables: Leaderboards, Challenges, Rewards, Certifications & Loyalty)
CREATE TABLE IF NOT EXISTS community_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  xp_points INTEGER NOT NULL DEFAULT 0,
  community_level TEXT NOT NULL DEFAULT 'bronze',
  current_streak_weeks INTEGER NOT NULL DEFAULT 0,
  longest_streak_weeks INTEGER NOT NULL DEFAULT 0,
  commission_discount_bps INTEGER NOT NULL DEFAULT 0,
  free_withdrawals_remaining INTEGER NOT NULL DEFAULT 0,
  marketplace_boost_until TIMESTAMPTZ,
  discount_expires_at TIMESTAMPTZ,
  last_active_week TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS community_challenges (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'reliability',
  metric_key TEXT NOT NULL,
  target_value INTEGER NOT NULL DEFAULT 1,
  reward_xp INTEGER NOT NULL DEFAULT 50,
  reward_bonus_minor BIGINT NOT NULL DEFAULT 0,
  reward_commission_discount_bps INTEGER NOT NULL DEFAULT 0,
  period TEXT NOT NULL DEFAULT 'lifetime',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS community_challenge_claims (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  challenge_id TEXT NOT NULL REFERENCES community_challenges(id) ON DELETE CASCADE,
  progress_value INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'claimed',
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, challenge_id)
);

CREATE TABLE IF NOT EXISTS community_rewards (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  reward_type TEXT NOT NULL,
  cost_xp INTEGER NOT NULL DEFAULT 100,
  value_minor BIGINT NOT NULL DEFAULT 0,
  duration_days INTEGER NOT NULL DEFAULT 7,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS community_reward_redemptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reward_id TEXT NOT NULL REFERENCES community_rewards(id) ON DELETE CASCADE,
  cost_xp INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  expires_at TIMESTAMPTZ,
  redeemed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS community_certifications (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL,
  description TEXT NOT NULL,
  track TEXT NOT NULL,
  questions_json TEXT NOT NULL,
  passing_score INTEGER NOT NULL DEFAULT 75,
  reward_xp INTEGER NOT NULL DEFAULT 150,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS community_user_certifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  certification_id TEXT NOT NULL REFERENCES community_certifications(id) ON DELETE CASCADE,
  certificate_code TEXT UNIQUE NOT NULL,
  score_percent INTEGER NOT NULL DEFAULT 0,
  passed BOOLEAN NOT NULL DEFAULT FALSE,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, certification_id)
);

CREATE INDEX IF NOT EXISTS idx_comm_claims_user ON community_challenge_claims(user_id);
CREATE INDEX IF NOT EXISTS idx_comm_redeem_user ON community_reward_redemptions(user_id, status);
CREATE INDEX IF NOT EXISTS idx_comm_certs_user ON community_user_certifications(user_id, passed);

-- Enterprise P1/P2/P3 columns: A/B testing, Retargeting, eCommerce CAPI, Auto-Payout, Encrypted Payouts
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS ab_test_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS ab_auto_allocate BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS ab_winner_variant_id TEXT;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS retarget_source_campaign_id TEXT;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS ecommerce_config_json TEXT;
ALTER TABLE tracking_events ADD COLUMN IF NOT EXISTS variant_id TEXT;
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS auto_payout_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS auto_payout_day TEXT NOT NULL DEFAULT 'friday';
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS auto_payout_min_minor BIGINT NOT NULL DEFAULT 5000;
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS last_auto_payout_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS payout_account_encrypted TEXT;
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS payout_account_encrypted TEXT;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS escrow_certificate_code TEXT;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS youtube_pack TEXT;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS youtube_target_views INTEGER NOT NULL DEFAULT 0;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS youtube_target_subscribers INTEGER NOT NULL DEFAULT 0;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS youtube_target_likes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS youtube_target_comments INTEGER NOT NULL DEFAULT 0;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS youtube_pricing_breakdown_json TEXT;
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS cpd_days_settled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS cpd_last_settled_at TIMESTAMPTZ;
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS external_ref TEXT;
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS provider_status TEXT;
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS provider_payload_json TEXT;
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS fast_track BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS processing_started_at TIMESTAMPTZ;
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS sla_late_waiver_applied BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS sla_delay_cause TEXT;
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS batch_wave_label TEXT;

CREATE TABLE IF NOT EXISTS campaign_ab_variants (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  variant_label TEXT NOT NULL,
  headline TEXT NOT NULL,
  body_text TEXT,
  cta_text TEXT,
  media_url TEXT,
  weight_percent INTEGER NOT NULL DEFAULT 50,
  is_winner BOOLEAN NOT NULL DEFAULT FALSE,
  impressions_count INTEGER NOT NULL DEFAULT 0,
  clicks_count INTEGER NOT NULL DEFAULT 0,
  leads_count INTEGER NOT NULL DEFAULT 0,
  conversions_count INTEGER NOT NULL DEFAULT 0,
  spend_minor BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS agency_invoices (
  id TEXT PRIMARY KEY,
  invoice_number TEXT UNIQUE NOT NULL,
  agency_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  organization_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,
  client_id TEXT REFERENCES agency_clients(id) ON DELETE SET NULL,
  invoice_type TEXT NOT NULL DEFAULT 'proforma',
  period_month TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'XOF',
  subtotal_minor BIGINT NOT NULL DEFAULT 0,
  agency_fee_minor BIGINT NOT NULL DEFAULT 0,
  tax_minor BIGINT NOT NULL DEFAULT 0,
  total_minor BIGINT NOT NULL DEFAULT 0,
  line_items_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'issued',
  notes TEXT,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  due_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT UNIQUE NOT NULL,
  p256dh TEXT NOT NULL,
  auth_secret TEXT NOT NULL,
  user_agent TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  last_notified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS webauthn_credentials (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credential_id TEXT UNIQUE NOT NULL,
  public_key_b64 TEXT NOT NULL,
  counter BIGINT NOT NULL DEFAULT 0,
  transports_json TEXT,
  device_label TEXT,
  aaguid TEXT,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS webauthn_challenges (
  token TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  user_id TEXT,
  rp_id TEXT NOT NULL,
  origin TEXT NOT NULL,
  expires_at BIGINT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ab_variants_camp ON campaign_ab_variants(campaign_id);
CREATE INDEX IF NOT EXISTS idx_agency_invoices_user ON agency_invoices(agency_user_id, period_month);
CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_id, active);
CREATE INDEX IF NOT EXISTS idx_webauthn_user ON webauthn_credentials(user_id);
CREATE INDEX IF NOT EXISTS idx_webauthn_challenges_exp ON webauthn_challenges(expires_at);

CREATE TABLE IF NOT EXISTS youtube_action_protections (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  reservation_id TEXT NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  publisher_id TEXT NOT NULL REFERENCES publisher_profiles(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  proof_id TEXT REFERENCES worth_proofs(id) ON DELETE SET NULL,
  youtube_video_url TEXT,
  action_type TEXT NOT NULL DEFAULT 'views_30s',
  watch_seconds INTEGER NOT NULL DEFAULT 0,
  reward_minor BIGINT NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'XOF',
  status TEXT NOT NULL DEFAULT 'active_hold_30d',
  lock_until TIMESTAMPTZ NOT NULL,
  clawed_back_minor BIGINT NOT NULL DEFAULT 0,
  penalty_trust_delta INTEGER NOT NULL DEFAULT 0,
  evidence_note TEXT,
  verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  checked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_yt_prot_res ON youtube_action_protections(reservation_id, status);
CREATE INDEX IF NOT EXISTS idx_yt_prot_pub ON youtube_action_protections(publisher_id, status, lock_until);

-- Sovereign SEO, Deep Behavioral Telemetry, Core Web Vitals RUM & Role Showcase Extensions
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS city TEXT;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS region TEXT;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS os_name TEXT;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS browser_name TEXT;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS traffic_source TEXT;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS duration_ms INTEGER NOT NULL DEFAULT 0;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS scroll_depth INTEGER NOT NULL DEFAULT 0;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS service_tag TEXT;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS previous_path TEXT;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS lcp_ms INTEGER;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS inp_ms INTEGER;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS cls_score DOUBLE PRECISION;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS ttfb_ms INTEGER;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS utm_source TEXT;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS utm_medium TEXT;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS utm_campaign TEXT;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS user_role TEXT;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS visitor_key TEXT;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS ip_address TEXT;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS ip_hash TEXT;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS user_id TEXT;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS user_email TEXT;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS user_name TEXT;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS action_label TEXT;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS action_category TEXT;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS action_target TEXT;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS metadata_json TEXT;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS is_returning_client INTEGER NOT NULL DEFAULT 0;
ALTER TABLE genuis_analytics_events ADD COLUMN IF NOT EXISTS client_visit_count INTEGER NOT NULL DEFAULT 1;
CREATE INDEX IF NOT EXISTS idx_genuis_analytics_visitor ON genuis_analytics_events(visitor_key, created_at);
CREATE INDEX IF NOT EXISTS idx_genuis_analytics_ip ON genuis_analytics_events(ip_address, created_at);

ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS public_slug TEXT;
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS public_showcase_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS showcase_views INTEGER NOT NULL DEFAULT 0;
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS badge_embed_count INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_publisher_public_slug ON publisher_profiles(public_slug);

ALTER TABLE organizations ADD COLUMN IF NOT EXISTS public_slug TEXT;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS public_showcase_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS showcase_views INTEGER NOT NULL DEFAULT 0;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS badge_embed_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE advertiser_profiles ADD COLUMN IF NOT EXISTS public_slug TEXT;
ALTER TABLE advertiser_profiles ADD COLUMN IF NOT EXISTS public_showcase_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE advertiser_profiles ADD COLUMN IF NOT EXISTS badge_embed_count INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS seo_keywords_radar (
  id TEXT PRIMARY KEY,
  keyword TEXT NOT NULL,
  country_code TEXT NOT NULL DEFAULT 'BJ',
  language TEXT NOT NULL DEFAULT 'fr',
  channel_type TEXT NOT NULL DEFAULT 'whatsapp_status',
  source TEXT NOT NULL DEFAULT 'google_suggest',
  search_volume_score INTEGER NOT NULL DEFAULT 50,
  difficulty_score INTEGER NOT NULL DEFAULT 35,
  opportunity_score INTEGER NOT NULL DEFAULT 65,
  current_rank INTEGER,
  previous_rank INTEGER,
  competitor_presence INTEGER NOT NULL DEFAULT 0,
  recommended_action TEXT,
  status TEXT NOT NULL DEFAULT 'opportunity',
  linked_faq_id TEXT,
  monthly_search_volume INTEGER,
  gsc_impressions_30d INTEGER NOT NULL DEFAULT 0,
  gsc_clicks_30d INTEGER NOT NULL DEFAULT 0,
  gsc_ctr DOUBLE PRECISION NOT NULL DEFAULT 0,
  gsc_position DOUBLE PRECISION,
  volume_source TEXT NOT NULL DEFAULT 'estimated',
  last_checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(keyword, country_code, channel_type)
);

CREATE TABLE IF NOT EXISTS seo_competitors (
  id TEXT PRIMARY KEY,
  domain TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  country_code TEXT NOT NULL DEFAULT 'BJ',
  last_title TEXT,
  last_description TEXT,
  last_h1 TEXT,
  last_response_ms INTEGER NOT NULL DEFAULT 0,
  keyword_overlap_score INTEGER NOT NULL DEFAULT 0,
  target_keywords_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active',
  last_crawled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS seo_daily_audits (
  id TEXT PRIMARY KEY,
  audit_date TEXT UNIQUE NOT NULL,
  overall_score INTEGER NOT NULL DEFAULT 0,
  technical_score INTEGER NOT NULL DEFAULT 0,
  speed_score INTEGER NOT NULL DEFAULT 0,
  content_score INTEGER NOT NULL DEFAULT 0,
  indexability_score INTEGER NOT NULL DEFAULT 0,
  avg_lcp_ms INTEGER NOT NULL DEFAULT 0,
  avg_inp_ms INTEGER NOT NULL DEFAULT 0,
  avg_cls DOUBLE PRECISION NOT NULL DEFAULT 0,
  avg_ttfb_ms INTEGER NOT NULL DEFAULT 0,
  ga4_comparison_json TEXT NOT NULL DEFAULT '{}',
  auto_decisions_json TEXT NOT NULL DEFAULT '[]',
  checks_json TEXT NOT NULL DEFAULT '[]',
  trigger_source TEXT NOT NULL DEFAULT 'scheduled',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS seo_bot_crawl_logs (
  id TEXT PRIMARY KEY,
  bot_name TEXT NOT NULL,
  path TEXT NOT NULL,
  country_code TEXT,
  status_code INTEGER NOT NULL DEFAULT 200,
  render_ms INTEGER NOT NULL DEFAULT 0,
  rendered_ssr BOOLEAN NOT NULL DEFAULT TRUE,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ga4_comparison_snapshots (
  id TEXT PRIMARY KEY,
  period_label TEXT NOT NULL DEFAULT '7d',
  source_mode TEXT NOT NULL DEFAULT 'manual_sync',
  ga_sessions INTEGER NOT NULL DEFAULT 0,
  ga_users INTEGER NOT NULL DEFAULT 0,
  ga_pageviews INTEGER NOT NULL DEFAULT 0,
  ga_conversions INTEGER NOT NULL DEFAULT 0,
  ga_bounce_rate DOUBLE PRECISION NOT NULL DEFAULT 0,
  ga_top_countries_json TEXT NOT NULL DEFAULT '[]',
  ga_top_pages_json TEXT NOT NULL DEFAULT '[]',
  ga_top_sources_json TEXT NOT NULL DEFAULT '[]',
  genuis_sessions INTEGER NOT NULL DEFAULT 0,
  genuis_pageviews INTEGER NOT NULL DEFAULT 0,
  genuis_conversions INTEGER NOT NULL DEFAULT 0,
  discrepancy_pct DOUBLE PRECISION NOT NULL DEFAULT 0,
  insights_json TEXT NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_genuis_analytics_geo_path ON genuis_analytics_events(country_code, city, page_path);
CREATE INDEX IF NOT EXISTS idx_seo_keywords_opp ON seo_keywords_radar(country_code, opportunity_score DESC);
CREATE INDEX IF NOT EXISTS idx_seo_audits_date ON seo_daily_audits(audit_date DESC);
CREATE INDEX IF NOT EXISTS idx_seo_bot_logs_created ON seo_bot_crawl_logs(created_at DESC, bot_name);
CREATE INDEX IF NOT EXISTS idx_ga4_snapshots_created ON ga4_comparison_snapshots(created_at DESC);

ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS country_rates_json TEXT;

CREATE TABLE IF NOT EXISTS legal_forensic_incidents (
  id TEXT PRIMARY KEY,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  user_email TEXT,
  user_name TEXT,
  user_role TEXT,
  actor_type TEXT NOT NULL DEFAULT 'visitor',
  subscriber_ref TEXT,
  campaign_id TEXT REFERENCES campaigns(id) ON DELETE SET NULL,
  campaign_title TEXT,
  reservation_id TEXT,
  channel_type TEXT NOT NULL DEFAULT 'platform',
  source_module TEXT NOT NULL DEFAULT 'system',
  incident_category TEXT NOT NULL DEFAULT 'fraud_shield',
  method_code TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'medium',
  action_taken TEXT NOT NULL DEFAULT 'blocked',
  cause TEXT NOT NULL,
  reason TEXT NOT NULL,
  financial_impact_minor BIGINT NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'XOF',
  ip_masked TEXT,
  ip_hash TEXT,
  country_claimed TEXT,
  country_detected TEXT,
  isp_or_asn TEXT,
  browser_timezone TEXT,
  browser_locale TEXT,
  latency_ms INTEGER,
  webrtc_leak BOOLEAN NOT NULL DEFAULT FALSE,
  user_agent TEXT,
  device_fingerprint TEXT,
  referrer_host TEXT,
  request_path TEXT,
  http_status INTEGER,
  headers_snapshot_json TEXT NOT NULL DEFAULT '{}',
  raw_evidence_json TEXT NOT NULL DEFAULT '{}',
  evidence_sha256 TEXT NOT NULL,
  legal_status TEXT NOT NULL DEFAULT 'recorded',
  legal_note TEXT,
  judged_by TEXT,
  judged_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS legal_user_dossiers (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  legal_status TEXT NOT NULL DEFAULT 'under_review',
  legal_risk_level TEXT NOT NULL DEFAULT 'medium',
  legal_summary TEXT,
  legal_note TEXT,
  total_incidents_snapshot INTEGER NOT NULL DEFAULT 0,
  total_blocked_minor BIGINT NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'XOF',
  judged_by TEXT,
  judged_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_legal_forensics_occurred ON legal_forensic_incidents(occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_legal_forensics_user ON legal_forensic_incidents(user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_legal_forensics_campaign ON legal_forensic_incidents(campaign_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_legal_forensics_method ON legal_forensic_incidents(method_code, severity);
CREATE INDEX IF NOT EXISTS idx_legal_forensics_channel ON legal_forensic_incidents(channel_type, actor_type);
CREATE INDEX IF NOT EXISTS idx_legal_forensics_status ON legal_forensic_incidents(legal_status, severity);

ALTER TABLE users ADD COLUMN IF NOT EXISTS geo_matrix_prefs_json TEXT DEFAULT '{}';
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS measured_districts_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS certified_district_badges_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE legal_forensic_incidents ADD COLUMN IF NOT EXISTS group_key TEXT;
ALTER TABLE legal_forensic_incidents ADD COLUMN IF NOT EXISTS occurrence_count INTEGER NOT NULL DEFAULT 1;
ALTER TABLE legal_forensic_incidents ADD COLUMN IF NOT EXISTS last_occurred_at TIMESTAMPTZ;
ALTER TABLE legal_forensic_incidents ADD COLUMN IF NOT EXISTS replay_trail_json TEXT NOT NULL DEFAULT '[]';
CREATE INDEX IF NOT EXISTS idx_legal_forensics_group ON legal_forensic_incidents(group_key);
ALTER TABLE tracking_events ADD COLUMN IF NOT EXISTS device_sig_hash TEXT;
CREATE INDEX IF NOT EXISTS idx_tracking_events_cgnat ON tracking_events(campaign_id, ip_hash, device_sig_hash, event_type, created_at);
ALTER TABLE users ADD COLUMN IF NOT EXISTS advisor_memory_json TEXT DEFAULT '{}';

CREATE TABLE IF NOT EXISTS translation_cache (
  cache_key TEXT PRIMARY KEY,
  source_lang TEXT NOT NULL DEFAULT 'fr',
  target_lang TEXT NOT NULL,
  source_text TEXT NOT NULL,
  translated_text TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'cache',
  hit_count INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_translation_cache_lang ON translation_cache(target_lang, updated_at DESC);

-- WhatsAds AI Product Studio (5 tables)
CREATE TABLE IF NOT EXISTS ai_studio_wallets (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  free_trial_used INTEGER NOT NULL DEFAULT 0,
  credits_balance INTEGER NOT NULL DEFAULT 0,
  plan_code TEXT NOT NULL DEFAULT 'free',
  monthly_quota INTEGER NOT NULL DEFAULT 0,
  monthly_used INTEGER NOT NULL DEFAULT 0,
  auto_renew BOOLEAN NOT NULL DEFAULT FALSE,
  subscription_renews_at TIMESTAMPTZ,
  total_generations INTEGER NOT NULL DEFAULT 0,
  total_unlocked INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_studio_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  campaign_id TEXT REFERENCES campaigns(id) ON DELETE SET NULL,
  draft_id TEXT,
  mode TEXT NOT NULL,
  business_vertical TEXT NOT NULL DEFAULT 'general',
  aspect_ratio TEXT NOT NULL DEFAULT '9:16',
  prompt_text TEXT NOT NULL,
  preserve_product_pixels BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'completed',
  progress_pct INTEGER NOT NULL DEFAULT 100,
  stage_label TEXT,
  result_json TEXT,
  provider_used TEXT NOT NULL DEFAULT 'whatsads_local_studio',
  cost_credits INTEGER NOT NULL DEFAULT 0,
  is_free_trial BOOLEAN NOT NULL DEFAULT FALSE,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS ai_studio_assets (
  id TEXT PRIMARY KEY,
  job_id TEXT REFERENCES ai_studio_jobs(id) ON DELETE SET NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  campaign_id TEXT REFERENCES campaigns(id) ON DELETE SET NULL,
  draft_id TEXT,
  asset_kind TEXT NOT NULL DEFAULT 'image',
  title TEXT NOT NULL,
  mode TEXT NOT NULL,
  aspect_ratio TEXT NOT NULL DEFAULT '9:16',
  mime_type TEXT NOT NULL DEFAULT 'image/png',
  width INTEGER,
  height INTEGER,
  duration_sec INTEGER,
  size_bytes BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'preview_locked',
  is_free_preview BOOLEAN NOT NULL DEFAULT TRUE,
  watermark_tag TEXT,
  preview_data_base64 TEXT,
  clean_data_base64 TEXT,
  unlocked_media_asset_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  unlocked_url TEXT,
  linked_audio_asset_id TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  expires_at TIMESTAMPTZ,
  purged_at TIMESTAMPTZ,
  storage_purged BOOLEAN NOT NULL DEFAULT FALSE,
  thumbnail_preview_base64 TEXT,
  template_id TEXT,
  motion_preset TEXT,
  r2_preview_key TEXT,
  r2_clean_key TEXT,
  download_count INTEGER NOT NULL DEFAULT 0,
  download_consumed INTEGER NOT NULL DEFAULT 0,
  last_downloaded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  unlocked_at TIMESTAMPTZ
);

ALTER TABLE media_assets ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
ALTER TABLE media_assets ADD COLUMN IF NOT EXISTS purged_at TIMESTAMPTZ;
ALTER TABLE media_assets ADD COLUMN IF NOT EXISTS storage_tier TEXT NOT NULL DEFAULT 'permanent';
ALTER TABLE media_assets ADD COLUMN IF NOT EXISTS sha256_hash TEXT;
ALTER TABLE media_assets ADD COLUMN IF NOT EXISTS storage_purged BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_media_assets_expires ON media_assets(storage_purged, expires_at);
CREATE INDEX IF NOT EXISTS idx_media_assets_hash ON media_assets(owner_user_id, sha256_hash);

ALTER TABLE ai_studio_assets ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
ALTER TABLE ai_studio_assets ADD COLUMN IF NOT EXISTS purged_at TIMESTAMPTZ;
ALTER TABLE ai_studio_assets ADD COLUMN IF NOT EXISTS storage_purged BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE ai_studio_assets ADD COLUMN IF NOT EXISTS thumbnail_preview_base64 TEXT;
ALTER TABLE ai_studio_assets ADD COLUMN IF NOT EXISTS template_id TEXT;
ALTER TABLE ai_studio_assets ADD COLUMN IF NOT EXISTS motion_preset TEXT;
ALTER TABLE ai_studio_assets ADD COLUMN IF NOT EXISTS r2_preview_key TEXT;
ALTER TABLE ai_studio_assets ADD COLUMN IF NOT EXISTS r2_clean_key TEXT;
ALTER TABLE ai_studio_assets ADD COLUMN IF NOT EXISTS download_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_studio_assets ADD COLUMN IF NOT EXISTS download_consumed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_studio_assets ADD COLUMN IF NOT EXISTS last_downloaded_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS ai_studio_audio_tracks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  track_type TEXT NOT NULL DEFAULT 'musique',
  mood TEXT NOT NULL DEFAULT 'afrobeats_upbeat',
  genre TEXT,
  sector_tags_json TEXT NOT NULL DEFAULT '[]',
  source_engine TEXT NOT NULL DEFAULT 'polyphonic_studio',
  bpm INTEGER NOT NULL DEFAULT 116,
  duration_sec INTEGER NOT NULL DEFAULT 15,
  mime_type TEXT NOT NULL DEFAULT 'audio/mpeg',
  audio_url TEXT,
  r2_key TEXT,
  data_base64 TEXT,
  lyrics_or_prompt TEXT,
  is_official BOOLEAN NOT NULL DEFAULT TRUE,
  created_by TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE ai_studio_audio_tracks ADD COLUMN IF NOT EXISTS track_type TEXT NOT NULL DEFAULT 'musique';
ALTER TABLE ai_studio_audio_tracks ADD COLUMN IF NOT EXISTS genre TEXT;
ALTER TABLE ai_studio_audio_tracks ADD COLUMN IF NOT EXISTS sector_tags_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE ai_studio_audio_tracks ADD COLUMN IF NOT EXISTS source_engine TEXT NOT NULL DEFAULT 'polyphonic_studio';
ALTER TABLE ai_studio_audio_tracks ADD COLUMN IF NOT EXISTS r2_key TEXT;
ALTER TABLE ai_studio_audio_tracks ADD COLUMN IF NOT EXISTS lyrics_or_prompt TEXT;

CREATE TABLE IF NOT EXISTS ai_studio_transactions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tx_kind TEXT NOT NULL,
  pack_or_plan_code TEXT,
  credits_delta INTEGER NOT NULL DEFAULT 0,
  amount_minor BIGINT NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'XOF',
  ledger_tx_id TEXT,
  reference_id TEXT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_studio_templates (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  offer_type TEXT NOT NULL DEFAULT 'product',
  backdrop_style TEXT NOT NULL DEFAULT 'emerald_brand',
  event_type TEXT NOT NULL,
  channel_scope TEXT NOT NULL DEFAULT 'all',
  aspect_ratio TEXT NOT NULL DEFAULT '9:16',
  motion_preset TEXT NOT NULL DEFAULT 'ken_burns_zoom',
  transition_style TEXT NOT NULL DEFAULT 'smooth_fade',
  primary_color TEXT NOT NULL DEFAULT '#10b981',
  accent_color TEXT NOT NULL DEFAULT '#f59e0b',
  badge_text TEXT,
  cta_label TEXT,
  prompt_skeleton TEXT NOT NULL,
  recommended_mood TEXT NOT NULL DEFAULT 'afrobeats_upbeat',
  is_community_remix BOOLEAN NOT NULL DEFAULT FALSE,
  is_admin_curated BOOLEAN NOT NULL DEFAULT FALSE,
  motion_config_json TEXT,
  parent_mutation_seed TEXT,
  remix_count INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE ai_studio_templates ADD COLUMN IF NOT EXISTS offer_type TEXT NOT NULL DEFAULT 'product';
ALTER TABLE ai_studio_templates ADD COLUMN IF NOT EXISTS backdrop_style TEXT NOT NULL DEFAULT 'emerald_brand';
ALTER TABLE ai_studio_templates ADD COLUMN IF NOT EXISTS is_admin_curated BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE ai_studio_templates ADD COLUMN IF NOT EXISTS motion_config_json TEXT;

CREATE TABLE IF NOT EXISTS ai_studio_custom_backdrops (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'studio',
  catalog_layout TEXT,
  primary_color TEXT NOT NULL DEFAULT '#111827',
  secondary_color TEXT NOT NULL DEFAULT '#090d16',
  card_color TEXT NOT NULL DEFAULT '#181e2c',
  accent_color TEXT NOT NULL DEFAULT '#10b981',
  text_color TEXT NOT NULL DEFAULT '#f8fafc',
  cta_bg_color TEXT NOT NULL DEFAULT '#10b981',
  cta_text_color TEXT NOT NULL DEFAULT '#022c22',
  is_light BOOLEAN NOT NULL DEFAULT FALSE,
  anchor_x_pct INTEGER NOT NULL DEFAULT 0,
  anchor_y_pct INTEGER NOT NULL DEFAULT 0,
  default_scale REAL NOT NULL DEFAULT 1.0,
  source_engine TEXT NOT NULL DEFAULT 'admin_upload',
  prompt_used TEXT,
  scene_meta_json TEXT,
  r2_key TEXT,
  data_base64 TEXT,
  mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE ai_studio_custom_backdrops ADD COLUMN IF NOT EXISTS catalog_layout TEXT;
ALTER TABLE ai_studio_custom_backdrops ADD COLUMN IF NOT EXISTS scene_meta_json TEXT;

CREATE INDEX IF NOT EXISTS idx_ai_studio_jobs_user ON ai_studio_jobs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_studio_assets_user ON ai_studio_assets(user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_studio_assets_expires ON ai_studio_assets(storage_purged, expires_at);
CREATE INDEX IF NOT EXISTS idx_ai_studio_tx_user ON ai_studio_transactions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_studio_audio_active ON ai_studio_audio_tracks(active, mood);
CREATE INDEX IF NOT EXISTS idx_ai_studio_audio_type ON ai_studio_audio_tracks(active, track_type, mood);
CREATE INDEX IF NOT EXISTS idx_ai_studio_templates_filter ON ai_studio_templates(active, category, event_type, is_community_remix);
CREATE INDEX IF NOT EXISTS idx_ai_studio_custom_backdrops_active ON ai_studio_custom_backdrops(active, category, created_at DESC);

-- Geniis Native Bridge (OAuth 2.0 PKCE + Checkout Intents + Webhooks)
CREATE TABLE IF NOT EXISTS oauth_bridge_clients (
  id TEXT PRIMARY KEY,
  client_id TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  client_secret_hash TEXT,
  redirect_uris TEXT NOT NULL DEFAULT '[]',
  scopes TEXT NOT NULL DEFAULT '[]',
  webhook_secret TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS oauth_bridge_codes (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES oauth_bridge_clients(client_id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  redirect_uri TEXT NOT NULL,
  scope TEXT NOT NULL,
  state TEXT,
  code_challenge TEXT NOT NULL,
  code_challenge_method TEXT NOT NULL DEFAULT 'S256',
  code_hash TEXT UNIQUE NOT NULL,
  consumed_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS oauth_bridge_tokens (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES oauth_bridge_clients(client_id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope TEXT NOT NULL,
  access_token_hash TEXT UNIQUE NOT NULL,
  refresh_token_hash TEXT UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  refresh_expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS bridge_checkout_intents (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  draft_id TEXT NOT NULL REFERENCES campaign_drafts(id) ON DELETE CASCADE,
  campaign_id TEXT REFERENCES campaigns(id) ON DELETE SET NULL,
  geniis_organization_id TEXT,
  webhook_callback_url TEXT,
  title TEXT NOT NULL,
  objective TEXT NOT NULL,
  channel_type TEXT NOT NULL,
  billing_model TEXT NOT NULL,
  country_code TEXT NOT NULL DEFAULT 'BJ',
  currency TEXT NOT NULL DEFAULT 'XOF',
  estimated_cost_minor BIGINT NOT NULL,
  unit_price_minor DOUBLE PRECISION NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending_checkout',
  expires_at TIMESTAMPTZ NOT NULL,
  submitted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bridge_webhook_deliveries (
  id TEXT PRIMARY KEY,
  intent_id TEXT REFERENCES bridge_checkout_intents(id) ON DELETE SET NULL,
  campaign_id TEXT REFERENCES campaigns(id) ON DELETE SET NULL,
  event_name TEXT NOT NULL,
  target_url TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  signature_header TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  http_status INTEGER,
  response_body TEXT,
  attempts INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  delivered_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_oauth_bridge_codes_exp ON oauth_bridge_codes(expires_at, client_id);
CREATE INDEX IF NOT EXISTS idx_oauth_bridge_tokens_user ON oauth_bridge_tokens(user_id, revoked_at);
CREATE INDEX IF NOT EXISTS idx_bridge_intents_user ON bridge_checkout_intents(user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bridge_intents_campaign ON bridge_checkout_intents(campaign_id);
CREATE INDEX IF NOT EXISTS idx_bridge_webhooks_campaign ON bridge_webhook_deliveries(campaign_id, created_at DESC);

CREATE TABLE IF NOT EXISTS bridge_autopilot_proposals (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  intent_id TEXT REFERENCES bridge_checkout_intents(id) ON DELETE SET NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  geniis_organization_id TEXT,
  agent_role TEXT,
  trigger_reason TEXT NOT NULL,
  diagnosis_summary TEXT NOT NULL,
  proposed_action TEXT NOT NULL,
  proposed_payload_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending_approval',
  decided_by_actor TEXT,
  decision_note TEXT,
  decided_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bridge_autopilot_campaign ON bridge_autopilot_proposals(campaign_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bridge_autopilot_org_status ON bridge_autopilot_proposals(user_id, geniis_organization_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS bridge_sso_tickets (
  id TEXT PRIMARY KEY,
  ticket_hash TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id TEXT,
  target_path TEXT NOT NULL DEFAULT '/',
  used_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bridge_sso_tickets_exp ON bridge_sso_tickets(expires_at, used_at);
CREATE INDEX IF NOT EXISTS idx_bridge_sso_tickets_user ON bridge_sso_tickets(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS seo_google_trends (
  id TEXT PRIMARY KEY,
  trend_topic TEXT NOT NULL,
  country_code TEXT NOT NULL DEFAULT 'BJ',
  category TEXT NOT NULL DEFAULT 'business_ads',
  channel_type TEXT NOT NULL DEFAULT 'whatsapp_status',
  trend_velocity_score INTEGER NOT NULL DEFAULT 75,
  traffic_label TEXT NOT NULL DEFAULT 'En hausse',
  status TEXT NOT NULL DEFAULT 'rising',
  source TEXT NOT NULL DEFAULT 'google_trends_rss',
  related_queries_json TEXT NOT NULL DEFAULT '[]',
  ad_angle_suggestion TEXT NOT NULL DEFAULT '',
  studio_prompt_suggestion TEXT NOT NULL DEFAULT '',
  linked_keyword_id TEXT,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(trend_topic, country_code)
);

CREATE INDEX IF NOT EXISTS idx_seo_google_trends_country ON seo_google_trends(country_code, trend_velocity_score DESC);
CREATE INDEX IF NOT EXISTS idx_seo_google_trends_status ON seo_google_trends(status, detected_at DESC);

-- =========================================================================
-- WHATSADS V2 (Vague 0 + Vague 1):
-- Canonical Asset Registry, Domain Feature Flags, Low-Egress Daily Rollups,
-- Local Commerce Network & Studio Créa ↔ Campaign Link Loop
-- =========================================================================
CREATE TABLE IF NOT EXISTS platform_feature_flags (
  flag_key TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1,
  description TEXT NOT NULL DEFAULT '',
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS canonical_assets (
  id TEXT PRIMARY KEY,
  canonical_site_id TEXT NOT NULL UNIQUE,
  asset_kind TEXT NOT NULL,
  owner_user_id TEXT,
  organization_id TEXT,
  label TEXT NOT NULL,
  url TEXT NOT NULL,
  domain TEXT NOT NULL DEFAULT '',
  country_code TEXT NOT NULL DEFAULT 'BJ',
  verification_status TEXT NOT NULL DEFAULT 'verified',
  source_product TEXT NOT NULL DEFAULT 'whatsads',
  is_self_platform INTEGER NOT NULL DEFAULT 0,
  seo_sync_status TEXT NOT NULL DEFAULT 'pending',
  last_synced_at TIMESTAMPTZ,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_canonical_assets_owner ON canonical_assets(owner_user_id, asset_kind);
CREATE INDEX IF NOT EXISTS idx_canonical_assets_domain ON canonical_assets(domain);
CREATE INDEX IF NOT EXISTS idx_canonical_assets_self ON canonical_assets(is_self_platform);

CREATE TABLE IF NOT EXISTS asset_mappings (
  id TEXT PRIMARY KEY,
  canonical_asset_id TEXT NOT NULL REFERENCES canonical_assets(id) ON DELETE CASCADE,
  external_product TEXT NOT NULL DEFAULT 'geniis_seo',
  external_asset_id TEXT NOT NULL,
  sync_state TEXT NOT NULL DEFAULT 'synced',
  last_event_id TEXT,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(canonical_asset_id, external_product)
);

CREATE TABLE IF NOT EXISTS asset_integration_events (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  canonical_asset_id TEXT,
  direction TEXT NOT NULL DEFAULT 'outbound',
  target_product TEXT NOT NULL DEFAULT 'geniis_seo',
  payload_json TEXT NOT NULL DEFAULT '{}',
  delivery_status TEXT NOT NULL DEFAULT 'queued',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  delivered_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_asset_int_events_status ON asset_integration_events(delivery_status, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_asset_int_events_asset ON asset_integration_events(canonical_asset_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS daily_traffic_rollups (
  id TEXT PRIMARY KEY,
  rollup_date TEXT NOT NULL,
  scope_type TEXT NOT NULL,
  scope_id TEXT NOT NULL,
  country_code TEXT NOT NULL DEFAULT 'ZZ',
  views BIGINT NOT NULL DEFAULT 0,
  clicks BIGINT NOT NULL DEFAULT 0,
  whatsapp_clicks BIGINT NOT NULL DEFAULT 0,
  phone_clicks BIGINT NOT NULL DEFAULT 0,
  leads BIGINT NOT NULL DEFAULT 0,
  orders_created BIGINT NOT NULL DEFAULT 0,
  orders_confirmed BIGINT NOT NULL DEFAULT 0,
  revenue_minor BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(rollup_date, scope_type, scope_id, country_code)
);

CREATE INDEX IF NOT EXISTS idx_daily_rollups_scope ON daily_traffic_rollups(scope_type, scope_id, rollup_date DESC);

CREATE TABLE IF NOT EXISTS businesses (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  organization_id TEXT,
  slug TEXT NOT NULL UNIQUE,
  canonical_asset_id TEXT,
  business_name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Commerce général',
  tagline TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  country_code TEXT NOT NULL DEFAULT 'BJ',
  city TEXT NOT NULL DEFAULT 'Cotonou',
  address_text TEXT NOT NULL DEFAULT '',
  whatsapp_phone TEXT NOT NULL DEFAULT '',
  call_phone TEXT NOT NULL DEFAULT '',
  email_public TEXT NOT NULL DEFAULT '',
  website_url TEXT NOT NULL DEFAULT '',
  opening_hours_json TEXT NOT NULL DEFAULT '{}',
  social_links_json TEXT NOT NULL DEFAULT '{}',
  logo_url TEXT NOT NULL DEFAULT '',
  cover_image_url TEXT NOT NULL DEFAULT '',
  theme_color TEXT NOT NULL DEFAULT '#059669',
  currency TEXT NOT NULL DEFAULT 'XOF',
  status TEXT NOT NULL DEFAULT 'draft',
  client_id TEXT,
  affiliate_enabled INTEGER NOT NULL DEFAULT 0,
  affiliate_default_bps INTEGER NOT NULL DEFAULT 1000,
  affiliate_payout_mode TEXT NOT NULL DEFAULT 'manual',
  affiliate_attribution_days INTEGER NOT NULL DEFAULT 30,
  affiliate_note TEXT NOT NULL DEFAULT '',
  fallback_impressions_count INTEGER NOT NULL DEFAULT 0,
  delivery_mode TEXT NOT NULL DEFAULT 'both',
  delivery_fee_minor BIGINT NOT NULL DEFAULT 0,
  delivery_free_threshold_minor BIGINT,
  delivery_delay_label TEXT NOT NULL DEFAULT '',
  delivery_zones_text TEXT NOT NULL DEFAULT '',
  pickup_address_note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_businesses_owner ON businesses(owner_user_id, status);
CREATE INDEX IF NOT EXISTS idx_businesses_country ON businesses(country_code, status);

CREATE TABLE IF NOT EXISTS business_products (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL DEFAULT 'product',
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price_minor BIGINT NOT NULL DEFAULT 0,
  compare_price_minor BIGINT,
  currency TEXT NOT NULL DEFAULT 'XOF',
  category_label TEXT NOT NULL DEFAULT 'Catalogue',
  image_url TEXT NOT NULL DEFAULT '',
  studio_asset_id TEXT,
  affiliate_commission_bps INTEGER,
  options_json TEXT NOT NULL DEFAULT '[]',
  delivery_note TEXT NOT NULL DEFAULT '',
  is_featured INTEGER NOT NULL DEFAULT 0,
  available INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  track_stock INTEGER NOT NULL DEFAULT 0,
  stock_qty INTEGER,
  auto_disable_stock_on_zero INTEGER NOT NULL DEFAULT 0,
  external_buy_url TEXT NOT NULL DEFAULT '',
  express_config_json TEXT NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_business_products_biz ON business_products(business_id, available, sort_order ASC);

CREATE TABLE IF NOT EXISTS business_orders (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  product_id TEXT REFERENCES business_products(id) ON DELETE SET NULL,
  verification_code TEXT NOT NULL UNIQUE,
  customer_name TEXT NOT NULL DEFAULT '',
  customer_phone TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  quantity INTEGER NOT NULL DEFAULT 1,
  declared_amount_minor BIGINT NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'XOF',
  source_campaign_id TEXT,
  source_channel TEXT NOT NULL DEFAULT 'direct',
  affiliate_ref TEXT,
  affiliate_commission_minor BIGINT NOT NULL DEFAULT 0,
  affiliate_payout_status TEXT NOT NULL DEFAULT 'none',
  affiliate_paid_at TIMESTAMPTZ,
  affiliate_paid_by TEXT,
  affiliate_payout_tx_id TEXT,
  selected_options_json TEXT NOT NULL DEFAULT '{}',
  fulfillment_mode TEXT NOT NULL DEFAULT 'delivery',
  payment_method TEXT NOT NULL DEFAULT '',
  shipping_country TEXT NOT NULL DEFAULT '',
  shipping_city TEXT NOT NULL DEFAULT '',
  shipping_postal_code TEXT NOT NULL DEFAULT '',
  shipping_address TEXT NOT NULL DEFAULT '',
  items_json TEXT NOT NULL DEFAULT '[]',
  receipt_token TEXT,
  status TEXT NOT NULL DEFAULT 'whatsapp_initiated',
  verified_by_owner_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_businesses_client ON businesses(client_id);
CREATE INDEX IF NOT EXISTS idx_business_orders_biz ON business_orders(business_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_business_orders_source_camp ON business_orders(source_campaign_id, status);
CREATE INDEX IF NOT EXISTS idx_business_orders_aff_ref ON business_orders(affiliate_ref, status);

CREATE TABLE IF NOT EXISTS business_events (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT UNIQUE,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  product_id TEXT,
  event_type TEXT NOT NULL,
  source_campaign_id TEXT,
  affiliate_ref TEXT,
  country_code TEXT NOT NULL DEFAULT 'ZZ',
  city TEXT,
  region TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  device_type TEXT NOT NULL DEFAULT 'mobile',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_business_events_biz ON business_events(business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_business_events_aff_ref ON business_events(affiliate_ref, created_at DESC);

CREATE TABLE IF NOT EXISTS campaign_creative_links (
  id TEXT PRIMARY KEY,
  campaign_id TEXT,
  draft_id TEXT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  studio_asset_id TEXT,
  source_type TEXT NOT NULL DEFAULT 'ai_studio',
  asset_url TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT 'image',
  title TEXT NOT NULL DEFAULT '',
  creative_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_creative_links_user ON campaign_creative_links(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_creative_links_campaign ON campaign_creative_links(campaign_id);

-- =========================================================================
-- WHATSADS V2 (Vague 2): WhatsAds Web V1 (ex-GENUIS REACH internal domain)
-- Isolated from Social engine, low-egress rollups, Direct Deals & First-Price
-- =========================================================================
CREATE TABLE IF NOT EXISTS websites (
  id TEXT PRIMARY KEY,
  publisher_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  organization_id TEXT,
  canonical_asset_id TEXT,
  domain TEXT NOT NULL UNIQUE,
  site_name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Média & Actualités',
  country_code TEXT NOT NULL DEFAULT 'BJ',
  language TEXT NOT NULL DEFAULT 'fr',
  verification_token TEXT NOT NULL UNIQUE,
  verification_method TEXT NOT NULL DEFAULT 'html_meta',
  verification_status TEXT NOT NULL DEFAULT 'pending',
  verified_at TIMESTAMPTZ,
  last_check_note TEXT,
  quality_score INTEGER NOT NULL DEFAULT 75,
  revenue_share_bps INTEGER NOT NULL DEFAULT 7500,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_websites_publisher ON websites(publisher_user_id, verification_status);

CREATE TABLE IF NOT EXISTS web_placements (
  id TEXT PRIMARY KEY,
  website_id TEXT NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
  publisher_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  placement_key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT 'banner',
  width INTEGER NOT NULL DEFAULT 728,
  height INTEGER NOT NULL DEFAULT 90,
  allowed_devices TEXT NOT NULL DEFAULT 'all',
  deal_type TEXT NOT NULL DEFAULT 'open',
  floor_cpm_minor BIGINT NOT NULL DEFAULT 250,
  direct_deal_price_minor BIGINT NOT NULL DEFAULT 0,
  direct_deal_duration_days INTEGER NOT NULL DEFAULT 7,
  currency TEXT NOT NULL DEFAULT 'XOF',
  active INTEGER NOT NULL DEFAULT 1,
  auto_proposed INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_web_placements_site ON web_placements(website_id, active);

CREATE TABLE IF NOT EXISTS web_campaigns (
  id TEXT PRIMARY KEY,
  campaign_id TEXT,
  advertiser_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  objective TEXT NOT NULL DEFAULT 'traffic',
  destination_url TEXT NOT NULL,
  pricing_mode TEXT NOT NULL DEFAULT 'manual',
  billing_model TEXT NOT NULL DEFAULT 'CPM',
  bid_minor BIGINT NOT NULL DEFAULT 500,
  budget_total_minor BIGINT NOT NULL DEFAULT 10000,
  budget_daily_minor BIGINT NOT NULL DEFAULT 2000,
  budget_spent_minor BIGINT NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'XOF',
  country_codes_json TEXT NOT NULL DEFAULT '["BJ"]',
  formats_json TEXT NOT NULL DEFAULT '["banner","native"]',
  target_placement_id TEXT,
  headline TEXT NOT NULL DEFAULT '',
  body_text TEXT NOT NULL DEFAULT '',
  cta_label TEXT NOT NULL DEFAULT 'Découvrir',
  image_url TEXT NOT NULL DEFAULT '',
  studio_asset_id TEXT,
  deal_kind TEXT NOT NULL DEFAULT 'standard',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_web_campaigns_adv ON web_campaigns(advertiser_user_id, status);
CREATE INDEX IF NOT EXISTS idx_web_campaigns_serving ON web_campaigns(status, deal_kind, bid_minor DESC);

CREATE TABLE IF NOT EXISTS web_deals (
  id TEXT PRIMARY KEY,
  placement_id TEXT NOT NULL REFERENCES web_placements(id) ON DELETE CASCADE,
  website_id TEXT NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
  publisher_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  advertiser_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  web_campaign_id TEXT REFERENCES web_campaigns(id) ON DELETE SET NULL,
  deal_type TEXT NOT NULL DEFAULT 'direct_deal',
  price_minor BIGINT NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'XOF',
  duration_days INTEGER NOT NULL DEFAULT 7,
  status TEXT NOT NULL DEFAULT 'active',
  starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ends_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_web_deals_placement ON web_deals(placement_id, status, ends_at);

CREATE TABLE IF NOT EXISTS web_ad_events (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT UNIQUE,
  request_id TEXT NOT NULL,
  web_campaign_id TEXT,
  placement_id TEXT,
  website_id TEXT,
  event_type TEXT NOT NULL,
  is_billable INTEGER NOT NULL DEFAULT 0,
  is_preview INTEGER NOT NULL DEFAULT 0,
  quality_status TEXT NOT NULL DEFAULT 'green',
  quality_reason TEXT,
  ip_hash TEXT,
  ua_hash TEXT,
  country_code TEXT NOT NULL DEFAULT 'ZZ',
  device_type TEXT NOT NULL DEFAULT 'mobile',
  cost_minor BIGINT NOT NULL DEFAULT 0,
  publisher_earning_minor BIGINT NOT NULL DEFAULT 0,
  platform_fee_minor BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_web_ad_events_site ON web_ad_events(website_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_web_ad_events_dedup ON web_ad_events(event_type, ip_hash, web_campaign_id, created_at DESC);

-- =========================================================================
-- WHATSADS V2 (Vague 3): Smart Matching, Adaptive Revenue (65-85% + Shadow),
-- Assisted Auto-Placement & Ad-to-SEO Budget Guard
-- =========================================================================
CREATE TABLE IF NOT EXISTS web_revenue_policies (
  id TEXT PRIMARY KEY,
  version_label TEXT NOT NULL,
  weights_json TEXT NOT NULL,
  min_share_bps INTEGER NOT NULL DEFAULT 6500,
  max_share_bps INTEGER NOT NULL DEFAULT 8500,
  min_sample_events INTEGER NOT NULL DEFAULT 100,
  mode TEXT NOT NULL DEFAULT 'shadow',
  approved_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS web_placement_suggestions (
  id TEXT PRIMARY KEY,
  website_id TEXT NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
  publisher_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  suggested_name TEXT NOT NULL,
  suggested_format TEXT NOT NULL,
  width INTEGER NOT NULL DEFAULT 728,
  height INTEGER NOT NULL DEFAULT 90,
  dom_zone TEXT NOT NULL DEFAULT 'article_body',
  ux_risk_level TEXT NOT NULL DEFAULT 'low',
  rationale TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'proposed',
  created_placement_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_web_place_sug_pub ON web_placement_suggestions(publisher_user_id, status);

CREATE TABLE IF NOT EXISTS ad_seo_guard_alerts (
  id TEXT PRIMARY KEY,
  web_campaign_id TEXT NOT NULL REFERENCES web_campaigns(id) ON DELETE CASCADE,
  canonical_asset_id TEXT,
  destination_url TEXT NOT NULL,
  issue_type TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'medium',
  measured_ttfb_ms INTEGER NOT NULL DEFAULT 0,
  http_status INTEGER NOT NULL DEFAULT 0,
  detail TEXT NOT NULL DEFAULT '',
  recommended_action TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_ad_seo_guard_status ON ad_seo_guard_alerts(status, severity, created_at DESC);

-- Publisher adaptive quality score contestations & human review (PDF §17)
CREATE TABLE IF NOT EXISTS web_score_contestations (
  id TEXT PRIMARY KEY,
  website_id TEXT NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
  publisher_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  claimed_score_before INTEGER NOT NULL DEFAULT 0,
  claimed_share_bps_before INTEGER NOT NULL DEFAULT 7500,
  reason TEXT NOT NULL,
  evidence_url TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  admin_note TEXT,
  resolved_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_web_score_contest_pub ON web_score_contestations(publisher_user_id, status, created_at DESC);

-- =========================================================================
-- WHATSADS V2 (Vague 5): App Growth SDK, Consent & Smart Links
-- =========================================================================
CREATE TABLE IF NOT EXISTS sdk_apps (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  app_name TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'web',
  bundle_id TEXT NOT NULL DEFAULT '',
  app_key TEXT UNIQUE NOT NULL,
  consent_mode TEXT NOT NULL DEFAULT 'opt_in',
  allowed_formats_json TEXT NOT NULL DEFAULT '["banner","interstitial","app_open","rewarded","native"]',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sdk_apps_owner ON sdk_apps(owner_user_id, status);

CREATE TABLE IF NOT EXISTS sdk_app_events (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL REFERENCES sdk_apps(id) ON DELETE CASCADE,
  event_name TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT 'none',
  consent_granted INTEGER NOT NULL DEFAULT 1,
  country_code TEXT NOT NULL DEFAULT 'ZZ',
  device_os TEXT NOT NULL DEFAULT 'unknown',
  device_type TEXT NOT NULL DEFAULT 'mobile',
  ip_hash TEXT,
  ua_hash TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  quality_status TEXT NOT NULL DEFAULT 'green',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sdk_app_events_app ON sdk_app_events(app_id, created_at DESC);

CREATE TABLE IF NOT EXISTS smart_links (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  business_id TEXT,
  product_id TEXT,
  short_code TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  target_url_default TEXT NOT NULL,
  target_url_android TEXT,
  target_url_ios TEXT,
  target_url_whatsapp TEXT,
  country_routes_json TEXT NOT NULL DEFAULT '{}',
  utm_source TEXT NOT NULL DEFAULT 'whatsads',
  utm_medium TEXT NOT NULL DEFAULT 'smart_link',
  utm_campaign TEXT NOT NULL DEFAULT '',
  clicks_count INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_smart_links_owner ON smart_links(owner_user_id, active);

CREATE TABLE IF NOT EXISTS smart_link_events (
  id TEXT PRIMARY KEY,
  smart_link_id TEXT NOT NULL REFERENCES smart_links(id) ON DELETE CASCADE,
  country_code TEXT NOT NULL DEFAULT 'ZZ',
  device_type TEXT NOT NULL DEFAULT 'mobile',
  device_os TEXT NOT NULL DEFAULT 'unknown',
  referrer_host TEXT,
  routed_target TEXT NOT NULL,
  is_bot INTEGER NOT NULL DEFAULT 0,
  ip_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_smart_link_events_link ON smart_link_events(smart_link_id, created_at DESC);

-- Enterprise Publisher Site, Placement & Advertiser Web Campaign controls
ALTER TABLE websites ADD COLUMN IF NOT EXISTS sub_categories_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE websites ADD COLUMN IF NOT EXISTS languages_json TEXT NOT NULL DEFAULT '["fr"]';
ALTER TABLE websites ADD COLUMN IF NOT EXISTS audience_countries_json TEXT NOT NULL DEFAULT '["BJ"]';
ALTER TABLE websites ADD COLUMN IF NOT EXISTS monthly_visitors_tier TEXT NOT NULL DEFAULT '1k_10k';
ALTER TABLE websites ADD COLUMN IF NOT EXISTS age_rating TEXT NOT NULL DEFAULT 'general';
ALTER TABLE websites ADD COLUMN IF NOT EXISTS allowed_media_types_json TEXT NOT NULL DEFAULT '["image","text_native","video","local_offer","rich_media"]';
ALTER TABLE websites ADD COLUMN IF NOT EXISTS category_filter_mode TEXT NOT NULL DEFAULT 'blocklist';
ALTER TABLE websites ADD COLUMN IF NOT EXISTS allowed_ad_categories_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE websites ADD COLUMN IF NOT EXISTS blocked_ad_categories_json TEXT NOT NULL DEFAULT '["adult_18","gambling","dating","crypto_trading","alcohol_tobacco"]';
ALTER TABLE websites ADD COLUMN IF NOT EXISTS blocked_domains_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE websites ADD COLUMN IF NOT EXISTS blocked_keywords_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE websites ADD COLUMN IF NOT EXISTS max_ads_per_page INTEGER NOT NULL DEFAULT 3;
ALTER TABLE websites ADD COLUMN IF NOT EXISTS audio_autoplay_policy TEXT NOT NULL DEFAULT 'muted_autoplay';
ALTER TABLE websites ADD COLUMN IF NOT EXISTS fallback_behavior TEXT NOT NULL DEFAULT 'local_commerce';
ALTER TABLE websites ADD COLUMN IF NOT EXISTS allow_competing_ads INTEGER NOT NULL DEFAULT 1;
ALTER TABLE websites ADD COLUMN IF NOT EXISTS admin_category_locked INTEGER NOT NULL DEFAULT 0;

ALTER TABLE web_placements ADD COLUMN IF NOT EXISTS accepted_media_types_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE web_placements ADD COLUMN IF NOT EXISTS blocked_ad_categories_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE web_placements ADD COLUMN IF NOT EXISTS frequency_cap_per_user_day INTEGER NOT NULL DEFAULT 0;
ALTER TABLE web_placements ADD COLUMN IF NOT EXISTS refresh_interval_sec INTEGER NOT NULL DEFAULT 0;
ALTER TABLE web_placements ADD COLUMN IF NOT EXISTS theme_mode TEXT NOT NULL DEFAULT 'auto';
ALTER TABLE web_placements ADD COLUMN IF NOT EXISTS autoplay_policy TEXT NOT NULL DEFAULT 'inherit';
ALTER TABLE web_placements ADD COLUMN IF NOT EXISTS is_responsive INTEGER NOT NULL DEFAULT 0;

ALTER TABLE web_campaigns ADD COLUMN IF NOT EXISTS ad_category TEXT NOT NULL DEFAULT 'ecommerce';
ALTER TABLE web_campaigns ADD COLUMN IF NOT EXISTS sensitivity_level TEXT NOT NULL DEFAULT 'standard';
ALTER TABLE web_campaigns ADD COLUMN IF NOT EXISTS creative_media_type TEXT NOT NULL DEFAULT 'image';
ALTER TABLE web_campaigns ADD COLUMN IF NOT EXISTS video_url TEXT NOT NULL DEFAULT '';
ALTER TABLE web_campaigns ADD COLUMN IF NOT EXISTS audio_url TEXT NOT NULL DEFAULT '';
ALTER TABLE web_campaigns ADD COLUMN IF NOT EXISTS media_duration_sec INTEGER NOT NULL DEFAULT 0;
ALTER TABLE web_campaigns ADD COLUMN IF NOT EXISTS brand_name TEXT NOT NULL DEFAULT '';
ALTER TABLE web_campaigns ADD COLUMN IF NOT EXISTS brand_logo_url TEXT NOT NULL DEFAULT '';
ALTER TABLE web_campaigns ADD COLUMN IF NOT EXISTS target_site_categories_json TEXT NOT NULL DEFAULT '["ALL"]';
ALTER TABLE web_campaigns ADD COLUMN IF NOT EXISTS target_languages_json TEXT NOT NULL DEFAULT '["ALL"]';
ALTER TABLE web_campaigns ADD COLUMN IF NOT EXISTS target_devices TEXT NOT NULL DEFAULT 'all';
ALTER TABLE web_campaigns ADD COLUMN IF NOT EXISTS target_os_json TEXT NOT NULL DEFAULT '["ALL"]';
ALTER TABLE web_campaigns ADD COLUMN IF NOT EXISTS min_site_quality_score INTEGER NOT NULL DEFAULT 50;
ALTER TABLE web_campaigns ADD COLUMN IF NOT EXISTS excluded_domains_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE web_campaigns ADD COLUMN IF NOT EXISTS frequency_cap_per_day INTEGER NOT NULL DEFAULT 0;
ALTER TABLE web_campaigns ADD COLUMN IF NOT EXISTS starts_at TEXT;
ALTER TABLE web_campaigns ADD COLUMN IF NOT EXISTS ends_at TEXT;
ALTER TABLE web_campaigns ADD COLUMN IF NOT EXISTS utm_campaign TEXT NOT NULL DEFAULT '';
ALTER TABLE web_campaigns ADD COLUMN IF NOT EXISTS conversion_goal TEXT NOT NULL DEFAULT 'page_view';
ALTER TABLE web_campaigns ADD COLUMN IF NOT EXISTS moderation_status TEXT NOT NULL DEFAULT 'approved';
ALTER TABLE web_campaigns ADD COLUMN IF NOT EXISTS moderation_note TEXT;
ALTER TABLE web_campaigns ADD COLUMN IF NOT EXISTS client_id TEXT;

-- Enterprise Web Ads, Smart Links & SDK Full Geo-Matrix Telemetry, SHA-256 Forensics, Bot Sanctions & Website Sonde Consentie
ALTER TABLE websites ADD COLUMN IF NOT EXISTS calibration_token TEXT;
ALTER TABLE websites ADD COLUMN IF NOT EXISTS calibration_clicks INTEGER NOT NULL DEFAULT 0;
ALTER TABLE websites ADD COLUMN IF NOT EXISTS calibrated_at TIMESTAMPTZ;
ALTER TABLE websites ADD COLUMN IF NOT EXISTS measured_districts_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE websites ADD COLUMN IF NOT EXISTS certified_district_badges_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE websites ADD COLUMN IF NOT EXISTS bot_strike_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE websites ADD COLUMN IF NOT EXISTS last_bot_sanction_at TIMESTAMPTZ;
ALTER TABLE websites ADD COLUMN IF NOT EXISTS sanction_status TEXT NOT NULL DEFAULT 'none';

ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS continent TEXT;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS region TEXT;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS city TEXT;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS district TEXT;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS os_name TEXT;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS browser_name TEXT;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS language TEXT;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS connection_type TEXT;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS referrer_host TEXT;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS page_url TEXT;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS session_id TEXT;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS is_repeat_visit INTEGER NOT NULL DEFAULT 0;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS visit_objective TEXT;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS age_bracket TEXT;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS gender TEXT;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS ip_address TEXT;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS isp_or_asn TEXT;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS latency_ms INTEGER;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS webrtc_leak INTEGER NOT NULL DEFAULT 0;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS browser_timezone TEXT;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS browser_locale TEXT;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS vpn_risk_score INTEGER NOT NULL DEFAULT 0;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS is_bot_flagged INTEGER NOT NULL DEFAULT 0;
ALTER TABLE web_ad_events ADD COLUMN IF NOT EXISTS evidence_sha256 TEXT;

ALTER TABLE smart_link_events ADD COLUMN IF NOT EXISTS continent TEXT;
ALTER TABLE smart_link_events ADD COLUMN IF NOT EXISTS region TEXT;
ALTER TABLE smart_link_events ADD COLUMN IF NOT EXISTS city TEXT;
ALTER TABLE smart_link_events ADD COLUMN IF NOT EXISTS district TEXT;
ALTER TABLE smart_link_events ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;
ALTER TABLE smart_link_events ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;
ALTER TABLE smart_link_events ADD COLUMN IF NOT EXISTS browser_name TEXT;
ALTER TABLE smart_link_events ADD COLUMN IF NOT EXISTS language TEXT;
ALTER TABLE smart_link_events ADD COLUMN IF NOT EXISTS session_id TEXT;
ALTER TABLE smart_link_events ADD COLUMN IF NOT EXISTS is_repeat_visit INTEGER NOT NULL DEFAULT 0;
ALTER TABLE smart_link_events ADD COLUMN IF NOT EXISTS visit_objective TEXT;
ALTER TABLE smart_link_events ADD COLUMN IF NOT EXISTS ip_address TEXT;
ALTER TABLE smart_link_events ADD COLUMN IF NOT EXISTS vpn_risk_score INTEGER NOT NULL DEFAULT 0;
ALTER TABLE smart_link_events ADD COLUMN IF NOT EXISTS webrtc_leak INTEGER NOT NULL DEFAULT 0;
ALTER TABLE smart_link_events ADD COLUMN IF NOT EXISTS latency_ms INTEGER;
ALTER TABLE smart_link_events ADD COLUMN IF NOT EXISTS evidence_sha256 TEXT;
ALTER TABLE smart_link_events ADD COLUMN IF NOT EXISTS quality_status TEXT NOT NULL DEFAULT 'green';
ALTER TABLE smart_link_events ADD COLUMN IF NOT EXISTS quality_reason TEXT;

ALTER TABLE sdk_app_events ADD COLUMN IF NOT EXISTS city TEXT;
ALTER TABLE sdk_app_events ADD COLUMN IF NOT EXISTS district TEXT;
ALTER TABLE sdk_app_events ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;
ALTER TABLE sdk_app_events ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;
ALTER TABLE sdk_app_events ADD COLUMN IF NOT EXISTS browser_name TEXT;
ALTER TABLE sdk_app_events ADD COLUMN IF NOT EXISTS language TEXT;
ALTER TABLE sdk_app_events ADD COLUMN IF NOT EXISTS session_id TEXT;
ALTER TABLE sdk_app_events ADD COLUMN IF NOT EXISTS is_repeat_visit INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sdk_app_events ADD COLUMN IF NOT EXISTS age_bracket TEXT;
ALTER TABLE sdk_app_events ADD COLUMN IF NOT EXISTS gender TEXT;
ALTER TABLE sdk_app_events ADD COLUMN IF NOT EXISTS ip_address TEXT;
ALTER TABLE sdk_app_events ADD COLUMN IF NOT EXISTS evidence_sha256 TEXT;
ALTER TABLE sdk_app_events ADD COLUMN IF NOT EXISTS is_bot_flagged INTEGER NOT NULL DEFAULT 0;

-- Performance & retention indexes (added by full A-Z audit)
CREATE INDEX IF NOT EXISTS idx_tracking_events_created_at ON tracking_events(created_at);
CREATE INDEX IF NOT EXISTS idx_tracking_events_link_id ON tracking_events(tracking_link_id);
CREATE INDEX IF NOT EXISTS idx_tracking_events_event_type ON tracking_events(event_type);
CREATE INDEX IF NOT EXISTS idx_ledger_tx_created_at ON ledger_transactions(created_at);
CREATE INDEX IF NOT EXISTS idx_ledger_tx_ref_id ON ledger_transactions(reference_id);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_created_at ON ledger_entries(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_legal_forensics_created_at ON legal_forensic_incidents(created_at);
CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications(created_at);
CREATE INDEX IF NOT EXISTS idx_ai_studio_jobs_created_at ON ai_studio_jobs(created_at);
CREATE INDEX IF NOT EXISTS idx_ai_studio_jobs_status ON ai_studio_jobs(status);
CREATE INDEX IF NOT EXISTS idx_ai_studio_assets_created_at ON ai_studio_assets(created_at);
CREATE INDEX IF NOT EXISTS idx_media_assets_created_at ON media_assets(created_at);
CREATE INDEX IF NOT EXISTS idx_media_assets_provider ON media_assets(provider);
CREATE INDEX IF NOT EXISTS idx_media_assets_public_id ON media_assets(public_id);
CREATE INDEX IF NOT EXISTS idx_webauthn_challenges_user_id ON webauthn_challenges(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_tracking_links_campaign_id ON tracking_links(campaign_id);
CREATE INDEX IF NOT EXISTS idx_tracking_links_publisher_id ON tracking_links(publisher_id);
CREATE INDEX IF NOT EXISTS idx_fraud_alerts_created_at ON fraud_alerts(created_at);
CREATE INDEX IF NOT EXISTS idx_fraud_alerts_status ON fraud_alerts(status);
CREATE INDEX IF NOT EXISTS idx_reservations_publisher_id ON reservations(publisher_id);
CREATE INDEX IF NOT EXISTS idx_reservations_status ON reservations(status);
CREATE INDEX IF NOT EXISTS idx_reservations_updated_at ON reservations(updated_at);
CREATE INDEX IF NOT EXISTS idx_campaigns_updated_at ON campaigns(updated_at);
