import Link from "next/link";
import { Suspense } from "react";
import { flags } from "@/lib/flags";
import { PageHeader } from "@/components/shell/page";
import { istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { groceryExpensePreset } from "@/domain/groceries";
import { activeResidents, expenseDetail, householdResidents } from "@/server/finance/queries";
import { canReverseExpense } from "@/domain/finance";
import { formValuesFromExpense } from "@/domain/finance/amend";
import { groceryItemsById } from "@/server/household/queries";
import { billForPayment } from "@/server/finance/bills";
import { ExpenseForm, type ExpensePreset } from "./expense-form";

export const metadata = { title: "Add expense" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function NewExpensePage({
  searchParams,
}: PageProps<"/finance/expenses/new">) {
  return (
    <>
      <PageHeader label={{ plain: "Add expense", fun: "Expense a thing" }}>
        <p className="text-muted">
          Money already spent on something you share. Everyone sees it; nobody
          gets a performance review.
        </p>
      </PageHeader>
      {flags.aiReceipts() ? (
        <Link
          href="/finance/expenses/receipt"
          className="min-h-11 content-center text-sm text-accent-text underline underline-offset-4"
        >
          Fill it in from a receipt photo
        </Link>
      ) : null}
      <Link href="/finance/me#private" className="min-h-11 content-center text-sm text-muted underline underline-offset-4">
        Spent on yourself only? Keep it as a private expense
      </Link>
      <Link href="/finance/expenses/new?kind=payback" className="min-h-11 content-center text-sm text-muted underline underline-offset-4">
        Paid for someone else? Record it so they can pay you back
      </Link>
      <Suspense
        fallback={
          <div
            className="h-96 shimmer rounded-3xl bg-surface-sunken"
            aria-label="Loading"
          />
        }
      >
        <NewExpense searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function NewExpense({
  searchParams,
}: {
  searchParams: PageProps<"/finance/expenses/new">["searchParams"];
}) {
  const [query, me] = await Promise.all([searchParams, requireMember()]);
  const residents = activeResidents(await householdResidents(me.householdId));
  if (residents.length < 2) {
    return (
      <section className="rounded-3xl border border-dashed border-line-strong p-5">
        <h2 className="font-semibold">You&apos;re the only resident so far</h2>
        <p className="mt-1 text-sm text-muted">
          A shared expense needs at least two people. Once someone else joins,
          you can split costs here. Spending only on yourself stays off the
          shared ledger.
        </p>
      </section>
    );
  }
  // "Create an expense from ticked items" on Groceries arrives as ?groceries=id&groceries=id.
  const ids = [query.groceries]
    .flat()
    .filter((v): v is string => typeof v === "string" && UUID.test(v))
    .slice(0, 50);
  let preset: ExpensePreset | undefined;
  if (ids.length) {
    const rows = (await groceryItemsById(me.householdId, ids)).filter(
      (r) => r.status === "bought",
    );
    const p = groceryExpensePreset(
      rows.map((r) => ({
        id: r.id,
        name: r.name,
        quantity: r.quantity,
        unit: r.unit,
        purchaserId: r.purchaserId,
        linked: !!r.expenseId,
        private: r.private,
      })),
      { meId: me.userId, memberIds: residents.map((r) => r.userId) },
    );
    if (p.itemIds.length)
      preset = {
        groceryItemIds: p.itemIds,
        title: p.title,
        category: p.category,
        payerId: p.payerId,
        items: p.items,
      };
  }
  // "Pay" on a recurring bill arrives as ?bill=<instance id>.
  if (!preset && typeof query.bill === "string" && UUID.test(query.bill)) {
    const bill = await billForPayment(me.householdId, query.bill);
    if (bill)
      preset = {
        groceryItemIds: [],
        title: bill.name,
        category: bill.category,
        payerId: bill.payerId && residents.some((r) => r.userId === bill.payerId) ? bill.payerId : me.userId,
        items: [],
        amount: bill.expectedPaise ? String(bill.expectedPaise / 100) : "",
        billInstanceId: bill.instanceId,
        participants: bill.participants,
      };
  }
  // Starting points (D-070): brokerage at move-in, and paying for someone else so they can pay you back.
  if (!preset && query.kind === "brokerage")
    preset = {
      groceryItemIds: [],
      title: "Brokerage",
      category: "brokerage",
      payerId: me.userId,
      items: [],
      note: "Brokerage is paid once to the broker and isn't refunded, so it's split like any shared cost. If you agreed unequal shares, choose Fixed or Percent below.",
    };
  if (!preset && query.kind === "payback")
    preset = {
      groceryItemIds: [],
      title: "",
      category: "other",
      payerId: me.userId,
      items: [],
      participants: residents.map((r) => r.userId).filter((id) => id !== me.userId),
      note: "Paid for someone else: leave yourself out and tick only the people you paid for. They'll owe you their part, and it's settled up like any other balance.",
    };
  // "Edit this expense" arrives as ?edit=<expense id> (D-059).
  if (!preset && typeof query.edit === "string" && UUID.test(query.edit)) {
    const x = await expenseDetail(me.householdId, query.edit);
    if (x && x.status === "posted" && !x.replacedById && canReverseExpense(x, me.userId))
      preset = {
        groceryItemIds: [],
        title: x.title,
        category: x.category,
        payerId: x.payers[0]?.userId ?? me.userId,
        items: [],
        edit: { expenseId: x.id, values: formValuesFromExpense(x) },
      };
  }
  const formId = crypto.randomUUID();
  return (
    <ExpenseForm
      // A fresh form for every visit, so an edit never shows a previous visit's blank state.
      key={formId}
      preset={preset}
      // New per visit: it seeds the split and makes retries idempotent (FSD §2.5).
      formId={formId}
      residents={residents.map((r) => ({
        userId: r.userId,
        displayName: r.displayName,
      }))}
      meId={me.userId}
      today={istToday(new Date())}
    />
  );
}
