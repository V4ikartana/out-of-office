/** Meals P1 (D-063, migration 0041): recipes, non-binding meal polls, ingredients to groceries. Demo data only. */
import { beforeAll, describe, expect, it } from "vitest";
import { as, createDb, expectError, seedHousehold, type Db } from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});
const ist = (offset: number) => new Date(Date.now() + 5.5 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);

describe("meal recipes, polls and ingredients (D-063)", () => {
  it("stores an https recipe on a planned dish only", async () => {
    const H = await seedHousehold(db, "Recipe");
    const [a, b] = H.members;
    const d = ist(1);
    await expectError(as(db, a, (tx) => tx.query(`select public.save_meal_recipe($1, $2, 'dinner', 'https://example.test/r', null)`, [H.id, d])), /plan the dish first/);
    await as(db, a, (tx) => tx.query(`select public.save_meal_slot($1, $2, 'dinner', 'Demo dal', 'Less salt', 1)`, [H.id, d]));
    await expectError(as(db, b, (tx) => tx.query(`select public.save_meal_recipe($1, $2, 'dinner', 'http://example.test/r', null)`, [H.id, d])), /check constraint|violates/);
    await as(db, b, (tx) => tx.query(`select public.save_meal_recipe($1, $2, 'dinner', 'https://example.test/r', 'Boil. Temper. Serve.')`, [H.id, d]));
    const r = await as(db, a, (tx) => tx.query<{ recipe_url: string; recipe_text: string }>(`select recipe_url, recipe_text from public.meal_slots where household_id = $1 and slot_date = $2`, [H.id, d]));
    expect(r.rows[0]).toEqual({ recipe_url: "https://example.test/r", recipe_text: "Boil. Temper. Serve." });
    await as(db, a, (tx) => tx.query(`select public.save_meal_slot($1, $2, 'dinner', 'demo DAL', 'Less salt', 1)`, [H.id, d]));
    const kept = await db.query<{ recipe_url: string | null }>(`select recipe_url from public.meal_slots where household_id = $1 and slot_date = $2`, [H.id, d]);
    expect(kept.rows[0].recipe_url).toBe("https://example.test/r"); // same dish, recipe kept
    await as(db, a, (tx) => tx.query(`select public.save_meal_slot($1, $2, 'dinner', 'Demo khichdi', 'Less salt', 1)`, [H.id, d]));
    const gone = await db.query<{ recipe_url: string | null; recipe_text: string | null }>(`select recipe_url, recipe_text from public.meal_slots where household_id = $1 and slot_date = $2`, [H.id, d]);
    expect(gone.rows[0]).toEqual({ recipe_url: null, recipe_text: null }); // new dish, old recipe cleared
    const other = await seedHousehold(db, "RecipeOther");
    await expectError(as(db, other.members[0], (tx) => tx.query(`select public.save_meal_recipe($1, $2, 'dinner', null, 'x')`, [H.id, d])), /not a member|permission|member/);
  });

  it("a meal poll never changes the plan until a resident applies the closed result", async () => {
    const H = await seedHousehold(db, "MealPoll");
    const [a, b, c] = H.members;
    const d = ist(2);
    await as(db, a, (tx) => tx.query(`select public.save_meal_slot($1, $2, 'lunch', null, 'Keep it light', 2)`, [H.id, d]));
    await expectError(as(db, a, (tx) => tx.query(`select public.create_meal_poll($1, $2, 'lunch', array['Rajma','Pulao'], ($2::date + 3)::timestamptz)`, [H.id, d])), /end of that day/);
    const id = await as(db, a, async (tx) => (await tx.query<{ id: string }>(`select public.create_meal_poll($1, $2, 'lunch', array['Rajma','Pulao'], now() + interval '2 hours') id`, [H.id, d])).rows[0].id);
    await as(db, b, (tx) => tx.query(`select public.vote_poll($1, '{1}'::int[], null)`, [id]));
    await as(db, c, (tx) => tx.query(`select public.vote_poll($1, '{1}'::int[], null)`, [id]));
    await expectError(as(db, b, (tx) => tx.query(`select public.apply_meal_poll($1, 1)`, [id])), /once the poll has closed/);
    const dish = () => db.query<{ dish: string | null; notes_for_cook: string; extra_servings: number }>(`select dish, notes_for_cook, extra_servings from public.meal_slots where household_id = $1 and slot_date = $2 and meal = 'lunch'`, [H.id, d]).then((r) => r.rows[0]);
    expect((await dish()).dish).toBeNull();
    await db.query(`update public.polls set status = 'closed', closed_at = now() where id = $1`, [id]);
    expect((await dish()).dish).toBeNull(); // closing alone changes nothing
    await as(db, b, (tx) => tx.query(`select public.apply_meal_poll($1, 1)`, [id]));
    expect(await dish()).toEqual({ dish: "Pulao", notes_for_cook: "Keep it light", extra_servings: 2 });
    const p = await db.query<{ meal: string; applied: boolean }>(`select meal::text, meal_applied_at is not null applied from public.polls where id = $1`, [id]);
    expect(p.rows[0]).toEqual({ meal: "lunch", applied: true });
  });

  it("adds ticked ingredients once, skipping what's already on the list", async () => {
    const H = await seedHousehold(db, "Ingredients");
    const [a] = H.members;
    await as(db, a, (tx) => tx.query(`select public.add_grocery_item($1, 'Onions', 1, 'kg', 'produce', null, false, null)`, [H.id]));
    const n = await as(db, a, async (tx) => (await tx.query<{ n: number }>(`select public.add_grocery_items($1, array['onions ', 'Tomatoes', 'tomatoes', 'Jeera', ''], 'For Demo dal') n`, [H.id])).rows[0].n);
    expect(n).toBe(2);
    const items = await db.query<{ name: string; status: string; note: string | null }>(`select name, status::text, note from public.grocery_items where household_id = $1 order by name`, [H.id]);
    expect(items.rows).toEqual([
      { name: "Jeera", status: "needed", note: "For Demo dal" },
      { name: "Onions", status: "needed", note: null },
      { name: "Tomatoes", status: "needed", note: "For Demo dal" },
    ]);
  });
});
