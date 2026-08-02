import { Router } from "express";
import { requireAuth } from "../auth/middleware";
import { pool } from "../db";

export const usersRouter = Router();

/** All users seen recently, with live status — powers the burger menu / side panel. */
usersRouter.get("/live", requireAuth, async (_req, res) => {
  const result = await pool.query(
    `SELECT id, display_name, email, avatar_url, status, current_mode, last_seen_at
     FROM users
     WHERE status != 'offline' OR last_seen_at > now() - interval '15 minutes'
     ORDER BY
       CASE status
         WHEN 'online' THEN 0
         WHEN 'waiting_for_group' THEN 1
         WHEN 'in_group_game' THEN 2
         WHEN 'playing_solo' THEN 3
         WHEN 'idle' THEN 4
         WHEN 'completed' THEN 5
         ELSE 6
       END,
       last_seen_at DESC NULLS LAST`
  );
  res.json({ users: result.rows });
});

usersRouter.get("/me/stats", requireAuth, async (req, res) => {
  const userId = req.dbUser!.id;
  const byDifficulty = await pool.query(
    `SELECT difficulty, mode, COUNT(*) AS wins, MIN(time_seconds) AS best_time,
            AVG(mistakes) AS avg_mistakes
     FROM results
     WHERE user_id = $1 AND outcome = 'won'
     GROUP BY difficulty, mode`,
    [userId]
  );
  const totals = await pool.query(
    "SELECT COUNT(*) AS total_games FROM results WHERE user_id = $1 AND outcome = 'won'",
    [userId]
  );
  const bestGroupRank = await pool.query(
    "SELECT MIN(finish_rank) AS best_rank FROM results WHERE user_id = $1 AND mode = 'group' AND outcome = 'won' AND finish_rank IS NOT NULL",
    [userId]
  );
  res.json({
    byDifficulty: byDifficulty.rows,
    totalGames: totals.rows[0]?.total_games ?? 0,
    bestGroupRank: bestGroupRank.rows[0]?.best_rank ?? null,
  });
});

/**
 * Update the player's own profile. Only display_name is editable — email and
 * avatar come from Google and are refreshed on each sign-in, so overriding them
 * locally would just be silently reverted.
 */
usersRouter.patch("/me", requireAuth, async (req, res) => {
  const { displayName } = req.body as { displayName?: string };
  const trimmed = (displayName ?? "").trim();

  if (!trimmed) {
    res.status(400).json({ error: "Display name can't be empty." });
    return;
  }
  if (trimmed.length > 40) {
    res.status(400).json({ error: "Display name must be 40 characters or fewer." });
    return;
  }

  const updated = await pool.query(
    `UPDATE users SET display_name = $1, updated_at = now() WHERE id = $2
     RETURNING id, email, display_name, avatar_url, role, status`,
    [trimmed, req.dbUser!.id]
  );
  res.json({ user: updated.rows[0] });
});

usersRouter.get("/me/wallet", requireAuth, async (req, res) => {
  const result = await pool.query(
    "SELECT gold, silver, bronze FROM user_coin_balances WHERE user_id = $1",
    [req.dbUser!.id]
  );
  const wallet = result.rows[0] ?? { gold: 0, silver: 0, bronze: 0 };
  res.json({ wallet });
});

usersRouter.get("/me/transactions", requireAuth, async (req, res) => {
  const result = await pool.query(
    `SELECT id, gold, silver, bronze, reason, created_at
     FROM rewards_transactions
     WHERE user_id = $1
     ORDER BY created_at DESC
     LIMIT 50`,
    [req.dbUser!.id]
  );
  res.json({ transactions: result.rows });
});

usersRouter.get("/leaderboard", requireAuth, async (_req, res) => {
  const result = await pool.query(
    "SELECT * FROM leaderboard ORDER BY score DESC LIMIT 50"
  );
  res.json({ leaderboard: result.rows });
});
