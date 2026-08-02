/**
 * Sudoku solver utilities.
 * Board representation: flat array of 81 numbers, 0 = empty, row-major order
 * (index = row * 9 + col).
 */

export type Board = number[];

function findEmptyCell(board: Board): number {
  for (let i = 0; i < 81; i++) {
    if (board[i] === 0) return i;
  }
  return -1;
}

export function isValidPlacement(
  board: Board,
  index: number,
  value: number
): boolean {
  const row = Math.floor(index / 9);
  const col = index % 9;
  const boxRow = Math.floor(row / 3) * 3;
  const boxCol = Math.floor(col / 3) * 3;

  for (let c = 0; c < 9; c++) {
    if (board[row * 9 + c] === value) return false;
  }
  for (let r = 0; r < 9; r++) {
    if (board[r * 9 + col] === value) return false;
  }
  for (let r = boxRow; r < boxRow + 3; r++) {
    for (let c = boxCol; c < boxCol + 3; c++) {
      if (board[r * 9 + c] === value) return false;
    }
  }
  return true;
}

/**
 * True if the already-filled cells are mutually consistent (no repeated value in
 * any row, column or box).
 *
 * This matters because `isValidPlacement` only vets the value being placed — it
 * says nothing about cells that were already on the board. Without this check a
 * board that arrives self-contradictory (e.g. two 7s in one row) can still be
 * "solved": the solver simply fills the remaining blanks around the contradiction
 * and reports success, because a full board with no empty cells looks complete.
 */
export function isBoardConsistent(board: Board): boolean {
  for (let i = 0; i < 81; i++) {
    const value = board[i];
    if (value === 0) continue;
    const withoutThisCell = [...board];
    withoutThisCell[i] = 0;
    if (!isValidPlacement(withoutThisCell, i, value)) return false;
  }
  return true;
}

/**
 * Solves in place using randomized order (useful for puzzle generation) or
 * ascending order (useful for deterministic solving/validation).
 * Returns true if solved.
 */
export function solve(board: Board, randomize = false): boolean {
  // Reject a board that is already self-contradictory, rather than filling in
  // around the contradiction and reporting a bogus success.
  if (!isBoardConsistent(board)) return false;
  return solveInternal(board, randomize);
}

function solveInternal(board: Board, randomize: boolean): boolean {
  const emptyIndex = findEmptyCell(board);
  if (emptyIndex === -1) return true;

  const candidates = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  if (randomize) {
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
  }

  for (const value of candidates) {
    if (isValidPlacement(board, emptyIndex, value)) {
      board[emptyIndex] = value;
      if (solveInternal(board, randomize)) return true;
      board[emptyIndex] = 0;
    }
  }
  return false;
}

/**
 * Counts solutions up to `limit` (default 2), stopping early once the limit is
 * reached. Used to verify a puzzle has a unique solution during generation.
 */
export function countSolutions(board: Board, limit = 2): number {
  // Same guard as solve(): an inconsistent board has zero solutions, however
  // many ways there are to fill its remaining blanks.
  if (!isBoardConsistent(board)) return 0;

  let count = 0;

  function backtrack(b: Board): void {
    if (count >= limit) return;
    const emptyIndex = findEmptyCell(b);
    if (emptyIndex === -1) {
      count++;
      return;
    }
    for (let value = 1; value <= 9; value++) {
      if (count >= limit) return;
      if (isValidPlacement(b, emptyIndex, value)) {
        b[emptyIndex] = value;
        backtrack(b);
        b[emptyIndex] = 0;
      }
    }
  }

  backtrack([...board]);
  return count;
}

export function isBoardComplete(board: Board): boolean {
  return board.every((v) => v !== 0);
}

export function boardMatchesSolution(board: Board, solution: Board): boolean {
  return board.every((v, i) => v === solution[i]);
}
