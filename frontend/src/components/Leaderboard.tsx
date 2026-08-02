import { Paper, Typography, Avatar, Box, Stack, Divider } from "@mui/material";
import { CoinDot } from "./CoinStack";
import { ShareButton } from "./ShareButton";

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

const MEDAL = ["🥇", "🥈", "🥉"];

/**
 * Card list rather than a table. Six columns never fit a phone without either
 * horizontal scrolling (which feels broken in a game) or truncation — this
 * shows every value for every player at any width.
 */
export default function Leaderboard({ rows, currentUserId }: { rows: Row[]; currentUserId?: string }) {
  const myIndex = rows.findIndex((r) => r.user_id === currentUserId);
  const myRank = myIndex >= 0 ? myIndex + 1 : null;
  const myRow = myIndex >= 0 ? rows[myIndex] : undefined;

  return (
    <Paper sx={{ p: { xs: 2, sm: 3 } }} elevation={0}>
      <Box sx={{ display: "flex", alignItems: "center", mb: 1 }}>
        <Typography variant="h6" fontWeight={700} sx={{ flexGrow: 1 }}>
          Leaderboard
        </Typography>
        {myRank && (
          <ShareButton
            title="Sudoku Arena leaderboard"
            text={`I'm #${myRank} on the Sudoku Arena leaderboard with ${myRow?.gold ?? 0} gold, ${
              myRow?.silver ?? 0
            } silver and ${myRow?.bronze ?? 0} bronze 🏆`}
          />
        )}
      </Box>

      {rows.length === 0 && (
        <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>
          No games completed yet — win one and you'll show up here.
        </Typography>
      )}

      <Stack divider={<Divider flexItem />}>
        {rows.map((r, i) => {
          const isYou = r.user_id === currentUserId;
          return (
            <Box
              key={r.user_id}
              sx={{
                display: "flex",
                alignItems: "center",
                gap: 1.5,
                py: 1.5,
                px: 1,
                mx: -1,
                borderRadius: 2,
                bgcolor: isYou ? "action.selected" : "transparent",
              }}
            >
              {/* Rank */}
              <Box
                sx={{
                  width: 28,
                  textAlign: "center",
                  fontSize: i < 3 ? 20 : 14,
                  fontWeight: 700,
                  color: "text.secondary",
                  flexShrink: 0,
                }}
              >
                {MEDAL[i] ?? i + 1}
              </Box>

              <Avatar src={r.avatar_url ?? undefined} sx={{ width: 40, height: 40, flexShrink: 0 }}>
                {r.display_name[0]}
              </Avatar>

              {/* Name + coin breakdown, stacked so nothing is ever cut off */}
              <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                <Typography variant="body2" fontWeight={isYou ? 700 : 600} noWrap>
                  {isYou ? "You" : r.display_name}
                </Typography>
                <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, mt: 0.4, flexWrap: "wrap" }}>
                  <CoinCount tier="gold" value={r.gold} />
                  <CoinCount tier="silver" value={r.silver} />
                  <CoinCount tier="bronze" value={r.bronze} />
                  <Typography variant="caption" color="text.secondary">
                    · {r.games_completed} {r.games_completed === 1 ? "win" : "wins"}
                  </Typography>
                </Box>
              </Box>
            </Box>
          );
        })}
      </Stack>
    </Paper>
  );
}

function CoinCount({ tier, value }: { tier: "gold" | "silver" | "bronze"; value: number }) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 0.4 }}>
      <CoinDot tier={tier} size={14} />
      <Typography variant="caption" fontWeight={600} color="text.secondary">
        {value}
      </Typography>
    </Box>
  );
}
