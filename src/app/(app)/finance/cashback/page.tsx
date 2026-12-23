import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { cashbackStatusLabel, formatPaise } from "@/domain/finance";
import { formatBusinessDate } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import {
  householdCashback,
  householdResidents,
  provisionalCashback,
  type CashbackRow,
} from "@/server/finance/queries";

export const metadata = { title: "Cashback" };

export default function CashbackPage() {
  return (
    <>
      <PageHeader
        label={{ plain: "Cashback", fun: "Successful cost optimisation" }}
      >
        <Link
          href="/finance"
          className="min-h-11 content-center text-sm text-muted underline"
        >
          ← Money
        </Link>
      </PageHeader>
      <p className="text-sm text-muted">
        Cashback belongs to the shared expense it was earned on. Add it from the
        expense; once it arrives, everyone who shares that expense pays less,
        split the same way.
      </p>
      <Suspense
        fallback={
          <div
            className="h-64 shimmer rounded-3xl bg-surface-sunken"
            aria-label="Loading"
          />
        }
      >
        <Rewards />
      </Suspense>
    </>
  );
}

async function Rewards() {
  const me = await requireMember();
  const [residents, rows] = await Promise.all([
    householdResidents(me.householdId),
    householdCashback(me.householdId),
  ]);
  const name = (id: string) =>
    id === me.userId
      ? "You"
      : (residents.find((r) => r.userId === id)?.displayName ??
        "Former resident");
  const credited = rows
    .filter((r) => r.expenseStatus === "posted")
    .reduce((s, r) => s + r.creditedPaise, 0);
  const provisional = provisionalCashback(rows);
  const waiting = rows.filter(
    (r) => r.status === "expected" || r.status === "partially_credited",
  );
  const done = rows.filter((r) => r.status === "credited");
  const closed = rows.filter(
    (r) => r.status === "reversed" || r.status === "rejected",
  );

  if (rows.length === 0) {
    return (
      <section className="rounded-3xl border border-dashed border-line-strong p-5 text-center">
        <h2 className="font-semibold">No cashback yet.</h2>
        <p className="mt-1 text-sm text-muted">
          Open an expense you paid for and tap “Add cashback on this”.
        </p>
        <Link
          href="/finance/expenses"
          className="mt-4 inline-flex h-11 items-center rounded-xl border border-line-strong px-5 font-semibold"
        >
          See expenses
        </Link>
      </section>
    );
  }

  return (
    <>
      <section className="grid grid-cols-2 gap-3">
        <div className="card rounded-3xl p-4">
          <p className="text-xs text-muted">Credited, on the ledger</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">
            {formatPaise(credited)}
          </p>
        </div>
        <div className="rounded-3xl bg-warning-soft p-4">
          <p className="text-xs">Expected · provisional</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">
            {formatPaise(provisional)}
          </p>
          <p className="text-xs">Not on the ledger</p>
        </div>
      </section>
      <Group
        title="Waiting to arrive"
        rows={waiting}
        name={name}
        empty="Nothing waiting."
      />
      <Group
        title="Credited"
        rows={done}
        name={name}
        empty="Nothing credited yet."
      />
      {closed.length ? (
        <Group
          title="Didn't arrive or clawed back"
          rows={closed}
          name={name}
          empty=""
        />
      ) : null}
    </>
  );
}

function Group({
  title,
  rows,
  name,
  empty,
}: {
  title: string;
  rows: CashbackRow[];
  name: (id: string) => string;
  empty: string;
}) {
  return (
    <section className="flex flex-col gap-3" aria-label={title}>
      <h2 className="font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">{empty}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line overflow-hidden card rounded-3xl">
          {rows.map((r) => (
            <li key={r.id}>
              <Link
                href={`/finance/expenses/${r.expenseId}`}
                className="flex items-start justify-between gap-3 p-4 active:bg-surface-sunken"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">
                    {r.expenseTitle}
                  </span>
                  <span className="block text-xs text-muted">
                    {r.expenseDate ? formatBusinessDate(r.expenseDate) : ""} ·{" "}
                    {r.program ?? "Cashback"} · {name(r.recipientId)}
                  </span>
                </span>
                <span className="shrink-0 text-right text-sm tabular-nums">
                  <span className="block font-semibold">
                    {formatPaise(r.creditedPaise)}
                  </span>
                  <span className="block text-xs text-muted">
                    {r.expectedPaise != null
                      ? `of ${formatPaise(r.expectedPaise)} · `
                      : ""}
                    {cashbackStatusLabel(r.status)}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
