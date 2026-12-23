/**
 * Slice 7 part 1: grocery list + expense link (BR-CART-01) and the move-in checklist (BR-ONB-01).
 * Demo fixtures only (D-015).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { MOVE_IN_TEMPLATE } from "@/domain/move-in";
import { groceryKey } from "@/domain/groceries";
import {
  as,
  createDb,
  expectError,
  seedHousehold,
  uuid,
  type Db,
  type Household,
} from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});

async function add(
  by: string,
  H: Household,
  name: string,
  opts: { qty?: string; unit?: string; private?: boolean; merge?: string } = {},
) {
  return as(
    db,
    by,
    async (tx) =>
      (
        await tx.query<{ id: string }>(
          `select public.add_grocery_item($1, $2, $3::numeric, $4, 'other', null, $5, $6) id`,
          [
            H.id,
            name,
            opts.qty ?? "1",
            opts.unit ?? "pcs",
            opts.private ?? false,
            opts.merge ?? null,
          ],
        )
      ).rows[0].id,
  );
}
async function move(by: string, id: string, to: string) {
  return as(db, by, (tx) =>
    tx.query(`select public.move_grocery_item($1, $2)`, [id, to]),
  );
}
async function item(id: string) {
  return (
    await db.query<{
      status: string;
      quantity: string;
      expense_id: string | null;
      purchaser_id: string | null;
    }>(
      `select status::text, quantity::text, expense_id, purchaser_id from public.grocery_items where id = $1`,
      [id],
    )
  ).rows[0];
}

/** Equal split of `total` paise among all members, paid by `payer`. */
function expensePayload(H: Household, payer: string, total: number) {
  const n = H.members.length;
  const base = Math.floor(total / n);
  const shares = H.members.map((u, i) => ({
    user_id: u,
    share_paise: base + (i < total - base * n ? 1 : 0),
  }));
  return {
    id: uuid(7),
    title: "Groceries",
    category: "groceries",
    expense_date: new Date().toISOString().slice(0, 10),
    total_paise: total,
    split_method: "equal",
    split_spec: { method: "equal", participants: H.members },
    payers: [{ user_id: payer, amount_paise: total }],
    shares,
  };
}
async function postGroceryExpense(
  by: string,
  H: Household,
  items: string[],
  key: string,
  total = 60_000,
) {
  return as(
    db,
    by,
    async (tx) =>
      (
        await tx.query<{ id: string }>(
          `select public.post_grocery_expense($1, $2::jsonb, $3, $4::uuid[]) id`,
          [H.id, JSON.stringify(expensePayload(H, by, total)), key, items],
        )
      ).rows[0].id,
  );
}

describe("grocery list (FSD §6.2)", () => {
  it("the database key matches the domain key", async () => {
    for (const name of [
      "  Tomatoes ",
      "Eggs",
      "Milk",
      "glass",
      "Peaches",
      "Basmati   Rice",
      "Dishes",
      "Boxes",
    ]) {
      const { rows } = await db.query<{ k: string }>(
        `select public.grocery_key($1) k`,
        [name],
      );
      expect(rows[0].k).toBe(groceryKey(name));
    }
  });

  it("merging adds to the existing item's quantity; mismatched merges are refused", async () => {
    const H = await seedHousehold(db, "GroMerge");
    const milk = await add(H.members[0], H, "milk", { qty: "1", unit: "l" });
    await add(H.members[1], H, "Milk", { qty: "0.5", unit: "l", merge: milk });
    expect((await item(milk)).quantity).toBe("1.500");
    await expectError(
      add(H.members[1], H, "Milk", { qty: "1", unit: "kg", merge: milk }),
      /can no longer be merged/,
    );
    await expectError(add(H.members[1], H, "Milk", { qty: "0" }), /quantity/);
  });

  it("moves along the list; bought records the purchaser; undo clears it", async () => {
    const H = await seedHousehold(db, "GroMove");
    const id = await add(H.members[0], H, "Bread");
    await move(H.members[1], id, "in_cart");
    await move(H.members[2], id, "bought");
    expect(await item(id)).toMatchObject({
      status: "bought",
      purchaser_id: H.members[2],
    });
    await move(H.members[0], id, "in_cart");
    expect(await item(id)).toMatchObject({
      status: "in_cart",
      purchaser_id: null,
    });
    await move(H.members[0], id, "removed");
    await move(H.members[0], id, "needed");
    await expectError(
      move(H.members[0], id, "removed").then(() =>
        move(H.members[0], id, "bought"),
      ),
      /from removed to bought/,
    );
  });

  it("private items are owner-only: others can't see, move or merge them", async () => {
    const H = await seedHousehold(db, "GroPriv");
    const mine = await add(H.members[0], H, "Shampoo", { private: true });
    const seen = await as(
      db,
      H.members[1],
      async (tx) =>
        (
          await tx.query(
            `select id from public.grocery_items where household_id = $1`,
            [H.id],
          )
        ).rows,
    );
    expect(seen).toEqual([]);
    await expectError(move(H.members[1], mine, "in_cart"), /item not found/);
    await expectError(
      add(H.members[1], H, "Shampoo", { private: true, merge: mine }),
      /item not found/,
    );
    const own = await as(
      db,
      H.members[0],
      async (tx) =>
        (
          await tx.query(
            `select id from public.grocery_items where household_id = $1`,
            [H.id],
          )
        ).rows,
    );
    expect(own).toEqual([{ id: mine }]);
  });

  it("bought items link to exactly one expense; undo is blocked until the expense is reversed (AC1, AC3)", async () => {
    const H = await seedHousehold(db, "GroLink");
    const milk = await add(H.members[0], H, "Milk", { unit: "l" });
    const eggs = await add(H.members[0], H, "Eggs", { qty: "12" });
    const extra = await add(H.members[0], H, "Rice", { unit: "kg" });
    for (const i of [milk, eggs, extra]) await move(H.members[1], i, "bought");

    const x = await postGroceryExpense(
      H.members[1],
      H,
      [milk, eggs],
      "expense:groc-0001",
    );
    expect(
      await postGroceryExpense(
        H.members[1],
        H,
        [milk, eggs],
        "expense:groc-0001",
      ),
    ).toBe(x); // idempotent
    expect((await item(milk)).expense_id).toBe(x);
    expect((await item(eggs)).expense_id).toBe(x);

    // Linking milk to a second expense fails, and the whole second expense is rolled back.
    await expectError(
      postGroceryExpense(H.members[1], H, [milk, extra], "expense:groc-0002"),
      /not already on an expense/,
    );
    expect((await item(extra)).expense_id).toBeNull();
    const count = await db.query<{ n: number }>(
      `select count(*)::int n from public.expenses where household_id = $1`,
      [H.id],
    );
    expect(count.rows[0].n).toBe(1);

    await expectError(
      move(H.members[0], milk, "in_cart"),
      /reverse the expense first/,
    );
    await as(db, H.members[1], (tx) =>
      tx.query(
        `select public.reverse_expense($1, 'Wrong total', 'reverse:groc-0001')`,
        [x],
      ),
    );
    expect(await item(milk)).toMatchObject({
      status: "bought",
      expense_id: null,
    });
    await move(H.members[0], milk, "in_cart");
  });

  it("refuses unbought, private, duplicate and other-household items on an expense", async () => {
    const H = await seedHousehold(db, "GroBad");
    const X = await seedHousehold(db, "GroBadOther");
    const needed = await add(H.members[0], H, "Salt");
    await expectError(
      postGroceryExpense(H.members[0], H, [needed], "expense:groc-bad1"),
      /every item must be bought/,
    );
    const priv = await add(H.members[0], H, "Razor", { private: true });
    await move(H.members[0], priv, "bought");
    await expectError(
      postGroceryExpense(H.members[0], H, [priv], "expense:groc-bad2"),
      /every item must be bought/,
    );
    const ok = await add(H.members[0], H, "Sugar");
    await move(H.members[0], ok, "bought");
    await expectError(
      postGroceryExpense(H.members[0], H, [ok, ok], "expense:groc-bad3"),
      /listed twice/,
    );
    await expectError(
      postGroceryExpense(X.members[0], X, [ok], "expense:groc-bad4"),
      /every item must be bought/,
    );
    await expectError(
      as(db, X.members[0], (tx) =>
        tx.query(`select public.move_grocery_item($1, 'in_cart')`, [ok]),
      ),
      /item not found/,
    );
    await expectError(
      as(db, H.members[0], (tx) =>
        tx.query(
          `update public.grocery_items set status = 'needed' where id = $1`,
          [ok],
        ),
      ),
      /permission denied/,
    );
  });
});

describe("move-in checklist (FSD §4.4)", () => {
  it("seeds the generic list once, identical to the domain template (FSD-ONB-01-AC1)", async () => {
    const H = await seedHousehold(db, "MoveSeed");
    const n = await as(
      db,
      H.members[0],
      async (tx) =>
        (
          await tx.query<{ n: number }>(
            `select public.ensure_move_in_checklist($1) n`,
            [H.id],
          )
        ).rows[0].n,
    );
    expect(n).toBe(MOVE_IN_TEMPLATE.length);
    const again = await as(
      db,
      H.members[1],
      async (tx) =>
        (
          await tx.query<{ n: number }>(
            `select public.ensure_move_in_checklist($1) n`,
            [H.id],
          )
        ).rows[0].n,
    );
    expect(again).toBe(0);
    const { rows } = await db.query<{
      category: string;
      title: string;
      owner_id: string | null;
      due_date: string | null;
    }>(
      `select category::text, title, owner_id, due_date from public.move_in_tasks where household_id = $1 order by created_at, title`,
      [H.id],
    );
    expect(rows.map((r) => `${r.category}|${r.title}`).sort()).toEqual(
      MOVE_IN_TEMPLATE.map((t) => `${t.category}|${t.title}`).sort(),
    );
    expect(rows.every((r) => r.owner_id === null && r.due_date === null)).toBe(
      true,
    );
  });

  it("a forming household gets the list when it becomes active", async () => {
    const id = uuid(1);
    await db.query(
      `insert into public.households (id, name, status, is_demo) values ($1, 'Demo Forming', 'forming', true)`,
      [id],
    );
    expect(
      (
        await db.query(
          `select 1 from public.move_in_tasks where household_id = $1`,
          [id],
        )
      ).rows,
    ).toHaveLength(0);
    await db.query(
      `update public.households set status = 'active' where id = $1`,
      [id],
    );
    expect(
      (
        await db.query(
          `select 1 from public.move_in_tasks where household_id = $1`,
          [id],
        )
      ).rows,
    ).toHaveLength(MOVE_IN_TEMPLATE.length);
  });

  it("nobody can make someone else the owner; you volunteer and step back yourself (FSD-ONB-01-AC2)", async () => {
    const H = await seedHousehold(db, "MoveOwner");
    const t = await as(
      db,
      H.members[0],
      async (tx) =>
        (
          await tx.query<{ id: string }>(
            `select public.save_move_in_task($1, null, 'Book movers', 'moving', null, null) id`,
            [H.id],
          )
        ).rows[0].id,
    );
    await as(db, H.members[1], (tx) =>
      tx.query(`select public.volunteer_for_task($1, true)`, [t]),
    );
    await expectError(
      as(db, H.members[2], (tx) =>
        tx.query(`select public.volunteer_for_task($1, true)`, [t]),
      ),
      /already volunteered/,
    );
    await expectError(
      as(db, H.members[0], (tx) =>
        tx.query(`select public.volunteer_for_task($1, false)`, [t]),
      ),
      /only the volunteer/,
    );
    await expectError(
      as(db, H.members[0], (tx) =>
        tx.query(
          `update public.move_in_tasks set owner_id = $2 where id = $1`,
          [t, H.members[2]],
        ),
      ),
      /permission denied/,
    );
    await as(db, H.members[1], (tx) =>
      tx.query(`select public.volunteer_for_task($1, false)`, [t]),
    );
    const { rows } = await db.query<{ owner_id: string | null }>(
      `select owner_id from public.move_in_tasks where id = $1`,
      [t],
    );
    expect(rows[0].owner_id).toBeNull();
  });

  it("follows the state machine, refuses past due dates, and stays inside the household", async () => {
    const H = await seedHousehold(db, "MoveState");
    const X = await seedHousehold(db, "MoveStateOther");
    const t = await as(
      db,
      H.members[0],
      async (tx) =>
        (
          await tx.query<{ id: string }>(
            `select public.save_move_in_task($1, null, 'Wi-Fi install', 'wifi', null, null) id`,
            [H.id],
          )
        ).rows[0].id,
    );
    const mv = (by: string, to: string) =>
      as(db, by, (tx) =>
        tx.query(`select public.move_move_in_task($1, $2)`, [t, to]),
      );
    await expectError(mv(H.members[1], "done"), /from todo to done/);
    await mv(H.members[1], "in_progress");
    await mv(H.members[2], "done");
    await mv(H.members[0], "in_progress"); // reopen
    await expectError(
      as(db, H.members[0], (tx) =>
        tx.query(
          `select public.save_move_in_task($1, null, 'Late', 'other', '2020-01-01', null)`,
          [H.id],
        ),
      ),
      /past/,
    );
    await expectError(mv(X.members[0], "done"), /not a member/);
    const seen = await as(
      db,
      X.members[0],
      async (tx) =>
        (
          await tx.query(
            `select 1 from public.move_in_tasks where household_id = $1`,
            [H.id],
          )
        ).rows,
    );
    expect(seen).toEqual([]);
    await expectError(
      as(db, null, (tx) =>
        tx.query(`select public.ensure_move_in_checklist($1)`, [H.id]),
      ),
      /permission denied/,
    );
  });
});
