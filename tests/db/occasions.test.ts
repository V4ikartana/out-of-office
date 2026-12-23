/** Days off, festivals and birthdays (D-087, migrations 0056 to 0058). Invented names and dates only. */
import { beforeAll, describe, expect, it } from "vitest";
import { bestBridge, birthdayOn, nextBirthday, type Holiday } from "@/domain/occasions";
import { LOOKS } from "@/domain/occasions/looks";
import { renderInbox } from "@/domain/notifications";
import { ESSENTIAL_EVENTS } from "@/domain/notifications/push";
import { addDays, istToday } from "@/lib/dates";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
const today = istToday(new Date());
beforeAll(async () => {
  db = await createDb();
});
const call = (by: string, sql: string, args: unknown[] = []) => as(db, by, (tx) => tx.query<Record<string, unknown>>(sql, args)).then((r) => r.rows);
const item = (first: string, over: object = {}) => ({ name: "Demo Day", first_day: first, last_day: first, look: "dayoff", office_closed: true, ...over });
const add = (H: Household, items: object[], by = H.members[0]) => call(by, `select public.add_holidays($1, $2::jsonb) n`, [H.id, JSON.stringify(items)]);
const only = async (H: Household) => (await db.query<{ id: string }>(`select id from public.holidays where household_id = $1 order by first_day limit 1`, [H.id])).rows[0].id;
const told = (H: Household, type: string) =>
  db.query<{ user_id: string }>(`select user_id from public.notifications where household_id = $1 and event_type = $2`, [H.id, type]).then((r) => r.rows.map((x) => "ABC"[H.members.indexOf(x.user_id)]).sort().join(""));
/** Runs the reminders as if it were this time in India. */
const tick = (H: Household, day: string, time: string) => db.query(`select public.occasions_tick($1, ($2 || ' ' || $3 || '+05:30')::timestamptz)`, [H.id, day, time]);
/** The first weekday of this kind (1 = Monday) at least `ahead` days away. */
const next = (isodow: number, ahead = 30) => {
  let d = addDays(today, ahead);
  while ((new Date(`${d}T00:00:00Z`).getUTCDay() || 7) !== isodow) d = addDays(d, 1);
  return d;
};
const setBirthday = (H: Household, who: number, day: string | null) =>
  call(H.members[who], `select public.set_my_birthday($1, $2, $3)`, [H.id, day && Number(day.slice(5, 7)), day && Number(day.slice(8))]);

describe("the list", () => {
  it("any resident adds, changes and removes days, and it's in the activity record", async () => {
    const H = await seedHousehold(db, "OccList");
    const [a, b, c] = H.members;
    expect((await add(H, [item(addDays(today, 10)), item(addDays(today, 20), { name: "Demo Fest", office_closed: false, look: "festival" })]))[0].n).toBe(2);
    const id = await only(H);
    await call(b, `select public.update_holiday($1, 'Demo Break', $2, $3, 'diwali', true)`, [id, addDays(today, 11), addDays(today, 12)]);
    expect((await call(c, `select name, look from public.holidays where id = $1`, [id]))[0]).toEqual({ name: "Demo Break", look: "diwali" });
    await call(c, `select public.remove_holiday($1)`, [id]);
    const log = await call(a, `select action from public.audit_events where household_id = $1 and entity_type = 'holiday'`, [H.id]);
    expect(log.map((l) => l.action).sort()).toEqual(["holiday.added", "holiday.added", "holiday.changed", "holiday.removed"]);
  });
  it("refuses overlaps, past days, long runs and bad names, and adds nothing from a list with a mistake", async () => {
    const H = await seedHousehold(db, "OccBad");
    await add(H, [item(addDays(today, 10), { last_day: addDays(today, 12) })]);
    await expectError(add(H, [item(addDays(today, 30)), item(addDays(today, 12))]), /overlaps/);
    await expectError(add(H, [item(addDays(today, -1))]), /out of range/);
    await expectError(add(H, [item(addDays(today, 40), { last_day: addDays(today, 47) })]), /check constraint/);
    await expectError(add(H, [item(addDays(today, 40), { name: "  " })]), /check constraint/);
    expect((await db.query(`select 1 from public.holidays where household_id = $1`, [H.id])).rows).toHaveLength(1);
  });
  it("another household sees nothing and can change nothing", async () => {
    const H = await seedHousehold(db, "OccMine");
    const outsider = (await seedHousehold(db, "OccOther")).members[0];
    await add(H, [item(today)]);
    const id = await only(H);
    await call(H.members[0], `select public.set_holiday_answer($1, 'in')`, [id]);
    await call(H.members[0], `select public.add_holiday_idea($1, gen_random_uuid(), 'Demo lunch')`, [id]);
    await call(H.members[0], `select public.send_holiday_wish($1)`, [id]);
    for (const t of ["holidays", "holiday_answers", "holiday_ideas", "holiday_idea_votes", "holiday_wishes"]) {
      expect(await call(H.members[1], `select 1 from public.${t}`), t).toHaveLength(1);
      expect(await call(outsider, `select 1 from public.${t}`), t).toHaveLength(0);
      await expectError(call(H.members[0], `delete from public.${t}`), /permission denied/);
    }
    for (const sql of [`remove_holiday($1)`, `set_holiday_answer($1, 'in')`, `send_holiday_wish($1)`, `add_holiday_idea($1, gen_random_uuid(), 'x')`])
      await expectError(call(outsider, `select public.${sql}`, [id]), /not a member/);
  });
});

describe("who's in", () => {
  it("answers change, clear and close when the day is over; ideas and wishes count once", async () => {
    const H = await seedHousehold(db, "OccIn");
    const [a, b] = H.members;
    await add(H, [item(addDays(today, 3), { name: "Diwali", look: "diwali" })]);
    const id = await only(H);
    await call(a, `select public.set_holiday_answer($1, 'in')`, [id]);
    await call(a, `select public.set_holiday_answer($1, 'maybe')`, [id]);
    expect(await call(b, `select answer from public.holiday_answers`)).toEqual([{ answer: "maybe" }]);
    await call(a, `select public.set_holiday_answer($1, null)`, [id]);
    expect(await call(b, `select 1 from public.holiday_answers`)).toHaveLength(0);

    const idea = crypto.randomUUID();
    for (let i = 0; i < 2; i++) await call(a, `select public.add_holiday_idea($1, $2, ' Demo lunch ')`, [id, idea]);
    await call(b, `select public.set_holiday_idea_vote($1, true)`, [idea]);
    expect(await call(b, `select 1 from public.holiday_idea_votes`)).toHaveLength(2);
    expect(await told(H, "occasion.idea")).toBe("BC");
    await call(b, `select public.remove_holiday_idea($1)`, [idea]);
    expect(await call(b, `select body from public.holiday_ideas`)).toEqual([{ body: "Demo lunch" }]); // not theirs to remove
    await call(a, `select public.remove_holiday_idea($1)`, [idea]);
    expect(await call(b, `select 1 from public.holiday_ideas`)).toHaveLength(0);

    await expectError(call(a, `select public.send_holiday_wish($1)`, [id]), /not yet/);
    await db.query(`update public.holidays set first_day = $2, last_day = $2 where id = $1`, [id, today]);
    for (let i = 0; i < 2; i++) await call(a, `select public.send_holiday_wish($1)`, [id]);
    expect(await told(H, "occasion.wish")).toBe("BC");

    await db.query(`update public.holidays set first_day = $2, last_day = $2 where id = $1`, [id, addDays(today, -1)]);
    await expectError(call(a, `select public.set_holiday_answer($1, 'in')`, [id]), /over/);
    await expectError(call(a, `select public.send_holiday_wish($1)`, [id]), /over/);
  });
});

describe("reminders", () => {
  it("three days before at ten, once, and never late", async () => {
    const H = await seedHousehold(db, "OccSoon");
    const mon = next(1);
    await add(H, [item(mon, { name: "Holi", look: "holi" })]);
    await tick(H, addDays(mon, -3), "09:59");
    expect(await told(H, "occasion.soon")).toBe("");
    await tick(H, addDays(mon, -3), "13:00"); // added too late for this one: skipped
    expect(await told(H, "occasion.soon")).toBe("");
    for (const t of ["10:00", "10:15"]) await tick(H, addDays(mon, -3), t);
    expect(await told(H, "occasion.soon")).toBe("ABC");
    const n = (await db.query<{ push_body: string; deep_link: string; category: string }>(`select push_body, deep_link, category from public.notifications where household_id = $1 limit 1`, [H.id])).rows[0];
    expect(n).toEqual({ push_body: "Monday is off. Any plans?", deep_link: `/household/days-off/${await only(H)}`, category: "occasions" });
  });
  it("on the day at eight, for office holidays on weekdays only, once per holiday", async () => {
    const H = await seedHousehold(db, "OccDay");
    const thu = next(4), sat = next(6, 40), wed = next(3, 50);
    await add(H, [item(thu, { last_day: addDays(thu, 1) }), item(sat), item(wed, { office_closed: false })]);
    for (const d of [sat, wed]) for (const t of ["08:00", "10:00"]) await tick(H, d, t);
    expect(await told(H, "occasion.today")).toBe("");
    for (const d of [thu, addDays(thu, 1)]) await tick(H, d, "08:05");
    expect(await told(H, "occasion.today")).toBe("ABC");
  });
  it("starts on the first office day when a holiday begins on a weekend", async () => {
    const H = await seedHousehold(db, "OccSun");
    const sun = next(7);
    await add(H, [item(sun, { last_day: addDays(sun, 1) })]);
    await tick(H, sun, "08:05");
    expect(await told(H, "occasion.today")).toBe("");
    await tick(H, addDays(sun, 1), "08:05");
    expect(await told(H, "occasion.today")).toBe("ABC");
  });
  it("a festival never sounds like a day off, and a quiet day asks nothing", async () => {
    const H = await seedHousehold(db, "OccFest");
    const tue = next(2);
    await add(H, [item(tue, { office_closed: false, name: "Demo Fest", look: "festival" }), item(addDays(tue, 7), { name: "Good Friday", look: "goodfriday" })]);
    await tick(H, addDays(tue, -3), "10:00");
    await tick(H, addDays(tue, 4), "10:00");
    const push = await db.query<{ push_body: string }>(`select distinct push_body from public.notifications where household_id = $1 order by 1`, [H.id]);
    expect(push.rows.map((p) => p.push_body)).toEqual(["A festival is coming up. Any plans?", "Tuesday is off."]);
  });
  it("suggests leave three weeks ahead, once for two holidays in one break", async () => {
    const H = await seedHousehold(db, "OccBridge");
    const mon = next(1);
    await add(H, [item(mon), item(addDays(mon, 4)), item(addDays(mon, 14))]);
    for (const d of [mon, addDays(mon, 4), addDays(mon, 14)]) await tick(H, addDays(d, -21), "10:00");
    expect(await told(H, "occasion.bridge")).toBe("ABC");
    expect((await db.query(`select push_body from public.notifications where household_id = $1 and event_type = 'occasion.bridge' limit 1`, [H.id])).rows[0]).toEqual({ push_body: "Take 3 days off and get 9 in a row." });
  });
  it("works out the same leave as the app", async () => {
    const H = await seedHousehold(db, "OccSame");
    const start = next(1, 60);
    for (const pattern of [[0], [1], [2], [3], [4], [5], [0, 4], [1, 3], [2, 9], [4, 7], [0, 2, 4], [3, 8, 10]]) {
      await db.query(`delete from public.holidays where household_id = $1`, [H.id]);
      await add(H, pattern.map((d) => item(addDays(start, d))));
      const all = pattern.map((d): Holiday => ({ id: String(d), name: "Demo", firstDay: addDays(start, d), lastDay: addDays(start, d), look: "dayoff", officeClosed: true }));
      for (const h of all) {
        const sql = (await db.query<{ leave: number; days: number; f: string; t: string }>(`select leave, days, from_day::text f, to_day::text t from public.holiday_bridge($1, $2, $2)`, [H.id, h.firstDay])).rows[0];
        const ts = bestBridge(h, all);
        expect(sql ?? null, `${pattern} ${h.id}`).toEqual(ts && { leave: ts.leave.length, days: ts.days, f: ts.from, t: ts.to });
      }
    }
  });
  it("uses the same quiet days as the app, and has words for every kind", async () => {
    const src = (await db.query<{ s: string }>(`select prosrc s from pg_proc where proname = 'occasions_tick'`)).rows[0].s;
    const quiet = Object.entries(LOOKS).filter(([, l]) => "quiet" in l).map(([k]) => k).sort();
    expect(src.match(/array\[([^\]]+)\]; -- as in/)![1].replace(/[' ]/g, "").split(",").sort()).toEqual(quiet);
    for (const t of ["occasion.bridge", "occasion.soon", "occasion.today", "occasion.wish", "occasion.idea", "birthday.soon", "birthday.today", "birthday.yours"]) {
      const m = (await db.query<{ title: string; push_body: string; deep_link: string; category: string; e: boolean }>(`select *, public.push_essential($1) e from public.notification_meta($1, gen_random_uuid(), '{}')`, [t])).rows[0];
      expect([t, m.title]).not.toEqual([t, "Household update"]);
      expect([t, m.category, m.e]).toEqual([t, "occasions", (ESSENTIAL_EVENTS as readonly string[]).includes(t)]);
      expect(m.deep_link).not.toBe("/inbox");
      expect(renderInbox({ eventType: t, actorName: "Demo Resident A", payload: {}, title: "stored", body: "stored" }).text).not.toMatch(/undefined|null|NaN/);
    }
  });
});

describe("birthdays", () => {
  /** Resident A's birthday is `away` days from today, and B and C have planned it. */
  const planned = async (label: string, away: number) => {
    const H = await seedHousehold(db, label);
    const [a, b, c] = H.members;
    await setBirthday(H, 0, addDays(today, away));
    const idea = crypto.randomUUID();
    await call(b, `select public.add_birthday_idea($1, $2, $3, 'Demo cake')`, [H.id, a, idea]);
    await call(c, `select public.set_birthday_idea_vote($1, true)`, [idea]);
    await call(c, `select public.set_birthday_plan($1, $2, 'Demo dinner', '8 pm', 'Demo terrace')`, [H.id, a]);
    await call(b, `select public.set_birthday_note($1, $2, 'Demo note')`, [H.id, a]);
    return { H, a, b, c, idea };
  };
  const SPACE = ["birthday_ideas", "birthday_idea_votes", "birthday_plans", "birthday_notes"];
  const seen = async (who: string) => Object.fromEntries(await Promise.all(SPACE.map(async (t) => [t, (await call(who, `select 1 from public.${t}`)).length])));

  it("the person can't see or touch their own planning before the day", async () => {
    const { H, a, b, c, idea } = await planned("BdaySecret", 5);
    expect(await seen(b)).toEqual({ birthday_ideas: 1, birthday_idea_votes: 2, birthday_plans: 1, birthday_notes: 1 });
    expect(await seen(c)).toEqual(await seen(b));
    expect(await seen(a)).toEqual({ birthday_ideas: 0, birthday_idea_votes: 0, birthday_plans: 0, birthday_notes: 0 });
    for (const [sql, args] of [
      [`add_birthday_idea($1, $2, gen_random_uuid(), 'x')`, [H.id, a]],
      [`set_birthday_plan($1, $2, 'x', null, null)`, [H.id, a]],
      [`set_birthday_note($1, $2, 'x')`, [H.id, a]],
    ] as const)
      await expectError(call(a, `select public.${sql}`, [...args]), /planning is not open/);
    await expectError(call(a, `select public.set_birthday_idea_vote($1, true)`, [idea]), /not a member/); // the same as an idea that doesn't exist
    await expectError(call(a, `select public.set_birthday_idea_vote(gen_random_uuid(), true)`), /not a member/);
  });
  it("leaves no trace anywhere they can look", async () => {
    const { H, a } = await planned("BdayTrace", 7);
    await tick(H, today, "10:00");
    expect(await told(H, "birthday.soon")).toBe("BC");
    expect(await call(a, `select 1 from public.notifications`)).toHaveLength(0);
    expect(await call(a, `select 1 from public.audit_events where household_id = $1`, [H.id])).toHaveLength(0);
    await expectError(call(a, `select 1 from public.event_outbox`), /permission denied/);
  });
  it("on the day they see the plan and notes, never the ideas, for a week", async () => {
    const { H, a, b } = await planned("BdayDay", 0);
    const open = { birthday_ideas: 0, birthday_idea_votes: 0, birthday_plans: 1, birthday_notes: 1 };
    expect(await seen(a)).toEqual(open);
    const move = (d: number) => Promise.all(["ideas", "plans", "notes"].map((t) => db.query(`update public.birthday_${t} set on_day = $2 where household_id = $1`, [H.id, addDays(today, d)])));
    await move(-7);
    expect(await seen(a)).toEqual(open);
    await move(-8);
    expect((await seen(a)).birthday_notes).toBe(0);
    await move(-30);
    await tick(H, today, "03:00");
    expect((await seen(b)).birthday_notes).toBe(1);
    await move(-31);
    await tick(H, today, "03:00");
    expect(await seen(b)).toEqual({ birthday_ideas: 0, birthday_idea_votes: 0, birthday_plans: 0, birthday_notes: 0 });
  });
  it("moving a birthday to today can't be used to peek", async () => {
    const { H, a } = await planned("BdayPeek", 9);
    await setBirthday(H, 0, today);
    expect((await seen(a)).birthday_notes).toBe(0);
    expect((await db.query(`select 1 from public.birthday_notes where person_id = $1`, [a])).rows).toHaveLength(0);
  });
  it("saving the same date again keeps the plan", async () => {
    const { H, b } = await planned("BdaySame", 9);
    await setBirthday(H, 0, addDays(today, 9));
    expect((await seen(b)).birthday_plans).toBe(1);
  });
  it("a connected AI agent can't read it, even for someone planning it", async () => {
    const { b } = await planned("BdayAgent", 3);
    const rows = await db.transaction(async (tx) => {
      await tx.exec(`set local role authenticated`);
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: b, role: "authenticated", client_id: "demo-agent" })]);
      return Promise.all(SPACE.map(async (t) => (await tx.query(`select 1 from public.${t}`)).rows.length));
    });
    expect(rows).toEqual([0, 0, 0, 0]);
  });
  it("opens two weeks ahead, for people who live here", async () => {
    const H = await seedHousehold(db, "BdayEarly");
    const outsider = (await seedHousehold(db, "BdayOut")).members[0];
    const note = (by: string) => call(by, `select public.set_birthday_note($1, $2, 'Demo note')`, [H.id, H.members[0]]);
    await setBirthday(H, 0, addDays(today, 15));
    await expectError(note(H.members[1]), /planning is not open/);
    await setBirthday(H, 0, addDays(today, 14));
    await note(H.members[1]);
    await expectError(note(outsider), /not a member/);
    for (const t of ["birthdays", ...SPACE]) expect(await call(outsider, `select 1 from public.${t}`), t).toHaveLength(0);
  });
  it("greets them in the morning and tells the others", async () => {
    const H = await seedHousehold(db, "BdayMorning");
    await setBirthday(H, 1, today);
    for (const t of ["08:00", "08:15"]) await tick(H, today, t);
    expect([await told(H, "birthday.yours"), await told(H, "birthday.today")]).toEqual(["B", "AC"]);
    const body = await db.query<{ push_body: string }>(`select push_body from public.notifications where household_id = $1`, [H.id]);
    expect(JSON.stringify(body.rows)).not.toMatch(/Demo Resident/);
  });
  it("goes when they remove it or move out", async () => {
    const one = await planned("BdayGone", 4);
    await setBirthday(one.H, 0, null);
    expect(await seen(one.b)).toEqual({ birthday_ideas: 0, birthday_idea_votes: 0, birthday_plans: 0, birthday_notes: 0 });
    const two = await planned("BdayLeft", 4);
    await db.query(`update public.memberships set status = 'left', left_at = now() where user_id = $1`, [two.a]);
    expect((await db.query(`select 1 from public.birthdays where user_id = $1`, [two.a])).rows).toHaveLength(0);
    expect((await seen(two.b)).birthday_notes).toBe(0);
  });
  it("keeps 29 February, the same way as the app", async () => {
    for (const [m, d, from] of [[2, 29, "2027-01-01"], [2, 29, "2027-03-01"], [12, 31, "2027-12-31"], [1, 1, "2027-12-31"]] as const) {
      const r = await db.query<{ a: string; b: string }>(`select public.birthday_on($1, $2, 2027)::text a, public.next_birthday($1, $2, $3)::text b`, [m, d, from]);
      expect(r.rows[0]).toEqual({ a: birthdayOn(m, d, 2027), b: nextBirthday(m, d, from) });
    }
    const H = await seedHousehold(db, "BdayLeap");
    await call(H.members[0], `select public.set_my_birthday($1, 2, 29)`, [H.id]);
    await expectError(call(H.members[0], `select public.set_my_birthday($1, 2, 30)`, [H.id]), /date/);
  });
});
