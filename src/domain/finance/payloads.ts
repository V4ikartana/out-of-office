/**
 * Builds the exact payloads the finance RPCs expect, from the domain engine.
 * Pure: used by server services, the AI confirmation executor and DB tests alike,
 * so manual forms and AI-confirmed actions produce identical records.
 */
import { cashbackJournal, type ExpenseInput } from "./ledger";
import { MoneyError, type Paise } from "./money";
import { computeShares, type SplitSpec } from "./split";

export interface ExpenseDraft {
  id: string;
  title: string;
  category?: string;
  expenseDate: string; // YYYY-MM-DD, Asia/Kolkata business date
  total: Paise;
  payers: { memberId: string; amount: Paise }[];
  split: SplitSpec;
  notes?: string;
  receiptPath?: string;
  via?: "app" | "ai_confirmed";
}

export function expenseRpcPayload(d: ExpenseDraft) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.expenseDate)) throw new MoneyError("Expense date must be YYYY-MM-DD");
  const shares = computeShares(d.total, d.split, d.id);
  return {
    id: d.id,
    title: d.title,
    category: d.category ?? "general",
    expense_date: d.expenseDate,
    total_paise: d.total,
    split_method: d.split.method,
    split_spec: d.split,
    payers: d.payers.map((p) => ({ user_id: p.memberId, amount_paise: p.amount })),
    shares: [...shares].map(([user_id, share_paise]) => ({ user_id, share_paise })),
    notes: d.notes ?? null,
    receipt_path: d.receiptPath ?? null,
    via: d.via ?? "app",
  };
}

export function cashbackRpcEntries(args: {
  expense: ExpenseInput;
  recipientId: string;
  delta: Paise;
  previouslyCredited: Paise;
}) {
  const j = cashbackJournal({
    expense: args.expense,
    recipientId: args.recipientId,
    credited: args.delta,
    previouslyCredited: args.previouslyCredited,
  });
  return j.entries.map((e) => ({ user_id: e.memberId, amount_paise: e.amount }));
}
