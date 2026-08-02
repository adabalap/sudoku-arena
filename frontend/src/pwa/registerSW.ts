import { registerSW } from "virtual:pwa-register";

export type UpdatePromptHandler = (applyUpdate: () => void) => void;

/** How often to ask the server whether a newer service worker exists. */
const UPDATE_POLL_MS = 15 * 60 * 1000;

let swRegistration: ServiceWorkerRegistration | null = null;
let applyUpdateFn: ((reload?: boolean) => Promise<void>) | null = null;

/**
 * Registers the Workbox service worker and — importantly — keeps checking for
 * newer builds afterwards.
 *
 * Registering alone only checks once, at page load. An installed PWA is often
 * backgrounded and resumed rather than reloaded, so it can run a stale build
 * indefinitely. We therefore also re-check:
 *   - every 15 minutes while the app is open,
 *   - whenever the tab becomes visible again,
 *   - whenever the device comes back online.
 *
 * The update is never applied silently: `onUpdateAvailable` surfaces a prompt so
 * a player mid-puzzle isn't reloaded out from under them.
 */
export function initServiceWorker(onUpdateAvailable: UpdatePromptHandler): void {
  if (!("serviceWorker" in navigator)) return;

  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      onUpdateAvailable(() => void updateSW(true));
    },
    onOfflineReady() {
      console.log("Sudoku Arena is ready to work offline for cached pages.");
    },
    onRegisteredSW(_swUrl, registration) {
      swRegistration = registration ?? null;
    },
  });
  applyUpdateFn = updateSW;

  const check = () => void checkForUpdate();

  setInterval(check, UPDATE_POLL_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") check();
  });
  window.addEventListener("online", check);
}

/**
 * Ask the browser to re-fetch the service worker and see if it changed.
 * Resolves true if a waiting/installing worker is present afterwards.
 */
export async function checkForUpdate(): Promise<boolean> {
  if (!("serviceWorker" in navigator)) return false;
  try {
    const reg = swRegistration ?? (await navigator.serviceWorker.getRegistration()) ?? null;
    if (!reg) return false;
    swRegistration = reg;
    await reg.update();
    return !!(reg.waiting || reg.installing);
  } catch {
    return false;
  }
}

/** Apply a waiting update immediately and reload into it. */
export async function applyUpdateNow(): Promise<void> {
  if (applyUpdateFn) {
    await applyUpdateFn(true);
    return;
  }
  window.location.reload();
}

/**
 * Last-resort recovery: tear down the service worker and every cache, then
 * reload. Used when the app reports a version mismatch that the normal update
 * path hasn't resolved — a genuinely stuck cache is otherwise very hard for a
 * non-technical user to clear on a phone.
 */
export async function forceRefresh(): Promise<void> {
  try {
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {
    /* best effort — reload regardless */
  }
  window.location.reload();
}
