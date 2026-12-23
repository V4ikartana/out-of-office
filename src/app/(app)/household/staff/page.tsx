import Link from "next/link";
import { Suspense } from "react";
import { Loading } from "@/app/(app)/finance/rent/ui";
import { PageHeader } from "@/components/shell/page";
import { formatPaise } from "@/domain/finance";
import { PAY_CYCLES, WEEKDAYS, absenceText, roleLabel } from "@/domain/staff";
import { istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { staffData } from "@/server/household/staff";
import { toggleDone } from "./actions";
import { ProviderForm } from "./provider-form";

export const metadata = { title: "Staff" };

export default function StaffPage() {
  return (
    <>
      <PageHeader label={{ plain: "Staff", fun: "Managed services" }}>
        <p className="text-muted">
          The people who help run the house: when they come, when they&apos;re
          away, and paying them. No ratings, ever.
        </p>
      </PageHeader>
      <Suspense fallback={<Loading tall />}>
        <Staff />
      </Suspense>
    </>
  );
}

async function Staff() {
  const me = await requireMember();
  const { providers, slots, absences, done } = await staffData(me.householdId);
  const today = istToday(new Date());
  const current = providers.filter((p) => p.status !== "ended");
  const ended = providers.filter((p) => p.status === "ended");
  const upcoming = absences
    .filter((a) => a.status === "reported" && a.dateTo >= today)
    .reverse();
  const isoDay = ((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;

  return (
    <>
      {upcoming.length ? (
        <section
          aria-labelledby="away-title"
          className="flex flex-col gap-2 rounded-3xl bg-warning-soft p-5"
        >
          <h2 id="away-title" className="font-semibold">
            Away
          </h2>
          <ul className="text-sm">
            {upcoming.map((a) => (
              <li key={a.id}>
                <Link
                  href={`/household/staff/${a.providerId}`}
                  className="underline"
                >
                  {providers.find((p) => p.id === a.providerId)?.displayName}
                </Link>
                : {absenceText(a.role, a.dateFrom, a.dateTo, today).plain}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="who-title" className="flex flex-col gap-2">
        <h2 id="who-title" className="font-semibold">
          Who helps
        </h2>
        {current.length === 0 ? (
          <p className="text-sm text-muted">
            Nobody yet. Add your cook, maid or anyone else who comes regularly.
          </p>
        ) : null}
        <ul className="flex flex-col gap-2">
          {current.map((p) => {
            const todaySlots = slots.filter(
              (s) => s.providerId === p.id && s.weekday === isoDay,
            );
            const isDone = done.has(`${p.id}:${today}`);
            return (
              <li
                key={p.id}
                className="flex flex-col gap-2 rounded-2xl bg-surface p-4"
              >
                <Link
                  href={`/household/staff/${p.id}`}
                  className="flex flex-col gap-0.5"
                >
                  <span className="font-medium">
                    {p.displayName} · {roleLabel(p.role)}
                    {p.status === "paused" ? " · paused" : ""}
                  </span>
                  <span className="text-sm text-muted">
                    {p.agreedSalaryPaise
                      ? `${formatPaise(p.agreedSalaryPaise)} ${PAY_CYCLES.find((c) => c.cycle === p.payCycle)?.label.toLowerCase()}`
                      : "Pay not agreed yet"}
                    {todaySlots.length
                      ? ` · today ${todaySlots.map((s) => `${s.startTime}–${s.endTime}`).join(", ")}`
                      : ` · not due ${WEEKDAYS[isoDay - 1]}`}
                  </span>
                </Link>
                {todaySlots.length && p.status === "active" ? (
                  <form action={toggleDone}>
                    <input type="hidden" name="providerId" value={p.id} />
                    <input
                      type="hidden"
                      name="done"
                      value={isDone ? "0" : "1"}
                    />
                    <input type="hidden" name="from" value="list" />
                    <button
                      type="submit"
                      className="min-h-11 text-sm underline"
                    >
                      {isDone ? "Done today ✓ (undo)" : "Mark done today"}
                    </button>
                  </form>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>

      <details className="card rounded-3xl p-4">
        <summary className="min-h-11 cursor-pointer content-center font-semibold">
          Add someone
        </summary>
        <div className="mt-3">
          <ProviderForm
            defaults={{
              id: "",
              name: "",
              role: "cook",
              phone: "",
              payCycle: "monthly",
              notes: "",
              payAgreed: false,
            }}
          />
        </div>
      </details>

      {ended.length ? (
        <details className="text-sm">
          <summary className="min-h-11 cursor-pointer content-center text-muted">
            No longer with us ({ended.length})
          </summary>
          <ul className="mt-2 flex flex-col gap-1">
            {ended.map((p) => (
              <li key={p.id}>
                <Link href={`/household/staff/${p.id}`} className="underline">
                  {p.displayName} · {roleLabel(p.role)}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}
