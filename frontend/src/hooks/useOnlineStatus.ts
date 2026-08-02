import { useEffect, useState } from "react";

/** Tracks the browser's actual connectivity state via the standard online/offline
 * events. This is what drives in-app offline messaging — deliberately NOT handled
 * by the service worker's navigateFallback, since that fires for routing reasons
 * unrelated to real connectivity (see vite.config.ts for details). */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true
  );

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  return online;
}
