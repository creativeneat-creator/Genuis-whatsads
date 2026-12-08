import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';
import { getDb, withTransaction } from './client.ts';
import { getPgPool, pgQuery } from './postgres.ts';
import { verifyLedgerIntegrity } from '../modules/finance/ledger.service.ts';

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
];

const BOOLEAN_COLS_BY_TABLE: Record<string, Set<string>> = {
  pricing_rules: new Set(['active', 'is_agency_rate']),
  advertiser_payment_methods: new Set(['active']),
  publisher_tier_configs: new Set(['active', 'requires_technical_review']),
  tips_and_tricks: new Set(['active']),
  countries_compliance: new Set(['allow_gender_targeting', 'feexpay_supported', 'crypto_allowed']),
  faq_items: new Set(['active']),
  users: new Set(['email_verified', 'phone_verified', 'mfa_enabled']),
  publisher_profiles: new Set(['is_premium', 'onboarding_completed', 'auto_payout_enabled', 'public_showcase_enabled']),
  publisher_channels: new Set(['active']),
};

const CONFIG_TTL_MS = 25_000;
const GEO_TTL_MS = 60_000;
const CREATOR_TTL_MS = 20_000;
const TRUST_CACHE_TTL_MS = 60_000;

let lastConfigCheckAt = 0;
let lastGeoCheckAt = 0;
let lastKnownGeoVersion: string | null = null;
const lastKnownVersions = new Map<string, string>();
let inFlightConfigRefresh: Promise<void> | null = null;
let inFlightGeoRefresh: Promise<void> | null = null;

const creatorCacheTimestamps = new Map<string, number>();

interface PublicTrustCacheSnapshot {
  ledgerBalanced: boolean;
  ledgerTransactionsCount: number;
  fraudBlockedCount: number;
  activeChannelsCount: number;
  campaignsTotal: number;
  expiresAt: number;
}

let cachedTrustSnapshot: PublicTrustCacheSnapshot | null = null;

export function invalidatePublicTrustCache(): void {
  cachedTrustSnapshot = null;
}

export function getCachedPublicTrustCounters(forceRefresh = false): Omit<PublicTrustCacheSnapshot, 'expiresAt'> {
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
    expiresAt: now + TRUST_CACHE_TTL_MS,
  };

  return {
    ledgerBalanced: cachedTrustSnapshot.ledgerBalanced,
    ledgerTransactionsCount: cachedTrustSnapshot.ledgerTransactionsCount,
    fraudBlockedCount: cachedTrustSnapshot.fraudBlockedCount,
    activeChannelsCount: cachedTrustSnapshot.activeChannelsCount,
    campaignsTotal: cachedTrustSnapshot.campaignsTotal,
  };
}

export function invalidateDynamicConfigCache(tables?: string[]): void {
  lastConfigCheckAt = 0;
  if (!tables || tables.length === 0) {
    lastKnownVersions.clear();
    lastKnownGeoVersion = null;
    lastGeoCheckAt = 0;
    creatorCacheTimestamps.clear();
  } else {
    for (const t of tables) {
      if (t === 'geo_locations') {
        lastKnownGeoVersion = null;
        lastGeoCheckAt = 0;
      } else if (t === 'publisher_profiles' || t === 'publisher_channels') {
        creatorCacheTimestamps.clear();
      } else {
        lastKnownVersions.delete(t);
      }
    }
  }
  invalidatePublicTrustCache();
}

export function markDynamicConfigBootSynced(): void {
  lastConfigCheckAt = Date.now();
  lastGeoCheckAt = Date.now();
}

function normalizeRemoteValue(tableName: string, col: string, val: unknown): string | number | null {
  if (val === undefined || val === null) return null;
  const boolCols = BOOLEAN_COLS_BY_TABLE[tableName];
  if (boolCols?.has(col)) {
    return val === true || Number(val) === 1 ? 1 : 0;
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
  const localCols = db.prepare(`PRAGMA table_info("${safeName}")`).all() as Array<{ name: string }>;
  if (localCols.length === 0) return;
  const localColSet = new Set(localCols.map((c) => c.name));

  withTransaction((database) => {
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
    } else if (reconcileDeletions && (tableName === 'tips_and_tricks' || tableName === 'advertiser_payment_methods')) {
      database.prepare(`DELETE FROM "${safeName}"`).run();
    }
  });
}

async function probeRemoteDynamicVersions(): Promise<Record<string, string> | null> {
  if (!getPgPool()) return null;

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
    // Graceful fallback if table missing on brand-new Postgres before initial sync
    const msg = err instanceof Error ? err.message : String(err || '');
    if (!msg.includes('does not exist') && !msg.includes('42P01')) {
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
      if (spec.name === 'tips_and_tricks' || spec.name === 'advertiser_payment_methods') {
        upsertRemoteRowsIntoSqlite(spec.name, spec.pk, [], spec.reconcileDeletions);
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
 * - Within 25s TTL: 0 Supabase queries, 0 bytes egress.
 * - After 25s TTL: 1 tiny MAX(updated_at)+COUNT probe; ONLY downloads changed tables.
 */
export async function ensureDynamicConfigFreshFromSupabase(force = false): Promise<void> {
  if (!getPgPool()) return;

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
        if (isEmpty && spec.name !== 'tips_and_tricks' && spec.name !== 'advertiser_payment_methods') {
          lastKnownVersions.set(spec.name, remoteVer);
          continue;
        }
        try {
          const remoteRes = await pgQuery<Record<string, unknown>>(`SELECT * FROM "${spec.name}"`);
          if (remoteRes.rows.length > 0 || spec.name === 'tips_and_tricks' || spec.name === 'advertiser_payment_methods') {
            upsertRemoteRowsIntoSqlite(spec.name, spec.pk, remoteRes.rows, spec.reconcileDeletions);
          }
          lastKnownVersions.set(spec.name, remoteVer);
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
  if (!getPgPool() || tableNames.length === 0) return;
  const relevant = DYNAMIC_CONFIG_TABLES.filter((s) => tableNames.includes(s.name));
  if (relevant.length === 0) return;
  const versions = await probeRemoteDynamicVersions();
  if (!versions) return;
  for (const spec of relevant) {
    if (versions[spec.name]) {
      lastKnownVersions.set(spec.name, versions[spec.name]);
    }
  }
  lastConfigCheckAt = Date.now();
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
 * Fetches a single public creator showcase + channels on-demand from Supabase (with 20s RAM TTL)
 * so new or updated creator storefronts work immediately across Cloud Run instances without pulling full tables.
 */
export async function refreshPublicCreatorFromSupabaseIfNeeded(slugOrId: string): Promise<void> {
  if (!getPgPool()) return;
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
      const userRes = await pgQuery<Record<string, unknown>>('SELECT * FROM users WHERE id = $1 LIMIT 1', [userId]);
      if (userRes.rows.length > 0) {
        upsertRemoteRowsIntoSqlite('users', 'id', userRes.rows, false);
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
    console.warn(
      `[WhatsAds Supabase Cache] Creator refresh skipped (${clean}):`,
      err instanceof Error ? err.message : err
    );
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
