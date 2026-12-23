"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { RoomKey } from "@/domain/flat";
import { play } from "@/lib/sound";

/** Which rooms Home last said are lit. Kept in memory only, so the drawing remembers while you move around. */
let lit: readonly RoomKey[] = [];
const listeners = new Set<() => void>();
const NONE: readonly RoomKey[] = [];

export function useLitRooms(): readonly RoomKey[] {
  return useSyncExternalStore(
    (f) => (listeners.add(f), () => void listeners.delete(f)),
    () => lit,
    () => NONE,
  );
}

/** Rendered by Home with the server's answer. A light going out clicks. */
export function SetLights({ rooms }: { rooms: RoomKey[] }) {
  const key = rooms.join();
  useEffect(() => {
    const next = key ? (key.split(",") as RoomKey[]) : [];
    if (lit.some((r) => !next.includes(r))) play("switch", 0.25);
    lit = next;
    for (const f of listeners) f();
  }, [key]);
  return null;
}
