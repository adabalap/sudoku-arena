import { createTheme, ThemeOptions } from "@mui/material/styles";

// Material Design 3 "Baseline" purple tonal palette, adapted for MUI v5's
// palette shape (MUI doesn't ship native M3 tokens, so we approximate the
// M3 primary/secondary/tertiary/surface roles here).
const shared: ThemeOptions = {
  shape: { borderRadius: 16 },
  typography: {
    fontFamily: '"Roboto", "Segoe UI", system-ui, sans-serif',
    button: { textTransform: "none", fontWeight: 600 },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        // A global safety net against horizontal scroll on mobile — a single
        // element overflowing its container anywhere in the app (a mis-sized
        // grid, an unwrapped chip row, etc.) can otherwise scroll the whole
        // page sideways, which feels broken in a game.
        "html, body, #root": {
          maxWidth: "100vw",
          overflowX: "hidden",
        },
      },
    },
    MuiButton: {
      styleOverrides: {
        root: { borderRadius: 20, paddingLeft: 20, paddingRight: 20 },
      },
    },
    MuiCard: {
      styleOverrides: { root: { borderRadius: 20 } },
    },
    MuiAppBar: {
      styleOverrides: { root: { boxShadow: "none" } },
    },
  },
};

export const lightTheme = createTheme({
  ...shared,
  palette: {
    mode: "light",
    primary: { main: "#6750A4", contrastText: "#FFFFFF" },
    secondary: { main: "#625B71", contrastText: "#FFFFFF" },
    error: { main: "#B3261E" },
    background: { default: "#FFFBFE", paper: "#F7F2FA" },
    text: { primary: "#1C1B1F", secondary: "#49454F" },
  },
});

export const darkTheme = createTheme({
  ...shared,
  palette: {
    mode: "dark",
    primary: { main: "#D0BCFF", contrastText: "#381E72" },
    secondary: { main: "#CCC2DC", contrastText: "#332D41" },
    error: { main: "#F2B8B5" },
    background: { default: "#1C1B1F", paper: "#25232A" },
    text: { primary: "#E6E1E5", secondary: "#CAC4D0" },
  },
});

// Semantic coin colors used across the wallet/leaderboard/reward UI.
export const coinColors = {
  gold: "#D4AF37",
  silver: "#A8A9AD",
  bronze: "#B08D57",
};
