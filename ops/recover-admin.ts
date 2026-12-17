import Database from 'better-sqlite3';
import { resolve } from 'node:path';
import { encodePassword, personInput, recoverAdminPassword } from '../apps/server/src/auth.js';
import { migrate } from '../apps/server/src/db/migrate.js';

function usage(): never {
  console.error('Usage: ARCHIVER_NEW_PASSWORD=<new password> npx tsx ops/recover-admin.ts <db> <lead email>');
  console.error('Local-only. Resets the password of an existing lead and revokes its sessions and extension tokens. Never pass the password as an argument or commit it.');
  process.exit(2);
}

async function main() {
  const [databasePath, email] = process.argv.slice(2);
  const password = process.env.ARCHIVER_NEW_PASSWORD;
  if (!databasePath || !email || !password) usage();
  const parsed = personInput.pick({ email: true, password: true }).safeParse({ email, password });
  if (!parsed.success) {
    console.error(parsed.error.issues.map(issue => issue.message).join('; '));
    process.exit(2);
  }
  const resolved = resolve(databasePath);
  const passwordHash = await encodePassword(parsed.data.password);
  const sqlite = new Database(resolved, { fileMustExist: true });
  try {
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('foreign_keys = ON');
    sqlite.pragma('busy_timeout = 5000');
    migrate(sqlite);
    const result = recoverAdminPassword(sqlite, { email: parsed.data.email, passwordHash });
    console.log(`Recovered ${result.email}. Revoked ${result.sessions} session(s) and ${result.tokens} extension token(s).`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  } finally {
    sqlite.close();
  }
}

void main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
