import { Paper, BottomNavigation, BottomNavigationAction } from "@mui/material";
import HomeIcon from "@mui/icons-material/Home";
import PersonIcon from "@mui/icons-material/Person";
import GroupsIcon from "@mui/icons-material/Groups";
import EmojiEventsIcon from "@mui/icons-material/EmojiEvents";
import AccountBalanceWalletIcon from "@mui/icons-material/AccountBalanceWallet";
import { useLocation, useNavigate } from "react-router-dom";

const ROUTES = ["/", "/solo", "/group", "/leaderboard", "/wallet"];

export default function BottomNav() {
  const navigate = useNavigate();
  const location = useLocation();
  const currentIndex = Math.max(ROUTES.indexOf(location.pathname), 0);

  return (
    <Paper
      elevation={3}
      sx={{
        position: "fixed",
        bottom: 0,
        left: 0,
        right: 0,
        display: { xs: "block", md: "none" },
        zIndex: (theme) => theme.zIndex.appBar,
        pb: "env(safe-area-inset-bottom)",
      }}
    >
      <BottomNavigation
        showLabels
        value={currentIndex}
        onChange={(_e, newIndex) => navigate(ROUTES[newIndex])}
        sx={{ height: 64 }}
      >
        <BottomNavigationAction label="Home" icon={<HomeIcon />} />
        <BottomNavigationAction label="Solo" icon={<PersonIcon />} />
        <BottomNavigationAction label="Group" icon={<GroupsIcon />} />
        <BottomNavigationAction label="Ranks" icon={<EmojiEventsIcon />} />
        <BottomNavigationAction label="Wallet" icon={<AccountBalanceWalletIcon />} />
      </BottomNavigation>
    </Paper>
  );
}
