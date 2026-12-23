import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AnswerButtons, AnswerList, BreakLines, Ideas, Wish, dates } from "@/components/occasions/parts";
import { PageHeader } from "@/components/shell/page";
import { covers, occasionLabel, officeLine } from "@/domain/occasions";
import { safeLook } from "@/domain/occasions/looks";
import { istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { householdResidents } from "@/server/finance/queries";
import { holidayPeople, holidays } from "@/server/occasions";
import { EditDay } from "./edit-day";

export const metadata = { title: "Day off" };

export default function DayOffPage({ params }: PageProps<"/household/days-off/[id]">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader label={{ plain: "Day off" }} />
          <div className="h-96 shimmer rounded-3xl bg-surface-sunken" aria-label="Loading" />
        </>
      }
    >
      <Day params={params} />
    </Suspense>
  );
}

async function Day({ params }: { params: PageProps<"/household/days-off/[id]">["params"] }) {
  const [{ id }, me] = await Promise.all([params, requireMember()]);
  const today = istToday(new Date());
  const all = await holidays(me.householdId);
  const h = all.find((x) => x.id === id);
  if (!h) notFound();
  const [people, residents] = await Promise.all([holidayPeople(h.id), householdResidents(me.householdId)]);
  const nameOf = (uid: string) => residents.find((r) => r.userId === uid)?.displayName ?? "A former resident";
  const open = h.lastDay >= today;
  const label = occasionLabel(h);
  const look = safeLook(h.look, h.officeClosed);
  return (
    <>
      <PageHeader label={{ plain: h.name, fun: label.fun }}>
        <p>
          {dates(h)}
          {covers(h, today) ? `. ${officeLine(h, today) ?? "Today."}` : ""}
        </p>
        <BreakLines h={h} all={all} today={today} />
      </PageHeader>
      {covers(h, today) ? <Wish h={h} wishes={people.wishes} me={me.userId} nameOf={nameOf} /> : null}
      <section aria-labelledby="whos-in" className="card flex flex-col gap-3 rounded-3xl p-5">
        <h2 id="whos-in" className="text-lg font-semibold">
          Who&apos;s in
        </h2>
        {open ? (
          <>
            <p className="text-sm text-muted">Everyone in the flat can see answers. Change or clear yours any time; no reasons needed.</p>
            <AnswerButtons holidayId={h.id} mine={people.answers.find((a) => a.userId === me.userId)?.answer ?? null} />
          </>
        ) : null}
        <AnswerList answers={people.answers} me={me.userId} nameOf={nameOf} />
      </section>
      <Ideas scope={{ holiday: h.id }} ideas={people.ideas} me={me.userId} nameOf={nameOf} open={open} calendar={h.firstDay > today ? h.firstDay : today} />
      {open ? <EditDay key={JSON.stringify(h)} id={h.id} day={{ name: h.name, firstDay: h.firstDay, lastDay: h.lastDay, look, officeClosed: h.officeClosed }} /> : null}
      <Link href="/household/days-off" className="min-h-11 content-center text-sm underline">
        All days off
      </Link>
    </>
  );
}
