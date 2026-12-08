import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

if (!process.env.WHATSADS_DB_PATH) {
  const tempDbPath = path.join(os.tmpdir(), `whatsads-test-${process.pid}-${randomUUID().slice(0, 8)}.db`);
  process.env.WHATSADS_DB_PATH = tempDbPath;

  const cleanup = () => {
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        if (fs.existsSync(tempDbPath + suffix)) {
          fs.rmSync(tempDbPath + suffix, { force: true });
        }
      } catch {
        // ignore cleanup lock on exit
      }
    }
  };
  process.on('exit', cleanup);
}

// Never hit remote Supabase/PostgreSQL during automated test runs
process.env.DATABASE_URL = '';
process.env.SUPABASE_URL = '';
process.env.SUPABASE_SERVICE_ROLE_KEY = '';
