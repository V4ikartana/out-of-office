/**
 * Recurring bills and the deposit ledger (FSD §6.2). Demo fixtures only (D-015).
 */
import { describe, expect, it } from "vitest";
import { billState, buildBillTemplate, isBillMonth } from "@/domain/finance/bills";
import { buildDepositEntry, depositSummary } from "@/domain/finance/deposits";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";
const ctx = { memberIds: [A, B, C], currentMonth: "2026-12" };
const base = { name: "Wi-Fi", category: "wifi", expected: "1,179", cadence: "monthly", dueDay: "5", startMonth: "2026-12", payerId: "", participants: [A, B, C], reminderDays: "3" };

describe("recurring bills", () => {
  it("takes a name, category, cadence, due day 1–28 and at least two people sharing", () => {
    expect(buildBillTemplate(base, ctx)).toEqual({
      ok: true,
      template: { name: "Wi-Fi", category: "wifi", expectedPaise: 117900, cadence: "monthly", dueDay: 5, startMonth: "2026-12-01", payerId: null, participants: [A, B, C], reminderDays: 3, everyone: true },
    });
    expect(buildBillTemplate({ ...base, expected: "" }, ctx)).toMatchObject({ ok: true, template: { expectedPaise: null } });
    expect(buildBillTemplate({ ...base, participants: [A, B] }, ctx)).toMatchObject({ ok: true, template: { everyone: false } });
    expect(buildBillTemplate({ ...base, dueDay: "31" }, ctx)).toMatchObject({ ok: false, field: "dueDay" });
    expect(buildBillTemplate({ ...base, cadence: "weekly" }, ctx)).toMatchObject({ ok: false, field: "cadence" });
    expect(buildBillTemplate({ ...base, participants: [A] }, ctx)).toMatchObject({ ok: false, field: "participants" });
    expect(buildBillTemplate({ ...base, payerId: "00000000-0000-4000-8000-0000000000ff" }, ctx)).toMatchObject({ ok: false, field: "payerId" });
    expect(buildBillTemplate({ ...base, reminderDays: "20" }, ctx)).toMatchObject({ ok: false, field: "reminderDays" });
    expect(buildBillTemplate({ ...base, startMonth: "2026-10" }, ctx)).toMatchObject({ ok: false, field: "startMonth" });
  });

  it("falls due in the months its cadence lands on, from the start month", () => {
    expect(isBillMonth("monthly", "2026-12-01", "2027-03-01")).toBe(true);
    expect(isBillMonth("bimonthly", "2026-12-01", "2027-02-01")).toBe(true);
    expect(isBillMonth("bimonthly", "2026-12-01", "2027-01-01")).toBe(false);
    expect(isBillMonth("quarterly", "2026-12-01", "2027-03-01")).toBe(true);
    expect(isBillMonth("yearly", "2026-12-01", "2027-12-01")).toBe(true);
    expect(isBillMonth("monthly", "2026-12-01", "2026-11-01")).toBe(false);
  });

  it("reads as upcoming, due (reminder window), overdue, paid or skipped", () => {
    const i = { dueDate: "2026-12-20", status: "open" as const };
    expect(billState(i, "2026-12-10", 3)).toBe("upcoming");
    expect(billState(i, "2026-12-17", 3)).toBe("due");
    expect(billState(i, "2026-12-21", 3)).toBe("overdue");
    expect(billState({ ...i, status: "paid" }, "2026-12-21", 3)).toBe("paid");
    expect(billState({ ...i, status: "skipped" }, "2026-12-21", 3)).toBe("skipped");
  });
});

describe("deposit ledger", () => {
  it("records contributions, refunds and deductions in rupees", () => {
    expect(buildDepositEntry({ memberId: B, kind: "contribution", amount: "50,000", date: "2026-12-01", note: "" }, { memberIds: [A, B, C], today: "2026-12-16" })).toEqual({
      ok: true, entry: { memberId: B, kind: "contribution", amountPaise: 5000000, date: "2026-12-01", note: null },
    });
    expect(buildDepositEntry({ memberId: B, kind: "bonus", amount: "1", date: "2026-12-01", note: "" }, { memberIds: [A, B, C], today: "2026-12-16" })).toMatchObject({ ok: false, field: "kind" });
    expect(buildDepositEntry({ memberId: B, kind: "refund", amount: "1", date: "2027-01-01", note: "" }, { memberIds: [A, B, C], today: "2026-12-16" })).toMatchObject({ ok: false, field: "date" });
  });

  it("shows what each person has with the landlord, ignoring reversed entries", () => {
    const rows = [
      { id: "1", memberId: A, kind: "contribution" as const, amountPaise: 5000000, reversesId: null },
      { id: "2", memberId: B, kind: "contribution" as const, amountPaise: 5000000, reversesId: null },
      { id: "3", memberId: B, kind: "deduction" as const, amountPaise: 200000, reversesId: null },
      { id: "4", memberId: B, kind: "refund" as const, amountPaise: 4800000, reversesId: null },
      { id: "5", memberId: A, kind: "contribution" as const, amountPaise: 100, reversesId: null },
      { id: "6", memberId: A, kind: "contribution" as const, amountPaise: 100, reversesId: "5" },
    ];
    expect(depositSummary(rows)).toEqual([
      { memberId: A, contributedPaise: 5000000, refundedPaise: 0, deductedPaise: 0, heldPaise: 5000000 },
      { memberId: B, contributedPaise: 5000000, refundedPaise: 4800000, deductedPaise: 200000, heldPaise: 0 },
    ]);
  });
});
