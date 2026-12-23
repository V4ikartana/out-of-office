/** Turn a posted expense back into what the add-expense form holds, for "Edit" (D-059). Pure. */
import { paiseToInput } from "./money";
import type { SplitSpec } from "./split";
import type { ExpenseFormInput } from "./expense-form";

export interface PostedExpense {
  title: string;
  category: string;
  expenseDate: string;
  totalPaise: number;
  notes: string | null;
  payers: { userId: string; amountPaise: number }[];
  splitSpec: SplitSpec;
}

export type EditValues = Omit<ExpenseFormInput, "id">;

export function formValuesFromExpense(x: PostedExpense): EditValues {
  const multiPayer = x.payers.length > 1;
  const base: EditValues = {
    title: x.title,
    category: x.category,
    expenseDate: x.expenseDate,
    amount: paiseToInput(x.totalPaise),
    payerId: x.payers[0]?.userId ?? "",
    multiPayer,
    payerAmounts: multiPayer ? Object.fromEntries(x.payers.map((p) => [p.userId, paiseToInput(p.amountPaise)])) : {},
    method: x.splitSpec.method,
    participants: [],
    values: {},
    items: [],
    notes: x.notes ?? "",
  };
  const s = x.splitSpec;
  switch (s.method) {
    case "equal":
      return { ...base, participants: s.participants };
    case "fixed":
      return { ...base, participants: s.amounts.map((a) => a.id), values: Object.fromEntries(s.amounts.map((a) => [a.id, paiseToInput(a.amount)])) };
    case "percent":
      return {
        ...base,
        participants: s.basisPoints.map((b) => b.id),
        values: Object.fromEntries(s.basisPoints.map((b) => [b.id, String(b.bp / 100)])),
      };
    case "weight":
      return { ...base, participants: s.weights.map((w) => w.id), values: Object.fromEntries(s.weights.map((w) => [w.id, String(w.weight)])) };
    case "item":
      return {
        ...base,
        participants: [...new Set(s.items.flatMap((i) => i.participants))],
        items: s.items.map((i) => ({ label: i.label, amount: paiseToInput(i.amount), participants: i.participants })),
      };
  }
}
