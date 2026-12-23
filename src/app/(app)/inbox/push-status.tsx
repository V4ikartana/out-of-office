"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { canPush, checkThisPhone } from "@/components/shell/this-phone";

type State = "checking" | "on" | "off" | "denied" | "install" | "unsupported";

/** This phone's real push status, checked with our server, so the Inbox never contradicts the settings. */
export function PushStatus({ userId, publicKey }: { userId: string; publicKey: string | null }) {
  const [state, setState] = useState<State>("checking");

  useEffect(() => {
    if (!publicKey) return;
    let cancelled = false;
    (async () => {
      const set = (s: State) => !cancelled && setState(s);
      if (!canPush()) return set("unsupported");
      if (/iPhone|iPad/.test(navigator.userAgent) && !window.matchMedia("(display-mode: standalone)").matches) return set("install");
      if (Notification.permission === "denied") return set("denied");
      set(await checkThisPhone(userId, publicKey));
    })().catch(() => !cancelled && setState("off"));
    return () => {
      cancelled = true;
    };
  }, [userId, publicKey]);

  if (!publicKey)
    return <Note>Phone notifications aren&apos;t set up in this environment, so everything arrives here only.</Note>;
  if (state === "checking") return null;
  const settings = (
    <Link href="/profile/notifications" className="font-semibold text-accent-text underline underline-offset-2">
      Notification settings
    </Link>
  );
  if (state === "on")
    return (
      <Note>
        Phone notifications are on for this device. Everything also lands here. {settings}
      </Note>
    );
  const why = {
    off: "Phone notifications are off on this device, so things arrive here only.",
    denied: "This device has blocked notifications for OOO. Allow them in the phone's settings, then switch them on.",
    install: "On iPhone, phone notifications work from the Home Screen app. Open OOO from your Home Screen.",
    unsupported: "This browser can't show phone notifications, so things arrive here only.",
  }[state];
  return (
    <Note>
      {why} {state === "off" || state === "denied" ? settings : null}
    </Note>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="rounded-2xl bg-surface-sunken p-3 text-xs text-muted">{children}</p>;
}
