import Link from "next/link";
import { awayWords, covers, nextMeal, onHome, type Away } from "@/domain/away";
import { requireMember } from "@/server/auth";
import { awayPeriods } from "@/server/away";
import { activeResidents, householdResidents } from "@/server/finance/queries";
import { BackButton } from "./form";

/** Everyone who is away or will be, with names. A problem here never stops the page it sits on. */
async function load() {
  const me = await requireMember();
  const now = nextMeal(new Date());
  try {
    const [all, everyone] = await Promise.all([awayPeriods(me.householdId), householdResidents(me.householdId)]);
    const names = new Map(activeResidents(everyone).map((r) => [r.userId, r.displayName]));
    // Someone who has moved out isn't "away".
    return { me: me.userId, now, all: all.filter((a) => names.has(a.userId)), name: (a: Away) => names.get(a.userId) ?? "A resident" };
  } catch (e) {
    console.error("away: cards", e);
    return null;
  }
}

/** Home: away now, or leaving within three days (D-089). */
export async function AwayCards() {
  const l = await load();
  const near = l?.all.filter((a) => onHome(a, l.now)) ?? [];
  if (!l || !near.length) return null;
  const mine = near.find((a) => a.userId === l.me);
  const others = near.filter((a) => a.userId !== l.me);
  return (
    <section aria-labelledby="away-title" className="card flex flex-col gap-3 rounded-3xl p-5">
      <h2 id="away-title" className="text-lg font-semibold">
        <span className="fun-only">Out of office</span>
        <span className="plain-only">Away</span>
      </h2>
      {mine ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p>You&apos;re {awayWords(mine, l.now)}.</p>
          {covers(mine, l.now) ? <BackButton id={mine.id} away /> : null}
        </div>
      ) : null}
      {others.map((a) => (
        <p key={a.id}>
          {l.name(a)} is {awayWords(a, l.now)}.
        </p>
      ))}
      <Link href="/household/away" className="min-h-11 content-center text-sm font-semibold underline">
        Who&apos;s away
      </Link>
    </section>
  );
}

/** One quiet line per person beside a form that picks a date. Nothing when everyone is home. */
export async function WhoIsAway() {
  const l = await load();
  if (!l?.all.length) return null;
  return (
    <aside aria-label="Who's away" className="rounded-2xl bg-surface-sunken p-4 text-sm">
      <ul className="flex flex-col gap-1">
        {l.all.slice(0, 6).map((a) => (
          <li key={a.id}>
            {a.userId === l.me ? "You're" : `${l.name(a)} is`} {awayWords(a, l.now)}.
          </li>
        ))}
      </ul>
    </aside>
  );
}
