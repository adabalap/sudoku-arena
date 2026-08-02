/**
 * SQLite schema for Sudoku Arena. Applied automatically at backend startup
 * (see db.ts) — no separate database container or migration step needed.
 *
 * Notes on the Postgres -> SQLite conversion:
 * - UUID primary keys use a SQL-expression DEFAULT that generates a v4-style
 *   UUID from SQLite's built-in randomblob()/hex() functions, so callers don't
 *   need to generate ids in application code (INSERT ... RETURNING * still works,
 *   since better-sqlite3 bundles a modern SQLite with RETURNING support).
 * - JSONB columns become TEXT (app code stores/reads JSON strings).
 * - now() becomes DEFAULT (datetime('now')) / datetime('now', '-N units').
 * - CREATE OR REPLACE VIEW becomes CREATE VIEW IF NOT EXISTS.
 */

const UUID_DEFAULT = `(
    lower(hex(randomblob(4))) || '-' ||
    lower(hex(randomblob(2))) || '-4' ||
    substr(lower(hex(randomblob(2))), 2) || '-' ||
    substr('89ab', abs(random()) % 4 + 1, 1) ||
    substr(lower(hex(randomblob(2))), 2) || '-' ||
    lower(hex(randomblob(6)))
  )`;

export const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

-- ============================================================
-- Access control
-- ============================================================

CREATE TABLE IF NOT EXISTS allowlist (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    email       TEXT NOT NULL UNIQUE,
    role        TEXT NOT NULL DEFAULT 'player' CHECK (role IN ('admin', 'player')),
    added_by    TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
    id             TEXT PRIMARY KEY DEFAULT ${UUID_DEFAULT},
    google_sub     TEXT NOT NULL UNIQUE,
    email          TEXT NOT NULL UNIQUE,
    display_name   TEXT NOT NULL,
    avatar_url     TEXT,
    role           TEXT NOT NULL DEFAULT 'player' CHECK (role IN ('admin', 'player')),
    status         TEXT NOT NULL DEFAULT 'offline'
                   CHECK (status IN ('online','playing_solo','waiting_for_group',
                                      'in_group_game','completed','idle','offline')),
    current_mode   TEXT,
    last_seen_at   TEXT,
    created_at     TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);

-- ============================================================
-- Games
-- ============================================================

CREATE TABLE IF NOT EXISTS games (
    id              TEXT PRIMARY KEY DEFAULT ${UUID_DEFAULT},
    mode            TEXT NOT NULL CHECK (mode IN ('solo', 'group')),
    difficulty      TEXT NOT NULL CHECK (difficulty IN ('easy', 'medium', 'tough')),
    puzzle          TEXT NOT NULL,          -- JSON: 81-length array, 0 = blank
    solution        TEXT NOT NULL,          -- JSON: 81-length array, full solution
    leader_user_id  TEXT REFERENCES users(id),
    status          TEXT NOT NULL DEFAULT 'waiting'
                    CHECK (status IN ('waiting', 'active', 'completed', 'abandoned')),
    started_at      TEXT,
    elapsed_seconds INTEGER NOT NULL DEFAULT 0,   -- accumulated ACTIVE play time
    ended_at        TEXT,
    created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS game_participants (
    id              TEXT PRIMARY KEY DEFAULT ${UUID_DEFAULT},
    game_id         TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    board_state     TEXT NOT NULL,          -- JSON: current 81-length working board
    notes_state     TEXT,                   -- JSON: pencil marks per cell
    mistakes        INTEGER NOT NULL DEFAULT 0,
    hints_used      INTEGER NOT NULL DEFAULT 0,
    cells_filled    INTEGER NOT NULL DEFAULT 0,
    progress_pct    NUMERIC NOT NULL DEFAULT 0,
    completed_at    TEXT,
    finish_rank     INTEGER,
    joined_at       TEXT NOT NULL DEFAULT (datetime('now')),
    started_at      TEXT,          -- when THIS player began; enables fair late joins
    UNIQUE (game_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_participants_game ON game_participants(game_id);

CREATE TABLE IF NOT EXISTS moves (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id         TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    cell_index      INTEGER NOT NULL CHECK (cell_index BETWEEN 0 AND 80),
    value           INTEGER CHECK (value BETWEEN 0 AND 9),
    is_note         INTEGER NOT NULL DEFAULT 0,
    was_correct     INTEGER,
    created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_moves_game_user ON moves(game_id, user_id);

CREATE TABLE IF NOT EXISTS results (
    id              TEXT PRIMARY KEY DEFAULT ${UUID_DEFAULT},
    game_id         TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    difficulty      TEXT NOT NULL,
    mode            TEXT NOT NULL,
    time_seconds    INTEGER NOT NULL,
    mistakes        INTEGER NOT NULL DEFAULT 0,
    hints_used      INTEGER NOT NULL DEFAULT 0,
    finish_rank     INTEGER,
    outcome         TEXT NOT NULL DEFAULT 'won',   -- 'won' | 'gave_up'
    created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================
-- Rewards / coin ledger
-- ============================================================

CREATE TABLE IF NOT EXISTS rewards_transactions (
    id              TEXT PRIMARY KEY DEFAULT ${UUID_DEFAULT},
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    game_id         TEXT REFERENCES games(id) ON DELETE SET NULL,
    gold            INTEGER NOT NULL DEFAULT 0,
    silver          INTEGER NOT NULL DEFAULT 0,
    bronze          INTEGER NOT NULL DEFAULT 0,
    reason          TEXT NOT NULL,
    created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_rewards_user ON rewards_transactions(user_id);

CREATE TABLE IF NOT EXISTS milestones (
    id              TEXT PRIMARY KEY DEFAULT ${UUID_DEFAULT},
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    milestone_type  TEXT NOT NULL,          -- e.g. 'gold_25'
    milestone_tier  INTEGER NOT NULL,       -- 1st, 2nd, 3rd time this milestone is hit
    achieved_at     TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (user_id, milestone_type, milestone_tier)
);

CREATE VIEW IF NOT EXISTS user_coin_balances AS
SELECT
    user_id,
    COALESCE(SUM(gold), 0)   AS gold,
    COALESCE(SUM(silver), 0) AS silver,
    COALESCE(SUM(bronze), 0) AS bronze
FROM rewards_transactions
GROUP BY user_id;

CREATE VIEW IF NOT EXISTS leaderboard AS
SELECT
    u.id AS user_id,
    u.display_name,
    u.avatar_url,
    COALESCE(b.gold, 0) AS gold,
    COALESCE(b.silver, 0) AS silver,
    COALESCE(b.bronze, 0) AS bronze,
    -- weighted to match the 5 bronze -> 1 silver -> 1 gold conversion hierarchy
    (COALESCE(b.gold, 0) * 25 + COALESCE(b.silver, 0) * 5 + COALESCE(b.bronze, 0) * 1) AS score,
    COUNT(r.id) AS games_completed
FROM users u
LEFT JOIN user_coin_balances b ON b.user_id = u.id
LEFT JOIN results r ON r.user_id = u.id AND r.outcome = 'won'
GROUP BY u.id, b.gold, b.silver, b.bronze
ORDER BY score DESC;
`;
