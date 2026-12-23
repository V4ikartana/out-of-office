/**
 * Pantry (FSD §6.3, migration 0022). Demo fixtures only (D-015).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});

const save = (by: string, H: Household, name: string, qty: number, low: number | null = null, item: string | null = null, unit = "kg") =>
  as(db, by, async (tx) =>
    (await tx.query<{ id: string }>(`select public.save_pantry_item($1, $2, $3, $4, $5, $6, null, 'kitchen') id`, [H.id, item, name, qty, unit, low])).rows[0].id);
const status = (by: string, id: string) =>
  as(db, by, async (tx) =>
    (await tx.query<{ s: string; q: string }>(`select public.pantry_status(p) s, p.quantity::text q from public.pantry_items p where id = $1`, [id])).rows[0]);
const groceries = (H: Household) =>
  db.query<{ name: string; status: string; source: string }>(`select name, status, source from public.grocery_items where household_id = $1 order by created_at`, [H.id]).then((r) => r.rows);

describe("pantry (FSD §6.3)", () => {
  it("derives in stock, low and out, and never adds a grocery by itself (FSD-CART-02-AC1)", async () => {
    const H = await seedHousehold(db, "PantryLow");
    const id = await save(H.members[0], H, "Rice", 3, 1);
    expect(await status(H.members[1], id)).toEqual({ s: "in_stock", q: "3.000" });
    await as(db, H.members[1], (tx) => tx.query(`select public.adjust_pantry_quantity($1, -2)`, [id]));
    expect((await status(H.members[1], id)).s).toBe("low");
    await as(db, H.members[2], (tx) => tx.query(`select public.adjust_pantry_quantity($1, -5)`, [id]));
    expect(await status(H.members[2], id)).toEqual({ s: "out", q: "0.000" });
    expect(await groceries(H)).toEqual([]);
    const g1 = await as(db, H.members[2], async (tx) => (await tx.query<{ g: string }>(`select public.add_pantry_to_groceries($1, 2) g`, [id])).rows[0].g);
    const g2 = await as(db, H.members[0], async (tx) => (await tx.query<{ g: string }>(`select public.add_pantry_to_groceries($1, 2) g`, [id])).rows[0].g);
    expect(g2).toBe(g1);
    expect(await groceries(H)).toEqual([{ name: "Rice", status: "needed", source: "pantry" }]);
  });

  it("tops up the matching pantry item once when a bought grocery is added", async () => {
    const H = await seedHousehold(db, "PantryRestock");
    const [a, b] = H.members;
    const id = await save(a, H, "Tomato", 0.5);
    const g = await as(db, b, async (tx) =>
      (await tx.query<{ id: string }>(`select public.add_grocery_item($1, 'Tomatoes', 2, 'kg', 'produce', null, false) id`, [H.id])).rows[0].id);
    await expectError(as(db, b, (tx) => tx.query(`select public.restock_pantry_from_grocery($1)`, [g])), /bought/);
    await as(db, b, (tx) => tx.query(`select public.move_grocery_item($1, 'bought')`, [g]));
    const p = await as(db, b, async (tx) => (await tx.query<{ p: string }>(`select public.restock_pantry_from_grocery($1) p`, [g])).rows[0].p);
    expect(p).toBe(id);
    expect((await status(a, id)).q).toBe("2.500");
    await expectError(as(db, b, (tx) => tx.query(`select public.restock_pantry_from_grocery($1)`, [g])), /already/);
    const other = await as(db, b, async (tx) =>
      (await tx.query<{ id: string }>(`select public.add_grocery_item($1, 'Milk', 1, 'l', 'dairy', null, false) id`, [H.id])).rows[0].id);
    await as(db, b, (tx) => tx.query(`select public.move_grocery_item($1, 'bought')`, [other]));
    const none = await as(db, b, async (tx) => (await tx.query<{ p: string | null }>(`select public.restock_pantry_from_grocery($1) p`, [other])).rows[0].p);
    expect(none).toBeNull();
  });

  it("keeps one live item per name and unit; archiving frees the name", async () => {
    const H = await seedHousehold(db, "PantryDup");
    const id = await save(H.members[0], H, "Eggs", 12, null, null, "pcs");
    await expectError(save(H.members[1], H, "egg", 6, null, null, "pcs"), /already/);
    await as(db, H.members[1], (tx) => tx.query(`select public.set_pantry_archived($1, true)`, [id]));
    expect((await status(H.members[1], id)).s).toBe("archived");
    const id2 = await save(H.members[1], H, "egg", 6, null, null, "pcs");
    await expectError(as(db, H.members[1], (tx) => tx.query(`select public.set_pantry_archived($1, false)`, [id])), /already/);
    expect(id2).not.toBe(id);
  });

  it("is shared with the household only and can't be written directly", async () => {
    const H = await seedHousehold(db, "PantryIso");
    const other = await seedHousehold(db, "PantryIsoOther");
    const id = await save(H.members[0], H, "Salt", 1);
    const seen = await as(db, other.members[0], (tx) => tx.query(`select count(*)::int n from public.pantry_items where household_id = $1`, [H.id]));
    expect(seen.rows[0]).toEqual({ n: 0 });
    await expectError(as(db, other.members[0], (tx) => tx.query(`select public.adjust_pantry_quantity($1, 1)`, [id])), /not found/);
    await expectError(as(db, other.members[0], (tx) => tx.query(`select public.add_pantry_to_groceries($1, 1)`, [id])), /not found/);
    await expectError(as(db, H.members[1], (tx) => tx.query(`update public.pantry_items set quantity = 99 where id = $1`, [id])), /permission/);
  });
});
