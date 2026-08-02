import { Box, Avatar, Typography, Paper, Stack } from "@mui/material";
import { useSocket } from "../context/SocketContext";

export function statusColor(status: string): string {
  switch (status) {
    case "online":
      return "#2E7D32";
    case "playing_solo":
      return "#1565C0";
    case "waiting_for_group":
      return "#F9A825";
    case "in_group_game":
      return "#6750A4";
    case "completed":
      return "#00897B";
    case "idle":
      return "#9E9E9E";
    default:
      return "#BDBDBD";
  }
}

export function statusLabel(status: string): string {
  switch (status) {
    case "online":
      return "Online";
    case "playing_solo":
      return "Playing solo";
    case "waiting_for_group":
      return "Waiting for group";
    case "in_group_game":
      return "In group game";
    case "completed":
      return "Completed";
    case "idle":
      return "Idle";
    default:
      return "Offline";
  }
}

export default function LiveUsersPanel() {
  const { liveUsers } = useSocket();

  return (
    <Paper sx={{ p: 2 }} elevation={0}>
      <Typography variant="subtitle1" fontWeight={700} gutterBottom>
        Live users
      </Typography>
      <Stack spacing={1.25}>
        {liveUsers.length === 0 && (
          <Typography variant="body2" color="text.secondary">
            No one else is online right now.
          </Typography>
        )}
        {liveUsers.map((u) => (
          <Box key={u.id} sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
            <Box sx={{ position: "relative" }}>
              <Avatar src={u.avatar_url ?? undefined} sx={{ width: 36, height: 36 }}>
                {u.display_name[0]}
              </Avatar>
              <Box
                sx={{
                  position: "absolute",
                  bottom: -1,
                  right: -1,
                  width: 11,
                  height: 11,
                  borderRadius: "50%",
                  bgcolor: statusColor(u.status),
                  border: "2px solid",
                  borderColor: "background.paper",
                }}
              />
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="body2" fontWeight={500} noWrap>
                {u.display_name}
              </Typography>
              <Typography variant="caption" color="text.secondary" noWrap>
                {statusLabel(u.status)}
                {u.current_mode ? ` · ${u.current_mode}` : ""}
              </Typography>
            </Box>
          </Box>
        ))}
      </Stack>
    </Paper>
  );
}
