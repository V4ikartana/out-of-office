/**
 * Inviting a new resident (migration 0028, D-046). Demo fixtures only (D-015).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { hashInviteToken } from "@/server/invitations/token";
import { as, createDb, expectError, seedHousehold, uuid, type Db } from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});

const deadline = () => new Date(Date.now() + 3 * 86_400_000).toISOString();
const propose = (by: string, hh: string, email: string, note: string | null = null) =>
  as(db, by, async (tx) => (await tx.query<{ p: string }>(`select public.propose_new_member($1, $2, $3, $4) p`, [hh, email, note, deadline()])).rows[0].p);
const vote = (by: string, proposal: string, response = "approve") =>
  as(db, by, async (tx) => {
    const h = (await tx.query<{ h: string }>(`select payload_hash h from public.proposals where id = $1`, [proposal])).rows[0].h;
    return (await tx.query<{ s: string }>(`select public.respond_to_proposal($1, $2, $3, null) s`, [proposal, response, h])).rows[0].s;
  });
const issue = (by: string, proposal: string, token: string) =>
  as(db, by, async (tx) =>
    (await tx.query<{ invitation_id: string; email: string }>(`select * from public.issue_member_invitation($1, $2)`, [proposal, hashInviteToken(token)])).rows[0]);
const newcomer = async (email: string) => {
  const u = uuid(2);
  await db.query(`insert into auth.users (id, email) values ($1, $2)`, [u, email]);
  return u;
};
const accept = (by: string, token: string) =>
  as(db, by, async (tx) => (await tx.query<{ h: string }>(`select public.accept_invitation($1, 'Demo Resident D') h`, [token])).rows[0].h);

describe("inviting a new resident", () => {
  it("needs everyone's approval before a link exists, then the invited email can join", async () => {
    const H = await seedHousehold(db, "NewMemberOk");
    const [a, b, c] = H.members;
    const p = await propose(a, H.id, " Demo.New@Example.TEST ", "Takes the small room");
    const payload = await db.query<{ payload: { email: string } }>(`select payload from public.proposals where id = $1`, [p]);
    expect(payload.rows[0].payload.email).toBe("demo.new@example.test");
    await expectError(issue(b, p, "token-too-early-0123456789"), /everyone has to approve/);
    await vote(b, p);
    expect(await vote(c, p)).toBe("approved");
    const first = await issue(b, p, "first-link-token-0123456789");
    const second = await issue(c, p, "second-link-token-0123456789"); // a lost link can be replaced
    expect(second.email).toBe("demo.new@example.test");
    const statuses = await db.query<{ id: string; status: string }>(`select id, status from public.invitations where proposal_id = $1`, [p]);
    expect(Object.fromEntries(statuses.rows.map((r) => [r.id, r.status]))).toEqual({ [first.invitation_id]: "revoked", [second.invitation_id]: "pending" });
    const d = await newcomer("demo.new@example.test");
    await expectError(accept(d, "first-link-token-0123456789"), /not valid/);
    expect(await accept(d, "second-link-token-0123456789")).toBe(H.id);
    const m = await db.query<{ status: string }>(`select status from public.memberships where household_id = $1 and user_id = $2`, [H.id, d]);
    expect(m.rows[0].status).toBe("active");
    await expectError(issue(a, p, "third-link-token-0123456789"), /already joined/);
  });

  it("a rejection means no link, ever", async () => {
    const H = await seedHousehold(db, "NewMemberNo");
    const [a, b] = H.members;
    const p = await propose(a, H.id, "demo.maybe@example.test");
    expect(await vote(b, p, "reject")).toBe("rejected");
    await expectError(issue(a, p, "nope-link-token-0123456789"), /everyone has to approve/);
  });

  it("refuses current residents, duplicates and bad input", async () => {
    const H = await seedHousehold(db, "NewMemberBad");
    const [a, b] = H.members;
    await expectError(propose(a, H.id, "demo-newmemberbad-1@example.test"), /already lives here/);
    await expectError(propose(a, H.id, "not-an-email"), /email address/);
    await expectError(propose(a, H.id, "x@example.test", "PAN ABCDE1234F"), /no ID numbers/);
    await propose(a, H.id, "demo.twice@example.test");
    await expectError(propose(b, H.id, "demo.twice@example.test"), /already waiting/);
  });

  it("can't be used from another household or to slip in a fake proposal", async () => {
    const H = await seedHousehold(db, "NewMemberIso");
    const O = await seedHousehold(db, "NewMemberOther");
    const p = await propose(H.members[0], H.id, "demo.iso@example.test");
    for (const u of H.members.slice(1)) await vote(u, p);
    await expectError(issue(O.members[0], p, "other-hh-token-0123456789"), /not found/);
    await expectError(propose(O.members[0], H.id, "demo.x@example.test"), /member|permission/i);
    // A generic proposal of another kind can't mint a link.
    const other = await as(db, H.members[0], async (tx) =>
      (await tx.query<{ id: string }>(`select public.create_proposal($1, 'membership_add', 'x', null, '{"email":"sneak@example.test"}'::jsonb, now() + interval '1 day') id`, [H.id])).rows[0].id).catch(() => null);
    if (other) await expectError(issue(H.members[0], other, "sneak-link-token-0123456789"), /everyone has to approve/);
    await expectError(as(db, H.members[0], (tx) => tx.query(`select public.email_is_resident($1, 'x@example.test')`, [H.id])), /permission denied/);
  });
});
