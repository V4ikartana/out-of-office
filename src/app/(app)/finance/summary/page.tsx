import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { EmptyNote } from "@/components/fun/bits";
import { categoryLabel, formatPaise, usualDifference } from "@/domain/finance";
import { addMonths, formatMonth, isMonth, istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { usualComparison } from "@/server/finance/budgets";
import { Loading } from "@/app/(app)/finance/rent/ui";
import { setUsualMonth } from "./actions";

export const metadata = { title: "Usual month" };

/** Household spending by category against the months residents marked as usual (FSD §5.5, D-070). */
export default function SummaryPage(props: PageProps<"/finance/summary">) {
  return (
    <>
      <Link href="/finance" className="min-h-11 content-center text-sm text-muted">
        ← Money
      </Link>
      <PageHeader label={{ plain: "Usual month", fun: "Is this normal? (Spending edition)" }}>
        <p className="text-muted">
          Shared spending by category, after credited cashback, next to the average of months you&apos;ve marked as usual.
          Household totals only; nobody&apos;s spending is compared with anybody else&apos;s.
        </p>
      </PageHeader>
      <Suspense fallback={<Loading tall />}>
        <Summary searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Summary({ searchParams }: { searchParams: PageProps<"/finance/summary">["searchParams"] }) {
  const [me, sp] = await Promise.all([requireMember(), searchParams]);
  const current = istToday(new Date()).slice(0, 7);
  const month = typeof sp.month === "string" && isMonth(sp.month) && sp.month <= current ? sp.month : current;
  const { rows, usualMonths } = await usualComparison(me.householdId, `${month}-01`);
  const isUsual = usualMonths.includes(month);
  const others = usualMonths.filter((m) => m !== month);
  const monthTotal = rows.reduce((s, r) => s + r.monthPaise, 0);
  const usualTotal = others.length ? rows.reduce((s, r) => s + (r.usualPaise ?? 0), 0) : null;
  const total = usualDifference(monthTotal, usualTotal);
  const finished = month < current;
  return (
    <>
      <nav className="flex items-center justify-between" aria-label="Month">
        <Link href={`/finance/summary?month=${addMonths(month, -1)}`} className="min-h-11 content-center px-2" aria-label="Previous month">
          ←
        </Link>
        <h2 className="font-semibold">
          {formatMonth(`${month}-01`)}
          {isUsual ? <span className="ml-2 rounded-full bg-accent-soft px-2 py-0.5 text-xs font-normal">Usual</span> : null}
        </h2>
        {month < current ? (
          <Link href={`/finance/summary?month=${addMonths(month, 1)}`} className="min-h-11 content-center px-2" aria-label="Next month">
            →
          </Link>
        ) : (
          <span className="w-8" />
        )}
      </nav>
      {sp.marked ? <p role="status" className="rounded-2xl bg-accent-soft p-3 text-sm">Marked as a usual month.</p> : null}
      {sp.unmarked ? <p role="status" className="rounded-2xl bg-accent-soft p-3 text-sm">No longer counted as usual.</p> : null}
      {sp.error ? <p role="alert" className="rounded-2xl bg-warning-soft p-3 text-sm">That didn&apos;t work. Nothing changed; try again.</p> : null}

      <section className="card flex flex-col gap-1 rounded-3xl p-5">
        <p className="text-sm text-muted">Shared spending this month</p>
        <p className="text-2xl font-semibold tabular-nums">{formatPaise(monthTotal)}</p>
        <p className="text-sm">
          {total.kind === "none"
            ? "No usual months marked yet, so there's nothing to compare with."
            : total.kind === "about"
              ? `About the same as a usual month (${formatPaise(usualTotal ?? 0)}).`
              : `${formatPaise(total.paise)} ${total.kind} than a usual month (${formatPaise(usualTotal ?? 0)}).`}
        </p>
        {month === current ? <p className="text-xs text-muted">This month isn&apos;t over yet.</p> : null}
      </section>

      {rows.length === 0 ? (
        <EmptyNote emoji="📊" title="No shared spending this month, or in any usual month." />
      ) : (
        <section className="card overflow-x-auto rounded-3xl p-2" aria-labelledby="by-category">
          <h2 id="by-category" className="sr-only">By category</h2>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted">
                <th scope="col" className="p-2 font-normal">Category</th>
                <th scope="col" className="p-2 text-right font-normal">This month</th>
                <th scope="col" className="p-2 text-right font-normal">Usual</th>
                <th scope="col" className="p-2 text-right font-normal">Difference</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const d = usualDifference(r.monthPaise, r.usualPaise);
                return (
                  <tr key={r.category} className="border-t border-line">
                    <th scope="row" className="p-2 text-left font-medium">{categoryLabel(r.category)}</th>
                    <td className="p-2 text-right tabular-nums">{formatPaise(r.monthPaise)}</td>
                    <td className="p-2 text-right tabular-nums">{r.usualPaise === null ? "—" : formatPaise(r.usualPaise)}</td>
                    <td className="p-2 text-right tabular-nums">
                      {d.kind === "none" ? "—" : d.kind === "about" ? "About usual" : `${d.kind === "more" ? "+" : "−"}${formatPaise(d.paise)}`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      <section className="card flex flex-col gap-2 rounded-3xl p-5" aria-labelledby="usual-title">
        <h2 id="usual-title" className="font-semibold">Usual months</h2>
        <p className="text-sm text-muted">
          {others.length
            ? `Compared with the average of ${others.length === 1 ? "1 month" : `${others.length} months`}: ${others.map((m) => formatMonth(`${m}-01`)).join(", ")}.`
            : "None yet. Pick a month that felt normal: no move-in, no guests for a fortnight, no new fridge."}{" "}
          Anyone can mark or unmark a finished month.
        </p>
        {finished ? (
          <form action={setUsualMonth}>
            <input type="hidden" name="month" value={month} />
            <input type="hidden" name="on" value={isUsual ? "0" : "1"} />
            <button className="min-h-11 w-full rounded-xl border border-line-strong font-semibold">
              {isUsual ? `Stop counting ${formatMonth(`${month}-01`)} as usual` : `Count ${formatMonth(`${month}-01`)} as a usual month`}
            </button>
          </form>
        ) : (
          <p className="text-xs text-muted">Only a finished month can be marked as usual.</p>
        )}
      </section>
    </>
  );
}
