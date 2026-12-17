import Database from "better-sqlite3";

export type DatabaseHandle = {
  sqlite: Database.Database;
  close: () => void;
};

export function openDatabase(path: string): DatabaseHandle {
  const sqlite = new Database(path);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  return { sqlite, close: () => sqlite.close() };
}
