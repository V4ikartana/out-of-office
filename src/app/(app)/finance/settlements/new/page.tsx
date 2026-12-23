import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { paiseToInput } from "@/domain/finance";
import { requireMember } from "@/server/auth";
import { activeResidents, householdBalances, householdResidents } from "@/server/finance/queries";
import { RecordForm } from "./record-form";

export const metadata = { title: "Record a payment" };

export default function NewSettlementPage({ searchParams }: PageProps<"/finance/settlements/new">) {
  return (
    <>
      <PageHeader label={{ plain: "Record a payment", fun: "Close the ticket" }}>
        <p className="text-muted">You paid someone back outside the app (UPI, cash, bank). Log it here so they can confirm it.</p>
      </PageHeader>
      <Suspense fallback={<div className="h-96 shimmer rounded-3xl bg-surface-sunken" aria-label="Loading" />}>
        <NewSettlement searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function NewSettlement({ searchParams }: { searchParams: PageProps<"/finance/settlements/new">["searchParams"] }) {
  const [query, me] = await Promise.all([searchParams, requireMember()]);
  const [residents, { plan }] = await Promise.all([householdResidents(me.householdId), householdBalances(me.householdId)]);
  const active = activeResidents(residents);
  const recipients = active.filter((r) => r.userId !== me.userId);
  if (recipients.length === 0) {
    return <p className="text-muted">There&apos;s nobody else in the household to pay yet.</p>;
  }

  // Prefill from a "Record payment" link on the settle-up suggestion, but only with values that make sense.
  const to = typeof query.to === "string" && recipients.some((r) => r.userId === query.to) ? query.to : "";
  const suggested = plan.find((t) => t.from === me.userId && t.to === to)?.amount ?? 0;

  return (
    <RecordForm
      // New per visit: the idempotency key for this payment (FSD §2.5).
      formId={crypto.randomUUID()}
      meId={me.userId}
      recipients={recipients.map((r) => ({ userId: r.userId, displayName: r.displayName }))}
      memberIds={active.map((r) => r.userId)}
      plan={plan}
      initialTo={to}
      initialAmount={suggested > 0 ? paiseToInput(suggested) : ""}
    />
  );
}
