/**
 * The private "my month" summary (migration 0024, D-042). Demo fixtures only (D-015).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { buildExpenseDraft, expenseRpcPayload, type ExpenseFormInput } from "@/domain/finance";
import { istToday } from "@/lib/dates";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
const today = istToday(new Date());
const month = `${today.slice(0, 7)}-01`;
beforeAll(async () => {
  db = await createDb();
});

function draft(H: Household, payer: string, people: string[], amount: string) {
  const input: ExpenseFormInput = {
    id: crypto.randomUUID(), title: "Groceries", category: "groceries", expenseDate: today, amount, payerId: payer,
    multiPayer: false, payerAmounts: {}, method: "equal", participants: people, values: {}, items: [], notes: "",
  };
  const r = buildExpenseDraft(input, { memberIds: H.members, today });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.draft;
}

describe("my month (BR-FIN-05 private summary)", () => {
  it("returns only the caller's own share, payments and settlements", async () => {
    const H = await seedHousehold(db, "MyMonth");
    const [a, b, c] = H.members;
    // a pays 900 split three ways; b pays 200 split between b and c.
    for (const [payer, people, amount] of [[a, H.members, "900"], [b, [b, c], "200"]] as const) {
      const d = draft(H, payer, [...people], amount);
      await as(db, payer, (tx) => tx.query(`select public.post_expense($1, $2::jsonb, $3)`, [H.id, JSON.stringify(expenseRpcPayload(d)), `expense:${d.id}`]));
    }
    const mine = (u: string) =>
      as(db, u, async (tx) => (await tx.query<{ r: Record<string, unknown> }>(`select public.my_month_summary($1, $2) r`, [H.id, month])).rows[0].r);
    const ra = await mine(a);
    expect(ra).toMatchObject({ share_paise: 30000, paid_paise: 90000, settled_in_paise: 0, settled_out_paise: 0 });
    const rc = await mine(c);
    expect(rc).toMatchObject({ share_paise: 40000, paid_paise: 0, by_category: [{ category: "groceries", paise: 40000 }] });
    expect(JSON.stringify(rc)).not.toContain(a);
    await expectError(as(db, a, (tx) => tx.query(`select public.my_month_summary($1, '2026-12-15')`, [H.id])), /first of the month/);
    const O = await seedHousehold(db, "MyMonthOther");
    await expectError(as(db, O.members[0], (tx) => tx.query(`select public.my_month_summary($1, $2)`, [H.id, month])), /member|42501/i);
  });
});
