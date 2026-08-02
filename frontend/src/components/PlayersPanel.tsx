import { Box, Paper, Typography, Avatar, Chip, Stack, Badge, Button } from "@mui/material";
import PersonAddAlt1Icon from "@mui/icons-material/PersonAddAlt1";
import { useSocket } from "../context/SocketContext";
import { useAuth } from "../context/AuthContext";
import { statusColor, statusLabel } from "./LiveUsersPanel";

/**
 * Who's around, as a panel in its own right.
 *
 * Previously presence lived in two bad places: buried at the bottom of the
 * navigation drawer, and in a desktop-only side rail — invisible on phones,
 * which is where the game is actually played. Multiplayer feels dead if you
 * can't tell anyone else is there, so this is now a first-class panel.
 */
export default function PlayersPanel({
  onInvite,
  invitedIds,
  compact,
}: {
  /** When present, each idle player gets an invite action. */
  onInvite?: (userId: string) => void;
  invitedIds?: Set<string>;
  compact?: boolean;
}) {
  const { liveUsers } = useSocket();
  const { user } = useAuth();

  const others = liveUsers.filter((u) => u.id !== user?.id);
  const onlineCount = liveUsers.filter((u) => u.status !== "offline").length;

  return (
    <Paper sx={{ p: { xs: 2, sm: 2.5 } }} elevation={0}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1.5 }}>
        <Badge
          variant="dot"
          color="success"
          sx={{ "& .MuiBadge-dot": { boxShadow: "0 0 0 2px var(--mui-palette-background-paper)" } }}
        >
          <Typography variant="subtitle1" fontWeight={700}>
            Players
          </Typography>
        </Badge>
        <Chip label={`${onlineCount} online`} size="small" color="success" variant="outlined" sx={{ height: 22 }} />
      </Box>

      {others.length === 0 && (
        <Typography variant="body2" color="text.secondary">
          You're the only one here right now. Anyone who signs in will appear
          straight away — no need to refresh.
        </Typography>
      )}

      <Stack spacing={1.25}>
        {others.map((u) => (
          <Box key={u.id} sx={{ display: "flex", alignItems: "center", gap: 1.5, minWidth: 0 }}>
            <Box sx={{ position: "relative", flexShrink: 0 }}>
              <Avatar src={u.avatar_url ?? undefined} sx={{ width: compact ? 32 : 38, height: compact ? 32 : 38 }}>
                {u.display_name[0]}
              </Avatar>
              <Box
                sx={{
                  position: "absolute",
                  bottom: -1,
                  right: -1,
                  width: 12,
                  height: 12,
                  borderRadius: "50%",
                  bgcolor: statusColor(u.status),
                  border: "2px solid",
                  borderColor: "background.paper",
                }}
              />
            </Box>

            <Box sx={{ minWidth: 0, flexGrow: 1, overflow: "hidden" }}>
              <Typography variant="body2" fontWeight={600} noWrap>
                {u.display_name}
              </Typography>
              {/* Spelled out rather than relying on a colour dot alone — colour
                  is not readable for everyone, and "Playing solo" vs "Waiting for
                  group" is exactly the information you need to decide who to invite. */}
              <Typography variant="caption" color="text.secondary" noWrap>
                {statusLabel(u.status)}
              </Typography>
            </Box>

            {onInvite && (
              <Button
                size="small"
                variant="outlined"
                startIcon={<PersonAddAlt1Icon fontSize="small" />}
                disabled={invitedIds?.has(u.id)}
                onClick={() => onInvite(u.id)}
                sx={{ flexShrink: 0, minWidth: 0 }}
              >
                {invitedIds?.has(u.id) ? "Invited" : "Invite"}
              </Button>
            )}
          </Box>
        ))}
      </Stack>
    </Paper>
  );
}
