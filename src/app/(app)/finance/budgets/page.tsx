import Link from "next/link";
import { EmptyNote } from "@/components/fun/bits";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { EXPENSE_CATEGORIES, budgetLevel, formatPaise } from "@/domain/finance";
import { addMonths, formatMonth, isMonth, istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { budgetVsActual, type BudgetRow } from "@/server/finance/budgets";
import { decisions } from "@/server/governance";
import { Banner, Loading, inputClass, primaryButton, secondaryButton } from "@/app/(app)/finance/rent/ui";
import { saveBudget } from "./actions";

export const metadata = { title: "Budgets" };

const ERRORS: Record<string, string> = {
  category: "Choose a category.",
  amount: "Enter a monthly amount above zero, in rupees.",
  agreed: "That budget was agreed by everyone, so it changes only through a proposal.",
  open: "There's already an open proposal for that budget.",
  failed: "That didn't save. Please try again.",
};
const label = (slug: string) => EXPENSE_CATEGORIES.find((c) => c.slug === slug)?.label ?? slug.replace(/_/g, " ");

export default function BudgetsPage(props: PageProps<"/finance/budgets">) {
  return (
    <>
      <Link href="/finance" className="min-h-11 content-center text-sm text-muted">
        ← Money
      </Link>
      <PageHeader label={{ plain: "Budgets", fun: "Fiscal Discipline (aspirational)" }}>
        <p className="text-muted">
          Monthly targets by category, against shared spending after cashback. Anyone can set a target; an agreed
          budget needs everyone&apos;s approval to set or change.
        </p>
      </PageHeader>
      <Suspense fallback={<Loading tall />}>
        <Budgets searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Budgets({ searchParams }: { searchParams: PageProps<"/finance/budgets">["searchParams"] }) {
  const me = await requireMember();
  const sp = await searchParams;
  const current = istToday(new Date()).slice(0, 7);
  const month = typeof sp.month === "string" && isMonth(sp.month) && sp.month <= current ? sp.month : current;
  const [rows, all] = await Promise.all([budgetVsActual(me.householdId, `${month}-01`), decisions(me.householdId)]);
  const pending = all.filter((d) => d.kind === "budget_commitment" && d.status === "open");
  const error = typeof sp.error === "string" ? ERRORS[sp.error] : undefined;
  const budgeted = rows.filter((r) => r.budgetPaise !== null);
  const unbudgeted = rows.filter((r) => r.budgetPaise === null);
  return (
    <>
      <nav className="flex items-center justify-between" aria-label="Month">
        <Link href={`/finance/budgets?month=${addMonths(month, -1)}`} className="min-h-11 content-center px-2" aria-label="Previous month">
          ←
        </Link>
        <span className="font-semibold">{formatMonth(`${month}-01`)}</span>
        {month < current ? (
          <Link href={`/finance/budgets?month=${addMonths(month, 1)}`} className="min-h-11 content-center px-2" aria-label="Next month">
            →
          </Link>
        ) : (
          <span className="w-8" />
        )}
      </nav>
      {sp.saved ? <Banner>Saved.</Banner> : null}
      {error ? <Banner tone="warn">{error}</Banner> : null}
      {pending.map((d) => (
        <Link key={d.id} href={`/household/decisions/${d.id}`} className="block rounded-3xl bg-accent-soft p-4 text-sm">
          A budget proposal is waiting for answers →
        </Link>
      ))}

      {budgeted.length === 0 ? <EmptyNote emoji="🎯" title="No budgets yet." joke="Targets are optional. Like most targets." /> : null}
      <ul className="flex flex-col gap-2">
        {budgeted.map((r) => (
          <Row key={r.category} r={r} month={month} />
        ))}
      </ul>

      {unbudgeted.length ? (
        <section className="flex flex-col gap-1 text-sm">
          <h2 className="font-semibold">Spent with no budget</h2>
          <ul>
            {unbudgeted.map((r) => (
              <li key={r.category} className="flex justify-between">
                <span>{label(r.category)}</span>
                <span>{formatPaise(r.spentPaise)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <details className="card rounded-3xl p-4">
        <summary className="min-h-11 cursor-pointer content-center font-semibold">Set a budget</summary>
        <form action={saveBudget} className="mt-3 flex flex-col gap-3">
          <input type="hidden" name="month" value={month} />
          <label className="flex flex-col gap-1 text-sm">
            Category
            <select name="category" className={inputClass} defaultValue="groceries">
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Each month
            <input name="amount" inputMode="decimal" required maxLength={15} className={inputClass} placeholder="₹" />
          </label>
          <label className="flex items-center gap-3 text-sm">
            <input type="checkbox" name="agree" value="1" className="size-5" />
            Make it an agreed budget (everyone must approve)
          </label>
          <button className={primaryButton}>Save</button>
        </form>
      </details>
      <p className="text-xs text-muted">Notices at 80% and 100% go to everyone in the app, once a month per budget.</p>
    </>
  );
}

function Row({ r, month }: { r: BudgetRow; month: string }) {
  const { percent, level } = budgetLevel(r.budgetPaise!, r.spentPaise);
  const bar = level === "over" ? "bg-danger" : level === "near" ? "bg-warning" : "bg-accent";
  return (
    <li className="flex flex-col gap-2 rounded-2xl bg-surface p-4">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium">
          {label(r.category)}
          {r.committed ? <span className="ml-2 rounded-full bg-accent-soft px-2 py-0.5 text-xs">Agreed</span> : null}
        </span>
        <span className="text-sm">
          {formatPaise(r.spentPaise)} of {formatPaise(r.budgetPaise!)}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-surface-sunken" role="img" aria-label={`${percent}% used${level === "over" ? ", over budget" : level === "near" ? ", nearly used" : ""}`}>
        <div className={`h-full ${bar}`} style={{ width: `${Math.min(100, percent)}%` }} />
      </div>
      <span className="text-xs text-muted">
        {percent}% used{level === "over" ? " · over budget" : level === "near" ? " · nearly used" : ""}
      </span>
      <details>
        <summary className="min-h-11 cursor-pointer content-center text-sm">{r.committed ? "Propose a change" : "Change"}</summary>
        <form action={saveBudget} className="mt-2 flex flex-col gap-2">
          <input type="hidden" name="month" value={month} />
          <input type="hidden" name="category" value={r.category} />
          {r.committed ? <input type="hidden" name="agree" value="1" /> : null}
          <input name="amount" inputMode="decimal" maxLength={15} defaultValue={(r.budgetPaise! / 100).toString()} className={inputClass} aria-label={`New monthly amount for ${label(r.category)}; leave blank to ${r.committed ? "end it" : "clear it"}`} />
          <button className={secondaryButton}>{r.committed ? "Propose (everyone must approve)" : "Save (blank clears it)"}</button>
        </form>
      </details>
    </li>
  );
}
