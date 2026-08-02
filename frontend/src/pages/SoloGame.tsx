import { useCallback, useEffect, useRef, useState } from "react";
import {
  Box,
  Button,
  IconButton,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
  Paper,
  Stack,
  Chip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Tooltip,
  Snackbar,
} from "@mui/material";
import PauseIcon from "@mui/icons-material/Pause";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import LockClockIcon from "@mui/icons-material/LockClock";
import FlagOutlinedIcon from "@mui/icons-material/FlagOutlined";
import CardGiftcardIcon from "@mui/icons-material/CardGiftcard";
import SudokuBoard from "../components/SudokuBoard";
import NumberPad from "../components/NumberPad";
import { ShareButton } from "../components/ShareButton";
import { api } from "../api/client";
import { coinColors } from "../theme";
import {
  Board,
  NotesState,
  conflictsAt,
  formatTime,
  isComplete,
} from "../sudoku/engine";

type Difficulty = "easy" | "medium" | "tough";

interface SoloGameResponse {
  game: {
    game_id: string;
    puzzle: number[];
    difficulty: Difficulty;
    board_state?: number[];
    notes_state?: NotesState;
    mistakes?: number;
    hints_used?: number;
    elapsed_seconds?: number;
  };
  resumed: boolean;
}

interface CompleteResponse {
  coinsAwarded: { gold: number; silver: number; bronze: number };
  giftsUnlocked: number;
}

const DIFFICULTY_COIN: Record<Difficulty, { color: string; label: string }> = {
  easy: { color: coinColors.bronze, label: "bronze" },
  medium: { color: coinColors.silver, label: "silver" },
  tough: { color: coinColors.gold, label: "gold" },
};

export default function SoloGame() {
  const [gameId, setGameId] = useState<string | null>(null);
  const [puzzle, setPuzzle] = useState<Board | null>(null);
  const [board, setBoard] = useState<Board | null>(null);
  const [notes, setNotes] = useState<NotesState>({});
  const [selected, setSelected] = useState<number | null>(null);
  const [notesMode, setNotesMode] = useState(false);
  const [mistakes, setMistakes] = useState(0);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [difficulty, setDifficulty] = useState<Difficulty>("easy");
    // Undo snapshots capture BOTH the grid and the pencil marks — restoring only
  // the grid left notes from a later state stranded on an earlier board.
  // Bounded so a long game can't grow this without limit.
  const [history, setHistory] = useState<{ board: Board; notes: NotesState }[]>([]);
  const MAX_UNDO = 100;
  const pushHistory = (b: Board, n: NotesState) =>
    setHistory((h) => [...h, { board: b, notes: n }].slice(-MAX_UNDO));

  const [paused, setPaused] = useState(false);
  const [finished, setFinished] = useState(false);
  const [completedDialogOpen, setCompletedDialogOpen] = useState(false);
  const [completeResult, setCompleteResult] = useState<CompleteResponse | null>(null);
  const [saved, setSaved] = useState<
    { game_id: string; difficulty: Difficulty; filled: number; totalBlanks: number }[]
  >([]);
  const [confirmFresh, setConfirmFresh] = useState<Difficulty | null>(null);
  const [confirmGiveUp, setConfirmGiveUp] = useState(false);
  const [revealedSolution, setRevealedSolution] = useState(false);
  const [wrongCells, setWrongCells] = useState<Set<number>>(new Set());
  const [checkMsg, setCheckMsg] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const timerRef = useRef<number | null>(null);

  // Timer only runs while there's an active game, it isn't paused, and it hasn't
  // been won yet — this is what makes the timer actually stop the instant the
  // puzzle is solved, and freeze while paused.
  useEffect(() => {
    if (!gameId || paused || finished) return;
    timerRef.current = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [gameId, paused, finished]);

  // Latest game state, mirrored into a ref.
  //
  // The autosave interval below MUST NOT depend on state that changes frequently.
  // Previously `seconds` (and `board`) were in its dependency array, so the effect
  // tore down and recreated the 10-second interval every single second — it could
  // never reach 10s, and autosave therefore never fired at all. Progress was only
  // ever persisted by an explicit pause. Reading through a ref keeps the interval
  // stable while still saving current values.
  const saveStateRef = useRef({ board, notes, mistakes, hintsUsed, seconds, paused, finished });
  useEffect(() => {
    saveStateRef.current = { board, notes, mistakes, hintsUsed, seconds, paused, finished };
  }, [board, notes, mistakes, hintsUsed, seconds, paused, finished]);

  const persistState = useCallback(
    (opts?: { keepalive?: boolean }) => {
      const st = saveStateRef.current;
      if (!gameId || !st.board || st.finished) return;
      void api
        .put(`/games/${gameId}/state`, {
          boardState: st.board,
          notesState: st.notes,
          mistakes: st.mistakes,
          hintsUsed: st.hintsUsed,
          elapsedSeconds: st.seconds,
        }, opts)
        .catch(() => {
          /* transient failure — the next tick will retry */
        });
    },
    [gameId]
  );

  // Periodic autosave. Depends only on `gameId`, so the interval is created once
  // per game and actually survives to fire.
  useEffect(() => {
    if (!gameId) return;
    const interval = setInterval(() => {
      if (!saveStateRef.current.paused) persistState();
    }, 10000);
    return () => clearInterval(interval);
  }, [gameId, persistState]);

  // Save the moment the player leaves — switching tabs, backgrounding the app or
  // closing it. This is the case the user actually hits: a 10-second window is
  // plenty of time to lose a move otherwise.
  useEffect(() => {
    if (!gameId) return;
    const onHide = () => {
      if (document.visibilityState === "hidden") persistState({ keepalive: true });
    };
    const onPageHide = () => persistState({ keepalive: true });
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [gameId, persistState]);

  const loadSaved = async () => {
    try {
      const r = await api.get<{ saved: typeof saved }>("/games/solo/saved");
      setSaved(r.saved);
    } catch {
      setSaved([]);
    }
  };

  useEffect(() => {
    if (!gameId) void loadSaved();
  }, [gameId]);

  const startGame = async (diff: Difficulty, fresh = false) => {
    setDifficulty(diff);
    const res = await api.post<SoloGameResponse>("/games/solo/start", {
      difficulty: diff,
      resume: !fresh,
    });
    setGameId(res.game.game_id);
    setPuzzle(res.game.puzzle);
    setBoard(res.game.board_state ?? [...res.game.puzzle]);
    setNotes(res.game.notes_state ?? {});
    setMistakes(res.game.mistakes ?? 0);
    setHintsUsed(res.game.hints_used ?? 0);
    // Continue from the accumulated ACTIVE play time the server has for this
    // game — resuming must neither reset the clock nor charge for time away.
    setSeconds(res.game.elapsed_seconds ?? 0);
    setHistory([]);
    setPaused(false);
    setFinished(false);
    setConfirmFresh(null);
    setRevealedSolution(false);
    setWrongCells(new Set());
    setCheckMsg(null);
  };

  const completeGame = async (finalBoard: Board) => {
    if (!gameId) return;
    setFinished(true); // stops the timer immediately, before the network round-trip
    const res = await api.post<CompleteResponse>(`/games/${gameId}/complete`, {
      boardState: finalBoard,
      timeSeconds: seconds,
    });
    setCompleteResult(res);
    setCompletedDialogOpen(true);
  };

  const handleNumber = useCallback(
    (n: number) => {
      if (selected === null || !board || !puzzle || paused || finished) return;
      if (puzzle[selected] !== 0) return; // fixed cell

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

      pushHistory(board, notes);
      const hadConflict = conflictsAt(board, selected, n);
      const next = [...board];
      next[selected] = n;
      setBoard(next);
      setWrongCells(new Set());
      if (hadConflict) setMistakes((m) => m + 1);

      if (isComplete(next)) {
        void completeGame(next);
      }
    },
    [selected, board, puzzle, notesMode, paused, finished]
  );

  const handleErase = () => {
    if (selected === null || !board || !puzzle || paused || finished) return;
    if (puzzle[selected] !== 0) return;
    pushHistory(board, notes);
    const next = [...board];
    next[selected] = 0;
    setBoard(next);
    setNotes((prev) => {
      const copy = { ...prev };
      delete copy[selected];
      return copy;
    });
  };

  const handleUndo = () => {
    if (history.length === 0 || paused || finished) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setBoard(prev.board);
    setNotes(prev.notes);
  };

  const handleHint = async () => {
    if (selected === null || !gameId || !board || paused || finished) return;
    const res = await api.post<{ cellIndex: number; value: number }>(
      `/games/${gameId}/hint`,
      { cellIndex: selected }
    );
    pushHistory(board, notes);
    const next = [...board];
    next[res.cellIndex] = res.value;
    setBoard(next);
    setHintsUsed((h) => h + 1);
    if (isComplete(next)) void completeGame(next);
  };

  const giveUp = async () => {
    if (!gameId || !board) return;
    setConfirmGiveUp(false);
    try {
      const res = await api.post<{ solution: number[] }>(`/games/${gameId}/give-up`, {
        timeSeconds: seconds,
      });
      // Show the answer — that's the thing you actually want when you give up.
      setBoard(res.solution);
      setRevealedSolution(true);
      setFinished(true);
    } catch {
      /* leave the game as-is if the call fails */
    }
  };

  // Desktop keyboard play: arrows move, 1-9 fill, 0/Backspace/Delete erase,
  // N toggles notes, U undoes. Ignored while typing in an input elsewhere.
  useEffect(() => {
    if (!gameId || paused || finished) return;
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;

      if (e.key >= "1" && e.key <= "9") {
        e.preventDefault();
        handleNumber(Number(e.key));
        return;
      }
      if (e.key === "0" || e.key === "Backspace" || e.key === "Delete") {
        e.preventDefault();
        handleErase();
        return;
      }
      if (e.key.toLowerCase() === "n") { e.preventDefault(); setNotesMode((v) => !v); return; }
      if (e.key.toLowerCase() === "u") { e.preventDefault(); handleUndo(); return; }

      const moves: Record<string, number> = {
        ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1,
      };
      if (e.key in moves) {
        e.preventDefault();
        setSelected((cur) => {
          const start = cur ?? 0;
          let next = start + moves[e.key];
          // Keep left/right within the same row; clamp vertical to the grid.
          if (e.key === "ArrowLeft" && start % 9 === 0) next = start;
          if (e.key === "ArrowRight" && start % 9 === 8) next = start;
          if (next < 0 || next > 80) next = start;
          return next;
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [gameId, paused, finished, handleNumber, board, puzzle, notesMode, history]);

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
    if (board) pushHistory(board, notes);
    setBoard([...puzzle]);
    setNotes({});
    setWrongCells(new Set());
    setSelected(null);
    setConfirmReset(false);
  };

  const togglePause = () => {
    if (finished) return;
    const next = !paused;
    setPaused(next);
    // Save immediately when pausing, so "come back later" is safe even if the
    // tab gets closed before the next autosave tick.
    if (next && gameId && board) {
      void api.put(`/games/${gameId}/state`, { boardState: board, notesState: notes, mistakes, hintsUsed, elapsedSeconds: seconds });
    }
  };

  if (!gameId || !puzzle || !board) {
    return (
      <Box sx={{ p: { xs: 2.5, sm: 3 }, maxWidth: 480, mx: "auto" }}>
        <Typography variant="h5" fontWeight={700} gutterBottom>
          Individual play
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>
          Choose a difficulty to start or resume a game.
        </Typography>
        <ToggleButtonGroup
          exclusive
          value={difficulty}
          onChange={(_e, v) => v && setDifficulty(v)}
          fullWidth
          sx={{ mb: 3 }}
        >
          <ToggleButton value="easy" sx={{ py: 1.5 }}>Easy</ToggleButton>
          <ToggleButton value="medium" sx={{ py: 1.5 }}>Medium</ToggleButton>
          <ToggleButton value="tough" sx={{ py: 1.5 }}>Tough</ToggleButton>
        </ToggleButtonGroup>
        {(() => {
          const savedHere = saved.find((x) => x.difficulty === difficulty);
          return savedHere ? (
            <Paper sx={{ p: 2, mb: 2 }} elevation={0}>
              <Typography variant="body2" fontWeight={600} gutterBottom>
                You have a saved {difficulty} puzzle
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1.5 }}>
                {savedHere.filled} of {savedHere.totalBlanks} squares filled.
              </Typography>
              <Stack direction="row" spacing={1}>
                <Button variant="contained" onClick={() => startGame(difficulty)} sx={{ flexGrow: 1 }}>
                  Resume
                </Button>
                <Button variant="outlined" onClick={() => setConfirmFresh(difficulty)}>
                  New puzzle
                </Button>
              </Stack>
            </Paper>
          ) : (
            <Button
              variant="contained"
              fullWidth
              size="large"
              onClick={() => startGame(difficulty)}
              sx={{ py: 1.25 }}
            >
              Start game
            </Button>
          );
        })()}

        {/* Discarding a part-solved puzzle is destructive, so it asks first. */}
        <Dialog open={!!confirmFresh} onClose={() => setConfirmFresh(null)} maxWidth="xs" fullWidth>
          <DialogTitle>Start a new puzzle?</DialogTitle>
          <DialogContent>
            <Typography variant="body2">
              Your saved {confirmFresh} puzzle will be recorded in your history as a
              give-up and you'll get a fresh one. It won't count as a win, and coins
              you've already earned are not affected.
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setConfirmFresh(null)}>Keep it</Button>
            <Button
              variant="contained"
              color="error"
              onClick={async () => {
                if (!confirmFresh) return;
                const s = saved.find((x) => x.difficulty === confirmFresh);
                // Record the abandoned attempt rather than erasing it silently.
                if (s) {
                  try {
                    await api.post(`/games/${s.game_id}/give-up`, { timeSeconds: 0 });
                  } catch {
                    /* fall through — starting fresh still retires the old game */
                  }
                }
                void startGame(confirmFresh, true);
              }}
            >
              Give up &amp; start new
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    );
  }

  const coin = DIFFICULTY_COIN[difficulty];

  return (
    <Box sx={{ p: { xs: 1.5, sm: 2 }, pb: { xs: 10, sm: 2 }, display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
      <Paper sx={{ px: 2, py: 1, display: "flex", gap: 2, alignItems: "center" }} elevation={0}>
        <Chip label={difficulty} color="primary" size="small" />
        <Typography variant="body2">⏱ {formatTime(seconds)}</Typography>
        <Typography variant="body2">Mistakes: {mistakes}</Typography>
        <Typography variant="body2">Hints: {hintsUsed}</Typography>
        <Tooltip title={paused ? "Resume" : "Pause — come back to this anytime"}>
          <span>
            <IconButton size="small" onClick={togglePause} disabled={finished} aria-label={paused ? "Resume game" : "Pause game"}>
              {paused ? <PlayArrowIcon /> : <PauseIcon />}
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title="Give up and see the solution">
          <span>
            <IconButton size="small" onClick={() => setConfirmGiveUp(true)} disabled={finished} aria-label="Give up and see the solution">
              <FlagOutlinedIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
      </Paper>

      <Box sx={{ position: "relative", width: "min(92vw, 62vh, 560px)" }}>
        <SudokuBoard
          puzzle={puzzle}
          board={board}
          notes={notes}
          selectedIndex={selected}
          onSelect={paused ? () => {} : setSelected}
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
        onHint={handleHint}
        onCheck={() => void handleCheck()}
        onReset={() => setConfirmReset(true)}
        disabled={paused}
      />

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
            starting state. Your timer keeps running, and this can be undone.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmReset(false)}>Cancel</Button>
          <Button variant="contained" color="error" onClick={handleReset}>Clear board</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={confirmGiveUp} onClose={() => setConfirmGiveUp(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Give up on this puzzle?</DialogTitle>
        <DialogContent>
          <Typography variant="body2">
            You'll see the completed solution, and this attempt is saved to your
            history as a give-up. No coins are awarded, and it won't count as a win.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmGiveUp(false)}>Keep trying</Button>
          <Button variant="contained" color="error" onClick={() => void giveUp()}>
            Give up
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={revealedSolution} onClose={() => setRevealedSolution(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Here's the solution</DialogTitle>
        <DialogContent>
          <Typography variant="body2">
            The completed grid is shown behind this. Take a look at where it differed
            from your working, then start a fresh puzzle whenever you're ready.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRevealedSolution(false)}>Study the board</Button>
          <Button
            variant="contained"
            onClick={() => {
              setRevealedSolution(false);
              setGameId(null);
              setPuzzle(null);
              setBoard(null);
            }}
          >
            New puzzle
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={completedDialogOpen}>
        <DialogTitle>Puzzle complete! 🎉</DialogTitle>
        <DialogContent>
          <Typography>
            Finished in {formatTime(seconds)} with {mistakes} mistake(s).
          </Typography>
          {completeResult && (
            <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: 1.5 }}>
              <Box sx={{ width: 18, height: 18, borderRadius: "50%", bgcolor: coin.color }} />
              <Typography fontWeight={700}>
                +1 {coin.label} coin earned
              </Typography>
            </Box>
          )}
          {completeResult && completeResult.giftsUnlocked > 0 && (
            <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: 1.5 }}>
              <CardGiftcardIcon color="primary" />
              <Typography fontWeight={700} color="primary">
                Surprise gift unlocked at 25 gold! 🎁
              </Typography>
            </Box>
          )}
        </DialogContent>
        <DialogActions sx={{ justifyContent: "space-between" }}>
          <ShareButton
            variant="button"
            label="Share"
            title="Sudoku Arena"
            text={`I solved a ${difficulty} Sudoku in ${formatTime(seconds)} with ${mistakes} mistake${
              mistakes === 1 ? "" : "s"
            } on Sudoku Arena 🧩`}
          />
          <Button
            onClick={() => {
              setCompletedDialogOpen(false);
              setGameId(null);
              setPuzzle(null);
              setBoard(null);
            }}
          >
            Back to menu
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
