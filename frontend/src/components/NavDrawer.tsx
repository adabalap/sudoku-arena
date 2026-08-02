import {
  Drawer,
  Box,
  Avatar,
  Typography,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Divider,
  Chip,
  Badge,
} from "@mui/material";
import PersonIcon from "@mui/icons-material/Person";
import GroupsIcon from "@mui/icons-material/Groups";
import EmojiEventsIcon from "@mui/icons-material/EmojiEvents";
import HistoryIcon from "@mui/icons-material/History";
import GridViewIcon from "@mui/icons-material/GridView";
import HelpOutlineIcon from "@mui/icons-material/HelpOutline";
import PeopleAltIcon from "@mui/icons-material/PeopleAlt";
import AccountBalanceWalletIcon from "@mui/icons-material/AccountBalanceWallet";
import AdminPanelSettingsIcon from "@mui/icons-material/AdminPanelSettings";
import LogoutIcon from "@mui/icons-material/Logout";
import HomeIcon from "@mui/icons-material/Home";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useSocket } from "../context/SocketContext";
import { statusColor, statusLabel } from "./LiveUsersPanel";
import { FRONTEND_VERSION } from "../version";

export default function NavDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { user, logout } = useAuth();
  const { liveUsers } = useSocket();
  const navigate = useNavigate();

  const go = (path: string) => {
    navigate(path);
    onClose();
  };

  const onlineCount = liveUsers.filter((u) => u.status !== "offline").length;

  return (
    <Drawer anchor="left" open={open} onClose={onClose}>
      <Box sx={{ width: { xs: "min(86vw, 320px)", sm: 300 }, display: "flex", flexDirection: "column", height: "100%" }}>
        <Box
          onClick={() => go("/profile")}
          role="button"
          sx={{ p: 3, display: "flex", alignItems: "center", gap: 2, cursor: "pointer", "&:active": { bgcolor: "action.selected" } }}
        >
          <Avatar src={user?.avatar_url ?? undefined} sx={{ width: 48, height: 48 }}>
            {user?.display_name?.[0]}
          </Avatar>
          <Box sx={{ minWidth: 0 }}>
            <Typography fontWeight={700} noWrap>
              {user?.display_name}
            </Typography>
            <Typography variant="body2" color="text.secondary" noWrap>
              {user?.email}
            </Typography>
            {user?.role === "admin" && (
              <Chip label="Admin" size="small" color="primary" sx={{ mt: 0.5 }} />
            )}
          </Box>
        </Box>
        <Divider />

        <List>
          <ListItemButton onClick={() => go("/")}>
            <ListItemIcon><HomeIcon /></ListItemIcon>
            <ListItemText primary="Home" />
          </ListItemButton>
          <ListItemButton onClick={() => go("/solo")}>
            <ListItemIcon><PersonIcon /></ListItemIcon>
            <ListItemText primary="Individual play" />
          </ListItemButton>
          <ListItemButton onClick={() => go("/group")}>
            <ListItemIcon><GroupsIcon /></ListItemIcon>
            <ListItemText
              primary="Group play"
              secondary={`${onlineCount} online now`}
            />
          </ListItemButton>
          <ListItemButton onClick={() => go("/leaderboard")}>
            <ListItemIcon><EmojiEventsIcon /></ListItemIcon>
            <ListItemText primary="Leaderboard" />
          </ListItemButton>
          <ListItemButton onClick={() => go("/history")}>
            <ListItemIcon><HistoryIcon /></ListItemIcon>
            <ListItemText primary="Game history" />
          </ListItemButton>
          <ListItemButton onClick={() => go("/review")}>
            <ListItemIcon><GridViewIcon /></ListItemIcon>
            <ListItemText primary="Review puzzles" />
          </ListItemButton>
          <ListItemButton onClick={() => go("/wallet")}>
            <ListItemIcon><AccountBalanceWalletIcon /></ListItemIcon>
            <ListItemText primary="Rewards wallet" />
          </ListItemButton>
          <ListItemButton onClick={() => go("/about")}>
            <ListItemIcon><HelpOutlineIcon /></ListItemIcon>
            <ListItemText primary="How it works" />
          </ListItemButton>
          {user?.role === "admin" && (
            <ListItemButton onClick={() => go("/admin")}>
              <ListItemIcon><AdminPanelSettingsIcon /></ListItemIcon>
              <ListItemText primary="Admin area" />
            </ListItemButton>
          )}
        </List>

        {/* Presence used to be duplicated here as a flexGrow list. As the menu
            above grew it was squeezed to zero height — the users rendered, but
            with no room to show them, leaving an empty gap. Presence now has its
            own panel (PlayersPanel) on the Group screen and the desktop rail, so
            the drawer just links to it with a live count. */}
        <Divider />
        <List>
          <ListItemButton onClick={() => go("/group")}>
            <ListItemIcon>
              <Badge badgeContent={onlineCount} color="success" max={99}>
                <PeopleAltIcon />
              </Badge>
            </ListItemIcon>
            <ListItemText
              primary="Players online"
              secondary={
                onlineCount === 1
                  ? "Just you right now"
                  : `${onlineCount} playing — tap to see who`
              }
            />
          </ListItemButton>
        </List>

        <Divider />
        <List>
          <ListItemButton onClick={() => void logout()}>
            <ListItemIcon><LogoutIcon /></ListItemIcon>
            <ListItemText primary="Log out" />
          </ListItemButton>
        </List>
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ px: 2, pb: 1.5, opacity: 0.7 }}
        >
          Build {FRONTEND_VERSION}
        </Typography>
      </Box>
    </Drawer>
  );
}
