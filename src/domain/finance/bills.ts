/**
 * Recurring bill templates (FSD §6.2). Pure. A template shared by everyone is active at once; one
 * shared by only some of us, or a change to who shares an active one, goes through a
 * `recurring_split` proposal everyone approves. Each due date becomes an instance someone pays
 * (posting a normal expense) or skips with a reason.
 */
import { EXPENSE_CATEGORIES } from "./expense-form";
import { parseRupees } from "./money";

export const CADENCES = [
  { cadence: "monthly", label: "Every month", months: 1 },
  { cadence: "bimonthly", label: "Every two months", months: 2 },
  { cadence: "quarterly", label: "Every three months", months: 3 },
  { cadence: "yearly", label: "Every year", months: 12 },
] as const;
export type Cadence = (typeof CADENCES)[number]["cadence"];
export type BillInstanceStatus = "open" | "paid" | "skipped";
export type BillState = "upcoming" | "due" | "overdue" | "paid" | "skipped";

export const BILL_STATE_LABELS: Record<BillState, string> = {
  upcoming: "Upcoming",
  due: "Due soon",
  overdue: "Overdue",
  paid: "Paid",
  skipped: "Skipped",
};

export interface BillTemplateInput {
  name: string;
  category: string;
  expected: string;
  cadence: string;
  dueDay: string;
  startMonth: string;
  payerId: string;
  participants: string[];
  reminderDays: string;
}
export type BillField = keyof BillTemplateInput;

export function buildBillTemplate(
  input: BillTemplateInput,
  ctx: { memberIds: string[]; currentMonth: string },
):
  | {
      ok: true;
      template: {
        name: string;
        category: string;
        expectedPaise: number | null;
        cadence: Cadence;
        dueDay: number;
        startMonth: string;
        payerId: string | null;
        participants: string[];
        reminderDays: number;
        everyone: boolean;
      };
    }
  | { ok: false; field: BillField; message: string } {
  const name = input.name.trim().replace(/\s+/g, " ");
  if (!name || name.length > 80) return { ok: false, field: "name", message: "Name the bill, up to 80 characters." };
  if (!EXPENSE_CATEGORIES.some((c) => c.slug === input.category)) return { ok: false, field: "category", message: "Choose a category." };
  let expectedPaise: number | null = null;
  if (input.expected.trim()) {
    try {
      expectedPaise = parseRupees(input.expected);
    } catch {
      return { ok: false, field: "expected", message: "Enter the usual amount in rupees, or leave it blank if it varies." };
    }
    if (expectedPaise <= 0 || expectedPaise > 100_000_000) return { ok: false, field: "expected", message: "Enter an amount above zero." };
  }
  const cadence = CADENCES.find((c) => c.cadence === input.cadence)?.cadence;
  if (!cadence) return { ok: false, field: "cadence", message: "Choose how often it comes." };
  const dueDay = Number(input.dueDay);
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 28) return { ok: false, field: "dueDay", message: "Pick a due day from 1 to 28." };
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.startMonth) || input.startMonth < ctx.currentMonth)
    return { ok: false, field: "startMonth", message: "Start this month or later." };
  const payerId = input.payerId || null;
  if (payerId && !ctx.memberIds.includes(payerId)) return { ok: false, field: "payerId", message: "Choose someone in the household, or nobody." };
  const participants = [...new Set(input.participants)];
  if (participants.length < 2 || participants.some((p) => !ctx.memberIds.includes(p)))
    return { ok: false, field: "participants", message: "Pick at least two people who share it." };
  const reminderDays = Number(input.reminderDays || "3");
  if (!Number.isInteger(reminderDays) || reminderDays < 0 || reminderDays > 14)
    return { ok: false, field: "reminderDays", message: "Remind 0 to 14 days before." };
  return {
    ok: true,
    template: {
      name,
      category: input.category,
      expectedPaise,
      cadence,
      dueDay,
      startMonth: `${input.startMonth}-01`,
      payerId,
      participants: ctx.memberIds.filter((m) => participants.includes(m)),
      reminderDays,
      everyone: ctx.memberIds.every((m) => participants.includes(m)),
    },
  };
}

/** Same rule as public.is_bill_month() in migration 0023. Both dates are firsts of months. */
export function isBillMonth(cadence: Cadence, startMonth: string, month: string): boolean {
  if (month < startMonth) return false;
  const [sy, sm] = startMonth.split("-").map(Number);
  const [y, m] = month.split("-").map(Number);
  const step = CADENCES.find((c) => c.cadence === cadence)!.months;
  return ((y - sy) * 12 + (m - sm)) % step === 0;
}

export function billState(i: { dueDate: string; status: BillInstanceStatus }, today: string, reminderDays: number): BillState {
  if (i.status !== "open") return i.status;
  if (today > i.dueDate) return "overdue";
  const [y, m, d] = i.dueDate.split("-").map(Number);
  const remindFrom = new Date(Date.UTC(y, m - 1, d - reminderDays)).toISOString().slice(0, 10);
  return today >= remindFrom ? "due" : "upcoming";
}
