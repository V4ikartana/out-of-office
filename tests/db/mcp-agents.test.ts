/**
 * D-081: residents' AI agents over MCP. Agent consent is per resident, agent drafts go to the resident's own agent
 * thread, calls are rate limited, and a write made with an agent token is refused unless it comes through OOO's
 * own MCP server (the gateway header). Demo fixtures only (D-015).
 */
import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

const V = "mcp-agent-v1";
const KEY = "demo-gateway-key-for-tests-only";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const preview = JSON.stringify({ title: "Preview", lines: [], notifies: [] });
const payload = JSON.stringify({ items: [{ name: "Demo jaggery", quantity: 1, unit: null, category: "other" }] });

let db: Db;
let H: Household;
beforeAll(async () => {
  db = await createDb();
  H = await seedHousehold(db, "agents");
  await db.query(`insert into ooo_private.agent_gateway_keys (key_hash) values ($1)`, [sha(KEY)]);
});

const consent = (u: string, on: boolean) => as(db, u, (tx) => tx.query(`select public.set_mcp_consent($1, $2, $3)`, [H.id, on, V]));
const propose = (u: string) =>
  as(db, u, async (tx) =>
    (await tx.query<{ id: string }>(`select * from public.create_agent_proposal($1, 'draft_add_items', $2::jsonb, $3::jsonb, $4)`, [H.id, payload, preview, V])).rows[0],
  );

describe("agent consent and drafts", () => {
  it("refuses a draft until the resident switches agents on for themselves", async () => {
    await expectError(propose(H.members[0]), /switch on AI agents/);
  });

  it("puts a draft in the resident's own agent thread once switched on", async () => {
    await consent(H.members[0], true);
    const d = await propose(H.members[0]);
    const row = await as(db, H.members[0], async (tx) =>
      (await tx.query<{ source: string; user_id: string }>(
        `select t.source, a.user_id from public.action_proposals a join public.ai_threads t on t.id = a.thread_id where a.id = $1`, [d.id],
      )).rows[0],
    );
    expect(row).toEqual({ source: "agent", user_id: H.members[0] });
    // Another resident can't see it, and a second draft reuses the same thread.
    const seen = await as(db, H.members[1], async (tx) => (await tx.query(`select 1 from public.action_proposals where id = $1`, [d.id])).rows.length);
    expect(seen).toBe(0);
    const d2 = await propose(H.members[0]);
    const threads = await as(db, H.members[0], async (tx) =>
      (await tx.query(`select distinct thread_id from public.action_proposals where id = any($1::uuid[])`, [[d.id, d2.id]])).rows.length,
    );
    expect(threads).toBe(1);
  });

  it("doesn't let one resident's consent count for another", async () => {
    await expectError(propose(H.members[1]), /switch on AI agents/);
  });

  it("withdrawing consent cancels the resident's waiting agent drafts", async () => {
    const d = await propose(H.members[0]);
    await consent(H.members[0], false);
    const status = await as(db, H.members[0], async (tx) =>
      (await tx.query<{ status: string }>(`select status from public.action_proposals where id = $1`, [d.id])).rows[0].status,
    );
    expect(status).toBe("cancelled");
    await expectError(propose(H.members[0]), /switch on AI agents/);
    await consent(H.members[0], true);
  });

  it("reports consent through mcp_enabled_for", async () => {
    const on = await as(db, H.members[0], async (tx) => (await tx.query<{ v: boolean }>(`select public.mcp_enabled_for($1, $2) v`, [H.id, V])).rows[0].v);
    const off = await as(db, H.members[2], async (tx) => (await tx.query<{ v: boolean }>(`select public.mcp_enabled_for($1, $2) v`, [H.id, V])).rows[0].v);
    expect([on, off]).toEqual([true, false]);
  });
});

describe("agent call limits", () => {
  it("allows calls up to the hourly cap, then refuses", async () => {
    const call = () => as(db, H.members[2], (tx) => tx.query(`select public.use_agent_call($1, 3, 100)`, [H.id]));
    await call();
    await call();
    await call();
    await expectError(call(), /too many agent requests this hour/);
  });

  it("applies the daily cap too", async () => {
    const call = () => as(db, H.members[1], (tx) => tx.query(`select public.use_agent_call($1, 100, 2)`, [H.id]));
    await call();
    await call();
    await expectError(call(), /too many agent requests today/);
  });
});

describe("the agent write guard (PostgREST pre-request)", () => {
  const run = (claims: object, method: string, headers: object) =>
    db.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
      await tx.query(`select set_config('request.method', $1, true)`, [method]);
      await tx.query(`select set_config('request.headers', $1, true)`, [JSON.stringify(headers)]);
      await tx.query(`select ooo_private.guard_agent_request()`);
    });
  const agent = { sub: "00000000-0000-4000-8000-000000000001", role: "authenticated", client_id: "demo-client" };
  const person = { sub: "00000000-0000-4000-8000-000000000001", role: "authenticated" };

  it("lets a resident's own session write as before", async () => {
    await run(person, "POST", {});
  });

  it("lets an agent token read", async () => {
    await run(agent, "GET", {});
    await run(agent, "HEAD", {});
  });

  it("refuses an agent token writing directly", async () => {
    await expectError(run(agent, "POST", {}), /only through OOO/);
    await expectError(run(agent, "PATCH", { "x-ooo-gateway": "wrong" }), /only through OOO/);
    await expectError(run(agent, "DELETE", {}), /only through OOO/);
  });

  it("lets OOO's own MCP server write with an agent token", async () => {
    await run(agent, "POST", { "x-ooo-gateway": KEY });
  });

  it("keeps the gateway key table out of reach", async () => {
    await expectError(as(db, H.members[0], (tx) => tx.query(`select * from ooo_private.agent_gateway_keys`)), /permission denied/);
  });

  // PostgREST runs the guard before every request, as the request's role. The server (secret) key runs as
  // service_role: without these grants every server-side request failed with "permission denied for schema".
  it("lets server-key requests through, and still keeps them out of the key table", async () => {
    const asServer = <T,>(sql: string) =>
      db.transaction(async (tx) => {
        await tx.exec(`set local role service_role; select set_config('request.jwt.claims', '{"role":"service_role"}', true); select set_config('request.method', 'POST', true);`);
        return tx.query<T>(sql);
      });
    const r = await asServer(`select ooo_private.guard_agent_request()::text as ran`);
    expect(r.rows).toHaveLength(1); // returned without raising
    await expectError(asServer(`select * from ooo_private.agent_gateway_keys`), /permission denied/);
  });
});

describe("an agent token and another household", () => {
  it("reads nothing there, and can't draft or count calls there", async () => {
    const other = await seedHousehold(db, "agents-other");
    await as(db, other.members[0], (tx) => tx.query(`select public.set_mcp_consent($1, true, $2)`, [other.id, V]));
    await as(db, other.members[0], (tx) => tx.query(`select public.create_agent_proposal($1, 'draft_add_items', $2::jsonb, $3::jsonb, $4)`, [other.id, payload, preview, V]));
    // As PostgREST runs an agent's request: the resident's claims plus the app's client_id, through the guard.
    const agent = <T,>(sql: string, args: unknown[] = []) =>
      as(db, H.members[0], async (tx) => {
        await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: H.members[0], role: "authenticated", client_id: "demo-client" })]);
        await tx.query(`select ooo_private.guard_agent_request()`);
        return (await tx.query<T>(sql, args)).rows;
      });
    expect(await agent(`select id from public.households where id = $1`, [H.id])).toHaveLength(1);
    expect(await agent(`select id from public.households where id = $1`, [other.id])).toEqual([]);
    for (const table of ["memberships", "action_proposals", "ai_threads", "consent_records", "expenses", "grocery_items", "agent_calls"])
      expect(await agent(`select * from public.${table} where household_id = $1`, [other.id]), table).toEqual([]);
    expect(await agent(`select public.mcp_enabled_for($1, $2) v`, [other.id, V])).toEqual([{ v: false }]);
    await expectError(agent(`select * from public.create_agent_proposal($1, 'draft_add_items', $2::jsonb, $3::jsonb, $4)`, [other.id, payload, preview, V]), /not (an? )?(active )?member|household/i);
    await expectError(agent(`select public.use_agent_call($1, 60, 300)`, [other.id]), /not (an? )?(active )?member|household/i);
  });
});
