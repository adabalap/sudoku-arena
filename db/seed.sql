-- Optional manual seed. The backend already bootstraps ALLOWLIST_EMAILS from
-- .env automatically on startup (see backend/src/db.ts syncEnvAllowlist), so
-- most deployments never need to run this by hand. Kept here as a reference
-- for adding an admin directly against the SQLite file, e.g.:
--   sqlite3 data/sudoku.db < db/seed.sql

INSERT OR IGNORE INTO allowlist (email, role, added_by)
VALUES ('admin@example.com', 'admin', 'seed');
