import Link from "next/link";
import { categoryLabel, formatPaise } from "@/domain/finance";
import { formatBusinessDate } from "@/lib/dates";
import type { ExpenseSummary } from "@/server/finance/queries";

/** Your part of an expense: what you paid minus your share. */
export function myNet(expense: ExpenseSummary, userId: string): number {
  const paid = expense.payers.filter((p) => p.userId === userId).reduce((s, p) => s + p.amountPaise, 0);
  const share = expense.shares.filter((s) => s.userId === userId).reduce((s, x) => s + x.sharePaise, 0);
  return paid - share;
}

export function ExpenseList({
  expenses,
  meId,
  nameOf,
}: {
  expenses: ExpenseSummary[];
  meId: string;
  nameOf: (id: string) => string;
}) {
  return (
    <ul className="card flex flex-col divide-y divide-line overflow-hidden rounded-3xl">
      {expenses.map((x) => {
        const net = myNet(x, meId);
        const reversed = x.status === "reversed";
        const payers = x.payers.map((p) => (p.userId === meId ? "you" : nameOf(p.userId))).join(" & ");
        return (
          <li key={x.id}>
            <Link href={`/finance/expenses/${x.id}`} className="flex items-start justify-between gap-3 p-4 active:bg-surface-sunken">
              <span className="min-w-0">
                <span className={`block truncate font-medium ${reversed ? "line-through text-muted" : ""}`}>{x.title}</span>
                <span className="block text-xs text-muted">
                  {formatBusinessDate(x.expenseDate)} · {categoryLabel(x.category)} · paid by {payers}
                </span>
                {reversed ? (
                  <span className="mt-1 inline-block rounded-full bg-surface-sunken px-2 py-0.5 text-xs">Reversed</span>
                ) : null}
              </span>
              <span className="shrink-0 text-right">
                <span className={`block font-semibold tabular-nums ${reversed ? "line-through text-muted" : ""}`}>
                  {formatPaise(x.totalPaise)}
                </span>
                {!reversed && net !== 0 ? (
                  <span className={`block text-xs tabular-nums ${net > 0 ? "text-positive" : "text-negative"}`}>
                    {net > 0 ? `you get back ${formatPaise(net)}` : `you owe ${formatPaise(-net)}`}
                  </span>
                ) : !reversed ? (
                  <span className="block text-xs text-muted">not involved</span>
                ) : null}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function NoExpensesYet() {
  return (
    <section className="card halo rounded-3xl border-dashed p-5 text-center">
      <span aria-hidden="true" className="bob mx-auto mb-2 block w-fit text-3xl">🧾</span>
      <h2 className="font-semibold">No shared spending yet.</h2>
      <p className="mt-1 text-sm text-muted">Suspiciously frugal.</p>
      <Link
        href="/finance/expenses/new"
        className="mt-4 inline-flex h-11 items-center rounded-xl bg-accent px-5 font-semibold text-accent-ink"
      >
        Add expense
      </Link>
    </section>
  );
}
