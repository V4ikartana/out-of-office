import Link from "next/link";
import { refreshBills } from "@/server/finance/bills";
import { Suspense } from "react";
import { FUN_COPY, HOME_COPY, PAGE_LABELS } from "@/lib/copy";
import { SectionHead } from "@/components/fun/bits";
import { RoomList } from "@/components/flat/room-list";
import { ROOM_LISTS } from "@/domain/flat/lists";
import { HeroHeader } from "@/components/shell/page";
import { BalanceList, SettlementPlan } from "@/components/finance/balances";
import { ExpenseList, NoExpensesYet } from "@/components/finance/expense-list";
import { requireMember } from "@/server/auth";
import { formatPaise } from "@/domain/finance";
import {
  awaitingMyConfirmation,
  householdBalances,
  householdUpiIds,
  householdCashback,
  householdResidents,
  householdSettlements,
  provisionalCashback,
  recentExpenses,
} from "@/server/finance/queries";

export const metadata = { title: "Cost Centre" };

export default function FinancePage() {
  return (
    <>
      <HeroHeader label={PAGE_LABELS.finance} tagline={HOME_COPY.financeTagline} />
      <nav aria-label="Money sections" className="card flex gap-1 rounded-full p-1 text-sm font-semibold">
        {[
          ["/finance", "Expenses"],
          ["/finance/settlements", "Settlements"],
          ["/finance/digest", "Insights"],
        ].map(([href, label], i) => (
          <Link
            key={href}
            href={href}
            aria-current={i === 0 ? "page" : undefined}
            className="press flex h-11 flex-1 items-center justify-center rounded-full text-muted aria-[current=page]:bg-accent aria-[current=page]:text-accent-ink aria-[current=page]:shadow-[0_0_24px_-6px_var(--accent)]"
          >
            {label}
          </Link>
        ))}
      </nav>
      <Link
        href="/finance/expenses/new"
        className="glow-accent press flex h-12 items-center justify-center rounded-2xl bg-accent font-semibold text-accent-ink"
      >
        + Add expense
      </Link>
      <Suspense
        fallback={
          <div
            className="shimmer h-64 rounded-3xl"
            aria-label="Loading"
          />
        }
      >
        <FinanceOverview />
      </Suspense>
    </>
  );
}

async function FinanceOverview() {
  const me = await requireMember();
  // Due bills, their reminders and last month's digest notice are made on open (D-010: no scheduler yet).
  // A failure here mustn't hide the balances, so it's logged and the page carries on.
  await refreshBills(me.householdId).catch((e: Error) => console.warn(`refresh_bills failed: ${e.message.slice(0, 120)}`));
  const [residents, { balances, plan }, expenses, settlements, cashback] =
    await Promise.all([
      householdResidents(me.householdId),
      householdBalances(me.householdId),
      recentExpenses(me.householdId, 5),
      householdSettlements(me.householdId),
      householdCashback(me.householdId),
    ]);
  const provisional = provisionalCashback(cashback);
  const toConfirm = awaitingMyConfirmation(settlements, me.userId);
  const pending = settlements.filter(
    (s) => s.status === "recorded" || s.status === "disputed",
  );
  const nameOf = (id: string) =>
    residents.find((r) => r.userId === id)?.displayName ?? "Former resident";

  return (
    <>
      {toConfirm.length > 0 ? (
        <Link
          href="/finance/settlements"
          className="glow-accent spine block rounded-3xl bg-accent-soft p-5"
        >
          <p className="font-semibold">
            {toConfirm.length === 1
              ? "1 payment to confirm"
              : `${toConfirm.length} payments to confirm`}
          </p>
          <p className="text-sm">{FUN_COPY.approvals} →</p>
        </Link>
      ) : null}
      <section
        className="card halo spine rounded-3xl p-5"
        aria-labelledby="balances-title"
      >
        <SectionHead id="balances-title" plain="Balances" title={FUN_COPY.reconciliation.title} subtitle={FUN_COPY.reconciliation.subtitle} />
        <p className="mt-1 text-xs text-muted">
          Balances from every posted expense, reversal and confirmed payment so far.
        </p>
        <BalanceList
          residents={residents}
          balances={balances}
          meId={me.userId}
        />
      </section>

      <section
        className="card rounded-3xl p-5"
        aria-labelledby="plan-title"
      >
        <h2 id="plan-title" className="font-semibold">
          Suggested settle-up
        </h2>
        <p className="mb-3 text-xs text-muted">
          The fewest payments that make everyone square. A suggestion, not a
          bill.
        </p>
        <SettlementPlan plan={plan} nameOf={nameOf} meId={me.userId} upi={await householdUpiIds(plan.map((t) => t.to))} />
        <p className="mt-3 text-xs text-muted">
          Paid someone back? Record it; balances change once they confirm. UPI pays in your UPI app, so record it here after.{" "}
          <Link href="/finance/settlements" className="underline">
            {pending.length > 0
              ? `${pending.length} awaiting confirmation`
              : "All payments"}
          </Link>
        </p>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="recent-title">
        <SectionHead
          id="recent-title"
          title={FUN_COPY.overheads.title}
          plain="Recent expenses"
          subtitle={FUN_COPY.overheads.subtitle}
          action={expenses.length > 0 ? { href: "/finance/expenses", label: "See all" } : undefined}
        />
        {expenses.length > 0 ? (
          <ExpenseList expenses={expenses} meId={me.userId} nameOf={nameOf} />
        ) : (
          <NoExpensesYet />
        )}
      </section>

      <SectionHead title={FUN_COPY.backOffice.title} plain="More money tools" subtitle={FUN_COPY.backOffice.subtitle} />
      <RoomList
        label="More money tools"
        items={ROOM_LISTS.money}
        hints={{ "/finance/cashback": provisional > 0 ? `${formatPaise(provisional)} expected · provisional` : undefined }}
      />
    </>
  );
}
