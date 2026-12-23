"use client";
import { useSyncExternalStore } from "react";

/**
 * On an iPhone Home Screen app, sign-in links open in Safari, and Safari and the
 * Home Screen app keep separate sign-ins. The typed code avoids that, so point people to it.
 */
export function InstalledAppNote() {
  const show = useSyncExternalStore(noSubscribe, isInstalledIos, () => false);
  if (!show) return null;
  return (
    <div className="rounded-xl bg-surface-sunken p-3 text-sm text-muted">
      <p className="font-medium text-ink">Signing in on the iPhone app</p>
      <p className="mt-1">
        Type the code from the email here rather than tapping the link: links open in Safari, which keeps
        its own sign-in separate from this app.
      </p>
    </div>
  );
}

const noSubscribe = () => () => {};

function isInstalledIos(): boolean {
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return standalone && /iPhone|iPad/.test(navigator.userAgent);
}
