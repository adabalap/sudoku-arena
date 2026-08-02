import React, { createContext, useContext, useEffect, useMemo, useState } from "react";

export type NumberScale = "small" | "medium" | "large" | "xl";

interface Prefs {
  numberScale: NumberScale;
  setNumberScale: (s: NumberScale) => void;
  /** Multiplier applied to board glyph sizes only — never to cell geometry. */
  glyphFactor: number;
  squareCorners: boolean;
  setSquareCorners: (v: boolean) => void;
}

// Capped at 1.34: beyond that a digit starts crowding the cell borders at the
// smallest board size, which reads as broken rather than "large".
const FACTORS: Record<NumberScale, number> = {
  small: 0.88,
  medium: 1,
  large: 1.16,
  xl: 1.34,
};

const PrefsContext = createContext<Prefs | undefined>(undefined);
const STORAGE_KEY = "sudoku-arena-prefs";

/**
 * Display preferences, persisted per-device.
 *
 * Deliberately scoped: `numberScale` multiplies only the FONT SIZE of digits and
 * pencil marks. The 9x9 cell geometry stays driven by the board's own responsive
 * sizing, so a larger number can never push the grid out of shape or off-screen —
 * the cap on `large` is chosen to stay comfortably inside the smallest cell.
 */
export function PrefsProvider({ children }: { children: React.ReactNode }) {
  const [numberScale, setNumberScale] = useState<NumberScale>("medium");
  const [squareCorners, setSquareCorners] = useState(false);

  // Read once on mount. In-memory only if storage is unavailable (private mode).
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<{ numberScale: NumberScale; squareCorners: boolean }>;
      if (parsed.numberScale && parsed.numberScale in FACTORS) setNumberScale(parsed.numberScale);
      if (typeof parsed.squareCorners === "boolean") setSquareCorners(parsed.squareCorners);
    } catch {
      /* corrupt or unavailable storage — fall back to defaults */
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ numberScale, squareCorners }));
    } catch {
      /* ignore write failures */
    }
  }, [numberScale, squareCorners]);

  const value = useMemo(
    () => ({
      numberScale,
      setNumberScale,
      glyphFactor: FACTORS[numberScale],
      squareCorners,
      setSquareCorners,
    }),
    [numberScale, squareCorners]
  );

  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>;
}

export function usePrefs(): Prefs {
  const ctx = useContext(PrefsContext);
  // Safe default so the board still renders if used outside the provider.
  return (
    ctx ?? {
      numberScale: "medium",
      setNumberScale: () => {},
      glyphFactor: 1,
      squareCorners: false,
      setSquareCorners: () => {},
    }
  );
}
