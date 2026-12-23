/**
 * Keeps this phone registered for notifications (D-083). Push addresses expire: the push service then
 * refuses them and our server forgets the phone, while the phone still believes it is subscribed.
 * Browser access is passed in, so the rules can be tested without a phone.
 */
export interface PhonePush {
  permission(): NotificationPermission;
  /** The address this phone holds now, if any. */
  current(): Promise<PushSubscription | null>;
  subscribe(): Promise<PushSubscription>;
  /** Does our server have this address for the signed-in resident? null when we couldn't ask. */
  known(endpoint: string): Promise<boolean | null>;
  save(sub: PushSubscription): Promise<boolean>;
  /** This resident turned notifications on, on this phone. Cleared when they turn them off. */
  wanted(): boolean;
  setWanted(on: boolean): void;
}

/** "on" and "off" are what our server would actually do, not what the phone believes. */
export async function checkPhone(p: PhonePush): Promise<"on" | "off"> {
  if (p.permission() !== "granted") return "off";
  const sub = await p.current();
  if (sub) {
    const known = await p.known(sub.endpoint);
    if (known === null) return "on"; // offline or a hiccup: change nothing, try again next time
    if (known) {
      p.setWanted(true);
      return "on";
    }
  }
  // Only for the resident who opted in here: a shared phone never signs someone else up.
  if (!p.wanted()) return "off";
  return (await register(p)) ? "on" : "off";
}

/** Get a fresh address and save it. An address our server doesn't know may be dead, so it isn't reused. */
export async function register(p: PhonePush): Promise<boolean> {
  try {
    const old = await p.current();
    if (old) await old.unsubscribe();
    const sub = await p.subscribe();
    if (!(await p.save(sub))) {
      await sub.unsubscribe();
      return false;
    }
    p.setWanted(true);
    return true;
  } catch {
    return false;
  }
}
