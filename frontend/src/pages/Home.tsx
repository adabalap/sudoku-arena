import { Box, Card, CardActionArea, CardContent, Typography, Grid } from "@mui/material";
import PersonIcon from "@mui/icons-material/Person";
import GroupsIcon from "@mui/icons-material/Groups";
import EmojiEventsIcon from "@mui/icons-material/EmojiEvents";
import AccountBalanceWalletIcon from "@mui/icons-material/AccountBalanceWallet";
import GridViewIcon from "@mui/icons-material/GridView";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

const cards = [
  { title: "Individual play", desc: "Solo puzzles at your pace", icon: PersonIcon, path: "/solo" },
  { title: "Group play", desc: "Race friends in real time", icon: GroupsIcon, path: "/group" },
  { title: "Leaderboard", desc: "See who's on top", icon: EmojiEventsIcon, path: "/leaderboard" },
  { title: "Rewards wallet", desc: "Your gold, silver & bronze", icon: AccountBalanceWalletIcon, path: "/wallet" },
  { title: "Review puzzles", desc: "Revisit your last 3 solves", icon: GridViewIcon, path: "/review" },
];

export default function Home() {
  const navigate = useNavigate();
  const { user } = useAuth();

  return (
    <Box sx={{ p: { xs: 2, sm: 3 }, pb: { xs: 10, sm: 3 }, maxWidth: 900, mx: "auto" }}>
      <Typography variant="h5" fontWeight={700} gutterBottom>
        Welcome back{user ? `, ${user.display_name.split(" ")[0]}` : ""}
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        Pick a mode to get started.
      </Typography>
      <Grid container spacing={2}>
        {cards.map(({ title, desc, icon: Icon, path }) => (
          <Grid item xs={12} sm={6} key={path}>
            <Card elevation={0} sx={{ bgcolor: "background.paper" }}>
              <CardActionArea onClick={() => navigate(path)} sx={{ p: 1.5 }}>
                <CardContent sx={{ display: "flex", alignItems: "center", gap: 2, py: 1 }}>
                  <Icon color="primary" sx={{ fontSize: 40 }} />
                  <Box>
                    <Typography fontWeight={700}>{title}</Typography>
                    <Typography variant="body2" color="text.secondary">
                      {desc}
                    </Typography>
                  </Box>
                </CardContent>
              </CardActionArea>
            </Card>
          </Grid>
        ))}
      </Grid>
    </Box>
  );
}
