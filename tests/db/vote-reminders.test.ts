/** Vote reminders (D-062, migration 0040): once, 24 h before closing, only to those yet to answer. */
import { beforeAll, describe, expect, it } from "vitest";
import { RULES_TEMPLATE } from "@/domain/governance";
import { as, createDb, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});
const run = () => db.query(`select public.run_scheduled_jobs()`);
const inbox = (H: Household, type: string) =>
  db.query<{ user_id: string }>(`select user_id from public.notifications where household_id = $1 and event_type = $2 order by user_id`, [H.id, type]).then((r) => r.rows.map((x) => x.user_id));
const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

describe("vote reminders (D-062)", () => {
  it("reminds only affected residents who haven't answered, once, in the last 24 hours", async () => {
    const H = await seedHousehold(db, "VoteRemind");
    const [a, b, c] = H.members;
    const pid = await as(db, a, async (tx) =>
      (await tx.query<{ id: string }>(`select public.propose_house_rules($1, $2::jsonb, null, now() + interval '3 days') id`, [H.id, JSON.stringify({ body_md: RULES_TEMPLATE, effective_from: today() })])).rows[0].id);
    await run();
    expect(await inbox(H, "proposal.vote_reminder")).toEqual([]); // not yet within 24 h
    const h = (await db.query<{ h: string }>(`select payload_hash h from public.proposals where id = $1`, [pid])).rows[0].h;
    await as(db, b, (tx) => tx.query(`select public.respond_to_proposal($1, 'approve', $2, null)`, [pid, h]));
    await db.query(`update public.proposals set expires_at = now() + interval '20 hours' where id = $1`, [pid]);
    await run();
    await run();
    const voted = new Set((await db.query<{ user_id: string }>(`select user_id from public.proposal_votes where proposal_id = $1`, [pid])).rows.map((r) => r.user_id));
    const expected = [a, b, c].filter((u) => !voted.has(u)).sort();
    expect(expected).toContain(c);
    expect(await inbox(H, "proposal.vote_reminder")).toEqual(expected);
    const n = await db.query<{ title: string; deep_link: string }>(`select title, deep_link from public.notifications where household_id = $1 and event_type = 'proposal.vote_reminder' limit 1`, [H.id]);
    expect(n.rows[0]).toEqual({ title: "A decision closes in 24 hours", deep_link: `/household/decisions/${pid}` });
  });

  it("reminds poll voters-to-be once, and never someone who already voted", async () => {
    const H = await seedHousehold(db, "PollRemind");
    const [a, b, c] = H.members;
    const id = await as(db, a, async (tx) =>
      (await tx.query<{ id: string }>(`select public.create_poll($1, 'Demo poll?', 'yes_no_abstain', '{}'::text[], now() + interval '10 hours', 'after_vote', null, null) id`, [H.id])).rows[0].id);
    await as(db, b, (tx) => tx.query(`select public.vote_poll($1, '{0}'::int[], null)`, [id]));
    await run();
    await run();
    expect(await inbox(H, "poll.closing")).toEqual([a, c].sort());
  });
});
