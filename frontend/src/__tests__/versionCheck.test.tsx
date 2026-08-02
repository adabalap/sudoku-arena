import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, act, waitFor } from "@testing-library/react";

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock("../api/client", () => ({ api: apiMock, ApiError: class extends Error {} }));
const swMock = vi.hoisted(() => ({ checkForUpdate: vi.fn() }));
vi.mock("../pwa/registerSW", () => ({
  checkForUpdate: swMock.checkForUpdate,
  initServiceWorker: vi.fn(),
  applyUpdateNow: vi.fn(),
  forceRefresh: vi.fn(),
}));

import { useVersionCheck } from "../hooks/useVersionCheck";
import { FRONTEND_VERSION } from "../version";

function Probe() {
  const v = useVersionCheck(true);
  return <span data-testid="stale">{String(v.stale)}</span>;
}

beforeEach(() => {
  vi.clearAllMocks();
  swMock.checkForUpdate.mockResolvedValue(false);
});

describe("version check", () => {
  it("is not stale when the server reports the same build", async () => {
    apiMock.get.mockResolvedValue({ version: FRONTEND_VERSION });
    render(<Probe />);
    await waitFor(() => expect(screen.getByTestId("stale")).toHaveTextContent("false"));
  });

  it("does NOT nag on a single mismatch with no waiting service worker", async () => {
    // The reported complaint: a user on the latest build kept being told to update.
    // A brief post-deploy mismatch, or separately-deployed front/back ends, must
    // not produce a prompt when reloading would change nothing.
    apiMock.get.mockResolvedValue({ version: "some-other-build" });
    swMock.checkForUpdate.mockResolvedValue(false);
    render(<Probe />);
    await waitFor(() => expect(apiMock.get).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByTestId("stale")).toHaveTextContent("false");
  });

  it("DOES report stale when the service worker has a newer version waiting", async () => {
    apiMock.get.mockResolvedValue({ version: "newer-build" });
    swMock.checkForUpdate.mockResolvedValue(true);
    render(<Probe />);
    await waitFor(() => expect(screen.getByTestId("stale")).toHaveTextContent("true"));
  });

  it("never nags when the version check itself fails", async () => {
    apiMock.get.mockRejectedValue(new Error("offline"));
    render(<Probe />);
    await waitFor(() => expect(apiMock.get).toHaveBeenCalled());
    expect(screen.getByTestId("stale")).toHaveTextContent("false");
  });
});
