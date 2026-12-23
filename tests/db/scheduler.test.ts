/**
 * The scheduler (migration 0029, D-047): one idempotent SQL entry point a timer calls. Demo fixtures only (D-015).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});

const run = () => db.query(`select public.run_scheduled_jobs()`);
const inbox = (H: Household, type: string) =>
  db.query<{ user_id: string }>(
    `select user_id from public.notifications where household_id = $1 and event_type = $2 order by user_id`, [H.id, type]).then((r) => r.rows.map((x) => x.user_id));
const istDate = (offset: number) => new Date(Date.now() + 5.5 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);

describe("scheduler", () => {
  it("expires overdue proposals without anyone opening a screen (silence is not consent)", async () => {
    const H = await seedHousehold(db, "SchedExpire");
    const p = (await db.query<{ id: string }>(
      `insert into public.proposals (household_id, kind, title, payload, payload_hash, required_approvers, created_by, expires_at)
       values ($1, 'membership_add', 'New resident', '{}'::jsonb, 'x', $2, $3, now() - interval '1 minute') returning id`,
      [H.id, H.members, H.members[0]])).rows[0].id;
    await run();
    const s = await db.query<{ status: string }>(`select status from public.proposals where id = $1`, [p]);
    expect(s.rows[0].status).toBe("expired");
  });

  it("closes polls at their deadline once, and reminds about pantry items to use soon once a day", async () => {
    const H = await seedHousehold(db, "SchedRemind");
    const [a, b, c] = H.members;
    const poll = await db.query<{ id: string }>(
      `insert into public.polls (household_id, question, type, options, deadline, show_results, eligible, created_by)
       values ($1, 'Pizza or biryani?', 'single_choice', array['Pizza','Biryani'], now() - interval '5 minutes', 'after_vote', $2, $3) returning id`,
      [H.id, H.members, a]);
    await db.query(
      `insert into public.pantry_items (household_id, name, name_key, quantity, expiry_date, created_by) values
       ($1, 'Paneer', 'paneer', 1, $2, $3), ($1, 'Rice', 'rice', 5, $4, $3), ($1, 'Curd', 'curd', 0, $2, $3)`,
      [H.id, istDate(1), a, istDate(30)]);
    await run();
    await run(); // a second run in the same window adds nothing
    expect(await inbox(H, "poll.closed")).toEqual([a, b, c].sort());
    expect((await inbox(H, "pantry.expiring")).length).toBe(3); // Paneer only: Rice isn't close, Curd is used up
    const n = await db.query<{ deep_link: string; priority: string; push_body: string }>(
      `select deep_link, priority::text, push_body from public.notifications where household_id = $1 and event_type = 'pantry.expiring' limit 1`, [H.id]);
    expect(n.rows[0]).toEqual({ deep_link: "/household/pantry", priority: "low", push_body: "Something in the pantry should be used soon." });
    expect(poll.rows[0].id).toBeTruthy();
  });

  it("nudges only the volunteer on a repair that's been open a week, once a week", async () => {
    const H = await seedHousehold(db, "SchedRepair");
    const [a, b] = H.members;
    const i = await db.query<{ id: string }>(
      `insert into public.repair_issues (household_id, title, category, severity, volunteer_id, reported_by, updated_at)
       values ($1, 'Door sticks', 'structural', 'low', $2, $3, now() - interval '8 days') returning id`, [H.id, b, a]);
    await run();
    await run();
    expect(await inbox(H, "repair.reminder")).toEqual([b]);
    expect(i.rows[0].id).toBeTruthy();
  });

  it("deletes expired Intern chats and records each run", async () => {
    const H = await seedHousehold(db, "SchedRetain");
    await db.query(`insert into public.ai_threads (household_id, user_id, expires_at) values ($1, $2, now() - interval '1 day'), ($1, $2, now() + interval '1 day')`, [H.id, H.members[0]]);
    await run();
    const left = await db.query<{ n: number }>(`select count(*)::int n from public.ai_threads where household_id = $1`, [H.id]);
    expect(left.rows[0].n).toBe(1);
    const last = await db.query<{ failures: number; finished: boolean }>(
      `select failures, finished_at is not null finished from public.scheduler_runs order by id desc limit 1`);
    expect(last.rows[0]).toEqual({ failures: 0, finished: true });
    const seen = await as(db, H.members[0], async (tx) => (await tx.query<{ t: string | null }>(`select public.scheduler_last_run() t`)).rows[0].t);
    expect(seen).not.toBeNull();
  });

  it("can't be run or read by residents", async () => {
    const H = await seedHousehold(db, "SchedLocked");
    await expectError(as(db, H.members[0], (tx) => tx.query(`select public.run_scheduled_jobs()`)), /permission denied/);
    await expectError(as(db, H.members[0], (tx) => tx.query(`select public.reminders_tick($1)`, [H.id])), /permission denied/);
    await expectError(as(db, H.members[0], (tx) => tx.query(`select * from public.scheduler_runs`)), /permission denied/);
    // The screen-time versions still check membership.
    const O = await seedHousehold(db, "SchedOther");
    await expectError(as(db, O.members[0], (tx) => tx.query(`select public.refresh_bills($1)`, [H.id])), /member|permission|not/i);
  });
});
