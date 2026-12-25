import fs from "fs";
import path from "path";
import Database from "better-sqlite3-multiple-ciphers";

export interface UserData {
  id: string;
  xp: number;
  level: number;
  rank: number | null;
}

export interface MigrationResult {
  alreadyMigrated: boolean;
  usersImported: number;
  usersSkipped: number;
  exclusionsImported: number;
  exclusionsSkipped: number;
}

const projectRoot = process.cwd();
export const userDataDir = path.join(projectRoot, "userData");
export const exclusionsDir = path.join(projectRoot, "exclusions");
export const DB_PATH = process.env.DB_PATH || path.join(userDataDir, "pyromodxp.sqlite");

// Full-database encryption (SQLite3MultipleCiphers, ChaCha20). The key must be a
// 32-byte value encoded as 64 hex characters and is supplied via the environment
// (never committed or stored next to the database).
const rawEncryptionKey = process.env.DB_ENCRYPTION_KEY;
if (!rawEncryptionKey || !/^[0-9a-fA-F]{64}$/.test(rawEncryptionKey)) {
  throw new Error(
    "DB_ENCRYPTION_KEY is missing or invalid. It must be a 64-character hex string (32 random bytes). " +
      'Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"'
  );
}
const dbEncryptionKey = rawEncryptionKey.toLowerCase();
const dbKeyPragma = `key = "x'${dbEncryptionKey}'"`;

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

function isPlaintextSqliteFile(filePath: string): boolean {
  try {
    const fd = fs.openSync(filePath, "r");
    try {
      const header = Buffer.alloc(16);
      const bytesRead = fs.readSync(fd, header, 0, 16, 0);
      return bytesRead === 16 && header.toString("latin1") === "SQLite format 3\u0000";
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

/**
 * If an existing, unencrypted database is found (e.g. one created before
 * encryption was added), encrypt it in place with the configured key.
 */
function encryptPlaintextDatabaseIfNeeded(): void {
  if (!fs.existsSync(DB_PATH) || !isPlaintextSqliteFile(DB_PATH)) return;

  console.log(`[db] Found unencrypted SQLite database at ${DB_PATH}; encrypting it in place...`);
  const plainDb = new Database(DB_PATH);
  try {
    // Fold any WAL content into the main file so everything gets encrypted
    plainDb.pragma("wal_checkpoint(TRUNCATE)");
    plainDb.pragma("journal_mode = DELETE");
    plainDb.pragma(`rekey = "x'${dbEncryptionKey}'"`);
  } finally {
    plainDb.close();
  }

  // Clean up any leftover plaintext journal files
  for (const suffix of ["-wal", "-shm"]) {
    const journalPath = `${DB_PATH}${suffix}`;
    if (fs.existsSync(journalPath)) fs.unlinkSync(journalPath);
  }

  if (!isPlaintextSqliteFile(DB_PATH)) {
    console.log("[db] Existing database encrypted successfully.");
  }
}

encryptPlaintextDatabaseIfNeeded();

export const db = new Database(DB_PATH);
// PRAGMA key must be the first operation on the connection
db.pragma(dbKeyPragma);
try {
  db.prepare("SELECT COUNT(*) AS count FROM sqlite_master").get();
} catch (error) {
  db.close();
  throw new Error(
    `Failed to open encrypted database at ${DB_PATH}. Is DB_ENCRYPTION_KEY correct? (${(error as Error).message})`
  );
}
db.pragma("journal_mode = WAL");
db.pragma("synchronous = NORMAL");
db.pragma("busy_timeout = 5000");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    xp INTEGER NOT NULL DEFAULT 0,
    level INTEGER NOT NULL DEFAULT 1,
    rank INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_users_level_xp ON users (level DESC, xp DESC);
  CREATE TABLE IF NOT EXISTS exclusions (
    user_id TEXT PRIMARY KEY
  );
  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

const MIGRATION_KEY = "legacy_json_migrated_at";

function readLegacyUsers(): UserData[] {
  if (!fs.existsSync(userDataDir)) return [];
  const users: UserData[] = [];

  for (const file of fs.readdirSync(userDataDir)) {
    if (!file.toLowerCase().endsWith(".json")) continue;
    const filePath = path.join(userDataDir, file);
    try {
      if (!fs.statSync(filePath).isFile()) continue;
      const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
      const id = String(raw.id ?? file.replace(/\.json$/i, ""));
      const xp = Number(raw.xp);
      const level = Number(raw.level);
      if (!id || !Number.isFinite(xp) || !Number.isFinite(level)) {
        console.warn(`[db] Skipping malformed legacy user file: ${file}`);
        continue;
      }
      users.push({
        id,
        xp: Math.trunc(xp),
        level: Math.trunc(level),
        rank: typeof raw.rank === "number" && Number.isFinite(raw.rank) ? Math.trunc(raw.rank) : null,
      });
    } catch (err) {
      console.warn(`[db] Skipping unreadable legacy user file ${file}: ${(err as Error).message}`);
    }
  }

  return users;
}

function readLegacyExclusions(): string[] {
  if (!fs.existsSync(exclusionsDir)) return [];
  return fs
    .readdirSync(exclusionsDir)
    .filter((file) => file.toLowerCase().endsWith(".json"))
    .map((file) => file.replace(/\.json$/i, ""))
    .filter((id) => id.length > 0);
}

const insertUserStmt = db.prepare(
  `INSERT OR IGNORE INTO users (id, xp, level, rank) VALUES (@id, @xp, @level, @rank)`
);
const insertExclusionStmt = db.prepare(`INSERT OR IGNORE INTO exclusions (user_id) VALUES (?)`);
const getMetaStmt = db.prepare(`SELECT value FROM meta WHERE key = ?`);
const setMetaStmt = db.prepare(
  `INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`
);

/**
 * Moves the legacy JSON files (userData/*.json and exclusions/*.json) into SQLite.
 * Safe and idempotent: existing rows are never overwritten, and the legacy files
 * are left on disk untouched as a backup. Runs automatically once on startup.
 */
export function migrateFromLegacyJson(options: { force?: boolean; silent?: boolean } = {}): MigrationResult {
  const force = options.force ?? false;
  const alreadyMigrated = Boolean(getMetaStmt.get(MIGRATION_KEY));
  if (alreadyMigrated && !force) {
    return {
      alreadyMigrated: true,
      usersImported: 0,
      usersSkipped: 0,
      exclusionsImported: 0,
      exclusionsSkipped: 0,
    };
  }

  const run = db.transaction((): MigrationResult => {
    const legacyUsers = readLegacyUsers();
    const legacyExclusions = readLegacyExclusions();

    let usersImported = 0;
    let usersSkipped = 0;
    for (const user of legacyUsers) {
      const info = insertUserStmt.run(user);
      if (info.changes > 0) usersImported++;
      else usersSkipped++;
    }

    let exclusionsImported = 0;
    let exclusionsSkipped = 0;
    for (const id of legacyExclusions) {
      const info = insertExclusionStmt.run(id);
      if (info.changes > 0) exclusionsImported++;
      else exclusionsSkipped++;
    }

    if (legacyUsers.length > 0 || legacyExclusions.length > 0 || force) {
      setMetaStmt.run(MIGRATION_KEY, new Date().toISOString());
    }

    return {
      alreadyMigrated: false,
      usersImported,
      usersSkipped,
      exclusionsImported,
      exclusionsSkipped,
    };
  });

  const result = run();
  if (!options.silent && (result.usersImported > 0 || result.exclusionsImported > 0)) {
    console.log(
      `[db] Migrated ${result.usersImported} users and ${result.exclusionsImported} exclusions from legacy JSON into ${DB_PATH}`
    );
  }
  return result;
}

export function getAllUsers(): UserData[] {
  return db.prepare(`SELECT id, xp, level, rank FROM users`).all() as UserData[];
}

export function getUser(userId: string): UserData | null {
  const row = db.prepare(`SELECT id, xp, level, rank FROM users WHERE id = ?`).get(String(userId)) as
    | UserData
    | undefined;
  return row ?? null;
}

export function getUserRank(userId: string): number {
  const row = db
    .prepare(
      `SELECT rn AS rank FROM (
         SELECT id, ROW_NUMBER() OVER (ORDER BY level DESC, xp DESC) AS rn FROM users
       ) WHERE id = ?`
    )
    .get(String(userId)) as { rank: number } | undefined;
  return row ? row.rank : 0;
}

const addXpStmt = db.prepare(
  `INSERT INTO users (id, xp, level, rank) VALUES (?, ?, 1, NULL)
   ON CONFLICT(id) DO UPDATE SET xp = xp + excluded.xp`
);

/** Adds XP to a user, creating them with level 1 if they are new. */
export function addXP(userId: string, amount: number): void {
  addXpStmt.run(String(userId), Math.trunc(amount));
}

const setLevelStmt = db.prepare(
  `INSERT INTO users (id, xp, level, rank) VALUES (?, 0, ?, NULL)
   ON CONFLICT(id) DO UPDATE SET level = excluded.level`
);

/** Sets a user's level, creating them with 0 XP if they are new. */
export function setUserLevel(userId: string, level: number): void {
  setLevelStmt.run(String(userId), Math.trunc(level));
}

const saveProgressStmt = db.prepare(`UPDATE users SET xp = ?, level = ? WHERE id = ?`);

export function saveUserProgress(userId: string, xp: number, level: number): void {
  saveProgressStmt.run(Math.trunc(xp), Math.trunc(level), String(userId));
}

/** Returns users sorted for the leaderboard, either excluding or only including excluded users. */
export function getLeaderboardUsers(options: { onlyExcluded: boolean }): UserData[] {
  const sql = options.onlyExcluded
    ? `SELECT u.id, u.xp, u.level, u.rank
       FROM users u
       INNER JOIN exclusions e ON e.user_id = u.id
       ORDER BY u.level DESC, u.xp DESC`
    : `SELECT u.id, u.xp, u.level, u.rank
       FROM users u
       WHERE NOT EXISTS (SELECT 1 FROM exclusions e WHERE e.user_id = u.id)
       ORDER BY u.level DESC, u.xp DESC`;
  return db.prepare(sql).all() as UserData[];
}

const updateRankStmt = db.prepare(`UPDATE users SET rank = ? WHERE id = ?`);

/** Persists leaderboard ranks for the given users in a single transaction. */
export const saveRanks = db.transaction((users: { id: string; rank: number }[]) => {
  for (const user of users) {
    updateRankStmt.run(user.rank, user.id);
  }
});

export function getExcludedUserIds(): string[] {
  return (db.prepare(`SELECT user_id FROM exclusions ORDER BY user_id`).all() as { user_id: string }[]).map(
    (row) => row.user_id
  );
}

export const addExcludedUserIds = db.transaction((userIds: string[]): number => {
  let added = 0;
  for (const id of userIds) {
    if (insertExclusionStmt.run(String(id)).changes > 0) added++;
  }
  return added;
});

export function getStats(): { users: number; exclusions: number } {
  const users = (db.prepare(`SELECT COUNT(*) AS count FROM users`).get() as { count: number }).count;
  const exclusions = (db.prepare(`SELECT COUNT(*) AS count FROM exclusions`).get() as { count: number }).count;
  return { users, exclusions };
}

export function closeDatabase(): void {
  try {
    db.pragma("wal_checkpoint(TRUNCATE)");
  } catch {
    // ignore checkpoint errors on shutdown
  }
  db.close();
}

// Run the one-time legacy JSON import as soon as the database module is loaded.
if (process.env.PYROMOD_SKIP_AUTO_MIGRATE !== "1") {
  migrateFromLegacyJson();
}
