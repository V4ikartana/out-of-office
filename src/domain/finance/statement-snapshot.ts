/**
 * Issued statements (D-061, FSD §5.4.3 / FSD-FIN-04-AC5). A finished month is frozen as a canonical snapshot:
 * maps become sorted arrays and keys are in a fixed order, so the same ledger always gives the same text
 * and therefore the same hash. Pure: hashing happens on the server.
 */
import type { Paise } from "./money";
import type { Statement } from "./statement";

export interface StatementSnapshot {
  v: 1;
  month: string;
  balances: { userId: string; opening: Paise; movement: Paise; closing: Paise }[];
  byKind: { kind: string; count: number; perMember: { userId: string; paise: Paise }[] }[];
  journals: string[];
  spending: { total: Paise; byCategory: { category: string; total: Paise }[]; shareOf: { userId: string; paise: Paise }[] };
  plan: { from: string; to: string; amount: Paise }[];
}

const byId = <T extends { userId: string }>(a: T, b: T) => (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0);
const pairs = (m: Map<string, Paise>) => [...m].map(([userId, paise]) => ({ userId, paise })).sort(byId);

export function statementSnapshot(st: Statement): StatementSnapshot {
  return {
    v: 1,
    month: st.month,
    balances: [...st.closing.keys()]
      .map((userId) => ({
        userId,
        opening: st.opening.get(userId) ?? 0,
        movement: st.movement.get(userId) ?? 0,
        closing: st.closing.get(userId) ?? 0,
      }))
      .sort(byId),
    byKind: st.byKind
      .map((k) => ({ kind: k.kind, count: k.count, perMember: pairs(k.perMember) }))
      .sort((a, b) => (a.kind < b.kind ? -1 : 1)),
    journals: st.journals.map((j) => j.id).sort(),
    spending: {
      total: st.spending.total,
      byCategory: [...st.spending.byCategory].sort((a, b) => (a.category < b.category ? -1 : 1)).map((c) => ({ category: c.category, total: c.total })),
      shareOf: pairs(st.spending.shareOf),
    },
    plan: st.plan.map((t) => ({ from: t.from, to: t.to, amount: t.amount })),
  };
}

/** Deterministic JSON: object keys sorted at every level. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(v);
}

/**
 * Settled (FSD §5.4.3): every debt and credit at the month's close has been covered by confirmed settlements
 * booked after it. `paidAfter` is each member's net from settlement journals in later periods.
 */
export function statementSettled(closing: readonly { userId: string; closing: Paise }[], paidAfter: ReadonlyMap<string, Paise>): boolean {
  return closing.every(({ userId, closing: c }) => {
    const s = paidAfter.get(userId) ?? 0;
    if (c < 0) return s >= -c; // owed money: has paid at least that much
    if (c > 0) return s <= -c; // was owed: has received at least that much
    return true;
  });
}
