import { Box, ButtonBase, Typography, Tooltip } from "@mui/material";
import EditIcon from "@mui/icons-material/Edit";
import UndoIcon from "@mui/icons-material/Undo";
import BackspaceOutlinedIcon from "@mui/icons-material/BackspaceOutlined";
import LightbulbIcon from "@mui/icons-material/Lightbulb";
import FactCheckOutlinedIcon from "@mui/icons-material/FactCheckOutlined";
import RestartAltIcon from "@mui/icons-material/RestartAlt";

interface ActionDef {
  key: string;
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  active?: boolean;
  badge?: number;
  tooltip: string;
}

export default function NumberPad({
  notesMode,
  onToggleNotes,
  onNumber,
  onErase,
  onUndo,
  onHint,
  onCheck,
  onReset,
  hintsRemaining,
  disabled,
}: {
  notesMode: boolean;
  onToggleNotes: () => void;
  onNumber: (n: number) => void;
  onErase: () => void;
  onUndo: () => void;
  onHint: () => void;
  onCheck?: () => void;
  onReset?: () => void;
  hintsRemaining?: number;
  disabled?: boolean;
}) {
  const actions: ActionDef[] = [
    {
      key: "notes",
      label: "Notes",
      icon: <EditIcon fontSize="small" />,
      onClick: onToggleNotes,
      active: notesMode,
      tooltip: "Notes / pencil mode",
    },
    { key: "undo", label: "Undo", icon: <UndoIcon fontSize="small" />, onClick: onUndo, tooltip: "Undo last move" },
    ...(onCheck
      ? [{
          key: "check",
          label: "Check",
          icon: <FactCheckOutlinedIcon fontSize="small" />,
          onClick: onCheck,
          tooltip: "Check your entries so far",
        } as ActionDef]
      : []),
    ...(onReset
      ? [{
          key: "reset",
          label: "Reset",
          icon: <RestartAltIcon fontSize="small" />,
          onClick: onReset,
          tooltip: "Clear everything you've entered",
        } as ActionDef]
      : []),
    {
      key: "hint",
      label: hintsRemaining !== undefined ? `Hint ${hintsRemaining}` : "Hint",
      icon: <LightbulbIcon fontSize="small" />,
      onClick: onHint,
      tooltip: "Reveal a hint",
    },
  ];

  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: 1.25,
        alignItems: "center",
        width: "min(92vw, 560px)",
        maxWidth: "100%",
        opacity: disabled ? 0.5 : 1,
        pointerEvents: disabled ? "none" : "auto",
        transition: "opacity 150ms ease",
      }}
    >
      {/* Numbers 1-9 plus erase, in one fluid row that can never overflow the
          viewport. Erase lives here rather than in the action bar because it's
          part of entering a value, not a separate mode. */}
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(10, 1fr)", gap: { xs: 0.4, sm: 0.6 }, width: "100%" }}>
        {Array.from({ length: 9 }, (_, i) => i + 1).map((n) => (
          <ButtonBase
            key={n}
            onClick={() => onNumber(n)}
            disabled={disabled}
            aria-label={`Enter ${n}`}
            sx={{
              aspectRatio: "1 / 1",
              borderRadius: 2,
              border: "1px solid",
              borderColor: "divider",
              fontSize: "clamp(15px, 4.2vw, 21px)",
              fontWeight: 600,
              color: notesMode ? "text.secondary" : "primary.main",
              bgcolor: "background.paper",
              "&:active": { bgcolor: "action.selected" },
            }}
          >
            {n}
          </ButtonBase>
        ))}
        <ButtonBase
          onClick={onErase}
          disabled={disabled}
          aria-label="Erase cell"
          sx={{
            aspectRatio: "1 / 1",
            borderRadius: 2,
            border: "1px solid",
            borderColor: "divider",
            color: "text.secondary",
            bgcolor: "background.paper",
            "&:active": { bgcolor: "action.selected" },
          }}
        >
          <BackspaceOutlinedIcon sx={{ fontSize: "clamp(14px, 3.6vw, 19px)" }} />
        </ButtonBase>
      </Box>

      {/* Compact icon actions: one row, small labels — keeps the board the focus
          and avoids the wide pill-buttons that were causing horizontal overflow. */}
      <Box sx={{ display: "flex", width: "100%", justifyContent: "space-between", gap: 0.5 }}>
        {actions.map((a) => (
          <Tooltip key={a.key} title={a.tooltip} describeChild>
            <ButtonBase
              onClick={a.onClick}
              disabled={disabled}
              sx={{
                flex: 1,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 0.5,
                py: 1,
                borderRadius: 3,
                minWidth: 0,
                bgcolor: a.active ? "primary.main" : "transparent",
                color: a.active ? "primary.contrastText" : "text.secondary",
                "&:active": { bgcolor: a.active ? "primary.dark" : "action.selected" },
              }}
            >
              {a.icon}
              <Typography variant="caption" sx={{ fontSize: 10.5, lineHeight: 1, fontWeight: 600 }} noWrap>
                {a.label}
              </Typography>
            </ButtonBase>
          </Tooltip>
        ))}
      </Box>
    </Box>
  );
}
