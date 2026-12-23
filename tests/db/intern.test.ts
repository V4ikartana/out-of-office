/**
 * Slice 10 part 1: the Intern gateway in the database (BR-AI-01/02/06). Demo fixtures only (D-015).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { AI_CONSENT_VERSION } from "@/domain/ai";
import {
  as,
  createDb,
  expectError,
  seedHousehold,
  type Db,
  type Household,
} from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});

const V = AI_CONSENT_VERSION;
const consent = (u: string, H: Household, on = true) =>
  as(db, u, (tx) =>
    tx.query(`select public.set_ai_consent($1, $2, $3)`, [H.id, on, V]),
  );
const thread = (u: string, H: Household) =>
  as(
    db,
    u,
    async (tx) =>
      (
        await tx.query<{ id: string }>(
          `insert into public.ai_threads (household_id, user_id) values ($1, $2) returning id`,
          [H.id, u],
        )
      ).rows[0].id,
  );

const groceryPayload = (items: object[]) => ({ items });
const milk = {
  name: "Milk",
  quantity: "1",
  unit: "l",
  category: "dairy",
  private: false,
  merge_into: null,
};

async function draft(
  u: string,
  H: Household,
  t: string,
  tool: string,
  payload: object,
) {
  return as(
    db,
    u,
    async (tx) =>
      (
        await tx.query<{
          id: string;
          payload_hash: string;
          expires_at: string;
        }>(
          `select * from public.create_action_proposal($1, $2, $3, $4::jsonb, $5::jsonb, $6)`,
          [
            H.id,
            t,
            tool,
            JSON.stringify(payload),
            JSON.stringify({ title: "Preview", lines: [], notifies: [] }),
            V,
          ],
        )
      ).rows[0],
  );
}
const execute = (u: string, id: string, hash: string) =>
  as(
    db,
    u,
    async (tx) =>
      (
        await tx.query<{
          status: string;
          entity_id: string | null;
          error: string | null;
        }>(`select * from public.execute_action_proposal($1, $2)`, [id, hash])
      ).rows[0],
  );

async function ready(label: string) {
  const H = await seedHousehold(db, label);
  for (const m of H.members) await consent(m, H);
  return { H, t: await thread(H.members[0], H) };
}

describe("consent (FSD-AI-01-AC3)", () => {
  it("drafts only for residents who switched it on themselves, and shows only counts (D-054)", async () => {
    const H = await seedHousehold(db, "AiConsent");
    const [a, b, c] = H.members;
    const t = await thread(a, H);
    const tb = await thread(b, H);
    await expectError(
      draft(a, H, t, "draft_add_items", groceryPayload([milk])),
      /switch the Intern on for yourself first/,
    );
    await consent(a, H);
    await consent(a, H); // twice is harmless
    // a alone is enough for a; b, who hasn't switched it on, still can't.
    await draft(a, H, t, "draft_add_items", groceryPayload([milk]));
    await expectError(
      draft(b, H, tb, "draft_add_items", groceryPayload([milk])),
      /switch the Intern on for yourself first/,
    );
    await consent(b, H);
    const s = await as(
      db,
      c,
      async (tx) =>
        (
          await tx.query(`select * from public.ai_consent_summary($1, $2)`, [
            H.id,
            V,
          ])
        ).rows[0],
    );
    expect(s).toEqual({ mine: false, switched_on: 2, residents: 3 });
    // Nobody can read anyone else's AI consent.
    const seen = await as(
      db,
      c,
      async (tx) =>
        (
          await tx.query(
            `select 1 from public.consent_records where kind = 'ai_assistant'`,
          )
        ).rows,
    );
    expect(seen).toEqual([]);
    const p = await draft(a, H, t, "draft_add_items", groceryPayload([milk]));
    // Switching off cancels what was waiting.
    await consent(a, H, false);
    expect((await execute(a, p.id, p.payload_hash)).status).toBe("cancelled");
    const rows = (
      await db.query(
        `select 1 from public.consent_records where household_id = $1 and kind = 'ai_assistant'`,
        [H.id],
      )
    ).rows;
    expect(rows).toHaveLength(2); // withdrawn, not deleted
  });
});

describe("drafts and confirmation (FSD-AI-02)", () => {
  it("runs a confirmed draft once, through the manual-form function (AC3)", async () => {
    const { H, t } = await ready("AiOnce");
    const [a] = H.members;
    const existing = await as(
      db,
      a,
      async (tx) =>
        (
          await tx.query<{ id: string }>(
            `select public.add_grocery_item($1, 'onion', 1, 'kg', 'produce', null, false) id`,
            [H.id],
          )
        ).rows[0].id,
    );
    const p = await draft(
      a,
      H,
      t,
      "draft_add_items",
      groceryPayload([
        {
          name: "Onions",
          quantity: "2",
          unit: "kg",
          category: "other",
          private: false,
          merge_into: existing,
        },
        milk,
      ]),
    );
    const first = await execute(a, p.id, p.payload_hash);
    const again = await execute(a, p.id, p.payload_hash);
    expect(first).toEqual({
      status: "executed",
      entity_id: existing,
      error: null,
    });
    expect(again).toEqual(first);
    const items = (
      await db.query<{ name: string; quantity: string }>(
        `select name, quantity::text from public.grocery_items where household_id = $1 order by name`,
        [H.id],
      )
    ).rows;
    expect(items).toEqual([
      { name: "Milk", quantity: "1.000" },
      { name: "onion", quantity: "3.000" },
    ]);
    expect(
      (
        await db.query(
          `select 1 from public.tool_audit where proposal_id = $1`,
          [p.id],
        )
      ).rows,
    ).toHaveLength(1);
    const audit = (
      await db.query<{ via: string; summary: string }>(
        `select via, summary from public.audit_events where entity_id = $1`,
        [p.id],
      )
    ).rows;
    expect(audit).toEqual([
      { via: "ai_confirmed", summary: "Confirmed an Intern draft" },
    ]); // no prompt text (FSD-AI-06-AC3)
  });

  it("refuses another resident's confirmation, a changed payload, and expired drafts (AC4)", async () => {
    const { H, t } = await ready("AiBound");
    const [a, b] = H.members;
    const p = await draft(a, H, t, "draft_add_items", groceryPayload([milk]));
    await expectError(execute(b, p.id, p.payload_hash), /draft not found/);
    await expectError(execute(a, p.id, "0".repeat(64)), /draft changed/);
    await expectError(
      as(db, a, (tx) =>
        tx.query(
          `update public.action_proposals set payload = '{}' where id = $1`,
          [p.id],
        ),
      ),
      /permission denied/,
    );
    await expectError(
      as(db, a, (tx) =>
        tx.query(
          `insert into public.action_proposals (household_id, user_id, tool_name, payload, payload_hash, preview) values ($1, $2, 'draft_add_items', '{}', 'x', '{}')`,
          [H.id, a],
        ),
      ),
      /permission denied/,
    );
    await db.query(
      `update public.action_proposals set expires_at = now() - interval '1 second' where id = $1`,
      [p.id],
    );
    expect((await execute(a, p.id, p.payload_hash)).status).toBe("expired");
    expect(
      (
        await db.query(
          `select 1 from public.grocery_items where household_id = $1`,
          [H.id],
        )
      ).rows,
    ).toEqual([]);
  });

  it("only drafts allowlisted tools, in your own thread, in your own household (AC5)", async () => {
    const { H, t } = await ready("AiAllow");
    const { H: other } = await ready("AiAllowOther");
    const [a, b] = H.members;
    await expectError(draft(a, H, t, "record_payment", {}), /unknown tool/);
    await expectError(
      draft(b, H, t, "draft_add_items", groceryPayload([milk])),
      /thread not found/,
    );
    await expectError(
      draft(a, other, t, "draft_add_items", groceryPayload([milk])),
      /not a member|permission|member/,
    );
  });

  it("leaves nothing half-done when a step fails", async () => {
    const { H, t } = await ready("AiAtomic");
    const [a] = H.members;
    const gone = await as(db, a, async (tx) => {
      const id = (
        await tx.query<{ id: string }>(
          `select public.add_grocery_item($1, 'bread', 1, 'pack', 'staples', null, false) id`,
          [H.id],
        )
      ).rows[0].id;
      await tx.query(`select public.move_grocery_item($1, 'removed')`, [id]);
      return id;
    });
    const p = await draft(
      a,
      H,
      t,
      "draft_add_items",
      groceryPayload([
        milk,
        {
          name: "bread",
          quantity: "1",
          unit: "pack",
          category: "staples",
          private: false,
          merge_into: gone,
        },
      ]),
    );
    const r = await execute(a, p.id, p.payload_hash);
    expect(r.status).toBe("failed");
    expect(r.error).toMatch(/can no longer be merged/);
    expect(
      (
        await db.query(
          `select 1 from public.grocery_items where household_id = $1 and name = 'Milk'`,
          [H.id],
        )
      ).rows,
    ).toEqual([]);
  });

  it("posts a guest notice with the confirmer as host and tells the others", async () => {
    const { H, t } = await ready("AiGuest");
    const [a, b, c] = H.members;
    const arrival = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const p = await draft(a, H, t, "draft_guest_notice", {
      arrival,
      departure: null,
      count: 2,
      description: null,
    });
    const r = await execute(a, p.id, p.payload_hash);
    expect(r.status).toBe("executed");
    const g = (
      await db.query<{ host_id: string }>(
        `select host_id from public.guest_notices where id = $1`,
        [r.entity_id],
      )
    ).rows[0];
    expect(g.host_id).toBe(a);
    const told = (
      await db.query<{ user_id: string }>(
        `select user_id from public.notifications where entity_id = $1 order by user_id`,
        [r.entity_id],
      )
    ).rows.map((x) => x.user_id);
    expect(told.sort()).toEqual([b, c].sort());
  });
});

describe("private chats, quotas and history (FSD-AI-01-AC2, FSD-AI-06)", () => {
  it("keeps threads, messages and drafts owner-only, and deletes history at once (AC4)", async () => {
    const { H, t } = await ready("AiPrivate");
    const [a, b] = H.members;
    await as(db, a, (tx) =>
      tx.query(
        `insert into public.ai_messages (thread_id, user_id, role, content) values ($1, $2, 'user', '{"text":"hi"}')`,
        [t, a],
      ),
    );
    const p = await draft(a, H, t, "draft_add_items", groceryPayload([milk]));
    for (const table of [
      "ai_threads",
      "ai_messages",
      "action_proposals",
      "usage_counters",
    ]) {
      const rows = await as(
        db,
        b,
        async (tx) => (await tx.query(`select 1 from public.${table}`)).rows,
      );
      expect(rows, table).toEqual([]);
    }
    await expectError(
      as(db, b, (tx) =>
        tx.query(
          `insert into public.ai_messages (thread_id, user_id, role, content) values ($1, $2, 'user', '{}')`,
          [t, b],
        ),
      ),
      /row-level security/,
    );
    await as(db, a, (tx) =>
      tx.query(`select public.delete_my_ai_history($1)`, [H.id]),
    );
    expect(
      (
        await db.query(
          `select 1 from public.ai_messages where thread_id = $1`,
          [t],
        )
      ).rows,
    ).toEqual([]);
    expect((await execute(a, p.id, p.payload_hash)).status).toBe("cancelled");
  });

  it("stops at the daily request limit and the household monthly budget (AC1)", async () => {
    const { H } = await ready("AiQuota");
    const [a, b] = H.members;
    const use = (u: string, max = 2, monthMax = 1_000_000) =>
      as(db, u, (tx) =>
        tx.query(`select public.use_ai_request($1, $2, 100000, $3)`, [
          H.id,
          max,
          monthMax,
        ]),
      );
    await use(a);
    await use(a);
    await expectError(use(a), /daily AI limit/);
    const n = (
      await db.query<{ requests: number }>(
        `select requests from public.usage_counters where user_id = $1`,
        [a],
      )
    ).rows[0].requests;
    expect(n).toBe(2); // the refused request isn't counted
    await as(db, a, (tx) =>
      tx.query(`select public.add_ai_tokens($1, 600, 400)`, [H.id]),
    );
    await expectError(use(b, 5, 1000), /monthly AI budget/);
    await expectError(
      as(db, a, (tx) =>
        tx.query(`select public.add_ai_tokens($1, -5, 0)`, [H.id]),
      ),
      /out of range/,
    );
  });

  it("is closed to signed-out callers", async () => {
    const H = await seedHousehold(db, "AiAnon");
    for (const sql of [
      `select public.set_ai_consent('${H.id}', true, 'x-v1')`,
      `select public.execute_action_proposal(gen_random_uuid(), 'x')`,
      `select public.use_ai_request('${H.id}', 1, 1, 1)`,
      `select public.ai_enabled_for('${H.id}', 'x')`,
    ])
      await expectError(
        as(db, null, (tx) => tx.query(sql)),
        /permission denied/,
      );
  });
});
