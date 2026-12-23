/**
 * Push delivery (migration 0031, D-050): planning, claiming, finishing, the digest and privileges.
 * Demo fixtures only (D-015). Endpoints are fake https URLs; nothing is sent from tests.
 */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { backoffMinutes } from "@/domain/notifications/push";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});

const KEY = "B".repeat(87);
let n = 0;
async function subscribe(user: string): Promise<string> {
  n++;
  const r = await db.query<{ id: string }>(
    `insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_secret)
     values ($1, $2, $3, 'AAAAAAAAAAAAAAAAAAAAAA') returning id`,
    [user, `https://push.example.test/sub/${n}`, KEY]);
  return r.rows[0].id;
}
const event = (H: Household, type: string, actor: string, recipients: string[], entity: string = randomUUID()) =>
  db.query(`select public.enqueue_event($1, $2, $3, $4, $5, '{}'::jsonb, $6)`,
    [H.id, type, entity, actor, recipients, `${type}:${Math.random()}`]);
const attempts = (user: string) =>
  db.query<{ id: string; status: string; next_attempt_at: string | null; defer_reason: string | null; attempt: number }>(
    `select a.id::text, a.status::text, a.next_attempt_at, a.defer_reason, a.attempt
       from public.delivery_attempts a where a.user_id = $1 order by a.id`, [user]).then((r) => r.rows);

describe("push planning", () => {
  it("plans one attempt per phone for essential events, none for the actor, residents without phones, or digest items", async () => {
    const H = await seedHousehold(db, "PushPlan");
    const [a, b, c] = H.members;
    await subscribe(b);
    await subscribe(b); // a second phone
    await event(H, "guest.created", a, H.members);
    await event(H, "pantry.expiring", a, H.members); // not essential: waits for the digest
    expect((await attempts(b)).map((x) => x.status)).toEqual(["pending", "pending"]);
    expect(await attempts(a)).toEqual([]); // the actor
    expect(await attempts(c)).toEqual([]); // no phone subscribed
  });

  it("sends straight away at any hour, even for a resident with quiet hours saved from before (D-084)", async () => {
    const H = await seedHousehold(db, "PushAnyHour");
    const [a, b, c] = H.members;
    await subscribe(b);
    await subscribe(c); // nothing saved: the defaults
    // A window covering the whole day, so this holds whatever time the test runs.
    await db.query(`insert into public.notification_settings (user_id, quiet_start, quiet_end, digest) values ($1, '00:00', '23:59:59', true)`, [b]);
    await event(H, "expense.added", a, [b, c]);
    for (const who of [b, c]) {
      expect(await attempts(who)).toMatchObject([{ status: "pending", next_attempt_at: null, defer_reason: null }]);
    }
  });

  it("respects a category switched off, but urgent repairs still come through", async () => {
    const H = await seedHousehold(db, "PushCategory");
    const [a, b] = H.members;
    await subscribe(b);
    await db.query(`insert into public.notification_preferences (user_id, household_id, category, push_enabled)
                    values ($1, $2, 'guests', false), ($1, $2, 'repairs', false)`, [b, H.id]);
    await event(H, "guest.created", a, [b]);
    await event(H, "repair.urgent", a, [b]);
    expect((await attempts(b)).length).toBe(1);
  });
});

describe("push sending", () => {
  it("claims each due attempt once, then records sent, retry with backoff, and gone", async () => {
    const H = await seedHousehold(db, "PushSend");
    const [a, b] = H.members;
    const s1 = await subscribe(b);
    const s2 = await subscribe(b);
    const s3 = await subscribe(b);
    await event(H, "settlement.recorded", a, [b]);
    const claimed = await db.query<{ attempt_id: string; title: string; body: string; deep_link: string; urgent: boolean }>(
      `select attempt_id::text, title, body, deep_link, urgent from public.claim_push_attempts(50)`);
    const mine = claimed.rows.filter((r) => r.body === "A payment needs your confirmation.");
    expect(mine).toHaveLength(3);
    expect(mine[0]).toMatchObject({ title: "OOO", deep_link: "/finance/settlements", urgent: false });
    const again = await db.query(`select attempt_id from public.claim_push_attempts(50)`);
    expect(again.rows.filter((r) => mine.some((m) => m.attempt_id === String((r as { attempt_id: unknown }).attempt_id)))).toHaveLength(0);

    const [x, y, z] = mine.map((m) => m.attempt_id);
    await db.query(`select public.finish_push_attempt($1, 'sent', 201, null)`, [x]);
    await db.query(`select public.finish_push_attempt($1, 'retry', 503, 'busy')`, [y]);
    await db.query(`select public.finish_push_attempt($1, 'gone', 410, null)`, [z]);
    const rows = await db.query<{ id: string; status: string; attempt: number; wait: number | null }>(
      `select id::text, status::text, attempt, round(extract(epoch from next_attempt_at - now()) / 60)::int as wait
         from public.delivery_attempts where id = any($1::bigint[]) order by id`, [[x, y, z]]);
    expect(rows.rows.map((r) => [r.status, r.attempt, r.wait])).toEqual([["sent", 1, null], ["failed", 2, 1], ["gave_up", 1, null]]);
    const subs = await db.query<{ id: string; ok: boolean }>(
      `select id::text, last_success_at is not null as ok from public.push_subscriptions where id = any($1::uuid[]) order by id`, [[s1, s2, s3]]);
    expect(subs.rows.map((r) => r.id).includes(s3)).toBe(false); // gone phones are forgotten
    expect(subs.rows.find((r) => r.id === s1)?.ok).toBe(true);
  });

  it("gives up after the fourth retry and never sends day-old pushes", async () => {
    const H = await seedHousehold(db, "PushGiveUp");
    const [a, b] = H.members;
    await subscribe(b);
    await event(H, "bill.due", a, [b]);
    const [t] = await attempts(b);
    for (let i = 0; i < 4; i++) await db.query(`select public.finish_push_attempt($1, 'retry', 500, null)`, [t.id]);
    expect((await attempts(b))[0]).toMatchObject({ status: "failed", attempt: 5 });
    await db.query(`select public.finish_push_attempt($1, 'retry', 500, null)`, [t.id]);
    expect((await attempts(b))[0].status).toBe("gave_up");

    await event(H, "bill.due", a, [b]);
    await db.query(`update public.delivery_attempts set created_at = now() - interval '25 hours' where user_id = $1 and status = 'pending'`, [b]);
    await db.query(`select * from public.claim_push_attempts(50)`);
    expect((await attempts(b)).map((x) => x.status)).toEqual(["gave_up", "gave_up"]);
  });
});

describe("digest", () => {
  it("sends one count-only digest per India day from 20:00, for unread non-essential items", async () => {
    const H = await seedHousehold(db, "PushDigest");
    const [a, b, c] = H.members;
    await subscribe(b);
    await subscribe(c);
    await db.query(`insert into public.notification_settings (user_id, digest) values ($1, false)`, [c]); // c opted out
    await event(H, "pantry.expiring", a, H.members);
    await event(H, "repair.resolved", a, H.members);
    await event(H, "guest.created", a, H.members); // essential: already pushed, not in the digest
    const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
    const later = new Date(`${today}T23:59:00+05:30`);
    const before = new Date(`${today}T19:00:00+05:30`);
    expect((await db.query(`select * from public.claim_push_digests($1)`, [before])).rows).toEqual([]);
    const got = await db.query<{ user_id: string; item_count: number; subscriptions: unknown[] }>(
      `select user_id, item_count, subscriptions from public.claim_push_digests($1)`, [later]);
    const forB = got.rows.filter((r) => r.user_id === b);
    expect(forB).toHaveLength(1);
    expect(forB[0].item_count).toBe(2);
    expect(forB[0].subscriptions).toHaveLength(1);
    expect(got.rows.some((r) => r.user_id === c)).toBe(false);
    expect((await db.query(`select * from public.claim_push_digests($1)`, [later])).rows.filter((r) => (r as { user_id: string }).user_id === b)).toEqual([]);
  });
});

describe("push rules match the app's", () => {
  it("backoff agrees with src/domain/notifications/push.ts", async () => {
    for (const i of [1, 2, 3, 4, 5]) {
      const r = await db.query<{ m: number | null }>(`select public.push_backoff_minutes($1) as m`, [i]);
      expect(r.rows[0].m).toBe(backoffMinutes(i));
    }
  });
});

describe("push privileges", () => {
  it("residents can't send, claim or read others' delivery records; they can test their own phones once a minute", async () => {
    const H = await seedHousehold(db, "PushPriv");
    const [a, b] = H.members;
    await subscribe(a);
    await expectError(as(db, a, (tx) => tx.query(`select * from public.claim_push_attempts(5)`)), /permission denied/);
    await expectError(as(db, a, (tx) => tx.query(`select public.finish_push_attempt(1, 'sent', 201, null)`)), /permission denied/);
    await expectError(as(db, a, (tx) => tx.query(`select * from public.claim_push_digests()`)), /permission denied/);
    await expectError(as(db, a, (tx) => tx.query(`select * from public.push_digests`)), /permission denied/);
    const phones = await as(db, a, (tx) => tx.query<{ n: number }>(`select public.push_test() as n`));
    expect(phones.rows[0].n).toBe(1);
    await expectError(as(db, a, (tx) => tx.query(`select public.push_test()`)), /one test a minute/);
    expect((await attempts(a)).length).toBe(1);
    const seen = await as(db, b, (tx) => tx.query(`select * from public.delivery_attempts where user_id = $1`, [a]));
    expect(seen.rows).toEqual([]);
    await expectError(as(db, null, (tx) => tx.query(`select public.push_test()`)), /permission denied/);
  });
});

describe("push sweep door", () => {
  it("stays shut without a Vault secret and refuses everyone but the server", async () => {
    const r = await db.query<{ ok: boolean }>(`select public.push_sweep_allowed($1) as ok`, ["s".repeat(48)]);
    expect(r.rows[0].ok).toBe(false);
    const H = await seedHousehold(db, "PushDoor");
    await expectError(as(db, H.members[0], (tx) => tx.query(`select public.push_sweep_allowed('x')`)), /permission denied/);
  });
});
