/** "Usual month" comparison (D-070, migration 0046). Demo fixtures only. */
import { beforeAll, describe, expect, it } from "vitest";
import { buildExpenseDraft, expenseRpcPayload, type ExpenseFormInput } from "@/domain/finance";
import { istToday } from "@/lib/dates";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
const today = istToday(new Date());
const thisMonth = `${today.slice(0, 7)}-01`;
const monthBefore = (n: number) => {
  const d = new Date(`${thisMonth}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - n);
  return d.toISOString().slice(0, 10);
};
beforeAll(async () => {
  db = await createDb();
});

async function spend(H: Household, date: string, amount: string, category: string) {
  const r = buildExpenseDraft(
    { id: crypto.randomUUID(), title: "Demo spend", category, expenseDate: date, amount, payerId: H.members[0], multiPayer: false, payerAmounts: {}, method: "equal", participants: H.members, values: {}, items: [], notes: "" } as ExpenseFormInput,
    { memberIds: H.members, today },
  );
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  await as(db, H.members[0], (tx) => tx.query(`select public.post_expense($1, $2::jsonb, $3)`, [H.id, JSON.stringify(expenseRpcPayload(r.draft)), `e:${r.draft.id}`]));
}
const compare = (by: string, H: Household, month: string) =>
  as(db, by, async (tx) => (await tx.query<{ category: string; month_paise: string; usual_paise: string | null; usual_count: number }>(`select * from public.usual_month_comparison($1, $2)`, [H.id, month])).rows);
const mark = (by: string, H: Household, month: string, on = true) => as(db, by, (tx) => tx.query(`select public.set_usual_month($1, $2, $3)`, [H.id, month, on]));

describe("usual month comparison (D-070)", () => {
  it("averages the marked months per category and compares this month", async () => {
    const H = await seedHousehold(db, "Usual");
    const [a, b] = H.members;
    await spend(H, monthBefore(2), "900", "groceries");
    await spend(H, monthBefore(1), "1500", "groceries");
    await spend(H, monthBefore(1), "300", "wifi");
    await spend(H, today, "1000", "groceries");
    // Nothing marked: no comparison is invented.
    expect((await compare(a, H, thisMonth)).every((r) => r.usual_paise === null)).toBe(true);
    await mark(a, H, monthBefore(2));
    await mark(b, H, monthBefore(1));
    await mark(b, H, monthBefore(1)); // idempotent
    const rows = await compare(a, H, thisMonth);
    expect(rows.map((r) => [r.category, Number(r.month_paise), Number(r.usual_paise), r.usual_count])).toEqual([
      ["groceries", 100000, 120000, 2],
      ["wifi", 0, 15000, 2],
    ]);
    // Looking at a usual month itself leaves it out of its own average.
    const own = await compare(a, H, monthBefore(1));
    expect(Number(own.find((r) => r.category === "groceries")?.usual_paise)).toBe(90000);
  });

  it("only finished months, unmarking works, audit kept, other households can't see or mark", async () => {
    const H = await seedHousehold(db, "UsualRules");
    const other = await seedHousehold(db, "UsualOther");
    const [a, b] = H.members;
    await expectError(mark(a, H, thisMonth), /finished month/);
    await expectError(mark(a, H, `${thisMonth.slice(0, 8)}15`), /first of the month/);
    await expectError(mark(other.members[0], H, monthBefore(1)), /member|42501/);
    await mark(a, H, monthBefore(1));
    const seen = (by: string) => as(db, by, async (tx) => (await tx.query(`select month from public.usual_months where household_id = $1`, [H.id])).rows.length);
    expect(await seen(b)).toBe(1);
    expect(await seen(other.members[0])).toBe(0);
    await mark(b, H, monthBefore(1), false);
    expect(await seen(a)).toBe(0);
    const audit = await db.query<{ action: string }>(`select action from public.audit_events where household_id = $1 and action like 'finance.usual%' order by created_at`, [H.id]);
    expect(audit.rows.map((r) => r.action)).toEqual(["finance.usual_month_marked", "finance.usual_month_unmarked"]);
    await expectError(as(db, a, (tx) => tx.query(`insert into public.usual_months (household_id, month, marked_by) values ($1, $2, $3)`, [H.id, monthBefore(3), a])), /permission|denied/);
  });
});
