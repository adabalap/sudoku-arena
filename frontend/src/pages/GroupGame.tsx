import { useCallback, useEffect, useRef, useState } from "react";
import {
  Box,
  Typography,
  Paper,
  LinearProgress,
  Stack,
  Chip,
  Avatar,
  IconButton,
  Tooltip,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Snackbar,
} from "@mui/material";
import EmojiEventsIcon from "@mui/icons-material/EmojiEvents";
import PauseIcon from "@mui/icons-material/Pause";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import LockClockIcon from "@mui/icons-material/LockClock";
import StopCircleIcon from "@mui/icons-material/StopCircle";
import CardGiftcardIcon from "@mui/icons-material/CardGiftcard";
import SudokuBoard from "../components/SudokuBoard";
import NumberPad from "../components/NumberPad";
import GroupLobby from "../components/GroupLobby";
import { api } from "../api/client";
import { useSocket } from "../context/SocketContext";
import { useAuth } from "../context/AuthContext";
import { coinColors } from "../theme";
import { Board, NotesState, conflictsAt, formatTime, isComplete } from "../sudoku/engine";

interface ProgressEntry {
  // NOTE: cellsFilled counts BLANKS the player has filled, not total non-empty
  // cells — the puzzle's pre-filled clues must not inflate anyone's progress.
  progressPct: number;
  cellsFilled: number;
}

interface StandingRow {
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  time_seconds: number;
  mistakes: number;
  hints_used: number;
  finish_rank: number;
}

export default function GroupGame() {
  const { socket, liveUsers } = useSocket();
  const { user } = useAuth();
  const [gameId, setGameId] = useState<string | null>(null);
  const [isLeader, setIsLeader] = useState(false);
  const [puzzle, setPuzzle] = useState<Board | null>(null);
  const [board, setBoard] = useState<Board | null>(null);
  const [notes, setNotes] = useState<NotesState>({});
  const [selected, setSelected] = useState<number | null>(null);
  const [notesMode, setNotesMode] = useState(false);
  const [mistakes, setMistakes] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [paused, setPaused] = useState(false);
    // Undo snapshots capture BOTH the grid and the pencil marks — restoring only
  // the grid left notes from a later state stranded on an earlier board.
  // Bounded so a long game can't grow this without limit.
  const [history, setHistory] = useState<{ board: Board; notes: NotesState }[]>([]);
  const MAX_UNDO = 100;
  const pushHistory = (b: Board, n: NotesState) =>
    setHistory((h) => [...h, { board: b, notes: n }].slice(-MAX_UNDO));

  const [hintsUsed, setHintsUsed] = useState(0);
  const [wrongCells, setWrongCells] = useState<Set<number>>(new Set());
  const [checkMsg, setCheckMsg] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [finished, setFinished] = useState(false);
  const [progressByUser, setProgressByUser] = useState<Record<string, ProgressEntry>>({});
  const [totalBlanks, setTotalBlanks] = useState<number>(0);
  // Mirrored in a ref because the socket effect below is registered once and
  // would otherwise capture a stale value.
  const totalBlanksRef = useRef<number>(0);
  const [pausedUsers, setPausedUsers] = useState<Record<string, boolean>>({});
  const [finishedUsers, setFinishedUsers] = useState<Record<string, true>>({});
  const [myFinalTime, setMyFinalTime] = useState<number | null>(null);
  const [running, setRunning] = useState<{
    standings: {
      user_id: string; display_name: string; avatar_url: string | null;
      time_seconds: number; mistakes: number; finish_rank: number;
    }[];
    total: number;
    done: number;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const gameIdRef = useRef<string | null>(null);
  useEffect(() => {
    gameIdRef.current = gameId;
  }, [gameId]);
  useEffect(() => {
    totalBlanksRef.current = totalBlanks;
  }, [totalBlanks]);

  useEffect(() => {
    if (!socket) return;
    const onProgress = (p: { userId: string; progressPct: number; cellsFilled: number; totalBlanks?: number; gameId?: string }) => {
      if (p.gameId && gameIdRef.current && p.gameId !== gameIdRef.current) return;
      if (p.totalBlanks) setTotalBlanks(p.totalBlanks);
      setProgressByUser((prev) => ({
        ...prev,
        [p.userId]: { progressPct: p.progressPct, cellsFilled: p.cellsFilled },
      }));
    };
    const onPlayerFinished = (p: {
      gameId?: string;
      userId: string;
      arrivalPosition: number;
      coinsAwarded: { gold: number; silver: number; bronze: number };
      giftsUnlocked: number;
    }) => {
      if (p.gameId && gameIdRef.current && p.gameId !== gameIdRef.current) return;
      setFinishedUsers((prev) => ({ ...prev, [p.userId]: true }));
      setProgressByUser((prev) => ({
        ...prev,
        [p.userId]: { progressPct: 100, cellsFilled: totalBlanksRef.current },
      }));
      if (p.userId === user?.id) {
        const coinLabel = p.coinsAwarded.gold ? "gold" : p.coinsAwarded.silver ? "silver" : "bronze";
        setToast(
          p.giftsUnlocked > 0
            ? `You finished! +1 ${coinLabel} coin — and a surprise gift unlocked 🎁`
            : `You finished! +1 ${coinLabel} coin`
        );
      }
    };
    const onFinished = (p?: { gameId?: string }) => {
      // Guard on gameId. A player who finished early and moved on to a NEW game
      // is still subscribed to the OLD room's channel so results can reach them —
      // without this check, the old game finishing wiped the board of the new
      // game they were actively playing.
      if (p?.gameId && gameIdRef.current && p.gameId !== gameIdRef.current) return;
      // The standings dialog itself is rendered globally in App.tsx (so it also
      // reaches players who already left this screen). Here we just clear the
      // board and drop back to the lobby.
      setGameId(null);
      setPuzzle(null);
      setBoard(null);
      setNotes({});
      setSelected(null);
      setFinished(false);
      setMyFinalTime(null);
    };
    const onPauseState = (p: { userId: string; paused: boolean }) => {
      setPausedUsers((prev) => ({ ...prev, [p.userId]: p.paused }));
    };
    const onInactivityWarning = (p: { gameId: string; minutesRemaining: number }) => {
      if (gameIdRef.current && p.gameId !== gameIdRef.current) return;
      setToast(
        `Still there? This game will auto-end in about ${p.minutesRemaining} minute(s) if no one moves.`
      );
    };
    // Pushed by the server whenever this socket (re)connects while the server
    // still considers us a member of an active game — covers both a brief
    // network drop (screen lock, WiFi handoff) and a full page reload that
    // wiped all local React state. If we already have this exact game loaded
    // with live local state, skip it — a resync snapshot could be a moment
    // staler than what we're already tracking from real-time events.
    const onResync = (payload: {
      gameId: string;
      puzzle: number[];
      difficulty: string;
      leaderId: string;
      startedAt: number | null;
      myBoardState: number[];
      myNotesState: NotesState;
      myMistakes: number;
      myHintsUsed?: number;
      myStartedAt?: number | null;
      myElapsedSeconds?: number;
      alreadyFinished: boolean;
      totalBlanks?: number;
      participants: { userId: string; progressPct: number; cellsFilled: number; finished: boolean }[];
    }) => {
      if (gameIdRef.current === payload.gameId) return;
      setGameId(payload.gameId);
      setIsLeader(payload.leaderId === user?.id);
      setPuzzle(payload.puzzle);
      setTotalBlanks(payload.totalBlanks ?? payload.puzzle.filter((v) => v === 0).length);
      setBoard(payload.myBoardState);
      setNotes(payload.myNotesState ?? {});
      setMistakes(payload.myMistakes ?? 0);
      setPaused(false);
      setHistory([]);
      setHintsUsed(payload.myHintsUsed ?? 0);
      setWrongCells(new Set());
      setFinished(payload.alreadyFinished);
      setFinishedUsers(
        Object.fromEntries(payload.participants.filter((p) => p.finished).map((p) => [p.userId, true as const]))
      );
      setProgressByUser(
        Object.fromEntries(
          payload.participants.map((p) => [p.userId, { progressPct: p.progressPct, cellsFilled: p.cellsFilled }])
        )
      );
      // Accumulated ACTIVE play time from the server. Wall-clock since your start
      // would charge you for a pause or for having the app closed; this doesn't.
      setSeconds(payload.myElapsedSeconds ?? 0);
    };
    socket.on("group:progress_update", onProgress);
    socket.on("group:player_finished", onPlayerFinished);
    socket.on("group:finished", onFinished);
    socket.on("group:pause_state", onPauseState);
    socket.on("group:inactivity_warning", onInactivityWarning);
    const onRunning = (p: any) => {
      if (p?.gameId && gameIdRef.current && p.gameId !== gameIdRef.current) return;
      setRunning({ standings: p.standings ?? [], total: p.total, done: p.done });
    };
    socket.on("group:running_standings", onRunning);
    socket.on("group:resync", onResync);
    return () => {
      socket.off("group:progress_update", onProgress);
      socket.off("group:player_finished", onPlayerFinished);
      socket.off("group:finished", onFinished);
      socket.off("group:pause_state", onPauseState);
      socket.off("group:inactivity_warning", onInactivityWarning);
      socket.off("group:running_standings", onRunning);
      socket.off("group:resync", onResync);
    };
  }, [socket, user?.id]);

  useEffect(() => {
    if (!gameId || paused || finished) return;
    timerRef.current = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [gameId, paused, finished]);

  // See the note in SoloGame: a periodic save must not depend on values that
  // change every second, or the interval is destroyed before it can ever fire.
  const saveRef = useRef({ board, notes, mistakes, seconds, paused, finished });
  useEffect(() => {
    saveRef.current = { board, notes, mistakes, seconds, paused, finished };
  }, [board, notes, mistakes, seconds, paused, finished]);

  const persistProgress = useCallback(() => {
    const st = saveRef.current;
    if (!gameIdRef.current || !socket || !st.board || st.finished) return;
    socket.emit("group:progress", {
      gameId: gameIdRef.current,
      boardState: st.board,
      mistakes: st.mistakes,
      elapsedSeconds: st.seconds,
      notesState: st.notes,
    });
  }, [socket]);

  // Group play previously persisted ONLY on a move. Sitting and thinking, then
  // losing connection, meant the recorded time stopped at your last move — which
  // in a timed race quietly rewarded disconnecting. Save on a timer as well.
  useEffect(() => {
    if (!gameId) return;
    const id = setInterval(() => {
      if (!saveRef.current.paused) persistProgress();
    }, 10000);
    return () => clearInterval(id);
  }, [gameId, persistProgress]);

  useEffect(() => {
    if (!gameId) return;
    const onHide = () => {
      if (document.visibilityState === "hidden") persistProgress();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", persistProgress);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", persistProgress);
    };
  }, [gameId, persistProgress]);

  const onGameStart = useCallback(
    (payload: { gameId: string; puzzle: number[]; leaderId: string; myStartedAt?: number | null }) => {
      setGameId(payload.gameId);
      setIsLeader(payload.leaderId === user?.id);
      setPuzzle(payload.puzzle);
      setBoard([...payload.puzzle]);
      setNotes({});
      setSeconds(0);
      setMistakes(0);
      setHistory([]);
      setHintsUsed(0);
      setWrongCells(new Set());
      setPaused(false);
      setFinished(false);
      setFinishedUsers({});
      setPausedUsers({});
      // Everyone starts at genuine zero — the puzzle's given clues are not progress.
      setTotalBlanks(payload.puzzle.filter((v) => v === 0).length);
      setProgressByUser({});
    },
    [user?.id]
  );

  const emitProgress = (next: Board, nextMistakes: number) => {
    if (!gameId || !socket) return;
    socket.emit("group:progress", {
      gameId, boardState: next, mistakes: nextMistakes, elapsedSeconds: seconds, notesState: notes,
    });
  };

  const handleNumber = (n: number) => {
    if (selected === null || !board || !puzzle || paused || finished) return;
    if (puzzle[selected] !== 0) return;

    if (notesMode) {
      setNotes((prev) => {
        const current = prev[selected] ?? [];
        const next = current.includes(n)
          ? current.filter((v) => v !== n)
          : [...current, n].sort();
        return { ...prev, [selected]: next };
      });
      return;
    }

    const hadConflict = conflictsAt(board, selected, n);
    const nextMistakes = hadConflict ? mistakes + 1 : mistakes;
    pushHistory(board, notes);
    const next = [...board];
    next[selected] = n;
    setBoard(next);
    setWrongCells(new Set());
    if (hadConflict) setMistakes(nextMistakes);
    emitProgress(next, nextMistakes);

    if (isComplete(next) && gameId && socket) {
      setFinished(true); // stop the local timer immediately, before the ack comes back
      socket.emit(
        "group:complete",
        { gameId, boardState: next, timeSeconds: seconds, mistakes: nextMistakes },
        (res: { ok: boolean; timeSeconds?: number }) => {
          if (!res.ok) {
            setFinished(false); // validation failed server-side — let them keep playing
            return;
          }
          setMyFinalTime(res.timeSeconds ?? seconds);
        }
      );
    }
  };

  const handleErase = () => {
    if (selected === null || !board || !puzzle || paused || finished) return;
    if (puzzle[selected] !== 0) return;
    pushHistory(board, notes);
    const next = [...board];
    next[selected] = 0;
    setBoard(next);
    setWrongCells(new Set());
    emitProgress(next, mistakes);
  };

  // Desktop keyboard play, matching solo: arrows move, 1-9 fill, 0/Backspace
  // erase, N toggles notes, U undoes.
  useEffect(() => {
    if (!gameId || paused || finished) return;
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;

      if (e.key >= "1" && e.key <= "9") { e.preventDefault(); handleNumber(Number(e.key)); return; }
      if (e.key === "0" || e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); handleErase(); return; }
      if (e.key.toLowerCase() === "n") { e.preventDefault(); setNotesMode((v) => !v); return; }
      if (e.key.toLowerCase() === "u") { e.preventDefault(); handleUndo(); return; }

      const moves: Record<string, number> = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 };
      if (e.key in moves) {
        e.preventDefault();
        setSelected((cur) => {
          const start = cur ?? 0;
          let next = start + moves[e.key];
          if (e.key === "ArrowLeft" && start % 9 === 0) next = start;
          if (e.key === "ArrowRight" && start % 9 === 8) next = start;
          if (next < 0 || next > 80) next = start;
          return next;
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [gameId, paused, finished, board, puzzle, notesMode, history, selected, mistakes]);

  const handleUndo = () => {
    if (history.length === 0 || paused || finished) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setBoard(prev.board);
    setNotes(prev.notes);
    setWrongCells(new Set());
    emitProgress(prev.board, mistakes);
  };

  const handleHint = async () => {
    if (selected === null || !gameId || !board || paused || finished) return;
    if (puzzle && puzzle[selected] !== 0) return; // never "hint" a given
    try {
      const res = await api.post<{ cellIndex: number; value: number }>(
        `/games/${gameId}/hint`,
        { cellIndex: selected }
      );
      pushHistory(board, notes);
      const next = [...board];
      next[res.cellIndex] = res.value;
      setBoard(next);
      // Hints are counted and act as a ranking tiebreaker, so they carry a real
      // cost in a competitive game rather than being free.
      setHintsUsed((h) => h + 1);
      setWrongCells(new Set());
      emitProgress(next, mistakes);
      if (isComplete(next) && socket) {
        setFinished(true);
        socket.emit(
          "group:complete",
          { gameId, boardState: next, timeSeconds: seconds, mistakes, hintsUsed: hintsUsed + 1 },
          (r: { ok: boolean; timeSeconds?: number }) => {
            if (!r.ok) setFinished(false);
            else setMyFinalTime(r.timeSeconds ?? seconds);
          }
        );
      }
    } catch {
      /* ignore — the player can retry */
    }
  };

  const handleCheck = async () => {
    if (!gameId || !board || paused || finished) return;
    try {
      const res = await api.post<{ wrong: number[] }>(`/games/${gameId}/check`, { boardState: board });
      setWrongCells(new Set(res.wrong));
      setCheckMsg(
        res.wrong.length === 0
          ? "Everything you've filled in so far is correct."
          : `${res.wrong.length} incorrect ${res.wrong.length === 1 ? "cell" : "cells"} highlighted.`
      );
    } catch {
      setCheckMsg("Couldn't check right now.");
    }
  };

  const handleReset = () => {
    if (!puzzle || paused || finished) return;
    // The clock deliberately keeps running: resetting the grid is a fresh attempt
    // at the same puzzle, not a fresh race.
    if (board) pushHistory(board, notes);
    const cleared = [...puzzle];
    setBoard(cleared);
    setNotes({});
    setWrongCells(new Set());
    setSelected(null);
    setConfirmReset(false);
    emitProgress(cleared, mistakes);
  };

  const togglePause = () => {
    if (finished || !gameId || !socket) return;
    const next = !paused;
    setPaused(next);
    socket.emit("group:pause_state", { gameId, paused: next });
  };

  const endGameEarly = () => {
    if (!gameId || !socket) return;
    socket.emit("group:end", { gameId }, () => {});
  };

  /** Finished players stepping away to play something else. Their result still
   * counts and the final standings still reach them (globally, via App.tsx) —
   * this just frees up their screen. */
  const releaseAndLeave = () => {
    if (gameId && socket) socket.emit("group:release", { gameId }, () => {});
    setGameId(null);
    setPuzzle(null);
    setBoard(null);
    setNotes({});
    setSelected(null);
    setFinished(false);
    setMyFinalTime(null);
  };

  if (!gameId || !puzzle || !board) {
    return <GroupLobby onGameStart={onGameStart} />;
  }

  const progressEntries = Object.entries(progressByUser).filter(([uid]) => uid !== "_seed");
  const waitingOnCount = progressEntries.filter(([uid]) => !finishedUsers[uid]).length;

  return (
    <Box
      sx={{
        p: { xs: 1.5, sm: 2 },
        pb: { xs: 10, sm: 2 },
        display: "flex",
        flexDirection: { xs: "column", md: "row" },
        gap: 2.5,
        alignItems: { xs: "center", md: "flex-start" },
        justifyContent: "center",
      }}
    >
      <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 1.5, width: "100%", maxWidth: 560 }}>
        {finished && (
          <Paper
            elevation={0}
            sx={{
              width: "100%",
              p: 2,
              bgcolor: "success.main",
              color: "success.contrastText",
              borderRadius: 3,
            }}
          >
            <Typography fontWeight={800} sx={{ mb: 0.5 }}>
              You finished in {formatTime(myFinalTime ?? seconds)} 🎉
            </Typography>
            <Typography variant="body2" sx={{ opacity: 0.9, mb: 1.5 }}>
              {waitingOnCount > 0
                ? `Waiting on ${waitingOnCount} more ${waitingOnCount === 1 ? "player" : "players"} — rankings are decided by time taken, so your result is locked in.`
                : "Wrapping up the results…"}
            </Typography>
            {running && running.standings.length > 0 && (
              <Stack spacing={0.5} sx={{ mb: 1.5 }}>
                {running.standings.map((r) => (
                  <Box key={r.user_id} sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                    <Box sx={{ width: 20, textAlign: "center", fontSize: 14 }}>
                      {["🥇", "🥈", "🥉"][r.finish_rank - 1] ?? `#${r.finish_rank}`}
                    </Box>
                    <Typography variant="body2" sx={{ flexGrow: 1, opacity: 0.95 }} noWrap>
                      {r.user_id === user?.id ? "You" : r.display_name}
                    </Typography>
                    <Typography variant="caption" sx={{ opacity: 0.85 }}>
                      {formatTime(r.time_seconds)}
                    </Typography>
                  </Box>
                ))}
              </Stack>
            )}
            <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
              <Button size="small" variant="contained" color="inherit"
                sx={{ color: "success.main" }} onClick={releaseAndLeave}>
                Play another game
              </Button>
            </Box>
          </Paper>
        )}
        <Paper
          sx={{ px: 2, py: 1, display: "flex", gap: 1.5, alignItems: "center", width: "100%", justifyContent: "center", flexWrap: "wrap" }}
          elevation={0}
        >
          <Typography variant="body2" fontWeight={600}>⏱ {formatTime(seconds)}</Typography>
          <Typography variant="body2">Mistakes: {mistakes}</Typography>
          <Typography variant="body2">Hints: {hintsUsed}</Typography>
          {finished && (
            <Chip
              icon={<EmojiEventsIcon />}
              label={`Done ${formatTime(myFinalTime ?? seconds)}`}
              color="success"
              size="small"
            />
          )}
          <Tooltip title={paused ? "Resume" : "Pause — come back to this anytime"}>
            <span>
              <IconButton size="small" onClick={togglePause} disabled={finished} aria-label={paused ? "Resume game" : "Pause game"}>
                {paused ? <PlayArrowIcon /> : <PauseIcon />}
              </IconButton>
            </span>
          </Tooltip>
          {isLeader && (
            <Tooltip title="End the game now and finalize standings from whoever's finished">
              <IconButton size="small" color="error" onClick={endGameEarly} aria-label="End game for everyone">
                <StopCircleIcon />
              </IconButton>
            </Tooltip>
          )}
        </Paper>

        <Box sx={{ position: "relative", width: "min(92vw, 62vh, 560px)" }}>
          <SudokuBoard
            puzzle={puzzle}
            board={board}
            notes={notes}
            selectedIndex={selected}
            onSelect={paused || finished ? () => {} : setSelected}
            wrongCells={wrongCells}
          />
          {paused && (
            <Box
              sx={{
                position: "absolute",
                inset: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 2,
                borderRadius: 2,
                bgcolor: "rgba(28,27,31,0.75)",
                backdropFilter: "blur(6px)",
              }}
            >
              <LockClockIcon sx={{ color: "#fff", fontSize: 40 }} />
              <Typography sx={{ color: "#fff" }} fontWeight={700}>
                Paused
              </Typography>
              <Button variant="contained" startIcon={<PlayArrowIcon />} onClick={togglePause}>
                Resume
              </Button>
            </Box>
          )}
        </Box>

        <NumberPad
          notesMode={notesMode}
          onToggleNotes={() => setNotesMode((v) => !v)}
          onNumber={handleNumber}
          onErase={handleErase}
          onUndo={handleUndo}
          onHint={() => void handleHint()}
          onCheck={() => void handleCheck()}
          onReset={() => setConfirmReset(true)}
          hintsRemaining={undefined}
          disabled={paused || finished}
        />
      </Box>

      <Paper sx={{ p: 2, width: "100%", maxWidth: { xs: 560, md: 280 } }} elevation={0}>
        {/* Standings-so-far. Shown once anyone has finished, so a player who has
            already solved it has something meaningful to watch while the rest play. */}
        {running && running.standings.length > 0 && (
          <Box sx={{ mb: 2.5 }}>
            <Box sx={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", mb: 1 }}>
              <Typography variant="subtitle1" fontWeight={700}>
                Finished
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {running.done} of {running.total}
              </Typography>
            </Box>
            <Stack spacing={1}>
              {running.standings.map((r: any, i: number) => (
                <Box
                  key={r.user_id}
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 1,
                    p: 0.75,
                    borderRadius: 2,
                    bgcolor: r.user_id === user?.id ? "action.selected" : "transparent",
                  }}
                >
                  <Box sx={{ width: 24, textAlign: "center", fontSize: 15 }}>
                    {["🥇", "🥈", "🥉"][i] ?? `${i + 1}`}
                  </Box>
                  <Avatar src={r.avatar_url ?? undefined} sx={{ width: 24, height: 24 }}>
                    {r.display_name?.[0]}
                  </Avatar>
                  <Typography variant="body2" noWrap sx={{ flexGrow: 1, fontWeight: r.user_id === user?.id ? 700 : 400 }}>
                    {r.user_id === user?.id ? "You" : r.display_name}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {formatTime(r.time_seconds)}
                  </Typography>
                </Box>
              ))}
            </Stack>
            {finished && running.done < running.total && (
              <Box sx={{ mt: 1.5, display: "flex", alignItems: "center", gap: 1 }}>
                <Typography variant="caption" color="text.secondary" sx={{ flexGrow: 1 }}>
                  Waiting for {running.total - running.done} more…
                </Typography>
                <Button size="small" onClick={releaseAndLeave}>
                  Leave
                </Button>
              </Box>
            )}
          </Box>
        )}

        <Typography variant="subtitle1" fontWeight={700} gutterBottom>
          Live progress
        </Typography>
        <Stack spacing={2}>
          {progressEntries.length === 0 && (
            <Typography variant="body2" color="text.secondary">
              Waiting for the first moves…
            </Typography>
          )}
          {progressEntries.map(([uid, entry]) => {
            const info = liveUsers.find((u) => u.id === uid);
            const isYou = uid === user?.id;
            const done = finishedUsers[uid];
            const isPaused = pausedUsers[uid] && !done;
            return (
              <Box key={uid}>
                <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.5 }}>
                  <Avatar src={info?.avatar_url ?? undefined} sx={{ width: 26, height: 26 }}>
                    {(info?.display_name ?? "?")[0]}
                  </Avatar>
                  <Typography variant="body2" noWrap sx={{ flexGrow: 1, fontWeight: isYou ? 700 : 400 }}>
                    {isYou ? "You" : info?.display_name ?? "Player"}
                  </Typography>
                  {done ? (
                    <Chip label="Finished" size="small" color="success" />
                  ) : isPaused ? (
                    <Chip label="Paused" size="small" variant="outlined" />
                  ) : (
                    <Typography variant="caption" color="text.secondary">
                      {entry.cellsFilled}/{totalBlanks || "?"}
                    </Typography>
                  )}
                </Box>
                <LinearProgress
                  variant="determinate"
                  value={entry.progressPct}
                  color={done ? "success" : "primary"}
                  sx={{ height: 8, borderRadius: 4, opacity: isPaused ? 0.5 : 1 }}
                />
              </Box>
            );
          })}
        </Stack>
      </Paper>

      <Snackbar
        open={!!checkMsg}
        autoHideDuration={3500}
        onClose={() => setCheckMsg(null)}
        message={checkMsg}
      />

      <Dialog open={confirmReset} onClose={() => setConfirmReset(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Clear the board?</DialogTitle>
        <DialogContent>
          <Typography variant="body2">
            Everything you've entered is removed and the puzzle returns to its
            starting state. <strong>Your timer keeps running</strong> — this is a
            fresh attempt at the same puzzle, not a fresh race. It can be undone.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmReset(false)}>Cancel</Button>
          <Button variant="contained" color="error" onClick={handleReset}>Clear board</Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={!!toast}
        autoHideDuration={4000}
        onClose={() => setToast(null)}
        message={toast}
      />

      {/* Finished state is a persistent banner, not a modal: the whole point is
          that you can keep watching everyone else's progress while you wait. */}
    </Box>
  );
}
