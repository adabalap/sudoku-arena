-- Sudoku Arena — SQLite schema (reference copy).
--
-- This is applied automatically by the backend at startup (see
-- backend/src/schema.ts + backend/src/db.ts) — you do NOT need to run this
-- file by hand for a normal deploy. It's kept here purely as a readable
-- reference / for manual inspection with `sqlite3 data/sudoku.db`.
--
-- UUID primary keys use a SQL-expression default (randomblob()/hex()) so no
-- app-side id generation is needed. JSON columns are stored as TEXT.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS allowlist (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    email       TEXT NOT NULL UNIQUE,
    role        TEXT NOT NULL DEFAULT 'player' CHECK (role IN ('admin', 'player')),
    added_by    TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
    id             TEXT PRIMARY KEY DEFAULT (
                       lower(hex(randomblob(4))) || '-' ||
                       lower(hex(randomblob(2))) || '-4' ||
                       substr(lower(hex(randomblob(2))), 2) || '-' ||
                       substr('89ab', abs(random()) % 4 + 1, 1) ||
                       substr(lower(hex(randomblob(2))), 2) || '-' ||
                       lower(hex(randomblob(6)))
                   ),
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

CREATE TABLE IF NOT EXISTS games (
    id              TEXT PRIMARY KEY DEFAULT (
                        lower(hex(randomblob(4))) || '-' ||
                        lower(hex(randomblob(2))) || '-4' ||
                        substr(lower(hex(randomblob(2))), 2) || '-' ||
                        substr('89ab', abs(random()) % 4 + 1, 1) ||
                        substr(lower(hex(randomblob(2))), 2) || '-' ||
                        lower(hex(randomblob(6)))
                    ),
    mode            TEXT NOT NULL CHECK (mode IN ('solo', 'group')),
    difficulty      TEXT NOT NULL CHECK (difficulty IN ('easy', 'medium', 'tough')),
    puzzle          TEXT NOT NULL,
    solution        TEXT NOT NULL,
    leader_user_id  TEXT REFERENCES users(id),
    status          TEXT NOT NULL DEFAULT 'waiting'
                    CHECK (status IN ('waiting', 'active', 'completed', 'abandoned')),
    started_at      TEXT,
    elapsed_seconds INTEGER NOT NULL DEFAULT 0,   -- accumulated ACTIVE play time
    ended_at        TEXT,
    created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS game_participants (
    id              TEXT PRIMARY KEY DEFAULT (
                        lower(hex(randomblob(4))) || '-' ||
                        lower(hex(randomblob(2))) || '-4' ||
                        substr(lower(hex(randomblob(2))), 2) || '-' ||
                        substr('89ab', abs(random()) % 4 + 1, 1) ||
                        substr(lower(hex(randomblob(2))), 2) || '-' ||
                        lower(hex(randomblob(6)))
                    ),
    game_id         TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    board_state     TEXT NOT NULL,
    notes_state     TEXT,
    mistakes        INTEGER NOT NULL DEFAULT 0,
    hints_used      INTEGER NOT NULL DEFAULT 0,
    cells_filled    INTEGER NOT NULL DEFAULT 0,
    progress_pct    NUMERIC NOT NULL DEFAULT 0,
    completed_at    TEXT,
    finish_rank     INTEGER,
    joined_at       TEXT NOT NULL DEFAULT (datetime('now')),
    started_at      TEXT,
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
    id              TEXT PRIMARY KEY DEFAULT (
                        lower(hex(randomblob(4))) || '-' ||
                        lower(hex(randomblob(2))) || '-4' ||
                        substr(lower(hex(randomblob(2))), 2) || '-' ||
                        substr('89ab', abs(random()) % 4 + 1, 1) ||
                        substr(lower(hex(randomblob(2))), 2) || '-' ||
                        lower(hex(randomblob(6)))
                    ),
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

CREATE TABLE IF NOT EXISTS rewards_transactions (
    id              TEXT PRIMARY KEY DEFAULT (
                        lower(hex(randomblob(4))) || '-' ||
                        lower(hex(randomblob(2))) || '-4' ||
                        substr(lower(hex(randomblob(2))), 2) || '-' ||
                        substr('89ab', abs(random()) % 4 + 1, 1) ||
                        substr(lower(hex(randomblob(2))), 2) || '-' ||
                        lower(hex(randomblob(6)))
                    ),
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
    id              TEXT PRIMARY KEY DEFAULT (
                        lower(hex(randomblob(4))) || '-' ||
                        lower(hex(randomblob(2))) || '-4' ||
                        substr(lower(hex(randomblob(2))), 2) || '-' ||
                        substr('89ab', abs(random()) % 4 + 1, 1) ||
                        substr(lower(hex(randomblob(2))), 2) || '-' ||
                        lower(hex(randomblob(6)))
                    ),
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    milestone_type  TEXT NOT NULL,
    milestone_tier  INTEGER NOT NULL,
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
    (COALESCE(b.gold, 0) * 25 + COALESCE(b.silver, 0) * 5 + COALESCE(b.bronze, 0) * 1) AS score,
    COUNT(r.id) AS games_completed
FROM users u
LEFT JOIN user_coin_balances b ON b.user_id = u.id
LEFT JOIN results r ON r.user_id = u.id AND r.outcome = 'won'
GROUP BY u.id, b.gold, b.silver, b.bronze
ORDER BY score DESC;
