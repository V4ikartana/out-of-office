import { Fragment } from "react";
import { RoomList } from "@/components/flat/room-list";
import { PageHeader } from "@/components/shell/page";
import { ROOM_LISTS } from "@/domain/flat/lists";
import { JOKE_METRICS, NAV_LABELS } from "@/lib/copy";

export const metadata = { title: "Household" };

export default function HouseholdPage() {
  return (
    <>
      <PageHeader label={NAV_LABELS.household}>
        <p className="text-muted">
          Meals, groceries, guests, staff and the rest of the facilities team. Facilities management, minus the facilities budget.
        </p>
      </PageHeader>
      <RoomList label="Household" items={ROOM_LISTS.house} />
      <section aria-labelledby="joke-metrics" className="joke paper flex flex-col gap-2 p-5">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id="joke-metrics" className="font-semibold">
            {JOKE_METRICS.title}
          </h2>
          <span className="text-sm font-semibold">Joke</span>
        </div>
        <p className="text-sm">{JOKE_METRICS.label}</p>
        <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-sm">
          {JOKE_METRICS.rows.map(([k, v]) => (
            <Fragment key={k}>
              <dt>{k}</dt>
              <dd className="text-right font-semibold">{v}</dd>
            </Fragment>
          ))}
        </dl>
      </section>
    </>
  );
}
