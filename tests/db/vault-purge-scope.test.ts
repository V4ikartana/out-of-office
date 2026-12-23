/** Vault purge after 30 days and changing who sees a document (D-074, migration 0049). Demo fixtures only. */
import { beforeAll, describe, expect, it } from "vitest";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});

async function upload(by: string, H: Household, doc: object) {
  const s = await as(db, by, async (tx) => (await tx.query<{ document_id: string; version_id: string; storage_path: string }>(
    `select * from public.begin_document_upload($1, null, $2::jsonb, 'application/pdf', 2048)`, [H.id, JSON.stringify({ folder: "other", ...doc })])).rows[0]);
  await as(db, by, (tx) => tx.query(`select public.finish_document_upload($1, true)`, [s.version_id]));
  return s;
}
const service = <T>(fn: (tx: Parameters<Parameters<Db["transaction"]>[0]>[0]) => Promise<T>) =>
  db.transaction(async (tx) => {
    await tx.exec(`set local role service_role`);
    return fn(tx);
  });
const sees = (by: string, id: string) =>
  as(db, by, async (tx) => (await tx.query<{ n: number }>(`select count(*)::int n from public.documents where id = $1`, [id])).rows[0].n === 1);
const scope = (by: string, id: string, s: string, members: string[] | null = null, confirmed = false) =>
  as(db, by, (tx) => tx.query(`select public.set_document_scope($1, $2::public.doc_scope, $3::uuid[], $4)`, [id, s, members, confirmed]));

describe("vault purge (D-074)", () => {
  it("hands the sweep only documents archived over 30 days ago, then deletes them with their versions", async () => {
    const H = await seedHousehold(db, "VaultPurge");
    const [a] = H.members;
    const old = await upload(a, H, { title: "Demo old lease", scope: "household" });
    const recent = await upload(a, H, { title: "Demo recent bill", scope: "household" });
    const live = await upload(a, H, { title: "Demo live doc", scope: "household" });
    for (const d of [old, recent]) await as(db, a, (tx) => tx.query(`select public.set_document_archived($1, true)`, [d.document_id]));
    await db.query(`update public.documents set archived_at = now() - interval '31 days' where id = $1`, [old.document_id]);
    const asset = await as(db, a, async (tx) => (await tx.query<{ asset_id: string }>(`select * from public.add_asset($1, $2::jsonb, $3::jsonb, now() + interval '1 day')`,
      [H.id, JSON.stringify({ name: "Demo fan", category: "appliance", condition: "good", location: "kitchen" }), JSON.stringify([{ user_id: a, share_bp: 10000 }])])).rows[0].asset_id);
    await db.query(`update public.assets set warranty_doc_id = $1 where id = $2`, [old.document_id, asset]);

    const due = await service(async (tx) => (await tx.query<{ document_id: string; paths: string[] }>(`select * from public.claim_vault_purge(100)`)).rows);
    const mine = due.filter((r) => [old, recent, live].some((d) => d.document_id === r.document_id));
    expect(mine).toEqual([{ document_id: old.document_id, paths: [old.storage_path] }]);

    expect(await service(async (tx) => (await tx.query<{ ok: boolean }>(`select public.finish_vault_purge($1) ok`, [recent.document_id])).rows[0].ok)).toBe(false);
    expect(await service(async (tx) => (await tx.query<{ ok: boolean }>(`select public.finish_vault_purge($1) ok`, [old.document_id])).rows[0].ok)).toBe(true);
    const left = await db.query<{ n: number }>(`select (select count(*) from public.documents where id = $1) + (select count(*) from public.document_versions where document_id = $1) n`, [old.document_id]);
    expect(Number(left.rows[0].n)).toBe(0);
    expect((await db.query<{ d: string | null }>(`select warranty_doc_id d from public.assets where id = $1`, [asset])).rows[0].d).toBeNull();
    expect((await db.query<{ n: number }>(`select count(*)::int n from public.audit_events where entity_id = $1 and action = 'document.purged'`, [old.document_id])).rows[0].n).toBe(1);
  });

  it("is not callable by residents", async () => {
    const H = await seedHousehold(db, "VaultPurgeDenied");
    await expectError(as(db, H.members[0], (tx) => tx.query(`select * from public.claim_vault_purge(10)`)), /permission denied/);
    await expectError(as(db, H.members[0], (tx) => tx.query(`select public.finish_vault_purge(gen_random_uuid())`)), /permission denied/);
  });
});

describe("changing who sees a document (D-074)", () => {
  it("lets only the uploader widen or narrow it, and the change takes effect for reading", async () => {
    const H = await seedHousehold(db, "VaultScopeChange");
    const [a, b, c] = H.members;
    const d = await upload(a, H, { title: "Demo receipt", scope: "owner_private" });
    expect(await sees(b, d.document_id)).toBe(false);
    await scope(a, d.document_id, "members", [b]);
    expect([await sees(b, d.document_id), await sees(c, d.document_id)]).toEqual([true, false]);
    await expectError(scope(b, d.document_id, "household"), /only the person who uploaded it/);
    await scope(a, d.document_id, "household");
    expect(await sees(c, d.document_id)).toBe(true);
    await scope(a, d.document_id, "owner_private");
    expect([await sees(b, d.document_id), await sees(c, d.document_id)]).toEqual([false, false]);
    await expectError(scope(a, d.document_id, "members", []), /choose who else/);
  });

  it("keeps identity documents private unless confirmed, refuses outsiders and archived documents", async () => {
    const H = await seedHousehold(db, "VaultScopeIdentity");
    const other = await seedHousehold(db, "VaultScopeIdentityOther");
    const [a] = H.members;
    const id = await upload(a, H, { title: "Demo ID scan", scope: "owner_private", identity: true });
    await expectError(scope(a, id.document_id, "household"), /identity documents stay with you/);
    await scope(a, id.document_id, "household", null, true);
    await expectError(scope(a, id.document_id, "members", [other.members[0]], true), /people who live here/);
    await as(db, a, (tx) => tx.query(`select public.set_document_archived($1, true)`, [id.document_id]));
    await expectError(scope(a, id.document_id, "owner_private"), /restore it first/);
  });

  it("drops the warranty link when a document stops being visible to everyone", async () => {
    const H = await seedHousehold(db, "VaultScopeWarranty");
    const [a] = H.members;
    const d = await upload(a, H, { title: "Demo warranty", scope: "household" });
    const asset = await as(db, a, async (tx) => (await tx.query<{ asset_id: string }>(`select * from public.add_asset($1, $2::jsonb, $3::jsonb, now() + interval '1 day')`,
      [H.id, JSON.stringify({ name: "Demo mixer", category: "appliance", condition: "good", location: "kitchen" }), JSON.stringify([{ user_id: a, share_bp: 10000 }])])).rows[0].asset_id);
    await as(db, a, (tx) => tx.query(`select public.set_asset_warranty_doc($1, $2)`, [asset, d.document_id]));
    await scope(a, d.document_id, "owner_private");
    expect((await db.query<{ d: string | null }>(`select warranty_doc_id d from public.assets where id = $1`, [asset])).rows[0].d).toBeNull();
  });
});
