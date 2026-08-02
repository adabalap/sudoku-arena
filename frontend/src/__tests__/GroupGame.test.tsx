import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock("../api/client", () => ({ api: apiMock, ApiError: class extends Error {} }));

// A controllable fake socket so we can drive server events deterministically.
const sock = vi.hoisted(() => {
  const handlers: Record<string, Function[]> = {};
  return {
    handlers,
    on: vi.fn((e: string, h: Function) => { (handlers[e] ??= []).push(h); }),
    off: vi.fn((e: string, h: Function) => { handlers[e] = (handlers[e] ?? []).filter((x) => x !== h); }),
    emit: vi.fn((_e: string, _p?: any, ack?: Function) => { if (typeof ack === "function") ack({ ok: true }); }),
    fire: (e: string, payload: any) => (handlers[e] ?? []).forEach((h) => h(payload)),
  };
});
vi.mock("../context/SocketContext", () => ({
  useSocket: () => ({ socket: sock, liveUsers: [] }),
  SocketProvider: ({ children }: any) => children,
}));
vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "me", display_name: "Me", email: "me@x", avatar_url: null, role: "player", status: "online" } }),
  AuthProvider: ({ children }: any) => children,
}));

import GroupGame from "../pages/GroupGame";
import { PrefsProvider } from "../context/PrefsContext";

const SOLUTION = Array.from({ length: 81 }, (_, i) => ((i % 9) + Math.floor(i / 9) * 3 + Math.floor(i / 27)) % 9 + 1);
const puzzle = SOLUTION.map((v, i) => (i < 6 ? 0 : v));

function renderGroup() {
  return render(<MemoryRouter><PrefsProvider><GroupGame /></PrefsProvider></MemoryRouter>);
}

async function enterGame() {
  renderGroup();
  await act(async () => {
    sock.fire("group:started", { gameId: "g1", puzzle, leaderId: "me", myStartedAt: Date.now() });
  });
  await screen.findByText(/Mistakes:/);
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.keys(sock.handlers).forEach((k) => delete sock.handlers[k]);
  apiMock.get.mockResolvedValue({});
  apiMock.post.mockResolvedValue({ wrong: [] });
});

describe("Group game", () => {
  it("all action controls are present and reachable", async () => {
    await enterGame();
    // These were previously wired to empty functions or missing entirely.
    for (const name of [/notes/i, /undo/i, /check/i, /reset/i, /hint/i]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: /pause game/i })).toBeInTheDocument();
  });

  it("Undo actually reverts a move (it used to be a no-op)", async () => {
    await enterGame();
    const cells = document.querySelectorAll('[role="gridcell"]');
    await userEvent.click(cells[0] as HTMLElement);
    await userEvent.click(screen.getByRole("button", { name: "Enter 7" }));
    await waitFor(() => expect(cells[0]).toHaveTextContent("7"));

    await userEvent.click(screen.getByRole("button", { name: /undo/i }));
    await waitFor(() => expect(cells[0]).not.toHaveTextContent("7"));
  });

  it("Hint calls the server and increments the counter (it used to be a no-op)", async () => {
    apiMock.post.mockResolvedValue({ cellIndex: 0, value: SOLUTION[0] });
    await enterGame();
    const cells = document.querySelectorAll('[role="gridcell"]');
    await userEvent.click(cells[0] as HTMLElement);
    await userEvent.click(screen.getByRole("button", { name: /hint/i }));

    await waitFor(() => {
      expect(apiMock.post).toHaveBeenCalledWith(expect.stringContaining("/hint"), { cellIndex: 0 });
      expect(screen.getByText(/Hints:\s*1/)).toBeInTheDocument();
    });
  });

  it("Check highlights wrong cells reported by the server", async () => {
    apiMock.post.mockResolvedValue({ wrong: [1, 2] });
    await enterGame();
    await userEvent.click(screen.getByRole("button", { name: /check/i }));
    await waitFor(() => {
      expect(apiMock.post).toHaveBeenCalledWith(expect.stringContaining("/check"), expect.any(Object));
    });
    expect(await screen.findByText(/2 incorrect cells/i)).toBeInTheDocument();
  });

  it("Reset clears the grid but keeps the clock", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await enterGame();
      const cells = document.querySelectorAll('[role="gridcell"]');
      await userEvent.click(cells[0] as HTMLElement);
      await userEvent.click(screen.getByRole("button", { name: "Enter 7" }));
      for (let i = 0; i < 4; i++) await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      const clock = screen.getByText(/⏱/).textContent;

      await userEvent.click(screen.getByRole("button", { name: /reset/i }));
      await userEvent.click(await screen.findByRole("button", { name: /clear board/i }));

      await waitFor(() => expect(cells[0]).not.toHaveTextContent("7"));
      expect(screen.getByText(/⏱/).textContent).toBe(clock);
    } finally { vi.useRealTimers(); }
  });

  it("ignores a finish event belonging to a DIFFERENT game", async () => {
    // The eviction bug: an old game finishing used to wipe the game in progress.
    await enterGame();
    await act(async () => {
      sock.fire("group:finished", { gameId: "some-other-game", standings: [] });
    });
    // Still in the current game.
    expect(screen.getByText(/Mistakes:/)).toBeInTheDocument();
  });

  it("periodically persists progress even without a move", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await enterGame();
      sock.emit.mockClear();
      for (let i = 0; i < 31; i++) {
        await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      }
      const progressCalls = sock.emit.mock.calls.filter((c) => c[0] === "group:progress");
      expect(progressCalls.length).toBeGreaterThan(0);
    } finally { vi.useRealTimers(); }
  });
});
