export type Board = number[]; // length 81, 0 = blank
export type NotesState = Record<number, number[]>; // cellIndex -> pencil marks

export function rowOf(index: number): number {
  return Math.floor(index / 9);
}
export function colOf(index: number): number {
  return index % 9;
}
export function boxOf(index: number): number {
  return Math.floor(rowOf(index) / 3) * 3 + Math.floor(colOf(index) / 3);
}

/** Indices sharing the same row, column, or 3x3 box as `index` (excludes itself). */
export function peersOf(index: number): number[] {
  const row = rowOf(index);
  const col = colOf(index);
  const boxRow = Math.floor(row / 3) * 3;
  const boxCol = Math.floor(col / 3) * 3;
  const peers = new Set<number>();

  for (let c = 0; c < 9; c++) if (c !== col) peers.add(row * 9 + c);
  for (let r = 0; r < 9; r++) if (r !== row) peers.add(r * 9 + col);
  for (let r = boxRow; r < boxRow + 3; r++) {
    for (let c = boxCol; c < boxCol + 3; c++) {
      const i = r * 9 + c;
      if (i !== index) peers.add(i);
    }
  }
  return Array.from(peers);
}

/** True if placing `value` at `index` conflicts with an existing peer value. */
export function conflictsAt(board: Board, index: number, value: number): boolean {
  if (value === 0) return false;
  return peersOf(index).some((p) => board[p] === value);
}

/** Returns the set of cell indices currently in conflict (for highlighting mistakes). */
export function findConflicts(board: Board): Set<number> {
  const conflicts = new Set<number>();
  for (let i = 0; i < 81; i++) {
    if (board[i] === 0) continue;
    for (const p of peersOf(i)) {
      if (board[p] === board[i]) {
        conflicts.add(i);
        conflicts.add(p);
      }
    }
  }
  return conflicts;
}

export function isComplete(board: Board): boolean {
  return board.every((v) => v !== 0) && findConflicts(board).size === 0;
}

export function cellsFilledCount(board: Board): number {
  return board.filter((v) => v !== 0).length;
}

export function formatTime(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, "0");
  const s = Math.floor(totalSeconds % 60)
    .toString()
    .padStart(2, "0");
  return `${m}:${s}`;
}
