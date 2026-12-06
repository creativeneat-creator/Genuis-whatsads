import { randomUUID } from 'node:crypto';
import { getDb } from '../../db/client.ts';

export interface WorthPolicyRules {
  engineMode: 'local_zero_cost' | 'hybrid_gemini_optional';
  allowOptionalGeminiTiebreaker: boolean;
  dailyExternalApiCapUsd: number;
  minAuthenticityDecisionA: number;
  minAuthenticityDecisionB: number;
  minAuthenticityDecisionC: number;
  minViewsDocDecisionA: number;
  minViewsDocDecisionB: number;
  challengeTtlMinutes: number;
  rawProofRetentionDays: number;
  minCreativeSimilarity: number;
  minSharpnessScore: number;
  maxViewsToClicksRatioAnomaly: number;
  escrowHoldHoursDefault: number;
  enforceSessionScheduleWindow: boolean;
  minimumFinalWindowHours: number;
  maxCaptureAgeMinutes: number;
  enableTemporalPersistenceProbe: boolean;
  enableTopClockOcrCheck: boolean;
  tamperSoftwareBlacklist: string[];
  allowedOsCaptureProfiles: string[];
}

export const DEFAULT_WORTH_POLICY_RULES: WorthPolicyRules = {
  engineMode: 'local_zero_cost',
  allowOptionalGeminiTiebreaker: false,
  dailyExternalApiCapUsd: 0.0,
  minAuthenticityDecisionA: 82,
  minAuthenticityDecisionB: 68,
  minAuthenticityDecisionC: 55,
  minViewsDocDecisionA: 78,
  minViewsDocDecisionB: 60,
  challengeTtlMinutes: 15,
  rawProofRetentionDays: 30,
  minCreativeSimilarity: 0.45,
  minSharpnessScore: 22,
  maxViewsToClicksRatioAnomaly: 250,
  escrowHoldHoursDefault: 24,
  enforceSessionScheduleWindow: true,
  minimumFinalWindowHours: 18,
  maxCaptureAgeMinutes: 20,
  enableTemporalPersistenceProbe: true,
  enableTopClockOcrCheck: true,
  tamperSoftwareBlacklist: [
    'photoshop',
    'adobe',
    'canva',
    'snapseed',
    'picsart',
    'gimp',
    'lightroom',
    'pixlr',
    'capcut',
    'inshot',
  ],
  allowedOsCaptureProfiles: [
    'android_mediaprojection_png',
    'ios_replaykit_png',
    'native_mobile_screenshot',
    'desktop_screen_capture',
  ],
};

export function getActiveWorthPolicy(): { versionCode: string; title: string; rules: WorthPolicyRules } {
  const db = getDb();
  const row = db
    .prepare('SELECT version_code, title, rules_json FROM worth_policy_versions WHERE is_active = 1 ORDER BY created_at DESC LIMIT 1')
    .get() as { version_code: string; title: string; rules_json: string } | undefined;

  if (!row) {
    return {
      versionCode: 'v1.0.0',
      title: 'Politique WhatsAds Proof Standard — Moteur Local Zero-Cost',
      rules: DEFAULT_WORTH_POLICY_RULES,
    };
  }

  const normalizedTitle = String(row.title || '').replace(/WORTH/gi, 'WhatsAds');

  try {
    const parsed = JSON.parse(row.rules_json) as Partial<WorthPolicyRules>;
    return {
      versionCode: row.version_code,
      title: normalizedTitle,
      rules: {
        ...DEFAULT_WORTH_POLICY_RULES,
        ...parsed,
        tamperSoftwareBlacklist: Array.isArray(parsed.tamperSoftwareBlacklist)
          ? parsed.tamperSoftwareBlacklist
          : DEFAULT_WORTH_POLICY_RULES.tamperSoftwareBlacklist,
        allowedOsCaptureProfiles: Array.isArray(parsed.allowedOsCaptureProfiles)
          ? parsed.allowedOsCaptureProfiles
          : DEFAULT_WORTH_POLICY_RULES.allowedOsCaptureProfiles,
      },
    };
  } catch {
    return {
      versionCode: row.version_code,
      title: normalizedTitle,
      rules: DEFAULT_WORTH_POLICY_RULES,
    };
  }
}

export function listWorthPolicies() {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM worth_policy_versions ORDER BY created_at DESC')
    .all() as Array<{
    id: string;
    version_code: string;
    title: string;
    rules_json: string;
    is_active: number;
    created_by: string | null;
    created_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    versionCode: r.version_code,
    title: String(r.title || '').replace(/WORTH/gi, 'WhatsAds'),
    rules: JSON.parse(r.rules_json || '{}') as WorthPolicyRules,
    isActive: r.is_active === 1,
    createdBy: r.created_by,
    createdAt: r.created_at,
  }));
}

export function createWorthPolicyVersion(params: {
  title: string;
  rules: Partial<WorthPolicyRules>;
  actorUserId: string;
  activate?: boolean;
}) {
  const db = getDb();
  const active = getActiveWorthPolicy();
  const mergedRules: WorthPolicyRules = {
    ...active.rules,
    ...params.rules,
    enforceSessionScheduleWindow:
      params.rules.enforceSessionScheduleWindow !== undefined
        ? Boolean(params.rules.enforceSessionScheduleWindow)
        : active.rules.enforceSessionScheduleWindow,
    minimumFinalWindowHours: Math.max(
      12,
      Math.min(24, Math.round(Number(params.rules.minimumFinalWindowHours ?? active.rules.minimumFinalWindowHours ?? 18)))
    ),
    maxCaptureAgeMinutes: Math.max(
      5,
      Math.min(60, Math.round(Number(params.rules.maxCaptureAgeMinutes ?? active.rules.maxCaptureAgeMinutes ?? 20)))
    ),
    enableTemporalPersistenceProbe:
      params.rules.enableTemporalPersistenceProbe !== undefined
        ? Boolean(params.rules.enableTemporalPersistenceProbe)
        : active.rules.enableTemporalPersistenceProbe,
    enableTopClockOcrCheck:
      params.rules.enableTopClockOcrCheck !== undefined
        ? Boolean(params.rules.enableTopClockOcrCheck)
        : active.rules.enableTopClockOcrCheck,
  };

  const count = (db.prepare('SELECT COUNT(*) as cnt FROM worth_policy_versions').get() as { cnt: number }).cnt;
  let counter = count;
  let versionCode = `v1.${counter}.0`;
  while (db.prepare('SELECT 1 FROM worth_policy_versions WHERE version_code = ?').get(versionCode)) {
    counter++;
    versionCode = `v1.${counter}.0`;
  }
  const id = randomUUID();
  const now = new Date().toISOString();

  if (params.activate !== false) {
    db.prepare('UPDATE worth_policy_versions SET is_active = 0').run();
  }

  db.prepare(`
    INSERT INTO worth_policy_versions (id, version_code, title, rules_json, is_active, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, versionCode, params.title.trim().slice(0, 140), JSON.stringify(mergedRules), params.activate !== false ? 1 : 0, params.actorUserId, now);

  logWorthAudit({
    actorUserId: params.actorUserId,
    actorRole: 'admin',
    action: 'WORTH_POLICY_VERSION_CREATED',
    targetType: 'worth_policy_version',
    targetId: versionCode,
    details: { title: params.title, activated: params.activate !== false },
  });

  return { id, versionCode, title: params.title, rules: mergedRules, isActive: params.activate !== false, createdAt: now };
}

export function rollbackWorthPolicyVersion(versionCode: string, actorUserId: string) {
  const db = getDb();
  const target = db
    .prepare('SELECT id, version_code, title, rules_json FROM worth_policy_versions WHERE version_code = ?')
    .get(versionCode) as { id: string; version_code: string; title: string; rules_json: string } | undefined;

  if (!target) {
    throw new Error(`Version de politique WhatsAds introuvable : ${versionCode}`);
  }

  db.prepare('UPDATE worth_policy_versions SET is_active = 0').run();
  db.prepare('UPDATE worth_policy_versions SET is_active = 1 WHERE id = ?').run(target.id);

  logWorthAudit({
    actorUserId,
    actorRole: 'admin',
    action: 'WORTH_POLICY_ROLLBACK',
    targetType: 'worth_policy_version',
    targetId: target.version_code,
    details: { rolledBackTo: target.version_code },
  });

  return {
    versionCode: target.version_code,
    title: String(target.title || '').replace(/WORTH/gi, 'WhatsAds'),
    rules: JSON.parse(target.rules_json || '{}') as WorthPolicyRules,
    isActive: true,
  };
}

export function logWorthAudit(params: {
  actorUserId?: string | null;
  actorRole?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  details?: Record<string, unknown>;
}) {
  const db = getDb();
  db.prepare(`
    INSERT INTO worth_audit_logs (id, actor_user_id, actor_role, action, target_type, target_id, details_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    randomUUID(),
    params.actorUserId ?? null,
    params.actorRole ?? null,
    params.action,
    params.targetType,
    params.targetId ?? null,
    JSON.stringify(params.details ?? {}),
    new Date().toISOString()
  );
}
