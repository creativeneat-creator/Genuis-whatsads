import { randomUUID, createHash } from 'node:crypto';
import { getDb } from '../../db/client.ts';
import { queueIncrementalPostgresRow, schedulePostgresTablesSync } from '../../db/sync.service.ts';
import { getAdminSiteSettings } from '../site/siteConfig.service.ts';
import {
  GENIIS_BRIDGE_CLIENT_ID,
  getBridgeClientById,
  signOutboundWhatsAdsWebhook,
  validateWebhookCallbackUrl,
} from '../bridge/geniisBridge.service.ts';
import { getLedgerReconciliationSnapshot, verifyLedgerIntegrity } from '../finance/ledger.service.ts';

export type CanonicalAssetKind =
  | 'platform'
  | 'website'
  | 'domain'
  | 'local_store'
  | 'social_profile'
  | 'landing_page';

export type RollupScopeType = 'platform' | 'local_store' | 'local_store_aff' | 'web_placement' | 'campaign';

export interface CanonicalAssetSeoSnapshot {
  overallScore: number | null;
  pageSpeedScore: number | null;
  mobileFriendly: boolean | null;
  indexedPages: number | null;
  criticalIssues: number;
  warningIssues: number;
  issuesCount: number;
  recommendationsCount: number;
  topKeywords: string[];
  lastCrawledAt: string | null;
  lastEventType: string | null;
  lastIssueSummary: string | null;
  genuisDashboardUrl: string | null;
  updatedAt: string | null;
}

export interface CanonicalAssetRecord {
  id: string;
  canonicalSiteId: string;
  assetKind: CanonicalAssetKind;
  ownerUserId: string | null;
  organizationId: string | null;
  label: string;
  url: string;
  domain: string;
  countryCode: string;
  verificationStatus: string;
  sourceProduct: string;
  isSelfPlatform: boolean;
  seoSyncStatus: string;
  lastSyncedAt: string | null;
  seoSnapshot: CanonicalAssetSeoSnapshot | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface FeatureFlagRecord {
  flagKey: string;
  enabled: boolean;
  description: string;
  updatedBy: string | null;
  updatedAt: string;
}

export interface RmndSummary {
  currency: string;
  grossMediaSpendMinor: number;
  taxesMinor: number;
  refundsMinor: number;
  invalidationsMinor: number;
  adjustmentsMinor: number;
  directAuthorizedCostsMinor: number;
  rmndMinor: number;
  publisherShareMinor: number;
  whatsadsGrossRevenueMinor: number;
  escrowReservedMinor: number;
  walletsAvailableMinor: number;
  ledgerBalanced: boolean;
  ledgerEntriesCount: number;
  formula: string;
}

const DEFAULT_FEATURE_FLAGS: Array<{ key: string; enabled: boolean; description: string }> = [
  {
    key: 'social_engine_enabled',
    enabled: true,
    description: 'Moteur publicitaire Social (WhatsApp, TikTok, YouTube, Instagram, Facebook, Telegram).',
  },
  {
    key: 'local_commerce_enabled',
    enabled: true,
    description: 'Réseau Local Commerce (mini-vitrines SSR, catalogues, QR codes et commandes WhatsApp vérifiées).',
  },
  {
    key: 'web_ads_enabled',
    enabled: true,
    description: 'Moteur publicitaire Web V1 (Direct Deals, Sponsorship, tag whatsads.js) — isolé du moteur Social.',
  },
  {
    key: 'geniis_asset_sync_enabled',
    enabled: true,
    description: 'Synchronisation du registre canonique d’actifs (WhatsAds + vitrines locales) vers GENIUS/GENIIS SEO.',
  },
  {
    key: 'supabase_low_egress_mode',
    enabled: true,
    description: 'Agrégation journalière compacte (daily_traffic_rollups) limitant l’egress PostgreSQL/Supabase.',
  },
];

function nowIso(): string {
  return new Date().toISOString();
}

function safeParseJson(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function extractDomainFromUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl.trim());
    return u.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function normalizeAssetUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    u.hash = '';
    const str = u.toString();
    return str.endsWith('/') && u.pathname === '/' ? str.slice(0, -1) : str;
  } catch {
    return '';
  }
}

const NON_TRACKABLE_DOMAINS = new Set([
  'wa.me',
  'api.whatsapp.com',
  'chat.whatsapp.com',
  'whatsapp.com',
  't.me',
  'telegram.me',
  'example.com',
  'exemple-boutique.com',
  'whatsads.app',
  'localhost',
  '127.0.0.1',
]);

export function sanitizeExternalHttpUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    const isLocalHttp =
      u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
    if (u.protocol !== 'https:' && (u.protocol !== 'http:' || (!isLocalHttp && u.hostname.length < 3))) {
      return null;
    }
    if (u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function isTrackableExternalWebUrl(rawUrl: string, ownBaseUrl?: string): boolean {
  const normalized = normalizeAssetUrl(rawUrl);
  if (!normalized) return false;
  try {
    const u = new URL(normalized);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    if (!host || !host.includes('.')) return false;
    if (NON_TRACKABLE_DOMAINS.has(host)) return false;
    for (const d of NON_TRACKABLE_DOMAINS) {
      if (host.endsWith(`.${d}`)) return false;
    }
    if (u.pathname.startsWith('/vitrine/')) return false;
    if (ownBaseUrl) {
      const ownHost = extractDomainFromUrl(ownBaseUrl);
      if (ownHost && host === ownHost) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function clampScore(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function toNonNegInt(value: unknown, fallback = 0): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.round(n));
}

export function extractSeoSnapshot(metadata: Record<string, unknown>): CanonicalAssetSeoSnapshot | null {
  const raw = metadata?.seoSnapshot;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const s = raw as Record<string, unknown>;
  const topKeywords = Array.isArray(s.topKeywords)
    ? s.topKeywords
        .filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
        .map((k) => k.trim().slice(0, 60))
        .slice(0, 10)
    : [];
  return {
    overallScore: clampScore(s.overallScore),
    pageSpeedScore: clampScore(s.pageSpeedScore),
    mobileFriendly: typeof s.mobileFriendly === 'boolean' ? s.mobileFriendly : null,
    indexedPages:
      s.indexedPages === null || s.indexedPages === undefined || s.indexedPages === ''
        ? null
        : toNonNegInt(s.indexedPages, 0),
    criticalIssues: toNonNegInt(s.criticalIssues, 0),
    warningIssues: toNonNegInt(s.warningIssues, 0),
    issuesCount: toNonNegInt(s.issuesCount, 0),
    recommendationsCount: toNonNegInt(s.recommendationsCount, 0),
    topKeywords,
    lastCrawledAt: typeof s.lastCrawledAt === 'string' ? s.lastCrawledAt : null,
    lastEventType: typeof s.lastEventType === 'string' ? s.lastEventType : null,
    lastIssueSummary: typeof s.lastIssueSummary === 'string' ? s.lastIssueSummary.slice(0, 220) : null,
    genuisDashboardUrl: sanitizeExternalHttpUrl(s.genuisDashboardUrl),
    updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : null,
  };
}

function mapAssetRow(row: Record<string, unknown>): CanonicalAssetRecord {
  const metadata = safeParseJson(row.metadata_json);
  return {
    id: String(row.id),
    canonicalSiteId: String(row.canonical_site_id),
    assetKind: String(row.asset_kind) as CanonicalAssetKind,
    ownerUserId: row.owner_user_id ? String(row.owner_user_id) : null,
    organizationId: row.organization_id ? String(row.organization_id) : null,
    label: String(row.label || ''),
    url: String(row.url || ''),
    domain: String(row.domain || ''),
    countryCode: String(row.country_code || 'BJ'),
    verificationStatus: String(row.verification_status || 'pending'),
    sourceProduct: String(row.source_product || 'whatsads'),
    isSelfPlatform: Number(row.is_self_platform || 0) === 1,
    seoSyncStatus: String(row.seo_sync_status || 'pending'),
    lastSyncedAt: row.last_synced_at ? String(row.last_synced_at) : null,
    seoSnapshot: extractSeoSnapshot(metadata),
    metadata,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function getCanonicalAssetByIdOrSiteId(idOrSiteId: string): CanonicalAssetRecord | null {
  const clean = String(idOrSiteId || '').trim();
  if (!clean) return null;
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM canonical_assets WHERE canonical_site_id = ? OR id = ? LIMIT 1')
    .get(clean, clean) as Record<string, unknown> | undefined;
  return row ? mapAssetRow(row) : null;
}

export function getSeoSnapshotsByAssetIds(assetIds: string[]): Record<
  string,
  {
    canonicalAssetId: string;
    canonicalSiteId: string;
    seoSyncStatus: string;
    lastSyncedAt: string | null;
    seoSnapshot: CanonicalAssetSeoSnapshot | null;
  }
> {
  const uniqueIds = Array.from(new Set(assetIds.filter((id) => typeof id === 'string' && id.trim().length > 0)));
  if (uniqueIds.length === 0) return {};
  const db = getDb();
  const placeholders = uniqueIds.map(() => '?').join(', ');
  const rows = db
    .prepare(`SELECT id, canonical_site_id, seo_sync_status, last_synced_at, metadata_json FROM canonical_assets WHERE id IN (${placeholders})`)
    .all(...uniqueIds) as Array<Record<string, unknown>>;
  const map: Record<
    string,
    {
      canonicalAssetId: string;
      canonicalSiteId: string;
      seoSyncStatus: string;
      lastSyncedAt: string | null;
      seoSnapshot: CanonicalAssetSeoSnapshot | null;
    }
  > = {};
  for (const row of rows) {
    const id = String(row.id);
    const meta = safeParseJson(row.metadata_json);
    map[id] = {
      canonicalAssetId: id,
      canonicalSiteId: String(row.canonical_site_id),
      seoSyncStatus: String(row.seo_sync_status || 'pending'),
      lastSyncedAt: row.last_synced_at ? String(row.last_synced_at) : null,
      seoSnapshot: extractSeoSnapshot(meta),
    };
  }
  return map;
}

export function recordInboundSeoEvent(params: {
  eventType: 'seo.audit.completed' | 'seo.issue.detected' | 'seo.recommendation.created';
  canonicalAssetIdOrSiteId: string | null;
  payload: Record<string, unknown>;
  idempotencyKey?: string;
}): {
  eventId: string;
  canonicalAssetId: string | null;
  canonicalSiteId: string | null;
  seoSyncStatus: string | null;
  seoSnapshot: CanonicalAssetSeoSnapshot | null;
} {
  const db = getDb();
  const ts = nowIso();
  const payload = params.payload && typeof params.payload === 'object' ? params.payload : {};
  const candidateId =
    (typeof params.canonicalAssetIdOrSiteId === 'string' && params.canonicalAssetIdOrSiteId.trim()) ||
    (typeof payload.canonical_site_id === 'string' && payload.canonical_site_id.trim()) ||
    (typeof payload.canonical_asset_id === 'string' && payload.canonical_asset_id.trim()) ||
    '';

  const assetRow = candidateId
    ? (db
        .prepare('SELECT * FROM canonical_assets WHERE canonical_site_id = ? OR id = ? LIMIT 1')
        .get(candidateId, candidateId) as Record<string, unknown> | undefined)
    : undefined;

  const resolvedAssetId = assetRow ? String(assetRow.id) : null;
  const eventId = queueAssetIntegrationEvent({
    eventType: params.eventType,
    canonicalAssetId: resolvedAssetId,
    direction: 'inbound',
    targetProduct: 'whatsads',
    payload,
    idempotencyKey: params.idempotencyKey,
  });

  if (!assetRow) {
    return {
      eventId,
      canonicalAssetId: null,
      canonicalSiteId: candidateId || null,
      seoSyncStatus: null,
      seoSnapshot: null,
    };
  }

  const meta = safeParseJson(assetRow.metadata_json);
  const existingSnapshot = extractSeoSnapshot(meta);
  const rawKeywords = payload.top_keywords ?? payload.topKeywords;
  const nextKeywords = Array.isArray(rawKeywords)
    ? rawKeywords
        .filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
        .map((k) => k.trim().slice(0, 60))
        .slice(0, 10)
    : existingSnapshot?.topKeywords || [];

  const nextOverallScore =
    clampScore(payload.overall_score ?? payload.overallScore ?? payload.seo_score ?? payload.seoScore) ??
    existingSnapshot?.overallScore ??
    null;
  const nextPageSpeed =
    clampScore(payload.page_speed_score ?? payload.pageSpeedScore) ??
    existingSnapshot?.pageSpeedScore ??
    null;
  const nextMobileFriendly =
    typeof payload.mobile_friendly === 'boolean'
      ? payload.mobile_friendly
      : typeof payload.mobileFriendly === 'boolean'
        ? payload.mobileFriendly
        : existingSnapshot?.mobileFriendly ?? null;
  const nextIndexedPages =
    payload.indexed_pages !== undefined || payload.indexedPages !== undefined
      ? toNonNegInt(payload.indexed_pages ?? payload.indexedPages, existingSnapshot?.indexedPages ?? 0)
      : existingSnapshot?.indexedPages ?? null;

  const nextCriticalIssues =
    payload.critical_issues !== undefined || payload.criticalIssues !== undefined
      ? toNonNegInt(payload.critical_issues ?? payload.criticalIssues, 0)
      : existingSnapshot?.criticalIssues ?? 0;
  const nextWarningIssues =
    payload.warning_issues !== undefined || payload.warningIssues !== undefined
      ? toNonNegInt(payload.warning_issues ?? payload.warningIssues, 0)
      : existingSnapshot?.warningIssues ?? 0;

  let nextIssuesCount = existingSnapshot?.issuesCount ?? 0;
  let nextRecsCount = existingSnapshot?.recommendationsCount ?? 0;
  if (params.eventType === 'seo.audit.completed') {
    nextIssuesCount = nextCriticalIssues + nextWarningIssues;
  } else if (params.eventType === 'seo.issue.detected') {
    nextIssuesCount = Math.max(nextIssuesCount + 1, nextCriticalIssues + nextWarningIssues);
  } else if (params.eventType === 'seo.recommendation.created') {
    nextRecsCount = nextRecsCount + 1;
  }

  const rawIssueSummary = payload.summary ?? payload.message ?? payload.issue ?? payload.title;
  const nextSnapshot: CanonicalAssetSeoSnapshot = {
    overallScore: nextOverallScore,
    pageSpeedScore: nextPageSpeed,
    mobileFriendly: nextMobileFriendly,
    indexedPages: nextIndexedPages,
    criticalIssues: nextCriticalIssues,
    warningIssues: nextWarningIssues,
    issuesCount: nextIssuesCount,
    recommendationsCount: nextRecsCount,
    topKeywords: nextKeywords,
    lastCrawledAt:
      typeof (payload.last_crawled_at ?? payload.lastCrawledAt) === 'string'
        ? String(payload.last_crawled_at ?? payload.lastCrawledAt).slice(0, 40)
        : params.eventType === 'seo.audit.completed'
          ? ts
          : existingSnapshot?.lastCrawledAt || null,
    lastEventType: params.eventType,
    lastIssueSummary:
      typeof rawIssueSummary === 'string' && rawIssueSummary.trim()
        ? rawIssueSummary.trim().slice(0, 220)
        : existingSnapshot?.lastIssueSummary || null,
    genuisDashboardUrl:
      sanitizeExternalHttpUrl(payload.genuis_dashboard_url ?? payload.genuisDashboardUrl ?? payload.dashboard_url) ??
      existingSnapshot?.genuisDashboardUrl ??
      null,
    updatedAt: ts,
  };

  meta.seoSnapshot = nextSnapshot;
  db.prepare(`
    UPDATE canonical_assets
    SET metadata_json = ?, seo_sync_status = 'synced', last_synced_at = ?, updated_at = ?
    WHERE id = ?
  `).run(JSON.stringify(meta), ts, ts, String(assetRow.id));
  schedulePostgresTablesSync(['canonical_assets'], 500);

  return {
    eventId,
    canonicalAssetId: String(assetRow.id),
    canonicalSiteId: String(assetRow.canonical_site_id),
    seoSyncStatus: 'synced',
    seoSnapshot: nextSnapshot,
  };
}

export function ensureDefaultFeatureFlagsSeeded(): void {
  const db = getDb();
  const ts = nowIso();
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO platform_feature_flags (flag_key, enabled, description, updated_by, updated_at)
    VALUES (?, ?, ?, 'system_seed', ?)
  `);
  let changed = false;
  for (const f of DEFAULT_FEATURE_FLAGS) {
    const res = stmt.run(f.key, f.enabled ? 1 : 0, f.description, ts);
    if (res.changes > 0) changed = true;
  }
  if (changed) {
    schedulePostgresTablesSync(['platform_feature_flags'], 800);
  }
}

export function getFeatureFlags(): FeatureFlagRecord[] {
  ensureDefaultFeatureFlagsSeeded();
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM platform_feature_flags ORDER BY flag_key ASC')
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    flagKey: String(r.flag_key),
    enabled: Number(r.enabled || 0) === 1,
    description: String(r.description || ''),
    updatedBy: r.updated_by ? String(r.updated_by) : null,
    updatedAt: String(r.updated_at),
  }));
}

export function isFeatureEnabled(flagKey: string): boolean {
  ensureDefaultFeatureFlagsSeeded();
  const db = getDb();
  const row = db
    .prepare('SELECT enabled FROM platform_feature_flags WHERE flag_key = ?')
    .get(flagKey) as { enabled?: number } | undefined;
  if (!row) return false;
  return Number(row.enabled || 0) === 1;
}

export function setFeatureFlag(flagKey: string, enabled: boolean, actorUserId?: string): FeatureFlagRecord {
  ensureDefaultFeatureFlagsSeeded();
  const db = getDb();
  const ts = nowIso();
  const exists = db
    .prepare('SELECT * FROM platform_feature_flags WHERE flag_key = ?')
    .get(flagKey) as Record<string, unknown> | undefined;
  if (!exists) {
    throw new Error(`Feature flag inconnu : ${flagKey}`);
  }
  db.prepare(`
    UPDATE platform_feature_flags
    SET enabled = ?, updated_by = ?, updated_at = ?
    WHERE flag_key = ?
  `).run(enabled ? 1 : 0, actorUserId || 'admin', ts, flagKey);
  schedulePostgresTablesSync(['platform_feature_flags'], 500);
  return {
    flagKey,
    enabled,
    description: String(exists.description || ''),
    updatedBy: actorUserId || 'admin',
    updatedAt: ts,
  };
}

export function queueAssetIntegrationEvent(params: {
  eventType:
    | 'asset.registered'
    | 'asset.updated'
    | 'asset.verified'
    | 'asset.disabled'
    | 'asset.deleted'
    | 'seo.audit.completed'
    | 'seo.issue.detected'
    | 'seo.recommendation.created';
  canonicalAssetId: string | null;
  direction: 'outbound' | 'inbound';
  targetProduct?: string;
  payload: Record<string, unknown>;
  idempotencyKey?: string;
}): string {
  const db = getDb();
  const id = randomUUID();
  const ts = nowIso();
  const payloadStr = JSON.stringify(params.payload || {});
  const idem =
    params.idempotencyKey ||
    createHash('sha256')
      .update(`${params.direction}|${params.eventType}|${params.canonicalAssetId || ''}|${payloadStr.slice(0, 500)}|${ts.slice(0, 16)}`)
      .digest('hex')
      .slice(0, 40);

  const existing = db
    .prepare('SELECT id FROM asset_integration_events WHERE idempotency_key = ?')
    .get(idem) as { id?: string } | undefined;
  if (existing?.id) return existing.id;

  db.prepare(`
    INSERT INTO asset_integration_events (
      id, idempotency_key, event_type, canonical_asset_id, direction,
      target_product, payload_json, delivery_status, attempts, occurred_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(
    id,
    idem,
    params.eventType,
    params.canonicalAssetId,
    params.direction,
    params.targetProduct || 'geniis_seo',
    payloadStr,
    params.direction === 'inbound' ? 'received' : 'queued',
    ts
  );
  const insertedEv = db
    .prepare('SELECT * FROM asset_integration_events WHERE id = ?')
    .get(id) as Record<string, unknown> | undefined;
  if (insertedEv) {
    queueIncrementalPostgresRow('asset_integration_events', insertedEv);
  }
  return id;
}

export function registerOrUpdateCanonicalAsset(params: {
  canonicalSiteId?: string;
  assetKind: CanonicalAssetKind;
  ownerUserId?: string | null;
  organizationId?: string | null;
  label: string;
  url: string;
  countryCode?: string;
  verificationStatus?: string;
  isSelfPlatform?: boolean;
  metadata?: Record<string, unknown>;
}): CanonicalAssetRecord {
  const db = getDb();
  const ts = nowIso();
  const normalizedUrl = normalizeAssetUrl(params.url);
  if (!normalizedUrl) {
    throw new Error('URL d’actif canonique invalide.');
  }
  const domain = extractDomainFromUrl(normalizedUrl);
  const canonicalSiteId =
    params.canonicalSiteId ||
    `wa_${params.assetKind}_${createHash('sha256').update(`${params.ownerUserId || 'platform'}|${normalizedUrl}`).digest('hex').slice(0, 12)}`;

  const existing = db
    .prepare('SELECT * FROM canonical_assets WHERE canonical_site_id = ?')
    .get(canonicalSiteId) as Record<string, unknown> | undefined;

  if (existing) {
    const nextMeta = { ...safeParseJson(existing.metadata_json), ...(params.metadata || {}) };
    db.prepare(`
      UPDATE canonical_assets
      SET label = ?, url = ?, domain = ?, country_code = ?,
          verification_status = COALESCE(?, verification_status),
          metadata_json = ?, updated_at = ?, seo_sync_status = 'pending'
      WHERE id = ?
    `).run(
      params.label.trim().slice(0, 140),
      normalizedUrl,
      domain,
      (params.countryCode || String(existing.country_code || 'BJ')).toUpperCase().slice(0, 2),
      params.verificationStatus || null,
      JSON.stringify(nextMeta),
      ts,
      String(existing.id)
    );
    queueAssetIntegrationEvent({
      eventType: 'asset.updated',
      canonicalAssetId: String(existing.id),
      direction: 'outbound',
      payload: {
        canonical_site_id: canonicalSiteId,
        asset_kind: params.assetKind,
        url: normalizedUrl,
        domain,
        label: params.label.trim().slice(0, 140),
        is_self_platform: Boolean(params.isSelfPlatform || Number(existing.is_self_platform) === 1),
      },
    });
    schedulePostgresTablesSync(['canonical_assets'], 600);
    const updated = db
      .prepare('SELECT * FROM canonical_assets WHERE id = ?')
      .get(String(existing.id)) as Record<string, unknown>;
    return mapAssetRow(updated);
  }

  const id = randomUUID();
  db.prepare(`
    INSERT INTO canonical_assets (
      id, canonical_site_id, asset_kind, owner_user_id, organization_id,
      label, url, domain, country_code, verification_status, source_product,
      is_self_platform, seo_sync_status, metadata_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'whatsads', ?, 'pending', ?, ?, ?)
  `).run(
    id,
    canonicalSiteId,
    params.assetKind,
    params.ownerUserId || null,
    params.organizationId || null,
    params.label.trim().slice(0, 140),
    normalizedUrl,
    domain,
    (params.countryCode || 'BJ').toUpperCase().slice(0, 2),
    params.verificationStatus || 'verified',
    params.isSelfPlatform ? 1 : 0,
    JSON.stringify(params.metadata || {}),
    ts,
    ts
  );

  queueAssetIntegrationEvent({
    eventType: 'asset.registered',
    canonicalAssetId: id,
    direction: 'outbound',
    payload: {
      canonical_site_id: canonicalSiteId,
      asset_kind: params.assetKind,
      url: normalizedUrl,
      domain,
      label: params.label.trim().slice(0, 140),
      is_self_platform: Boolean(params.isSelfPlatform),
    },
  });
  schedulePostgresTablesSync(['canonical_assets'], 600);

  const created = db
    .prepare('SELECT * FROM canonical_assets WHERE id = ?')
    .get(id) as Record<string, unknown>;
  return mapAssetRow(created);
}

/**
 * Ensures WhatsAds itself is registered in canonical_assets so external GENIUS/GENIIS SEO
 * tracks WhatsAds alongside client websites and Local Commerce storefronts.
 */
export function ensureSelfPlatformCanonicalAsset(baseUrlOverride?: string): CanonicalAssetRecord {
  const cfg = getAdminSiteSettings();
  const envUrl =
    baseUrlOverride ||
    process.env.APP_URL ||
    process.env.PUBLIC_APP_URL ||
    cfg.seoCanonicalUrl ||
    'https://whatsads.onrender.com';
  const normalized = normalizeAssetUrl(envUrl) || 'https://whatsads.onrender.com';

  return registerOrUpdateCanonicalAsset({
    canonicalSiteId: 'wa_platform_self',
    assetKind: 'platform',
    ownerUserId: null,
    organizationId: null,
    label: `${cfg.siteName || 'WhatsAds'} — Plateforme Officielle`,
    url: normalized,
    countryCode: 'BJ',
    verificationStatus: 'verified',
    isSelfPlatform: true,
    metadata: {
      role: 'primary_platform',
      sitemapUrl: `${normalized}/sitemap.xml`,
      robotsUrl: `${normalized}/robots.txt`,
      trackedByGeniisSeo: true,
      internalWarRoomActive: true,
      separationPolicy: 'internal_war_room_plus_external_geniis_tracking',
    },
  });
}

export function listCanonicalAssets(options?: {
  ownerUserId?: string;
  includePlatformSelf?: boolean;
  assetKind?: CanonicalAssetKind;
  limit?: number;
}): CanonicalAssetRecord[] {
  const db = getDb();
  const limit = Math.min(200, Math.max(1, Number(options?.limit || 100)));
  const where: string[] = [];
  const params: Array<string | number> = [];

  if (options?.ownerUserId) {
    if (options.includePlatformSelf) {
      where.push('(owner_user_id = ? OR is_self_platform = 1)');
    } else {
      where.push('owner_user_id = ?');
    }
    params.push(options.ownerUserId);
  }
  if (options?.assetKind) {
    where.push('asset_kind = ?');
    params.push(options.assetKind);
  }

  const sql = `
    SELECT * FROM canonical_assets
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY is_self_platform DESC, updated_at DESC
    LIMIT ?
  `;
  const rows = db.prepare(sql).all(...params, limit) as Array<Record<string, unknown>>;
  return rows.map(mapAssetRow);
}

/**
 * Low-Egress daily rollup incrementer: updates a single compact row per day/scope/country.
 * Dashboards and GENIUS SEO query these rollups instead of scanning raw event streams on Supabase.
 */
export function incrementDailyRollup(params: {
  scopeType: RollupScopeType;
  scopeId: string;
  countryCode?: string;
  views?: number;
  clicks?: number;
  whatsappClicks?: number;
  phoneClicks?: number;
  leads?: number;
  ordersCreated?: number;
  ordersConfirmed?: number;
  revenueMinor?: number;
  date?: string;
}): void {
  const db = getDb();
  const rollupDate = (params.date || nowIso().slice(0, 10)).slice(0, 10);
  const countryCode = (params.countryCode || 'ZZ').toUpperCase().slice(0, 2);
  const id = createHash('sha256')
    .update(`${rollupDate}|${params.scopeType}|${params.scopeId}|${countryCode}`)
    .digest('hex')
    .slice(0, 32);
  const ts = nowIso();

  db.prepare(`
    INSERT INTO daily_traffic_rollups (
      id, rollup_date, scope_type, scope_id, country_code,
      views, clicks, whatsapp_clicks, phone_clicks, leads,
      orders_created, orders_confirmed, revenue_minor, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(rollup_date, scope_type, scope_id, country_code) DO UPDATE SET
      views = views + excluded.views,
      clicks = clicks + excluded.clicks,
      whatsapp_clicks = whatsapp_clicks + excluded.whatsapp_clicks,
      phone_clicks = phone_clicks + excluded.phone_clicks,
      leads = leads + excluded.leads,
      orders_created = orders_created + excluded.orders_created,
      orders_confirmed = orders_confirmed + excluded.orders_confirmed,
      revenue_minor = revenue_minor + excluded.revenue_minor,
      updated_at = excluded.updated_at
  `).run(
    id,
    rollupDate,
    params.scopeType,
    params.scopeId,
    countryCode,
    Math.max(0, Math.round(params.views || 0)),
    Math.max(0, Math.round(params.clicks || 0)),
    Math.max(0, Math.round(params.whatsappClicks || 0)),
    Math.max(0, Math.round(params.phoneClicks || 0)),
    Math.max(0, Math.round(params.leads || 0)),
    Math.max(0, Math.round(params.ordersCreated || 0)),
    Math.max(0, Math.round(params.ordersConfirmed || 0)),
    Math.max(0, Math.round(params.revenueMinor || 0)),
    ts
  );
  schedulePostgresTablesSync(['daily_traffic_rollups'], 1200);
}

export function getRollupTotals(params: {
  scopeType: RollupScopeType;
  scopeId?: string;
  days?: number;
}) {
  const db = getDb();
  const days = Math.min(365, Math.max(1, Number(params.days || 30)));
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

  const row = (
    params.scopeId
      ? db
          .prepare(`
            SELECT
              COALESCE(SUM(views), 0) AS views,
              COALESCE(SUM(clicks), 0) AS clicks,
              COALESCE(SUM(whatsapp_clicks), 0) AS whatsapp_clicks,
              COALESCE(SUM(phone_clicks), 0) AS phone_clicks,
              COALESCE(SUM(leads), 0) AS leads,
              COALESCE(SUM(orders_created), 0) AS orders_created,
              COALESCE(SUM(orders_confirmed), 0) AS orders_confirmed,
              COALESCE(SUM(revenue_minor), 0) AS revenue_minor,
              COUNT(*) AS rollup_rows
            FROM daily_traffic_rollups
            WHERE scope_type = ? AND scope_id = ? AND rollup_date >= ?
          `)
          .get(params.scopeType, params.scopeId, since)
      : db
          .prepare(`
            SELECT
              COALESCE(SUM(views), 0) AS views,
              COALESCE(SUM(clicks), 0) AS clicks,
              COALESCE(SUM(whatsapp_clicks), 0) AS whatsapp_clicks,
              COALESCE(SUM(phone_clicks), 0) AS phone_clicks,
              COALESCE(SUM(leads), 0) AS leads,
              COALESCE(SUM(orders_created), 0) AS orders_created,
              COALESCE(SUM(orders_confirmed), 0) AS orders_confirmed,
              COALESCE(SUM(revenue_minor), 0) AS revenue_minor,
              COUNT(*) AS rollup_rows
            FROM daily_traffic_rollups
            WHERE scope_type = ? AND rollup_date >= ?
          `)
          .get(params.scopeType, since)
  ) as Record<string, unknown>;

  return {
    days,
    views: Number(row?.views || 0),
    clicks: Number(row?.clicks || 0),
    whatsappClicks: Number(row?.whatsapp_clicks || 0),
    phoneClicks: Number(row?.phone_clicks || 0),
    leads: Number(row?.leads || 0),
    ordersCreated: Number(row?.orders_created || 0),
    ordersConfirmed: Number(row?.orders_confirmed || 0),
    revenueMinor: Number(row?.revenue_minor || 0),
    rollupRows: Number(row?.rollup_rows || 0),
  };
}

/**
 * Financial Core transparency (PDF §36.1):
 * RMND = Dépenses média encaissées - taxes - remboursements - invalidations - ajustements - coûts directs autorisés.
 * Strictly read-only, computed from the real double-entry wallets & ledger tables.
 */
export function getRmndFinancialBreakdown(): RmndSummary {
  const db = getDb();
  const integrity = verifyLedgerIntegrity();
  const recon = getLedgerReconciliationSnapshot();

  const spendRow = db
    .prepare(`
      SELECT
        COALESCE(SUM(spent_minor), 0) AS total_spent,
        COALESCE(SUM(reserved_minor), 0) AS total_reserved,
        COALESCE(SUM(available_minor), 0) AS total_available,
        COALESCE(SUM(paid_minor), 0) AS total_paid
      FROM wallets
      WHERE owner_type IN ('advertiser', 'publisher')
    `)
    .get() as Record<string, unknown>;

  const refundsRow = db
    .prepare(`
      SELECT COALESCE(SUM(le.amount_minor), 0) AS total_refunds
      FROM ledger_entries le
      INNER JOIN ledger_transactions lt ON lt.id = le.transaction_id
      WHERE le.direction = 'credit'
        AND lt.tx_type IN ('refund', 'campaign_refund', 'escrow_refund', 'escrow_release')
    `)
    .get() as { total_refunds?: number };

  const payoutRow = db
    .prepare(`
      SELECT COALESCE(SUM(amount_minor), 0) AS total_payouts
      FROM payouts
      WHERE status IN ('paid', 'completed')
    `)
    .get() as { total_payouts?: number };

  const platformRow = db
    .prepare(`
      SELECT COALESCE(SUM(available_minor), 0) AS platform_rev
      FROM wallets
      WHERE owner_type = 'platform'
    `)
    .get() as { platform_rev?: number };

  const grossMediaSpendMinor = Math.max(0, Number(spendRow?.total_spent || 0));
  const refundsMinor = Math.max(0, Number(refundsRow?.total_refunds || 0));
  const taxesMinor = 0;
  const invalidationsMinor = 0;
  const adjustmentsMinor = 0;
  const directAuthorizedCostsMinor = 0;

  const rmndMinor = Math.max(
    0,
    grossMediaSpendMinor - taxesMinor - refundsMinor - invalidationsMinor - adjustmentsMinor - directAuthorizedCostsMinor
  );
  const publisherShareMinor = Math.max(0, Number(payoutRow?.total_payouts || 0) || Number(spendRow?.total_paid || 0));
  const whatsadsGrossRevenueMinor = Math.max(0, Number(platformRow?.platform_rev || 0) || Math.max(0, rmndMinor - publisherShareMinor));

  const ledgerCountRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM ledger_transactions')
    .get() as { cnt?: number };

  return {
    currency: 'XOF',
    grossMediaSpendMinor,
    taxesMinor,
    refundsMinor,
    invalidationsMinor,
    adjustmentsMinor,
    directAuthorizedCostsMinor,
    rmndMinor,
    publisherShareMinor,
    whatsadsGrossRevenueMinor,
    escrowReservedMinor: Math.max(0, Number(spendRow?.total_reserved || 0)),
    walletsAvailableMinor: Math.max(0, Number(spendRow?.total_available || 0)),
    ledgerBalanced: Boolean(integrity.balanced),
    ledgerEntriesCount: Number(ledgerCountRow?.cnt || recon?.recentLedgerEntries?.length || 0),
    formula: 'RMND = dépenses média encaissées − taxes − remboursements − invalidations − ajustements − coûts directs',
  };
}

export async function dispatchQueuedAssetEventsToGeniis(webhookUrlOverride?: string): Promise<{
  attempted: number;
  delivered: number;
  failed: number;
  skippedReason?: string;
}> {
  if (!isFeatureEnabled('geniis_asset_sync_enabled')) {
    return { attempted: 0, delivered: 0, failed: 0, skippedReason: 'geniis_asset_sync_enabled est désactivé.' };
  }

  const client = getBridgeClientById(GENIIS_BRIDGE_CLIENT_ID);
  const candidateUrl =
    validateWebhookCallbackUrl(webhookUrlOverride) ||
    validateWebhookCallbackUrl(process.env.GENIIS_ASSETS_WEBHOOK_URL) ||
    validateWebhookCallbackUrl(process.env.GENIIS_WEBHOOK_URL);

  if (!client || !candidateUrl) {
    return {
      attempted: 0,
      delivered: 0,
      failed: 0,
      skippedReason:
        'URL webhook GENIIS/GENIUS non configurée (les événements restent en file sécurisée et seront lus via GET /api/v1/bridge/assets).',
    };
  }

  const db = getDb();
  const pending = db
    .prepare(`
      SELECT * FROM asset_integration_events
      WHERE direction = 'outbound' AND delivery_status IN ('queued', 'failed') AND attempts < 5
      ORDER BY occurred_at ASC
      LIMIT 25
    `)
    .all() as Array<Record<string, unknown>>;

  let delivered = 0;
  let failed = 0;
  const ts = nowIso();

  for (const ev of pending) {
    const body = JSON.stringify({
      event_id: String(ev.id),
      idempotency_key: String(ev.idempotency_key),
      event_type: String(ev.event_type),
      source_product: 'whatsads',
      occurred_at: String(ev.occurred_at),
      payload: safeParseJson(ev.payload_json),
    });
    const signature = signOutboundWhatsAdsWebhook(body, GENIIS_BRIDGE_CLIENT_ID);
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(candidateUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-WhatsAds-Event': String(ev.event_type),
          'X-WhatsAds-Idempotency-Key': String(ev.idempotency_key),
          'X-WhatsAds-Signature': signature,
        },
        body,
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        delivered += 1;
        db.prepare(`
          UPDATE asset_integration_events
          SET delivery_status = 'delivered', attempts = attempts + 1, last_error = NULL, delivered_at = ?
          WHERE id = ?
        `).run(ts, String(ev.id));
        if (ev.canonical_asset_id) {
          db.prepare(`
            UPDATE canonical_assets SET seo_sync_status = 'synced', last_synced_at = ? WHERE id = ?
          `).run(ts, String(ev.canonical_asset_id));
        }
      } else {
        failed += 1;
        db.prepare(`
          UPDATE asset_integration_events
          SET delivery_status = 'failed', attempts = attempts + 1, last_error = ?
          WHERE id = ?
        `).run(`HTTP ${res.status}`, String(ev.id));
      }
    } catch (err) {
      failed += 1;
      db.prepare(`
        UPDATE asset_integration_events
        SET delivery_status = 'failed', attempts = attempts + 1, last_error = ?
        WHERE id = ?
      `).run(err instanceof Error ? err.message.slice(0, 200) : 'network_error', String(ev.id));
    }
    const updatedEv = db
      .prepare('SELECT * FROM asset_integration_events WHERE id = ?')
      .get(String(ev.id)) as Record<string, unknown> | undefined;
    if (updatedEv) {
      queueIncrementalPostgresRow('asset_integration_events', updatedEv);
    }
  }

  schedulePostgresTablesSync(['canonical_assets'], 800);
  return { attempted: pending.length, delivered, failed };
}

export function getEcosystemV2Overview(baseUrl?: string) {
  ensureDefaultFeatureFlagsSeeded();
  ensureSelfPlatformCanonicalAsset(baseUrl);
  const db = getDb();

  const flags = getFeatureFlags();
  const assets = listCanonicalAssets({ limit: 100 });
  const eventsSummary = db
    .prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN delivery_status = 'queued' THEN 1 ELSE 0 END) AS queued,
        SUM(CASE WHEN delivery_status = 'delivered' THEN 1 ELSE 0 END) AS delivered,
        SUM(CASE WHEN delivery_status = 'failed' THEN 1 ELSE 0 END) AS failed,
        SUM(CASE WHEN direction = 'inbound' THEN 1 ELSE 0 END) AS inbound
      FROM asset_integration_events
    `)
    .get() as Record<string, unknown>;

  const rawEventsCount = db
    .prepare('SELECT (SELECT COUNT(*) FROM business_events) + (SELECT COUNT(*) FROM web_ad_events) + (SELECT COUNT(*) FROM genuis_analytics_events) AS c')
    .get() as { c?: number };
  const rollupRowsCount = db
    .prepare('SELECT COUNT(*) AS c FROM daily_traffic_rollups')
    .get() as { c?: number };
  const bizStats = db
    .prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END) AS published
      FROM businesses
    `)
    .get() as Record<string, unknown>;
  const orderStats = db
    .prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'confirmed_sale' THEN 1 ELSE 0 END) AS confirmed
      FROM business_orders
    `)
    .get() as Record<string, unknown>;

  const webSiteStats = db
    .prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN verification_status = 'verified' THEN 1 ELSE 0 END) AS verified
      FROM websites
    `)
    .get() as Record<string, unknown>;
  const webPlacementCount = db.prepare('SELECT COUNT(*) AS c FROM web_placements WHERE active = 1').get() as { c?: number };
  const webCampCount = db.prepare("SELECT COUNT(*) AS c FROM web_campaigns WHERE status = 'active'").get() as { c?: number };
  const webDealCount = db.prepare("SELECT COUNT(*) AS c FROM web_deals WHERE status = 'active'").get() as { c?: number };
  const webRollup = getRollupTotals({ scopeType: 'web_placement', days: 30 });

  const rmnd = getRmndFinancialBreakdown();
  const rawTotal = Number(rawEventsCount?.c || 0);
  const rollTotal = Number(rollupRowsCount?.c || 0);
  const compressionRatioPct =
    rawTotal > 0 ? Math.max(0, Math.round((1 - rollTotal / Math.max(1, rawTotal)) * 100)) : 100;

  return {
    featureFlags: flags,
    canonicalAssets: assets,
    syncStats: {
      totalEvents: Number(eventsSummary?.total || 0),
      queued: Number(eventsSummary?.queued || 0),
      delivered: Number(eventsSummary?.delivered || 0),
      failed: Number(eventsSummary?.failed || 0),
      inbound: Number(eventsSummary?.inbound || 0),
    },
    localCommerce: {
      totalBusinesses: Number(bizStats?.total || 0),
      publishedBusinesses: Number(bizStats?.published || 0),
      totalOrders: Number(orderStats?.total || 0),
      confirmedSales: Number(orderStats?.confirmed || 0),
    },
    webAds: {
      totalWebsites: Number(webSiteStats?.total || 0),
      verifiedWebsites: Number(webSiteStats?.verified || 0),
      activePlacements: Number(webPlacementCount?.c || 0),
      activeCampaigns: Number(webCampCount?.c || 0),
      activeDeals: Number(webDealCount?.c || 0),
      views30d: webRollup.views,
    },
    supabaseLowEgress: {
      enabled: isFeatureEnabled('supabase_low_egress_mode'),
      rawEventRows: rawTotal,
      compactRollupRows: rollTotal,
      egressReductionEstimatePct: compressionRatioPct,
      coldLogTablesExcluded: [
        'genuis_analytics_events',
        'seo_bot_crawl_logs',
        'business_events',
        'web_ad_events',
        'asset_integration_events',
      ],
    },
    rmnd,
  };
}
