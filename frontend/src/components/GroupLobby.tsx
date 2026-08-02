import { useEffect, useRef, useState } from "react";
import {
  Box,
  Paper,
  Typography,
  Button,
  ToggleButtonGroup,
  ToggleButton,
  Avatar,
  AvatarGroup,
  Stack,
  Chip,
  CircularProgress,
} from "@mui/material";
import GroupsIcon from "@mui/icons-material/Groups";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import { useSocket } from "../context/SocketContext";
import OpenGamesPanel from "./OpenGamesPanel";
import PlayersPanel from "./PlayersPanel";
import { useAuth } from "../context/AuthContext";

type Difficulty = "easy" | "medium" | "tough";

interface Member {
  id: string;
  display_name: string;
  avatar_url: string | null;
}

interface RoomState {
  gameId: string;
  leaderId: string;
  difficulty: Difficulty;
  status: "waiting" | "active" | "completed";
  memberIds: string[];
  members?: Member[];
}

interface OpenRoom {
  gameId: string;
  leaderId: string;
  difficulty: Difficulty;
  status: string;       // "waiting" (not started) or "active" (already running)
  memberIds: string[];
  joinable?: boolean;
}

const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  easy: "Easy",
  medium: "Medium",
  tough: "Tough",
};

export default function GroupLobby({
  onGameStart,
}: {
  onGameStart: (payload: { gameId: string; puzzle: number[]; leaderId: string }) => void;
}) {
  const { socket, liveUsers } = useSocket();
  const { user } = useAuth();
  const [difficulty, setDifficulty] = useState<Difficulty>("easy");
  const [room, setRoom] = useState<RoomState | null>(null);
  const [openRooms, setOpenRooms] = useState<OpenRoom[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [creating, setCreating] = useState(false);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [invitedIds, setInvitedIds] = useState<Set<string>>(new Set());
  const [rejoinable, setRejoinable] = useState<{ game_id: string; status: string; difficulty: string } | null>(null);
  const [rejoining, setRejoining] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const roomRef = useRef<RoomState | null>(null);
  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  useEffect(() => {
    if (!socket) return;

    const onState = (state: RoomState) => setRoom(state);
    const onStarted = (payload: { gameId: string; puzzle: number[]; leaderId: string }) => {
      onGameStart(payload);
    };
    const onRoomsUpdate = (payload: { rooms: OpenRoom[] }) => {
      setOpenRooms(payload.rooms ?? []);
      setLoadingRooms(false);
    };
    const onRoomExpired = (payload: { gameId: string }) => {
      if (roomRef.current?.gameId !== payload.gameId) return;
      setRoom(null);
      setErrorMsg("That room was closed after sitting idle for a while — create a new one.");
    };

    socket.on("group:state", onState);
    socket.on("group:started", onStarted);
    socket.on("group:rooms_update", onRoomsUpdate);
    socket.on("group:room_expired", onRoomExpired);

    socket.emit("group:list_open", {}, (res: { rooms: OpenRoom[] }) => {
      setOpenRooms(res?.rooms ?? []);
      setLoadingRooms(false);
    });

    // "Did I drop out of a game that's still running?" — covers coming back
    // after being out of signal longer than the automatic reconnect window.
    socket.emit("group:my_active_game", {}, (res: { game: any }) => {
      setRejoinable(res?.game ?? null);
    });

    return () => {
      socket.off("group:state", onState);
      socket.off("group:started", onStarted);
      socket.off("group:rooms_update", onRoomsUpdate);
      socket.off("group:room_expired", onRoomExpired);
    };
  }, [socket, onGameStart]);

  const createRoom = () => {
    setErrorMsg(null);
    setCreating(true);
    socket?.emit("group:create", { difficulty }, (res: { ok: boolean; gameId?: string }) => {
      setCreating(false);
      if (res.ok) {
        setInvitedIds(new Set());
      } else {
        setErrorMsg("Couldn't create a room. Try again.");
      }
    });
  };

  const joinRoom = (gameId: string) => {
    setErrorMsg(null);
    setJoiningId(gameId);
    socket?.emit("group:join", { gameId }, (res: { ok: boolean; error?: string }) => {
      setJoiningId(null);
      if (!res.ok) setErrorMsg(res.error ?? "Couldn't join that room.");
    });
  };

  const startGame = () => {
    if (!room) return;
    setErrorMsg(null);
    setStarting(true);
    socket?.emit("group:start", { gameId: room.gameId }, (res: { ok: boolean; error?: string }) => {
      setStarting(false);
      if (!res.ok) setErrorMsg(res.error ?? "Couldn't start the game.");
    });
  };

  const rejoinGame = () => {
    if (!rejoinable || !socket) return;
    setRejoining(true);
    socket.emit("group:join", { gameId: rejoinable.game_id }, (res: { ok: boolean; error?: string }) => {
      setRejoining(false);
      if (!res.ok) {
        setErrorMsg(res.error ?? "That game is no longer available.");
        setRejoinable(null);
      }
    });
  };

  const cancelRoom = () => {
    if (!room || !socket) return;
    socket.emit("group:cancel_room", { gameId: room.gameId }, (res: { ok: boolean; error?: string }) => {
      if (res.ok) setRoom(null);
      else setErrorMsg(res.error ?? "Couldn't cancel the room.");
    });
  };

  const inviteUser = (targetUserId: string) => {
    if (!room) return;
    socket?.emit(
      "group:invite",
      { gameId: room.gameId, targetUserId },
      (res: { ok: boolean; error?: string }) => {
        if (res.ok) {
          setInvitedIds((prev) => new Set(prev).add(targetUserId));
        } else {
          setErrorMsg(res.error ?? "Couldn't send that invite.");
        }
      }
    );
  };

  const isLeader = room?.leaderId === user?.id;

  function memberName(id: string): string {
    if (id === user?.id) return "You";
    return room?.members?.find((m) => m.id === id)?.display_name ?? liveUsers.find((u) => u.id === id)?.display_name ?? "Player";
  }
  function memberAvatar(id: string): string | null {
    return room?.members?.find((m) => m.id === id)?.avatar_url ?? liveUsers.find((u) => u.id === id)?.avatar_url ?? null;
  }

  // ---- Waiting room view ----
  if (room && room.status === "waiting") {
    return (
      <Box sx={{ px: { xs: 2, sm: 0 }, maxWidth: 480, mx: "auto" }}>
        <Paper sx={{ p: { xs: 2.5, sm: 3 } }} elevation={0}>
          <Chip
            label={DIFFICULTY_LABEL[room.difficulty]}
            color="primary"
            size="small"
            sx={{ mb: 1.5 }}
          />
          <Typography variant="h6" fontWeight={700} gutterBottom>
            Waiting room
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            {isLeader
              ? "You're the leader — start whenever everyone's ready."
              : "Waiting for the leader to start the game…"}
          </Typography>
          {isLeader && (
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{ mb: 2.5, p: 1.25, borderRadius: 2, bgcolor: "action.hover" }}
            >
              Others join from <strong>Group play → Open rooms</strong>, or you can
              invite them below. You don’t have to wait — starting now keeps the game
              listed, and anyone joining later is timed from their own start.
            </Typography>
          )}

          <Stack spacing={1.25} sx={{ mb: 3 }}>
            {room.memberIds.map((id) => (
              <Box
                key={id}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 1.5,
                  p: 1,
                  borderRadius: 2,
                  bgcolor: "action.hover",
                }}
              >
                <Avatar src={memberAvatar(id) ?? undefined} sx={{ width: 36, height: 36 }}>
                  {memberName(id)[0]}
                </Avatar>
                <Typography variant="body2" fontWeight={500} sx={{ flexGrow: 1 }}>
                  {memberName(id)}
                </Typography>
                {id === room.leaderId && (
                  <Chip label="Leader" size="small" color="primary" variant="outlined" />
                )}
              </Box>
            ))}
          </Stack>

          {isLeader && (
            <Box sx={{ mb: 2.5 }}>
              <PlayersPanel onInvite={inviteUser} invitedIds={invitedIds} compact />
            </Box>
          )}

          {errorMsg && (
            <Typography variant="body2" color="error" sx={{ mb: 1.5 }}>
              {errorMsg}
            </Typography>
          )}

          {isLeader ? (
            <>
              <Button
                variant="contained"
                onClick={startGame}
                disabled={room.memberIds.length < 1 || starting}
                fullWidth
                size="large"
                startIcon={starting ? <CircularProgress size={18} color="inherit" /> : <PlayArrowIcon />}
                sx={{ py: 1.25 }}
              >
                {starting ? "Starting…" : "Start game"}
              </Button>
              {/* Only offered before the game starts — once players are solving,
                  cancelling would throw away work they've already done. */}
              <Button fullWidth size="small" color="error" onClick={cancelRoom} sx={{ mt: 1 }}>
                Cancel room
              </Button>
            </>
          ) : (
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, color: "text.secondary" }}>
              <CircularProgress size={18} />
              <Typography variant="body2">Waiting for the leader to start…</Typography>
            </Box>
          )}
        </Paper>
      </Box>
    );
  }

  // ---- Lobby / room browser view ----
  return (
    <Box sx={{ px: { xs: 2, sm: 0 }, maxWidth: 480, mx: "auto", pb: { xs: 8, sm: 2 }, minWidth: 0, overflowX: "hidden" }}>
      {rejoinable && (
        <Paper
          sx={{ p: { xs: 2, sm: 2.5 }, mb: 2.5, borderLeft: "4px solid", borderColor: "primary.main" }}
          elevation={0}
        >
          <Typography variant="subtitle2" fontWeight={700} gutterBottom>
            You have a game in progress
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            Your {rejoinable.difficulty} group game is still running. Pick up right
            where you left off — your board and time are saved.
          </Typography>
          <Box sx={{ display: "flex", gap: 1 }}>
            <Button variant="contained" size="small" onClick={rejoinGame} disabled={rejoining}>
              {rejoining ? "Rejoining…" : "Rejoin game"}
            </Button>
            <Button size="small" onClick={() => setRejoinable(null)}>
              Not now
            </Button>
          </Box>
        </Paper>
      )}

      {/* Games to join lead: creating was previously the first thing on the page,
          which nudged everyone into their own empty room. */}
      <Box sx={{ mb: 2.5 }}>
        <OpenGamesPanel
          rooms={openRooms}
          loading={loadingRooms}
          joiningId={joiningId}
          onJoin={joinRoom}
        />
      </Box>

      {/* Presence is its own panel now, not a cramped drawer footer. */}
      <Box sx={{ mb: 2.5 }}>
        <PlayersPanel />
      </Box>

      <Paper sx={{ p: { xs: 2, sm: 2.5 } }} elevation={0}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 2 }}>
          <GroupsIcon color="primary" />
          <Typography variant="subtitle1" fontWeight={700}>
            Start a new game
          </Typography>
        </Box>

        <Typography variant="subtitle2" color="text.secondary" gutterBottom>
          Difficulty
        </Typography>
        <ToggleButtonGroup
          exclusive
          value={difficulty}
          onChange={(_e, v) => v && setDifficulty(v)}
          fullWidth
          sx={{ mb: 2 }}
        >
          <ToggleButton value="easy" sx={{ py: 1.25 }}>Easy</ToggleButton>
          <ToggleButton value="medium" sx={{ py: 1.25 }}>Medium</ToggleButton>
          <ToggleButton value="tough" sx={{ py: 1.25 }}>Tough</ToggleButton>
        </ToggleButtonGroup>

        {errorMsg && (
          <Typography variant="body2" color="error" sx={{ mb: 1.5 }}>
            {errorMsg}
          </Typography>
        )}

        <Button
          variant="contained"
          onClick={createRoom}
          fullWidth
          size="large"
          disabled={creating}
          startIcon={creating ? <CircularProgress size={18} color="inherit" /> : <GroupsIcon />}
          sx={{ py: 1.25 }}
        >
          {creating ? "Creating…" : "Create game & invite"}
        </Button>
      </Paper>
    </Box>
  );
}
