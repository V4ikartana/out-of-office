/**
 * Largest-remainder allocation with deterministic tie-break (D-003).
 *
 * Splits `total` paise across participants in proportion to integer weights.
 * - Each participant first gets floor(total * w / W).
 * - Leftover paise go one at a time to the largest fractional remainders.
 * - Ties are broken by fnv1a(seed + ":" + id) ascending, then id ascending.
 *   Using the expense id as seed means the spare paisa doesn't systematically
 *   land on the same resident, while the same input always gives the same output.
 *
 * Uses BigInt internally so total * weight can never overflow.
 */
import { MoneyError, assertPaise, type Paise } from "./money";

export interface Weighted {
  id: string;
  weight: number; // non-negative safe integer
}

/** 32-bit FNV-1a. Tiny, pure, portable (browser + server), deterministic. */
export function fnv1a(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function tieBreakOrder(seed: string, ids: readonly string[]): string[] {
  return [...ids].sort((a, b) => {
    const ha = fnv1a(`${seed}:${a}`);
    const hb = fnv1a(`${seed}:${b}`);
    if (ha !== hb) return ha - hb;
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

export function allocate(total: Paise, parts: readonly Weighted[], seed: string): Map<string, Paise> {
  assertPaise(total, "total");
  if (parts.length === 0) throw new MoneyError("At least one participant is required");
  const ids = new Set<string>();
  for (const p of parts) {
    if (ids.has(p.id)) throw new MoneyError(`Duplicate participant ${p.id}`);
    ids.add(p.id);
    if (!Number.isSafeInteger(p.weight) || p.weight < 0) {
      throw new MoneyError(`Weight for ${p.id} must be a non-negative integer`);
    }
  }
  const W = parts.reduce((s, p) => s + BigInt(p.weight), 0n);
  if (W === 0n) throw new MoneyError("Weights must not all be zero");

  // Negative totals (e.g. discounts/credits) are allocated on the absolute value, then negated,
  // so the rounding rule is symmetric.
  const sign = total < 0 ? -1n : 1n;
  const T = BigInt(Math.abs(total));

  const result = new Map<string, Paise>();
  const remainders: { id: string; rem: bigint }[] = [];
  let allocated = 0n;
  for (const p of parts) {
    const num = T * BigInt(p.weight);
    const base = num / W;
    result.set(p.id, Number(base));
    allocated += base;
    remainders.push({ id: p.id, rem: num % W });
  }

  let leftover = T - allocated; // always < parts.length
  if (leftover > 0n) {
    const order = tieBreakOrder(seed, remainders.map((r) => r.id));
    const rank = new Map(order.map((id, i) => [id, i]));
    const sorted = remainders
      .filter((r) => r.rem > 0n)
      .sort((a, b) => (a.rem === b.rem ? rank.get(a.id)! - rank.get(b.id)! : a.rem > b.rem ? -1 : 1));
    for (const r of sorted) {
      if (leftover === 0n) break;
      result.set(r.id, result.get(r.id)! + 1);
      leftover -= 1n;
    }
  }

  if (sign < 0n) for (const [k, v] of result) result.set(k, v === 0 ? 0 : -v);
  return result;
}
