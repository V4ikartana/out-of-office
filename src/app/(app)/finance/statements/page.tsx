import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { formatMonth, istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { ledgerMonths } from "@/server/finance/queries";

export const metadata = { title: "Statements" };

export default function StatementsPage() {
  return (
    <>
      <PageHeader label={{ plain: "Statements", fun: "Financial closure" }}>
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
            className="h-40 shimmer rounded-3xl bg-surface-sunken"
            aria-label="Loading"
          />
        }
      >
        <Months />
      </Suspense>
      <Link
        href="/finance/export"
        className="flex h-12 items-center justify-center rounded-xl border border-line-strong font-semibold"
      >
        Export CSV
      </Link>
    </>
  );
}

async function Months() {
  const me = await requireMember();
  const current = istToday(new Date()).slice(0, 7);
  const months = [
    ...new Set([current, ...(await ledgerMonths(me.householdId))]),
  ]
    .filter((m) => m <= current)
    .sort()
    .reverse();
  return (
    <ul className="flex flex-col divide-y divide-line overflow-hidden card rounded-3xl">
      {months.map((m) => (
        <li key={m}>
          <Link
            href={`/finance/statements/${m}`}
            className="flex min-h-14 items-center justify-between gap-3 px-4 active:bg-surface-sunken"
          >
            <span className="font-medium">{formatMonth(`${m}-01`)}</span>
            <span className="text-xs text-muted">
              {m === current ? "In progress" : "Live view"}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
