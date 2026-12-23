/**
 * Push delivery rules (push design spec, 2026-12-16). Pure: no I/O. The database mirrors
 * backoffMinutes in SQL; tests/db/push.test.ts checks the two agree.
 */

/**
 * These buzz phones straight away: household choice B, plus changes to money and shared plans (D-082).
 * Everything else waits for the digest.
 */
export const ESSENTIAL_EVENTS = [
  "guest.created",
  "guest.updated",
  "guest.cancelled",
  "service.absence",
  "service.absence_cancelled",
  "settlement.recorded",
  "settlement.disputed",
  "bill.due",
  "proposal.created",
  "poll.created",
  "repair.urgent",
  "push.test",
  "expense.added",
  "expense.corrected",
  "expense.reversed",
  "service.paid",
  "rent.paid",
  "rent.reversed",
  "settlement.withdrawn",
  "deposit.recorded",
  "deposit.reversed",
  "calendar.added",
  "calendar.updated",
  "calendar.cancelled",
  "meal.cancelled",
  "meal.restored",
  "service.status",
  "member.joined",
  "member.left",
  "occasion.bridge",
  "occasion.soon",
  "occasion.today",
  "occasion.wish",
  "birthday.soon",
  "birthday.today",
  "birthday.yours",
  "away.added",
  "away.empty",
] as const;

export function isEssential(eventType: string): boolean {
  return (ESSENTIAL_EVENTS as readonly string[]).includes(eventType);
}

export const DIGEST_HOUR_IST = 20;

const BACKOFF = [1, 5, 30, 120];

/** Minutes to wait after failed attempt number `attempt` (1-based), or null to give up. */
export function backoffMinutes(attempt: number): number | null {
  return BACKOFF[attempt - 1] ?? null;
}

export type PushOutcome = "sent" | "gone" | "retry" | "drop";

/**
 * What a push service's answer means. `null` is a network error or timeout.
 * gone: the phone unsubscribed, so forget it. drop: our request is wrong; retrying won't help.
 */
export function classifyPushResponse(status: number | null): PushOutcome {
  if (status === null) return "retry";
  if (status >= 200 && status < 300) return "sent";
  if (status === 404 || status === 410) return "gone";
  if (status === 429 || status >= 500) return "retry";
  return "drop";
}

/** The evening digest: a count, never what happened. */
export function digestText(count: number): { title: string; body: string } {
  return count === 1
    ? { title: "OOO", body: "1 household update today. Open OOO to see it." }
    : { title: "OOO", body: `${count} household updates today. Open OOO to see them.` };
}

/** Categories a resident can switch off. Urgent repairs always come through, so they have no switch. */
export const PUSH_CATEGORIES = [
  { id: "guests", label: "Guest notices" },
  { id: "staff", label: "Household help: absences, pay and changes" },
  { id: "finance", label: "Money: shared expenses, payments, rent and bills" },
  { id: "decisions", label: "Votes and proposals" },
  { id: "calendar", label: "Calendar events" },
  { id: "kitchen", label: "Meals cancelled or back on" },
  { id: "occasions", label: "Days off and birthdays" },
] as const;
