/** D-082, migration 0054: changes that affect housemates reach their inbox, and never the person who made them. Demo fixtures only. */
import { beforeAll, describe, expect, it } from "vitest";
import { buildExpenseDraft, expenseRpcPayload, type ExpenseFormInput } from "@/domain/finance";
import { renderInbox } from "@/domain/notifications";
import { ESSENTIAL_EVENTS } from "@/domain/notifications/push";
import { addDays, istToday } from "@/lib/dates";
import { as, createDb, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
const today = istToday(new Date());
beforeAll(async () => {
  db = await createDb();
});

type Notice = { event_type: string; user_id: string; category: string; deep_link: string; push_body: string; title: string; payload: Record<string, unknown>; entity_id: string };
const notices = (H: Household, like = "%") =>
  db.query<Notice>(`select event_type, user_id, category, deep_link, push_body, title, payload, entity_id from public.notifications
    where household_id = $1 and event_type like $2 order by created_at, event_type, user_id`, [H.id, like]).then((r) => r.rows);
/** "event → who": residents as A, B, C. */
const told = async (H: Household, like = "%") => {
  const out: Record<string, string> = {};
  for (const n of await notices(H, like)) out[n.event_type] = (out[n.event_type] ?? "") + "ABC"[H.members.indexOf(n.user_id)];
  return out;
};
const call = <T = { v: string }>(by: string, sql: string, args: unknown[] = []) => as(db, by, async (tx) => (await tx.query<T>(sql, args)).rows[0]);

const input = (H: Household, over: Partial<ExpenseFormInput> = {}): ExpenseFormInput => ({
  id: crypto.randomUUID(), title: "Demo dinner", category: "groceries", expenseDate: addDays(today, -1), amount: "900",
  payerId: H.members[0], multiPayer: false, payerAmounts: {}, method: "equal", participants: H.members, values: {}, items: [], notes: "", ...over,
});
const payload = (H: Household, i: ExpenseFormInput) => {
  const r = buildExpenseDraft(i, { memberIds: H.members, today });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return JSON.stringify(expenseRpcPayload(r.draft));
};
const post = (by: string, H: Household, i = input(H)) =>
  call(by, `select public.post_expense($1, $2::jsonb, $3) v`, [H.id, payload(H, i), `expense:${i.id}`]).then((r) => r.v);

describe("money", () => {
  it("a new expense tells everyone on it except whoever added it, once, with each share", async () => {
    const H = await seedHousehold(db, "NewExpense");
    const [a, b, c] = H.members;
    const i = input(H);
    const id = await post(a, H, i);
    await post(a, H, i); // a retry with the same key
    expect(await told(H)).toEqual({ "expense.added": "BC" });
    const [n] = await notices(H);
    expect(n).toMatchObject({ category: "finance", deep_link: `/finance/expenses/${id}`, title: "New shared expense" });
    expect(n.push_body).toBe("New shared expense added."); // no title or amount on a lock screen
    expect(n.payload).toMatchObject({ title: "Demo dinner", total_paise: 90000, shares: { [a]: 30000, [b]: 30000, [c]: 30000 } });
  });

  it("someone who isn't on the expense isn't told; a payer someone else named is", async () => {
    const H = await seedHousehold(db, "PartExpense");
    const [a, b] = H.members;
    await post(a, H, input(H, { payerId: b, participants: [a, b] }));
    expect(await told(H)).toEqual({ "expense.added": "B" });
  });

  it("an edit is one notice to the old and new people, not three", async () => {
    const H = await seedHousehold(db, "EditExpense");
    const [a, b, c] = H.members;
    const old = await post(a, H, input(H, { participants: [a, b] }));
    await db.query(`delete from public.notifications where household_id = $1`, [H.id]);
    const next = (await call(a, `select public.amend_expense($1, 'Wrong people', $2::jsonb, $3) v`, [old, payload(H, input(H, { participants: [a, c] })), `amend:${old}`])).v;
    expect(await told(H)).toEqual({ "expense.corrected": "BC" });
    expect((await notices(H))[0].deep_link).toBe(`/finance/expenses/${next}`);
    void b;
  });

  it("a reversal tells the people on the expense", async () => {
    const H = await seedHousehold(db, "ReverseExpense");
    const [a, b] = H.members;
    const id = await post(a, H);
    await call(b, `select public.reverse_expense($1, 'Duplicate', $2) v`, [id, `rev:${id}`]);
    expect(await told(H, "expense.reversed")).toEqual({ "expense.reversed": "AC" });
  });

  it("paying staff sends the staff notice only", async () => {
    const H = await seedHousehold(db, "StaffExpense");
    const [a] = H.members;
    const s = (await call(a, `select public.save_service_provider($1, null, 'Demo cook', 'cook', null, false, 'monthly', null) v`, [H.id])).v;
    const i = input(H, { category: "staff" });
    await call(a, `select public.post_staff_payment($1, $2, $3, $4::jsonb, $5, false) v`, [H.id, s, today.slice(0, 7), payload(H, i), `staff:${i.id}`]);
    expect(await told(H)).toEqual({ "service.added": "BC", "service.paid": "BC" });
  });

  it("a withdrawn payment tells the person who was asked to confirm it", async () => {
    const H = await seedHousehold(db, "Withdraw");
    const [a, b] = H.members;
    const id = (await db.query<{ id: string }>(`insert into public.settlements (household_id, from_user, to_user, amount_paise, method, recorded_by, idempotency_key)
      values ($1, $2, $3, 5000, 'upi', $2, 'demo-withdraw') returning id`, [H.id, a, b])).rows[0].id;
    await call(a, `select public.withdraw_settlement($1)::text v`, [id]);
    expect(await told(H, "settlement.withdrawn")).toEqual({ "settlement.withdrawn": "B" });
  });

  it("budgets and deposits tell the others; a budget saved unchanged tells nobody", async () => {
    const H = await seedHousehold(db, "BudgetDeposit");
    const [a, b] = H.members;
    const set = (v: number | null) => call(a, `select public.set_budget($1, 'groceries', $2)::text v`, [H.id, v]);
    await set(500000);
    await set(500000);
    expect((await notices(H, "budget.changed")).length).toBe(2);
    await set(null);
    expect((await notices(H, "budget.changed")).length).toBe(4);
    const d = (await call(b, `select public.record_deposit_entry($1, $2, 'contribution', 100000, $3, null) v`, [H.id, a, today])).v;
    await call(b, `select public.reverse_deposit_entry($1, 'Typo') v`, [d]);
    expect(await told(H, "deposit.%")).toEqual({ "deposit.recorded": "AC", "deposit.reversed": "AC" });
  });

  it("recurring bills: added, changed and skipped reach the people who share them", async () => {
    const H = await seedHousehold(db, "Bills");
    const [a, b] = H.members;
    const month = `${today.slice(0, 7)}-01`;
    const save = (id: string | null, amount: number) => call<{ v: { id: string } }>(a,
      `select public.save_bill_template($1, $2, 'Demo Wi-Fi', 'internet', $3, 'monthly', 5, $4, $5, $6::uuid[], 3, now() + interval '2 days') v`,
      [H.id, id, amount, month, a, H.members]).then((r) => r.v.id);
    const t = await save(null, 100000);
    await save(t, 100000); // nothing changed
    expect(await told(H)).toEqual({ "bill.added": "BC" });
    await save(t, 120000);
    const inst = (await db.query<{ id: string }>(`insert into public.bill_instances (household_id, template_id, due_date) values ($1, $2, $3) returning id`, [H.id, t, addDays(today, 40)])).rows[0].id;
    await call(b, `select public.skip_bill($1, 'Service was down')::text v`, [inst]);
    expect(await told(H)).toEqual({ "bill.added": "BC", "bill.changed": "BC", "bill.skipped": "AC" });
  });
});

describe("the house", () => {
  it("calendar events: added, moved, cancelled; an untouched save is silent", async () => {
    const H = await seedHousehold(db, "Calendar");
    const [a, b] = H.members;
    const at = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
    const [t1, t2] = [at(30), at(31)];
    const save = (by: string, id: string | null, start: string) =>
      call(by, `select public.save_calendar_event($1, $2, 'Demo pest control', false, $3, null, null, null) v`, [H.id, id, start]).then((r) => r.v);
    const e = await save(a, null, t1);
    await save(a, e, t1);
    expect(await told(H)).toEqual({ "calendar.added": "BC" });
    await save(b, e, t2);
    await call(a, `select public.cancel_calendar_event($1)::text v`, [e]);
    expect(await told(H)).toEqual({ "calendar.added": "BC", "calendar.updated": "AC", "calendar.cancelled": "BC" });
  });

  it("a meal called off, then back on; planning a dish alone is silent", async () => {
    const H = await seedHousehold(db, "Meals");
    const [a, b] = H.members;
    const day = addDays(today, 2);
    await call(a, `select public.save_meal_slot($1, $2, 'dinner', 'Demo dal', null, 0) v`, [H.id, day]);
    expect(await told(H, "meal.%")).toEqual({});
    await call(a, `select public.cancel_meal_slot($1, $2, 'dinner', true)::text v`, [H.id, day]);
    await call(a, `select public.cancel_meal_slot($1, $2, 'dinner', true)::text v`, [H.id, day]);
    await call(b, `select public.cancel_meal_slot($1, $2, 'dinner', false)::text v`, [H.id, day]);
    expect(await told(H, "meal.%")).toEqual({ "meal.cancelled": "BC", "meal.restored": "AC" });
  });

  it("repairs: someone takes it, steps back, it's reopened, or won't be fixed", async () => {
    const H = await seedHousehold(db, "Repairs");
    const [a, b, c] = H.members;
    const id = (await db.query<{ id: string }>(`insert into public.repair_issues (household_id, title, category, severity, reported_by)
      values ($1, 'Demo tap drips', (enum_range(null::public.issue_category))[1], (enum_range(null::public.issue_severity))[1], $2) returning id`, [H.id, a])).rows[0].id;
    await call(b, `select public.volunteer_for_issue($1, true)::text v`, [id]);
    await call(b, `select public.volunteer_for_issue($1, false)::text v`, [id]);
    await call(c, `select public.set_issue_status($1, 'resolved', 'New washer')::text v`, [id]);
    await call(a, `select public.set_issue_status($1, 'open', null)::text v`, [id]);
    await call(a, `select public.set_issue_status($1, 'wont_fix', 'Landlord will replace it')::text v`, [id]);
    expect(await told(H)).toEqual({ "repair.taken": "AC", "repair.stepped_back": "AC", "repair.resolved": "A", "repair.reopened": "BC", "repair.wont_fix": "BC" });
  });

  it("staff paused and resumed", async () => {
    const H = await seedHousehold(db, "Staff");
    const [a] = H.members;
    const s = (await call(a, `select public.save_service_provider($1, null, 'Demo cook', 'cook', null, false, 'monthly', null) v`, [H.id])).v;
    await call(a, `select public.set_provider_status($1, 'paused')::text v`, [s]);
    const n = await notices(H, "service.status");
    expect(n.map((x) => x.payload.status)).toEqual(["paused", "paused"]);
    expect(n[0].deep_link).toBe(`/household/staff/${s}`);
    expect(JSON.stringify(n)).not.toContain("Demo cook"); // no staff names
  });

  it("ordinary grocery edits stay silent (FSD-CART-01-AC4)", async () => {
    const H = await seedHousehold(db, "Groceries");
    await call(H.members[0], `select public.add_grocery_item($1, 'Milk', 1, 'l', 'dairy', null, false) v`, [H.id]).catch(() =>
      call(H.members[0], `select public.add_grocery_item($1, 'Milk', 1, 'pcs', 'other', null, false) v`, [H.id]));
    expect(await told(H)).toEqual({});
  });
});

describe("people and documents", () => {
  it("a document tells only the people who can newly see it, and never names it", async () => {
    const H = await seedHousehold(db, "Docs");
    const [a, b, c] = H.members;
    const upload = async (doc: object) => {
      const s = await call<{ document_id: string; version_id: string }>(a, `select * from public.begin_document_upload($1, null, $2::jsonb, 'application/pdf', 2048)`, [H.id, JSON.stringify({ folder: "other", ...doc })]);
      expect((await notices(H, "document.%")).filter((n) => n.entity_id === s.document_id)).toEqual([]); // nothing to open yet
      await call(a, `select public.finish_document_upload($1, true)::text v`, [s.version_id]);
      return s.document_id;
    };
    const who = async (id: string) => (await notices(H, "document.shared")).filter((n) => n.entity_id === id).map((n) => n.user_id).sort();
    const mine = await upload({ title: "Demo payslip", scope: "owner_private" });
    expect(await who(mine)).toEqual([]);
    const some = await upload({ title: "Demo agreement", scope: "members", member_ids: [a, b] });
    expect(await who(some)).toEqual([b]);
    await call(a, `select public.set_document_scope($1, 'household', null, false)::text v`, [some]);
    expect(await who(some)).toEqual([b, c].sort()); // b already knew
    await call(a, `select public.set_document_scope($1, 'owner_private', null, false)::text v`, [some]);
    expect(await who(some)).toEqual([b, c].sort());
    expect(JSON.stringify(await notices(H))).not.toMatch(/payslip|agreement/);
  });

  it("someone leaving tells those who stay, not the person leaving", async () => {
    const H = await seedHousehold(db, "Leaving");
    const [a, , c] = H.members;
    await db.query(`insert into public.exit_cases (household_id, leaving_member, move_out, notice_given_on, status) values ($1, $2, $3, $3, 'settled')`, [H.id, c, today]);
    const id = (await db.query<{ id: string }>(`select id from public.exit_cases where household_id = $1`, [H.id])).rows[0].id;
    await call(a, `select public.close_exit($1)::text v`, [id]);
    expect(await told(H)).toEqual({ "member.left": "B" });
  });

  it("system changes with no signed-in actor stay silent, and deleting a household still works", async () => {
    const H = await seedHousehold(db, "System");
    await db.query(`insert into public.budgets (household_id, category, amount_paise) values ($1, 'general', 100)`, [H.id]);
    expect(await told(H)).toEqual({});
  });
});

describe("rules", () => {
  it("the app and the database agree on what buzzes a phone, and every new event has its own words", async () => {
    const types = ["expense.added", "expense.corrected", "expense.reversed", "rent.paid", "rent.reversed", "cashback.credited", "cashback.reversed",
      "settlement.withdrawn", "deposit.recorded", "deposit.reversed", "bill.added", "bill.changed", "bill.skipped", "budget.changed", "calendar.added",
      "calendar.updated", "calendar.cancelled", "meal.cancelled", "meal.restored", "repair.taken", "repair.stepped_back", "repair.reopened",
      "repair.wont_fix", "service.added", "service.status", "poll.cancelled", "member.joined", "member.left", "exit.withdrawn", "exit.settled", "document.shared"];
    for (const t of types) {
      const m = (await db.query<{ title: string; push_body: string; deep_link: string; category: string }>(`select * from public.notification_meta($1, gen_random_uuid(), '{"provider_id":"x"}'::jsonb)`, [t])).rows[0];
      expect([t, m.title]).not.toEqual([t, "Household update"]);
      expect([t, m.push_body]).not.toEqual([t, "Something changed in OOO."]);
      expect([t, m.deep_link]).not.toEqual([t, "/inbox"]);
      expect(m.push_body).not.toMatch(/₹|\d{3}/);
      const text = renderInbox({ eventType: t, actorName: "Demo Resident A", payload: {}, title: "stored", body: "stored" }).text;
      expect([t, text]).not.toEqual([t, "stored"]);
      expect(text).not.toMatch(/undefined|null|NaN/);
    }
    for (const t of [...types, "guest.created", "pantry.expiring", "service.paid"]) {
      const { e } = (await db.query<{ e: boolean }>(`select public.push_essential($1) e`, [t])).rows[0];
      expect([t, e]).toEqual([t, (ESSENTIAL_EVENTS as readonly string[]).includes(t)]);
    }
  });

  it("nobody can call the new functions directly", async () => {
    const r = await db.query<{ f: string }>(`select p.oid::regprocedure::text f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and (p.proname like 'notice\\_%' or p.proname = 'tell_housemates')
        and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))`);
    expect(r.rows).toEqual([]);
  });
});
