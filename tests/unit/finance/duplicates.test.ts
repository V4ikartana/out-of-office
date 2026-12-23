import { describe, expect, it } from "vitest";
import { likelyDuplicate, type DuplicateCandidate } from "@/domain/finance/duplicates";

const base: DuplicateCandidate = { id: "e1", title: "Demo groceries", expenseDate: "2026-12-15", totalPaise: 105000, category: "groceries", payerIds: ["a"] };
const probe = { id: "new", expenseDate: "2026-12-16", totalPaise: 105000, category: "groceries", payerIds: ["a"] };

describe("likelyDuplicate (FSD §5.2)", () => {
  it("matches same amount, category and payer within 2 days", () => {
    expect(likelyDuplicate(probe, [base])?.id).toBe("e1");
    expect(likelyDuplicate({ ...probe, expenseDate: "2026-12-17" }, [base])?.id).toBe("e1");
  });
  it("ignores a different amount, category, payer, a 3-day gap, or itself", () => {
    expect(likelyDuplicate({ ...probe, totalPaise: 105001 }, [base])).toBeNull();
    expect(likelyDuplicate({ ...probe, category: "food_delivery" }, [base])).toBeNull();
    expect(likelyDuplicate({ ...probe, payerIds: ["b"] }, [base])).toBeNull();
    expect(likelyDuplicate({ ...probe, expenseDate: "2026-12-18" }, [base])).toBeNull();
    expect(likelyDuplicate({ ...probe, id: "e1" }, [base])).toBeNull();
  });
  it("picks the closest date and treats payer order as the same people", () => {
    const far = { ...base, id: "far", expenseDate: "2026-12-14", payerIds: ["b", "a"] };
    const near = { ...base, id: "near", expenseDate: "2026-12-16", payerIds: ["a", "b"] };
    expect(likelyDuplicate({ ...probe, payerIds: ["a", "b"] }, [far, near])?.id).toBe("near");
  });
});
