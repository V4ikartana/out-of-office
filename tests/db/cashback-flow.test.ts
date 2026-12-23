/**
 * Slice 5 part 3: cashback driven by the cashback forms' output exactly as the server actions call
 * the RPCs (migration 0006 rules), on PGlite under RLS. FSD §5.3, FSD-FIN-03-AC1/AC4, D-022.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  buildCashbackCredit,
  buildCashbackReversal,
  buildExpectedCashback,
  buildExpenseDraft,
  expenseRpcPayload,
  type CashbackExpense,
  type ExpenseFormInput,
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

async function balances(viewer: string, hh: Household): Promise<number[]> {
  return as(db, viewer, async (tx) => {
    const { rows } = await tx.query<{ user_id: string; balance_paise: string }>(
      `select user_id, balance_paise from public.member_balances where household_id = $1`,
      [hh.id],
    );
    const m = new Map(rows.map((r) => [r.user_id, Number(r.balance_paise)]));
    return hh.members.map((id) => m.get(id) ?? 0);
  });
}

function form(over: Partial<ExpenseFormInput>): ExpenseFormInput {
  return {
    id: crypto.randomUUID(),
    title: "Demo electricity",
    category: "electricity",
    expenseDate: addDays(today, -1),
    amount: "3000",
    payerId: "",
    multiPayer: false,
    payerAmounts: {},
    method: "equal",
    participants: [],
    values: {},
    items: [],
    notes: "",
    ...over,
  };
}

/** Posts an expense the way postExpense() does and returns what the cashback actions load. */
async function post(
  H: Household,
  actor: string,
  input: ExpenseFormInput,
): Promise<CashbackExpense> {
  const r = buildExpenseDraft(input, { memberIds: H.members, today });
  if (!r.ok) throw new Error(`bad fixture: ${JSON.stringify(r.errors)}`);
  await as(db, actor, (tx) =>
    tx.query(`select public.post_expense($1, $2::jsonb, $3)`, [
      H.id,
      JSON.stringify(expenseRpcPayload(r.draft)),
      `expense:${r.draft.id}`,
    ]),
  );
  return {
    id: r.draft.id,
    total: r.draft.total,
    payers: r.draft.payers,
    split: r.draft.split,
    status: "posted",
    creditedOnExpense: 0,
  };
}

async function creditedOn(expenseId: string): Promise<number> {
  const { rows } = await db.query<{ n: string }>(
    `select coalesce(sum(credited_paise), 0)::text n from public.cashback_rewards where expense_id = $1`,
    [expenseId],
  );
  return Number(rows[0].n);
}

/** addCashback(): register an expected reward for the signed-in payer. */
async function addExpected(
  H: Household,
  me: string,
  expense: CashbackExpense,
  value: string,
  mode: "amount" | "percent" = "amount",
) {
  const r = buildExpectedCashback(
    { program: "Demo card 1", mode, value },
    { meId: me, expense, existingRecipientIds: [] },
  );
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return as(db, me, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `select public.register_cashback($1, $2, $3, $4, $5) as id`,
      [
        expense.id,
        me,
        r.reward.program,
        r.reward.rateBp,
        r.reward.expectedPaise,
      ],
    );
    return rows[0].id;
  });
}

/** bookCashback(): credit or claw back, with the expense-wide credited total loaded fresh. */
async function book(
  me: string,
  rewardId: string,
  expense: CashbackExpense,
  amount: string,
  direction: "credit" | "clawback",
) {
  const { rows } = await db.query<{ credited_paise: string; status: string }>(
    `select credited_paise::text, status from public.cashback_rewards where id = $1`,
    [rewardId],
  );
  const fresh = { ...expense, creditedOnExpense: await creditedOn(expense.id) };
  const reward = {
    id: rewardId,
    recipientId: me,
    creditedPaise: Number(rows[0].credited_paise),
    status: rows[0].status,
  };
  const build =
    direction === "credit" ? buildCashbackCredit : buildCashbackReversal;
  const r = build({ amount }, { meId: me, reward, expense: fresh });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  await as(db, me, (tx) =>
    tx.query(`select public.book_cashback($1, $2, $3::jsonb, $4)`, [
      rewardId,
      r.delta,
      JSON.stringify(r.entries),
      `cashback:${crypto.randomUUID()}`,
    ]),
  );
}

describe("cashback forms → RPCs", () => {
  it("₹3,000 electricity with ₹300 credited leaves ₹900 net each (FSD-FIN-03-AC1)", async () => {
    const H = await seedHousehold(db, "CbElec");
    const [a, b, c] = H.members;
    const x = await post(H, a, form({ payerId: a, participants: [a, b, c] }));
    const reward = await addExpected(H, a, x, "10", "percent");
    expect(await balances(a, H)).toEqual([200_000, -100_000, -100_000]); // expected only: no ledger effect
    await book(a, reward, x, "300", "credit");
    // a paid 3,000, kept 300 cashback, gets 1,800 back: 3,000 − 300 − 1,800 = 900, same as b and c.
    expect(await balances(a, H)).toEqual([180_000, -90_000, -90_000]);
    const { rows } = await db.query(
      `select status, credited_paise::int from public.cashback_rewards where id = $1`,
      [reward],
    );
    expect(rows[0]).toEqual({ status: "credited", credited_paise: 30_000 });
  });

  it("a partial credit then a claw-back returns everyone to the gross split", async () => {
    const H = await seedHousehold(db, "CbClaw");
    const [a, b, c] = H.members;
    const x = await post(
      H,
      a,
      form({ amount: "1000", payerId: a, participants: [a, b, c] }),
    );
    const gross = await balances(a, H);
    const reward = await addExpected(H, a, x, "250");
    await book(a, reward, x, "100", "credit");
    let { rows } = await db.query(
      `select status from public.cashback_rewards where id = $1`,
      [reward],
    );
    expect(rows[0]).toEqual({ status: "partially_credited" });
    await book(a, reward, x, "100", "clawback");
    expect(await balances(a, H)).toEqual(gross);
    ({ rows } = await db.query(
      `select status from public.cashback_rewards where id = $1`,
      [reward],
    ));
    expect(rows[0]).toEqual({ status: "reversed" });
  });

  it("only the recipient can add, credit or reject their cashback (D-022)", async () => {
    const H = await seedHousehold(db, "CbWho");
    const [a, b, c] = H.members;
    const x = await post(
      H,
      a,
      form({ amount: "900", payerId: a, participants: [a, b, c] }),
    );
    await expectError(
      as(db, b, (tx) =>
        tx.query(`select public.register_cashback($1, $2, null, null, 5000)`, [
          x.id,
          a,
        ]),
      ),
      /only the person who receives/,
    );
    const reward = await addExpected(H, a, x, "50");
    await expectError(
      as(db, b, (tx) =>
        tx.query(`select public.book_cashback($1, 5000, $2::jsonb, 'cb-b')`, [
          reward,
          JSON.stringify([
            { user_id: a, amount_paise: -5000 },
            { user_id: b, amount_paise: 5000 },
          ]),
        ]),
      ),
      /only the person who received/,
    );
    await expectError(
      as(db, c, (tx) =>
        tx.query(`select public.reject_cashback($1)`, [reward]),
      ),
      /only the person who received/,
    );
  });

  it("credited cashback across every reward on one expense can't exceed the expense (FSD-FIN-03-AC4)", async () => {
    const H = await seedHousehold(db, "CbCap");
    const [a, b, c] = H.members;
    // a and b each paid half of a ₹1,000 bill on their own cards.
    const x = await post(
      H,
      a,
      form({
        amount: "1000",
        multiPayer: true,
        payerAmounts: { [a]: "500", [b]: "500" },
        participants: [a, b, c],
      }),
    );
    const ra = await addExpected(H, a, x, "700");
    const rb = await addExpected(H, b, x, "700");
    await book(a, ra, x, "700", "credit");
    // The form stops b at the ₹300 left...
    const fresh = { ...x, creditedOnExpense: await creditedOn(x.id) };
    const r = buildCashbackCredit(
      { amount: "700" },
      {
        meId: b,
        reward: {
          id: rb,
          recipientId: b,
          creditedPaise: 0,
          status: "expected",
        },
        expense: fresh,
      },
    );
    expect(r.ok).toBe(false);
    // ...and so does the database, even with entries built as if nothing had been credited yet.
    const sneaky = buildCashbackCredit(
      { amount: "700" },
      {
        meId: b,
        reward: {
          id: rb,
          recipientId: b,
          creditedPaise: 0,
          status: "expected",
        },
        expense: x,
      },
    );
    if (!sneaky.ok) throw new Error("fixture");
    await expectError(
      as(db, b, (tx) =>
        tx.query(`select public.book_cashback($1, $2, $3::jsonb, 'cb-cap')`, [
          rb,
          sneaky.delta,
          JSON.stringify(sneaky.entries),
        ]),
      ),
      /out of range/,
    );
    await book(b, rb, x, "300", "credit");
    expect(await creditedOn(x.id)).toBe(100_000);
    expect((await balances(a, H)).reduce((s, v) => s + v, 0)).toBe(0);
  });

  it("'didn't arrive' rejects expected cashback, but not cashback that was credited", async () => {
    const H = await seedHousehold(db, "CbReject");
    const [a, b, c] = H.members;
    const x = await post(
      H,
      a,
      form({ amount: "600", payerId: a, participants: [a, b, c] }),
    );
    const reward = await addExpected(H, a, x, "60");
    const { rows } = await as(db, a, (tx) =>
      tx.query<{ s: string }>(`select public.reject_cashback($1) as s`, [
        reward,
      ]),
    );
    expect(rows[0].s).toBe("rejected");
    const audit = await db.query(
      `select count(*)::int n from public.audit_events where entity_id = $1 and action = 'cashback.rejected'`,
      [reward],
    );
    expect(audit.rows[0]).toEqual({ n: 1 });

    const y = await post(
      H,
      a,
      form({ amount: "600", payerId: a, participants: [a, b, c] }),
    );
    const r2 = await addExpected(H, a, y, "60");
    await book(a, r2, y, "60", "credit");
    await expectError(
      as(db, a, (tx) => tx.query(`select public.reject_cashback($1)`, [r2])),
      /clawed back instead/,
    );
  });

  it("a reversed expense can't take cashback; logged-out and other-household callers are refused", async () => {
    const H = await seedHousehold(db, "CbRev");
    const O = await seedHousehold(db, "CbOther");
    const [a, b, c] = H.members;
    const x = await post(
      H,
      a,
      form({ amount: "300", payerId: a, participants: [a, b, c] }),
    );
    await as(db, a, (tx) =>
      tx.query(`select public.reverse_expense($1, 'demo mistake', $2)`, [
        x.id,
        `reverse:${x.id}`,
      ]),
    );
    await expectError(
      as(db, a, (tx) =>
        tx.query(`select public.register_cashback($1, $2, null, null, 1000)`, [
          x.id,
          a,
        ]),
      ),
      /reversed/,
    );
    const y = await post(
      H,
      a,
      form({ amount: "300", payerId: a, participants: [a, b, c] }),
    );
    const reward = await addExpected(H, a, y, "30");
    await expectError(
      as(db, null, (tx) =>
        tx.query(`select public.reject_cashback($1)`, [reward]),
      ),
      /permission denied|not a member/,
    );
    await expectError(
      as(db, O.members[0], (tx) =>
        tx.query(`select public.reject_cashback($1)`, [reward]),
      ),
      /not a member|permission/,
    );
  });
});
