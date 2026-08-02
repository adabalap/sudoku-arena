import { Router } from "express";
import { requireAuth } from "../auth/middleware";
import { pool } from "../db";
import { generatePuzzle } from "../sudoku/generator";
import { Difficulty } from "../types";
import { boardMatchesSolution, isBoardComplete } from "../sudoku/solver";
import { awardCompletionReward } from "../rewards";

export const gamesRouter = Router();
gamesRouter.use(requireAuth);

/** Start a new solo game, or resume the most recent unfinished one for this difficulty. */
gamesRouter.post("/solo/start", async (req, res) => {
  const { difficulty, resume } = req.body as {
    difficulty: Difficulty;
    resume?: boolean;
  };
  const userId = req.dbUser!.id;

  if (resume) {
    const existing = await pool.query(
      `SELECT g.id AS game_id, g.puzzle, g.difficulty, g.started_at,
              p.board_state, p.notes_state, p.mistakes, p.hints_used, p.elapsed_seconds
       FROM games g
       JOIN game_participants p ON p.game_id = g.id AND p.user_id = $1
       WHERE g.mode = 'solo' AND g.status = 'active' AND g.difficulty = $2
       ORDER BY g.created_at DESC LIMIT 1`,
      [userId, difficulty]
    );
    if (existing.rowCount && existing.rowCount > 0) {
      res.json({ game: existing.rows[0], resumed: true });
      return;
    }
  }

  // Explicitly starting a NEW puzzle: retire any unfinished game at this
  // difficulty first. We mark it 'abandoned' rather than deleting the row —
  // a hard DELETE would cascade into `results` and erase completed wins while
  // `rewards_transactions.game_id` (ON DELETE SET NULL) kept the coins, leaving
  // a player with coins but no recorded games.
  await pool.query(
    `UPDATE games SET status = 'abandoned', ended_at = now()
     WHERE mode = 'solo' AND status = 'active' AND difficulty = $1
       AND id IN (SELECT game_id FROM game_participants
                  WHERE user_id = $2 AND completed_at IS NULL)`,
    [difficulty, userId]
  );

  const { puzzle, solution } = generatePuzzle(difficulty);

  const gameResult = await pool.query(
    `INSERT INTO games (mode, difficulty, puzzle, solution, status, started_at)
     VALUES ('solo', $1, $2::jsonb, $3::jsonb, 'active', now())
     RETURNING id, puzzle, difficulty, started_at`,
    [difficulty, JSON.stringify(puzzle), JSON.stringify(solution)]
  );
  const game = gameResult.rows[0];

  await pool.query(
    `INSERT INTO game_participants (game_id, user_id, board_state, notes_state)
     VALUES ($1, $2, $3::jsonb, '{}'::jsonb)`,
    [game.id, userId, JSON.stringify(puzzle)]
  );

  await pool.query(
    "UPDATE users SET status = 'playing_solo', current_mode = $1, updated_at = now() WHERE id = $2",
    [difficulty, userId]
  );

  res.json({ game: { game_id: game.id, ...game }, resumed: false });
});

/** Persist current board/notes state (autosave, called periodically by the client). */
gamesRouter.put("/:gameId/state", async (req, res) => {
  const { boardState, notesState, mistakes, hintsUsed, elapsedSeconds } = req.body as {
    boardState: number[];
    notesState?: Record<string, number[]>;
    mistakes: number;
    hintsUsed: number;
    elapsedSeconds?: number;
  };
  const cellsFilled = boardState.filter((v) => v !== 0).length;
  const progressPct = Math.round((cellsFilled / 81) * 10000) / 100;

  await pool.query(
    `UPDATE game_participants
     SET board_state = $1::jsonb, notes_state = $2::jsonb,
         -- Counters are MONOTONIC. They only ever increase.
         --   * hints_used is incremented authoritatively by /hint; a plain
         --     assignment here let an in-flight autosave built from stale client
         --     state silently erase a hint the player had just taken (and let a
         --     modified client report zero forever).
         --   * mistakes likewise must not be lowered — neither Undo nor Reset
         --     absolves a mistake that was actually made.
         mistakes = MAX(mistakes, $3),
         hints_used = MAX(hints_used, $4),
         cells_filled = $5, progress_pct = $6,
         elapsed_seconds = MAX(elapsed_seconds, $7)
     WHERE game_id = $8 AND user_id = $9`,
    [
      JSON.stringify(boardState),
      JSON.stringify(notesState ?? {}),
      mistakes,
      hintsUsed,
      cellsFilled,
      progressPct,
      // MAX() so a stale autosave arriving out of order can never wind the
      // clock backwards.
      Math.max(0, Math.floor(elapsedSeconds ?? 0)),
      req.params.gameId,
      req.dbUser!.id,
    ]
  );
  res.json({ ok: true, progressPct });
});

/** Reveal one correct cell value as a hint; increments hints_used. */
gamesRouter.post("/:gameId/hint", async (req, res) => {
  const { cellIndex } = req.body as { cellIndex: number };
  const gameResult = await pool.query(
    "SELECT solution FROM games WHERE id = $1",
    [req.params.gameId]
  );
  if (gameResult.rowCount === 0) {
    res.status(404).json({ error: "Game not found" });
    return;
  }
  const solution: number[] = gameResult.rows[0].solution;
  const value = solution[cellIndex];

  await pool.query(
    `UPDATE game_participants SET hints_used = hints_used + 1
     WHERE game_id = $1 AND user_id = $2`,
    [req.params.gameId, req.dbUser!.id]
  );

  res.json({ cellIndex, value });
});

/** Mark a solo game complete, validate the board, and award coins. */
gamesRouter.post("/:gameId/complete", async (req, res) => {
  const { boardState, timeSeconds } = req.body as {
    boardState: number[];
    timeSeconds: number;
  };
  const userId = req.dbUser!.id;
  const gameId = req.params.gameId;

  const gameResult = await pool.query(
    "SELECT solution, difficulty, mode FROM games WHERE id = $1",
    [gameId]
  );
  if (gameResult.rowCount === 0) {
    res.status(404).json({ error: "Game not found" });
    return;
  }
  const { solution, difficulty, mode } = gameResult.rows[0];

  if (!isBoardComplete(boardState) || !boardMatchesSolution(boardState, solution)) {
    res.status(400).json({ error: "Board is not a valid completed solution" });
    return;
  }

  const participant = await pool.query<{
    mistakes: number; hints_used: number; completed_at: string | null;
    elapsed_seconds: number; started_at: string | null;
  }>(
    `SELECT gp.mistakes, gp.hints_used, gp.completed_at, gp.elapsed_seconds,
            COALESCE(gp.started_at, g.started_at, g.created_at) AS started_at
     FROM game_participants gp JOIN games g ON g.id = gp.game_id
     WHERE gp.game_id = $1 AND gp.user_id = $2`,
    [gameId, userId]
  );
  if (participant.rowCount === 0) {
    res.status(403).json({ error: "Not your game" });
    return;
  }
  // Idempotency guard. Without this the endpoint could be replayed to mint coins
  // indefinitely — each call re-ran the reward logic for the same puzzle.
  if (participant.rows[0].completed_at) {
    res.status(409).json({ error: "This game has already been completed." });
    return;
  }
  const { mistakes, hints_used: hintsUsed } = participant.rows[0];

  await pool.query(
    `UPDATE game_participants SET board_state = $1::jsonb, cells_filled = 81,
       progress_pct = 100, completed_at = now() WHERE game_id = $2 AND user_id = $3`,
    [JSON.stringify(boardState), gameId, userId]
  );

  if (mode === "solo") {
    await pool.query(
      "UPDATE games SET status = 'completed', ended_at = now() WHERE id = $1",
      [gameId]
    );
  }

  // Final time = the greater of what the client reports and what we already
  // persisted, then clamped to the wall-clock window the game could possibly
  // have occupied. This survives an app restart and stops a stale or
  // under-reported client value from producing an impossible best time.
  const startedAtMs = participant.rows[0].started_at
    ? new Date(participant.rows[0].started_at.replace(" ", "T") + "Z").getTime()
    : Date.now();
  const wallClockSeconds = Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000));
  const claimed = Math.max(0, Math.floor(timeSeconds ?? 0));
  // NOTE: a plain `wallClockSeconds || MAX` is wrong — zero is falsy, so a game
  // finished inside the same second would get an unbounded clamp. Only fall back
  // to "no bound" when we genuinely have no start time to bound against.
  const upperBound = participant.rows[0].started_at
    ? wallClockSeconds + 5 // small grace for clock skew between client and server
    : Number.MAX_SAFE_INTEGER;
  const finalSeconds = Math.min(
    Math.max(claimed, participant.rows[0].elapsed_seconds ?? 0),
    upperBound
  );

  await pool.query(
    `INSERT INTO results (game_id, user_id, difficulty, mode, time_seconds, mistakes, hints_used)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [gameId, userId, difficulty, mode, finalSeconds, mistakes, hintsUsed]
  );

  // Every win pays a flat difficulty-based coin, whether solo or group — see rewards.ts.
  const rewardResult = await awardCompletionReward(userId, gameId, difficulty as Difficulty);

  await pool.query(
    "UPDATE users SET status = 'completed', updated_at = now() WHERE id = $1",
    [userId]
  );

  res.json({
    ok: true,
    coinsAwarded: rewardResult.awarded,
    balances: rewardResult.balances,
    giftsUnlocked: rewardResult.giftsUnlocked,
  });
});

/**
 * The player's most recently solved puzzles, for reviewing afterwards.
 * Returns the original puzzle (givens), the full solution, and the board the
 * player actually submitted, so the UI can show what they filled in versus the
 * answer. Capped at three: this is for reflection, not an archive.
 */
/** Unfinished solo games, so the difficulty screen can offer "resume" or
 * "start fresh" instead of silently forcing a resume. */
gamesRouter.get("/solo/saved", async (req, res) => {
  const result = await pool.query(
    `SELECT g.id AS game_id, g.difficulty, g.puzzle, gp.board_state,
            gp.mistakes, gp.hints_used, gp.joined_at
     FROM game_participants gp
     JOIN games g ON g.id = gp.game_id
     WHERE gp.user_id = $1 AND g.mode = 'solo' AND g.status = 'active'
       AND gp.completed_at IS NULL
     ORDER BY g.created_at DESC`,
    [req.dbUser!.id]
  );

  // Report progress as blanks solved, matching how group progress is measured.
  const saved = result.rows.map((r: any) => {
    const puzzle: number[] = r.puzzle;
    const board: number[] = r.board_state ?? puzzle;
    const totalBlanks = puzzle.filter((v) => v === 0).length;
    const filled = board.filter((v, i) => puzzle[i] === 0 && v !== 0).length;
    return {
      game_id: r.game_id,
      difficulty: r.difficulty,
      filled,
      totalBlanks,
      mistakes: r.mistakes,
      hints_used: r.hints_used,
    };
  });

  // One saved game per difficulty — the newest wins if older ones ever linger.
  const seen = new Set<string>();
  res.json({ saved: saved.filter((s) => (seen.has(s.difficulty) ? false : seen.add(s.difficulty))) });
});

/**
 * Discard an unfinished game. Deliberately a soft abandon: completed games and
 * anything already recorded in `results` / `rewards_transactions` are untouched,
 * so earned coins and leaderboard standing can never be destroyed by this.
 */
/**
 * End a solo game early ("give up").
 *
 * This deliberately RECORDS the attempt rather than erasing it: the game is
 * marked 'abandoned' and a result row is written with outcome='gave_up', so the
 * player keeps an honest history of what they attempted. Because the leaderboard
 * counts only outcome='won', a give-up can never inflate anyone's win count.
 * No coins are awarded. Returns the solution so the player can see the answer.
 */
gamesRouter.post("/:gameId/give-up", async (req, res) => {
  const userId = req.dbUser!.id;
  const gameId = req.params.gameId;
  const { timeSeconds } = req.body as { timeSeconds?: number };

  const game = await pool.query<{ mode: string; status: string; difficulty: string; solution: number[] }>(
    "SELECT mode, status, difficulty, solution FROM games WHERE id = $1",
    [gameId]
  );
  if (game.rowCount === 0) {
    res.status(404).json({ error: "Game not found" });
    return;
  }
  const participant = await pool.query<{ completed_at: string | null; mistakes: number; hints_used: number }>(
    "SELECT completed_at, mistakes, hints_used FROM game_participants WHERE game_id = $1 AND user_id = $2",
    [gameId, userId]
  );
  if (participant.rowCount === 0) {
    res.status(403).json({ error: "Not your game" });
    return;
  }
  if (participant.rows[0].completed_at) {
    res.status(400).json({ error: "You've already finished this game." });
    return;
  }
  // Group games are shared — one player bailing must not end it for everyone.
  // The leader ends a group game via the group controls instead.
  if (game.rows[0].mode !== "solo") {
    res.status(400).json({ error: "In a group game the leader ends the round for everyone." });
    return;
  }

  await pool.query(
    "UPDATE games SET status = 'abandoned', ended_at = now() WHERE id = $1 AND status = 'active'",
    [gameId]
  );
  await pool.query(
    `INSERT INTO results (game_id, user_id, difficulty, mode, time_seconds, mistakes, hints_used, outcome)
     VALUES ($1, $2, $3, 'solo', $4, $5, $6, 'gave_up')`,
    [
      gameId,
      userId,
      game.rows[0].difficulty,
      Math.max(0, Math.floor(timeSeconds ?? 0)),
      participant.rows[0].mistakes,
      participant.rows[0].hints_used,
    ]
  );

  res.json({ ok: true, solution: game.rows[0].solution });
});

/**
 * "Check" — reports which of the player's OWN entries are wrong.
 *
 * Returns only the indices of incorrect cells, never the correct values, so it
 * can't be used as a free solver. Given cells are excluded because they're
 * always right by construction.
 */
gamesRouter.post("/:gameId/check", async (req, res) => {
  const { boardState } = req.body as { boardState: number[] };
  if (!Array.isArray(boardState) || boardState.length !== 81) {
    res.status(400).json({ error: "A full 81-cell board is required." });
    return;
  }
  const game = await pool.query<{ puzzle: number[]; solution: number[] }>(
    "SELECT puzzle, solution FROM games WHERE id = $1",
    [req.params.gameId]
  );
  if (game.rowCount === 0) {
    res.status(404).json({ error: "Game not found" });
    return;
  }
  const own = await pool.query(
    "SELECT 1 FROM game_participants WHERE game_id = $1 AND user_id = $2",
    [req.params.gameId, req.dbUser!.id]
  );
  if (own.rowCount === 0) {
    res.status(403).json({ error: "Not your game" });
    return;
  }

  const { puzzle, solution } = game.rows[0];
  const wrong: number[] = [];
  for (let i = 0; i < 81; i++) {
    if (puzzle[i] !== 0) continue;              // a given, not the player's entry
    if (boardState[i] === 0) continue;          // still blank, not an error
    if (boardState[i] !== solution[i]) wrong.push(i);
  }
  res.json({ wrong, filled: boardState.filter((v, i) => puzzle[i] === 0 && v !== 0).length });
});

gamesRouter.get("/recent-solved", async (req, res) => {
  const limitParam = parseInt(String(req.query.limit ?? "3"), 10);
  const limit = Math.min(Math.max(Number.isNaN(limitParam) ? 3 : limitParam, 1), 10);

  const result = await pool.query(
    `SELECT g.id            AS game_id,
            g.difficulty,
            g.mode,
            g.puzzle,
            g.solution,
            gp.board_state,
            gp.mistakes,
            gp.hints_used,
            gp.completed_at,
            r.time_seconds,
            r.finish_rank
     FROM game_participants gp
     JOIN games g   ON g.id = gp.game_id
     LEFT JOIN results r ON r.game_id = gp.game_id AND r.user_id = gp.user_id
     WHERE gp.user_id = $1 AND gp.completed_at IS NOT NULL
     ORDER BY gp.completed_at DESC
     LIMIT $2`,
    [req.dbUser!.id, limit]
  );

  res.json({ games: result.rows });
});

gamesRouter.get("/history", async (req, res) => {
  const result = await pool.query(
    `SELECT r.*, g.mode AS game_mode FROM results r
     JOIN games g ON g.id = r.game_id
     WHERE r.user_id = $1 ORDER BY r.created_at DESC LIMIT 25`,
    [req.dbUser!.id]
  );
  res.json({ history: result.rows });
});
