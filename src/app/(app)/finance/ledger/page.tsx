import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { EmptyNote } from "@/components/fun/bits";
import { formatPaise, journalKindLabel } from "@/domain/finance";
import { addMonths, formatIstDateTime, formatMonth, isMonth, istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { householdResidents, ledgerJournals } from "@/server/finance/queries";
import { Loading } from "@/app/(app)/finance/rent/ui";

export const metadata = { title: "Ledger" };

const SOURCE_LINK: Record<string, (id: string) => string> = {
  expense: (id) => `/finance/expenses/${id}`,
  settlement: () => `/finance/settlements`,
  cashback: () => `/finance/cashback`,
};

/** Every money movement, month by month (FSD §5.4): each entry expands to its balanced lines. Read-only. */
export default function LedgerPage(props: PageProps<"/finance/ledger">) {
  return (
    <>
      <Link href="/finance" className="min-h-11 content-center text-sm text-muted">
        ← Money
      </Link>
      <PageHeader label={{ plain: "Ledger", fun: "General ledger (append-only, like grudges)" }}>
        <p className="text-muted">
          Every money movement in the household. Nothing here is ever edited: corrections are new entries that cancel old ones.
        </p>
      </PageHeader>
      <Suspense fallback={<Loading tall />}>
        <Ledger searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Ledger({ searchParams }: { searchParams: PageProps<"/finance/ledger">["searchParams"] }) {
  const [me, sp] = await Promise.all([requireMember(), searchParams]);
  const current = istToday(new Date()).slice(0, 7);
  const month = typeof sp.month === "string" && isMonth(sp.month) && sp.month <= current ? sp.month : current;
  const kind = typeof sp.kind === "string" ? sp.kind : "";
  const who = typeof sp.who === "string" ? sp.who : "";
  const [residents, all] = await Promise.all([householdResidents(me.householdId), ledgerJournals(me.householdId, { only: month })]);
  const name = (id: string) => (id === me.userId ? "You" : (residents.find((r) => r.userId === id)?.displayName ?? "Former resident"));
  const kinds = [...new Set(all.map((j) => j.kind))].sort();
  const journals = all
    .filter((j) => !kind || j.kind === kind)
    .filter((j) => !who || j.entries.some((e) => e.userId === who))
    .reverse();
  const q = (over: Record<string, string>) => {
    const p = new URLSearchParams({ month, ...(kind ? { kind } : {}), ...(who ? { who } : {}), ...over });
    for (const [k, v] of [...p]) if (!v) p.delete(k);
    return `/finance/ledger?${p}`;
  };
  return (
    <>
      <nav className="flex items-center justify-between" aria-label="Month">
        <Link href={q({ month: addMonths(month, -1) })} className="min-h-11 content-center px-2" aria-label="Previous month">
          ←
        </Link>
        <span className="font-semibold">{formatMonth(`${month}-01`)}</span>
        {month < current ? (
          <Link href={q({ month: addMonths(month, 1) })} className="min-h-11 content-center px-2" aria-label="Next month">
            →
          </Link>
        ) : (
          <span className="w-8" />
        )}
      </nav>
      <form className="flex flex-wrap gap-2 text-sm" action="/finance/ledger">
        <input type="hidden" name="month" value={month} />
        <label className="flex flex-col gap-1">
          Kind
          <select name="kind" defaultValue={kind} className="min-h-11 rounded-xl border border-line-strong bg-surface px-3">
            <option value="">All kinds</option>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {journalKindLabel(k)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Involving
          <select name="who" defaultValue={who} className="min-h-11 rounded-xl border border-line-strong bg-surface px-3">
            <option value="">Anyone</option>
            {residents.map((r) => (
              <option key={r.userId} value={r.userId}>
                {name(r.userId)}
              </option>
            ))}
          </select>
        </label>
        <button className="min-h-11 self-end rounded-xl border border-line-strong px-4 font-medium">Filter</button>
      </form>
      {journals.length === 0 ? (
        <EmptyNote emoji="📒" title="Nothing booked here." joke="The auditors will be thrilled." />
      ) : (
        <ul className="flex flex-col gap-2">
          {journals.map((j) => {
            const mine = j.entries.find((e) => e.userId === me.userId)?.amountPaise ?? 0;
            const moved = j.entries.reduce((t, e) => t + Math.max(0, e.amountPaise), 0);
            const link = j.sourceId ? SOURCE_LINK[j.sourceType]?.(j.sourceId) : undefined;
            return (
              <li key={j.id}>
                <details className="card rounded-2xl p-4">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{j.memo ?? journalKindLabel(j.kind)}</span>
                      <span className="block text-xs text-muted">
                        {journalKindLabel(j.kind)} · {formatIstDateTime(j.createdAt)}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block font-semibold tabular-nums">{formatPaise(moved)}</span>
                      {mine ? (
                        <span className={`block text-xs tabular-nums ${mine > 0 ? "text-positive" : "text-negative"}`}>
                          you {mine > 0 ? "+" : ""}
                          {formatPaise(mine)}
                        </span>
                      ) : null}
                    </span>
                  </summary>
                  <table className="mt-3 w-full text-sm">
                    <caption className="sr-only">Lines of this entry; they add up to zero</caption>
                    <tbody>
                      {j.entries.map((e) => (
                        <tr key={e.userId}>
                          <td className="py-1">{name(e.userId)}</td>
                          <td className="py-1 text-right tabular-nums">
                            {e.amountPaise > 0 ? "+" : ""}
                            {formatPaise(e.amountPaise)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-2 text-xs text-muted">
                    Adds up to {formatPaise(j.entries.reduce((t, e) => t + e.amountPaise, 0))}. Plus means owed more, minus means owes more.
                    {link ? (
                      <>
                        {" "}
                        <Link href={link} className="underline">
                          Open
                        </Link>
                      </>
                    ) : null}
                  </p>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
