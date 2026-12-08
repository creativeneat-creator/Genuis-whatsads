import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Pool, type PoolClient } from 'pg';
import { getDb, withTransaction } from './client.ts';
import { ensureUserWallet } from '../modules/identity/auth.service.ts';
import { verifyLedgerIntegrity } from '../modules/finance/ledger.service.ts';
import { getCloudflareStorageStatus, uploadBufferToCloudflareR2 } from '../modules/media/cloudflare.service.ts';

// All 80 enterprise tables in strict topological parent -> child order for PostgreSQL/Supabase sync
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
  'data_sync_runs',
];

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
  if (!getCloudflareStorageStatus().configured) return 0;
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, owner_user_id, public_id, secure_url, data_base64, mime_type, resource_type
       FROM media_assets
       WHERE data_base64 IS NOT NULL AND LENGTH(data_base64) > 0
       LIMIT 100`
    )
    .all() as Array<{
    id: string;
    owner_user_id: string;
    public_id: string;
    secure_url: string;
    data_base64: string;
    mime_type: string;
    resource_type: string;
  }>;

  let migrated = 0;
  for (const row of rows) {
    try {
      const clean = row.data_base64.includes(',') ? row.data_base64.split(',')[1] : row.data_base64;
      const buf = Buffer.from(clean, 'base64');
      if (buf.byteLength === 0) continue;
      const key = row.public_id || `whatsads/users/${row.owner_user_id}/${row.id}`;
      const r2 = await uploadBufferToCloudflareR2({
        key,
        buffer: buf,
        contentType: row.mime_type || 'application/octet-stream',
      });
      if (r2.uploaded) {
        const nextUrl = r2.publicUrl || row.secure_url || `/api/v1/campaigns/media/asset/${row.id}`;
        db.prepare(
          `UPDATE media_assets
           SET provider = 'cloudflare_r2',
               public_id = ?,
               secure_url = ?,
               thumbnail_url = ?,
               data_base64 = NULL
           WHERE id = ?`
        ).run(key, nextUrl, row.resource_type === 'image' ? nextUrl : null, row.id);
        migrated += 1;
      }
    } catch {
      // Keep local base64 intact if transient network error occurs
    }
  }
  return migrated;
}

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

  const integrations = {
    databaseUrlConfigured: Boolean(process.env.DATABASE_URL?.trim()),
    supabaseUrlConfigured: Boolean(process.env.SUPABASE_URL?.trim()),
    supabaseServiceRoleConfigured: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
    cloudflareConfigured: Boolean(
      process.env.CLOUDFLARE_ACCOUNT_ID?.trim() &&
        process.env.CLOUDFLARE_R2_BUCKET_NAME?.trim() &&
        process.env.CLOUDFLARE_R2_ACCESS_KEY_ID?.trim() &&
        process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY?.trim()
    ),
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

function buildPostgresPoolConfig(rawInput: string) {
  // Clean accidental leading slash/spaces or wrapping quotes
  const cleaned = rawInput.trim().replace(/^\/\s*/, '').replace(/^["']|["']$/g, '').trim();
  const isLocal = cleaned.includes('localhost') || cleaned.includes('127.0.0.1');
  const ssl = isLocal ? undefined : { rejectUnauthorized: false };

  const schemeMatch = cleaned.match(/^postgres(?:ql)?:\/\/(.*)$/i);
  if (schemeMatch) {
    const rest = schemeMatch[1];
    const lastAtIdx = rest.lastIndexOf('@');
    if (lastAtIdx > 0) {
      const credentialsPart = rest.slice(0, lastAtIdx);
      const hostAndDbPart = rest.slice(lastAtIdx + 1);
      const firstColonIdx = credentialsPart.indexOf(':');
      if (firstColonIdx > 0) {
        const user = decodeURIComponentSafe(credentialsPart.slice(0, firstColonIdx));
        const password = decodeURIComponentSafe(credentialsPart.slice(firstColonIdx + 1));
        const slashIdx = hostAndDbPart.indexOf('/');
        const hostPort = slashIdx >= 0 ? hostAndDbPart.slice(0, slashIdx) : hostAndDbPart;
        const dbWithQuery = slashIdx >= 0 ? hostAndDbPart.slice(slashIdx + 1) : 'postgres';
        const database = dbWithQuery.split('?')[0] || 'postgres';
        const portColonIdx = hostPort.lastIndexOf(':');
        const host = portColonIdx > 0 ? hostPort.slice(0, portColonIdx) : hostPort;
        const port = portColonIdx > 0 ? Number(hostPort.slice(portColonIdx + 1)) || 5432 : 5432;

        return {
          host,
          port,
          database,
          user,
          password,
          ssl,
          connectionTimeoutMillis: 10000,
        };
      }
    }
  }

  return {
    connectionString: cleaned,
    ssl,
    connectionTimeoutMillis: 10000,
  };
}

function decodeURIComponentSafe(val: string): string {
  try {
    return decodeURIComponent(val);
  } catch {
    return val;
  }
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
};

export function checkpointLocalDatabaseWal(): void {
  try {
    getDb().exec('PRAGMA wal_checkpoint(PASSIVE);');
  } catch {
    // non-blocking
  }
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

export async function syncDatabaseToPostgres(): Promise<{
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
  activeSyncPromise = runSyncDatabaseToPostgres();
  try {
    return await activeSyncPromise;
  } finally {
    activeSyncPromise = null;
    if (resyncRequestedWhileActive) {
      resyncRequestedWhileActive = false;
      schedulePostgresAutoSync(250);
    }
  }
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
let autoSyncPending = false;
let resyncRequestedWhileActive = false;

export function schedulePostgresAutoSync(delayMs = 400): void {
  if (!process.env.DATABASE_URL?.trim()) return;
  autoSyncPending = true;
  if (activeSyncPromise) {
    resyncRequestedWhileActive = true;
  }
  if (autoSyncTimer) {
    clearTimeout(autoSyncTimer);
  }
  autoSyncTimer = setTimeout(() => {
    autoSyncTimer = null;
    if (!autoSyncPending) return;
    if (activeSyncPromise) {
      resyncRequestedWhileActive = true;
      autoSyncPending = false;
      return;
    }
    autoSyncPending = false;
    syncDatabaseToPostgres()
      .then(() => {
        if (autoSyncPending || resyncRequestedWhileActive) {
          resyncRequestedWhileActive = false;
          schedulePostgresAutoSync(250);
        }
      })
      .catch((err) => {
        console.warn('Auto PostgreSQL/Supabase sync warning:', err instanceof Error ? err.message : err);
      });
  }, delayMs);
  if (typeof autoSyncTimer.unref === 'function') {
    autoSyncTimer.unref();
  }
}

export async function syncTablesToPostgresNow(tableNames: string[], timeoutMs = 4500): Promise<boolean> {
  checkpointLocalDatabaseWal();
  const dbUrl = process.env.DATABASE_URL?.trim();
  if (!dbUrl) return true;

  const targetTables = Array.from(
    new Set(tableNames.map((t) => String(t || '').trim()).filter((t) => SAFE_SYNC_TABLES.has(t)))
  );
  if (targetTables.length === 0) return true;

  if (activeSyncPromise) {
    resyncRequestedWhileActive = true;
    await Promise.race([
      activeSyncPromise.catch(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, Math.min(2500, timeoutMs))),
    ]);
  }

  const db = getDb();
  const pool = new Pool({ ...buildPostgresPoolConfig(dbUrl), connectionTimeoutMillis: Math.min(4000, timeoutMs) });
  let client: PoolClient | null = null;

  try {
    const activeClient = await pool.connect();
    client = activeClient;

    await activeClient.query('BEGIN');
    await activeClient.query("SET LOCAL lock_timeout = '2500ms'");
    await activeClient.query(`SET LOCAL statement_timeout = '${Math.max(2500, timeoutMs)}ms'`);

    for (const tableName of targetTables) {
      const safeName = tableName.replace(/"/g, '""');
      const cols = db.prepare(`PRAGMA table_info("${safeName}")`).all() as Array<{ name: string }>;
      if (cols.length === 0) continue;

      const remoteColRes = await activeClient.query(
        `SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
        [tableName]
      );
      if (remoteColRes.rows.length === 0) {
        // Remote table does not exist yet; fall back to full sync
        await activeClient.query('ROLLBACK');
        schedulePostgresAutoSync(50);
        return false;
      }

      const remoteColSet = new Set(remoteColRes.rows.map((r) => String(r.column_name)));
      const integerColSet = new Set(
        remoteColRes.rows
          .filter((r) => ['bigint', 'integer', 'smallint'].includes(String(r.data_type || '').toLowerCase()))
          .map((r) => String(r.column_name))
      );
      const colNames = cols.map((c) => c.name).filter((c) => remoteColSet.has(c));
      if (colNames.length === 0) continue;

      const rows = db.prepare(`SELECT * FROM "${safeName}"`).all() as Array<Record<string, unknown>>;
      if (rows.length === 0) continue;

      if (tableName === 'advertiser_payment_methods') {
        const existing = await activeClient.query('SELECT id, code FROM advertiser_payment_methods');
        const map = new Map(existing.rows.map((r) => [String(r.code), String(r.id)]));
        for (const row of rows) {
          const matchedId = map.get(String(row.code || ''));
          if (matchedId) row.id = matchedId;
        }
      } else if (tableName === 'seo_daily_audits') {
        const existing = await activeClient.query('SELECT id, audit_date FROM seo_daily_audits');
        const map = new Map(existing.rows.map((r) => [String(r.audit_date), String(r.id)]));
        for (const row of rows) {
          const matchedId = map.get(String(row.audit_date || ''));
          if (matchedId) row.id = matchedId;
        }
      }

      await upsertTableRowsToPostgres(activeClient, tableName, colNames, integerColSet, rows);
    }

    await activeClient.query('COMMIT');
    return true;
  } catch (err) {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
    }
    console.warn(
      `Immediate PostgreSQL config sync deferred (${targetTables.join(', ')}):`,
      err instanceof Error ? err.message : err
    );
    schedulePostgresAutoSync(150);
    return false;
  } finally {
    client?.release();
    await pool.end().catch(() => {});
  }
}

export async function flushPostgresSyncNow(): Promise<void> {
  checkpointLocalDatabaseWal();
  if (!process.env.DATABASE_URL?.trim()) return;
  if (autoSyncTimer) {
    clearTimeout(autoSyncTimer);
    autoSyncTimer = null;
  }
  if (activeSyncPromise) {
    await activeSyncPromise.catch(() => {});
  }
  if (autoSyncPending || resyncRequestedWhileActive) {
    autoSyncPending = false;
    resyncRequestedWhileActive = false;
    await syncDatabaseToPostgres().catch(() => {});
  }
}

export async function restoreDatabaseFromPostgresIfNeeded(): Promise<{
  restored: boolean;
  tablesRestored: number;
  recordsRestored: number;
  reason: string;
  connectionError?: boolean;
}> {
  const dbUrl = process.env.DATABASE_URL?.trim();
  if (!dbUrl) {
    return { restored: false, tablesRestored: 0, recordsRestored: 0, reason: 'DATABASE_URL non configurée.' };
  }

  const db = getDb();
  const pool = new Pool(buildPostgresPoolConfig(dbUrl));
  let client: PoolClient | null = null;
  const startedAt = new Date().toISOString();

  try {
    const localStats = db
      .prepare(`
        SELECT
          (SELECT COUNT(*) FROM users WHERE LOWER(email) NOT LIKE '%@whatsads.test') as real_users,
          (SELECT COUNT(*) FROM campaigns) as campaigns,
          (SELECT COUNT(*) FROM payments) as payments,
          (SELECT COUNT(*) FROM ledger_transactions) as ledger_tx,
          (SELECT COUNT(*) FROM publisher_profiles) as publishers,
          (SELECT COUNT(*) FROM media_assets) as media_assets,
          (SELECT COUNT(*) FROM system_settings WHERE key = 'admin_customized_setting_keys' OR key LIKE 'site_%' OR key LIKE 'smtp_%' OR key LIKE 'seo_%' OR key LIKE 'role_caps_%' OR key LIKE 'killswitch_%') as custom_settings,
          MAX(ts) as last_activity
        FROM (
          SELECT MAX(updated_at) as ts FROM users WHERE LOWER(email) NOT LIKE '%@whatsads.test'
          UNION ALL SELECT MAX(updated_at) as ts FROM campaigns
          UNION ALL SELECT MAX(COALESCE(confirmed_at, created_at)) as ts FROM payments
          UNION ALL SELECT MAX(created_at) as ts FROM ledger_transactions
          UNION ALL SELECT MAX(updated_at) as ts FROM publisher_profiles
          UNION ALL SELECT MAX(updated_at) as ts FROM payouts
          UNION ALL SELECT MAX(updated_at) as ts FROM system_settings
          UNION ALL SELECT MAX(updated_at) as ts FROM pricing_rules
          UNION ALL SELECT MAX(updated_at) as ts FROM advertiser_payment_methods
          UNION ALL SELECT MAX(updated_at) as ts FROM faq_items
          UNION ALL SELECT MAX(updated_at) as ts FROM tips_and_tricks
        )
      `)
      .get() as {
      real_users: number;
      campaigns: number;
      payments: number;
      ledger_tx: number;
      publishers: number;
      media_assets: number;
      custom_settings: number;
      last_activity: string | null;
    };

    const localSettingsSnapshot = db
      .prepare('SELECT key, value, updated_at FROM system_settings')
      .all() as Array<{ key: string; value: string; updated_at: string }>;

    const activeClient = await pool.connect();
    client = activeClient;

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
        (SELECT COUNT(*) FROM media_assets) as media_assets,
        (SELECT COUNT(*) FROM system_settings WHERE key = 'admin_customized_setting_keys' OR key LIKE 'site_%' OR key LIKE 'smtp_%' OR key LIKE 'seo_%' OR key LIKE 'role_caps_%' OR key LIKE 'killswitch_%') as custom_settings,
        (SELECT COUNT(*) FROM faq_items) as faq_items,
        (SELECT COUNT(*) FROM tips_and_tricks) as tips_count,
        (
          SELECT MAX(ts) FROM (
            SELECT MAX(updated_at) as ts FROM users WHERE LOWER(email) NOT LIKE '%@whatsads.test'
            UNION ALL SELECT MAX(updated_at) as ts FROM campaigns
            UNION ALL SELECT MAX(COALESCE(confirmed_at, created_at)) as ts FROM payments
            UNION ALL SELECT MAX(created_at) as ts FROM ledger_transactions
            UNION ALL SELECT MAX(updated_at) as ts FROM publisher_profiles
            UNION ALL SELECT MAX(updated_at) as ts FROM payouts
            UNION ALL SELECT MAX(updated_at) as ts FROM system_settings
            UNION ALL SELECT MAX(updated_at) as ts FROM pricing_rules
            UNION ALL SELECT MAX(updated_at) as ts FROM advertiser_payment_methods
            UNION ALL SELECT MAX(updated_at) as ts FROM faq_items
            UNION ALL SELECT MAX(updated_at) as ts FROM tips_and_tricks
          ) t
        ) as last_activity
    `);
    const rc = remoteCounts.rows[0] || {};
    const remoteRealUsers = Number(rc.real_users || 0);
    const remoteCampaigns = Number(rc.campaigns || 0);
    const remotePayments = Number(rc.payments || 0);
    const remoteLedgerTx = Number(rc.ledger_tx || 0);
    const remotePublishers = Number(rc.publishers || 0);
    const remoteMediaAssets = Number(rc.media_assets || 0);
    const remoteCustomSettings = Number(rc.custom_settings || 0);
    const remoteFaqs = Number(rc.faq_items || 0);
    const remoteTips = Number(rc.tips_count || 0);
    const remoteLastActivityMs = rc.last_activity
      ? rc.last_activity instanceof Date
        ? rc.last_activity.getTime()
        : Date.parse(String(rc.last_activity))
      : 0;

    if (
      remoteRealUsers === 0 &&
      remoteCampaigns === 0 &&
      remotePayments === 0 &&
      remoteLedgerTx === 0 &&
      remoteCustomSettings === 0 &&
      remoteFaqs === 0 &&
      remoteTips === 0
    ) {
      return {
        restored: false,
        tablesRestored: 0,
        recordsRestored: 0,
        reason: 'Aucune donnée utilisateur ou réglage admin distant à restaurer.',
      };
    }

    const localCampaigns = Number(localStats.campaigns || 0);
    const localPayments = Number(localStats.payments || 0);
    const localLedgerTx = Number(localStats.ledger_tx || 0);
    const localRealUsers = Number(localStats.real_users || 0);
    const localPublishers = Number(localStats.publishers || 0);
    const localMedia = Number(localStats.media_assets || 0);
    const localCustomSettings = Number(localStats.custom_settings || 0);
    const localLastActivityMs = localStats.last_activity ? Date.parse(String(localStats.last_activity)) || 0 : 0;

    const localLooksFreshOrSnapshot =
      localCampaigns === 0 && localPayments === 0 && localLedgerTx === 0 && localRealUsers === 0;
    const remoteHasMoreRecords =
      remoteCampaigns > localCampaigns ||
      remotePayments > localPayments ||
      remoteLedgerTx > localLedgerTx ||
      remoteRealUsers > localRealUsers ||
      remotePublishers > localPublishers ||
      remoteMediaAssets > localMedia ||
      remoteCustomSettings > localCustomSettings;
    const remoteIsNewer = Number.isFinite(remoteLastActivityMs) && remoteLastActivityMs > localLastActivityMs;

    const shouldRestore =
      (localLooksFreshOrSnapshot &&
        (remoteRealUsers > 0 ||
          remoteCampaigns > 0 ||
          remotePayments > 0 ||
          remoteLedgerTx > 0 ||
          remoteCustomSettings > 0 ||
          remoteFaqs > 0 ||
          remoteTips > 0)) ||
      remoteHasMoreRecords ||
      remoteIsNewer;

    if (!shouldRestore) {
      return {
        restored: false,
        tablesRestored: 0,
        recordsRestored: 0,
        reason: 'Base SQLite locale déjà à jour par rapport à PostgreSQL.',
      };
    }

    let tablesRestored = 0;
    let recordsRestored = 0;
    let preservedNewerLocalSettings = false;

    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      withTransaction((database) => {
        // Clear any leftover seed/reference rows before restoring exact remote snapshot
        for (const t of [...ALL_TABLES_ORDER].reverse()) {
          if (t === 'schema_migrations') continue;
          const safe = t.replace(/"/g, '""');
          const exists = database
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
            .get(t);
          if (exists) {
            database.prepare(`DELETE FROM "${safe}"`).run();
          }
        }
      });

      for (const tableName of ALL_TABLES_ORDER) {
        if (tableName === 'schema_migrations') continue;
        const remoteExists = await activeClient.query(
          `SELECT COUNT(*) as cnt FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1`,
          [tableName]
        );
        if (Number(remoteExists.rows[0]?.cnt || 0) === 0) continue;

        const safeName = tableName.replace(/"/g, '""');
        const localCols = db.prepare(`PRAGMA table_info("${safeName}")`).all() as Array<{ name: string }>;
        if (localCols.length === 0) continue;
        const localColSet = new Set(localCols.map((c) => c.name));

        const remoteRes = await activeClient.query(`SELECT * FROM "${safeName}"`);
        if (remoteRes.rows.length === 0) continue;

        const firstRowKeys = Object.keys(remoteRes.rows[0]);
        const sharedCols = firstRowKeys.filter((k) => localColSet.has(k));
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

      // Preserve any strictly newer local system_settings keys and merge customized key locks
      if (localSettingsSnapshot.length > 0) {
        withTransaction((database) => {
          const currentRows = database
            .prepare('SELECT key, value, updated_at FROM system_settings')
            .all() as Array<{ key: string; value: string; updated_at: string }>;
          const currentMap = new Map(currentRows.map((r) => [r.key, r]));
          const upsertStmt = database.prepare(`
            INSERT INTO system_settings (key, value, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
          `);

          for (const localRow of localSettingsSnapshot) {
            if (localRow.key === 'admin_customized_setting_keys') {
              const remoteRow = currentMap.get(localRow.key);
              try {
                const localArr = JSON.parse(localRow.value || '[]');
                const remoteArr = remoteRow?.value ? JSON.parse(remoteRow.value) : [];
                if (Array.isArray(localArr) && Array.isArray(remoteArr)) {
                  const union = Array.from(new Set([...remoteArr, ...localArr].map((x) => String(x || '').trim()).filter(Boolean))).sort();
                  if (union.length > remoteArr.length) {
                    const localTs = Date.parse(localRow.updated_at) || 0;
                    const remoteTs = remoteRow?.updated_at ? Date.parse(remoteRow.updated_at) || 0 : 0;
                    const newerTs = localTs >= remoteTs ? localRow.updated_at : remoteRow!.updated_at;
                    upsertStmt.run(localRow.key, JSON.stringify(union), newerTs);
                    preservedNewerLocalSettings = true;
                  }
                }
              } catch {
                // ignore malformed JSON
              }
              continue;
            }

            const remoteRow = currentMap.get(localRow.key);
            const localTs = Date.parse(localRow.updated_at) || 0;
            const remoteTs = remoteRow?.updated_at ? Date.parse(remoteRow.updated_at) || 0 : 0;
            if (!remoteRow || localTs > remoteTs + 1000) {
              upsertStmt.run(localRow.key, localRow.value, localRow.updated_at);
              preservedNewerLocalSettings = true;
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
        JSON.stringify({ source: 'postgresql_supabase', tablesRestored, recordsRestored, preservedNewerLocalSettings }),
        startedAt,
        finishedAt
      );
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }

    if (preservedNewerLocalSettings) {
      schedulePostgresAutoSync(300);
    }

    return {
      restored: true,
      tablesRestored,
      recordsRestored,
      reason: `Restauration PostgreSQL → SQLite réussie (${tablesRestored} tables, ${recordsRestored} lignes).`,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erreur restauration PostgreSQL.';
    console.warn('Startup PostgreSQL restore skipped:', msg);
    return { restored: false, tablesRestored: 0, recordsRestored: 0, reason: msg, connectionError: true };
  } finally {
    client?.release();
    await pool.end().catch(() => {});
  }
}

const SAFE_SYNC_TABLES = new Set(ALL_TABLES_ORDER);

export async function deleteRemotePostgresRow(tableName: string, rowId: string): Promise<void> {
  const dbUrl = process.env.DATABASE_URL?.trim();
  if (!dbUrl || !SAFE_SYNC_TABLES.has(tableName) || !rowId) return;
  const pool = new Pool(buildPostgresPoolConfig(dbUrl));
  try {
    await pool.query(`DELETE FROM "${tableName}" WHERE id = $1`, [rowId]);
  } catch (err) {
    console.warn(`Remote DELETE sync skipped (${tableName}/${rowId}):`, err instanceof Error ? err.message : err);
  } finally {
    await pool.end().catch(() => {});
  }
}

export async function deleteRemoteTestAccounts(): Promise<void> {
  const dbUrl = process.env.DATABASE_URL?.trim();
  if (!dbUrl) return;
  const pool = new Pool(buildPostgresPoolConfig(dbUrl));
  try {
    await pool.query(`DELETE FROM users WHERE LOWER(email) LIKE '%@whatsads.test'`);
  } catch (err) {
    console.warn('Remote test accounts cleanup skipped:', err instanceof Error ? err.message : err);
  } finally {
    await pool.end().catch(() => {});
  }
}

async function runSyncDatabaseToPostgres(): Promise<{
  sqliteSynced: boolean;
  postgresSynced: boolean;
  status: 'completed' | 'skipped' | 'failed';
  tablesSynced: number;
  recordsSynced: number;
  reason?: string;
  aggregates: AggregateSyncSummary;
}> {
  const startedAt = new Date().toISOString();
  const r2Backfilled = await backfillLocalMediaAssetsToCloudflareR2().catch(() => 0);
  const aggregates: AggregateSyncSummary = {
    ...syncReferenceAggregates(false),
    r2Backfilled,
  };
  const db = getDb();

  const dbUrl = process.env.DATABASE_URL?.trim();
  if (!dbUrl) {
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

  const pool = new Pool(buildPostgresPoolConfig(dbUrl));
  let client: PoolClient | null = null;

  try {
    const activeClient = await pool.connect();
    client = activeClient;
    const schemaPath = path.resolve(process.cwd(), 'server/db/postgresql.schema.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');

    await activeClient.query('BEGIN');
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

    let tablesSynced = 0;
    let recordsSynced = 0;

    const userIdRemap = new Map<string, string>();
    const publisherIdRemap = new Map<string, string>();
    const walletIdRemap = new Map<string, string>();
    const trackingLinkIdRemap = new Map<string, string>();
    const trackingEventIdRemap = new Map<string, string>();
    const ledgerTxIdRemap = new Map<string, string>();
    const agencyClientIdRemap = new Map<string, string>();

    const remapVal = (map: Map<string, string>, val: unknown): unknown => {
      if (val === null || val === undefined) return val;
      const key = String(val);
      return map.get(key) ?? val;
    };

    const USER_FK_COLS = new Set([
      'user_id',
      'owner_user_id',
      'advertiser_user_id',
      'referrer_user_id',
      'referred_user_id',
      'opened_by_user_id',
      'resolved_by',
      'actor_user_id',
      'created_by',
      'first_approved_by',
      'second_approved_by',
      'agency_user_id',
    ]);

    for (const tableName of ALL_TABLES_ORDER) {
      const safeName = tableName.replace(/"/g, '""');
      const cols = db.prepare(`PRAGMA table_info("${safeName}")`).all() as Array<{ name: string }>;
      if (cols.length === 0) continue;

      const remoteColRes = await activeClient.query(
        `SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
        [tableName]
      );
      const remoteColSet = new Set(remoteColRes.rows.map((r) => String(r.column_name)));
      const integerColSet = new Set(
        remoteColRes.rows
          .filter((r) => ['bigint', 'integer', 'smallint'].includes(String(r.data_type || '').toLowerCase()))
          .map((r) => String(r.column_name))
      );
      const colNames = cols.map((c) => c.name).filter((c) => remoteColSet.has(c));
      if (colNames.length === 0) continue;

      const rawRows = db.prepare(`SELECT * FROM "${safeName}"`).all() as Array<Record<string, unknown>>;
      tablesSynced += 1;

      if (rawRows.length === 0) continue;

      // Apply parent ID remaps to foreign-key columns of each row before conflict checks
      const rows = rawRows.map((orig) => {
        const row: Record<string, unknown> = { ...orig };
        for (const col of colNames) {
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
          } else if (col === 'client_id' && tableName === 'campaigns') {
            row[col] = remapVal(agencyClientIdRemap, row[col]);
          }
        }
        if (tableName === 'wallets' && row.owner_type !== 'platform') {
          row.owner_id = remapVal(userIdRemap, row.owner_id);
        }
        return row;
      });

      // Reconcile secondary UNIQUE constraints against existing remote PostgreSQL rows
      if (tableName === 'users') {
        const existing = await activeClient.query('SELECT id, LOWER(email) AS email, phone FROM users');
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
        const existing = await activeClient.query('SELECT id, token_hash FROM sessions');
        const map = new Map(existing.rows.map((r) => [String(r.token_hash), String(r.id)]));
        for (const row of rows) {
          const matchedId = map.get(String(row.token_hash || ''));
          if (matchedId) row.id = matchedId;
        }
      } else if (tableName === 'organization_members') {
        const existing = await activeClient.query('SELECT id, organization_id, user_id FROM organization_members');
        const map = new Map(existing.rows.map((r) => [`${r.organization_id}|${r.user_id}`, String(r.id)]));
        for (const row of rows) {
          const matchedId = map.get(`${row.organization_id}|${row.user_id}`);
          if (matchedId) row.id = matchedId;
        }
      } else if (tableName === 'agency_clients') {
        const existing = await activeClient.query('SELECT id, share_token FROM agency_clients');
        const map = new Map(existing.rows.map((r) => [String(r.share_token), String(r.id)]));
        for (const row of rows) {
          const matchedId = map.get(String(row.share_token || ''));
          if (matchedId && matchedId !== String(row.id)) {
            agencyClientIdRemap.set(String(row.id), matchedId);
            row.id = matchedId;
          }
        }
      } else if (tableName === 'advertiser_profiles') {
        const existing = await activeClient.query('SELECT id, user_id FROM advertiser_profiles');
        const map = new Map(existing.rows.map((r) => [String(r.user_id), String(r.id)]));
        for (const row of rows) {
          const matchedId = map.get(String(row.user_id || ''));
          if (matchedId) row.id = matchedId;
        }
      } else if (tableName === 'publisher_profiles') {
        const existing = await activeClient.query('SELECT id, user_id FROM publisher_profiles');
        const map = new Map(existing.rows.map((r) => [String(r.user_id), String(r.id)]));
        for (const row of rows) {
          const matchedId = map.get(String(row.user_id || ''));
          if (matchedId && matchedId !== String(row.id)) {
            publisherIdRemap.set(String(row.id), matchedId);
            row.id = matchedId;
          }
        }
      } else if (tableName === 'wallets') {
        const existing = await activeClient.query('SELECT id, owner_type, owner_id, currency FROM wallets');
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
        const existing = await activeClient.query('SELECT id, code FROM tracking_links');
        const map = new Map(existing.rows.map((r) => [String(r.code), String(r.id)]));
        for (const row of rows) {
          const matchedId = map.get(String(row.code || ''));
          if (matchedId && matchedId !== String(row.id)) {
            trackingLinkIdRemap.set(String(row.id), matchedId);
            row.id = matchedId;
          }
        }
      } else if (tableName === 'tracking_events') {
        const existing = await activeClient.query('SELECT id, idempotency_key FROM tracking_events');
        const map = new Map(existing.rows.map((r) => [String(r.idempotency_key), String(r.id)]));
        for (const row of rows) {
          const matchedId = map.get(String(row.idempotency_key || ''));
          if (matchedId && matchedId !== String(row.id)) {
            trackingEventIdRemap.set(String(row.id), matchedId);
            row.id = matchedId;
          }
        }
      } else if (tableName === 'ledger_transactions') {
        const existing = await activeClient.query('SELECT id, idempotency_key FROM ledger_transactions');
        const map = new Map(existing.rows.map((r) => [String(r.idempotency_key), String(r.id)]));
        for (const row of rows) {
          const matchedId = map.get(String(row.idempotency_key || ''));
          if (matchedId && matchedId !== String(row.id)) {
            ledgerTxIdRemap.set(String(row.id), matchedId);
            row.id = matchedId;
          }
        }
      } else if (tableName === 'payments') {
        const existing = await activeClient.query('SELECT id, idempotency_key FROM payments');
        const map = new Map(existing.rows.map((r) => [String(r.idempotency_key), String(r.id)]));
        for (const row of rows) {
          const matchedId = map.get(String(row.idempotency_key || ''));
          if (matchedId) row.id = matchedId;
        }
      } else if (tableName === 'referrals') {
        const existing = await activeClient.query('SELECT id, referred_user_id FROM referrals');
        const map = new Map(existing.rows.map((r) => [String(r.referred_user_id), String(r.id)]));
        for (const row of rows) {
          const matchedId = map.get(String(row.referred_user_id || ''));
          if (matchedId) row.id = matchedId;
        }
      } else if (tableName === 'oauth_accounts') {
        const existing = await activeClient.query('SELECT id, provider, provider_user_id FROM oauth_accounts');
        const map = new Map(existing.rows.map((r) => [`${r.provider}|${r.provider_user_id}`, String(r.id)]));
        for (const row of rows) {
          const matchedId = map.get(`${row.provider}|${row.provider_user_id}`);
          if (matchedId) row.id = matchedId;
        }
      } else if (tableName === 'invoices') {
        const existing = await activeClient.query('SELECT id, invoice_number FROM invoices');
        const map = new Map(existing.rows.map((r) => [String(r.invoice_number), String(r.id)]));
        for (const row of rows) {
          const matchedId = map.get(String(row.invoice_number || ''));
          if (matchedId) row.id = matchedId;
        }
      } else if (tableName === 'advertiser_payment_methods') {
        const existing = await activeClient.query('SELECT id, code FROM advertiser_payment_methods');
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
          if (matchedId) row.id = matchedId;
        }
      } else if (tableName === 'tiktok_video_associations') {
        const existing = await activeClient.query('SELECT id, campaign_id, publisher_id, tiktok_video_id FROM tiktok_video_associations');
        const map = new Map(existing.rows.map((r) => [`${r.campaign_id}|${r.publisher_id}|${r.tiktok_video_id}`, String(r.id)]));
        for (const row of rows) {
          const matchedId = map.get(`${row.campaign_id}|${row.publisher_id}|${row.tiktok_video_id}`);
          if (matchedId) row.id = matchedId;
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
          if (matchedId) row.id = matchedId;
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
          if (matchedId) row.id = matchedId;
        }
      } else if (tableName === 'community_rewards') {
        const existing = await activeClient.query('SELECT id, code FROM community_rewards');
        const map = new Map(existing.rows.map((r) => [String(r.code), String(r.id)]));
        for (const row of rows) {
          const matchedId = map.get(String(row.code || ''));
          if (matchedId) row.id = matchedId;
        }
      } else if (tableName === 'community_certifications') {
        const existing = await activeClient.query('SELECT id, code FROM community_certifications');
        const map = new Map(existing.rows.map((r) => [String(r.code), String(r.id)]));
        for (const row of rows) {
          const matchedId = map.get(String(row.code || ''));
          if (matchedId) row.id = matchedId;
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
        const existing = await activeClient.query('SELECT id, endpoint FROM push_subscriptions');
        const map = new Map(existing.rows.map((r) => [String(r.endpoint), String(r.id)]));
        for (const row of rows) {
          const matchedId = map.get(String(row.endpoint || ''));
          if (matchedId) row.id = matchedId;
        }
      } else if (tableName === 'webauthn_credentials') {
        const existing = await activeClient.query('SELECT id, credential_id FROM webauthn_credentials');
        const map = new Map(existing.rows.map((r) => [String(r.credential_id), String(r.id)]));
        for (const row of rows) {
          const matchedId = map.get(String(row.credential_id || ''));
          if (matchedId) row.id = matchedId;
        }
      } else if (tableName === 'seo_keywords_radar') {
        const existing = await activeClient.query(
          'SELECT id, keyword, country_code, channel_type FROM seo_keywords_radar'
        );
        const map = new Map(
          existing.rows.map((r) => [`${r.keyword}|${r.country_code}|${r.channel_type}`, String(r.id)])
        );
        for (const row of rows) {
          const matchedId = map.get(`${row.keyword}|${row.country_code}|${row.channel_type}`);
          if (matchedId) row.id = matchedId;
        }
      } else if (tableName === 'seo_competitors') {
        const existing = await activeClient.query('SELECT id, domain FROM seo_competitors');
        const map = new Map(existing.rows.map((r) => [String(r.domain), String(r.id)]));
        for (const row of rows) {
          const matchedId = map.get(String(row.domain || ''));
          if (matchedId) row.id = matchedId;
        }
      } else if (tableName === 'seo_daily_audits') {
        const existing = await activeClient.query('SELECT id, audit_date FROM seo_daily_audits');
        const map = new Map(existing.rows.map((r) => [String(r.audit_date), String(r.id)]));
        for (const row of rows) {
          const matchedId = map.get(String(row.audit_date || ''));
          if (matchedId) row.id = matchedId;
        }
      }

      recordsSynced += await upsertTableRowsToPostgres(activeClient, tableName, colNames, integerColSet, rows);
    }

    const finishedAt = new Date().toISOString();
    const runId = randomUUID();
    const detailsJson = JSON.stringify({ aggregates, tablesSynced, recordsSynced });

    await activeClient.query(
      `INSERT INTO data_sync_runs (id, sync_type, target_engine, tables_synced, records_synced, status, details_json, started_at, finished_at)
       VALUES ($1, 'postgres_full_sync', 'postgresql_supabase', $2, $3, 'completed', $4, $5, $6)`,
      [runId, tablesSynced, recordsSynced, detailsJson, startedAt, finishedAt]
    );
    await activeClient.query('COMMIT');

    db.prepare(`
      INSERT INTO data_sync_runs (id, sync_type, target_engine, tables_synced, records_synced, status, details_json, started_at, finished_at)
      VALUES (?, 'postgres_full_sync', 'postgresql_supabase', ?, ?, 'completed', ?, ?, ?)
    `).run(runId, tablesSynced, recordsSynced, detailsJson, startedAt, finishedAt);

    return {
      sqliteSynced: true,
      postgresSynced: true,
      status: 'completed',
      tablesSynced,
      recordsSynced,
      aggregates,
    };
  } catch (err: unknown) {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
    }
    const finishedAt = new Date().toISOString();
    const rawMsg = err instanceof Error ? err.message : 'Erreur synchronisation PostgreSQL/Supabase.';
    const friendlyMsg =
      rawMsg.includes('ENETUNREACH') || rawMsg.includes('EAI_AGAIN') || rawMsg.includes('timeout')
        ? `${rawMsg} — Astuce Supabase : utilisez l'URI "Session pooler" (IPv4) depuis Connect → Session pooler dans Supabase (port 5432 ou 6543) plutôt que l'hôte direct db.*.supabase.co.`
        : rawMsg;

    db.prepare(`
      INSERT INTO data_sync_runs (id, sync_type, target_engine, tables_synced, records_synced, status, details_json, started_at, finished_at)
      VALUES (?, 'postgres_full_sync', 'postgresql_supabase', 0, 0, 'failed', ?, ?, ?)
    `).run(randomUUID(), JSON.stringify({ error: friendlyMsg }), startedAt, finishedAt);
    throw new Error(friendlyMsg);
  } finally {
    client?.release();
    await pool.end().catch(() => {});
  }
}
