import { useEffect, useMemo, useState } from "react";
import { Routes, Route, Navigate, useNavigate } from "react-router-dom";
import {
  ThemeProvider,
  CssBaseline,
  Box,
  CircularProgress,
  Snackbar,
  Button,
  Alert,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Avatar,
} from "@mui/material";
import { lightTheme, darkTheme } from "./theme";
import { useAuth } from "./context/AuthContext";
import { useSocket } from "./context/SocketContext";
import { useOnlineStatus } from "./hooks/useOnlineStatus";
import AppBarTop from "./components/AppBarTop";
import NavDrawer from "./components/NavDrawer";
import BottomNav from "./components/BottomNav";
import { ShareButton } from "./components/ShareButton";
import PlayersPanel from "./components/PlayersPanel";
import AccessDenied from "./components/AccessDenied";
import Login from "./pages/Login";
import Home from "./pages/Home";
import SoloGame from "./pages/SoloGame";
import GroupGame from "./pages/GroupGame";
import Admin from "./pages/Admin";
import LeaderboardPage from "./pages/LeaderboardPage";
import WalletPage from "./pages/WalletPage";
import HistoryPage from "./pages/HistoryPage";
import ReviewPage from "./pages/ReviewPage";
import ProfilePage from "./pages/ProfilePage";
import AboutPage from "./pages/AboutPage";
import { api } from "./api/client";
import { initServiceWorker, applyUpdateNow, forceRefresh } from "./pwa/registerSW";
import { useVersionCheck } from "./hooks/useVersionCheck";

interface Wallet {
  gold: number;
  silver: number;
  bronze: number;
}

export default function App() {
  const { user, loading, accessDeniedMessage } = useAuth();
  const navigate = useNavigate();
  const isOnline = useOnlineStatus();
  // Only poll once signed in — there's no point checking versions on the login screen.
  const version = useVersionCheck(true);
  const { socket } = useSocket();
  const [darkMode, setDarkMode] = useState(
    () => window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [wallet, setWallet] = useState<Wallet | undefined>(undefined);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [applyUpdateFn, setApplyUpdateFn] = useState<(() => void) | null>(null);
  const [installPromptEvent, setInstallPromptEvent] = useState<any>(null);
  const [showInstallBanner, setShowInstallBanner] = useState(false);
  const [invite, setInvite] = useState<{
    gameId: string;
    difficulty: string;
    fromDisplayName: string;
    fromAvatarUrl: string | null;
  } | null>(null);
  const [joiningInvite, setJoiningInvite] = useState(false);
  const [results, setResults] = useState<{
    standings: {
      user_id: string;
      display_name: string;
      avatar_url: string | null;
      time_seconds: number;
      mistakes: number;
      finish_rank: number;
    }[];
    reason?: string;
  } | null>(null);

  useEffect(() => {
    if (!socket) return;
    const onInvited = (payload: {
      gameId: string;
      difficulty: string;
      fromDisplayName: string;
      fromAvatarUrl: string | null;
    }) => setInvite(payload);
    socket.on("group:invited", onInvited);
    // Results are handled globally, not just on the group page — a player who
    // finished early and went off to play something else still gets their
    // standings the moment the room wraps up.
    const onGroupFinished = (p: { standings: any[]; reason?: string }) => {
      setResults({ standings: p.standings ?? [], reason: p.reason });
    };
    socket.on("group:finished", onGroupFinished);
    return () => {
      socket.off("group:invited", onInvited);
      socket.off("group:finished", onGroupFinished);
    };
  }, [socket]);

  const acceptInvite = () => {
    if (!invite || !socket) return;
    setJoiningInvite(true);
    socket.emit("group:join", { gameId: invite.gameId }, (res: { ok: boolean }) => {
      setJoiningInvite(false);
      setInvite(null);
      if (res.ok) navigate("/group");
    });
  };

  const theme = useMemo(() => (darkMode ? darkTheme : lightTheme), [darkMode]);

  useEffect(() => {
    initServiceWorker((applyUpdate) => {
      setApplyUpdateFn(() => applyUpdate);
      setUpdateAvailable(true);
    });
  }, []);

  // Second path: the server reports a different build than the one running here.
  // This catches a wedged cache, where the service worker never fires at all.
  // Dismissed for this session. An update prompt the user cannot close is a bug
  // in its own right — if they choose to keep playing, respect that until the
  // next launch rather than nagging on a loop.
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const versionMismatch = version.stale && !updateAvailable && !updateDismissed;

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPromptEvent(e);
      setShowInstallBanner(true);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  useEffect(() => {
    if (!user) return;
    void api.get<{ wallet: Wallet }>("/users/me/wallet").then((res) => setWallet(res.wallet));
  }, [user]);

  if (loading) {
    return (
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <Box sx={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <CircularProgress />
        </Box>
      </ThemeProvider>
    );
  }

  if (!user) {
    return (
      <ThemeProvider theme={theme}>
        <CssBaseline />
        {accessDeniedMessage ? <AccessDenied message={accessDeniedMessage} /> : <Login />}
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <AppBarTop
        onMenuClick={() => setDrawerOpen(true)}
        wallet={wallet}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onWalletClick={() => navigate("/wallet")}
        onAvatarClick={() => navigate("/profile")}
      />
      <NavDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />

      {!isOnline && (
        <Alert severity="warning" square sx={{ borderRadius: 0 }}>
          You're offline — live games, presence, and syncing are paused.
          Anything you were solving will resume once you're back online.
        </Alert>
      )}

      <Box sx={{ display: "flex" }}>
        <Box sx={{ flexGrow: 1, minHeight: "calc(100vh - 64px)", pb: { xs: "72px", md: 0 } }}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/solo" element={<SoloGame />} />
            <Route path="/group" element={<GroupGame />} />
            <Route path="/leaderboard" element={<LeaderboardPage />} />
            <Route path="/wallet" element={<WalletPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/review" element={<ReviewPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route
              path="/profile"
              element={<ProfilePage darkMode={darkMode} onToggleDarkMode={() => setDarkMode((d) => !d)} />}
            />
            {user.role === "admin" && <Route path="/admin" element={<Admin />} />}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Box>

        <Box
          sx={{
            display: { xs: "none", lg: "block" },
            width: 280,
            p: 2,
            flexShrink: 0,
          }}
        >
          <PlayersPanel />
        </Box>
      </Box>

      <BottomNav />

      <Snackbar
        open={updateAvailable && !updateDismissed}
        onClose={() => setUpdateDismissed(true)}
        message="A new version of Sudoku Arena is ready"
        action={
          <>
            <Button
              color="inherit"
              size="small"
              onClick={() => {
                if (applyUpdateFn) applyUpdateFn();
                else void applyUpdateNow();
                setUpdateAvailable(false);
              }}
            >
              Update
            </Button>
            <Button color="inherit" size="small" onClick={() => setUpdateDismissed(true)}>
              Later
            </Button>
          </>
        }
      />

      {/* Fallback prompt: the versions disagree but the service worker hasn't
          offered an update, which is the signature of a stuck cache. */}
      <Snackbar
        open={versionMismatch}
        onClose={() => setUpdateDismissed(true)}
        message="A newer version is available"
        action={
          <>
            <Button color="inherit" size="small" onClick={() => void forceRefresh()}>
              Update
            </Button>
            <Button color="inherit" size="small" onClick={() => setUpdateDismissed(true)}>
              Later
            </Button>
          </>
        }
      />

      <Snackbar
        open={showInstallBanner}
        message="Install Sudoku Arena for quick access"
        action={
          <Button
            color="inherit"
            size="small"
            onClick={async () => {
              setShowInstallBanner(false);
              if (installPromptEvent) {
                installPromptEvent.prompt();
                await installPromptEvent.userChoice;
                setInstallPromptEvent(null);
              }
            }}
          >
            Install
          </Button>
        }
        onClose={() => setShowInstallBanner(false)}
      />

      <Dialog open={!!invite} onClose={() => setInvite(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Group play invite</DialogTitle>
        <DialogContent sx={{ display: "flex", alignItems: "center", gap: 2 }}>
          <Avatar src={invite?.fromAvatarUrl ?? undefined}>
            {invite?.fromDisplayName?.[0]}
          </Avatar>
          <Box>
            {invite?.fromDisplayName} invited you to a{" "}
            <strong>{invite?.difficulty}</strong> group game.
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setInvite(null)}>Dismiss</Button>
          <Button variant="contained" onClick={acceptInvite} disabled={joiningInvite}>
            {joiningInvite ? "Joining…" : "Join"}
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog open={!!results} onClose={() => setResults(null)} maxWidth="xs" fullWidth>
        <DialogTitle>
          {results?.reason === "inactivity"
            ? "Group game ended — no activity"
            : results?.reason === "leader_ended"
            ? "Group game ended by leader"
            : "Group results"}
        </DialogTitle>
        <DialogContent>
          {results?.standings.length === 0 && (
            <Box sx={{ color: "text.secondary" }}>No one finished this round.</Box>
          )}
          {results?.standings.map((s) => (
            <Box
              key={s.user_id}
              sx={{ display: "flex", alignItems: "center", gap: 1.5, py: 1 }}
            >
              <Box sx={{ width: 28, fontSize: 20, textAlign: "center" }}>
                {["🥇", "🥈", "🥉"][s.finish_rank - 1] ?? `#${s.finish_rank}`}
              </Box>
              <Avatar src={s.avatar_url ?? undefined} sx={{ width: 32, height: 32 }}>
                {s.display_name[0]}
              </Avatar>
              <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                <Box sx={{ fontWeight: s.user_id === user.id ? 700 : 400 }}>
                  {s.user_id === user.id ? "You" : s.display_name}
                </Box>
                <Box sx={{ fontSize: 12, color: "text.secondary" }}>
                  {Math.floor(s.time_seconds / 60)}m {s.time_seconds % 60}s · {s.mistakes} mistake(s)
                </Box>
              </Box>
            </Box>
          ))}
        </DialogContent>
        <DialogActions sx={{ justifyContent: "space-between" }}>
          {(() => {
            const mine = results?.standings.find((s) => s.user_id === user.id);
            return mine ? (
              <ShareButton
                variant="button"
                label="Share result"
                title="Sudoku Arena group game"
                text={`I placed #${mine.finish_rank} of ${results?.standings.length} in a Sudoku Arena group game — ${Math.floor(
                  mine.time_seconds / 60
                )}m ${mine.time_seconds % 60}s with ${mine.mistakes} mistake${
                  mine.mistakes === 1 ? "" : "s"
                } 🏅`}
              />
            ) : (
              <Box />
            );
          })()}
          <Button onClick={() => setResults(null)}>Close</Button>
        </DialogActions>
      </Dialog>
    </ThemeProvider>
  );
}
