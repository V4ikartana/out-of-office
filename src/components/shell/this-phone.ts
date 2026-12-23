"use client";

import { isPhoneRegistered, savePushSubscription } from "@/app/(app)/profile/notifications/actions";
import { checkPhone, register, type PhonePush } from "@/lib/phone-push";

function keyBytes(base64url: string): Uint8Array {
  const b64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

export const canPush = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** Remembered per resident, so signing in on a shared phone never carries someone else's choice over. */
const wantedKey = (userId: string) => `ooo-phone-push:${userId}`;

export function setPhoneWanted(userId: string, on: boolean) {
  try {
    if (on) localStorage.setItem(wantedKey(userId), "1");
    else localStorage.removeItem(wantedKey(userId));
  } catch {
    // Storage can be blocked; the phone still works, it just can't repair itself.
  }
}

function thisPhone(userId: string, publicKey: string): PhonePush {
  return {
    permission: () => Notification.permission,
    current: async () => (await navigator.serviceWorker.ready).pushManager.getSubscription(),
    subscribe: async () =>
      (await navigator.serviceWorker.ready).pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes(publicKey) as BufferSource,
      }),
    known: async (endpoint) => (await isPhoneRegistered(endpoint).catch(() => ({ known: null }))).known,
    save: async (sub) => (await savePushSubscription(sub.toJSON(), navigator.userAgent)).ok,
    wanted: () => {
      try {
        return localStorage.getItem(wantedKey(userId)) === "1";
      } catch {
        return false;
      }
    },
    setWanted: (on) => setPhoneWanted(userId, on),
  };
}

// The shell and the page both ask on load; sharing one check keeps two repairs from undoing each other.
let running: Promise<"on" | "off"> | null = null;

export function checkThisPhone(userId: string, publicKey: string): Promise<"on" | "off"> {
  running ??= checkPhone(thisPhone(userId, publicKey)).finally(() => (running = null));
  return running;
}

export async function registerThisPhone(userId: string, publicKey: string): Promise<boolean> {
  await running?.catch(() => {});
  return register(thisPhone(userId, publicKey));
}
