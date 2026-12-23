/**
 * Randomised invariant tests (seeded → reproducible). 2,000 cases per property.
 */
import { describe, expect, it } from "vitest";
import {
  balances,
  cashbackJournal,
  computeNetShares,
  computeShares,
  expenseJournal,
  planSettlements,
  reversalJournal,
  settlementJournal,
  type ExpenseInput,
  type SplitSpec,
} from "@/domain/finance";

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0;
    s ^= s + Math.imul(s ^ (s >>> 7), s | 61);
    return ((s ^ (s >>> 14)) >>> 0) / 4294967296;
  };
}
const MEMBERS = ["m1", "m2", "m3", "m4"];

function randomSpec(r: () => number, total: number): SplitSpec {
  const people = MEMBERS.filter(() => r() < 0.75);
  if (people.length === 0) people.push("m1");
  const kind = Math.floor(r() * 5);
  if (kind === 0) return { method: "equal", participants: people };
  if (kind === 1) {
    const weights = people.map((id) => ({ id, weight: 1 + Math.floor(r() * 9) }));
    return { method: "weight", weights };
  }
  if (kind === 2) {
    let left = 10_000;
    const basisPoints = people.map((id, i) => {
      const bp = i === people.length - 1 ? left : Math.floor(r() * left);
      left -= bp;
      return { id, bp };
    });
    return { method: "percent", basisPoints };
  }
  if (kind === 3) {
    let left = total;
    const amounts = people.map((id, i) => {
      const a = i === people.length - 1 ? left : Math.floor(r() * left);
      left -= a;
      return { id, amount: a };
    });
    return { method: "fixed", amounts };
  }
  const n = 1 + Math.floor(r() * 4);
  const items = Array.from({ length: n }, (_, i) => ({
    label: `item${i}`,
    amount: 1 + Math.floor(r() * Math.max(1, Math.floor(total / n))),
    participants: people.filter(() => r() < 0.7).concat(people[0]).filter((v, k, a) => a.indexOf(v) === k),
  }));
  return { method: "item", items };
}

describe("finance invariants", () => {
  it("every split sums to the total exactly and no share is negative", () => {
    const r = rng(1);
    for (let i = 0; i < 2000; i++) {
      const total = 1 + Math.floor(r() * 5_000_000);
      const spec = randomSpec(r, total);
      const shares = computeShares(total, spec, `e${i}`);
      expect([...shares.values()].reduce((s, v) => s + v, 0)).toBe(total);
      for (const v of shares.values()) expect(v).toBeGreaterThanOrEqual(0);
    }
  });

  it("equal splits never differ by more than one paisa", () => {
    const r = rng(2);
    for (let i = 0; i < 2000; i++) {
      const total = 1 + Math.floor(r() * 10_000_000);
      const n = 1 + Math.floor(r() * 4);
      const vals = [...computeShares(total, { method: "equal", participants: MEMBERS.slice(0, n) }, `e${i}`).values()];
      expect(Math.max(...vals) - Math.min(...vals)).toBeLessThanOrEqual(1);
    }
  });

  it("expense, cashback, reversal and settlement journals always balance; settling clears all balances", () => {
    const r = rng(3);
    for (let i = 0; i < 500; i++) {
      const journals = [];
      for (let k = 0; k < 6; k++) {
        const total = 100 + Math.floor(r() * 2_000_000);
        const payer = MEMBERS[Math.floor(r() * MEMBERS.length)];
        const x: ExpenseInput = { id: `e${i}-${k}`, total, payers: [{ memberId: payer, amount: total }], split: randomSpec(r, total) };
        const j = expenseJournal(x);
        journals.push(j);
        if (r() < 0.4) {
          const cb = Math.floor(r() * total);
          if (cb > 0) journals.push(cashbackJournal({ expense: x, recipientId: payer, credited: cb }));
        }
        if (r() < 0.15) journals.push(reversalJournal(j));
      }
      const bal = balances(journals);
      expect([...bal.values()].reduce((s, v) => s + v, 0)).toBe(0);
      const plan = planSettlements(bal);
      expect(plan.length).toBeLessThanOrEqual(MEMBERS.length - 1);
      const after = balances([...journals, ...plan.map((t) => settlementJournal(t.from, t.to, t.amount))]);
      for (const v of after.values()) expect(v).toBe(0);
    }
  });

  it("net shares after cashback equal 'split the net' for equal splits", () => {
    const r = rng(4);
    for (let i = 0; i < 2000; i++) {
      const gross = 3 + Math.floor(r() * 1_000_000);
      const net = Math.floor(r() * gross);
      const spec: SplitSpec = { method: "equal", participants: ["m1", "m2", "m3"] };
      const viaNet = computeNetShares(gross, net, spec, `e${i}`);
      const direct = net === 0 ? new Map([["m1", 0], ["m2", 0], ["m3", 0]]) : computeShares(net, spec, `e${i}`);
      expect(Object.fromEntries(viaNet)).toEqual(Object.fromEntries(direct));
    }
  });
});
