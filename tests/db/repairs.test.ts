/**
 * Repairs and household contacts (BR-CARE-01, migration 0016). Demo fixtures only (D-015).
 */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { expenseRpcPayload } from "@/domain/finance";
import { istToday } from "@/lib/dates";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});

const report = (by: string, H: Household, severity = "medium", contact: string | null = null) =>
  as(
    db,
    by,
    async (tx) =>
      (
        await tx.query<{ id: string }>(
          `select public.report_issue($1, 'Kitchen tap leaking', 'plumbing', $2, null, $3) id`,
          [H.id, severity, contact],
        )
      ).rows[0].id,
  );
const setStatus = (by: string, id: string, status: string, note: string | null = null) =>
  as(db, by, (tx) => tx.query(`select public.set_issue_status($1, $2, $3)`, [id, status, note]));
const inbox = (u: string) =>
  as(db, u, async (tx) => (await tx.query<{ title: string; priority: string; deep_link: string }>(
    `select title, priority, deep_link from public.notifications where user_id = $1 order by created_at`, [u])).rows);

describe("repairs (FSD §6.7)", () => {
  it("tells everyone else at once about an urgent issue, neutrally (AC1), and nobody about a medium one", async () => {
    const H = await seedHousehold(db, "RepairUrgent");
    const [a, b, c] = H.members;
    await report(a, H, "medium");
    expect(await inbox(b)).toEqual([]);
    const id = await report(a, H, "urgent");
    for (const u of [b, c])
      expect(await inbox(u)).toEqual([{ title: "Urgent repair reported", priority: "urgent", deep_link: `/household/issues/${id}` }]);
    expect(await inbox(a)).toEqual([]);
  });

  it("lets anyone move an issue on, only along the allowed steps, and needs a note to finish", async () => {
    const H = await seedHousehold(db, "RepairStatus");
    const [a, b] = H.members;
    const id = await report(a, H);
    await expectError(setStatus(b, id, "resolved"), /how it was fixed/);
    await setStatus(b, id, "in_progress");
    await setStatus(b, id, "resolved", "Replaced the washer");
    expect(await inbox(a)).toEqual([{ title: "Repair marked fixed", priority: "normal", deep_link: `/household/issues/${id}` }]);
    await expectError(setStatus(a, id, "wont_fix", "no"), /can't move/);
    await setStatus(a, id, "open"); // reopen within 7 days
    await expectError(setStatus(a, id, "wont_fix"), /say why/);
    await setStatus(a, id, "wont_fix", "Landlord is replacing the whole sink");
    await expectError(setStatus(a, id, "open"), /can't move/);
  });

  it("closes the door on reopening 7 days after a fix", async () => {
    const H = await seedHousehold(db, "RepairClose");
    const id = await report(H.members[0], H);
    await setStatus(H.members[0], id, "resolved", "Fixed");
    await db.query(`update public.repair_issues set resolved_at = now() - interval '8 days' where id = $1`, [id]);
    await expectError(setStatus(H.members[1], id, "open"), /can't move/);
  });

  it("lets people volunteer only themselves", async () => {
    const H = await seedHousehold(db, "RepairVolunteer");
    const [a, b] = H.members;
    const id = await report(a, H);
    await as(db, b, (tx) => tx.query(`select public.volunteer_for_issue($1, true)`, [id]));
    await expectError(as(db, a, (tx) => tx.query(`select public.volunteer_for_issue($1, true)`, [id])), /already volunteered/);
    await as(db, a, (tx) => tx.query(`select public.volunteer_for_issue($1, false)`, [id])); // can't remove someone else
    const v = await as(db, a, (tx) => tx.query(`select volunteer_id from public.repair_issues where id = $1`, [id]));
    expect(v.rows[0]).toEqual({ volunteer_id: b });
  });

  it("links exactly one posted repair expense (AC3)", async () => {
    const H = await seedHousehold(db, "RepairPay");
    const [a] = H.members;
    const id = await report(a, H);
    const payload = (xid: string) =>
      JSON.stringify(
        expenseRpcPayload({
          id: xid,
          title: "Plumber",
          expenseDate: istToday(new Date()),
          total: 60000,
          payers: [{ memberId: a, amount: 60000 }],
          split: { method: "equal", participants: H.members },
        }),
      );
    const pay = (xid: string, key: string) =>
      as(db, a, async (tx) => (await tx.query<{ id: string }>(`select public.pay_repair($1, $2, $3::jsonb, $4) id`, [H.id, id, payload(xid), key])).rows[0].id);
    const x1 = randomUUID();
    expect(await pay(x1, `repair:${x1}`)).toBe(x1);
    expect(await pay(x1, `repair:${x1}`)).toBe(x1); // a retry returns the same expense
    const x2 = randomUUID();
    await expectError(pay(x2, `repair:${x2}`), /already has an expense/);
    const row = await as(db, a, (tx) =>
      tx.query(`select i.expense_id, e.category from public.repair_issues i join public.expenses e on e.id = i.expense_id where i.id = $1`, [id]));
    expect(row.rows).toEqual([{ expense_id: x1, category: "maintenance" }]);
  });
});

describe("contacts", () => {
  it("are shared with the household, archived not removed, and refuse ID numbers", async () => {
    const H = await seedHousehold(db, "Contacts");
    const other = await seedHousehold(db, "ContactsOther");
    const [a, b] = H.members;
    const cid = await as(db, a, async (tx) =>
      (await tx.query<{ id: string }>(`select public.save_contact($1, null, 'Building security', 'building', '+919876543210', null) id`, [H.id])).rows[0].id);
    const issue = await report(b, H, "high", cid);
    await as(db, b, (tx) => tx.query(`select public.archive_contact($1)`, [cid]));
    const seen = await as(db, b, (tx) => tx.query(`select archived_at is not null archived from public.household_contacts where id = $1`, [cid]));
    expect(seen.rows).toEqual([{ archived: true }]);
    const link = await as(db, a, (tx) => tx.query(`select contact_id from public.repair_issues where id = $1`, [issue]));
    expect(link.rows).toEqual([{ contact_id: cid }]);
    await expectError(report(a, H, "low", cid), /contact not found/); // archived contacts can't be picked
    await expectError(
      as(db, a, (tx) => tx.query(`select public.save_contact($1, null, 'Agent', 'landlord', '1234', 'PAN ABCDE1234F')`, [H.id])),
      /check/,
    );
    const outsider = await as(db, other.members[0], (tx) => tx.query(`select count(*)::int n from public.household_contacts where household_id = $1`, [H.id]));
    expect(outsider.rows[0]).toEqual({ n: 0 });
    await expectError(as(db, other.members[0], (tx) => tx.query(`select public.set_issue_status($1, 'in_progress', null)`, [issue])), /member/);
    await expectError(as(db, null, (tx) => tx.query(`select public.report_issue($1, 'Door stuck', 'structural', 'low', null, null)`, [H.id])), /authenticated|permission/);
  });

  it("can't be written to directly", async () => {
    const H = await seedHousehold(db, "ContactsDirect");
    await expectError(
      as(db, H.members[0], (tx) =>
        tx.query(`insert into public.repair_issues (household_id, title, category, severity) values ($1, 'Sneaky', 'other', 'low')`, [H.id])),
      /permission/,
    );
  });
});
