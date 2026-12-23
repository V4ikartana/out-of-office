/**
 * Moving out (BR-EXIT-01, migration 0020). Demo fixtures only (D-015).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});

const day = (offset: number) => new Date(Date.now() + 5.5 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);
const deadline = () => new Date(Date.now() + 3 * 86_400_000).toISOString();

const start = (by: string, H: Household, moveOut = day(20)) =>
  as(db, by, async (tx) => (await tx.query<{ id: string }>(`select public.start_exit($1, $2, null, $3) id`, [H.id, moveOut, deadline()])).rows[0].id);
const exitCase = (id: string) =>
  db.query<{ status: string; proposal_id: string | null; move_out: string }>(`select status, proposal_id, move_out::text from public.exit_cases where id = $1`, [id]).then((r) => r.rows[0]);
const vote = (by: string, proposal: string, response = "approve") =>
  as(db, by, async (tx) => {
    const h = (await tx.query<{ h: string }>(`select payload_hash h from public.proposals where id = $1`, [proposal])).rows[0].h;
    return (await tx.query<{ s: string }>(`select public.respond_to_proposal($1, $2, $3, null) s`, [proposal, response, h])).rows[0].s;
  });
const membership = (H: Household, u: string) =>
  db.query<{ status: string }>(`select status from public.memberships where household_id = $1 and user_id = $2`, [H.id, u]).then((r) => r.rows[0].status);
const call = (by: string, sql: string, params: unknown[]) => as(db, by, (tx) => tx.query(sql, params));
const tickAll = async (by: string, id: string) => {
  for (const item of ["final_bills", "deposit", "assets", "keys", "utilities", "replacement"])
    await call(by, `select public.set_exit_item($1, $2, true, null)`, [id, item]);
};
/** A balanced adjustment journal, posted directly by the database owner. Fixture ids only. */
const journal = (H: Household, entries: [string, number][], key: string) =>
  db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: entries[0][0], role: "authenticated" })]);
    await tx.query(
      `select public.post_journal($1, 'adjustment', public.current_ist_period(), 'adjustment', gen_random_uuid(), $2::jsonb, $3, 'test')`,
      [H.id, JSON.stringify(entries.map(([user_id, amount_paise]) => ({ user_id, amount_paise }))), key],
    );
  });
const agree = async (H: Household, id: string) => {
  const p = (await exitCase(id)).proposal_id!;
  await vote(H.members[1], p);
  expect(await vote(H.members[2], p)).toBe("approved");
};

describe("moving out (FSD §6.12)", () => {
  it("can only be started by the person leaving (AC1)", async () => {
    const H = await seedHousehold(db, "ExitAc1");
    const [a, b] = H.members;
    const id = await start(a, H);
    const c = await db.query<{ leaving_member: string }>(`select leaving_member from public.exit_cases where id = $1`, [id]);
    expect(c.rows[0].leaving_member).toBe(a);
    await expectError(call(b, `select public.withdraw_exit($1)`, [id]), /only the person leaving/);
    await expectError(
      call(b, `select public.create_proposal($1, 'membership_exit', 'x', null, '{}'::jsonb, now() + interval '1 day')`, [H.id]),
      /person leaving/,
    );
    await expectError(call(a, `select public.apply_exit_agreement($1)`, [(await exitCase(id)).proposal_id]), /permission/);
  });

  it("agrees the date only when everyone approves; a rejection lets the leaver propose again", async () => {
    const H = await seedHousehold(db, "ExitAgree");
    const [a, b, c] = H.members;
    const id = await start(a, H);
    const first = (await exitCase(id)).proposal_id!;
    expect(await vote(b, first)).toBe("open");
    expect(await vote(c, first, "reject")).toBe("rejected");
    expect(await exitCase(id)).toMatchObject({ status: "notice_given", proposal_id: null });
    await call(a, `select public.propose_exit_date($1, $2, $3)`, [id, day(40), deadline()]);
    await agree(H, id);
    expect(await exitCase(id)).toMatchObject({ status: "agreed", move_out: day(40), proposal_id: null });
    expect(await membership(H, a)).toBe("departing");
    await call(a, `select public.withdraw_exit($1)`, [id]);
    expect([(await exitCase(id)).status, await membership(H, a)]).toEqual(["withdrawn", "active"]);
  });

  it("settles only at a zero balance, a full checklist, no shared assets (AC4)", async () => {
    const H = await seedHousehold(db, "ExitSettle");
    const [a, b] = H.members;
    const id = await start(a, H);
    await agree(H, id);
    await call(b, `select public.start_exit_settling($1)`, [id]);
    await journal(H, [[a, -5000], [b, 5000]], "exit-test-1");
    await expectError(call(b, `select public.settle_exit($1)`, [id]), /balance/);
    await journal(H, [[a, 5000], [b, -5000]], "exit-test-2");
    await expectError(call(b, `select public.settle_exit($1)`, [id]), /checklist/);
    await tickAll(b, id);
    await call(a, `select * from public.add_asset($1, '{"name":"Lamp","category":"decor","condition":"good","location":"living_room"}'::jsonb, $2::jsonb, now() + interval '2 days')`,
      [H.id, JSON.stringify([{ user_id: a, share_bp: 10000 }])]);
    await expectError(call(b, `select public.settle_exit($1)`, [id]), /part-own/);
    await db.query(`delete from public.asset_owners where user_id = $1`, [a]);
    const check = await as(db, b, (tx) => tx.query(`select * from public.exit_status_check($1)`, [id]));
    expect(check.rows[0]).toMatchObject({ balance_paise: 0, items_left: 0, assets_owned: 0, on_rent_plan: false });
    await call(b, `select public.settle_exit($1)`, [id]);
    expect((await exitCase(id)).status).toBe("settled");
  });

  it("on closing, ends access to new data (AC2) and deletes private data but keeps settlement records (AC3)", async () => {
    const H = await seedHousehold(db, "ExitClose");
    const [a, b] = H.members;
    await db.query(`insert into public.ai_threads (household_id, user_id, title) values ($1, $2, 'mine')`, [H.id, a]);
    await db.query(`insert into public.food_preferences (household_id, user_id) values ($1, $2)`, [H.id, a]);
    const priv = await as(db, a, async (tx) =>
      (await tx.query<{ document_id: string; storage_path: string }>(
        `select * from public.begin_document_upload($1, null, '{"title":"Payslip","folder":"other","scope":"owner_private"}'::jsonb, 'application/pdf', 10)`, [H.id])).rows[0]);
    const shared = await as(db, a, async (tx) =>
      (await tx.query<{ document_id: string }>(
        `select * from public.begin_document_upload($1, null, '{"title":"Lease","folder":"lease","scope":"household"}'::jsonb, 'application/pdf', 10)`, [H.id])).rows[0]);
    const id = await start(a, H, day(10));
    await agree(H, id);
    await call(b, `select public.start_exit_settling($1)`, [id]);
    await tickAll(a, id);
    await call(a, `select public.settle_exit($1)`, [id]);
    await expectError(call(b, `select public.close_exit($1)`, [id]), /from the move-out date/);
    const paths = await as(db, a, async (tx) => (await tx.query<{ p: string[] }>(`select public.close_exit($1) p`, [id])).rows[0].p);
    expect(paths).toEqual([priv.storage_path]);
    expect(await membership(H, a)).toBe("left");
    const left = await db.query<{ n: number }>(
      `select (select count(*) from public.ai_threads where user_id = $1)::int + (select count(*) from public.food_preferences where user_id = $1)::int
        + (select count(*) from public.documents where id = $2)::int n`, [a, priv.document_id]);
    expect(left.rows[0].n).toBe(0);
    const kept = await db.query(`select count(*)::int n from public.documents where id = $1`, [shared.document_id]);
    expect(kept.rows[0]).toEqual({ n: 1 });
    // A former resident sees no new household data and can't act in it, but keeps their own case.
    const poll = await as(db, b, async (tx) =>
      (await tx.query<{ id: string }>(`select public.create_poll($1, 'Still here?', 'yes_no_abstain', '{}', now() + interval '2 days', 'after_vote', null, null) id`, [H.id])).rows[0].id);
    const seen = await as(db, a, (tx) => tx.query(`select count(*)::int n from public.polls where id = $1`, [poll]));
    expect(seen.rows[0]).toEqual({ n: 0 });
    await expectError(call(a, `select public.vote_poll($1, '{0}', null)`, [poll]), /member/);
    const own = await as(db, a, (tx) => tx.query(`select status from public.exit_cases where id = $1`, [id]));
    expect(own.rows).toEqual([{ status: "closed" }]);
  });

  it("is shared with the household only and can't be written directly", async () => {
    const H = await seedHousehold(db, "ExitIso");
    const other = await seedHousehold(db, "ExitIsoOther");
    const id = await start(H.members[0], H);
    const seen = await as(db, other.members[0], (tx) => tx.query(`select count(*)::int n from public.exit_cases where id = $1`, [id]));
    expect(seen.rows[0]).toEqual({ n: 0 });
    await expectError(call(other.members[0], `select public.start_exit_settling($1)`, [id]), /member/);
    await expectError(call(H.members[1], `update public.exit_cases set status = 'settled' where id = $1`, [id]), /permission/);
  });
});
