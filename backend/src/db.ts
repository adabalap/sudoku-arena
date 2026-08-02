import Database from "better-sqlite3";
import fs from "fs";
import path from "path";
import { config } from "./config";
import { SCHEMA_SQL } from "./schema";

// Ensure the directory for the SQLite file exists (e.g. a mounted volume).
fs.mkdirSync(path.dirname(config.database.path), { recursive: true });

const sqlite = new Database(config.database.path);
sqlite.pragma("journal_mode = WAL"); // allows concurrent readers alongside a writer
sqlite.pragma("foreign_keys = ON");

sqlite.exec(SCHEMA_SQL);

/**
 * Forward migrations for columns added after a database already exists.
 * `CREATE TABLE IF NOT EXISTS` in SCHEMA_SQL only helps on a fresh database —
 * it will not add a new column to a table that's already there. Each statement
 * is idempotent by way of the try/catch: SQLite throws "duplicate column name"
 * if it has already been applied, which is the signal to move on.
 */
function runMigrations(): void {
  const migrations: string[] = [
    // Per-player start time, so each participant races on their own clock and
    // can therefore join a group game after it has already begun.
    "ALTER TABLE game_participants ADD COLUMN started_at TEXT",
    // Distinguishes a win from a game the player ended early. `results` is used
    // as the "wins" table by the leaderboard, so give-ups MUST be marked rather
    // than silently counted as completions.
    "ALTER TABLE results ADD COLUMN outcome TEXT NOT NULL DEFAULT 'won'",
    // Accumulated ACTIVE play time. Wall-clock since start is wrong (it charges
    // you for time the game was paused or closed) and a client-side counter that
    // restarts at zero is also wrong (it hands out fake best times). Persisting
    // accumulated seconds is the only thing that survives an app restart honestly.
    "ALTER TABLE game_participants ADD COLUMN elapsed_seconds INTEGER NOT NULL DEFAULT 0",
  ];
  for (const statement of migrations) {
    try {
      sqlite.exec(statement);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!/duplicate column name/i.test(message)) {
        console.error(`Migration failed: ${statement}`, err);
      }
    }
  }
}

runMigrations();

/**
 * Views are created with CREATE VIEW IF NOT EXISTS, so an already-deployed
 * database keeps its old definition forever. Rebuild them after migrations so
 * schema changes (like the new `outcome` column) actually take effect.
 */
function rebuildViews(): void {
  try {
    sqlite.exec("DROP VIEW IF EXISTS leaderboard");
    sqlite.exec(`
      CREATE VIEW leaderboard AS
      SELECT
          u.id AS user_id,
          u.display_name,
          u.avatar_url,
          COALESCE(b.gold, 0) AS gold,
          COALESCE(b.silver, 0) AS silver,
          COALESCE(b.bronze, 0) AS bronze,
          (COALESCE(b.gold, 0) * 25 + COALESCE(b.silver, 0) * 5 + COALESCE(b.bronze, 0) * 1) AS score,
          COUNT(r.id) AS games_completed
      FROM users u
      LEFT JOIN user_coin_balances b ON b.user_id = u.id
      -- Only wins count toward games_completed; games the player gave up on do not.
      LEFT JOIN results r ON r.user_id = u.id AND r.outcome = 'won'
      GROUP BY u.id, b.gold, b.silver, b.bronze
      ORDER BY score DESC
    `);
  } catch (err) {
    console.error("Failed to rebuild views", err);
  }
}

rebuildViews();

/**
 * Converts a subset of Postgres SQL (as used throughout this codebase) into
 * SQLite-compatible SQL, so the route/socket handlers written against a
 * pg-style `pool.query(text, params)` API don't need to change:
 *   - `now()` and `now() - interval 'N units'`  -> SQLite datetime() calls
 *   - `$1, $2, ...` positional params           -> `?`
 *   - `::type` / `::type[]` casts               -> stripped (SQLite is untyped)
 *   - `= ANY(?)` (array parameter)              -> `IN (?, ?, ...)`, expanding params
 */
function transformSql(sqlText: string): string {
  let sql = sqlText;
  sql = sql.replace(
    /now\(\)\s*-\s*interval\s*'(\d+)\s*(minute|minutes|hour|hours|day|days)'/gi,
    (_m, n, unit) => `datetime('now','-${n} ${unit}')`
  );
  sql = sql.replace(/now\(\)/gi, "datetime('now')");
  sql = sql.replace(/::\w+(\[\])?/g, "");
  sql = sql.replace(/\$\d+/g, "?");
  return sql;
}

/** Best-effort: parse TEXT columns that hold JSON (our JSONB-replacement columns) back into objects. */
function parseJsonFields<T extends Record<string, unknown>>(row: T): T {
  for (const key of Object.keys(row)) {
    const value = row[key];
    if (typeof value === "string" && (value.startsWith("{") || value.startsWith("["))) {
      try {
        (row as Record<string, unknown>)[key] = JSON.parse(value);
      } catch {
        /* not actually JSON, leave as-is */
      }
    }
  }
  return row;
}

export interface QueryResult<T> {
  rows: T[];
  rowCount: number;
}

async function query<T = any>(text: string, params: unknown[] = []): Promise<QueryResult<T>> {
  let sql = transformSql(text);
  let finalParams = params;

  const anyIdx = sql.indexOf("= ANY(?)");
  if (anyIdx !== -1) {
    const paramIndexBefore = (sql.slice(0, anyIdx).match(/\?/g) ?? []).length;
    const arrayParam = params[paramIndexBefore] as unknown[];
    const placeholders = arrayParam.map(() => "?").join(", ");
    sql = sql.replace("= ANY(?)", `IN (${placeholders})`);
    finalParams = [
      ...params.slice(0, paramIndexBefore),
      ...arrayParam,
      ...params.slice(paramIndexBefore + 1),
    ];
  }

  const stmt = sqlite.prepare(sql);

  if (stmt.reader) {
    const rows = stmt.all(...(finalParams as any[])) as T[];
    const parsed = rows.map((r) => parseJsonFields(r as Record<string, unknown>)) as T[];
    return { rows: parsed, rowCount: parsed.length };
  }

  const info = stmt.run(...(finalParams as any[]));
  return { rows: [], rowCount: info.changes };
}

/** Drop-in replacement for the previous `pg.Pool`, used the same way throughout the app. */
export const pool = { query };

export async function syncEnvAllowlist(): Promise<void> {
  for (const email of config.allowlist.emails) {
    await pool.query(
      `INSERT INTO allowlist (email, role, added_by)
       VALUES ($1, $2, 'env')
       ON CONFLICT (email) DO NOTHING`,
      [email, config.allowlist.defaultRole]
    );
  }
}

export async function assertDbReady(): Promise<void> {
  await pool.query("SELECT 1 FROM allowlist LIMIT 1");
}
