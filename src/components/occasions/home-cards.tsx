import Link from "next/link";
import { isWeekend, nextBirthday, occasionLabel, officeLine, windowFor } from "@/domain/occasions";
import { formatWeekday, istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { activeResidents, householdResidents } from "@/server/finance/queries";
import { birthdayInView, birthdaySpace, birthdays, holidayPeople, holidays, planningOpen } from "@/server/occasions";
import { AnswerButtons, BreakLines, Wish, dates } from "./parts";

/** Home's cards for a birthday, and for the day off or festival within a week (D-087). Never stops Home loading. */
export async function OccasionCards() {
  const me = await requireMember();
  const cards = await load(me.householdId, me.userId).catch((e) => {
    console.error("occasions: home cards", e);
    return null;
  });
  if (!cards) return null;
  const { today, all, days, born, residents } = cards;
  const nameOf = (id: string) => residents.find((r) => r.userId === id)?.displayName ?? "A former resident";
  return (
    <>
      {born.map(({ b, date, away, space }) =>
        b.userId === me.userId ? (
          <section key={b.userId} aria-labelledby="my-birthday" className="card flex flex-col gap-3 rounded-3xl p-5">
            <h2 id="my-birthday" className="text-xl font-bold tracking-tight">
              Happy birthday
            </h2>
            {space?.plan ? (
              <p>
                <span className="font-semibold">{space.plan.what}</span>
                {space.plan.time || space.plan.place ? <span className="text-muted"> · {[space.plan.time, space.plan.place].filter(Boolean).join(", ")}</span> : null}
              </p>
            ) : null}
            {space?.notes.map((n) => (
              <blockquote key={n.authorId} className="paper p-4 text-sm">
                <p className="break-words whitespace-pre-wrap">{n.body}</p>
                <footer className="mt-1 font-semibold">{nameOf(n.authorId)}</footer>
              </blockquote>
            ))}
            {space?.plan || space?.notes.length ? null : <p className="text-sm">No meetings. Doctor&apos;s orders. The doctor is us.</p>}
            <Link href={`/household/birthdays/${b.userId}`} className="min-h-11 content-center text-sm font-semibold underline">
              Your birthday page
            </Link>
          </section>
        ) : (
          <Link key={b.userId} href={`/household/birthdays/${b.userId}`} className="card press flex flex-col gap-1 rounded-3xl p-5">
            <h2 className="text-lg font-semibold">{away === 0 ? `It's ${b.name}'s birthday` : `${b.name}'s birthday is on ${formatWeekday(date)}`}</h2>
            <p className="text-sm text-muted">{away === 0 ? "See the plan, or leave a note." : "Plan it here. They can't see this."}</p>
          </Link>
        ),
      )}
      {days.map(({ h, when, people }) => {
        const label = occasionLabel(h);
        const mine = people.answers.find((a) => a.userId === me.userId)?.answer ?? null;
        return (
          <section key={h.id} aria-labelledby={`day-${h.id}`} className="card flex flex-col gap-3 rounded-3xl p-5">
            <div>
              <p className="text-sm text-muted">
                <span className="fun-only">{label.fun}</span>
                <span className="plain-only">{label.plain}</span>
              </p>
              <h2 id={`day-${h.id}`} className="text-xl font-bold tracking-tight">
                {h.name}
              </h2>
              <p className="text-sm">
                {when === "today" ? (officeLine(h, today) ?? (h.officeClosed || isWeekend(today) ? "Today." : "Today. The office is open.")) : `${dates(h)}.`}
              </p>
            </div>
            <BreakLines h={h} all={all} today={today} />
            {when === "today" ? <Wish h={h} wishes={people.wishes} me={me.userId} nameOf={nameOf} /> : null}
            <AnswerButtons holidayId={h.id} mine={mine} />
            <Link href={`/household/days-off/${h.id}`} className="min-h-11 content-center text-sm font-semibold underline">
              Who&apos;s in, and ideas
            </Link>
          </section>
        );
      })}
    </>
  );
}

async function load(householdId: string, me: string) {
  const [all, bs, residents] = await Promise.all([holidays(householdId), birthdays(householdId), householdResidents(householdId)]);
  const today = istToday(new Date());
  const near = all.flatMap((h) => {
    const when = windowFor(h, today);
    return when ? [{ h, when }] : [];
  });
  const born = bs
    .map((b) => ({ b, date: nextBirthday(b.month, b.day, today), away: birthdayInView(b, today).away }))
    // Their own card appears only on the day; the others' while planning is open.
    .filter((x) => (x.b.userId === me ? x.date === today : x.away >= 0 && planningOpen(x.away)));
  return {
    today,
    all,
    residents: activeResidents(residents),
    days: await Promise.all(near.slice(0, 2).map(async (n) => ({ ...n, people: await holidayPeople(n.h.id) }))),
    born: await Promise.all(born.map(async (x) => ({ ...x, space: x.b.userId === me ? await birthdaySpace(householdId, me, x.date) : null }))),
  };
}
