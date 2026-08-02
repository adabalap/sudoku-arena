import { Box, Paper, Typography, Button, Chip, Stack, Avatar, AvatarGroup, CircularProgress } from "@mui/material";
import SportsEsportsIcon from "@mui/icons-material/SportsEsports";
import { useSocket } from "../context/SocketContext";

type Difficulty = "easy" | "medium" | "tough";

export interface OpenRoom {
  gameId: string;
  leaderId: string;
  difficulty: Difficulty;
  status: string;
  memberIds: string[];
}

const LABEL: Record<Difficulty, string> = { easy: "Easy", medium: "Medium", tough: "Tough" };

/**
 * Games you can join, as its own panel — and deliberately placed ABOVE the
 * "create a game" controls.
 *
 * When creating was the first thing on the page, the natural behaviour was to
 * create a room rather than look for one, so everyone ended up sitting in
 * separate empty rooms. Joining is the lower-friction action and the one that
 * actually produces a shared game, so it leads.
 */
export default function OpenGamesPanel({
  rooms,
  loading,
  joiningId,
  onJoin,
}: {
  rooms: OpenRoom[];
  loading: boolean;
  joiningId: string | null;
  onJoin: (gameId: string) => void;
}) {
  const { liveUsers } = useSocket();
  const nameOf = (id: string) => liveUsers.find((u) => u.id === id)?.display_name ?? "Player";
  const avatarOf = (id: string) => liveUsers.find((u) => u.id === id)?.avatar_url ?? undefined;

  return (
    <Paper sx={{ p: { xs: 2, sm: 2.5 } }} elevation={0}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1.5 }}>
        <SportsEsportsIcon color="primary" />
        <Typography variant="subtitle1" fontWeight={700} sx={{ flexGrow: 1 }}>
          Games to join
        </Typography>
        {rooms.length > 0 && (
          <Chip label={rooms.length} size="small" color="primary" sx={{ height: 22 }} />
        )}
      </Box>

      {loading && (
        <Box sx={{ display: "flex", justifyContent: "center", py: 2 }}>
          <CircularProgress size={22} />
        </Box>
      )}

      {!loading && rooms.length === 0 && (
        <Typography variant="body2" color="text.secondary">
          No games running. Start one below — it appears here for everyone online,
          and people can join even after it starts.
        </Typography>
      )}

      <Stack spacing={1.25}>
        {rooms.map((r) => {
          const inProgress = r.status === "active";
          return (
            <Box
              key={r.gameId}
              sx={{
                display: "flex",
                alignItems: "center",
                gap: 1.5,
                p: 1.5,
                minWidth: 0,
                borderRadius: 2.5,
                bgcolor: "action.hover",
              }}
            >
              <AvatarGroup max={3} sx={{ flexShrink: 0, "& .MuiAvatar-root": { width: 30, height: 30, fontSize: 13 } }}>
                {r.memberIds.map((id) => (
                  <Avatar key={id} src={avatarOf(id)}>{nameOf(id)[0]}</Avatar>
                ))}
              </AvatarGroup>

              <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, flexWrap: "wrap" }}>
                  <Typography variant="body2" fontWeight={700}>
                    {LABEL[r.difficulty]}
                  </Typography>
                  <Chip
                    label={inProgress ? "In progress" : "Not started"}
                    size="small"
                    color={inProgress ? "success" : "default"}
                    variant="outlined"
                    sx={{ height: 19, fontSize: 10 }}
                  />
                </Box>
                {/* Allowed to wrap: this line is long and truncating it hid the
                    most useful part ("timed from when you join"). */}
                <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                  {nameOf(r.leaderId)}'s game · {r.memberIds.length}{" "}
                  {r.memberIds.length === 1 ? "player" : "players"}
                  {inProgress && " · timed from when you join"}
                </Typography>
              </Box>

              <Button
                variant="contained"
                size="small"
                onClick={() => onJoin(r.gameId)}
                disabled={joiningId === r.gameId}
                sx={{ flexShrink: 0 }}
              >
                {joiningId === r.gameId ? "Joining…" : "Join"}
              </Button>
            </Box>
          );
        })}
      </Stack>
    </Paper>
  );
}
