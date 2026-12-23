import { describe, expect, it } from "vitest";
import { buildExpenseDraft } from "@/domain/finance";
import { formValuesFromExpense, type PostedExpense } from "@/domain/finance/amend";
import type { SplitSpec } from "@/domain/finance/split";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";
const base = (splitSpec: SplitSpec, payers = [{ userId: A, amountPaise: 90000 }]): PostedExpense => ({
  title: "Demo", category: "groceries", expenseDate: "2026-12-10", totalPaise: 90000, notes: null, payers, splitSpec,
});
const roundTrip = (x: PostedExpense) => {
  const v = formValuesFromExpense(x);
  const r = buildExpenseDraft({ id: "11111111-1111-4111-8111-111111111111", ...v }, { memberIds: [A, B, C], today: "2026-12-17" });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.draft;
};

describe("edit: posted expense → form (D-059)", () => {
  it("round-trips every split method to the same shares", () => {
    const specs: SplitSpec[] = [
      { method: "equal", participants: [A, B, C] },
      { method: "fixed", amounts: [{ id: A, amount: 50000 }, { id: B, amount: 40000 }] },
      { method: "percent", basisPoints: [{ id: A, bp: 2550 }, { id: C, bp: 7450 }] },
      { method: "weight", weights: [{ id: A, weight: 2 }, { id: B, weight: 1 }] },
      { method: "item", items: [{ label: "Paneer", amount: 60000, participants: [A, B] }, { label: "Rice", amount: 30000, participants: [C] }] },
    ];
    for (const s of specs) {
      const d = roundTrip(base(s));
      expect(d.total).toBe(90000);
      expect(d.split).toEqual(s);
    }
  });

  it("keeps several payers and their amounts", () => {
    const v = formValuesFromExpense(base({ method: "equal", participants: [A, B] }, [{ userId: A, amountPaise: 60000 }, { userId: B, amountPaise: 30000 }]));
    expect(v.multiPayer).toBe(true);
    expect(v.payerAmounts).toEqual({ [A]: "600.00", [B]: "300.00" });
  });
});
