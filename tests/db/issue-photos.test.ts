/**
 * Photos on repair issues (migration 0027, D-045). Demo fixtures only (D-015).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});

const issue = (H: Household) =>
  as(db, H.members[0], async (tx) =>
    (await tx.query<{ id: string }>(`select public.report_issue($1, 'Kitchen tap leaking', 'plumbing', 'medium', null, null) id`, [H.id])).rows[0].id);
const begin = (by: string, i: string, mime = "image/jpeg", size = 1000) =>
  as(db, by, async (tx) => (await tx.query<{ photo_id: string; storage_path: string }>(`select * from public.begin_issue_photo($1, $2, $3)`, [i, mime, size])).rows[0]);
const finish = (by: string, id: string, ok = true) => as(db, by, (tx) => tx.query(`select public.finish_issue_photo($1, $2)`, [id, ok]));
const visible = (by: string, i: string) =>
  as(db, by, async (tx) => (await tx.query<{ id: string }>(`select id from public.issue_photos where issue_id = $1`, [i])).rows.map((r) => r.id));

describe("repair issue photos (FSD §6.7)", () => {
  it("any resident adds a photo; everyone sees it once the upload finishes", async () => {
    const H = await seedHousehold(db, "IssuePhotoAdd");
    const [a, b, c] = H.members;
    const i = await issue(H);
    const slot = await begin(b, i);
    expect(slot.storage_path).toBe(`${H.id}/${i}/${slot.photo_id}`);
    expect(await visible(c, i)).toEqual([]); // unfinished uploads are the uploader's own
    expect(await visible(b, i)).toEqual([slot.photo_id]);
    await finish(b, slot.photo_id);
    expect(await visible(a, i)).toEqual([slot.photo_id]);
    await expectError(finish(b, slot.photo_id), /already finished/);
  });

  it("takes photos only, up to 10 MB and three per issue", async () => {
    const H = await seedHousehold(db, "IssuePhotoLimits");
    const [a] = H.members;
    const i = await issue(H);
    await expectError(begin(a, i, "application/pdf"), /only a photo/);
    await expectError(begin(a, i, "image/jpeg", 10485761), /10 MB/);
    for (let n = 0; n < 3; n++) await finish(a, (await begin(a, i, "image/png")).photo_id);
    await expectError(begin(a, i), /up to three/);
  });

  it("removing keeps the row on record but hides it from everyone, and frees a slot", async () => {
    const H = await seedHousehold(db, "IssuePhotoRemove");
    const [a, b] = H.members;
    const i = await issue(H);
    const slots: { photo_id: string; storage_path: string }[] = [];
    for (let n = 0; n < 3; n++) {
      const s = await begin(a, i);
      await finish(a, s.photo_id);
      slots.push(s);
    }
    const path = await as(db, b, async (tx) => (await tx.query<{ p: string }>(`select public.remove_issue_photo($1) p`, [slots[0].photo_id])).rows[0].p);
    expect(path).toBe(slots[0].storage_path);
    expect(await visible(a, i)).not.toContain(slots[0].photo_id);
    const again = await as(db, b, async (tx) => (await tx.query<{ p: string }>(`select public.remove_issue_photo($1) p`, [slots[0].photo_id])).rows[0].p);
    expect(again).toBe(path);
    await begin(a, i); // a slot is free again
    const row = await db.query<{ status: string }>(`select status from public.issue_photos where id = $1`, [slots[0].photo_id]);
    expect(row.rows[0].status).toBe("removed");
  });

  it("is invisible and untouchable from another household", async () => {
    const H = await seedHousehold(db, "IssuePhotoIso");
    const O = await seedHousehold(db, "IssuePhotoOther");
    const i = await issue(H);
    const s = await begin(H.members[0], i);
    await finish(H.members[0], s.photo_id);
    expect(await visible(O.members[0], i)).toEqual([]);
    await expectError(begin(O.members[0], i), /not found/);
    await expectError(as(db, O.members[0], (tx) => tx.query(`select public.remove_issue_photo($1)`, [s.photo_id])), /not found/);
    await expectError(finish(O.members[0], s.photo_id), /not found/);
    await expectError(as(db, O.members[0], (tx) => tx.query(`insert into public.issue_photos (household_id, issue_id, storage_path, mime, size_bytes, uploaded_by) values ($1, $2, 'x', 'image/png', 1, $3)`, [H.id, i, O.members[0]])), /permission denied/);
  });
});
