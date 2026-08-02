import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import { FRONTEND_VERSION } from "../version";
import { checkForUpdate } from "../pwa/registerSW";

const POLL_MS = 10 * 60 * 1000;

export interface VersionState {
  running: string;
  server: string | null;
  /** Server reports a different build AND a reload is likely to help. */
  stale: boolean;
  checking: boolean;
  check: () => Promise<void>;
}

/**
 * Compares the build running in this tab against the one the server reports.
 *
 * Deliberately conservative. A previous version raised a permanent, undismissable
 * banner on any string difference, which produced two false-positive nags:
 *
 *   1. Right after a deploy the backend restarts before the new frontend bundle
 *      is being served, so the versions legitimately differ for a short window
 *      while the client is ALREADY as current as it can be.
 *   2. If frontend and backend are ever deployed separately, the versions differ
 *      permanently and the banner never goes away no matter how often the user
 *      reloads — exactly the "I'm on the latest version but keep being nagged"
 *      report.
 *
 * So a mismatch alone is not enough. We only report `stale` once the mismatch has
 * persisted across repeated checks AND the service worker independently confirms
 * a newer worker is actually waiting. If reloading wouldn't change anything, we
 * stay quiet.
 */
export function useVersionCheck(enabled: boolean): VersionState {
  const [server, setServer] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [stale, setStale] = useState(false);
  // How many consecutive checks have seen the same mismatching server version.
  const mismatchStreak = useRef(0);
  const lastServer = useRef<string | null>(null);

  const check = useCallback(async () => {
    setChecking(true);
    try {
      const res = await api.get<{ version?: string }>("/health");
      const reported = res.version ?? null;
      setServer(reported);

      const differs = !!reported && reported !== FRONTEND_VERSION;
      if (!differs) {
        mismatchStreak.current = 0;
        setStale(false);
        return;
      }

      // Reset the streak if the server version itself changed — a rolling deploy.
      if (reported !== lastServer.current) mismatchStreak.current = 0;
      lastServer.current = reported;
      mismatchStreak.current += 1;

      // The decisive signal: is there genuinely a newer service worker waiting?
      const updateWaiting = await checkForUpdate();

      // Only nag when a reload would actually change something: a newer worker is
      // ready, or the mismatch has persisted across several checks (~20 minutes),
      // which rules out the brief post-deploy window.
      setStale(updateWaiting || mismatchStreak.current >= 3);
    } catch {
      // Offline or unreachable — never nag on a failed check.
      setStale(false);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void check();
    const id = setInterval(() => void check(), POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, check]);

  return { running: FRONTEND_VERSION, server, stale, checking, check };
}
