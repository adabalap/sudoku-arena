import { useEffect, useState } from "react";
import {
  Box,
  Paper,
  Typography,
  Chip,
  Stack,
  CircularProgress,
  Divider,
  Button,
} from "@mui/material";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import ReviewBoard from "../components/ReviewBoard";
import CoinIcon from "../components/CoinIcon";
import { api } from "../api/client";
import { formatTime } from "../sudoku/engine";

interface SolvedGame {
  game_id: string;
  difficulty: "easy" | "medium" | "tough";
  mode: "solo" | "group";
  puzzle: number[];
  solution: number[];
  board_state: number[];
  mistakes: number;
  hints_used: number;
  completed_at: string;
  time_seconds: number | null;
  finish_rank: number | null;
}

const COIN_FOR: Record<string, "gold" | "silver" | "bronze"> = {
  easy: "bronze",
  medium: "silver",
  tough: "gold",
};

export default function ReviewPage() {
  const [games, setGames] = useState<SolvedGame[] | null>(null);
  const [showSolution, setShowSolution] = useState<Record<string, boolean>>({});

  useEffect(() => {
    void api
      .get<{ games: SolvedGame[] }>("/games/recent-solved?limit=3")
      .then((r) => setGames(r.games))
      .catch(() => setGames([]));
  }, []);

  return (
    <Box sx={{ p: { xs: 2, sm: 3 }, pb: { xs: 10, sm: 3 }, maxWidth: 720, mx: "auto" }}>
      <Typography variant="h5" fontWeight={700} gutterBottom>
        Review puzzles
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        Your last three solved puzzles. Grey numbers were given; coloured ones are
        yours.
      </Typography>

      {games === null && (
        <Box sx={{ display: "flex", justifyContent: "center", py: 6 }}>
          <CircularProgress size={28} />
        </Box>
      )}

      {games?.length === 0 && (
        <Paper sx={{ p: 3, textAlign: "center" }} elevation={0}>
          <Typography variant="body2" color="text.secondary">
            No solved puzzles yet. Finish a game and it'll appear here for review.
          </Typography>
        </Paper>
      )}

      <Stack spacing={2.5}>
        {games?.map((g) => {
          const revealed = !!showSolution[g.game_id];
          return (
            <Paper key={g.game_id} sx={{ p: { xs: 2, sm: 2.5 } }} elevation={0}>
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 1,
                  flexWrap: "wrap",
                  mb: 1.5,
                }}
              >
                <CoinIcon tier={COIN_FOR[g.difficulty]} size={22} />
                <Typography variant="subtitle2" fontWeight={700} sx={{ textTransform: "capitalize" }}>
                  {g.difficulty}
                </Typography>
                <Chip label={g.mode} size="small" variant="outlined" sx={{ height: 22 }} />
                {g.finish_rank && (
                  <Chip
                    label={`#${g.finish_rank}`}
                    size="small"
                    color="primary"
                    sx={{ height: 22 }}
                  />
                )}
                <Box sx={{ flexGrow: 1 }} />
                <Typography variant="caption" color="text.secondary">
                  {new Date(g.completed_at.replace(" ", "T") + "Z").toLocaleDateString()}
                </Typography>
              </Box>

              <Box
                sx={{
                  display: "flex",
                  flexDirection: { xs: "column", sm: "row" },
                  gap: 2,
                  alignItems: { xs: "stretch", sm: "flex-start" },
                }}
              >
                <Box sx={{ flexShrink: 0, width: { xs: "100%", sm: 260 } }}>
                  <ReviewBoard
                    puzzle={g.puzzle}
                    board={revealed ? g.solution : g.board_state}
                    solution={revealed ? undefined : g.solution}
                    size={260}
                  />
                </Box>

                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                  <Stack spacing={1} divider={<Divider flexItem />}>
                    <Stat label="Time" value={g.time_seconds !== null ? formatTime(g.time_seconds) : "—"} />
                    <Stat label="Mistakes" value={String(g.mistakes)} />
                    <Stat label="Hints used" value={String(g.hints_used)} />
                  </Stack>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, mt: 1.5 }}>
                    <CheckCircleIcon color="success" sx={{ fontSize: 18 }} />
                    <Typography variant="caption" color="text.secondary">
                      Solved
                    </Typography>
                  </Box>
                  <Button
                    size="small"
                    sx={{ mt: 1, px: 0 }}
                    onClick={() =>
                      setShowSolution((prev) => ({ ...prev, [g.game_id]: !prev[g.game_id] }))
                    }
                  >
                    {revealed ? "Show my board" : "Show solution"}
                  </Button>
                </Box>
              </Box>
            </Paper>
          );
        })}
      </Stack>
    </Box>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", py: 0.25 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="body2" fontWeight={700}>
        {value}
      </Typography>
    </Box>
  );
}
