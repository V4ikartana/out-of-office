import Link from "next/link";
import { Suspense } from "react";
import { WhoIsAway } from "@/components/away/cards";
import { PageHeader } from "@/components/shell/page";
import {
  SOURCE_LABELS,
  agenda,
  groupByDate,
  weekGrid,
  weekStart,
  type CalendarEvent,
} from "@/domain/calendar";
import { addDays, formatWeekday, isIsoDate, istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { calendarEvents } from "@/server/household/meals";
import { cancelEvent } from "./actions";
import { EventForm, type EventDefaults } from "./event-form";

export const metadata = { title: "Calendar" };

const SAVED: Record<string, string> = {
  added: "Event added.",
  edited: "Event updated.",
  cancelled: "Event cancelled.",
};

const istTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "numeric",
  minute: "2-digit",
});
const istHm = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const istDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" });

export default function CalendarPage({
  searchParams,
}: PageProps<"/household/calendar">) {
  return (
    <>
      <PageHeader
        label={{ plain: "Calendar", fun: "Shared availability matrix" }}
      >
        <p className="text-muted">
          Household things only: rent, decisions, move-in tasks, social plans
          and, if you like, meals. It never reads your own calendar and never
          shows where anyone is.
        </p>
      </PageHeader>
      <Suspense
        fallback={
          <div
            className="h-96 shimmer rounded-3xl bg-surface-sunken"
            aria-label="Loading"
          />
        }
      >
        <Agenda searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Agenda({
  searchParams,
}: {
  searchParams: PageProps<"/household/calendar">["searchParams"];
}) {
  const [query, me] = await Promise.all([searchParams, requireMember()]);
  const today = istToday(new Date());
  const week = query.view === "week";
  const monday = weekStart(typeof query.week === "string" && isIsoDate(query.week) ? query.week : today);
  const range = week ? { from: monday, to: addDays(monday, 6) } : { from: today, to: addDays(today, 90) };
  const showMeals = query.meals === "1";
  const { events, social } = await calendarEvents(me.householdId, range, {
    meals: showMeals,
  });
  const link = (over: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const merged = { view: week ? "week" : null, week: week ? monday : null, meals: showMeals ? "1" : null, ...over };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const q = p.toString();
    return q ? `/household/calendar?${q}` : "/household/calendar";
  };
  const days = groupByDate(agenda(events, range));
  const saved =
    typeof query.saved === "string" ? SAVED[query.saved] : undefined;
  const editing =
    typeof query.edit === "string"
      ? social.find((e) => e.id === query.edit)
      : undefined;
  const defaults: EventDefaults = editing
    ? {
        id: editing.id,
        title: editing.title,
        date: istDate.format(new Date(editing.startsAt)),
        allDay: editing.allDay,
        startTime: editing.allDay
          ? ""
          : istHm.format(new Date(editing.startsAt)),
        endTime: editing.endsAt ? istHm.format(new Date(editing.endsAt)) : "",
        location: editing.location ?? "",
        description: editing.description ?? "",
      }
    : {
        id: "",
        // An idea for a day off can arrive here filled in (D-087). Nothing is saved until the form is sent.
        title: typeof query.title === "string" ? query.title.slice(0, 80) : "",
        date: typeof query.new === "string" && isIsoDate(query.new) && query.new >= today ? query.new : today,
        allDay: false,
        startTime: "19:00",
        endTime: "",
        location: "",
        description: "",
      };

  return (
    <>
      {saved ? (
        <p role="status" className="rounded-2xl bg-accent-soft p-4 text-sm">
          {saved}
        </p>
      ) : null}
      {query.error ? (
        <p role="alert" className="rounded-2xl bg-warning-soft p-4 text-sm">
          That didn&apos;t work. Nothing changed; please try again.
        </p>
      ) : null}
      <WhoIsAway />
      <EventForm
        key={defaults.id || `new:${defaults.title}`}
        defaults={defaults}
        today={today}
        open={!!editing || typeof query.new === "string"}
      />
      <nav
        aria-label="Calendar options"
        className="flex flex-wrap items-center justify-between gap-2 text-sm"
      >
        <span className="flex gap-1 rounded-full border border-line p-1" role="group" aria-label="View">
          <Link href={link({ view: null, week: null })} aria-current={!week} className={`min-h-9 content-center rounded-full px-3 ${!week ? "bg-accent text-accent-ink font-semibold" : ""}`}>
            Agenda
          </Link>
          <Link href={link({ view: "week", week: monday })} aria-current={week} className={`min-h-9 content-center rounded-full px-3 ${week ? "bg-accent text-accent-ink font-semibold" : ""}`}>
            Week
          </Link>
        </span>
        <Link href={link({ meals: showMeals ? null : "1" })} className="min-h-11 content-center underline">
          {showMeals ? "Hide meals" : "Show meals"}
        </Link>
        <a
          href="/api/calendar/ics"
          className="min-h-11 content-center underline"
        >
          Download for your calendar app (.ics)
        </a>
      </nav>
      {week ? (
        <section aria-label="Week" className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <Link href={link({ week: addDays(monday, -7) })} className="min-h-11 content-center px-2" aria-label="Previous week">
              ←
            </Link>
            <span className="font-semibold">Week of {formatWeekday(monday)}</span>
            <Link href={link({ week: addDays(monday, 7) })} className="min-h-11 content-center px-2" aria-label="Next week">
              →
            </Link>
          </div>
          <ol className="grid grid-cols-1 gap-2 sm:grid-cols-7">
            {weekGrid(monday, events).map((d) => (
              <li key={d.date} className={`card flex min-h-20 flex-col gap-1 rounded-2xl p-3 ${d.date === today ? "border-accent" : ""}`}>
                <span className={`text-xs font-semibold ${d.date === today ? "text-accent-text" : "text-muted"}`}>
                  {d.date === today ? "Today · " : ""}
                  {formatWeekday(d.date)}
                </span>
                {d.events.length ? (
                  <ul className="flex flex-col gap-1">
                    {d.events.map((e) => (
                      <li key={e.uid} className={`rounded-lg bg-surface-sunken px-2 py-1 text-xs ${e.cancelled ? "line-through text-muted" : ""}`}>
                        <span className="text-muted">{e.allDay ? "All day" : istTime.format(new Date(e.start))} · </span>
                        {e.href ? (
                          <Link href={e.href} className="underline">
                            {e.title}
                          </Link>
                        ) : (
                          e.title
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <span className="text-xs text-muted">Free</span>
                )}
              </li>
            ))}
          </ol>
        </section>
      ) : null}
      {!week && days.length === 0 ? (
        <p className="text-sm text-muted">
          Nothing in the next 90 days. Enjoy the quiet.
        </p>
      ) : null}
      {(week ? [] : days).map((d) => (
        <section
          key={d.date}
          aria-labelledby={`cal-${d.date}`}
          className="flex flex-col gap-2"
        >
          <h2 id={`cal-${d.date}`} className="font-semibold">
            {d.date === today
              ? `Today · ${formatWeekday(d.date)}`
              : formatWeekday(d.date)}
          </h2>
          <ul className="flex flex-col gap-2">
            {d.events.map((e) => (
              <EventRow key={e.uid} event={e} />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

function EventRow({ event }: { event: CalendarEvent }) {
  const time = event.allDay
    ? "All day"
    : `${istTime.format(new Date(event.start))}${event.end ? `–${istTime.format(new Date(event.end))}` : ""}`;
  const socialId =
    event.source === "social" ? event.uid.slice("social:".length) : null;
  return (
    <li className="flex flex-col gap-1 rounded-2xl bg-surface p-3">
      <span className="text-xs text-muted">
        {SOURCE_LABELS[event.source]} · {event.cancelled ? "Cancelled · " : ""}
        {time}
        {event.location ? ` · ${event.location}` : ""}
      </span>
      {event.href && !socialId ? (
        <Link href={event.href} className="font-medium underline">
          {event.title}
        </Link>
      ) : (
        <span className="font-medium">{event.title}</span>
      )}
      {event.description ? (
        <span className="text-sm text-muted">{event.description}</span>
      ) : null}
      {socialId ? (
        <span className="flex gap-4 text-sm">
          <Link
            href={`/household/calendar?edit=${socialId}`}
            className="min-h-11 content-center underline"
          >
            Edit
          </Link>
          <form action={cancelEvent}>
            <input type="hidden" name="id" value={socialId} />
            <button type="submit" className="min-h-11 text-muted underline">
              Cancel event
            </button>
          </form>
        </span>
      ) : null}
    </li>
  );
}
