/**
 * Household vault (BR-VAULT-01, migration 0019). Storage itself isn't in PGlite: these tests cover the
 * document rows and the functions the storage policies call. Demo fixtures only (D-015).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});

type Slot = { document_id: string; version_id: string; storage_path: string };
const begin = (by: string, H: Household, doc: object | null, documentId: string | null = null, mime = "application/pdf") =>
  as(db, by, async (tx) =>
    (await tx.query<Slot>(`select * from public.begin_document_upload($1, $2, $3::jsonb, $4, 2048)`, [H.id, documentId, JSON.stringify(doc ?? {}), mime])).rows[0]);
const finish = (by: string, slot: Slot, ok = true) => as(db, by, (tx) => tx.query(`select public.finish_document_upload($1, $2)`, [slot.version_id, ok]));
const upload = async (by: string, H: Household, doc: object) => {
  const slot = await begin(by, H, doc);
  await finish(by, slot);
  return slot;
};
const sees = (by: string, documentId: string) =>
  as(db, by, async (tx) => (await tx.query<{ n: number }>(`select count(*)::int n from public.documents where id = $1`, [documentId])).rows[0].n === 1);
const readable = (by: string, path: string) =>
  as(db, by, async (tx) => (await tx.query<{ ok: boolean }>(`select public.vault_object_readable($1) ok`, [path])).rows[0].ok);
const writable = (by: string, path: string) =>
  as(db, by, async (tx) => (await tx.query<{ ok: boolean }>(`select public.vault_object_writable($1) ok`, [path])).rows[0].ok);

const lease = { title: "Lease 2026", folder: "lease", scope: "household", tags: ["rent"] };

describe("household vault (FSD §6.9)", () => {
  it("lets only the people in scope see a document or read its file (AC1)", async () => {
    const H = await seedHousehold(db, "VaultScope");
    const other = await seedHousehold(db, "VaultScopeOther");
    const [a, b, c] = H.members;
    const shared = await upload(a, H, lease);
    const mine = await upload(a, H, { title: "My payslip", folder: "other", scope: "owner_private" });
    const some = await upload(a, H, { title: "Deposit note", folder: "deposit", scope: "members", member_ids: [b] });

    expect([await sees(b, shared.document_id), await sees(c, shared.document_id), await sees(other.members[0], shared.document_id)]).toEqual([true, true, false]);
    expect([await sees(a, mine.document_id), await sees(b, mine.document_id)]).toEqual([true, false]);
    expect([await sees(b, some.document_id), await sees(c, some.document_id)]).toEqual([true, false]);
    expect([await readable(b, shared.storage_path), await readable(other.members[0], shared.storage_path)]).toEqual([true, false]);
    expect([await readable(a, mine.storage_path), await readable(b, mine.storage_path)]).toEqual([true, false]);
    expect(await readable(c, some.storage_path)).toBe(false);
  });

  it("keeps a file in quarantine until its upload finishes, and only its uploader can write it", async () => {
    const H = await seedHousehold(db, "VaultQuarantine");
    const [a, b] = H.members;
    const slot = await begin(a, H, lease);
    expect([await writable(a, slot.storage_path), await writable(b, slot.storage_path)]).toEqual([true, false]);
    expect(await readable(b, slot.storage_path)).toBe(false);
    const versionsB = await as(db, b, (tx) => tx.query(`select 1 from public.document_versions where id = $1`, [slot.version_id]));
    expect(versionsB.rows).toEqual([]);
    await expectError(finish(b, slot), /not found/);
    await finish(a, slot);
    expect([await writable(a, slot.storage_path), await readable(b, slot.storage_path)]).toEqual([false, true]);
    await expectError(finish(a, slot), /already finished/);
  });

  it("keeps earlier versions when a new one is added (AC3)", async () => {
    const H = await seedHousehold(db, "VaultVersions");
    const [a, b] = H.members;
    const v1 = await upload(a, H, lease);
    const v2 = await begin(b, H, null, v1.document_id, "image/png");
    await finish(b, v2);
    const rows = await as(db, a, (tx) => tx.query(`select version, mime from public.document_versions where document_id = $1 order by version`, [v1.document_id]));
    expect(rows.rows).toEqual([{ version: 1, mime: "application/pdf" }, { version: 2, mime: "image/png" }]);
    expect(await readable(a, v1.storage_path)).toBe(true);
    const doc = await as(db, a, (tx) => tx.query(`select current_version from public.documents where id = $1`, [v1.document_id]));
    expect(doc.rows[0]).toEqual({ current_version: 2 });
  });

  it("refuses other file types, identity documents shared without confirmation, and outsiders in the list (AC2)", async () => {
    const H = await seedHousehold(db, "VaultRules");
    const other = await seedHousehold(db, "VaultRulesOther");
    const [a, b] = H.members;
    await expectError(begin(a, H, lease, null, "text/html"), /check/);
    await expectError(begin(a, H, { ...lease, identity: true }), /identity/);
    const confirmed = await upload(a, H, { ...lease, identity: true, identity_confirmed: true });
    expect(await sees(b, confirmed.document_id)).toBe(true);
    await expectError(begin(a, H, { title: "x", folder: "other", scope: "members", member_ids: [other.members[0]] }), /live here/);
    await expectError(begin(a, H, { title: "x", folder: "other", scope: "members", member_ids: [] }), /who else/);
    await expectError(begin(b, H, null, (await upload(a, H, { title: "Mine", folder: "other", scope: "owner_private" })).document_id), /not found/);
  });

  it("archives and restores, and can't be written directly", async () => {
    const H = await seedHousehold(db, "VaultArchive");
    const [a, b] = H.members;
    const d = await upload(a, H, lease);
    await as(db, b, (tx) => tx.query(`select public.set_document_archived($1, true)`, [d.document_id]));
    await expectError(begin(a, H, null, d.document_id), /restore/);
    await db.query(`update public.documents set archived_at = now() - interval '31 days' where id = $1`, [d.document_id]);
    await expectError(as(db, a, (tx) => tx.query(`select public.set_document_archived($1, false)`, [d.document_id])), /too late/);
    await db.query(`update public.documents set archived_at = now() - interval '1 day' where id = $1`, [d.document_id]);
    await as(db, a, (tx) => tx.query(`select public.set_document_archived($1, false)`, [d.document_id]));
    await expectError(as(db, a, (tx) => tx.query(`update public.documents set scope = 'owner_private' where id = $1`, [d.document_id])), /permission/);
    await expectError(as(db, a, (tx) => tx.query(`update public.document_versions set status = 'available' where document_id = $1`, [d.document_id])), /permission/);
  });
});
