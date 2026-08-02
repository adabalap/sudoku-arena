import { Server } from "socket.io";
import { Server as HttpServer } from "http";
import { verifySocketToken, SESSION_COOKIE } from "../auth/middleware";
import { registerPresenceHandlers, setUserStatus, trackConnection, untrackConnection } from "./presence";
import {
  registerGroupHandlers,
  listOpenRooms,
  scheduleUserDeparture,
  reattachUser,
  startInactivitySweep,
  rehydrateRooms,
} from "./group";
import { config } from "../config";

function extractCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const match = cookieHeader
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.split("=").slice(1).join("=")) : null;
}

export function createSocketServer(httpServer: HttpServer): Server {
  const io = new Server(httpServer, {
    cors: {
      origin: config.publicUrl,
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    const token = extractCookie(socket.handshake.headers.cookie, SESSION_COOKIE);
    if (!token) {
      next(new Error("Unauthorized"));
      return;
    }
    const userId = await verifySocketToken(token);
    if (!userId) {
      next(new Error("Unauthorized"));
      return;
    }
    socket.data.userId = userId;
    next();
  });

  io.on("connection", (socket) => {
    const userId = socket.data.userId as string;

    // Register every event listener synchronously, before any `await` — a
    // client can (and does, e.g. right after a resync) send events the instant
    // "connect" fires, and if the listener isn't registered yet, that event is
    // silently dropped with no error and no ack, which looks like a hang on
    // the client. Async setup work (below) must never gate listener registration.
    socket.join(`user:${userId}`);
    registerPresenceHandlers(io, socket);
    registerGroupHandlers(io, socket);

    socket.on("group:list_open", (_payload, ack?: (res: any) => void) => {
      ack?.({ rooms: listOpenRooms() });
    });

    socket.on("disconnect", async () => {
      const isLastConnection = untrackConnection(userId);
      if (isLastConnection) {
        await setUserStatus(io, userId, "offline");
        scheduleUserDeparture(io, userId);
      }
    });

    // Now safe to do async setup — listeners already exist for anything the
    // client sends while this is in flight.
    (async () => {
      trackConnection(userId);
      await setUserStatus(io, userId, "online");
      // If this user was already tracked as a member of a group room (their
      // previous socket dropped and this is a reconnect), re-subscribe them to
      // that room's broadcast channel and push a fresh state snapshot.
      await reattachUser(io, socket, userId);
    })().catch((err) => {
      console.error("Error during socket connection setup", err);
    });
  });

  // Restore any live group rooms that were in flight before this process
  // started — without this, every restart/deploy silently destroys them.
  rehydrateRooms()
    .then((n) => {
      if (n > 0) console.log(`Restored ${n} in-flight group room(s) after restart`);
    })
    .catch((err) => console.error("Failed to rehydrate group rooms", err));

  startInactivitySweep(io);

  return io;
}
