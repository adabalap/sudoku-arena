import { Server, Socket } from "socket.io";
import { pool } from "../db";
import { generatePuzzle } from "../sudoku/generator";
import { boardMatchesSolution, isBoardComplete } from "../sudoku/solver";
import { Difficulty } from "../types";
import { setUserStatus } from "./presence";
import { awardCompletionReward } from "../rewards";

interface GroupRoom {
  gameId: string;
  leaderId: string;
  difficulty: Difficulty;
  status: "waiting" | "active" | "completed";
  memberIds: Set<string>;
  puzzle: number[];
  solution: number[];
  startedAt: number | null;
  finishOrder: string[]; // userIds in arrival order — used for "X just finished" flavor only;
  // the AUTHORITATIVE final ranking is computed in finalizeRoom() from time_seconds + mistakes,
  // so a paused-then-resumed player isn't unfairly penalized for finishing later in wall-clock time.
  lastActivityAt: number;
  warnedInactivity: boolean;
}

// In-memory registry of live group rooms, keyed by gameId. Persisted rows in
// `games`/`game_participants` back this up so history/results survive restarts,
// but active-room orchestration (who's in the lobby, turn order) lives here for speed.
const rooms = new Map<string, GroupRoom>();

// A room with no activity (create/join/start/progress/pause/complete) for this
// long is considered abandoned and cleaned up automatically.
const WAITING_ROOM_TIMEOUT_MS = 15 * 60 * 1000; // 15 min — never started, just remove it
const ACTIVE_GAME_WARNING_MS = 25 * 60 * 1000; // warn players 5 min before the active cutoff
const ACTIVE_GAME_TIMEOUT_MS = 30 * 60 * 1000; // 30 min idle mid-game — finalize with whoever finished
const INACTIVITY_SWEEP_INTERVAL_MS = 60 * 1000; // check once a minute

// A dropped WebSocket (screen lock, backgrounding, network handoff, or a page
// reload) is extremely common on mobile and is NOT the same thing as a player
// leaving. Give reconnection this long before treating a disconnect as final —
// this is what makes a phone briefly losing signal mid-game not silently evict
// someone (or delete their room if they were the only member).
const DISCONNECT_GRACE_MS = 60 * 1000;
const pendingDepartures = new Map<string, NodeJS.Timeout>(); // key: `${gameId}:${userId}`

function touch(room: GroupRoom): void {
  room.lastActivityAt = Date.now();
  room.warnedInactivity = false;
}

function findRoomsForUser(userId: string): GroupRoom[] {
  return Array.from(rooms.values()).filter((r) => r.memberIds.has(userId));
}

function roomPublicState(room: GroupRoom) {
  return {
    gameId: room.gameId,
    leaderId: room.leaderId,
    difficulty: room.difficulty,
    status: room.status,
    memberIds: Array.from(room.memberIds),
  };
}

/** Push the current open-room list to every connected client, not just those already
 * inside a room — this is what makes newly created rooms show up live for everyone
 * sitting in the group play lobby. */
function broadcastOpenRooms(io: Server): void {
  io.emit("group:rooms_update", { rooms: listOpenRooms() });
}

async function fetchDisplayInfo(userIds: string[]) {
  if (userIds.length === 0) return [];
  const result = await pool.query(
    "SELECT id, display_name, avatar_url FROM users WHERE id = ANY($1::uuid[])",
    [userIds]
  );
  return result.rows;
}

/** Room state plus resolved member profiles — used for every broadcast so the
 * client never has to show a bare user id. */
async function fullRoomState(room: GroupRoom) {
  const members = await fetchDisplayInfo(Array.from(room.memberIds));
  return { ...roomPublicState(room), members };
}

/**
 * Computes the authoritative final standings once a group game is over (either
 * everyone finished, or the leader ended it early). Ranking is by time taken
 * (ascending), with mistakes and then hints used as tiebreakers — never by
 * wall-clock arrival order, so pausing doesn't unfairly cost someone their spot.
 * Players who never completed simply don't appear in the standings.
 */
async function finalizeRoom(
  io: Server,
  room: GroupRoom,
  reason: "all_finished" | "leader_ended" | "inactivity" = "all_finished"
): Promise<void> {
  room.status = "completed";

  const standingsRes = await pool.query<{
    id: string;
    user_id: string;
    time_seconds: number;
    mistakes: number;
    hints_used: number;
    display_name: string;
    avatar_url: string | null;
  }>(
    `SELECT r.id, r.user_id, r.time_seconds, r.mistakes, r.hints_used,
            u.display_name, u.avatar_url
     FROM results r
     JOIN users u ON u.id = r.user_id
     WHERE r.game_id = $1
     ORDER BY r.time_seconds ASC, r.mistakes ASC, r.hints_used ASC`,
    [room.gameId]
  );

  const standings = standingsRes.rows.map((row, i) => ({ ...row, finish_rank: i + 1 }));

  for (const row of standings) {
    await pool.query("UPDATE results SET finish_rank = $1 WHERE id = $2", [
      row.finish_rank,
      row.id,
    ]);
    await pool.query(
      "UPDATE game_participants SET finish_rank = $1 WHERE game_id = $2 AND user_id = $3",
      [row.finish_rank, room.gameId, row.user_id]
    );
  }

  await pool.query("UPDATE games SET status = 'completed', ended_at = now() WHERE id = $1", [
    room.gameId,
  ]);

  for (const memberId of room.memberIds) {
    // Someone who finished this game early may already be in ANOTHER live game.
    // Overwriting their status to 'completed' would misreport them as idle.
    const elsewhere = Array.from(rooms.values()).some(
      (r) => r.gameId !== room.gameId && r.status === "active" && r.memberIds.has(memberId)
    );
    if (!elsewhere) {
      await setUserStatus(io, memberId, "completed", room.difficulty);
    }
  }

  io.to(`group:${room.gameId}`).emit("group:finished", {
    gameId: room.gameId,
    standings,
    reason,
  });

  rooms.delete(room.gameId);
  broadcastOpenRooms(io);
}

export function registerGroupHandlers(io: Server, socket: Socket): void {
  const userId = socket.data.userId as string;

  socket.on(
    "group:create",
    async (payload: { difficulty: Difficulty }, ack?: (res: any) => void) => {
      const { puzzle, solution } = generatePuzzle(payload.difficulty);

      const gameResult = await pool.query(
        `INSERT INTO games (mode, difficulty, puzzle, solution, leader_user_id, status)
         VALUES ('group', $1, $2::jsonb, $3::jsonb, $4, 'waiting')
         RETURNING id`,
        [payload.difficulty, JSON.stringify(puzzle), JSON.stringify(solution), userId]
      );
      const gameId = gameResult.rows[0].id;

      const room: GroupRoom = {
        gameId,
        leaderId: userId,
        difficulty: payload.difficulty,
        status: "waiting",
        memberIds: new Set([userId]),
        puzzle,
        solution,
        startedAt: null,
        finishOrder: [],
        lastActivityAt: Date.now(),
        warnedInactivity: false,
      };
      rooms.set(gameId, room);

      await pool.query(
        `INSERT INTO game_participants (game_id, user_id, board_state, notes_state)
         VALUES ($1, $2, $3::jsonb, '{}'::jsonb)`,
        [gameId, userId, JSON.stringify(puzzle)]
      );

      socket.join(`group:${gameId}`);
      await setUserStatus(io, userId, "waiting_for_group", payload.difficulty);

      io.to(`group:${gameId}`).emit("group:state", await fullRoomState(room));
      broadcastOpenRooms(io);
      ack?.({ ok: true, gameId });
    }
  );

  socket.on(
    "group:join",
    async (payload: { gameId: string }, ack?: (res: any) => void) => {
      const room = rooms.get(payload.gameId);
      if (!room) {
        ack?.({ ok: false, error: "Room not found" });
        return;
      }

      // Joining an ACTIVE game. This covers BOTH cases with the same code path:
      //   - rejoining after being out of signal, and
      //   - joining a game that started before you got here (late join).
      // Both are fair because each player is timed from their OWN start.
      if (room.status === "active") {
        await pool.query(
          `INSERT INTO game_participants (game_id, user_id, board_state, notes_state, started_at)
           VALUES ($1, $2, $3::jsonb, '{}'::jsonb, now())
           ON CONFLICT (game_id, user_id) DO NOTHING`,
          [room.gameId, userId, JSON.stringify(room.puzzle)]
        );
        // Existing participants who never got a start stamp (e.g. rows created
        // before this column existed) get one now rather than racing from zero.
        await pool.query(
          "UPDATE game_participants SET started_at = now() WHERE game_id = $1 AND user_id = $2 AND started_at IS NULL",
          [room.gameId, userId]
        );

        room.memberIds.add(userId);
        touch(room);
        socket.join(`group:${room.gameId}`);
        await setUserStatus(io, userId, "in_group_game", room.difficulty);
        socket.emit("group:resync", await buildActiveResyncPayload(room, userId));
        io.to(`group:${room.gameId}`).emit("group:state", await fullRoomState(room));
        broadcastOpenRooms(io);
        ack?.({ ok: true, resyncing: true });
        return;
      }

      if (room.status !== "waiting") {
        ack?.({ ok: false, error: "Room not available to join" });
        return;
      }
      room.memberIds.add(userId);
      touch(room);

      await pool.query(
        `INSERT INTO game_participants (game_id, user_id, board_state, notes_state)
         VALUES ($1, $2, $3::jsonb, '{}'::jsonb)
         ON CONFLICT (game_id, user_id) DO NOTHING`,
        [room.gameId, userId, JSON.stringify(room.puzzle)]
      );

      socket.join(`group:${room.gameId}`);
      await setUserStatus(io, userId, "waiting_for_group", room.difficulty);

      io.to(`group:${room.gameId}`).emit("group:state", await fullRoomState(room));
      broadcastOpenRooms(io);
      ack?.({ ok: true });
    }
  );

  /** "Do I have an unfinished game to go back to?" — checked from the group-play
   * lobby so a player returning after a long outage (past the automatic
   * reconnect grace period) sees a "Rejoin" option instead of a dead end. */
  socket.on(
    "group:my_active_game",
    async (_payload: unknown, ack?: (res: any) => void) => {
      const result = await pool.query<{ game_id: string; status: string; difficulty: string }>(
        `SELECT g.id AS game_id, g.status, g.difficulty
         FROM games g
         JOIN game_participants gp ON gp.game_id = g.id
         WHERE gp.user_id = $1 AND g.mode = 'group'
           AND g.status IN ('waiting', 'active') AND gp.completed_at IS NULL
         ORDER BY g.created_at DESC LIMIT 1`,
        [userId]
      );
      ack?.({ game: result.rows[0] ?? null });
    }
  );

  /** Only the leader may start the game. */
  socket.on(
    "group:start",
    async (payload: { gameId: string }, ack?: (res: any) => void) => {
      const room = rooms.get(payload.gameId);
      if (!room) {
        ack?.({ ok: false, error: "Room not found" });
        return;
      }
      if (room.leaderId !== userId) {
        ack?.({ ok: false, error: "Only the leader can start the game" });
        return;
      }
      if (room.memberIds.size < 1) {
        ack?.({ ok: false, error: "Need at least one player" });
        return;
      }

      room.status = "active";
      room.startedAt = Date.now();
      touch(room);

      await pool.query(
        "UPDATE games SET status = 'active', started_at = now() WHERE id = $1",
        [room.gameId]
      );
      // Each participant is timed from their own start, so everyone in the
      // waiting room begins together while late joiners start when they arrive.
      await pool.query(
        "UPDATE game_participants SET started_at = now() WHERE game_id = $1 AND started_at IS NULL",
        [room.gameId]
      );
      for (const memberId of room.memberIds) {
        await setUserStatus(io, memberId, "in_group_game", room.difficulty);
      }

      io.to(`group:${room.gameId}`).emit("group:started", {
        gameId: room.gameId,
        puzzle: room.puzzle,
        startedAt: room.startedAt,
        myStartedAt: room.startedAt,
        leaderId: room.leaderId,
      });
      broadcastOpenRooms(io);
      ack?.({ ok: true });
    }
  );

  /** Progress updates: cells filled / percentage only, never the actual values. */
  socket.on(
    "group:progress",
    async (payload: {
      gameId: string;
      boardState: number[];
      mistakes?: number;
      elapsedSeconds?: number;
      notesState?: Record<string, number[]>;
    }) => {
      const room = rooms.get(payload.gameId);
      if (!room || room.status !== "active") return;
      touch(room);

      // Progress must measure what the PLAYER has done, not how full the grid
      // looks — the puzzle ships with 25-45 clues already filled, so counting
      // every non-empty cell made everyone start at ~55% before their first move.
      // Only blanks (puzzle[i] === 0) count, against the total blanks to solve.
      const totalBlanks = room.puzzle.filter((v) => v === 0).length;
      const cellsFilled = payload.boardState.filter(
        (v, i) => room.puzzle[i] === 0 && v !== 0
      ).length;
      const progressPct =
        totalBlanks === 0 ? 100 : Math.round((cellsFilled / totalBlanks) * 10000) / 100;

      await pool.query(
        `UPDATE game_participants SET board_state = $1::jsonb, cells_filled = $2,
           progress_pct = $3,
           -- Monotonic: see the note in routes/games.ts. A stale in-flight update
           -- must never lower a counter.
           mistakes = MAX(mistakes, $4),
           elapsed_seconds = MAX(elapsed_seconds, $5),
           notes_state = $6::jsonb
         WHERE game_id = $7 AND user_id = $8`,
        [
          JSON.stringify(payload.boardState),
          cellsFilled,
          progressPct,
          payload.mistakes ?? 0,
          // MAX() so an out-of-order update can't wind the clock back.
          Math.max(0, Math.floor(payload.elapsedSeconds ?? 0)),
          // Pencil marks were previously never persisted in group play, so they
          // vanished on any reconnect.
          JSON.stringify(payload.notesState ?? {}),
          room.gameId,
          userId,
        ]
      );

      io.to(`group:${room.gameId}`).emit("group:progress_update", {
        gameId: room.gameId,
        userId,
        progressPct,
        cellsFilled,
        totalBlanks,
      });
    }
  );

  /** Lightweight relay so other players can see "Player X paused" — purely informational,
   * pausing doesn't touch server-side game state; fairness is handled entirely by
   * ranking on self-reported active time_seconds + mistakes once everyone finishes. */
  socket.on("group:pause_state", (payload: { gameId: string; paused: boolean }) => {
    const room = rooms.get(payload.gameId);
    if (!room) return;
    touch(room);
    io.to(`group:${payload.gameId}`).emit("group:pause_state", {
      userId,
      paused: payload.paused,
    });
  });

  /** Leader invites a specific online user directly — distinct from the open-rooms
   * list, which anyone can browse and join themselves. This targets one person. */
  socket.on(
    "group:invite",
    async (payload: { gameId: string; targetUserId: string }, ack?: (res: any) => void) => {
      const room = rooms.get(payload.gameId);
      if (!room || room.status !== "waiting") {
        ack?.({ ok: false, error: "Room not available" });
        return;
      }
      if (room.leaderId !== userId) {
        ack?.({ ok: false, error: "Only the leader can send invites" });
        return;
      }
      if (room.memberIds.has(payload.targetUserId)) {
        ack?.({ ok: false, error: "Already in the room" });
        return;
      }

      const [inviter] = await fetchDisplayInfo([userId]);
      touch(room);

      io.to(`user:${payload.targetUserId}`).emit("group:invited", {
        gameId: room.gameId,
        difficulty: room.difficulty,
        fromUserId: userId,
        fromDisplayName: inviter?.display_name ?? "Someone",
        fromAvatarUrl: inviter?.avatar_url ?? null,
      });

      ack?.({ ok: true });
    }
  );

  socket.on(
    "group:complete",
    async (
      payload: {
        gameId: string;
        boardState: number[];
        timeSeconds: number;
        mistakes?: number;
        hintsUsed?: number;
      },
      ack?: (res: any) => void
    ) => {
      const room = rooms.get(payload.gameId);
      if (!room || room.status !== "active") {
        ack?.({ ok: false, error: "Game not active" });
        return;
      }
      if (!isBoardComplete(payload.boardState) ||
          !boardMatchesSolution(payload.boardState, room.solution)) {
        ack?.({ ok: false, error: "Board does not match the solution" });
        return;
      }
      if (room.finishOrder.includes(userId)) {
        ack?.({ ok: false, error: "Already completed" });
        return;
      }
      // The in-memory check above is lost on restart, so confirm against the
      // database too — otherwise a replayed completion could re-award coins.
      const already = await pool.query(
        "SELECT 1 FROM game_participants WHERE game_id = $1 AND user_id = $2 AND completed_at IS NOT NULL",
        [room.gameId, userId]
      );
      if (already.rowCount > 0) {
        ack?.({ ok: false, error: "Already completed" });
        return;
      }

      room.finishOrder.push(userId);
      touch(room);
      const arrivalPosition = room.finishOrder.length;
      // Take whichever is higher: what the client reports now, or what the server
      // already recorded. Counters can't be talked down at the finish line.
      const mistakes = Math.max(payload.mistakes ?? 0, 0);
      const hintsUsed = Math.max(payload.hintsUsed ?? 0, 0);

      const persisted = await pool.query<{
        elapsed_seconds: number; started_at: string | null; mistakes: number; hints_used: number;
      }>(
        "SELECT elapsed_seconds, started_at, mistakes, hints_used FROM game_participants WHERE game_id = $1 AND user_id = $2",
        [room.gameId, userId]
      );
      const startedMs = persisted.rows[0]?.started_at
        ? new Date(persisted.rows[0].started_at.replace(" ", "T") + "Z").getTime()
        : room.startedAt ?? Date.now();
      const wallClock = Math.max(0, Math.floor((Date.now() - startedMs) / 1000));
      // See note in routes/games.ts: `wallClock || MAX` would be unbounded at zero.
      const upperBound = persisted.rows[0]?.started_at
        ? wallClock + 5
        : Number.MAX_SAFE_INTEGER;
      const finalSeconds = Math.min(
        Math.max(Math.floor(payload.timeSeconds ?? 0), persisted.rows[0]?.elapsed_seconds ?? 0),
        upperBound
      );

      const solvedBlanks = room.puzzle.filter((v) => v === 0).length;
      await pool.query(
        `UPDATE game_participants SET board_state = $1::jsonb, cells_filled = $2,
           progress_pct = 100, completed_at = now(), mistakes = $3, hints_used = $4
         WHERE game_id = $5 AND user_id = $6`,
        [JSON.stringify(payload.boardState), solvedBlanks, mistakes, hintsUsed, room.gameId, userId]
      );

      await pool.query(
        `INSERT INTO results (game_id, user_id, difficulty, mode, time_seconds, mistakes, hints_used)
         VALUES ($1, $2, $3, 'group', $4, $5, $6)`,
        [
          room.gameId, userId, room.difficulty, finalSeconds,
          Math.max(mistakes, persisted.rows[0]?.mistakes ?? 0),
          Math.max(hintsUsed, persisted.rows[0]?.hints_used ?? 0),
        ]
      );

      // Every win pays out immediately — placement no longer affects the coin
      // payout, only the final standings shown once the room finishes.
      const rewardResult = await awardCompletionReward(userId, room.gameId, room.difficulty);

      // Their clock is locked in. Put them back to 'online' rather than
      // 'in_group_game' so they show as available to others and can immediately
      // start a solo game or another room while the rest finish.
      await setUserStatus(io, userId, "online");

      io.to(`group:${room.gameId}`).emit("group:player_finished", {
        gameId: room.gameId,
        userId,
        arrivalPosition,
        coinsAwarded: rewardResult.awarded,
        giftsUnlocked: rewardResult.giftsUnlocked,
      });

      // Push a live "standings so far" snapshot so anyone waiting can watch the
      // running order build up instead of staring at a static progress bar.
      await broadcastRunningStandings(io, room);

      // Only close the room once EVERY participant has finished. Anyone still
      // solving keeps it open; the finisher is free to watch or go play elsewhere.
      await maybeFinalize(io, room);

      ack?.({
        ok: true,
        arrivalPosition,
        timeSeconds: finalSeconds,
        coinsAwarded: rewardResult.awarded,
        giftsUnlocked: rewardResult.giftsUnlocked,
      });
    }
  );

  /** "I've finished — let me go do something else while the others play."
   * Deliberately does NOT remove them from the roster: their result still counts
   * toward the final standings, and they stay subscribed to this room's channel
   * so the results still reach them wherever they are in the app. */
  socket.on(
    "group:release",
    async (payload: { gameId: string }, ack?: (res: any) => void) => {
      const room = rooms.get(payload.gameId);
      if (room) touch(room);
      await setUserStatus(io, userId, "online");
      ack?.({ ok: true });
    }
  );

  /** Leader can end the game early — needed now that players can pause indefinitely;
   * finalizes standings from whoever has completed so far. */
  socket.on(
    "group:end",
    async (payload: { gameId: string }, ack?: (res: any) => void) => {
      const room = rooms.get(payload.gameId);
      if (!room) {
        ack?.({ ok: false, error: "Room not found" });
        return;
      }
      if (room.leaderId !== userId) {
        ack?.({ ok: false, error: "Only the leader can end the game" });
        return;
      }
      if (room.status !== "active") {
        ack?.({ ok: false, error: "Game is not active" });
        return;
      }
      await finalizeRoom(io, room, "leader_ended");
      ack?.({ ok: true });
    }
  );

  /**
   * Leader cancels a room that hasn't started. Restricted to 'waiting' on
   * purpose: once a game is active other players have real time invested and
   * possibly finished results, so cancelling would destroy their work. The
   * leader ends an active game with group:end instead, which finalises
   * standings from whoever has finished.
   */
  socket.on(
    "group:cancel_room",
    async (payload: { gameId: string }, ack?: (res: any) => void) => {
      const room = rooms.get(payload.gameId);
      if (!room) {
        ack?.({ ok: false, error: "Room not found" });
        return;
      }
      if (room.leaderId !== userId) {
        ack?.({ ok: false, error: "Only the leader can cancel this room" });
        return;
      }
      if (room.status !== "waiting") {
        ack?.({ ok: false, error: "The game has already started — end it instead." });
        return;
      }

      io.to(`group:${room.gameId}`).emit("group:room_expired", {
        gameId: room.gameId,
        reason: "cancelled",
      });
      rooms.delete(room.gameId);
      await pool.query(
        "UPDATE games SET status = 'abandoned', ended_at = now() WHERE id = $1 AND status = 'waiting'",
        [room.gameId]
      );
      for (const memberId of room.memberIds) {
        await setUserStatus(io, memberId, "online");
      }
      broadcastOpenRooms(io);
      ack?.({ ok: true });
    }
  );

  socket.on("group:leave", async (payload: { gameId: string }) => {
    const room = rooms.get(payload.gameId);
    if (!room) return;
    socket.leave(`group:${payload.gameId}`);
    // Delegate to departFromRoom rather than deleting inline: it also updates the
    // game's status in the database. Deleting from memory only left the row as
    // 'waiting'/'active' forever, so a player was offered "rejoin your game in
    // progress" (read from the DB) and then told "Room not found" (read from
    // memory) — the two sources of truth silently diverged.
    await departFromRoom(io, room, userId);
  });
}

/**
 * Decides whether a group game is genuinely over, using the DATABASE as the
 * source of truth rather than the in-memory member set. `memberIds` shrinks when
 * a socket drops, which previously meant a game could be declared finished while
 * someone was still solving. A game ends only when every participant who ever
 * joined has a completed_at.
 */

/** Live "who's ahead so far" snapshot — emitted as players finish, so those still
 * solving (or watching after finishing) see a real running order. */
async function broadcastRunningStandings(io: Server, room: GroupRoom): Promise<void> {
  const res = await pool.query<{
    user_id: string;
    display_name: string;
    avatar_url: string | null;
    time_seconds: number;
    mistakes: number;
  }>(
    `SELECT r.user_id, u.display_name, u.avatar_url, r.time_seconds, r.mistakes
     FROM results r JOIN users u ON u.id = r.user_id
     WHERE r.game_id = $1
     ORDER BY r.time_seconds ASC, r.mistakes ASC`,
    [room.gameId]
  );
  const totalRes = await pool.query<{ total: number; done: number }>(
    `SELECT COUNT(*) AS total, COUNT(completed_at) AS done
     FROM game_participants WHERE game_id = $1`,
    [room.gameId]
  );
  io.to(`group:${room.gameId}`).emit("group:running_standings", {
    gameId: room.gameId,
    standings: res.rows.map((r, i) => ({ ...r, finish_rank: i + 1 })),
    total: totalRes.rows[0]?.total ?? 0,
    done: totalRes.rows[0]?.done ?? 0,
  });
}

async function maybeFinalize(io: Server, room: GroupRoom): Promise<boolean> {
  const res = await pool.query<{ total: number; done: number }>(
    `SELECT COUNT(*) AS total, COUNT(completed_at) AS done
     FROM game_participants WHERE game_id = $1`,
    [room.gameId]
  );
  const { total, done } = res.rows[0] ?? { total: 0, done: 0 };
  if (total > 0 && done >= total) {
    await finalizeRoom(io, room, "all_finished");
    return true;
  }
  return false;
}

/** Actually removes a user from a room — the real departure logic, run only
 * after the grace period elapses with no reconnection. */
async function departFromRoom(io: Server, room: GroupRoom, userId: string): Promise<void> {
  if (!room.memberIds.has(userId)) return;
  room.memberIds.delete(userId);
  if (room.memberIds.size === 0) {
    // Everyone's socket is gone — but that is NOT the same as everyone being
    // done. A locked phone screen empties memberIds while its owner is still
    // mid-puzzle. Only close the game if every participant genuinely finished;
    // otherwise KEEP the room alive so they can pick it back up, and let the
    // inactivity sweep retire it if nobody ever returns.
    if (await maybeFinalize(io, room)) return;
    if (room.finishOrder.length > 0) {
      // Some finished, some didn't, and nobody is currently connected. Leave the
      // room standing rather than robbing the unfinished players of their game.
      broadcastOpenRooms(io);
      return;
    }
    rooms.delete(room.gameId);
    // Mark it abandoned in the DB too — otherwise the game would sit forever
    // as status='active'/'waiting' with no end, and a returning player's
    // "do I have an unfinished game?" check would point at a room that no
    // longer exists in memory, a confusing dead end.
    await pool.query(
      "UPDATE games SET status = 'abandoned', ended_at = now() WHERE id = $1 AND status IN ('waiting', 'active')",
      [room.gameId]
    );
  } else {
    if (room.leaderId === userId && room.status === "waiting") {
      room.leaderId = Array.from(room.memberIds)[0];
    }
    io.to(`group:${room.gameId}`).emit("group:state", await fullRoomState(room));
  }
  broadcastOpenRooms(io);
}

/** Called when a user's LAST socket connection drops (not just one of several
 * open tabs — see untrackConnection in presence.ts). Rather than evicting them
 * immediately, this schedules departure after a grace period so a dropped
 * WebSocket (screen lock, backgrounding, network handoff, a page reload) — all
 * routine on mobile — doesn't silently kick someone out of a game they're still
 * very much playing. If they reconnect in time, reattachUser() cancels this. */
export function scheduleUserDeparture(io: Server, userId: string): void {
  for (const room of findRoomsForUser(userId)) {
    const key = `${room.gameId}:${userId}`;
    if (pendingDepartures.has(key)) continue; // already scheduled
    const timer = setTimeout(() => {
      pendingDepartures.delete(key);
      departFromRoom(io, room, userId).catch((err) =>
        console.error("Error processing scheduled room departure", err)
      );
    }, DISCONNECT_GRACE_MS);
    pendingDepartures.set(key, timer);
  }
}

/** Builds the full "catch me up" payload for an active game — used both when a
 * socket auto-reattaches on reconnect and when a player manually rejoins after
 * a longer outage. */
async function buildActiveResyncPayload(room: GroupRoom, userId: string) {
  const participants = await pool.query<{
    user_id: string;
    board_state: number[];
    notes_state: Record<string, number[]> | null;
    mistakes: number;
    hints_used: number;
    cells_filled: number;
    progress_pct: number;
    completed_at: string | null;
    started_at: string | null;
    elapsed_seconds: number;
  }>(
    `SELECT user_id, board_state, notes_state, mistakes, hints_used,
            cells_filled, progress_pct, completed_at, started_at, elapsed_seconds
     FROM game_participants WHERE game_id = $1`,
    [room.gameId]
  );
  const mine = participants.rows.find((p) => p.user_id === userId);

  const totalBlanks = room.puzzle.filter((v) => v === 0).length;

  return {
    gameId: room.gameId,
    puzzle: room.puzzle,
    totalBlanks,
    difficulty: room.difficulty,
    leaderId: room.leaderId,
    startedAt: room.startedAt,
    myBoardState: mine?.board_state ?? room.puzzle,
    myNotesState: mine?.notes_state ?? {},
    myMistakes: mine?.mistakes ?? 0,
    myHintsUsed: mine?.hints_used ?? 0,
    alreadyFinished: !!mine?.completed_at,
    // Each player is timed from their OWN start, which is what makes joining a
    // game already in progress fair rather than an automatic loss.
    // Accumulated ACTIVE time — resuming must not charge you for the hours the
    // app was closed, nor reset your clock to zero.
    myElapsedSeconds: mine?.elapsed_seconds ?? 0,
    myStartedAt: mine?.started_at
      ? new Date(mine.started_at.replace(" ", "T") + "Z").getTime()
      : room.startedAt,
    participants: participants.rows.map((p) => ({
      userId: p.user_id,
      progressPct: p.progress_pct,
      cellsFilled: p.cells_filled,
      finished: !!p.completed_at,
    })),
  };
}

/** Called on EVERY new connection (fresh login and reconnects alike). If this
 * user is already tracked as a member of any room — because their previous
 * socket dropped and they're now reconnecting — this cancels the pending
 * departure, re-subscribes their new socket to that room's broadcast channel
 * (Socket.IO room membership doesn't survive a reconnect on its own, even
 * though our own `memberIds` bookkeeping does), and pushes them a fresh state
 * snapshot so their UI can rebuild itself even after a full page reload wiped
 * all local React state. This is what fixes "my progress looks stale" and
 * "my room disappeared after I refreshed."
 */
export async function reattachUser(io: Server, socket: Socket, userId: string): Promise<void> {
  for (const room of findRoomsForUser(userId)) {
    const key = `${room.gameId}:${userId}`;
    const pending = pendingDepartures.get(key);
    if (pending) {
      clearTimeout(pending);
      pendingDepartures.delete(key);
    }

    socket.join(`group:${room.gameId}`);

    if (room.status === "waiting") {
      socket.emit("group:state", await fullRoomState(room));
      continue;
    }

    if (room.status === "active") {
      const payload = await buildActiveResyncPayload(room, userId);
      // If they've already finished this game, deliberately DON'T push them
      // back into its board — their clock is locked and they may well be off
      // playing something else. Staying joined to the channel (above) is enough
      // for the final standings to reach them whenever the room wraps up.
      if (!payload.alreadyFinished) {
        socket.emit("group:resync", payload);
      }
    }
  }
}

/**
 * Rebuilds the in-memory room registry from the database at startup.
 *
 * Without this, `rooms` is empty after every backend restart — including every
 * deploy — while the underlying `games` rows still say 'waiting'/'active'. That
 * produced the exact contradiction of a player being offered "rejoin your game
 * in progress" (read from the DB) while "Open rooms" sat empty (read from
 * memory). Rooms are now durable across restarts.
 *
 * Games older than STALE_REHYDRATE_CUTOFF_MS are retired rather than revived,
 * so a long-dead room doesn't pop back into the lobby after a restart.
 */
const STALE_REHYDRATE_CUTOFF_MS = 2 * 60 * 60 * 1000; // 2 hours

export async function rehydrateRooms(): Promise<number> {
  const cutoffIso = new Date(Date.now() - STALE_REHYDRATE_CUTOFF_MS)
    .toISOString()
    .replace("T", " ")
    .slice(0, 19);

  // Retire anything too old to be a live game any more.
  await pool.query(
    `UPDATE games SET status = 'abandoned', ended_at = now()
     WHERE mode = 'group' AND status IN ('waiting', 'active') AND created_at < $1`,
    [cutoffIso]
  );

  const games = await pool.query<{
    id: string;
    difficulty: Difficulty;
    puzzle: number[];
    solution: number[];
    leader_user_id: string | null;
    status: "waiting" | "active";
    started_at: string | null;
  }>(
    `SELECT id, difficulty, puzzle, solution, leader_user_id, status, started_at
     FROM games WHERE mode = 'group' AND status IN ('waiting', 'active')`
  );

  let restored = 0;
  for (const g of games.rows) {
    const participants = await pool.query<{ user_id: string; completed_at: string | null }>(
      `SELECT user_id, completed_at FROM game_participants
       WHERE game_id = $1 ORDER BY completed_at ASC NULLS LAST`,
      [g.id]
    );
    if (participants.rowCount === 0) continue;

    const memberIds = new Set(participants.rows.map((p) => p.user_id));
    const finishOrder = participants.rows
      .filter((p) => p.completed_at)
      .map((p) => p.user_id);

    rooms.set(g.id, {
      gameId: g.id,
      leaderId: g.leader_user_id ?? participants.rows[0].user_id,
      difficulty: g.difficulty,
      status: g.status,
      memberIds,
      puzzle: g.puzzle,
      solution: g.solution,
      startedAt: g.started_at ? new Date(g.started_at.replace(" ", "T") + "Z").getTime() : null,
      finishOrder,
      // Reset the idle clock: nobody should be penalised for the downtime.
      lastActivityAt: Date.now(),
      warnedInactivity: false,
    });
    restored++;
  }
  return restored;
}

/**
 * Rooms available to join. Deliberately includes rooms that are already ACTIVE:
 * players race the same puzzle on their own individual clocks, so joining late
 * is fair and the room does not have to disappear the moment it starts. Requiring
 * everyone to be in the lobby during the few seconds between "create" and "start"
 * was unworkable in practice.
 */
export function listOpenRooms() {
  return Array.from(rooms.values())
    .filter((r) => r.status === "waiting" || r.status === "active")
    .map((r) => ({ ...roomPublicState(r), joinable: true }));
}

/**
 * Periodic cleanup for abandoned rooms — this is what makes pause/resume safe to
 * leave open indefinitely without a room silently blocking others forever:
 *   - A waiting room (never started) idle past WAITING_ROOM_TIMEOUT_MS is just removed.
 *   - An active game gets a one-time warning 5 minutes before its cutoff, then is
 *     auto-finalized from whoever has completed so far, same as a manual leader end.
 */
export async function sweepInactiveRooms(io: Server): Promise<void> {
  const now = Date.now();
  let openRoomsChanged = false;

  for (const [gameId, room] of Array.from(rooms.entries())) {
    const idleFor = now - room.lastActivityAt;

    if (room.status === "waiting" && idleFor > WAITING_ROOM_TIMEOUT_MS) {
      io.to(`group:${gameId}`).emit("group:room_expired", {
        gameId,
        reason: "inactivity",
      });
      rooms.delete(gameId);
      await pool.query(
        "UPDATE games SET status = 'abandoned', ended_at = now() WHERE id = $1 AND status = 'waiting'",
        [gameId]
      );
      openRoomsChanged = true;
      continue;
    }

    if (room.status === "active") {
      if (!room.warnedInactivity && idleFor > ACTIVE_GAME_WARNING_MS) {
        room.warnedInactivity = true;
        const minutesRemaining = Math.ceil((ACTIVE_GAME_TIMEOUT_MS - idleFor) / 60000);
        io.to(`group:${gameId}`).emit("group:inactivity_warning", {
          gameId,
          minutesRemaining,
        });
      } else if (idleFor > ACTIVE_GAME_TIMEOUT_MS) {
        await finalizeRoom(io, room, "inactivity");
        openRoomsChanged = true;
      }
    }
  }

  if (openRoomsChanged) broadcastOpenRooms(io);
}

/** Starts the periodic sweep; called once from the socket server bootstrap. */
export function startInactivitySweep(io: Server): NodeJS.Timeout {
  return setInterval(() => {
    sweepInactiveRooms(io).catch((err) => {
      console.error("Error sweeping inactive group rooms", err);
    });
  }, INACTIVITY_SWEEP_INTERVAL_MS);
}
