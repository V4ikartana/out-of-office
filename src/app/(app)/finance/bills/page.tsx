import Link from "next/link";
import { EmptyNote } from "@/components/fun/bits";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { BILL_STATE_LABELS, CADENCES, EXPENSE_CATEGORIES, billState, categoryLabel, formatPaise } from "@/domain/finance";
import { formatBusinessDate, istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { householdBills, refreshBills, type BillInstance, type BillTemplate } from "@/server/finance/bills";
import { activeResidents, householdResidents } from "@/server/finance/queries";
import { Banner, Loading, inputClass, primaryButton, secondaryButton } from "@/app/(app)/finance/rent/ui";
import { saveBill, setBillStatus, skipBill } from "./actions";

export const metadata = { title: "Recurring bills" };

const ERRORS: Record<string, string> = {
  name: "Name the bill, up to 80 characters.",
  category: "Choose a category.",
  expected: "Enter the usual amount in rupees, or leave it blank if it varies.",
  cadence: "Choose how often it comes.",
  dueDay: "Pick a due day from 1 to 28.",
  startMonth: "Start this month or later.",
  payerId: "Choose someone in the household, or nobody.",
  participants: "Pick at least two people who share it.",
  reminderDays: "Remind 0 to 14 days before.",
  reason: "Say why it's skipped.",
  open: "There's already an open proposal about who shares this bill.",
  failed: "That didn't save. Please try again.",
};
type Resident = { userId: string; displayName: string };

export default function BillsPage(props: PageProps<"/finance/bills">) {
  return (
    <>
      <Link href="/finance" className="min-h-11 content-center text-sm text-muted">
        ← Money
      </Link>
      <PageHeader label={{ plain: "Recurring bills", fun: "Standing Obligations" }}>
        <p className="text-muted">
          Wi-Fi, electricity, the cook: bills that come back. Paying one adds a normal expense. Who shares a bill is
          agreed by everyone if it isn&apos;t all of us.
        </p>
      </PageHeader>
      <Suspense fallback={<Loading tall />}>
        <Bills searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Bills({ searchParams }: { searchParams: PageProps<"/finance/bills">["searchParams"] }) {
  const me = await requireMember();
  await refreshBills(me.householdId);
  const [sp, { templates, instances }, all] = await Promise.all([searchParams, householdBills(me.householdId), householdResidents(me.householdId)]);
  const residents = activeResidents(all);
  const nameOf = (id: string) => all.find((r) => r.userId === id)?.displayName ?? "Former resident";
  const today = istToday(new Date());
  const error = typeof sp.error === "string" ? (ERRORS[sp.error] ?? ERRORS.failed) : undefined;
  const byTemplate = new Map(templates.map((t) => [t.id, t]));
  const open = instances
    .filter((i) => i.status === "open")
    .sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1));
  const recent = instances.filter((i) => i.status !== "open").slice(0, 10);
  const live = templates.filter((t) => t.status !== "ended");
  return (
    <>
      {sp.saved ? <Banner>Saved.</Banner> : null}
      {error ? <Banner tone="warn">{error}</Banner> : null}

      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">Coming up</h2>
        {open.length === 0 ? <EmptyNote emoji="🧘" title="Nothing due." joke="No invoices in the pipeline. Breathe." /> : null}
        <ul className="flex flex-col gap-2">
          {open.map((i) => (
            <Due key={i.id} i={i} t={byTemplate.get(i.templateId)!} today={today} />
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">Bills</h2>
        {live.length === 0 ? <EmptyNote emoji="🔁" title="No recurring bills yet." joke="Add the Wi-Fi before it adds itself to your conscience." /> : null}
        <ul className="flex flex-col gap-2">
          {live.map((t) => (
            <Template key={t.id} t={t} residents={residents} nameOf={nameOf} />
          ))}
        </ul>
      </section>

      <details className="card rounded-3xl p-4">
        <summary className="min-h-11 cursor-pointer content-center font-semibold">Add a recurring bill</summary>
        <BillForm residents={residents} month={today.slice(0, 7)} />
      </details>

      {recent.length ? (
        <section className="flex flex-col gap-1 text-sm">
          <h2 className="font-semibold">Recently settled</h2>
          <ul>
            {recent.map((i) => (
              <li key={i.id} className="flex justify-between gap-2">
                <span>
                  {byTemplate.get(i.templateId)?.name} · {formatBusinessDate(i.dueDate)}
                </span>
                {i.expenseId ? (
                  <Link href={`/finance/expenses/${i.expenseId}`} className="underline">
                    Paid
                  </Link>
                ) : (
                  <span className="text-muted">Skipped: {i.skipReason}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <p className="text-xs text-muted">Reminders arrive in the inbox once per bill, a few days before it&apos;s due.</p>
    </>
  );
}

function Due({ i, t, today }: { i: BillInstance; t: BillTemplate; today: string }) {
  const state = billState(i, today, t.reminderDays);
  const tone = state === "overdue" ? "bg-danger text-inverse-ink" : state === "due" ? "bg-warning-soft" : "bg-surface-sunken";
  return (
    <li className="flex flex-col gap-2 rounded-2xl bg-surface p-4">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium">{t.name}</span>
        <span className={`rounded-full px-2 py-0.5 text-xs ${tone}`}>{BILL_STATE_LABELS[state]}</span>
      </div>
      <span className="text-sm text-muted">
        Due {formatBusinessDate(i.dueDate)} · {t.expectedPaise ? `usually ${formatPaise(t.expectedPaise)}` : "amount varies"}
      </span>
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/finance/expenses/new?bill=${i.id}`} className="flex h-11 items-center rounded-xl bg-accent px-4 text-sm font-semibold text-accent-ink">
          Pay
        </Link>
        <details className="flex-1">
          <summary className="min-h-11 cursor-pointer content-center text-sm text-muted">Skip this one</summary>
          <form action={skipBill} className="mt-2 flex gap-2">
            <input type="hidden" name="instanceId" value={i.id} />
            <input name="reason" required maxLength={280} placeholder="Why?" className={inputClass} />
            <button className={secondaryButton}>Skip</button>
          </form>
        </details>
      </div>
    </li>
  );
}

function Template({ t, residents, nameOf }: { t: BillTemplate; residents: Resident[]; nameOf: (id: string) => string }) {
  const cadence = CADENCES.find((c) => c.cadence === t.cadence)?.label;
  return (
    <li className="flex flex-col gap-2 rounded-2xl bg-surface p-4">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium">{t.name}</span>
        <span className="text-xs text-muted">
          {t.status === "proposed" ? "Waiting for approval" : t.status === "paused" ? "Paused" : categoryLabel(t.category)}
        </span>
      </div>
      <span className="text-sm text-muted">
        {cadence}, due on the {t.dueDay}
        {ordinal(t.dueDay)} · shared by {t.participants.map(nameOf).join(", ")}
        {t.payerId ? ` · usually paid by ${nameOf(t.payerId)}` : ""}
      </span>
      {t.status === "proposed" && t.proposalId ? (
        <Link href={`/household/decisions/${t.proposalId}`} className="text-sm underline">
          See the proposal
        </Link>
      ) : null}
      {t.status === "active" || t.status === "paused" ? (
        <div className="flex flex-wrap gap-2">
          <form action={setBillStatus}>
            <input type="hidden" name="templateId" value={t.id} />
            <button name="status" value={t.status === "active" ? "paused" : "active"} className="min-h-11 px-2 text-sm underline">
              {t.status === "active" ? "Pause" : "Resume"}
            </button>
            <button name="status" value="ended" className="min-h-11 px-2 text-sm text-muted underline">
              End
            </button>
          </form>
          <details className="w-full">
            <summary className="min-h-11 cursor-pointer content-center text-sm">Change</summary>
            <BillForm residents={residents} t={t} />
          </details>
        </div>
      ) : null}
    </li>
  );
}

function ordinal(n: number) {
  return n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th";
}

function BillForm({ residents, t, month }: { residents: Resident[]; t?: BillTemplate; month?: string }) {
  return (
    <form action={saveBill} className="mt-3 flex flex-col gap-3">
      {t ? <input type="hidden" name="templateId" value={t.id} /> : null}
      {t ? <input type="hidden" name="startMonth" value={t.startMonth.slice(0, 7)} /> : null}
      <label className="flex flex-col gap-1 text-sm">
        Name
        <input name="name" required maxLength={80} defaultValue={t?.name} className={inputClass} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1 text-sm">
          Category
          <select name="category" defaultValue={t?.category ?? "utilities"} className={inputClass}>
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Usual amount (optional)
          <input name="expected" inputMode="decimal" maxLength={15} defaultValue={t?.expectedPaise ? String(t.expectedPaise / 100) : ""} className={inputClass} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          How often
          <select name="cadence" defaultValue={t?.cadence ?? "monthly"} className={inputClass}>
            {CADENCES.map((c) => (
              <option key={c.cadence} value={c.cadence}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Due day (1–28)
          <input name="dueDay" type="number" min={1} max={28} required defaultValue={t?.dueDay ?? 5} className={inputClass} />
        </label>
        {t ? null : (
          <label className="flex flex-col gap-1 text-sm">
            First month
            <input name="startMonth" type="month" min={month} defaultValue={month} required className={inputClass} />
          </label>
        )}
        <label className="flex flex-col gap-1 text-sm">
          Remind days before
          <input name="reminderDays" type="number" min={0} max={14} defaultValue={t?.reminderDays ?? 3} className={inputClass} />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        Usually paid by (optional)
        <select name="payerId" defaultValue={t?.payerId ?? ""} className={inputClass}>
          <option value="">Whoever pays</option>
          {residents.map((r) => (
            <option key={r.userId} value={r.userId}>
              {r.displayName}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="flex flex-col gap-2 text-sm">
        <legend className="mb-1">Shared by</legend>
        {residents.map((r) => (
          <label key={r.userId} className="flex min-h-11 items-center gap-3">
            <input type="checkbox" name="participants" value={r.userId} defaultChecked={t ? t.participants.includes(r.userId) : true} className="size-5" />
            {r.displayName}
          </label>
        ))}
        <span className="text-xs text-muted">Not everyone? Then everyone approves it first.</span>
      </fieldset>
      <button className={t ? secondaryButton : primaryButton}>{t ? "Save changes" : "Add bill"}</button>
    </form>
  );
}
