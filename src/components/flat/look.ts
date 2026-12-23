"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { Wearing } from "@/domain/occasions";
import type { LookArt } from "./looks/props";

/** What the flat wears each day, as the server last said (D-087). Never shown before the day (D-088). */
interface Closet {
  days: Record<string, Wearing | null>;
}
const BARE: Closet = { days: {} };
let closet = BARE;
const listeners = new Set<() => void>();
const put = (next: Closet) => {
  closet = next;
  for (const f of listeners) f();
};
export function useCloset(): Closet {
  return useSyncExternalStore(
    (f) => (listeners.add(f), () => void listeners.delete(f)),
    () => closet,
    () => BARE,
  );
}

/** Rendered by the layout with the server's answer. */
export function SetLook({ days }: { days: Record<string, Wearing | null> }) {
  const key = JSON.stringify(days);
  useEffect(() => put({ days: JSON.parse(key) }), [key]);
  return null;
}

/** One small download each, and only for the day it's needed. */
const LOADERS: Record<Wearing["look"], () => Promise<{ default: LookArt }>> = {
  newyear: () => import("./looks/newyear"),
  sankranti: () => import("./looks/sankranti"),
  republic: () => import("./looks/republic"),
  shivratri: () => import("./looks/shivratri"),
  eidulfitr: () => import("./looks/eidulfitr"),
  holi: () => import("./looks/holi"),
  goodfriday: () => import("./looks/goodfriday"),
  easter: () => import("./looks/easter"),
  gudipadwa: () => import("./looks/gudipadwa"),
  maharashtra: () => import("./looks/maharashtra"),
  bakrieid: () => import("./looks/bakrieid"),
  independence: () => import("./looks/independence"),
  rakshabandhan: () => import("./looks/rakshabandhan"),
  janmashtami: () => import("./looks/janmashtami"),
  ganesh: () => import("./looks/ganesh"),
  onam: () => import("./looks/onam"),
  gandhi: () => import("./looks/gandhi"),
  dussehra: () => import("./looks/dussehra"),
  diwali: () => import("./looks/diwali"),
  bhaidooj: () => import("./looks/bhaidooj"),
  gurpurab: () => import("./looks/gurpurab"),
  christmas: () => import("./looks/christmas"),
  newyearseve: () => import("./looks/newyearseve"),
  dayoff: () => import("./looks/dayoff"),
  festival: () => import("./looks/festival"),
  birthday: () => import("./looks/birthday"),
};

/** The drawing for a look once it has loaded. If it can't load (offline, say), the flat stays as usual. */
export function useLookArt(look: Wearing["look"] | undefined): LookArt | null {
  const [got, setGot] = useState<{ look: string; art: LookArt } | null>(null);
  useEffect(() => {
    if (!look) return;
    let on = true;
    LOADERS[look]?.().then(
      (m) => on && setGot({ look, art: m.default }),
      () => {},
    );
    return () => void (on = false);
  }, [look]);
  return look && got?.look === look ? got.art : null;
}
