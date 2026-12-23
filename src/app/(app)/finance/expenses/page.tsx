import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { ExpenseList, NoExpensesYet } from "@/components/finance/expense-list";
import {
  EXPENSE_CATEGORIES,
  formatPaise,
  hasFilters,
  matchesExpense,
  parseExpenseFilters,
  type ExpenseFilters,
} from "@/domain/finance";
import { formatMonth } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import {
  householdResidents,
  listExpenses,
  type ExpenseSummary,
  type Resident,
} from "@/server/finance/queries";

export const metadata = { title: "Expenses" };

/** How many matches we draw at once; the count and total always cover every match. */
const SHOW = 300;

const input =
  "h-12 w-full rounded-xl border border-line-strong bg-surface-sunken px-4 text-base outline-none focus-visible:ring-2 focus-visible:ring-focus";

export default function ExpensesPage({
  searchParams,
}: PageProps<"/finance/expenses">) {
  return (
    <>
      <PageHeader label={{ plain: "Expenses", fun: "Accounts payable" }}>
        <Link
          href="/finance"
          className="min-h-11 content-center text-sm text-muted underline"
        >
          ← Money
        </Link>
      </PageHeader>
      <Suspense
        fallback={
          <div
            className="h-64 shimmer rounded-3xl bg-surface-sunken"
            aria-label="Loading"
          />
        }
      >
        <AllExpenses searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function AllExpenses({
  searchParams,
}: {
  searchParams: PageProps<"/finance/expenses">["searchParams"];
}) {
  const [params, me] = await Promise.all([searchParams, requireMember()]);
  const residents = await householdResidents(me.householdId);
  const filters = parseExpenseFilters(params, {
    memberIds: residents.map((r) => r.userId),
  });
  const fromDb = await listExpenses(me.householdId, filters);
  const matches = fromDb.filter((x) => matchesExpense(x, filters));
  const filtered = hasFilters(filters);

  if (!filtered && matches.length === 0) return <NoExpensesYet />;
  const nameOf = (id: string) =>
    residents.find((r) => r.userId === id)?.displayName ?? "Former resident";
  const shown = matches.slice(0, SHOW);
  const postedTotal = matches
    .filter((x) => x.status === "posted")
    .reduce((s, x) => s + x.totalPaise, 0);

  const months = new Map<string, ExpenseSummary[]>();
  for (const x of shown) {
    const key = x.expenseDate.slice(0, 7);
    months.set(key, [...(months.get(key) ?? []), x]);
  }
  return (
    <>
      <Filters filters={filters} residents={residents} meId={me.userId} />
      <p className="text-sm text-muted" role="status">
        {matches.length === 0
          ? "Nothing matches these filters."
          : `${matches.length} ${matches.length === 1 ? "expense" : "expenses"} · ${formatPaise(postedTotal)} posted`}
      </p>
      {[...months].map(([month, list]) => (
        <section
          key={month}
          className="flex flex-col gap-3"
          aria-label={formatMonth(`${month}-01`)}
        >
          <h2 className="font-semibold">{formatMonth(`${month}-01`)}</h2>
          <ExpenseList expenses={list} meId={me.userId} nameOf={nameOf} />
        </section>
      ))}
      {matches.length > SHOW ? (
        <p className="text-sm text-muted">
          Showing the latest {SHOW} of {matches.length}. Pick a month to see the
          rest.
        </p>
      ) : null}
    </>
  );
}

/** A plain GET form: works without JavaScript, and the URL can be bookmarked. */
function Filters({
  filters,
  residents,
  meId,
}: {
  filters: ExpenseFilters;
  residents: Resident[];
  meId: string;
}) {
  const active = hasFilters(filters);
  return (
    <details open={active} className="card rounded-3xl p-4">
      <summary className="flex min-h-11 cursor-pointer items-center font-medium">
        {active ? "Filters on" : "Filter and search"}
      </summary>
      <form
        method="get"
        action="/finance/expenses"
        className="mt-3 flex flex-col gap-4"
        role="search"
      >
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium">Search</span>
          <input
            name="q"
            type="search"
            defaultValue={filters.q}
            maxLength={60}
            placeholder="e.g. wifi"
            className={input}
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium">Month</span>
            <input
              name="month"
              type="month"
              defaultValue={filters.month ?? ""}
              className={input}
            />
          </label>
          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium">Status</span>
            <select
              name="status"
              defaultValue={filters.status ?? ""}
              className={input}
            >
              <option value="">Any</option>
              <option value="posted">Posted</option>
              <option value="reversed">Reversed</option>
            </select>
          </label>
          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium">Category</span>
            <select
              name="category"
              defaultValue={filters.category ?? ""}
              className={input}
            >
              <option value="">Any</option>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium">Involving</span>
            <select
              name="member"
              defaultValue={filters.member ?? ""}
              className={input}
            >
              <option value="">Anyone</option>
              {residents.map((r) => (
                <option key={r.userId} value={r.userId}>
                  {r.userId === meId ? "You" : r.displayName}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="submit"
            className="h-12 flex-1 rounded-xl bg-inverse font-semibold text-inverse-ink"
          >
            Apply
          </button>
          {active ? (
            <Link
              href="/finance/expenses"
              className="flex h-12 items-center px-4 text-sm text-muted underline"
            >
              Clear
            </Link>
          ) : null}
        </div>
      </form>
    </details>
  );
}
