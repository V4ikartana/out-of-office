import { describe, expect, it } from "vitest";
import { buildExitDepositPlan } from "@/domain/finance";

const L = "leaver";
const held = new Map([
  [L, 2_000_000],
  ["b", 2_000_000],
  ["c", 2_000_000],
]);
const ctx = { leaverId: L, held };

describe("deposit at move-out (FSD §6.12)", () => {
  it("spells out each person's deduction and refunds the rest to the leaver, leaving them nothing held", () => {
    const r = buildExitDepositPlan(
      { deductions: { [L]: "3000", b: "1500", c: "1500" }, refund: "17000", note: "Repainting" },
      ctx,
    );
    expect(r).toEqual({
      ok: true,
      plan: {
        lines: [
          { memberId: L, deductionPaise: 300_000 },
          { memberId: "b", deductionPaise: 150_000 },
          { memberId: "c", deductionPaise: 150_000 },
        ],
        refundPaise: 1_700_000,
        note: "Repainting",
      },
    });
  });

  it("allows no deductions at all: the full deposit comes back", () => {
    const r = buildExitDepositPlan({ deductions: {}, refund: "20000", note: "" }, ctx);
    expect(r).toMatchObject({ ok: true, plan: { lines: [], refundPaise: 2_000_000, note: null } });
  });

  it("must leave the leaver with exactly nothing held", () => {
    expect(buildExitDepositPlan({ deductions: { [L]: "1000" }, refund: "10000", note: "" }, ctx)).toMatchObject({
      ok: false,
      field: "refund",
      message: expect.stringContaining("₹19,000.00"),
    });
  });

  it("never deducts more than someone has in, or from someone with no deposit", () => {
    expect(buildExitDepositPlan({ deductions: { b: "25000" }, refund: "20000", note: "" }, ctx)).toMatchObject({ ok: false, field: "deductions" });
    expect(buildExitDepositPlan({ deductions: { z: "10" }, refund: "20000", note: "" }, ctx)).toMatchObject({ ok: false, field: "deductions" });
    expect(buildExitDepositPlan({ deductions: { b: "abc" }, refund: "20000", note: "" }, ctx)).toMatchObject({ ok: false, field: "deductions" });
  });

  it("needs a reason whenever anything is deducted", () => {
    expect(buildExitDepositPlan({ deductions: { [L]: "1000" }, refund: "19000", note: " " }, ctx)).toMatchObject({ ok: false, field: "note" });
  });

  it("has nothing to settle when the leaver has no deposit", () => {
    expect(buildExitDepositPlan({ deductions: {}, refund: "0", note: "" }, { leaverId: L, held: new Map([[L, 0]]) })).toMatchObject({
      ok: false,
      field: "refund",
      message: expect.stringContaining("nothing to settle"),
    });
  });
});

describe("deposit at move-out: wording", () => {
  it("describes the plan for the vote and blocks settlement while anything is held", async () => {
    const { describeProposal } = await import("@/domain/governance");
    const { settlementBlockers } = await import("@/domain/exit");
    expect(
      describeProposal("membership_exit", {
        step: "deposit",
        refund_paise: 1_700_000,
        lines: [{ deduction_paise: 300_000 }, { deduction_paise: 150_000 }],
      }),
    ).toBe("Deposit at move-out: ₹17,000.00 back to them, ₹4,500.00 deducted");
    expect(describeProposal("membership_exit", { move_out: "2027-01-15" })).toMatch(/^Moving out on/);
    const all = ["final_bills", "deposit", "assets", "keys", "utilities", "replacement"];
    expect(settlementBlockers({ balancePaise: 0, itemsDone: all, assetsOwned: 0, onRentPlan: false, depositHeldPaise: 500_000 })).toEqual([
      "Their deposit isn't settled: ₹5,000.00 still with the landlord",
    ]);
    expect(settlementBlockers({ balancePaise: 0, itemsDone: all, assetsOwned: 0, onRentPlan: false, depositHeldPaise: 0 })).toEqual([]);
  });
});
