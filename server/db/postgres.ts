import { Pool, type PoolClient, type PoolConfig, type QueryResult, type QueryResultRow } from 'pg';

let sharedPool: Pool | null = null;
let sharedPoolUrl: string | null = null;
let pgCircuitOpenUntil = 0;
let pgCircuitFailures = 0;
let lastPgErrorMsg: string | null = null;
let lastPgErrorIsQuota = false;

function decodeURIComponentSafe(val: string): string {
  try {
    return decodeURIComponent(val);
  } catch {
    return val;
  }
}

export function isPgQuotaOrDiskError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  const code =
    typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  const combined = `${code} ${msg}`.toLowerCase();
  return (
    combined.includes('53100') ||
    combined.includes('25006') ||
    combined.includes('disk full') ||
    combined.includes('no space left') ||
    combined.includes('enospc') ||
    combined.includes('quota') ||
    combined.includes('size limit') ||
    combined.includes('storage limit') ||
    combined.includes('read-only transaction') ||
    combined.includes('readonly')
  );
}

export function isPgCircuitBreakerError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  const code =
    typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  const combined = `${code} ${msg}`.toLowerCase();
  return (
    isPgQuotaOrDiskError(err) ||
    combined.includes('ecircuitbreaker') ||
    combined.includes('eauthquery') ||
    combined.includes('authentication query failed') ||
    combined.includes('connection to database not available') ||
    combined.includes('failed to retrieve database credentials') ||
    combined.includes('new connections are temporarily blocked') ||
    combined.includes('tenant or user not found') ||
    combined.includes('max client connections reached')
  );
}

export function isPgCircuitOpen(): boolean {
  return Date.now() < pgCircuitOpenUntil;
}

export function getPgStatusSnapshot(): {
  configured: boolean;
  circuitOpen: boolean;
  pausedUntil: string | null;
  quotaOrDiskWarning: boolean;
  lastError: string | null;
} {
  const configured = Boolean(getPostgresDatabaseUrl());
  const circuitOpen = configured && isPgCircuitOpen();
  return {
    configured,
    circuitOpen,
    pausedUntil: circuitOpen ? new Date(pgCircuitOpenUntil).toISOString() : null,
    quotaOrDiskWarning: lastPgErrorIsQuota,
    lastError: lastPgErrorMsg,
  };
}

export function resetPgCircuitState(): void {
  if (pgCircuitFailures > 0 || pgCircuitOpenUntil > 0 || lastPgErrorMsg !== null || lastPgErrorIsQuota) {
    pgCircuitFailures = 0;
    pgCircuitOpenUntil = 0;
    lastPgErrorMsg = null;
    lastPgErrorIsQuota = false;
  }
}

export function recordPgCircuitFailure(err: unknown): boolean {
  if (!isPgCircuitBreakerError(err)) return false;
  const quotaHit = isPgQuotaOrDiskError(err);
  if (quotaHit) {
    lastPgErrorIsQuota = true;
  }
  const friendly = formatFriendlyPgError(err);
  lastPgErrorMsg = friendly.slice(0, 260);
  const now = Date.now();
  if (now < pgCircuitOpenUntil) {
    return true;
  }
  pgCircuitFailures = Math.min(5, pgCircuitFailures + 1);
  const baseCooldown = quotaHit ? 180_000 : 60_000;
  const cooldownMs = Math.min(600_000, baseCooldown * Math.pow(2, pgCircuitFailures - 1));
  pgCircuitOpenUntil = now + cooldownMs;
  const secs = Math.round(cooldownMs / 1000);
  console.warn(
    `[WhatsAds PG Pool] Connexion Supabase temporairement en pause (${secs}s) — bascule sur le cache local (${friendly}).`
  );
  return true;
}

export function buildPostgresPoolConfig(rawInput: string): PoolConfig {
  const cleaned = rawInput.trim().replace(/^\/\s*/, '').replace(/^["']|["']$/g, '').trim();
  const isLocal = cleaned.includes('localhost') || cleaned.includes('127.0.0.1');
  const ssl = isLocal ? undefined : { rejectUnauthorized: false };

  const baseOpts: PoolConfig = {
    max: 8,
    min: 0,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 4_000,
    query_timeout: 8_000,
    statement_timeout: 10_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
  };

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
          ...baseOpts,
          host,
          port,
          database,
          user,
          password,
          ssl,
        };
      }
    }
  }

  return {
    ...baseOpts,
    connectionString: cleaned,
    ssl,
  };
}

export function getPostgresDatabaseUrl(): string {
  return process.env.DATABASE_URL?.trim() || '';
}

export function getPgPool(): Pool | null {
  const dbUrl = getPostgresDatabaseUrl();
  if (!dbUrl) return null;

  if (sharedPool && sharedPoolUrl === dbUrl) {
    return sharedPool;
  }

  if (sharedPool) {
    const oldPool = sharedPool;
    sharedPool = null;
    sharedPoolUrl = null;
    void oldPool.end().catch(() => {});
  }

  resetPgCircuitState();
  const nextPool = new Pool(buildPostgresPoolConfig(dbUrl));
  nextPool.on('error', (err) => {
    if (!recordPgCircuitFailure(err)) {
      console.warn('[WhatsAds PG Pool] Idle client warning:', err.message);
    }
  });
  sharedPool = nextPool;
  sharedPoolUrl = dbUrl;
  return sharedPool;
}

export async function closePgPool(): Promise<void> {
  if (!sharedPool) return;
  const poolToClose = sharedPool;
  sharedPool = null;
  sharedPoolUrl = null;
  resetPgCircuitState();
  await poolToClose.end().catch(() => {});
}

export function isTransientPgError(err: unknown): boolean {
  if (isPgCircuitBreakerError(err)) return false;
  const msg = err instanceof Error ? err.message : String(err || '');
  const code =
    typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  const combined = `${code} ${msg}`.toLowerCase();
  return (
    combined.includes('timeout') ||
    combined.includes('econnreset') ||
    combined.includes('econnrefused') ||
    combined.includes('etimedout') ||
    combined.includes('enetunreach') ||
    combined.includes('eai_again') ||
    combined.includes('connection terminated') ||
    combined.includes('client has encountered a connection error') ||
    combined.includes('57p01') ||
    combined.includes('57p02') ||
    combined.includes('57p03') ||
    combined.includes('08006') ||
    combined.includes('08001')
  );
}

export async function withPgClientRetry<T>(
  fn: (client: PoolClient) => Promise<T>,
  attempts = 3
): Promise<T> {
  const pool = getPgPool();
  if (!pool) {
    throw new Error('DATABASE_URL non configurée.');
  }
  if (isPgCircuitOpen()) {
    throw new Error('(ECIRCUITBREAKER) Connexion Supabase temporairement en pause.');
  }

  let lastErr: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let client: PoolClient | null = null;
    try {
      client = await pool.connect();
      const result = await fn(client);
      resetPgCircuitState();
      client.release();
      return result;
    } catch (err) {
      if (client) {
        try {
          client.release(true);
        } catch {}
      }
      lastErr = err;
      if (recordPgCircuitFailure(err)) {
        throw err;
      }
      if (attempt < attempts && isTransientPgError(err)) {
        await new Promise((r) => setTimeout(r, attempt * 350));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

export async function pgQuery<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = []
): Promise<QueryResult<T>> {
  const pool = getPgPool();
  if (!pool) {
    throw new Error('DATABASE_URL non configurée.');
  }
  if (isPgCircuitOpen()) {
    throw new Error('(ECIRCUITBREAKER) Connexion Supabase temporairement en pause.');
  }
  try {
    const res = await pool.query<T>(sql, params);
    resetPgCircuitState();
    return res;
  } catch (err) {
    if (recordPgCircuitFailure(err)) {
      throw err;
    }
    if (isTransientPgError(err)) {
      await new Promise((r) => setTimeout(r, 300));
      const res = await pool.query<T>(sql, params);
      resetPgCircuitState();
      return res;
    }
    throw err;
  }
}

export function formatFriendlyPgError(err: unknown, fallback = 'Erreur PostgreSQL/Supabase.'): string {
  const rawMsg = err instanceof Error ? err.message : fallback;
  if (isPgQuotaOrDiskError(err)) {
    return `${rawMsg} — Quota disque Supabase atteint : libérez de l’espace (compactage/purge des logs anciens) ou augmentez le stockage Supabase.`;
  }
  if (isPgCircuitBreakerError(err)) {
    return `${rawMsg} — Astuce Supabase : vérifiez que le projet Supabase est actif (non mis en pause) et que le mot de passe de DATABASE_URL correspond à l'URI "Session pooler".`;
  }
  if (rawMsg.includes('ENETUNREACH') || rawMsg.includes('EAI_AGAIN') || rawMsg.includes('timeout')) {
    return `${rawMsg} — Astuce Supabase : utilisez l'URI "Session pooler" (IPv4) depuis Connect → Session pooler dans Supabase (port 5432 ou 6543) plutôt que l'hôte direct db.*.supabase.co.`;
  }
  return rawMsg;
}
