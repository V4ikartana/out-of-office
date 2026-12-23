/**
 * Cashback forms (FSD §5.3, BR-FIN-03). Pure: run in the browser for live hints and again in the
 * server action. Expected cashback is information only; credited cashback books a journal that
 * shares the saving the same way the expense was split. Rates and caps are never constants here.
 *
 * Who may act (D-022): the cardholder who received the reward (a payer of the expense). Confirming
 * for someone else with evidence (A-07) waits for private receipt storage.
 */
import { CARD_NUMBER_MESSAGE, containsCardNumber } from "@/lib/sensitive";
import { parsePercent } from "./expense-form";
import type { ExpenseInput } from "./ledger";
import { formatPaise, parseRupees, type Paise } from "./money";
import { cashbackRpcEntries } from "./payloads";

export const MAX_PROGRAM_LABEL = 40;

export const CASHBACK_STATUS_LABELS = {
  expected: "Expected",
  credited: "Credited",
  partially_credited: "Partly credited",
  reversed: "Clawed back",
  rejected: "Didn't arrive",
} as const;

export type CashbackStatus = keyof typeof CASHBACK_STATUS_LABELS;

export function cashbackStatusLabel(status: string): string {
  return CASHBACK_STATUS_LABELS[status as CashbackStatus] ?? status;
}

export interface CashbackExpense extends ExpenseInput {
  status: "posted" | "reversed";
  /** Cashback already credited on this expense, across every reward on it. */
  creditedOnExpense: Paise;
}

export type CashbackField = "program" | "value" | "amount" | "form";
type Errors = { field: CashbackField; message: string }[];

/** How much more cashback this expense can take before it would be free (or better). */
export function cashbackHeadroom(
  expense: Pick<CashbackExpense, "total" | "creditedOnExpense">,
): Paise {
  return Math.max(0, expense.total - expense.creditedOnExpense);
}

function amountFrom(
  raw: string,
  errors: Errors,
  field: CashbackField,
  cap: Paise,
  capMessage: string,
): Paise | null {
  const t = raw.trim();
  if (!t) {
    errors.push({ field, message: "Enter the amount." });
    return null;
  }
  let p: Paise;
  try {
    p = parseRupees(t);
  } catch {
    errors.push({
      field,
      message: /\.\d{3,}/.test(t)
        ? "Paise only go to two decimal places."
        : "That isn't a valid amount.",
    });
    return null;
  }
  if (p <= 0) {
    errors.push({ field, message: "The amount must be more than zero." });
    return null;
  }
  if (p > cap) {
    errors.push({ field, message: capMessage });
    return null;
  }
  return p;
}

export interface ExpectedCashbackInput {
  program: string;
  mode: "amount" | "percent";
  value: string;
}

export type ExpectedCashbackResult =
  | {
      ok: true;
      reward: {
        program: string | null;
        rateBp: number | null;
        expectedPaise: Paise;
      };
    }
  | { ok: false; errors: Errors };

export function buildExpectedCashback(
  input: ExpectedCashbackInput,
  ctx: {
    meId: string;
    expense: CashbackExpense;
    existingRecipientIds: readonly string[];
  },
): ExpectedCashbackResult {
  const errors: Errors = [];
  const { expense } = ctx;
  if (expense.status !== "posted")
    errors.push({
      field: "form",
      message: "This expense was reversed, so it can't earn cashback.",
    });
  if (!expense.payers.some((p) => p.memberId === ctx.meId)) {
    errors.push({
      field: "form",
      message: "Only someone who paid for this expense can add cashback on it.",
    });
  }
  if (ctx.existingRecipientIds.includes(ctx.meId)) {
    errors.push({
      field: "form",
      message:
        "You've already added cashback on this expense. Update that one instead.",
    });
  }

  const program = input.program.trim();
  if (program.length > MAX_PROGRAM_LABEL) {
    errors.push({
      field: "program",
      message: `Keep the name under ${MAX_PROGRAM_LABEL} characters.`,
    });
  } else if (containsCardNumber(program)) {
    errors.push({ field: "program", message: CARD_NUMBER_MESSAGE });
  }

  const headroom = cashbackHeadroom(expense);
  let rateBp: number | null = null;
  let expected: Paise | null = null;
  if (input.mode === "percent") {
    const t = input.value.trim();
    if (!t)
      errors.push({ field: "value", message: "Enter the cashback rate." });
    else {
      try {
        rateBp = parsePercent(t);
      } catch {
        errors.push({
          field: "value",
          message: "Use a percentage like 5 or 2.5.",
        });
      }
      if (rateBp !== null && (rateBp <= 0 || rateBp > 10_000)) {
        errors.push({
          field: "value",
          message: "The rate must be more than 0% and at most 100%.",
        });
        rateBp = null;
      }
      if (rateBp !== null) {
        // Rounded down: an expectation should never overstate the saving.
        expected = Math.floor((expense.total * rateBp) / 10_000);
        if (expected === 0)
          errors.push({
            field: "value",
            message: "That rate comes to less than one paisa.",
          });
        else if (expected > headroom) {
          errors.push({
            field: "value",
            message: `That's more than the expense has left for cashback (${formatPaise(headroom)}).`,
          });
        }
      }
    }
  } else {
    expected = amountFrom(
      input.value,
      errors,
      "value",
      headroom,
      `That's more than the expense has left for cashback (${formatPaise(headroom)}).`,
    );
  }

  if (errors.length || expected === null) return { ok: false, errors };
  return {
    ok: true,
    reward: { program: program || null, rateBp, expectedPaise: expected },
  };
}

export interface RewardState {
  id: string;
  recipientId: string;
  creditedPaise: Paise;
  status: string;
}

export type CashbackBookingResult =
  | {
      ok: true;
      delta: Paise;
      entries: { user_id: string; amount_paise: Paise }[];
    }
  | { ok: false; errors: Errors };

function bookingChecks(
  ctx: { meId: string; reward: RewardState; expense: CashbackExpense },
  errors: Errors,
) {
  if (ctx.reward.recipientId !== ctx.meId) {
    errors.push({
      field: "form",
      message: "Only the person who received this cashback can update it.",
    });
  }
  if (ctx.expense.status !== "posted")
    errors.push({ field: "form", message: "This expense was reversed." });
}

/** Confirm cashback that actually arrived (all or part of what was expected). */
export function buildCashbackCredit(
  input: { amount: string },
  ctx: { meId: string; reward: RewardState; expense: CashbackExpense },
): CashbackBookingResult {
  const errors: Errors = [];
  bookingChecks(ctx, errors);
  const headroom = cashbackHeadroom(ctx.expense);
  const amount = amountFrom(
    input.amount,
    errors,
    "amount",
    headroom,
    headroom === 0
      ? "This expense already has cashback equal to its full amount."
      : `Cashback can't be more than what's left on the expense (${formatPaise(headroom)}).`,
  );
  if (errors.length || amount === null) return { ok: false, errors };
  return {
    ok: true,
    delta: amount,
    entries: cashbackRpcEntries({
      expense: ctx.expense,
      recipientId: ctx.reward.recipientId,
      delta: amount,
      previouslyCredited: ctx.expense.creditedOnExpense,
    }),
  };
}

/** The card issuer took back some or all of a credited reward. */
export function buildCashbackReversal(
  input: { amount: string },
  ctx: { meId: string; reward: RewardState; expense: CashbackExpense },
): CashbackBookingResult {
  const errors: Errors = [];
  bookingChecks(ctx, errors);
  if (ctx.reward.creditedPaise === 0)
    errors.push({
      field: "form",
      message: "Nothing has been credited on this reward yet.",
    });
  const amount = amountFrom(
    input.amount,
    errors,
    "amount",
    ctx.reward.creditedPaise,
    `Only ${formatPaise(ctx.reward.creditedPaise)} was credited on this reward.`,
  );
  if (errors.length || amount === null) return { ok: false, errors };
  return {
    ok: true,
    delta: -amount,
    entries: cashbackRpcEntries({
      expense: ctx.expense,
      recipientId: ctx.reward.recipientId,
      delta: -amount,
      previouslyCredited: ctx.expense.creditedOnExpense,
    }),
  };
}

/** 2500 → "25%", 250 → "2.5%", 1 → "0.01%". Integer maths. */
export function formatRate(bp: number): string {
  const frac =
    bp % 100 === 0
      ? ""
      : `.${String(bp % 100)
          .padStart(2, "0")
          .replace(/0$/, "")}`;
  return `${Math.trunc(bp / 100)}${frac}%`;
}
