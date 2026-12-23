"use client";

import { useSyncExternalStore } from "react";
import { OFFLINE_COPY } from "@/lib/copy";

function subscribe(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/**
 * Sticky offline notice (DESIGN_SYSTEM OfflineBanner, D-016). There is no offline write queue:
 * we don't use Next's experimental useOffline because it retries Server Actions automatically.
 */
export function OfflineBanner() {
  const offline = useSyncExternalStore(
    subscribe,
    () => !navigator.onLine,
    () => false,
  );
  return (
    <div role="status" aria-live="polite">
      {offline ? (
        <p className="sticky top-0 z-40 bg-warning-soft px-4 py-2 text-sm text-warning">{OFFLINE_COPY.banner}</p>
      ) : null}
    </div>
  );
}
