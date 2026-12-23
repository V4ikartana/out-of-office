import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { requireMember } from "@/server/auth";
import { myFoodPrefs } from "@/server/household/meals";
import { clearFoodPrefs, setMealDefault, setMealReminders } from "../../household/meals/actions";
import { FoodPrefsForm } from "./prefs-form";

export const metadata = { title: "Food preferences" };

const SAVED: Record<string, string> = {
  default: "Default saved.",
  reminders: "Reminder setting saved.",
  prefs: "Saved.",
  cleared:
    "Removed. Your diet, allergies and dislikes are gone, and nothing is shared.",
};

export default function FoodPage({ searchParams }: PageProps<"/profile/food">) {
  return (
    <>
      <PageHeader
        label={{ plain: "Food preferences", fun: "Dietary compliance" }}
      >
        <p className="text-muted">
          Yours alone. The others see meal totals, never your choices.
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
        <Prefs searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Prefs({
  searchParams,
}: {
  searchParams: PageProps<"/profile/food">["searchParams"];
}) {
  const [query, me] = await Promise.all([searchParams, requireMember()]);
  const prefs = await myFoodPrefs(me.householdId, me.userId);
  const saved =
    typeof query.saved === "string" ? SAVED[query.saved] : undefined;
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
      <section className="flex flex-col gap-3 card rounded-3xl p-5">
        <h2 className="font-semibold">Meals by default</h2>
        <p className="text-sm text-muted">
          You&apos;re currently counted <strong>{prefs.defaultState}</strong>{" "}
          for meals you haven&apos;t chosen for.
        </p>
        <form action={setMealDefault} className="flex gap-2">
          {(["in", "out"] as const).map((state) => (
            <button
              key={state}
              name="state"
              value={state}
              aria-pressed={prefs.defaultState === state}
              className={`min-h-11 flex-1 rounded-full px-4 text-sm ${prefs.defaultState === state ? "bg-inverse font-semibold text-inverse-ink" : "border border-line-strong"}`}
            >
              {state === "in" ? "In by default" : "Out by default"}
            </button>
          ))}
        </form>
      </section>
      <section className="flex flex-col gap-3 card rounded-3xl p-5">
        <h2 className="font-semibold">Reminders before the cut-off</h2>
        <p className="text-sm text-muted">
          A note in your inbox about two hours before a planned meal closes, only if you haven&apos;t said in or out.
          Only you see this setting.
        </p>
        <form action={setMealReminders} className="flex gap-2">
          {([true, false] as const).map((on) => (
            <button
              key={String(on)}
              name="on"
              value={on ? "1" : "0"}
              aria-pressed={prefs.mealReminders === on}
              className={`min-h-11 flex-1 rounded-full px-4 text-sm ${prefs.mealReminders === on ? "bg-inverse font-semibold text-inverse-ink" : "border border-line-strong"}`}
            >
              {on ? "Remind me" : "No reminders"}
            </button>
          ))}
        </form>
      </section>
      <FoodPrefsForm prefs={prefs} />
      {prefs.consented ? (
        <form action={clearFoodPrefs}>
          <button
            type="submit"
            className="min-h-11 text-sm text-muted underline"
          >
            Remove my diet, allergies and dislikes
          </button>
        </form>
      ) : null}
    </>
  );
}
