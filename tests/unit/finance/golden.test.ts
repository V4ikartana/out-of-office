/**
 * BRD §3 acceptance golden cases. Member ids are demo fixtures, not real people.
 * If any of these change, a financial behaviour changed — treat as a release blocker.
 */
import { describe, expect, it } from "vitest";
import {
  allocate,
  balances,
  cashbackJournal,
  computeShares,
  expenseJournal,
  parseRupees,
  planSettlements,
  reversalJournal,
  settlementJournal,
  type ExpenseInput,
} from "@/domain/finance";

const A = "demo-a";
const B = "demo-b";
const C = "demo-c";
const ALL = [A, B, C];
const rs = (r: number) => r * 100; // rupees → paise for readable fixtures
const sum = (m: Map<string, number>) => [...m.values()].reduce((s, v) => s + v, 0);

describe("BRD acceptance: rent and splits", () => {
  it("a ₹33,000 rent allocation (fixed amounts) totals exactly ₹33,000", () => {
    // Demo allocation — deliberately NOT the BRD proposal (D-015).
    const shares = computeShares(rs(33_000), {
      method: "fixed",
      amounts: [
        { id: A, amount: rs(11_200) },
        { id: B, amount: rs(11_000) },
        { id: C, amount: rs(10_800) },
      ],
    }, "rent-2027-01");
    expect(sum(shares)).toBe(rs(33_000));
  });

  it("rejects fixed amounts that don't add up — never silently absorbs a difference", () => {
    expect(() =>
      computeShares(rs(33_000), { method: "fixed", amounts: [{ id: A, amount: rs(11_000) }, { id: B, amount: rs(11_000) }] }, "x"),
    ).toThrow(/add up/);
  });

  it("a percentage allocation of ₹33,000 still totals exactly", () => {
    const shares = computeShares(rs(33_000), {
      method: "percent",
      basisPoints: [{ id: A, bp: 3939 }, { id: B, bp: 3182 }, { id: C, bp: 2879 }],
    }, "rent");
    expect(sum(shares)).toBe(rs(33_000));
  });

  it("₹1,000 / 3 allocates 333.34, 333.33, 333.33 (largest remainder)", () => {
    const shares = computeShares(rs(1_000), { method: "equal", participants: ALL }, "expense-1");
    expect([...shares.values()].sort((x, y) => y - x)).toEqual([33_334, 33_333, 33_333]);
    expect(sum(shares)).toBe(rs(1_000));
  });

  it("rounding is repeatable: same expense id → identical result", () => {
    const a = computeShares(rs(1_000), { method: "equal", participants: ALL }, "expense-42");
    const b = computeShares(rs(1_000), { method: "equal", participants: [C, A, B] }, "expense-42");
    expect(Object.fromEntries(a)).toEqual(Object.fromEntries(b));
  });

  it("the spare paisa is not always given to the same member across expenses", () => {
    const winners = new Set<string>();
    for (let i = 0; i < 30; i++) {
      const s = allocate(rs(1_000), ALL.map((id) => ({ id, weight: 1 })), `expense-${i}`);
      winners.add([...s].find(([, v]) => v === 33_334)![0]);
    }
    expect(winners.size).toBe(3);
  });
});

describe("BRD acceptance: cashback (BR-FIN-03)", () => {
  const wifi: ExpenseInput = { id: "wifi-1", total: rs(1_000), payers: [{ memberId: A, amount: rs(1_000) }], split: { method: "equal", participants: ALL } };
  const power: ExpenseInput = { id: "power-1", total: rs(3_000), payers: [{ memberId: A, amount: rs(3_000) }], split: { method: "equal", participants: ALL } };

  it("Wi-Fi 1,000 with 250 credited cashback → 250 per person; electricity 3,000 − 300 → 900 each", () => {
    const journals = [
      expenseJournal(wifi),
      cashbackJournal({ expense: wifi, recipientId: A, credited: rs(250) }),
      expenseJournal(power),
      cashbackJournal({ expense: power, recipientId: A, credited: rs(300) }),
    ];
    const bal = balances(journals);
    // Payer is reimbursed 2,300 in total by the other two…
    expect(bal.get(A)).toBe(rs(2_300));
    expect(bal.get(B)).toBe(-rs(1_150));
    expect(bal.get(C)).toBe(-rs(1_150));
    // …and keeps 550 cashback against 4,000 gross: net burden 4,000 − 550 − 2,300 = 1,150 each.
    expect(rs(4_000) - rs(550) - bal.get(A)!).toBe(rs(1_150));
  });

  it("pending/expected rewards are not booked: only credited cashback creates a journal", () => {
    // There is no API to book an expected reward; balances without a cashback journal use gross.
    const bal = balances([expenseJournal(power)]);
    expect(bal.get(B)).toBe(-rs(1_000));
  });

  it("partial credits accumulate to exactly the same result as one credit", () => {
    const once = balances([expenseJournal(wifi), cashbackJournal({ expense: wifi, recipientId: A, credited: rs(250) })]);
    const parts = balances([
      expenseJournal(wifi),
      cashbackJournal({ expense: wifi, recipientId: A, credited: 10_001 }),
      cashbackJournal({ expense: wifi, recipientId: A, credited: 14_999, previouslyCredited: 10_001 }),
    ]);
    expect(Object.fromEntries(parts)).toEqual(Object.fromEntries(once));
  });

  it("a reversed (clawed-back) reward restores the gross split exactly", () => {
    const bal = balances([
      expenseJournal(wifi),
      cashbackJournal({ expense: wifi, recipientId: A, credited: rs(250) }),
      cashbackJournal({ expense: wifi, recipientId: A, credited: -rs(250), previouslyCredited: rs(250) }),
    ]);
    expect(Object.fromEntries(bal)).toEqual(Object.fromEntries(balances([expenseJournal(wifi)])));
  });

  it("cashback cannot exceed the expense or double count", () => {
    expect(() => cashbackJournal({ expense: wifi, recipientId: A, credited: rs(800), previouslyCredited: rs(250) })).toThrow(/exceed/);
  });

  it("cashback after settlement posts a credit adjustment instead of rewriting the settled period", () => {
    const period1 = [expenseJournal(power)];
    const plan = planSettlements(balances(period1));
    const settled = [...period1, ...plan.map((t) => settlementJournal(t.from, t.to, t.amount))];
    expect([...balances(settled).values()].every((v) => v === 0)).toBe(true);

    const adj = cashbackJournal({ expense: power, recipientId: A, credited: rs(300), afterSettlement: true });
    expect(adj.kind).toBe("cashback_adjustment");
    const bal = balances([...settled, adj]);
    expect(bal.get(A)).toBe(-rs(200)); // A received 300 cashback; owes 100 to each of B and C
    expect(bal.get(B)).toBe(rs(100));
    expect(bal.get(C)).toBe(rs(100));
  });
});

describe("BRD acceptance: ledger and settlements (BR-FIN-04)", () => {
  it("reversal after settlement produces a correct adjustment, and every journal balances", () => {
    const x: ExpenseInput = { id: "groc-1", total: rs(1_000), payers: [{ memberId: B, amount: rs(1_000) }], split: { method: "equal", participants: ALL } };
    const j = expenseJournal(x);
    const settled = [j, ...planSettlements(balances([j])).map((t) => settlementJournal(t.from, t.to, t.amount))];
    expect([...balances(settled).values()].every((v) => v === 0)).toBe(true);
    // Expense was entered wrongly and is reversed after settlement → B now owes back.
    const after = balances([...settled, reversalJournal(j)]);
    expect(sum(after)).toBe(0);
    // Post-reversal balances are exactly the negation of what the expense created.
    for (const [id, v] of balances([j])) expect(after.get(id)).toBe(-v);
    expect(after.get(B)).toBe(-(rs(1_000) - computeShares(x.total, x.split, x.id).get(B)!));
    // Re-plan settles it back in ≤ 2 transfers.
    expect(planSettlements(after).length).toBeLessThanOrEqual(2);
  });

  it("settlement plan uses at most n−1 transfers and clears all balances", () => {
    const bal = new Map([[A, 120_000], [B, -70_000], [C, -50_000]]);
    const plan = planSettlements(bal);
    expect(plan.length).toBeLessThanOrEqual(2);
    const after = balances([...plan.map((t) => settlementJournal(t.from, t.to, t.amount))]);
    for (const [id, v] of bal) expect((after.get(id) ?? 0) + v).toBe(0);
  });

  it("rejects balances that don't net to zero", () => {
    expect(() => planSettlements(new Map([[A, 100], [B, -99]]))).toThrow(/net to zero/);
  });
});

describe("money parsing", () => {
  it.each([
    ["1,000", 100_000],
    ["₹ 333.5", 33_350],
    ["12.05", 1_205],
    ["0.01", 1],
  ])("parses %s", (input, paise) => expect(parseRupees(input)).toBe(paise));

  it("refuses to silently round three decimals", () => {
    expect(() => parseRupees("1.005")).toThrow();
  });
});
