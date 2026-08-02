import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { io, Socket } from "socket.io-client";
import { useAuth } from "./AuthContext";

export interface LiveUser {
  id: string;
  display_name: string;
  email: string;
  avatar_url: string | null;
  status: string;
  current_mode: string | null;
  last_seen_at: string | null;
}

interface SocketContextValue {
  socket: Socket | null;
  liveUsers: LiveUser[];
}

const SocketContext = createContext<SocketContextValue>({
  socket: null,
  liveUsers: [],
});

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL ?? "/";

export function SocketProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [liveUsers, setLiveUsers] = useState<LiveUser[]>([]);
  const socketRef = useRef<Socket | null>(null);
  const [, forceRender] = useState(0);

  useEffect(() => {
    if (!user) {
      socketRef.current?.disconnect();
      socketRef.current = null;
      forceRender((n) => n + 1);
      return;
    }

    const socket = io(SOCKET_URL, { withCredentials: true });
    socketRef.current = socket;
    forceRender((n) => n + 1);

    socket.on("presence:update", (payload: { users: LiveUser[] }) => {
      setLiveUsers(payload.users);
    });

    // Send a heartbeat periodically so idle-but-open tabs stay marked active.
    const heartbeat = setInterval(() => socket.emit("presence:heartbeat"), 30000);

    return () => {
      clearInterval(heartbeat);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [user]);

  return (
    <SocketContext.Provider value={{ socket: socketRef.current, liveUsers }}>
      {children}
    </SocketContext.Provider>
  );
}

export function useSocket(): SocketContextValue {
  return useContext(SocketContext);
}
