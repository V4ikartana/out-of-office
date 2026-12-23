/** Private expenses (FSD-FIN-02-AC5, D-060, migration 0038). Demo fixtures only. */
import { beforeAll, describe, expect, it } from "vitest";
import { as, createDb, expectError, seedHousehold, type Db } from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});
const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

describe("private expenses (FSD-FIN-02-AC5)", () => {
  it("are seen only by their owner and never touch the ledger", async () => {
    const H = await seedHousehold(db, "Priv");
    const [a, b] = H.members;
    const before = await as(db, a, async (tx) => (await tx.query<{ n: number }>(`select count(*)::int n from public.ledger_entries where household_id = $1`, [H.id])).rows[0].n);
    const id = await as(db, a, async (tx) =>
      (await tx.query<{ id: string }>(`select public.add_private_expense($1, 'Demo haircut', 'personal_care', $2, 40000, null) id`, [H.id, yesterday])).rows[0].id);
    const mine = await as(db, a, (tx) => tx.query(`select title, amount_paise::int from public.private_expenses`));
    expect(mine.rows).toEqual([{ title: "Demo haircut", amount_paise: 40000 }]);
    const theirs = await as(db, b, (tx) => tx.query(`select count(*)::int n from public.private_expenses where id = $1`, [id]));
    expect(theirs.rows[0]).toEqual({ n: 0 });
    const after = await as(db, a, async (tx) => (await tx.query<{ n: number }>(`select count(*)::int n from public.ledger_entries where household_id = $1`, [H.id])).rows[0].n);
    expect(after).toBe(before);
    await expectError(as(db, b, (tx) => tx.query(`select public.delete_private_expense($1)`, [id])), /not found/);
    await as(db, a, (tx) => tx.query(`select public.delete_private_expense($1)`, [id]));
    const gone = await as(db, a, (tx) => tx.query(`select count(*)::int n from public.private_expenses`));
    expect(gone.rows[0]).toEqual({ n: 0 });
  });

  it("checks amounts, dates and membership, and refuses direct writes", async () => {
    const H = await seedHousehold(db, "PrivGuard");
    const other = await seedHousehold(db, "PrivOther");
    const add = (by: string, hh: string, amount: number, date = yesterday) =>
      as(db, by, (tx) => tx.query(`select public.add_private_expense($1, 'Demo', 'other', $2, $3, null)`, [hh, date, amount]));
    await expectError(add(H.members[0], H.id, 0), /check/);
    await expectError(add(H.members[0], H.id, 100, "2999-01-01"), /future/);
    await expectError(add(other.members[0], H.id, 100), /not a member|42501/i);
    await expectError(as(db, H.members[0], (tx) => tx.query(`insert into public.private_expenses (household_id, owner_id, title, category, expense_date, amount_paise) values ($1, auth.uid(), 'x', 'other', $2, 1)`, [H.id, yesterday])), /permission denied/);
  });
});
