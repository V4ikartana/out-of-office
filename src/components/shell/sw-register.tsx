"use client";

import { useEffect } from "react";

/** Registers /sw.js in production builds only (a dev service worker serves stale code). */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {
      // Install support is a nice-to-have; the app works without it.
    });
  }, []);
  return null;
}
