import { describe, expect, it } from "vitest";
import { generateInviteToken, hashInviteToken, inviteUrl } from "@/server/invitations/token";
import { as, createDb, uuid } from "./harness";

describe("invitation tokens", () => {
  it("are long, random and URL-safe", () => {
    const a = generateInviteToken();
    const b = generateInviteToken();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(inviteUrl("http://localhost:3000/", a)).toBe(`http://localhost:3000/invite/${a}`);
  });

  it("hash identically in Node and in Postgres, so a script-issued invite is accepted by the RPC", async () => {
    const db = await createDb();
    const token = generateInviteToken();
    const { rows } = await db.query<{ h: string }>(`select public.sha256_hex($1) as h`, [token]);
    expect(rows[0].h).toBe(hashInviteToken(token));

    // End to end: issue like the bootstrap script does, accept as the invited user.
    const hh = uuid(1);
    const user = uuid(3);
    await db.query(`insert into public.households (id, name, is_demo) values ($1, 'Demo Bootstrap', true)`, [hh]);
    await db.query(`insert into auth.users (id, email) values ($1, 'founder@example.test')`, [user]);
    await db.query(`insert into public.invitations (household_id, email, token_hash, founding) values ($1, 'founder@example.test', $2, true)`,
      [hh, hashInviteToken(token)]);
    const joined = await as(db, user, async (tx) =>
      (await tx.query<{ id: string }>(`select public.accept_invitation($1, 'Demo Founder') as id`, [token])).rows[0].id);
    expect(joined).toBe(hh);
    const status = (await db.query<{ status: string }>(`select status from public.households where id = $1`, [hh])).rows[0].status;
    expect(status).toBe("active"); // sole founder accepted → forming becomes active
  });
});
