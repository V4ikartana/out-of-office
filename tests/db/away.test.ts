/** "I'm away" (D-089, migration 0059). Demo fixtures only. Works at any hour: it asks the database what the next meal is. */
import { beforeAll, describe, expect, it } from "vitest";
import { nextMeal } from "@/domain/away";
import { renderInbox } from "@/domain/notifications";
import { ESSENTIAL_EVENTS } from "@/domain/notifications/push";
import { addDays, istToday } from "@/lib/dates";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
const today = istToday(new Date());
const day = (n: number) => addDays(today, n);
beforeAll(async () => {
  db = await createDb();
});
const call = (by: string, sql: string, args: unknown[] = []) => as(db, by, (tx) => tx.query<Record<string, unknown>>(sql, args)).then((r) => r.rows);
const go = async (H: Household, who: number, first: string, firstMeal: string, back: string, backMeal: string) => {
  const id = crypto.randomUUID();
  await call(H.members[who], `select public.add_away($1, $2, $3, $4, $5, $6)`, [H.id, id, first, firstMeal, back, backMeal]);
  return id;
};
const back = (H: Household, who: number, id: string, date: string | null = null, meal: string | null = null) => call(H.members[who], `select public.change_away_back($1, $2, $3)`, [id, date, meal]);
const eat = (H: Household, who: number, date: string, meal: string, state: string) => call(H.members[who], `select public.set_meal_participation($1, $2, $3, $4)`, [H.id, date, meal, state]);
/** Residents in, for breakfast, lunch and dinner on each day. */
const counts = async (H: Household, from: string, to = from) => (await call(H.members[0], `select in_count from public.meal_counts($1, $2, $3)`, [H.id, from, to])).map((r) => r.in_count);
const told = (H: Household, type: string) =>
  db.query<{ user_id: string }>(`select user_id from public.notifications where household_id = $1 and event_type = $2`, [H.id, type]).then((r) => r.rows.map((x) => "ABC"[H.members.indexOf(x.user_id)]).sort().join(""));
const soon = async () => (await db.query<{ d: string; m: string }>(`select d::text, m::text from public.next_meal()`)).rows[0];

describe("being away (D-089)", () => {
  it("takes one resident out of every meal in between, including ones planned later", async () => {
    const H = await seedHousehold(db, "AwayMeals");
    await go(H, 0, day(5), "dinner", day(7), "lunch");
    expect(await counts(H, day(5), day(7))).toEqual([3, 3, 2, 2, 2, 2, 2, 3, 3]);
    await call(H.members[1], `select public.save_meal_slot($1, $2, 'lunch', 'Demo dal', null, 0)`, [H.id, day(6)]);
    expect(await counts(H, day(6))).toEqual([2, 2, 2]);
  });
  it("a meal chosen before is cleared; a meal chosen after wins", async () => {
    const H = await seedHousehold(db, "AwayWins");
    await eat(H, 0, day(5), "lunch", "in");
    await go(H, 0, day(5), "breakfast", day(6), "breakfast");
    expect(await counts(H, day(5))).toEqual([2, 2, 2]);
    await eat(H, 0, day(5), "dinner", "in");
    expect(await counts(H, day(5))).toEqual([2, 2, 3]);
  });
  it("moves, ends and cancels, and the meals follow", async () => {
    const H = await seedHousehold(db, "AwayMove");
    const id = await go(H, 0, day(5), "breakfast", day(7), "breakfast");
    await back(H, 0, id, day(6), "lunch");
    expect(await counts(H, day(5), day(6))).toEqual([2, 2, 2, 2, 3, 3]);
    await back(H, 0, id, day(8), "breakfast");
    expect(await counts(H, day(6), day(7))).toEqual([2, 2, 2, 2, 2, 2]);
    await expectError(back(H, 0, id, day(4), "lunch"), /back comes after away/);
    await back(H, 0, id);
    expect(await counts(H, day(5), day(7))).toEqual(Array(9).fill(3));
    expect(await call(H.members[0], `select 1 from public.away_periods`)).toHaveLength(0);
    await expectError(back(H, 0, id), /not found/);
  });
  it("meals past their cut-off change too, and are marked late; coming straight back undoes them", async () => {
    const H = await seedHousehold(db, "AwayLate");
    const n = await soon();
    const late = async () =>
      (await call(H.members[0], `select sum(late_changes)::int late, sum(3 - in_count)::int out from public.meal_counts($1, $2, $3)`, [H.id, today, day(1)]))[0];
    const closed = (await db.query<{ n: number }>(`select count(*)::int n from (select x::date d, m from generate_series($1::date, $1::date + 1, interval '1 day') x cross join unnest(enum_range(null::public.meal)) m) s
      where (d, m) >= ($2::date, $3::public.meal) and public.meal_cutoff(d, m) <= now()`, [today, n.d, n.m])).rows[0].n;
    const id = await go(H, 0, n.d, n.m, day(4), "lunch");
    expect((await late()).late).toBe(closed);
    await back(H, 0, id);
    expect(await late()).toEqual({ late: closed, out: 0 });
  });
  it("leaves someone who doesn't usually eat out of it", async () => {
    const H = await seedHousehold(db, "AwayDefault");
    await call(H.members[0], `select public.set_meal_default($1, 'out')`, [H.id]);
    const n = await soon();
    const id = await go(H, 0, n.d, n.m, day(3), "lunch");
    await back(H, 0, id);
    expect((await db.query(`select 1 from public.meal_participation where household_id = $1`, [H.id])).rows).toHaveLength(0);
  });
  it("refuses overlaps, the past, the wrong way round, too long and too many", async () => {
    const H = await seedHousehold(db, "AwayBad");
    await go(H, 0, day(5), "breakfast", day(7), "lunch");
    await expectError(go(H, 0, day(7), "breakfast", day(8), "lunch"), /overlaps/);
    await go(H, 0, day(7), "lunch", day(8), "lunch"); // straight after is fine
    await go(H, 1, day(5), "breakfast", day(6), "lunch"); // so is someone else
    await expectError(go(H, 0, day(-1), "dinner", day(1), "lunch"), /out of range/);
    await expectError(go(H, 0, day(368), "dinner", day(369), "dinner"), /out of range/);
    await expectError(go(H, 0, day(20), "lunch", day(20), "lunch"), /back comes after away/);
    await expectError(go(H, 0, day(20), "lunch", day(111), "lunch"), /too long/);
    for (let i = 0; i < 8; i++) await go(H, 0, day(20 + 2 * i), "lunch", day(20 + 2 * i), "dinner");
    await expectError(go(H, 0, day(60), "lunch", day(60), "dinner"), /plenty/);
  });
  it("saving twice adds it once", async () => {
    const H = await seedHousehold(db, "AwayTwice");
    const args = [H.id, crypto.randomUUID(), day(5), "lunch", day(6), "lunch"];
    for (let i = 0; i < 2; i++) await call(H.members[0], `select public.add_away($1, $2, $3, $4, $5, $6)`, args);
    expect(await call(H.members[0], `select 1 from public.away_periods`)).toHaveLength(1);
    expect(await told(H, "away.added")).toBe("BC");
  });
  it("only the resident changes their own; another household sees nothing; nobody writes directly", async () => {
    const H = await seedHousehold(db, "AwayMine");
    const outsider = (await seedHousehold(db, "AwayOther")).members[0];
    const id = await go(H, 0, day(5), "lunch", day(6), "lunch");
    await expectError(back(H, 1, id), /not found/);
    expect(await call(H.members[1], `select 1 from public.away_periods`)).toHaveLength(1);
    expect(await call(outsider, `select 1 from public.away_periods`)).toHaveLength(0);
    await expectError(call(outsider, `select public.add_away($1, gen_random_uuid(), $2, 'lunch', $3, 'lunch')`, [H.id, day(5), day(6)]), /not a member/);
    await expectError(call(H.members[0], `update public.away_periods set back_meal = 'dinner'`), /permission denied/);
    await expectError(call(H.members[0], `select public.is_away($1, $2, $3, 'lunch')`, [H.id, H.members[1], day(5)]), /permission denied/);
  });
  it("tells everyone once when nobody will be home, for just the shared stretch", async () => {
    const H = await seedHousehold(db, "AwayEmpty");
    await go(H, 0, day(5), "breakfast", day(8), "lunch");
    await go(H, 1, day(5), "dinner", day(9), "lunch");
    expect(await told(H, "away.empty")).toBe("");
    await go(H, 2, day(6), "lunch", day(7), "dinner");
    expect(await told(H, "away.empty")).toBe("ABC");
    const { payload } = (await db.query<{ payload: object }>(`select payload from public.event_outbox where household_id = $1 and event_type = 'away.empty'`, [H.id])).rows[0];
    expect(payload).toEqual({ from: day(6), from_meal: "lunch", back: day(7), back_meal: "dinner" });
  });
  it("leaves no history once they're back", async () => {
    const H = await seedHousehold(db, "AwayGone");
    await go(H, 0, day(5), "lunch", day(6), "lunch");
    await db.query(`select public.away_tick($1, ($2 || ' 23:59+05:30')::timestamptz)`, [H.id, day(6)]);
    expect(await call(H.members[1], `select 1 from public.away_periods`)).toHaveLength(1);
    await db.query(`select public.away_tick($1, ($2 || ' 00:05+05:30')::timestamptz)`, [H.id, day(7)]);
    for (const t of ["away_periods", "notifications", "event_outbox", "audit_events"])
      expect((await db.query(`select 1 from public.${t} where household_id = $1 ${t === "audit_events" ? "and entity_type like '%away%'" : t === "away_periods" ? "" : "and event_type like 'away.%'"}`, [H.id])).rows, t).toHaveLength(0);
  });
  it("the scheduled job runs it, and reminders skip someone away", async () => {
    const H = await seedHousehold(db, "AwayJob");
    await go(H, 0, day(5), "lunch", day(6), "lunch");
    await db.query(`update public.away_periods set first_date = $2, back_date = $3 where household_id = $1`, [H.id, day(-3), day(-1)]);
    await db.query(`select public.run_scheduled_jobs()`);
    expect((await db.query<{ failures: number }>(`select failures from public.scheduler_runs order by id desc limit 1`)).rows[0].failures).toBe(0);
    expect((await db.query(`select 1 from public.away_periods where household_id = $1`, [H.id])).rows).toHaveLength(0);
    const { prosrc } = (await db.query<{ prosrc: string }>(`select prosrc from pg_proc where proname = 'reminders_tick'`)).rows[0];
    expect(prosrc).toMatch(/not public\.is_away/);
  });
  it("agrees with the app about the next meal and about what buzzes", async () => {
    for (let h = 0; h < 24; h++) {
      const t = `2027-01-08T${String(h).padStart(2, "0")}:30:00Z`;
      const r = (await db.query<{ date: string; meal: string }>(`select d::text date, m::text meal from public.next_meal($1)`, [t])).rows[0];
      expect(r, t).toEqual(nextMeal(new Date(t)));
    }
    for (const e of ["away.added", "away.changed", "away.empty"])
      expect((await db.query<{ e: boolean }>(`select public.push_essential($1) e`, [e])).rows[0].e, e).toBe((ESSENTIAL_EVENTS as readonly string[]).includes(e));
  });
  it("reads properly in the inbox, and says little on a locked phone", async () => {
    const H = await seedHousehold(db, "AwayInbox");
    await go(H, 0, day(5), "dinner", day(7), "lunch");
    const n = (await db.query<{ event_type: string; title: string; body: string; push_body: string; deep_link: string; payload: Record<string, unknown> }>(
      `select event_type, title, body, push_body, deep_link, payload from public.notifications where household_id = $1 limit 1`, [H.id])).rows[0];
    expect(n.push_body).toBe("A flatmate will be away.");
    expect(n.deep_link).toBe("/household/away");
    const text = renderInbox({ eventType: n.event_type, title: n.title, body: n.body, payload: n.payload, actorName: "Demo Resident A" } as Parameters<typeof renderInbox>[0]).text;
    expect(text).toMatch(/^Demo Resident A is away from .+ dinner until .+ lunch\.$/);
  });
});
