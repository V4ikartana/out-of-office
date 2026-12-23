/**
 * Slice 8 part 2: managed services (BR-STAFF-01, FSD §6.5). Demo fixtures only (D-015).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { expenseRpcPayload, type ExpenseDraft } from "@/domain/finance";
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

async function addProvider(
  by: string,
  H: Household,
  role = "cook",
  phone: string | null = null,
  consent = false,
) {
  return as(
    db,
    by,
    async (tx) =>
      (
        await tx.query<{ id: string }>(
          `select public.save_service_provider($1, null, 'Demo Helper', $2, $3, $4, 'monthly', null) id`,
          [H.id, role, phone, consent],
        )
      ).rows[0].id,
  );
}
async function inbox(userId: string) {
  return as(
    db,
    userId,
    async (tx) =>
      (
        await tx.query<{ event_type: string; deep_link: string }>(
          `select event_type, deep_link from public.notifications order by created_at`,
        )
      ).rows,
  );
}
const draft = (H: Household, payer: string, total: number): ExpenseDraft => ({
  id: uuid(9),
  title: "Cook salary",
  expenseDate: "2026-12-16",
  total,
  payers: [{ memberId: payer, amount: total }],
  split: { method: "equal", participants: H.members },
});
async function pay(
  by: string,
  H: Household,
  provider: string,
  period: string,
  total: number,
  repeat = false,
  key?: string,
) {
  const d = draft(H, by, total);
  return as(
    db,
    by,
    async (tx) =>
      (
        await tx.query<{ id: string }>(
          `select public.post_staff_payment($1, $2, $3, $4::jsonb, $5, $6) id`,
          [
            H.id,
            provider,
            period,
            JSON.stringify(expenseRpcPayload(d)),
            key ?? `staff-${d.id}`,
            repeat,
          ],
        )
      ).rows[0].id,
  );
}
async function proposeTerms(
  by: string,
  H: Household,
  provider: string,
  salary: number,
) {
  return as(
    db,
    by,
    async (tx) =>
      (
        await tx.query<{ id: string }>(
          `select public.propose_staff_terms($1, $2::jsonb, null, now() + interval '3 days') id`,
          [
            H.id,
            JSON.stringify({
              provider_id: provider,
              agreed_salary_paise: salary,
              pay_cycle: "monthly",
            }),
          ],
        )
      ).rows[0].id,
  );
}
async function vote(by: string, pid: string, response: "approve" | "reject") {
  const h = (
    await db.query<{ h: string }>(
      `select payload_hash h from public.proposals where id = $1`,
      [pid],
    )
  ).rows[0].h;
  return as(db, by, (tx) =>
    tx.query(`select public.respond_to_proposal($1, $2, $3, $4)`, [
      pid,
      response,
      h,
      response === "reject" ? "Too much" : null,
    ]),
  );
}
const salaryOf = async (id: string) =>
  (
    await db.query<{ s: string | null }>(
      `select agreed_salary_paise::text s from public.service_providers where id = $1`,
      [id],
    )
  ).rows[0].s;

describe("staff (FSD §6.5)", () => {
  it("never stores ID numbers, and a phone only with consent (AC4)", async () => {
    const H = await seedHousehold(db, "StaffData");
    const [a] = H.members;
    await expectError(
      addProvider(a, H, "cook", "+919876543210", false),
      /consent/,
    );
    const id = await addProvider(a, H, "cook", "+919876543210", true);
    const row = (
      await db.query<{ phone: string; c: boolean }>(
        `select phone, phone_consent_at is not null c from public.service_providers where id = $1`,
        [id],
      )
    ).rows[0];
    expect(row).toEqual({ phone: "+919876543210", c: true });
    await expectError(
      as(db, a, (tx) =>
        tx.query(
          `select public.save_service_provider($1, $2, 'Demo Helper', 'cook', null, false, 'monthly', 'Aadhaar 1234 5678 9012')`,
          [H.id, id],
        ),
      ),
      /check constraint|violates/,
    );
    await expectError(
      as(db, a, (tx) =>
        tx.query(
          `select public.save_service_provider($1, null, 'ABCDE1234F', 'maid', null, false, 'monthly', null)`,
          [H.id],
        ),
      ),
      /check constraint|violates/,
    );
    await expectError(
      as(db, a, (tx) =>
        tx.query(
          `select public.report_absence($1, current_date, null, null, 'Use card 1234-5678-9012')`,
          [id],
        ),
      ),
      /check constraint|violates/,
    );
    // Removing the number removes the consent record too.
    await as(db, a, (tx) =>
      tx.query(
        `select public.save_service_provider($1, $2, 'Demo Helper', 'cook', null, false, 'monthly', null)`,
        [H.id, id],
      ),
    );
    expect(
      (
        await db.query(
          `select 1 from public.service_providers where id = $1 and phone is null and phone_consent_at is null`,
          [id],
        )
      ).rows,
    ).toHaveLength(1);
  });

  it("tells every other resident when the cook is away (AC1)", async () => {
    const H = await seedHousehold(db, "StaffAbsent");
    const [a, b, c] = H.members;
    const id = await addProvider(a, H);
    await db.query(
      `delete from public.notifications where household_id = $1`,
      [H.id],
    ); // the "help added" notices
    const aid = await as(
      db,
      b,
      async (tx) =>
        (
          await tx.query<{ id: string }>(
            `select public.report_absence($1, current_date + 1, null, 'unwell', 'Order in') id`,
            [id],
          )
        ).rows[0].id,
    );
    expect(await inbox(b)).toEqual([]);
    for (const m of [a, c])
      expect(await inbox(m)).toEqual([
        { event_type: "service.absence", deep_link: `/household/staff/${id}` },
      ]);
    const absences = await as(
      db,
      c,
      async (tx) =>
        (
          await tx.query<{ status: string }>(
            `select status::text from public.service_absences where provider_id = $1`,
            [id],
          )
        ).rows,
    );
    expect(absences).toEqual([{ status: "reported" }]);
    await as(db, c, (tx) =>
      tx.query(`select public.cancel_absence($1)`, [aid]),
    );
    expect((await inbox(b)).map((i) => i.event_type)).toEqual([
      "service.absence_cancelled",
    ]);
    await expectError(
      as(db, a, (tx) =>
        tx.query(
          `select public.report_absence($1, current_date + 5, current_date + 2, null, null)`,
          [id],
        ),
      ),
      /check constraint|violates/,
    );
  });

  it("posts exactly one shared expense per provider and period (AC2)", async () => {
    const H = await seedHousehold(db, "StaffPay");
    const [a, b] = H.members;
    const id = await addProvider(a, H);
    const x = await pay(a, H, id, "2026-12", 1_200_000, false, "staff-pay-1");
    expect(
      await pay(a, H, id, "2026-12", 1_200_000, false, "staff-pay-1"),
    ).toBe(x); // a retry is the same payment
    const rows = (
      await db.query<{ n: number; category: string; status: string }>(
        `select (select count(*)::int from public.service_payments where provider_id = $1 and period = '2026-12') n, e.category, e.status::text
       from public.expenses e where e.id = $2`,
        [id, x],
      )
    ).rows;
    expect(rows).toEqual([{ n: 1, category: "staff", status: "posted" }]);
    await expectError(pay(b, H, id, "2026-12", 1_200_000), /already paid/);
    const advance = await pay(b, H, id, "2026-12", 200_000, true); // an advance, after the warning
    await pay(b, H, id, "2027-01", 1_200_000);
    expect((await inbox(b)).map((i) => i.event_type)).toContain("service.paid");
    // Reversing the period's expenses frees it again; the links stay as history.
    await as(db, a, (tx) =>
      tx.query(
        `select public.reverse_expense($1, 'Wrong amount', 'rev-staff-1')`,
        [x],
      ),
    );
    await as(db, b, (tx) =>
      tx.query(
        `select public.reverse_expense($1, 'Wrong amount', 'rev-staff-2')`,
        [advance],
      ),
    );
    await pay(a, H, id, "2026-12", 1_100_000);
    expect(
      (
        await db.query(
          `select 1 from public.service_payments where provider_id = $1 and period = '2026-12'`,
          [id],
        )
      ).rows,
    ).toHaveLength(3);
  });

  it("changes the agreed salary only through a proposal everyone approves (AC3)", async () => {
    const H = await seedHousehold(db, "StaffTerms");
    const [a, b, c] = H.members;
    const id = await addProvider(a, H);
    await expectError(
      as(db, a, (tx) =>
        tx.query(
          `update public.service_providers set agreed_salary_paise = 1 where id = $1`,
          [id],
        ),
      ),
      /permission denied/,
    );
    await expectError(
      as(db, a, (tx) =>
        tx.query(
          `select public.create_proposal($1, 'staff_terms', 'Sneaky', null, '{}'::jsonb, now() + interval '1 day', array[$2::uuid])`,
          [H.id, a],
        ),
      ),
      /staff page/,
    );
    const pid = await proposeTerms(a, H, id, 1_200_000);
    await expectError(
      proposeTerms(b, H, id, 1_300_000),
      /already an open salary proposal/,
    );
    await vote(b, pid, "approve");
    expect(await salaryOf(id)).toBeNull(); // silence is not consent
    await vote(c, pid, "approve");
    expect(await salaryOf(id)).toBe("1200000");
    // Once a salary is agreed, the pay cycle moves with it, not on its own.
    await expectError(
      as(db, b, (tx) =>
        tx.query(
          `select public.save_service_provider($1, $2, 'Demo Helper', 'cook', null, false, 'weekly', null)`,
          [H.id, id],
        ),
      ),
      /salary proposal/,
    );
    const p2 = await proposeTerms(b, H, id, 1_500_000);
    await vote(c, p2, "reject");
    expect(await salaryOf(id)).toBe("1200000");
    expect(
      // Proposal notifications open the decision itself (D-028).
      (await inbox(a)).some((i) => i.deep_link === `/household/decisions/${p2}`),
    ).toBe(true);
  });

  it("is invisible to other households; done-today is a tick, not a score", async () => {
    const H = await seedHousehold(db, "StaffIso");
    const X = await seedHousehold(db, "StaffIsoOther");
    const id = await addProvider(H.members[0], H, "maid");
    for (const table of [
      "service_providers",
      "service_absences",
      "service_payments",
      "service_schedule",
    ]) {
      expect(
        await as(
          db,
          X.members[0],
          async (tx) => (await tx.query(`select 1 from public.${table}`)).rows,
        ),
      ).toEqual([]);
    }
    await expectError(
      as(db, X.members[0], (tx) =>
        tx.query(
          `select public.report_absence($1, current_date, null, null, null)`,
          [id],
        ),
      ),
      /not a member/,
    );
    await expectError(addProvider(X.members[0], H), /not a member/);
    await as(db, H.members[1], (tx) =>
      tx.query(`select public.set_service_done($1, current_date, true)`, [id]),
    );
    await as(db, H.members[1], (tx) =>
      tx.query(`select public.set_service_done($1, current_date, true)`, [id]),
    );
    expect(
      (
        await db.query(
          `select 1 from public.service_completions where provider_id = $1`,
          [id],
        )
      ).rows,
    ).toHaveLength(1);
    await expectError(
      as(db, H.members[1], (tx) =>
        // Tomorrow in India: the rule uses the IST date, which runs ahead of UTC's current_date.
        tx.query(`select public.set_service_done($1, (now() at time zone 'Asia/Kolkata')::date + 1, true)`, [
          id,
        ]),
      ),
      /last week/,
    );
    const cols = (
      await db.query<{ c: string }>(
        `select column_name c from information_schema.columns where table_schema = 'public' and table_name like 'service_%'`,
      )
    ).rows.map((r) => r.c);
    expect(
      cols.filter((c) => /rating|score|location|photo|aadhaar|pan_/.test(c)),
    ).toEqual([]);
    const slot = await as(
      db,
      H.members[2],
      async (tx) =>
        (
          await tx.query<{ id: string }>(
            `select public.save_service_slot($1, null, 1, '07:00', '09:00', 'Breakfast') id`,
            [id],
          )
        ).rows[0].id,
    );
    await expectError(
      as(db, H.members[2], (tx) =>
        tx.query(
          `select public.save_service_slot($1, null, 2, '09:00', '08:00', null)`,
          [id],
        ),
      ),
      /check constraint|violates/,
    );
    await as(db, H.members[0], (tx) =>
      tx.query(`select public.delete_service_slot($1)`, [slot]),
    );
    await as(db, H.members[0], (tx) =>
      tx.query(`select public.set_provider_status($1, 'ended')`, [id]),
    );
    await expectError(
      as(db, H.members[0], (tx) =>
        tx.query(`select public.set_provider_status($1, 'active')`, [id]),
      ),
      /has ended/,
    );
  });
});
