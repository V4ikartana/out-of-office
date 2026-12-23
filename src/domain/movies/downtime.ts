/** Pure helpers for the Downtime screen (D-057). Times are shown in India time. */
import { tallyPoll, type ShowResults } from "@/domain/polls";

/** "2d left", "5h left", "20m left" or "Closed". */
export function timeLeft(deadline: string, now: Date): string {
  const ms = new Date(deadline).getTime() - now.getTime();
  if (ms <= 0) return "Closed";
  const mins = Math.floor(ms / 60_000);
  if (mins >= 24 * 60) return `${Math.floor(mins / (24 * 60))}d left`;
  if (mins >= 60) return `${Math.floor(mins / 60)}h left`;
  return `${Math.max(1, mins)}m left`;
}

const tz = "Asia/Kolkata";
const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: tz });

/** "Movie night at 9 PM", "… tomorrow at 9:15 PM", "… Sat at 8 PM" (this week), else "… 2 Jan at 8 PM". */
export function nightLabel(startsAt: string, now: Date): string {
  const at = new Date(startsAt);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true }).formatToParts(at).map((p) => [p.type, p.value]),
  );
  const time = `${parts.hour}${parts.minute === "00" ? "" : `:${parts.minute}`} ${String(parts.dayPeriod).toUpperCase()}`;
  const days = Math.round((Date.parse(day(at)) - Date.parse(day(now))) / 86_400_000);
  if (days === 0) return `Movie night at ${time}`;
  if (days === 1) return `Movie night tomorrow at ${time}`;
  if (days > 1 && days < 7) return `Movie night ${at.toLocaleDateString("en-GB", { timeZone: tz, weekday: "short" })} at ${time}`;
  return `Movie night ${at.toLocaleDateString("en-GB", { timeZone: tz, day: "numeric", month: "short" })} at ${time}`;
}

/** Vote counts, or null while the poll's rules keep them hidden from this viewer. */
export function visibleTally(p: {
  showResults: ShowResults;
  open: boolean;
  options: number;
  votes: readonly { userId: string; choices: readonly number[] }[];
  me: string;
}): number[] | null {
  if (p.open && p.showResults === "after_close") return null;
  if (p.open && p.showResults === "after_vote" && !p.votes.some((v) => v.userId === p.me)) return null;
  return tallyPoll(p.options, p.votes);
}

/** "Sun 20 Dec, 9 PM" in India time. */
export function nightWhen(startsAt: string): string {
  const at = new Date(startsAt);
  const d = at.toLocaleDateString("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short" }).replace(",", "");
  const t = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true }).format(at).replace(":00", "");
  return `${d}, ${t}`;
}
