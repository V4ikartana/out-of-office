import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import {
  categoryLabel,
  formatPaise,
  journalKindLabel,
  statementText,
  type Paise,
} from "@/domain/finance";
import {
  addMonths,
  formatIstDateTime,
  formatMonth,
  istToday,
  isMonth,
} from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { householdCashback, provisionalCashback } from "@/server/finance/queries";
import { issuedStatement, monthStatement } from "@/server/finance/statements";
import { issueStatement } from "./issue-action";
import { StatementActions } from "./statement-actions";

export const metadata = { title: "Statement" };

export default function StatementPage({
  params,
  searchParams,
}: PageProps<"/finance/statements/[month]">) {
  return (
    <>
      <PageHeader
        label={{ plain: "Statement", fun: "Quarterly results, monthly" }}
      >
        <Link
          href="/finance/statements"
          className="min-h-11 content-center text-sm text-muted underline print:hidden"
        >
          ← All statements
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
        <StatementBody params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

function myClosingText(p: Paise, label: string) {
  if (p > 0) return `At the end of ${label} you were owed ${formatPaise(p)}.`;
  if (p < 0) return `At the end of ${label} you owed ${formatPaise(-p)}.`;
  return `At the end of ${label} you were all square.`;
}

function signed(p: Paise) {
  return `${p > 0 ? "+" : ""}${formatPaise(p)}`;
}

async function StatementBody({
  params,
  searchParams,
}: {
  params: PageProps<"/finance/statements/[month]">["params"];
  searchParams: PageProps<"/finance/statements/[month]">["searchParams"];
}) {
  const [{ month }, me] = await Promise.all([params, requireMember()]);
  const current = istToday(new Date()).slice(0, 7);
  if (!isMonth(month) || month > current) notFound();

  const [{ residents, st, hash: liveHash }, cashback, issued, query] = await Promise.all([
    monthStatement(me.householdId, month),
    householdCashback(me.householdId),
    month < current ? issuedStatement(me.householdId, month) : Promise.resolve(null),
    searchParams,
  ]);
  const name = (id: string) =>
    id === me.userId
      ? "You"
      : (residents.find((r) => r.userId === id)?.displayName ??
        "Former resident");
  const plainName = (id: string) =>
    residents.find((r) => r.userId === id)?.displayName ?? "Former resident";
  const live = month === current;
  const label = formatMonth(`${month}-01`);
  const provisional = provisionalCashback(
    cashback.filter((c) => c.expenseDate.slice(0, 7) === month),
  );
  const people = [...st.closing.keys()].sort((a, b) =>
    name(a).localeCompare(name(b)),
  );
  const myShare = st.spending.shareOf.get(me.userId) ?? 0;
  const summary = statementText(st, {
    monthLabel: label,
    nameOf: plainName,
    money: formatPaise,
    live,
  });

  return (
    <>
      <section className="flex items-baseline justify-between gap-3">
        <h2 className="text-xl font-semibold">{label}</h2>
        <span className="rounded-full bg-surface-sunken px-3 py-1 text-xs font-medium">
          {live ? "In progress" : issued ? (issued.settled ? "Settled" : "Issued") : "Not issued yet"}
        </span>
      </section>
      {query.issued ? <p role="status" className="rounded-2xl bg-accent-soft p-4 text-sm">Issued. This month is now fixed.</p> : null}
      {query.issue === "failed" ? <p role="alert" className="rounded-2xl bg-warning-soft p-4 text-sm">That didn&apos;t issue. Please try again.</p> : null}
      {live ? (
        <p className="text-sm text-muted">This month isn&apos;t over yet, so the figures can still change.</p>
      ) : issued ? (
        <section className="card flex flex-col gap-1 rounded-3xl p-4 text-sm">
          <p>
            Issued {formatIstDateTime(issued.issuedAt)} by {plainName(issued.issuedBy)}.{" "}
            {issued.settled ? "Everyone has settled up for this month." : "Waiting for the settle-up payments to be confirmed."}
          </p>
          <p className="text-xs text-muted">
            Fingerprint <span className="font-mono">{issued.hash.slice(0, 12)}</span>
            {" · "}
            {issued.hash === liveHash ? "✓ The ledger still gives exactly these figures." : "⚠ The ledger now gives different figures for this month. Tell the others; corrections should be booked in the current month."}
          </p>
        </section>
      ) : (
        <form action={issueStatement} className="card flex flex-col gap-2 rounded-3xl p-4 text-sm print:hidden">
          <input type="hidden" name="month" value={month} />
          <p>
            This month is over. Issuing it fixes these figures with a fingerprint so they can be checked later. Any
            corrections from now on are booked in the current month.
          </p>
          <button className="min-h-11 rounded-xl bg-accent font-semibold text-accent-ink">Issue this statement</button>
        </form>
      )}
      <StatementActions
        summary={summary}
        csvHref={`/api/finance/export?dataset=ledger&month=${month}`}
      />

      <section className="card rounded-3xl p-5" aria-labelledby="spend">
        <h3 id="spend" className="font-semibold">
          Shared spending
        </h3>
        <p className="mt-1 text-3xl font-semibold tabular-nums">
          {formatPaise(st.spending.total)}
        </p>
        <p className="text-sm text-muted">
          Your share {formatPaise(myShare)} · reversed expenses left out ·{" "}
          <Link
            className="underline print:no-underline"
            href={`/finance/expenses?month=${month}`}
          >
            see expenses
          </Link>
        </p>
        {st.spending.byCategory.length ? (
          <ul className="mt-4 flex flex-col gap-2 text-sm">
            {st.spending.byCategory.map((c) => (
              <li key={c.category} className="flex justify-between gap-3">
                <span>{categoryLabel(c.category)}</span>
                <span className="tabular-nums">{formatPaise(c.total)}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="card rounded-3xl p-5" aria-labelledby="bal">
        <h3 id="bal" className="font-semibold">
          Balances
        </h3>
        <p className="text-xs text-muted">
          Start of the month, the change during it, and where it ended. Listed
          by name.
        </p>
        <table className="mt-3 w-full text-sm">
          <thead className="text-left text-xs text-muted">
            <tr>
              <th className="py-1 font-medium">Who</th>
              <th className="py-1 text-right font-medium">Start</th>
              <th className="py-1 text-right font-medium">Change</th>
              <th className="py-1 text-right font-medium">End</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {people.map((id) => (
              <tr key={id} className="border-t border-line">
                <td className="py-2 pr-2">{name(id)}</td>
                <td className="py-2 text-right">
                  {signed(st.opening.get(id) ?? 0)}
                </td>
                <td className="py-2 text-right">
                  {signed(st.movement.get(id) ?? 0)}
                </td>
                <td className="py-2 text-right font-semibold">
                  {signed(st.closing.get(id) ?? 0)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 text-xs text-muted">
          + the household owes them · − they owe the household.
        </p>
        <p className="mt-2 text-sm">
          {myClosingText(st.closing.get(me.userId) ?? 0, label)}
        </p>
      </section>

      <section className="card rounded-3xl p-5" aria-labelledby="kinds">
        <h3 id="kinds" className="font-semibold">
          What moved
        </h3>
        {st.byKind.length === 0 ? (
          <p className="mt-1 text-sm text-muted">
            Nothing was booked this month.
          </p>
        ) : (
          <dl className="mt-3 flex flex-col gap-4 text-sm">
            {st.byKind.map((k) => (
              <div key={k.kind}>
                <dt className="font-medium">
                  {k.label} <span className="text-muted">· {k.count}</span>
                </dt>
                <dd className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-muted tabular-nums">
                  {people.map((id) => (
                    <span key={id}>
                      {name(id)} {signed(k.perMember.get(id) ?? 0)}
                    </span>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        )}
        {provisional > 0 ? (
          <p className="mt-4 rounded-xl bg-warning-soft p-3 text-sm">
            Expected cashback {formatPaise(provisional)} on this month&apos;s
            expenses. <strong>Provisional: not on the ledger</strong> until the
            person who got it confirms it arrived.
          </p>
        ) : null}
      </section>

      <section className="card rounded-3xl p-5" aria-labelledby="plan">
        <h3 id="plan" className="font-semibold">
          Settle-up as at the end of {label}
        </h3>
        {st.plan.length === 0 ? (
          <p className="mt-1 text-sm text-muted">Everyone was square.</p>
        ) : (
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {st.plan.map((t) => (
              <li key={`${t.from}-${t.to}`}>
                {name(t.from)} {t.from === me.userId ? "pay" : "pays"}{" "}
                {name(t.to)}{" "}
                <span className="font-semibold tabular-nums">
                  {formatPaise(t.amount)}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-muted">
          {live ? (
            <>
              For what to pay now, see{" "}
              <Link href="/finance" className="underline">
                Money
              </Link>
              .
            </>
          ) : (
            <>Payments made later show on later statements.</>
          )}
        </p>
      </section>

      <details className="card rounded-3xl p-5">
        <summary className="min-h-11 cursor-pointer content-center font-semibold">
          All {st.journals.length} ledger entries
        </summary>
        <ul className="mt-3 flex flex-col divide-y divide-line text-sm">
          {st.journals.map((j) => (
            <li key={j.id} className="py-3">
              <p className="flex justify-between gap-3">
                <span className="font-medium">{journalKindLabel(j.kind)}</span>
                <span className="text-xs text-muted">
                  {formatIstDateTime(j.createdAt)} IST
                </span>
              </p>
              {j.memo ? <p className="text-muted">{j.memo}</p> : null}
              <p className="mt-1 flex flex-wrap gap-x-4 text-xs tabular-nums">
                {j.entries.map((e) => (
                  <span key={e.userId}>
                    {name(e.userId)} {signed(e.amountPaise)}
                  </span>
                ))}
              </p>
            </li>
          ))}
        </ul>
      </details>

      <nav
        className="flex justify-between text-sm print:hidden"
        aria-label="Other months"
      >
        <Link
          className="min-h-11 content-center underline"
          href={`/finance/statements/${addMonths(month, -1)}`}
        >
          ← {formatMonth(`${addMonths(month, -1)}-01`)}
        </Link>
        {month < current ? (
          <Link
            className="min-h-11 content-center underline"
            href={`/finance/statements/${addMonths(month, 1)}`}
          >
            {formatMonth(`${addMonths(month, 1)}-01`)} →
          </Link>
        ) : null}
      </nav>
    </>
  );
}
