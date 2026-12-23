/**
 * Duplicate-expense warning (FSD §5.2: same amount, same category, same payer, date within 2 days).
 * Pure. The resident may still save; this only finds the expense to point at.
 */
export interface DuplicateCandidate {
  id: string;
  title: string;
  expenseDate: string;
  totalPaise: number;
  category: string;
  payerIds: string[];
}

export interface DuplicateProbe {
  id: string;
  expenseDate: string;
  totalPaise: number;
  category: string;
  payerIds: string[];
}

const dayNumber = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86_400_000;
const samePeople = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

/** The closest-dated likely duplicate, or null. */
export function likelyDuplicate(probe: DuplicateProbe, candidates: readonly DuplicateCandidate[]): DuplicateCandidate | null {
  const matches = candidates.filter(
    (c) =>
      c.id !== probe.id &&
      c.totalPaise === probe.totalPaise &&
      c.category === probe.category &&
      samePeople(c.payerIds, probe.payerIds) &&
      Math.abs(dayNumber(c.expenseDate) - dayNumber(probe.expenseDate)) <= 2,
  );
  matches.sort(
    (x, y) => Math.abs(dayNumber(x.expenseDate) - dayNumber(probe.expenseDate)) - Math.abs(dayNumber(y.expenseDate) - dayNumber(probe.expenseDate)),
  );
  return matches[0] ?? null;
}
