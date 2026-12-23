import { describe, expect, it } from "vitest";
import {
  buildRentPayment,
  buildRentProposal,
  buildRoom,
  computeScenario,
  proposalTally,
  rentChargeStatus,
  rentJournalEntries,
  type RentScenarioInput,
} from "@/domain/finance";

// Demo fixtures only (D-015): ids, rooms and amounts are invented.
const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";
const ALLOC = "00000000-0000-4000-8000-0000000000f1";
const R1 = "00000000-0000-4000-8000-0000000000e1";
const R2 = "00000000-0000-4000-8000-0000000000e2";
const R3 = "00000000-0000-4000-8000-0000000000e3";
const members = [A, B, C];
const ctx = { memberIds: members, roomIds: [R1, R2, R3], seed: ALLOC };

function scenario(over: Partial<RentScenarioInput> = {}): RentScenarioInput {
  return {
    total: "33000",
    method: "custom",
    lines: [
      { memberId: A, roomId: "", amount: "12000", percent: "" },
      { memberId: B, roomId: "", amount: "11000", percent: "" },
      { memberId: C, roomId: "", amount: "10000", percent: "" },
    ],
    ...over,
  };
}

describe("rent scenarios (FSD-FIN-01-AC1/AC2)", () => {
  it("custom amounts that add up exactly are accepted", () => {
    const r = computeScenario(scenario(), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.total).toBe(3_300_000);
    expect(r.lines.map((l) => l.amountPaise)).toEqual([
      1_200_000, 1_100_000, 1_000_000,
    ]);
  });

  it("amounts that don't add up show the paise difference and can't be proposed", () => {
    const r = computeScenario(
      scenario({
        lines: [
          { memberId: A, roomId: "", amount: "12000", percent: "" },
          { memberId: B, roomId: "", amount: "11000", percent: "" },
          { memberId: C, roomId: "", amount: "9999.99", percent: "" },
        ],
      }),
      ctx,
    );
    expect(r.ok).toBe(false);
    expect(r.difference).toBe(-1); // one paisa short
    if (!r.ok)
      expect(r.errors.some((e) => /short by ₹0\.01/.test(e.message))).toBe(
        true,
      );
  });

  it("percentages must total 100% and convert to an exact total (₹33,000 at 33.33/33.33/33.34)", () => {
    const r = computeScenario(
      scenario({
        method: "percentage",
        lines: [
          { memberId: A, roomId: "", amount: "", percent: "33.33" },
          { memberId: B, roomId: "", amount: "", percent: "33.33" },
          { memberId: C, roomId: "", amount: "", percent: "33.34" },
        ],
      }),
      ctx,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const sum = r.lines.reduce((s, l) => s + l.amountPaise, 0);
    expect(sum).toBe(3_300_000);
    expect(r.lines.map((l) => l.bp)).toEqual([3333, 3333, 3334]);
    // Each share is its exact share rounded down or up by one paisa, never more.
    for (const l of r.lines) {
      const floor = Math.floor((3_300_000 * l.bp!) / 10_000);
      expect([floor, floor + 1]).toContain(l.amountPaise);
    }
  });

  it("percentages that don't total 100% are refused", () => {
    const r = computeScenario(
      scenario({
        method: "percentage",
        lines: [
          { memberId: A, roomId: "", amount: "", percent: "40" },
          { memberId: B, roomId: "", amount: "", percent: "30" },
          { memberId: C, roomId: "", amount: "", percent: "20" },
        ],
      }),
      ctx,
    );
    expect(r.ok).toBe(false);
    expect(r.bpDifference).toBe(-1000);
  });

  it("by-room needs a room on every line; percentages are deterministic for the same seed", () => {
    const byRoom = computeScenario(scenario({ method: "fixed" }), ctx);
    expect(byRoom.ok).toBe(false);
    const withRooms = computeScenario(
      scenario({
        method: "fixed",
        lines: [
          { memberId: A, roomId: R1, amount: "12000", percent: "" },
          { memberId: B, roomId: R2, amount: "11000", percent: "" },
          { memberId: C, roomId: R3, amount: "10000", percent: "" },
        ],
      }),
      ctx,
    );
    expect(withRooms.ok).toBe(true);

    const pct = scenario({
      total: "1000",
      method: "percentage",
      lines: members.map((m) => ({
        memberId: m,
        roomId: "",
        amount: "",
        percent: "33.33",
      })),
    });
    pct.lines[2].percent = "33.34";
    const a = computeScenario(pct, ctx);
    const b = computeScenario(pct, ctx);
    expect(a).toEqual(b);
  });

  it("needs one line per resident and refuses unknown rooms", () => {
    const missing = computeScenario(
      scenario({ lines: scenario().lines.slice(0, 2) }),
      ctx,
    );
    expect(missing.ok).toBe(false);
    const badRoom = computeScenario(
      scenario({
        lines: [
          { memberId: A, roomId: "nope", amount: "12000", percent: "" },
          ...scenario().lines.slice(1),
        ],
      }),
      ctx,
    );
    expect(badRoom.ok).toBe(false);
  });
});

describe("rent proposal", () => {
  const base = {
    id: ALLOC,
    scenario: scenario(),
    effectiveMonth: "2027-01",
    dueDay: "5",
    paymentMode: "single_payer",
    landlordPayerId: A,
    deadlineDays: "7",
    note: "",
  };
  const pctx = {
    meId: A,
    memberIds: members,
    roomIds: [R1, R2, R3],
    currentMonth: "2026-12",
    earliestMonth: "2026-12",
  };

  it("builds a canonical payload with lines sorted by resident", () => {
    const r = buildRentProposal(base, pctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.payload).toMatchObject({
      allocation_id: ALLOC,
      total_paise: 3_300_000,
      method: "custom",
      effective_from: "2027-01-01",
      due_day: 5,
      payment_mode: "single_payer",
      landlord_payer_id: A,
    });
    expect(r.payload.lines.map((l) => l.user_id)).toEqual([A, B, C]);
    expect(r.deadlineDays).toBe(7);
  });

  it("refuses a start before the earliest allowed month, a bad due day and a payer who isn't a resident", () => {
    const r = buildRentProposal(
      {
        ...base,
        effectiveMonth: "2026-11",
        dueDay: "31",
        landlordPayerId: "x",
      },
      pctx,
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const fields = r.errors.map((e) => e.field);
    expect(fields).toEqual(
      expect.arrayContaining(["effectiveMonth", "dueDay", "landlordPayerId"]),
    );
  });

  it("direct mode has no landlord payer; deadline is 1 to 30 days", () => {
    const r = buildRentProposal(
      {
        ...base,
        paymentMode: "direct",
        landlordPayerId: A,
        deadlineDays: "31",
      },
      pctx,
    );
    expect(r.ok).toBe(false);
    const ok = buildRentProposal(
      { ...base, paymentMode: "direct", landlordPayerId: "" },
      pctx,
    );
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.payload.landlord_payer_id).toBeNull();
  });

  it("refuses card numbers in the note", () => {
    const r = buildRentProposal(
      { ...base, note: "paid with 4111 1111 1111 1111" },
      pctx,
    );
    expect(r.ok).toBe(false);
  });
});

describe("rooms", () => {
  it("validates name, area and features", () => {
    expect(
      buildRoom(
        {
          name: " Room by the stairs ",
          features: ["large_window"],
          featureNote: "",
          area: "120",
          notes: "",
        },
        { otherNames: [] },
      ).ok,
    ).toBe(true);
    const dup = buildRoom(
      { name: "room 1", features: [], featureNote: "", area: "", notes: "" },
      { otherNames: ["Room 1"] },
    );
    expect(dup.ok).toBe(false);
    const bad = buildRoom(
      {
        name: "",
        features: ["hot_tub"],
        featureNote: "",
        area: "0",
        notes: "",
      },
      { otherNames: [] },
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok)
      expect(bad.errors.map((e) => e.field).sort()).toEqual([
        "area",
        "features",
        "name",
      ]);
  });
});

describe("proposal tally (silence is not consent)", () => {
  const now = new Date("2026-12-16T10:00:00Z");
  it("open until every affected resident approves; a single reject rejects", () => {
    const t = proposalTally({
      status: "open",
      required: members,
      votes: [
        { userId: A, response: "approve" },
        { userId: B, response: "approve" },
      ],
      expiresAt: "2026-12-20T10:00:00Z",
      now,
    });
    expect(t.state).toBe("open");
    expect(t.waitingFor).toEqual([C]);
    expect(t.approvals).toBe(2);

    const r = proposalTally({
      status: "open",
      required: members,
      votes: [{ userId: B, response: "reject" }],
      expiresAt: "2026-12-20T10:00:00Z",
      now,
    });
    expect(r.state).toBe("rejected");
  });

  it("past the deadline it reads as expired even before anyone sweeps it", () => {
    const t = proposalTally({
      status: "open",
      required: members,
      votes: [],
      expiresAt: "2026-12-15T10:00:00Z",
      now,
    });
    expect(t.state).toBe("expired");
  });
});

describe("rent charges and payments (FSD §5.1)", () => {
  it("status is derived from payments; overdue is a flag", () => {
    expect(
      rentChargeStatus({
        totalPaise: 100,
        paidPaise: 0,
        dueDate: "2026-12-05",
        today: "2026-12-16",
      }),
    ).toEqual({ status: "due", overdue: true });
    expect(
      rentChargeStatus({
        totalPaise: 100,
        paidPaise: 40,
        dueDate: "2026-12-20",
        today: "2026-12-16",
      }),
    ).toEqual({ status: "partially_paid", overdue: false });
    expect(
      rentChargeStatus({
        totalPaise: 100,
        paidPaise: 100,
        dueDate: "2026-12-05",
        today: "2026-12-16",
      }),
    ).toEqual({ status: "paid", overdue: false });
  });

  it("single payer: the journal credits the payer and charges everyone else their share", () => {
    const entries = rentJournalEntries(A, [
      { userId: A, amountPaise: 1_200_000 },
      { userId: B, amountPaise: 1_100_000 },
      { userId: C, amountPaise: 1_000_000 },
    ]);
    expect(entries).toEqual([
      { userId: A, amountPaise: 2_100_000 },
      { userId: B, amountPaise: -1_100_000 },
      { userId: C, amountPaise: -1_000_000 },
    ]);
    expect(entries.reduce((s, e) => s + e.amountPaise, 0)).toBe(0);
  });

  const pay = {
    id: ALLOC,
    amount: "33000",
    paidOn: "2026-12-03",
    method: "upi",
    reference: "",
  };
  const single = {
    meId: A,
    mode: "single_payer" as const,
    landlordPayerId: A,
    totalPaise: 3_300_000,
    paidPaise: 0,
    myShare: 1_200_000,
    myPaid: 0,
    today: "2026-12-16",
  };

  it("single payer must pay the full rent, and only the landlord payer records it", () => {
    expect(buildRentPayment(pay, single).ok).toBe(true);
    expect(buildRentPayment({ ...pay, amount: "30000" }, single).ok).toBe(
      false,
    );
    expect(buildRentPayment(pay, { ...single, meId: B }).ok).toBe(false);
  });

  it("direct: each pays up to their own remaining share; no future dates", () => {
    const direct = {
      ...single,
      mode: "direct" as const,
      landlordPayerId: null,
      myPaid: 200_000,
    };
    expect(buildRentPayment({ ...pay, amount: "10000" }, direct).ok).toBe(true);
    expect(buildRentPayment({ ...pay, amount: "10000.01" }, direct).ok).toBe(
      false,
    );
    expect(
      buildRentPayment({ ...pay, amount: "100", paidOn: "2026-12-17" }, direct)
        .ok,
    ).toBe(false);
  });
});
