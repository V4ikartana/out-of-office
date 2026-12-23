import Link from "next/link";
import { EmptyNote } from "@/components/fun/bits";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { EXPENSE_CATEGORIES, categoryLabel, formatPaise } from "@/domain/finance";
import { CARD_NUMBER_MESSAGE } from "@/lib/sensitive";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { addPrivateExpense, deletePrivateExpense } from "./actions";
import { addMonths, formatBusinessDate, formatMonth, isMonth, istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { myMonthSummary } from "@/server/finance/my-month";
import { Loading, inputClass, primaryButton } from "@/app/(app)/finance/rent/ui";

export const metadata = { title: "My month" };

/** Private personal summary (BR-FIN-05): only your own figures, shown only to you. No scores, no comparisons. */
export default function MyMonthPage(props: PageProps<"/finance/me">) {
  return (
    <>
      <Link href="/finance" className="min-h-11 content-center text-sm text-muted">
        ← Money
      </Link>
      <PageHeader label={{ plain: "My month", fun: "Personal Expense Report (Confidential)" }}>
        <p className="text-muted">Your share of shared spending, what you paid, and your private expenses. Only you see this page; nobody is compared with anybody.</p>
      </PageHeader>
      <Suspense fallback={<Loading tall />}>
        <MyMonth searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function MyMonth({ searchParams }: { searchParams: PageProps<"/finance/me">["searchParams"] }) {
  const me = await requireMember();
  const sp = await searchParams;
  const current = istToday(new Date()).slice(0, 7);
  const month = typeof sp.month === "string" && isMonth(sp.month) && sp.month <= current ? sp.month : current;
  const d = await myMonthSummary(me.householdId, `${month}-01`);
  const cards: [string, string, string?][] = [
    ["Your share", formatPaise(d.sharePaise), "of shared spending"],
    ["You paid", formatPaise(d.paidPaise), "for shared expenses"],
    ["Settled up", formatPaise(d.settledOutPaise), d.settledInPaise ? `and received ${formatPaise(d.settledInPaise)}` : "paid to others"],
    ["Cashback to you", formatPaise(d.cashbackPaise), "credited on shared bills"],
  ];
  return (
    <>
      <nav className="flex items-center justify-between" aria-label="Month">
        <Link href={`/finance/me?month=${addMonths(month, -1)}`} className="min-h-11 content-center px-2" aria-label="Previous month">
          ←
        </Link>
        <span className="font-semibold">{formatMonth(`${month}-01`)}</span>
        {month < current ? (
          <Link href={`/finance/me?month=${addMonths(month, 1)}`} className="min-h-11 content-center px-2" aria-label="Next month">
            →
          </Link>
        ) : (
          <span className="w-8" />
        )}
      </nav>
      {month === current ? <p className="text-sm text-muted">This month isn&apos;t over yet; figures so far.</p> : null}
      <dl className="grid grid-cols-2 gap-3">
        {cards.map(([label, value, hint]) => (
          <div key={label} className="card rounded-3xl p-4">
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="text-xl font-semibold tabular-nums">{value}</dd>
            {hint ? <dd className="text-xs text-muted">{hint}</dd> : null}
          </div>
        ))}
      </dl>
      {d.byCategory.length ? (
        <section className="flex flex-col gap-1 text-sm">
          <h2 className="font-semibold">Your share by category</h2>
          <ul>
            {d.byCategory.map((c) => (
              <li key={c.category} className="flex justify-between">
                <span>{categoryLabel(c.category)}</span>
                <span className="tabular-nums">{formatPaise(c.paise)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <EmptyNote emoji="🙌" title="No shared spending with your name on it this month." joke="A clean quarter. Well, month." />
      )}
      <p className="text-xs text-muted">
        Reversed expenses don&apos;t count. Settlements count in the month they were confirmed.
      </p>
      <PrivateExpenses month={month} today={istToday(new Date())} sp={sp} />
    </>
  );
}

const PRIVATE_ERRORS: Record<string, string> = {
  title: "Say what it was, in up to 80 characters.",
  notes: "Keep notes under 280 characters.",
  card: CARD_NUMBER_MESSAGE,
  category: "Choose a category.",
  date: "Choose a date that isn't in the future.",
  amount: "Enter an amount in rupees, like 450 or 450.50.",
  failed: "That didn't save. Please try again.",
};

/** Private expenses (D-060): only you see them, and they never touch the shared ledger. */
async function PrivateExpenses({ month, today, sp }: { month: string; today: string; sp: Record<string, string | string[] | undefined> }) {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("private_expenses")
    .select("id, title, category, expense_date, amount_paise, notes")
    .gte("expense_date", `${month}-01`)
    .lt("expense_date", `${addMonths(month, 1)}-01`)
    .order("expense_date", { ascending: false })
    .limit(200);
  const rows = (data ?? []) as { id: string; title: string; category: string; expense_date: string; amount_paise: number; notes: string | null }[];
  const total = rows.reduce((t, r) => t + Number(r.amount_paise), 0);
  const err = typeof sp.perror === "string" ? PRIVATE_ERRORS[sp.perror] : undefined;
  return (
    <section id="private" aria-labelledby="private-title" className="card flex scroll-mt-20 flex-col gap-3 rounded-3xl p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="private-title" className="font-semibold">
          🔒 Private expenses
        </h2>
        <span className="font-semibold tabular-nums">{formatPaise(total)}</span>
      </div>
      <p className="text-xs text-muted">Spending on yourself. Only you see these; they never touch the shared balances.</p>
      {sp.padded ? <p role="status" className="rounded-xl bg-accent-soft p-3 text-sm">Saved privately.</p> : null}
      {sp.pdeleted ? <p role="status" className="rounded-xl bg-accent-soft p-3 text-sm">Deleted.</p> : null}
      {err ? <p role="alert" className="rounded-xl bg-warning-soft p-3 text-sm">{err}</p> : null}
      {rows.length ? (
        <ul className="flex flex-col divide-y divide-line">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="block truncate font-medium">{r.title}</span>
                <span className="block text-xs text-muted">
                  {formatBusinessDate(r.expense_date)} · {categoryLabel(r.category)}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="tabular-nums">{formatPaise(Number(r.amount_paise))}</span>
                <form action={deletePrivateExpense}>
                  <input type="hidden" name="id" value={r.id} />
                  <button aria-label={`Delete ${r.title}`} className="grid size-11 place-items-center rounded-xl text-muted">
                    ✕
                  </button>
                </form>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">None this month.</p>
      )}
      <details>
        <summary className="min-h-11 cursor-pointer content-center font-medium text-accent-text">Add a private expense</summary>
        <form action={addPrivateExpense} className="mt-2 flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            Amount (₹)
            <input name="amount" inputMode="decimal" required className={inputClass} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            What was it?
            <input name="title" required maxLength={80} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Category
            <select name="category" defaultValue="other" className={inputClass}>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Date
            <input name="date" type="date" defaultValue={today} max={today} required className={inputClass} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Notes (optional)
            <input name="notes" maxLength={280} className={inputClass} />
          </label>
          <button className={primaryButton}>Save privately</button>
        </form>
      </details>
    </section>
  );
}
