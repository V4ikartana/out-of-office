import Link from "next/link";
import { flags } from "@/lib/flags";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Receipt } from "@/components/flat/receipt";
import { PageHeader } from "@/components/shell/page";
import {
  SPLIT_METHODS,
  canReverseExpense,
  cashbackHeadroom,
  cashbackStatusLabel,
  categoryLabel,
  formatPaise,
  formatRate,
  journalKindLabel,
} from "@/domain/finance";
import { formatBusinessDate } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import {
  expenseCashback,
  expenseDetail,
  householdResidents,
  type CashbackRow,
} from "@/server/finance/queries";
import { AddCashbackForm, RewardActions } from "./cashback-forms";
import { ReverseForm } from "./reverse-form";
import { attachBill, removeBill } from "./bill-actions";
import { BILL_ACCEPT, MAX_BILLS_PER_EXPENSE } from "@/domain/finance";
import { billPhotos } from "@/server/finance/attachments";

export const metadata = { title: "Expense" };

export default function ExpensePage({
  params,
  searchParams,
}: PageProps<"/finance/expenses/[id]">) {
  return (
    <>
      <PageHeader label={{ plain: "Expense", fun: "Line item" }}>
        <Link
          href="/finance/expenses"
          className="min-h-11 content-center text-sm text-muted underline"
        >
          ← All expenses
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
        <ExpenseBody params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

const KIND_LABEL: Record<string, string> = {
  expense: "Expense posted",
  reversal: "Reversal",
};

const CASHBACK_BANNERS: Record<string, string> = {
  added:
    "Cashback added as expected. It stays provisional until you confirm it arrived.",
  credited: "Cashback confirmed. Everyone's share of this expense went down.",
  clawed: "Claw-back recorded. Shares went back up by the same split.",
  rejected: "Marked as never arrived.",
};

async function ExpenseBody({
  params,
  searchParams,
}: {
  params: PageProps<"/finance/expenses/[id]">["params"];
  searchParams: PageProps<"/finance/expenses/[id]">["searchParams"];
}) {
  const [{ id }, query, me] = await Promise.all([
    params,
    searchParams,
    requireMember(),
  ]);
  const [expense, residents, rewards] = await Promise.all([
    expenseDetail(me.householdId, id),
    householdResidents(me.householdId),
    expenseCashback(me.householdId, id),
  ]);
  if (!expense) notFound();
  const name = (uid: string) =>
    uid === me.userId
      ? "You"
      : (residents.find((r) => r.userId === uid)?.displayName ??
        "Former resident");
  const reversed = expense.status === "reversed";
  const paid = new Map(expense.payers.map((p) => [p.userId, p.amountPaise]));
  const people = [
    ...new Set([
      ...expense.shares.map((s) => s.userId),
      ...expense.payers.map((p) => p.userId),
    ]),
  ];

  return (
    <>
      {query.added ? (
        <p role="status" className="rounded-2xl bg-accent-soft p-4 text-sm">
          Added. Balances are updated.
        </p>
      ) : null}
      {query.added && !reversed ? (
        <Receipt
          id={expense.id}
          title={expense.title}
          total={formatPaise(expense.totalPaise)}
          lines={expense.shares.map((s) => ({ userId: s.userId, name: name(s.userId), amount: formatPaise(s.sharePaise) }))}
        />
      ) : null}
      {typeof query.cashback === "string" &&
      CASHBACK_BANNERS[query.cashback] ? (
        <p role="status" className="rounded-2xl bg-accent-soft p-4 text-sm">
          {CASHBACK_BANNERS[query.cashback]}
        </p>
      ) : null}
      {query.edited ? (
        <p role="status" className="rounded-2xl bg-accent-soft p-4 text-sm">
          Edited. The original was reversed and this corrected expense replaces it.
        </p>
      ) : null}
      {expense.replacesId ? (
        <Link href={`/finance/expenses/${expense.replacesId}`} className="text-sm text-accent-text underline">
          Replaces an earlier version of this expense →
        </Link>
      ) : null}
      {expense.replacedById ? (
        <Link href={`/finance/expenses/${expense.replacedById}`} className="rounded-2xl bg-surface-sunken p-4 text-sm underline">
          This was edited. See the corrected expense →
        </Link>
      ) : null}
      {query.reversed ? (
        <p role="status" className="rounded-2xl bg-accent-soft p-4 text-sm">
          Reversed. The original stays on record and a matching reversal cancels
          it out.
        </p>
      ) : null}

      <section className="card rounded-3xl p-5">
        <p className="text-sm text-muted">
          {formatBusinessDate(expense.expenseDate)} ·{" "}
          {categoryLabel(expense.category)}
        </p>
        <h2
          className={`mt-1 text-xl font-semibold ${reversed ? "line-through text-muted" : ""}`}
        >
          {expense.title}
        </h2>
        <p
          className={`mt-2 text-3xl font-semibold tabular-nums ${reversed ? "line-through text-muted" : ""}`}
        >
          {formatPaise(expense.totalPaise)}
        </p>
        {reversed ? (
          <p className="mt-2 inline-block rounded-full bg-surface-sunken px-3 py-1 text-sm">
            Reversed: no longer counts
          </p>
        ) : null}
        {expense.notes ? (
          <p className="mt-3 text-sm whitespace-pre-wrap">{expense.notes}</p>
        ) : null}
        <p className="mt-3 text-xs text-muted">
          Added by {name(expense.createdBy).replace(/^You$/, "you")}
        </p>
      </section>

      <section
        className="card rounded-3xl p-5"
        aria-labelledby="split-title"
      >
        <h2 id="split-title" className="font-semibold">
          Split{" "}
          {SPLIT_METHODS.find(
            (m) => m.method === expense.splitMethod,
          )?.label.toLowerCase() ?? ""}
        </h2>
        <table className="mt-3 w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="pb-2 font-normal">Person</th>
              <th className="pb-2 text-right font-normal">Paid</th>
              <th className="pb-2 text-right font-normal">Share</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {people.map((uid) => (
              <tr key={uid} data-share={uid} className="border-t border-line">
                <td className="py-2">{name(uid)}</td>
                <td className="py-2 text-right">
                  {formatPaise(paid.get(uid) ?? 0)}
                </td>
                <td className="py-2 text-right">
                  {formatPaise(
                    expense.shares.find((s) => s.userId === uid)?.sharePaise ??
                      0,
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {expense.splitSpec.method === "item" ? (
          <ul className="mt-4 flex flex-col gap-1 text-sm text-muted">
            {expense.splitSpec.items.map((it, i) => (
              <li key={i}>
                {it.label}: {formatPaise(it.amount)} ·{" "}
                {it.participants.map(name).join(", ")}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <CashbackSection
        expenseId={expense.id}
        total={expense.totalPaise}
        posted={!reversed}
        iPaid={paid.has(me.userId)}
        meId={me.userId}
        rewards={rewards}
        name={name}
      />

      <section
        className="card rounded-3xl p-5"
        aria-labelledby="ledger-title"
      >
        <h2 id="ledger-title" className="font-semibold">
          Ledger
        </h2>
        <p className="text-xs text-muted">
          + means the household owes that person; − means they owe the
          household. Each entry adds up to zero.
        </p>
        {expense.journals.map((j) => (
          <div key={j.id} className="mt-3">
            <p className="text-sm font-medium">
              {KIND_LABEL[j.kind] ?? journalKindLabel(j.kind)}
            </p>
            <ul className="mt-1 text-sm tabular-nums">
              {j.entries.map((e) => (
                <li key={e.userId} className="flex justify-between">
                  <span>{name(e.userId)}</span>
                  <span>
                    {e.amountPaise > 0 ? "+" : "−"}
                    {formatPaise(Math.abs(e.amountPaise))}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <BillPhotos expenseId={expense.id} status={typeof query.bill === "string" ? query.bill : undefined} justAdded={Boolean(query.added)} />

      {flags.assets() && expense.status === "posted" ? (
        <Link href={`/household/assets/new?expense=${expense.id}`} className="flex min-h-11 items-center text-sm text-accent-text underline underline-offset-4">
          Bought something that stays? Add it to the asset register
        </Link>
      ) : null}

      {canReverseExpense(expense, me.userId) ? (
        <Link href={`/finance/expenses/new?edit=${expense.id}`} className="flex min-h-12 items-center justify-center rounded-xl border border-line-strong font-semibold">
          Edit this expense
        </Link>
      ) : null}
      {canReverseExpense(expense, me.userId) ? (
        <ReverseForm expenseId={expense.id} />
      ) : null}
      {!reversed && !canReverseExpense(expense, me.userId) ? (
        <p className="text-sm text-muted">
          Only someone who paid for or shares this expense can reverse it.
        </p>
      ) : null}
    </>
  );
}

function CashbackSection({
  expenseId,
  total,
  posted,
  iPaid,
  meId,
  rewards,
  name,
}: {
  expenseId: string;
  total: number;
  posted: boolean;
  iPaid: boolean;
  meId: string;
  rewards: CashbackRow[];
  name: (id: string) => string;
}) {
  const credited = rewards.reduce((s, r) => s + r.creditedPaise, 0);
  const headroom = cashbackHeadroom({ total, creditedOnExpense: credited });
  const provisional = rewards
    .filter((r) => r.status === "expected" || r.status === "partially_credited")
    .reduce(
      (s, r) => s + Math.max(0, (r.expectedPaise ?? 0) - r.creditedPaise),
      0,
    );
  const canAdd =
    posted &&
    iPaid &&
    !rewards.some((r) => r.recipientId === meId) &&
    headroom > 0;
  if (!posted && rewards.length === 0) return null;

  return (
    <section
      className="card rounded-3xl p-5"
      aria-labelledby="cashback-title"
    >
      <h2 id="cashback-title" className="font-semibold">
        Cashback{" "}
        <span className="text-sm font-normal text-muted">
          · successful cost optimisation
        </span>
      </h2>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-sm tabular-nums">
        <div>
          <dt className="text-xs text-muted">Gross</dt>
          <dd className="font-semibold">{formatPaise(total)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Credited</dt>
          <dd className="font-semibold">{formatPaise(credited)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Net</dt>
          <dd className="font-semibold">{formatPaise(total - credited)}</dd>
        </div>
      </dl>
      {provisional > 0 ? (
        <p className="mt-3 rounded-xl bg-warning-soft p-3 text-sm">
          Expected {formatPaise(provisional)} more.{" "}
          <strong>Provisional: not on the ledger</strong> until it arrives.
        </p>
      ) : null}
      {rewards.length ? (
        <ul className="mt-3 flex flex-col divide-y divide-line">
          {rewards.map((r) => {
            const mine = r.recipientId === meId;
            const remainingExpected = Math.max(
              0,
              (r.expectedPaise ?? 0) - r.creditedPaise,
            );
            return (
              <li key={r.id} className="py-3 text-sm">
                <p className="flex justify-between gap-3">
                  <span className="font-medium">
                    {r.program ?? "Cashback"} · {name(r.recipientId)}
                  </span>
                  <span className="text-muted">
                    {cashbackStatusLabel(r.status)}
                  </span>
                </p>
                <p className="text-muted tabular-nums">
                  {r.expectedPaise != null
                    ? `Expected ${formatPaise(r.expectedPaise)}`
                    : "No expected amount"}
                  {r.rateBp != null ? ` (${formatRate(r.rateBp)})` : ""} ·
                  credited {formatPaise(r.creditedPaise)}
                </p>
                {mine && posted ? (
                  <RewardActions
                    expenseId={expenseId}
                    rewardId={r.id}
                    creditFormId={crypto.randomUUID()}
                    clawbackFormId={crypto.randomUUID()}
                    suggestedCredit={
                      r.expectedPaise == null
                        ? headroom
                        : Math.min(remainingExpected, headroom)
                    }
                    credited={r.creditedPaise}
                    canReject={r.status === "expected" && r.creditedPaise === 0}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-muted">No cashback on this expense.</p>
      )}
      {canAdd ? (
        <div className="mt-3">
          <AddCashbackForm
            expenseId={expenseId}
            formId={crypto.randomUUID()}
            total={total}
            headroom={headroom}
          />
        </div>
      ) : null}
      {posted && !iPaid && rewards.length === 0 ? (
        <p className="mt-2 text-xs text-muted">
          Only someone who paid can add cashback they received on it.
        </p>
      ) : null}
    </section>
  );
}

const BILL_BANNERS: Record<string, { tone: "ok" | "warn"; text: string }> = {
  added: { tone: "ok", text: "Bill photo attached. Everyone in the household can open it." },
  removed: { tone: "ok", text: "Bill photo removed." },
  file: { tone: "warn", text: "Only a photo (JPEG or PNG) or a PDF, up to 10 MB." },
  limit: { tone: "warn", text: `An expense can have up to ${MAX_BILLS_PER_EXPENSE} bill photos.` },
  failed: { tone: "warn", text: "That didn't upload. Please try again." },
};

/** Bill photos (D-043): attach the bill someone read and split; anyone in the household can open it. */
async function BillPhotos({ expenseId, status, justAdded }: { expenseId: string; status?: string; justAdded: boolean }) {
  const photos = await billPhotos(expenseId);
  const banner = status ? BILL_BANNERS[status] : undefined;
  return (
    <section className="card rounded-3xl p-5" aria-labelledby="bill-title">
      <h2 id="bill-title" className="font-semibold">
        Bill
      </h2>
      {banner ? (
        <p role="status" className={`mt-2 rounded-2xl p-3 text-sm ${banner.tone === "ok" ? "bg-accent-soft" : "bg-warning-soft"}`}>
          {banner.text}
        </p>
      ) : null}
      {photos.length ? (
        <ul className="mt-3 grid grid-cols-3 gap-2">
          {photos.map((p, i) => (
            <li key={p.id} className="flex flex-col gap-1">
              <a
                href={`/api/bills/${p.id}`}
                target="_blank"
                rel="noopener"
                className="flex aspect-[3/4] items-center justify-center overflow-hidden rounded-2xl border border-line bg-surface-sunken text-sm"
              >
                {p.mime === "application/pdf" ? (
                  <span>PDF {i + 1}</span>
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL, not optimisable
                  <img src={`/api/bills/${p.id}`} alt={`Bill photo ${i + 1}`} className="size-full object-cover" />
                )}
              </a>
              <form action={removeBill}>
                <input type="hidden" name="expenseId" value={expenseId} />
                <input type="hidden" name="photoId" value={p.id} />
                <button className="min-h-11 w-full text-xs text-muted underline">Remove</button>
              </form>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-sm text-muted">
          {justAdded ? "Got the bill? Attach a photo so everyone can check the split." : "No bill attached."}
        </p>
      )}
      {photos.length < MAX_BILLS_PER_EXPENSE ? (
        <form action={attachBill} className="mt-3 flex flex-col gap-2">
          <input type="hidden" name="expenseId" value={expenseId} />
          <label className="flex flex-col gap-1 text-sm">
            Photo or PDF of the bill
            <input
              type="file"
              name="file"
              required
              accept={BILL_ACCEPT}
              className="rounded-xl border border-line-strong bg-surface-sunken p-2 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-accent file:px-3 file:py-2 file:font-semibold file:text-accent-ink"
            />
          </label>
          <button className="flex h-12 items-center justify-center rounded-xl border border-line-strong font-semibold">Attach bill</button>
          <p className="text-xs text-muted">Location and camera details are removed from photos before they&apos;re stored.</p>
        </form>
      ) : null}
    </section>
  );
}
