import { useEffect, useRef } from "react";
import { Box, Paper, Typography, Alert } from "@mui/material";
import { useAuth } from "../context/AuthContext";

declare global {
  interface Window {
    google?: any;
  }
}

export default function Login() {
  const { loginWithGoogleCredential, accessDeniedMessage } = useAuth();
  const buttonRef = useRef<HTMLDivElement>(null);
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? "";
  const missingClientId = clientId.trim().length === 0;

  useEffect(() => {
    if (missingClientId) return; // nothing to initialize — see the Alert below

    function renderButton() {
      if (!window.google || !buttonRef.current) return;
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: async (response: { credential: string }) => {
          try {
            await loginWithGoogleCredential(response.credential);
          } catch {
            /* handled via accessDeniedMessage in context */
          }
        },
      });
      window.google.accounts.id.renderButton(buttonRef.current, {
        theme: "outline",
        size: "large",
        shape: "pill",
        text: "signin_with",
      });
    }

    if (window.google) {
      renderButton();
    } else {
      const interval = setInterval(() => {
        if (window.google) {
          clearInterval(interval);
          renderButton();
        }
      }, 200);
      return () => clearInterval(interval);
    }
  }, [loginWithGoogleCredential, clientId, missingClientId]);

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        p: 3,
      }}
    >
      <Paper sx={{ p: 4, maxWidth: 380, width: "100%", textAlign: "center" }} elevation={0}>
        <Typography variant="h5" fontWeight={700} gutterBottom>
          Sudoku Arena
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
          Sign in with your approved Google account to play solo or with your group.
        </Typography>
        {missingClientId ? (
          <Alert severity="warning" sx={{ textAlign: "left" }}>
            Google Sign-In isn't configured yet — <code>VITE_GOOGLE_CLIENT_ID</code> is
            missing from this build. For local dev, add it to{" "}
            <code>frontend/.env.local</code>. For Docker, set{" "}
            <code>GOOGLE_CLIENT_ID</code> in the root <code>.env</code> and rebuild the
            frontend image (env vars are baked in at build time, not read at runtime).
          </Alert>
        ) : (
          <>
            {accessDeniedMessage && (
              <Alert severity="error" sx={{ mb: 2, textAlign: "left" }}>
                {accessDeniedMessage}
              </Alert>
            )}
            <Box ref={buttonRef} sx={{ display: "flex", justifyContent: "center" }} />
          </>
        )}
      </Paper>
    </Box>
  );
}
