/**
 * Slice 7 part 2: meals (BR-MEAL-01) and calendar social events (BR-CAL-01). Demo fixtures only (D-015).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { mealCutoff } from "@/domain/meals";
import { addDays, istToday } from "@/lib/dates";
import {
  as,
  createDb,
  expectError,
  seedHousehold,
  type Db,
  type Household,
} from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});

const today = () => istToday(new Date());
const tomorrow = () => addDays(today(), 1);

async function counts(by: string, H: Household, date: string) {
  return as(
    db,
    by,
    async (tx) =>
      (
        await tx.query<{
          meal: string;
          in_count: number;
          late_changes: number;
        }>(
          `select meal::text, in_count, late_changes from public.meal_counts($1, $2::date, $2::date)`,
          [H.id, date],
        )
      ).rows,
  );
}
const setState = (
  by: string,
  H: Household,
  date: string,
  meal: string,
  state: string,
) =>
  as(db, by, (tx) =>
    tx.query(`select public.set_meal_participation($1, $2::date, $3, $4)`, [
      H.id,
      date,
      meal,
      state,
    ]),
  );

describe("meals (FSD §6.1)", () => {
  it("the database cut-off matches the domain", async () => {
    for (const meal of ["breakfast", "lunch", "dinner"] as const) {
      const { rows } = await db.query<{ t: Date }>(
        `select public.meal_cutoff('2026-12-17', $1) t`,
        [meal],
      );
      expect(new Date(rows[0].t).toISOString()).toBe(
        mealCutoff("2026-12-17", meal),
      );
    }
  });

  it("everyone counts as in by default; opting out reduces the count by one (AC1); defaults apply", async () => {
    const H = await seedHousehold(db, "MealCount");
    const d = tomorrow();
    const dinner = async () =>
      (await counts(H.members[0], H, d)).find((r) => r.meal === "dinner")!;
    expect((await dinner()).in_count).toBe(3);
    await setState(H.members[1], H, d, "dinner", "out");
    expect((await dinner()).in_count).toBe(2);
    await as(db, H.members[2], (tx) =>
      tx.query(`select public.set_meal_default($1, 'out')`, [H.id]),
    );
    expect((await dinner()).in_count).toBe(1);
    await setState(H.members[2], H, d, "dinner", "in"); // a choice beats the default
    expect((await dinner()).in_count).toBe(2);
  });

  it("has no reason field and nobody sees anyone else's choices (AC2)", async () => {
    const H = await seedHousehold(db, "MealPriv");
    await setState(H.members[0], H, tomorrow(), "lunch", "out");
    const cols = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns where table_name = 'meal_participation'`,
    );
    expect(cols.rows.map((c) => c.column_name)).not.toContain("reason");
    const others = await as(
      db,
      H.members[1],
      async (tx) =>
        (
          await tx.query(
            `select * from public.meal_participation where household_id = $1`,
            [H.id],
          )
        ).rows,
    );
    expect(others).toEqual([]);
    await expectError(
      as(db, H.members[1], (tx) =>
        tx.query(
          `insert into public.meal_participation (household_id, slot_date, meal, user_id, state) values ($1, $2, 'lunch', $3, 'out')`,
          [H.id, tomorrow(), H.members[0]],
        ),
      ),
      /permission denied/,
    );
  });

  it("flags changes after the cut-off as late", async () => {
    const H = await seedHousehold(db, "MealLate");
    // Breakfast tomorrow closes at 21:00 IST today; lunch today closed at 09:00 unless it's very early.
    const lateNow = new Date() >= new Date(mealCutoff(today(), "dinner"));
    const r = await as(
      db,
      H.members[0],
      async (tx) =>
        (
          await tx.query<{ late: boolean }>(
            `select public.set_meal_participation($1, $2::date, 'dinner', 'out') late`,
            [H.id, today()],
          )
        ).rows[0],
    );
    expect(r.late).toBe(lateNow);
    const row = (await counts(H.members[1], H, today())).find(
      (x) => x.meal === "dinner",
    )!;
    expect(row.late_changes).toBe(lateNow ? 1 : 0);
    await expectError(
      setState(H.members[0], H, addDays(today(), -1), "dinner", "out"),
      /from today/,
    );
  });

  it("any member plans and cancels slots; slots stay inside the household", async () => {
    const H = await seedHousehold(db, "MealPlan");
    const X = await seedHousehold(db, "MealPlanOther");
    await as(db, H.members[0], (tx) =>
      tx.query(
        `select public.save_meal_slot($1, $2::date, 'dinner', 'Dal rice', null, 2)`,
        [H.id, tomorrow()],
      ),
    );
    await as(db, H.members[1], (tx) =>
      tx.query(
        `select public.save_meal_slot($1, $2::date, 'dinner', 'Rajma chawal', 'Less oil', 1)`,
        [H.id, tomorrow()],
      ),
    );
    await as(db, H.members[2], (tx) =>
      tx.query(`select public.cancel_meal_slot($1, $2::date, 'dinner', true)`, [
        H.id,
        tomorrow(),
      ]),
    );
    const { rows } = await db.query<{
      dish: string;
      extra_servings: number;
      cancelled: boolean;
    }>(
      `select dish, extra_servings, cancelled_at is not null cancelled from public.meal_slots where household_id = $1`,
      [H.id],
    );
    expect(rows).toEqual([
      { dish: "Rajma chawal", extra_servings: 1, cancelled: true },
    ]);
    await expectError(
      as(db, X.members[0], (tx) =>
        tx.query(
          `select public.save_meal_slot($1, $2::date, 'lunch', 'x', null, 0)`,
          [H.id, tomorrow()],
        ),
      ),
      /not a member/,
    );
    await expectError(
      as(db, X.members[0], (tx) =>
        tx.query(`select * from public.meal_counts($1, $2::date, $2::date)`, [
          H.id,
          tomorrow(),
        ]),
      ),
      /not a member/,
    );
    const seen = await as(
      db,
      X.members[0],
      async (tx) =>
        (
          await tx.query(
            `select 1 from public.meal_slots where household_id = $1`,
            [H.id],
          )
        ).rows,
    );
    expect(seen).toEqual([]);
    await expectError(
      as(db, H.members[0], (tx) =>
        tx.query(
          `select public.save_meal_slot($1, $2::date, 'lunch', 'x', null, 0)`,
          [H.id, addDays(today(), 60)],
        ),
      ),
      /8 weeks/,
    );
  });

  it("food preferences are owner-only, need consent, and are shared only as chosen (AC3)", async () => {
    const H = await seedHousehold(db, "MealFood");
    const save = (
      by: string,
      shareHousehold: boolean,
      shareCook: boolean,
      consent: boolean,
    ) =>
      as(db, by, (tx) =>
        tx.query(
          `select public.save_food_preferences($1, 'vegetarian', $2::text[], '{}', $3, $4, $5)`,
          [H.id, ["peanuts"], shareHousehold, shareCook, consent],
        ),
      );
    await expectError(save(H.members[0], false, true, false), /consent/);
    await save(H.members[0], false, true, true);
    await save(H.members[0], false, true, false); // consent already given
    await as(db, H.members[1], (tx) =>
      tx.query(
        `select public.save_food_preferences($1, 'jain', '{}', '{onion}', false, false, true)`,
        [H.id],
      ),
    );

    const others = await as(
      db,
      H.members[2],
      async (tx) =>
        (
          await tx.query(
            `select * from public.food_preferences where household_id = $1`,
            [H.id],
          )
        ).rows,
    );
    expect(others).toEqual([]);
    const notes = await as(
      db,
      H.members[2],
      async (tx) =>
        (
          await tx.query<{
            user_id: string | null;
            diet: string;
            allergies: string[];
            on_cook_sheet: boolean;
          }>(`select * from public.shared_food_notes($1)`, [H.id])
        ).rows,
    );
    expect(notes).toEqual([
      {
        user_id: null,
        diet: "vegetarian",
        allergies: ["peanuts"],
        on_cook_sheet: true,
      },
    ]); // anonymous; B shared nothing

    await save(H.members[0], true, false, false);
    const named = await as(
      db,
      H.members[2],
      async (tx) =>
        (
          await tx.query<{ user_id: string | null }>(
            `select user_id from public.shared_food_notes($1)`,
            [H.id],
          )
        ).rows,
    );
    expect(named).toEqual([{ user_id: H.members[0] }]);

    await as(db, H.members[0], (tx) =>
      tx.query(`select public.clear_food_preferences($1)`, [H.id]),
    );
    expect(
      await as(
        db,
        H.members[2],
        async (tx) =>
          (await tx.query(`select * from public.shared_food_notes($1)`, [H.id]))
            .rows,
      ),
    ).toEqual([]);
    await expectError(
      as(db, H.members[1], (tx) =>
        tx.query(
          `select public.save_food_preferences($1, null, $2::text[], '{}', false, false, true)`,
          [H.id, ["x".repeat(41)]],
        ),
      ),
      /check constraint|violates/,
    );
  });
});

describe("calendar social events (FSD §6.6)", () => {
  const at = (days: number, hhmm: string) =>
    new Date(`${addDays(today(), days)}T${hhmm}:00+05:30`).toISOString();

  it("any member adds, edits and cancels; every change keeps the previous version", async () => {
    const H = await seedHousehold(db, "CalEdit");
    const id = await as(
      db,
      H.members[0],
      async (tx) =>
        (
          await tx.query<{ id: string }>(
            `select public.save_calendar_event($1, null, 'Board games', false, $2, $3, 'Living room', null) id`,
            [H.id, at(2, "20:00"), at(2, "23:00")],
          )
        ).rows[0].id,
    );
    await as(db, H.members[1], (tx) =>
      tx.query(
        `select public.save_calendar_event($1, $2, 'Board games and pizza', false, $3, null, null, null)`,
        [H.id, id, at(2, "19:30")],
      ),
    );
    await as(db, H.members[2], (tx) =>
      tx.query(`select public.cancel_calendar_event($1)`, [id]),
    );
    const ev = (
      await db.query<{ title: string; cancelled: boolean }>(
        `select title, cancelled_at is not null cancelled from public.calendar_events where id = $1`,
        [id],
      )
    ).rows[0];
    expect(ev).toEqual({ title: "Board games and pizza", cancelled: true });
    const revs = await as(
      db,
      H.members[0],
      async (tx) =>
        (
          await tx.query<{ title: string }>(
            `select previous->>'title' title from public.calendar_event_revisions where event_id = $1 order by revised_at, id`,
            [id],
          )
        ).rows,
    );
    expect(revs.map((r) => r.title).sort()).toEqual([
      "Board games",
      "Board games and pizza",
    ]);
    await expectError(
      as(db, H.members[0], (tx) =>
        tx.query(
          `select public.save_calendar_event($1, $2, 'Again', false, $3, null, null, null)`,
          [H.id, id, at(3, "20:00")],
        ),
      ),
      /cancelled/,
    );
  });

  it("refuses bad times, other households and direct writes", async () => {
    const H = await seedHousehold(db, "CalBad");
    const X = await seedHousehold(db, "CalBadOther");
    await expectError(
      as(db, H.members[0], (tx) =>
        tx.query(
          `select public.save_calendar_event($1, null, 'Backwards', false, $2, $3, null, null)`,
          [H.id, at(2, "20:00"), at(2, "19:00")],
        ),
      ),
      /check constraint|violates/,
    );
    await expectError(
      as(db, H.members[0], (tx) =>
        tx.query(
          `select public.save_calendar_event($1, null, 'Old', false, $2, null, null, null)`,
          [H.id, at(-10, "20:00")],
        ),
      ),
      /yesterday/,
    );
    await expectError(
      as(db, X.members[0], (tx) =>
        tx.query(
          `select public.save_calendar_event($1, null, 'Nope', false, $2, null, null, null)`,
          [H.id, at(2, "20:00")],
        ),
      ),
      /not a member/,
    );
    await expectError(
      as(db, H.members[0], (tx) =>
        tx.query(
          `insert into public.calendar_events (household_id, title, starts_at, created_by, updated_by) values ($1, 'x', now(), $2, $2)`,
          [H.id, H.members[0]],
        ),
      ),
      /permission denied/,
    );
    await expectError(
      as(db, null, (tx) =>
        tx.query(
          `select * from public.meal_counts($1, current_date, current_date)`,
          [H.id],
        ),
      ),
      /permission denied/,
    );
  });
});
