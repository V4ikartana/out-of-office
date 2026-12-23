/**
 * Add-expense form → validated ExpenseDraft (FSD §5.2). Pure: the browser runs it for the live
 * preview and the server action runs it again on the submitted payload, so both always agree.
 * Amounts arrive as typed rupee strings and are parsed with string arithmetic (D-002).
 */
import { addDays, isIsoDate } from "@/lib/dates";
import { CARD_NUMBER_MESSAGE, containsCardNumber } from "@/lib/sensitive";
import { MoneyError, parseRupees, type Paise } from "./money";
import type { ExpenseDraft } from "./payloads";
import { computeShares, type Shares, type SplitSpec } from "./split";

export const MAX_EXPENSE_PAISE: Paise = 1_00_00_000_00; // ₹1,00,00,000.00 per expense (FSD §2.2)
export const MAX_WEIGHT = 1000;

export const EXPENSE_CATEGORIES = [
  { slug: "groceries", label: "Groceries" },
  { slug: "food_delivery", label: "Food delivery" },
  { slug: "household_supplies", label: "Household supplies" },
  { slug: "utilities", label: "Utilities" },
  { slug: "electricity", label: "Electricity" },
  { slug: "wifi", label: "Wi-Fi" },
  { slug: "gas", label: "Gas" },
  { slug: "water", label: "Water" },
  { slug: "staff", label: "Staff" },
  { slug: "maintenance", label: "Maintenance" },
  { slug: "furniture_assets", label: "Furniture & appliances" },
  { slug: "guests", label: "Guests" },
  { slug: "social", label: "Social" },
  { slug: "rent", label: "Rent" },
  { slug: "deposit", label: "Deposit" },
  { slug: "brokerage", label: "Brokerage" },
  { slug: "other", label: "Other" },
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]["slug"];

export function categoryLabel(slug: string): string {
  return EXPENSE_CATEGORIES.find((c) => c.slug === slug)?.label ?? "Other";
}

export const SPLIT_METHODS = [
  { method: "equal", label: "Equally" },
  { method: "fixed", label: "Exact amounts" },
  { method: "percent", label: "Percentages" },
  { method: "weight", label: "Shares" },
  { method: "item", label: "By item" },
] as const;

export type SplitMethod = (typeof SPLIT_METHODS)[number]["method"];

export interface ExpenseFormItem {
  label: string;
  amount: string;
  participants: string[];
}

/** Everything the form holds, as typed. Member-keyed maps hold raw strings. */
export interface ExpenseFormInput {
  id: string;
  title: string;
  category: string;
  expenseDate: string;
  amount: string;
  /** One payer, or several with amounts when `multiPayer` is on. */
  payerId: string;
  multiPayer: boolean;
  payerAmounts: Record<string, string>;
  method: SplitMethod;
  /** Who shares the cost (equal, fixed, percent, weight). Non-participants are simply left out. */
  participants: string[];
  /** Per-participant value: rupees (fixed), percent (percent) or whole number (weight). */
  values: Record<string, string>;
  items: ExpenseFormItem[];
  notes: string;
}

export type ExpenseField =
  | "title"
  | "category"
  | "expenseDate"
  | "amount"
  | "payers"
  | "participants"
  | "values"
  | "items"
  | "notes"
  | "form";

export interface ExpenseFormError {
  field: ExpenseField;
  message: string;
}

export type ExpenseFormResult =
  | { ok: true; draft: ExpenseDraft; shares: Shares; total: Paise }
  | { ok: false; errors: ExpenseFormError[]; total: Paise | null };

export interface ExpenseFormContext {
  /** Active residents of the household (payers and beneficiaries must come from here). */
  memberIds: readonly string[];
  /** Today in IST, YYYY-MM-DD. */
  today: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "33.33" → 3333 basis points. Up to two decimals, no floats. */
export function parsePercent(input: string): number {
  const cleaned = input.replace(/[%\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) throw new MoneyError(`"${input}" is not a valid percentage (max two decimals)`);
  const [whole, frac = ""] = cleaned.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

function parseAmount(raw: string, label: string, errors: ExpenseFormError[], field: ExpenseField, allowZero = false) {
  const text = raw.trim();
  if (!text) {
    errors.push({ field, message: `Enter ${label}.` });
    return null;
  }
  let paise: Paise;
  try {
    paise = parseRupees(text);
  } catch {
    errors.push({ field, message: /\.\d{3,}/.test(text) ? "Paise only go to two decimal places." : `${capitalise(label)} isn't a valid amount.` });
    return null;
  }
  if (paise < 0 || (paise === 0 && !allowZero)) {
    errors.push({ field, message: `${capitalise(label)} must be more than zero.` });
    return null;
  }
  if (paise > MAX_EXPENSE_PAISE) {
    errors.push({ field, message: "That's more than ₹1 crore. Check for an extra zero." });
    return null;
  }
  return paise;
}

function capitalise(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function rupees(paise: Paise): string {
  const sign = paise < 0 ? "-" : "";
  const abs = Math.abs(paise);
  return `${sign}₹${Math.trunc(abs / 100).toLocaleString("en-IN")}.${String(abs % 100).padStart(2, "0")}`;
}

export function buildExpenseDraft(input: ExpenseFormInput, ctx: ExpenseFormContext): ExpenseFormResult {
  const errors: ExpenseFormError[] = [];
  const members = new Set(ctx.memberIds);

  if (!UUID.test(input.id)) errors.push({ field: "form", message: "This form expired. Reload and try again." });

  const title = input.title.trim();
  if (!title) errors.push({ field: "title", message: "Say what it was for." });
  else if (title.length > 120) errors.push({ field: "title", message: "Keep the description under 120 characters." });
  else if (containsCardNumber(title)) errors.push({ field: "title", message: CARD_NUMBER_MESSAGE });

  const notes = input.notes.trim();
  if (notes.length > 1000) errors.push({ field: "notes", message: "Notes can be up to 1,000 characters." });
  else if (containsCardNumber(notes)) errors.push({ field: "notes", message: CARD_NUMBER_MESSAGE });

  if (!EXPENSE_CATEGORIES.some((c) => c.slug === input.category)) {
    errors.push({ field: "category", message: "Pick a category." });
  }

  if (!isIsoDate(input.expenseDate)) {
    errors.push({ field: "expenseDate", message: "Pick the date it was paid." });
  } else if (input.expenseDate > ctx.today) {
    errors.push({ field: "expenseDate", message: "Expenses are for money already spent, so the date can't be in the future." });
  } else if (input.expenseDate < addDays(ctx.today, -366)) {
    errors.push({ field: "expenseDate", message: "That's more than a year ago. Check the year." });
  }

  const total = parseAmount(input.amount, "the amount", errors, "amount");

  // ── Payers ──
  let payers: { memberId: string; amount: Paise }[] = [];
  if (!input.multiPayer) {
    if (!members.has(input.payerId)) errors.push({ field: "payers", message: "Choose who paid." });
    else if (total !== null) payers = [{ memberId: input.payerId, amount: total }];
  } else {
    let bad = false;
    for (const id of ctx.memberIds) {
      const raw = (input.payerAmounts[id] ?? "").trim();
      if (!raw) continue;
      const paid = parseAmount(raw, "each payer's amount", errors, "payers", true);
      if (paid === null) bad = true;
      else if (paid > 0) payers.push({ memberId: id, amount: paid });
    }
    if (Object.keys(input.payerAmounts).some((id) => !members.has(id) && (input.payerAmounts[id] ?? "").trim())) {
      errors.push({ field: "payers", message: "Only current residents can be payers." });
    }
    if (!bad && payers.length === 0) errors.push({ field: "payers", message: "Enter how much each person paid." });
    else if (!bad && total !== null) {
      const paid = payers.reduce((s, p) => s + p.amount, 0);
      if (paid !== total) {
        errors.push({ field: "payers", message: `Payments add up to ${rupees(paid)}, but the amount is ${rupees(total)}. Off by ${rupees(Math.abs(total - paid))}; totals must match to the paisa.` });
      }
    }
  }

  // ── Split ──
  let split: SplitSpec | null = null;
  const participants = [...new Set(input.participants)].filter((id) => ctx.memberIds.includes(id));
  if (input.participants.some((id) => !members.has(id))) {
    errors.push({ field: "participants", message: "Only current residents can share an expense." });
  }
  const needsParticipants = input.method !== "item";
  if (needsParticipants && participants.length === 0) {
    errors.push({ field: "participants", message: "Choose at least one person to split with." });
  }

  if (needsParticipants && participants.length > 0) {
    switch (input.method) {
      case "equal":
        split = { method: "equal", participants };
        break;
      case "fixed": {
        const amounts: { id: string; amount: Paise }[] = [];
        let bad = false;
        for (const id of participants) {
          const v = parseAmount(input.values[id] ?? "", "each person's amount", errors, "values", true);
          if (v === null) bad = true;
          else amounts.push({ id, amount: v });
        }
        if (!bad && total !== null) {
          const sum = amounts.reduce((s, a) => s + a.amount, 0);
          if (sum !== total) {
            errors.push({ field: "values", message: `Amounts add up to ${rupees(sum)}, but the total is ${rupees(total)}. Off by ${rupees(Math.abs(total - sum))}; totals must match to the paisa.` });
          } else split = { method: "fixed", amounts };
        }
        break;
      }
      case "percent": {
        const basisPoints: { id: string; bp: number }[] = [];
        let bad = false;
        for (const id of participants) {
          try {
            basisPoints.push({ id, bp: parsePercent(input.values[id] ?? "") });
          } catch {
            bad = true;
          }
        }
        if (bad) errors.push({ field: "values", message: "Enter a percentage for everyone (up to two decimals)." });
        else {
          const sum = basisPoints.reduce((s, p) => s + p.bp, 0);
          if (sum !== 10_000) errors.push({ field: "values", message: `Percentages add up to ${(sum / 100).toFixed(2)}%, not 100%.` });
          else split = { method: "percent", basisPoints };
        }
        break;
      }
      case "weight": {
        const weights: { id: string; weight: number }[] = [];
        let bad = false;
        for (const id of participants) {
          const raw = (input.values[id] ?? "").trim();
          const w = /^\d{1,4}$/.test(raw) ? Number(raw) : Number.NaN;
          if (!Number.isInteger(w) || w < 1 || w > MAX_WEIGHT) bad = true;
          else weights.push({ id, weight: w });
        }
        if (bad) errors.push({ field: "values", message: `Shares are whole numbers from 1 to ${MAX_WEIGHT.toLocaleString("en-IN")}.` });
        else split = { method: "weight", weights };
        break;
      }
    }
  }

  if (input.method === "item") {
    const items: { label: string; amount: Paise; participants: string[] }[] = [];
    let bad = false;
    if (input.items.length === 0) {
      errors.push({ field: "items", message: "Add at least one item." });
      bad = true;
    }
    input.items.forEach((item, i) => {
      const label = item.label.trim() || `Item ${i + 1}`;
      if (label.length > 80) {
        errors.push({ field: "items", message: `Item ${i + 1}: keep the name under 80 characters.` });
        bad = true;
      } else if (containsCardNumber(label)) {
        errors.push({ field: "items", message: CARD_NUMBER_MESSAGE });
        bad = true;
      }
      const amount = parseAmount(item.amount, `the price of ${label}`, errors, "items");
      const who = [...new Set(item.participants)].filter((id) => members.has(id));
      if (who.length === 0) {
        errors.push({ field: "items", message: `Choose who shares ${label}.` });
        bad = true;
      }
      if (amount === null) bad = true;
      else items.push({ label, amount, participants: who });
    });
    // Tax, delivery or a discount make the bill differ from the items; computeShares shares that
    // difference in proportion to each person's items.
    if (!bad) split = { method: "item", items };
  }

  if (errors.length > 0 || total === null || split === null) {
    return { ok: false, errors: errors.length ? errors : [{ field: "form", message: "Check the form." }], total };
  }

  let shares: Shares;
  try {
    shares = computeShares(total, split, input.id);
  } catch (e) {
    return { ok: false, errors: [{ field: "values", message: e instanceof MoneyError ? e.message : "These numbers don't add up." }], total };
  }

  // A cost only the payer benefits from is personal: it never enters the shared ledger (BR-FIN-02).
  const net = new Map<string, Paise>();
  for (const p of payers) net.set(p.memberId, (net.get(p.memberId) ?? 0) + p.amount);
  for (const [id, s] of shares) net.set(id, (net.get(id) ?? 0) - s);
  if ([...net.values()].every((v) => v === 0)) {
    return {
      ok: false,
      errors: [{ field: "participants", message: "Only the person who paid benefits, so this is a personal expense. Personal expenses aren't added to the shared ledger." }],
      total,
    };
  }

  const draft: ExpenseDraft = {
    id: input.id,
    title,
    category: input.category,
    expenseDate: input.expenseDate,
    total,
    payers,
    split,
    notes: notes || undefined,
  };
  return { ok: true, draft, shares, total };
}

/** A-06: any payer or beneficiary of a posted expense may reverse it. */
export function canReverseExpense(
  expense: { status: string; payers: { userId: string }[]; shares: { userId: string }[] },
  userId: string,
): boolean {
  return (
    expense.status === "posted" &&
    (expense.payers.some((p) => p.userId === userId) || expense.shares.some((s) => s.userId === userId))
  );
}
