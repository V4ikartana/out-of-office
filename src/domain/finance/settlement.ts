/**
 * Simplified settlement plan (D-005, BR-FIN-04): greedy largest-debtor → largest-creditor.
 * Produces at most n−1 transfers. Deterministic: ties ordered by member id.
 */
import { MoneyError, sumPaise, type Paise } from "./money";

export interface Transfer {
  from: string;
  to: string;
  amount: Paise;
}

export function planSettlements(balances: ReadonlyMap<string, Paise>): Transfer[] {
  const total = sumPaise([...balances.values()]);
  if (total !== 0) throw new MoneyError(`Balances do not net to zero (off by ${total} paise)`);

  const byAmount = (a: [string, number], b: [string, number]) =>
    b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  const creditors = [...balances].filter(([, v]) => v > 0).sort(byAmount);
  const debtors = [...balances].filter(([, v]) => v < 0).map(([k, v]) => [k, -v] as [string, number]).sort(byAmount);

  const transfers: Transfer[] = [];
  let ci = 0;
  let di = 0;
  while (ci < creditors.length && di < debtors.length) {
    const c = creditors[ci];
    const d = debtors[di];
    const amount = Math.min(c[1], d[1]);
    transfers.push({ from: d[0], to: c[0], amount });
    c[1] -= amount;
    d[1] -= amount;
    if (c[1] === 0) ci++;
    if (d[1] === 0) di++;
  }
  return transfers;
}
