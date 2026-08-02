import { Server, Socket } from "socket.io";
import { pool } from "../db";
import { UserStatus } from "../types";

// Tracks how many active socket connections each user currently has, since a
// user might have multiple tabs/devices open. Only flip to offline when the
// last connection drops.
const activeConnections = new Map<string, number>();

export async function broadcastLiveUsers(io: Server): Promise<void> {
  const result = await pool.query(
    `SELECT id, display_name, email, avatar_url, status, current_mode, last_seen_at
     FROM users
     WHERE status != 'offline' OR last_seen_at > now() - interval '15 minutes'
     ORDER BY last_seen_at DESC NULLS LAST`
  );
  io.emit("presence:update", { users: result.rows });
}

export async function setUserStatus(
  io: Server,
  userId: string,
  status: UserStatus,
  currentMode: string | null = null
): Promise<void> {
  await pool.query(
    `UPDATE users SET status = $1, current_mode = $2, last_seen_at = now(), updated_at = now()
     WHERE id = $3`,
    [status, currentMode, userId]
  );
  await broadcastLiveUsers(io);
}

export function registerPresenceHandlers(io: Server, socket: Socket): void {
  const userId = socket.data.userId as string;

  socket.on("presence:heartbeat", async () => {
    await pool.query(
      "UPDATE users SET last_seen_at = now() WHERE id = $1",
      [userId]
    );
  });

  socket.on("presence:set_idle", async () => {
    await setUserStatus(io, userId, "idle");
  });

  socket.on("presence:set_online", async () => {
    await setUserStatus(io, userId, "online");
  });

  // Note: disconnect handling lives in sockets/index.ts, not here — it needs to
  // make a single "was this really their last connection?" decision and share it
  // with group-room departure logic, rather than each module counting independently
  // (which previously caused group rooms to be torn down on every tab close, not
  // just the last one).
}

export function trackConnection(userId: string): void {
  activeConnections.set(userId, (activeConnections.get(userId) ?? 0) + 1);
}

/** Decrements the connection count for a dropped socket and returns whether
 * this was the user's last remaining connection (i.e. they're now truly offline,
 * not just closing one of several open tabs). */
export function untrackConnection(userId: string): boolean {
  const remaining = (activeConnections.get(userId) ?? 1) - 1;
  if (remaining <= 0) {
    activeConnections.delete(userId);
    return true;
  }
  activeConnections.set(userId, remaining);
  return false;
}
