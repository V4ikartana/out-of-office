/**
 * Budgets (FSD §6.2 "Budgets"). Demo fixtures only (D-015).
 */
import { describe, expect, it } from "vitest";
import { budgetLevel, buildBudget, crossedThreshold } from "@/domain/finance/budgets";

describe("budgets", () => {
  it("takes a known category and a rupee amount", () => {
    expect(buildBudget({ category: "groceries", amount: "8,000" })).toEqual({ ok: true, budget: { category: "groceries", amountPaise: 800000 } });
    expect(buildBudget({ category: "groceries", amount: "" })).toEqual({ ok: true, budget: { category: "groceries", amountPaise: null } });
    expect(buildBudget({ category: "yachts", amount: "100" })).toMatchObject({ ok: false, field: "category" });
    expect(buildBudget({ category: "groceries", amount: "-5" })).toMatchObject({ ok: false, field: "amount" });
    expect(buildBudget({ category: "groceries", amount: "0" })).toMatchObject({ ok: false, field: "amount" });
  });

  it("reads as on track, near (80%) or over (100%)", () => {
    expect(budgetLevel(1000, 0)).toEqual({ percent: 0, level: "ok" });
    expect(budgetLevel(1000, 799)).toEqual({ percent: 79, level: "ok" });
    expect(budgetLevel(1000, 800)).toEqual({ percent: 80, level: "near" });
    expect(budgetLevel(1000, 1000)).toEqual({ percent: 100, level: "over" });
    expect(budgetLevel(1000, -50)).toEqual({ percent: 0, level: "ok" }); // more cashback than spend
  });

  it("warns once when spending crosses 80% or 100%, never when it falls", () => {
    expect(crossedThreshold(1000, 700, 850)).toBe(80);
    expect(crossedThreshold(1000, 850, 1200)).toBe(100);
    expect(crossedThreshold(1000, 700, 1200)).toBe(100);
    expect(crossedThreshold(1000, 850, 900)).toBeNull();
    expect(crossedThreshold(1000, 1200, 700)).toBeNull();
  });
});
