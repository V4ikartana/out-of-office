"use client";

import { useEffect, useState } from "react";
import { canPush, checkThisPhone, registerThisPhone, setPhoneWanted } from "@/components/shell/this-phone";
import { forgetPushSubscription, sendTestPush } from "./actions";

type State =
  | "checking"
  | "unsupported"
  | "install"
  | "denied"
  | "off"
  | "on"
  | "busy"
  | "failed";

/** Opt this phone in or out. Only shown when push is configured on the server. */
export function PushToggle({ userId, publicKey }: { userId: string; publicKey: string }) {
  const [state, setState] = useState<State>("checking");
  const [test, setTest] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const set = (s: State) => !cancelled && setState(s);
      if (!canPush()) return set("unsupported");
      const standalone = window.matchMedia(
        "(display-mode: standalone)",
      ).matches;
      if (/iPhone|iPad/.test(navigator.userAgent) && !standalone)
        return set("install");
      if (Notification.permission === "denied") return set("denied");
      set(await checkThisPhone(userId, publicKey));
    })().catch(() => !cancelled && setState("off"));
    return () => {
      cancelled = true;
    };
  }, [userId, publicKey]);

  async function turnOn() {
    setState("busy");
    try {
      if ((await Notification.requestPermission()) !== "granted")
        return setState("denied");
      setState((await registerThisPhone(userId, publicKey)) ? "on" : "failed");
    } catch {
      setState("failed");
    }
  }

  async function turnOff() {
    setState("busy");
    setPhoneWanted(userId, false); // first, so a failure below can't lead to it being turned back on
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await forgetPushSubscription(sub.endpoint);
      await sub.unsubscribe();
    }
    setState("off");
  }

  const text: Record<State, string> = {
    checking: "Checking this phone…",
    unsupported:
      "This browser can't receive notifications. The inbox still has everything.",
    install:
      "On iPhone, add OOO to your Home Screen first (Profile → Install), then open it from there.",
    denied:
      "Notifications are blocked for OOO in this phone's settings. Allow them there, then come back.",
    off: "This phone won't get notifications.",
    on: "This phone gets notifications. They say only what kind of thing happened, never names or amounts.",
    busy: "One moment…",
    failed: "That didn't work. Nothing changed; please try again.",
  };
  return (
    <div className="flex flex-col gap-3">
      <p role="status" className="text-sm">
        {text[state]}
      </p>
      {state === "off" || state === "failed" ? (
        <button
          type="button"
          onClick={turnOn}
          className="h-12 rounded-xl bg-accent font-semibold text-accent-ink"
        >
          Turn on for this phone
        </button>
      ) : null}
      {state === "on" ? (
        <>
          <button
            type="button"
            onClick={async () => {
              setTest("Sending…");
              setTest((await sendTestPush()).message);
            }}
            className="h-12 rounded-xl bg-accent font-semibold text-accent-ink"
          >
            Send a test notification
          </button>
          {test ? (
            <p role="status" aria-live="polite" className="text-sm text-muted">
              {test}
            </p>
          ) : null}
          <button
            type="button"
            onClick={turnOff}
            className="h-12 rounded-xl border border-line-strong font-semibold"
          >
            Turn off for this phone
          </button>
        </>
      ) : null}
    </div>
  );
}
