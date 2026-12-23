import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { groceryKey } from "@/domain/groceries";
import { MEALS, ingredientLines, weekStart } from "@/domain/meals";
import { formatWeekday, isIsoDate } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { mealDays } from "@/server/household/meals";
import { groceryItems } from "@/server/household/queries";
import { addIngredients } from "../actions";

export const metadata = { title: "Ingredients to groceries" };

const field = "w-full rounded-xl border border-line-strong bg-surface-sunken p-3 text-base";

/** Ingredients → grocery list, always through a preview (FSD §6.1 P1, D-063). Nothing is added until you tick and confirm. */
export default function IngredientsPage(props: PageProps<"/household/meals/ingredients">) {
  return (
    <>
      <PageHeader label={{ plain: "Ingredients to groceries", fun: "Procurement request" }}>
        <p className="text-muted">List what this dish needs, check the preview, then add the ones you tick to the shared list.</p>
      </PageHeader>
      <Suspense fallback={<div className="h-64 shimmer rounded-3xl bg-surface-sunken" aria-label="Loading" />}>
        <Ingredients searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Ingredients({ searchParams }: { searchParams: PageProps<"/household/meals/ingredients">["searchParams"] }) {
  const [sp, me] = await Promise.all([searchParams, requireMember()]);
  const date = typeof sp.date === "string" && isIsoDate(sp.date) ? sp.date : null;
  const meal = MEALS.find((m) => m.meal === sp.meal);
  if (!date || !meal) {
    return (
      <Link href="/household/meals/plan" className="underline">
        Choose a meal on the plan first →
      </Link>
    );
  }
  const [slot] = (await mealDays(me.householdId, me.userId, date, date)).filter((s) => s.meal === meal.meal);
  const draft = typeof sp.items === "string" ? sp.items.slice(0, 3000) : "";
  const lines = ingredientLines(draft);
  const onList = new Set(
    (await groceryItems(me.householdId))
      .filter((g) => (g.status === "needed" || g.status === "in_cart") && !g.private)
      .map((g) => groceryKey(g.name)),
  );
  const back = `/household/meals/plan?week=${weekStart(date)}`;
  return (
    <>
      <Link href={back} className="min-h-11 content-center text-sm underline">
        ← Back to the plan
      </Link>
      <p className="font-semibold">
        {meal.label}, {formatWeekday(date)}
        {slot?.dish ? `: ${slot.dish}` : ""}
      </p>
      {sp.error ? (
        <p role="alert" className="rounded-2xl bg-warning-soft p-4 text-sm">
          {sp.error === "none" ? "Tick at least one ingredient to add." : "That didn't work. Nothing was added; please try again."}
        </p>
      ) : null}
      <form action="/household/meals/ingredients" className="flex flex-col gap-2">
        <input type="hidden" name="date" value={date} />
        <input type="hidden" name="meal" value={meal.meal} />
        <label className="flex flex-col gap-1 text-sm">
          Ingredients, one per line or separated by commas
          <textarea name="items" rows={6} maxLength={3000} defaultValue={draft} className={field} placeholder={"Onions\nTomatoes\nJeera"} />
        </label>
        <button className="min-h-11 rounded-xl border border-line-strong font-semibold">Preview</button>
      </form>
      {lines.length ? (
        <form action={addIngredients} className="card flex flex-col gap-2 rounded-3xl p-4">
          <input type="hidden" name="date" value={date} />
          <input type="hidden" name="meal" value={meal.meal} />
          <input type="hidden" name="note" value={slot?.dish ? `For ${slot.dish}`.slice(0, 120) : ""} />
          <h2 className="font-semibold">Preview: add to the shared list as needed</h2>
          <ul className="flex flex-col">
            {lines.map((name) => {
              const already = onList.has(groceryKey(name));
              return (
                <li key={name}>
                  <label className="flex min-h-11 items-center gap-3">
                    <input type="checkbox" name="item" value={name} defaultChecked={!already} disabled={already} className="size-5" />
                    <span className={already ? "text-muted" : ""}>
                      {name}
                      {already ? " · already on the list" : ""}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-muted">Each is added as 1 piece under “Other”; change quantities on the grocery list. Nothing is bought or paid for.</p>
          <button className="min-h-11 rounded-xl bg-accent font-semibold text-accent-ink">Add ticked items to groceries</button>
        </form>
      ) : null}
    </>
  );
}
