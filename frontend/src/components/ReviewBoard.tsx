import { Box } from "@mui/material";
import { useTheme } from "@mui/material/styles";

/**
 * A small, non-interactive rendering of a finished board, for review.
 * Distinguishes the puzzle's original givens from the values the player entered,
 * and can optionally flag any cell that ended up different from the solution.
 */
export default function ReviewBoard({
  puzzle,
  board,
  solution,
  size = 300,
}: {
  puzzle: number[];
  board: number[];
  solution?: number[];
  size?: number;
}) {
  const theme = useTheme();
  const frame = theme.palette.mode === "light" ? "#5B5670" : "#8E87A3";

  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: "repeat(9, 1fr)",
        width: "100%",
        maxWidth: size,
        aspectRatio: "1 / 1",
        border: `1.5px solid ${frame}`,
        borderRadius: 1.5,
        overflow: "hidden",
        mx: "auto",
      }}
      role="img"
      aria-label="Completed Sudoku board"
    >
      {puzzle.map((given, i) => {
        const row = Math.floor(i / 9);
        const col = i % 9;
        const value = board[i] ?? given;
        const isGiven = given !== 0;
        const isWrong = solution ? value !== solution[i] : false;

        return (
          <Box
            key={i}
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              aspectRatio: "1 / 1",
              fontSize: `clamp(8px, ${size / 40}px, 14px)`,
              fontWeight: isGiven ? 700 : 500,
              color: isWrong
                ? theme.palette.error.main
                : isGiven
                ? theme.palette.text.primary
                : theme.palette.primary.main,
              bgcolor: isWrong
                ? theme.palette.error.main + "1F"
                : isGiven
                ? theme.palette.mode === "light"
                  ? "#00000008"
                  : "#FFFFFF0A"
                : "transparent",
              borderRight: `${(col + 1) % 3 === 0 && col !== 8 ? 1.5 : 0.5}px solid ${
                (col + 1) % 3 === 0 && col !== 8 ? frame : theme.palette.divider
              }`,
              borderBottom: `${(row + 1) % 3 === 0 && row !== 8 ? 1.5 : 0.5}px solid ${
                (row + 1) % 3 === 0 && row !== 8 ? frame : theme.palette.divider
              }`,
            }}
          >
            {value !== 0 ? value : ""}
          </Box>
        );
      })}
    </Box>
  );
}
