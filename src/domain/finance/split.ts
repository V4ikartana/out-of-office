/**
 * Expense split methods (BR-FIN-02). Every method returns shares that sum to
 * exactly the total, in paise. Nonparticipants are simply absent.
 */
import { allocate } from "./allocate";
import { MoneyError, assertPaise, assertPositivePaise, sumPaise, type Paise } from "./money";

export type SplitSpec =
  | { method: "equal"; participants: string[] }
  | { method: "fixed"; amounts: { id: string; amount: Paise }[] }
  /** basis points: 100 bp = 1%. Must sum to 10,000. */
  | { method: "percent"; basisPoints: { id: string; bp: number }[] }
  | { method: "weight"; weights: { id: string; weight: number }[] }
  /**
   * Item-level: each item split equally among its participants. Any difference between
   * the bill total and the item subtotal (tax, delivery, discount) is shared in proportion
   * to each person's item subtotal.
   */
  | { method: "item"; items: { label: string; amount: Paise; participants: string[] }[] };

export type Shares = Map<string, Paise>;

export function computeShares(total: Paise, spec: SplitSpec, seed: string): Shares {
  assertPositivePaise(total, "total");
  switch (spec.method) {
    case "equal": {
      if (spec.participants.length === 0) throw new MoneyError("Choose at least one person to split with");
      return allocate(total, spec.participants.map((id) => ({ id, weight: 1 })), seed);
    }
    case "fixed": {
      if (spec.amounts.length === 0) throw new MoneyError("Add at least one amount");
      const ids = new Set<string>();
      for (const a of spec.amounts) {
        assertPaise(a.amount, `amount for ${a.id}`);
        if (a.amount < 0) throw new MoneyError("Fixed amounts cannot be negative");
        if (ids.has(a.id)) throw new MoneyError(`Duplicate participant ${a.id}`);
        ids.add(a.id);
      }
      const sum = sumPaise(spec.amounts.map((a) => a.amount));
      if (sum !== total) {
        throw new MoneyError(`Fixed amounts add up to ${sum} paise but the total is ${total} paise`);
      }
      return new Map(spec.amounts.map((a) => [a.id, a.amount]));
    }
    case "percent": {
      const sum = spec.basisPoints.reduce((s, p) => s + p.bp, 0);
      if (spec.basisPoints.some((p) => !Number.isInteger(p.bp) || p.bp < 0)) {
        throw new MoneyError("Percentages must be non-negative with at most two decimals");
      }
      if (sum !== 10_000) throw new MoneyError(`Percentages add up to ${sum / 100}%, not 100%`);
      return allocate(total, spec.basisPoints.map((p) => ({ id: p.id, weight: p.bp })), seed);
    }
    case "weight": {
      return allocate(total, spec.weights, seed);
    }
    case "item": {
      if (spec.items.length === 0) throw new MoneyError("Add at least one item");
      const subtotals = new Map<string, Paise>();
      spec.items.forEach((item, i) => {
        assertPositivePaise(item.amount, `item "${item.label}"`);
        if (item.participants.length === 0) throw new MoneyError(`Item "${item.label}" has nobody to split with`);
        const s = allocate(item.amount, item.participants.map((id) => ({ id, weight: 1 })), `${seed}#${i}`);
        for (const [id, v] of s) subtotals.set(id, (subtotals.get(id) ?? 0) + v);
      });
      const itemsTotal = sumPaise([...subtotals.values()]);
      const diff = total - itemsTotal;
      if (diff === 0) return subtotals;
      if (diff < 0 && -diff > itemsTotal) throw new MoneyError("Discount is larger than the items");
      const extra = allocate(diff, [...subtotals].map(([id, v]) => ({ id, weight: v })), `${seed}#extra`);
      const out: Shares = new Map();
      for (const [id, v] of subtotals) out.set(id, v + (extra.get(id) ?? 0));
      return out;
    }
  }
}

/**
 * Shares of a reduced (net) amount, e.g. after confirmed cashback.
 * Equal/percent/weight re-run the same rule on the net amount, so the result equals
 * "split the net" exactly (BRD: 3,000 − 300 → 900 each). Fixed and item splits scale
 * proportionally to the gross shares.
 */
export function computeNetShares(gross: Paise, net: Paise, spec: SplitSpec, seed: string): Shares {
  assertPaise(net, "net");
  if (net < 0 || net > gross) throw new MoneyError("Net amount must be between 0 and the gross amount");
  const grossShares = computeShares(gross, spec, seed);
  if (net === 0) return new Map([...grossShares.keys()].map((id) => [id, 0]));
  if (spec.method === "equal" || spec.method === "percent" || spec.method === "weight") {
    return computeShares(net, spec, seed);
  }
  return allocate(net, [...grossShares].map(([id, v]) => ({ id, weight: v })), `${seed}#net`);
}
