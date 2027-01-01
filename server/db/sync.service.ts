import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PoolClient } from 'pg';
import { cleanupCorruptedDatabaseBackups, getDb, withTransaction } from './client.ts';
import { cleanupBackdropLocalCache } from '../modules/ai-studio/studioCustomBackdrops.service.ts';
import {
  formatFriendlyPgError,
  getPgPool,
  getPgStatusSnapshot,
  getPostgresDatabaseUrl,
  isPgCircuitBreakerError,
  isPgCircuitOpen,
  pgQuery,
  withPgClientRetry,
} from './postgres.ts';
import {
  invalidateDynamicConfigCache,
  invalidatePublicTrustCache,
  markDynamicConfigBootSynced,
  recordPushedTablesVersionFromPg,
} from './supabaseCache.service.ts';
import { ensureUserWallet } from '../modules/identity/auth.service.ts';
import { verifyLedgerIntegrity } from '../modules/finance/ledger.service.ts';
import {
  deleteLocalEphemeralBlob,
  getBackblazeStorageStatus,
  getCloudflareR2StorageStatus,
  getStorageRuntimeSettings,
  readLocalEphemeralBlob,
  resolveEffectiveUploadProvider,
  uploadBufferToActiveStorage,
} from '../modules/media/objectStorage.service.ts';

// All 127 enterprise tables in strict topological parent -> child order for PostgreSQL/Supabase sync
export const ALL_TABLES_ORDER: readonly string[] = [
  'schema_migrations',
  'system_settings',
  'worth_policy_versions',
  'countries_compliance',
  'pricing_rules',
  'advertiser_payment_methods',
  'publisher_tier_configs',
  'tips_and_tricks',
  'geo_locations',
  'brand_safety_rules',
  'users',
  'sessions',
  'otp_challenges',
  'consents',
  'oauth_accounts',
  'push_subscriptions',
  'webauthn_credentials',
  'webauthn_challenges',
  'notification_preferences',
  'notifications',
  'organizations',
  'organization_members',
  'agency_clients',
  'advertiser_profiles',
  'publisher_profiles',
  'publisher_channels',
  'reputation_history',
  'media_assets',
  'campaign_drafts',
  'campaigns',
  'campaign_ab_variants',
  'worth_campaign_profiles',
  'forecasts',
  'reservations',
  'worth_media_variants',
  'worth_watermark_registry',
  'worth_device_attestations',
  'worth_proof_sessions',
  'worth_challenges',
  'worth_proofs',
  'worth_proof_analysis',
  'worth_counter_observations',
  'worth_risk_signals',
  'worth_fraud_relations',
  'worth_evidence_scores',
  'worth_decisions',
  'worth_cases',
  'worth_audit_logs',
  'tiktok_connected_accounts',
  'tiktok_video_associations',
  'tiktok_metric_snapshots',
  'tiktok_fraud_signals',
  'tiktok_attribution_events',
  'youtube_action_protections',
  'tracking_links',
  'tracking_events',
  'conversion_postback_configs',
  'wallets',
  'ledger_transactions',
  'ledger_entries',
  'payments',
  'payouts',
  'invoices',
  'agency_invoices',
  'disputes',
  'fraud_alerts',
  'support_tickets',
  'contact_messages',
  'genuis_analytics_events',
  'faq_items',
  'seo_keywords_radar',
  'seo_competitors',
  'seo_daily_audits',
  'seo_bot_crawl_logs',
  'ga4_comparison_snapshots',
  'seo_google_trends',
  'referrals',
  'legal_forensic_incidents',
  'legal_user_dossiers',
  'community_profiles',
  'community_challenges',
  'community_challenge_claims',
  'community_rewards',
  'community_reward_redemptions',
  'community_certifications',
  'community_user_certifications',
  'webhook_events',
  'audit_logs',
  'ai_cache_logs',
  'translation_cache',
  'ai_studio_wallets',
  'ai_studio_jobs',
  'ai_studio_assets',
  'ai_studio_audio_tracks',
  'ai_studio_transactions',
  'ai_studio_templates',
  'ai_studio_custom_backdrops',
  'oauth_bridge_clients',
  'oauth_bridge_codes',
  'oauth_bridge_tokens',
  'bridge_checkout_intents',
  'bridge_webhook_deliveries',
  'bridge_autopilot_proposals',
  'bridge_sso_tickets',
  'platform_feature_flags',
  'canonical_assets',
  'asset_mappings',
  'asset_integration_events',
  'daily_traffic_rollups',
  'businesses',
  'business_products',
  'business_orders',
  'business_events',
  'campaign_creative_links',
  'websites',
  'web_placements',
  'web_campaigns',
  'web_deals',
  'web_ad_events',
  'web_revenue_policies',
  'web_placement_suggestions',
  'ad_seo_guard_alerts',
  'web_score_contestations',
  'sdk_apps',
  'sdk_app_events',
  'smart_links',
  'smart_link_events',
  'data_sync_runs',
];

// Heavy append-only telemetry / audit tables excluded from cold-start full downloads & routine background syncs
export const COLD_LOG_TABLES = new Set([
  'data_sync_runs',
  'genuis_analytics_events',
  'seo_bot_crawl_logs',
  'asset_integration_events',
  'business_events',
  'web_ad_events',
  'sdk_app_events',
  'smart_link_events',
  'translation_cache',
  'ai_cache_logs',
]);

export const HOT_CONFIG_TABLES = new Set([
  'system_settings',
  'platform_feature_flags',
  'countries_compliance',
  'pricing_rules',
  'advertiser_payment_methods',
  'publisher_tier_configs',
  'tips_and_tricks',
  'geo_locations',
  'brand_safety_rules',
  'faq_items',
  'worth_policy_versions',
]);

let initialPostgresRestoreCompleted = !Boolean(process.env.DATABASE_URL?.trim());
let bootRetryTimer: ReturnType<typeof setTimeout> | null = null;
let bootRetryAttempts = 0;
let pgSchemaVerifiedThisProcess = false;
let pgSchemaUrlChecked = '';

interface CachedPgTableCols {
  colNames: string[];
  integerCols: Set<string>;
}
const pgTableColumnCache = new Map<string, CachedPgTableCols>();

export function hasInitialPostgresRestoreCompleted(): boolean {
  if (!getPostgresDatabaseUrl()) return true;
  return initialPostgresRestoreCompleted;
}

const BOOLEAN_COLUMNS: Record<string, Set<string>> = {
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

export interface AggregateSyncSummary {
  geoLocationsUpdated: number;
  walletsEnsured: number;
  notificationPrefsEnsured: number;
  ledgerBalanced: boolean;
  publishersTotal: number;
  campaignsTotal: number;
  r2Backfilled?: number;
}

export async function backfillLocalMediaAssetsToCloudflareR2(): Promise<number> {
  const targetProvider = resolveEffectiveUploadProvider();
  if (!targetProvider) return 0;
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, owner_user_id, provider, public_id, secure_url, thumbnail_url, data_base64, mime_type, resource_type
       FROM media_assets
       WHERE COALESCE(storage_purged, 0) = 0
         AND ((data_base64 IS NOT NULL AND LENGTH(data_base64) > 0) OR provider = 'local_ephemeral')
       LIMIT 100`
    )
    .all() as Array<{
    id: string;
    owner_user_id: string;
    provider: string;
    public_id: string;
    secure_url: string;
    thumbnail_url: string | null;
    data_base64: string | null;
    mime_type: string;
    resource_type: string;
  }>;

  let migrated = 0;
  for (const row of rows) {
    try {
      let buf: Buffer | null = null;
      if (row.data_base64) {
        const clean = row.data_base64.includes(',') ? row.data_base64.split(',')[1] : row.data_base64;
        buf = Buffer.from(clean, 'base64');
      } else if (row.public_id) {
        buf = readLocalEphemeralBlob(row.public_id);
      }
      if (!buf || buf.byteLength === 0) continue;

      const key = row.public_id || `whatsads/users/${row.owner_user_id}/${row.id}`;
      const up = await uploadBufferToActiveStorage({
        key,
        buffer: buf,
        contentType: row.mime_type || 'application/octet-stream',
        preferredProvider: targetProvider,
      });
      if (up.uploaded) {
        const isPrivateKey =
          row.resource_type === 'document' ||
          key.toLowerCase().startsWith('whatsads/proofs/') ||
          key.toLowerCase().startsWith('whatsads/docs/') ||
          key.toLowerCase().startsWith('whatsads/private/') ||
          key.toLowerCase().startsWith('whatsads/kyc/');
        const nextUrl =
          (!isPrivateKey && up.publicUrl) ||
          (row.secure_url && !row.secure_url.startsWith('data:')
            ? row.secure_url
            : isPrivateKey
              ? `/api/v1/campaigns/media/asset/${row.id}`
              : `/api/v1/media/public/${row.id}`);
        const nextThumb =
          row.resource_type === 'image'
            ? nextUrl
            : row.thumbnail_url && !row.thumbnail_url.startsWith('data:')
              ? row.thumbnail_url
              : null;
        db.prepare(
          `UPDATE media_assets
           SET provider = ?,
               public_id = ?,
               secure_url = ?,
               thumbnail_url = ?,
               data_base64 = NULL
           WHERE id = ?`
        ).run(up.provider, key, nextUrl, nextThumb, row.id);
        deleteLocalEphemeralBlob(key);
        migrated += 1;
      }
    } catch {
      // Keep local cache intact if transient network error occurs
    }
  }
  return migrated;
}

export const backfillLocalMediaAssetsToActiveStorage = backfillLocalMediaAssetsToCloudflareR2;

export function syncReferenceAggregates(recordRun = true): AggregateSyncSummary {
  const db = getDb();
  const startedAt = new Date().toISOString();

  const summary = withTransaction((database) => {
    // 1. Recalculate real geo_locations publisher counts and audience sums from publisher_profiles
    const geoRows = database
      .prepare('SELECT id, country_code, level, name FROM geo_locations')
      .all() as Array<{ id: string; country_code: string; level: string; name: string }>;

    const updateGeo = database.prepare(
      'UPDATE geo_locations SET estimated_publishers = ?, estimated_audience = ? WHERE id = ?'
    );

    let geoLocationsUpdated = 0;
    for (const geo of geoRows) {
      let stats: { cnt: number; aud: number } = { cnt: 0, aud: 0 };
      if (geo.level === 'country') {
        stats = database
          .prepare(
            `SELECT COUNT(*) as cnt, COALESCE(SUM(declared_audience_size), 0) as aud
             FROM publisher_profiles WHERE UPPER(country_code) = UPPER(?)`
          )
          .get(geo.country_code) as { cnt: number; aud: number };
      } else if (geo.level === 'region') {
        stats = database
          .prepare(
            `SELECT COUNT(*) as cnt, COALESCE(SUM(declared_audience_size), 0) as aud
             FROM publisher_profiles
             WHERE UPPER(country_code) = UPPER(?) AND LOWER(COALESCE(region, '')) = LOWER(?)`
          )
          .get(geo.country_code, geo.name) as { cnt: number; aud: number };
      } else if (geo.level === 'city') {
        stats = database
          .prepare(
            `SELECT COUNT(*) as cnt, COALESCE(SUM(declared_audience_size), 0) as aud
             FROM publisher_profiles
             WHERE UPPER(country_code) = UPPER(?) AND LOWER(COALESCE(city, '')) = LOWER(?)`
          )
          .get(geo.country_code, geo.name) as { cnt: number; aud: number };
      } else if (geo.level === 'district') {
        stats = database
          .prepare(
            `SELECT COUNT(*) as cnt, COALESCE(SUM(declared_audience_size), 0) as aud
             FROM publisher_profiles
             WHERE UPPER(country_code) = UPPER(?) AND LOWER(COALESCE(district, '')) = LOWER(?)`
          )
          .get(geo.country_code, geo.name) as { cnt: number; aud: number };
      }
      updateGeo.run(Number(stats.cnt || 0), Number(stats.aud || 0), geo.id);
      geoLocationsUpdated += 1;
    }

    // 2. Ensure every real user has default notification_preferences & currency wallet
    const users = database
      .prepare('SELECT id, role, country_code FROM users')
      .all() as Array<{ id: string; role: string; country_code: string }>;

    const countryCurrencies = new Map<string, string>();
    const countries = database
      .prepare('SELECT country_code, currency FROM countries_compliance')
      .all() as Array<{ country_code: string; currency: string }>;
    for (const c of countries) {
      countryCurrencies.set(c.country_code.toUpperCase(), c.currency);
    }

    const now = new Date().toISOString();
    const insertPrefs = database.prepare(`
      INSERT OR IGNORE INTO notification_preferences (user_id, in_app, email, sms, web_push, marketing, updated_at)
      VALUES (?, 1, 1, 0, 0, 0, ?)
    `);

    let walletsEnsured = 0;
    let notificationPrefsEnsured = 0;
    for (const u of users) {
      const prefResult = insertPrefs.run(u.id, now);
      if (Number(prefResult.changes || 0) > 0) notificationPrefsEnsured += 1;

      if (u.role === 'publisher' || u.role === 'advertiser' || u.role === 'agency') {
        const cur = countryCurrencies.get((u.country_code || 'BJ').toUpperCase()) ?? 'XOF';
        const ownerType = u.role === 'publisher' ? 'publisher' : 'advertiser';
        const beforeWallet = database
          .prepare('SELECT id FROM wallets WHERE owner_type = ? AND owner_id = ? AND currency = ?')
          .get(ownerType, u.id, cur);
        if (!beforeWallet) {
          ensureUserWallet(ownerType, u.id, cur);
          walletsEnsured += 1;
        }
      }
    }

    const publishersTotal = (database.prepare('SELECT COUNT(*) as cnt FROM publisher_profiles').get() as { cnt: number }).cnt;
    const campaignsTotal = (database.prepare('SELECT COUNT(*) as cnt FROM campaigns').get() as { cnt: number }).cnt;

    return {
      geoLocationsUpdated,
      walletsEnsured,
      notificationPrefsEnsured,
      publishersTotal,
      campaignsTotal,
    };
  });

  const integrity = verifyLedgerIntegrity();
  const fullSummary: AggregateSyncSummary = {
    ...summary,
    ledgerBalanced: integrity.balanced,
  };

  if (recordRun) {
    const finishedAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO data_sync_runs (id, sync_type, target_engine, tables_synced, records_synced, status, details_json, started_at, finished_at)
      VALUES (?, 'reference_aggregates', 'sqlite', 4, ?, 'completed', ?, ?, ?)
    `).run(
      randomUUID(),
      fullSummary.geoLocationsUpdated + fullSummary.walletsEnsured + fullSummary.notificationPrefsEnsured,
      JSON.stringify(fullSummary),
      startedAt,
      finishedAt
    );
  }

  return fullSummary;
}

export function getDatabaseInventory() {
  const db = getDb();
  const tableRows = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC")
    .all() as Array<{ name: string }>;

  const tables = tableRows.map((row) => {
    const safeName = row.name.replace(/"/g, '""');
    const countRow = db.prepare(`SELECT COUNT(*) as cnt FROM "${safeName}"`).get() as { cnt: number };
    return {
      name: row.name,
      rowCount: Number(countRow.cnt || 0),
    };
  });

  const totalRows = tables.reduce((sum, t) => sum + t.rowCount, 0);
  const recentSyncRuns = db
    .prepare('SELECT * FROM data_sync_runs ORDER BY started_at DESC LIMIT 15')
    .all();

  const settingsMap = new Map<string, string>();
  const settingsRows = db
    .prepare(
      `SELECT key, value FROM system_settings
       WHERE key IN (
         'google_oauth_client_id', 'google_oauth_client_secret',
         'facebook_app_id', 'facebook_app_secret',
         'tiktok_client_key', 'tiktok_client_secret',
         'instagram_app_id', 'instagram_app_secret',
         'telegram_bot_token',
         'youtube_api_key', 'youtube_oauth_client_id', 'youtube_oauth_client_secret'
       )`
    )
    .all() as Array<{ key: string; value: string }>;
  for (const r of settingsRows) {
    if (r.value?.trim()) settingsMap.set(r.key, r.value.trim());
  }

  const hasGoogle = Boolean(
    (settingsMap.get('google_oauth_client_id') || process.env.GOOGLE_OAUTH_CLIENT_ID?.trim()) &&
      (settingsMap.get('google_oauth_client_secret') || process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim())
  );
  const hasFacebook = Boolean(
    (settingsMap.get('facebook_app_id') || process.env.FACEBOOK_APP_ID?.trim()) &&
      (settingsMap.get('facebook_app_secret') || process.env.FACEBOOK_APP_SECRET?.trim())
  );
  const hasTikTok = Boolean(
    (settingsMap.get('tiktok_client_key') || process.env.TIKTOK_CLIENT_KEY?.trim()) &&
      (settingsMap.get('tiktok_client_secret') || process.env.TIKTOK_CLIENT_SECRET?.trim())
  );
  const hasInstagram = Boolean(
    ((settingsMap.get('instagram_app_id') || process.env.INSTAGRAM_APP_ID?.trim()) &&
      (settingsMap.get('instagram_app_secret') || process.env.INSTAGRAM_APP_SECRET?.trim())) ||
      hasFacebook
  );
  const hasTelegram = Boolean(settingsMap.get('telegram_bot_token') || process.env.TELEGRAM_BOT_TOKEN?.trim());
  const hasYouTubeApi = Boolean(settingsMap.get('youtube_api_key') || process.env.YOUTUBE_API_KEY?.trim());
  const hasYouTubeOAuth = Boolean(
    ((settingsMap.get('youtube_oauth_client_id') || process.env.YOUTUBE_OAUTH_CLIENT_ID?.trim()) &&
      (settingsMap.get('youtube_oauth_client_secret') || process.env.YOUTUBE_OAUTH_CLIENT_SECRET?.trim())) ||
      hasGoogle
  );

  const storageSettings = getStorageRuntimeSettings();
  const b2Status = getBackblazeStorageStatus();
  const r2Status = getCloudflareR2StorageStatus();

  const pgStatus = getPgStatusSnapshot();
  const integrations = {
    databaseUrlConfigured: pgStatus.configured,
    databaseCircuitOpen: pgStatus.circuitOpen,
    databasePausedUntil: pgStatus.pausedUntil,
    databaseQuotaWarning: pgStatus.quotaOrDiskWarning,
    databaseLastError: pgStatus.lastError,
    supabaseUrlConfigured: Boolean(process.env.SUPABASE_URL?.trim()),
    supabaseServiceRoleConfigured: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
    backblazeConfigured: b2Status.configured,
    backblazeEnabled: storageSettings.b2Enabled,
    cloudflareConfigured: r2Status.configured,
    cloudflareEnabled: storageSettings.r2Enabled,
    activeStorageProvider: storageSettings.activeProvider,
    googleOAuthConfigured: hasGoogle,
    facebookOAuthConfigured: hasFacebook,
    tiktokOAuthConfigured: hasTikTok,
    instagramOAuthConfigured: hasInstagram,
    telegramBotConfigured: hasTelegram,
    youtubeApiConfigured: hasYouTubeApi,
    youtubeOAuthConfigured: hasYouTubeOAuth,
  };

  return {
    engine: 'sqlite_wal',
    totalTables: tables.length,
    expectedEnterpriseTables: ALL_TABLES_ORDER.length,
    totalRows,
    tables,
    recentSyncRuns,
    integrations,
  };
}

const TABLE_PRIMARY_KEY: Record<string, string> = {
  schema_migrations: 'version',
  system_settings: 'key',
  countries_compliance: 'country_code',
  notification_preferences: 'user_id',
  ai_cache_logs: 'prompt_hash',
  publisher_tier_configs: 'tier_key',
  worth_policy_versions: 'version_code',
  worth_campaign_profiles: 'campaign_id',
  community_profiles: 'user_id',
  webauthn_challenges: 'token',
  legal_user_dossiers: 'user_id',
  ai_studio_wallets: 'user_id',
  platform_feature_flags: 'flag_key',
  translation_cache: 'cache_key',
};

export function checkpointLocalDatabaseWal(): void {
  try {
    getDb().exec('PRAGMA wal_checkpoint(PASSIVE);');
  } catch {
    // non-blocking
  }
}

async function getCachedPgTableMeta(
  activeClient: PoolClient,
  tableName: string,
  localColNames: string[]
): Promise<CachedPgTableCols> {
  const cached = pgTableColumnCache.get(tableName);
  if (cached) {
    const localSet = new Set(localColNames);
    return {
      colNames: cached.colNames.filter((c) => localSet.has(c)),
      integerCols: cached.integerCols,
    };
  }

  const remoteColRes = await activeClient.query(
    `SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
    [tableName]
  );
  if (remoteColRes.rows.length === 0) {
    return { colNames: [], integerCols: new Set<string>() };
  }

  const remoteNames = remoteColRes.rows.map((r) => String(r.column_name));
  const integerCols = new Set(
    remoteColRes.rows
      .filter((r) => ['bigint', 'integer', 'smallint'].includes(String(r.data_type || '').toLowerCase()))
      .map((r) => String(r.column_name))
  );
  pgTableColumnCache.set(tableName, { colNames: remoteNames, integerCols });

  const localSet = new Set(localColNames);
  return {
    colNames: remoteNames.filter((c) => localSet.has(c)),
    integerCols,
  };
}

async function ensurePostgresSchemaOnce(activeClient: PoolClient, forceCheck = false): Promise<void> {
  const currentUrl = getPostgresDatabaseUrl();
  if (!forceCheck && pgSchemaVerifiedThisProcess && pgSchemaUrlChecked === currentUrl) {
    return;
  }

  const schemaPath = path.resolve(process.cwd(), 'server/db/postgresql.schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  await activeClient.query(schemaSql);
  await activeClient.query(`
    ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS auto_verified_at TIMESTAMPTZ;
    ALTER TABLE publisher_profiles ADD COLUMN IF NOT EXISTS verification_source TEXT NOT NULL DEFAULT 'manual';
    ALTER TABLE worth_proof_analysis ADD COLUMN IF NOT EXISTS manipulation_score INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE worth_proof_analysis ADD COLUMN IF NOT EXISTS tamper_verdict TEXT NOT NULL DEFAULT 'CLEAN';
    ALTER TABLE organizations ADD COLUMN IF NOT EXISTS city TEXT;
    ALTER TABLE organizations ADD COLUMN IF NOT EXISTS registration_number TEXT;
    ALTER TABLE organizations ADD COLUMN IF NOT EXISTS legal_rep_name TEXT;
    ALTER TABLE organizations ADD COLUMN IF NOT EXISTS website_url TEXT;
    ALTER TABLE organizations ADD COLUMN IF NOT EXISTS default_currency TEXT DEFAULT 'XOF';
    ALTER TABLE seo_keywords_radar ADD COLUMN IF NOT EXISTS monthly_search_volume INTEGER;
    ALTER TABLE seo_keywords_radar ADD COLUMN IF NOT EXISTS gsc_impressions_30d INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE seo_keywords_radar ADD COLUMN IF NOT EXISTS gsc_clicks_30d INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE seo_keywords_radar ADD COLUMN IF NOT EXISTS gsc_ctr DOUBLE PRECISION NOT NULL DEFAULT 0;
    ALTER TABLE seo_keywords_radar ADD COLUMN IF NOT EXISTS gsc_position DOUBLE PRECISION;
    ALTER TABLE seo_keywords_radar ADD COLUMN IF NOT EXISTS volume_source TEXT NOT NULL DEFAULT 'estimated';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS has_seen_onboarding INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS conversation_json TEXT;
    ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS role_context TEXT DEFAULT 'visitor';
    ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS is_live_chat INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS requires_human INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS assigned_agent_id TEXT;
    ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS unread_admin INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS unread_user INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE faq_items ADD COLUMN IF NOT EXISTS doc_type TEXT DEFAULT 'text';
    ALTER TABLE faq_items ADD COLUMN IF NOT EXISTS source_filename TEXT;
    ALTER TABLE faq_items ADD COLUMN IF NOT EXISTS file_url TEXT;
    ALTER TABLE faq_items ADD COLUMN IF NOT EXISTS extracted_tokens TEXT;
    ALTER TABLE reservations ADD COLUMN IF NOT EXISTS ugc_draft_status TEXT NOT NULL DEFAULT 'none';
    ALTER TABLE reservations ADD COLUMN IF NOT EXISTS ugc_draft_video_url TEXT;
    ALTER TABLE reservations ADD COLUMN IF NOT EXISTS ugc_draft_note TEXT;
    ALTER TABLE reservations ADD COLUMN IF NOT EXISTS ugc_draft_submitted_at TIMESTAMPTZ;
    ALTER TABLE reservations ADD COLUMN IF NOT EXISTS ugc_draft_reviewed_at TIMESTAMPTZ;
    ALTER TABLE reservations ADD COLUMN IF NOT EXISTS ugc_draft_auto_approve_at TIMESTAMPTZ;
    ALTER TABLE reservations ADD COLUMN IF NOT EXISTS tiktok_comment_code TEXT;
    ALTER TABLE reservations ADD COLUMN IF NOT EXISTS tiktok_comment_leads INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE legal_forensic_incidents ADD COLUMN IF NOT EXISTS group_key TEXT;
    ALTER TABLE legal_forensic_incidents ADD COLUMN IF NOT EXISTS occurrence_count INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE legal_forensic_incidents ADD COLUMN IF NOT EXISTS last_occurred_at TIMESTAMPTZ;
    ALTER TABLE legal_forensic_incidents ADD COLUMN IF NOT EXISTS replay_trail_json TEXT NOT NULL DEFAULT '[]';
    CREATE INDEX IF NOT EXISTS idx_legal_forensics_group ON legal_forensic_incidents(group_key);
    ALTER TABLE tracking_events ADD COLUMN IF NOT EXISTS device_sig_hash TEXT;
    CREATE INDEX IF NOT EXISTS idx_tracking_events_cgnat ON tracking_events(campaign_id, ip_hash, device_sig_hash, event_type, created_at);
    ALTER TABLE users ADD COLUMN IF NOT EXISTS advisor_memory_json TEXT DEFAULT '{}';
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
    CREATE INDEX IF NOT EXISTS idx_ai_studio_assets_expires ON ai_studio_assets(storage_purged, expires_at);
    ALTER TABLE ai_studio_audio_tracks ADD COLUMN IF NOT EXISTS track_type TEXT NOT NULL DEFAULT 'musique';
    ALTER TABLE ai_studio_audio_tracks ADD COLUMN IF NOT EXISTS genre TEXT;
    ALTER TABLE ai_studio_audio_tracks ADD COLUMN IF NOT EXISTS sector_tags_json TEXT NOT NULL DEFAULT '[]';
    ALTER TABLE ai_studio_audio_tracks ADD COLUMN IF NOT EXISTS source_engine TEXT NOT NULL DEFAULT 'polyphonic_studio';
    ALTER TABLE ai_studio_audio_tracks ADD COLUMN IF NOT EXISTS r2_key TEXT;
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
    ALTER TABLE ai_studio_audio_tracks ADD COLUMN IF NOT EXISTS lyrics_or_prompt TEXT;
    CREATE INDEX IF NOT EXISTS idx_ai_studio_audio_type ON ai_studio_audio_tracks(active, track_type, mood);
    ALTER TABLE ai_studio_templates ADD COLUMN IF NOT EXISTS offer_type TEXT NOT NULL DEFAULT 'product';
    ALTER TABLE ai_studio_templates ADD COLUMN IF NOT EXISTS backdrop_style TEXT NOT NULL DEFAULT 'emerald_brand';
    ALTER TABLE ai_studio_custom_backdrops ADD COLUMN IF NOT EXISTS catalog_layout TEXT;
    ALTER TABLE ai_studio_custom_backdrops ADD COLUMN IF NOT EXISTS scene_meta_json TEXT;
    ALTER TABLE ai_studio_wallets ADD COLUMN IF NOT EXISTS auto_renew BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE ai_studio_jobs ADD COLUMN IF NOT EXISTS progress_pct INTEGER NOT NULL DEFAULT 100;
    ALTER TABLE ai_studio_jobs ADD COLUMN IF NOT EXISTS stage_label TEXT;
    ALTER TABLE ai_studio_jobs ADD COLUMN IF NOT EXISTS result_json TEXT;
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
    ALTER TABLE businesses ADD COLUMN IF NOT EXISTS client_id TEXT;
    ALTER TABLE businesses ADD COLUMN IF NOT EXISTS affiliate_enabled INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE businesses ADD COLUMN IF NOT EXISTS affiliate_default_bps INTEGER NOT NULL DEFAULT 1000;
    ALTER TABLE businesses ADD COLUMN IF NOT EXISTS affiliate_payout_mode TEXT NOT NULL DEFAULT 'manual';
    ALTER TABLE businesses ADD COLUMN IF NOT EXISTS affiliate_attribution_days INTEGER NOT NULL DEFAULT 30;
    ALTER TABLE businesses ADD COLUMN IF NOT EXISTS affiliate_note TEXT NOT NULL DEFAULT '';
    ALTER TABLE businesses ADD COLUMN IF NOT EXISTS fallback_impressions_count INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE businesses ADD COLUMN IF NOT EXISTS delivery_mode TEXT NOT NULL DEFAULT 'both';
    ALTER TABLE businesses ADD COLUMN IF NOT EXISTS delivery_fee_minor BIGINT NOT NULL DEFAULT 0;
    ALTER TABLE businesses ADD COLUMN IF NOT EXISTS delivery_free_threshold_minor BIGINT;
    ALTER TABLE businesses ADD COLUMN IF NOT EXISTS delivery_delay_label TEXT NOT NULL DEFAULT '';
    ALTER TABLE businesses ADD COLUMN IF NOT EXISTS delivery_zones_text TEXT NOT NULL DEFAULT '';
    ALTER TABLE businesses ADD COLUMN IF NOT EXISTS pickup_address_note TEXT NOT NULL DEFAULT '';
    ALTER TABLE business_products ADD COLUMN IF NOT EXISTS affiliate_commission_bps INTEGER;
    ALTER TABLE business_products ADD COLUMN IF NOT EXISTS options_json TEXT NOT NULL DEFAULT '[]';
    ALTER TABLE business_products ADD COLUMN IF NOT EXISTS delivery_note TEXT NOT NULL DEFAULT '';
    ALTER TABLE business_orders ADD COLUMN IF NOT EXISTS affiliate_ref TEXT;
    ALTER TABLE business_orders ADD COLUMN IF NOT EXISTS affiliate_commission_minor BIGINT NOT NULL DEFAULT 0;
    ALTER TABLE business_orders ADD COLUMN IF NOT EXISTS affiliate_payout_status TEXT NOT NULL DEFAULT 'none';
    ALTER TABLE business_orders ADD COLUMN IF NOT EXISTS affiliate_paid_at TIMESTAMPTZ;
    ALTER TABLE business_orders ADD COLUMN IF NOT EXISTS affiliate_paid_by TEXT;
    ALTER TABLE business_orders ADD COLUMN IF NOT EXISTS affiliate_payout_tx_id TEXT;
    ALTER TABLE business_orders ADD COLUMN IF NOT EXISTS selected_options_json TEXT NOT NULL DEFAULT '{}';
    ALTER TABLE business_events ADD COLUMN IF NOT EXISTS affiliate_ref TEXT;
    ALTER TABLE business_events ADD COLUMN IF NOT EXISTS city TEXT;
    ALTER TABLE business_events ADD COLUMN IF NOT EXISTS region TEXT;
    ALTER TABLE business_events ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;
    ALTER TABLE business_events ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;
    CREATE INDEX IF NOT EXISTS idx_businesses_client ON businesses(client_id);
    CREATE INDEX IF NOT EXISTS idx_business_orders_source_camp ON business_orders(source_campaign_id, status);
    CREATE INDEX IF NOT EXISTS idx_business_orders_aff_ref ON business_orders(affiliate_ref, status);
    CREATE INDEX IF NOT EXISTS idx_business_events_aff_ref ON business_events(affiliate_ref, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_business_events_biz_created ON business_events(business_id, created_at DESC);
    ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    UPDATE contact_messages SET updated_at = created_at WHERE updated_at IS NULL;
    CREATE INDEX IF NOT EXISTS idx_contact_messages_topic_updated ON contact_messages(topic, updated_at DESC);
  `);
  await activeClient.query(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'pricing_rules' AND column_name = 'min_rate_minor' AND data_type <> 'double precision'
      ) THEN
        ALTER TABLE pricing_rules
          ALTER COLUMN min_rate_minor TYPE DOUBLE PRECISION USING min_rate_minor::DOUBLE PRECISION,
          ALTER COLUMN recommended_rate_minor TYPE DOUBLE PRECISION USING recommended_rate_minor::DOUBLE PRECISION,
          ALTER COLUMN max_rate_minor TYPE DOUBLE PRECISION USING max_rate_minor::DOUBLE PRECISION,
          ALTER COLUMN agency_price_minor TYPE DOUBLE PRECISION USING agency_price_minor::DOUBLE PRECISION;
      END IF;
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'campaigns' AND column_name = 'unit_price_minor' AND data_type <> 'double precision'
      ) THEN
        ALTER TABLE campaigns
          ALTER COLUMN unit_price_minor TYPE DOUBLE PRECISION USING unit_price_minor::DOUBLE PRECISION;
      END IF;
    END $$;
  `);

  pgSchemaVerifiedThisProcess = true;
  pgSchemaUrlChecked = currentUrl;
  pgTableColumnCache.clear();
}

async function upsertTableRowsToPostgres(
  activeClient: PoolClient,
  tableName: string,
  colNames: string[],
  integerColSet: Set<string>,
  rows: Array<Record<string, unknown>>
): Promise<number> {
  if (rows.length === 0 || colNames.length === 0) return 0;

  const safeName = tableName.replace(/"/g, '""');
  const boolCols = BOOLEAN_COLUMNS[tableName] ?? new Set<string>();
  const pkCol = TABLE_PRIMARY_KEY[tableName] ?? 'id';

  // Deduplicate by primary key within this sync batch so PostgreSQL ON CONFLICT DO UPDATE never hits the same target row twice in one statement
  let dedupedRows = rows;
  if (colNames.includes(pkCol)) {
    const byPk = new Map<string, Record<string, unknown>>();
    const withoutPk: Array<Record<string, unknown>> = [];
    for (const row of rows) {
      const pkVal = row[pkCol];
      if (pkVal === undefined || pkVal === null) {
        withoutPk.push(row);
      } else {
        byPk.set(String(pkVal), row);
      }
    }
    dedupedRows = [...byPk.values(), ...withoutPk];
  }

  const quotedCols = colNames.map((c) => `"${c}"`).join(', ');
  const nonPkCols = colNames.filter((c) => c !== pkCol && (pkCol === 'id' || c !== 'id'));
  const conflictClause =
    colNames.includes(pkCol) && nonPkCols.length > 0
      ? `ON CONFLICT ("${pkCol}") DO UPDATE SET ${nonPkCols.map((c) => `"${c}" = EXCLUDED."${c}"`).join(', ')}`
      : 'ON CONFLICT DO NOTHING';

  const chunkSize = Math.max(1, Math.min(120, Math.floor(1200 / Math.max(1, colNames.length))));
  let written = 0;

  for (let start = 0; start < dedupedRows.length; start += chunkSize) {
    const chunk = dedupedRows.slice(start, start + chunkSize);
    const batchValues: unknown[] = [];
    const valueTuples: string[] = [];

    for (const row of chunk) {
      const placeholders: string[] = [];
      for (const col of colNames) {
        const val = row[col];
        let normalized: unknown = val === undefined ? null : val;
        if (boolCols.has(col) && normalized !== null) {
          normalized = Number(normalized) === 1 || normalized === true;
        } else if (integerColSet.has(col) && normalized !== null) {
          const num = typeof normalized === 'number' ? normalized : Number(normalized);
          if (Number.isFinite(num)) {
            normalized = Math.round(num);
          }
        }
        batchValues.push(normalized);
        placeholders.push(`$${batchValues.length}`);
      }
      valueTuples.push(`(${placeholders.join(', ')})`);
    }

    const insertSql = `INSERT INTO "${safeName}" (${quotedCols}) VALUES ${valueTuples.join(', ')} ${conflictClause}`;
    await activeClient.query(insertSql, batchValues);
    written += chunk.length;
  }

  return written;
}

let activeSyncPromise: Promise<{
  sqliteSynced: boolean;
  postgresSynced: boolean;
  status: 'completed' | 'skipped' | 'failed';
  tablesSynced: number;
  recordsSynced: number;
  reason?: string;
  aggregates: AggregateSyncSummary;
}> | null = null;

let autoSyncTimer: ReturnType<typeof setTimeout> | null = null;
let fullOperationalSyncPending = false;
let resyncRequestedWhileActive = false;
const pendingDirtyTables = new Set<string>();
const pendingDirtyRowsByTable = new Map<string, Set<string>>();

type AppendLogTable =
  | 'genuis_analytics_events'
  | 'seo_bot_crawl_logs'
  | 'audit_logs'
  | 'legal_forensic_incidents'
  | 'smart_link_events'
  | 'sdk_app_events'
  | 'web_ad_events'
  | 'business_events'
  | 'asset_integration_events';
const pendingAppendRows: Array<{ table: AppendLogTable; row: Record<string, unknown> }> = [];
let appendFlushTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleBootRestoreRetry(): void {
  if (bootRetryTimer || initialPostgresRestoreCompleted || !getPostgresDatabaseUrl()) return;
  if (bootRetryAttempts >= 20) return;
  bootRetryAttempts += 1;
  const delayMs = isPgCircuitOpen() ? 65_000 : 15_000;
  bootRetryTimer = setTimeout(() => {
    bootRetryTimer = null;
    if (initialPostgresRestoreCompleted || !getPostgresDatabaseUrl()) return;
    if (isPgCircuitOpen()) {
      scheduleBootRestoreRetry();
      return;
    }
    void restoreDatabaseFromPostgresIfNeeded().then((res) => {
      if (res.connectionError) {
        scheduleBootRestoreRetry();
      } else if (res.restored) {
        console.log(`[WhatsAds DB] Récupération différée réussie : ${res.reason}`);
      }
    });
  }, delayMs);
  if (typeof bootRetryTimer.unref === 'function') {
    bootRetryTimer.unref();
  }
}

export function queueIncrementalPostgresRow(table: AppendLogTable, row: Record<string, unknown>): void {
  if (!getPgPool() || !row || !row.id) return;
  if (pendingAppendRows.length >= 250) {
    pendingAppendRows.shift();
  }
  pendingAppendRows.push({ table, row });

  if (pendingAppendRows.length >= 25) {
    if (appendFlushTimer) {
      clearTimeout(appendFlushTimer);
      appendFlushTimer = null;
    }
    void flushIncrementalPostgresRows();
    return;
  }

  if (!appendFlushTimer) {
    appendFlushTimer = setTimeout(() => {
      appendFlushTimer = null;
      void flushIncrementalPostgresRows();
    }, 4000);
    if (typeof appendFlushTimer.unref === 'function') {
      appendFlushTimer.unref();
    }
  }
}

export async function flushIncrementalPostgresRows(): Promise<void> {
  if (!getPgPool() || pendingAppendRows.length === 0) return;
  if (!hasInitialPostgresRestoreCompleted()) return;

  const batch = pendingAppendRows.splice(0, pendingAppendRows.length);
  const byTable = new Map<AppendLogTable, Array<Record<string, unknown>>>();
  for (const item of batch) {
    const arr = byTable.get(item.table) || [];
    arr.push(item.row);
    byTable.set(item.table, arr);
  }

  try {
    await withPgClientRetry(async (activeClient) => {
      await ensurePostgresSchemaOnce(activeClient);
      for (const [tableName, rawRows] of byTable.entries()) {
        if (rawRows.length === 0) continue;
        // Deduplicate by id within the same batch (keep latest update) so ON CONFLICT DO UPDATE never hits the same row twice
        const byId = new Map<string, Record<string, unknown>>();
        for (const r of rawRows) {
          byId.set(String(r.id), r);
        }
        const rows = Array.from(byId.values());
        const sampleKeys = Object.keys(rows[0]);
        const meta = await getCachedPgTableMeta(activeClient, tableName, sampleKeys);
        if (meta.colNames.length === 0) continue;

        const boolCols = BOOLEAN_COLUMNS[tableName] ?? new Set<string>();
        const quotedCols = meta.colNames.map((c) => `"${c}"`).join(', ');
        const values: unknown[] = [];
        const tuples: string[] = [];
        for (const r of rows) {
          const placeholders: string[] = [];
          for (const col of meta.colNames) {
            let v: unknown = r[col] === undefined ? null : r[col];
            if (boolCols.has(col) && v !== null) {
              v = Number(v) === 1 || v === true;
            } else if (meta.integerCols.has(col) && v !== null) {
              const num = Number(v);
              if (Number.isFinite(num)) v = Math.round(num);
            }
            values.push(v);
            placeholders.push(`$${values.length}`);
          }
          tuples.push(`(${placeholders.join(', ')})`);
        }
        const conflictSql =
          tableName === 'legal_forensic_incidents'
            ? `ON CONFLICT ("id") DO UPDATE SET
                 "occurrence_count" = COALESCE(EXCLUDED."occurrence_count", "legal_forensic_incidents"."occurrence_count"),
                 "last_occurred_at" = COALESCE(EXCLUDED."last_occurred_at", "legal_forensic_incidents"."last_occurred_at"),
                 "replay_trail_json" = COALESCE(EXCLUDED."replay_trail_json", "legal_forensic_incidents"."replay_trail_json"),
                 "evidence_sha256" = EXCLUDED."evidence_sha256"`
            : tableName === 'asset_integration_events'
              ? `ON CONFLICT ("id") DO UPDATE SET
                   "delivery_status" = EXCLUDED."delivery_status",
                   "attempts" = EXCLUDED."attempts",
                   "last_error" = EXCLUDED."last_error",
                   "delivered_at" = EXCLUDED."delivered_at"`
              : `ON CONFLICT DO NOTHING`;
        try {
          await activeClient.query(
            `INSERT INTO "${tableName}" (${quotedCols}) VALUES ${tuples.join(', ')} ${conflictSql}`,
            values
          );
        } catch (tblErr) {
          console.warn(
            `[WhatsAds PG] Incremental append skipped for ${tableName}:`,
            tblErr instanceof Error ? tblErr.message : tblErr
          );
        }
      }
    }, 2);
  } catch (err) {
    console.warn('[WhatsAds PG] Incremental log append skipped:', err instanceof Error ? err.message : err);
  }
}

export async function syncDatabaseToPostgres(options?: {
  includeColdTables?: boolean;
  forceSchemaCheck?: boolean;
}): Promise<{
  sqliteSynced: boolean;
  postgresSynced: boolean;
  status: 'completed' | 'skipped' | 'failed';
  tablesSynced: number;
  recordsSynced: number;
  reason?: string;
  aggregates: AggregateSyncSummary;
}> {
  if (activeSyncPromise) {
    resyncRequestedWhileActive = true;
    return activeSyncPromise;
  }
  activeSyncPromise = runSyncDatabaseToPostgres(options);
  try {
    return await activeSyncPromise;
  } finally {
    activeSyncPromise = null;
    if (resyncRequestedWhileActive) {
      resyncRequestedWhileActive = false;
      if (fullOperationalSyncPending || pendingDirtyTables.size > 0) {
        schedulePostgresAutoSync(250, fullOperationalSyncPending ? undefined : Array.from(pendingDirtyTables));
      }
    }
  }
}

export function schedulePostgresTablesSync(tables: string[], delayMs = 450): void {
  if (!getPostgresDatabaseUrl()) return;
  if (!hasInitialPostgresRestoreCompleted()) return;

  for (const t of tables) {
    const clean = String(t || '').trim();
    if (SAFE_SYNC_TABLES.has(clean) && !COLD_LOG_TABLES.has(clean)) {
      pendingDirtyTables.add(clean);
    }
  }
  if (pendingDirtyTables.size === 0 && !fullOperationalSyncPending) return;

  if (activeSyncPromise) {
    resyncRequestedWhileActive = true;
  }
  if (autoSyncTimer) {
    clearTimeout(autoSyncTimer);
  }
  autoSyncTimer = setTimeout(() => {
    autoSyncTimer = null;
    void runScheduledSyncBatch();
  }, delayMs);
  if (typeof autoSyncTimer.unref === 'function') {
    autoSyncTimer.unref();
  }
}

function stripInlineJobThumbnailDataUrls(raw: unknown): unknown {
  if (typeof raw !== 'string' || !raw.includes('data:image/')) return raw;
  return raw.replace(/"thumbnailPreviewDataUrl":"data:image\/[^"]*"/g, '"thumbnailPreviewDataUrl":null');
}

function stripBloatColumnsForPostgres(
  tableName: string,
  orig: Record<string, unknown>,
  zeroBase64InSupabase: boolean
): Record<string, unknown> {
  const row: Record<string, unknown> = { ...orig };
  if (tableName === 'ai_studio_assets') {
    row.preview_data_base64 = null;
    row.clean_data_base64 = null;
    row.thumbnail_preview_base64 = null;
  } else if (tableName === 'ai_studio_jobs') {
    row.result_json = stripInlineJobThumbnailDataUrls(row.result_json);
  } else if (tableName === 'ai_studio_audio_tracks' || tableName === 'ai_studio_custom_backdrops') {
    row.data_base64 = null;
  } else if (tableName === 'tracking_links') {
    row.qr_data_url = null;
  } else if (tableName === 'media_assets') {
    if (
      zeroBase64InSupabase ||
      row.provider === 'backblaze_b2' ||
      row.provider === 'cloudflare_r2' ||
      row.provider === 'local_ephemeral'
    ) {
      row.data_base64 = null;
    }
    if (typeof row.thumbnail_url === 'string' && row.thumbnail_url.startsWith('data:') && row.thumbnail_url.length > 4096) {
      row.thumbnail_url = row.resource_type === 'image' ? row.secure_url : null;
    }
  }
  return row;
}

/**
 * Queues ONLY the modified primary-key row IDs for incremental upsert to Supabase Postgres
 * instead of reading & upserting entire tables (cuts Supabase egress & IOPS by 95%+).
 */
export function schedulePostgresRowSync(tableName: string, rowId: string, delayMs = 2_000): void {
  if (!getPostgresDatabaseUrl()) return;
  if (!hasInitialPostgresRestoreCompleted()) return;
  const cleanTable = String(tableName || '').trim();
  const cleanRowId = String(rowId || '').trim();
  if (!cleanTable || !cleanRowId || !SAFE_SYNC_TABLES.has(cleanTable)) return;

  let set = pendingDirtyRowsByTable.get(cleanTable);
  if (!set) {
    set = new Set<string>();
    pendingDirtyRowsByTable.set(cleanTable, set);
  }
  set.add(cleanRowId);

  // Guard unbounded growth on hot tables by collapsing oversized non-cold batches cleanly
  if (set.size > 120) {
    if (!COLD_LOG_TABLES.has(cleanTable)) {
      pendingDirtyTables.add(cleanTable);
      pendingDirtyRowsByTable.delete(cleanTable);
    } else {
      const oldest = set.values().next().value;
      if (oldest) set.delete(oldest);
    }
  }

  if (activeSyncPromise) {
    resyncRequestedWhileActive = true;
  }
  if (autoSyncTimer) {
    clearTimeout(autoSyncTimer);
  }
  autoSyncTimer = setTimeout(() => {
    autoSyncTimer = null;
    void runScheduledSyncBatch();
  }, delayMs);
  if (typeof autoSyncTimer.unref === 'function') {
    autoSyncTimer.unref();
  }
}

async function syncDirtyRowsToPostgresNow(
  dirtyMap: Map<string, string[]>,
  timeoutMs = 5000
): Promise<boolean> {
  checkpointLocalDatabaseWal();
  if (!getPgPool()) return true;
  if (!hasInitialPostgresRestoreCompleted()) return false;
  if (dirtyMap.size === 0) return true;

  const db = getDb();
  const zeroBase64InSupabase = getStorageRuntimeSettings().zeroBase64InSupabase;
  const syncedTables: string[] = [];

  try {
    await withPgClientRetry(async (activeClient) => {
      await ensurePostgresSchemaOnce(activeClient);
      await activeClient.query('BEGIN');
      try {
        await activeClient.query("SET LOCAL lock_timeout = '2500ms'");
        await activeClient.query(`SET LOCAL statement_timeout = '${Math.max(3000, timeoutMs)}ms'`);

        for (const [tableName, ids] of dirtyMap.entries()) {
          if (!SAFE_SYNC_TABLES.has(tableName) || ids.length === 0) continue;
          await waitForPendingRemoteDeletes(tableName);
          const safeName = tableName.replace(/"/g, '""');
          const pkCol = (TABLE_PRIMARY_KEY[tableName] ?? 'id').replace(/"/g, '""');
          const cols = db.prepare(`PRAGMA table_info("${safeName}")`).all() as Array<{ name: string }>;
          if (cols.length === 0) continue;

          const meta = await getCachedPgTableMeta(
            activeClient,
            tableName,
            cols.map((c) => c.name)
          );
          if (meta.colNames.length === 0) continue;

          const uniqueIds = Array.from(new Set(ids));
          const placeholders = uniqueIds.map(() => '?').join(', ');
          const rawRows = db
            .prepare(`SELECT * FROM "${safeName}" WHERE "${pkCol}" IN (${placeholders})`)
            .all(...uniqueIds) as Array<Record<string, unknown>>;
          if (rawRows.length === 0) continue;

          const rows = rawRows.map((orig) => stripBloatColumnsForPostgres(tableName, orig, zeroBase64InSupabase));

          // Preserve safe email/phone ID reconciliation for users single-row sync
          if (tableName === 'users') {
            const emails = Array.from(new Set(rows.map((r) => String(r.email || '').toLowerCase()).filter(Boolean)));
            const phones = Array.from(new Set(rows.map((r) => String(r.phone || '').trim()).filter(Boolean)));
            if (emails.length > 0 || phones.length > 0) {
              const existing = await activeClient.query(
                'SELECT id, LOWER(email) AS email, phone FROM users WHERE LOWER(email) = ANY($1::text[]) OR phone = ANY($2::text[])',
                [emails, phones]
              );
              const emailToId = new Map<string, string>();
              const phoneToId = new Map<string, string>();
              for (const r of existing.rows) {
                if (r.email) emailToId.set(String(r.email), String(r.id));
                if (r.phone) phoneToId.set(String(r.phone), String(r.id));
              }
              for (const row of rows) {
                const emailKey = String(row.email || '').toLowerCase();
                const phoneKey = row.phone ? String(row.phone) : '';
                const matchedId = emailToId.get(emailKey) || (phoneKey ? phoneToId.get(phoneKey) : undefined);
                if (matchedId && matchedId !== String(row.id)) {
                  row.id = matchedId;
                }
                if (phoneKey) {
                  const owner = phoneToId.get(phoneKey);
                  if (owner && owner !== String(row.id)) row.phone = null;
                }
              }
            }
          }

          await upsertTableRowsToPostgres(activeClient, tableName, meta.colNames, meta.integerCols, rows);
          syncedTables.push(tableName);
        }

        await activeClient.query('COMMIT');
      } catch (err) {
        await activeClient.query('ROLLBACK').catch(() => {});
        throw err;
      }
    }, 2);

    if (syncedTables.length > 0) {
      await recordPushedTablesVersionFromPg(syncedTables).catch(() => {
        invalidateDynamicConfigCache(syncedTables);
      });
    }
    return true;
  } catch (err) {
    console.warn(
      `Incremental dirty-row Postgres sync deferred (${Array.from(dirtyMap.keys()).join(', ')}):`,
      err instanceof Error ? err.message : err
    );
    for (const [tableName, ids] of dirtyMap.entries()) {
      for (const id of ids) schedulePostgresRowSync(tableName, id, 1500);
    }
    return false;
  }
}

export async function syncSinglePostgresRowNow(
  tableName: string,
  rowId: string,
  timeoutMs = 4500
): Promise<boolean> {
  if (!getPgPool()) return true;
  const map = new Map<string, string[]>([[tableName, [rowId]]]);
  return syncDirtyRowsToPostgresNow(map, timeoutMs);
}

export function schedulePostgresAutoSync(delayMs = 450, tables?: string[]): void {
  if (!getPostgresDatabaseUrl()) return;
  if (!hasInitialPostgresRestoreCompleted()) return;

  if (tables && tables.length > 0) {
    schedulePostgresTablesSync(tables, delayMs);
    return;
  }

  fullOperationalSyncPending = true;
  if (activeSyncPromise) {
    resyncRequestedWhileActive = true;
  }
  if (autoSyncTimer) {
    clearTimeout(autoSyncTimer);
  }
  autoSyncTimer = setTimeout(() => {
    autoSyncTimer = null;
    void runScheduledSyncBatch();
  }, delayMs);
  if (typeof autoSyncTimer.unref === 'function') {
    autoSyncTimer.unref();
  }
}

async function runScheduledSyncBatch(): Promise<void> {
  if (!getPostgresDatabaseUrl() || !hasInitialPostgresRestoreCompleted()) return;
  if (activeSyncPromise) {
    resyncRequestedWhileActive = true;
    return;
  }

  if (fullOperationalSyncPending) {
    fullOperationalSyncPending = false;
    pendingDirtyTables.clear();
    pendingDirtyRowsByTable.clear();
    try {
      await syncDatabaseToPostgres({ includeColdTables: false });
    } catch (err) {
      console.warn('Auto PostgreSQL/Supabase sync warning:', err instanceof Error ? err.message : err);
    }
  } else {
    if (pendingDirtyTables.size > 0) {
      const queued = Array.from(pendingDirtyTables);
      pendingDirtyTables.clear();
      for (const t of queued) pendingDirtyRowsByTable.delete(t);
      const ordered = ALL_TABLES_ORDER.filter((t) => queued.includes(t));
      if (ordered.length > 0) {
        try {
          await syncTablesToPostgresNow(ordered, 6000);
        } catch (err) {
          console.warn('Dirty-table PostgreSQL sync warning:', err instanceof Error ? err.message : err);
        }
      }
    }

    if (pendingDirtyRowsByTable.size > 0) {
      const rowBatch = new Map<string, string[]>();
      for (const [t, set] of pendingDirtyRowsByTable.entries()) {
        if (set.size > 0) rowBatch.set(t, Array.from(set));
      }
      pendingDirtyRowsByTable.clear();
      if (rowBatch.size > 0) {
        await syncDirtyRowsToPostgresNow(rowBatch, 6000);
      }
    }
  }

  if (
    fullOperationalSyncPending ||
    pendingDirtyTables.size > 0 ||
    pendingDirtyRowsByTable.size > 0 ||
    resyncRequestedWhileActive
  ) {
    resyncRequestedWhileActive = false;
    if (fullOperationalSyncPending) {
      schedulePostgresAutoSync(1500);
    } else if (pendingDirtyTables.size > 0) {
      schedulePostgresAutoSync(1000, Array.from(pendingDirtyTables));
    } else {
      autoSyncTimer = setTimeout(() => {
        autoSyncTimer = null;
        void runScheduledSyncBatch();
      }, 1000);
      if (typeof autoSyncTimer.unref === 'function') autoSyncTimer.unref();
    }
  }
}

export async function syncTablesToPostgresNow(tableNames: string[], timeoutMs = 4500): Promise<boolean> {
  checkpointLocalDatabaseWal();
  if (!getPgPool()) return true;
  if (!hasInitialPostgresRestoreCompleted()) return false;

  const targetSet = new Set(tableNames.map((t) => String(t || '').trim()).filter((t) => SAFE_SYNC_TABLES.has(t)));
  const targetTables = ALL_TABLES_ORDER.filter((t) => targetSet.has(t));
  if (targetTables.length === 0) return true;

  if (activeSyncPromise) {
    await Promise.race([
      activeSyncPromise.catch(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, Math.min(2500, timeoutMs))),
    ]);
  }

  const db = getDb();

  try {
    let fallbackNeeded = false;
    await withPgClientRetry(async (activeClient) => {
      await ensurePostgresSchemaOnce(activeClient);
      await activeClient.query('BEGIN');
      try {
        await activeClient.query("SET LOCAL lock_timeout = '2500ms'");
        await activeClient.query(`SET LOCAL statement_timeout = '${Math.max(3000, timeoutMs)}ms'`);

        const result = await reconcileAndUpsertTablesToPostgres(activeClient, db, targetTables);
        if (result.missingRemoteTable) {
          await activeClient.query('ROLLBACK');
          fallbackNeeded = true;
          return;
        }
        await activeClient.query('COMMIT');
      } catch (err) {
        await activeClient.query('ROLLBACK').catch(() => {});
        throw err;
      }
    }, 2);

    if (fallbackNeeded) {
      pgSchemaVerifiedThisProcess = false;
      pgTableColumnCache.clear();
      schedulePostgresTablesSync(targetTables, 100);
      return false;
    }

    await recordPushedTablesVersionFromPg(targetTables).catch(() => {
      invalidateDynamicConfigCache(targetTables);
    });
    invalidatePublicTrustCache();
    return true;
  } catch (err) {
    console.warn(
      `Immediate PostgreSQL config sync deferred (${targetTables.join(', ')}):`,
      err instanceof Error ? err.message : err
    );
    schedulePostgresTablesSync(targetTables, 300);
    return false;
  }
}

export async function flushPostgresSyncNow(): Promise<void> {
  checkpointLocalDatabaseWal();
  if (!getPostgresDatabaseUrl()) return;
  if (autoSyncTimer) {
    clearTimeout(autoSyncTimer);
    autoSyncTimer = null;
  }
  if (appendFlushTimer) {
    clearTimeout(appendFlushTimer);
    appendFlushTimer = null;
  }
  if (activeSyncPromise) {
    await activeSyncPromise.catch(() => {});
  }
  await flushIncrementalPostgresRows().catch(() => {});
  if (!hasInitialPostgresRestoreCompleted()) return;

  if (fullOperationalSyncPending || resyncRequestedWhileActive) {
    fullOperationalSyncPending = false;
    resyncRequestedWhileActive = false;
    pendingDirtyTables.clear();
    pendingDirtyRowsByTable.clear();
    await syncDatabaseToPostgres({ includeColdTables: false }).catch(() => {});
  } else {
    if (pendingDirtyTables.size > 0) {
      const queued = Array.from(pendingDirtyTables);
      pendingDirtyTables.clear();
      for (const t of queued) pendingDirtyRowsByTable.delete(t);
      const ordered = ALL_TABLES_ORDER.filter((t) => queued.includes(t));
      if (ordered.length > 0) {
        await syncTablesToPostgresNow(ordered, 6000).catch(() => {});
      }
    }
    if (pendingDirtyRowsByTable.size > 0) {
      const rowBatch = new Map<string, string[]>();
      for (const [t, set] of pendingDirtyRowsByTable.entries()) {
        if (set.size > 0) rowBatch.set(t, Array.from(set));
      }
      pendingDirtyRowsByTable.clear();
      if (rowBatch.size > 0) {
        await syncDirtyRowsToPostgresNow(rowBatch, 6000).catch(() => {});
      }
    }
  }
}

export async function restoreDatabaseFromPostgresIfNeeded(options?: {
  shouldAbortDestructiveReset?: () => boolean;
}): Promise<{
  restored: boolean;
  tablesRestored: number;
  recordsRestored: number;
  reason: string;
  connectionError?: boolean;
}> {
  if (!getPgPool()) {
    initialPostgresRestoreCompleted = true;
    return { restored: false, tablesRestored: 0, recordsRestored: 0, reason: 'DATABASE_URL non configurée.' };
  }
  if (isPgCircuitOpen()) {
    initialPostgresRestoreCompleted = false;
    scheduleBootRestoreRetry();
    return {
      restored: false,
      tablesRestored: 0,
      recordsRestored: 0,
      reason: 'Connexion Supabase temporairement en pause — cache local actif.',
      connectionError: true,
    };
  }

  const db = getDb();
  const startedAt = new Date().toISOString();

  try {
    const result = await withPgClientRetry(async (activeClient) => {
      const tblCheck = await activeClient.query(
        `SELECT COUNT(*) as cnt FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'users'`
      );
      if (Number(tblCheck.rows[0]?.cnt || 0) === 0) {
        return {
          restored: false,
          tablesRestored: 0,
          recordsRestored: 0,
          reason: 'Schéma PostgreSQL distant pas encore initialisé.',
        };
      }

      const remoteCounts = await activeClient.query(`
        SELECT
          (SELECT COUNT(*) FROM users WHERE LOWER(email) NOT LIKE '%@whatsads.test') as real_users,
          (SELECT COUNT(*) FROM campaigns) as campaigns,
          (SELECT COUNT(*) FROM payments) as payments,
          (SELECT COUNT(*) FROM ledger_transactions) as ledger_tx,
          (SELECT COUNT(*) FROM publisher_profiles) as publishers,
          (SELECT COUNT(*) FROM system_settings WHERE key = 'admin_customized_setting_keys' OR key LIKE 'site_%' OR key LIKE 'smtp_%' OR key LIKE 'seo_%' OR key LIKE 'role_caps_%' OR key LIKE 'killswitch_%') as custom_settings,
          (SELECT COUNT(*) FROM faq_items) as faq_items,
          (SELECT COUNT(*) FROM tips_and_tricks) as tips_count,
          (SELECT COUNT(*) FROM pricing_rules) as pricing_rules_count
      `);
      const rc = remoteCounts.rows[0] || {};
      const remoteRealUsers = Number(rc.real_users || 0);
      const remoteCampaigns = Number(rc.campaigns || 0);
      const remotePayments = Number(rc.payments || 0);
      const remoteLedgerTx = Number(rc.ledger_tx || 0);
      const remotePublishers = Number(rc.publishers || 0);
      const remoteCustomSettings = Number(rc.custom_settings || 0);
      const remoteFaqs = Number(rc.faq_items || 0);
      const remoteTips = Number(rc.tips_count || 0);
      const remotePricingRules = Number(rc.pricing_rules_count || 0);

      if (
        remoteRealUsers === 0 &&
        remoteCampaigns === 0 &&
        remotePayments === 0 &&
        remoteLedgerTx === 0 &&
        remotePublishers === 0 &&
        remoteCustomSettings === 0 &&
        remoteFaqs === 0 &&
        remoteTips === 0 &&
        remotePricingRules === 0
      ) {
        return {
          restored: false,
          tablesRestored: 0,
          recordsRestored: 0,
          reason: 'Aucune donnée utilisateur ou réglage admin distant à restaurer.',
        };
      }

      // Preserve only brand-new local keys that do not yet exist on Supabase; Supabase always wins on all shared keys
      const localSettingsSnapshot = db
        .prepare('SELECT key, value, updated_at FROM system_settings')
        .all() as Array<{ key: string; value: string; updated_at: string }>;

      let tablesRestored = 0;
      let recordsRestored = 0;

      const remoteTablesRes = await activeClient.query(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`
      );
      const remoteTableSet = new Set(remoteTablesRes.rows.map((r) => String(r.table_name)));

      // Exclude heavy cold append-only telemetry tables from startup restore to protect Supabase egress
      const restoreTables = ALL_TABLES_ORDER.filter(
        (t) => t !== 'schema_migrations' && !COLD_LOG_TABLES.has(t) && remoteTableSet.has(t)
      );

      db.exec('PRAGMA foreign_keys = OFF;');
      try {
        const abortReset = Boolean(options?.shouldAbortDestructiveReset?.());
        if (!abortReset) {
          withTransaction((database) => {
            for (const t of [...restoreTables].reverse()) {
              const safe = t.replace(/"/g, '""');
              const exists = database
                .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
                .get(t);
              if (exists) {
                database.prepare(`DELETE FROM "${safe}"`).run();
              }
            }
          });
        } else {
          console.log('[WhatsAds DB] Fenêtre de démarrage expirée : restauration Supabase en fusion non-destructive.');
        }

        for (const tableName of restoreTables) {
          const safeName = tableName.replace(/"/g, '""');
          const localCols = db.prepare(`PRAGMA table_info("${safeName}")`).all() as Array<{ name: string }>;
          if (localCols.length === 0) continue;
          const localColSet = new Set(localCols.map((c) => c.name));

          const meta = await getCachedPgTableMeta(
            activeClient,
            tableName,
            localCols.map((c) => c.name)
          );
          if (meta.colNames.length === 0) continue;

          // Never pull object-storage binary fallbacks, QR data URLs, or heavy AI Studio binary blobs over Postgres egress
          const selectColsSql = meta.colNames
            .map((c) => {
              if (tableName === 'media_assets' && c === 'data_base64') {
                return `NULL AS "data_base64"`;
              }
              if (
                tableName === 'ai_studio_assets' &&
                (c === 'preview_data_base64' ||
                  c === 'clean_data_base64' ||
                  c === 'thumbnail_preview_base64')
              ) {
                return `NULL AS "${c}"`;
              }
              if (tableName === 'ai_studio_jobs' && c === 'result_json') {
                return `CASE WHEN "result_json" LIKE '%"data:image/%' THEN regexp_replace("result_json", '"thumbnailPreviewDataUrl":"data:image/[^"]*"', '"thumbnailPreviewDataUrl":null', 'g') ELSE "result_json" END AS "result_json"`;
              }
              if ((tableName === 'ai_studio_audio_tracks' || tableName === 'ai_studio_custom_backdrops') && c === 'data_base64') {
                return `NULL AS "data_base64"`;
              }
              if (tableName === 'tracking_links' && c === 'qr_data_url') {
                return `NULL AS "qr_data_url"`;
              }
              return `"${c}"`;
            })
            .join(', ');

          const remoteRes = await activeClient.query(`SELECT ${selectColsSql} FROM "${safeName}"`);
          if (remoteRes.rows.length === 0) continue;

          const sharedCols = meta.colNames.filter((k) => localColSet.has(k));
          if (sharedCols.length === 0) continue;

          const boolCols = BOOLEAN_COLUMNS[tableName] ?? new Set<string>();
          const insertSql = `INSERT OR REPLACE INTO "${safeName}" (${sharedCols.map((c) => `"${c}"`).join(', ')}) VALUES (${sharedCols.map(() => '?').join(', ')})`;

          withTransaction((database) => {
            const stmt = database.prepare(insertSql);
            for (const row of remoteRes.rows) {
              const vals = sharedCols.map((col) => {
                const v = row[col];
                if (v === undefined || v === null) return null;
                if (boolCols.has(col)) return v === true || Number(v) === 1 ? 1 : 0;
                if (v instanceof Date) return v.toISOString();
                if (typeof v === 'bigint') return Number(v);
                if (typeof v === 'object') return JSON.stringify(v);
                return v as string | number;
              });
              stmt.run(...vals);
              recordsRestored += 1;
            }
          });
          tablesRestored += 1;
        }

        // Only restore missing migration keys from local snapshot without ever overwriting Supabase values
        if (localSettingsSnapshot.length > 0) {
          withTransaction((database) => {
            const currentRows = database
              .prepare('SELECT key, value FROM system_settings')
              .all() as Array<{ key: string; value: string }>;
            const currentMap = new Map(currentRows.map((r) => [r.key, r.value]));
            const insertMissingStmt = database.prepare(`
              INSERT OR IGNORE INTO system_settings (key, value, updated_at)
              VALUES (?, ?, ?)
            `);
            for (const localRow of localSettingsSnapshot) {
              if (!currentMap.has(localRow.key)) {
                insertMissingStmt.run(localRow.key, localRow.value, localRow.updated_at);
              }
            }
          });
        }

        const finishedAt = new Date().toISOString();
        db.prepare(`
          INSERT INTO data_sync_runs (id, sync_type, target_engine, tables_synced, records_synced, status, details_json, started_at, finished_at)
          VALUES (?, 'postgres_restore', 'sqlite_wal', ?, ?, 'completed', ?, ?, ?)
        `).run(
          randomUUID(),
          tablesRestored,
          recordsRestored,
          JSON.stringify({ source: 'postgresql_supabase', tablesRestored, recordsRestored, skippedColdTables: true }),
          startedAt,
          finishedAt
        );
      } finally {
        db.exec('PRAGMA foreign_keys = ON;');
      }

      return {
        restored: true,
        tablesRestored,
        recordsRestored,
        reason: `Restauration PostgreSQL → SQLite réussie (${tablesRestored} tables, ${recordsRestored} lignes).`,
      };
    }, 3);

    initialPostgresRestoreCompleted = true;
    markDynamicConfigBootSynced();
    invalidatePublicTrustCache();
    return result;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erreur restauration PostgreSQL.';
    if (!isPgCircuitBreakerError(err)) {
      console.warn('Startup PostgreSQL restore skipped:', msg);
    }
    initialPostgresRestoreCompleted = false;
    scheduleBootRestoreRetry();
    return { restored: false, tablesRestored: 0, recordsRestored: 0, reason: msg, connectionError: true };
  }
}

const SAFE_SYNC_TABLES = new Set(ALL_TABLES_ORDER);

const inFlightRemoteDeletes = new Map<string, Set<Promise<void>>>();

async function waitForPendingRemoteDeletes(tableName: string): Promise<void> {
  const pending = inFlightRemoteDeletes.get(tableName);
  if (!pending || pending.size === 0) return;
  await Promise.allSettled(Array.from(pending));
}

export async function deleteRemotePostgresRow(tableName: string, rowId: string): Promise<void> {
  if (!getPgPool() || !SAFE_SYNC_TABLES.has(tableName) || !rowId) return;
  const task = (async () => {
    try {
      const pkCol = TABLE_PRIMARY_KEY[tableName] ?? 'id';
      await pgQuery(`DELETE FROM "${tableName}" WHERE "${pkCol}" = $1`, [rowId]);
      invalidateDynamicConfigCache([tableName]);
      await recordPushedTablesVersionFromPg([tableName]).catch(() => {});
    } catch (err) {
      console.warn(`Remote DELETE sync skipped (${tableName}/${rowId}):`, err instanceof Error ? err.message : err);
    }
  })();
  let bucket = inFlightRemoteDeletes.get(tableName);
  if (!bucket) {
    bucket = new Set();
    inFlightRemoteDeletes.set(tableName, bucket);
  }
  bucket.add(task);
  try {
    await task;
  } finally {
    bucket.delete(task);
    if (bucket.size === 0) inFlightRemoteDeletes.delete(tableName);
  }
}

export async function deleteRemoteAutomatedTestArtifacts(): Promise<void> {
  if (!getPgPool()) return;
  try {
    await withPgClientRetry(async (activeClient) => {
      await activeClient.query('BEGIN');
      try {
        const usersRes = await activeClient.query(`
          SELECT id FROM users
          WHERE id NOT IN ('tmp_test_adv_user', 'tmp_test_pub_user', 'tmp_test_agy_user', 'tmp_test_adm_user', 'super_admin_asthedio')
            AND (
              LOWER(email) LIKE '%@whatsads.local'
              OR LOWER(email) LIKE '%@test.local'
              OR LOWER(email) LIKE '%@example.com'
              OR LOWER(email) LIKE '%@whatsads.test'
              OR id = 'test-heavy-doc-user'
            )
        `);
        const userIds = usersRes.rows.map((r) => String(r.id));
        const pubsRes = await activeClient.query(
          `SELECT id FROM publisher_profiles
           WHERE id != 'tmp_test_pub_prof'
             AND (
               public_name LIKE 'Editeur pub_mix_%'
               OR public_name LIKE 'Editeur pub_rej_%'
               OR public_name LIKE 'Editeur pub_prop%'
               OR public_name LIKE 'Ring Pub %'
               OR user_id = ANY($1::text[])
             )`,
          [userIds]
        );
        const pubIds = pubsRes.rows.map((r) => String(r.id));

        const campsRes = await activeClient.query(
          `SELECT id FROM campaigns WHERE advertiser_user_id = ANY($1::text[])`,
          [userIds]
        );
        const campIds = campsRes.rows.map((r) => String(r.id));

        const walletRes = await activeClient.query(
          `SELECT id FROM wallets WHERE owner_id = ANY($1::text[])`,
          [userIds]
        );
        const walletIds = walletRes.rows.map((r) => String(r.id));

        if (walletIds.length > 0 || campIds.length > 0) {
          const txRes = await activeClient.query(
            `SELECT DISTINCT transaction_id FROM ledger_entries WHERE wallet_id = ANY($1::text[])
             UNION
             SELECT id FROM ledger_transactions WHERE reference_id = ANY($2::text[])`,
            [walletIds, campIds]
          );
          const txIds = txRes.rows.map((r) => String(r.transaction_id || r.id)).filter(Boolean);
          if (txIds.length > 0) {
            await activeClient.query(`DELETE FROM ledger_entries WHERE transaction_id = ANY($1::text[])`, [txIds]);
            await activeClient.query(`DELETE FROM ledger_transactions WHERE id = ANY($1::text[])`, [txIds]);
          }
        }

        if (campIds.length > 0 || pubIds.length > 0) {
          await activeClient.query(
            `DELETE FROM worth_cases WHERE campaign_id = ANY($1::text[]) OR publisher_id = ANY($2::text[])`,
            [campIds, pubIds]
          );
          await activeClient.query(
            `DELETE FROM worth_decisions WHERE proof_id IN (SELECT id FROM worth_proofs WHERE campaign_id = ANY($1::text[]) OR publisher_id = ANY($2::text[]))`,
            [campIds, pubIds]
          );
          await activeClient.query(
            `DELETE FROM worth_evidence_scores WHERE proof_id IN (SELECT id FROM worth_proofs WHERE campaign_id = ANY($1::text[]) OR publisher_id = ANY($2::text[]))`,
            [campIds, pubIds]
          );
          await activeClient.query(
            `DELETE FROM worth_risk_signals WHERE campaign_id = ANY($1::text[]) OR publisher_id = ANY($2::text[])`,
            [campIds, pubIds]
          );
          await activeClient.query(
            `DELETE FROM worth_counter_observations WHERE campaign_id = ANY($1::text[]) OR publisher_id = ANY($2::text[])`,
            [campIds, pubIds]
          );
          await activeClient.query(
            `DELETE FROM worth_proof_analysis WHERE proof_id IN (SELECT id FROM worth_proofs WHERE campaign_id = ANY($1::text[]) OR publisher_id = ANY($2::text[]))`,
            [campIds, pubIds]
          );
          await activeClient.query(
            `DELETE FROM worth_proofs WHERE campaign_id = ANY($1::text[]) OR publisher_id = ANY($2::text[])`,
            [campIds, pubIds]
          );
          await activeClient.query(
            `DELETE FROM worth_challenges WHERE publisher_id = ANY($1::text[])`,
            [pubIds]
          );
          await activeClient.query(
            `DELETE FROM worth_proof_sessions WHERE campaign_id = ANY($1::text[]) OR publisher_id = ANY($2::text[])`,
            [campIds, pubIds]
          );
          await activeClient.query(
            `DELETE FROM worth_watermark_registry WHERE campaign_id = ANY($1::text[]) OR publisher_id = ANY($2::text[])`,
            [campIds, pubIds]
          );
          await activeClient.query(
            `DELETE FROM worth_media_variants WHERE campaign_id = ANY($1::text[]) OR publisher_id = ANY($2::text[])`,
            [campIds, pubIds]
          );
          await activeClient.query(
            `DELETE FROM tracking_events WHERE campaign_id = ANY($1::text[]) OR publisher_id = ANY($2::text[])`,
            [campIds, pubIds]
          );
          await activeClient.query(
            `DELETE FROM tracking_links WHERE campaign_id = ANY($1::text[]) OR publisher_id = ANY($2::text[])`,
            [campIds, pubIds]
          );
          await activeClient.query(
            `DELETE FROM reservations WHERE campaign_id = ANY($1::text[]) OR publisher_id = ANY($2::text[])`,
            [campIds, pubIds]
          );
        }
        if (campIds.length > 0) {
          await activeClient.query(`DELETE FROM worth_campaign_profiles WHERE campaign_id = ANY($1::text[])`, [campIds]);
          await activeClient.query(`DELETE FROM disputes WHERE campaign_id = ANY($1::text[])`, [campIds]);
          await activeClient.query(`DELETE FROM invoices WHERE campaign_id = ANY($1::text[])`, [campIds]);
          await activeClient.query(`DELETE FROM forecasts WHERE campaign_id = ANY($1::text[])`, [campIds]);
          await activeClient.query(`DELETE FROM legal_forensic_incidents WHERE campaign_id = ANY($1::text[])`, [campIds]);
          await activeClient.query(`DELETE FROM fraud_alerts WHERE campaign_id = ANY($1::text[])`, [campIds]);
          await activeClient.query(`DELETE FROM campaigns WHERE id = ANY($1::text[])`, [campIds]);
        }
        if (walletIds.length > 0) {
          await activeClient.query(`DELETE FROM wallets WHERE id = ANY($1::text[])`, [walletIds]);
        }
        if (pubIds.length > 0) {
          await activeClient.query(`DELETE FROM payouts WHERE publisher_id = ANY($1::text[])`, [pubIds]);
          await activeClient.query(`DELETE FROM reputation_history WHERE publisher_id = ANY($1::text[])`, [pubIds]);
          await activeClient.query(`DELETE FROM publisher_channels WHERE publisher_id = ANY($1::text[])`, [pubIds]);
          await activeClient.query(`DELETE FROM publisher_profiles WHERE id = ANY($1::text[])`, [pubIds]);
        }
        if (userIds.length > 0) {
          await activeClient.query(`DELETE FROM payouts WHERE user_id = ANY($1::text[])`, [userIds]);
          await activeClient.query(`DELETE FROM payments WHERE user_id = ANY($1::text[])`, [userIds]);
          await activeClient.query(`DELETE FROM disputes WHERE opened_by_user_id = ANY($1::text[])`, [userIds]);
          await activeClient.query(`DELETE FROM advertiser_profiles WHERE user_id = ANY($1::text[])`, [userIds]);
          await activeClient.query(`DELETE FROM organization_members WHERE user_id = ANY($1::text[])`, [userIds]);
          await activeClient.query(`DELETE FROM organizations WHERE owner_user_id = ANY($1::text[])`, [userIds]);
          await activeClient.query(`DELETE FROM media_assets WHERE owner_user_id = ANY($1::text[])`, [userIds]);
          await activeClient.query(`DELETE FROM notifications WHERE user_id = ANY($1::text[])`, [userIds]);
          await activeClient.query(`DELETE FROM notification_preferences WHERE user_id = ANY($1::text[])`, [userIds]);
          await activeClient.query(`DELETE FROM support_tickets WHERE user_id = ANY($1::text[])`, [userIds]);
          await activeClient.query(`DELETE FROM referrals WHERE referrer_user_id = ANY($1::text[]) OR referred_user_id = ANY($1::text[])`, [userIds]);
          await activeClient.query(`DELETE FROM audit_logs WHERE actor_user_id = ANY($1::text[])`, [userIds]);
          await activeClient.query(`DELETE FROM worth_audit_logs WHERE actor_user_id = ANY($1::text[])`, [userIds]);
          await activeClient.query(`DELETE FROM legal_forensic_incidents WHERE user_id = ANY($1::text[])`, [userIds]);
          await activeClient.query(`DELETE FROM users WHERE id = ANY($1::text[])`, [userIds]);
        }
        await activeClient.query('COMMIT');
      } catch (err) {
        await activeClient.query('ROLLBACK').catch(() => {});
        throw err;
      }
    }, 2);
  } catch (err) {
    console.warn('Remote automated test artifacts cleanup skipped:', err instanceof Error ? err.message : err);
  }
}

export async function deleteRemoteTestAccounts(): Promise<void> {
  if (!getPgPool()) return;
  try {
    await withPgClientRetry(async (activeClient) => {
      await activeClient.query('BEGIN');
      try {
        await activeClient.query(`DELETE FROM wallets WHERE owner_id LIKE 'tmp_test_%'`);
        await activeClient.query(`DELETE FROM users WHERE id LIKE 'tmp_test_%' OR LOWER(email) LIKE '%@whatsads.test'`);
        await activeClient.query('COMMIT');
      } catch (err) {
        await activeClient.query('ROLLBACK').catch(() => {});
        throw err;
      }
    }, 2);
  } catch (err) {
    console.warn('Remote test accounts cleanup skipped:', err instanceof Error ? err.message : err);
  }
}

async function reconcileAndUpsertTablesToPostgres(
  activeClient: PoolClient,
  db: ReturnType<typeof getDb>,
  targetTables: readonly string[]
): Promise<{ tablesSynced: number; recordsSynced: number; missingRemoteTable?: boolean }> {
  let tablesSynced = 0;
  let recordsSynced = 0;

  const userIdRemap = new Map<string, string>();
  const publisherIdRemap = new Map<string, string>();
  const walletIdRemap = new Map<string, string>();
  const trackingLinkIdRemap = new Map<string, string>();
  const trackingEventIdRemap = new Map<string, string>();
  const ledgerTxIdRemap = new Map<string, string>();
  const agencyClientIdRemap = new Map<string, string>();
  const businessIdRemap = new Map<string, string>();
  const canonicalAssetIdRemap = new Map<string, string>();
  const websiteIdRemap = new Map<string, string>();
  const webPlacementIdRemap = new Map<string, string>();
  const sdkAppIdRemap = new Map<string, string>();
  const smartLinkIdRemap = new Map<string, string>();
  const tiktokConnectedAccountIdRemap = new Map<string, string>();
  const tiktokVideoAssociationIdRemap = new Map<string, string>();
  const worthChallengeIdRemap = new Map<string, string>();
  const communityChallengeIdRemap = new Map<string, string>();
  const communityRewardIdRemap = new Map<string, string>();
  const communityCertificationIdRemap = new Map<string, string>();

  const remapVal = (map: Map<string, string>, val: unknown): unknown => {
    if (val === null || val === undefined) return val;
    const key = String(val);
    return map.get(key) ?? val;
  };

  const USER_FK_COLS = new Set([
    'user_id',
    'owner_user_id',
    'advertiser_user_id',
    'publisher_user_id',
    'referrer_user_id',
    'referred_user_id',
    'opened_by_user_id',
    'resolved_by',
    'actor_user_id',
    'created_by',
    'decided_by',
    'judged_by',
    'updated_by',
    'affiliate_paid_by',
    'approved_by',
    'first_approved_by',
    'second_approved_by',
    'agency_user_id',
  ]);

  for (const tableName of targetTables) {
    await waitForPendingRemoteDeletes(tableName);
    const safeName = tableName.replace(/"/g, '""');
    const cols = db.prepare(`PRAGMA table_info("${safeName}")`).all() as Array<{ name: string }>;
    if (cols.length === 0) continue;

    const meta = await getCachedPgTableMeta(
      activeClient,
      tableName,
      cols.map((c) => c.name)
    );
    if (meta.colNames.length === 0) {
      return { tablesSynced, recordsSynced, missingRemoteTable: true };
    }

    const rawRows = db.prepare(`SELECT * FROM "${safeName}"`).all() as Array<Record<string, unknown>>;
    tablesSynced += 1;

    if (rawRows.length === 0) continue;

    const zeroBase64InSupabase = getStorageRuntimeSettings().zeroBase64InSupabase;
    const rows = rawRows.map((orig) => {
      // Zero-Bloat & Zero-Egress Protection: never store binary blobs, thumbnails, inline job data URLs, or regenerable QR data URLs inside Supabase Postgres
      const row: Record<string, unknown> = stripBloatColumnsForPostgres(tableName, orig, zeroBase64InSupabase);
      for (const col of meta.colNames) {
        if (USER_FK_COLS.has(col)) {
          row[col] = remapVal(userIdRemap, row[col]);
        } else if (col === 'publisher_id') {
          row[col] = remapVal(publisherIdRemap, row[col]);
        } else if (col === 'wallet_id') {
          row[col] = remapVal(walletIdRemap, row[col]);
        } else if (col === 'tracking_link_id') {
          row[col] = remapVal(trackingLinkIdRemap, row[col]);
        } else if (col === 'tracking_event_id') {
          row[col] = remapVal(trackingEventIdRemap, row[col]);
        } else if (col === 'transaction_id' && tableName === 'ledger_entries') {
          row[col] = remapVal(ledgerTxIdRemap, row[col]);
        } else if (
          col === 'client_id' &&
          (tableName === 'campaigns' ||
            tableName === 'businesses' ||
            tableName === 'web_campaigns' ||
            tableName === 'agency_invoices')
        ) {
          row[col] = remapVal(agencyClientIdRemap, row[col]);
        } else if (col === 'authorized_client_id' && tableName === 'tiktok_connected_accounts') {
          row[col] = remapVal(agencyClientIdRemap, row[col]);
        } else if (col === 'business_id') {
          row[col] = remapVal(businessIdRemap, row[col]);
        } else if (col === 'canonical_asset_id') {
          row[col] = remapVal(canonicalAssetIdRemap, row[col]);
        } else if (col === 'website_id') {
          row[col] = remapVal(websiteIdRemap, row[col]);
        } else if (col === 'placement_id' && tableName === 'web_deals') {
          row[col] = remapVal(webPlacementIdRemap, row[col]);
        } else if (col === 'app_id' && tableName === 'sdk_app_events') {
          row[col] = remapVal(sdkAppIdRemap, row[col]);
        } else if (col === 'smart_link_id' && tableName === 'smart_link_events') {
          row[col] = remapVal(smartLinkIdRemap, row[col]);
        } else if (
          col === 'connected_account_id' &&
          (tableName === 'tiktok_video_associations' || tableName === 'tiktok_metric_snapshots')
        ) {
          row[col] = remapVal(tiktokConnectedAccountIdRemap, row[col]);
        } else if (
          col === 'association_id' &&
          (tableName === 'tiktok_metric_snapshots' ||
            tableName === 'tiktok_fraud_signals' ||
            tableName === 'tiktok_attribution_events')
        ) {
          row[col] = remapVal(tiktokVideoAssociationIdRemap, row[col]);
        } else if (col === 'challenge_id' && tableName === 'worth_proofs') {
          row[col] = remapVal(worthChallengeIdRemap, row[col]);
        } else if (col === 'challenge_id' && tableName === 'community_challenge_claims') {
          row[col] = remapVal(communityChallengeIdRemap, row[col]);
        } else if (col === 'reward_id' && tableName === 'community_reward_redemptions') {
          row[col] = remapVal(communityRewardIdRemap, row[col]);
        } else if (col === 'certification_id' && tableName === 'community_user_certifications') {
          row[col] = remapVal(communityCertificationIdRemap, row[col]);
        }
      }
      if (tableName === 'wallets' && row.owner_type !== 'platform') {
        row.owner_id = remapVal(userIdRemap, row.owner_id);
      }
      return row;
    });

    const uniqStrings = (arr: unknown[]): string[] =>
      Array.from(new Set(arr.map((v) => String(v || '').trim()).filter(Boolean)));

    if (tableName === 'users') {
      const emails = uniqStrings(rows.map((r) => String(r.email || '').toLowerCase()));
      const phones = uniqStrings(rows.map((r) => r.phone));
      const existing =
        emails.length > 0 || phones.length > 0
          ? await activeClient.query(
              'SELECT id, LOWER(email) AS email, phone FROM users WHERE LOWER(email) = ANY($1::text[]) OR phone = ANY($2::text[])',
              [emails, phones]
            )
          : { rows: [] };
      const emailToId = new Map<string, string>();
      const phoneToId = new Map<string, string>();
      for (const r of existing.rows) {
        if (r.email) emailToId.set(String(r.email), String(r.id));
        if (r.phone) phoneToId.set(String(r.phone), String(r.id));
      }
      for (const row of rows) {
        const emailKey = String(row.email || '').toLowerCase();
        const phoneKey = row.phone ? String(row.phone) : '';
        const matchedId = emailToId.get(emailKey) || (phoneKey ? phoneToId.get(phoneKey) : undefined);
        if (matchedId && matchedId !== String(row.id)) {
          userIdRemap.set(String(row.id), matchedId);
          row.id = matchedId;
        }
        if (phoneKey) {
          const existingPhoneOwner = phoneToId.get(phoneKey);
          if (existingPhoneOwner && existingPhoneOwner !== String(row.id)) {
            row.phone = null;
          }
        }
      }
    } else if (tableName === 'sessions') {
      const keys = uniqStrings(rows.map((r) => r.token_hash));
      const existing =
        keys.length > 0
          ? await activeClient.query('SELECT id, token_hash FROM sessions WHERE token_hash = ANY($1::text[])', [keys])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [String(r.token_hash), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.token_hash || ''));
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'organization_members') {
      const orgIds = uniqStrings(rows.map((r) => r.organization_id));
      const existing =
        orgIds.length > 0
          ? await activeClient.query('SELECT id, organization_id, user_id FROM organization_members WHERE organization_id = ANY($1::text[])', [orgIds])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [`${r.organization_id}|${r.user_id}`, String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(`${row.organization_id}|${row.user_id}`);
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'agency_clients') {
      const tokens = uniqStrings(rows.map((r) => r.share_token));
      const existing =
        tokens.length > 0
          ? await activeClient.query('SELECT id, share_token FROM agency_clients WHERE share_token = ANY($1::text[])', [tokens])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [String(r.share_token), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.share_token || ''));
        if (matchedId && matchedId !== String(row.id)) {
          agencyClientIdRemap.set(String(row.id), matchedId);
          row.id = matchedId;
        }
      }
    } else if (tableName === 'advertiser_profiles') {
      const userIds = uniqStrings(rows.map((r) => r.user_id));
      const existing =
        userIds.length > 0
          ? await activeClient.query('SELECT id, user_id FROM advertiser_profiles WHERE user_id = ANY($1::text[])', [userIds])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [String(r.user_id), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.user_id || ''));
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'publisher_profiles') {
      const userIds = uniqStrings(rows.map((r) => r.user_id));
      const existing =
        userIds.length > 0
          ? await activeClient.query('SELECT id, user_id FROM publisher_profiles WHERE user_id = ANY($1::text[])', [userIds])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [String(r.user_id), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.user_id || ''));
        if (matchedId && matchedId !== String(row.id)) {
          publisherIdRemap.set(String(row.id), matchedId);
          row.id = matchedId;
        }
      }
    } else if (tableName === 'wallets') {
      const ownerIds = uniqStrings(rows.map((r) => r.owner_id));
      const existing =
        ownerIds.length > 0
          ? await activeClient.query('SELECT id, owner_type, owner_id, currency FROM wallets WHERE owner_id = ANY($1::text[])', [ownerIds])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [`${r.owner_type}|${r.owner_id}|${r.currency}`, String(r.id)]));
      for (const row of rows) {
        const key = `${row.owner_type}|${row.owner_id}|${row.currency}`;
        const matchedId = map.get(key);
        if (matchedId && matchedId !== String(row.id)) {
          walletIdRemap.set(String(row.id), matchedId);
          row.id = matchedId;
        }
      }
    } else if (tableName === 'tracking_links') {
      const codes = uniqStrings(rows.map((r) => r.code));
      const existing =
        codes.length > 0
          ? await activeClient.query('SELECT id, code FROM tracking_links WHERE code = ANY($1::text[])', [codes])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [String(r.code), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.code || ''));
        if (matchedId && matchedId !== String(row.id)) {
          trackingLinkIdRemap.set(String(row.id), matchedId);
          row.id = matchedId;
        }
      }
    } else if (tableName === 'tracking_events') {
      const keys = uniqStrings(rows.map((r) => r.idempotency_key));
      const existing =
        keys.length > 0
          ? await activeClient.query('SELECT id, idempotency_key FROM tracking_events WHERE idempotency_key = ANY($1::text[])', [keys])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [String(r.idempotency_key), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.idempotency_key || ''));
        if (matchedId && matchedId !== String(row.id)) {
          trackingEventIdRemap.set(String(row.id), matchedId);
          row.id = matchedId;
        }
      }
    } else if (tableName === 'ledger_transactions') {
      const keys = uniqStrings(rows.map((r) => r.idempotency_key));
      const existing =
        keys.length > 0
          ? await activeClient.query('SELECT id, idempotency_key FROM ledger_transactions WHERE idempotency_key = ANY($1::text[])', [keys])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [String(r.idempotency_key), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.idempotency_key || ''));
        if (matchedId && matchedId !== String(row.id)) {
          ledgerTxIdRemap.set(String(row.id), matchedId);
          row.id = matchedId;
        }
      }
    } else if (tableName === 'payments') {
      const keys = uniqStrings(rows.map((r) => r.idempotency_key));
      const existing =
        keys.length > 0
          ? await activeClient.query('SELECT id, idempotency_key FROM payments WHERE idempotency_key = ANY($1::text[])', [keys])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [String(r.idempotency_key), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.idempotency_key || ''));
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'referrals') {
      const ids = uniqStrings(rows.map((r) => r.referred_user_id));
      const existing =
        ids.length > 0
          ? await activeClient.query('SELECT id, referred_user_id FROM referrals WHERE referred_user_id = ANY($1::text[])', [ids])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [String(r.referred_user_id), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.referred_user_id || ''));
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'oauth_accounts') {
      const keys = uniqStrings(rows.map((r) => r.provider_user_id));
      const existing =
        keys.length > 0
          ? await activeClient.query('SELECT id, provider, provider_user_id FROM oauth_accounts WHERE provider_user_id = ANY($1::text[])', [keys])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [`${r.provider}|${r.provider_user_id}`, String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(`${row.provider}|${row.provider_user_id}`);
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'invoices') {
      const nums = uniqStrings(rows.map((r) => r.invoice_number));
      const existing =
        nums.length > 0
          ? await activeClient.query('SELECT id, invoice_number FROM invoices WHERE invoice_number = ANY($1::text[])', [nums])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [String(r.invoice_number), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.invoice_number || ''));
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'advertiser_payment_methods') {
      const codes = uniqStrings(rows.map((r) => r.code));
      const existing =
        codes.length > 0
          ? await activeClient.query('SELECT id, code FROM advertiser_payment_methods WHERE code = ANY($1::text[])', [codes])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [String(r.code), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.code || ''));
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'tiktok_connected_accounts') {
      const existing = await activeClient.query('SELECT id, user_id, tiktok_open_id, owner_role FROM tiktok_connected_accounts');
      const map = new Map(existing.rows.map((r) => [`${r.user_id}|${r.tiktok_open_id}|${r.owner_role}`, String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(`${row.user_id}|${row.tiktok_open_id}|${row.owner_role}`);
        if (matchedId && matchedId !== String(row.id)) {
          tiktokConnectedAccountIdRemap.set(String(row.id), matchedId);
          row.id = matchedId;
        }
      }
    } else if (tableName === 'tiktok_video_associations') {
      const existing = await activeClient.query('SELECT id, campaign_id, publisher_id, tiktok_video_id FROM tiktok_video_associations');
      const map = new Map(existing.rows.map((r) => [`${r.campaign_id}|${r.publisher_id}|${r.tiktok_video_id}`, String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(`${row.campaign_id}|${row.publisher_id}|${row.tiktok_video_id}`);
        if (matchedId && matchedId !== String(row.id)) {
          tiktokVideoAssociationIdRemap.set(String(row.id), matchedId);
          row.id = matchedId;
        }
      }
    } else if (tableName === 'worth_policy_versions') {
      const existing = await activeClient.query('SELECT id, version_code FROM worth_policy_versions');
      const map = new Map(existing.rows.map((r) => [String(r.version_code), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.version_code || ''));
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'worth_campaign_profiles') {
      const existing = await activeClient.query('SELECT id, campaign_id FROM worth_campaign_profiles');
      const map = new Map(existing.rows.map((r) => [String(r.campaign_id), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.campaign_id || ''));
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'worth_watermark_registry') {
      const existing = await activeClient.query('SELECT id, watermark_code FROM worth_watermark_registry');
      const map = new Map(existing.rows.map((r) => [String(r.watermark_code), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.watermark_code || ''));
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'worth_challenges') {
      const existing = await activeClient.query('SELECT id, challenge_code FROM worth_challenges');
      const map = new Map(existing.rows.map((r) => [String(r.challenge_code), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.challenge_code || ''));
        if (matchedId && matchedId !== String(row.id)) {
          worthChallengeIdRemap.set(String(row.id), matchedId);
          row.id = matchedId;
        }
      }
    } else if (tableName === 'worth_proof_analysis') {
      const existing = await activeClient.query('SELECT id, proof_id FROM worth_proof_analysis');
      const map = new Map(existing.rows.map((r) => [String(r.proof_id), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.proof_id || ''));
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'worth_evidence_scores') {
      const existing = await activeClient.query('SELECT id, proof_id FROM worth_evidence_scores');
      const map = new Map(existing.rows.map((r) => [String(r.proof_id), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.proof_id || ''));
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'worth_decisions') {
      const existing = await activeClient.query('SELECT id, proof_id FROM worth_decisions');
      const map = new Map(existing.rows.map((r) => [String(r.proof_id), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.proof_id || ''));
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'worth_fraud_relations') {
      const existing = await activeClient.query(
        'SELECT id, entity_a_type, entity_a_id, entity_b_type, entity_b_id, relation_type FROM worth_fraud_relations'
      );
      const map = new Map(
        existing.rows.map((r) => [
          `${r.entity_a_type}|${r.entity_a_id}|${r.entity_b_type}|${r.entity_b_id}|${r.relation_type}`,
          String(r.id),
        ])
      );
      for (const row of rows) {
        const key = `${row.entity_a_type}|${row.entity_a_id}|${row.entity_b_type}|${row.entity_b_id}|${row.relation_type}`;
        const matchedId = map.get(key);
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'community_challenges') {
      const existing = await activeClient.query('SELECT id, code FROM community_challenges');
      const map = new Map(existing.rows.map((r) => [String(r.code), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.code || ''));
        if (matchedId && matchedId !== String(row.id)) {
          communityChallengeIdRemap.set(String(row.id), matchedId);
          row.id = matchedId;
        }
      }
    } else if (tableName === 'community_rewards') {
      const existing = await activeClient.query('SELECT id, code FROM community_rewards');
      const map = new Map(existing.rows.map((r) => [String(r.code), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.code || ''));
        if (matchedId && matchedId !== String(row.id)) {
          communityRewardIdRemap.set(String(row.id), matchedId);
          row.id = matchedId;
        }
      }
    } else if (tableName === 'community_certifications') {
      const existing = await activeClient.query('SELECT id, code FROM community_certifications');
      const map = new Map(existing.rows.map((r) => [String(r.code), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.code || ''));
        if (matchedId && matchedId !== String(row.id)) {
          communityCertificationIdRemap.set(String(row.id), matchedId);
          row.id = matchedId;
        }
      }
    } else if (tableName === 'community_challenge_claims') {
      const existing = await activeClient.query('SELECT id, user_id, challenge_id FROM community_challenge_claims');
      const map = new Map(existing.rows.map((r) => [`${r.user_id}|${r.challenge_id}`, String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(`${row.user_id}|${row.challenge_id}`);
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'community_user_certifications') {
      const existing = await activeClient.query(
        'SELECT id, certificate_code, user_id, certification_id FROM community_user_certifications'
      );
      const byCode = new Map(existing.rows.map((r) => [String(r.certificate_code), String(r.id)]));
      const byUserCert = new Map(existing.rows.map((r) => [`${r.user_id}|${r.certification_id}`, String(r.id)]));
      for (const row of rows) {
        const matchedId =
          byCode.get(String(row.certificate_code || '')) ||
          byUserCert.get(`${row.user_id}|${row.certification_id}`);
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'agency_invoices') {
      const existing = await activeClient.query('SELECT id, invoice_number FROM agency_invoices');
      const map = new Map(existing.rows.map((r) => [String(r.invoice_number), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.invoice_number || ''));
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'push_subscriptions') {
      const endpoints = uniqStrings(rows.map((r) => r.endpoint));
      const existing =
        endpoints.length > 0
          ? await activeClient.query('SELECT id, endpoint FROM push_subscriptions WHERE endpoint = ANY($1::text[])', [endpoints])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [String(r.endpoint), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.endpoint || ''));
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'webauthn_credentials') {
      const credIds = uniqStrings(rows.map((r) => r.credential_id));
      const existing =
        credIds.length > 0
          ? await activeClient.query('SELECT id, credential_id FROM webauthn_credentials WHERE credential_id = ANY($1::text[])', [credIds])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [String(r.credential_id), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.credential_id || ''));
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'seo_keywords_radar') {
      const kws = uniqStrings(rows.map((r) => r.keyword));
      const existing =
        kws.length > 0
          ? await activeClient.query('SELECT id, keyword, country_code, channel_type FROM seo_keywords_radar WHERE keyword = ANY($1::text[])', [kws])
          : { rows: [] };
      const map = new Map(
        existing.rows.map((r) => [`${r.keyword}|${r.country_code}|${r.channel_type}`, String(r.id)])
      );
      for (const row of rows) {
        const matchedId = map.get(`${row.keyword}|${row.country_code}|${row.channel_type}`);
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'seo_competitors') {
      const domains = uniqStrings(rows.map((r) => r.domain));
      const existing =
        domains.length > 0
          ? await activeClient.query('SELECT id, domain FROM seo_competitors WHERE domain = ANY($1::text[])', [domains])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [String(r.domain), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.domain || ''));
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'seo_daily_audits') {
      const dates = uniqStrings(rows.map((r) => r.audit_date));
      const existing =
        dates.length > 0
          ? await activeClient.query('SELECT id, audit_date FROM seo_daily_audits WHERE audit_date = ANY($1::text[])', [dates])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [String(r.audit_date), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.audit_date || ''));
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'canonical_assets') {
      const siteIds = uniqStrings(rows.map((r) => r.canonical_site_id));
      const existing =
        siteIds.length > 0
          ? await activeClient.query('SELECT id, canonical_site_id FROM canonical_assets WHERE canonical_site_id = ANY($1::text[])', [siteIds])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [String(r.canonical_site_id), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.canonical_site_id || ''));
        if (matchedId && matchedId !== String(row.id)) {
          canonicalAssetIdRemap.set(String(row.id), matchedId);
          row.id = matchedId;
        }
      }
    } else if (tableName === 'asset_mappings') {
      const assetIds = uniqStrings(rows.map((r) => r.canonical_asset_id));
      const existing =
        assetIds.length > 0
          ? await activeClient.query('SELECT id, canonical_asset_id, external_product FROM asset_mappings WHERE canonical_asset_id = ANY($1::text[])', [assetIds])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [`${r.canonical_asset_id}|${r.external_product}`, String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(`${row.canonical_asset_id}|${row.external_product}`);
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'daily_traffic_rollups') {
      const dates = uniqStrings(rows.map((r) => r.rollup_date));
      const existing =
        dates.length > 0
          ? await activeClient.query('SELECT id, rollup_date, scope_type, scope_id, country_code FROM daily_traffic_rollups WHERE rollup_date = ANY($1::text[])', [dates])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [`${r.rollup_date}|${r.scope_type}|${r.scope_id}|${r.country_code}`, String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(`${row.rollup_date}|${row.scope_type}|${row.scope_id}|${row.country_code}`);
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'businesses') {
      const slugs = uniqStrings(rows.map((r) => String(r.slug || '').toLowerCase()));
      const existing =
        slugs.length > 0
          ? await activeClient.query('SELECT id, slug FROM businesses WHERE LOWER(slug) = ANY($1::text[])', [slugs])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [String(r.slug || '').toLowerCase(), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.slug || '').toLowerCase());
        if (matchedId && matchedId !== String(row.id)) {
          businessIdRemap.set(String(row.id), matchedId);
          row.id = matchedId;
        }
      }
    } else if (tableName === 'business_orders') {
      const codes = uniqStrings(rows.map((r) => String(r.verification_code || '').toUpperCase()));
      const existing =
        codes.length > 0
          ? await activeClient.query('SELECT id, verification_code FROM business_orders WHERE UPPER(verification_code) = ANY($1::text[])', [codes])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [String(r.verification_code || '').toUpperCase(), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.verification_code || '').toUpperCase());
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'websites') {
      const domains = uniqStrings(rows.map((r) => String(r.domain || '').toLowerCase()));
      const tokens = uniqStrings(rows.map((r) => r.verification_token));
      const existing =
        domains.length > 0 || tokens.length > 0
          ? await activeClient.query('SELECT id, domain, verification_token FROM websites WHERE LOWER(domain) = ANY($1::text[]) OR verification_token = ANY($2::text[])', [domains, tokens])
          : { rows: [] };
      const byDomain = new Map(existing.rows.map((r) => [String(r.domain || '').toLowerCase(), String(r.id)]));
      const byToken = new Map(
        existing.rows
          .filter((r) => r.verification_token)
          .map((r) => [String(r.verification_token), String(r.id)])
      );
      for (const row of rows) {
        const matchedId =
          byDomain.get(String(row.domain || '').toLowerCase()) ||
          byToken.get(String(row.verification_token || ''));
        if (matchedId && matchedId !== String(row.id)) {
          websiteIdRemap.set(String(row.id), matchedId);
          row.id = matchedId;
        }
      }
    } else if (tableName === 'web_placements') {
      const keys = uniqStrings(rows.map((r) => r.placement_key));
      const existing =
        keys.length > 0
          ? await activeClient.query('SELECT id, placement_key FROM web_placements WHERE placement_key = ANY($1::text[])', [keys])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [String(r.placement_key || ''), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.placement_key || ''));
        if (matchedId && matchedId !== String(row.id)) {
          webPlacementIdRemap.set(String(row.id), matchedId);
          row.id = matchedId;
        }
      }
    } else if (tableName === 'sdk_apps') {
      const keys = uniqStrings(rows.map((r) => r.app_key));
      const existing =
        keys.length > 0
          ? await activeClient.query('SELECT id, app_key FROM sdk_apps WHERE app_key = ANY($1::text[])', [keys])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [String(r.app_key || ''), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.app_key || ''));
        if (matchedId && matchedId !== String(row.id)) {
          sdkAppIdRemap.set(String(row.id), matchedId);
          row.id = matchedId;
        }
      }
    } else if (tableName === 'smart_links') {
      const codes = uniqStrings(rows.map((r) => r.short_code));
      const existing =
        codes.length > 0
          ? await activeClient.query('SELECT id, short_code FROM smart_links WHERE short_code = ANY($1::text[])', [codes])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [String(r.short_code || ''), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.short_code || ''));
        if (matchedId && matchedId !== String(row.id)) {
          smartLinkIdRemap.set(String(row.id), matchedId);
          row.id = matchedId;
        }
      }
    } else if (tableName === 'seo_google_trends') {
      const topics = uniqStrings(rows.map((r) => r.trend_topic));
      const existing =
        topics.length > 0
          ? await activeClient.query('SELECT id, trend_topic, country_code FROM seo_google_trends WHERE trend_topic = ANY($1::text[])', [topics])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [`${r.trend_topic}|${r.country_code}`, String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(`${row.trend_topic}|${row.country_code}`);
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'oauth_bridge_clients') {
      const cids = uniqStrings(rows.map((r) => r.client_id));
      const existing =
        cids.length > 0
          ? await activeClient.query('SELECT id, client_id FROM oauth_bridge_clients WHERE client_id = ANY($1::text[])', [cids])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [String(r.client_id || ''), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.client_id || ''));
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'oauth_bridge_codes') {
      const hashes = uniqStrings(rows.map((r) => r.code_hash));
      const existing =
        hashes.length > 0
          ? await activeClient.query('SELECT id, code_hash FROM oauth_bridge_codes WHERE code_hash = ANY($1::text[])', [hashes])
          : { rows: [] };
      const map = new Map(existing.rows.map((r) => [String(r.code_hash || ''), String(r.id)]));
      for (const row of rows) {
        const matchedId = map.get(String(row.code_hash || ''));
        if (matchedId) row.id = matchedId;
      }
    } else if (tableName === 'oauth_bridge_tokens') {
      const acc = uniqStrings(rows.map((r) => r.access_token_hash));
      const ref = uniqStrings(rows.map((r) => r.refresh_token_hash));
      const existing =
        acc.length > 0 || ref.length > 0
          ? await activeClient.query(
              'SELECT id, access_token_hash, refresh_token_hash FROM oauth_bridge_tokens WHERE access_token_hash = ANY($1::text[]) OR refresh_token_hash = ANY($2::text[])',
              [acc, ref]
            )
          : { rows: [] };
      const byAccess = new Map(
        existing.rows.filter((r) => r.access_token_hash).map((r) => [String(r.access_token_hash), String(r.id)])
      );
      const byRefresh = new Map(
        existing.rows.filter((r) => r.refresh_token_hash).map((r) => [String(r.refresh_token_hash), String(r.id)])
      );
      for (const row of rows) {
        const matchedId =
          byAccess.get(String(row.access_token_hash || '')) ||
          byRefresh.get(String(row.refresh_token_hash || ''));
        if (matchedId) row.id = matchedId;
      }
    } else if (
      tableName === 'asset_integration_events' ||
      tableName === 'business_events' ||
      tableName === 'web_ad_events'
    ) {
      const keys = uniqStrings(rows.map((r) => r.idempotency_key));
      const existing =
        keys.length > 0
          ? await activeClient.query(`SELECT id, idempotency_key FROM "${tableName}" WHERE idempotency_key = ANY($1::text[])`, [keys])
          : { rows: [] };
      const map = new Map(
        existing.rows.filter((r) => r.idempotency_key).map((r) => [String(r.idempotency_key), String(r.id)])
      );
      for (const row of rows) {
        if (!row.idempotency_key) continue;
        const matchedId = map.get(String(row.idempotency_key));
        if (matchedId) row.id = matchedId;
      }
    }

    recordsSynced += await upsertTableRowsToPostgres(activeClient, tableName, meta.colNames, meta.integerCols, rows);
  }

  return { tablesSynced, recordsSynced };
}

async function runSyncDatabaseToPostgres(options?: {
  includeColdTables?: boolean;
  forceSchemaCheck?: boolean;
}): Promise<{
  sqliteSynced: boolean;
  postgresSynced: boolean;
  status: 'completed' | 'skipped' | 'failed';
  tablesSynced: number;
  recordsSynced: number;
  reason?: string;
  aggregates: AggregateSyncSummary;
}> {
  const startedAt = new Date().toISOString();
  const includeCold = Boolean(options?.includeColdTables);
  const r2Backfilled = await backfillLocalMediaAssetsToCloudflareR2().catch(() => 0);
  const aggregates: AggregateSyncSummary = {
    ...syncReferenceAggregates(false),
    r2Backfilled,
  };
  const db = getDb();

  if (!getPgPool()) {
    const finishedAt = new Date().toISOString();
    const reason =
      `Variable DATABASE_URL non configurée dans les secrets. Toutes les ${ALL_TABLES_ORDER.length} tables et agrégats SQLite locaux sont à jour.`;
    db.prepare(`
      INSERT INTO data_sync_runs (id, sync_type, target_engine, tables_synced, records_synced, status, details_json, started_at, finished_at)
      VALUES (?, 'postgres_full_sync', 'postgresql_supabase', ?, ?, 'skipped', ?, ?, ?)
    `).run(
      randomUUID(),
      ALL_TABLES_ORDER.length,
      aggregates.geoLocationsUpdated,
      JSON.stringify({ reason, aggregates }),
      startedAt,
      finishedAt
    );

    return {
      sqliteSynced: true,
      postgresSynced: false,
      status: 'skipped',
      tablesSynced: ALL_TABLES_ORDER.length,
      recordsSynced: aggregates.geoLocationsUpdated,
      reason,
      aggregates,
    };
  }

  // If cold-start restore previously failed due to network, try restoring before pushing
  if (!hasInitialPostgresRestoreCompleted()) {
    const retryRes = await restoreDatabaseFromPostgresIfNeeded();
    if (retryRes.connectionError) {
      return {
        sqliteSynced: true,
        postgresSynced: false,
        status: 'skipped',
        tablesSynced: 0,
        recordsSynced: 0,
        reason: 'Restauration initiale PostgreSQL en attente : écriture bloquée par sécurité.',
        aggregates,
      };
    }
  }

  const targetTables = includeCold
    ? ALL_TABLES_ORDER
    : ALL_TABLES_ORDER.filter((t) => !COLD_LOG_TABLES.has(t));

  try {
    const syncOutcome = await withPgClientRetry(async (activeClient) => {
      await activeClient.query('BEGIN');
      try {
        await ensurePostgresSchemaOnce(activeClient, Boolean(options?.forceSchemaCheck));

        const res = await reconcileAndUpsertTablesToPostgres(activeClient, db, targetTables);
        const finishedAt = new Date().toISOString();
        const runId = randomUUID();
        const detailsJson = JSON.stringify({
          aggregates,
          tablesSynced: res.tablesSynced,
          recordsSynced: res.recordsSynced,
          includeCold,
        });

        await activeClient.query(
          `INSERT INTO data_sync_runs (id, sync_type, target_engine, tables_synced, records_synced, status, details_json, started_at, finished_at)
           VALUES ($1, $2, 'postgresql_supabase', $3, $4, 'completed', $5, $6, $7)`,
          [
            runId,
            includeCold ? 'postgres_full_sync' : 'postgres_operational_sync',
            res.tablesSynced,
            res.recordsSynced,
            detailsJson,
            startedAt,
            finishedAt,
          ]
        );
        await activeClient.query('COMMIT');

        return { ...res, runId, finishedAt, detailsJson };
      } catch (err) {
        await activeClient.query('ROLLBACK').catch(() => {});
        throw err;
      }
    }, 2);

    await recordPushedTablesVersionFromPg(Array.from(HOT_CONFIG_TABLES)).catch(() => {
      invalidateDynamicConfigCache();
    });
    invalidatePublicTrustCache();

    db.prepare(`
      INSERT INTO data_sync_runs (id, sync_type, target_engine, tables_synced, records_synced, status, details_json, started_at, finished_at)
      VALUES (?, ?, 'postgresql_supabase', ?, ?, 'completed', ?, ?, ?)
    `).run(
      syncOutcome.runId,
      includeCold ? 'postgres_full_sync' : 'postgres_operational_sync',
      syncOutcome.tablesSynced,
      syncOutcome.recordsSynced,
      syncOutcome.detailsJson,
      startedAt,
      syncOutcome.finishedAt
    );

    return {
      sqliteSynced: true,
      postgresSynced: true,
      status: 'completed',
      tablesSynced: syncOutcome.tablesSynced,
      recordsSynced: syncOutcome.recordsSynced,
      aggregates,
    };
  } catch (err: unknown) {
    const finishedAt = new Date().toISOString();
    const friendlyMsg = formatFriendlyPgError(err, 'Erreur synchronisation PostgreSQL/Supabase.');

    db.prepare(`
      INSERT INTO data_sync_runs (id, sync_type, target_engine, tables_synced, records_synced, status, details_json, started_at, finished_at)
      VALUES (?, 'postgres_full_sync', 'postgresql_supabase', 0, 0, 'failed', ?, ?, ?)
    `).run(randomUUID(), JSON.stringify({ error: friendlyMsg }), startedAt, finishedAt);
    throw new Error(friendlyMsg);
  }
}

export interface SupabaseBloatPurgeReport {
  backfilledMediaCount: number;
  sqliteScrubbedRows: number;
  pgScrubbedRows: number;
  pgConnected: boolean;
  pgBeforeBytes: number | null;
  pgAfterBytes: number | null;
  pgFreedBytes: number | null;
  vacuumedTables: string[];
}

/**
 * Purges heavy Base64 media blobs, redundant QR data URLs, stale sessions/challenges,
 * optional old append-only telemetry logs, and compacts Supabase PostgreSQL via VACUUM FULL
 * (outside transaction block) to reclaim disk space below the 500 MB Supabase threshold.
 */
export async function purgeSupabaseBloatAndVacuum(options?: {
  trimColdLogsDays?: number;
  vacuumFull?: boolean;
}): Promise<SupabaseBloatPurgeReport> {
  const backfilledMediaCount = await backfillLocalMediaAssetsToCloudflareR2().catch(() => 0);
  const db = getDb();
  let sqliteScrubbedRows = 0;

  // First offload any lingering SQLite base64 blobs to local_media_blobs so nothing breaks locally
  const legacyMediaRows = db
    .prepare(
      `SELECT id, owner_user_id, public_id, secure_url, data_base64, resource_type, mime_type
       FROM media_assets
       WHERE data_base64 IS NOT NULL AND LENGTH(data_base64) > 0`
    )
    .all() as Array<{
    id: string;
    owner_user_id: string;
    public_id: string;
    secure_url: string;
    data_base64: string;
    resource_type: string;
    mime_type: string | null;
  }>;

  for (const row of legacyMediaRows) {
    try {
      const clean = row.data_base64.includes(',') ? row.data_base64.split(',')[1] : row.data_base64;
      const buf = Buffer.from(clean, 'base64');
      if (buf.byteLength === 0) continue;
      const key = row.public_id || `whatsads/users/${row.owner_user_id}/${row.id}`;
      const inferredMime =
        (row.mime_type && row.mime_type.trim()) ||
        (row.data_base64.startsWith('data:') ? row.data_base64.slice(5).split(';')[0] : '') ||
        (row.resource_type === 'video' ? 'video/mp4' : row.resource_type === 'audio' ? 'audio/mpeg' : 'image/webp');
      const up = await uploadBufferToActiveStorage({
        key,
        buffer: buf,
        contentType: inferredMime,
      });
      if (!up.uploaded) continue;
      const nextUrl =
        row.secure_url && !row.secure_url.startsWith('data:')
          ? row.secure_url
          : up.publicUrl || `/api/v1/campaigns/media/asset/${row.id}`;
      db.prepare(
        `UPDATE media_assets
         SET provider = ?,
             public_id = ?,
             secure_url = ?,
             thumbnail_url = CASE WHEN resource_type = 'image' THEN ? ELSE thumbnail_url END,
             data_base64 = NULL
         WHERE id = ?`
      ).run(up.provider, key, nextUrl, nextUrl, row.id);
      sqliteScrubbedRows += 1;
    } catch {
      // Leave base64 intact until Backblaze B2 is reachable
    }
  }

  const studioRows = db
    .prepare(
      `SELECT id, mime_type, r2_preview_key, r2_clean_key, preview_data_base64, clean_data_base64
       FROM ai_studio_assets
       WHERE (preview_data_base64 IS NOT NULL AND LENGTH(preview_data_base64) > 0)
          OR (clean_data_base64 IS NOT NULL AND LENGTH(clean_data_base64) > 0)`
    )
    .all() as Array<{
    id: string;
    mime_type: string | null;
    r2_preview_key: string | null;
    r2_clean_key: string | null;
    preview_data_base64: string | null;
    clean_data_base64: string | null;
  }>;
  for (const row of studioRows) {
    try {
      let ok = true;
      const studioMime = (row.mime_type && row.mime_type.trim()) || 'image/webp';
      if (row.preview_data_base64 && row.r2_preview_key) {
        const clean = row.preview_data_base64.includes(',') ? row.preview_data_base64.split(',')[1] : row.preview_data_base64;
        const buf = Buffer.from(clean, 'base64');
        if (buf.byteLength > 0) {
          const up = await uploadBufferToActiveStorage({ key: row.r2_preview_key, buffer: buf, contentType: studioMime });
          ok = ok && up.uploaded;
        }
      }
      if (row.clean_data_base64 && row.r2_clean_key) {
        const clean = row.clean_data_base64.includes(',') ? row.clean_data_base64.split(',')[1] : row.clean_data_base64;
        const buf = Buffer.from(clean, 'base64');
        if (buf.byteLength > 0) {
          const up = await uploadBufferToActiveStorage({ key: row.r2_clean_key, buffer: buf, contentType: studioMime });
          ok = ok && up.uploaded;
        }
      }
      if (ok) {
        db.prepare(`UPDATE ai_studio_assets SET preview_data_base64 = NULL, clean_data_base64 = NULL WHERE id = ?`).run(row.id);
        sqliteScrubbedRows += 1;
      }
    } catch {
      // Keep base64 until Backblaze B2 is reachable
    }
  }

  const audioRows = db
    .prepare(`SELECT id, r2_key, data_base64 FROM ai_studio_audio_tracks WHERE data_base64 IS NOT NULL AND LENGTH(data_base64) > 0`)
    .all() as Array<{ id: string; r2_key: string | null; data_base64: string }>;
  for (const row of audioRows) {
    try {
      const key = row.r2_key || `whatsads/studio-audio/${row.id}.mp3`;
      const clean = row.data_base64.includes(',') ? row.data_base64.split(',')[1] : row.data_base64;
      const buf = Buffer.from(clean, 'base64');
      if (buf.byteLength === 0) continue;
      const up = await uploadBufferToActiveStorage({ key, buffer: buf, contentType: 'audio/mpeg' });
      if (!up.uploaded) continue;
      db.prepare(`UPDATE ai_studio_audio_tracks SET r2_key = ?, data_base64 = NULL WHERE id = ?`).run(key, row.id);
      sqliteScrubbedRows += 1;
    } catch {
      // Keep base64 until Backblaze B2 is reachable
    }
  }

  const dayAgoIso = new Date(Date.now() - 86_400_000).toISOString();
  const dayAgoEpoch = Date.now() - 86_400_000;
  const cacheCutoffIso = new Date(Date.now() - 14 * 86_400_000).toISOString();

  withTransaction((database) => {
    sqliteScrubbedRows += Number(
      database
        .prepare(
          `UPDATE media_assets
           SET thumbnail_url = CASE WHEN resource_type = 'image' THEN secure_url ELSE NULL END
           WHERE thumbnail_url LIKE 'data:%' AND LENGTH(thumbnail_url) > 4096`
        )
        .run().changes
    );
    sqliteScrubbedRows += Number(
      database
        .prepare(`UPDATE ai_studio_custom_backdrops SET data_base64 = NULL WHERE data_base64 IS NOT NULL`)
        .run().changes
    );
    sqliteScrubbedRows += Number(
      database
        .prepare(`UPDATE tracking_links SET qr_data_url = NULL WHERE qr_data_url IS NOT NULL`)
        .run().changes
    );
    sqliteScrubbedRows += Number(
      database
        .prepare(`UPDATE ai_studio_assets SET thumbnail_preview_base64 = NULL WHERE thumbnail_preview_base64 IS NOT NULL`)
        .run().changes
    );
    sqliteScrubbedRows += Number(
      database
        .prepare(`DELETE FROM webhook_events WHERE signature_valid = 0 AND received_at < ?`)
        .run(new Date(Date.now() - 7 * 86_400_000).toISOString()).changes
    );
    sqliteScrubbedRows += Number(database.prepare(`DELETE FROM sessions WHERE expires_at < ?`).run(dayAgoIso).changes);
    sqliteScrubbedRows += Number(database.prepare(`DELETE FROM otp_challenges WHERE expires_at < ?`).run(dayAgoIso).changes);
    sqliteScrubbedRows += Number(database.prepare(`DELETE FROM webauthn_challenges WHERE expires_at < ?`).run(dayAgoEpoch).changes);
    sqliteScrubbedRows += Number(database.prepare(`DELETE FROM translation_cache WHERE updated_at < ?`).run(cacheCutoffIso).changes);
    sqliteScrubbedRows += Number(database.prepare(`DELETE FROM ai_cache_logs WHERE created_at < ?`).run(cacheCutoffIso).changes);
    sqliteScrubbedRows += Number(
      database
        .prepare(`DELETE FROM data_sync_runs WHERE id NOT IN (SELECT id FROM data_sync_runs ORDER BY started_at DESC LIMIT 30)`)
        .run().changes
    );

    if (options?.trimColdLogsDays && options.trimColdLogsDays > 0) {
      const trimCutoffIso = new Date(Date.now() - options.trimColdLogsDays * 86_400_000).toISOString();
      for (const tbl of [
        'genuis_analytics_events',
        'seo_bot_crawl_logs',
        'asset_integration_events',
        'business_events',
        'web_ad_events',
        'sdk_app_events',
        'smart_link_events',
      ]) {
        sqliteScrubbedRows += Number(database.prepare(`DELETE FROM "${tbl}" WHERE created_at < ?`).run(trimCutoffIso).changes);
      }
      sqliteScrubbedRows += Number(
        database.prepare(`DELETE FROM webhook_events WHERE received_at < ?`).run(trimCutoffIso).changes
      );
      sqliteScrubbedRows += Number(
        database
          .prepare(
            `DELETE FROM legal_forensic_incidents
             WHERE incident_category = 'signature_tamper'
               AND legal_status = 'recorded'
               AND created_at < ?`
          )
          .run(trimCutoffIso).changes
      );
    }
  });

  checkpointLocalDatabaseWal();

  const pool = getPgPool();
  if (!pool) {
    return {
      backfilledMediaCount,
      sqliteScrubbedRows,
      pgScrubbedRows: 0,
      pgConnected: false,
      pgBeforeBytes: null,
      pgAfterBytes: null,
      pgFreedBytes: null,
      vacuumedTables: [],
    };
  }

  let pgScrubbedRows = 0;
  let pgBeforeBytes: number | null = null;
  let pgAfterBytes: number | null = null;
  const vacuumedTables: string[] = [];

  const beforeRes = await pgQuery<{ sz: string }>('SELECT pg_database_size(current_database())::text AS sz');
  pgBeforeBytes = Number(beforeRes.rows[0]?.sz || 0) || null;

  await withPgClientRetry(async (activeClient) => {
    await activeClient.query('BEGIN');
    try {
      const r1 = await activeClient.query(`UPDATE media_assets SET data_base64 = NULL WHERE data_base64 IS NOT NULL`);
      pgScrubbedRows += r1.rowCount || 0;

      const r2 = await activeClient.query(
        `UPDATE media_assets
         SET thumbnail_url = CASE WHEN resource_type = 'image' THEN secure_url ELSE NULL END
         WHERE thumbnail_url LIKE 'data:%' AND LENGTH(thumbnail_url) > 4096`
      );
      pgScrubbedRows += r2.rowCount || 0;

      const r3 = await activeClient.query(
        `UPDATE ai_studio_assets
         SET preview_data_base64 = NULL, clean_data_base64 = NULL
         WHERE preview_data_base64 IS NOT NULL OR clean_data_base64 IS NOT NULL`
      );
      pgScrubbedRows += r3.rowCount || 0;

      const r4 = await activeClient.query(
        `UPDATE ai_studio_audio_tracks SET data_base64 = NULL WHERE data_base64 IS NOT NULL`
      );
      pgScrubbedRows += r4.rowCount || 0;

      const r5 = await activeClient.query(
        `UPDATE ai_studio_custom_backdrops SET data_base64 = NULL WHERE data_base64 IS NOT NULL`
      );
      pgScrubbedRows += r5.rowCount || 0;

      const r6 = await activeClient.query(
        `UPDATE tracking_links SET qr_data_url = NULL WHERE qr_data_url IS NOT NULL`
      );
      pgScrubbedRows += r6.rowCount || 0;

      const r6b = await activeClient.query(
        `UPDATE ai_studio_assets SET thumbnail_preview_base64 = NULL WHERE thumbnail_preview_base64 IS NOT NULL`
      );
      pgScrubbedRows += r6b.rowCount || 0;

      const r6bJobs = await activeClient.query(
        `UPDATE ai_studio_jobs
         SET result_json = regexp_replace(result_json, '"thumbnailPreviewDataUrl":"data:image/[^"]*"', '"thumbnailPreviewDataUrl":null', 'g')
         WHERE result_json LIKE '%"data:image/%'`
      );
      pgScrubbedRows += r6bJobs.rowCount || 0;

      const r6c = await activeClient.query(
        `DELETE FROM webhook_events WHERE signature_valid = FALSE AND received_at < NOW() - INTERVAL '7 days'`
      );
      pgScrubbedRows += r6c.rowCount || 0;

      const r7 = await activeClient.query(`DELETE FROM sessions WHERE expires_at < NOW() - INTERVAL '1 day'`);
      pgScrubbedRows += r7.rowCount || 0;

      const r8 = await activeClient.query(`DELETE FROM otp_challenges WHERE expires_at < NOW() - INTERVAL '1 day'`);
      pgScrubbedRows += r8.rowCount || 0;

      const r9 = await activeClient.query(`DELETE FROM webauthn_challenges WHERE expires_at < $1`, [dayAgoEpoch]);
      pgScrubbedRows += r9.rowCount || 0;

      const r10 = await activeClient.query(`DELETE FROM translation_cache WHERE updated_at < NOW() - INTERVAL '14 days'`);
      pgScrubbedRows += r10.rowCount || 0;

      const r11 = await activeClient.query(`DELETE FROM ai_cache_logs WHERE created_at < NOW() - INTERVAL '14 days'`);
      pgScrubbedRows += r11.rowCount || 0;

      const r12 = await activeClient.query(
        `DELETE FROM data_sync_runs WHERE id NOT IN (SELECT id FROM data_sync_runs ORDER BY started_at DESC LIMIT 30)`
      );
      pgScrubbedRows += r12.rowCount || 0;

      if (options?.trimColdLogsDays && options.trimColdLogsDays > 0) {
        const trimCutoffIso = new Date(Date.now() - options.trimColdLogsDays * 86_400_000).toISOString();
        for (const tbl of [
          'genuis_analytics_events',
          'seo_bot_crawl_logs',
          'asset_integration_events',
          'business_events',
          'web_ad_events',
          'sdk_app_events',
          'smart_link_events',
        ]) {
          const rCold = await activeClient.query(`DELETE FROM "${tbl}" WHERE created_at < $1`, [trimCutoffIso]);
          pgScrubbedRows += rCold.rowCount || 0;
        }
        const rWh = await activeClient.query(`DELETE FROM webhook_events WHERE received_at < $1`, [trimCutoffIso]);
        pgScrubbedRows += rWh.rowCount || 0;
        const rForensic = await activeClient.query(
          `DELETE FROM legal_forensic_incidents
           WHERE incident_category = 'signature_tamper'
             AND legal_status = 'recorded'
             AND created_at < $1`,
          [trimCutoffIso]
        );
        pgScrubbedRows += rForensic.rowCount || 0;
      }

      await activeClient.query('COMMIT');
    } catch (err) {
      await activeClient.query('ROLLBACK').catch(() => {});
      throw err;
    }
  }, 2);

  // Run non-blocking VACUUM (ANALYZE) by default; VACUUM FULL only if explicitly opted in
  const vacuumTargets = [
    'media_assets',
    'ai_studio_assets',
    'ai_studio_jobs',
    'ai_studio_audio_tracks',
    'ai_studio_custom_backdrops',
    'tracking_links',
    'tracking_events',
    'ledger_entries',
    'audit_logs',
    'worth_audit_logs',
    'notifications',
    'data_sync_runs',
    'sessions',
    'otp_challenges',
    'webauthn_challenges',
    'translation_cache',
    'ai_cache_logs',
  ];
  if (options?.trimColdLogsDays && options.trimColdLogsDays > 0) {
    vacuumTargets.push(
      'genuis_analytics_events',
      'seo_bot_crawl_logs',
      'web_ad_events',
      'business_events',
      'webhook_events',
      'legal_forensic_incidents'
    );
  }

  const doVacuumFull = options?.vacuumFull === true;
  const vacClient = await pool.connect();
  try {
    for (const tbl of vacuumTargets) {
      const safe = tbl.replace(/"/g, '""');
      try {
        await vacClient.query(doVacuumFull ? `VACUUM FULL "${safe}"` : `VACUUM (ANALYZE) "${safe}"`);
        vacuumedTables.push(tbl);
      } catch {
        try {
          await vacClient.query(`VACUUM "${safe}"`);
          vacuumedTables.push(tbl);
        } catch {
          // Skip if locked or insufficient privilege
        }
      }
    }
  } finally {
    vacClient.release();
  }

  const afterRes = await pgQuery<{ sz: string }>('SELECT pg_database_size(current_database())::text AS sz');
  pgAfterBytes = Number(afterRes.rows[0]?.sz || 0) || null;
  const pgFreedBytes =
    pgBeforeBytes !== null && pgAfterBytes !== null ? Math.max(0, pgBeforeBytes - pgAfterBytes) : null;

  invalidateDynamicConfigCache([
    'media_assets',
    'ai_studio_assets',
    'ai_studio_audio_tracks',
    'ai_studio_custom_backdrops',
    'tracking_links',
    'sessions',
  ]);

  return {
    backfilledMediaCount,
    sqliteScrubbedRows,
    pgScrubbedRows,
    pgConnected: true,
    pgBeforeBytes,
    pgAfterBytes,
    pgFreedBytes,
    vacuumedTables,
  };
}

/**
 * Lightweight, non-locking periodic retention job that removes expired sessions/challenges,
 * stale caches, invalid webhook logs (>7d), purged Studio thumbnails, and cold telemetry (>30d)
 * without taking exclusive VACUUM FULL locks. Safe to run automatically on a timer.
 */
export async function runAutomatedRetentionMaintenance(): Promise<{ sqliteDeleted: number; pgDeleted: number }> {
  const db = getDb();
  const nowMs = Date.now();
  const hourAgoIso = new Date(nowMs - 3_600_000).toISOString();
  const dayAgoIso = new Date(nowMs - 86_400_000).toISOString();
  const twoDaysAgoIso = new Date(nowMs - 2 * 86_400_000).toISOString();
  const dayAgoEpoch = nowMs - 86_400_000; // webauthn_challenges.expires_at is stored in milliseconds (Date.now())
  const weekAgoIso = new Date(nowMs - 7 * 86_400_000).toISOString();
  const cacheCutoffIso = new Date(nowMs - 14 * 86_400_000).toISOString();
  const coldCutoffIso = new Date(nowMs - 30 * 86_400_000).toISOString();
  const sixtyDaysCutoffIso = new Date(nowMs - 60 * 86_400_000).toISOString();
  const ninetyDaysCutoffIso = new Date(nowMs - 90 * 86_400_000).toISOString();

  let sqliteDeleted = 0;
  withTransaction((database) => {
    sqliteDeleted += Number(
      database
        .prepare(`UPDATE ai_studio_assets SET thumbnail_preview_base64 = NULL WHERE thumbnail_preview_base64 IS NOT NULL`)
        .run().changes
    );
    sqliteDeleted += Number(database.prepare(`DELETE FROM sessions WHERE expires_at < ?`).run(dayAgoIso).changes);
    sqliteDeleted += Number(database.prepare(`DELETE FROM otp_challenges WHERE expires_at < ?`).run(dayAgoIso).changes);
    sqliteDeleted += Number(database.prepare(`DELETE FROM webauthn_challenges WHERE expires_at < ?`).run(dayAgoEpoch).changes);
    sqliteDeleted += Number(database.prepare(`DELETE FROM worth_challenges WHERE expires_at < ?`).run(twoDaysAgoIso).changes);
    sqliteDeleted += Number(database.prepare(`DELETE FROM oauth_bridge_codes WHERE expires_at < ?`).run(dayAgoIso).changes);
    sqliteDeleted += Number(
      database
        .prepare(`DELETE FROM bridge_sso_tickets WHERE expires_at < ? OR (used_at IS NOT NULL AND used_at < ?)`)
        .run(hourAgoIso, hourAgoIso).changes
    );
    sqliteDeleted += Number(
      database
        .prepare(`DELETE FROM oauth_bridge_tokens WHERE (revoked_at IS NOT NULL AND revoked_at < ?) OR (refresh_expires_at IS NOT NULL AND refresh_expires_at < ?) OR (refresh_expires_at IS NULL AND expires_at < ?)`)
        .run(weekAgoIso, weekAgoIso, weekAgoIso).changes
    );
    sqliteDeleted += Number(database.prepare(`DELETE FROM translation_cache WHERE updated_at < ?`).run(cacheCutoffIso).changes);
    sqliteDeleted += Number(database.prepare(`DELETE FROM ai_cache_logs WHERE created_at < ?`).run(cacheCutoffIso).changes);
    sqliteDeleted += Number(database.prepare(`DELETE FROM webhook_events WHERE signature_valid = 0 AND received_at < ?`).run(weekAgoIso).changes);
    sqliteDeleted += Number(database.prepare(`DELETE FROM webhook_events WHERE received_at < ?`).run(coldCutoffIso).changes);
    sqliteDeleted += Number(database.prepare(`DELETE FROM seo_bot_crawl_logs WHERE created_at < ?`).run(cacheCutoffIso).changes);
    sqliteDeleted += Number(database.prepare(`DELETE FROM genuis_analytics_events WHERE created_at < ?`).run(coldCutoffIso).changes);
    sqliteDeleted += Number(
      database
        .prepare(`DELETE FROM asset_integration_events WHERE delivery_status = 'delivered' AND occurred_at < ?`)
        .run(coldCutoffIso).changes
    );
    sqliteDeleted += Number(database.prepare(`DELETE FROM web_ad_events WHERE created_at < ?`).run(sixtyDaysCutoffIso).changes);
    sqliteDeleted += Number(database.prepare(`DELETE FROM smart_link_events WHERE created_at < ?`).run(sixtyDaysCutoffIso).changes);
    sqliteDeleted += Number(database.prepare(`DELETE FROM sdk_app_events WHERE created_at < ?`).run(sixtyDaysCutoffIso).changes);
    sqliteDeleted += Number(database.prepare(`DELETE FROM business_events WHERE created_at < ?`).run(sixtyDaysCutoffIso).changes);
    sqliteDeleted += Number(
      database
        .prepare(`DELETE FROM tracking_events WHERE created_at < ? AND id NOT IN (SELECT tracking_event_id FROM disputes WHERE tracking_event_id IS NOT NULL)`)
        .run(ninetyDaysCutoffIso).changes
    );
    sqliteDeleted += Number(database.prepare(`DELETE FROM audit_logs WHERE created_at < ?`).run(ninetyDaysCutoffIso).changes);
    sqliteDeleted += Number(database.prepare(`DELETE FROM worth_audit_logs WHERE created_at < ?`).run(ninetyDaysCutoffIso).changes);
    sqliteDeleted += Number(database.prepare(`DELETE FROM notifications WHERE read_at IS NOT NULL AND read_at < ?`).run(coldCutoffIso).changes);
    sqliteDeleted += Number(database.prepare(`DELETE FROM reputation_history WHERE computed_at < ?`).run(ninetyDaysCutoffIso).changes);
    sqliteDeleted += Number(database.prepare(`DELETE FROM forecasts WHERE created_at < ?`).run(sixtyDaysCutoffIso).changes);
    sqliteDeleted += Number(database.prepare(`DELETE FROM tiktok_metric_snapshots WHERE captured_at < ?`).run(sixtyDaysCutoffIso).changes);
    sqliteDeleted += Number(
      database
        .prepare(`DELETE FROM ai_studio_jobs WHERE status IN ('completed', 'failed') AND created_at < ?`)
        .run(coldCutoffIso).changes
    );
    sqliteDeleted += Number(
      database
        .prepare(`DELETE FROM legal_forensic_incidents WHERE legal_status IN ('recorded', 'dismissed') AND created_at < ?`)
        .run(sixtyDaysCutoffIso).changes
    );
    sqliteDeleted += Number(
      database
        .prepare(`DELETE FROM data_sync_runs WHERE id NOT IN (SELECT id FROM data_sync_runs ORDER BY started_at DESC LIMIT 30)`)
        .run().changes
    );
  });

  // Prune orphaned /tmp media/video/audio/PDF/vector/backdrop work directories & old corrupted DB snapshots
  const ORPHAN_TMP_PREFIXES = [
    'whatsads-media-',
    'whatsads-video-editor',
    'whatsads-sb-',
    'whatsads-wm-',
    'whatsads-vidwm-',
    'whatsads-studio-',
    'whatsads-audio-',
    'whatsads-lyria-',
    'whatsads-aud-up-',
    'whatsads-vid25d-',
    'whatsads-story-',
    'whatsads-var-',
    'whatsads-tts-',
    'whatsads-vo-up-',
    'whatsads-remix-',
    'whatsads-wan-src-',
    'whatsads-wan-',
    'whatsads-vedit-',
    'wa_vec_',
    'wa-pdf-',
  ];
  try {
    const tmpRoot = os.tmpdir();
    const tmpCutoff = nowMs - 6 * 3_600_000;
    for (const name of fs.readdirSync(tmpRoot)) {
      if (!ORPHAN_TMP_PREFIXES.some((prefix) => name.startsWith(prefix))) continue;
      const fullPath = path.join(tmpRoot, name);
      try {
        const st = fs.statSync(fullPath);
        if (st.mtimeMs < tmpCutoff) {
          fs.rmSync(fullPath, { recursive: true, force: true });
        }
      } catch {}
    }
  } catch {}
  cleanupBackdropLocalCache();
  cleanupCorruptedDatabaseBackups();

  // Always reclaim freed SQLite pages and truncate WAL file so local disk stays compact
  try {
    db.exec('PRAGMA incremental_vacuum(400);');
  } catch {}
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    checkpointLocalDatabaseWal();
  }

  let pgDeleted = 0;
  const pool = getPgPool();
  if (!pool) return { sqliteDeleted, pgDeleted };

  // Run retention SQL in small batches of 3 to avoid saturating the max:8 PG connection pool
  const pgRetentionTasks: Array<() => Promise<{ rowCount: number | null }>> = [
    () => pgQuery(`UPDATE ai_studio_assets SET thumbnail_preview_base64 = NULL WHERE thumbnail_preview_base64 IS NOT NULL`),
    () => pgQuery(`UPDATE ai_studio_jobs SET result_json = regexp_replace(result_json, '"thumbnailPreviewDataUrl":"data:image/[^"]*"', '"thumbnailPreviewDataUrl":null', 'g') WHERE result_json LIKE '%"data:image/%'`),
    () => pgQuery(`DELETE FROM sessions WHERE expires_at < NOW() - INTERVAL '1 day'`),
    () => pgQuery(`DELETE FROM otp_challenges WHERE expires_at < NOW() - INTERVAL '1 day'`),
    () => pgQuery(`DELETE FROM webauthn_challenges WHERE expires_at < $1`, [dayAgoEpoch]),
    () => pgQuery(`DELETE FROM worth_challenges WHERE expires_at < NOW() - INTERVAL '2 days'`),
    () => pgQuery(`DELETE FROM oauth_bridge_codes WHERE expires_at < NOW() - INTERVAL '1 day'`),
    () => pgQuery(`DELETE FROM bridge_sso_tickets WHERE expires_at < NOW() - INTERVAL '1 hour' OR (used_at IS NOT NULL AND used_at < NOW() - INTERVAL '1 hour')`),
    () => pgQuery(`DELETE FROM oauth_bridge_tokens WHERE (revoked_at IS NOT NULL AND revoked_at < NOW() - INTERVAL '7 days') OR (refresh_expires_at IS NOT NULL AND refresh_expires_at < NOW() - INTERVAL '7 days') OR (refresh_expires_at IS NULL AND expires_at < NOW() - INTERVAL '7 days')`),
    () => pgQuery(`DELETE FROM translation_cache WHERE updated_at < NOW() - INTERVAL '14 days'`),
    () => pgQuery(`DELETE FROM ai_cache_logs WHERE created_at < NOW() - INTERVAL '14 days'`),
    () => pgQuery(`DELETE FROM webhook_events WHERE signature_valid = FALSE AND received_at < NOW() - INTERVAL '7 days'`),
    () => pgQuery(`DELETE FROM webhook_events WHERE received_at < NOW() - INTERVAL '30 days'`),
    () => pgQuery(`DELETE FROM seo_bot_crawl_logs WHERE created_at < NOW() - INTERVAL '14 days'`),
    () => pgQuery(`DELETE FROM genuis_analytics_events WHERE created_at < NOW() - INTERVAL '30 days'`),
    () => pgQuery(`DELETE FROM asset_integration_events WHERE delivery_status = 'delivered' AND occurred_at < NOW() - INTERVAL '30 days'`),
    () => pgQuery(`DELETE FROM web_ad_events WHERE created_at < NOW() - INTERVAL '60 days'`),
    () => pgQuery(`DELETE FROM smart_link_events WHERE created_at < NOW() - INTERVAL '60 days'`),
    () => pgQuery(`DELETE FROM sdk_app_events WHERE created_at < NOW() - INTERVAL '60 days'`),
    () => pgQuery(`DELETE FROM business_events WHERE created_at < NOW() - INTERVAL '60 days'`),
    () => pgQuery(`DELETE FROM tracking_events WHERE created_at < NOW() - INTERVAL '90 days' AND id NOT IN (SELECT tracking_event_id FROM disputes WHERE tracking_event_id IS NOT NULL)`),
    () => pgQuery(`DELETE FROM audit_logs WHERE created_at < NOW() - INTERVAL '90 days'`),
    () => pgQuery(`DELETE FROM worth_audit_logs WHERE created_at < NOW() - INTERVAL '90 days'`),
    () => pgQuery(`DELETE FROM notifications WHERE read_at IS NOT NULL AND read_at < NOW() - INTERVAL '30 days'`),
    () => pgQuery(`DELETE FROM reputation_history WHERE computed_at < NOW() - INTERVAL '90 days'`),
    () => pgQuery(`DELETE FROM forecasts WHERE created_at < NOW() - INTERVAL '60 days'`),
    () => pgQuery(`DELETE FROM tiktok_metric_snapshots WHERE captured_at < NOW() - INTERVAL '60 days'`),
    () => pgQuery(`DELETE FROM ai_studio_jobs WHERE status IN ('completed', 'failed') AND created_at < NOW() - INTERVAL '30 days'`),
    () => pgQuery(`DELETE FROM legal_forensic_incidents WHERE legal_status IN ('recorded', 'dismissed') AND created_at < NOW() - INTERVAL '60 days'`),
    () => pgQuery(`DELETE FROM data_sync_runs WHERE id NOT IN (SELECT id FROM data_sync_runs ORDER BY started_at DESC LIMIT 30)`),
  ];

  try {
    for (let i = 0; i < pgRetentionTasks.length; i += 3) {
      const slice = pgRetentionTasks.slice(i, i + 3).map((fn) => fn());
      const settled = await Promise.allSettled(slice);
      for (const item of settled) {
        if (item.status === 'fulfilled') pgDeleted += item.value.rowCount || 0;
      }
    }
  } catch {
    // Non-fatal if Supabase is paused or over quota
  }

  return { sqliteDeleted, pgDeleted };
}

let pgIndexesBootstrapped = false;

export async function ensurePerformanceIndexesInPostgres(): Promise<void> {
  if (pgIndexesBootstrapped) return;
  const pool = getPgPool();
  if (!pool || isPgCircuitOpen()) return;
  pgIndexesBootstrapped = true;

  const statements = [
    `CREATE INDEX IF NOT EXISTS idx_tracking_events_created_at ON tracking_events(created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_tracking_events_link_id ON tracking_events(tracking_link_id)`,
    `CREATE INDEX IF NOT EXISTS idx_tracking_events_event_type ON tracking_events(event_type)`,
    `CREATE INDEX IF NOT EXISTS idx_ledger_tx_created_at ON ledger_transactions(created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_ledger_tx_ref_id ON ledger_transactions(reference_id)`,
    `CREATE INDEX IF NOT EXISTS idx_ledger_entries_created_at ON ledger_entries(created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_legal_forensics_created_at ON legal_forensic_incidents(created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications(created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_ai_studio_jobs_created_at ON ai_studio_jobs(created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_ai_studio_jobs_status ON ai_studio_jobs(status)`,
    `CREATE INDEX IF NOT EXISTS idx_ai_studio_assets_created_at ON ai_studio_assets(created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_media_assets_created_at ON media_assets(created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_media_assets_provider ON media_assets(provider)`,
    `CREATE INDEX IF NOT EXISTS idx_media_assets_public_id ON media_assets(public_id)`,
    `CREATE INDEX IF NOT EXISTS idx_webauthn_challenges_user_id ON webauthn_challenges(user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at)`,
    `CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_tracking_links_campaign_id ON tracking_links(campaign_id)`,
    `CREATE INDEX IF NOT EXISTS idx_tracking_links_publisher_id ON tracking_links(publisher_id)`,
    `CREATE INDEX IF NOT EXISTS idx_fraud_alerts_created_at ON fraud_alerts(created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_fraud_alerts_status ON fraud_alerts(status)`,
    `CREATE INDEX IF NOT EXISTS idx_reservations_publisher_id ON reservations(publisher_id)`,
    `CREATE INDEX IF NOT EXISTS idx_reservations_status ON reservations(status)`,
    `CREATE INDEX IF NOT EXISTS idx_reservations_updated_at ON reservations(updated_at)`,
    `CREATE INDEX IF NOT EXISTS idx_campaigns_updated_at ON campaigns(updated_at)`,
  ];

  for (const sql of statements) {
    try {
      await pgQuery(sql);
    } catch {
      // Non-blocking if a table or permission isn't available yet
    }
  }
}



