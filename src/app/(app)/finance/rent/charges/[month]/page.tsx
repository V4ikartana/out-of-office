import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import {
  formatPaise,
  paiseToInput,
  paymentMethodLabel,
  paymentModeLabel,
  rentChargeStatus,
  rentPayable,
  RENT_CHARGE_STATUS_LABELS,
} from "@/domain/finance";
import {
  formatBusinessDate,
  formatMonth,
  isMonth,
  istToday,
} from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { householdResidents } from "@/server/finance/queries";
import { paidBy, refreshRent, rentCharges } from "@/server/finance/rent";
import { Banner, Loading, SharesTable } from "../../ui";
import { RentPaymentForm, ReverseRentPayment } from "./payment-forms";
import { attachRentReceipt, removeRentReceipt } from "./receipt-actions";
import { BILL_ACCEPT } from "@/domain/finance";

const PROOF: Record<string, string> = {
  added: "Proof attached. Everyone in the household can open it.",
  removed: "Proof removed.",
  file: "That file couldn't be used. Attach a JPEG, PNG or PDF up to 10 MB.",
  limit: "A payment can have up to three files. Remove one first.",
  failed: "That didn't work. Nothing changed; try again.",
};

export const metadata = { title: "Rent for the month" };

export default function RentChargePage({
  params,
  searchParams,
}: PageProps<"/finance/rent/charges/[month]">) {
  return (
    <>
      <PageHeader label={{ plain: "Rent for the month", fun: "Invoice" }} />
      <Suspense fallback={<Loading tall />}>
        <Charge params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Charge({
  params,
  searchParams,
}: {
  params: PageProps<"/finance/rent/charges/[month]">["params"];
  searchParams: PageProps<"/finance/rent/charges/[month]">["searchParams"];
}) {
  const [{ month }, query, me] = await Promise.all([
    params,
    searchParams,
    requireMember(),
  ]);
  if (!isMonth(month)) notFound();
  await refreshRent(me.householdId);
  const [residents, charges] = await Promise.all([
    householdResidents(me.householdId),
    rentCharges(me.householdId),
  ]);
  const charge = charges.find((c) => c.month.slice(0, 7) === month);
  if (!charge) notFound();
  const today = istToday(new Date());
  const nameOf = (id: string) =>
    residents.find((r) => r.userId === id)?.displayName ?? "Former resident";
  const s = rentChargeStatus({
    totalPaise: charge.totalPaise,
    paidPaise: charge.paidPaise,
    dueDate: charge.dueDate,
    today,
  });
  const myShare =
    charge.shares.find((x) => x.userId === me.userId)?.amountPaise ?? 0;
  const ctx = {
    meId: me.userId,
    mode: charge.paymentMode,
    landlordPayerId: charge.landlordPayerId,
    totalPaise: charge.totalPaise,
    paidPaise: charge.paidPaise,
    myShare,
    myPaid: paidBy(charge, me.userId),
    today,
  };
  const payable = rentPayable(ctx);

  return (
    <>
      {query.paid ? <Banner>Payment recorded. You can attach the UPI screenshot or receipt below.</Banner> : null}
      {typeof query.proof === "string" && PROOF[query.proof] ? <Banner>{PROOF[query.proof]}</Banner> : null}
      {query.reversed ? (
        <Banner>Payment reversed. It stays in the history below.</Banner>
      ) : null}

      <section
        className="card rounded-3xl p-5"
        aria-labelledby="charge-title"
      >
        <h2 id="charge-title" className="text-sm text-muted">
          {formatMonth(charge.month)}
        </h2>
        <p className="text-3xl font-semibold tabular-nums">
          {formatPaise(charge.totalPaise)}
        </p>
        <p className="text-sm">
          {RENT_CHARGE_STATUS_LABELS[s.status]} · due{" "}
          {formatBusinessDate(charge.dueDate)}
          {s.overdue ? (
            <span className="font-medium text-negative"> · overdue</span>
          ) : null}
        </p>
        <p className="mt-1 text-sm text-muted">
          {paymentModeLabel(charge.paymentMode)}
          {charge.landlordPayerId ? `: ${nameOf(charge.landlordPayerId)}` : ""}.
          Shares are fixed for this month from the plan that was agreed.
        </p>
        <div className="mt-4">
          <SharesTable
            lines={charge.shares}
            nameOf={nameOf}
            meId={me.userId}
            caption={`Rent shares for ${formatMonth(charge.month)}`}
          />
        </div>
        {charge.paymentMode === "direct" ? (
          <ul className="mt-3 space-y-1 text-sm">
            {charge.shares.map((sh) => (
              <li key={sh.userId}>
                {nameOf(sh.userId)}: paid{" "}
                {formatPaise(paidBy(charge, sh.userId))} of{" "}
                {formatPaise(sh.amountPaise)}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {payable !== null && payable > 0 ? (
        <RentPaymentForm
          chargeId={charge.id}
          formId={crypto.randomUUID()}
          ctx={ctx}
          initialAmount={paiseToInput(payable)}
          heading={
            charge.paymentMode === "single_payer"
              ? "Record the landlord payment"
              : "Record my payment"
          }
        />
      ) : null}

      <section className="flex flex-col gap-2" aria-labelledby="payments-title">
        <h2 id="payments-title" className="font-semibold">
          Payments
        </h2>
        {charge.payments.length === 0 ? (
          <p className="text-sm text-muted">Nothing recorded yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {charge.payments.map((p) => (
              <li key={p.id} className="rounded-2xl bg-surface p-4 text-sm">
                <p className={p.reversedAt ? "line-through" : "font-medium"}>
                  {nameOf(p.payerId)} paid {formatPaise(p.amountPaise)} on{" "}
                  {formatBusinessDate(p.paidOn)} ·{" "}
                  {paymentMethodLabel(p.method)}
                </p>
                {p.reference ? (
                  <p className="text-muted">{p.reference}</p>
                ) : null}
                {p.reversedAt ? (
                  <p className="text-muted">Reversed: {p.reversalReason}</p>
                ) : null}
                {p.receipts.length ? (
                  <ul className="mt-2 flex flex-wrap gap-2" aria-label="Proof of payment">
                    {p.receipts.map((r, i) => (
                      <li key={r.id} className="flex items-center gap-2">
                        <a href={`/api/bills/${r.id}`} target="_blank" rel="noopener" className="min-h-11 content-center underline">
                          Proof {i + 1}{r.mime === "application/pdf" ? " (PDF)" : ""}
                        </a>
                        {p.payerId === me.userId ? (
                          <form action={removeRentReceipt}>
                            <input type="hidden" name="month" value={month} />
                            <input type="hidden" name="receiptId" value={r.id} />
                            <button className="min-h-11 text-xs text-muted underline" aria-label={`Remove proof ${i + 1}`}>Remove</button>
                          </form>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {!p.reversedAt && p.payerId === me.userId && p.receipts.length < 3 ? (
                  <form action={attachRentReceipt} className="mt-2 flex flex-col gap-2">
                    <input type="hidden" name="month" value={month} />
                    <input type="hidden" name="paymentId" value={p.id} />
                    <label className="flex flex-col gap-1">
                      <span>Screenshot or receipt (optional)</span>
                      <input
                        type="file"
                        name="file"
                        required
                        accept={BILL_ACCEPT}
                        className="rounded-xl border border-line-strong bg-surface-sunken p-2 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-accent file:px-3 file:py-2 file:font-semibold file:text-accent-ink"
                      />
                    </label>
                    <button className="min-h-11 rounded-xl border border-line-strong font-semibold">Attach proof</button>
                    <span className="text-xs text-muted">Location and camera details are removed. Cover any card or account numbers first.</span>
                  </form>
                ) : null}
                {!p.reversedAt && p.payerId === me.userId ? (
                  <ReverseRentPayment
                    paymentId={p.id}
                    formId={crypto.randomUUID()}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="text-xs text-muted">
        Reminders go out 3 days before and on the due day to anyone whose share isn&apos;t paid.
      </p>
      <Link
        href="/finance/rent"
        className="flex min-h-11 items-center justify-center text-sm text-muted underline"
      >
        Back to rent
      </Link>
    </>
  );
}
