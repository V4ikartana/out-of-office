/** Proof of payment on rent payments (D-069, migration 0045). Demo fixtures only. */
import { beforeAll, describe, expect, it } from "vitest";
import { istToday } from "@/lib/dates";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
const today = istToday(new Date());
beforeAll(async () => {
  db = await createDb();
});

async function payment(H: Household, payer: string, reversed = false) {
  const prop = (await db.query<{ id: string }>(`insert into public.proposals (household_id, kind, title, payload_hash, required_approvers, created_by, expires_at, status)
    values ($1, 'rent_allocation', 'Demo rent', 'x', array[$2::uuid], $2, now() + interval '1 day', 'approved') returning id`, [H.id, payer])).rows[0].id;
  const alloc = crypto.randomUUID();
  await db.query(`insert into public.rent_allocations (id, household_id, proposal_id, total_paise, method, effective_from, due_day, payment_mode, created_by, status)
    values ($1, $2, $3, 300000, 'custom', date_trunc('month', current_date)::date, 5, 'direct', $4, 'active')`, [alloc, H.id, prop, payer]);
  const charge = (await db.query<{ id: string }>(`insert into public.rent_charges (household_id, allocation_id, month, due_date, total_paise, payment_mode)
    values ($1, $2, date_trunc('month', current_date)::date, $3, 300000, 'direct') returning id`, [H.id, alloc, today])).rows[0].id;
  return (await db.query<{ id: string }>(`insert into public.rent_payments (household_id, charge_id, payer_id, amount_paise, paid_on, method, idempotency_key, reversed_at)
    values ($1, $2, $3, 100000, $4, 'upi', $5, $6) returning id`, [H.id, charge, payer, today, crypto.randomUUID(), reversed ? new Date().toISOString() : null])).rows[0].id;
}
const begin = (by: string, pay: string, mime = "image/png", size = 1000) =>
  as(db, by, async (tx) => (await tx.query<{ attachment_id: string; storage_path: string }>(`select * from public.begin_rent_receipt($1, $2, $3)`, [pay, mime, size])).rows[0]);
const finish = (by: string, id: string, ok = true) => as(db, by, (tx) => tx.query(`select public.finish_rent_receipt($1, $2)`, [id, ok]));
const visible = (by: string, pay: string) =>
  as(db, by, async (tx) => (await tx.query<{ id: string }>(`select id from public.rent_payment_attachments where payment_id = $1`, [pay])).rows.length);

describe("rent payment proof (D-069)", () => {
  it("the payer attaches proof every resident can see; another household can't", async () => {
    const H = await seedHousehold(db, "RentProof");
    const other = await seedHousehold(db, "RentProofOther");
    const [a, b] = H.members;
    const pay = await payment(H, a);
    const slot = await begin(a, pay);
    expect(slot.storage_path).toBe(`${H.id}/rent/${pay}/${slot.attachment_id}`);
    expect(await visible(b, pay)).toBe(0); // not finished yet
    await finish(a, slot.attachment_id);
    expect(await visible(b, pay)).toBe(1);
    expect(await visible(other.members[0], pay)).toBe(0);
    const readable = await as(db, b, async (tx) => (await tx.query<{ ok: boolean }>(`select public.receipt_object_readable($1) ok`, [slot.storage_path])).rows[0].ok);
    expect(readable).toBe(true);
    const outsider = await as(db, other.members[0], async (tx) => (await tx.query<{ ok: boolean }>(`select public.receipt_object_readable($1) ok`, [slot.storage_path])).rows[0].ok);
    expect(outsider).toBe(false);
  });

  it("only the payer can attach or remove; reversed payments and bad files are refused", async () => {
    const H = await seedHousehold(db, "RentProofRules");
    const [a, b] = H.members;
    const pay = await payment(H, a);
    await expectError(begin(b, pay), /only the person who paid/);
    await expectError(begin(a, pay, "text/html"), /only a photo/);
    await expectError(begin(a, pay, "image/png", 10485761), /up to 10 MB/);
    const reversed = (await db.query<{ id: string }>(`insert into public.rent_payments (household_id, charge_id, payer_id, amount_paise, paid_on, method, idempotency_key, reversed_at)
      select household_id, charge_id, payer_id, amount_paise, paid_on, method, 'demo-reversed', now() from public.rent_payments where id = $1 returning id`, [pay])).rows[0].id;
    await expectError(begin(a, reversed), /reversed/);
    const s = await begin(a, pay);
    await finish(a, s.attachment_id);
    await expectError(as(db, b, (tx) => tx.query(`select public.remove_rent_receipt($1)`, [s.attachment_id])), /only the person who paid/);
    const path = await as(db, a, async (tx) => (await tx.query<{ p: string }>(`select public.remove_rent_receipt($1) p`, [s.attachment_id])).rows[0].p);
    expect(path).toBe(s.storage_path);
    expect(await visible(b, pay)).toBe(0);
    const audit = await db.query<{ action: string }>(`select action from public.audit_events where household_id = $1 and entity_type = 'rent_payment' order by created_at`, [H.id]);
    expect(audit.rows.map((r) => r.action)).toEqual(["rent.receipt_attached", "rent.receipt_removed"]);
  });

  it("caps live files at three", async () => {
    const H = await seedHousehold(db, "RentProofCap");
    const [a] = H.members;
    const pay = await payment(H, a);
    for (let i = 0; i < 3; i++) await finish(a, (await begin(a, pay)).attachment_id);
    await expectError(begin(a, pay), /up to three/);
  });
});
