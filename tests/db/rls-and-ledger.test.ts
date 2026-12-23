/**
 * NFR-01 / NFR-03 / BR-GOV-02/03 / BR-FIN-02..04 against the real migrations (PGlite).
 * All identities are demo fixtures.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  cashbackRpcEntries,
  expenseRpcPayload,
  type ExpenseDraft,
  type ExpenseInput,
} from "@/domain/finance";
import {
  as,
  createDb,
  expectError,
  seedHousehold,
  uuid,
  type Db,
  type Household,
} from "./harness";

let db: Db;
let H1: Household; // demo household under test
let H2: Household; // a different household — must never see H1's data
const rs = (r: number) => r * 100;

async function postExpense(
  userId: string,
  hh: Household,
  draft: ExpenseDraft,
  key = `k-${draft.id}`,
) {
  return as(db, userId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `select public.post_expense($1, $2::jsonb, $3) as id`,
      [hh.id, JSON.stringify(expenseRpcPayload(draft)), key],
    );
    return rows[0].id;
  });
}

async function balanceOf(userId: string, hh: Household, viewer = userId) {
  return as(db, viewer, async (tx) => {
    const { rows } = await tx.query<{ b: number }>(
      `select coalesce(sum(amount_paise), 0)::bigint as b from public.ledger_entries where household_id = $1 and user_id = $2`,
      [hh.id, userId],
    );
    return Number(rows[0].b);
  });
}

function equalDraft(
  hh: Household,
  payer: string,
  total: number,
  title = "Shared thing",
  date = "2026-12-01",
): ExpenseDraft {
  return {
    id: uuid(9),
    title,
    expenseDate: date,
    total,
    payers: [{ memberId: payer, amount: total }],
    split: { method: "equal", participants: hh.members },
  };
}

beforeAll(async () => {
  db = await createDb();
  H1 = await seedHousehold(db, "One");
  H2 = await seedHousehold(db, "Two");
});

describe("tenant isolation and authentication (NFR-01)", () => {
  it("anonymous users can read nothing", async () => {
    await expectError(
      as(db, null, (tx) => tx.query(`select * from public.households`)),
      /permission denied/,
    );
    await expectError(
      as(db, null, (tx) => tx.query(`select * from public.ledger_entries`)),
      /permission denied/,
    );
    await expectError(
      as(db, null, (tx) =>
        tx.query(
          `select public.post_expense($1, '{}'::jsonb, 'anon-key-123')`,
          [H1.id],
        ),
      ),
      /permission denied/,
    );
  });

  it("a member sees their own household and not another one", async () => {
    const [a] = H1.members;
    const rows = await as(
      db,
      a,
      async (tx) =>
        (await tx.query<{ id: string }>(`select id from public.households`))
          .rows,
    );
    expect(rows.map((r) => r.id)).toEqual([H1.id]);
  });

  it("a non-member cannot read or write another household's finances", async () => {
    await postExpense(
      H1.members[0],
      H1,
      equalDraft(H1, H1.members[0], rs(900)),
    );
    const outsider = H2.members[0];
    const seen = await as(db, outsider, async (tx) => ({
      expenses: (
        await tx.query(
          `select 1 from public.expenses where household_id = $1`,
          [H1.id],
        )
      ).rows.length,
      entries: (
        await tx.query(
          `select 1 from public.ledger_entries where household_id = $1`,
          [H1.id],
        )
      ).rows.length,
      members: (
        await tx.query(
          `select 1 from public.memberships where household_id = $1`,
          [H1.id],
        )
      ).rows.length,
      audit: (
        await tx.query(
          `select 1 from public.audit_events where household_id = $1`,
          [H1.id],
        )
      ).rows.length,
    }));
    expect(seen).toEqual({ expenses: 0, entries: 0, members: 0, audit: 0 });
    await expectError(
      postExpense(outsider, H1, equalDraft(H1, H1.members[0], rs(100))),
      /not a member/,
    );
  });

  it("direct writes to ledger tables are not possible for any member", async () => {
    const [a] = H1.members;
    await expectError(
      as(db, a, (tx) =>
        tx.query(
          `insert into public.ledger_journals (household_id, kind, period, source_type, idempotency_key, created_by) values ($1, 'adjustment', '2027-01-01', 'adjustment', 'x-direct-1', $2)`,
          [H1.id, a],
        ),
      ),
      /permission denied/,
    );
    await expectError(
      as(db, a, (tx) =>
        tx.query(`update public.ledger_entries set amount_paise = 1`),
      ),
      /permission denied/,
    );
    await expectError(
      as(db, a, (tx) => tx.query(`delete from public.expenses`)),
      /permission denied/,
    );
  });

  it("the ledger is append-only even for the database owner, and unbalanced journals are rejected", async () => {
    await expectError(
      db.query(
        `update public.ledger_entries set amount_paise = amount_paise + 1`,
      ),
      /append-only/,
    );
    await expectError(
      db.query(`delete from public.ledger_entries`),
      /append-only/,
    );
    await expectError(
      db.transaction(async (tx) => {
        const { rows } = await tx.query<{ id: string }>(
          `insert into public.ledger_journals (household_id, kind, period, source_type, idempotency_key, created_by)
           values ($1, 'adjustment', '2027-01-01', 'adjustment', 'unbalanced-1', $2) returning id`,
          [H1.id, H1.members[0]],
        );
        await tx.query(
          `insert into public.ledger_entries (journal_id, household_id, user_id, amount_paise) values ($1, $2, $3, 100)`,
          [rows[0].id, H1.id, H1.members[0]],
        );
      }),
      /unbalanced/,
    );
  });

  it("every journal in the database sums to zero", async () => {
    const { rows } = await db.query(
      `select journal_id from public.ledger_entries group by journal_id having sum(amount_paise) <> 0`,
    );
    expect(rows).toEqual([]);
  });
});

describe("expenses (BR-FIN-02, NFR-03)", () => {
  it("₹1,000 / 3 posts shares that sum exactly and persists them", async () => {
    const H = await seedHousehold(db, "Split");
    const draft = equalDraft(H, H.members[0], rs(1_000));
    const id = await postExpense(H.members[0], H, draft);
    const shares = await as(db, H.members[1], async (tx) =>
      (
        await tx.query<{ s: number }>(
          `select share_paise as s from public.expense_splits where expense_id = $1 order by share_paise desc`,
          [id],
        )
      ).rows.map((r) => Number(r.s)),
    );
    expect(shares).toEqual([33_334, 33_333, 33_333]);
    const total = (
      await Promise.all(H.members.map((m) => balanceOf(m, H)))
    ).reduce((s, v) => s + v, 0);
    expect(total).toBe(0);
  });

  it("repeating the same request (same idempotency key) does not duplicate the expense", async () => {
    const H = await seedHousehold(db, "Idem");
    const draft = equalDraft(H, H.members[0], rs(300));
    const first = await postExpense(H.members[0], H, draft, "same-key-123");
    const second = await postExpense(
      H.members[0],
      H,
      { ...draft, id: uuid(9) },
      "same-key-123",
    );
    expect(second).toBe(first);
    const { rows } = await db.query(
      `select 1 from public.expenses where household_id = $1`,
      [H.id],
    );
    expect(rows.length).toBe(1);
  });

  it("rejects tampered payloads whose shares don't add up to the total", async () => {
    const H = await seedHousehold(db, "Tamper");
    const p = expenseRpcPayload(equalDraft(H, H.members[0], rs(300)));
    p.shares[0].share_paise += 1;
    await expectError(
      as(db, H.members[0], (tx) =>
        tx.query(`select public.post_expense($1, $2::jsonb, 'tamper-key-1')`, [
          H.id,
          JSON.stringify(p),
        ]),
      ),
      /shares add up/,
    );
  });

  it("rejects beneficiaries who are not residents of the household", async () => {
    const H = await seedHousehold(db, "Foreign");
    const draft: ExpenseDraft = {
      ...equalDraft(H, H.members[0], rs(300)),
      split: { method: "equal", participants: [H.members[0], H2.members[0]] },
    };
    await expectError(postExpense(H.members[0], H, draft), /active residents/);
  });

  it("personal expenses (payer is sole beneficiary) stay out of the shared ledger", async () => {
    const H = await seedHousehold(db, "Personal");
    const draft: ExpenseDraft = {
      ...equalDraft(H, H.members[0], rs(300)),
      split: { method: "equal", participants: [H.members[0]] },
    };
    await expectError(postExpense(H.members[0], H, draft), /personal expense/);
  });

  it("reversal after settlement produces the correct adjustment without editing history", async () => {
    const H = await seedHousehold(db, "Reverse");
    const [a, b, c] = H.members;
    const id = await postExpense(a, H, equalDraft(H, a, rs(900)));
    // b and c settle their 300 each with a, a confirms.
    for (const m of [b, c]) {
      const sid = await as(
        db,
        m,
        async (tx) =>
          (
            await tx.query<{ id: string }>(
              `select public.record_settlement($1, $2, $3, 'upi', null, $4) as id`,
              [H.id, a, rs(300), `settle-${m}`],
            )
          ).rows[0].id,
      );
      await as(db, a, (tx) =>
        tx.query(`select public.confirm_settlement($1, true)`, [sid]),
      );
    }
    expect(await Promise.all(H.members.map((m) => balanceOf(m, H)))).toEqual([
      0, 0, 0,
    ]);
    await as(db, b, (tx) =>
      tx.query(
        `select public.reverse_expense($1, 'entered twice', 'rev-key-123')`,
        [id],
      ),
    );
    expect(await Promise.all(H.members.map((m) => balanceOf(m, H)))).toEqual([
      -rs(600),
      rs(300),
      rs(300),
    ]);
    // Reversing again is a no-op.
    await as(db, b, (tx) =>
      tx.query(`select public.reverse_expense($1, 'again', 'rev-key-456')`, [
        id,
      ]),
    );
    expect(await balanceOf(a, H)).toBe(-rs(600));
    const { rows } = await db.query(
      `select count(*)::int n from public.ledger_journals where household_id = $1`,
      [H.id],
    );
    expect(rows[0]).toEqual({ n: 4 }); // expense, 2 settlements, 1 reversal
  });
});

describe("cashback (BR-FIN-03)", () => {
  async function wifiCase(label: string) {
    const H = await seedHousehold(db, label);
    const [a] = H.members;
    const draft = equalDraft(H, a, rs(1_000), "Wi-Fi");
    const expenseId = await postExpense(a, H, draft);
    const rewardId = await as(
      db,
      a,
      async (tx) =>
        (
          await tx.query<{ id: string }>(
            `select public.register_cashback($1, $2, 'card cashback', 2500, $3) as id`,
            [expenseId, a, rs(250)],
          )
        ).rows[0].id,
    );
    const input: ExpenseInput = {
      id: draft.id,
      total: draft.total,
      payers: draft.payers,
      split: draft.split,
    };
    return { H, a, rewardId, input };
  }

  it("expected cashback does not change balances; credited cashback yields 250 per person", async () => {
    const { H, a, rewardId, input } = await wifiCase("Wifi");
    // Registering an expected reward has no ledger effect: balances still reflect the gross split.
    const gross = await Promise.all(H.members.map((m) => balanceOf(m, H)));
    expect(gross.reduce((s, v) => s + v, 0)).toBe(0);
    expect(gross[0]).toBeGreaterThanOrEqual(rs(1_000) - 33_334);

    const entries = cashbackRpcEntries({
      expense: input,
      recipientId: a,
      delta: rs(250),
      previouslyCredited: 0,
    });
    const kind = await as(db, a, async (tx) => {
      const { rows } = await tx.query<{ j: string }>(
        `select public.book_cashback($1, $2, $3::jsonb, 'cb-wifi-1') as j`,
        [rewardId, rs(250), JSON.stringify(entries)],
      );
      return (
        await tx.query<{ kind: string }>(
          `select kind from public.ledger_journals where id = $1`,
          [rows[0].j],
        )
      ).rows[0].kind;
    });
    expect(kind).toBe("cashback");
    expect(await Promise.all(H.members.map((m) => balanceOf(m, H)))).toEqual([
      rs(500),
      -rs(250),
      -rs(250),
    ]);
  });

  it("repeating the same confirmation does not double count", async () => {
    const { H, a, rewardId, input } = await wifiCase("WifiTwice");
    const entries = JSON.stringify(
      cashbackRpcEntries({
        expense: input,
        recipientId: a,
        delta: rs(250),
        previouslyCredited: 0,
      }),
    );
    for (let i = 0; i < 2; i++) {
      await as(db, a, (tx) =>
        tx.query(
          `select public.book_cashback($1, $2, $3::jsonb, 'cb-same-key')`,
          [rewardId, rs(250), entries],
        ),
      );
    }
    expect(await balanceOf(a, H)).toBe(rs(500));
  });

  it("rejects cashback entries that shift money onto a beneficiary", async () => {
    const { H, a, rewardId } = await wifiCase("WifiEvil");
    const [, b, c] = H.members;
    const evil = [
      { user_id: a, amount_paise: -rs(250) },
      { user_id: b, amount_paise: rs(300) },
      { user_id: c, amount_paise: -rs(50) },
    ];
    await expectError(
      // The recipient themself tries to push part of their own reward onto B (since 0006 only the recipient may book).
      as(db, a, (tx) =>
        tx.query(
          `select public.book_cashback($1, $2, $3::jsonb, 'cb-evil-1')`,
          [rewardId, rs(250), JSON.stringify(evil)],
        ),
      ),
      /only reduce/,
    );
  });

  it("cashback credited after the period is closed is booked as an adjustment", async () => {
    const { H, a, rewardId, input } = await wifiCase("WifiLate");
    await db.query(
      `insert into public.ledger_periods (household_id, period, closed_at) values ($1, '2026-12-01', now())`,
      [H.id],
    );
    const entries = JSON.stringify(
      cashbackRpcEntries({
        expense: input,
        recipientId: a,
        delta: rs(250),
        previouslyCredited: 0,
      }),
    );
    const kind = await as(db, a, async (tx) => {
      const { rows } = await tx.query<{ j: string }>(
        `select public.book_cashback($1, $2, $3::jsonb, 'cb-late-1') as j`,
        [rewardId, rs(250), entries],
      );
      return (
        await tx.query<{ kind: string }>(
          `select kind from public.ledger_journals where id = $1`,
          [rows[0].j],
        )
      ).rows[0].kind;
    });
    expect(kind).toBe("cashback_adjustment");
  });
});

describe("settlements (BR-FIN-04)", () => {
  it("only the recipient can confirm, and confirming twice books one journal", async () => {
    const H = await seedHousehold(db, "Settle");
    const [a, b, c] = H.members;
    await postExpense(a, H, equalDraft(H, a, rs(600)));
    const sid = await as(
      db,
      b,
      async (tx) =>
        (
          await tx.query<{ id: string }>(
            `select public.record_settlement($1, $2, $3, 'cash', null, 'pay-b-1') as id`,
            [H.id, a, rs(200)],
          )
        ).rows[0].id,
    );
    // Recording alone does not move balances.
    expect(await balanceOf(b, H)).toBe(-rs(200));
    await expectError(
      as(db, b, (tx) =>
        tx.query(`select public.confirm_settlement($1, true)`, [sid]),
      ),
      /only the recipient/,
    );
    await expectError(
      as(db, c, (tx) =>
        tx.query(`select public.confirm_settlement($1, true)`, [sid]),
      ),
      /only the recipient/,
    );
    await as(db, a, (tx) =>
      tx.query(`select public.confirm_settlement($1, true)`, [sid]),
    );
    await as(db, a, (tx) =>
      tx.query(`select public.confirm_settlement($1, true)`, [sid]),
    );
    expect(await balanceOf(b, H)).toBe(0);
    const { rows } = await db.query(
      `select count(*)::int n from public.ledger_journals where source_id = $1`,
      [sid],
    );
    expect(rows[0]).toEqual({ n: 1 });
  });
});

describe("private records (BR-GOV-03)", () => {
  it("AI threads, notifications and settings are owner-only", async () => {
    const [a, b] = H1.members;
    await as(db, a, (tx) =>
      tx.query(
        `insert into public.ai_threads (household_id, user_id, title) values ($1, $2, 'private chat')`,
        [H1.id, a],
      ),
    );
    await as(db, a, (tx) =>
      tx.query(
        `insert into public.notification_settings (user_id, quiet_start, quiet_end) values ($1, '23:00', '07:00')`,
        [a],
      ),
    );
    await db.query(
      `insert into public.notifications (household_id, user_id, category, title, body, push_title, push_body, deep_link)
                    values ($1, $2, 'guests', 't', 'b', 'OOO', 'Something changed', '/household')`,
      [H1.id, a],
    );
    const seenByB = await as(db, b, async (tx) => ({
      threads: (await tx.query(`select 1 from public.ai_threads`)).rows.length,
      settings: (await tx.query(`select 1 from public.notification_settings`))
        .rows.length,
      // B has notices of their own; what matters is that A's never show.
      notifications: (
        await tx.query(
          `select 1 from public.notifications where user_id <> $1`,
          [b],
        )
      ).rows.length,
    }));
    expect(seenByB).toEqual({ threads: 0, settings: 0, notifications: 0 });
    const seenByA = await as(
      db,
      a,
      async (tx) =>
        (await tx.query(`select 1 from public.ai_threads`)).rows.length,
    );
    expect(seenByA).toBe(1);
  });

  it("a member cannot create private records on someone else's behalf", async () => {
    const [a, b] = H1.members;
    await expectError(
      as(db, b, (tx) =>
        tx.query(
          `insert into public.ai_threads (household_id, user_id) values ($1, $2)`,
          [H1.id, a],
        ),
      ),
      /row-level security/,
    );
    await expectError(
      as(db, b, (tx) =>
        tx.query(
          `insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_secret) values ($1, 'https://push.example.test/x', 'k', 's')`,
          [a],
        ),
      ),
      /row-level security/,
    );
  });

  it("the action-proposal and event outbox tables are not readable/writable by clients", async () => {
    await expectError(
      as(db, H1.members[0], (tx) =>
        tx.query(`select * from public.event_outbox`),
      ),
      /permission denied/,
    );
    await expectError(
      as(db, H1.members[0], (tx) =>
        tx.query(
          `insert into public.action_proposals (household_id, user_id, tool_name, payload, payload_hash, preview) values ($1, $2, 'x', '{}', 'h', '{}')`,
          [H1.id, H1.members[0]],
        ),
      ),
      /permission denied/,
    );
  });
});

describe("governance: silence is not consent (BR-GOV-02, D-006)", () => {
  const future = () => new Date(Date.now() + 3 * 86_400_000).toISOString();

  async function propose(
    by: string,
    hh: Household,
    required: string[] | null = null,
  ) {
    return as(
      db,
      by,
      async (tx) =>
        (
          await tx.query<{ id: string }>(
            `select public.create_proposal($1, 'membership_add', 'Demo membership change', null, $2::jsonb, $3, $4) as id`,
            [hh.id, JSON.stringify({ demo: true }), future(), required],
          )
        ).rows[0].id,
    );
  }
  async function hashOf(id: string) {
    return (
      await db.query<{ h: string }>(
        `select payload_hash h from public.proposals where id = $1`,
        [id],
      )
    ).rows[0].h;
  }
  async function vote(
    by: string,
    id: string,
    response: "approve" | "reject" | "abstain",
  ) {
    const hash = await hashOf(id); // read outside the transaction: PGlite is single-connection
    return as(
      db,
      by,
      async (tx) =>
        (
          await tx.query<{ s: string }>(
            `select public.respond_to_proposal($1, $2, $3) as s`,
            [id, response, hash],
          )
        ).rows[0].s,
    );
  }

  it("a house-rules change cannot exclude an affected resident from approval", async () => {
    const H = await seedHousehold(db, "GovExclude");
    await expectError(
      propose(H.members[0], H, [H.members[0], H.members[1]]),
      /all active residents/,
    );
  });

  it("needs every affected resident: two approvals + silence stays open; abstain is not approval", async () => {
    const H = await seedHousehold(db, "GovSilence");
    const id = await propose(H.members[0], H);
    expect(await vote(H.members[0], id, "approve")).toBe("open");
    expect(await vote(H.members[1], id, "approve")).toBe("open");
    expect(await vote(H.members[2], id, "abstain")).toBe("open");
    expect(await vote(H.members[2], id, "approve")).toBe("approved");
  });

  it("one rejection rejects; an expired proposal is never approved", async () => {
    const H = await seedHousehold(db, "GovReject");
    const id = await propose(H.members[0], H);
    expect(await vote(H.members[1], id, "reject")).toBe("rejected");

    const id2 = await propose(H.members[0], H);
    await db.query(
      `update public.proposals set expires_at = now() - interval '1 minute' where id = $1`,
      [id2],
    );
    expect(await vote(H.members[1], id2, "approve")).toBe("expired");
  });

  it("a vote bound to a stale payload is refused", async () => {
    const H = await seedHousehold(db, "GovStale");
    const id = await propose(H.members[0], H);
    await expectError(
      as(db, H.members[1], (tx) =>
        tx.query(
          `select public.respond_to_proposal($1, 'approve', 'not-the-hash')`,
          [id],
        ),
      ),
      /changed since you viewed/,
    );
  });

  it("there is no admin role: every member has the same table privileges", async () => {
    const { rows } = await db.query(
      `select count(*)::int n from pg_roles where rolname ilike any (array['%admin%', '%owner%', '%superuser%']) and rolname not like 'pg_%'`,
    );
    expect(rows[0]).toEqual({ n: 0 });
  });
});

describe("invitations and leaving (BR-GOV-02)", () => {
  async function invite(
    hh: string,
    email: string,
    token: string,
    founding: boolean,
  ) {
    await db.query(
      `insert into public.invitations (household_id, email, token_hash, founding) values ($1, $2, public.sha256_hex($3), $4)`,
      [hh, email, token, founding],
    );
  }
  async function newUser(email: string) {
    const id = uuid(3);
    await db.query(`insert into auth.users (id, email) values ($1, $2)`, [
      id,
      email,
    ]);
    return id;
  }

  it("a forming household becomes active only when all founding invitations are accepted", async () => {
    const hh = uuid(1);
    await db.query(
      `insert into public.households (id, name, is_demo) values ($1, 'Demo Forming', true)`,
      [hh],
    );
    await invite(hh, "founder-1@example.test", "tok-founder-1", true);
    await invite(hh, "founder-2@example.test", "tok-founder-2", true);
    const u1 = await newUser("founder-1@example.test");
    const u2 = await newUser("founder-2@example.test");
    await as(db, u1, (tx) =>
      tx.query(
        `select public.accept_invitation('tok-founder-1', 'Demo Founder 1')`,
      ),
    );
    expect(
      (
        await db.query<{ status: string }>(
          `select status from public.households where id = $1`,
          [hh],
        )
      ).rows[0].status,
    ).toBe("forming");
    await as(db, u2, (tx) =>
      tx.query(
        `select public.accept_invitation('tok-founder-2', 'Demo Founder 2')`,
      ),
    );
    expect(
      (
        await db.query<{ status: string }>(
          `select status from public.households where id = $1`,
          [hh],
        )
      ).rows[0].status,
    ).toBe("active");
  });

  it("an invitation cannot be used by a different email, or reused", async () => {
    const H = await seedHousehold(db, "InvWrong");
    await invite(H.id, "right@example.test", "tok-right", true);
    const wrong = await newUser("wrong@example.test");
    await expectError(
      as(db, wrong, (tx) =>
        tx.query(`select public.accept_invitation('tok-right', 'X')`),
      ),
      /different email/,
    );
    const right = await newUser("right@example.test");
    await as(db, right, (tx) =>
      tx.query(`select public.accept_invitation('tok-right', 'Demo Right')`),
    );
    await expectError(
      as(db, right, (tx) =>
        tx.query(`select public.accept_invitation('tok-right', 'Demo Right')`),
      ),
      /not valid/,
    );
  });

  it("joining an active household requires an approved membership proposal", async () => {
    const H = await seedHousehold(db, "InvActive");
    await invite(H.id, "newbie@example.test", "tok-newbie", false);
    const newbie = await newUser("newbie@example.test");
    await expectError(
      as(db, newbie, (tx) =>
        tx.query(
          `select public.accept_invitation('tok-newbie', 'Demo Newbie')`,
        ),
      ),
      /not been approved/,
    );
  });

  it("a departed member keeps old records for settlement but cannot see new household data", async () => {
    const H = await seedHousehold(db, "Leaver");
    const [a, b, c] = H.members;
    await postExpense(a, H, equalDraft(H, a, rs(300), "Before leaving"));
    const tick = () => new Promise((r) => setTimeout(r, 5)); // PGlite's clock is ~ms-grained
    await tick();
    await db.query(
      `update public.memberships set status = 'left', left_at = now() where household_id = $1 and user_id = $2`,
      [H.id, c],
    );
    await tick();
    await postExpense(a, H, {
      ...equalDraft(H, a, rs(200), "After leaving"),
      split: { method: "equal", participants: [a, b] },
    });
    const titles = await as(db, c, async (tx) =>
      (
        await tx.query<{ title: string }>(
          `select title from public.expenses order by title`,
        )
      ).rows.map((r) => r.title),
    );
    expect(titles).toEqual(["Before leaving"]);
    await expectError(
      postExpense(c, H, equalDraft(H, c, rs(100))),
      /not a member/,
    );
  });
});
