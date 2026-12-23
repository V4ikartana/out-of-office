/**
 * Bill photos on expenses, and meter readings removed (migration 0025, D-043). Demo fixtures only (D-015).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { buildExpenseDraft, expenseRpcPayload, type ExpenseFormInput } from "@/domain/finance";
import { istToday } from "@/lib/dates";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
const today = istToday(new Date());
beforeAll(async () => {
  db = await createDb();
});

async function expense(H: Household): Promise<string> {
  const input: ExpenseFormInput = {
    id: crypto.randomUUID(), title: "Electricity", category: "electricity", expenseDate: today, amount: "2400", payerId: H.members[0],
    multiPayer: false, payerAmounts: {}, method: "equal", participants: H.members, values: {}, items: [], notes: "",
  };
  const r = buildExpenseDraft(input, { memberIds: H.members, today });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  await as(db, H.members[0], (tx) =>
    tx.query(`select public.post_expense($1, $2::jsonb, $3)`, [H.id, JSON.stringify(expenseRpcPayload(r.draft)), `expense:${r.draft.id}`]));
  return r.draft.id;
}
const begin = (by: string, e: string, mime = "image/jpeg", size = 1000) =>
  as(db, by, async (tx) =>
    (await tx.query<{ attachment_id: string; storage_path: string }>(`select * from public.begin_expense_attachment($1, $2, $3)`, [e, mime, size])).rows[0]);
const finish = (by: string, id: string, ok = true) => as(db, by, (tx) => tx.query(`select public.finish_expense_attachment($1, $2)`, [id, ok]));
const visible = (by: string, e: string) =>
  as(db, by, async (tx) => (await tx.query<{ id: string; status: string }>(`select id, status from public.expense_attachments where expense_id = $1`, [e])).rows);

describe("bill photos (BR-FIN-05)", () => {
  it("meter readings are gone", async () => {
    const r = await db.query<{ t: string | null }>(`select to_regclass('public.meter_readings')::text t`);
    expect(r.rows[0].t).toBeNull();
  });

  it("are shown to every resident once uploaded, and only to the uploader while in progress", async () => {
    const H = await seedHousehold(db, "BillPhotoA");
    const [a, b] = H.members;
    const e = await expense(H);
    const slot = await begin(b, e);
    expect(slot.storage_path).toBe(`${H.id}/${e}/${slot.attachment_id}`);
    expect(await visible(a, e)).toEqual([]);
    expect(await visible(b, e)).toHaveLength(1);
    await expectError(finish(a, slot.attachment_id), /upload not found/);
    await finish(b, slot.attachment_id);
    expect(await visible(a, e)).toEqual([{ id: slot.attachment_id, status: "available" }]);
    await expectError(finish(b, slot.attachment_id), /already finished/);
  });

  it("checks type, size and the five-photo limit", async () => {
    const H = await seedHousehold(db, "BillPhotoB");
    const e = await expense(H);
    await expectError(begin(H.members[0], e, "text/html"), /JPEG or PNG/);
    await expectError(begin(H.members[0], e, "image/png", 10485761), /10 MB/);
    for (let i = 0; i < 5; i++) await begin(H.members[0], e, "image/png");
    await expectError(begin(H.members[0], e), /up to five/);
  });

  it("can be removed by any resident, kept on record, never edited directly", async () => {
    const H = await seedHousehold(db, "BillPhotoC");
    const [a, b] = H.members;
    const e = await expense(H);
    const slot = await begin(a, e);
    await finish(a, slot.attachment_id);
    const path = await as(db, b, async (tx) => (await tx.query<{ p: string }>(`select public.remove_expense_attachment($1) p`, [slot.attachment_id])).rows[0].p);
    expect(path).toBe(slot.storage_path);
    expect(await visible(a, e)).toEqual([]);
    const deletable = await as(db, a, async (tx) => (await tx.query<{ d: boolean }>(`select public.receipt_object_deletable($1) d`, [path])).rows[0].d);
    expect(deletable).toBe(true);
    await expectError(as(db, a, (tx) => tx.query(`update public.expense_attachments set status = 'available' where id = $1`, [slot.attachment_id])), /permission denied/);
    await expectError(as(db, a, (tx) => tx.query(`delete from public.expense_attachments where id = $1`, [slot.attachment_id])), /permission denied/);
  });

  it("is invisible to and unwritable by another household", async () => {
    const H = await seedHousehold(db, "BillPhotoD");
    const O = await seedHousehold(db, "BillPhotoOther");
    const e = await expense(H);
    const slot = await begin(H.members[0], e);
    await finish(H.members[0], slot.attachment_id);
    expect(await visible(O.members[0], e)).toEqual([]);
    await expectError(begin(O.members[0], e), /expense not found/);
    await expectError(as(db, O.members[0], (tx) => tx.query(`select public.remove_expense_attachment($1)`, [slot.attachment_id])), /not found/);
    const readable = await as(db, O.members[0], async (tx) => (await tx.query<{ r: boolean }>(`select public.receipt_object_readable($1) r`, [slot.storage_path])).rows[0].r);
    expect(readable).toBe(false);
  });
});
