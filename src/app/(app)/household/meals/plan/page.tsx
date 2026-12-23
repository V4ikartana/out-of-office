import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { MEALS, weekDates, weekStart } from "@/domain/meals";
import { addDays, formatWeekday as formatDay, isIsoDate, istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { mealDays, type MealSlotView } from "@/server/household/meals";
import { cancelSlot, publishWeek, saveRecipe, saveSlot, startMealPoll } from "../actions";

export const metadata = { title: "Plan meals" };

const ERRORS: Record<string, string> = {
  date: "Meals can be planned from today up to 8 weeks ahead.",
  meal: "Choose breakfast, lunch or dinner.",
  dish: "Keep the dish under 120 characters, with no card numbers.",
  notesForCook:
    "Keep notes for the cook under 500 characters, with no card numbers.",
  extraServings: "Extra servings is a whole number from 0 to 20.",
  failed: "That didn't save. Nothing changed; please try again.",
  form: "That didn't work. Reload and try again.",
  recipeUrl: "A recipe link must start with https://.",
  recipeText: "Keep the recipe under 4,000 characters and the link under 500.",
  nodish: "Plan the dish first, then add its recipe.",
  pollWhen: "Close the poll at least an hour from now and by the end of that meal's day.",
  pollDishes: "Give 2 to 8 different dishes, one per line, each under 60 characters.",
  nomenu: "Plan at least one meal this week before sharing the menu.",
};

const field =
  "h-11 w-full rounded-xl border border-line-strong bg-surface-sunken px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-focus";

export default function PlanPage({
  searchParams,
}: PageProps<"/household/meals/plan">) {
  return (
    <>
      <PageHeader label={{ plain: "Plan meals", fun: "Menu roadmap" }}>
        <p className="text-muted">
          Anyone can plan or change a meal. Leave the dish blank for &quot;not
          planned&quot;.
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
        <Planner searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Planner({
  searchParams,
}: {
  searchParams: PageProps<"/household/meals/plan">["searchParams"];
}) {
  const [query, me] = await Promise.all([searchParams, requireMember()]);
  const today = istToday(new Date());
  const asked =
    typeof query.week === "string" && isIsoDate(query.week)
      ? query.week
      : today;
  const monday = weekStart(asked < today ? today : asked);
  const days = weekDates(monday).filter((d) => d >= today);
  const slots = await mealDays(
    me.householdId,
    me.userId,
    days[0],
    days[days.length - 1],
  );
  const error =
    typeof query.error === "string" ? ERRORS[query.error] : undefined;
  const saved = typeof query.saved === "string" ? query.saved : null;

  return (
    <>
      {error ? (
        <p role="alert" className="rounded-2xl bg-warning-soft p-4 text-sm">
          {error}
        </p>
      ) : null}
      <Link
        href={`/household/meals?week=${monday}`}
        className="min-h-11 content-center text-sm underline"
      >
        ← Back to the week
      </Link>
      {query.shared ? (
        <p role="status" className="rounded-2xl bg-accent-soft p-4 text-sm">
          The others have a note that this week&apos;s menu is up. It only goes once a week.
        </p>
      ) : (
        <form action={publishWeek} className="flex flex-col gap-1">
          <input type="hidden" name="week" value={monday} />
          <button className="min-h-11 rounded-xl border border-line-strong text-sm font-semibold">
            Share this week&apos;s menu with the others
          </button>
          <span className="text-xs text-muted">Sends one inbox note for the week. Push only if they&apos;ve allowed kitchen notifications.</span>
        </form>
      )}
      {days.map((d) => (
        <section
          key={d}
          aria-labelledby={`plan-${d}`}
          className="flex flex-col gap-2"
        >
          <h2 id={`plan-${d}`} className="font-semibold">
            {formatDay(d)}
          </h2>
          {MEALS.map((m) => {
            const s = slots.find((x) => x.date === d && x.meal === m.meal);
            return s ? (
              <SlotForm
                key={m.meal}
                slot={s}
                label={m.label}
                today={today}
                justSaved={saved === `${d}-${m.meal}`}
              />
            ) : null;
          })}
        </section>
      ))}
    </>
  );
}

function SlotForm({
  slot,
  label,
  justSaved,
  today,
}: {
  slot: MealSlotView;
  label: string;
  justSaved: boolean;
  today: string;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-surface p-3">
      <form action={saveSlot} className="flex flex-col gap-2">
        <input type="hidden" name="date" value={slot.date} />
        <input type="hidden" name="meal" value={slot.meal} />
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">
            {label}
            {slot.cancelled ? (
              <span className="font-normal text-muted"> · cancelled</span>
            ) : null}
            {justSaved ? (
              <span role="status" className="font-normal text-muted">
                {" "}
                · saved
              </span>
            ) : null}
          </span>
          <input
            name="dish"
            defaultValue={slot.dish ?? ""}
            maxLength={120}
            placeholder="Dish (optional)"
            className={field}
          />
        </label>
        <div className="grid grid-cols-[1fr_6rem] gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-xs text-muted">Note for the cook</span>
            <input
              name="notesForCook"
              defaultValue={slot.notesForCook ?? ""}
              maxLength={500}
              className={field}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-muted">Extra (guests)</span>
            <input
              name="extraServings"
              defaultValue={String(slot.extraServings)}
              inputMode="numeric"
              className={field}
            />
          </label>
        </div>
        <button
          type="submit"
          className="min-h-11 rounded-xl border border-line-strong text-sm font-semibold"
        >
          Save {label.toLowerCase()}
        </button>
      </form>
      {slot.dish && !slot.cancelled ? <SlotExtras slot={slot} label={label} /> : null}
      {!slot.cancelled ? <MealPollForm slot={slot} label={label} today={today} /> : null}
      <form action={cancelSlot}>
        <input type="hidden" name="date" value={slot.date} />
        <input type="hidden" name="meal" value={slot.meal} />
        <input type="hidden" name="cancel" value={slot.cancelled ? "0" : "1"} />
        <button type="submit" className="min-h-11 text-sm text-muted underline">
          {slot.cancelled
            ? `Restore ${label.toLowerCase()}`
            : `Cancel ${label.toLowerCase()} (no cooking)`}
        </button>
      </form>
    </div>
  );
}

/** Recipe (link and/or text) and "add ingredients to groceries" for a planned dish (FSD §6.1 P1). */
function SlotExtras({ slot, label }: { slot: MealSlotView; label: string }) {
  const has = !!(slot.recipeUrl || slot.recipeText);
  return (
    <details className="rounded-xl border border-line p-3 text-sm">
      <summary className="min-h-9 cursor-pointer content-center font-medium">
        Recipe and ingredients{has ? " · recipe saved" : ""}
      </summary>
      <form action={saveRecipe} className="mt-2 flex flex-col gap-2">
        <input type="hidden" name="date" value={slot.date} />
        <input type="hidden" name="meal" value={slot.meal} />
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted">Recipe link (https, optional)</span>
          <input name="recipeUrl" type="url" inputMode="url" defaultValue={slot.recipeUrl ?? ""} maxLength={500} placeholder="https://" className={field} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted">Or write it out (optional)</span>
          <textarea name="recipeText" defaultValue={slot.recipeText ?? ""} maxLength={4000} rows={4} className="w-full rounded-xl border border-line-strong bg-surface-sunken p-3 text-base" />
        </label>
        <button className="min-h-11 rounded-xl border border-line-strong font-semibold">Save recipe for {label.toLowerCase()}</button>
      </form>
      <Link href={`/household/meals/ingredients?date=${slot.date}&meal=${slot.meal}`} className="mt-2 inline-block min-h-11 content-center underline">
        Add ingredients to groceries →
      </Link>
    </details>
  );
}

/** A non-binding poll between dishes. The result goes on the plan only when someone applies it. */
function MealPollForm({ slot, label, today }: { slot: MealSlotView; label: string; today: string }) {
  const sameDay = slot.date === today;
  return (
    <details className="rounded-xl border border-line p-3 text-sm">
      <summary className="min-h-9 cursor-pointer content-center font-medium">Can&apos;t decide? Ask the house</summary>
      <form action={startMealPoll} className="mt-2 flex flex-col gap-2">
        <input type="hidden" name="date" value={slot.date} />
        <input type="hidden" name="meal" value={slot.meal} />
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted">Dishes to choose from, one per line (2 to 8)</span>
          <textarea name="dishes" required rows={3} maxLength={600} defaultValue={slot.dish ? `${slot.dish}\n` : ""} className="w-full rounded-xl border border-line-strong bg-surface-sunken p-3 text-base" />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-xs text-muted">Voting closes on</span>
            <input type="date" name="closesDate" required min={today} max={slot.date} defaultValue={sameDay ? today : addDays(slot.date, -1)} className={field} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-muted">at</span>
            <input type="time" name="closesTime" required defaultValue={sameDay ? "23:00" : "21:00"} className={field} />
          </label>
        </div>
        <p className="text-xs text-muted">Voting is optional. The plan only changes when someone puts the winner on it.</p>
        <button className="min-h-11 rounded-xl border border-line-strong font-semibold">Start a poll for {label.toLowerCase()}</button>
      </form>
    </details>
  );
}
