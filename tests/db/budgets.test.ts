/**
 * Budgets (FSD §6.2, migration 0021). Expenses are posted through the real form payload, as the app does.
 * Demo fixtures only (D-015).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { buildExpenseDraft, expenseRpcPayload, type ExpenseFormInput } from "@/domain/finance";
import { istToday } from "@/lib/dates";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
const today = istToday(new Date());
const month = `${today.slice(0, 7)}-01`;
const deadline = () => new Date(Date.now() + 3 * 86_400_000).toISOString();

beforeAll(async () => {
  db = await createDb();
});

async function spend(H: Household, amount: string, category = "groceries") {
  const input: ExpenseFormInput = {
    id: crypto.randomUUID(), title: "Demo shop", category, expenseDate: today, amount, payerId: H.members[0],
    multiPayer: false, payerAmounts: {}, method: "equal", participants: H.members, values: {}, items: [], notes: "",
  };
  const r = buildExpenseDraft(input, { memberIds: H.members, today });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  await as(db, H.members[0], (tx) =>
    tx.query(`select public.post_expense($1, $2::jsonb, $3)`, [H.id, JSON.stringify(expenseRpcPayload(r.draft)), `expense:${r.draft.id}`]));
}
const setBudget = (by: string, H: Household, category: string, paise: number | null) =>
  as(db, by, (tx) => tx.query(`select public.set_budget($1, $2, $3)`, [H.id, category, paise]));
const status = (by: string, H: Household) =>
  as(db, by, async (tx) =>
    (await tx.query<{ category: string; budget_paise: number | null; committed: boolean; spent_paise: number }>(
      `select * from public.budget_vs_actual($1, $2)`, [H.id, month])).rows);
const notices = (H: Household) =>
  db.query<{ type: string; n: number }>(
    `select event_type type, count(*)::int n from public.notifications where household_id = $1 and event_type in ('budget.near', 'budget.over') group by 1 order by 1`, [H.id]).then((r) => r.rows);
const vote = (by: string, proposal: string) =>
  as(db, by, async (tx) => {
    const h = (await tx.query<{ h: string }>(`select payload_hash h from public.proposals where id = $1`, [proposal])).rows[0].h;
    return (await tx.query<{ s: string }>(`select public.respond_to_proposal($1, 'approve', $2, null) s`, [proposal, h])).rows[0].s;
  });

describe("budgets (FSD §6.2)", () => {
  it("compares spending with the budget and warns everyone once at 80% and once at 100%", async () => {
    const H = await seedHousehold(db, "BudgetWarn");
    await setBudget(H.members[1], H, "groceries", 1_000_00);
    await spend(H, "500");
    expect(await notices(H)).toEqual([]);
    await spend(H, "350"); // 85%
    await spend(H, "50"); // 90%: no second 80% notice
    await spend(H, "200"); // 110%
    await spend(H, "10");
    expect(await notices(H)).toEqual([{ type: "budget.near", n: 3 }, { type: "budget.over", n: 3 }]);
    expect(await status(H.members[2], H)).toEqual([{ category: "groceries", budget_paise: 1_000_00, committed: false, spent_paise: 1_110_00 }]);
  });

  it("lists categories with spending but no budget, and clears a tracking budget", async () => {
    const H = await seedHousehold(db, "BudgetList");
    await spend(H, "120", "wifi");
    await setBudget(H.members[0], H, "groceries", 500_00);
    expect((await status(H.members[0], H)).map((r) => [r.category, r.budget_paise])).toEqual([["groceries", 500_00], ["wifi", null]]);
    await setBudget(H.members[0], H, "groceries", null);
    expect((await status(H.members[0], H)).map((r) => r.category)).toEqual(["wifi"]);
  });

  it("changes an agreed budget only when everyone approves (FSD-GOV-02-AC5)", async () => {
    const H = await seedHousehold(db, "BudgetAgree");
    const [a, b, c] = H.members;
    const p = await as(db, a, async (tx) =>
      (await tx.query<{ id: string }>(`select public.propose_budget_commitment($1, 'electricity', 300000, null, $2) id`, [H.id, deadline()])).rows[0].id);
    expect(await vote(b, p)).toBe("open");
    expect(await status(a, H)).toEqual([]);
    expect(await vote(c, p)).toBe("approved");
    expect(await status(a, H)).toEqual([{ category: "electricity", budget_paise: 300000, committed: true, spent_paise: 0 }]);
    await expectError(setBudget(b, H, "electricity", 100), /proposal/);
    await expectError(setBudget(b, H, "electricity", null), /proposal/);
    await expectError(
      as(db, a, (tx) => tx.query(`select public.create_proposal($1, 'budget_commitment', 'x', null, '{}'::jsonb, now() + interval '1 day')`, [H.id])),
      /budgets page/,
    );
    await expectError(as(db, a, (tx) => tx.query(`select public.apply_budget_commitment($1)`, [p])), /permission/);
  });

  it("is shared with the household only and can't be written directly", async () => {
    const H = await seedHousehold(db, "BudgetIso");
    const other = await seedHousehold(db, "BudgetIsoOther");
    await setBudget(H.members[0], H, "groceries", 100_00);
    await expectError(as(db, other.members[0], (tx) => tx.query(`select * from public.budget_vs_actual($1, $2)`, [H.id, month])), /member/);
    const seen = await as(db, other.members[0], (tx) => tx.query(`select count(*)::int n from public.budgets where household_id = $1`, [H.id]));
    expect(seen.rows[0]).toEqual({ n: 0 });
    await expectError(as(db, H.members[1], (tx) => tx.query(`update public.budgets set committed = true where household_id = $1`, [H.id])), /permission/);
  });
});
