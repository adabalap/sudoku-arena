import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import { PrefsProvider, usePrefs } from "../context/PrefsContext";

function Probe() {
  const { numberScale, setNumberScale, glyphFactor, squareCorners, setSquareCorners } = usePrefs();
  return (
    <div>
      <span data-testid="scale">{numberScale}</span>
      <span data-testid="factor">{glyphFactor}</span>
      <span data-testid="corners">{String(squareCorners)}</span>
      <button onClick={() => setNumberScale("xl")}>xl</button>
      <button onClick={() => setSquareCorners(true)}>square</button>
    </div>
  );
}

describe("display preferences", () => {
  beforeEach(() => window.localStorage.clear());

  it("defaults to medium scale and rounded corners", () => {
    render(<PrefsProvider><Probe /></PrefsProvider>);
    expect(screen.getByTestId("scale")).toHaveTextContent("medium");
    expect(screen.getByTestId("factor")).toHaveTextContent("1");
    expect(screen.getByTestId("corners")).toHaveTextContent("false");
  });

  it("XL stays within a safe glyph ratio so the grid cannot distort", () => {
    render(<PrefsProvider><Probe /></PrefsProvider>);
    act(() => { screen.getByText("xl").click(); });
    const factor = Number(screen.getByTestId("factor").textContent);
    expect(factor).toBeGreaterThan(1);
    // Above ~1.4 a digit starts colliding with the cell border on a 320px phone.
    expect(factor).toBeLessThanOrEqual(1.4);
  });

  it("persists choices across a remount", () => {
    const { unmount } = render(<PrefsProvider><Probe /></PrefsProvider>);
    act(() => { screen.getByText("xl").click(); screen.getByText("square").click(); });
    unmount();
    render(<PrefsProvider><Probe /></PrefsProvider>);
    expect(screen.getByTestId("scale")).toHaveTextContent("xl");
    expect(screen.getByTestId("corners")).toHaveTextContent("true");
  });

  it("ignores corrupt stored preferences instead of crashing", () => {
    window.localStorage.setItem("sudoku-arena-prefs", "{not json");
    render(<PrefsProvider><Probe /></PrefsProvider>);
    expect(screen.getByTestId("scale")).toHaveTextContent("medium");
  });
});
