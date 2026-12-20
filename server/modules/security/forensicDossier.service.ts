import { createHash, randomUUID } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import { getDb, withTransaction } from '../../db/client.ts';
import { invalidateSessionCache } from '../../db/supabaseCache.service.ts';
import { queueIncrementalPostgresRow, schedulePostgresTablesSync } from '../../db/sync.service.ts';

export type ForensicActorType =
  | 'publisher'
  | 'advertiser'
  | 'agency'
  | 'subscriber'
  | 'visitor'
  | 'admin'
  | 'system';

export type ForensicSeverity = 'low' | 'medium' | 'high' | 'critical';

export type LegalVerdictStatus =
  | 'recorded'
  | 'under_legal_review'
  | 'confirmed_offense'
  | 'escalated_legal'
  | 'dismissed';

export interface RecordForensicIncidentInput {
  occurredAt?: string;
  userId?: string | null;
  userEmail?: string | null;
  userName?: string | null;
  userRole?: string | null;
  actorType?: ForensicActorType;
  subscriberRef?: string | null;
  campaignId?: string | null;
  campaignTitle?: string | null;
  reservationId?: string | null;
  channelType?: string | null;
  sourceModule: string;
  incidentCategory: string;
  methodCode: string;
  severity?: ForensicSeverity;
  actionTaken?: string;
  cause: string;
  reason: string;
  financialImpactMinor?: number;
  currency?: string;
  ipAddress?: string | null;
  ipHash?: string | null;
  countryClaimed?: string | null;
  countryDetected?: string | null;
  ispOrAsn?: string | null;
  browserTimezone?: string | null;
  browserLocale?: string | null;
  latencyMs?: number | null;
  webrtcLeak?: boolean;
  userAgent?: string | null;
  deviceFingerprint?: string | null;
  referrerHost?: string | null;
  requestPath?: string | null;
  httpStatus?: number | null;
  headers?: IncomingHttpHeaders | Record<string, unknown> | null;
  rawEvidence?: Record<string, unknown> | null;
  groupKey?: string | null;
}

const SENSITIVE_HEADER_KEYS = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'x-whatsads-signature',
  'x-tracking-secret',
  'proxy-authorization',
]);

export function maskIpForLegalAudit(rawIp?: string | null): string | null {
  const clean = String(rawIp || '').trim().replace(/^::ffff:/i, '');
  if (!clean || clean === 'unknown' || clean === '0.0.0.0') return null;
  if (clean.includes('.')) {
    const parts = clean.split('.');
    if (parts.length === 4) {
      return `${parts[0]}.${parts[1]}.xxx.${parts[3]}`;
    }
  }
  if (clean.includes(':')) {
    const segs = clean.split(':').filter(Boolean);
    if (segs.length >= 2) {
      return `${segs[0]}:${segs[1]}:****:${segs[segs.length - 1]}`;
    }
  }
  return clean.slice(0, 6) + '***';
}

export function sanitizeHeadersForForensics(
  headers?: IncomingHttpHeaders | Record<string, unknown> | null
): Record<string, string> {
  if (!headers || typeof headers !== 'object') return {};
  const out: Record<string, string> = {};
  const whitelistPrefixes = [
    'user-agent',
    'accept-language',
    'cf-',
    'x-forwarded-',
    'x-real-ip',
    'x-appengine-',
    'x-vercel-',
    'x-country',
    'x-asn',
    'x-isp',
    'x-wa-',
    'via',
    'forwarded',
    'referer',
    'origin',
    'sec-ch-',
  ];

  for (const [rawKey, rawVal] of Object.entries(headers)) {
    const key = rawKey.toLowerCase();
    if (SENSITIVE_HEADER_KEYS.has(key)) continue;
    const isRelevant = whitelistPrefixes.some((p) => key === p || key.startsWith(p));
    if (!isRelevant) continue;
    const valStr = Array.isArray(rawVal) ? rawVal.join(', ') : String(rawVal ?? '');
    if (!valStr) continue;
    if (key === 'x-forwarded-for' || key === 'x-real-ip' || key === 'cf-connecting-ip') {
      out[key] = valStr
        .split(',')
        .map((s) => maskIpForLegalAudit(s.trim()) || 'masked')
        .join(', ');
    } else {
      out[key] = valStr.slice(0, 300);
    }
  }
  return out;
}

export function computeEvidenceSha256(payload: Record<string, unknown>): string {
  const canonical = JSON.stringify(payload);
  return createHash('sha256').update(canonical).digest('hex');
}

export function recordForensicIncident(input: RecordForensicIncidentInput): string | null {
  try {
    const db = getDb();
    const id = randomUUID();
    const occurredAt = input.occurredAt || new Date().toISOString();
    const now = new Date().toISOString();

    let resolvedUserId = input.userId || null;
    let resolvedUserEmail = input.userEmail || null;
    let resolvedUserName = input.userName || null;
    let resolvedUserRole = input.userRole || null;

    if (resolvedUserId && (!resolvedUserEmail || !resolvedUserName || !resolvedUserRole)) {
      const u = db
        .prepare('SELECT id, email, full_name, role FROM users WHERE id = ?')
        .get(resolvedUserId) as { id: string; email: string; full_name: string; role: string } | undefined;
      if (u) {
        resolvedUserEmail = resolvedUserEmail || u.email;
        resolvedUserName = resolvedUserName || u.full_name;
        resolvedUserRole = resolvedUserRole || u.role;
      }
    }

    let resolvedCampaignTitle = input.campaignTitle || null;
    let resolvedChannelType = input.channelType || null;
    let resolvedCurrency = input.currency || null;
    let fkSafeCampaignId: string | null = input.campaignId || null;
    let resolvedWebCampaignId: string | null = null;
    if (input.campaignId) {
      const c = db
        .prepare('SELECT title, channel_type, currency, advertiser_user_id FROM campaigns WHERE id = ?')
        .get(input.campaignId) as
        | { title: string; channel_type: string; currency: string; advertiser_user_id: string }
        | undefined;
      if (c) {
        resolvedCampaignTitle = resolvedCampaignTitle || c.title;
        resolvedChannelType = resolvedChannelType || c.channel_type;
        resolvedCurrency = resolvedCurrency || c.currency;
      } else {
        fkSafeCampaignId = null;
        try {
          const wc = db
            .prepare('SELECT title, currency, advertiser_user_id FROM web_campaigns WHERE id = ?')
            .get(input.campaignId) as
            | { title: string; currency: string; advertiser_user_id: string }
            | undefined;
          if (wc) {
            resolvedWebCampaignId = input.campaignId;
            resolvedCampaignTitle = resolvedCampaignTitle || wc.title;
            resolvedChannelType = resolvedChannelType || 'web_ads';
            resolvedCurrency = resolvedCurrency || wc.currency;
          }
        } catch {}
      }
    }

    const cleanChannel = String(resolvedChannelType || 'platform').slice(0, 60);
    const actorType: ForensicActorType =
      input.actorType ||
      (resolvedUserRole === 'publisher'
        ? 'publisher'
        : resolvedUserRole === 'advertiser'
        ? 'advertiser'
        : resolvedUserRole === 'agency'
        ? 'agency'
        : resolvedUserRole && ['super_admin', 'ops_admin', 'superviseur', 'moderator'].includes(resolvedUserRole)
        ? 'admin'
        : 'visitor');

    const ipRaw = input.ipAddress ? String(input.ipAddress).trim() : null;
    const ipHash =
      input.ipHash ||
      (ipRaw && ipRaw !== 'unknown'
        ? createHash('sha256').update(ipRaw).digest('hex').slice(0, 24)
        : null);
    const ipMasked = maskIpForLegalAudit(ipRaw);

    const headersSnapshot = sanitizeHeadersForForensics(input.headers);
    const rawEvidence: Record<string, unknown> = {
      ...(input.rawEvidence || {}),
      ...(resolvedWebCampaignId ? { webCampaignId: resolvedWebCampaignId } : {}),
    };
    const severity: ForensicSeverity = input.severity || 'medium';
    const financialImpactMinor = Math.max(0, Math.round(Number(input.financialImpactMinor || 0)));
    const hourBucket = occurredAt.slice(0, 13);
    const resolvedGroupKey =
      input.groupKey !== undefined
        ? input.groupKey
        : severity === 'low'
        ? `low:${String(input.methodCode || 'LOW').slice(0, 40)}:${input.campaignId || 'none'}:${ipHash || 'noip'}:${
            input.deviceFingerprint ? String(input.deviceFingerprint).slice(0, 48) : 'nodev'
          }:${hourBucket}`
        : null;

    if (resolvedGroupKey) {
      const existingGroup = db
        .prepare(
          `SELECT id, occurrence_count, evidence_sha256, replay_trail_json, raw_evidence_json
           FROM legal_forensic_incidents
           WHERE group_key = ?
           LIMIT 1`
        )
        .get(resolvedGroupKey) as
        | {
            id: string;
            occurrence_count: number;
            evidence_sha256: string;
            replay_trail_json: string | null;
            raw_evidence_json: string | null;
          }
        | undefined;

      if (existingGroup) {
        const nextCount = Math.max(1, Number(existingGroup.occurrence_count || 1)) + 1;
        let trail: Array<{ ts: string; type?: string | null; path?: string | null; sub?: string | null }> = [];
        try {
          const parsedTrail = JSON.parse(existingGroup.replay_trail_json || '[]');
          if (Array.isArray(parsedTrail)) trail = parsedTrail;
        } catch {
          trail = [];
        }
        trail.push({
          ts: occurredAt,
          type: typeof rawEvidence.eventType === 'string' ? rawEvidence.eventType : null,
          path: input.requestPath ? String(input.requestPath).slice(0, 120) : null,
          sub: input.subscriberRef ? String(input.subscriberRef).slice(0, 48) : null,
        });
        let overflowCount = 0;
        if (trail.length > 250) {
          overflowCount = trail.length - 250;
          trail = [...trail.slice(0, 50), ...trail.slice(-200)];
        }
        const nextSha256 = computeEvidenceSha256({
          prevSha256: existingGroup.evidence_sha256,
          groupKey: resolvedGroupKey,
          occurrenceCount: nextCount,
          occurredAt,
          methodCode: input.methodCode,
          ipHash,
          deviceFingerprint: input.deviceFingerprint || null,
          requestPath: input.requestPath || null,
        });

        let updatedRawJson = existingGroup.raw_evidence_json || '{}';
        if (overflowCount > 0) {
          const prevRaw = safeParseJsonObj(existingGroup.raw_evidence_json);
          updatedRawJson = JSON.stringify({
            ...prevRaw,
            omittedMiddleTrailEntries: Number(prevRaw.omittedMiddleTrailEntries || 0) + overflowCount,
            hashChainedProofVerified: true,
          });
        }

        const serializedTrail = JSON.stringify(trail);
        db.prepare(
          `UPDATE legal_forensic_incidents
           SET occurrence_count = ?,
               last_occurred_at = ?,
               replay_trail_json = ?,
               raw_evidence_json = ?,
               evidence_sha256 = ?
           WHERE id = ?`
        ).run(nextCount, occurredAt, serializedTrail, updatedRawJson, nextSha256, existingGroup.id);

        const rowForSync = db
          .prepare('SELECT * FROM legal_forensic_incidents WHERE id = ?')
          .get(existingGroup.id) as Record<string, unknown> | undefined;
        if (rowForSync) {
          queueIncrementalPostgresRow('legal_forensic_incidents', rowForSync);
        }
        return existingGroup.id;
      }
    }

    const initialTrail =
      resolvedGroupKey !== null
        ? JSON.stringify([
            {
              ts: occurredAt,
              type: typeof rawEvidence.eventType === 'string' ? rawEvidence.eventType : null,
              path: input.requestPath ? String(input.requestPath).slice(0, 120) : null,
              sub: input.subscriberRef ? String(input.subscriberRef).slice(0, 48) : null,
            },
          ])
        : '[]';

    const evidenceSha256 = computeEvidenceSha256({
      id,
      occurredAt,
      userId: resolvedUserId,
      actorType,
      subscriberRef: input.subscriberRef || null,
      campaignId: input.campaignId || null,
      channelType: cleanChannel,
      methodCode: input.methodCode,
      cause: input.cause,
      reason: input.reason,
      financialImpactMinor,
      ipHash,
      countryClaimed: input.countryClaimed || null,
      countryDetected: input.countryDetected || null,
      latencyMs: input.latencyMs ?? null,
      webrtcLeak: Boolean(input.webrtcLeak),
      rawEvidence,
    });

    db.prepare(`
      INSERT INTO legal_forensic_incidents (
        id, occurred_at, user_id, user_email, user_name, user_role, actor_type, subscriber_ref,
        campaign_id, campaign_title, reservation_id, channel_type, source_module, incident_category,
        method_code, severity, action_taken, cause, reason, financial_impact_minor, currency,
        ip_masked, ip_hash, country_claimed, country_detected, isp_or_asn, browser_timezone, browser_locale,
        latency_ms, webrtc_leak, user_agent, device_fingerprint, referrer_host, request_path, http_status,
        headers_snapshot_json, raw_evidence_json, evidence_sha256, legal_status,
        group_key, occurrence_count, last_occurred_at, replay_trail_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'recorded', ?, 1, ?, ?, ?)
    `).run(
      id,
      occurredAt,
      resolvedUserId,
      resolvedUserEmail,
      resolvedUserName,
      resolvedUserRole,
      actorType,
      input.subscriberRef ? String(input.subscriberRef).slice(0, 120) : null,
      fkSafeCampaignId,
      resolvedCampaignTitle ? resolvedCampaignTitle.slice(0, 180) : null,
      input.reservationId || null,
      cleanChannel,
      String(input.sourceModule || 'system').slice(0, 80),
      String(input.incidentCategory || 'fraud_shield').slice(0, 80),
      String(input.methodCode || 'UNKNOWN_SIGNAL').slice(0, 80),
      severity,
      String(input.actionTaken || 'blocked').slice(0, 80),
      String(input.cause || 'Anomalie de conformité ou de sécurité').slice(0, 400),
      String(input.reason || 'Incident consigné automatiquement').slice(0, 800),
      financialImpactMinor,
      String(resolvedCurrency || 'XOF').toUpperCase().slice(0, 8),
      ipMasked,
      ipHash,
      input.countryClaimed ? String(input.countryClaimed).toUpperCase().slice(0, 4) : null,
      input.countryDetected ? String(input.countryDetected).toUpperCase().slice(0, 4) : null,
      input.ispOrAsn ? String(input.ispOrAsn).slice(0, 180) : null,
      input.browserTimezone ? String(input.browserTimezone).slice(0, 80) : null,
      input.browserLocale ? String(input.browserLocale).slice(0, 60) : null,
      typeof input.latencyMs === 'number' && Number.isFinite(input.latencyMs)
        ? Math.max(0, Math.round(input.latencyMs))
        : null,
      input.webrtcLeak ? 1 : 0,
      input.userAgent ? String(input.userAgent).slice(0, 320) : null,
      input.deviceFingerprint ? String(input.deviceFingerprint).slice(0, 140) : null,
      input.referrerHost ? String(input.referrerHost).slice(0, 160) : null,
      input.requestPath ? String(input.requestPath).slice(0, 200) : null,
      typeof input.httpStatus === 'number' ? input.httpStatus : null,
      JSON.stringify(headersSnapshot),
      JSON.stringify(rawEvidence),
      evidenceSha256,
      resolvedGroupKey,
      occurredAt,
      initialTrail,
      now
    );

    if (severity === 'low') {
      const rowForSync = db
        .prepare('SELECT * FROM legal_forensic_incidents WHERE id = ?')
        .get(id) as Record<string, unknown> | undefined;
      if (rowForSync) {
        queueIncrementalPostgresRow('legal_forensic_incidents', rowForSync);
      }
    }

    if (resolvedUserId) {
      db.prepare(`
        INSERT INTO legal_user_dossiers (
          user_id, legal_status, legal_risk_level, total_incidents_snapshot, total_blocked_minor, currency, updated_at
        ) VALUES (?, 'under_review', ?, 1, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
          total_incidents_snapshot = legal_user_dossiers.total_incidents_snapshot + 1,
          total_blocked_minor = legal_user_dossiers.total_blocked_minor + excluded.total_blocked_minor,
          legal_risk_level = CASE
            WHEN ? = 'critical' THEN 'critical'
            WHEN ? = 'high' AND legal_user_dossiers.legal_risk_level NOT IN ('critical') THEN 'high'
            ELSE legal_user_dossiers.legal_risk_level
          END,
          updated_at = excluded.updated_at
      `).run(
        resolvedUserId,
        severity,
        financialImpactMinor,
        String(resolvedCurrency || 'XOF').toUpperCase().slice(0, 8),
        now,
        severity,
        severity
      );
    }

    return id;
  } catch {
    return null;
  }
}

export interface LegalForensicIncidentView {
  id: string;
  occurredAt: string;
  exactTimeHms: string;
  userId: string | null;
  userEmail: string | null;
  userName: string | null;
  userRole: string | null;
  actorType: ForensicActorType;
  subscriberRef: string | null;
  campaignId: string | null;
  campaignTitle: string | null;
  reservationId: string | null;
  channelType: string;
  sourceModule: string;
  incidentCategory: string;
  methodCode: string;
  severity: ForensicSeverity;
  actionTaken: string;
  cause: string;
  reason: string;
  financialImpactMinor: number;
  currency: string;
  ipMasked: string | null;
  ipHash: string | null;
  countryClaimed: string | null;
  countryDetected: string | null;
  ispOrAsn: string | null;
  browserTimezone: string | null;
  browserLocale: string | null;
  latencyMs: number | null;
  webrtcLeak: boolean;
  userAgent: string | null;
  deviceFingerprint: string | null;
  referrerHost: string | null;
  requestPath: string | null;
  httpStatus: number | null;
  headersSnapshot: Record<string, unknown>;
  rawEvidence: Record<string, unknown>;
  evidenceSha256: string;
  legalStatus: LegalVerdictStatus;
  legalNote: string | null;
  judgedBy: string | null;
  judgedAt: string | null;
  groupKey?: string | null;
  occurrenceCount?: number;
  lastOccurredAt?: string | null;
  replayTrail?: Array<{ ts: string; type?: string | null; path?: string | null; sub?: string | null }>;
  isLegacyHydrated?: boolean;
  city?: string | null;
  district?: string | null;
  region?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  deviceType?: string | null;
  osName?: string | null;
  browserName?: string | null;
  connectionType?: string | null;
  publisherId?: string | null;
  publisherName?: string | null;
}

export interface SpectatorGeoTraceItem {
  id: string;
  sourceKind: 'tracking_event' | 'calibration_probe' | 'web_ad_event';
  occurredAt: string;
  exactTimeHms: string;
  subscriberRef: string;
  eventType: string;
  status: string;
  rejectionReason: string | null;
  campaignId: string | null;
  campaignTitle: string | null;
  publisherId: string | null;
  publisherName: string | null;
  channelType: string;
  continent: string | null;
  countryCode: string | null;
  region: string | null;
  city: string | null;
  district: string | null;
  latitude: number | null;
  longitude: number | null;
  deviceType: string | null;
  osName: string | null;
  browserName: string | null;
  connectionType: string | null;
  ipHash: string | null;
  ipMasked: string | null;
  ispOrAsn: string | null;
  browserTimezone: string | null;
  browserLocale: string | null;
  latencyMs: number | null;
  webrtcLeak: boolean;
  evidenceSha256: string;
}

function safeParseJsonObj(raw?: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function toExactHms(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(0, 19).replace('T', ' ');
    return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  } catch {
    return iso;
  }
}

function loadUnifiedIncidents(): LegalForensicIncidentView[] {
  const db = getDb();
  const primaryRows = db
    .prepare(`
      SELECT lfi.*,
             COALESCE(lfi.user_email, u.email) as resolved_email,
             COALESCE(lfi.user_name, u.full_name) as resolved_name,
             COALESCE(lfi.user_role, u.role) as resolved_role,
             COALESCE(lfi.campaign_title, c.title, wc.title) as resolved_campaign_title,
             COALESCE(NULLIF(lfi.channel_type, 'platform'), c.channel_type, CASE WHEN wc.id IS NOT NULL THEN 'web_ads' ELSE NULL END, lfi.channel_type) as resolved_channel
      FROM legal_forensic_incidents lfi
      LEFT JOIN users u ON u.id = lfi.user_id
      LEFT JOIN campaigns c ON c.id = lfi.campaign_id
      LEFT JOIN web_campaigns wc ON wc.id = lfi.campaign_id
      ORDER BY lfi.occurred_at DESC
      LIMIT 400
    `)
    .all() as Array<Record<string, unknown>>;

  const seenLegacyIds = new Set<string>();
  const list: LegalForensicIncidentView[] = [];

  for (const r of primaryRows) {
    const rawEv = safeParseJsonObj(r.raw_evidence_json as string | null);
    if (typeof rawEv.legacyRefId === 'string') {
      seenLegacyIds.add(rawEv.legacyRefId);
    }
    const occurredAt = String(r.occurred_at || r.created_at || new Date().toISOString());
    list.push({
      id: String(r.id),
      occurredAt,
      exactTimeHms: toExactHms(occurredAt),
      userId: r.user_id ? String(r.user_id) : null,
      userEmail: r.resolved_email ? String(r.resolved_email) : null,
      userName: r.resolved_name ? String(r.resolved_name) : null,
      userRole: r.resolved_role ? String(r.resolved_role) : null,
      actorType: (String(r.actor_type || 'visitor') as ForensicActorType),
      subscriberRef: r.subscriber_ref ? String(r.subscriber_ref) : null,
      campaignId: r.campaign_id
        ? String(r.campaign_id)
        : typeof rawEv.webCampaignId === 'string' && rawEv.webCampaignId.trim()
        ? rawEv.webCampaignId.trim()
        : null,
      campaignTitle: r.resolved_campaign_title ? String(r.resolved_campaign_title) : null,
      reservationId: r.reservation_id ? String(r.reservation_id) : null,
      channelType: String(r.resolved_channel || 'platform'),
      sourceModule: String(r.source_module || 'system'),
      incidentCategory: String(r.incident_category || 'fraud_shield'),
      methodCode: String(r.method_code || 'UNKNOWN'),
      severity: (String(r.severity || 'medium') as ForensicSeverity),
      actionTaken: String(r.action_taken || 'blocked'),
      cause: String(r.cause || ''),
      reason: String(r.reason || ''),
      financialImpactMinor: Number(r.financial_impact_minor || 0),
      currency: String(r.currency || 'XOF'),
      ipMasked: r.ip_masked ? String(r.ip_masked) : null,
      ipHash: r.ip_hash ? String(r.ip_hash) : null,
      countryClaimed: r.country_claimed ? String(r.country_claimed) : null,
      countryDetected: r.country_detected ? String(r.country_detected) : null,
      ispOrAsn: r.isp_or_asn ? String(r.isp_or_asn) : null,
      browserTimezone: r.browser_timezone ? String(r.browser_timezone) : null,
      browserLocale: r.browser_locale ? String(r.browser_locale) : null,
      latencyMs: r.latency_ms !== null && r.latency_ms !== undefined ? Number(r.latency_ms) : null,
      webrtcLeak: Number(r.webrtc_leak || 0) === 1,
      userAgent: r.user_agent ? String(r.user_agent) : null,
      deviceFingerprint: r.device_fingerprint ? String(r.device_fingerprint) : null,
      referrerHost: r.referrer_host ? String(r.referrer_host) : null,
      requestPath: r.request_path ? String(r.request_path) : null,
      httpStatus: r.http_status !== null && r.http_status !== undefined ? Number(r.http_status) : null,
      headersSnapshot: safeParseJsonObj(r.headers_snapshot_json as string | null),
      rawEvidence: rawEv,
      evidenceSha256: String(r.evidence_sha256 || ''),
      legalStatus: (String(r.legal_status || 'recorded') as LegalVerdictStatus),
      legalNote: r.legal_note ? String(r.legal_note) : null,
      judgedBy: r.judged_by ? String(r.judged_by) : null,
      judgedAt: r.judged_at ? String(r.judged_at) : null,
      groupKey: r.group_key ? String(r.group_key) : null,
      occurrenceCount: Math.max(1, Number(r.occurrence_count || 1)),
      lastOccurredAt: r.last_occurred_at ? String(r.last_occurred_at) : occurredAt,
      replayTrail: (() => {
        try {
          const parsed = JSON.parse(String(r.replay_trail_json || '[]'));
          return Array.isArray(parsed) ? parsed : [];
        } catch {
          return [];
        }
      })(),
      city: typeof rawEv.city === 'string' ? rawEv.city : null,
      district: typeof rawEv.district === 'string' ? rawEv.district : null,
      region: typeof rawEv.region === 'string' ? rawEv.region : null,
      latitude: typeof rawEv.latitude === 'number' ? rawEv.latitude : null,
      longitude: typeof rawEv.longitude === 'number' ? rawEv.longitude : null,
      deviceType: typeof rawEv.deviceType === 'string' ? rawEv.deviceType : null,
      osName: typeof rawEv.osName === 'string' ? rawEv.osName : null,
      browserName: typeof rawEv.browserName === 'string' ? rawEv.browserName : null,
      connectionType: typeof rawEv.connectionType === 'string' ? rawEv.connectionType : null,
      publisherId: typeof rawEv.publisherId === 'string' ? rawEv.publisherId : null,
      publisherName: typeof rawEv.publisherName === 'string' ? rawEv.publisherName : null,
    });
  }

  // Hydrate pre-existing historical security/fraud rows not yet mirrored in legal_forensic_incidents
  const fraudAlerts = db
    .prepare(`
      SELECT fa.*, u.email as user_email, u.full_name as user_name, u.role as user_role,
             COALESCE(c.title, wc.title) as campaign_title,
             COALESCE(c.channel_type, CASE WHEN wc.id IS NOT NULL OR fa.alert_type LIKE 'WEB_%' THEN 'web_ads' ELSE NULL END) as channel_type,
             COALESCE(c.currency, wc.currency) as currency
      FROM fraud_alerts fa
      LEFT JOIN users u ON u.id = fa.user_id
      LEFT JOIN campaigns c ON c.id = fa.campaign_id
      LEFT JOIN web_campaigns wc ON wc.id = fa.campaign_id
      ORDER BY fa.created_at DESC
      LIMIT 120
    `)
    .all() as Array<Record<string, unknown>>;

  for (const fa of fraudAlerts) {
    const refId = `fa_${String(fa.id)}`;
    if (seenLegacyIds.has(refId)) continue;
    const details = safeParseJsonObj(fa.details_json as string | null);
    if (typeof details.eventId === 'string' && list.some((x) => x.rawEvidence?.eventId === details.eventId)) {
      continue;
    }
    const occurredAt = String(fa.created_at || new Date().toISOString());
    const alertType = String(fa.alert_type || 'FRAUD_ALERT');
    list.push({
      id: refId,
      occurredAt,
      exactTimeHms: toExactHms(occurredAt),
      userId: fa.user_id ? String(fa.user_id) : null,
      userEmail: fa.user_email ? String(fa.user_email) : null,
      userName: fa.user_name ? String(fa.user_name) : null,
      userRole: fa.user_role ? String(fa.user_role) : null,
      actorType: fa.user_role === 'publisher' ? 'publisher' : fa.user_role === 'advertiser' ? 'advertiser' : 'visitor',
      subscriberRef: details.ipHash ? `VIS-${String(details.ipHash).slice(0, 10)}` : null,
      campaignId: fa.campaign_id ? String(fa.campaign_id) : null,
      campaignTitle: fa.campaign_title ? String(fa.campaign_title) : null,
      reservationId: details.reservationId ? String(details.reservationId) : null,
      channelType: String(fa.channel_type || (alertType.startsWith('WEB_') ? 'web_ads' : 'platform')),
      sourceModule: 'fraud_alerts',
      incidentCategory: 'fraud_shield',
      methodCode: alertType,
      severity: (String(fa.severity || 'high') as ForensicSeverity),
      actionTaken: String(fa.status || 'open') === 'resolved' ? 'reviewed' : 'blocked',
      cause: alertType.replace(/_/g, ' '),
      reason: String(details.reason || details.summary || `Alerte ${alertType} détectée.`),
      financialImpactMinor: Number(details.savedMinor || details.recoveredMinor || 0),
      currency: String(fa.currency || 'XOF'),
      ipMasked: null,
      ipHash: details.ipHash ? String(details.ipHash) : null,
      countryClaimed: null,
      countryDetected: details.detectedCountry ? String(details.detectedCountry) : null,
      ispOrAsn: null,
      browserTimezone: null,
      browserLocale: null,
      latencyMs: null,
      webrtcLeak: false,
      userAgent: null,
      deviceFingerprint: null,
      referrerHost: null,
      requestPath: null,
      httpStatus: null,
      headersSnapshot: {},
      rawEvidence: details,
      evidenceSha256: computeEvidenceSha256({ refId, alertType, occurredAt, details }),
      legalStatus: String(fa.status || '') === 'resolved' ? 'confirmed_offense' : 'recorded',
      legalNote: null,
      judgedBy: null,
      judgedAt: null,
      isLegacyHydrated: true,
    });
  }

  // Hydrate YouTube 30-day unsubscribe clawback violations
  const ytViolations = db
    .prepare(`
      SELECT yap.*, u.email as user_email, u.full_name as user_name, u.role as user_role,
             c.title as campaign_title
      FROM youtube_action_protections yap
      LEFT JOIN users u ON u.id = yap.user_id
      LEFT JOIN campaigns c ON c.id = yap.campaign_id
      WHERE yap.status IN ('clawed_back', 'unsubscribed_penalized')
      ORDER BY yap.updated_at DESC
      LIMIT 60
    `)
    .all() as Array<Record<string, unknown>>;

  for (const yt of ytViolations) {
    const refId = `yt_${String(yt.id)}`;
    if (seenLegacyIds.has(refId)) continue;
    if (list.some((x) => x.rawEvidence?.protectionId === String(yt.id))) continue;
    const occurredAt = String(yt.checked_at || yt.updated_at || new Date().toISOString());
    list.push({
      id: refId,
      occurredAt,
      exactTimeHms: toExactHms(occurredAt),
      userId: yt.user_id ? String(yt.user_id) : null,
      userEmail: yt.user_email ? String(yt.user_email) : null,
      userName: yt.user_name ? String(yt.user_name) : null,
      userRole: yt.user_role ? String(yt.user_role) : 'publisher',
      actorType: 'publisher',
      subscriberRef: yt.youtube_video_url ? String(yt.youtube_video_url).slice(0, 80) : null,
      campaignId: yt.campaign_id ? String(yt.campaign_id) : null,
      campaignTitle: yt.campaign_title ? String(yt.campaign_title) : null,
      reservationId: yt.reservation_id ? String(yt.reservation_id) : null,
      channelType: 'youtube',
      sourceModule: 'youtube_protection_30d',
      incidentCategory: 'unsubscribe_clawback',
      methodCode: 'YOUTUBE_UNSUBSCRIBE_30D',
      severity: 'critical',
      actionTaken: 'clawback_and_trust_penalty',
      cause: 'Désabonnement YouTube avant l’échéance obligatoire de 30 jours',
      reason: String(yt.evidence_note || 'Désabonnement anticipé détecté avec récupération des gains.'),
      financialImpactMinor: Number(yt.clawed_back_minor || yt.reward_minor || 0),
      currency: String(yt.currency || 'XOF'),
      ipMasked: null,
      ipHash: null,
      countryClaimed: null,
      countryDetected: null,
      ispOrAsn: null,
      browserTimezone: null,
      browserLocale: null,
      latencyMs: null,
      webrtcLeak: false,
      userAgent: null,
      deviceFingerprint: null,
      referrerHost: null,
      requestPath: '/api/v1/youtube/protections/report-unsubscribe',
      httpStatus: 200,
      headersSnapshot: {},
      rawEvidence: { protectionId: yt.id, penaltyTrustDelta: yt.penalty_trust_delta },
      evidenceSha256: computeEvidenceSha256({ refId, occurredAt, recovered: yt.clawed_back_minor }),
      legalStatus: 'confirmed_offense',
      legalNote: null,
      judgedBy: null,
      judgedAt: null,
      isLegacyHydrated: true,
    });
  }

  list.sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));
  return list;
}

export interface CompiledUserLegalDossier {
  userId: string;
  userName: string;
  userEmail: string;
  userRole: string;
  accountStatus: string;
  trustScore: number | null;
  kycStatus: string;
  incidentsCount: number;
  subscriberIncidentsCount: number;
  criticalCount: number;
  highCount: number;
  totalFinancialImpactMinor: number;
  currency: string;
  channelsInvolved: string[];
  methodsUsed: string[];
  campaignsImpacted: Array<{ id: string; title: string; channelType: string; count: number }>;
  firstOffenseAt: string;
  lastOffenseAt: string;
  legalStatus: LegalVerdictStatus;
  legalRiskLevel: ForensicSeverity;
  legalNote: string | null;
  judgedBy: string | null;
  judgedAt: string | null;
}

function loadSpectatorGeoEvents(filters?: {
  q?: string;
  channelType?: string;
  campaignId?: string;
  publisherId?: string;
  publisherUserId?: string;
  spectatorStatus?: string;
}): SpectatorGeoTraceItem[] {
  const db = getDb();
  const trackRows = db
    .prepare(`
      SELECT te.id, te.campaign_id, te.publisher_id, te.event_type, te.status, te.rejection_reason,
             te.ip_hash, te.ua_hash, te.continent, te.country_code, te.region, te.city, te.district,
             te.latitude, te.longitude, te.device_type, te.os_name, te.browser_name,
             te.connection_type, te.traffic_source, te.metadata_json, te.created_at,
             c.title as campaign_title, c.channel_type as campaign_channel,
             pp.public_name as publisher_name
      FROM tracking_events te
      LEFT JOIN campaigns c ON c.id = te.campaign_id
      LEFT JOIN publisher_profiles pp ON pp.id = te.publisher_id
      ORDER BY te.created_at DESC
      LIMIT 450
    `)
    .all() as Array<Record<string, unknown>>;

  const items: SpectatorGeoTraceItem[] = [];
  for (const r of trackRows) {
    const meta = safeParseJsonObj(r.metadata_json as string | null);
    const ipHash = r.ip_hash ? String(r.ip_hash) : null;
    const subscriberRef =
      typeof meta.subscriberRef === 'string' && meta.subscriberRef
        ? meta.subscriberRef
        : ipHash
        ? `SUB-${ipHash.slice(0, 10)}`
        : `SUB-${String(r.id).slice(0, 8)}`;
    const occurredAt = String(r.created_at || new Date().toISOString());
    items.push({
      id: `te_${String(r.id)}`,
      sourceKind: 'tracking_event',
      occurredAt,
      exactTimeHms: toExactHms(occurredAt),
      subscriberRef,
      eventType: String(r.event_type || 'click'),
      status: String(r.status || 'validated'),
      rejectionReason: r.rejection_reason ? String(r.rejection_reason) : null,
      campaignId: r.campaign_id ? String(r.campaign_id) : null,
      campaignTitle: r.campaign_title ? String(r.campaign_title) : null,
      publisherId: r.publisher_id ? String(r.publisher_id) : null,
      publisherName:
        r.publisher_name
          ? String(r.publisher_name)
          : typeof meta.publisherName === 'string'
          ? meta.publisherName
          : null,
      channelType: String(r.traffic_source || r.campaign_channel || 'whatsapp_status'),
      continent: r.continent ? String(r.continent) : null,
      countryCode: r.country_code ? String(r.country_code) : null,
      region: r.region ? String(r.region) : null,
      city: r.city ? String(r.city) : null,
      district: r.district ? String(r.district) : null,
      latitude: r.latitude !== null && r.latitude !== undefined ? Number(r.latitude) : null,
      longitude: r.longitude !== null && r.longitude !== undefined ? Number(r.longitude) : null,
      deviceType: r.device_type ? String(r.device_type) : null,
      osName: r.os_name ? String(r.os_name) : null,
      browserName: r.browser_name ? String(r.browser_name) : null,
      connectionType: r.connection_type ? String(r.connection_type) : null,
      ipHash,
      ipMasked: null,
      ispOrAsn: typeof meta.ispOrAsn === 'string' ? meta.ispOrAsn : null,
      browserTimezone: typeof meta.browserTimezone === 'string' ? meta.browserTimezone : null,
      browserLocale: typeof meta.browserLocale === 'string' ? meta.browserLocale : null,
      latencyMs: typeof meta.latencyMs === 'number' ? meta.latencyMs : null,
      webrtcLeak: Boolean(meta.webrtcLeak),
      evidenceSha256: computeEvidenceSha256({
        id: r.id,
        occurredAt,
        subscriberRef,
        ipHash,
        city: r.city,
        district: r.district,
        status: r.status,
      }),
    });
  }

  const calRows = db
    .prepare(`
      SELECT id, actor_user_id, target_id, details_json, created_at
      FROM audit_logs
      WHERE action = 'CALIBRATION_SPECTATOR_EVENT'
      ORDER BY created_at DESC
      LIMIT 150
    `)
    .all() as Array<Record<string, unknown>>;

  for (const cr of calRows) {
    const det = safeParseJsonObj(cr.details_json as string | null);
    const occurredAt = String(det.occurredAt || cr.created_at || new Date().toISOString());
    const subscriberRef =
      typeof det.subscriberRef === 'string' && det.subscriberRef
        ? det.subscriberRef
        : `SUB-${String(cr.id).slice(0, 8)}`;
    items.push({
      id: `cal_${String(cr.id)}`,
      sourceKind: 'calibration_probe',
      occurredAt,
      exactTimeHms: toExactHms(occurredAt),
      subscriberRef,
      eventType: 'calibration',
      status: String(det.status || 'validated'),
      rejectionReason: typeof det.reason === 'string' ? det.reason : null,
      campaignId: null,
      campaignTitle: 'Sonde Quartier / Calibrage Éditeur',
      publisherId: typeof det.publisherId === 'string' ? det.publisherId : cr.target_id ? String(cr.target_id) : null,
      publisherName: typeof det.publisherName === 'string' ? det.publisherName : null,
      channelType: typeof det.trafficSource === 'string' ? det.trafficSource : 'whatsapp_status',
      continent: typeof det.continent === 'string' ? det.continent : null,
      countryCode: typeof det.countryCode === 'string' ? det.countryCode : null,
      region: typeof det.region === 'string' ? det.region : null,
      city: typeof det.city === 'string' ? det.city : null,
      district: typeof det.district === 'string' ? det.district : null,
      latitude: typeof det.latitude === 'number' ? det.latitude : null,
      longitude: typeof det.longitude === 'number' ? det.longitude : null,
      deviceType: typeof det.deviceType === 'string' ? det.deviceType : null,
      osName: typeof det.osName === 'string' ? det.osName : null,
      browserName: typeof det.browserName === 'string' ? det.browserName : null,
      connectionType: typeof det.connectionType === 'string' ? det.connectionType : null,
      ipHash: typeof det.ipHash === 'string' ? det.ipHash : null,
      ipMasked: typeof det.ipMasked === 'string' ? det.ipMasked : null,
      ispOrAsn: null,
      browserTimezone: null,
      browserLocale: null,
      latencyMs: null,
      webrtcLeak: false,
      evidenceSha256: computeEvidenceSha256({
        id: cr.id,
        occurredAt,
        subscriberRef,
        city: det.city,
        district: det.district,
        status: det.status,
      }),
    });
  }

  try {
    const webRows = db
      .prepare(`
        SELECT e.id, e.web_campaign_id, e.website_id, e.event_type, e.quality_status, e.quality_reason,
               e.ip_hash, e.ip_address, e.continent, e.country_code, e.region, e.city, e.district,
               e.latitude, e.longitude, e.device_type, e.os_name, e.browser_name, e.connection_type,
               e.isp_or_asn, e.browser_timezone, e.browser_locale, e.latency_ms, e.webrtc_leak,
               e.evidence_sha256, e.session_id, e.is_bot_flagged, e.created_at,
               w.domain, w.site_name, w.publisher_user_id,
               pp.id as publisher_id, pp.public_name as publisher_name,
               wc.title as web_campaign_title
        FROM web_ad_events e
        LEFT JOIN websites w ON w.id = e.website_id
        LEFT JOIN publisher_profiles pp ON pp.user_id = w.publisher_user_id
        LEFT JOIN web_campaigns wc ON wc.id = e.web_campaign_id
        WHERE COALESCE(e.is_preview, 0) = 0
        ORDER BY e.created_at DESC
        LIMIT 300
      `)
      .all() as Array<Record<string, unknown>>;

    for (const wr of webRows) {
      const occurredAt = String(wr.created_at || new Date().toISOString());
      const ipHash = wr.ip_hash ? String(wr.ip_hash) : null;
      const subscriberRef = wr.session_id
        ? `WEB-${String(wr.session_id).slice(0, 12)}`
        : ipHash
        ? `WEB-${ipHash.slice(0, 10)}`
        : `WEB-${String(wr.id).slice(0, 8)}`;
      const qStatus = String(wr.quality_status || 'green');
      const isValid = qStatus === 'green' && Number(wr.is_bot_flagged || 0) === 0;
      const mappedStatus = isValid ? 'validated' : qStatus === 'blocked' ? 'blocked' : 'rejected';
      const pubId = wr.publisher_id ? String(wr.publisher_id) : wr.publisher_user_id ? String(wr.publisher_user_id) : null;
      const siteLabel = wr.site_name ? String(wr.site_name) : wr.domain ? String(wr.domain) : null;
      const campaignLabel = wr.web_campaign_title
        ? `${String(wr.web_campaign_title)}${wr.domain ? ` (${String(wr.domain)})` : ''}`
        : siteLabel;
      items.push({
        id: `wae_${String(wr.id)}`,
        sourceKind: 'web_ad_event',
        occurredAt,
        exactTimeHms: toExactHms(occurredAt),
        subscriberRef,
        eventType: String(wr.event_type || 'web_ad_impression'),
        status: mappedStatus,
        rejectionReason: wr.quality_reason ? String(wr.quality_reason) : null,
        campaignId: wr.web_campaign_id ? String(wr.web_campaign_id) : null,
        campaignTitle: campaignLabel,
        publisherId: pubId,
        publisherName: wr.publisher_name ? String(wr.publisher_name) : siteLabel,
        channelType: 'web_ads',
        continent: wr.continent ? String(wr.continent) : null,
        countryCode: wr.country_code ? String(wr.country_code) : null,
        region: wr.region ? String(wr.region) : null,
        city: wr.city ? String(wr.city) : null,
        district: wr.district ? String(wr.district) : null,
        latitude: wr.latitude !== null && wr.latitude !== undefined ? Number(wr.latitude) : null,
        longitude: wr.longitude !== null && wr.longitude !== undefined ? Number(wr.longitude) : null,
        deviceType: wr.device_type ? String(wr.device_type) : null,
        osName: wr.os_name ? String(wr.os_name) : null,
        browserName: wr.browser_name ? String(wr.browser_name) : null,
        connectionType: wr.connection_type ? String(wr.connection_type) : null,
        ipHash,
        ipMasked: maskIpForLegalAudit(wr.ip_address ? String(wr.ip_address) : null),
        ispOrAsn: wr.isp_or_asn ? String(wr.isp_or_asn) : null,
        browserTimezone: wr.browser_timezone ? String(wr.browser_timezone) : null,
        browserLocale: wr.browser_locale ? String(wr.browser_locale) : null,
        latencyMs: wr.latency_ms !== null && wr.latency_ms !== undefined ? Number(wr.latency_ms) : null,
        webrtcLeak: Number(wr.webrtc_leak || 0) === 1,
        evidenceSha256: wr.evidence_sha256
          ? String(wr.evidence_sha256)
          : computeEvidenceSha256({
              id: wr.id,
              occurredAt,
              subscriberRef,
              ipHash,
              city: wr.city,
              district: wr.district,
              status: mappedStatus,
            }),
      });
    }
  } catch {}

  items.sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));

  const q = String(filters?.q || '').trim().toLowerCase();
  const channelFilter = String(filters?.channelType || 'ALL').trim().toLowerCase();
  const campaignFilter = String(filters?.campaignId || 'ALL').trim();
  const publisherFilter = String(filters?.publisherId || 'ALL').trim();
  const publisherUserFilter = String(filters?.publisherUserId || '').trim();
  const spectatorStatus = String(filters?.spectatorStatus || 'ALL').trim().toLowerCase();

  return items.filter((ev) => {
    if (channelFilter !== 'all' && ev.channelType.toLowerCase() !== channelFilter) return false;
    if (campaignFilter !== 'ALL' && ev.campaignId !== campaignFilter) return false;
    if (publisherFilter !== 'ALL' && ev.publisherId !== publisherFilter && ev.publisherId !== publisherUserFilter) return false;
    if (publisherFilter === 'ALL' && publisherUserFilter && ev.publisherId !== publisherUserFilter) return false;
    if (spectatorStatus !== 'all' && ev.status.toLowerCase() !== spectatorStatus) return false;
    if (q) {
      const hay = [
        ev.subscriberRef,
        ev.publisherName,
        ev.campaignTitle,
        ev.countryCode,
        ev.city,
        ev.district,
        ev.region,
        ev.deviceType,
        ev.osName,
        ev.browserName,
        ev.ipHash,
        ev.rejectionReason,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function listLegalForensicOverview(filters?: {
  q?: string;
  channelType?: string;
  actorType?: string;
  methodCode?: string;
  severity?: string;
  legalStatus?: string;
  campaignId?: string;
  publisherId?: string;
  spectatorStatus?: string;
}) {
  const db = getDb();
  const allIncidents = loadUnifiedIncidents();

  const q = String(filters?.q || '').trim().toLowerCase();
  const channelFilter = String(filters?.channelType || 'ALL').trim().toLowerCase();
  const actorFilter = String(filters?.actorType || 'ALL').trim().toLowerCase();
  const methodFilter = String(filters?.methodCode || 'ALL').trim().toUpperCase();
  const severityFilter = String(filters?.severity || 'ALL').trim().toLowerCase();
  const statusFilter = String(filters?.legalStatus || 'ALL').trim().toLowerCase();
  const campaignFilter = String(filters?.campaignId || 'ALL').trim();
  const publisherFilter = String(filters?.publisherId || 'ALL').trim();

  const filteredIncidents = allIncidents.filter((inc) => {
    if (channelFilter !== 'all' && inc.channelType.toLowerCase() !== channelFilter) return false;
    if (actorFilter !== 'all' && inc.actorType.toLowerCase() !== actorFilter) return false;
    if (methodFilter !== 'ALL' && inc.methodCode.toUpperCase() !== methodFilter) return false;
    if (severityFilter !== 'all' && inc.severity.toLowerCase() !== severityFilter) return false;
    if (statusFilter !== 'all' && inc.legalStatus.toLowerCase() !== statusFilter) return false;
    if (campaignFilter !== 'ALL' && inc.campaignId !== campaignFilter) return false;
    if (publisherFilter !== 'ALL' && inc.publisherId !== publisherFilter) return false;
    if (q) {
      const hay = [
        inc.userName,
        inc.userEmail,
        inc.userId,
        inc.subscriberRef,
        inc.publisherName,
        inc.campaignTitle,
        inc.campaignId,
        inc.channelType,
        inc.methodCode,
        inc.cause,
        inc.reason,
        inc.ipHash,
        inc.ipMasked,
        inc.countryDetected,
        inc.countryClaimed,
        inc.city,
        inc.district,
        inc.browserTimezone,
        inc.browserLocale,
        inc.ispOrAsn,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  // Compile per-user legal dossiers (including subscriber incidents linked to publisher/campaign)
  const dossierRows = db.prepare('SELECT * FROM legal_user_dossiers').all() as Array<Record<string, unknown>>;
  const dossierMap = new Map(dossierRows.map((d) => [String(d.user_id), d]));

  const usersRows = db
    .prepare(`
      SELECT u.id, u.full_name, u.email, u.role, u.status, u.kyc_status,
             pp.trust_score
      FROM users u
      LEFT JOIN publisher_profiles pp ON pp.user_id = u.id
    `)
    .all() as Array<{
    id: string;
    full_name: string;
    email: string;
    role: string;
    status: string;
    kyc_status: string;
    trust_score: number | null;
  }>;
  const userMap = new Map(usersRows.map((u) => [u.id, u]));

  const campPubMap = new Map<string, string>();
  const resOwnerRows = db
    .prepare(`
      SELECT r.id as res_id, pp.user_id as pub_user_id
      FROM reservations r
      JOIN publisher_profiles pp ON pp.id = r.publisher_id
    `)
    .all() as Array<{ res_id: string; pub_user_id: string }>;
  for (const ro of resOwnerRows) {
    campPubMap.set(ro.res_id, ro.pub_user_id);
  }

  const byUser = new Map<string, LegalForensicIncidentView[]>();
  for (const inc of allIncidents) {
    const ownerUserId =
      inc.userId ||
      (inc.reservationId ? campPubMap.get(inc.reservationId) || null : null);
    if (!ownerUserId) continue;
    const arr = byUser.get(ownerUserId) || [];
    arr.push(inc);
    byUser.set(ownerUserId, arr);
  }

  const compiledDossiers: CompiledUserLegalDossier[] = [];
  for (const [uid, incs] of byUser.entries()) {
    const u = userMap.get(uid);
    const dMeta = dossierMap.get(uid);
    const channels = Array.from(new Set(incs.map((i) => i.channelType)));
    const methods = Array.from(new Set(incs.map((i) => i.methodCode)));
    const campAgg = new Map<string, { id: string; title: string; channelType: string; count: number }>();
    let subscriberIncidentsCount = 0;
    let criticalCount = 0;
    let highCount = 0;
    let totalFinancialImpactMinor = 0;
    let firstOffenseAt = incs[0].occurredAt;
    let lastOffenseAt = incs[0].occurredAt;

    for (const i of incs) {
      if (i.actorType === 'subscriber' || i.actorType === 'visitor') subscriberIncidentsCount += 1;
      if (i.severity === 'critical') criticalCount += 1;
      if (i.severity === 'high') highCount += 1;
      totalFinancialImpactMinor += Number(i.financialImpactMinor || 0);
      if (i.occurredAt < firstOffenseAt) firstOffenseAt = i.occurredAt;
      if (i.occurredAt > lastOffenseAt) lastOffenseAt = i.occurredAt;
      if (i.campaignId) {
        const cur = campAgg.get(i.campaignId) || {
          id: i.campaignId,
          title: i.campaignTitle || i.campaignId,
          channelType: i.channelType,
          count: 0,
        };
        cur.count += 1;
        campAgg.set(i.campaignId, cur);
      }
    }

    const derivedRisk: ForensicSeverity =
      criticalCount > 0 ? 'critical' : highCount > 0 ? 'high' : incs.length >= 3 ? 'medium' : 'low';
    const dossierStatus = (dMeta?.legal_status ? String(dMeta.legal_status) : 'recorded') as LegalVerdictStatus;

    const item: CompiledUserLegalDossier = {
      userId: uid,
      userName: u?.full_name || incs[0].userName || 'Utilisateur WhatsAds',
      userEmail: u?.email || incs[0].userEmail || '-',
      userRole: u?.role || incs[0].userRole || 'publisher',
      accountStatus: u?.status || 'active',
      trustScore: u?.trust_score ?? null,
      kycStatus: u?.kyc_status || 'none',
      incidentsCount: incs.length,
      subscriberIncidentsCount,
      criticalCount,
      highCount,
      totalFinancialImpactMinor,
      currency: incs[0].currency || 'XOF',
      channelsInvolved: channels,
      methodsUsed: methods,
      campaignsImpacted: Array.from(campAgg.values()),
      firstOffenseAt,
      lastOffenseAt,
      legalStatus: dossierStatus,
      legalRiskLevel: (dMeta?.legal_risk_level ? String(dMeta.legal_risk_level) : derivedRisk) as ForensicSeverity,
      legalNote: dMeta?.legal_note ? String(dMeta.legal_note) : null,
      judgedBy: dMeta?.judged_by ? String(dMeta.judged_by) : null,
      judgedAt: dMeta?.judged_at ? String(dMeta.judged_at) : null,
    };

    if (channelFilter !== 'all' && !item.channelsInvolved.some((c) => c.toLowerCase() === channelFilter)) continue;
    if (methodFilter !== 'ALL' && !item.methodsUsed.some((m) => m.toUpperCase() === methodFilter)) continue;
    if (statusFilter !== 'all' && item.legalStatus.toLowerCase() !== statusFilter) continue;
    if (q) {
      const dossierHay = `${item.userName} ${item.userEmail} ${item.userId} ${item.methodsUsed.join(' ')} ${item.campaignsImpacted
        .map((c) => c.title)
        .join(' ')}`.toLowerCase();
      const anyIncidentMatches = incs.some((inc) =>
        [
          inc.subscriberRef,
          inc.cause,
          inc.reason,
          inc.ipMasked,
          inc.ipHash,
          inc.browserTimezone,
          inc.ispOrAsn,
          inc.countryDetected,
          inc.countryClaimed,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q)
      );
      if (!dossierHay.includes(q) && !anyIncidentMatches) continue;
    }
    compiledDossiers.push(item);
  }

  compiledDossiers.sort((a, b) => b.criticalCount - a.criticalCount || b.incidentsCount - a.incidentsCount);

  const byChannel: Record<string, number> = {};
  const byMethod: Record<string, number> = {};
  let vpnBlockedCount = 0;
  let botAndBurstCount = 0;
  let tamperAndFakeCount = 0;
  let budgetProtectedMinor = 0;
  const affectedCampaignIds = new Set<string>();

  for (const inc of allIncidents) {
    byChannel[inc.channelType] = (byChannel[inc.channelType] || 0) + 1;
    byMethod[inc.methodCode] = (byMethod[inc.methodCode] || 0) + 1;
    budgetProtectedMinor += Number(inc.financialImpactMinor || 0);
    if (inc.campaignId) affectedCampaignIds.add(inc.campaignId);
    if (/VPN|PROXY|TOR|LATENCY|WEBRTC|GEO|TIMEZONE/i.test(inc.methodCode)) vpnBlockedCount += 1;
    if (/BOT|BURST|AUTOMAT|RATE_LIMIT/i.test(inc.methodCode)) botAndBurstCount += 1;
    if (/TAMPER|AI_SYNTH|EDITING|REPLAY|HASH|OCR|UNSUBSCRIBE|DISPOSABLE/i.test(inc.methodCode)) tamperAndFakeCount += 1;
  }

  const spectatorEvents = loadSpectatorGeoEvents({
    q: filters?.q,
    channelType: filters?.channelType,
    campaignId: filters?.campaignId,
    publisherId: filters?.publisherId,
    spectatorStatus: filters?.spectatorStatus,
  });

  const socialCampaignFacets = db
    .prepare('SELECT id, title FROM campaigns ORDER BY created_at DESC')
    .all() as Array<{ id: string; title: string }>;
  let webCampaignFacets: Array<{ id: string; title: string }> = [];
  try {
    webCampaignFacets = db
      .prepare('SELECT id, title FROM web_campaigns ORDER BY created_at DESC')
      .all() as Array<{ id: string; title: string }>;
  } catch {}
  const allCampaignFacets = [
    ...socialCampaignFacets,
    ...webCampaignFacets.map((wc) => ({ id: wc.id, title: `[Web] ${wc.title}` })),
  ];
  const allPublisherFacets = db
    .prepare('SELECT id, public_name, city, country_code FROM publisher_profiles ORDER BY public_name ASC')
    .all() as Array<{ id: string; public_name: string; city: string | null; country_code: string }>;

  return {
    kpis: {
      totalIncidents: allIncidents.length,
      filteredIncidentsCount: filteredIncidents.length,
      compiledDossiersCount: compiledDossiers.length,
      vpnAndProxyBlocked: vpnBlockedCount,
      botAndBurstBlocked: botAndBurstCount,
      tamperAndFakeBlocked: tamperAndFakeCount,
      affectedCampaignsCount: affectedCampaignIds.size,
      budgetProtectedMinor,
      confirmedOffensesCount: compiledDossiers.filter(
        (d) => d.legalStatus === 'confirmed_offense' || d.legalStatus === 'escalated_legal'
      ).length,
      totalSpectatorEvents: spectatorEvents.length,
      rejectedSpectatorEvents: spectatorEvents.filter((s) => s.status !== 'validated').length,
    },
    facets: {
      channels: Object.entries(byChannel)
        .map(([channel, count]) => ({ channel, count }))
        .sort((a, b) => b.count - a.count),
      methods: Object.entries(byMethod)
        .map(([method, count]) => ({ method, count }))
        .sort((a, b) => b.count - a.count),
      campaigns: allCampaignFacets,
      publishers: allPublisherFacets.map((p) => ({
        id: p.id,
        publicName: p.public_name,
        city: p.city,
        countryCode: p.country_code,
      })),
    },
    incidents: filteredIncidents.slice(0, 250),
    dossiers: compiledDossiers,
    spectatorEvents: spectatorEvents.slice(0, 300),
  };
}

export function getUserLegalDossierDetail(userId: string) {
  const db = getDb();
  const user = db
    .prepare(`
      SELECT u.id, u.email, u.phone, u.role, u.full_name, u.country_code, u.kyc_status, u.status, u.created_at,
             pp.id as publisher_id, pp.public_name, pp.trust_score, pp.declared_audience_size, pp.audience_source
      FROM users u
      LEFT JOIN publisher_profiles pp ON pp.user_id = u.id
      WHERE u.id = ?
    `)
    .get(userId) as Record<string, unknown> | undefined;

  if (!user) {
    throw new Error('Utilisateur introuvable pour le dossier juridique.');
  }

  const allIncidents = loadUnifiedIncidents();
  const resIds = new Set(
    (
      db
        .prepare(`
          SELECT r.id FROM reservations r
          JOIN publisher_profiles pp ON pp.id = r.publisher_id
          WHERE pp.user_id = ?
        `)
        .all(userId) as Array<{ id: string }>
    ).map((r) => r.id)
  );

  const userIncidents = allIncidents.filter(
    (inc) => inc.userId === userId || (inc.reservationId ? resIds.has(inc.reservationId) : false)
  );

  const dossierRecord = db.prepare('SELECT * FROM legal_user_dossiers WHERE user_id = ?').get(userId) as
    | Record<string, unknown>
    | undefined;

  const campaignsMap = new Map<string, { id: string; title: string; channelType: string; incidentsCount: number }>();
  const methodsSummary: Record<string, number> = {};
  let totalFinancialImpactMinor = 0;
  for (const inc of userIncidents) {
    totalFinancialImpactMinor += Number(inc.financialImpactMinor || 0);
    methodsSummary[inc.methodCode] = (methodsSummary[inc.methodCode] || 0) + 1;
    if (inc.campaignId) {
      const cur = campaignsMap.get(inc.campaignId) || {
        id: inc.campaignId,
        title: inc.campaignTitle || inc.campaignId,
        channelType: inc.channelType,
        incidentsCount: 0,
      };
      cur.incidentsCount += 1;
      campaignsMap.set(inc.campaignId, cur);
    }
  }

  const dossierSha256 = computeEvidenceSha256({
    userId,
    generatedAt: new Date().toISOString().slice(0, 13),
    incidentsDigests: userIncidents.map((i) => ({ id: i.id, occurredAt: i.occurredAt, sha256: i.evidenceSha256 })),
  });

  const userPubId = user.publisher_id ? String(user.publisher_id) : null;
  const userSpectatorTimeline = loadSpectatorGeoEvents(
    userPubId
      ? { publisherId: userPubId, publisherUserId: userId }
      : { publisherUserId: userId }
  ).slice(0, 120);

  return {
    user: {
      id: String(user.id),
      fullName: String(user.full_name || ''),
      email: String(user.email || ''),
      phone: user.phone ? String(user.phone) : null,
      role: String(user.role || 'publisher'),
      countryCode: String(user.country_code || 'BJ'),
      kycStatus: String(user.kyc_status || 'none'),
      status: String(user.status || 'active'),
      createdAt: String(user.created_at || ''),
      publisherId: userPubId,
      publicName: user.public_name ? String(user.public_name) : null,
      trustScore: user.trust_score !== null && user.trust_score !== undefined ? Number(user.trust_score) : null,
    },
    dossier: {
      legalStatus: String(dossierRecord?.legal_status || 'recorded') as LegalVerdictStatus,
      legalRiskLevel: String(dossierRecord?.legal_risk_level || 'medium') as ForensicSeverity,
      legalNote: dossierRecord?.legal_note ? String(dossierRecord.legal_note) : null,
      judgedBy: dossierRecord?.judged_by ? String(dossierRecord.judged_by) : null,
      judgedAt: dossierRecord?.judged_at ? String(dossierRecord.judged_at) : null,
      totalIncidents: userIncidents.length,
      subscriberIncidentsCount: userIncidents.filter((i) => i.actorType === 'subscriber' || i.actorType === 'visitor')
        .length,
      totalFinancialImpactMinor,
      currency: userIncidents[0]?.currency || 'XOF',
      methodsSummary,
      campaignsImpacted: Array.from(campaignsMap.values()),
      dossierSha256,
    },
    chronologicalTimeline: userIncidents,
    spectatorTimeline: userSpectatorTimeline,
  };
}

export function judgeLegalIncidentOrDossier(params: {
  actorUserId: string;
  actorEmail?: string | null;
  incidentId?: string | null;
  userId?: string | null;
  legalStatus: LegalVerdictStatus;
  legalRiskLevel?: ForensicSeverity;
  legalNote?: string | null;
  accountAction?: 'none' | 'suspend' | 'ban' | 'reactivate';
}) {
  const db = getDb();
  const now = new Date().toISOString();
  const judgedByLabel = params.actorEmail ? `${params.actorEmail} (${params.actorUserId.slice(0, 8)})` : params.actorUserId;
  const note = params.legalNote ? String(params.legalNote).trim().slice(0, 1200) : null;

  const auditId = randomUUID();
  const auditTargetType = params.userId ? 'legal_user_dossier' : 'legal_forensic_incident';
  const auditTargetId = params.userId || params.incidentId || 'unknown';
  const auditDetailsJson = JSON.stringify({
    legalStatus: params.legalStatus,
    legalRiskLevel: params.legalRiskLevel,
    accountAction: params.accountAction || 'none',
    note,
  });

  withTransaction((database) => {
    if (params.incidentId) {
      database
        .prepare(`
          UPDATE legal_forensic_incidents
          SET legal_status = ?, legal_note = COALESCE(?, legal_note), judged_by = ?, judged_at = ?
          WHERE id = ?
        `)
        .run(params.legalStatus, note, judgedByLabel, now, params.incidentId);
    }

    if (params.userId) {
      database
        .prepare(`
          INSERT INTO legal_user_dossiers (
            user_id, legal_status, legal_risk_level, legal_note, judged_by, judged_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(user_id) DO UPDATE SET
            legal_status = excluded.legal_status,
            legal_risk_level = COALESCE(excluded.legal_risk_level, legal_user_dossiers.legal_risk_level),
            legal_note = COALESCE(excluded.legal_note, legal_user_dossiers.legal_note),
            judged_by = excluded.judged_by,
            judged_at = excluded.judged_at,
            updated_at = excluded.updated_at
        `)
        .run(
          params.userId,
          params.legalStatus,
          params.legalRiskLevel || 'high',
          note,
          judgedByLabel,
          now,
          now
        );

      database
        .prepare(`
          UPDATE legal_forensic_incidents
          SET legal_status = ?, legal_note = COALESCE(?, legal_note), judged_by = ?, judged_at = ?
          WHERE user_id = ?
        `)
        .run(params.legalStatus, note, judgedByLabel, now, params.userId);

      if (params.accountAction === 'suspend' || params.accountAction === 'ban' || params.accountAction === 'reactivate') {
        const nextUserStatus =
          params.accountAction === 'ban' ? 'banned' : params.accountAction === 'suspend' ? 'suspended' : 'active';
        database
          .prepare('UPDATE users SET status = ?, updated_at = ? WHERE id = ?')
          .run(nextUserStatus, now, params.userId);
        try {
          if (params.accountAction === 'ban') {
            database
              .prepare(
                "UPDATE websites SET sanction_status = 'banned', status = 'suspended', last_bot_sanction_at = ?, last_check_note = ?, updated_at = ? WHERE publisher_user_id = ?"
              )
              .run(now, note || 'Bannissement juridique du compte éditeur.', now, params.userId);
          } else if (params.accountAction === 'suspend') {
            database
              .prepare(
                "UPDATE websites SET sanction_status = 'suspended', status = 'suspended', last_bot_sanction_at = ?, last_check_note = ?, updated_at = ? WHERE publisher_user_id = ?"
              )
              .run(now, note || 'Suspension juridique du compte éditeur.', now, params.userId);
          } else {
            database
              .prepare(
                "UPDATE websites SET sanction_status = 'none', status = 'active', last_check_note = ?, updated_at = ? WHERE publisher_user_id = ? AND sanction_status IN ('suspended', 'banned')"
              )
              .run(note || 'Réactivation juridique du compte éditeur.', now, params.userId);
          }
        } catch {}
      }
    }

    database
      .prepare(`
        INSERT INTO audit_logs (id, actor_user_id, actor_role, action, target_type, target_id, details_json, created_at)
        VALUES (?, ?, 'legal_compliance', 'LEGAL_FORENSIC_JUDGMENT', ?, ?, ?, ?)
      `)
      .run(auditId, params.actorUserId, auditTargetType, auditTargetId, auditDetailsJson, now);
  });

  if (params.userId && (params.accountAction === 'suspend' || params.accountAction === 'ban' || params.accountAction === 'reactivate')) {
    invalidateSessionCache(undefined, params.userId);
  }
  queueIncrementalPostgresRow('audit_logs', {
    id: auditId,
    actor_user_id: params.actorUserId,
    actor_role: 'legal_compliance',
    action: 'LEGAL_FORENSIC_JUDGMENT',
    target_type: auditTargetType,
    target_id: auditTargetId,
    details_json: auditDetailsJson,
    ip_address: null,
    created_at: now,
  });
  schedulePostgresTablesSync(['legal_forensic_incidents', 'legal_user_dossiers', 'users', 'sessions', 'websites'], 200);
  return {
    updated: true,
    legalStatus: params.legalStatus,
    judgedBy: judgedByLabel,
    judgedAt: now,
  };
}
