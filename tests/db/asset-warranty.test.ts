/** Assets from an expense, warranty documents and reminders (D-072, migration 0048). Demo fixtures only. */
import { beforeAll, describe, expect, it } from "vitest";
import { buildExpenseDraft, expenseRpcPayload, type ExpenseFormInput } from "@/domain/finance";
import { addDays, istToday } from "@/lib/dates";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
const today = istToday(new Date());
beforeAll(async () => {
  db = await createDb();
});

async function expense(H: Household) {
  const r = buildExpenseDraft(
    { id: crypto.randomUUID(), title: "Demo fridge", category: "furniture_assets", expenseDate: today, amount: "30000", payerId: H.members[0], multiPayer: false, payerAmounts: {}, method: "equal", participants: H.members, values: {}, items: [], notes: "" } as ExpenseFormInput,
    { memberIds: H.members, today },
  );
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return as(db, H.members[0], async (tx) => (await tx.query<{ id: string }>(`select public.post_expense($1, $2::jsonb, $3) id`, [H.id, JSON.stringify(expenseRpcPayload(r.draft)), `e:${r.draft.id}`])).rows[0].id);
}
const addAsset = (by: string, H: Household, asset: object, owners = [{ user_id: by, share_bp: 10000 }]) =>
  as(db, by, async (tx) => (await tx.query<{ asset_id: string }>(`select * from public.add_asset($1, $2::jsonb, $3::jsonb, $4)`,
    [H.id, JSON.stringify({ name: "Demo fridge", category: "appliance", condition: "new", location: "kitchen", ...asset }), JSON.stringify(owners), new Date(Date.now() + 86_400_000).toISOString()])).rows[0].asset_id);
async function doc(by: string, H: Household, scope: string) {
  const s = await as(db, by, async (tx) => (await tx.query<{ document_id: string; version_id: string }>(`select * from public.begin_document_upload($1, null, $2::jsonb, 'application/pdf', 2048)`,
    [H.id, JSON.stringify({ title: "Demo warranty card", folder: "warranties", scope })])).rows[0]);
  await as(db, by, (tx) => tx.query(`select public.finish_document_upload($1, true)`, [s.version_id]));
  return s.document_id;
}

describe("assets and warranties (D-072)", () => {
  it("records the expense an asset was bought on, only if it's a posted expense here", async () => {
    const H = await seedHousehold(db, "AssetFromExpense");
    const other = await seedHousehold(db, "AssetFromExpenseOther");
    const e = await expense(H);
    const id = await addAsset(H.members[0], H, { expense_id: e });
    expect((await db.query<{ s: string }>(`select source_expense_id s from public.assets where id = $1`, [id])).rows[0].s).toBe(e);
    await expectError(addAsset(other.members[0], other, { expense_id: e }), /isn't a posted shared expense/);
  });

  it("links only a household-wide document as the warranty, and any resident can clear it", async () => {
    const H = await seedHousehold(db, "AssetWarrantyDoc");
    const [a, b] = H.members;
    const asset = await addAsset(a, H, {});
    const shared = await doc(a, H, "household");
    const mine = await doc(a, H, "owner_private");
    const set = (by: string, d: string | null) => as(db, by, (tx) => tx.query(`select public.set_asset_warranty_doc($1, $2)`, [asset, d]));
    await expectError(set(a, mine), /everyone in the household can open/);
    await set(b, shared);
    expect((await db.query<{ d: string }>(`select warranty_doc_id d from public.assets where id = $1`, [asset])).rows[0].d).toBe(shared);
    await set(b, null);
    expect((await db.query<{ d: string | null }>(`select warranty_doc_id d from public.assets where id = $1`, [asset])).rows[0].d).toBeNull();
    const outsider = (await seedHousehold(db, "AssetWarrantyOther")).members[0];
    await expectError(set(outsider, shared), /not found|member/);
  });

  it("reminds the owners 30 days before a warranty ends, once", async () => {
    const H = await seedHousehold(db, "AssetWarrantyReminder");
    const [a, b, c] = H.members;
    await addAsset(a, H, { purchase_date: today, warranty_until: addDays(today, 30) });
    await addAsset(b, H, { name: "Demo kettle", purchase_date: today, warranty_until: addDays(today, 31) });
    await db.query(`select public.run_scheduled_jobs()`);
    await db.query(`select public.run_scheduled_jobs()`);
    const n = await db.query<{ user_id: string; title: string; priority: string }>(`select user_id, title, priority::text from public.notifications where household_id = $1 and event_type = 'asset.warranty_expiring'`, [H.id]);
    expect(n.rows).toEqual([{ user_id: a, title: "A warranty ends in 30 days", priority: "low" }]);
    void c;
  });
});
