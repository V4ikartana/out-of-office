"use client";

import { useEffect } from "react";
import { canPush, checkThisPhone } from "./this-phone";

/** Each time OOO opens: if this phone's notifications were on but its address expired, get a new one (D-083). */
export function PhoneKeeper({ userId, publicKey }: { userId: string; publicKey: string }) {
  useEffect(() => {
    if (canPush() && Notification.permission === "granted") checkThisPhone(userId, publicKey).catch(() => {});
  }, [userId, publicKey]);
  return null;
}
