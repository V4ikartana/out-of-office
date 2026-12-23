/** Edit an expense (D-059, migration 0037): reverse + repost in one go, never an edit in place. */
import { beforeAll, describe, expect, it } from "vitest";
import { buildExpenseDraft, expenseRpcPayload, type ExpenseFormInput } from "@/domain/finance";
import { addDays, istToday } from "@/lib/dates";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
const today = istToday(new Date());
beforeAll(async () => {
  db = await createDb();
});

const input = (hh: Household, amount: string, over: Partial<ExpenseFormInput> = {}): ExpenseFormInput => ({
  id: crypto.randomUUID(), title: "Demo dinner", category: "groceries", expenseDate: addDays(today, -1), amount,
  payerId: hh.members[0], multiPayer: false, payerAmounts: {}, method: "equal", participants: hh.members, values: {}, items: [], notes: "", ...over,
});
const payload = (hh: Household, i: ExpenseFormInput) => {
  const r = buildExpenseDraft(i, { memberIds: hh.members, today });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return JSON.stringify(expenseRpcPayload(r.draft));
};
const post = (by: string, hh: Household, i: ExpenseFormInput) =>
  as(db, by, async (tx) => (await tx.query<{ id: string }>(`select public.post_expense($1, $2::jsonb, $3) id`, [hh.id, payload(hh, i), `expense:${i.id}`])).rows[0].id);
const amend = (by: string, hh: Household, old: string, i: ExpenseFormInput, reason = "Wrong amount") =>
  as(db, by, async (tx) => (await tx.query<{ id: string }>(`select public.amend_expense($1, $2, $3::jsonb, $4) id`, [old, reason, payload(hh, i), `amend:${old}`])).rows[0].id);
const balance = (by: string, hh: Household, user: string) =>
  as(db, by, async (tx) => Number((await tx.query<{ s: string }>(`select coalesce(sum(amount_paise),0)::text s from public.ledger_entries where household_id = $1 and user_id = $2`, [hh.id, user])).rows[0].s));

describe("edit an expense (D-059)", () => {
  it("reverses the original and posts the correction, linked both ways, and a retry is harmless", async () => {
    const H = await seedHousehold(db, "Amend");
    const [a, b] = H.members;
    const old = await post(a, H, input(H, "900"));
    const fixed = input(H, "1200");
    const next = await amend(b, H, old, fixed);
    expect(await amend(b, H, old, fixed)).toBe(next);
    const rows = await as(db, a, (tx) =>
      tx.query(`select id, status::text, total_paise::int, replaces_expense_id, replaced_by_expense_id from public.expenses where id in ($1, $2) order by total_paise`, [old, next]));
    expect(rows.rows).toEqual([
      { id: old, status: "reversed", total_paise: 90000, replaces_expense_id: null, replaced_by_expense_id: next },
      { id: next, status: "posted", total_paise: 120000, replaces_expense_id: old, replaced_by_expense_id: null },
    ]);
    expect(await balance(a, H, a)).toBe(80000); // paid 1200, owes 400 of it
  });

  it("is only for people on the expense, not twice, and needs a reason", async () => {
    const H = await seedHousehold(db, "AmendGuard");
    const [a, b, c] = H.members;
    const old = await post(a, H, input(H, "600", { participants: [a, b] }));
    await expectError(amend(c, H, old, input(H, "700")), /paid for or shares/);
    await expectError(amend(a, H, old, input(H, "700"), "  "), /say what changed/);
    await amend(a, H, old, input(H, "700"));
    const second = await post(a, H, input(H, "300"));
    await as(db, a, (tx) => tx.query(`select public.reverse_expense($1, 'Duplicate', 'rev-x')`, [second]));
    await expectError(amend(a, H, second, input(H, "400")), /already reversed/);
    const other = await seedHousehold(db, "AmendOther");
    await expectError(amend(other.members[0], H, old, input(H, "800")), /not a member|42501/i);
  });
});
