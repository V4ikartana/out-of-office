import { describe, expect, it } from "vitest";
import { buildSettlement, suggestedAmount, type SettlementFormInput } from "@/domain/finance";

// Demo fixtures only: fake residents A/B/C.
const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";
const plan = [
  { from: A, to: B, amount: 33333 },
  { from: C, to: B, amount: 33333 },
];
const ctx = { meId: A, memberIds: [A, B, C], plan };

function form(over: Partial<SettlementFormInput> = {}): SettlementFormInput {
  return { id: "22222222-2222-4222-8222-222222222222", toId: B, amount: "333.33", method: "upi", reference: "", ...over };
}

function errorsOf(input: SettlementFormInput) {
  const r = buildSettlement(input, ctx);
  if (r.ok) throw new Error("expected errors");
  return r.errors;
}

describe("buildSettlement", () => {
  it("accepts the suggested payment with no warning", () => {
    const r = buildSettlement(form({ reference: "  UPI ref 412345678901 " }), ctx);
    expect(r).toEqual({
      ok: true,
      settlement: { id: form().id, toId: B, amount: 33333, method: "upi", reference: "UPI ref 412345678901" },
      warning: null,
    });
  });

  it("allows a partial payment", () => {
    const r = buildSettlement(form({ amount: "100" }), ctx);
    expect(r.ok && r.warning).toBeNull();
  });

  it("warns, but allows, paying more than you owe", () => {
    const r = buildSettlement(form({ amount: "400" }), ctx);
    expect(r.ok && r.warning).toBe("This is more than you owe them (₹333.33).");
  });

  it("warns when the plan doesn't have you paying this person", () => {
    const r = buildSettlement(form({ toId: C }), ctx);
    expect(r.ok && r.warning).toContain("doesn't have you paying");
  });

  it("refuses paying yourself or a non-resident", () => {
    expect(errorsOf(form({ toId: A }))[0].message).toBe("You can't pay yourself.");
    expect(errorsOf(form({ toId: "00000000-0000-4000-8000-0000000000ff" }))[0].field).toBe("toId");
  });

  it.each([
    ["", "Enter the amount you paid."],
    ["0", "The amount must be more than zero."],
    ["1.234", "Paise only go to two decimal places."],
    ["abc", "That isn't a valid amount."],
  ])("amount %j → %s", (amount, message) => {
    expect(errorsOf(form({ amount }))[0].message).toBe(message);
  });

  it("requires a known payment method", () => {
    expect(errorsOf(form({ method: "crypto" }))[0].field).toBe("method");
  });

  it("keeps the note short and free of card numbers", () => {
    expect(errorsOf(form({ reference: "x".repeat(61) }))[0].field).toBe("reference");
    expect(errorsOf(form({ reference: "4111 1111 1111 1111" }))[0].message).toBe("Please don't store card numbers here.");
  });

  it("requires a valid form id (the idempotency key)", () => {
    expect(errorsOf(form({ id: "nope" }))[0].field).toBe("form");
  });
});

describe("suggestedAmount", () => {
  it("reads the plan for one direction only", () => {
    expect(suggestedAmount(plan, A, B)).toBe(33333);
    expect(suggestedAmount(plan, B, A)).toBe(0);
  });
});
