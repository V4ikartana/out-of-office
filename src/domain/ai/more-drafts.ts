/**
 * D-076: the Intern's last seven drafts. Each one runs the builder the manual form uses, so a draft can
 * never hold anything the form would refuse, and the database runs it through the same function.
 */
import { formatPaise } from "@/domain/finance";
import { buildGuestNotice, formatWhen, visitEnd } from "@/domain/guests";
import { buildMovie } from "@/domain/movies";
import { buildPoll, istInstant, POLL_TYPES } from "@/domain/polls";
import { buildIssue, EMERGENCY_BANNER, ISSUE_CATEGORIES, needsEmergencyBanner, SEVERITIES } from "@/domain/repairs";
import { quantityLabel } from "@/domain/groceries";
import { draftExpense, shortDay, type ExpensePayload, type Resident } from "./household-drafts";
import type { DraftResult, ToolArgs } from "./tools";

/** "2026-12-19" and "18:30" for an instant, in India time. */
export function istParts(iso: string): { date: string; time: string } {
  const t = new Date(new Date(iso).getTime() + 330 * 60_000).toISOString();
  return { date: t.slice(0, 10), time: t.slice(11, 16) };
}

// ── Groceries ────────────────────────────────────────────────────────────────

export interface ListItem {
  id: string;
  name: string;
  quantity: string;
  unit: string;
  status: string;
  private: boolean;
}

export interface PurchasePayload {
  items: { id: string }[];
  expense: ExpensePayload["expense"] | null;
}

export function draftPurchase(
  args: ToolArgs<"draft_purchase">,
  ctx: { list: readonly ListItem[]; meId: string; roster: readonly Resident[]; today: string; expenseId: string },
): DraftResult<PurchasePayload> {
  if (new Set(args.itemIds).size !== args.itemIds.length) return { ok: false, message: "An item is listed twice." };
  const items: ListItem[] = [];
  for (const id of args.itemIds) {
    const it = ctx.list.find((g) => g.id === id);
    if (!it) return { ok: false, message: "An item isn't on the grocery list. Check list_groceries for the ids." };
    if (it.status !== "needed" && it.status !== "in_cart")
      return { ok: false, message: `${it.name} is already bought or removed.` };
    items.push(it);
  }
  const lines = items.map((i) => `${i.name} · ${quantityLabel(i.quantity, i.unit)}${i.private ? " · only you see it" : ""}`);
  let expense: PurchasePayload["expense"] = null;
  let notifies: string[] = [];
  if (args.expense) {
    if (items.some((i) => i.private))
      return { ok: false, message: "Private items can't go on a shared expense. Leave them out of the expense." };
    const names = items.map((i) => i.name).join(", ");
    const d = draftExpense(
      {
        description: `Groceries: ${names}`.slice(0, 120),
        category: "groceries",
        date: ctx.today,
        totalPaise: args.expense.totalPaise,
        paidBy: "me",
        split: { method: "equal", people: args.expense.people },
      },
      { meId: ctx.meId, roster: ctx.roster, today: ctx.today, expenseId: ctx.expenseId },
    );
    if (!d.ok) return d;
    expense = d.payload.expense;
    lines.push(...d.preview.lines);
    notifies = d.preview.notifies;
  }
  return {
    ok: true,
    payload: { items: items.map((i) => ({ id: i.id })), expense },
    preview: {
      title:
        (items.length === 1 ? "Mark 1 item bought by you" : `Mark ${items.length} items bought by you`) +
        (expense ? `, and add a ${formatPaise(args.expense!.totalPaise)} expense` : ""),
      lines,
      notifies,
    },
  };
}

// ── Guests ───────────────────────────────────────────────────────────────────

export interface MyNotice {
  id: string;
  hostId: string;
  arrivalAt: string;
  departureAt: string | null;
  guestCount: number;
  description: string | null;
  status: string;
  version: number;
}

/** The requester's own live notice arriving on that day (India time). Never anyone else's. */
function findMine(
  noticeDate: string,
  ctx: { meId: string; now: Date; notices: readonly MyNotice[] },
): { ok: true; notice: MyNotice } | { ok: false; message: string } {
  const mine = ctx.notices.filter(
    (n) =>
      n.hostId === ctx.meId &&
      n.status !== "cancelled" &&
      istParts(n.arrivalAt).date === noticeDate &&
      new Date(visitEnd(n.arrivalAt, n.departureAt)).getTime() > ctx.now.getTime(),
  );
  if (mine.length === 0)
    return {
      ok: false,
      message: `You have no upcoming guest notice arriving ${shortDay(noticeDate)}. Only the host can change or cancel a notice.`,
    };
  if (mine.length > 1)
    return { ok: false, message: "You have more than one notice that day. Change it on the Guests screen." };
  return { ok: true, notice: mine[0] };
}

export interface GuestUpdatePayload {
  id: string;
  version: number;
  arrival: string;
  departure: string | null;
  count: number;
  description: string | null;
}

export function draftGuestUpdate(
  args: ToolArgs<"draft_guest_update">,
  ctx: { meId: string; now: Date; notices: readonly MyNotice[]; otherNames: string[] },
): DraftResult<GuestUpdatePayload> {
  const f = findMine(args.noticeDate, ctx);
  if (!f.ok) return f;
  const n = f.notice;
  const c = args.changes;
  const arr = istParts(n.arrivalAt);
  const dep = n.departureAt ? istParts(n.departureAt) : null;
  const date = c.arrivalDate ?? arr.date;
  const departureTime = c.departureTime ?? dep?.time ?? "";
  // A departure date alone keeps the old departure time.
  const departureDate = c.departureDate ?? (c.departureTime ? (dep?.date ?? date) : (dep?.date ?? ""));
  const r = buildGuestNotice(
    {
      date,
      time: c.arrivalTime ?? arr.time,
      departureDate,
      departureTime,
      count: String(c.guestCount ?? n.guestCount),
      type: "",
      description: c.description ?? n.description ?? "",
    },
    { now: ctx.now },
  );
  if (!r.ok) return { ok: false, message: r.errors[0].message };
  const next = r.notice;
  const lines: string[] = [];
  if (next.arrivalAt !== n.arrivalAt) lines.push(`Arrival: ${formatWhen(n.arrivalAt)} → ${formatWhen(next.arrivalAt)}`);
  if (next.departureAt !== n.departureAt)
    lines.push(
      `Departure: ${n.departureAt ? formatWhen(n.departureAt) : "not set"} → ${next.departureAt ? formatWhen(next.departureAt) : "not set"}`,
    );
  if (next.guestCount !== n.guestCount) lines.push(`Guests: ${n.guestCount} → ${next.guestCount}`);
  if ((next.description ?? null) !== (n.description ?? null)) lines.push(`Note: ${next.description ?? "removed"}`);
  if (!lines.length) return { ok: false, message: "That's what the notice already says. Nothing to change." };
  return {
    ok: true,
    payload: {
      id: n.id,
      version: n.version,
      arrival: next.arrivalAt,
      departure: next.departureAt,
      count: next.guestCount,
      description: next.description,
    },
    preview: { title: `Update your guest notice for ${shortDay(arr.date)}`, lines, notifies: ctx.otherNames },
  };
}

export interface GuestCancelPayload {
  id: string;
  version: number;
}

export function draftGuestCancel(
  args: ToolArgs<"draft_guest_cancel">,
  ctx: { meId: string; now: Date; notices: readonly MyNotice[]; otherNames: string[] },
): DraftResult<GuestCancelPayload> {
  const f = findMine(args.noticeDate, ctx);
  if (!f.ok) return f;
  const n = f.notice;
  return {
    ok: true,
    payload: { id: n.id, version: n.version },
    preview: {
      title: "Cancel your guest notice",
      lines: [`${n.guestCount === 1 ? "1 guest" : `${n.guestCount} guests`} · ${formatWhen(n.arrivalAt)}`],
      notifies: ctx.otherNames,
    },
  };
}

// ── Repairs, polls ───────────────────────────────────────────────────────────

export interface IssuePayload {
  title: string;
  category: string;
  severity: string;
  details: string | null;
  volunteer: boolean;
}

export function draftIssue(
  args: ToolArgs<"draft_issue">,
  ctx: { otherNames: string[] },
): DraftResult<IssuePayload> {
  const r = buildIssue({ title: args.title, category: args.category, severity: args.severity, details: args.details ?? "" });
  if (!r.ok) return { ok: false, message: r.message };
  const i = r.issue;
  const cat = ISSUE_CATEGORIES.find((c) => c.category === i.category)!.label;
  const sev = SEVERITIES.find((s) => s.severity === i.severity)!;
  const volunteer = args.volunteer ?? false;
  return {
    ok: true,
    payload: { title: i.title, category: i.category, severity: i.severity, details: i.details, volunteer },
    preview: {
      title: `Report a repair: ${i.title}`,
      lines: [
        ...(needsEmergencyBanner(i.category, i.severity) ? [EMERGENCY_BANNER] : []),
        `${cat} · ${sev.label} (${sev.hint.toLowerCase()})`,
        ...(i.details ? [`Details: ${i.details}`] : []),
        volunteer ? "You're handling it" : "Nobody is handling it yet",
      ],
      // Everyone hears about high and urgent repairs (the database sends them).
      notifies: i.severity === "high" || i.severity === "urgent" ? ctx.otherNames : [],
    },
  };
}

export interface PollPayload {
  question: string;
  type: string;
  options: string[];
  deadline: string;
}

export const POLL_IS_ADVICE = "A poll is advice only. Spending money or changing rules still needs everyone affected to approve it.";

export function draftPoll(
  args: ToolArgs<"draft_poll">,
  ctx: { now: Date; otherNames: string[] },
): DraftResult<PollPayload> {
  const deadline = istInstant(args.deadlineDate, args.deadlineTime ?? "21:00");
  if (!deadline) return { ok: false, message: "Give the closing date as YYYY-MM-DD." };
  const type = args.type ?? (args.options ? "single_choice" : "yes_no_abstain");
  const r = buildPoll(
    { question: args.question, type, options: args.options ?? [], deadline, showResults: "after_vote" },
    { now: ctx.now },
  );
  if (!r.ok) return { ok: false, message: r.message };
  const p = r.poll;
  return {
    ok: true,
    payload: { question: p.question, type: p.type, options: p.type === "yes_no_abstain" ? [] : p.options, deadline: p.deadline },
    preview: {
      title: `Start a poll: ${p.question}`,
      lines: [
        `${POLL_TYPES.find((t) => t.type === p.type)!.label}: ${p.options.join(" · ")}`,
        `Closes ${formatWhen(p.deadline)}`,
        args.commitmentPaise
          ? `About ${formatPaise(args.commitmentPaise)}. ${POLL_IS_ADVICE}`
          : POLL_IS_ADVICE,
      ],
      notifies: ctx.otherNames,
    },
  };
}

// ── Films ────────────────────────────────────────────────────────────────────

export interface FilmSummary {
  id: string;
  title: string;
  year: number | null;
  status: "suggested" | "watched" | "removed";
}

export interface WatchlistPayload {
  title: string;
  year: number | null;
  genres: string[];
  where: string | null;
}

export function draftWatchlistItem(
  args: ToolArgs<"draft_watchlist_item">,
  ctx: { thisYear: number; films: readonly FilmSummary[] },
): DraftResult<WatchlistPayload> {
  const r = buildMovie(
    {
      title: args.title,
      year: args.year === undefined ? "" : String(args.year),
      genres: args.genres ?? [],
      whereToWatch: args.whereToWatch ?? "",
    },
    { thisYear: ctx.thisYear },
  );
  if (!r.ok) return { ok: false, message: r.message };
  const m = r.movie;
  const same = ctx.films.filter(
    (f) => f.status !== "removed" && f.title.trim().toLowerCase() === m.title.toLowerCase() && (m.year === null || f.year === null || f.year === m.year),
  );
  if (same.some((f) => f.status === "suggested")) return { ok: false, message: `${m.title} is already on the watchlist.` };
  return {
    ok: true,
    payload: { title: m.title, year: m.year, genres: m.genres, where: m.whereToWatch },
    preview: {
      title: `Add “${m.title}${m.year ? ` (${m.year})` : ""}” to the watchlist`,
      lines: [
        ...(m.genres.length ? [`Genres: ${m.genres.join(", ")}`] : []),
        ...(m.whereToWatch ? [`Where: ${m.whereToWatch}`] : []),
        ...(same.length ? ["You've watched this one before"] : []),
      ],
      notifies: [],
    },
  };
}

export interface MoviePollPayload {
  films: string[];
  night_at: string;
  deadline: string;
}

export function draftMoviePoll(
  args: ToolArgs<"draft_movie_poll">,
  ctx: { now: Date; films: readonly FilmSummary[]; otherNames: string[] },
): DraftResult<MoviePollPayload> {
  if (new Set(args.filmIds).size !== args.filmIds.length) return { ok: false, message: "Each film appears once." };
  const picked: FilmSummary[] = [];
  for (const id of args.filmIds) {
    const f = ctx.films.find((x) => x.id === id && x.status === "suggested");
    if (!f) return { ok: false, message: "Choose films from the watchlist (ids from suggest_movies)." };
    picked.push(f);
  }
  const nightAt = istInstant(args.nightDate, args.nightTime);
  const now = ctx.now.getTime();
  if (!nightAt || new Date(nightAt).getTime() < now || new Date(nightAt).getTime() > now + 90 * 86_400_000)
    return { ok: false, message: "Choose a movie night in the next 90 days." };
  let deadline: string;
  if (args.closeDate || args.closeTime) {
    const d = istInstant(args.closeDate ?? args.nightDate, args.closeTime ?? "21:00");
    if (!d) return { ok: false, message: "Give the closing date and time." };
    deadline = d;
  } else {
    deadline = new Date(Math.min(now + 24 * 3_600_000, new Date(nightAt).getTime())).toISOString();
  }
  const at = new Date(deadline).getTime();
  if (at < now + 3_600_000 || at > now + 30 * 86_400_000 || at > new Date(nightAt).getTime())
    return { ok: false, message: "Voting has to close at least an hour from now and before the night starts." };
  return {
    ok: true,
    payload: { films: picked.map((f) => f.id), night_at: nightAt, deadline },
    preview: {
      title: `Movie night vote for ${formatWhen(nightAt)}`,
      lines: [...picked.map((f) => `${f.title}${f.year ? ` (${f.year})` : ""}`), `Voting closes ${formatWhen(deadline)}`, "Coming along is optional, as always."],
      notifies: ctx.otherNames,
    },
  };
}
