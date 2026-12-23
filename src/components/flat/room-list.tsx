import Link from "next/link";
import type { RoomItem } from "@/domain/flat/lists";
import { flags } from "@/lib/flags";

/** Everything in a room, by name. Plain rows, so nothing depends on finding it in the drawing. */
export function RoomList({ label, items, hints = {} }: { label: string; items: RoomItem[]; hints?: Record<string, string | undefined> }) {
  return (
    <nav aria-label={label} className="room-list">
      {items
        .filter((i) => i.flag !== "pantry" || flags.pantry())
        .map((i) => (
          <Link key={i.href} href={i.href} data-urgent-row={i.urgent ? "" : undefined}>
            <span className="room-list-title">{i.title}</span>
            <span className="room-list-hint">{hints[i.href] ?? i.hint}</span>
          </Link>
        ))}
    </nav>
  );
}
