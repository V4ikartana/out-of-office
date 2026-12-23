import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { categoryLabel, formatPaise, savingsAgainstAgreed } from "@/domain/finance";
import { addMonths, formatMonth, isMonth, istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { monthlyDigest } from "@/server/finance/bills";
import { budgetVsActual } from "@/server/finance/budgets";
import { Loading } from "@/app/(app)/finance/rent/ui";

export const metadata = { title: "Monthly digest" };

export default function DigestPage(props: PageProps<"/finance/digest">) {
  return (
    <>
      <Link href="/finance" className="min-h-11 content-center text-sm text-muted">
        ← Money
      </Link>
      <PageHeader label={{ plain: "Monthly digest", fun: "Quarterly Results, but Monthly" }}>
        <p className="text-muted">The household&apos;s month on one page. Totals only; nobody is compared with anybody.</p>
      </PageHeader>
      <Suspense fallback={<Loading tall />}>
        <Digest searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Digest({ searchParams }: { searchParams: PageProps<"/finance/digest">["searchParams"] }) {
  const me = await requireMember();
  const sp = await searchParams;
  const current = istToday(new Date()).slice(0, 7);
  const lastMonth = addMonths(current, -1);
  const month = typeof sp.month === "string" && isMonth(sp.month) && sp.month <= current ? sp.month : lastMonth;
  const [d, budgets] = await Promise.all([monthlyDigest(me.householdId, `${month}-01`), budgetVsActual(me.householdId, `${month}-01`)]);
  const savings = savingsAgainstAgreed(budgets);
  const rows: [string, string, string?][] = [
    ["Shared spending", formatPaise(d.spentPaise), `${d.expenseCount} expense${d.expenseCount === 1 ? "" : "s"}`],
    ["Cashback received", formatPaise(d.cashbackPaise)],
    ["Budgets used up", String(d.budgetsOver), d.budgetsNear ? `${d.budgetsNear} more at 80% or above` : undefined],
    ["Bills paid", String(d.billsPaid)],
  ];
  const pending: [string, number, string][] = [
    ["Overdue bills", d.billsOpen, "/finance/bills"],
    ["Proposals waiting for votes", d.openProposals, "/household/decisions"],
    ["Payments waiting for confirmation", d.paymentsToConfirm, "/finance/settlements"],
  ];
  return (
    <>
      <nav className="flex items-center justify-between" aria-label="Month">
        <Link href={`/finance/digest?month=${addMonths(month, -1)}`} className="min-h-11 content-center px-2" aria-label="Previous month">
          ←
        </Link>
        <span className="font-semibold">{formatMonth(`${month}-01`)}</span>
        {month < current ? (
          <Link href={`/finance/digest?month=${addMonths(month, 1)}`} className="min-h-11 content-center px-2" aria-label="Next month">
            →
          </Link>
        ) : (
          <span className="w-8" />
        )}
      </nav>
      {month === current ? <p className="text-sm text-muted">This month isn&apos;t over yet; figures so far.</p> : null}
      <dl className="grid grid-cols-2 gap-3">
        {rows.map(([label, value, hint]) => (
          <div key={label} className="card rounded-3xl p-4">
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="text-xl font-semibold">{value}</dd>
            {hint ? <dd className="text-xs text-muted">{hint}</dd> : null}
          </div>
        ))}
      </dl>
      {d.byCategory.length ? (
        <section className="flex flex-col gap-1 text-sm">
          <h2 className="font-semibold">By category</h2>
          <ul>
            {d.byCategory.map((c) => (
              <li key={c.category} className="flex justify-between">
                <span>{categoryLabel(c.category)}</span>
                <span>{formatPaise(c.paise)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {/* BR-FIN-05: savings only against budgets everyone agreed. Tracking-only budgets never count. */}
      <section className="flex flex-col gap-1 text-sm">
        <h2 className="font-semibold">Under the agreed budgets</h2>
        {savings.agreedCount === 0 ? (
          <p className="text-muted">
            No budgets agreed by everyone yet, so there&apos;s nothing to measure savings against.{" "}
            <Link href="/finance/budgets" className="underline">
              Budgets
            </Link>
          </p>
        ) : (
          <>
            <p>
              <span className="font-semibold">{formatPaise(savings.totalPaise)}</span>{" "}
              <span className="text-muted">
                under across {savings.agreedCount} agreed budget{savings.agreedCount === 1 ? "" : "s"}
              </span>
            </p>
            <ul>
              {savings.under.map((u) => (
                <li key={u.category} className="flex justify-between">
                  <span>{categoryLabel(u.category)}</span>
                  <span>{formatPaise(u.underPaise)} under</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <section className="flex flex-col gap-1 text-sm">
        <h2 className="font-semibold">Still open now</h2>
        <ul>
          {pending.map(([label, n, href]) => (
            <li key={label} className="flex justify-between">
              <Link href={href} className="underline">
                {label}
              </Link>
              <span>{n}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
