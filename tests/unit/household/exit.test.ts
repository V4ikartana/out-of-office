/**
 * Moving out (BR-EXIT-01, FSD §6.12). Demo fixtures only (D-015).
 */
import { describe, expect, it } from "vitest";
import { EXIT_ITEMS, buildNotice, canClose, settlementBlockers } from "@/domain/exit";

describe("giving notice", () => {
  it("needs a move-out date from today up to 180 days ahead, and short notes", () => {
    expect(buildNotice({ moveOut: "2027-02-28", notes: "  Moving cities  " }, { today: "2026-12-16" })).toEqual({
      ok: true,
      notice: { moveOut: "2027-02-28", notes: "Moving cities" },
    });
    expect(buildNotice({ moveOut: "2026-12-15", notes: "" }, { today: "2026-12-16" })).toMatchObject({ ok: false, field: "moveOut" });
    expect(buildNotice({ moveOut: "2027-07-01", notes: "" }, { today: "2026-12-16" })).toMatchObject({ ok: false, field: "moveOut" });
    expect(buildNotice({ moveOut: "2027-01-31", notes: "x".repeat(2001) }, { today: "2026-12-16" })).toMatchObject({ ok: false, field: "notes" });
    expect(buildNotice({ moveOut: "2027-01-31", notes: "" }, { today: "2026-12-16" })).toEqual({ ok: true, notice: { moveOut: "2027-01-31", notes: null } });
  });
});

describe("final settlement", () => {
  const clear = { balancePaise: 0, itemsDone: EXIT_ITEMS.map((i) => i.item), assetsOwned: 0, onRentPlan: false };

  it("is ready when the balance is zero, every item is ticked, no assets are owned and rent no longer includes them (AC4)", () => {
    expect(settlementBlockers(clear)).toEqual([]);
  });

  it("says plainly what is still open, without blaming anyone", () => {
    expect(settlementBlockers({ ...clear, balancePaise: -125000 })).toEqual(["Balance isn't settled yet: ₹1,250.00 owed to the house"]);
    expect(settlementBlockers({ ...clear, balancePaise: 5000 })).toEqual(["Balance isn't settled yet: the house owes ₹50.00"]);
    expect(settlementBlockers({ ...clear, itemsDone: ["keys"], assetsOwned: 2, onRentPlan: true })).toEqual([
      "Checklist: 5 items left",
      "2 shared items still part-owned; agree what happens to them on the assets page",
      "The current rent plan still includes them; agree a new plan",
    ]);
  });

  it("closes once settled: the leaver any time, others from the move-out date", () => {
    expect(canClose({ status: "settled", moveOut: "2027-01-31", today: "2027-01-10", isLeaver: true })).toBe(true);
    expect(canClose({ status: "settled", moveOut: "2027-01-31", today: "2027-01-10", isLeaver: false })).toBe(false);
    expect(canClose({ status: "settled", moveOut: "2027-01-31", today: "2027-01-31", isLeaver: false })).toBe(true);
    expect(canClose({ status: "settling", moveOut: "2027-01-31", today: "2027-02-10", isLeaver: true })).toBe(false);
  });
});
