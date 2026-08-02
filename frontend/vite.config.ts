import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "prompt",
      injectRegister: null, // we register manually in src/pwa/registerSW.ts for full control
      includeAssets: ["icons/icon-192.png", "icons/icon-512.png"],
      manifest: false, // we ship a static public/manifest.json instead
      workbox: {
        // Take control of open pages as soon as the new worker activates, so an
        // update propagates on the next navigation rather than waiting for every
        // tab to be closed.
        clientsClaim: true,
        // Drop precache entries from previous builds instead of letting them
        // accumulate on the device.
        cleanupOutdatedCaches: true,
        // This is Workbox's SPA-fallback: it's served for ANY navigation to a URL
        // that isn't a real precached file — which includes every client-side route
        // (/group, /solo, etc., since those only exist in React Router, not as real
        // server files). It's served unconditionally, regardless of actual network
        // status, so this MUST point at the real app shell, not a dedicated offline
        // page — otherwise every deep link / page refresh on a client route serves
        // a dead-end "offline" screen even while fully connected.
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//, /^\/socket\.io\//],
        runtimeCaching: [
          {
            // Never cache API responses — always hit the network so auth/game
            // state stays correct. Falling back to offline page only for navigation.
            urlPattern: /^\/api\//,
            handler: "NetworkOnly",
          },
          {
            urlPattern: ({ request }) =>
              request.destination === "style" ||
              request.destination === "script" ||
              request.destination === "font",
            handler: "StaleWhileRevalidate",
            options: { cacheName: "static-assets" },
          },
          {
            urlPattern: ({ request }) => request.destination === "image",
            handler: "CacheFirst",
            options: {
              cacheName: "images",
              expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
        ],
      },
    }),
  ],
  server: {
    proxy: {
      "/api": "http://localhost:4000",
      "/socket.io": { target: "http://localhost:4000", ws: true },
    },
  },
  build: {
    outDir: "dist",
  },
});
