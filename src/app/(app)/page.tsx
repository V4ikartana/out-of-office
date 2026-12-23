import Link from "next/link";
import { Suspense } from "react";
import { RollingText } from "@/components/flat/rolling-text";
import { SetLights } from "@/components/flat/lights";
import { AwayCards } from "@/components/away/cards";
import { OccasionCards } from "@/components/occasions/home-cards";
import { FeatureBackdrop, FilmPoster } from "@/components/movies/film-art";
import { ROOMS, WORLD, lightsLine, type RoomKey } from "@/domain/flat";
import { categoryLabel, formatPaise } from "@/domain/finance";
import { formatWhen, guestDisplayStatus } from "@/domain/guests";
import { FUN_COPY, HOME_COPY, NAV_LABELS, PAGE_LABELS, type Label } from "@/lib/copy";
import { addDays, addMonths, formatIstDateTime, istToday } from "@/lib/dates";
import { flags } from "@/lib/flags";
import { pollState } from "@/domain/polls";
import { requireMember } from "@/server/auth";
import { budgetVsActual } from "@/server/finance/budgets";
import { monthlyDigest } from "@/server/finance/bills";
import { householdBalances } from "@/server/finance/queries";
import { flatFacts, nextMeals, urgentRepairs } from "@/server/flat";
import { guestNotices } from "@/server/household/guests";
import { calendarEvents } from "@/server/household/meals";
import { householdMovies, householdPolls } from "@/server/household/polls";
import { unreadCount } from "@/server/notifications";
import { todaysWords } from "@/server/occasions";

export const metadata = { title: "After Hours" };

/**
 * Home is the flat (D-085). The drawing itself lives in the layout (`FlatStage`); this page lays the greeting
 * and the rooms' real links over it, then says everything again in words underneath. Personal data streams in.
 */
export default function Home() {
  return (
    <>
      <Suspense fallback={null}>
        <UrgentRepairs />
      </Suspense>
      <div className="flat-home on-sky">
        <div className="flat-hello">
          <Suspense
            fallback={
              <h1>
                <span className="fun-only">{PAGE_LABELS.home.fun}</span>
                <span className="plain-only">{PAGE_LABELS.home.plain}</span>
              </h1>
            }
          >
            <Greeting />
          </Suspense>
          {/* FSD-CARE-01-AC2: emergency numbers are one tap from Home, the call is the second. */}
          <Link href="/household/emergency" className="flat-sos">
            Emergency numbers
          </Link>
        </div>
        <Suspense fallback={<RoomLinks />}>
          <LiveRooms />
        </Suspense>
      </div>
      <div className="flat-below">
        <Suspense fallback={null}>
          <OccasionCards />
        </Suspense>
        <Suspense fallback={null}>
          <AwayCards />
        </Suspense>
        <Suspense fallback={null}>
          <WaitingForYou />
        </Suspense>
        <Suspense fallback={<Skeleton h="h-24" />}>
          <MyBalance />
        </Suspense>
        <Suspense fallback={<Skeleton h="h-40" />}>
          <MonthsSpend />
        </Suspense>
        <Suspense fallback={<Skeleton h="h-40" />}>
          <NextFilm />
        </Suspense>
        <Suspense fallback={<Skeleton h="h-40" />}>
          <Dishes />
        </Suspense>
        <Suspense fallback={null}>
          <InboxAndGuests />
        </Suspense>
        <div className="joke text-sm text-muted">
          <p>{HOME_COPY.subline}</p>
          <p>{HOME_COPY.footer}</p>
        </div>
      </div>
    </>
  );
}

const LINKS: { room: RoomKey; href: string; label: Label }[] = [
  { room: "money", href: "/finance", label: PAGE_LABELS.finance },
  { room: "downtime", href: "/household/movies", label: PAGE_LABELS.movies },
  { room: "food", href: "/household/meals", label: PAGE_LABELS.meals },
  { room: "house", href: "/household", label: NAV_LABELS.household },
  { room: "intern", href: "/intern", label: PAGE_LABELS.intern },
];

function RoomLinks({ facts, lit = [] }: { facts?: Record<RoomKey, string>; lit?: RoomKey[] }) {
  const pct = (n: number, of: number) => `${(n * 100) / of}%`;
  const tall = WORLD.ground - WORLD.top;
  return (
    <nav aria-label="Rooms">
      {LINKS.filter((l) => l.room !== "downtime" || flags.movies()).map(({ room, href, label }) => {
        const r = ROOMS[room];
        return (
          <Link
            key={room}
            href={href}
            className="flat-door"
            data-room={room}
            style={{ left: pct(r.x, WORLD.w), top: pct(r.y - WORLD.top, tall), width: pct(r.w, WORLD.w), height: pct(r.floor - r.y, tall) }}
          >
            <span className="flat-sign">
              <span className="fun-only">{label.fun ?? label.plain}</span>
              <span className="plain-only">{label.plain}</span>
            </span>
            {facts ? <span className="flat-fact">{facts[room]}</span> : null}
            {lit.includes(room) ? <span className="sr-only">Light on: something here needs you.</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}

async function LiveRooms() {
  const { facts, lit } = await flatFacts(await requireMember());
  return (
    <>
      <SetLights rooms={lit} />
      <RoomLinks facts={facts} lit={lit} />
    </>
  );
}

function Skeleton({ h }: { h: string }) {
  return <div className={`${h} shimmer rounded-2xl`} aria-label="Loading" />;
}

function istHour(now: Date): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }).format(now));
}

async function Greeting() {
  const me = await requireMember();
  const now = new Date();
  const h = istHour(now);
  const part = h < 5 ? "Still up" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  const special = await todaysWords(me.householdId, me.userId);
  return (
    <div>
      <h1>
        <span className="block">{special?.greeting ?? part},</span>
        <span className="block truncate">{me.displayName}</span>
      </h1>
      {special ? (
        <p>{special.line}</p>
      ) : (
        <Suspense fallback={null}>
          <Lights />
        </Suspense>
      )}
    </div>
  );
}

async function Lights() {
  const { lit } = await flatFacts(await requireMember());
  return <p>{lightsLine(lit.length)}</p>;
}

/** Direct links to what the lights mean. Only what waits on you: nobody else's answers are counted here. */
async function WaitingForYou() {
  const { waiting } = await flatFacts(await requireMember());
  if (!waiting.length)
    return (
      <Link href="/household/decisions" className="block">
        <p className="font-semibold">{FUN_COPY.noApprovals.title}</p>
        <p className="joke text-sm text-muted">{FUN_COPY.noApprovals.joke}</p>
      </Link>
    );
  return (
    <section aria-labelledby="waiting-title">
      <h2 id="waiting-title" className="mb-1 text-xl font-bold tracking-tight">
        Waiting for you
      </h2>
      <div className="room-list">
        {waiting.map((w) => (
          <Link key={w.href + w.title} href={w.href}>
            <span className="room-list-title">{w.title}</span>
            <span className="room-list-hint">{w.why}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

async function MyBalance() {
  const me = await requireMember();
  const { balances } = await householdBalances(me.householdId);
  const b = balances.get(me.userId) ?? 0;
  return (
    <Link href="/finance" className="block">
      <h2 className="text-sm font-normal text-muted">Your balance</h2>
      <p className={`font-display text-3xl font-bold tracking-tight ${b > 0 ? "text-positive" : b < 0 ? "text-negative" : "text-accent-text"}`}>
        <RollingText id={`home:${me.userId}`} text={b > 0 ? `You're owed ${formatPaise(b)}` : b < 0 ? `You owe ${formatPaise(-b)}` : FUN_COPY.balanceSquare.title} />
      </p>
      <p className="joke mt-1 text-sm text-muted">{b === 0 ? FUN_COPY.balanceSquare.joke : b < 0 ? FUN_COPY.balanceOwe : FUN_COPY.balanceOwed}</p>
      {b !== 0 ? <p className="mt-2 text-sm font-semibold text-accent-text">See who to settle with →</p> : null}
    </Link>
  );
}

/** This month's household spend against last month and the budgets, from posted shared expenses. */
async function MonthsSpend() {
  const me = await requireMember();
  const today = istToday(new Date());
  const month = today.slice(0, 7);
  const last = addMonths(month, -1);
  const [now, before, budgets] = await Promise.all([
    monthlyDigest(me.householdId, `${month}-01`),
    monthlyDigest(me.householdId, `${last}-01`),
    budgetVsActual(me.householdId, `${month}-01`),
  ]);
  const budgetTotal = budgets.reduce((n, b) => n + (b.budgetPaise ?? 0), 0);
  const change = before.spentPaise > 0 ? Math.round(((now.spentPaise - before.spentPaise) * 100) / before.spentPaise) : null;
  const top = now.byCategory.slice(0, 3);
  const others = now.byCategory.slice(3).reduce((n, c) => n + c.paise, 0);
  return (
    <Link href="/finance" className="paper block p-5">
      <h2 className="text-sm font-normal">{FUN_COPY.spendSubtitle}</h2>
      <div className="flex items-end justify-between gap-2">
        <p className="text-3xl font-bold tabular-nums">{formatPaise(now.spentPaise)}</p>
        {change !== null ? (
          <p className="text-right text-sm">
            <span className="font-semibold">
              {change <= 0 ? "↓" : "↑"} {Math.abs(change)}%
            </span>
            <span className="block">vs. last month so far</span>
          </p>
        ) : null}
      </div>
      {budgetTotal > 0 ? (
        <div className="mt-3">
          <div
            className="h-2 overflow-hidden rounded-full bg-black/15"
            role="img"
            aria-label={`${Math.min(999, Math.floor((now.spentPaise * 100) / budgetTotal))}% of this month's budgets`}
          >
            <div className="grow-x h-full rounded-full bg-[#3c7a00]" style={{ width: `${Math.min(100, (now.spentPaise * 100) / budgetTotal)}%` }} />
          </div>
          <p className="mt-1 text-sm">of {formatPaise(budgetTotal)} budgeted</p>
        </div>
      ) : null}
      {top.length ? (
        <ul className="paper-lines mt-3 text-sm">
          {top.map((c) => (
            <li key={c.category} className="flex justify-between gap-2">
              <span>{categoryLabel(c.category)}</span>
              <span className="tabular-nums">{formatPaise(c.paise)}</span>
            </li>
          ))}
          {others ? (
            <li className="flex justify-between gap-2">
              <span>Others</span>
              <span className="tabular-nums">{formatPaise(others)}</span>
            </li>
          ) : null}
        </ul>
      ) : (
        <p className="mt-2 text-sm">No shared spending yet this month.<span className="joke"> Suspiciously frugal.</span></p>
      )}
    </Link>
  );
}

/** The next confirmed movie night, else an open movie poll, else an invitation to plan one. */
async function NextFilm() {
  if (!flags.movies()) return null;
  const me = await requireMember();
  const now = new Date();
  const today = istToday(now);
  const [polls, movies] = await Promise.all([householdPolls(me.householdId), householdMovies(me.householdId, me.userId)]);
  const nights = polls.filter((p) => p.movieIds !== null); // movie-night polls carry their films
  const confirmed = nights.filter((p) => p.eventId && p.nightAt && new Date(p.nightAt) > now).sort((a, b) => (a.nightAt! < b.nightAt! ? -1 : 1))[0];
  let event: { title: string; startsAt: string; location: string | null } | null = null;
  let film: (typeof movies)[number] | undefined;
  if (confirmed) {
    const { social } = await calendarEvents(me.householdId, { from: today, to: addDays(today, 60) }, { meals: false });
    const e = social.find((x) => x.id === confirmed.eventId);
    if (e) event = { title: e.title, startsAt: e.startsAt, location: e.location };
    if (e) film = movies.find((m) => confirmed.movieIds!.includes(m.id) && `Movie night: ${m.title}` === e.title);
  }
  const voting = nights.find((p) => pollState(p, now) === "open");
  const candidates = voting ? (voting.movieIds ?? []).map((id) => movies.find((m) => m.id === id)).filter((m) => !!m).slice(0, 4) : [];
  return (
    <Link href="/household/movies" className="on-sky relative isolate flex min-h-44 flex-col justify-end gap-1 overflow-hidden rounded-2xl bg-[#3a1f39] p-5 text-ink">
      {film ? <FeatureBackdrop film={film} /> : null}
      <h2 className="text-sm font-normal">
        <span className="fun-only">{PAGE_LABELS.movies.fun}</span>
        <span className="plain-only">{PAGE_LABELS.movies.plain}</span>
      </h2>
      {event ? (
        <>
          <p className="font-display text-2xl leading-tight font-bold">{event.title.replace(/^Movie night:\s*/i, "")}</p>
          <p className="relative text-sm">{formatIstDateTime(event.startsAt)}</p>
          {event.location ? <p className="relative text-sm">{event.location}</p> : null}
        </>
      ) : voting ? (
        <>
          <p className="font-display text-2xl leading-tight font-bold">{voting.question}</p>
          {candidates.length ? (
            <ul className="relative flex gap-2">
              {candidates.map((m) => (
                <li key={m!.id} className="w-14">
                  <FilmPoster film={m!} className="rounded-lg" />
                </li>
              ))}
            </ul>
          ) : null}
          <p className="relative text-sm">Voting is open until {formatIstDateTime(voting.deadline)}</p>
        </>
      ) : (
        <p className="relative text-sm">No movie night planned.<span className="joke"> Motion to watch something?</span></p>
      )}
    </Link>
  );
}

/** The next three meals, each with its own dish. Only what's actually planned. */
async function Dishes() {
  const me = await requireMember();
  const meals = await nextMeals(me.householdId, me.userId);
  return (
    <Link href="/household/meals" className="block">
      <h2 className="text-xl font-bold tracking-tight">
        <span className="fun-only">{PAGE_LABELS.meals.fun}</span>
        <span className="plain-only">{PAGE_LABELS.meals.plain}</span>
      </h2>
      {meals.some((m) => m.dish) ? null : <p className="text-sm text-muted">{FUN_COPY.foodEmpty}</p>}
      <ul className="mt-2 divide-y divide-line">
        {meals.map((m, i) => (
          <li key={m.date + m.meal} className="flex justify-between gap-4 py-2.5">
            <span className={i === 0 ? "font-semibold text-accent-text" : ""}>
              {m.label}
              {m.day === "Tomorrow" ? <span className="font-normal text-muted"> tomorrow</span> : null}
            </span>
            <span className="min-w-0 text-right break-words">{m.dish ?? <span className="text-muted">{m.cancelled ? "Called off" : "Not planned"}</span>}</span>
          </li>
        ))}
      </ul>
    </Link>
  );
}

async function InboxAndGuests() {
  const me = await requireMember();
  const [unread, notices] = await Promise.all([unreadCount(me.householdId), guestNotices(me.householdId)]);
  const now = new Date();
  const upcoming = notices.filter((n) => {
    const s = guestDisplayStatus(n, now);
    return (s === "scheduled" || s === "updated") && new Date(n.arrivalAt).getTime() < now.getTime() + 7 * 86_400_000;
  });
  return (
    <div className="room-list">
      <Link href="/inbox">
        <span className="room-list-title">{unread === 0 ? FUN_COPY.inboxZero.title : unread === 1 ? "1 new in your inbox" : `${unread} new in your inbox`}</span>
        <span className="joke room-list-hint">{unread === 0 ? FUN_COPY.inboxZero.joke : FUN_COPY.inboxSome}</span>
      </Link>
      {upcoming.length ? (
        <Link href="/household/guests">
          <span className="room-list-title">Guests this week</span>
          {upcoming.slice(0, 3).map((n) => (
            <span key={n.id} className="room-list-hint">
              {n.guestCount === 1 ? "1 guest" : `${n.guestCount} guests`} · {formatWhen(n.arrivalAt)}
            </span>
          ))}
        </Link>
      ) : null}
    </div>
  );
}

/** Plain text only: no humour on urgent things. A fixed height keeps the flat's links lined up with the drawing. */
async function UrgentRepairs() {
  const me = await requireMember();
  const urgent = await urgentRepairs(me.householdId);
  if (!urgent.length) return null;
  return (
    <section className="flat-urgent" aria-label={urgent.length === 1 ? "Urgent repair" : `${urgent.length} urgent repairs`}>
      <Link href={`/household/issues/${urgent[0].id}`} className="truncate">
        <strong>{urgent.length === 1 ? "Urgent repair" : `${urgent.length} urgent repairs`}:</strong> <span className="underline">{urgent[0].title}</span>
      </Link>
      <Link href="/household/emergency" className="font-semibold">
        Emergency numbers →
      </Link>
    </section>
  );
}
