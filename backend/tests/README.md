# Tests

Run against a compiled build — they exercise `dist/`, not the TypeScript sources.

```bash
npm ci --include=dev
npm run build
npm test
```

Each file creates its own scratch database under `backend/data/test-*.db`, removes
it first, and starts a server on its own port — so the suite is order-independent,
repeatable, and never touches a real deployment.

| File | Covers |
| --- | --- |
| `engine.test.js` | Generator and solver: unique solutions, legal grids, correct rejection of self-contradictory boards. The foundation — if this fails, nothing else matters. |
| `regression.test.js` | End-to-end: solo lifecycle, coin economy and conversion, group play (late join, time-based ranking), leaderboard integrity, give-up, auth, solo/group isolation. |
| `check.test.js` | The Check action: correctness, and that it returns only cell indices so it can't be abused as a solver. |
| `timer.test.js` | Timer semantics across app restart, stale saves, long pauses, and both under- and over-reported times. |
| `persistence.test.js` | Solo and group state surviving a player leaving and returning: board, mistakes, hints, pencil marks and the clock. |
| `group-parity.test.js` | Hint, check and reset working for group participants, hints counted per-player and carried into results, outsiders blocked. |
| `counters.test.js` | Mistakes and hints are monotonic: a stale autosave can't erase a hint, and a client can't talk either counter down. |
| `concurrency.test.js` | Three players at once: board/mistake/clock isolation, simultaneous completion, no double-award, join and end-game races, solo cross-write blocked. |
| `admin.test.js` | Admin CRUD plus the lockout guards (can't demote yourself, can't delete the last admin). |

## Regressions these were written to catch

Each of these was a real bug found by writing the test, not by reading the code:

- Completing a game twice paid coins twice (unbounded coin minting).
- The solver "solved" boards that already contained a contradiction.
- Resuming a solo game reset the timer to zero, handing out fake best times.
- Unfinished solo games leaked into the group lobby as joinable rooms.
- Autosave never fired: the interval depended on `seconds`, so it was destroyed and
  recreated every second and could never reach its 10s period. Solo progress was
  silently lost whenever a player switched away without pausing.
- Group play's Undo and Hint buttons were wired to empty functions — they rendered
  and did nothing at all. Check and Reset were absent entirely.
- `/hint` incremented the count server-side, but the next autosave overwrote it
  with the client's value — an in-flight save silently erased a hint just taken.
- Undo restored the grid but not pencil marks, stranding notes on an earlier board.
- Group play never persisted pencil marks, and only saved on a move — so thinking
  without moving under-counted your time.
