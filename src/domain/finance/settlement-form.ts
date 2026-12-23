/**
 * Record-a-payment form → validated settlement (FSD §5.4.2). Pure: used for the live hints in the
 * browser and re-run by the server action. Recording never moves balances; the recipient's
 * confirmation does (D-004, D-005).
 */
import { CARD_NUMBER_MESSAGE, containsCardNumber } from "@/lib/sensitive";
import { MAX_EXPENSE_PAISE } from "./expense-form";
import { formatPaise, parseRupees, type Paise } from "./money";
import type { Transfer } from "./settlement";

export const PAYMENT_METHODS = [
  { method: "upi", label: "UPI" },
  { method: "cash", label: "Cash" },
  { method: "bank_transfer", label: "Bank transfer" },
  { method: "other", label: "Other" },
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number]["method"];

export function paymentMethodLabel(method: string): string {
  return PAYMENT_METHODS.find((m) => m.method === method)?.label ?? "Other";
}

export const MAX_REFERENCE = 60;

export interface SettlementFormInput {
  id: string;
  toId: string;
  amount: string;
  method: string;
  reference: string;
}

export type SettlementField = "toId" | "amount" | "method" | "reference" | "form";

export type SettlementFormResult =
  | {
      ok: true;
      settlement: { id: string; toId: string; amount: Paise; method: PaymentMethod; reference: string | null };
      /** Advisory only: paying more than you owe is allowed (FSD §5.4.2). */
      warning: string | null;
    }
  | { ok: false; errors: { field: SettlementField; message: string }[] };

export interface SettlementFormContext {
  meId: string;
  /** Residents who can receive a payment (active or departing). */
  memberIds: readonly string[];
  /** The current suggested settle-up, to warn about overpaying. */
  plan: readonly Transfer[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What the suggested plan says `from` should pay `to` (0 if nothing). */
export function suggestedAmount(plan: readonly Transfer[], from: string, to: string): Paise {
  return plan.filter((t) => t.from === from && t.to === to).reduce((s, t) => s + t.amount, 0);
}

export function buildSettlement(input: SettlementFormInput, ctx: SettlementFormContext): SettlementFormResult {
  const errors: { field: SettlementField; message: string }[] = [];

  if (!UUID.test(input.id)) errors.push({ field: "form", message: "This form expired. Reload and try again." });

  if (input.toId === ctx.meId) errors.push({ field: "toId", message: "You can't pay yourself." });
  else if (!ctx.memberIds.includes(input.toId)) errors.push({ field: "toId", message: "Choose who you paid." });

  let amount: Paise | null = null;
  const text = input.amount.trim();
  if (!text) errors.push({ field: "amount", message: "Enter the amount you paid." });
  else {
    try {
      amount = parseRupees(text);
      if (amount <= 0) {
        errors.push({ field: "amount", message: "The amount must be more than zero." });
        amount = null;
      } else if (amount > MAX_EXPENSE_PAISE) {
        errors.push({ field: "amount", message: "That's more than ₹1 crore. Check for an extra zero." });
        amount = null;
      }
    } catch {
      errors.push({
        field: "amount",
        message: /\.\d{3,}/.test(text) ? "Paise only go to two decimal places." : "That isn't a valid amount.",
      });
    }
  }

  const method = PAYMENT_METHODS.find((m) => m.method === input.method)?.method;
  if (!method) errors.push({ field: "method", message: "Choose how you paid." });

  const reference = input.reference.trim();
  if (reference.length > MAX_REFERENCE) {
    errors.push({ field: "reference", message: `Keep the note under ${MAX_REFERENCE} characters.` });
  } else if (containsCardNumber(reference)) {
    errors.push({ field: "reference", message: CARD_NUMBER_MESSAGE });
  }

  if (errors.length > 0 || amount === null || !method) {
    return { ok: false, errors: errors.length ? errors : [{ field: "form", message: "Check the form." }] };
  }

  const owed = suggestedAmount(ctx.plan, ctx.meId, input.toId);
  const warning =
    owed === 0
      ? "The suggested settle-up doesn't have you paying this person. You can still record it."
      : amount > owed
        ? `This is more than you owe them (${formatPaise(owed)}).`
        : null;

  return {
    ok: true,
    settlement: { id: input.id, toId: input.toId, amount, method, reference: reference || null },
    warning,
  };
}
