/**
 * "Usual month" comparison wording (D-070). Pure. Differences are facts about the household's own months,
 * never "savings": with no usual months marked there's nothing to compare.
 */
export type UsualDifference =
  | { kind: "none" }
  | { kind: "about" }
  | { kind: "more" | "less"; paise: number };

/** Within 2% of the usual figure (or both zero) reads as "about usual". */
export function usualDifference(monthPaise: number, usualPaise: number | null): UsualDifference {
  if (usualPaise === null) return { kind: "none" };
  const diff = monthPaise - usualPaise;
  if (diff === 0 || Math.abs(diff) * 50 <= usualPaise) return { kind: "about" };
  return { kind: diff > 0 ? "more" : "less", paise: Math.abs(diff) };
}
