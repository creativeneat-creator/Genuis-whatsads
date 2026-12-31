import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = process.env.WHATSADS_DB_PATH
  ? path.resolve(process.env.WHATSADS_DB_PATH)
  : path.join(DATA_DIR, 'whatsads.db');
const dbDir = path.dirname(DB_PATH);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}
let db: DatabaseSync;

let repairingInProgress = false;

function isDatabaseQuickCheckOk(database: DatabaseSync): boolean {
  try {
    const quick = database.prepare('PRAGMA quick_check;').all() as Array<{ quick_check: string }>;
    return quick.length > 0 && quick.every((r) => r.quick_check === 'ok');
  } catch {
    return false;
  }
}

function runFullDatabaseRepair(database: DatabaseSync, allowVacuum: boolean): boolean {
  if (repairingInProgress) return false;
  repairingInProgress = true;
  try {
    if (allowVacuum) {
      try {
        database.exec('VACUUM;');
      } catch {
        // Fallback: drop secondary indexes, VACUUM, then recreate them
        const indexes = database
          .prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'index' AND sql IS NOT NULL")
          .all() as Array<{ name: string; sql: string }>;
        for (const idx of indexes) {
          const safeName = idx.name.replace(/"/g, '""');
          database.exec(`DROP INDEX IF EXISTS "${safeName}";`);
        }
        database.exec('VACUUM;');
        for (const idx of indexes) {
          database.exec(idx.sql);
        }
      }
    }
    database.exec('REINDEX;');
    database.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    return isDatabaseQuickCheckOk(database);
  } catch (err) {
    console.error('[WhatsAds DB] Failed to auto-repair database:', err);
    return false;
  } finally {
    repairingInProgress = false;
  }
}

function applyDatabasePragmas(database: DatabaseSync): void {
  database.exec('PRAGMA journal_mode = WAL;');
  database.exec('PRAGMA synchronous = NORMAL;');
  database.exec('PRAGMA foreign_keys = ON;');
  database.exec('PRAGMA busy_timeout = 10000;');
  database.exec('PRAGMA journal_size_limit = 8388608;');
  try {
    const row = database.prepare('PRAGMA auto_vacuum;').get() as { auto_vacuum?: number } | undefined;
    if (Number(row?.auto_vacuum ?? 0) !== 2) {
      database.exec('PRAGMA auto_vacuum = INCREMENTAL;');
      // Only takes effect cleanly on an existing DB after a VACUUM (runs once if not yet incremental)
      database.exec('VACUUM;');
    } else {
      database.exec('PRAGMA auto_vacuum = INCREMENTAL;');
    }
  } catch {
    try {
      database.exec('PRAGMA auto_vacuum = INCREMENTAL;');
    } catch {}
  }
}

function openDatabaseWithSelfHealing(targetPath: string): DatabaseSync {
  let database: DatabaseSync | null = null;
  try {
    database = new DatabaseSync(targetPath);
    applyDatabasePragmas(database);
    if (!isDatabaseQuickCheckOk(database)) {
      console.warn('[WhatsAds DB] Quick check failed on boot, attempting self-healing repair...');
      const healed = runFullDatabaseRepair(database, true);
      if (!healed) {
        throw new Error('Database disk image is corrupt and could not be repaired.');
      }
    }
    return database;
  } catch (err: unknown) {
    const errStr = err instanceof Error ? err.message : String(err);
    console.error(`[WhatsAds DB] Critical database error on boot (${errStr}). Executing self-healing recovery...`);
    if (database) {
      try {
        database.close();
      } catch {}
    }

    const timestamp = Date.now();
    const backupBase = `${targetPath}.corrupted.${timestamp}`;
    try {
      if (fs.existsSync(targetPath)) fs.renameSync(targetPath, backupBase);
      if (fs.existsSync(targetPath + '-wal')) fs.renameSync(targetPath + '-wal', `${backupBase}-wal`);
      if (fs.existsSync(targetPath + '-shm')) fs.renameSync(targetPath + '-shm', `${backupBase}-shm`);
      console.log(`[WhatsAds DB] Archived corrupted files to ${backupBase}`);
    } catch (e) {
      console.error('[WhatsAds DB] Error renaming corrupted DB files:', e);
      try {
        fs.rmSync(targetPath, { force: true });
        fs.rmSync(targetPath + '-wal', { force: true });
        fs.rmSync(targetPath + '-shm', { force: true });
      } catch {}
    }

    console.log(`[WhatsAds DB] Creating fresh pristine database at ${targetPath}...`);
    database = new DatabaseSync(targetPath);
    applyDatabasePragmas(database);
    return database;
  }
}

db = openDatabaseWithSelfHealing(DB_PATH);

export function cleanupCorruptedDatabaseBackups(maxAgeMs = 7 * 86_400_000): number {
  let removed = 0;
  try {
    const dir = path.dirname(DB_PATH);
    const prefix = `${path.basename(DB_PATH)}.corrupted.`;
    const cutoff = Date.now() - Math.max(86_400_000, maxAgeMs);
    for (const entry of fs.readdirSync(dir)) {
      if (!entry.startsWith(prefix)) continue;
      const fullPath = path.join(dir, entry);
      try {
        const st = fs.statSync(fullPath);
        if (st.isFile() && st.mtimeMs < cutoff) {
          fs.rmSync(fullPath, { force: true });
          removed += 1;
        }
      } catch {}
    }
  } catch {}
  return removed;
}

export function repairDatabaseIfMalformed(): boolean {
  const ok = runFullDatabaseRepair(db, txDepth === 0);
  if (!ok && txDepth === 0) {
    console.warn('[WhatsAds DB] In-place repair failed. Re-initializing database...');
    try {
      db.close();
    } catch {}
    db = openDatabaseWithSelfHealing(DB_PATH);
  }
  return isDatabaseQuickCheckOk(db);
}

export function getDb(): DatabaseSync {
  return db;
}

let txDepth = 0;

export function withTransaction<T>(fn: (database: DatabaseSync) => T): T {
  const isRoot = txDepth === 0;
  const savepoint = `sp_${++txDepth}`;
  if (isRoot) {
    db.exec('BEGIN IMMEDIATE;');
  } else {
    db.exec(`SAVEPOINT ${savepoint};`);
  }
  try {
    const result = fn(db);
    if (isRoot) {
      db.exec('COMMIT;');
    } else {
      db.exec(`RELEASE SAVEPOINT ${savepoint};`);
    }
    return result;
  } catch (err: unknown) {
    if (isRoot) {
      try {
        db.exec('ROLLBACK;');
      } catch {}
    } else {
      try {
        db.exec(`ROLLBACK TO SAVEPOINT ${savepoint};`);
        db.exec(`RELEASE SAVEPOINT ${savepoint};`);
      } catch {}
    }
    const errMsg = err instanceof Error ? err.message : String(err);
    if (errMsg.includes('malformed') || errMsg.includes('ERR_SQLITE_ERROR') || errMsg.includes('SQLITE_CORRUPT')) {
      console.warn('[WhatsAds DB] Malformed database error detected inside transaction, executing auto-repair...');
      repairDatabaseIfMalformed();
    }
    throw err;
  } finally {
    txDepth -= 1;
  }
}
