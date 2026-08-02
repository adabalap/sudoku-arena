import { useEffect, useState } from "react";
import {
  Box,
  Paper,
  Typography,
  Avatar,
  TextField,
  Button,
  Stack,
  Divider,
  Chip,
  Switch,
  FormControlLabel,
  Alert,
  CircularProgress,
} from "@mui/material";
import EmojiEventsIcon from "@mui/icons-material/EmojiEvents";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";
import CoinIcon from "../components/CoinIcon";
import { ShareButton } from "../components/ShareButton";
import { formatTime } from "../sudoku/engine";
import { usePrefs } from "../context/PrefsContext";
import { useVersionCheck } from "../hooks/useVersionCheck";
import { applyUpdateNow, forceRefresh, checkForUpdate } from "../pwa/registerSW";
import { ToggleButton, ToggleButtonGroup } from "@mui/material";

interface Wallet {
  gold: number;
  silver: number;
  bronze: number;
}
interface DifficultyStat {
  difficulty: "easy" | "medium" | "tough";
  mode: string;
  wins: number;
  best_time: number;
}

export default function ProfilePage({
  darkMode,
  onToggleDarkMode,
}: {
  darkMode: boolean;
  onToggleDarkMode: () => void;
}) {
  const { user, refreshUser } = useAuth();
  const { numberScale, setNumberScale, squareCorners, setSquareCorners, glyphFactor } = usePrefs();
  const version = useVersionCheck(true);
  const [swUpdateReady, setSwUpdateReady] = useState(false);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [name, setName] = useState(user?.display_name ?? "");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; msg: string } | null>(null);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [stats, setStats] = useState<DifficultyStat[] | null>(null);

  useEffect(() => {
    void api.get<{ wallet: Wallet }>("/users/me/wallet").then((r) => setWallet(r.wallet)).catch(() => setWallet(null));
    void api
      .get<{ byDifficulty: DifficultyStat[] }>("/users/me/stats")
      .then((r) => setStats(r.byDifficulty))
      .catch(() => setStats([]));
  }, []);

  useEffect(() => {
    setName(user?.display_name ?? "");
  }, [user?.display_name]);

  const dirty = name.trim() !== (user?.display_name ?? "") && name.trim().length > 0;

  const save = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      await api.patch("/users/me", { displayName: name.trim() });
      await refreshUser();
      setFeedback({ type: "success", msg: "Profile updated." });
    } catch (err) {
      setFeedback({
        type: "error",
        msg: err instanceof Error ? err.message : "Couldn't save your changes.",
      });
    } finally {
      setSaving(false);
    }
  };

  const totalWins = stats?.reduce((sum, s) => sum + Number(s.wins), 0) ?? 0;
  const bestOverall =
    stats && stats.length > 0 ? Math.min(...stats.map((s) => s.best_time).filter(Boolean)) : null;

  return (
    <Box sx={{ p: { xs: 2, sm: 3 }, pb: { xs: 10, sm: 3 }, maxWidth: 600, mx: "auto" }}>
      <Typography variant="h5" fontWeight={700} gutterBottom>
        Profile
      </Typography>

      {/* Identity */}
      <Paper sx={{ p: { xs: 2, sm: 2.5 }, mb: 2.5 }} elevation={0}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 2, mb: 2 }}>
          <Avatar src={user?.avatar_url ?? undefined} sx={{ width: 64, height: 64 }}>
            {user?.display_name?.[0]}
          </Avatar>
          <Box sx={{ minWidth: 0, flexGrow: 1 }}>
            <Typography fontWeight={700} noWrap>
              {user?.display_name}
            </Typography>
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{ overflowWrap: "anywhere" }}
            >
              {user?.email}
            </Typography>
            {user?.role === "admin" && (
              <Chip label="Admin" size="small" color="primary" sx={{ mt: 0.5, height: 20 }} />
            )}
          </Box>
        </Box>

        {feedback && (
          <Alert severity={feedback.type} sx={{ mb: 2 }} onClose={() => setFeedback(null)}>
            {feedback.msg}
          </Alert>
        )}

        <TextField
          label="Display name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          fullWidth
          size="small"
          inputProps={{ maxLength: 40 }}
          helperText="This is the name other players see in group games and on the leaderboard."
        />
        <Box sx={{ display: "flex", gap: 1, mt: 1.5 }}>
          <Button variant="contained" onClick={save} disabled={!dirty || saving} size="small">
            {saving ? "Saving…" : "Save"}
          </Button>
          {dirty && (
            <Button size="small" onClick={() => setName(user?.display_name ?? "")}>
              Cancel
            </Button>
          )}
        </Box>
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1.5 }}>
          Your email and picture come from your Google account and refresh each time
          you sign in.
        </Typography>
      </Paper>

      {/* At-a-glance stats, with the share affordance right where the pride is */}
      <Paper sx={{ p: { xs: 2, sm: 2.5 }, mb: 2.5 }} elevation={0}>
        <Box sx={{ display: "flex", alignItems: "center", mb: 1.5 }}>
          <Typography variant="subtitle1" fontWeight={700} sx={{ flexGrow: 1 }}>
            Your stats
          </Typography>
          {wallet && (
            <ShareButton
              title="My Sudoku Arena stats"
              text={`${totalWins} Sudoku puzzles solved on Sudoku Arena — ${wallet.gold} gold, ${wallet.silver} silver, ${wallet.bronze} bronze${
                bestOverall ? `. Best time ${formatTime(bestOverall)}` : ""
              } 🧩`}
            />
          )}
        </Box>

        {wallet === null || stats === null ? (
          <Box sx={{ display: "flex", justifyContent: "center", py: 2 }}>
            <CircularProgress size={22} />
          </Box>
        ) : (
          <>
            <Stack direction="row" spacing={1} sx={{ mb: 2 }}>
              {(["gold", "silver", "bronze"] as const).map((tier) => (
                <Box
                  key={tier}
                  sx={{
                    flex: 1,
                    textAlign: "center",
                    p: 1.25,
                    borderRadius: 2,
                    bgcolor: "action.hover",
                  }}
                >
                  <Box sx={{ display: "flex", justifyContent: "center", mb: 0.5 }}>
                    <CoinIcon tier={tier} size={26} />
                  </Box>
                  <Typography fontWeight={800}>{wallet[tier]}</Typography>
                </Box>
              ))}
            </Stack>
            <Stack divider={<Divider flexItem />} spacing={0.5}>
              <Row label="Puzzles solved" value={String(totalWins)} />
              <Row
                label="Best time"
                value={bestOverall ? formatTime(bestOverall) : "—"}
                icon={bestOverall ? <EmojiEventsIcon sx={{ fontSize: 16 }} color="primary" /> : undefined}
              />
            </Stack>
          </>
        )}
      </Paper>

      {/* Preferences */}
      <Paper sx={{ p: { xs: 2, sm: 2.5 } }} elevation={0}>
        <Typography variant="subtitle1" fontWeight={700} gutterBottom>
          Preferences
        </Typography>
        <FormControlLabel
          control={<Switch checked={darkMode} onChange={onToggleDarkMode} />}
          label="Dark theme"
        />
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 2.5 }}>
          Easier on the eyes for long sessions. Follows your device setting by default.
        </Typography>

        <Divider sx={{ mb: 2 }} />

        <Typography variant="body2" fontWeight={600} gutterBottom>
          Number size
        </Typography>
        <ToggleButtonGroup
          exclusive
          fullWidth
          size="small"
          value={numberScale}
          onChange={(_e, v) => v && setNumberScale(v)}
          sx={{ mb: 1 }}
        >
          <ToggleButton value="small">S</ToggleButton>
          <ToggleButton value="medium">M</ToggleButton>
          <ToggleButton value="large">L</ToggleButton>
          <ToggleButton value="xl">XL</ToggleButton>
        </ToggleButtonGroup>
        {/* Live preview: three cells at the chosen size, so the effect is obvious
            before going back to a game. */}
        <Box sx={{ display: "flex", gap: 0.5, mb: 1 }}>
          {[5, 3, 8].map((n, i) => (
            <Box
              key={n}
              sx={{
                width: 40,
                height: 40,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                border: "1px solid",
                borderColor: "divider",
                borderRadius: squareCorners ? 0.5 : 1.5,
                fontSize: `${18 * glyphFactor}px`,
                fontWeight: i === 0 ? 700 : 500,
                color: i === 0 ? "text.primary" : "primary.main",
                bgcolor: "background.default",
              }}
            >
              {n}
            </Box>
          ))}
        </Box>
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 2.5 }}>
          Changes only the digits — the grid itself keeps its size, so the board
          never distorts or overflows.
        </Typography>

        <Divider sx={{ mb: 2 }} />

        <FormControlLabel
          control={
            <Switch checked={squareCorners} onChange={(e) => setSquareCorners(e.target.checked)} />
          }
          label="Square grid corners"
        />
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.5 }}>
          A crisper, more classic newspaper look. Rounded corners feel softer and
          match the rest of the app.
        </Typography>
      </Paper>

      {/* App version — installed PWAs can sit on a stale build for a long time,
          so this makes the state visible and gives a way out. */}
      <Paper sx={{ p: { xs: 2, sm: 2.5 }, mt: 2.5 }} elevation={0}>
        <Typography variant="subtitle1" fontWeight={700} gutterBottom>
          App version
        </Typography>
        <Stack spacing={0.5} sx={{ mb: 1.5 }}>
          <Row label="Running" value={version.running} />
          <Row label="Latest on server" value={version.server ?? "—"} />
        </Stack>

        {version.stale ? (
          <Alert severity="info" sx={{ mb: 1.5 }}>
            A newer version is available.
          </Alert>
        ) : version.server ? (
          <Alert severity="success" sx={{ mb: 1.5 }}>
            You're on the latest version.
          </Alert>
        ) : null}

        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          <Button
            size="small"
            variant="outlined"
            disabled={version.checking}
            onClick={async () => {
              const ready = await checkForUpdate();
              await version.check();
              setSwUpdateReady(ready);
              setCheckedAt(new Date().toLocaleTimeString());
            }}
          >
            {version.checking ? "Checking…" : "Check for updates"}
          </Button>
          {(version.stale || swUpdateReady) && (
            <Button size="small" variant="contained" onClick={() => void applyUpdateNow()}>
              Update now
            </Button>
          )}
          {version.stale && (
            <Button size="small" color="error" onClick={() => void forceRefresh()}>
              Force refresh
            </Button>
          )}
        </Stack>
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
          {checkedAt ? `Last checked at ${checkedAt}. ` : ""}
          The app also checks on its own every 15 minutes and whenever you reopen it.
          Use “Force refresh” only if an update seems stuck — it clears the cached
          app and reloads. Your games and coins live on the server and aren't affected.
        </Typography>
      </Paper>
    </Box>
  );
}

function Row({ label, value, icon }: { label: string; value: string; icon?: React.ReactNode }) {
  return (
    <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", py: 0.75 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
        {icon}
        <Typography variant="body2" fontWeight={700}>
          {value}
        </Typography>
      </Box>
    </Box>
  );
}
