import Link from "next/link";
import { Plates } from "@/components/flat/plates";
import { RoomList } from "@/components/flat/room-list";
import { ROOM_LISTS } from "@/domain/flat/lists";
import { Suspense } from "react";
import { HeroHeader } from "@/components/shell/page";
import { PAGE_LABELS } from "@/lib/copy";
import {
  MEALS,
  isPastCutoff,
  leftoverState,
  mealCutoff,
  servings,
  weekDates,
  weekStart,
} from "@/domain/meals";
import {
  addDays,
  formatIstDateTime,
  formatWeekday as formatDay,
  isIsoDate,
  istToday,
} from "@/lib/dates";
import { cookAwayDates } from "@/domain/staff";
import { covers } from "@/domain/away";
import { awayPeriods } from "@/server/away";
import { requireMember } from "@/server/auth";
import { nextMeals } from "@/server/flat";
import { cookAbsences } from "@/server/household/staff";
import {
  householdLeftovers,
  mealDays,
  myFoodPrefs,
  type Leftover,
  type MealSlotView,
} from "@/server/household/meals";
import { addLeftover, setMealDefault, setParticipation, updateLeftover } from "./actions";

export const metadata = { title: "Meals" };

const ERRORS: Record<string, string> = {
  past: "That meal has passed.",
  failed: "That didn't work. Nothing changed; reload and try again.",
  form: "That didn't work. Reload and try again.",
};

export default function MealsPage({
  searchParams,
}: PageProps<"/household/meals">) {
  return (
    <>
      <HeroHeader label={PAGE_LABELS.meals}>
        <p className="text-muted">
          Say whether you&apos;re in for each meal. No reasons asked, and the
          others only see the total. (By popular demand.)
        </p>
      </HeroHeader>
      <Suspense
        fallback={
          <div
            className="h-96 shimmer rounded-3xl bg-surface-sunken"
            aria-label="Loading"
          />
        }
      >
        <Week searchParams={searchParams} />
      </Suspense>
      <RoomList label="Also in the kitchen" items={ROOM_LISTS.food} />
    </>
  );
}

async function Week({
  searchParams,
}: {
  searchParams: PageProps<"/household/meals">["searchParams"];
}) {
  const [query, me] = await Promise.all([searchParams, requireMember()]);
  const now = new Date();
  const today = istToday(now);
  const asked =
    typeof query.week === "string" && isIsoDate(query.week)
      ? query.week
      : today;
  const monday = weekStart(asked < today ? today : asked);
  const thisMonday = weekStart(today);
  const days = weekDates(monday).filter((d) => d >= today);
  const [slots, prefs, cookAway, leftovers, periods] = await Promise.all([
    mealDays(me.householdId, me.userId, days[0], days[days.length - 1]),
    myFoodPrefs(me.householdId, me.userId),
    cookAbsences(me.householdId, { from: days[0], to: days[days.length - 1] }),
    householdLeftovers(me.householdId),
    awayPeriods(me.householdId),
  ]);
  const mineAway = periods.filter((p) => p.userId === me.userId);
  const away = cookAwayDates(cookAway, { from: days[0], to: days[days.length - 1] });
  const error =
    typeof query.error === "string" ? ERRORS[query.error] : undefined;

  return (
    <>
      {error ? (
        <p role="alert" className="rounded-2xl bg-warning-soft p-4 text-sm">
          {error}
        </p>
      ) : null}
      {query.late ? (
        <p role="status" className="rounded-2xl bg-warning-soft p-4 text-sm">
          Saved. That was after the cut-off, so the cook sheet marks it as a
          late change.
        </p>
      ) : null}
      {!prefs.saved ? (
        <section className="flex flex-col gap-2 rounded-3xl bg-accent-soft p-4 text-sm">
          <p>
            You&apos;re counted in for every meal until you choose otherwise.
            You can still change any single meal.
          </p>
          <form action={setMealDefault} className="flex flex-wrap gap-2">
            <input type="hidden" name="back" value="meals" />
            <button
              name="state"
              value="in"
              className="min-h-11 rounded-full border border-line-strong px-4"
            >
              Count me in by default
            </button>
            <button
              name="state"
              value="out"
              className="min-h-11 rounded-full border border-line-strong px-4"
            >
              Count me out by default
            </button>
          </form>
        </section>
      ) : null}

      <nav
        aria-label="Weeks"
        className="flex items-center justify-between gap-2 text-sm"
      >
        {monday > thisMonday ? (
          <Link
            href={`/household/meals?week=${addDays(monday, -7)}`}
            className="min-h-11 content-center underline"
          >
            ← Earlier
          </Link>
        ) : (
          <span />
        )}
        <span className="flex gap-4">
          <Link
            href={`/household/meals/plan?week=${monday}`}
            className="min-h-11 content-center font-semibold underline"
          >
            Plan this week
          </Link>
          <Link
            href={`/household/meals/cook-sheet?date=${days[0]}`}
            className="min-h-11 content-center underline"
          >
            Cook sheet
          </Link>
        </span>
        {monday < addDays(thisMonday, 49) ? (
          <Link
            href={`/household/meals?week=${addDays(monday, 7)}`}
            className="min-h-11 content-center underline"
          >
            Later →
          </Link>
        ) : (
          <span />
        )}
      </nav>

      <p className="text-sm">
        <Link href="/household/away" className="inline-block min-h-11 content-center font-semibold underline">
          Away for a while? Skip them all at once
        </Link>
      </p>

      {monday === thisMonday ? <Plates meals={await nextMeals(me.householdId, me.userId)} /> : null}

      {monday === thisMonday ? (
        <Leftovers
          items={leftovers}
          today={today}
          flash={typeof query.leftover === "string" ? query.leftover : undefined}
        />
      ) : null}

      {days.map((d) => (
        <section
          key={d}
          aria-labelledby={`day-${d}`}
          className="flex flex-col gap-2"
        >
          <h2
            id={`day-${d}`}
            className="flex items-baseline justify-between font-semibold"
          >
            <span>
              {d === today ? `Today · ${formatDay(d)}` : formatDay(d)}
              {away.has(d) ? (
                <span className="ml-2 rounded-full bg-warning-soft px-2 py-0.5 text-xs font-medium">
                  Cook away
                </span>
              ) : null}
            </span>
            <Link
              href={`/household/meals/cook-sheet?date=${d}`}
              className="text-xs font-normal underline"
            >
              Cook sheet
            </Link>
          </h2>
          <ul className="flex flex-col gap-2">
            {MEALS.map((m) => {
              const s = slots.find((x) => x.date === d && x.meal === m.meal);
              return s ? (
                <SlotRow
                  key={m.meal}
                  slot={s}
                  myDefault={prefs.defaultState}
                  imAway={mineAway.some((p) => covers(p, s))}
                  now={now}
                />
              ) : null;
            })}
          </ul>
        </section>
      ))}
      <p className="text-xs text-muted">
        Cut-offs for now: breakfast 9 pm the night before, lunch 9 am, dinner 3
        pm (IST). You can still change after a cut-off; it&apos;s marked as a
        late change.{" "}
        <Link href="/profile/food" className="underline">
          Your default and food preferences
        </Link>
      </p>
    </>
  );
}

function SlotRow({
  slot,
  myDefault,
  imAway,
  now,
}: {
  slot: MealSlotView;
  myDefault: "in" | "out";
  imAway: boolean;
  now: Date;
}) {
  const mine = slot.myChoice ?? (imAway ? "out" : myDefault);
  const closed = isPastCutoff(slot.date, slot.meal, now);
  const label = MEALS.find((m) => m.meal === slot.meal)!.label;
  return (
    <li
      className={`flex flex-col gap-2 rounded-2xl bg-surface p-3 ${slot.cancelled ? "opacity-70" : ""}`}
    >
      <span className="flex items-baseline justify-between gap-2">
        <span>
          <span className="font-medium">{label}</span>
          <span className="text-muted">
            {" "}
            · {slot.cancelled ? "Cancelled" : (slot.dish ?? "Not planned")}
          </span>
        </span>
        {!slot.cancelled ? (
          <span className="shrink-0 text-sm">
            {servings(slot)} {servings(slot) === 1 ? "serving" : "servings"}
          </span>
        ) : null}
      </span>
      {!slot.cancelled ? (
        <span className="flex flex-wrap items-center gap-2">
          <form action={setParticipation} className="flex gap-2">
            <input type="hidden" name="date" value={slot.date} />
            <input type="hidden" name="meal" value={slot.meal} />
            {(["in", "out"] as const).map((state) => (
              <button
                key={state}
                name="state"
                value={state}
                aria-pressed={mine === state}
                aria-label={`${state === "in" ? "I'm in" : "I'm out"}: ${label}`}
                className={`min-h-11 rounded-full px-4 text-sm ${mine === state ? "bg-inverse font-semibold text-inverse-ink" : "border border-line-strong"}`}
              >
                {state === "in" ? "I'm in" : "I'm out"}
              </button>
            ))}
          </form>
          <span className="text-xs text-muted">
            {closed
              ? "Past the cut-off"
              : `Until ${formatIstDateTime(mealCutoff(slot.date, slot.meal))}`}
            {slot.myChoice === null ? (imAway ? " · you're away" : " · your default") : ""}
          </span>
        </span>
      ) : null}
    </li>
  );
}

const LEFTOVER_ERRORS: Record<string, string> = {
  dish: "Say what the dish is, up to 80 characters.",
  portions: "Portions are 1 to 30.",
  cookedOn: "Leftovers from the last 3 days only.",
  meal: "Choose a meal, or leave it empty.",
  useBy: "Use-by has to be within 5 days of cooking.",
  note: "Keep the note under 140 characters.",
  failed: "That didn't work. Nothing changed; reload and try again.",
  form: "That didn't work. Reload and try again.",
};

/** What's left after a meal (D-076). Shared counts only: nobody is recorded as having eaten anything. */
function Leftovers({ items, today, flash }: { items: Leftover[]; today: string; flash?: string }) {
  const error = flash ? LEFTOVER_ERRORS[flash] : undefined;
  return (
    <section id="leftovers" aria-labelledby="leftovers-title" className="flex flex-col gap-2 card rounded-3xl p-4">
      <h2 id="leftovers-title" className="font-semibold">
        Leftovers
      </h2>
      {error ? (
        <p role="alert" className="rounded-2xl bg-warning-soft p-3 text-sm">
          {error}
        </p>
      ) : flash === "added" ? (
        <p role="status" className="text-sm">
          Added. Everyone can see it here and on the cook sheet.
        </p>
      ) : null}
      {items.length ? (
        <ul className="flex flex-col gap-2">
          {items.map((l) => {
            const st = leftoverState(l.useBy, today);
            return (
              <li key={l.id} className="flex flex-col gap-2 rounded-2xl bg-surface-sunken p-3">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="font-medium">{l.dish}</span>
                  <span className="shrink-0 text-sm">
                    {l.portions} {l.portions === 1 ? "portion" : "portions"}
                  </span>
                </span>
                <span className={`text-xs ${st.state === "past" ? "font-semibold text-negative" : st.state === "today" ? "text-warning" : "text-muted"}`}>
                  {st.label}
                  {l.note ? ` · ${l.note}` : ""}
                </span>
                <form action={updateLeftover} className="flex flex-wrap gap-2">
                  <input type="hidden" name="id" value={l.id} />
                  {st.state !== "past" ? (
                    <button
                      name="take"
                      value="one"
                      aria-label={`I had a portion of ${l.dish}`}
                      className="min-h-11 rounded-full border border-line-strong px-4 text-sm"
                    >
                      I had a portion
                    </button>
                  ) : null}
                  <button
                    name="take"
                    value="all"
                    aria-label={st.state === "past" ? `Thrown out: ${l.dish}` : `${l.dish}: all gone`}
                    className="min-h-11 rounded-full border border-line-strong px-4 text-sm"
                  >
                    {st.state === "past" ? "Thrown out" : "All gone"}
                  </button>
                </form>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted">
          Nothing in the fridge that anyone told us about.
        </p>
      )}
      <details>
        <summary className="min-h-11 cursor-pointer content-center text-sm font-medium underline">
          Add leftovers
        </summary>
        <form action={addLeftover} className="mt-2 flex flex-col gap-3 text-sm">
          <label className="flex flex-col gap-1">
            Dish
            <input name="dish" required maxLength={80} className="min-h-11 rounded-xl border border-line-strong bg-surface px-3" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              Portions
              <input name="portions" type="number" inputMode="numeric" min={1} max={30} defaultValue={2} required className="min-h-11 rounded-xl border border-line-strong bg-surface px-3" />
            </label>
            <label className="flex flex-col gap-1">
              From which meal
              <select name="meal" defaultValue="" className="min-h-11 rounded-xl border border-line-strong bg-surface px-3">
                <option value="">Not saying</option>
                {MEALS.map((m) => (
                  <option key={m.meal} value={m.meal}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              Cooked on
              <input name="cookedOn" type="date" defaultValue={today} min={addDays(today, -3)} max={today} required className="min-h-11 rounded-xl border border-line-strong bg-surface px-3" />
            </label>
            <label className="flex flex-col gap-1">
              Use by
              <input name="useBy" type="date" defaultValue={addDays(today, 1)} min={addDays(today, -3)} max={addDays(today, 5)} className="min-h-11 rounded-xl border border-line-strong bg-surface px-3" />
            </label>
          </div>
          <label className="flex flex-col gap-1">
            Note (optional)
            <input name="note" maxLength={140} placeholder="Top shelf, blue box" className="min-h-11 rounded-xl border border-line-strong bg-surface px-3" />
          </label>
          <button className="min-h-11 rounded-full bg-accent px-4 font-semibold text-accent-ink">Add leftovers</button>
        </form>
      </details>
    </section>
  );
}
