import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { DEPOSIT_KINDS, depositSummary, formatPaise } from "@/domain/finance";
import { formatBusinessDate, istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { depositEntries } from "@/server/finance/bills";
import { householdResidents } from "@/server/finance/queries";
import { Banner, Loading, inputClass, primaryButton, secondaryButton } from "@/app/(app)/finance/rent/ui";
import { recordDeposit, reverseDeposit } from "./actions";

export const metadata = { title: "Deposit" };

const ERRORS: Record<string, string> = {
  memberId: "Choose whose deposit this is.",
  kind: "Choose paid in, refunded or deducted.",
  amount: "Enter the amount in rupees.",
  date: "Enter a date up to today.",
  note: "Keep the note under 280 characters.",
  reason: "Say why you're reversing it.",
  failed: "That didn't save. Please try again.",
};
const kindLabel = (k: string) => DEPOSIT_KINDS.find((d) => d.kind === k)?.label ?? k;

export default function DepositsPage(props: PageProps<"/finance/deposits">) {
  return (
    <>
      <Link href="/finance" className="min-h-11 content-center text-sm text-muted">
        ← Money
      </Link>
      <PageHeader label={{ plain: "Security deposit", fun: "Funds Held in Escrow (by the landlord)" }}>
        <p className="text-muted">
          What each of us has paid the landlord, and what came back. Kept apart from the shared balances: the landlord
          owes this, not each other. Mistakes are reversed, never deleted.
        </p>
      </PageHeader>
      <Link href="/finance/expenses/new?kind=brokerage" className="min-h-11 content-center text-sm text-accent-text underline underline-offset-4">
        Brokerage isn&apos;t refundable, so it&apos;s a shared expense: add it there
      </Link>
      <Suspense fallback={<Loading tall />}>
        <Deposits searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Deposits({ searchParams }: { searchParams: PageProps<"/finance/deposits">["searchParams"] }) {
  const me = await requireMember();
  const [sp, entries, people] = await Promise.all([searchParams, depositEntries(me.householdId), householdResidents(me.householdId)]);
  const nameOf = (id: string) => people.find((p) => p.userId === id)?.displayName ?? "Former resident";
  const summary = depositSummary(entries);
  const reversed = new Set(entries.filter((e) => e.reversesId).map((e) => e.reversesId));
  const error = typeof sp.error === "string" ? (ERRORS[sp.error] ?? ERRORS.failed) : undefined;
  const today = istToday(new Date());
  const held = summary.reduce((n, s) => n + s.heldPaise, 0);
  return (
    <>
      {sp.saved ? <Banner>Recorded.</Banner> : null}
      {error ? <Banner tone="warn">{error}</Banner> : null}
      <section className="card rounded-3xl p-4">
        <p className="text-sm text-muted">The landlord holds</p>
        <p className="text-2xl font-semibold">{formatPaise(held)}</p>
        <ul className="mt-3 flex flex-col gap-1 text-sm">
          {summary.map((s) => (
            <li key={s.memberId} className="flex justify-between gap-2">
              <span>{nameOf(s.memberId)}</span>
              <span>
                {formatPaise(s.heldPaise)}
                <span className="text-muted">
                  {" "}
                  (paid {formatPaise(s.contributedPaise)}
                  {s.refundedPaise ? `, refunded ${formatPaise(s.refundedPaise)}` : ""}
                  {s.deductedPaise ? `, deducted ${formatPaise(s.deductedPaise)}` : ""})
                </span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <details className="card rounded-3xl p-4">
        <summary className="min-h-11 cursor-pointer content-center font-semibold">Record an entry</summary>
        <form action={recordDeposit} className="mt-3 flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            Whose deposit
            <select name="memberId" defaultValue={me.userId} className={inputClass}>
              {people.map((p) => (
                <option key={p.userId} value={p.userId}>
                  {p.displayName}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-sm">
              What happened
              <select name="kind" defaultValue="contribution" className={inputClass}>
                {DEPOSIT_KINDS.map((k) => (
                  <option key={k.kind} value={k.kind}>
                    {k.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Amount
              <input name="amount" inputMode="decimal" required maxLength={15} placeholder="₹" className={inputClass} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Date
              <input name="date" type="date" max={today} defaultValue={today} required className={inputClass} />
            </label>
          </div>
          <label className="flex flex-col gap-1 text-sm">
            Note (optional)
            <input name="note" maxLength={280} className={inputClass} placeholder="For example: painting deduction" />
          </label>
          <button className={primaryButton}>Record</button>
        </form>
      </details>

      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">History</h2>
        {entries.length === 0 ? <p className="text-sm text-muted">Nothing recorded yet.</p> : null}
        <ul className="flex flex-col gap-2 text-sm">
          {entries.map((e) => (
            <li key={e.id} className="rounded-2xl bg-surface p-3">
              <div className="flex justify-between gap-2">
                <span className={reversed.has(e.id) ? "line-through" : ""}>
                  {e.reversesId ? "Reversal: " : ""}
                  {nameOf(e.memberId)} · {kindLabel(e.kind)}
                </span>
                <span>{formatPaise(e.amountPaise)}</span>
              </div>
              <span className="text-xs text-muted">
                {formatBusinessDate(e.date)}
                {e.note ? ` · ${e.note}` : ""}
              </span>
              {!e.reversesId && !reversed.has(e.id) ? (
                <details>
                  <summary className="min-h-11 cursor-pointer content-center text-xs text-muted">Reverse</summary>
                  <form action={reverseDeposit} className="flex gap-2">
                    <input type="hidden" name="entryId" value={e.id} />
                    <input name="reason" required maxLength={280} placeholder="Why?" className={inputClass} />
                    <button className={secondaryButton}>Reverse</button>
                  </form>
                </details>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
