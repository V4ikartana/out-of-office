/**
 * Settling the deposit at move-out (FSD §6.12, migration 0026, D-044). Demo fixtures only (D-015).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});

const day = (offset: number) => new Date(Date.now() + 5.5 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);
const deadline = () => new Date(Date.now() + 3 * 86_400_000).toISOString();
const call = (by: string, sql: string, params: unknown[]) => as(db, by, (tx) => tx.query(sql, params));
const vote = (by: string, proposal: string, response = "approve") =>
  as(db, by, async (tx) => {
    const h = (await tx.query<{ h: string }>(`select payload_hash h from public.proposals where id = $1`, [proposal])).rows[0].h;
    return (await tx.query<{ s: string }>(`select public.respond_to_proposal($1, $2, $3, null) s`, [proposal, response, h])).rows[0].s;
  });
const exitCase = (id: string) =>
  db.query<{ status: string; proposal_id: string | null; deposit_proposal_id: string | null; deposit_settled_at: string | null }>(
    `select status, proposal_id, deposit_proposal_id, deposit_settled_at from public.exit_cases where id = $1`, [id]).then((r) => r.rows[0]);
const held = (H: Household, u: string) =>
  db.query<{ h: string }>(`select public.deposit_held($1, $2)::text h`, [H.id, u]).then((r) => Number(r.rows[0].h));

/** Everyone pays ₹20,000 in; the first resident gives notice and the date is agreed. */
async function agreedExit(label: string) {
  const H = await seedHousehold(db, label);
  const [a, b, c] = H.members;
  for (const u of H.members)
    await call(u, `select public.record_deposit_entry($1, $2, 'contribution', 2000000, $3, null)`, [H.id, u, day(-60)]);
  const id = (await as(db, a, (tx) => tx.query<{ id: string }>(`select public.start_exit($1, $2, null, $3) id`, [H.id, day(20), deadline()]))).rows[0].id;
  const p = (await exitCase(id)).proposal_id!;
  await vote(b, p);
  await vote(c, p);
  expect((await exitCase(id)).status).toBe("agreed");
  return { H, id, a, b, c };
}
const propose = (by: string, id: string, lines: { member: string; deduction_paise: number }[], refund: number, note: string | null = "Repainting") =>
  as(db, by, async (tx) =>
    (await tx.query<{ p: string }>(`select public.propose_exit_deposit($1, $2::jsonb, $3, $4, $5) p`, [id, JSON.stringify(lines), refund, note, deadline()])).rows[0].p);

describe("deposit at move-out (FSD §6.12)", () => {
  it("records each person's agreed deduction and the leaver's refund once everyone approves", async () => {
    const { H, id, a, b, c } = await agreedExit("ExitDepositOk");
    const p = await propose(b, id, [
      { member: a, deduction_paise: 300000 },
      { member: b, deduction_paise: 150000 },
      { member: c, deduction_paise: 150000 },
    ], 1700000);
    expect(await vote(a, p)).toBe("open"); // proposer b approved already; the leaver approves too
    expect(await held(H, a)).toBe(2000000); // nothing recorded before everyone agrees
    expect(await vote(c, p)).toBe("approved");
    expect(await held(H, a)).toBe(0);
    expect(await held(H, b)).toBe(1850000);
    expect(await held(H, c)).toBe(1850000);
    expect((await exitCase(id)).deposit_settled_at).not.toBeNull();
    const item = await db.query<{ done: boolean }>(`select done from public.exit_items where case_id = $1 and item = 'deposit'`, [id]);
    expect(item.rows[0].done).toBe(true);
    await expectError(propose(a, id, [], 0), /already settled/);
  });

  it("refuses a plan that doesn't leave the leaver with nothing held, over-deducts, or skips the reason", async () => {
    const { id, a, b } = await agreedExit("ExitDepositBad");
    await expectError(propose(b, id, [], 1000000), /must equal what they have in/);
    await expectError(propose(b, id, [{ member: b, deduction_paise: 2500000 }], 2000000), /more than what that person has/);
    await expectError(propose(b, id, [{ member: a, deduction_paise: 100000 }], 1900000, null), /say what the landlord deducted/);
    await expectError(propose(b, id, [{ member: a, deduction_paise: 100000 }, { member: a, deduction_paise: 1 }], 1899999), /once/);
  });

  it("a rejection frees the case for a new plan; a stale plan is set aside, not applied", async () => {
    const { H, id, a, b, c } = await agreedExit("ExitDepositStale");
    const first = await propose(a, id, [], 2000000, null);
    expect(await vote(b, first, "reject")).toBe("rejected");
    expect((await exitCase(id)).deposit_proposal_id).toBeNull();
    const second = await propose(a, id, [], 2000000, null);
    await expectError(propose(b, id, [], 2000000, null), /already waiting/);
    // The leaver's deposit changes before the last approval: the plan no longer matches.
    await call(a, `select public.record_deposit_entry($1, $2, 'contribution', 100000, $3, null)`, [H.id, a, day(-1)]);
    await vote(b, second);
    expect(await vote(c, second)).toBe("approved");
    expect(await exitCase(id)).toMatchObject({ deposit_proposal_id: null, deposit_settled_at: null });
    expect(await held(H, a)).toBe(2100000);
  });

  it("final settlement waits for the deposit", async () => {
    const { id, a, b, c } = await agreedExit("ExitDepositSettle");
    await call(a, `select public.start_exit_settling($1)`, [id]);
    for (const item of ["final_bills", "deposit", "assets", "keys", "utilities", "replacement"])
      await call(b, `select public.set_exit_item($1, $2, true, null)`, [id, item]);
    await expectError(call(b, `select public.settle_exit($1)`, [id]), /deposit isn't settled/);
    const p = await propose(c, id, [], 2000000, null);
    await vote(a, p);
    expect(await vote(b, p)).toBe("approved");
    await call(b, `select public.settle_exit($1)`, [id]);
    expect((await exitCase(id)).status).toBe("settled");
  });

  it("can't be proposed from another household or applied directly", async () => {
    const { id } = await agreedExit("ExitDepositIso");
    const O = await seedHousehold(db, "ExitDepositOther");
    await expectError(propose(O.members[0], id, [], 2000000, null), /member|42501|not found/i);
    await expectError(as(db, O.members[0], (tx) => tx.query(`select public.apply_exit_deposit(gen_random_uuid())`)), /permission denied/);
  });
});
