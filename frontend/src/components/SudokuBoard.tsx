import { Box } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import { usePrefs } from "../context/PrefsContext";
import { Board, NotesState, peersOf, findConflicts, rowOf, colOf } from "../sudoku/engine";

interface Props {
  puzzle: Board; // 0 = blank, non-zero = fixed clue
  board: Board; // current working board (fixed cells mirror puzzle)
  notes: NotesState;
  selectedIndex: number | null;
  onSelect: (index: number) => void;
  /** Cells the server confirmed are wrong, from the Check action. */
  wrongCells?: Set<number>;
}

export default function SudokuBoard({
  puzzle,
  board,
  notes,
  selectedIndex,
  onSelect,
  wrongCells,
}: Props) {
  const theme = useTheme();
  const { glyphFactor, squareCorners } = usePrefs();
  const conflicts = findConflicts(board);
  const selectedValue = selectedIndex !== null ? board[selectedIndex] : 0;
  const peerSet =
    selectedIndex !== null ? new Set(peersOf(selectedIndex)) : new Set<number>();

  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: "repeat(9, 1fr)",
        gridTemplateRows: "repeat(9, 1fr)",
        width: "min(92vw, 62vh, 560px)",
        height: "min(92vw, 62vh, 560px)",
        aspectRatio: "1 / 1",
        border: `2px solid ${theme.palette.mode === "light" ? "#5B5670" : "#8E87A3"}`,
        borderRadius: squareCorners ? 0.5 : 2,
        overflow: "hidden",
        touchAction: "manipulation",
        userSelect: "none",
      }}
      role="grid"
      aria-label="Sudoku board"
    >
      {board.map((value, index) => {
        const row = rowOf(index);
        const col = colOf(index);
        const isFixed = puzzle[index] !== 0;
        const isSelected = index === selectedIndex;
        const isPeer = peerSet.has(index);
        const isSameValue = value !== 0 && value === selectedValue && !isSelected;
        const isConflict = conflicts.has(index) || !!wrongCells?.has(index);

        let bgColor = theme.palette.background.paper;
        if (isConflict) bgColor = theme.palette.error.main + (theme.palette.mode === "light" ? "22" : "33");
        else if (isSelected) bgColor = theme.palette.primary.main + "3D";
        else if (isSameValue) bgColor = theme.palette.primary.main + "24";
        else if (isPeer) bgColor = theme.palette.mode === "light" ? "#00000009" : "#FFFFFF0D";

        return (
          <Box
            key={index}
            onClick={() => onSelect(index)}
            role="gridcell"
            aria-selected={isSelected}
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              position: "relative",
              cursor: "pointer",
              bgcolor: bgColor,
              borderRight: `1px solid ${theme.palette.divider}`,
              borderBottom: `1px solid ${theme.palette.divider}`,
              borderRightWidth: (col + 1) % 3 === 0 ? 2 : 1,
              borderBottomWidth: (row + 1) % 3 === 0 ? 2 : 1,
              borderRightColor:
                (col + 1) % 3 === 0
                  ? theme.palette.mode === "light" ? "#5B5670" : "#8E87A3"
                  : theme.palette.divider,
              borderBottomColor:
                (row + 1) % 3 === 0
                  ? theme.palette.mode === "light" ? "#5B5670" : "#8E87A3"
                  : theme.palette.divider,
              transition: "background-color 120ms ease",
              ...(isSelected && {
                boxShadow: `inset 0 0 0 2px ${theme.palette.primary.main}`,
                zIndex: 1,
              }),
            }}
          >
            {value !== 0 ? (
              <Box
                component="span"
                sx={{
                  fontSize: `clamp(${17 * glyphFactor}px, ${4 * glyphFactor}vw, ${28 * glyphFactor}px)`,
                  fontWeight: isFixed ? 700 : 500,
                  lineHeight: 1,
                  color: isConflict
                    ? theme.palette.error.main
                    : isFixed
                    ? theme.palette.text.primary
                    : theme.palette.primary.main,
                }}
              >
                {value}
              </Box>
            ) : notes[index]?.length ? (
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: "repeat(3, 1fr)",
                  width: "80%",
                  height: "80%",
                }}
              >
                {Array.from({ length: 9 }, (_, n) => n + 1).map((n) => (
                  <Box
                    key={n}
                    sx={{
                      fontSize: `clamp(${8 * glyphFactor}px, ${1.6 * glyphFactor}vw, ${11 * glyphFactor}px)`,
                      color: theme.palette.text.secondary,
                      fontWeight: 500,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    {notes[index].includes(n) ? n : ""}
                  </Box>
                ))}
              </Box>
            ) : null}
          </Box>
        );
      })}
    </Box>
  );
}
