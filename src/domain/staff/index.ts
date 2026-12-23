/**
 * Managed services (FSD §6.5, BR-STAFF-01): cooks, maids and others who work for the household.
 * Minimum data only: a first name or alias, role, pay cycle, an optional phone stored with their
 * consent, and notes. No ID numbers, photos, location, ratings or scores, anywhere.
 * Pure: no I/O. The database re-checks every rule (migration 0011).
 */
import { MoneyError, parseRupees, type Paise } from "@/domain/finance/money";
import { addDays, isIsoDate } from "@/lib/dates";
import {
  containsCardNumber,
  containsIdNumber,
  CARD_NUMBER_MESSAGE,
  ID_NUMBER_MESSAGE,
} from "@/lib/sensitive";

export const STAFF_ROLES = [
  { role: "cook", label: "Cook" },
  { role: "maid", label: "Maid" },
  { role: "cleaner", label: "Cleaner" },
  { role: "driver", label: "Driver" },
  { role: "other", label: "Other help" },
] as const;
export type StaffRole = (typeof STAFF_ROLES)[number]["role"];

export const PAY_CYCLES = [
  { cycle: "monthly", label: "Monthly" },
  { cycle: "weekly", label: "Weekly" },
  { cycle: "per_visit", label: "Per visit" },
] as const;
export type PayCycle = (typeof PAY_CYCLES)[number]["cycle"];

export const ABSENCE_REASONS = [
  { reason: "leave", label: "On leave" },
  { reason: "unwell", label: "Unwell" },
  { reason: "unknown", label: "Don't know" },
  { reason: "other", label: "Other" },
] as const;
export type AbsenceReason = (typeof ABSENCE_REASONS)[number]["reason"];

export type ProviderStatus = "active" | "paused" | "ended";

const isRole = (v: string): v is StaffRole =>
  STAFF_ROLES.some((r) => r.role === v);
const isCycle = (v: string): v is PayCycle =>
  PAY_CYCLES.some((c) => c.cycle === v);
const isReason = (v: string): v is AbsenceReason =>
  ABSENCE_REASONS.some((r) => r.reason === v);

export const roleLabel = (role: string): string =>
  STAFF_ROLES.find((r) => r.role === role)?.label ?? "Help";

/** A sensitive-data message for free text, or null when it's fine. */
function sensitive(text: string): string | null {
  if (containsIdNumber(text)) return ID_NUMBER_MESSAGE;
  if (containsCardNumber(text)) return CARD_NUMBER_MESSAGE;
  return null;
}

/** Indian mobile numbers only, stored as +91XXXXXXXXXX. */
export function normalisePhone(input: string): string | null {
  const digits = input.replace(/[\s()-]/g, "").replace(/^\+/, "");
  const local = digits.replace(/^(91|0)(?=[6-9]\d{9}$)/, "");
  return /^[6-9]\d{9}$/.test(local) ? `+91${local}` : null;
}

// ── Providers ────────────────────────────────────────────────────────────────
export interface ProviderInput {
  name: string;
  role: string;
  phone: string;
  phoneConsent: boolean;
  payCycle: string;
  notes: string;
}
export type ProviderField =
  "name" | "role" | "phone" | "phoneConsent" | "payCycle" | "notes" | "form";
export interface ProviderDraft {
  displayName: string;
  role: StaffRole;
  phone: string | null;
  payCycle: PayCycle;
  notes: string | null;
}
type Errors<F> = { field: F; message: string }[];

export function buildProvider(
  input: ProviderInput,
):
  | { ok: true; provider: ProviderDraft }
  | { ok: false; errors: Errors<ProviderField> } {
  const errors: Errors<ProviderField> = [];
  const name = input.name.trim();
  if (name.length < 1 || name.length > 60)
    errors.push({
      field: "name",
      message: "Give a first name or an alias, up to 60 characters.",
    });
  else if (sensitive(name))
    errors.push({ field: "name", message: sensitive(name)! });
  if (!isRole(input.role))
    errors.push({ field: "role", message: "Choose what they do." });
  if (!isCycle(input.payCycle))
    errors.push({
      field: "payCycle",
      message: "Choose how often they're paid.",
    });
  let phone: string | null = null;
  if (input.phone.trim()) {
    phone = normalisePhone(input.phone);
    if (!phone)
      errors.push({
        field: "phone",
        message: "Enter a 10-digit Indian mobile number.",
      });
    else if (!input.phoneConsent)
      errors.push({
        field: "phoneConsent",
        message: "Only save their number if they agreed to it.",
      });
  }
  const notes = input.notes.trim();
  if (notes.length > 500)
    errors.push({
      field: "notes",
      message: "Keep notes under 500 characters.",
    });
  else if (notes && sensitive(notes))
    errors.push({ field: "notes", message: sensitive(notes)! });
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    provider: {
      displayName: name,
      role: input.role as StaffRole,
      phone,
      payCycle: input.payCycle as PayCycle,
      notes: notes || null,
    },
  };
}

// ── Weekly schedule ──────────────────────────────────────────────────────────
export const WEEKDAYS = [
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
  "Sun",
] as const; // ISO 1–7

export interface ScheduleSlot {
  weekday: number;
  startTime: string;
  endTime: string;
  tasks: string | null;
}
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function buildScheduleSlot(input: {
  weekday: string;
  start: string;
  end: string;
  tasks: string;
}): { ok: true; slot: ScheduleSlot } | { ok: false; message: string } {
  const weekday = Number(input.weekday);
  if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7)
    return { ok: false, message: "Choose a day." };
  if (!HM.test(input.start) || !HM.test(input.end))
    return { ok: false, message: "Enter start and end times." };
  if (input.end <= input.start)
    return { ok: false, message: "The end has to be after the start." };
  const tasks = input.tasks.trim();
  if (tasks.length > 200)
    return { ok: false, message: "Keep tasks under 200 characters." };
  if (tasks && sensitive(tasks))
    return { ok: false, message: sensitive(tasks)! };
  return {
    ok: true,
    slot: {
      weekday,
      startTime: input.start,
      endTime: input.end,
      tasks: tasks || null,
    },
  };
}

// ── Absences ─────────────────────────────────────────────────────────────────
export interface AbsenceDraft {
  dateFrom: string;
  dateTo: string;
  reason: AbsenceReason | null;
  replacementNote: string | null;
}

/** Up to 31 days, from at most 30 days ago up to a year ahead. A reason is optional. */
export function buildAbsence(
  input: { from: string; to: string; reason: string; note: string },
  { today }: { today: string },
): { ok: true; absence: AbsenceDraft } | { ok: false; message: string } {
  if (!isIsoDate(input.from))
    return { ok: false, message: "Choose the first day they're away." };
  const to = input.to || input.from;
  if (!isIsoDate(to))
    return { ok: false, message: "Choose the last day they're away." };
  if (to < input.from)
    return { ok: false, message: "The last day can't be before the first." };
  if (to > addDays(input.from, 30))
    return { ok: false, message: "Record up to 31 days at a time." };
  if (input.from < addDays(today, -30) || input.from > addDays(today, 365))
    return {
      ok: false,
      message: "Choose a date from the last 30 days up to a year ahead.",
    };
  if (input.reason && !isReason(input.reason))
    return { ok: false, message: "Choose a reason, or leave it blank." };
  const note = input.note.trim();
  if (note.length > 200)
    return {
      ok: false,
      message: "Keep the replacement note under 200 characters.",
    };
  if (note && sensitive(note)) return { ok: false, message: sensitive(note)! };
  return {
    ok: true,
    absence: {
      dateFrom: input.from,
      dateTo: to,
      reason: (input.reason || null) as AbsenceReason | null,
      replacementNote: note || null,
    },
  };
}

/** Dates in the range when a cook is away (shown on the meals screen and cook sheet, FSD-STAFF-01-AC1). */
export function cookAwayDates(
  absences: readonly {
    role: string;
    dateFrom: string;
    dateTo: string;
    status: string;
  }[],
  range: { from: string; to: string },
): Set<string> {
  const out = new Set<string>();
  for (const a of absences) {
    if (a.role !== "cook" || a.status !== "reported") continue;
    for (
      let d = a.dateFrom > range.from ? a.dateFrom : range.from;
      d <= a.dateTo && d <= range.to;
      d = addDays(d, 1)
    )
      out.add(d);
  }
  return out;
}

const shortDay = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  weekday: "short",
  day: "numeric",
  month: "short",
});
const dayText = (d: string) =>
  shortDay.format(new Date(`${d}T00:00:00Z`)).replace(",", "");

function whenText(from: string, to: string, today: string): string {
  if (from === to) {
    if (from === today) return "today";
    if (from === addDays(today, 1)) return "tomorrow";
    return dayText(from);
  }
  return `${dayText(from)} – ${dayText(to)}`;
}

/** Neutral wording: plain first, the joke second and never on its own (BR-UX-02). */
export function absenceText(
  role: string,
  from: string,
  to: string,
  today: string,
): { plain: string; fun: string } {
  const who = roleLabel(role);
  const when = whenText(from, to, today);
  return {
    plain: `${who} unavailable ${when}`,
    fun: `Managed service interruption: ${who.toLowerCase()} unavailable ${when}.`,
  };
}

// ── Pay periods and terms ────────────────────────────────────────────────────
function isoWeek(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  const dow = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dow); // the Thursday of this week decides the year
  const year = t.getUTCFullYear();
  const week = Math.ceil(
    ((t.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7,
  );
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/** The period a payment on this date covers: "2026-12", "2026-W51" or "2026-12-16". */
export function payPeriod(cycle: PayCycle, date: string): string {
  if (cycle === "monthly") return date.slice(0, 7);
  if (cycle === "weekly") return isoWeek(date);
  return date;
}

export function isPeriod(value: string): boolean {
  return (
    /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ||
    /^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/.test(value) ||
    isIsoDate(value)
  );
}

const monthName = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  month: "long",
  year: "numeric",
});
export function periodLabel(period: string): string {
  const w = /^(\d{4})-W(\d{2})$/.exec(period);
  if (w) return `Week ${Number(w[2])}, ${w[1]}`;
  if (/^\d{4}-\d{2}$/.test(period))
    return monthName.format(new Date(`${period}-01T00:00:00Z`));
  return dayText(period);
}

/** The payload of a `staff_terms` proposal: the only way an agreed salary is set or changed (AC3). */
export function buildStaffTerms(input: {
  providerId: string;
  salary: string;
  payCycle: string;
}):
  | {
      ok: true;
      payload: {
        provider_id: string;
        agreed_salary_paise: Paise;
        pay_cycle: PayCycle;
      };
    }
  | { ok: false; message: string } {
  if (!isCycle(input.payCycle))
    return { ok: false, message: "Choose how often they're paid." };
  let paise: Paise;
  try {
    paise = parseRupees(input.salary);
  } catch (e) {
    if (e instanceof MoneyError)
      return { ok: false, message: "Enter the salary in rupees, like 12,000." };
    throw e;
  }
  if (paise <= 0 || paise > 10_000_000)
    return { ok: false, message: "Enter a salary between ₹1 and ₹1,00,000." };
  return {
    ok: true,
    payload: {
      provider_id: input.providerId,
      agreed_salary_paise: paise,
      pay_cycle: input.payCycle,
    },
  };
}

/** Text for sharing an absence to the household's WhatsApp group (manual, nothing is sent by the app). */
export function absenceShareText(
  role: string,
  from: string,
  to: string,
  today: string,
  replacementNote: string | null,
): string {
  const t = absenceText(role, from, to, today);
  return `${t.plain}.${replacementNote ? ` Replacement: ${replacementNote}.` : ""}`;
}
