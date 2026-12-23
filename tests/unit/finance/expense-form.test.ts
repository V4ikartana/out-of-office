import { describe, expect, it } from "vitest";
import {
  buildExpenseDraft,
  expenseRpcPayload,
  parsePercent,
  type ExpenseFormInput,
} from "@/domain/finance";

// Demo fixtures only (CONTRIBUTING.md): fake residents A/B/C.
const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";
const OUTSIDER = "00000000-0000-4000-8000-0000000000ff";
const ctx = { memberIds: [A, B, C], today: "2026-12-16" };

function form(over: Partial<ExpenseFormInput> = {}): ExpenseFormInput {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    title: "Demo groceries",
    category: "groceries",
    expenseDate: "2026-12-15",
    amount: "1000",
    payerId: A,
    multiPayer: false,
    payerAmounts: {},
    method: "equal",
    participants: [A, B, C],
    values: {},
    items: [],
    notes: "",
    ...over,
  };
}

function errorsOf(input: ExpenseFormInput) {
  const r = buildExpenseDraft(input, ctx);
  if (r.ok) throw new Error("expected errors");
  return r.errors;
}

function sharesOf(input: ExpenseFormInput) {
  const r = buildExpenseDraft(input, ctx);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return Object.fromEntries(r.shares);
}

describe("buildExpenseDraft", () => {
  it("₹1,000 equally among three gives 333.34 / 333.33 / 333.33 (FSD-FIN-02-AC1)", () => {
    const shares = Object.values(sharesOf(form())).sort((x, y) => y - x);
    expect(shares).toEqual([33334, 33333, 33333]);
  });

  it("is deterministic for the same expense id", () => {
    expect(sharesOf(form())).toEqual(sharesOf(form()));
  });

  it("leaves non-participants out entirely (FSD-FIN-02-AC4)", () => {
    const shares = sharesOf(form({ participants: [A, B] }));
    expect(shares).toEqual({ [A]: 50000, [B]: 50000 });
  });

  it("produces the exact payload the post_expense RPC validates", () => {
    const r = buildExpenseDraft(form({ amount: "₹1,234.56", notes: "  bring bags  " }), ctx);
    if (!r.ok) throw new Error("expected ok");
    const p = expenseRpcPayload(r.draft);
    expect(p.total_paise).toBe(123456);
    expect(p.payers).toEqual([{ user_id: A, amount_paise: 123456 }]);
    expect(p.shares.reduce((s, x) => s + x.share_paise, 0)).toBe(123456);
    expect(p.notes).toBe("bring bags");
    expect(p.category).toBe("groceries");
  });

  it("fixed split must match the total to the paisa", () => {
    const errs = errorsOf(form({ method: "fixed", values: { [A]: "500", [B]: "300", [C]: "199.99" } }));
    expect(errs[0].message).toContain("Off by ₹0.01");
    expect(sharesOf(form({ method: "fixed", values: { [A]: "500", [B]: "300", [C]: "200" } }))).toEqual({
      [A]: 50000,
      [B]: 30000,
      [C]: 20000,
    });
  });

  it("fixed split allows a participant with zero", () => {
    expect(sharesOf(form({ method: "fixed", participants: [A, B], values: { [A]: "0", [B]: "1000" } }))).toEqual({
      [A]: 0,
      [B]: 100000,
    });
  });

  it("percentages must total exactly 100%", () => {
    expect(errorsOf(form({ method: "percent", values: { [A]: "33.33", [B]: "33.33", [C]: "33.33" } }))[0].message).toContain(
      "99.99%",
    );
    const shares = sharesOf(form({ method: "percent", values: { [A]: "50", [B]: "25", [C]: "25" } }));
    expect(shares).toEqual({ [A]: 50000, [B]: 25000, [C]: 25000 });
  });

  it("weights are whole numbers from 1 to 1,000", () => {
    expect(errorsOf(form({ method: "weight", values: { [A]: "2", [B]: "1.5", [C]: "1" } }))[0].field).toBe("values");
    expect(errorsOf(form({ method: "weight", values: { [A]: "0", [B]: "1", [C]: "1" } }))[0].field).toBe("values");
    expect(sharesOf(form({ method: "weight", values: { [A]: "2", [B]: "1", [C]: "1" } }))).toEqual({
      [A]: 50000,
      [B]: 25000,
      [C]: 25000,
    });
  });

  it("item split shares tax in proportion to each person's items", () => {
    const shares = sharesOf(
      form({
        method: "item",
        amount: "330",
        items: [
          { label: "Demo pizza", amount: "200", participants: [A, B] },
          { label: "Demo salad", amount: "100", participants: [C] },
        ],
      }),
    );
    expect(shares).toEqual({ [A]: 11000, [B]: 11000, [C]: 11000 });
  });

  it("item split needs someone on every item", () => {
    const errs = errorsOf(form({ method: "item", items: [{ label: "Demo cake", amount: "1000", participants: [] }] }));
    expect(errs[0].message).toBe("Choose who shares Demo cake.");
  });

  it("multiple payers must add up to the amount", () => {
    expect(errorsOf(form({ multiPayer: true, payerAmounts: { [A]: "600", [B]: "300" } }))[0].field).toBe("payers");
    const r = buildExpenseDraft(form({ multiPayer: true, payerAmounts: { [A]: "600", [B]: "400", [C]: "" } }), ctx);
    expect(r.ok && r.draft.payers).toEqual([
      { memberId: A, amount: 60000 },
      { memberId: B, amount: 40000 },
    ]);
  });

  it("rejects a personal expense (only the payer benefits)", () => {
    expect(errorsOf(form({ participants: [A] }))[0].message).toContain("personal expense");
  });

  it("rejects people who aren't current residents", () => {
    expect(errorsOf(form({ payerId: OUTSIDER }))[0].field).toBe("payers");
    expect(errorsOf(form({ participants: [A, OUTSIDER] })).some((e) => e.field === "participants")).toBe(true);
  });

  it.each([
    ["", "Enter the amount."],
    ["0", "The amount must be more than zero."],
    ["12.345", "Paise only go to two decimal places."],
    ["abc", "The amount isn't a valid amount."],
    ["100000000.01", "That's more than ₹1 crore. Check for an extra zero."],
  ])("amount %j → %s", (amount, message) => {
    expect(errorsOf(form({ amount }))[0].message).toBe(message);
  });

  it("dates: no future, no more than a year back, real calendar dates only", () => {
    expect(errorsOf(form({ expenseDate: "2026-12-17" }))[0].field).toBe("expenseDate");
    expect(errorsOf(form({ expenseDate: "2025-12-01" }))[0].field).toBe("expenseDate");
    expect(errorsOf(form({ expenseDate: "2026-02-30" }))[0].field).toBe("expenseDate");
    expect(buildExpenseDraft(form({ expenseDate: "2026-12-16" }), ctx).ok).toBe(true);
  });

  it("refuses card numbers in free text", () => {
    expect(errorsOf(form({ title: "Paid with 4111 1111 1111 1111" }))[0].message).toBe("Please don't store card numbers here.");
    expect(errorsOf(form({ notes: "card 4111-1111-1111-1111" }))[0].field).toBe("notes");
    // A 12-digit UPI reference is fine.
    expect(buildExpenseDraft(form({ notes: "UPI ref 412345678901" }), ctx).ok).toBe(true);
  });

  it("requires a valid form id (the split seed and idempotency key)", () => {
    expect(errorsOf(form({ id: "not-a-uuid" }))[0].field).toBe("form");
  });

  it("requires a known category", () => {
    expect(errorsOf(form({ category: "yachts" }))[0].field).toBe("category");
  });
});

describe("parsePercent", () => {
  it.each([
    ["50", 5000],
    ["33.33", 3333],
    ["12.5%", 1250],
    ["0", 0],
  ])("%s → %d bp", (input, bp) => expect(parsePercent(input)).toBe(bp));

  it.each(["", "1.234", "-5", "abc"])("rejects %j", (input) => expect(() => parsePercent(input)).toThrow());
});
