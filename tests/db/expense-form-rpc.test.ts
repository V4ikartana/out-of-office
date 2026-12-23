/**
 * Slice 5: the add-expense form's output, posted through the real finance RPCs exactly as the
 * server action does (same payload builder, same idempotency keys), on PGlite under RLS.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { buildExpenseDraft, expenseRpcPayload, type ExpenseFormInput } from "@/domain/finance";
import { addDays, istToday } from "@/lib/dates";
import { as, createDb, seedHousehold, uuid, type Db, type Household } from "./harness";

let db: Db;
const today = istToday(new Date());

beforeAll(async () => {
  db = await createDb();
});

function formFor(hh: Household, over: Partial<ExpenseFormInput>): ExpenseFormInput {
  return {
    id: crypto.randomUUID(),
    title: "Demo expense",
    category: "groceries",
    expenseDate: addDays(today, -1),
    amount: "1000",
    payerId: hh.members[0],
    multiPayer: false,
    payerAmounts: {},
    method: "equal",
    participants: hh.members,
    values: {},
    items: [],
    notes: "",
    ...over,
  };
}

/** What postExpense() in src/app/(app)/finance/expenses/actions.ts sends. */
async function submit(actor: string, hh: Household, input: ExpenseFormInput) {
  const r = buildExpenseDraft(input, { memberIds: hh.members, today });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return as(db, actor, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(`select public.post_expense($1, $2::jsonb, $3) as id`, [
      hh.id,
      JSON.stringify(expenseRpcPayload(r.draft)),
      `expense:${r.draft.id}`,
    ]);
    return rows[0].id;
  });
}

async function balances(viewer: string, hh: Household) {
  return as(db, viewer, async (tx) => {
    const { rows } = await tx.query<{ user_id: string; balance_paise: string }>(
      `select user_id, balance_paise from public.member_balances where household_id = $1`,
      [hh.id],
    );
    return Object.fromEntries(rows.map((r) => [r.user_id, Number(r.balance_paise)]));
  });
}

describe("add-expense form → post_expense", () => {
  it("equal split posts, and a double submit creates nothing new (FSD-FIN-02-AC6)", async () => {
    const H = await seedHousehold(db, "FormEqual");
    const [a, b, c] = H.members;
    const input = formFor(H, {});
    const id1 = await submit(a, H, input);
    const id2 = await submit(a, H, input);
    expect(id2).toBe(id1);
    const bal = await balances(b, H);
    // a paid ₹1,000 and owes one share (₹333.33 or ₹333.34): owed ₹666.67 or ₹666.66.
    expect([66667, 66666]).toContain(bal[a]);
    expect(bal[a] + bal[b] + bal[c]).toBe(0);
    expect([bal[b], bal[c]].every((v) => v === -33333 || v === -33334)).toBe(true);
    const count = await as(db, c, async (tx) => (await tx.query(`select count(*)::int n from public.expenses where household_id = $1`, [H.id])).rows[0]);
    expect(count).toEqual({ n: 1 });
  });

  it("multiple payers and an item split land on the ledger to the paisa", async () => {
    const H = await seedHousehold(db, "FormItems");
    const [a, b, c] = H.members;
    await submit(
      b,
      H,
      formFor(H, {
        amount: "330",
        multiPayer: true,
        payerAmounts: { [a]: "230", [b]: "100" },
        method: "item",
        items: [
          { label: "Demo pizza", amount: "200", participants: [a, b] },
          { label: "Demo salad", amount: "100", participants: [c] },
        ],
      }),
    );
    // Shares are 110 each (tax shared by items): a paid 230 → +120, b paid 100 → −10, c → −110.
    expect(await balances(c, H)).toEqual({ [a]: 12000, [b]: -1000, [c]: -11000 });
  });

  it("non-participants get no split row and no ledger entry (FSD-FIN-02-AC4)", async () => {
    const H = await seedHousehold(db, "FormExclude");
    const [a, b, c] = H.members;
    const id = await submit(a, H, formFor(H, { participants: [a, b] }));
    const rows = await as(db, c, async (tx) => ({
      splits: (await tx.query(`select user_id from public.expense_splits where expense_id = $1`, [id])).rows.length,
      cEntries: (await tx.query(`select 1 from public.ledger_entries where user_id = $1 and household_id = $2`, [c, H.id])).rows.length,
    }));
    expect(rows).toEqual({ splits: 2, cEntries: 0 });
  });

  it("reversing with the action's key is idempotent and returns everyone to zero", async () => {
    const H = await seedHousehold(db, "FormReverse");
    const [a, b] = H.members;
    const id = await submit(a, H, formFor(H, { method: "percent", values: { [a]: "50", [b]: "30", [H.members[2]]: "20" } }));
    for (let i = 0; i < 2; i++) {
      await as(db, b, (tx) => tx.query(`select public.reverse_expense($1, 'Demo: added twice', $2)`, [id, `reverse:${id}`]));
    }
    const bal = await balances(a, H);
    expect(Object.values(bal).every((v) => v === 0)).toBe(true);
    const journals = await as(db, a, async (tx) =>
      (await tx.query(`select kind from public.ledger_journals where source_id = $1 order by created_at`, [id])).rows,
    );
    expect(journals).toEqual([{ kind: "expense" }, { kind: "reversal" }]);
  });

  it("another household cannot see or reverse the expense", async () => {
    const H = await seedHousehold(db, "FormOwn");
    const Other = await seedHousehold(db, "FormOther");
    const id = await submit(H.members[0], H, formFor(H, {}));
    const seen = await as(db, Other.members[0], async (tx) => (await tx.query(`select 1 from public.expenses where id = $1`, [id])).rows.length);
    expect(seen).toBe(0);
    await expect(
      as(db, Other.members[0], (tx) => tx.query(`select public.reverse_expense($1, 'nope', $2)`, [id, `reverse:${id}`])),
    ).rejects.toThrow();
  });

  it("a future date is refused by the database too", async () => {
    const H = await seedHousehold(db, "FormFuture");
    const r = buildExpenseDraft(formFor(H, {}), { memberIds: H.members, today });
    if (!r.ok) throw new Error("expected ok");
    const payload = { ...expenseRpcPayload(r.draft), expense_date: addDays(today, 5) };
    await expect(
      as(db, H.members[0], (tx) =>
        tx.query(`select public.post_expense($1, $2::jsonb, $3)`, [H.id, JSON.stringify(payload), `expense:${uuid(9)}`]),
      ),
    ).rejects.toThrow(/future/);
  });
});
