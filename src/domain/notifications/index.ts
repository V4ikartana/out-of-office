/**
 * Inbox wording (NOTIFICATION_DESIGN §1). Deterministic templates, no AI (rule 7). The database
 * stores a privacy-safe generic line per event (used for push later); the inbox renders the fuller
 * plain text here from the event's minimal facts. Humour is a second, optional line and never
 * appears for disputes or anything urgent.
 */
import { formatPaise } from "@/domain/finance";
import { formatWhen } from "@/domain/guests";
import { lookOf } from "@/domain/occasions/looks";
import { absenceText, periodLabel, roleLabel } from "@/domain/staff";
import { formatBusinessDate, formatMonth, formatWeekday, istToday } from "@/lib/dates";

export type EventType =
  | "guest.created"
  | "guest.updated"
  | "guest.cancelled"
  | "proposal.created"
  | "proposal.decided"
  | "settlement.recorded"
  | "settlement.confirmed"
  | "settlement.disputed"
  | "service.absence"
  | "service.absence_cancelled"
  | "service.paid"
  | "expense.added"
  | "expense.corrected"
  | "expense.reversed"
  | "rent.paid"
  | "rent.reversed"
  | "cashback.credited"
  | "cashback.reversed"
  | "settlement.withdrawn"
  | "deposit.recorded"
  | "deposit.reversed"
  | "bill.added"
  | "bill.changed"
  | "bill.skipped"
  | "budget.changed"
  | "calendar.added"
  | "calendar.updated"
  | "calendar.cancelled"
  | "meal.cancelled"
  | "meal.restored"
  | "repair.taken"
  | "repair.stepped_back"
  | "repair.reopened"
  | "repair.wont_fix"
  | "service.added"
  | "service.status"
  | "poll.cancelled"
  | "member.joined"
  | "member.left"
  | "exit.withdrawn"
  | "exit.settled"
  | "document.shared"
  | "occasion.bridge"
  | "occasion.soon"
  | "occasion.today"
  | "occasion.wish"
  | "occasion.idea"
  | "birthday.soon"
  | "birthday.today"
  | "birthday.yours"
  | "away.added"
  | "away.changed"
  | "away.empty";

export interface InboxItem {
  eventType: string;
  actorName: string | null;
  payload: Record<string, unknown>;
  /** Stored generic text, used when an event type isn't known to this version of the app. */
  title: string;
  body: string;
  /** Who is reading, for "your share". */
  viewerId?: string;
  /** Names a resident mentioned in the facts (someone other than the actor). */
  nameOf?: (id: string) => string;
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isSafeInteger(v) ? v : null;
const when = (v: unknown): string => {
  const s = str(v);
  return s && !Number.isNaN(new Date(s).getTime()) ? formatWhen(s) : "soon";
};
const amount = (v: unknown): string => {
  const n = num(v);
  return n !== null && n > 0 ? formatPaise(n) : "a payment";
};

/** ", your share ₹300", or nothing when the reader has no share. */
const share = (item: InboxItem): string => {
  const shares = item.payload.shares;
  if (!item.viewerId || !shares || typeof shares !== "object") return "";
  const n = num((shares as Record<string, unknown>)[item.viewerId]);
  return n !== null && n > 0 ? `, your share ${formatPaise(n)}` : "";
};
/** " (₹900, your share ₹300)", leaving out whatever isn't known. */
const totalAndShare = (item: InboxItem): string => {
  const n = num(item.payload.total_paise);
  return n !== null && n > 0 ? ` (${formatPaise(n)}${share(item)})` : "";
};
const isDate = (v: unknown) => /^\d{4}-\d{2}-\d{2}/.test(str(v));
const onDay = (v: unknown): string => (isDate(v) ? ` on ${formatBusinessDate(str(v).slice(0, 10))}` : "");
const eventWhen = (p: Record<string, unknown>): string => {
  const s = str(p.starts_at);
  if (!s || Number.isNaN(new Date(s).getTime())) return "";
  return `, ${p.all_day === true ? formatBusinessDate(istToday(new Date(s))) : formatWhen(s)}`;
};
/** "Demo Resident A's", for a birthday. */
const whose = (item: InboxItem): string => (str(item.payload.person_id) && item.nameOf ? `${item.nameOf(str(item.payload.person_id))}'s` : "A flatmate's");
const quoted = (v: unknown, fallback: string): string => (str(v) ? `“${str(v)}”` : fallback);
/** "Friday, 8 Jan, dinner", or nothing if it isn't known. */
const mealOn = (date: unknown, meal: unknown): string => (isDate(date) && str(meal) ? `${formatWeekday(str(date).slice(0, 10))}, ${str(meal)}` : "");
const DEPOSIT_KINDS: Record<string, string> = { contribution: "deposit payment", refund: "deposit refund", deduction: "deposit deduction" };
const STAFF_STATUS: Record<string, string> = { paused: "paused", active: "resumed", ended: "ended" };

const OUTCOMES: Record<string, string> = {
  approved: "approved by everyone",
  executed: "approved by everyone",
  rejected: "rejected, so not applied",
  expired: "expired, so not applied",
  withdrawn: "withdrawn, so not applied",
};

/** The plain inbox text, plus the optional humorous line. */
export function renderInbox(item: InboxItem): {
  text: string;
  fun: string | null;
} {
  const actor = item.actorName ?? "Someone";
  const p = item.payload;
  switch (item.eventType as EventType) {
    case "guest.created": {
      const n = num(p.guest_count) ?? 1;
      return {
        text: `${actor} posted a guest notice: ${n === 1 ? "1 guest" : `${n} guests`}, arriving ${when(p.arrival_at)}.`,
        fun: "External stakeholder incoming.",
      };
    }
    case "guest.updated":
      return {
        text: `${actor} updated a guest notice: now arriving ${when(p.arrival_at)}.`,
        fun: "Stakeholder timeline revised.",
      };
    case "guest.cancelled":
      return {
        text: `${actor} cancelled the guest notice for ${when(p.arrival_at)}.`,
        fun: "Stakeholder meeting cancelled. Calendar restored.",
      };
    case "proposal.created":
      return {
        text: `${actor} proposed: ${str(p.title) || "a household change"}. Your approval is needed by ${when(p.expires_at)}. Silence is not approval.`,
        fun: "Steering Committee convened.",
      };
    case "proposal.decided": {
      const outcome = OUTCOMES[str(p.status)] ?? "decided";
      return {
        text: `${str(p.title) || "A proposal"}: ${outcome}.`,
        fun:
          str(p.status) === "approved" || str(p.status) === "executed"
            ? "Motion carried. Minutes filed."
            : null,
      };
    }
    case "settlement.recorded":
      return {
        text: `${actor} recorded paying you ${amount(p.amount_paise)}. Please confirm it or flag it.`,
        fun: "Funds allegedly transferred. Please reconcile.",
      };
    case "settlement.confirmed":
      return {
        text: `${actor} confirmed receiving ${amount(p.amount_paise)}.`,
        fun: "Reconciliation complete.",
      };
    case "settlement.disputed":
      // Disputes stay neutral: no humour.
      return {
        text: `${actor} flagged your recorded payment of ${amount(p.amount_paise)}. Open it to see why.`,
        fun: null,
      };
    case "service.absence": {
      const from = str(p.date_from);
      if (!from) return { text: item.body || item.title, fun: null };
      const t = absenceText(str(p.role), from, str(p.date_to) || from, istToday(new Date()));
      return { text: `${t.plain} (reported by ${actor}).`, fun: t.fun };
    }
    case "service.absence_cancelled":
      return { text: `${roleLabel(str(p.role))} is coming after all (${actor} updated it).`, fun: "Service restored." };
    case "service.paid":
      return {
        text: `${actor} paid the ${roleLabel(str(p.role)).toLowerCase()} ${amount(p.amount_paise)}${str(p.period) ? ` for ${periodLabel(str(p.period))}` : ""}, split as a shared expense.`,
        fun: "Vendor invoice settled.",
      };
    case "expense.added":
      return { text: `${actor} added ${quoted(p.title, "a shared expense")}${totalAndShare(item)}.`, fun: "New line item in the Cost Centre." };
    case "expense.corrected":
      return { text: `${actor} corrected ${quoted(p.title, "a shared expense")}${totalAndShare(item)}. Balances are updated.`, fun: null };
    case "expense.reversed":
      return { text: `${actor} reversed ${quoted(p.title, "a shared expense")}${totalAndShare({ ...item, viewerId: undefined })}. Balances are updated.`, fun: null };
    case "rent.paid":
      return { text: `${actor} paid the rent${isDate(p.month) ? ` for ${formatMonth(str(p.month).slice(0, 7))}` : ""}${share(item)}.`, fun: "Another financial tragedy, handled." };
    case "rent.reversed":
      return { text: `${actor} undid the rent payment${isDate(p.month) ? ` for ${formatMonth(str(p.month).slice(0, 7))}` : ""}. Balances are updated.`, fun: null };
    case "cashback.credited":
      return { text: `${actor} got cashback${num(p.amount_paise) ? ` of ${amount(p.amount_paise)}` : ""} on ${quoted(p.title, "a shared expense")}, so everyone's share went down.`, fun: "Successful cost optimisation." };
    case "cashback.reversed":
      return { text: `Cashback${num(p.amount_paise) ? ` of ${amount(p.amount_paise)}` : ""} on ${quoted(p.title, "a shared expense")} was reversed, so shares went back up.`, fun: null };
    case "settlement.withdrawn":
      return { text: `${actor} withdrew the payment${num(p.amount_paise) ? ` of ${amount(p.amount_paise)}` : ""} they recorded to you. Nothing to confirm.`, fun: null };
    case "deposit.recorded":
    case "deposit.reversed": {
      const kind = DEPOSIT_KINDS[str(p.kind)] ?? "deposit entry";
      const whose = str(p.member_id) && item.nameOf ? ` for ${str(p.member_id) === item.viewerId ? "you" : item.nameOf(str(p.member_id))}` : "";
      const verb = item.eventType === "deposit.recorded" ? "recorded" : "reversed";
      return { text: `${actor} ${verb} a ${kind}${num(p.amount_paise) ? ` of ${amount(p.amount_paise)}` : ""}${whose}.`, fun: null };
    }
    case "bill.added":
    case "bill.changed": {
      const usual = num(p.amount_paise) ? `, usually ${amount(p.amount_paise)}` : "";
      const due = num(p.due_day) ? `, due on day ${num(p.due_day)}` : "";
      return item.eventType === "bill.added"
        ? { text: `${actor} added a recurring bill: ${quoted(p.name, "a household bill")}${usual}${due}.`, fun: "New subscription to reality." }
        : { text: `${actor} changed the recurring bill ${quoted(p.name, "for the house")}${usual}${due}.`, fun: "Vendor pricing revised." };
    }
    case "bill.skipped":
      return { text: `${actor} skipped ${quoted(p.name, "a bill")}${isDate(p.due_date) ? ` due${onDay(p.due_date)}` : ""}.`, fun: null };
    case "budget.changed": {
      const what = str(p.category) ? `the ${str(p.category).replace(/_/g, " ")} budget` : "a budget";
      return { text: num(p.amount_paise) ? `${actor} set ${what} to ${amount(p.amount_paise)} a month.` : `${actor} removed ${what}.`, fun: "Finance has entered the chat." };
    }
    case "calendar.added":
      return { text: `${actor} added ${quoted(p.title, "an event")} to the calendar${eventWhen(p)}.`, fun: "Calendar invite issued. No opt-out analytics." };
    case "calendar.updated":
      return { text: `${actor} changed ${quoted(p.title, "a calendar event")}: now${eventWhen(p).replace(",", "") || " updated"}.`, fun: "Meeting moved." };
    case "calendar.cancelled":
      return { text: `${actor} cancelled ${quoted(p.title, "a calendar event")}${eventWhen(p)}.`, fun: "This meeting could have been nothing." };
    case "meal.cancelled":
      return { text: `${actor} cancelled ${str(p.meal) || "a meal"}${onDay(p.date)}. Plan your own food.`, fun: null };
    case "meal.restored":
      return { text: `${str(p.meal) ? str(p.meal)[0].toUpperCase() + str(p.meal).slice(1) : "A meal"}${onDay(p.date)} is back on (${actor} updated it).`, fun: "Service restored." };
    case "repair.taken":
      return { text: `${actor} is handling ${quoted(p.title, "a repair")}.`, fun: null };
    case "repair.stepped_back":
      return { text: `${actor} can't handle ${quoted(p.title, "a repair")} any more. It needs someone.`, fun: null };
    case "repair.reopened":
      return { text: `${actor} reopened ${quoted(p.title, "a repair")}: it isn't fixed yet.`, fun: null };
    case "repair.wont_fix":
      return { text: `${actor} closed ${quoted(p.title, "a repair")} without a fix. Open it to see why.`, fun: null };
    case "service.added":
      return { text: `${actor} added household help: ${roleLabel(str(p.role)).toLowerCase()}.`, fun: null };
    case "service.status":
      return { text: `${roleLabel(str(p.role))}: ${STAFF_STATUS[str(p.status)] ?? "changed"} (${actor} updated it).`, fun: null };
    case "poll.cancelled":
      return { text: `${actor} cancelled the poll ${quoted(p.question, "they had started")}.`, fun: null };
    case "member.joined":
      return { text: `${actor} joined the household.`, fun: null };
    case "member.left":
      return { text: `${str(p.member_id) && item.nameOf ? item.nameOf(str(p.member_id)) : "A resident"} has moved out.`, fun: null };
    case "exit.withdrawn":
      return { text: `${actor} is staying: their move-out is called off.`, fun: null };
    case "exit.settled":
      return { text: `${str(p.member_id) === item.viewerId && item.viewerId ? "Your" : str(p.member_id) && item.nameOf ? `${item.nameOf(str(p.member_id))}'s` : "A resident's"} move-out is settled in full.`, fun: null };
    case "document.shared":
      return { text: `${actor} shared a document with you.`, fun: null };
    case "occasion.bridge": {
      const leave = num(p.leave), days = num(p.days);
      if (!leave || !days) return { text: item.body || item.title, fun: null };
      const when = isDate(p.from) && isDate(p.to) ? ` (${formatBusinessDate(str(p.from))} to ${formatBusinessDate(str(p.to))})` : "";
      return { text: `Take ${leave} ${leave === 1 ? "day" : "days"} off around ${str(p.name) || "the holiday"} and get ${days} in a row${when}.`, fun: "A rare return on investment." };
    }
    case "occasion.soon": {
      const quiet = p.quiet === true;
      const day = str(p.weekday) || "It";
      return { text: `${p.off === true ? `${day} is off${str(p.name) ? ` for ${str(p.name)}` : ""}.` : `${day} is ${str(p.name) || "a festival"}.`}${quiet ? "" : " Any plans?"}`, fun: null };
    }
    case "occasion.today":
      return { text: `${str(p.name) ? `${str(p.name)}. ` : ""}No office today.`, fun: p.quiet === true ? null : "Officially Out of Office." };
    case "occasion.wish": {
      const look = lookOf(str(p.look));
      const wish = look.greet && look.match?.test(str(p.name)) ? look.greet : str(p.name) ? `Good wishes for ${str(p.name)}` : "Good wishes";
      return { text: `${actor}: ${wish}!`, fun: null };
    }
    case "occasion.idea":
      return { text: `${actor} has an idea for ${str(p.name) || "a day off"}${str(p.idea) ? `: ${quoted(p.idea, "")}` : ""}.`, fun: null };
    case "birthday.soon":
      return { text: `${whose(item)} birthday is${isDate(p.date) ? onDay(p.date) : " coming up"}. You can plan it where they can't see.`, fun: null };
    case "birthday.today":
      return { text: `It's ${whose(item)} birthday today.`, fun: null };
    case "birthday.yours":
      return { text: "Happy birthday! Your flatmates may have left you something.", fun: null };
    case "away.added":
    case "away.changed": {
      if (p.cancelled === true) return { text: `${actor} isn't going away after all.`, fun: null };
      if (p.here === true) return { text: `${actor} is back.`, fun: null };
      const from = mealOn(p.from, p.from_meal), back = mealOn(p.back, p.back_meal);
      if (!from || !back) return { text: item.body || item.title, fun: null };
      return { text: item.eventType === "away.added" ? `${actor} is away from ${from} until ${back}.` : `${actor} changed their dates: away from ${from} until ${back}.`, fun: null };
    }
    case "away.empty": {
      const from = mealOn(p.from, p.from_meal), back = mealOn(p.back, p.back_meal);
      return { text: `Nobody will be home${from && back ? ` from ${from} until ${back}` : " soon"}. Tell the cook and other help.`, fun: null };
    }
    default:
      return { text: item.body || item.title, fun: null };
  }
}

/** Deep links come from the database; only internal paths are ever followed. */
export function safeDeepLink(link: string): string {
  return /^\/(?!\/)[A-Za-z0-9/_?=&%.-]*$/.test(link) ? link : "/inbox";
}

/** A browser push subscription, checked before it's stored (NOTIFICATION_DESIGN §2). */
export interface PushSubscriptionInput {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export function parsePushSubscription(raw: unknown): PushSubscriptionInput | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  const endpoint = typeof r.endpoint === "string" ? r.endpoint : "";
  const p256dh = typeof r.keys?.p256dh === "string" ? r.keys.p256dh : "";
  const auth = typeof r.keys?.auth === "string" ? r.keys.auth : "";
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || endpoint.length > 1000 || url.username || url.password) return null;
  const b64url = /^[A-Za-z0-9_-]+={0,2}$/;
  if (!b64url.test(p256dh) || p256dh.length < 80 || p256dh.length > 100) return null; // 65-byte P-256 key
  if (!b64url.test(auth) || auth.length < 16 || auth.length > 30) return null; // 16-byte secret
  return { endpoint, p256dh, auth };
}
