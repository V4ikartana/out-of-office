/**
 * Slice 5 part 2: record → confirm / dispute / withdraw, driven by the record-payment form's output
 * exactly as the server actions call the RPCs (same keys), on PGlite under RLS.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  buildExpenseDraft,
  buildSettlement,
  expenseRpcPayload,
  planSettlements,
} from "@/domain/finance";
import { addDays, istToday } from "@/lib/dates";
import {
  as,
  createDb,
  expectError,
  seedHousehold,
  type Db,
  type Household,
} from "./harness";

let db: Db;
const today = istToday(new Date());

beforeAll(async () => {
  db = await createDb();
});

async function balances(viewer: string, hh: Household) {
  return as(db, viewer, async (tx) => {
    const { rows } = await tx.query<{ user_id: string; balance_paise: string }>(
      `select user_id, balance_paise from public.member_balances where household_id = $1`,
      [hh.id],
    );
    return new Map(rows.map((r) => [r.user_id, Number(r.balance_paise)]));
  });
}

/** a pays ₹900 shared equally: b and c each owe a ₹300. */
async function setup(label: string) {
  const H = await seedHousehold(db, label);
  const [a, b, c] = H.members;
  const r = buildExpenseDraft(
    {
      id: crypto.randomUUID(),
      title: "Demo groceries",
      category: "groceries",
      expenseDate: addDays(today, -1),
      amount: "900",
      payerId: a,
      multiPayer: false,
      payerAmounts: {},
      method: "equal",
      participants: [a, b, c],
      values: {},
      items: [],
      notes: "",
    },
    { memberIds: H.members, today },
  );
  if (!r.ok) throw new Error("bad fixture");
  await as(db, a, (tx) =>
    tx.query(`select public.post_expense($1, $2::jsonb, $3)`, [
      H.id,
      JSON.stringify(expenseRpcPayload(r.draft)),
      `expense:${r.draft.id}`,
    ]),
  );
  return { H, a, b, c };
}

/** What recordSettlement() in src/app/(app)/finance/settlements/actions.ts sends. */
async function record(H: Household, payer: string, to: string, amount: string) {
  const plan = planSettlements(await balances(payer, H));
  const r = buildSettlement(
    {
      id: crypto.randomUUID(),
      toId: to,
      amount,
      method: "upi",
      reference: "Demo ref 1234",
    },
    { meId: payer, memberIds: H.members, plan },
  );
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  const s = r.settlement;
  const call = () =>
    as(
      db,
      payer,
      async (tx) =>
        (
          await tx.query<{ id: string }>(
            `select public.record_settlement($1, $2, $3, $4, $5, $6) as id`,
            [
              H.id,
              s.toId,
              s.amount,
              s.method,
              s.reference,
              `settlement:${s.id}`,
            ],
          )
        ).rows[0].id,
    );
  const id = await call();
  expect(await call()).toBe(id); // a double tap records one payment
  return { id, warning: r.warning };
}

describe("settle-up payments", () => {
  it("the plan suggests b → a ₹300; confirming squares b and leaves c's debt alone", async () => {
    const { H, a, b, c } = await setup("PayConfirm");
    expect(planSettlements(await balances(a, H))).toEqual(
      expect.arrayContaining([
        { from: b, to: a, amount: 30000 },
        { from: c, to: a, amount: 30000 },
      ]),
    );
    const { id, warning } = await record(H, b, a, "300");
    expect(warning).toBeNull();
    expect((await balances(b, H)).get(b)).toBe(-30000); // recording alone changes nothing
    await as(db, a, (tx) =>
      tx.query(`select public.confirm_settlement($1, true, null)`, [id]),
    );
    const after = await balances(c, H);
    expect([after.get(a), after.get(b), after.get(c)]).toEqual([
      30000, 0, -30000,
    ]);
  });

  it("a dispute keeps balances unchanged and shows the reason to everyone", async () => {
    const { H, a, b, c } = await setup("PayDispute");
    const { id } = await record(H, b, a, "250");
    await as(db, a, (tx) =>
      tx.query(
        `select public.confirm_settlement($1, false, 'Demo: not received yet')`,
        [id],
      ),
    );
    const seenByC = await as(
      db,
      c,
      async (tx) =>
        (
          await tx.query<{ status: string; dispute_reason: string }>(
            `select status, dispute_reason from public.settlements where id = $1`,
            [id],
          )
        ).rows[0],
    );
    expect(seenByC).toEqual({
      status: "disputed",
      dispute_reason: "Demo: not received yet",
    });
    expect((await balances(b, H)).get(b)).toBe(-30000);
    // The recipient can still confirm once it's sorted out.
    await as(db, a, (tx) =>
      tx.query(`select public.confirm_settlement($1, true, null)`, [id]),
    );
    expect((await balances(b, H)).get(b)).toBe(-5000);
  });

  it("only the payer can withdraw, only before confirmation, and withdrawing twice is harmless", async () => {
    const { H, a, b, c } = await setup("PayWithdraw");
    const { id } = await record(H, b, a, "300");
    await expectError(
      as(db, a, (tx) =>
        tx.query(`select public.withdraw_settlement($1)`, [id]),
      ),
      /only the person who paid/,
    );
    await expectError(
      as(db, c, (tx) =>
        tx.query(`select public.withdraw_settlement($1)`, [id]),
      ),
      /only the person who paid/,
    );
    await as(db, b, (tx) =>
      tx.query(`select public.withdraw_settlement($1)`, [id]),
    );
    await as(db, b, (tx) =>
      tx.query(`select public.withdraw_settlement($1)`, [id]),
    );
    const status = await as(
      db,
      a,
      async (tx) =>
        (
          await tx.query<{ status: string }>(
            `select status from public.settlements where id = $1`,
            [id],
          )
        ).rows[0].status,
    );
    expect(status).toBe("cancelled");
    // A withdrawn payment can't then be confirmed, and never touched the ledger.
    await expectError(
      as(db, a, (tx) =>
        tx.query(`select public.confirm_settlement($1, true, null)`, [id]),
      ),
      /cancelled/,
    );
    expect((await balances(b, H)).get(b)).toBe(-30000);
    const audit = await as(
      db,
      a,
      async (tx) =>
        (
          await tx.query(
            `select 1 from public.audit_events where entity_id = $1 and action = 'settlement.withdrawn'`,
            [id],
          )
        ).rows.length,
    );
    expect(audit).toBe(1);
  });

  it("a confirmed payment cannot be withdrawn", async () => {
    const { H, a, b } = await setup("PayNoWithdraw");
    const { id } = await record(H, b, a, "300");
    await as(db, a, (tx) =>
      tx.query(`select public.confirm_settlement($1, true, null)`, [id]),
    );
    await expectError(
      as(db, b, (tx) =>
        tx.query(`select public.withdraw_settlement($1)`, [id]),
      ),
      /cannot be withdrawn/,
    );
  });

  it("paying more than owed is allowed with a warning, and flips who is owed", async () => {
    const { H, a, b } = await setup("PayOver");
    const { id, warning } = await record(H, b, a, "400");
    expect(warning).toBe("This is more than you owe them (₹300.00).");
    await as(db, a, (tx) =>
      tx.query(`select public.confirm_settlement($1, true, null)`, [id]),
    );
    expect((await balances(b, H)).get(b)).toBe(10000);
  });

  it("logged-out visitors and other households can't withdraw", async () => {
    const { H, a, b } = await setup("PayOutsider");
    const Other = await seedHousehold(db, "PayOther");
    const { id } = await record(H, b, a, "300");
    await expectError(
      as(db, null, (tx) =>
        tx.query(`select public.withdraw_settlement($1)`, [id]),
      ),
      /permission denied/,
    );
    await expectError(
      as(db, Other.members[0], (tx) =>
        tx.query(`select public.withdraw_settlement($1)`, [id]),
      ),
      /./,
    );
  });
});
