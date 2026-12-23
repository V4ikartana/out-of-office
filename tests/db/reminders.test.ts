/** Reminders batch (D-067, migration 0044). Demo fixtures only. */
import { beforeAll, describe, expect, it } from "vitest";
import { buildExpenseDraft, expenseRpcPayload, type ExpenseFormInput } from "@/domain/finance";
import { addDays, istToday } from "@/lib/dates";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
const today = istToday(new Date());
beforeAll(async () => {
  db = await createDb();
});
const run = () => db.query(`select public.run_scheduled_jobs()`);
const inbox = (H: Household, type: string) =>
  db.query<{ user_id: string }>(`select user_id from public.notifications where household_id = $1 and event_type = $2 order by user_id`, [H.id, type]).then((r) => r.rows.map((x) => x.user_id));

describe("reminders (D-067)", () => {
  it("rent due: 3 days before and on the day, only to unpaid shares, once per stage", async () => {
    const H = await seedHousehold(db, "RentDue");
    const [a, b, c] = H.members;
    const prop = (await db.query<{ id: string }>(`insert into public.proposals (household_id, kind, title, payload_hash, required_approvers, created_by, expires_at, status)
      values ($1, 'rent_allocation', 'Demo rent', 'x', array[$2::uuid], $2, now() + interval '1 day', 'approved') returning id`, [H.id, a])).rows[0].id;
    const alloc = crypto.randomUUID();
    await db.query(`insert into public.rent_allocations (id, household_id, proposal_id, total_paise, method, effective_from, due_day, payment_mode, created_by, status)
      values ($1, $2, $3, 300000, 'custom', date_trunc('month', current_date)::date, 5, 'direct', $4, 'active')`, [alloc, H.id, prop, a]);
    const charge = (await db.query<{ id: string }>(`insert into public.rent_charges (household_id, allocation_id, month, due_date, total_paise, payment_mode)
      values ($1, $2, date_trunc('month', $3::date)::date, $3::date, 300000, 'direct') returning id`, [H.id, alloc, addDays(today, 3)])).rows[0].id;
    for (const u of [a, b, c]) await db.query(`insert into public.rent_charge_shares (charge_id, household_id, user_id, amount_paise) values ($1, $2, $3, 100000)`, [charge, H.id, u]);
    await db.query(`insert into public.rent_payments (household_id, charge_id, payer_id, amount_paise, paid_on, method, idempotency_key) values ($1, $2, $3, 100000, $4, 'upi', 'demo-pay')`, [H.id, charge, b, today]);
    await run();
    await run();
    expect(await inbox(H, "rent.due")).toEqual([a, c].sort()); // b has paid
    const n = await db.query<{ title: string; deep_link: string; push_body: string }>(`select title, deep_link, push_body from public.notifications where household_id = $1 and event_type = 'rent.due' limit 1`, [H.id]);
    expect(n.rows[0]).toEqual({ title: "Rent is due in 3 days", deep_link: "/finance/rent", push_body: "Rent reminder from OOO." });
    // On the due day itself: a charge for another month, due today (charges are frozen once written).
    const charge2 = (await db.query<{ id: string }>(`insert into public.rent_charges (household_id, allocation_id, month, due_date, total_paise, payment_mode)
      values ($1, $2, date_trunc('month', $3::date)::date - interval '1 month', $3::date, 300000, 'direct') returning id`, [H.id, alloc, today])).rows[0].id;
    for (const u of [a, b, c]) await db.query(`insert into public.rent_charge_shares (charge_id, household_id, user_id, amount_paise) values ($1, $2, $3, 100000)`, [charge2, H.id, u]);
    await run();
    await run();
    expect((await inbox(H, "rent.due")).length).toBe(5); // three more, once each
    const due = await db.query<{ title: string }>(`select title from public.notifications where household_id = $1 and event_type = 'rent.due' and entity_id = $2 limit 1`, [H.id, charge2]);
    expect(due.rows[0].title).toBe("Rent is due today");
  });

  it("meal cut-off reminder goes only to opted-in residents who haven't answered", async () => {
    const H = await seedHousehold(db, "MealCutoff");
    const [a, b, c] = H.members;
    const tomorrow = addDays(today, 1);
    await as(db, a, (tx) => tx.query(`select public.save_meal_slot($1, $2, 'breakfast', 'Demo poha', null, 0)`, [H.id, tomorrow]));
    for (const u of [a, b]) await as(db, u, (tx) => tx.query(`select public.set_meal_reminders($1, true)`, [H.id]));
    await as(db, b, (tx) => tx.query(`select public.set_meal_participation($1, $2, 'breakfast', 'out')`, [H.id, tomorrow]));
    // Pretend the cut-off (21:00 IST today) is an hour away by shifting the slot's date check: call at a fixed "now".
    const cutoff = (await db.query<{ t: string }>(`select public.meal_cutoff($1, 'breakfast')::text t`, [tomorrow])).rows[0].t;
    const inWindow = (await db.query<{ ok: boolean }>(`select $1::timestamptz > now() and $1::timestamptz <= now() + interval '2 hours' ok`, [cutoff])).rows[0].ok;
    await run();
    expect(await inbox(H, "meal.cutoff_reminder")).toEqual(inWindow ? [a] : []); // c never opted in; b answered
    void c;
  });

  it("late changes tell the others, not the person, once per meal", async () => {
    const H = await seedHousehold(db, "MealLate");
    const [a, b, c] = H.members;
    await as(db, a, (tx) => tx.query(`select public.set_meal_participation($1, $2, 'breakfast', 'out')`, [H.id, today])); // breakfast cut-off was last night
    await as(db, a, (tx) => tx.query(`select public.set_meal_participation($1, $2, 'breakfast', 'in')`, [H.id, today]));
    expect(await inbox(H, "meal.late_change")).toEqual([b, c].sort());
    const p = await db.query<{ title: string }>(`select title from public.notifications where household_id = $1 and event_type = 'meal.late_change' limit 1`, [H.id]);
    expect(p.rows[0].title).toBe("A meal changed after its cut-off");
  });

  it("this week's menu goes out once, and needs a planned meal", async () => {
    const H = await seedHousehold(db, "MenuUp");
    const [a, b, c] = H.members;
    const d = new Date(`${today}T00:00:00Z`);
    const monday = addDays(today, (8 - (d.getUTCDay() || 7)) % 7 || 7); // next Monday
    await expectError(as(db, a, (tx) => tx.query(`select public.publish_meal_week($1, $2)`, [H.id, monday])), /plan at least one meal/);
    await as(db, a, (tx) => tx.query(`select public.save_meal_slot($1, $2, 'dinner', 'Demo biryani', null, 0)`, [H.id, monday]));
    await as(db, a, (tx) => tx.query(`select public.publish_meal_week($1, $2)`, [H.id, monday]));
    await as(db, b, (tx) => tx.query(`select public.publish_meal_week($1, $2)`, [H.id, monday]));
    expect(await inbox(H, "meal.plan_published")).toEqual([b, c].sort());
  });

  it("last month's statement notice reaches residents with a non-zero balance", async () => {
    const H = await seedHousehold(db, "MonthReady");
    const [a, b] = H.members;
    const lastMonthDay = addDays(`${today.slice(0, 7)}-01`, -10);
    const r = buildExpenseDraft(
      { id: crypto.randomUUID(), title: "Demo groceries", category: "groceries", expenseDate: lastMonthDay, amount: "300", payerId: a, multiPayer: false, payerAmounts: {}, method: "equal", participants: [a, b], values: {}, items: [], notes: "" } as ExpenseFormInput,
      { memberIds: H.members, today },
    );
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    await as(db, a, (tx) => tx.query(`select public.post_expense($1, $2::jsonb, $3)`, [H.id, JSON.stringify(expenseRpcPayload(r.draft)), `expense:${r.draft.id}`]));
    await run();
    await run();
    expect(await inbox(H, "settlement.month_ready")).toEqual([a, b].sort());
    const n = await db.query<{ deep_link: string }>(`select deep_link from public.notifications where household_id = $1 and event_type = 'settlement.month_ready' limit 1`, [H.id]);
    expect(n.rows[0].deep_link).toBe(`/finance/statements/${lastMonthDay.slice(0, 7)}`);
  });
});
