import { describe, expect, it } from "vitest";
import { savingsAgainstAgreed } from "@/domain/finance";

describe("savings against agreed budgets only (BR-FIN-05)", () => {
  it("counts only agreed budgets that came in under, never tracking-only ones", () => {
    const s = savingsAgainstAgreed([
      { category: "groceries", budgetPaise: 1_000_000, committed: true, spentPaise: 800_000 },
      { category: "electricity", budgetPaise: 300_000, committed: true, spentPaise: 350_000 },
      { category: "social", budgetPaise: 500_000, committed: false, spentPaise: 100_000 },
      { category: "other", budgetPaise: null, committed: false, spentPaise: 50_000 },
    ]);
    expect(s).toEqual({ totalPaise: 200_000, under: [{ category: "groceries", underPaise: 200_000 }], agreedCount: 2 });
  });
});
