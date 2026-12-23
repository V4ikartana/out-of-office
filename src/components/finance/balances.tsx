import Link from "next/link";
import { upiPayLink } from "@/domain/finance/upi";
import { formatPaise, type Transfer } from "@/domain/finance";
import type { Resident } from "@/server/finance/queries";
import { RollingText } from "@/components/flat/rolling-text";
import { Avatar } from "@/components/fun/bits";

/** Plain-language balance: who the household owes and who owes it. Never a ranking (BRD privacy rules). */
export function balanceText(paise: number): string {
  if (paise > 0) return `is owed ${formatPaise(paise)}`;
  if (paise < 0) return `owes ${formatPaise(-paise)}`;
  return "is all square";
}

export function BalanceList({
  residents,
  balances,
  meId,
}: {
  residents: Resident[];
  balances: Map<string, number>;
  meId: string;
}) {
  // Same order as the residents list (alphabetical), never sorted by amount.
  const rows = residents.filter((r) => r.status !== "left" || (balances.get(r.userId) ?? 0) !== 0);
  return (
    <ul className="flex flex-col divide-y divide-line">
      {rows.map((r) => {
        const b = balances.get(r.userId) ?? 0;
        return (
          <li key={r.userId} className="flex items-center justify-between gap-3 py-3">
            <Avatar id={r.userId} name={r.displayName} />
            <span className="min-w-0 flex-1">
              {r.userId === meId ? `${r.displayName} (you)` : r.displayName}
              {r.status === "left" ? <span className="text-xs text-muted"> · former resident</span> : null}
            </span>
            <span className={`tabular-nums ${b > 0 ? "text-positive" : b < 0 ? "text-negative" : "text-muted"}`}>
              <RollingText id={`${meId}:${r.userId}`} text={balanceText(b)} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function SettlementPlan({ plan, nameOf, meId, upi = {} }: { plan: Transfer[]; nameOf: (id: string) => string; meId: string; upi?: Record<string, string> }) {
  if (plan.length === 0) return <p className="text-sm text-muted">Everyone is square. Nothing to settle.</p>;
  const who = (id: string) => (id === meId ? "You" : nameOf(id));
  const whom = (id: string) => (id === meId ? "you" : nameOf(id));
  return (
    <ul className="flex flex-col gap-2">
      {plan.map((t) => (
        <li key={`${t.from}-${t.to}`} className="flex items-baseline justify-between gap-3">
          <span className="flex items-center gap-2">
            <span className="flex -space-x-2">
              <Avatar id={t.from} name={nameOf(t.from)} size="size-7" />
              <Avatar id={t.to} name={nameOf(t.to)} size="size-7" />
            </span>
            <span>
              {who(t.from)} → {whom(t.to)}
            </span>
          </span>
          <span className="text-right">
            <span className="block font-semibold tabular-nums">{formatPaise(t.amount)}</span>
            {t.from === meId && upi[t.to] ? (
              <a
                href={upiPayLink({ upiId: upi[t.to], name: nameOf(t.to), paise: t.amount, note: "OOO settlement" }) ?? undefined}
                className="press mb-1 inline-flex min-h-11 items-center rounded-xl bg-accent px-3 text-sm font-semibold text-accent-ink md:hidden"
              >
                Pay with UPI
              </a>
            ) : null}
            {t.from === meId ? (
              <Link
                href={`/finance/settlements/new?to=${t.to}`}
                className="inline-block min-h-11 content-center text-sm text-accent-text underline underline-offset-4"
              >
                Record payment
              </Link>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}
