import { useState } from "react";
import { Button, IconButton, Snackbar, Tooltip } from "@mui/material";
import IosShareIcon from "@mui/icons-material/IosShare";

/**
 * Share via the OS share sheet where available (Android/iOS Chrome & Safari),
 * which puts WhatsApp/Telegram/Messages one tap away — far better than a custom
 * in-app share list we'd have to maintain. Falls back to copying to the clipboard
 * on desktop browsers that don't implement navigator.share.
 *
 * Text is composed by the caller so each screen can share something meaningful
 * rather than a generic link.
 */
export function useShare() {
  const [toast, setToast] = useState<string | null>(null);

  const share = async (title: string, text: string) => {
    const url = window.location.origin;
    const payload = `${text}\n\n${url}`;

    // navigator.share requires a secure context and a user gesture; both hold here.
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title, text, url });
        return;
      } catch (err) {
        // AbortError just means the user dismissed the sheet — not worth surfacing.
        if (err instanceof Error && err.name === "AbortError") return;
        // Anything else: fall through to the clipboard path below.
      }
    }

    try {
      await navigator.clipboard.writeText(payload);
      setToast("Copied — paste it anywhere to share");
    } catch {
      setToast("Couldn't share automatically. Long-press to copy your stats.");
    }
  };

  const shareToast = (
    <Snackbar
      open={!!toast}
      autoHideDuration={3000}
      onClose={() => setToast(null)}
      message={toast}
    />
  );

  return { share, shareToast };
}

export function ShareButton({
  title,
  text,
  variant = "icon",
  label = "Share",
}: {
  title: string;
  text: string;
  variant?: "icon" | "button";
  label?: string;
}) {
  const { share, shareToast } = useShare();

  return (
    <>
      {variant === "icon" ? (
        <Tooltip title={label}>
          <IconButton onClick={() => void share(title, text)} aria-label={label} size="small">
            <IosShareIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      ) : (
        <Button
          onClick={() => void share(title, text)}
          startIcon={<IosShareIcon />}
          size="small"
          variant="outlined"
        >
          {label}
        </Button>
      )}
      {shareToast}
    </>
  );
}
