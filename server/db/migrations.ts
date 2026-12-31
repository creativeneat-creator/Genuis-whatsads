import { getDb } from './client.ts';

export function runMigrations(): void {
  const db = getDb();

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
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
      email_verified INTEGER NOT NULL DEFAULT 0,
      phone_verified INTEGER NOT NULL DEFAULT 0,
      mfa_enabled INTEGER NOT NULL DEFAULT 0,
      mfa_secret TEXT,
      kyc_status TEXT NOT NULL DEFAULT 'unverified',
      deletion_requested_at TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT UNIQUE NOT NULL,
      device_label TEXT NOT NULL,
      ip_address TEXT,
      mfa_verified INTEGER NOT NULL DEFAULT 0,
      revoked_at TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS otp_challenges (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      channel TEXT NOT NULL,
      target TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      purpose TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      verified_at TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS consents (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      policy_type TEXT NOT NULL,
      policy_version TEXT NOT NULL,
      accepted INTEGER NOT NULL,
      ip_address TEXT,
      recorded_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS organizations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      org_type TEXT NOT NULL, -- advertiser_org | agency | publisher_network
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
      verified INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS organization_members (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      member_role TEXT NOT NULL, -- owner | manager | media_buyer | finance | viewer
      client_scope_json TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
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
      verified_business INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      calibrated_at TEXT,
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
      declared_audience_size INTEGER NOT NULL DEFAULT 0,
      audience_source TEXT NOT NULL DEFAULT 'DECLARED_BY_PUBLISHER',
      base_rate_cpc_minor INTEGER NOT NULL DEFAULT 2500,
      base_rate_cpl_minor INTEGER NOT NULL DEFAULT 15000,
      base_rate_cpa_minor INTEGER NOT NULL DEFAULT 50000,
      base_rate_forfait_minor INTEGER NOT NULL DEFAULT 150000,
      currency TEXT NOT NULL DEFAULT 'XOF',
      verification_status TEXT NOT NULL DEFAULT 'pending',
      is_premium INTEGER NOT NULL DEFAULT 0,
      onboarding_completed INTEGER NOT NULL DEFAULT 0,
      trust_score INTEGER NOT NULL DEFAULT 50,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS publisher_channels (
      id TEXT PRIMARY KEY,
      publisher_id TEXT NOT NULL REFERENCES publisher_profiles(id) ON DELETE CASCADE,
      channel_type TEXT NOT NULL,
      handle_or_name TEXT NOT NULL,
      declared_reach INTEGER NOT NULL DEFAULT 0,
      verified_reach INTEGER,
      reach_source TEXT NOT NULL DEFAULT 'DECLARED_BY_PUBLISHER',
      metadata_json TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reputation_history (
      id TEXT PRIMARY KEY,
      publisher_id TEXT NOT NULL REFERENCES publisher_profiles(id) ON DELETE CASCADE,
      score INTEGER NOT NULL,
      factors_json TEXT NOT NULL,
      contested INTEGER NOT NULL DEFAULT 0,
      contest_reason TEXT,
      computed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS countries_compliance (
      country_code TEXT PRIMARY KEY,
      country_name TEXT NOT NULL,
      currency TEXT NOT NULL,
      minor_unit_factor INTEGER NOT NULL DEFAULT 1,
      min_legal_age INTEGER NOT NULL DEFAULT 18,
      allow_gender_targeting INTEGER NOT NULL DEFAULT 1,
      privacy_min_audience INTEGER NOT NULL DEFAULT 500,
      feexpay_supported INTEGER NOT NULL DEFAULT 0,
      feexpay_methods_json TEXT NOT NULL DEFAULT '[]',
      crypto_allowed INTEGER NOT NULL DEFAULT 0,
      kyc_threshold_minor INTEGER NOT NULL DEFAULT 10000000,
      high_payout_dual_approval_minor INTEGER NOT NULL DEFAULT 25000000,
      restricted_sectors_json TEXT NOT NULL DEFAULT '[]',
      policy_version TEXT NOT NULL DEFAULT '2026.1',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS geo_locations (
      id TEXT PRIMARY KEY,
      country_code TEXT NOT NULL,
      level TEXT NOT NULL, -- country | region | city | district
      name TEXT NOT NULL,
      parent_id TEXT,
      estimated_publishers INTEGER NOT NULL DEFAULT 0,
      estimated_audience INTEGER NOT NULL DEFAULT 0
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
      size_bytes INTEGER NOT NULL,
      width INTEGER,
      height INTEGER,
      duration_sec REAL,
      moderation_status TEXT NOT NULL DEFAULT 'approved',
      expires_at TEXT,
      purged_at TEXT,
      storage_tier TEXT NOT NULL DEFAULT 'permanent',
      sha256_hash TEXT,
      storage_purged INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS campaign_drafts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      mode TEXT NOT NULL,
      current_step INTEGER NOT NULL DEFAULT 1,
      payload_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      budget_cap_minor INTEGER NOT NULL DEFAULT 0,
      custom_fee_bps INTEGER,
      currency TEXT NOT NULL DEFAULT 'XOF',
      share_token TEXT UNIQUE NOT NULL,
      share_active INTEGER NOT NULL DEFAULT 1,
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      budget_total_minor INTEGER NOT NULL,
      budget_spent_minor INTEGER NOT NULL DEFAULT 0,
      unit_price_minor INTEGER NOT NULL,
      commission_bps INTEGER NOT NULL DEFAULT 1500, -- 15.00%
      country_code TEXT NOT NULL,
      targeting_json TEXT NOT NULL,
      targeting_summary TEXT NOT NULL,
      creative_json TEXT NOT NULL,
      variants_json TEXT NOT NULL DEFAULT '[]',
      is_local_business INTEGER NOT NULL DEFAULT 0,
      is_live_campaign INTEGER NOT NULL DEFAULT 0,
      is_admin_sponsored INTEGER NOT NULL DEFAULT 0,
      live_quota_limit INTEGER,
      moderation_status TEXT NOT NULL DEFAULT 'pending_review',
      moderation_note TEXT,
      status TEXT NOT NULL DEFAULT 'draft',
      duration_days INTEGER NOT NULL DEFAULT 3,
      start_date TEXT,
      end_date TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS forecasts (
      id TEXT PRIMARY KEY,
      campaign_id TEXT REFERENCES campaigns(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id),
      model_version TEXT NOT NULL,
      comparable_count INTEGER NOT NULL,
      insufficient_data INTEGER NOT NULL,
      confidence_level TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reservations (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      publisher_id TEXT NOT NULL REFERENCES publisher_profiles(id),
      channel_type TEXT NOT NULL,
      allocated_budget_minor INTEGER NOT NULL,
      slots_reserved INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'proposed', -- proposed | accepted | rejected | published_declared | completed | cancelled | disputed
      match_score INTEGER NOT NULL DEFAULT 0,
      match_reasons_json TEXT NOT NULL DEFAULT '[]',
      assisted_share_payload_json TEXT,
      auto_renew INTEGER NOT NULL DEFAULT 0,
      last_renewed_at TEXT,
      published_declared_at TEXT,
      proof_note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tracking_events (
      id TEXT PRIMARY KEY,
      idempotency_key TEXT UNIQUE NOT NULL,
      tracking_link_id TEXT NOT NULL REFERENCES tracking_links(id) ON DELETE CASCADE,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      publisher_id TEXT REFERENCES publisher_profiles(id),
      event_type TEXT NOT NULL, -- click | lead | conversion
      status TEXT NOT NULL, -- received | pending | validated | rejected | disputed
      rejection_reason TEXT,
      ip_hash TEXT,
      ua_hash TEXT,
      is_bot_flagged INTEGER NOT NULL DEFAULT 0,
      attribution_model TEXT NOT NULL DEFAULT 'last_click',
      conversion_value_minor INTEGER NOT NULL DEFAULT 0,
      payout_minor INTEGER NOT NULL DEFAULT 0,
      commission_minor INTEGER NOT NULL DEFAULT 0,
      continent TEXT,
      country_code TEXT,
      region TEXT,
      city TEXT,
      district TEXT,
      latitude REAL,
      longitude REAL,
      device_type TEXT,
      os_name TEXT,
      browser_name TEXT,
      connection_type TEXT,
      traffic_source TEXT,
      referrer_host TEXT,
      metadata_json TEXT,
      created_at TEXT NOT NULL,
      validated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS wallets (
      id TEXT PRIMARY KEY,
      owner_type TEXT NOT NULL, -- advertiser | publisher | platform
      owner_id TEXT NOT NULL,
      currency TEXT NOT NULL,
      available_minor INTEGER NOT NULL DEFAULT 0,
      reserved_minor INTEGER NOT NULL DEFAULT 0,
      spent_minor INTEGER NOT NULL DEFAULT 0,
      disputed_minor INTEGER NOT NULL DEFAULT 0,
      pending_minor INTEGER NOT NULL DEFAULT 0,
      locked_dispute_minor INTEGER NOT NULL DEFAULT 0,
      paid_minor INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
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
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ledger_entries (
      id TEXT PRIMARY KEY,
      transaction_id TEXT NOT NULL REFERENCES ledger_transactions(id),
      wallet_id TEXT NOT NULL REFERENCES wallets(id),
      bucket TEXT NOT NULL,
      direction TEXT NOT NULL, -- DEBIT | CREDIT
      amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      provider TEXT NOT NULL, -- feexpay | walletconnect_onchain
      external_ref TEXT,
      idempotency_key TEXT UNIQUE NOT NULL,
      currency TEXT NOT NULL,
      amount_minor INTEGER NOT NULL,
      status TEXT NOT NULL, -- pending | confirmed | failed | refunded
      metadata_json TEXT,
      created_at TEXT NOT NULL,
      confirmed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS payouts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      publisher_id TEXT NOT NULL REFERENCES publisher_profiles(id),
      provider TEXT NOT NULL,
      destination_masked TEXT NOT NULL,
      country_code TEXT NOT NULL,
      currency TEXT NOT NULL,
      amount_minor INTEGER NOT NULL,
      fee_minor INTEGER NOT NULL DEFAULT 0,
      net_minor INTEGER NOT NULL,
      requires_dual_approval INTEGER NOT NULL DEFAULT 0,
      first_approved_by TEXT,
      second_approved_by TEXT,
      status TEXT NOT NULL DEFAULT 'requested', -- requested | first_approved | processing | completed | rejected | cancelled
      rejection_reason TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS disputes (
      id TEXT PRIMARY KEY,
      opened_by_user_id TEXT NOT NULL REFERENCES users(id),
      campaign_id TEXT NOT NULL REFERENCES campaigns(id),
      reservation_id TEXT REFERENCES reservations(id),
      tracking_event_id TEXT REFERENCES tracking_events(id),
      publisher_id TEXT REFERENCES publisher_profiles(id),
      currency TEXT NOT NULL,
      disputed_amount_minor INTEGER NOT NULL,
      reason TEXT NOT NULL,
      evidence_note TEXT,
      status TEXT NOT NULL DEFAULT 'open', -- open | resolved_advertiser | resolved_publisher | dismissed
      resolution_note TEXT,
      resolved_by TEXT,
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS fraud_alerts (
      id TEXT PRIMARY KEY,
      severity TEXT NOT NULL, -- low | medium | high | critical
      alert_type TEXT NOT NULL,
      campaign_id TEXT,
      user_id TEXT,
      details_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open', -- open | reviewed | dismissed
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      dedup_key TEXT,
      channel TEXT NOT NULL DEFAULT 'in_app', -- in_app | email | sms | web_push | apns | android_unifiedpush
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      link_view TEXT,
      read_at TEXT,
      delivery_status TEXT NOT NULL DEFAULT 'delivered',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notification_preferences (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      in_app INTEGER NOT NULL DEFAULT 1,
      email INTEGER NOT NULL DEFAULT 1,
      sms INTEGER NOT NULL DEFAULT 0,
      web_push INTEGER NOT NULL DEFAULT 0,
      marketing INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      subject TEXT NOT NULL,
      category TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      admin_reply TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS referrals (
      id TEXT PRIMARY KEY,
      referrer_user_id TEXT NOT NULL REFERENCES users(id),
      referred_user_id TEXT UNIQUE NOT NULL REFERENCES users(id),
      referral_code TEXT NOT NULL,
      bonus_minor INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'XOF',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS brand_safety_rules (
      id TEXT PRIMARY KEY,
      rule_type TEXT NOT NULL, -- blocked_domain | blocked_keyword | restricted_category
      pattern TEXT NOT NULL,
      reason TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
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
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_cache_logs (
      prompt_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      task_type TEXT NOT NULL,
      response_json TEXT NOT NULL,
      tokens_estimated INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS oauth_accounts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      provider_user_id TEXT NOT NULL,
      email TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(provider, provider_user_id)
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      organization_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,
      campaign_id TEXT REFERENCES campaigns(id) ON DELETE SET NULL,
      invoice_number TEXT UNIQUE NOT NULL,
      currency TEXT NOT NULL,
      subtotal_minor INTEGER NOT NULL,
      tax_minor INTEGER NOT NULL DEFAULT 0,
      total_minor INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'issued', -- issued | paid | void
      issued_at TEXT NOT NULL,
      paid_at TEXT
    );

    CREATE TABLE IF NOT EXISTS webhook_events (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL, -- feexpay | cloudflare_r2 | tracking_postback
      event_type TEXT NOT NULL,
      external_id TEXT,
      signature_valid INTEGER NOT NULL DEFAULT 0,
      payload_json TEXT NOT NULL,
      processed_status TEXT NOT NULL DEFAULT 'received', -- received | processed | rejected | failed
      error_message TEXT,
      received_at TEXT NOT NULL,
      processed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS conversion_postback_configs (
      id TEXT PRIMARY KEY,
      advertiser_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      campaign_id TEXT REFERENCES campaigns(id) ON DELETE CASCADE,
      endpoint_url TEXT NOT NULL,
      secret_hint TEXT,
      attribution_model TEXT NOT NULL DEFAULT 'last_click',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      min_rate_minor INTEGER NOT NULL,
      recommended_rate_minor INTEGER NOT NULL,
      max_rate_minor INTEGER NOT NULL,
      is_agency_rate INTEGER NOT NULL DEFAULT 0,
      agency_price_minor INTEGER,
      currency TEXT NOT NULL,
      tax_rate_percent REAL NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      active INTEGER NOT NULL DEFAULT 1,
      pinned_priority_until TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS data_sync_runs (
      id TEXT PRIMARY KEY,
      sync_type TEXT NOT NULL, -- reference_aggregates | postgres_full_sync
      target_engine TEXT NOT NULL, -- sqlite | postgresql_supabase
      tables_synced INTEGER NOT NULL DEFAULT 0,
      records_synced INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL, -- completed | skipped | failed
      details_json TEXT,
      started_at TEXT NOT NULL,
      finished_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS advertiser_payment_methods (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      provider_type TEXT NOT NULL, -- mobile_money | card | bank_transfer | crypto | aggregator
      gateway_provider TEXT NOT NULL DEFAULT 'feexpay', -- feexpay | walletconnect_onchain | manual_bank | card_gateway
      supported_countries_json TEXT NOT NULL DEFAULT '["ALL"]',
      supported_currencies_json TEXT NOT NULL DEFAULT '["XOF","XAF","EUR","USD","CAD"]',
      account_details TEXT,
      instructions TEXT,
      fee_percent REAL NOT NULL DEFAULT 0,
      min_amount_minor INTEGER NOT NULL DEFAULT 500,
      max_amount_minor INTEGER NOT NULL DEFAULT 10000000,
      sort_order INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      requires_technical_review INTEGER NOT NULL DEFAULT 1,
      description TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT,
      topic TEXT NOT NULL DEFAULT 'general',
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'new', -- new | replied | archived
      ip_hash TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS genuis_analytics_events (
      id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL DEFAULT 'pageview', -- pageview | contact_submit | auth_view | cta_click | faq_open | faq_miss
      page_path TEXT NOT NULL,
      referrer_host TEXT,
      country_code TEXT,
      device_type TEXT,
      session_hash TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS faq_items (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL DEFAULT 'general', -- general | advertiser | publisher | agency
      question TEXT NOT NULL,
      answer TEXT NOT NULL,
      tags TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      helpful_yes INTEGER NOT NULL DEFAULT 0,
      helpful_no INTEGER NOT NULL DEFAULT 0,
      views_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_campaigns_adv ON campaigns(advertiser_user_id);
    CREATE INDEX IF NOT EXISTS idx_campaigns_status ON campaigns(status, moderation_status);
    CREATE INDEX IF NOT EXISTS idx_tracking_events_camp ON tracking_events(campaign_id, status);
    CREATE INDEX IF NOT EXISTS idx_ledger_entries_tx ON ledger_entries(transaction_id);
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
  `);

  // Safe incremental column additions for existing SQLite databases
  try { db.exec("ALTER TABLE campaigns ADD COLUMN moderation_reasons_json TEXT DEFAULT '[]'"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN avatar_url TEXT"); } catch {}
  try { db.exec("ALTER TABLE advertiser_profiles ADD COLUMN tax_id TEXT"); } catch {}
  try { db.exec("ALTER TABLE advertiser_profiles ADD COLUMN billing_address TEXT"); } catch {}
  try { db.exec("ALTER TABLE advertiser_profiles ADD COLUMN phone TEXT"); } catch {}
  try { db.exec("ALTER TABLE organizations ADD COLUMN client_fee_bps INTEGER DEFAULT 1000"); } catch {}
  try { db.exec("ALTER TABLE organizations ADD COLUMN avatar_url TEXT"); } catch {}
  try { db.exec("ALTER TABLE organizations ADD COLUMN phone TEXT"); } catch {}
  try { db.exec("ALTER TABLE organizations ADD COLUMN billing_address TEXT"); } catch {}
  try { db.exec("ALTER TABLE campaigns ADD COLUMN duration_days INTEGER NOT NULL DEFAULT 3"); } catch {}
  try { db.exec("ALTER TABLE reservations ADD COLUMN auto_renew INTEGER NOT NULL DEFAULT 0"); } catch {}
  try { db.exec("ALTER TABLE reservations ADD COLUMN last_renewed_at TEXT"); } catch {}
  try { db.exec("ALTER TABLE media_assets ADD COLUMN data_base64 TEXT"); } catch {}
  try { db.exec("ALTER TABLE campaigns ADD COLUMN is_admin_sponsored INTEGER NOT NULL DEFAULT 0"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN contact_country_prefixes_json TEXT NOT NULL DEFAULT '[]'"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN interests_json TEXT NOT NULL DEFAULT '[]'"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN age_brackets_json TEXT NOT NULL DEFAULT '[]'"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN education_levels_json TEXT NOT NULL DEFAULT '[]'"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN professions_json TEXT NOT NULL DEFAULT '[]'"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN onboarding_completed INTEGER NOT NULL DEFAULT 0"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN audience_country_weights_json TEXT NOT NULL DEFAULT '{}'"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN measured_geo_json TEXT NOT NULL DEFAULT '{}'"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN measured_hours_json TEXT NOT NULL DEFAULT '{}'"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN calibration_token TEXT"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN calibration_clicks INTEGER NOT NULL DEFAULT 0"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN calibrated_at TEXT"); } catch {}
  try { db.exec("ALTER TABLE tracking_events ADD COLUMN continent TEXT"); } catch {}
  try { db.exec("ALTER TABLE tracking_events ADD COLUMN country_code TEXT"); } catch {}
  try { db.exec("ALTER TABLE tracking_events ADD COLUMN region TEXT"); } catch {}
  try { db.exec("ALTER TABLE tracking_events ADD COLUMN city TEXT"); } catch {}
  try { db.exec("ALTER TABLE tracking_events ADD COLUMN district TEXT"); } catch {}
  try { db.exec("ALTER TABLE tracking_events ADD COLUMN latitude REAL"); } catch {}
  try { db.exec("ALTER TABLE tracking_events ADD COLUMN longitude REAL"); } catch {}
  try { db.exec("ALTER TABLE tracking_events ADD COLUMN device_type TEXT"); } catch {}
  try { db.exec("ALTER TABLE tracking_events ADD COLUMN os_name TEXT"); } catch {}
  try { db.exec("ALTER TABLE tracking_events ADD COLUMN browser_name TEXT"); } catch {}
  try { db.exec("ALTER TABLE tracking_events ADD COLUMN connection_type TEXT"); } catch {}
  try { db.exec("ALTER TABLE tracking_events ADD COLUMN traffic_source TEXT"); } catch {}
  try { db.exec("ALTER TABLE tracking_events ADD COLUMN referrer_host TEXT"); } catch {}
  try { db.exec("CREATE INDEX IF NOT EXISTS idx_tracking_events_geo ON tracking_events(created_at, country_code)"); } catch {}
  try { db.exec("ALTER TABLE campaigns ADD COLUMN client_id TEXT"); } catch {}
  try { db.exec("CREATE INDEX IF NOT EXISTS idx_campaigns_client_id ON campaigns(client_id)"); } catch {}
  try { db.exec("CREATE INDEX IF NOT EXISTS idx_agency_clients_owner ON agency_clients(owner_user_id, share_token)"); } catch {}
  try { db.exec("ALTER TABLE pricing_rules ADD COLUMN region TEXT NOT NULL DEFAULT 'ALL'"); } catch {}
  try { db.exec("ALTER TABLE pricing_rules ADD COLUMN city TEXT NOT NULL DEFAULT 'ALL'"); } catch {}
  try { db.exec("ALTER TABLE pricing_rules ADD COLUMN age_bracket TEXT NOT NULL DEFAULT 'ALL'"); } catch {}
  try { db.exec("ALTER TABLE pricing_rules ADD COLUMN gender TEXT NOT NULL DEFAULT 'ALL'"); } catch {}
  try { db.exec("ALTER TABLE pricing_rules ADD COLUMN interest TEXT NOT NULL DEFAULT 'ALL'"); } catch {}
  try { db.exec("ALTER TABLE pricing_rules ADD COLUMN is_agency_rate INTEGER NOT NULL DEFAULT 0"); } catch {}
  try { db.exec("ALTER TABLE pricing_rules ADD COLUMN agency_price_minor INTEGER"); } catch {}

  // User & Publisher Payout Preference + Advertiser Payment Method tracking
  try { db.exec("ALTER TABLE users ADD COLUMN payout_method_type TEXT"); } catch {}
  try { db.exec("ALTER TABLE users ADD COLUMN payout_provider TEXT"); } catch {}
  try { db.exec("ALTER TABLE users ADD COLUMN payout_account TEXT"); } catch {}
  try { db.exec("ALTER TABLE users ADD COLUMN payout_account_name TEXT"); } catch {}
  try { db.exec("ALTER TABLE users ADD COLUMN payout_updated_at TEXT"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN payout_method_type TEXT"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN payout_provider TEXT"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN payout_account TEXT"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN payout_account_name TEXT"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN payout_updated_at TEXT"); } catch {}
  try { db.exec("ALTER TABLE payouts ADD COLUMN payout_method_type TEXT"); } catch {}
  try { db.exec("ALTER TABLE payouts ADD COLUMN payout_account_name TEXT"); } catch {}
  try { db.exec("ALTER TABLE payments ADD COLUMN payment_method_id TEXT"); } catch {}
  try { db.exec("ALTER TABLE payments ADD COLUMN payment_method_name TEXT"); } catch {}
  try { db.exec("ALTER TABLE campaigns ADD COLUMN payment_method_id TEXT"); } catch {}
  try { db.exec("ALTER TABLE campaigns ADD COLUMN payment_method_name TEXT"); } catch {}

  // Publisher Tiers & Technical Influencer Verification columns
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN publisher_tier TEXT NOT NULL DEFAULT 'standard'"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN influencer_status TEXT NOT NULL DEFAULT 'none'"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN influencer_requested_tier TEXT"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN influencer_evidence_json TEXT NOT NULL DEFAULT '{}'"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN influencer_requested_at TEXT"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN influencer_reviewed_at TEXT"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN influencer_reviewed_by TEXT"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN influencer_review_note TEXT"); } catch {}

  // Campaign / Reservation Views Reporting & Proof Verification columns
  try { db.exec("ALTER TABLE reservations ADD COLUMN reported_views INTEGER NOT NULL DEFAULT 0"); } catch {}
  try { db.exec("ALTER TABLE reservations ADD COLUMN verified_views INTEGER NOT NULL DEFAULT 0"); } catch {}
  try { db.exec("ALTER TABLE reservations ADD COLUMN views_proof_url TEXT"); } catch {}
  try { db.exec("ALTER TABLE reservations ADD COLUMN views_reported_at TEXT"); } catch {}
  try { db.exec("ALTER TABLE reservations ADD COLUMN views_verification_status TEXT NOT NULL DEFAULT 'none'"); } catch {}

  // WORTH PROOF INTELLIGENCE (16 enterprise tables, strictly internal to WhatsAds DB)
  db.exec(`
    CREATE TABLE IF NOT EXISTS worth_policy_versions (
      id TEXT PRIMARY KEY,
      version_code TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      rules_json TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 0,
      created_by TEXT,
      created_at TEXT NOT NULL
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
      auto_settle_enabled INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      created_at TEXT NOT NULL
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
      created_at TEXT NOT NULL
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
      is_rooted_or_emulator INTEGER NOT NULL DEFAULT 0,
      raw_claims_json TEXT NOT NULL DEFAULT '{}',
      verified_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS worth_proof_sessions (
      id TEXT PRIMARY KEY,
      reservation_id TEXT NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      publisher_id TEXT NOT NULL REFERENCES publisher_profiles(id) ON DELETE CASCADE,
      session_code TEXT NOT NULL,
      sequence_index INTEGER NOT NULL DEFAULT 1,
      window_label TEXT NOT NULL DEFAULT 'T+6h',
      scheduled_after TEXT NOT NULL,
      scheduled_before TEXT NOT NULL,
      required_capture_type TEXT NOT NULL DEFAULT 'SCREENSHOT_PRIMARY',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS worth_challenges (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES worth_proof_sessions(id) ON DELETE CASCADE,
      publisher_id TEXT NOT NULL REFERENCES publisher_profiles(id) ON DELETE CASCADE,
      challenge_code TEXT UNIQUE NOT NULL,
      nonce_hmac TEXT NOT NULL,
      prompt_instruction TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      status TEXT NOT NULL DEFAULT 'issued',
      created_at TEXT NOT NULL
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
      file_size_bytes INTEGER NOT NULL DEFAULT 0,
      width INTEGER,
      height INTEGER,
      ip_hash TEXT,
      device_fingerprint_hash TEXT,
      proof_level TEXT NOT NULL DEFAULT 'P1',
      decision_code TEXT NOT NULL DEFAULT 'D',
      appeal_status TEXT,
      appeal_reason TEXT,
      appealed_at TEXT,
      purge_after TEXT,
      submitted_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS worth_proof_analysis (
      id TEXT PRIMARY KEY,
      proof_id TEXT UNIQUE NOT NULL REFERENCES worth_proofs(id) ON DELETE CASCADE,
      engine_mode TEXT NOT NULL DEFAULT 'local_zero_cost',
      external_api_cost_usd REAL NOT NULL DEFAULT 0,
      magic_bytes_valid INTEGER NOT NULL DEFAULT 0,
      os_capture_profile TEXT,
      tamper_software_detected TEXT,
      sharpness_score REAL NOT NULL DEFAULT 0,
      creative_similarity_score REAL NOT NULL DEFAULT 0,
      watermark_detected INTEGER NOT NULL DEFAULT 0,
      watermark_matched_variant INTEGER NOT NULL DEFAULT 0,
      extracted_watermark_code TEXT,
      challenge_detected INTEGER NOT NULL DEFAULT 0,
      ocr_views_extracted INTEGER,
      ocr_confidence REAL NOT NULL DEFAULT 0,
      forensics_flags_json TEXT NOT NULL DEFAULT '[]',
      raw_analysis_json TEXT NOT NULL DEFAULT '{}',
      analyzed_at TEXT NOT NULL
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
      monotony_valid INTEGER NOT NULL DEFAULT 1,
      coherence_with_clicks REAL NOT NULL DEFAULT 1,
      observed_at TEXT NOT NULL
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
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS worth_fraud_relations (
      id TEXT PRIMARY KEY,
      entity_a_type TEXT NOT NULL,
      entity_a_id TEXT NOT NULL,
      entity_b_type TEXT NOT NULL,
      entity_b_id TEXT NOT NULL,
      relation_type TEXT NOT NULL,
      weight INTEGER NOT NULL DEFAULT 1,
      first_seen_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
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
      computed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS worth_decisions (
      id TEXT PRIMARY KEY,
      proof_id TEXT UNIQUE NOT NULL REFERENCES worth_proofs(id) ON DELETE CASCADE,
      decision_code TEXT NOT NULL,
      proof_level TEXT NOT NULL,
      public_reason TEXT NOT NULL,
      internal_reason TEXT NOT NULL,
      billable_views INTEGER NOT NULL DEFAULT 0,
      gross_settlement_minor INTEGER NOT NULL DEFAULT 0,
      publisher_net_minor INTEGER NOT NULL DEFAULT 0,
      commission_minor INTEGER NOT NULL DEFAULT 0,
      financial_event_type TEXT,
      financial_tx_id TEXT,
      decided_by TEXT NOT NULL DEFAULT 'worth_engine',
      decided_at TEXT NOT NULL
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
      held_amount_minor INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'XOF',
      assigned_admin_id TEXT,
      summary TEXT NOT NULL,
      resolution_note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS worth_audit_logs (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT,
      actor_role TEXT,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT,
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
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
  `);

  // WhatsAds TikTok Proof extension columns on existing Evidence tables
  try { db.exec("ALTER TABLE worth_proofs ADD COLUMN channel_type TEXT NOT NULL DEFAULT 'whatsapp_status'"); } catch {}
  try { db.exec("ALTER TABLE worth_cases ADD COLUMN channel_type TEXT NOT NULL DEFAULT 'whatsapp_status'"); } catch {}

  // WhatsAds TikTok Proof (5 enterprise tables integrated with WhatsAds Proof Intelligence)
  db.exec(`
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
      follower_count INTEGER NOT NULL DEFAULT 0,
      following_count INTEGER NOT NULL DEFAULT 0,
      likes_count INTEGER NOT NULL DEFAULT 0,
      video_count INTEGER NOT NULL DEFAULT 0,
      access_token_enc TEXT NOT NULL,
      refresh_token_enc TEXT,
      token_expires_at TEXT NOT NULL,
      refresh_expires_at TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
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
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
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
      view_count INTEGER NOT NULL DEFAULT 0,
      like_count INTEGER NOT NULL DEFAULT 0,
      comment_count INTEGER NOT NULL DEFAULT 0,
      share_count INTEGER NOT NULL DEFAULT 0,
      follower_count INTEGER NOT NULL DEFAULT 0,
      delta_views INTEGER NOT NULL DEFAULT 0,
      delta_followers INTEGER NOT NULL DEFAULT 0,
      billable_delta_views INTEGER NOT NULL DEFAULT 0,
      proof_id TEXT REFERENCES worth_proofs(id) ON DELETE SET NULL,
      raw_payload_json TEXT NOT NULL DEFAULT '{}',
      captured_at TEXT NOT NULL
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
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tiktok_attribution_events (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      reservation_id TEXT REFERENCES reservations(id) ON DELETE SET NULL,
      publisher_id TEXT REFERENCES publisher_profiles(id) ON DELETE SET NULL,
      association_id TEXT REFERENCES tiktok_video_associations(id) ON DELETE SET NULL,
      event_type TEXT NOT NULL,
      external_ref TEXT,
      amount_minor INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'XOF',
      postback_verified INTEGER NOT NULL DEFAULT 0,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tiktok_acc_user ON tiktok_connected_accounts(user_id, owner_role, status);
    CREATE INDEX IF NOT EXISTS idx_tiktok_assoc_res ON tiktok_video_associations(reservation_id, campaign_id);
    CREATE INDEX IF NOT EXISTS idx_tiktok_assoc_vid ON tiktok_video_associations(tiktok_video_id);
    CREATE INDEX IF NOT EXISTS idx_tiktok_snap_assoc ON tiktok_metric_snapshots(association_id, captured_at);
    CREATE INDEX IF NOT EXISTS idx_tiktok_fraud_camp ON tiktok_fraud_signals(campaign_id, publisher_id, severity);
    CREATE INDEX IF NOT EXISTS idx_tiktok_attr_camp ON tiktok_attribution_events(campaign_id, event_type, created_at);
  `);

  try { db.exec("ALTER TABLE campaigns ADD COLUMN is_flash_brief INTEGER NOT NULL DEFAULT 0"); } catch {}

  db.exec(`
    -- WhatsAds Community (7 enterprise tables: Leaderboards, Challenges, Rewards, Certifications & Loyalty)
    CREATE TABLE IF NOT EXISTS community_profiles (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      xp_points INTEGER NOT NULL DEFAULT 0,
      community_level TEXT NOT NULL DEFAULT 'bronze', -- bronze | silver | gold | platinum | legend
      current_streak_weeks INTEGER NOT NULL DEFAULT 0,
      longest_streak_weeks INTEGER NOT NULL DEFAULT 0,
      commission_discount_bps INTEGER NOT NULL DEFAULT 0,
      free_withdrawals_remaining INTEGER NOT NULL DEFAULT 0,
      marketplace_boost_until TEXT,
      discount_expires_at TEXT,
      last_active_week TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS community_challenges (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'reliability', -- reliability | growth | worth | social | referral
      metric_key TEXT NOT NULL,
      target_value INTEGER NOT NULL DEFAULT 1,
      reward_xp INTEGER NOT NULL DEFAULT 50,
      reward_bonus_minor INTEGER NOT NULL DEFAULT 0,
      reward_commission_discount_bps INTEGER NOT NULL DEFAULT 0,
      period TEXT NOT NULL DEFAULT 'lifetime', -- weekly | monthly | lifetime
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS community_challenge_claims (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      challenge_id TEXT NOT NULL REFERENCES community_challenges(id) ON DELETE CASCADE,
      progress_value INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'claimed',
      claimed_at TEXT NOT NULL,
      UNIQUE(user_id, challenge_id)
    );

    CREATE TABLE IF NOT EXISTS community_rewards (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      reward_type TEXT NOT NULL, -- marketplace_boost | fee_waiver | commission_discount | wallet_bonus
      cost_xp INTEGER NOT NULL DEFAULT 100,
      value_minor INTEGER NOT NULL DEFAULT 0,
      duration_days INTEGER NOT NULL DEFAULT 7,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS community_reward_redemptions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reward_id TEXT NOT NULL REFERENCES community_rewards(id) ON DELETE CASCADE,
      cost_xp INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active', -- active | used | expired
      expires_at TEXT,
      redeemed_at TEXT NOT NULL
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
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS community_user_certifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      certification_id TEXT NOT NULL REFERENCES community_certifications(id) ON DELETE CASCADE,
      certificate_code TEXT UNIQUE NOT NULL,
      score_percent INTEGER NOT NULL DEFAULT 0,
      passed INTEGER NOT NULL DEFAULT 0,
      issued_at TEXT NOT NULL,
      UNIQUE(user_id, certification_id)
    );

    CREATE INDEX IF NOT EXISTS idx_comm_claims_user ON community_challenge_claims(user_id);
    CREATE INDEX IF NOT EXISTS idx_comm_redeem_user ON community_reward_redemptions(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_comm_certs_user ON community_user_certifications(user_id, passed);
  `);

  // Forensics v2 & Time-Based Auto-Verification Badge columns
  try { db.exec('ALTER TABLE worth_proof_analysis ADD COLUMN manipulation_score INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec("ALTER TABLE worth_proof_analysis ADD COLUMN tamper_verdict TEXT NOT NULL DEFAULT 'CLEAN'"); } catch {}
  try { db.exec('ALTER TABLE publisher_profiles ADD COLUMN auto_verified_at TEXT'); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN verification_source TEXT NOT NULL DEFAULT 'manual'"); } catch {}

  // Enterprise P1/P2/P3 columns: A/B testing, Retargeting, eCommerce CAPI, Auto-Payout, Encrypted Payouts
  try { db.exec('ALTER TABLE campaigns ADD COLUMN ab_test_enabled INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE campaigns ADD COLUMN ab_auto_allocate INTEGER NOT NULL DEFAULT 1'); } catch {}
  try { db.exec('ALTER TABLE campaigns ADD COLUMN ab_winner_variant_id TEXT'); } catch {}
  try { db.exec('ALTER TABLE campaigns ADD COLUMN retarget_source_campaign_id TEXT'); } catch {}
  try { db.exec('ALTER TABLE campaigns ADD COLUMN ecommerce_config_json TEXT'); } catch {}
  try { db.exec('ALTER TABLE tracking_events ADD COLUMN variant_id TEXT'); } catch {}
  try { db.exec('ALTER TABLE publisher_profiles ADD COLUMN auto_payout_enabled INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN auto_payout_day TEXT NOT NULL DEFAULT 'friday'"); } catch {}
  try { db.exec('ALTER TABLE publisher_profiles ADD COLUMN auto_payout_min_minor INTEGER NOT NULL DEFAULT 5000'); } catch {}
  try { db.exec('ALTER TABLE publisher_profiles ADD COLUMN last_auto_payout_at TEXT'); } catch {}
  try { db.exec('ALTER TABLE users ADD COLUMN payout_account_encrypted TEXT'); } catch {}
  try { db.exec('ALTER TABLE publisher_profiles ADD COLUMN payout_account_encrypted TEXT'); } catch {}

  // FeexPay Payouts Disbursment, Pioneer 100, Fast-Track, 24h SLA, CPD Daily Settlement & Escrow Certificate
  try { db.exec('ALTER TABLE payouts ADD COLUMN external_ref TEXT'); } catch {}
  try { db.exec('ALTER TABLE payouts ADD COLUMN provider_status TEXT'); } catch {}
  try { db.exec('ALTER TABLE payouts ADD COLUMN provider_payload_json TEXT'); } catch {}
  try { db.exec('ALTER TABLE payouts ADD COLUMN fast_track INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE payouts ADD COLUMN processing_started_at TEXT'); } catch {}
  try { db.exec('ALTER TABLE payouts ADD COLUMN completed_at TEXT'); } catch {}
  try { db.exec('ALTER TABLE payouts ADD COLUMN sla_late_waiver_applied INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE payouts ADD COLUMN sla_delay_cause TEXT'); } catch {}
  try { db.exec('ALTER TABLE payouts ADD COLUMN batch_wave_label TEXT'); } catch {}
  try { db.exec('ALTER TABLE reservations ADD COLUMN cpd_days_settled INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE reservations ADD COLUMN cpd_last_settled_at TEXT'); } catch {}
  try { db.exec('ALTER TABLE campaigns ADD COLUMN escrow_certificate_code TEXT'); } catch {}
  try { db.exec('ALTER TABLE campaigns ADD COLUMN youtube_pack TEXT'); } catch {}
  try { db.exec('ALTER TABLE campaigns ADD COLUMN youtube_target_views INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE campaigns ADD COLUMN youtube_target_subscribers INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE campaigns ADD COLUMN youtube_target_likes INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE campaigns ADD COLUMN youtube_target_comments INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE campaigns ADD COLUMN youtube_pricing_breakdown_json TEXT'); } catch {}

  db.exec(`
    CREATE TABLE IF NOT EXISTS campaign_ab_variants (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      variant_label TEXT NOT NULL,
      headline TEXT NOT NULL,
      body_text TEXT,
      cta_text TEXT,
      media_url TEXT,
      weight_percent INTEGER NOT NULL DEFAULT 50,
      is_winner INTEGER NOT NULL DEFAULT 0,
      impressions_count INTEGER NOT NULL DEFAULT 0,
      clicks_count INTEGER NOT NULL DEFAULT 0,
      leads_count INTEGER NOT NULL DEFAULT 0,
      conversions_count INTEGER NOT NULL DEFAULT 0,
      spend_minor INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      subtotal_minor INTEGER NOT NULL DEFAULT 0,
      agency_fee_minor INTEGER NOT NULL DEFAULT 0,
      tax_minor INTEGER NOT NULL DEFAULT 0,
      total_minor INTEGER NOT NULL DEFAULT 0,
      line_items_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'issued',
      notes TEXT,
      issued_at TEXT NOT NULL,
      due_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      endpoint TEXT UNIQUE NOT NULL,
      p256dh TEXT NOT NULL,
      auth_secret TEXT NOT NULL,
      user_agent TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      last_notified_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS webauthn_credentials (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      credential_id TEXT UNIQUE NOT NULL,
      public_key_b64 TEXT NOT NULL,
      counter INTEGER NOT NULL DEFAULT 0,
      transports_json TEXT,
      device_label TEXT,
      aaguid TEXT,
      last_used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS webauthn_challenges (
      token TEXT PRIMARY KEY,
      challenge TEXT NOT NULL,
      user_id TEXT,
      rp_id TEXT NOT NULL,
      origin TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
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
      reward_minor INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'XOF',
      status TEXT NOT NULL DEFAULT 'active_hold_30d',
      lock_until TEXT NOT NULL,
      clawed_back_minor INTEGER NOT NULL DEFAULT 0,
      penalty_trust_delta INTEGER NOT NULL DEFAULT 0,
      evidence_note TEXT,
      verified_at TEXT NOT NULL,
      checked_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_yt_prot_res ON youtube_action_protections(reservation_id, status);
    CREATE INDEX IF NOT EXISTS idx_yt_prot_pub ON youtube_action_protections(publisher_id, status, lock_until);
  `);

  // Sovereign SEO, Deep Behavioral Telemetry, Core Web Vitals RUM & Role Showcase Extensions
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN city TEXT'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN region TEXT'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN os_name TEXT'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN browser_name TEXT'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN traffic_source TEXT'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN duration_ms INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN scroll_depth INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN service_tag TEXT'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN previous_path TEXT'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN lcp_ms INTEGER'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN inp_ms INTEGER'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN cls_score REAL'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN ttfb_ms INTEGER'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN utm_source TEXT'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN utm_medium TEXT'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN utm_campaign TEXT'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN user_role TEXT'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN visitor_key TEXT'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN ip_address TEXT'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN ip_hash TEXT'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN user_id TEXT'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN user_email TEXT'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN user_name TEXT'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN action_label TEXT'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN action_category TEXT'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN action_target TEXT'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN metadata_json TEXT'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN is_returning_client INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE genuis_analytics_events ADD COLUMN client_visit_count INTEGER NOT NULL DEFAULT 1'); } catch {}
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_genuis_analytics_visitor ON genuis_analytics_events(visitor_key, created_at)'); } catch {}
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_genuis_analytics_ip ON genuis_analytics_events(ip_address, created_at)'); } catch {}

  try { db.exec('ALTER TABLE publisher_profiles ADD COLUMN public_slug TEXT'); } catch {}
  try { db.exec('ALTER TABLE publisher_profiles ADD COLUMN public_showcase_enabled INTEGER NOT NULL DEFAULT 1'); } catch {}
  try { db.exec('ALTER TABLE publisher_profiles ADD COLUMN showcase_views INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE publisher_profiles ADD COLUMN badge_embed_count INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_publisher_public_slug ON publisher_profiles(public_slug)'); } catch {}

  try { db.exec('ALTER TABLE organizations ADD COLUMN public_slug TEXT'); } catch {}
  try { db.exec('ALTER TABLE organizations ADD COLUMN public_showcase_enabled INTEGER NOT NULL DEFAULT 1'); } catch {}
  try { db.exec('ALTER TABLE organizations ADD COLUMN showcase_views INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE organizations ADD COLUMN badge_embed_count INTEGER NOT NULL DEFAULT 0'); } catch {}

  try { db.exec('ALTER TABLE advertiser_profiles ADD COLUMN public_slug TEXT'); } catch {}
  try { db.exec('ALTER TABLE advertiser_profiles ADD COLUMN public_showcase_enabled INTEGER NOT NULL DEFAULT 1'); } catch {}
  try { db.exec('ALTER TABLE advertiser_profiles ADD COLUMN badge_embed_count INTEGER NOT NULL DEFAULT 0'); } catch {}

  db.exec(`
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
      last_checked_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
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
      last_crawled_at TEXT,
      created_at TEXT NOT NULL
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
      avg_cls REAL NOT NULL DEFAULT 0,
      avg_ttfb_ms INTEGER NOT NULL DEFAULT 0,
      ga4_comparison_json TEXT NOT NULL DEFAULT '{}',
      auto_decisions_json TEXT NOT NULL DEFAULT '[]',
      checks_json TEXT NOT NULL DEFAULT '[]',
      trigger_source TEXT NOT NULL DEFAULT 'scheduled',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS seo_bot_crawl_logs (
      id TEXT PRIMARY KEY,
      bot_name TEXT NOT NULL,
      path TEXT NOT NULL,
      country_code TEXT,
      status_code INTEGER NOT NULL DEFAULT 200,
      render_ms INTEGER NOT NULL DEFAULT 0,
      rendered_ssr INTEGER NOT NULL DEFAULT 1,
      user_agent TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ga4_comparison_snapshots (
      id TEXT PRIMARY KEY,
      period_label TEXT NOT NULL DEFAULT '7d',
      source_mode TEXT NOT NULL DEFAULT 'manual_sync',
      ga_sessions INTEGER NOT NULL DEFAULT 0,
      ga_users INTEGER NOT NULL DEFAULT 0,
      ga_pageviews INTEGER NOT NULL DEFAULT 0,
      ga_conversions INTEGER NOT NULL DEFAULT 0,
      ga_bounce_rate REAL NOT NULL DEFAULT 0,
      ga_top_countries_json TEXT NOT NULL DEFAULT '[]',
      ga_top_pages_json TEXT NOT NULL DEFAULT '[]',
      ga_top_sources_json TEXT NOT NULL DEFAULT '[]',
      genuis_sessions INTEGER NOT NULL DEFAULT 0,
      genuis_pageviews INTEGER NOT NULL DEFAULT 0,
      genuis_conversions INTEGER NOT NULL DEFAULT 0,
      discrepancy_pct REAL NOT NULL DEFAULT 0,
      insights_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_genuis_analytics_geo_path ON genuis_analytics_events(country_code, city, page_path);
    CREATE INDEX IF NOT EXISTS idx_seo_keywords_opp ON seo_keywords_radar(country_code, opportunity_score DESC);
    CREATE INDEX IF NOT EXISTS idx_seo_audits_date ON seo_daily_audits(audit_date DESC);
    CREATE INDEX IF NOT EXISTS idx_seo_bot_logs_created ON seo_bot_crawl_logs(created_at DESC, bot_name);
    CREATE INDEX IF NOT EXISTS idx_ga4_snapshots_created ON ga4_comparison_snapshots(created_at DESC);
  `);

  // Idempotent column extensions for real monthly volume & Google Search Console metrics
  try { db.exec('ALTER TABLE seo_keywords_radar ADD COLUMN monthly_search_volume INTEGER'); } catch {}
  try { db.exec('ALTER TABLE seo_keywords_radar ADD COLUMN gsc_impressions_30d INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE seo_keywords_radar ADD COLUMN gsc_clicks_30d INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE seo_keywords_radar ADD COLUMN gsc_ctr REAL NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE seo_keywords_radar ADD COLUMN gsc_position REAL'); } catch {}
  try { db.exec("ALTER TABLE seo_keywords_radar ADD COLUMN volume_source TEXT NOT NULL DEFAULT 'estimated'"); } catch {}

  // Idempotent column extensions for agency organization profile completeness
  try { db.exec('ALTER TABLE organizations ADD COLUMN city TEXT'); } catch {}
  try { db.exec('ALTER TABLE organizations ADD COLUMN registration_number TEXT'); } catch {}
  try { db.exec('ALTER TABLE organizations ADD COLUMN legal_rep_name TEXT'); } catch {}
  try { db.exec('ALTER TABLE organizations ADD COLUMN website_url TEXT'); } catch {}
  try { db.exec("ALTER TABLE organizations ADD COLUMN default_currency TEXT DEFAULT 'XOF'"); } catch {}

  // Idempotent migration: enforce 5-minute OTP standard on legacy databases
  const otpMigApplied = db
    .prepare("SELECT version FROM schema_migrations WHERE version = 'v2_security_otp_5min'")
    .get();
  if (!otpMigApplied) {
    const now = new Date().toISOString();
    db.prepare(
      "UPDATE system_settings SET value = '5', updated_at = ? WHERE key = 'otp_expiry_minutes' AND value = '15'"
    ).run(now);
    db.prepare(
      "INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES ('otp_expiry_minutes', '5', ?)"
    ).run(now);
    db.prepare(
      "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES ('v2_security_otp_5min', ?)"
    ).run(now);
  }

  // Idempotent migration: align legacy SEO Meta Title and Description to Google optimal limits (30-75 and 110-180 chars)
  // Respects any key explicitly customized by an administrator.
  const seoMigApplied = db
    .prepare("SELECT version FROM schema_migrations WHERE version = 'v3_seo_meta_optimal_defaults'")
    .get();
  if (!seoMigApplied) {
    const now = new Date().toISOString();
    let lockedKeys = new Set<string>();
    try {
      const lockedRow = db
        .prepare("SELECT value FROM system_settings WHERE key = 'admin_customized_setting_keys'")
        .get() as { value: string } | undefined;
      if (lockedRow?.value) {
        const parsed = JSON.parse(lockedRow.value);
        if (Array.isArray(parsed)) {
          lockedKeys = new Set(parsed.map((k) => String(k)));
        }
      }
    } catch {
      // ignore
    }
    if (!lockedKeys.has('seo_title')) {
      db.prepare(`
        UPDATE system_settings
        SET value = 'WhatsAds — Publicité WhatsApp, Réseaux & Médias | Genuis Box', updated_at = ?
        WHERE key = 'seo_title' AND (LENGTH(value) > 75 OR value LIKE 'WhatsAds — Plateforme Publicitaire%')
      `).run(now);
    }
    if (!lockedKeys.has('seo_description')) {
      db.prepare(`
        UPDATE system_settings
        SET value = 'Lancez vos campagnes sur WhatsApp, TikTok, YouTube et réseaux. Suivi anti-fraude en temps réel et paiements sécurisés multi-devises | Genuis Box.', updated_at = ?
        WHERE key = 'seo_description' AND (LENGTH(value) > 180 OR value LIKE '%sécurisés par le Groupe Genuis Box.%')
      `).run(now);
    }
    db.prepare(
      "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES ('v3_seo_meta_optimal_defaults', ?)"
    ).run(now);
  }

  // Idempotent column extensions for Onboarding Guide and Advisor AI Knowledge/Live Chat
  try { db.exec('ALTER TABLE users ADD COLUMN has_seen_onboarding INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE support_tickets ADD COLUMN conversation_json TEXT'); } catch {}
  try { db.exec("ALTER TABLE support_tickets ADD COLUMN role_context TEXT DEFAULT 'visitor'"); } catch {}
  try { db.exec('ALTER TABLE support_tickets ADD COLUMN is_live_chat INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE support_tickets ADD COLUMN requires_human INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE support_tickets ADD COLUMN assigned_agent_id TEXT'); } catch {}
  try { db.exec('ALTER TABLE support_tickets ADD COLUMN unread_admin INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE support_tickets ADD COLUMN unread_user INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec("ALTER TABLE faq_items ADD COLUMN doc_type TEXT DEFAULT 'text'"); } catch {}
  try { db.exec('ALTER TABLE faq_items ADD COLUMN source_filename TEXT'); } catch {}
  try { db.exec('ALTER TABLE faq_items ADD COLUMN file_url TEXT'); } catch {}
  try { db.exec('ALTER TABLE faq_items ADD COLUMN extracted_tokens TEXT'); } catch {}

  // Idempotent column extensions for TikTok Creator UGC Briefs, Draft Pre-Approval & Pinned-Comment Attribution
  try { db.exec("ALTER TABLE reservations ADD COLUMN ugc_draft_status TEXT NOT NULL DEFAULT 'none'"); } catch {}
  try { db.exec('ALTER TABLE reservations ADD COLUMN ugc_draft_video_url TEXT'); } catch {}
  try { db.exec('ALTER TABLE reservations ADD COLUMN ugc_draft_note TEXT'); } catch {}
  try { db.exec('ALTER TABLE reservations ADD COLUMN ugc_draft_submitted_at TEXT'); } catch {}
  try { db.exec('ALTER TABLE reservations ADD COLUMN ugc_draft_reviewed_at TEXT'); } catch {}
  try { db.exec('ALTER TABLE reservations ADD COLUMN ugc_draft_auto_approve_at TEXT'); } catch {}
  try { db.exec('ALTER TABLE reservations ADD COLUMN tiktok_comment_code TEXT'); } catch {}
  try { db.exec('ALTER TABLE reservations ADD COLUMN tiktok_comment_leads INTEGER NOT NULL DEFAULT 0'); } catch {}

  // Multi-country weighted rate schedule metadata + Enterprise Legal Forensic Incidents & Dossiers
  try { db.exec('ALTER TABLE campaigns ADD COLUMN country_rates_json TEXT'); } catch {}

  db.exec(`
    CREATE TABLE IF NOT EXISTS legal_forensic_incidents (
      id TEXT PRIMARY KEY,
      occurred_at TEXT NOT NULL,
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
      financial_impact_minor INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'XOF',
      ip_masked TEXT,
      ip_hash TEXT,
      country_claimed TEXT,
      country_detected TEXT,
      isp_or_asn TEXT,
      browser_timezone TEXT,
      browser_locale TEXT,
      latency_ms INTEGER,
      webrtc_leak INTEGER NOT NULL DEFAULT 0,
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
      judged_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS legal_user_dossiers (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      legal_status TEXT NOT NULL DEFAULT 'under_review',
      legal_risk_level TEXT NOT NULL DEFAULT 'medium',
      legal_summary TEXT,
      legal_note TEXT,
      total_incidents_snapshot INTEGER NOT NULL DEFAULT 0,
      total_blocked_minor INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'XOF',
      judged_by TEXT,
      judged_at TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_legal_forensics_occurred ON legal_forensic_incidents(occurred_at DESC);
    CREATE INDEX IF NOT EXISTS idx_legal_forensics_user ON legal_forensic_incidents(user_id, occurred_at DESC);
    CREATE INDEX IF NOT EXISTS idx_legal_forensics_campaign ON legal_forensic_incidents(campaign_id, occurred_at DESC);
    CREATE INDEX IF NOT EXISTS idx_legal_forensics_method ON legal_forensic_incidents(method_code, severity);
    CREATE INDEX IF NOT EXISTS idx_legal_forensics_channel ON legal_forensic_incidents(channel_type, actor_type);
    CREATE INDEX IF NOT EXISTS idx_legal_forensics_status ON legal_forensic_incidents(legal_status, severity);
  `);

  // Idempotent column extensions for Geo-Matrix Pro & Live Multi-Channel Audience Passport
  try { db.exec("ALTER TABLE users ADD COLUMN geo_matrix_prefs_json TEXT DEFAULT '{}'"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN measured_districts_json TEXT NOT NULL DEFAULT '{}'"); } catch {}
  try { db.exec("ALTER TABLE publisher_profiles ADD COLUMN certified_district_badges_json TEXT NOT NULL DEFAULT '[]'"); } catch {}

  // Idempotent column extensions for categorized Tips & Tricks, Copy Templates & 24h Priority Pinning
  try { db.exec("ALTER TABLE tips_and_tricks ADD COLUMN category TEXT NOT NULL DEFAULT 'general'"); } catch {}
  try { db.exec('ALTER TABLE tips_and_tricks ADD COLUMN badge_label TEXT'); } catch {}
  try { db.exec('ALTER TABLE tips_and_tricks ADD COLUMN copy_template TEXT'); } catch {}
  try { db.exec('ALTER TABLE tips_and_tricks ADD COLUMN pinned_priority_until TEXT'); } catch {}
  try { db.exec('ALTER TABLE tips_and_tricks ADD COLUMN updated_at TEXT'); } catch {}

  // Idempotent column extensions for low-severity hash-chained forensic grouping & CGNAT device tracking
  try { db.exec('ALTER TABLE legal_forensic_incidents ADD COLUMN group_key TEXT'); } catch {}
  try { db.exec('ALTER TABLE legal_forensic_incidents ADD COLUMN occurrence_count INTEGER NOT NULL DEFAULT 1'); } catch {}
  try { db.exec('ALTER TABLE legal_forensic_incidents ADD COLUMN last_occurred_at TEXT'); } catch {}
  try { db.exec("ALTER TABLE legal_forensic_incidents ADD COLUMN replay_trail_json TEXT NOT NULL DEFAULT '[]'"); } catch {}
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_legal_forensics_group ON legal_forensic_incidents(group_key)'); } catch {}
  try { db.exec('ALTER TABLE tracking_events ADD COLUMN device_sig_hash TEXT'); } catch {}
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_tracking_events_cgnat ON tracking_events(campaign_id, ip_hash, device_sig_hash, event_type, created_at)'); } catch {}
  try { db.exec("ALTER TABLE users ADD COLUMN advisor_memory_json TEXT DEFAULT '{}'"); } catch {}

  db.exec(`
    CREATE TABLE IF NOT EXISTS translation_cache (
      cache_key TEXT PRIMARY KEY,
      source_lang TEXT NOT NULL DEFAULT 'fr',
      target_lang TEXT NOT NULL,
      source_text TEXT NOT NULL,
      translated_text TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'cache',
      hit_count INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      auto_renew INTEGER NOT NULL DEFAULT 0,
      subscription_renews_at TEXT,
      total_generations INTEGER NOT NULL DEFAULT 0,
      total_unlocked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      preserve_product_pixels INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'completed',
      progress_pct INTEGER NOT NULL DEFAULT 100,
      stage_label TEXT,
      result_json TEXT,
      provider_used TEXT NOT NULL DEFAULT 'whatsads_local_studio',
      cost_credits INTEGER NOT NULL DEFAULT 0,
      is_free_trial INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      created_at TEXT NOT NULL,
      completed_at TEXT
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
      size_bytes INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'preview_locked',
      is_free_preview INTEGER NOT NULL DEFAULT 1,
      watermark_tag TEXT,
      preview_data_base64 TEXT,
      clean_data_base64 TEXT,
      unlocked_media_asset_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
      unlocked_url TEXT,
      linked_audio_asset_id TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      download_count INTEGER NOT NULL DEFAULT 0,
      download_consumed INTEGER NOT NULL DEFAULT 0,
      last_downloaded_at TEXT,
      created_at TEXT NOT NULL,
      unlocked_at TEXT
    );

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
      is_official INTEGER NOT NULL DEFAULT 1,
      created_by TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_studio_transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tx_kind TEXT NOT NULL,
      pack_or_plan_code TEXT,
      credits_delta INTEGER NOT NULL DEFAULT 0,
      amount_minor INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'XOF',
      ledger_tx_id TEXT,
      reference_id TEXT,
      note TEXT,
      created_at TEXT NOT NULL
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
      is_community_remix INTEGER NOT NULL DEFAULT 0,
      is_admin_curated INTEGER NOT NULL DEFAULT 0,
      motion_config_json TEXT,
      parent_mutation_seed TEXT,
      remix_count INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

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
      is_light INTEGER NOT NULL DEFAULT 0,
      anchor_x_pct INTEGER NOT NULL DEFAULT 0,
      anchor_y_pct INTEGER NOT NULL DEFAULT 0,
      default_scale REAL NOT NULL DEFAULT 1.0,
      source_engine TEXT NOT NULL DEFAULT 'admin_upload',
      prompt_used TEXT,
      scene_meta_json TEXT,
      r2_key TEXT,
      data_base64 TEXT,
      mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
      active INTEGER NOT NULL DEFAULT 1,
      created_by TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_ai_studio_jobs_user ON ai_studio_jobs(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ai_studio_assets_user ON ai_studio_assets(user_id, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ai_studio_tx_user ON ai_studio_transactions(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ai_studio_audio_active ON ai_studio_audio_tracks(active, mood);
    CREATE INDEX IF NOT EXISTS idx_ai_studio_templates_filter ON ai_studio_templates(active, category, event_type, is_community_remix);
    CREATE INDEX IF NOT EXISTS idx_ai_studio_custom_backdrops_active ON ai_studio_custom_backdrops(active, category, created_at DESC);
  `);

  try {
    const mediaCols = (db.prepare('PRAGMA table_info(media_assets)').all() as Array<{ name: string }>).map((c) => c.name);
    const mediaColSet = new Set(mediaCols);
    if (!mediaColSet.has('expires_at')) db.exec('ALTER TABLE media_assets ADD COLUMN expires_at TEXT');
    if (!mediaColSet.has('purged_at')) db.exec('ALTER TABLE media_assets ADD COLUMN purged_at TEXT');
    if (!mediaColSet.has('storage_tier')) db.exec("ALTER TABLE media_assets ADD COLUMN storage_tier TEXT NOT NULL DEFAULT 'permanent'");
    if (!mediaColSet.has('sha256_hash')) db.exec('ALTER TABLE media_assets ADD COLUMN sha256_hash TEXT');
    if (!mediaColSet.has('storage_purged')) db.exec('ALTER TABLE media_assets ADD COLUMN storage_purged INTEGER NOT NULL DEFAULT 0');
    db.exec('CREATE INDEX IF NOT EXISTS idx_media_assets_expires ON media_assets(storage_purged, expires_at)');
    db.exec('CREATE INDEX IF NOT EXISTS idx_media_assets_hash ON media_assets(owner_user_id, sha256_hash)');

    const assetCols = (db.prepare('PRAGMA table_info(ai_studio_assets)').all() as Array<{ name: string }>).map((c) => c.name);
    const colSet = new Set(assetCols);
    if (!colSet.has('expires_at')) db.exec('ALTER TABLE ai_studio_assets ADD COLUMN expires_at TEXT');
    if (!colSet.has('purged_at')) db.exec('ALTER TABLE ai_studio_assets ADD COLUMN purged_at TEXT');
    if (!colSet.has('storage_purged')) db.exec('ALTER TABLE ai_studio_assets ADD COLUMN storage_purged INTEGER NOT NULL DEFAULT 0');
    if (!colSet.has('thumbnail_preview_base64')) db.exec('ALTER TABLE ai_studio_assets ADD COLUMN thumbnail_preview_base64 TEXT');
    if (!colSet.has('template_id')) db.exec('ALTER TABLE ai_studio_assets ADD COLUMN template_id TEXT');
    if (!colSet.has('motion_preset')) db.exec('ALTER TABLE ai_studio_assets ADD COLUMN motion_preset TEXT');
    if (!colSet.has('r2_preview_key')) db.exec('ALTER TABLE ai_studio_assets ADD COLUMN r2_preview_key TEXT');
    if (!colSet.has('r2_clean_key')) db.exec('ALTER TABLE ai_studio_assets ADD COLUMN r2_clean_key TEXT');
    if (!colSet.has('download_count')) db.exec('ALTER TABLE ai_studio_assets ADD COLUMN download_count INTEGER NOT NULL DEFAULT 0');
    if (!colSet.has('download_consumed')) db.exec('ALTER TABLE ai_studio_assets ADD COLUMN download_consumed INTEGER NOT NULL DEFAULT 0');
    if (!colSet.has('last_downloaded_at')) db.exec('ALTER TABLE ai_studio_assets ADD COLUMN last_downloaded_at TEXT');
    db.exec("UPDATE ai_studio_assets SET expires_at = datetime(created_at, '+30 days') WHERE expires_at IS NULL AND created_at IS NOT NULL");
    db.exec('CREATE INDEX IF NOT EXISTS idx_ai_studio_assets_expires ON ai_studio_assets(storage_purged, expires_at)');

    const audioCols = (db.prepare('PRAGMA table_info(ai_studio_audio_tracks)').all() as Array<{ name: string }>).map((c) => c.name);
    const audioColSet = new Set(audioCols);
    if (!audioColSet.has('track_type')) db.exec("ALTER TABLE ai_studio_audio_tracks ADD COLUMN track_type TEXT NOT NULL DEFAULT 'musique'");
    if (!audioColSet.has('genre')) db.exec('ALTER TABLE ai_studio_audio_tracks ADD COLUMN genre TEXT');
    if (!audioColSet.has('sector_tags_json')) db.exec("ALTER TABLE ai_studio_audio_tracks ADD COLUMN sector_tags_json TEXT NOT NULL DEFAULT '[]'");
    if (!audioColSet.has('source_engine')) db.exec("ALTER TABLE ai_studio_audio_tracks ADD COLUMN source_engine TEXT NOT NULL DEFAULT 'polyphonic_studio'");
    if (!audioColSet.has('r2_key')) db.exec('ALTER TABLE ai_studio_audio_tracks ADD COLUMN r2_key TEXT');
    if (!audioColSet.has('lyrics_or_prompt')) db.exec('ALTER TABLE ai_studio_audio_tracks ADD COLUMN lyrics_or_prompt TEXT');
    db.exec('CREATE INDEX IF NOT EXISTS idx_ai_studio_audio_type ON ai_studio_audio_tracks(active, track_type, mood)');

    const tplCols = (db.prepare('PRAGMA table_info(ai_studio_templates)').all() as Array<{ name: string }>).map((c) => c.name);
    const tplColSet = new Set(tplCols);
    if (!tplColSet.has('offer_type')) db.exec("ALTER TABLE ai_studio_templates ADD COLUMN offer_type TEXT NOT NULL DEFAULT 'product'");
    if (!tplColSet.has('backdrop_style')) db.exec("ALTER TABLE ai_studio_templates ADD COLUMN backdrop_style TEXT NOT NULL DEFAULT 'emerald_brand'");
    if (!tplColSet.has('is_admin_curated')) db.exec('ALTER TABLE ai_studio_templates ADD COLUMN is_admin_curated INTEGER NOT NULL DEFAULT 0');
    if (!tplColSet.has('motion_config_json')) db.exec('ALTER TABLE ai_studio_templates ADD COLUMN motion_config_json TEXT');

    const backdropCols = (db.prepare('PRAGMA table_info(ai_studio_custom_backdrops)').all() as Array<{ name: string }>).map((c) => c.name);
    const backdropColSet = new Set(backdropCols);
    if (!backdropColSet.has('catalog_layout')) {
      db.exec('ALTER TABLE ai_studio_custom_backdrops ADD COLUMN catalog_layout TEXT');
    }
    if (!backdropColSet.has('scene_meta_json')) {
      db.exec('ALTER TABLE ai_studio_custom_backdrops ADD COLUMN scene_meta_json TEXT');
    }

    const walletCols = (db.prepare('PRAGMA table_info(ai_studio_wallets)').all() as Array<{ name: string }>).map((c) => c.name);
    if (!new Set(walletCols).has('auto_renew')) {
      db.exec('ALTER TABLE ai_studio_wallets ADD COLUMN auto_renew INTEGER NOT NULL DEFAULT 0');
    }

    const jobCols = (db.prepare('PRAGMA table_info(ai_studio_jobs)').all() as Array<{ name: string }>).map((c) => c.name);
    const jobColSet = new Set(jobCols);
    if (!jobColSet.has('progress_pct')) db.exec('ALTER TABLE ai_studio_jobs ADD COLUMN progress_pct INTEGER NOT NULL DEFAULT 100');
    if (!jobColSet.has('stage_label')) db.exec('ALTER TABLE ai_studio_jobs ADD COLUMN stage_label TEXT');
    if (!jobColSet.has('result_json')) db.exec('ALTER TABLE ai_studio_jobs ADD COLUMN result_json TEXT');
  } catch {}

  // Geniis Native Bridge (OAuth 2.0 PKCE + Checkout Wallet Intents + Outbound HMAC Webhooks)
  try {
    const codeCols = new Set(
      (db.prepare('PRAGMA table_info(oauth_bridge_codes)').all() as Array<{ name: string }>).map((c) => c.name)
    );
    if (codeCols.size > 0 && !codeCols.has('id')) {
      const cnt = (db.prepare('SELECT COUNT(*) as c FROM oauth_bridge_codes').get() as { c: number }).c;
      if (cnt === 0) db.exec('DROP TABLE oauth_bridge_codes');
    }

    const tokCols = new Set(
      (db.prepare('PRAGMA table_info(oauth_bridge_tokens)').all() as Array<{ name: string }>).map((c) => c.name)
    );
    if (tokCols.size > 0 && (!tokCols.has('access_token_hash') || !tokCols.has('expires_at'))) {
      const cnt = (db.prepare('SELECT COUNT(*) as c FROM oauth_bridge_tokens').get() as { c: number }).c;
      if (cnt === 0) db.exec('DROP TABLE oauth_bridge_tokens');
    }

    const intentCols = new Set(
      (db.prepare('PRAGMA table_info(bridge_checkout_intents)').all() as Array<{ name: string }>).map((c) => c.name)
    );
    if (intentCols.size > 0 && (!intentCols.has('payload_json') || !intentCols.has('country_code') || !intentCols.has('expires_at'))) {
      const cnt = (db.prepare('SELECT COUNT(*) as c FROM bridge_checkout_intents').get() as { c: number }).c;
      if (cnt === 0) db.exec('DROP TABLE bridge_checkout_intents');
    }

    const whCols = new Set(
      (db.prepare('PRAGMA table_info(bridge_webhook_deliveries)').all() as Array<{ name: string }>).map((c) => c.name)
    );
    if (whCols.size > 0 && (!whCols.has('status') || !whCols.has('response_body'))) {
      const cnt = (db.prepare('SELECT COUNT(*) as c FROM bridge_webhook_deliveries').get() as { c: number }).c;
      if (cnt === 0) db.exec('DROP TABLE bridge_webhook_deliveries');
    }
  } catch {}

  db.exec(`
    CREATE TABLE IF NOT EXISTS oauth_bridge_clients (
      id TEXT PRIMARY KEY,
      client_id TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      client_secret_hash TEXT,
      redirect_uris TEXT NOT NULL DEFAULT '[]',
      scopes TEXT NOT NULL DEFAULT '[]',
      webhook_secret TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      consumed_at TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS oauth_bridge_tokens (
      id TEXT PRIMARY KEY,
      client_id TEXT NOT NULL REFERENCES oauth_bridge_clients(client_id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      scope TEXT NOT NULL,
      access_token_hash TEXT UNIQUE NOT NULL,
      refresh_token_hash TEXT UNIQUE NOT NULL,
      expires_at TEXT NOT NULL,
      refresh_expires_at TEXT NOT NULL,
      revoked_at TEXT,
      created_at TEXT NOT NULL,
      last_used_at TEXT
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
      estimated_cost_minor INTEGER NOT NULL,
      unit_price_minor INTEGER NOT NULL DEFAULT 0,
      payload_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'pending_checkout',
      expires_at TEXT NOT NULL,
      submitted_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      created_at TEXT NOT NULL,
      delivered_at TEXT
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
      decided_at TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_bridge_autopilot_campaign ON bridge_autopilot_proposals(campaign_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_bridge_autopilot_org_status ON bridge_autopilot_proposals(user_id, geniis_organization_id, status, created_at DESC);

    CREATE TABLE IF NOT EXISTS bridge_sso_tickets (
      id TEXT PRIMARY KEY,
      ticket_hash TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      client_id TEXT,
      target_path TEXT NOT NULL DEFAULT '/',
      used_at TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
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
      detected_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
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
      updated_at TEXT NOT NULL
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
      last_synced_at TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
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
      occurred_at TEXT NOT NULL,
      delivered_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_asset_int_events_status ON asset_integration_events(delivery_status, occurred_at DESC);
    CREATE INDEX IF NOT EXISTS idx_asset_int_events_asset ON asset_integration_events(canonical_asset_id, occurred_at DESC);

    CREATE TABLE IF NOT EXISTS daily_traffic_rollups (
      id TEXT PRIMARY KEY,
      rollup_date TEXT NOT NULL,
      scope_type TEXT NOT NULL,
      scope_id TEXT NOT NULL,
      country_code TEXT NOT NULL DEFAULT 'ZZ',
      views INTEGER NOT NULL DEFAULT 0,
      clicks INTEGER NOT NULL DEFAULT 0,
      whatsapp_clicks INTEGER NOT NULL DEFAULT 0,
      phone_clicks INTEGER NOT NULL DEFAULT 0,
      leads INTEGER NOT NULL DEFAULT 0,
      orders_created INTEGER NOT NULL DEFAULT 0,
      orders_confirmed INTEGER NOT NULL DEFAULT 0,
      revenue_minor INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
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
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      price_minor INTEGER NOT NULL DEFAULT 0,
      compare_price_minor INTEGER,
      currency TEXT NOT NULL DEFAULT 'XOF',
      category_label TEXT NOT NULL DEFAULT 'Catalogue',
      image_url TEXT NOT NULL DEFAULT '',
      studio_asset_id TEXT,
      is_featured INTEGER NOT NULL DEFAULT 0,
      available INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      declared_amount_minor INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'XOF',
      source_campaign_id TEXT,
      source_channel TEXT NOT NULL DEFAULT 'direct',
      status TEXT NOT NULL DEFAULT 'whatsapp_initiated',
      verified_by_owner_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_business_orders_biz ON business_orders(business_id, status, created_at DESC);

    CREATE TABLE IF NOT EXISTS business_events (
      id TEXT PRIMARY KEY,
      idempotency_key TEXT UNIQUE,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      product_id TEXT,
      event_type TEXT NOT NULL,
      source_campaign_id TEXT,
      country_code TEXT NOT NULL DEFAULT 'ZZ',
      device_type TEXT NOT NULL DEFAULT 'mobile',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_business_events_biz ON business_events(business_id, created_at DESC);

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
      created_at TEXT NOT NULL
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
      verified_at TEXT,
      last_check_note TEXT,
      quality_score INTEGER NOT NULL DEFAULT 75,
      revenue_share_bps INTEGER NOT NULL DEFAULT 7500,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      floor_cpm_minor INTEGER NOT NULL DEFAULT 250,
      direct_deal_price_minor INTEGER NOT NULL DEFAULT 0,
      direct_deal_duration_days INTEGER NOT NULL DEFAULT 7,
      currency TEXT NOT NULL DEFAULT 'XOF',
      active INTEGER NOT NULL DEFAULT 1,
      auto_proposed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      bid_minor INTEGER NOT NULL DEFAULT 500,
      budget_total_minor INTEGER NOT NULL DEFAULT 10000,
      budget_daily_minor INTEGER NOT NULL DEFAULT 2000,
      budget_spent_minor INTEGER NOT NULL DEFAULT 0,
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
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      price_minor INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'XOF',
      duration_days INTEGER NOT NULL DEFAULT 7,
      status TEXT NOT NULL DEFAULT 'active',
      starts_at TEXT NOT NULL,
      ends_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      cost_minor INTEGER NOT NULL DEFAULT 0,
      publisher_earning_minor INTEGER NOT NULL DEFAULT 0,
      platform_fee_minor INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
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
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      created_at TEXT NOT NULL,
      decided_at TEXT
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
      created_at TEXT NOT NULL,
      resolved_at TEXT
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
      created_at TEXT NOT NULL,
      resolved_at TEXT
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
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      created_at TEXT NOT NULL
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
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_smart_link_events_link ON smart_link_events(smart_link_id, created_at DESC);
  `);

  // Enterprise Publisher Site, Placement & Advertiser Web Campaign controls
  try { db.exec("ALTER TABLE websites ADD COLUMN sub_categories_json TEXT NOT NULL DEFAULT '[]'"); } catch {}
  try { db.exec("ALTER TABLE websites ADD COLUMN languages_json TEXT NOT NULL DEFAULT '[\"fr\"]'"); } catch {}
  try { db.exec("ALTER TABLE websites ADD COLUMN audience_countries_json TEXT NOT NULL DEFAULT '[\"BJ\"]'"); } catch {}
  try { db.exec("ALTER TABLE websites ADD COLUMN monthly_visitors_tier TEXT NOT NULL DEFAULT '1k_10k'"); } catch {}
  try { db.exec("ALTER TABLE websites ADD COLUMN age_rating TEXT NOT NULL DEFAULT 'general'"); } catch {}
  try { db.exec("ALTER TABLE websites ADD COLUMN allowed_media_types_json TEXT NOT NULL DEFAULT '[\"image\",\"text_native\",\"video\",\"local_offer\",\"rich_media\"]'"); } catch {}
  try { db.exec("ALTER TABLE websites ADD COLUMN category_filter_mode TEXT NOT NULL DEFAULT 'blocklist'"); } catch {}
  try { db.exec("ALTER TABLE websites ADD COLUMN allowed_ad_categories_json TEXT NOT NULL DEFAULT '[]'"); } catch {}
  try { db.exec("ALTER TABLE websites ADD COLUMN blocked_ad_categories_json TEXT NOT NULL DEFAULT '[\"adult_18\",\"gambling\",\"dating\",\"crypto_trading\",\"alcohol_tobacco\"]'"); } catch {}
  try { db.exec("ALTER TABLE websites ADD COLUMN blocked_domains_json TEXT NOT NULL DEFAULT '[]'"); } catch {}
  try { db.exec("ALTER TABLE websites ADD COLUMN blocked_keywords_json TEXT NOT NULL DEFAULT '[]'"); } catch {}
  try { db.exec("ALTER TABLE websites ADD COLUMN max_ads_per_page INTEGER NOT NULL DEFAULT 3"); } catch {}
  try { db.exec("ALTER TABLE websites ADD COLUMN audio_autoplay_policy TEXT NOT NULL DEFAULT 'muted_autoplay'"); } catch {}
  try { db.exec("ALTER TABLE websites ADD COLUMN fallback_behavior TEXT NOT NULL DEFAULT 'local_commerce'"); } catch {}
  try { db.exec("ALTER TABLE websites ADD COLUMN allow_competing_ads INTEGER NOT NULL DEFAULT 1"); } catch {}
  try { db.exec("ALTER TABLE websites ADD COLUMN admin_category_locked INTEGER NOT NULL DEFAULT 0"); } catch {}

  try { db.exec("ALTER TABLE web_placements ADD COLUMN accepted_media_types_json TEXT NOT NULL DEFAULT '[]'"); } catch {}
  try { db.exec("ALTER TABLE web_placements ADD COLUMN blocked_ad_categories_json TEXT NOT NULL DEFAULT '[]'"); } catch {}
  try { db.exec("ALTER TABLE web_placements ADD COLUMN frequency_cap_per_user_day INTEGER NOT NULL DEFAULT 0"); } catch {}
  try { db.exec("ALTER TABLE web_placements ADD COLUMN refresh_interval_sec INTEGER NOT NULL DEFAULT 0"); } catch {}
  try { db.exec("ALTER TABLE web_placements ADD COLUMN theme_mode TEXT NOT NULL DEFAULT 'auto'"); } catch {}
  try { db.exec("ALTER TABLE web_placements ADD COLUMN autoplay_policy TEXT NOT NULL DEFAULT 'inherit'"); } catch {}
  try { db.exec("ALTER TABLE web_placements ADD COLUMN is_responsive INTEGER NOT NULL DEFAULT 0"); } catch {}

  try { db.exec("ALTER TABLE web_campaigns ADD COLUMN ad_category TEXT NOT NULL DEFAULT 'ecommerce'"); } catch {}
  try { db.exec("ALTER TABLE web_campaigns ADD COLUMN sensitivity_level TEXT NOT NULL DEFAULT 'standard'"); } catch {}
  try { db.exec("ALTER TABLE web_campaigns ADD COLUMN creative_media_type TEXT NOT NULL DEFAULT 'image'"); } catch {}
  try { db.exec("ALTER TABLE web_campaigns ADD COLUMN video_url TEXT NOT NULL DEFAULT ''"); } catch {}
  try { db.exec("ALTER TABLE web_campaigns ADD COLUMN audio_url TEXT NOT NULL DEFAULT ''"); } catch {}
  try { db.exec("ALTER TABLE web_campaigns ADD COLUMN media_duration_sec INTEGER NOT NULL DEFAULT 0"); } catch {}
  try { db.exec("ALTER TABLE web_campaigns ADD COLUMN brand_name TEXT NOT NULL DEFAULT ''"); } catch {}
  try { db.exec("ALTER TABLE web_campaigns ADD COLUMN brand_logo_url TEXT NOT NULL DEFAULT ''"); } catch {}
  try { db.exec("ALTER TABLE web_campaigns ADD COLUMN target_site_categories_json TEXT NOT NULL DEFAULT '[\"ALL\"]'"); } catch {}
  try { db.exec("ALTER TABLE web_campaigns ADD COLUMN target_languages_json TEXT NOT NULL DEFAULT '[\"ALL\"]'"); } catch {}
  try { db.exec("ALTER TABLE web_campaigns ADD COLUMN target_devices TEXT NOT NULL DEFAULT 'all'"); } catch {}
  try { db.exec("ALTER TABLE web_campaigns ADD COLUMN target_os_json TEXT NOT NULL DEFAULT '[\"ALL\"]'"); } catch {}
  try { db.exec("ALTER TABLE web_campaigns ADD COLUMN min_site_quality_score INTEGER NOT NULL DEFAULT 50"); } catch {}
  try { db.exec("ALTER TABLE web_campaigns ADD COLUMN excluded_domains_json TEXT NOT NULL DEFAULT '[]'"); } catch {}
  try { db.exec("ALTER TABLE web_campaigns ADD COLUMN frequency_cap_per_day INTEGER NOT NULL DEFAULT 0"); } catch {}
  try { db.exec("ALTER TABLE web_campaigns ADD COLUMN starts_at TEXT"); } catch {}
  try { db.exec("ALTER TABLE web_campaigns ADD COLUMN ends_at TEXT"); } catch {}
  try { db.exec("ALTER TABLE web_campaigns ADD COLUMN utm_campaign TEXT NOT NULL DEFAULT ''"); } catch {}
  try { db.exec("ALTER TABLE web_campaigns ADD COLUMN conversion_goal TEXT NOT NULL DEFAULT 'page_view'"); } catch {}
  try { db.exec("ALTER TABLE web_campaigns ADD COLUMN moderation_status TEXT NOT NULL DEFAULT 'approved'"); } catch {}
  try { db.exec("ALTER TABLE web_campaigns ADD COLUMN moderation_note TEXT"); } catch {}
  try { db.exec("ALTER TABLE web_campaigns ADD COLUMN client_id TEXT"); } catch {}

  // Enterprise Web Ads, Smart Links & SDK Full Geo-Matrix Telemetry, SHA-256 Forensics, Bot Sanctions & Website Sonde Consentie
  try { db.exec("ALTER TABLE websites ADD COLUMN calibration_token TEXT"); } catch {}
  try { db.exec("ALTER TABLE websites ADD COLUMN calibration_clicks INTEGER NOT NULL DEFAULT 0"); } catch {}
  try { db.exec("ALTER TABLE websites ADD COLUMN calibrated_at TEXT"); } catch {}
  try { db.exec("ALTER TABLE websites ADD COLUMN measured_districts_json TEXT NOT NULL DEFAULT '{}'"); } catch {}
  try { db.exec("ALTER TABLE websites ADD COLUMN certified_district_badges_json TEXT NOT NULL DEFAULT '[]'"); } catch {}
  try { db.exec("ALTER TABLE websites ADD COLUMN bot_strike_count INTEGER NOT NULL DEFAULT 0"); } catch {}
  try { db.exec("ALTER TABLE websites ADD COLUMN last_bot_sanction_at TEXT"); } catch {}
  try { db.exec("ALTER TABLE websites ADD COLUMN sanction_status TEXT NOT NULL DEFAULT 'none'"); } catch {}

  const webEventCols = [
    "ALTER TABLE web_ad_events ADD COLUMN continent TEXT",
    "ALTER TABLE web_ad_events ADD COLUMN region TEXT",
    "ALTER TABLE web_ad_events ADD COLUMN city TEXT",
    "ALTER TABLE web_ad_events ADD COLUMN district TEXT",
    "ALTER TABLE web_ad_events ADD COLUMN latitude REAL",
    "ALTER TABLE web_ad_events ADD COLUMN longitude REAL",
    "ALTER TABLE web_ad_events ADD COLUMN os_name TEXT",
    "ALTER TABLE web_ad_events ADD COLUMN browser_name TEXT",
    "ALTER TABLE web_ad_events ADD COLUMN language TEXT",
    "ALTER TABLE web_ad_events ADD COLUMN connection_type TEXT",
    "ALTER TABLE web_ad_events ADD COLUMN referrer_host TEXT",
    "ALTER TABLE web_ad_events ADD COLUMN page_url TEXT",
    "ALTER TABLE web_ad_events ADD COLUMN session_id TEXT",
    "ALTER TABLE web_ad_events ADD COLUMN is_repeat_visit INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE web_ad_events ADD COLUMN visit_objective TEXT",
    "ALTER TABLE web_ad_events ADD COLUMN age_bracket TEXT",
    "ALTER TABLE web_ad_events ADD COLUMN gender TEXT",
    "ALTER TABLE web_ad_events ADD COLUMN ip_address TEXT",
    "ALTER TABLE web_ad_events ADD COLUMN isp_or_asn TEXT",
    "ALTER TABLE web_ad_events ADD COLUMN latency_ms INTEGER",
    "ALTER TABLE web_ad_events ADD COLUMN webrtc_leak INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE web_ad_events ADD COLUMN browser_timezone TEXT",
    "ALTER TABLE web_ad_events ADD COLUMN browser_locale TEXT",
    "ALTER TABLE web_ad_events ADD COLUMN vpn_risk_score INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE web_ad_events ADD COLUMN is_bot_flagged INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE web_ad_events ADD COLUMN evidence_sha256 TEXT",
  ];
  for (const sql of webEventCols) {
    try { db.exec(sql); } catch {}
  }

  const slEventCols = [
    "ALTER TABLE smart_link_events ADD COLUMN continent TEXT",
    "ALTER TABLE smart_link_events ADD COLUMN region TEXT",
    "ALTER TABLE smart_link_events ADD COLUMN city TEXT",
    "ALTER TABLE smart_link_events ADD COLUMN district TEXT",
    "ALTER TABLE smart_link_events ADD COLUMN latitude REAL",
    "ALTER TABLE smart_link_events ADD COLUMN longitude REAL",
    "ALTER TABLE smart_link_events ADD COLUMN browser_name TEXT",
    "ALTER TABLE smart_link_events ADD COLUMN language TEXT",
    "ALTER TABLE smart_link_events ADD COLUMN session_id TEXT",
    "ALTER TABLE smart_link_events ADD COLUMN is_repeat_visit INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE smart_link_events ADD COLUMN visit_objective TEXT",
    "ALTER TABLE smart_link_events ADD COLUMN ip_address TEXT",
    "ALTER TABLE smart_link_events ADD COLUMN vpn_risk_score INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE smart_link_events ADD COLUMN webrtc_leak INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE smart_link_events ADD COLUMN latency_ms INTEGER",
    "ALTER TABLE smart_link_events ADD COLUMN evidence_sha256 TEXT",
    "ALTER TABLE smart_link_events ADD COLUMN quality_status TEXT NOT NULL DEFAULT 'green'",
    "ALTER TABLE smart_link_events ADD COLUMN quality_reason TEXT",
  ];
  for (const sql of slEventCols) {
    try { db.exec(sql); } catch {}
  }

  const sdkEventCols = [
    "ALTER TABLE sdk_app_events ADD COLUMN city TEXT",
    "ALTER TABLE sdk_app_events ADD COLUMN district TEXT",
    "ALTER TABLE sdk_app_events ADD COLUMN latitude REAL",
    "ALTER TABLE sdk_app_events ADD COLUMN longitude REAL",
    "ALTER TABLE sdk_app_events ADD COLUMN browser_name TEXT",
    "ALTER TABLE sdk_app_events ADD COLUMN language TEXT",
    "ALTER TABLE sdk_app_events ADD COLUMN session_id TEXT",
    "ALTER TABLE sdk_app_events ADD COLUMN is_repeat_visit INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE sdk_app_events ADD COLUMN age_bracket TEXT",
    "ALTER TABLE sdk_app_events ADD COLUMN gender TEXT",
    "ALTER TABLE sdk_app_events ADD COLUMN ip_address TEXT",
    "ALTER TABLE sdk_app_events ADD COLUMN evidence_sha256 TEXT",
    "ALTER TABLE sdk_app_events ADD COLUMN is_bot_flagged INTEGER NOT NULL DEFAULT 0",
  ];
  for (const sql of sdkEventCols) {
    try { db.exec(sql); } catch {}
  }

  try { db.exec("CREATE INDEX IF NOT EXISTS idx_web_ad_events_camp ON web_ad_events(web_campaign_id, created_at DESC)"); } catch {}
  try { db.exec("CREATE INDEX IF NOT EXISTS idx_web_ad_events_sess ON web_ad_events(session_id, web_campaign_id)"); } catch {}

  const localCommerceCols = [
    "ALTER TABLE businesses ADD COLUMN client_id TEXT",
    "ALTER TABLE businesses ADD COLUMN affiliate_enabled INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE businesses ADD COLUMN affiliate_default_bps INTEGER NOT NULL DEFAULT 1000",
    "ALTER TABLE businesses ADD COLUMN affiliate_payout_mode TEXT NOT NULL DEFAULT 'manual'",
    "ALTER TABLE businesses ADD COLUMN affiliate_attribution_days INTEGER NOT NULL DEFAULT 30",
    "ALTER TABLE businesses ADD COLUMN affiliate_note TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE businesses ADD COLUMN fallback_impressions_count INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE business_products ADD COLUMN affiliate_commission_bps INTEGER",
    "ALTER TABLE business_products ADD COLUMN options_json TEXT NOT NULL DEFAULT '[]'",
    "ALTER TABLE business_products ADD COLUMN delivery_note TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE businesses ADD COLUMN delivery_mode TEXT NOT NULL DEFAULT 'both'",
    "ALTER TABLE businesses ADD COLUMN delivery_fee_minor INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE businesses ADD COLUMN delivery_free_threshold_minor INTEGER",
    "ALTER TABLE businesses ADD COLUMN delivery_delay_label TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE businesses ADD COLUMN delivery_zones_text TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE businesses ADD COLUMN pickup_address_note TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE business_orders ADD COLUMN affiliate_ref TEXT",
    "ALTER TABLE business_orders ADD COLUMN affiliate_commission_minor INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE business_orders ADD COLUMN affiliate_payout_status TEXT NOT NULL DEFAULT 'none'",
    "ALTER TABLE business_orders ADD COLUMN affiliate_paid_at TEXT",
    "ALTER TABLE business_orders ADD COLUMN affiliate_paid_by TEXT",
    "ALTER TABLE business_orders ADD COLUMN affiliate_payout_tx_id TEXT",
    "ALTER TABLE business_orders ADD COLUMN selected_options_json TEXT NOT NULL DEFAULT '{}'",
    "ALTER TABLE business_events ADD COLUMN affiliate_ref TEXT",
    "ALTER TABLE business_events ADD COLUMN city TEXT",
    "ALTER TABLE business_events ADD COLUMN region TEXT",
    "ALTER TABLE business_events ADD COLUMN latitude REAL",
    "ALTER TABLE business_events ADD COLUMN longitude REAL",
    "ALTER TABLE business_products ADD COLUMN track_stock INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE business_products ADD COLUMN stock_qty INTEGER",
    "ALTER TABLE business_products ADD COLUMN auto_disable_stock_on_zero INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE business_products ADD COLUMN external_buy_url TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE business_products ADD COLUMN express_config_json TEXT NOT NULL DEFAULT '{}'",
    "ALTER TABLE business_orders ADD COLUMN fulfillment_mode TEXT NOT NULL DEFAULT 'delivery'",
    "ALTER TABLE business_orders ADD COLUMN payment_method TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE business_orders ADD COLUMN shipping_country TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE business_orders ADD COLUMN shipping_city TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE business_orders ADD COLUMN shipping_postal_code TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE business_orders ADD COLUMN shipping_address TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE business_orders ADD COLUMN items_json TEXT NOT NULL DEFAULT '[]'",
    "ALTER TABLE business_orders ADD COLUMN receipt_token TEXT",
  ];
  for (const sql of localCommerceCols) {
    try { db.exec(sql); } catch {}
  }
  try { db.exec("CREATE INDEX IF NOT EXISTS idx_businesses_client ON businesses(client_id)"); } catch {}
  try { db.exec("CREATE INDEX IF NOT EXISTS idx_business_orders_source_camp ON business_orders(source_campaign_id, status)"); } catch {}
  try { db.exec("CREATE INDEX IF NOT EXISTS idx_business_orders_aff_ref ON business_orders(affiliate_ref, status)"); } catch {}
  try { db.exec("CREATE INDEX IF NOT EXISTS idx_business_events_aff_ref ON business_events(affiliate_ref, created_at DESC)"); } catch {}
  try { db.exec("CREATE INDEX IF NOT EXISTS idx_business_events_biz_created ON business_events(business_id, created_at DESC)"); } catch {}

  // Ensure contact_messages tracks updated_at for true delta-pull Supabase sync
  try {
    db.exec("ALTER TABLE contact_messages ADD COLUMN updated_at TEXT");
    db.exec("UPDATE contact_messages SET updated_at = created_at WHERE updated_at IS NULL");
  } catch {}
  try { db.exec("CREATE INDEX IF NOT EXISTS idx_contact_messages_topic_updated ON contact_messages(topic, updated_at DESC)"); } catch {}
}




