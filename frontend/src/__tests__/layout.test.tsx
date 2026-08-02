import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const sock = vi.hoisted(() => ({
  handlers: {} as Record<string, Function[]>,
  on: vi.fn(), off: vi.fn(), emit: vi.fn(),
}));
const users = vi.hoisted(() => ({ list: [] as any[] }));
vi.mock("../context/SocketContext", () => ({
  useSocket: () => ({ socket: sock, liveUsers: users.list }),
  SocketProvider: ({ children }: any) => children,
}));
vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "me", display_name: "Me", email: "me@x", avatar_url: null, role: "player", status: "online" } }),
  AuthProvider: ({ children }: any) => children,
}));

import PlayersPanel from "../components/PlayersPanel";
import OpenGamesPanel from "../components/OpenGamesPanel";

beforeEach(() => { users.list = []; });

describe("layout resilience", () => {
  it("PlayersPanel rows allow their text to shrink (no forced page overflow)", () => {
    users.list = [
      { id: "u1", display_name: "Someone With A Very Long Display Name Indeed", email: "a@b.com", avatar_url: null, status: "playing_solo", current_mode: null, last_seen_at: null },
    ];
    const { container } = render(<PlayersPanel />);
    // jsdom does not evaluate emotion's generated stylesheets, so getComputedStyle
    // can't see MUI `sx` rules. Assert against the emitted CSS text instead — that
    // is the thing that actually governs whether a flex row can shrink.
    const css = Array.from(document.querySelectorAll("style"))
      .map((el) => el.textContent ?? "")
      .join("");
    expect(css).toMatch(/min-width:\s*0/);
    expect(screen.getByText(/Someone With A Very Long/)).toBeInTheDocument();
  });

  it("PlayersPanel shows presence status in words, not colour alone", () => {
    users.list = [
      { id: "u1", display_name: "Pat", email: "p@x", avatar_url: null, status: "waiting_for_group", current_mode: null, last_seen_at: null },
    ];
    render(<PlayersPanel />);
    expect(screen.getByText(/Waiting for group/i)).toBeInTheDocument();
  });

  it("OpenGamesPanel renders a joinable in-progress game with full detail", () => {
    render(
      <OpenGamesPanel
        rooms={[{ gameId: "g1", leaderId: "u1", difficulty: "tough", status: "active", memberIds: ["u1"] }]}
        loading={false}
        joiningId={null}
        onJoin={() => {}}
      />
    );
    expect(screen.getByText("Tough")).toBeInTheDocument();
    expect(screen.getByText(/In progress/)).toBeInTheDocument();
    // This detail was previously truncated off the right edge of the screen.
    expect(screen.getByText(/timed from when you join/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /join/i })).toBeInTheDocument();
  });

  it("OpenGamesPanel explains the empty state instead of looking broken", () => {
    render(<OpenGamesPanel rooms={[]} loading={false} joiningId={null} onJoin={() => {}} />);
    expect(screen.getByText(/No games running/i)).toBeInTheDocument();
  });
});
