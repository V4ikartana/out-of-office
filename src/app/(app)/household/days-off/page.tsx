import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { BreakLines, dates } from "@/components/occasions/parts";
import { occasionLabel } from "@/domain/occasions";
import { formatMonth, formatWeekday, istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { birthdayInView, birthdays, holidays, planningOpen } from "@/server/occasions";
import { AddDays } from "./add-days";

export const metadata = { title: "Days off" };

export default function DaysOffPage({ searchParams }: PageProps<"/household/days-off">) {
  return (
    <>
      <PageHeader label={{ plain: "Days off", fun: "Officially Out of Office" }}>
        <p className="text-muted">Office holidays, festivals and birthdays. Anyone can add or change a day; the flat dresses up by itself.</p>
      </PageHeader>
      <Suspense fallback={<div className="h-96 shimmer rounded-3xl bg-surface-sunken" aria-label="Loading" />}>
        <Days searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Days({ searchParams }: { searchParams: PageProps<"/household/days-off">["searchParams"] }) {
  const [query, me] = await Promise.all([searchParams, requireMember()]);
  const today = istToday(new Date());
  const [all, born] = await Promise.all([holidays(me.householdId), birthdays(me.householdId)]);
  const coming = all.filter((h) => h.lastDay >= today);
  const months = [...new Set(coming.map((h) => h.firstDay.slice(0, 7)))];
  const saved = query.saved === "removed" ? "Removed." : query.saved === "added" ? "Added." : /^\d{1,2}$/.test(String(query.saved)) ? `${query.saved} days added.` : null;
  const soon = born
    .map((b) => ({ ...b, ...birthdayInView(b, today) }))
    .filter((b) => b.userId !== me.userId && b.away >= 0 && planningOpen(b.away))
    .sort((a, b) => a.away - b.away);
  return (
    <>
      {saved ? (
        <p role="status" className="rounded-2xl bg-accent-soft p-4 text-sm">
          {saved}
        </p>
      ) : null}
      {soon.length ? (
        <div className="room-list">
          {soon.map((b) => (
            <Link key={b.userId} href={`/household/birthdays/${b.userId}`}>
              <span className="room-list-title">{b.name}&apos;s birthday</span>
              <span className="room-list-hint">{b.away === 0 ? "Today" : `${formatWeekday(b.date)}. Plan it where they can't see`}</span>
            </Link>
          ))}
        </div>
      ) : null}
      {coming.length === 0 ? <p className="text-sm">No days off on the list yet. Paste your office&apos;s holiday list below and check it before saving.</p> : null}
      {months.map((m) => (
        <section key={m} aria-labelledby={`m-${m}`} className="flex flex-col gap-2">
          <h2 id={`m-${m}`} className="font-semibold">
            {formatMonth(`${m}-01`)}
          </h2>
          <ul className="flex flex-col gap-2">
            {coming
              .filter((h) => h.firstDay.startsWith(m))
              .map((h) => (
                <li key={h.id} className="card rounded-2xl p-4">
                  <Link href={`/household/days-off/${h.id}`} className="block text-lg font-semibold">
                    {h.name}
                  </Link>
                  <p className="text-sm text-muted">
                    {dates(h)} · {occasionLabel(h).plain}
                  </p>
                  <BreakLines h={h} all={all} today={today} />
                </li>
              ))}
          </ul>
        </section>
      ))}
      <AddDays today={today} open={coming.length === 0} />
      <Link href="/profile/birthday" className="min-h-11 content-center text-sm underline">
        Add your own birthday
      </Link>
    </>
  );
}
