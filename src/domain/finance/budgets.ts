/**
 * Monthly category budgets (FSD §6.2 "Budgets"). Pure. A tracking budget is a target anyone can set;
 * an agreed budget changes only through a `budget_commitment` proposal. Spending is posted shared
 * expenses net of credited cashback. Warnings at 80% and 100%, in-app only.
 */
import { EXPENSE_CATEGORIES } from "./expense-form";
import { parseRupees } from "./money";

export const MAX_BUDGET_PAISE = 100_000_000; // ₹10,00,000 a month

export function buildBudget(input: {
  category: string;
  amount: string;
}): { ok: true; budget: { category: string; amountPaise: number | null } } | { ok: false; field: "category" | "amount"; message: string } {
  if (!EXPENSE_CATEGORIES.some((c) => c.slug === input.category)) return { ok: false, field: "category", message: "Choose a category." };
  if (!input.amount.trim()) return { ok: true, budget: { category: input.category, amountPaise: null } };
  let paise: number;
  try {
    paise = parseRupees(input.amount);
  } catch {
    return { ok: false, field: "amount", message: "Enter the monthly amount in rupees, like 8,000." };
  }
  if (paise <= 0 || paise > MAX_BUDGET_PAISE) return { ok: false, field: "amount", message: "Enter an amount above zero, up to ₹10,00,000." };
  return { ok: true, budget: { category: input.category, amountPaise: paise } };
}

export function budgetLevel(budgetPaise: number, spentPaise: number): { percent: number; level: "ok" | "near" | "over" } {
  const percent = Math.max(0, Math.floor((spentPaise * 100) / budgetPaise));
  return { percent, level: percent >= 100 ? "over" : percent >= 80 ? "near" : "ok" };
}

/** The highest threshold (80 or 100) newly crossed by this change, or null. Same rule as the database. */
export function crossedThreshold(budgetPaise: number, before: number, after: number): 80 | 100 | null {
  for (const t of [100, 80] as const) {
    const line = (budgetPaise * t) / 100;
    if (before < line && after >= line) return t;
  }
  return null;
}

/**
 * Shared savings, measured only against budgets everyone agreed (BR-FIN-05: "agreed baselines only").
 * Tracking-only budgets and categories without a budget never count as savings.
 */
export function savingsAgainstAgreed(
  rows: readonly { category: string; budgetPaise: number | null; committed: boolean; spentPaise: number }[],
): { totalPaise: number; under: { category: string; underPaise: number }[]; agreedCount: number } {
  const agreed = rows.filter((r) => r.committed && r.budgetPaise !== null);
  const under = agreed
    .filter((r) => r.spentPaise < (r.budgetPaise as number))
    .map((r) => ({ category: r.category, underPaise: (r.budgetPaise as number) - r.spentPaise }));
  return { totalPaise: under.reduce((n, u) => n + u.underPaise, 0), under, agreedCount: agreed.length };
}
