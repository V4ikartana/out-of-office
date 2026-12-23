import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import {
  formatPaise,
  paymentModeLabel,
  proposalTally,
  rentChargeStatus,
  rentMethodLabel,
  RENT_CHARGE_STATUS_LABELS,
} from "@/domain/finance";
import { formatBusinessDate, formatMonth, istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { householdResidents } from "@/server/finance/queries";
import {
  householdRooms,
  paidBy,
  refreshRent,
  rentAllocations,
  rentCharges,
} from "@/server/finance/rent";
import {
  Loading,
  SharesTable,
  TallyLine,
  primaryButton,
  secondaryButton,
} from "./ui";

export const metadata = { title: "Rent" };

export default function RentPage() {
  return (
    <>
      <PageHeader label={{ plain: "Rent", fun: "Another financial tragedy" }}>
        <p className="text-muted">
          Rent changes only when every resident agrees. Until then, nothing
          moves.
        </p>
      </PageHeader>
      <Suspense fallback={<Loading tall />}>
        <RentOverview />
      </Suspense>
    </>
  );
}

async function RentOverview() {
  const me = await requireMember();
  await refreshRent(me.householdId);
  const [residents, rooms, allocations, charges] = await Promise.all([
    householdResidents(me.householdId),
    householdRooms(me.householdId),
    rentAllocations(me.householdId),
    rentCharges(me.householdId),
  ]);
  const now = new Date();
  const today = istToday(now);
  const nameOf = (id: string) =>
    residents.find((r) => r.userId === id)?.displayName ?? "Former resident";
  const roomName = (id: string) =>
    rooms.find((r) => r.id === id)?.name ?? "Archived room";

  const active = allocations.find((a) => a.status === "active") ?? null;
  const proposed = allocations.filter((a) => a.status === "proposed");
  const past = allocations.filter(
    (a) => a.status === "superseded" || a.status === "rejected",
  );
  const thisMonth =
    charges.find((c) => c.month.slice(0, 7) === today.slice(0, 7)) ?? null;
  const earlier = charges.filter((c) => c !== thisMonth);

  return (
    <>
      {proposed.map((a) => {
        const tally = proposalTally({
          status: a.proposal.status,
          required: a.proposal.required,
          votes: a.proposal.votes,
          expiresAt: a.proposal.expiresAt,
          now,
        });
        const mine = tally.waitingFor.includes(me.userId);
        return (
          <Link
            key={a.id}
            href={`/finance/rent/allocations/${a.id}`}
            className={`block rounded-3xl p-5 ${mine ? "bg-accent-soft" : "bg-surface"}`}
          >
            <p className="font-semibold">
              {mine
                ? "Your answer is needed on a rent plan"
                : "A rent plan is waiting for answers"}
            </p>
            <p className="text-sm">
              {formatPaise(a.totalPaise)} a month from{" "}
              {formatMonth(a.effectiveFrom)} ·{" "}
              {rentMethodLabel(a.method).toLowerCase()}
            </p>
            <TallyLine tally={tally} nameOf={nameOf} />
          </Link>
        );
      })}

      <section
        className="card rounded-3xl p-5"
        aria-labelledby="plan-title"
      >
        <h2 id="plan-title" className="font-semibold">
          Current plan
        </h2>
        {active ? (
          <>
            <p className="mt-1 text-sm text-muted">
              {formatPaise(active.totalPaise)} a month since{" "}
              {formatMonth(active.effectiveFrom)}, due on day {active.dueDay}.{" "}
              {paymentModeLabel(active.paymentMode)}
              {active.landlordPayerId
                ? ` (${nameOf(active.landlordPayerId)})`
                : ""}
              .
            </p>
            <div className="mt-3">
              <SharesTable
                lines={active.lines}
                nameOf={nameOf}
                roomName={roomName}
                meId={me.userId}
                caption="Current rent shares"
              />
            </div>
            <Link
              href={`/finance/rent/allocations/${active.id}`}
              className="mt-3 inline-flex min-h-11 items-center text-sm underline"
            >
              Who agreed, and when
            </Link>
          </>
        ) : (
          <p className="mt-1 text-sm text-muted">
            No rent plan yet. OOO doesn&apos;t assume any amount or split:
            someone proposes one, and it starts only when everyone agrees.
          </p>
        )}
      </section>

      <div className="grid grid-cols-2 gap-3">
        <Link
          href="/finance/rent/allocations/new"
          className={`${primaryButton} flex items-center justify-center text-center`}
        >
          {active ? "Propose a change" : "Propose a rent plan"}
        </Link>
        <Link href="/finance/rent/rooms" className={secondaryButton}>
          Rooms
          {rooms.filter((r) => !r.archived).length
            ? ` (${rooms.filter((r) => !r.archived).length})`
            : ""}
        </Link>
      </div>

      {thisMonth ? (
        <ChargeCard
          charge={thisMonth}
          meId={me.userId}
          today={today}
          nameOf={nameOf}
          heading={`This month · ${formatMonth(thisMonth.month)}`}
        />
      ) : active ? (
        <p className="text-sm text-muted">
          This month&apos;s rent appears here once the plan covers it (from{" "}
          {formatMonth(active.effectiveFrom)}).
        </p>
      ) : null}

      {earlier.length > 0 ? (
        <section className="flex flex-col gap-2" aria-labelledby="months-title">
          <h2 id="months-title" className="font-semibold">
            Earlier months
          </h2>
          <ul className="flex flex-col gap-2">
            {earlier.map((c) => {
              const s = rentChargeStatus({
                totalPaise: c.totalPaise,
                paidPaise: c.paidPaise,
                dueDate: c.dueDate,
                today,
              });
              return (
                <li key={c.id}>
                  <Link
                    href={`/finance/rent/charges/${c.month.slice(0, 7)}`}
                    className="flex min-h-14 items-center justify-between rounded-2xl bg-surface px-4"
                  >
                    <span>{formatMonth(c.month)}</span>
                    <span className="text-sm">
                      {formatPaise(c.totalPaise)} ·{" "}
                      {RENT_CHARGE_STATUS_LABELS[s.status]}
                      {s.overdue ? (
                        <span className="text-negative"> · overdue</span>
                      ) : null}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {past.length > 0 ? (
        <section
          className="flex flex-col gap-2"
          aria-labelledby="history-title"
        >
          <h2 id="history-title" className="font-semibold">
            Plan history
          </h2>
          <ul className="flex flex-col gap-2">
            {past.map((a) => (
              <li key={a.id}>
                <Link
                  href={`/finance/rent/allocations/${a.id}`}
                  className="flex min-h-14 items-center justify-between rounded-2xl bg-surface px-4 text-sm"
                >
                  <span>
                    {formatPaise(a.totalPaise)} from{" "}
                    {formatMonth(a.effectiveFrom)}
                  </span>
                  <span className="text-muted">
                    {a.status === "superseded"
                      ? `Replaced${a.effectiveTo ? ` after ${formatBusinessDate(a.effectiveTo)}` : ""}`
                      : a.proposal.status === "withdrawn"
                        ? "Withdrawn"
                        : a.proposal.status === "expired"
                          ? "Expired"
                          : "Not agreed"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <p className="text-xs text-muted">
        Reminders go out 3 days before and on the due day, only to people whose share isn&apos;t paid yet.
        Proof of payment can be attached on each month&apos;s page.
      </p>
    </>
  );
}

function ChargeCard({
  charge,
  meId,
  today,
  nameOf,
  heading,
}: {
  charge: Awaited<ReturnType<typeof rentCharges>>[number];
  meId: string;
  today: string;
  nameOf: (id: string) => string;
  heading: string;
}) {
  const s = rentChargeStatus({
    totalPaise: charge.totalPaise,
    paidPaise: charge.paidPaise,
    dueDate: charge.dueDate,
    today,
  });
  const myShare =
    charge.shares.find((x) => x.userId === meId)?.amountPaise ?? 0;
  const myLine =
    charge.paymentMode === "direct"
      ? `Your share ${formatPaise(myShare)}, paid ${formatPaise(paidBy(charge, meId))}.`
      : charge.landlordPayerId === meId
        ? "You pay the landlord; the others pay you back through the ledger."
        : `${nameOf(charge.landlordPayerId ?? "")} pays the landlord. Your share, ${formatPaise(myShare)}, goes on the ledger once they record it.`;
  return (
    <Link
      href={`/finance/rent/charges/${charge.month.slice(0, 7)}`}
      className="block card rounded-3xl p-5"
    >
      <p className="text-sm text-muted">{heading}</p>
      <p className="text-2xl font-semibold tabular-nums">
        {formatPaise(charge.totalPaise)}
      </p>
      <p className="text-sm">
        {RENT_CHARGE_STATUS_LABELS[s.status]} · due{" "}
        {formatBusinessDate(charge.dueDate)}
        {s.overdue ? (
          <span className="font-medium text-negative"> · overdue</span>
        ) : null}
      </p>
      <p className="mt-2 text-sm text-muted">{myLine}</p>
    </Link>
  );
}
