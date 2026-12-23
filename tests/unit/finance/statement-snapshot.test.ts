import { describe, expect, it } from "vitest";
import { buildStatement } from "@/domain/finance";
import { canonicalJson, statementSettled, statementSnapshot } from "@/domain/finance/statement-snapshot";

const A = "a", B = "b", C = "c";
const j = (id: string, period: string, kind: string, e: [string, number][]) => ({
  id, kind, period, createdAt: `${period}T10:00:00Z`, memo: null, entries: e.map(([userId, amountPaise]) => ({ userId, amountPaise })),
});
const journals = [
  j("j1", "2026-11-01", "expense", [[A, 60000], [B, -30000], [C, -30000]]),
  j("j2", "2026-12-01", "expense", [[B, 9000], [A, -3000], [C, -6000]]),
];

describe("issued statement snapshot (D-061)", () => {
  it("is identical however the inputs are ordered, so the hash repeats (FSD-FIN-04-AC5)", () => {
    const one = buildStatement({ month: "2026-11", journals, expenses: [], memberIds: [A, B, C] });
    const two = buildStatement({ month: "2026-11", journals: [...journals].reverse(), expenses: [], memberIds: [C, A, B] });
    expect(canonicalJson(statementSnapshot(one))).toBe(canonicalJson(statementSnapshot(two)));
    expect(canonicalJson({ b: 1, a: [{ d: 2, c: 3 }] })).toBe('{"a":[{"c":3,"d":2}],"b":1}');
  });

  it("is settled only once confirmed settlements cover every closing debt", () => {
    const closing = [{ userId: A, closing: 60000 }, { userId: B, closing: -30000 }, { userId: C, closing: -30000 }];
    expect(statementSettled(closing, new Map())).toBe(false);
    expect(statementSettled(closing, new Map([[B, 30000], [A, -30000]]))).toBe(false);
    expect(statementSettled(closing, new Map([[B, 30000], [C, 30000], [A, -60000]]))).toBe(true);
    expect(statementSettled([{ userId: A, closing: 0 }], new Map())).toBe(true);
  });
});
