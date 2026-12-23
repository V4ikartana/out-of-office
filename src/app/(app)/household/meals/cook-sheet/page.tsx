import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import {
  MEALS,
  consolidateNotes,
  cookSheetText,
  servings,
  weekStart,
} from "@/domain/meals";
import { addDays, formatWeekday, isIsoDate, istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { cookAwayDates } from "@/domain/staff";
import { householdLeftovers, mealDays, sharedFoodNotes } from "@/server/household/meals";
import { cookAbsences } from "@/server/household/staff";
import { ShareButtons } from "./share-buttons";

export const metadata = { title: "Cook sheet" };

export default function CookSheetPage({
  searchParams,
}: PageProps<"/household/meals/cook-sheet">) {
  return (
    <>
      <PageHeader label={{ plain: "Cook sheet", fun: "Kitchen brief" }}>
        <p className="text-muted print:hidden">
          What to cook and for how many. Share it or print it; no AI involved.
        </p>
      </PageHeader>
      <Suspense
        fallback={
          <div
            className="h-64 shimmer rounded-3xl bg-surface-sunken"
            aria-label="Loading"
          />
        }
      >
        <Sheet searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Sheet({
  searchParams,
}: {
  searchParams: PageProps<"/household/meals/cook-sheet">["searchParams"];
}) {
  const [query, me] = await Promise.all([searchParams, requireMember()]);
  const today = istToday(new Date());
  const asked =
    typeof query.date === "string" && isIsoDate(query.date)
      ? query.date
      : today;
  const date =
    asked < today
      ? today
      : asked > addDays(today, 56)
        ? addDays(today, 56)
        : asked;
  const [slots, notes, cookAway, allLeftovers] = await Promise.all([
    mealDays(me.householdId, me.userId, date, date),
    sharedFoodNotes(me.householdId),
    cookAbsences(me.householdId, { from: date, to: date }),
    householdLeftovers(me.householdId),
  ]);
  // Only for today and tomorrow, and only what's still within its use-by that day (D-076).
  const leftovers = date <= addDays(today, 1) ? allLeftovers.filter((l) => l.useBy >= date) : [];
  const cookIsAway = cookAwayDates(cookAway, { from: date, to: date }).has(date);
  const cookNotes = notes.filter((n) => n.onCookSheet);
  const c = consolidateNotes(cookNotes);
  const text = cookSheetText(formatWeekday(date), slots, cookNotes, leftovers);

  return (
    <>
      <nav
        aria-label="Days"
        className="flex items-center justify-between text-sm print:hidden"
      >
        {date > today ? (
          <Link
            href={`/household/meals/cook-sheet?date=${addDays(date, -1)}`}
            className="min-h-11 content-center underline"
          >
            ← Previous day
          </Link>
        ) : (
          <span />
        )}
        <Link
          href={`/household/meals?week=${weekStart(date)}`}
          className="min-h-11 content-center underline"
        >
          Week
        </Link>
        <Link
          href={`/household/meals/cook-sheet?date=${addDays(date, 1)}`}
          className="min-h-11 content-center underline"
        >
          Next day →
        </Link>
      </nav>
      <section
        aria-labelledby="sheet-title"
        className="flex flex-col gap-3 card rounded-3xl p-5"
      >
        <h2 id="sheet-title" className="text-lg font-semibold">
          {formatWeekday(date)}
        </h2>
        {cookIsAway ? (
          <p className="rounded-2xl bg-warning-soft p-3 text-sm">
            The cook is away this day (see Staff).
          </p>
        ) : null}
        <ul className="flex flex-col gap-3">
          {MEALS.map((m) => {
            const s = slots.find((x) => x.meal === m.meal);
            if (!s) return null;
            return (
              <li key={m.meal} className="flex flex-col">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="font-medium">
                    {m.label} ·{" "}
                    {s.cancelled ? "Cancelled" : (s.dish ?? "Not planned")}
                  </span>
                  {!s.cancelled ? (
                    <span className="text-lg font-semibold">{servings(s)}</span>
                  ) : null}
                </span>
                {s.notesForCook && !s.cancelled ? (
                  <span className="text-sm">Note: {s.notesForCook}</span>
                ) : null}
                {s.dish && !s.cancelled && (s.recipeText || s.recipeUrl) ? (
                  <details className="text-sm">
                    <summary className="cursor-pointer">Recipe</summary>
                    {s.recipeText ? <p className="mt-1 whitespace-pre-line">{s.recipeText}</p> : null}
                    {s.recipeUrl ? (
                      <a href={s.recipeUrl} rel="noopener noreferrer nofollow" target="_blank" className="break-all underline">
                        {s.recipeUrl}
                      </a>
                    ) : null}
                  </details>
                ) : null}
                {s.lateChanges > 0 && !s.cancelled ? (
                  <span className="text-sm text-warning">
                    Changed after the cut-off
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
        {leftovers.length ? (
          <p className="border-t border-line pt-3 text-sm">
            <span className="font-medium">Leftovers to use first:</span>{" "}
            {leftovers.map((l) => `${l.dish} (${l.portions})`).join(", ")}
          </p>
        ) : null}
        {c.diets.length || c.allergies.length ? (
          <div className="border-t border-line pt-3 text-sm">
            {c.diets.length ? (
              <p>
                Diets:{" "}
                {c.diets.map((d) => `${d.label} × ${d.count}`).join(", ")}
              </p>
            ) : null}
            {c.allergies.length ? (
              <p>
                Allergies: {c.allergies.join(", ")}.{" "}
                <strong>Please check ingredients</strong>; the app can&apos;t
                tell whether a dish is safe.
              </p>
            ) : null}
            <p className="mt-1 text-xs text-muted print:hidden">
              Shown without names, from residents who chose to share. With three
              of us, it&apos;s easy to guess whose they are.
            </p>
          </div>
        ) : null}
      </section>
      <ShareButtons text={text} />
    </>
  );
}
