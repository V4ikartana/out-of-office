/**
 * Guest notices (FSD §6.4, BR-GUEST-01). A courtesy notice, not a request: no approval, and nothing
 * about who the guest is is ever required (FSD-GUEST-01-AC4). Pure.
 */
import { CARD_NUMBER_MESSAGE, containsCardNumber } from "@/lib/sensitive";
import { addDays, isIsoDate } from "@/lib/dates";

export const GUEST_TYPES = [
  { type: "friend", label: "Friend" },
  { type: "family", label: "Family" },
  { type: "colleague", label: "Colleague" },
  { type: "service_visit", label: "Service visit" },
  { type: "other", label: "Other" },
] as const;
export type GuestType = (typeof GUEST_TYPES)[number]["type"];

export type GuestStatus = "scheduled" | "updated" | "cancelled";
/** What residents see: the stored status, or completed once the visit is over. */
export type GuestDisplayStatus = GuestStatus | "completed";

const istParts = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const istDateOf = (iso: string) => istParts.format(new Date(iso));

/** Overnight if it runs past 04:00 IST on the day after arrival (FSD §6.4). The database uses the same rule. */
export function isOvernight(
  arrivalAt: string,
  departureAt: string | null,
): boolean {
  if (!departureAt) return false;
  const cutoff = new Date(
    `${addDays(istDateOf(arrivalAt), 1)}T04:00:00+05:30`,
  ).getTime();
  return new Date(departureAt).getTime() > cutoff;
}

/** Ends at departure, or at the end of the arrival day (IST) when no departure is given. */
export function visitEnd(
  arrivalAt: string,
  departureAt: string | null,
): string {
  if (departureAt) return departureAt;
  return new Date(
    `${addDays(istDateOf(arrivalAt), 1)}T00:00:00+05:30`,
  ).toISOString();
}

export function guestDisplayStatus(
  n: { status: GuestStatus; arrivalAt: string; departureAt: string | null },
  now: Date,
): GuestDisplayStatus {
  if (n.status === "cancelled") return "cancelled";
  return now.getTime() >=
    new Date(visitEnd(n.arrivalAt, n.departureAt)).getTime()
    ? "completed"
    : n.status;
}

export interface GuestInput {
  date: string;
  time: string;
  departureDate: string;
  departureTime: string;
  count: string;
  type: string;
  description: string;
}
export type GuestField =
  "date" | "time" | "departure" | "count" | "type" | "description" | "form";
export type GuestResult =
  | {
      ok: true;
      notice: {
        arrivalAt: string;
        departureAt: string | null;
        guestCount: number;
        guestType: GuestType | null;
        description: string | null;
        overnight: boolean;
      };
    }
  | { ok: false; errors: { field: GuestField; message: string }[] };

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Times are typed in IST. Arrival may be up to an hour ago ("just arrived") and up to a year ahead. */
export function buildGuestNotice(
  input: GuestInput,
  ctx: { now: Date },
): GuestResult {
  const errors: { field: GuestField; message: string }[] = [];
  let arrivalAt = "";
  if (!isIsoDate(input.date) || !TIME.test(input.time))
    errors.push({
      field: "date",
      message: "Choose the arrival date and time.",
    });
  else {
    arrivalAt = new Date(`${input.date}T${input.time}:00+05:30`).toISOString();
    const t = new Date(arrivalAt).getTime();
    if (t < ctx.now.getTime() - 3_600_000)
      errors.push({
        field: "date",
        message: "Arrival can be at most an hour ago.",
      });
    else if (t > ctx.now.getTime() + 365 * 86_400_000)
      errors.push({
        field: "date",
        message: "Arrival can be up to a year ahead.",
      });
  }
  let departureAt: string | null = null;
  if (input.departureDate || input.departureTime) {
    const d = input.departureDate || input.date;
    if (!isIsoDate(d) || !TIME.test(input.departureTime))
      errors.push({
        field: "departure",
        message: "Choose a departure date and time, or leave both empty.",
      });
    else {
      departureAt = new Date(
        `${d}T${input.departureTime}:00+05:30`,
      ).toISOString();
      if (arrivalAt && departureAt <= arrivalAt)
        errors.push({
          field: "departure",
          message: "Departure has to be after arrival.",
        });
      else if (
        arrivalAt &&
        new Date(departureAt).getTime() - new Date(arrivalAt).getTime() >
          60 * 86_400_000
      ) {
        errors.push({
          field: "departure",
          message: "Keep a notice to 60 days or less.",
        });
      }
    }
  }
  const countText = input.count.trim() || "1";
  const guestCount = /^\d{1,2}$/.test(countText) ? Number(countText) : NaN;
  if (!(guestCount >= 1 && guestCount <= 20))
    errors.push({ field: "count", message: "Number of guests is 1 to 20." });
  const guestType = input.type
    ? (GUEST_TYPES.find((g) => g.type === input.type)?.type ?? null)
    : null;
  if (input.type && !guestType)
    errors.push({
      field: "type",
      message: "Choose from the list, or leave it as prefer not to say.",
    });
  const description = input.description.trim();
  if (description.length > 280)
    errors.push({
      field: "description",
      message: "Keep it under 280 characters.",
    });
  if (containsCardNumber(description))
    errors.push({ field: "description", message: CARD_NUMBER_MESSAGE });
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    notice: {
      arrivalAt,
      departureAt,
      guestCount,
      guestType,
      description: description || null,
      overnight: isOvernight(arrivalAt, departureAt),
    },
  };
}

const dayTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});
const timeOnly = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "numeric",
  minute: "2-digit",
});
const dayOnly = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  weekday: "short",
  day: "numeric",
  month: "short",
});

/** "Thu, 17 Dec, 7:00 pm" in IST. */
export function formatWhen(iso: string): string {
  return dayTime.format(new Date(iso));
}

/**
 * WhatsApp share text (NOTIFICATION_DESIGN §4.2): count, day and time only, never the description.
 * The app never sends it; the resident shares it themselves.
 */
export function guestShareText(
  n: { status: GuestStatus; arrivalAt: string; guestCount: number },
  link: string,
): string {
  const day = dayOnly.format(new Date(n.arrivalAt));
  if (n.status === "cancelled")
    return `OOO: The guest notice for ${day} is cancelled. ${link}`;
  const guests = n.guestCount === 1 ? "1 guest" : `${n.guestCount} guests`;
  return `OOO: Guest notice — ${guests} expected ${day} around ${timeOnly.format(new Date(n.arrivalAt))}. Details in the app: ${link}`;
}
