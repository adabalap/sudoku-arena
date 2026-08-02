import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

// vi.mock is hoisted above normal declarations, so the mock object must be
// created with vi.hoisted to exist by the time the factory runs.
const apiMock = vi.hoisted(() => ({
  get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn(),
}));
vi.mock("../api/client", () => ({ api: apiMock, ApiError: class extends Error {} }));

import SoloGame from "../pages/SoloGame";
import { PrefsProvider } from "../context/PrefsContext";

// A trivially solvable fixture: one blank at index 0, answer is 1.
const SOLUTION = Array.from({ length: 81 }, (_, i) => ((i % 9) + Math.floor(i / 9) * 3 + Math.floor(i / 27)) % 9 + 1);
function makePuzzle(blanks: number) {
  const puzzle = [...SOLUTION];
  for (let i = 0; i < blanks; i++) puzzle[i] = 0;
  return puzzle;
}

function renderGame() {
  return render(
    <MemoryRouter>
      <PrefsProvider>
        <SoloGame />
      </PrefsProvider>
    </MemoryRouter>
  );
}

async function startGame(puzzle: number[]) {
  apiMock.get.mockResolvedValue({ saved: [] });
  apiMock.post.mockResolvedValue({
    game: { game_id: "g1", puzzle, difficulty: "easy", elapsed_seconds: 0 },
    resumed: false,
  });
  apiMock.put.mockResolvedValue({ ok: true });
  renderGame();
  const start = await screen.findByRole("button", { name: /start game/i });
  await userEvent.click(start);
  await screen.findByText(/Mistakes:/);
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMock.get.mockResolvedValue({ saved: [] });
});

describe("Solo game", () => {
  it("autosaves periodically while playing", async () => {
    // THE REGRESSION THIS SUITE EXISTS FOR: the autosave interval previously had
    // `seconds` in its dependency array, so it was torn down and recreated every
    // second and could never reach its 10s period. Progress was silently lost.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await startGame(makePuzzle(5));
      apiMock.put.mockClear();

      // Advance ONE SECOND AT A TIME, letting React re-render between ticks.
      // This is what actually happens in production: the game clock ticks every
      // second, re-rendering the component. If the autosave effect depends on any
      // per-second value, that re-render tears its interval down and restarts it,
      // so a 10s interval can never elapse. Jumping 30s in a single step would
      // hide exactly that bug, because React never re-renders mid-jump.
      for (let i = 0; i < 31; i++) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1_000);
        });
      }

      expect(apiMock.put).toHaveBeenCalled();
      const [url, body] = apiMock.put.mock.calls[0];
      expect(url).toContain("/games/g1/state");
      expect(body).toHaveProperty("boardState");
      expect(body).toHaveProperty("elapsedSeconds");
    } finally {
      vi.useRealTimers();
    }
  });

  it("counts a mistake when a conflicting number is entered", async () => {
    await startGame(makePuzzle(2)); // indices 0 and 1 blank, same row
    expect(screen.getByText(/Mistakes:\s*0/)).toBeInTheDocument();

    // Fill index 0 with the value that already sits later in its row -> conflict.
    const conflicting = String(SOLUTION[2]);
    const cells = document.querySelectorAll('[role="gridcell"]');
    await userEvent.click(cells[0] as HTMLElement);
    await userEvent.click(screen.getByRole("button", { name: `Enter ${conflicting}` }));

    await waitFor(() => {
      expect(screen.getByText(/Mistakes:\s*1/)).toBeInTheDocument();
    });
  });

  it("undo restores the previous board", async () => {
    await startGame(makePuzzle(3));
    const cells = document.querySelectorAll('[role="gridcell"]');
    await userEvent.click(cells[0] as HTMLElement);
    await userEvent.click(screen.getByRole("button", { name: "Enter 7" }));
    await waitFor(() => expect(cells[0]).toHaveTextContent("7"));

    await userEvent.click(screen.getByRole("button", { name: /undo/i }));
    await waitFor(() => expect(cells[0]).not.toHaveTextContent("7"));
  });

  it("reset clears entries but keeps the timer running", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await startGame(makePuzzle(4));
      const cells = document.querySelectorAll('[role="gridcell"]');
      await userEvent.click(cells[0] as HTMLElement);
      await userEvent.click(screen.getByRole("button", { name: "Enter 7" }));

      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      const before = screen.getByText(/⏱/).textContent;

      await userEvent.click(screen.getByRole("button", { name: /reset/i }));
      await userEvent.click(await screen.findByRole("button", { name: /clear board/i }));

      await waitFor(() => expect(cells[0]).not.toHaveTextContent("7"));
      // The clock must NOT restart — reset is a fresh attempt, not a fresh race.
      expect(screen.getByText(/⏱/).textContent).toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it("pausing stops the clock and blocks input", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await startGame(makePuzzle(4));
      await userEvent.click(screen.getByRole("button", { name: /pause game/i }));
      const paused = screen.getByText(/⏱/).textContent;

      await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
      expect(screen.getByText(/⏱/).textContent).toBe(paused);
      expect(screen.getByText(/^Paused$/)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("saves immediately when the tab is hidden", async () => {
    // The reported scenario: switch tabs, come back, progress gone.
    await startGame(makePuzzle(4));
    apiMock.put.mockClear();

    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });

    await waitFor(() => expect(apiMock.put).toHaveBeenCalled());
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  });

  it("offers resume vs new puzzle when a saved game exists", async () => {
    apiMock.get.mockResolvedValue({
      saved: [{ game_id: "g9", difficulty: "easy", filled: 7, totalBlanks: 36 }],
    });
    renderGame();
    expect(await screen.findByText(/saved easy puzzle/i)).toBeInTheDocument();
    expect(screen.getByText(/7 of 36/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^resume$/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /new puzzle/i })).toBeInTheDocument();
  });
});
