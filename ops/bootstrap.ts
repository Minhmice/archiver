import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { encodePassword, bootstrapUser } from '../apps/server/src/auth.js';
import { migrate } from '../apps/server/src/db/migrate.js';

function usage(): never {
  console.error('Usage: npx tsx ops/bootstrap.ts <db> <name> <email> <password>');
  console.error('Bootstrap is local-only. Never expose credentials or add them to Git.');
  process.exit(2);
}

const [databasePath, name, email, password] = process.argv.slice(2);
if (!databasePath || !name || !email || !password) usage();
const resolved = resolve(databasePath);
mkdirSync(dirname(resolved), { recursive: true });
const sqlite = new Database(resolved);
try {
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  migrate(sqlite);
  const user = bootstrapUser(sqlite, { name, email, passwordHash: await encodePassword(password) });
  console.log(`Created local lead ${user.email}.`);
} finally {
  sqlite.close();
}
