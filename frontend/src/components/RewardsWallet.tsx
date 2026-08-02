import { Box, Paper, Typography, Stack, Divider, List, ListItem, ListItemText, LinearProgress } from "@mui/material";
import CardGiftcardIcon from "@mui/icons-material/CardGiftcard";
import CoinIcon, { CoinTier } from "./CoinIcon";
import { ShareButton } from "./ShareButton";

interface Wallet {
  gold: number;
  silver: number;
  bronze: number;
}

interface Transaction {
  id: string;
  gold: number;
  silver: number;
  bronze: number;
  reason: string;
  created_at: string;
}

const GOLD_PER_GIFT = 25;

export default function RewardsWallet({
  wallet,
  transactions,
}: {
  wallet: Wallet;
  transactions?: Transaction[];
}) {
  const giftsEarned = Math.floor(wallet.gold / GOLD_PER_GIFT);
  const progressToNextGift = wallet.gold % GOLD_PER_GIFT;

  return (
    <Paper sx={{ p: 3 }} elevation={0}>
      <Box sx={{ display: "flex", alignItems: "center", mb: 1 }}>
        <Typography variant="h6" fontWeight={700} sx={{ flexGrow: 1 }}>
          Rewards wallet
        </Typography>
        <ShareButton
          title="My Sudoku Arena wallet"
          text={`My Sudoku Arena haul: ${wallet.gold} gold, ${wallet.silver} silver, ${wallet.bronze} bronze${
            giftsEarned > 0 ? ` and ${giftsEarned} surprise gift${giftsEarned === 1 ? "" : "s"}` : ""
          } 🪙`}
        />
      </Box>
      <Stack direction="row" spacing={1.5} sx={{ mb: 2.5 }}>
        <CoinTile tier="bronze" value={wallet.bronze} />
        <CoinTile tier="silver" value={wallet.silver} />
        <CoinTile tier="gold" value={wallet.gold} />
      </Stack>

      <Box sx={{ mb: 1 }}>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 0.5 }}>
          <Typography variant="caption" color="text.secondary">
            Next surprise gift {giftsEarned > 0 && `(${giftsEarned} unlocked so far)`}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {progressToNextGift}/{GOLD_PER_GIFT} gold
          </Typography>
        </Box>
        <LinearProgress
          variant="determinate"
          value={(progressToNextGift / GOLD_PER_GIFT) * 100}
          sx={{ height: 8, borderRadius: 4 }}
        />
      </Box>

      <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75, mb: 1 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, flexWrap: "wrap" }}>
          <Typography variant="caption" color="text.secondary">Easy win</Typography>
          <CoinIcon tier="bronze" size={15} stack={false} />
          <Typography variant="caption" color="text.secondary">· Medium</Typography>
          <CoinIcon tier="silver" size={15} stack={false} />
          <Typography variant="caption" color="text.secondary">· Tough</Typography>
          <CoinIcon tier="gold" size={15} stack={false} />
        </Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, flexWrap: "wrap" }}>
          <Typography variant="caption" color="text.secondary">5</Typography>
          <CoinIcon tier="bronze" size={14} stack={false} />
          <Typography variant="caption" color="text.secondary">→ 1</Typography>
          <CoinIcon tier="silver" size={14} stack={false} />
          <Typography variant="caption" color="text.secondary">· 5</Typography>
          <CoinIcon tier="silver" size={14} stack={false} />
          <Typography variant="caption" color="text.secondary">→ 1</Typography>
          <CoinIcon tier="gold" size={14} stack={false} />
          <Typography variant="caption" color="text.secondary">
            · every 25th gold unlocks a gift 🎁
          </Typography>
        </Box>
      </Box>

      {transactions && transactions.length > 0 && (
        <>
          <Divider sx={{ my: 2 }} />
          <Typography variant="subtitle2" color="text.secondary" gutterBottom>
            Recent activity
          </Typography>
          <List dense disablePadding>
            {transactions.map((t) => (
              <ListItem key={t.id} disableGutters>
                <ListItemText
                  primary={humanizeReason(t.reason)}
                  secondary={new Date(t.created_at).toLocaleString()}
                />
                {t.reason.startsWith("surprise_gift") ? (
                  <CardGiftcardIcon color="primary" fontSize="small" />
                ) : (
                  <Typography variant="body2" fontWeight={600}>
                    {t.gold !== 0 && `${t.gold > 0 ? "+" : ""}${t.gold}G `}
                    {t.silver !== 0 && `${t.silver > 0 ? "+" : ""}${t.silver}S `}
                    {t.bronze !== 0 && `${t.bronze > 0 ? "+" : ""}${t.bronze}B`}
                  </Typography>
                )}
              </ListItem>
            ))}
          </List>
        </>
      )}
    </Paper>
  );
}

const TILE_BG: Record<CoinTier, string> = {
  gold: "#F2B82519",
  silver: "#C2C7CF22",
  bronze: "#C88A5C1F",
};

function CoinTile({ tier, value }: { tier: CoinTier; value: number }) {
  const label = tier[0].toUpperCase() + tier.slice(1);
  return (
    <Box
      sx={{
        flex: 1,
        borderRadius: 3,
        py: 2,
        px: 1,
        textAlign: "center",
        bgcolor: TILE_BG[tier],
        border: "1px solid",
        borderColor: "divider",
      }}
    >
      <Box sx={{ display: "flex", justifyContent: "center", mb: 0.75 }}>
        <CoinIcon tier={tier} size={38} />
      </Box>
      <Typography variant="h6" fontWeight={800} lineHeight={1.2}>
        {value}
      </Typography>
      <Typography variant="caption" color="text.secondary">
        {label}
      </Typography>
    </Box>
  );
}

function humanizeReason(reason: string): string {
  if (reason.startsWith("surprise_gift")) return "Surprise gift unlocked!";
  if (reason === "auto_convert") return "Coins auto-converted";
  return reason
    .split(",")[0]
    .replace(/_/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase());
}
