/** Intern gaps (D-071): split payers, item splits, expected cashback, meal plan and food preferences. Demo fixtures only. */
import { describe, expect, it } from "vitest";
import { draftCashback, draftExpense, draftMealPlan, draftMealPreference, parseToolCall, toolDefinitions } from "@/domain/ai";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";
const roster = [
  { userId: A, displayName: "Demo Resident A" },
  { userId: B, displayName: "Demo Resident B" },
  { userId: C, displayName: "Demo Resident C" },
];
const ctx = { meId: A, roster, today: "2026-12-15", expenseId: "00000000-0000-4000-8000-0000000000e1" };
const base = { description: "Demo dinner", category: "food_delivery", date: "2026-12-15" };

describe("draft_expense with several payers (D-071)", () => {
  it("records each payer's amount and splits as asked", () => {
    const d = draftExpense(
      { ...base, totalPaise: 120000, payers: [{ who: "me", amountPaise: 70000 }, { who: "Demo Resident B", amountPaise: 50000 }], split: { method: "equal", people: ["everyone"] } },
      ctx,
    );
    expect(d.ok).toBe(true);
    if (!d.ok) return;
    expect(d.payload.expense.payers).toEqual([
      { user_id: A, amount_paise: 70000 },
      { user_id: B, amount_paise: 50000 },
    ]);
    expect(d.preview.lines[0]).toBe("Paid by you ₹700.00, Demo Resident B ₹500.00 (recorded by you)");
  });
  it("refuses payers that don't add up, a payer twice, or both paidBy and payers", () => {
    expect(draftExpense({ ...base, totalPaise: 120000, payers: [{ who: "me", amountPaise: 70000 }, { who: "Demo Resident B", amountPaise: 40000 }], split: { method: "equal", people: ["everyone"] } }, ctx).ok).toBe(false);
    expect(draftExpense({ ...base, totalPaise: 120000, payers: [{ who: "me", amountPaise: 60000 }, { who: "me", amountPaise: 60000 }], split: { method: "equal", people: ["everyone"] } }, ctx)).toMatchObject({ ok: false, message: /once/ });
    expect(draftExpense({ ...base, totalPaise: 120000, paidBy: "me", payers: [{ who: "me", amountPaise: 60000 }, { who: "Demo Resident B", amountPaise: 60000 }], split: { method: "equal", people: ["everyone"] } }, ctx)).toMatchObject({ ok: false, message: /either/ });
  });
});

describe("draft_expense split by item (D-071)", () => {
  it("splits each line between its people", () => {
    const d = draftExpense(
      { ...base, totalPaise: 90000, split: { method: "item", items: [{ name: "Pizza", amountPaise: 60000, people: ["everyone"] }, { name: "Beer", amountPaise: 30000, people: ["me", "Demo Resident C"] }] } },
      ctx,
    );
    expect(d.ok).toBe(true);
    if (!d.ok) return;
    const shares = Object.fromEntries(d.payload.expense.shares.map((x) => [x.user_id, x.share_paise]));
    expect(shares).toEqual({ [A]: 35000, [B]: 20000, [C]: 35000 });
    expect(d.preview.lines).toContain("Beer ₹300.00: you, Demo Resident C");
  });
  it("needs items for an item split and people otherwise", () => {
    expect(draftExpense({ ...base, totalPaise: 90000, split: { method: "item" } }, ctx)).toMatchObject({ ok: false, message: /each item/ });
    expect(draftExpense({ ...base, totalPaise: 90000, split: { method: "equal" } }, ctx)).toMatchObject({ ok: false, message: /who shares/ });
  });
});

describe("draft_cashback (expected only)", () => {
  const expense = { id: "00000000-0000-4000-8000-0000000000e2", title: "Demo Wi-Fi", totalPaise: 120000, status: "posted", payerIds: [A] };
  it("lets a payer note expected cashback", () => {
    const d = draftCashback({ expenseId: expense.id, expectedPaise: 5500, program: "Demo card 1" }, { meId: A, expense });
    expect(d).toMatchObject({ ok: true, payload: { expense_id: expense.id, expected: 5500, program: "Demo card 1" } });
  });
  it("refuses non-payers, too much, and reversed or unknown expenses", () => {
    expect(draftCashback({ expenseId: expense.id, expectedPaise: 5500 }, { meId: B, expense })).toMatchObject({ ok: false, message: /paid/ });
    expect(draftCashback({ expenseId: expense.id, expectedPaise: 120001 }, { meId: A, expense })).toMatchObject({ ok: false });
    expect(draftCashback({ expenseId: expense.id, expectedPaise: 5500 }, { meId: A, expense: { ...expense, status: "reversed" } })).toMatchObject({ ok: false });
    expect(draftCashback({ expenseId: expense.id, expectedPaise: 5500 }, { meId: A, expense: null })).toMatchObject({ ok: false });
  });
});

describe("draft_meal_plan", () => {
  const current = [
    { date: "2026-12-16", meal: "dinner", dish: "Demo rajma", cancelled: false },
    { date: "2026-12-17", meal: "lunch", dish: "Demo khichdi", cancelled: false },
  ];
  it("records what it replaces as the basis, skips unchanged meals, orders by date", () => {
    const d = draftMealPlan(
      { entries: [{ date: "2026-12-17", meal: "lunch", dish: "demo khichdi" }, { date: "2026-12-16", meal: "dinner", dish: "Demo paneer" }, { date: "2026-12-16", meal: "lunch", dish: "Demo dal" }] },
      { today: "2026-12-15", current },
    );
    expect(d.ok).toBe(true);
    if (!d.ok) return;
    expect(d.payload.entries.map((e) => [e.date, e.meal, e.basis])).toEqual([
      ["2026-12-16", "lunch", null],
      ["2026-12-16", "dinner", "Demo rajma"],
    ]);
    expect(d.preview.lines[1]).toMatch(/replaces Demo rajma/);
  });
  it("refuses past dates and two dishes for one meal", () => {
    expect(draftMealPlan({ entries: [{ date: "2026-12-14", meal: "lunch", dish: "x" }] }, { today: "2026-12-15", current: [] }).ok).toBe(false);
    expect(draftMealPlan({ entries: [{ date: "2026-12-16", meal: "lunch", dish: "x" }, { date: "2026-12-16", meal: "lunch", dish: "y" }] }, { today: "2026-12-15", current: [] })).toMatchObject({ ok: false, message: /One dish/ });
  });
});

describe("draft_meal_preference", () => {
  const current = { diet: "vegetarian", allergies: ["peanut"], dislikes: [], shareWithHousehold: false, shareWithCookSheet: true };
  it("replaces only the lists given and keeps diet and cook-sheet sharing", () => {
    const d = draftMealPreference({ dislikes: ["Karela", "karela", "Lauki"] }, { current });
    expect(d).toMatchObject({ ok: true, payload: { diet: "vegetarian", allergies: ["peanut"], dislikes: ["karela", "lauki"], share_household: false, share_cook: true } });
    if (d.ok) expect(d.preview.lines).toContain("Private: only you see these.");
  });
  it("asks what to change when nothing is given", () => {
    expect(draftMealPreference({}, { current })).toMatchObject({ ok: false });
  });
});

describe("registry", () => {
  it("offers the new tools and parses list_shared_events", () => {
    const names = toolDefinitions().map((t) => t.name);
    for (const n of ["draft_cashback", "list_shared_events", "draft_meal_plan", "draft_meal_preference"]) expect(names).toContain(n);
    expect(parseToolCall("list_shared_events", JSON.stringify({ from: "2026-12-15" })).ok).toBe(true);
    expect(parseToolCall("draft_meal_preference", JSON.stringify({ diet: "vegan" })).ok).toBe(false); // diet isn't the Intern's to change
  });
});
