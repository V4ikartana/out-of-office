import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import {
  formatPercentInput,
  paiseToInput,
  type RentScenarioInput,
} from "@/domain/finance";
import { istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { activeResidents, householdResidents } from "@/server/finance/queries";
import {
  earliestRentMonth,
  householdRooms,
  refreshRent,
  rentAllocations,
  rentCharges,
} from "@/server/finance/rent";
import { Loading } from "../../ui";
import { RentBuilder } from "./builder";

export const metadata = { title: "Propose a rent plan" };

export default function NewRentPlanPage() {
  return (
    <>
      <PageHeader
        label={{ plain: "Propose a rent plan", fun: "Restructuring proposal" }}
      >
        <p className="text-muted">
          Try up to three splits side by side, then propose one. Everyone has to
          agree before it starts.
        </p>
      </PageHeader>
      <Suspense fallback={<Loading tall />}>
        <NewRentPlan />
      </Suspense>
    </>
  );
}

async function NewRentPlan() {
  const me = await requireMember();
  await refreshRent(me.householdId);
  const [residents, rooms, allocations, charges] = await Promise.all([
    householdResidents(me.householdId),
    householdRooms(me.householdId),
    rentAllocations(me.householdId),
    rentCharges(me.householdId),
  ]);
  const people = activeResidents(residents).sort((a, b) =>
    a.userId < b.userId ? -1 : 1,
  );
  const currentMonth = istToday(new Date()).slice(0, 7);
  const active = allocations.find((a) => a.status === "active") ?? null;
  const liveRooms = rooms.filter((r) => !r.archived);

  // "Propose a change" starts from the current plan, so only the differences need typing.
  const initial: RentScenarioInput | null = active
    ? {
        total: paiseToInput(active.totalPaise),
        method: active.method,
        lines: people.map((p) => {
          const l = active.lines.find((x) => x.userId === p.userId);
          return {
            memberId: p.userId,
            roomId:
              l?.roomId && liveRooms.some((r) => r.id === l.roomId)
                ? l.roomId
                : "",
            amount: l ? paiseToInput(l.amountPaise) : "",
            percent: l?.bp != null ? formatPercentInput(l.bp) : "",
          };
        }),
      }
    : null;

  return (
    <RentBuilder
      formId={crypto.randomUUID()}
      meId={me.userId}
      people={people.map((p) => ({
        userId: p.userId,
        displayName: p.displayName,
      }))}
      rooms={liveRooms.map((r) => ({ id: r.id, name: r.name }))}
      initialScenario={initial}
      currentMonth={currentMonth}
      earliestMonth={earliestRentMonth(
        charges,
        currentMonth,
        active?.effectiveFrom ?? null,
      )}
    />
  );
}
