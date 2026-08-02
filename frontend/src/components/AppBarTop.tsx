import {
  AppBar,
  Toolbar,
  IconButton,
  Typography,
  Avatar,
  Box,
  Chip,
  Tooltip,
} from "@mui/material";
import MenuIcon from "@mui/icons-material/Menu";
import Brightness4Icon from "@mui/icons-material/Brightness4";
import Brightness7Icon from "@mui/icons-material/Brightness7";
import CoinIcon, { CoinTier } from "./CoinIcon";
import { useAuth } from "../context/AuthContext";

interface Wallet {
  gold: number;
  silver: number;
  bronze: number;
}

export default function AppBarTop({
  onMenuClick,
  mode,
  wallet,
  darkMode,
  onToggleDarkMode,
  onWalletClick,
  onAvatarClick,
}: {
  onMenuClick: () => void;
  mode?: string;
  wallet?: Wallet;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onWalletClick?: () => void;
  onAvatarClick?: () => void;
}) {
  const { user } = useAuth();

  return (
    <AppBar position="sticky" color="default" enableColorOnDark>
      <Toolbar sx={{ gap: { xs: 0.5, sm: 1 }, px: { xs: 1, sm: 2 } }}>
        <IconButton edge="start" onClick={onMenuClick} aria-label="Open menu">
          <MenuIcon />
        </IconButton>
        <Typography
          variant="h6"
          sx={{ flexGrow: 0, fontWeight: 700, fontSize: { xs: "1.05rem", sm: "1.25rem" } }}
        >
          Sudoku Arena
        </Typography>
        {mode && (
          <Chip
            label={mode}
            size="small"
            sx={{ ml: 1, display: { xs: "none", sm: "inline-flex" } }}
            color="primary"
            variant="outlined"
          />
        )}
        <Box sx={{ flexGrow: 1 }} />

        {wallet && (
          <>
            <Box sx={{ display: { xs: "none", sm: "flex" }, gap: 1.25, mr: 1 }}>
              <CoinBadge tier="gold" value={wallet.gold} />
              <CoinBadge tier="silver" value={wallet.silver} />
              <CoinBadge tier="bronze" value={wallet.bronze} />
            </Box>
            <Tooltip title="Your coins">
              <Box
                onClick={onWalletClick}
                sx={{
                  display: { xs: "flex", sm: "none" },
                  alignItems: "center",
                  gap: 0.4,
                  mr: 0.5,
                  px: 0.75,
                  py: 0.4,
                  borderRadius: 5,
                  cursor: "pointer",
                  bgcolor: "action.hover",
                }}
              >
                <CoinIcon tier="gold" size={18} stack={false} />
                <Typography variant="caption" fontWeight={800}>
                  {wallet.gold + wallet.silver + wallet.bronze}
                </Typography>
              </Box>
            </Tooltip>
          </>
        )}

        <Tooltip title={darkMode ? "Switch to light theme" : "Switch to dark theme"}>
          <IconButton onClick={onToggleDarkMode} aria-label="Toggle theme">
            {darkMode ? <Brightness7Icon /> : <Brightness4Icon />}
          </IconButton>
        </Tooltip>

        {user && (
          <Tooltip title="Profile and settings">
            <IconButton onClick={onAvatarClick} sx={{ ml: 0.5, p: 0.5 }} aria-label="Profile and settings">
              <Avatar
                src={user.avatar_url ?? undefined}
                alt={user.display_name}
                sx={{ width: 34, height: 34 }}
              >
                {user.display_name[0]}
              </Avatar>
            </IconButton>
          </Tooltip>
        )}
      </Toolbar>
    </AppBar>
  );
}

function CoinBadge({ tier, value }: { tier: CoinTier; value: number }) {
  const label = tier[0].toUpperCase() + tier.slice(1);
  return (
    <Tooltip title={`${label} coins`}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.4 }}>
        <CoinIcon tier={tier} size={20} stack={false} />
        <Typography variant="body2" fontWeight={700}>
          {value}
        </Typography>
      </Box>
    </Tooltip>
  );
}
