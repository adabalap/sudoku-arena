import { Board, countSolutions, solve } from "./solver";
import { Difficulty } from "../types";

/**
 * Target number of *removed* (blank) cells per difficulty. Higher = harder.
 * These are widely-used heuristics for clue counts; "tough" leaves fewer clues.
 */
const REMOVAL_TARGETS: Record<Difficulty, number> = {
  easy: 36, // ~45 clues remaining
  medium: 46, // ~35 clues remaining
  tough: 54, // ~27 clues remaining
};

function generateFullSolution(): Board {
  const board: Board = new Array(81).fill(0);
  solve(board, true); // randomized backtracking fill
  return board;
}

function shuffledIndices(): number[] {
  const idx = Array.from({ length: 81 }, (_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx;
}

/**
 * Removes cells one at a time (in random order), only keeping a removal if the
 * resulting puzzle still has exactly one solution. Stops once the target removal
 * count is hit or no more cells can be safely removed.
 */
function carvePuzzle(solution: Board, targetRemovals: number): Board {
  const puzzle = [...solution];
  const order = shuffledIndices();
  let removed = 0;

  for (const index of order) {
    if (removed >= targetRemovals) break;

    const backup = puzzle[index];
    puzzle[index] = 0;

    const solutions = countSolutions(puzzle, 2);
    if (solutions === 1) {
      removed++;
    } else {
      puzzle[index] = backup; // revert, this removal broke uniqueness
    }
  }

  return puzzle;
}

export interface GeneratedPuzzle {
  puzzle: Board;
  solution: Board;
  difficulty: Difficulty;
}

export function generatePuzzle(difficulty: Difficulty): GeneratedPuzzle {
  const solution = generateFullSolution();
  const puzzle = carvePuzzle(solution, REMOVAL_TARGETS[difficulty]);
  return { puzzle, solution, difficulty };
}
