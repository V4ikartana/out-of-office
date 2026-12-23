/**
 * Expense list filters and search (FSD §5.2 screens: month, category, member involvement, status,
 * search). Pure: parses untrusted query parameters, dropping anything that isn't a known value.
 */
import { EXPENSE_CATEGORIES, categoryLabel } from "./expense-form";

export const MAX_QUERY = 60;

export interface ExpenseFilters {
  month: string | null; // YYYY-MM
  category: string | null;
  member: string | null;
  status: "posted" | "reversed" | null;
  q: string;
}

export const NO_FILTERS: ExpenseFilters = {
  month: null,
  category: null,
  member: null,
  status: null,
  q: "",
};

type Params = Record<string, string | string[] | undefined>;

function one(params: Params, key: string): string {
  const v = params[key];
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
}

export function parseExpenseFilters(
  params: Params,
  ctx: { memberIds: readonly string[] },
): ExpenseFilters {
  const month = one(params, "month");
  const category = one(params, "category");
  const member = one(params, "member");
  const status = one(params, "status");
  return {
    month: /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : null,
    category: EXPENSE_CATEGORIES.some((c) => c.slug === category)
      ? category
      : null,
    member: ctx.memberIds.includes(member) ? member : null,
    status: status === "posted" || status === "reversed" ? status : null,
    q: one(params, "q").replace(/\s+/g, " ").slice(0, MAX_QUERY),
  };
}

export function hasFilters(f: ExpenseFilters): boolean {
  return Boolean(f.month || f.category || f.member || f.status || f.q);
}

export function filtersToQuery(f: ExpenseFilters): string {
  const p = new URLSearchParams();
  if (f.month) p.set("month", f.month);
  if (f.category) p.set("category", f.category);
  if (f.member) p.set("member", f.member);
  if (f.status) p.set("status", f.status);
  if (f.q) p.set("q", f.q);
  const s = p.toString();
  return s ? `?${s}` : "";
}

export interface FilterableExpense {
  title: string;
  category: string;
  expenseDate: string;
  status: "posted" | "reversed";
  payers: { userId: string }[];
  shares: { userId: string; sharePaise: number }[];
}

/** A resident is involved if they paid any of it or carry a share of it. */
export function involves(x: FilterableExpense, memberId: string): boolean {
  return (
    x.payers.some((p) => p.userId === memberId) ||
    x.shares.some((s) => s.userId === memberId && s.sharePaise > 0)
  );
}

export function matchesExpense(
  x: FilterableExpense,
  f: ExpenseFilters,
): boolean {
  if (f.month && x.expenseDate.slice(0, 7) !== f.month) return false;
  if (f.category && x.category !== f.category) return false;
  if (f.status && x.status !== f.status) return false;
  if (f.member && !involves(x, f.member)) return false;
  if (f.q) {
    const hay = `${x.title} ${categoryLabel(x.category)}`.toLocaleLowerCase(
      "en-IN",
    );
    if (
      !f.q
        .toLocaleLowerCase("en-IN")
        .split(" ")
        .every((word) => hay.includes(word))
    )
      return false;
  }
  return true;
}
