import { useEffect, useState } from "react";
import { Box } from "@mui/material";
import LeaderboardComponent from "../components/Leaderboard";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";

interface Row {
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  gold: number;
  silver: number;
  bronze: number;
  score: number;
  games_completed: number;
}

export default function LeaderboardPage() {
  const { user } = useAuth();
  const [rows, setRows] = useState<Row[]>([]);

  useEffect(() => {
    void api.get<{ leaderboard: Row[] }>("/users/leaderboard").then((res) => {
      setRows(res.leaderboard);
    });
  }, []);

  return (
    <Box sx={{ p: { xs: 2, sm: 3 }, pb: { xs: 10, sm: 3 }, maxWidth: 700, mx: "auto" }}>
      <LeaderboardComponent rows={rows} currentUserId={user?.id} />
    </Box>
  );
}
