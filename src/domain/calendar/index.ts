/**
 * Household calendar (FSD §6.6, BR-CAL-01). Pure. Events are derived from household records,
 * one per source record, so a change to the source is the change to the event (FSD-CAL-01-AC1).
 * Nothing is imported from personal calendars (FSD-CAL-01-AC2).
 */
import { CARD_NUMBER_MESSAGE, containsCardNumber } from "@/lib/sensitive";
import { addDays, isIsoDate } from "@/lib/dates";

export type EventSource = "social" | "guest" | "rent" | "proposal" | "move_in" | "meal" | "staff";

export const SOURCE_LABELS: Record<EventSource, string> = {
  social: "Social",
  guest: "Guest notice",
  rent: "Rent",
  proposal: "Decision deadline",
  move_in: "Move-in task",
  meal: "Meal",
  staff: "Staff",
};

export interface CalendarEvent {
  /** `source:recordId[:part]`, stable across exports, so calendar apps update instead of duplicating. */
  uid: string;
  source: EventSource;
  title: string;
  allDay: boolean;
  /** All-day: YYYY-MM-DD (IST business date). Timed: UTC ISO instant. */
  start: string;
  end: string | null;
  location: string | null;
  description: string | null;
  href: string | null;
  /** Cancelled source records stay on the calendar as the same event (FSD-CAL-01-AC1, FSD-GUEST-01-AC2). */
  cancelled?: boolean;
}

/** IST business date of an event, for grouping and range checks. */
export function eventDate(e: Pick<CalendarEvent, "allDay" | "start">): string {
  if (e.allDay) return e.start;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(e.start));
}

/** Sorted by date, then all-day first, then time; only events from `from` to `to` inclusive. */
export function agenda(
  events: readonly CalendarEvent[],
  range: { from: string; to: string },
): CalendarEvent[] {
  return events
    .filter((e) => {
      const d = eventDate(e);
      return d >= range.from && d <= range.to;
    })
    .sort((a, b) => {
      const da = eventDate(a);
      const db = eventDate(b);
      if (da !== db) return da < db ? -1 : 1;
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      if (a.start !== b.start) return a.start < b.start ? -1 : 1;
      return a.uid < b.uid ? -1 : 1;
    });
}

export function groupByDate(
  events: readonly CalendarEvent[],
): { date: string; events: CalendarEvent[] }[] {
  const out: { date: string; events: CalendarEvent[] }[] = [];
  for (const e of events) {
    const d = eventDate(e);
    const last = out[out.length - 1];
    if (last && last.date === d) last.events.push(e);
    else out.push({ date: d, events: [e] });
  }
  return out;
}

// ── Manual social events ────────────────────────────────────────────────────
export interface SocialEventInput {
  title: string;
  date: string;
  allDay: boolean;
  startTime: string;
  endTime: string;
  location: string;
  description: string;
}
export type SocialField =
  | "title"
  | "date"
  | "startTime"
  | "endTime"
  | "location"
  | "description"
  | "form";
export type SocialResult =
  | {
      ok: true;
      event: {
        title: string;
        allDay: boolean;
        startsAt: string;
        endsAt: string | null;
        location: string | null;
        description: string | null;
      };
    }
  | { ok: false; errors: { field: SocialField; message: string }[] };

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Times are typed in IST. All-day events store midnight IST of the date as `startsAt`.
 * Yesterday is still allowed so an event that just happened can be corrected.
 */
export function buildSocialEvent(
  input: SocialEventInput,
  ctx: { today: string },
): SocialResult {
  const errors: { field: SocialField; message: string }[] = [];
  const title = input.title.trim().replace(/\s+/g, " ");
  if (!title) errors.push({ field: "title", message: "Give it a name." });
  else if (title.length > 80)
    errors.push({
      field: "title",
      message: "Keep the name under 80 characters.",
    });
  if (!isIsoDate(input.date))
    errors.push({ field: "date", message: "Choose a date." });
  else if (input.date < addDays(ctx.today, -1))
    errors.push({ field: "date", message: "That date has passed." });
  else if (input.date > addDays(ctx.today, 366))
    errors.push({ field: "date", message: "Add events up to a year ahead." });
  let startsAt = "";
  let endsAt: string | null = null;
  if (input.allDay) {
    if (isIsoDate(input.date))
      startsAt = new Date(`${input.date}T00:00:00+05:30`).toISOString();
  } else {
    if (!TIME.test(input.startTime))
      errors.push({ field: "startTime", message: "Choose a start time." });
    else if (isIsoDate(input.date))
      startsAt = new Date(
        `${input.date}T${input.startTime}:00+05:30`,
      ).toISOString();
    if (input.endTime) {
      if (!TIME.test(input.endTime))
        errors.push({ field: "endTime", message: "Choose an end time." });
      else if (TIME.test(input.startTime) && input.endTime <= input.startTime) {
        errors.push({
          field: "endTime",
          message: "The end has to be after the start (same day).",
        });
      } else if (isIsoDate(input.date))
        endsAt = new Date(
          `${input.date}T${input.endTime}:00+05:30`,
        ).toISOString();
    }
  }
  const location = input.location.trim();
  if (location.length > 80)
    errors.push({
      field: "location",
      message: "Keep the place under 80 characters.",
    });
  const description = input.description.trim();
  if (description.length > 500)
    errors.push({
      field: "description",
      message: "Keep the description under 500 characters.",
    });
  for (const [field, text] of [
    ["title", title],
    ["location", location],
    ["description", description],
  ] as const) {
    if (containsCardNumber(text))
      errors.push({ field, message: CARD_NUMBER_MESSAGE });
  }
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    event: {
      title,
      allDay: input.allDay,
      startsAt,
      endsAt,
      location: location || null,
      description: description || null,
    },
  };
}

// ── iCalendar export (RFC 5545) ─────────────────────────────────────────────
function escapeText(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** Fold lines longer than 75 octets (UTF-8), continuing with CRLF + space. */
function fold(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    const limit = parts.length === 0 ? 75 : 74; // continuation lines start with a space
    if (size + n > limit) {
      parts.push(current);
      current = "";
      size = 0;
    }
    current += ch;
    size += n;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

const utcStamp = (iso: string) =>
  iso.replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const dateValue = (d: string) => d.replace(/-/g, "");

/** A complete VCALENDAR. Only shared household events are passed in (FSD-CAL-01-AC3). */
export function toIcs(
  events: readonly CalendarEvent[],
  ctx: { now: Date; host: string },
): string {
  const stamp = utcStamp(ctx.now.toISOString());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//OOO//Household calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:OOO household",
  ];
  for (const e of events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.uid.replace(/[^A-Za-z0-9:_-]/g, "")}@${ctx.host}`,
      `DTSTAMP:${stamp}`,
    );
    if (e.allDay) {
      lines.push(
        `DTSTART;VALUE=DATE:${dateValue(e.start)}`,
        // An all-day event's end is its last day (YYYY-MM-DD); iCalendar wants the day after.
        `DTEND;VALUE=DATE:${dateValue(addDays(e.end && /^\d{4}-\d{2}-\d{2}$/.test(e.end) ? e.end : e.start, 1))}`,
      );
    } else {
      lines.push(`DTSTART:${utcStamp(new Date(e.start).toISOString())}`);
      if (e.end) lines.push(`DTEND:${utcStamp(new Date(e.end).toISOString())}`);
    }
    lines.push(
      `SUMMARY:${escapeText(e.title)}`,
      `CATEGORIES:${escapeText(SOURCE_LABELS[e.source])}`,
      `STATUS:${e.cancelled ? "CANCELLED" : "CONFIRMED"}`,
    );
    if (e.location) lines.push(`LOCATION:${escapeText(e.location)}`);
    if (e.description) lines.push(`DESCRIPTION:${escapeText(e.description)}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** The Monday on or before `date` (YYYY-MM-DD), for the week view (D-062). */
export function weekStart(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7; // Mon=0 … Sun=6
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

/** Seven days from a Monday, each with its events (an empty list for a free day). */
export function weekGrid(monday: string, events: readonly CalendarEvent[]): { date: string; events: CalendarEvent[] }[] {
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${monday}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    return d.toISOString().slice(0, 10);
  });
  const by = new Map(groupByDate(agenda(events, { from: days[0], to: days[6] })).map((g) => [g.date, g.events]));
  return days.map((date) => ({ date, events: by.get(date) ?? [] }));
}
