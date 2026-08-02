import { useEffect, useState } from "react";
import {
  Box,
  Typography,
  Paper,
  Grid,
  List,
  ListItem,
  ListItemText,
  Chip,
  CircularProgress,
} from "@mui/material";
import { api } from "../api/client";
import { formatTime } from "../sudoku/engine";
import { coinColors } from "../theme";

interface HistoryRow {
  id: string;
  game_id: string;
  difficulty: "easy" | "medium" | "tough";
  mode: "solo" | "group";
  time_seconds: number;
  mistakes: number;
  hints_used: number;
  finish_rank: number | null;
  outcome?: "won" | "gave_up";
  created_at: string;
}

interface DifficultyStat {
  difficulty: "easy" | "medium" | "tough";
  mode: string;
  wins: number;
  best_time: number;
  avg_mistakes: number;
}

const DIFFICULTY_COLOR: Record<string, string> = {
  easy: coinColors.bronze,
  medium: coinColors.silver,
  tough: coinColors.gold,
};

export default function HistoryPage() {
  const [history, setHistory] = useState<HistoryRow[] | null>(null);
  const [stats, setStats] = useState<DifficultyStat[] | null>(null);

  useEffect(() => {
    void api.get<{ history: HistoryRow[] }>("/games/history").then((r) => setHistory(r.history));
    void api
      .get<{ byDifficulty: DifficultyStat[] }>("/users/me/stats")
      .then((r) => setStats(r.byDifficulty));
  }, []);

  // Combine solo + group wins per difficulty for the summary tiles.
  const summary: Record<string, { wins: number; bestTime: number | null }> = {
    easy: { wins: 0, bestTime: null },
    medium: { wins: 0, bestTime: null },
    tough: { wins: 0, bestTime: null },
  };
  stats?.forEach((s) => {
    const entry = summary[s.difficulty];
    entry.wins += Number(s.wins);
    entry.bestTime =
      entry.bestTime === null ? s.best_time : Math.min(entry.bestTime, s.best_time);
  });

  return (
    <Box sx={{ p: { xs: 2, sm: 3 }, pb: { xs: 10, sm: 3 }, maxWidth: 700, mx: "auto" }}>
      <Typography variant="h5" fontWeight={700} gutterBottom>
        Game history
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        Your wins and best times by difficulty, plus recent games.
      </Typography>

      <Grid container spacing={2} sx={{ mb: 3 }}>
        {(["easy", "medium", "tough"] as const).map((d) => (
          <Grid item xs={4} key={d}>
            <Paper sx={{ p: 2, textAlign: "center" }} elevation={0}>
              <Box
                sx={{
                  width: 20,
                  height: 20,
                  borderRadius: "50%",
                  bgcolor: DIFFICULTY_COLOR[d],
                  mx: "auto",
                  mb: 1,
                }}
              />
              <Typography variant="h6" fontWeight={700}>
                {summary[d].wins}
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                {d} wins
              </Typography>
              {summary[d].bestTime !== null && (
                <Typography variant="caption" color="text.secondary">
                  best {formatTime(summary[d].bestTime!)}
                </Typography>
              )}
            </Paper>
          </Grid>
        ))}
      </Grid>

      <Paper sx={{ p: 2 }} elevation={0}>
        <Typography variant="subtitle1" fontWeight={700} sx={{ px: 1, pt: 1 }}>
          Recent games
        </Typography>
        {history === null && (
          <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
            <CircularProgress size={24} />
          </Box>
        )}
        {history?.length === 0 && (
          <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
            No completed games yet — go win one!
          </Typography>
        )}
        <List disablePadding>
          {history?.map((h) => (
            <ListItem key={h.id} divider>
              <ListItemText
                primary={
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                    <Chip label={h.difficulty} size="small" />
                    <Chip label={h.mode} size="small" variant="outlined" />
                    {h.finish_rank && (
                      <Chip label={`#${h.finish_rank}`} size="small" color="primary" />
                    )}
                    {h.outcome === "gave_up" && (
                      <Chip label="Gave up" size="small" color="warning" variant="outlined" />
                    )}
                  </Box>
                }
                secondary={`${formatTime(h.time_seconds)} · ${h.mistakes} mistake(s) · ${h.hints_used} hint(s) · ${new Date(
                  h.created_at
                ).toLocaleDateString()}`}
              />
            </ListItem>
          ))}
        </List>
      </Paper>
    </Box>
  );
}
