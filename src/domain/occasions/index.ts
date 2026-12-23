/**
 * Days off, festivals and birthdays (D-087). Pure: callers pass today's date in India.
 * A holiday closes the office; a festival doesn't, and is never counted as a day off.
 */
import { addDays, isIsoDate } from "@/lib/dates";
import { lookOf, safeLook, suggestLook, type LookKey } from "./looks";

export interface Holiday {
  id: string;
  name: string;
  firstDay: string;
  lastDay: string;
  look: string;
  officeClosed: boolean;
}
export type Answer = "in" | "maybe" | "out";
export const ANSWERS: Record<Answer, string> = { in: "Up for plans", maybe: "Maybe", out: "Not this time" };
export const MAX_DAYS = 7;
/** The card appears a week ahead, and a birthday's planning page two weeks ahead. */
export const CARD_DAYS = 7;
export const PLAN_DAYS = 14;
export const NOTES_DAYS = 7;

const utc = (d: string) => Date.parse(`${d}T00:00:00Z`);
export const daysBetween = (a: string, b: string) => Math.round((utc(b) - utc(a)) / 86_400_000);
export const isWeekend = (d: string) => [0, 6].includes(new Date(utc(d)).getUTCDay());

const offOn = (all: Holiday[]) => (d: string) => isWeekend(d) || all.some((h) => h.officeClosed && h.firstDay <= d && d <= h.lastDay);
/** Walks from a day off to the last day off in that direction. */
const reach = (from: string, step: 1 | -1, off: (d: string) => boolean) => {
  let d = from;
  while (off(addDays(d, step))) d = addDays(d, step);
  return d;
};

export interface Break {
  from: string;
  to: string;
  days: number;
}
/** The unbroken run of days off a holiday sits in. Mirrored by public.holiday_bridge in SQL. */
export function breakAround(h: Holiday, all: Holiday[]): Break | null {
  if (!h.officeClosed) return null;
  const off = offOn(all.some((x) => x.id === h.id) ? all : [...all, h]);
  const from = reach(h.firstDay, -1, off);
  const to = reach(h.lastDay, 1, off);
  return { from, to, days: daysBetween(from, to) + 1 };
}

/**
 * Up to three working days of leave that join days off into a longer run. Only worth saying when it adds at
 * least two days beyond the leave itself; the biggest gain wins, then the least leave, then the earlier run.
 */
export function bestBridge(h: Holiday, all: Holiday[]): (Break & { leave: string[] }) | null {
  const base = breakAround(h, all);
  if (!base) return null;
  const off = offOn(all.some((x) => x.id === h.id) ? all : [...all, h]);
  let best: (Break & { leave: string[] }) | null = null;
  let gain = 1;
  for (let n = 1; n <= 3; n++)
    for (let before = n; before >= 0; before--) {
      let { from, to } = base;
      const leave: string[] = [];
      for (let i = 0; i < before; i++) {
        leave.unshift(addDays(from, -1));
        from = reach(leave[0], -1, off);
      }
      for (let i = before; i < n; i++) {
        leave.push(addDays(to, 1));
        to = reach(leave.at(-1)!, 1, off);
      }
      const days = daysBetween(from, to) + 1;
      if (days - base.days - n > gain) {
        gain = days - base.days - n;
        best = { from, to, days, leave };
      }
    }
  return best;
}

export const covers = (h: Holiday, day: string) => h.firstDay <= day && day <= h.lastDay;
export function windowFor(h: Holiday, today: string): "today" | "before" | null {
  if (covers(h, today)) return "today";
  const away = daysBetween(today, h.firstDay);
  return away > 0 && away <= CARD_DAYS ? "before" : null;
}

export const officeLine = (h: Holiday, today: string) => (h.officeClosed && covers(h, today) && !isWeekend(today) ? "No office today." : null);

export function occasionLabel(h: Holiday): { plain: string; fun: string } {
  const quiet = lookOf(h.look).quiet; // no jokes on these
  if (h.officeClosed) return { fun: quiet ? "Day off" : "Officially Out of Office", plain: "Day off" };
  for (let d = h.firstDay; d <= h.lastDay; d = addDays(d, 1)) if (!isWeekend(d)) return { fun: "Festival", plain: "Festival" };
  return { fun: quiet ? "Weekend festival" : "Out of Office anyway", plain: "Weekend festival" };
}

/** What Home says on the day. The greeting is used only when the entry really is what its look shows. */
export function occasionLine(h: Holiday, today: string): { greeting: string | null; line: string } {
  const look = lookOf(h.look);
  const greeting = look.greet && look.match?.test(h.name) ? look.greet : null;
  const office = officeLine(h, today);
  return { greeting, line: greeting ? (office ?? `It's ${h.name}.`) : [`${h.name}.`, office].filter(Boolean).join(" ") };
}

export type Wearing = { look: LookKey | "birthday"; name: string };
/** What the flat wears on a day. A birthday comes before a holiday. */
export function todaysLook(day: string, holidays: Holiday[], birthdayNames: string[]): Wearing | null {
  if (birthdayNames.length) return { look: "birthday", name: birthdayNames.join(" & ") };
  const h = holidays.find((x) => covers(x, day));
  return h ? { look: safeLook(h.look, h.officeClosed), name: "" } : null;
}

const pad = (n: number) => String(n).padStart(2, "0");
/** A birthday in a given year; 29 February falls on the 28th when there isn't one. Mirrored by public.birthday_on. */
export function birthdayOn(month: number, day: number, year: number): string {
  const d = `${year}-${pad(month)}-${pad(day)}`;
  return isIsoDate(d) ? d : `${year}-02-28`;
}
export function nextBirthday(month: number, day: number, today: string): string {
  const year = Number(today.slice(0, 4));
  const d = birthdayOn(month, day, year);
  return d >= today ? d : birthdayOn(month, day, year + 1);
}

export interface HolidayDraft {
  name: string;
  firstDay: string;
  lastDay: string;
  look: LookKey;
  officeClosed: boolean;
}
export type ParsedLine = { ok: true; line: string; item: HolidayDraft } | { ok: false; line: string; reason: string };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MON = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?";
const DAY = "(\\d{1,2})(?:st|nd|rd|th)?";
const GAP = "[\\s\\-/.]*";
const TO = "\\s*(?:-|–|—|to|and|&|until)\\s*";
const YEAR = "(?:[\\s,\\-/]+(\\d{4})\\b)?";
/** Tried in order; each gives [day, month, year?] parts for the first and last day. */
const SHAPES: [RegExp, (m: RegExpMatchArray) => [string, string, string?][]][] = [
  [new RegExp(`\\b${DAY}${GAP}${MON}${YEAR}${TO}${DAY}${GAP}${MON}${YEAR}`, "i"), (m) => [[m[1], m[2], m[3]], [m[4], m[5], m[6]]]],
  [new RegExp(`\\b${DAY}${TO}${DAY}${GAP}${MON}${YEAR}`, "i"), (m) => [[m[1], m[3], m[4]], [m[2], m[3], m[4]]]],
  [new RegExp(`\\b${DAY}${GAP}${MON}${YEAR}`, "i"), (m) => [[m[1], m[2], m[3]]]],
  [new RegExp(`\\b${MON}\\s*${DAY}${TO}${DAY}\\b(?!\\d)${YEAR}`, "i"), (m) => [[m[2], m[1], m[4]], [m[3], m[1], m[4]]]],
  [new RegExp(`\\b${MON}\\s*${DAY}\\b(?!\\d)${YEAR}`, "i"), (m) => [[m[2], m[1], m[3]]]],
  [/\b(\d{4})-(\d{2})-(\d{2})(?:\s*(?:to|–|—)\s*(\d{4})-(\d{2})-(\d{2}))?\b/, (m) => (m[4] ? [[m[3], m[2], m[1]], [m[6], m[5], m[4]]] : [[m[3], m[2], m[1]]])],
  [/\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/, (m) => [[m[1], m[2], m[3]]]],
];
const WEEKDAY = /(?<!good )\b(mon|tues?|wed(nes)?|thu(rs)?|fri|sat(ur)?|sun)(day)?\b/gi;

function readLine(line: string, today: string): ParsedLine {
  const no = (reason: string): ParsedLine => ({ ok: false, line, reason });
  let text = line.replace(/^\s*(?:[•*\-–]|\d{1,2}[.)])\s+/, "");
  const festival = /\(?\bfestival\b\)?\s*$|\*\s*$/i.test(text);
  if (festival) text = text.replace(/\(?\bfestival\b\)?\s*$|\*\s*$/i, "");
  const shape = SHAPES.map(([re, parts]) => ({ m: text.match(re), parts })).find((s) => s.m);
  if (!shape?.m) return no("There's no date here.");
  const parts = shape.parts(shape.m);
  const month = (s: string) => (/^\d+$/.test(s) ? Number(s) : MONTHS.indexOf(s.slice(0, 3).toLowerCase()) + 1);
  const [a, z] = [parts[0], parts.at(-1)!];
  const at = ([d, m]: [string, string, string?], year: number) => `${year}-${pad(month(m))}-${pad(Number(d))}`;
  const span = (year: number): [string, string] => {
    // "31 Dec to 1 Jan": a year written on one side only belongs to that side.
    const over = a !== z && at(a, year) > at(z, year);
    if (a[2] && z[2]) return [at(a, Number(a[2])), at(z, Number(z[2]))];
    return z[2] ? [at(a, over ? year - 1 : year), at(z, year)] : [at(a, year), at(z, over ? year + 1 : year)];
  };
  const typed = z[2] ?? a[2];
  let [first, last] = span(Number(typed ?? today.slice(0, 4)));
  if (!typed && last < today) [first, last] = span(Number(today.slice(0, 4)) + 1);
  if (!isIsoDate(first) || !isIsoDate(last)) return no("That date doesn't exist.");
  const rest = text.slice(0, shape.m.index) + " " + text.slice(shape.m.index! + shape.m[0].length);
  // Weekday names beside the date go, except in "Good Friday".
  const name = rest
    .replace(WEEKDAY, " ")
    .replace(/\(\s*\)/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,:;|–—\-]+|[\s,:;|–—\-]+$/g, "");
  if (!name) return no("There's no name here.");
  if (name.length > 60) return no("That name is too long. 60 letters at most.");
  if (last < first) return no("The last day is before the first.");
  if (daysBetween(first, last) >= MAX_DAYS) return no("A day off can last 7 days at most.");
  if (last < today) return no("That's in the past.");
  return { ok: true, line, item: { name, firstDay: first, lastDay: last, look: suggestLook(name, !festival), officeClosed: !festival } };
}

/** Reads a pasted list, one entry a line. Lines it can't read come back with the reason; the rest still count. */
export function parseHolidayList(text: string, today: string): ParsedLine[] {
  const seen: HolidayDraft[] = [];
  return text
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .slice(0, 60)
    .map((l) => {
      const r = readLine(l.trim(), today);
      if (!r.ok) return r;
      const clash = seen.find((s) => s.firstDay <= r.item.lastDay && r.item.firstDay <= s.lastDay);
      if (clash) return { ok: false, line: r.line, reason: `That overlaps ${clash.name}.` };
      seen.push(r.item);
      return r;
    });
}
