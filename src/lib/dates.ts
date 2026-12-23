/**
 * Business dates are computed in Asia/Kolkata (D-018). Store UTC, show IST.
 * Pure: callers pass the clock in, so server components can read it after `io()`.
 */
const IST = "Asia/Kolkata";

const ymd = new Intl.DateTimeFormat("en-CA", {
  timeZone: IST,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Today's business date in IST as YYYY-MM-DD. */
export function istToday(now: Date): string {
  return ymd.format(now);
}

/** Add whole days to a YYYY-MM-DD date (calendar arithmetic, no time zone involved). */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return (
    t.getUTCFullYear() === y &&
    t.getUTCMonth() === m - 1 &&
    t.getUTCDate() === d
  );
}

const longDate = new Intl.DateTimeFormat("en-IN", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
  year: "numeric",
});

/** "16 Dec 2026" for a YYYY-MM-DD business date. */
export function formatBusinessDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return longDate.format(new Date(Date.UTC(y, m - 1, d)));
}

const monthName = new Intl.DateTimeFormat("en-IN", {
  timeZone: "UTC",
  month: "long",
  year: "numeric",
});

/** "December 2026" for a YYYY-MM-DD date. */
export function formatMonth(date: string): string {
  const [y, m] = date.split("-").map(Number);
  return monthName.format(new Date(Date.UTC(y, m - 1, 1)));
}

const ymdhm = new Intl.DateTimeFormat("en-CA", {
  timeZone: IST,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "2026-12-16 09:55" in IST for a stored UTC timestamp (exports, audit lines). */
export function formatIstDateTime(iso: string): string {
  const parts = Object.fromEntries(
    ymdhm.formatToParts(new Date(iso)).map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

/** The IST business month ("YYYY-MM") of a stored UTC timestamp. */
export function istMonthOf(iso: string): string {
  return istToday(new Date(iso)).slice(0, 7);
}

/** A "YYYY-MM" month string with a real month number. */
export function isMonth(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/** Shift a "YYYY-MM" month by whole months. */
export function addMonths(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + delta, 1));
  return t.toISOString().slice(0, 7);
}

const weekdayDate = new Intl.DateTimeFormat("en-IN", {
  timeZone: "UTC",
  weekday: "long",
  day: "numeric",
  month: "short",
});

/** "Thursday, 17 Dec" for a YYYY-MM-DD business date. */
export function formatWeekday(date: string): string {
  return weekdayDate.format(new Date(`${date}T00:00:00Z`));
}
