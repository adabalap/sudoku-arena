import { describe, it, expect } from "vitest";
import { peersOf, conflictsAt, findConflicts, isComplete, cellsFilledCount, formatTime, rowOf, colOf, boxOf } from "../sudoku/engine";

describe("board geometry", () => {
  it("maps indices to row/column/box", () => {
    expect(rowOf(0)).toBe(0); expect(colOf(0)).toBe(0); expect(boxOf(0)).toBe(0);
    expect(rowOf(80)).toBe(8); expect(colOf(80)).toBe(8); expect(boxOf(80)).toBe(8);
    expect(boxOf(40)).toBe(4); // centre cell, centre box
  });

  it("peers are exactly the 20 cells sharing a row, column or box", () => {
    const peers = peersOf(40);
    expect(peers).toHaveLength(20);
    expect(peers).not.toContain(40);          // never itself
    expect(peers).toContain(36);              // same row
    expect(peers).toContain(4);               // same column
    expect(peers).toContain(30);              // same box
    expect(new Set(peers).size).toBe(20);     // no duplicates across the three groups
  });
});

describe("conflict detection", () => {
  it("flags a value already present in the row", () => {
    const b = new Array(81).fill(0); b[1] = 5;
    expect(conflictsAt(b, 0, 5)).toBe(true);
    expect(conflictsAt(b, 0, 6)).toBe(false);
  });
  it("flags column and box duplicates too", () => {
    const b = new Array(81).fill(0);
    b[9] = 3;  expect(conflictsAt(b, 0, 3)).toBe(true);   // column
    const c = new Array(81).fill(0);
    c[10] = 4; expect(conflictsAt(c, 0, 4)).toBe(true);   // box
  });
  it("an empty value never conflicts", () => {
    const b = new Array(81).fill(0); b[1] = 5;
    expect(conflictsAt(b, 0, 0)).toBe(false);
  });
  it("findConflicts reports BOTH offending cells", () => {
    const b = new Array(81).fill(0); b[0] = 7; b[1] = 7;
    const c = findConflicts(b);
    expect(c.has(0)).toBe(true);
    expect(c.has(1)).toBe(true);
    expect(c.size).toBe(2);
  });
});

describe("completion", () => {
  it("a full but conflicting board is NOT complete", () => {
    const b = new Array(81).fill(1); // every cell 1 — full, but invalid
    expect(cellsFilledCount(b)).toBe(81);
    expect(isComplete(b)).toBe(false);
  });
  it("a board with a blank is not complete", () => {
    const b = new Array(81).fill(0);
    expect(isComplete(b)).toBe(false);
  });
});

describe("time formatting", () => {
  it("pads to mm:ss and handles long games", () => {
    expect(formatTime(0)).toBe("00:00");
    expect(formatTime(9)).toBe("00:09");
    expect(formatTime(61)).toBe("01:01");
    expect(formatTime(3599)).toBe("59:59");
    expect(formatTime(3600)).toBe("60:00");
  });
});
