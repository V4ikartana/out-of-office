/**
 * Slice 6: rooms, rent allocations through proposals, monthly charges and payments (BR-FIN-01, BR-GOV-02).
 * Demo fixtures only (D-015): amounts and rooms are invented, not the BRD's scenario.
 */
import { beforeAll, describe, expect, it } from "vitest";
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
beforeAll(async () => {
  db = await createDb();
});

const days = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

async function currentPeriod(): Promise<string> {
  const { rows } = await db.query<{ p: string }>(
    `select public.current_ist_period()::text p`,
  );
  return rows[0].p;
}
async function monthAfter(period: string, n: number): Promise<string> {
  const { rows } = await db.query<{ p: string }>(
    `select (($1::date + make_interval(months => $2)))::date::text p`,
    [period, n],
  );
  return rows[0].p;
}

interface PayloadOpts {
  allocationId?: string;
  effectiveFrom: string;
  mode?: "single_payer" | "direct";
  payer?: string | null;
  method?: "fixed" | "percentage" | "custom";
  lines?: {
    user_id: string;
    room_id?: string | null;
    amount_paise: number;
    bp?: number | null;
  }[];
  total?: number;
}

function payload(H: Household, o: PayloadOpts) {
  const [a, b, c] = [...H.members].sort();
  return {
    allocation_id: o.allocationId ?? uuid(9),
    total_paise: o.total ?? 3_300_000,
    method: o.method ?? "custom",
    effective_from: o.effectiveFrom,
    due_day: 5,
    payment_mode: o.mode ?? "single_payer",
    landlord_payer_id: o.mode === "direct" ? null : (o.payer ?? H.members[0]),
    note: null,
    lines: o.lines ?? [
      { user_id: a, room_id: null, amount_paise: 1_200_000, bp: null },
      { user_id: b, room_id: null, amount_paise: 1_100_000, bp: null },
      { user_id: c, room_id: null, amount_paise: 1_000_000, bp: null },
    ],
  };
}

async function propose(
  by: string,
  H: Household,
  p: ReturnType<typeof payload>,
  expires = days(7),
): Promise<string> {
  return as(
    db,
    by,
    async (tx) =>
      (
        await tx.query<{ id: string }>(
          `select public.propose_rent_allocation($1, $2::jsonb, 'Demo rent plan', null, $3) id`,
          [H.id, JSON.stringify(p), expires],
        )
      ).rows[0].id,
  );
}
async function hashOf(proposal: string) {
  return (
    await db.query<{ h: string }>(
      `select payload_hash h from public.proposals where id = $1`,
      [proposal],
    )
  ).rows[0].h;
}
async function vote(
  by: string,
  proposal: string,
  response: "approve" | "reject",
) {
  const h = await hashOf(proposal);
  return as(
    db,
    by,
    async (tx) =>
      (
        await tx.query<{ s: string }>(
          `select public.respond_to_proposal($1, $2, $3) s`,
          [proposal, response, h],
        )
      ).rows[0].s,
  );
}
async function allocationStatus(proposal: string) {
  return (
    await db.query<{ status: string }>(
      `select status from public.rent_allocations where proposal_id = $1`,
      [proposal],
    )
  ).rows[0].status;
}
async function charges(hh: string) {
  return (
    await db.query<{
      id: string;
      month: string;
      total_paise: string;
      due_date: string;
    }>(
      `select id, month::text, total_paise::text, due_date::text from public.rent_charges where household_id = $1 order by month`,
      [hh],
    )
  ).rows;
}
async function balances(H: Household) {
  const { rows } = await db.query<{ user_id: string; b: string }>(
    `select user_id, coalesce(sum(amount_paise), 0)::text b from public.ledger_entries where household_id = $1 group by user_id`,
    [H.id],
  );
  const m = new Map(rows.map((r) => [r.user_id, Number(r.b)]));
  return H.members.map((u) => m.get(u) ?? 0);
}

describe("no defaults (FSD-FIN-01-AC4)", () => {
  it("a fresh database has no rooms, rent plans, charges or payments", async () => {
    const fresh = await createDb();
    const { rows } = await fresh.query<{ n: number }>(`select (
      (select count(*) from public.rooms) + (select count(*) from public.rent_allocations) +
      (select count(*) from public.rent_allocation_lines) + (select count(*) from public.rent_charges) +
      (select count(*) from public.rent_payments))::int n`);
    expect(rows[0].n).toBe(0);
  });
});

describe("rent allocation through a proposal (FSD-FIN-01-AC3, FSD-GOV-02-AC5)", () => {
  it("stays proposed until every resident approves; activation creates this month's charge", async () => {
    const H = await seedHousehold(db, "RentAll");
    const now = await currentPeriod();
    const pid = await propose(
      H.members[0],
      H,
      payload(H, { effectiveFrom: now }),
    );
    expect(await allocationStatus(pid)).toBe("proposed");
    // The proposer's approval is recorded with the proposal (A-04).
    const votes = await db.query(
      `select user_id from public.proposal_votes where proposal_id = $1`,
      [pid],
    );
    expect(votes.rows).toEqual([{ user_id: H.members[0] }]);
    expect(await charges(H.id)).toEqual([]);

    expect(await vote(H.members[1], pid, "approve")).toBe("open");
    expect(await allocationStatus(pid)).toBe("proposed");
    expect(await vote(H.members[2], pid, "approve")).toBe("approved");
    expect(await allocationStatus(pid)).toBe("active");

    const ch = await charges(H.id);
    expect(ch).toHaveLength(1);
    expect(ch[0].month).toBe(now);
    expect(ch[0].total_paise).toBe("3300000");
    expect(ch[0].due_date).toBe(now.slice(0, 8) + "05");
    const { rows } = await db.query<{ s: string }>(
      `select sum(amount_paise)::text s from public.rent_charge_shares where charge_id = $1`,
      [ch[0].id],
    );
    expect(rows[0].s).toBe("3300000");
    // Executed timestamp and an audit row.
    const p = await db.query<{ executed: boolean }>(
      `select executed_at is not null executed from public.proposals where id = $1`,
      [pid],
    );
    expect(p.rows[0].executed).toBe(true);
    const audit = await db.query(
      `select 1 from public.audit_events where household_id = $1 and action = 'rent.activated'`,
      [H.id],
    );
    expect(audit.rows).toHaveLength(1);
  });

  it("one rejection closes it; expiry and withdrawal never activate it", async () => {
    const H = await seedHousehold(db, "RentNo");
    const now = await currentPeriod();
    const p1 = await propose(
      H.members[0],
      H,
      payload(H, { effectiveFrom: now }),
    );
    expect(await vote(H.members[1], p1, "reject")).toBe("rejected");
    expect(await allocationStatus(p1)).toBe("rejected");

    const p2 = await propose(
      H.members[0],
      H,
      payload(H, { effectiveFrom: now }),
    );
    await vote(H.members[1], p2, "approve");
    await db.query(
      `update public.proposals set expires_at = now() - interval '1 minute' where id = $1`,
      [p2],
    );
    const n = await as(
      db,
      H.members[2],
      async (tx) =>
        (
          await tx.query<{ n: number }>(`select public.refresh_rent($1) n`, [
            H.id,
          ])
        ).rows[0].n,
    );
    expect(n).toBe(0); // no charge created
    expect(await allocationStatus(p2)).toBe("rejected");
    const st = await db.query<{ status: string }>(
      `select status::text from public.proposals where id = $1`,
      [p2],
    );
    expect(st.rows[0].status).toBe("expired");

    const p3 = await propose(
      H.members[1],
      H,
      payload(H, { effectiveFrom: now }),
    );
    await expectError(
      as(db, H.members[0], (tx) =>
        tx.query(`select public.withdraw_proposal($1)`, [p3]),
      ),
      /only the person who proposed/,
    );
    await as(db, H.members[1], (tx) =>
      tx.query(`select public.withdraw_proposal($1)`, [p3]),
    );
    expect(await allocationStatus(p3)).toBe("rejected");
    await expectError(
      vote(H.members[2], p3, "approve"),
      /proposal is withdrawn/,
    );
    expect(await charges(H.id)).toEqual([]);
  });

  it("a new plan supersedes the old one from a later month; the old plan keeps its months", async () => {
    const H = await seedHousehold(db, "RentNext");
    const now = await currentPeriod();
    const next = await monthAfter(now, 1);
    const p1 = await propose(
      H.members[0],
      H,
      payload(H, { effectiveFrom: now }),
    );
    await vote(H.members[1], p1, "approve");
    await vote(H.members[2], p1, "approve");

    // This month already has a charge, so a plan starting this month is refused.
    await expectError(
      propose(H.members[1], H, payload(H, { effectiveFrom: now })),
      /already set/,
    );

    const [a, b, c] = [...H.members].sort();
    const p2 = await propose(
      H.members[1],
      H,
      payload(H, {
        effectiveFrom: next,
        total: 3_450_000,
        lines: [
          { user_id: a, amount_paise: 1_150_000 },
          { user_id: b, amount_paise: 1_150_000 },
          { user_id: c, amount_paise: 1_150_000 },
        ],
      }),
    );
    await vote(H.members[0], p2, "approve");
    await vote(H.members[2], p2, "approve");
    expect(await allocationStatus(p2)).toBe("active");
    const old = await db.query<{ status: string; effective_to: string }>(
      `select status::text, effective_to::text from public.rent_allocations where proposal_id = $1`,
      [p1],
    );
    expect(old.rows[0].status).toBe("superseded");
    expect(old.rows[0].effective_to < next).toBe(true);
    // Only this month's charge exists; next month's arrives when the month starts.
    expect((await charges(H.id)).map((c) => c.month)).toEqual([now]);
  });

  it("rejects shares that don't add up, missing residents, bad percentages and generic rent proposals", async () => {
    const H = await seedHousehold(db, "RentBad");
    const now = await currentPeriod();
    const [a, b, c] = [...H.members].sort();
    await expectError(
      propose(
        H.members[0],
        H,
        payload(H, {
          effectiveFrom: now,
          lines: [
            { user_id: a, amount_paise: 1_200_000 },
            { user_id: b, amount_paise: 1_100_000 },
            { user_id: c, amount_paise: 999_999 },
          ],
        }),
      ),
      /add up to/,
    );
    await expectError(
      propose(
        H.members[0],
        H,
        payload(H, {
          effectiveFrom: now,
          lines: [
            { user_id: a, amount_paise: 1_650_000 },
            { user_id: b, amount_paise: 1_650_000 },
          ],
        }),
      ),
      /exactly one line/,
    );
    // Percentages: 50/25/25 on ₹33,000 but someone grabs an extra rupee.
    await expectError(
      propose(
        H.members[0],
        H,
        payload(H, {
          effectiveFrom: now,
          method: "percentage",
          lines: [
            { user_id: a, amount_paise: 1_650_100, bp: 5000 },
            { user_id: b, amount_paise: 824_950, bp: 2500 },
            { user_id: c, amount_paise: 824_950, bp: 2500 },
          ],
        }),
      ),
      /percentages must total 100% and match/,
    );
    await expectError(
      propose(
        H.members[0],
        H,
        payload(H, { effectiveFrom: now, method: "fixed" }),
      ),
      /every line needs a room/,
    );
    await expectError(
      propose(H.members[0], H, payload(H, { effectiveFrom: "2020-01-01" })),
      /first of this month or a later month/,
    );
    await expectError(
      propose(H.members[0], H, payload(H, { effectiveFrom: now }), days(0.5)),
      /between one and 30 days/,
    );
    await expectError(
      as(db, H.members[0], (tx) =>
        tx.query(
          `select public.create_proposal($1, 'rent_allocation', 'Sneaky', null, '{}'::jsonb, $2)`,
          [H.id, days(3)],
        ),
      ),
      /rent builder/,
    );
    // Valid percentages are accepted.
    const ok = await propose(
      H.members[0],
      H,
      payload(H, {
        effectiveFrom: now,
        method: "percentage",
        lines: [
          { user_id: a, amount_paise: 1_650_000, bp: 5000 },
          { user_id: b, amount_paise: 825_000, bp: 2500 },
          { user_id: c, amount_paise: 825_000, bp: 2500 },
        ],
      }),
    );
    expect(await allocationStatus(ok)).toBe("proposed");
  });

  it("the stored payload is rebuilt server-side and the same form twice is one proposal", async () => {
    const H = await seedHousehold(db, "RentIdem");
    const now = await currentPeriod();
    const p = {
      ...payload(H, { effectiveFrom: now }),
      sneaky: "extra",
    } as ReturnType<typeof payload>;
    const id1 = await propose(H.members[0], H, p);
    const id2 = await propose(H.members[0], H, p);
    expect(id2).toBe(id1);
    const { rows } = await db.query<{ payload: Record<string, unknown> }>(
      `select payload from public.proposals where id = $1`,
      [id1],
    );
    expect(rows[0].payload).not.toHaveProperty("sneaky");
    expect(rows[0].payload.total_paise).toBe(3_300_000);
  });

  it("a resident who joined after the proposal blocks activation instead of being left out", async () => {
    const H = await seedHousehold(db, "RentJoin");
    const now = await currentPeriod();
    const pid = await propose(
      H.members[0],
      H,
      payload(H, { effectiveFrom: now }),
    );
    await vote(H.members[1], pid, "approve");
    const newcomer = uuid(3);
    await db.query(
      `insert into auth.users (id, email) values ($1, 'demo-rentjoin-new@example.test')`,
      [newcomer],
    );
    await db.query(
      `insert into public.memberships (household_id, user_id) values ($1, $2)`,
      [H.id, newcomer],
    );
    await expectError(vote(H.members[2], pid, "approve"), /residents changed/);
    expect(await allocationStatus(pid)).toBe("proposed");
  });
});

describe("rooms", () => {
  it("members add, rename and archive rooms; names are unique; rooms in a live plan can't be archived", async () => {
    const H = await seedHousehold(db, "Rooms");
    const add = (name: string) =>
      as(
        db,
        H.members[0],
        async (tx) =>
          (
            await tx.query<{ id: string }>(
              `select public.save_room($1, null, $2, array['large_window'], null, 120, null) id`,
              [H.id, name],
            )
          ).rows[0].id,
      );
    const r1 = await add("Room by the stairs");
    await expectError(add("room BY the stairs"), /already has that name/);
    await as(db, H.members[1], (tx) =>
      tx.query(
        `select public.save_room($1, $2, 'Corner room', array['private_balcony'], null, null, 'Demo note')`,
        [H.id, r1],
      ),
    );
    const { rows } = await db.query<{ name: string; features: string[] }>(
      `select name, features from public.rooms where id = $1`,
      [r1],
    );
    expect(rows[0]).toEqual({
      name: "Corner room",
      features: ["private_balcony"],
    });

    const [a, b, c] = [...H.members].sort();
    const r2 = await add("Room two");
    const r3 = await add("Room three");
    const now = await currentPeriod();
    await propose(
      H.members[0],
      H,
      payload(H, {
        effectiveFrom: now,
        method: "fixed",
        lines: [
          { user_id: a, room_id: r1, amount_paise: 1_200_000 },
          { user_id: b, room_id: r2, amount_paise: 1_100_000 },
          { user_id: c, room_id: r3, amount_paise: 1_000_000 },
        ],
      }),
    );
    await expectError(
      as(db, H.members[2], (tx) =>
        tx.query(`select public.archive_room($1)`, [r1]),
      ),
      /part of the current or a proposed/,
    );
    const spare = await add("Spare room");
    await as(db, H.members[2], (tx) =>
      tx.query(`select public.archive_room($1)`, [spare]),
    );
    await expectError(
      as(db, H.members[0], (tx) =>
        tx.query(
          `select public.save_room($1, null, 'Bad', array['hot_tub'], null, null, null)`,
          [H.id],
        ),
      ),
      /violates check constraint/,
    );
  });
});

describe("rent payments", () => {
  async function activePlan(H: Household, mode: "single_payer" | "direct") {
    const now = await currentPeriod();
    const pid = await propose(
      H.members[0],
      H,
      payload(H, { effectiveFrom: now, mode, payer: H.members[0] }),
    );
    await vote(H.members[1], pid, "approve");
    await vote(H.members[2], pid, "approve");
    return (await charges(H.id))[0].id;
  }
  const today = async () =>
    (
      await db.query<{ d: string }>(
        `select ((now() at time zone 'Asia/Kolkata')::date)::text d`,
      )
    ).rows[0].d;
  const pay = (
    by: string,
    charge: string,
    amount: number,
    key: string,
    on?: string,
  ) =>
    as(db, by, async (tx) => {
      const d =
        on ??
        (
          await tx.query<{ d: string }>(
            `select ((now() at time zone 'Asia/Kolkata')::date)::text d`,
          )
        ).rows[0].d;
      return (
        await tx.query<{ id: string }>(
          `select public.record_rent_payment($1, $2, $3::date, 'upi', 'Demo ref', $4) id`,
          [charge, amount, d, key],
        )
      ).rows[0].id;
    });

  it("single payer: only the landlord payer records the full rent; the ledger books everyone's share", async () => {
    const H = await seedHousehold(db, "RentSingle");
    const charge = await activePlan(H, "single_payer");
    await expectError(
      pay(H.members[1], charge, 3_300_000, "rent-k-0001"),
      /only the landlord payer/,
    );
    await expectError(
      pay(H.members[0], charge, 3_000_000, "rent-k-0002"),
      /full rent/,
    );
    const id = await pay(H.members[0], charge, 3_300_000, "rent-k-0003");
    expect(await pay(H.members[0], charge, 3_300_000, "rent-k-0003")).toBe(id); // idempotent
    await expectError(
      pay(H.members[0], charge, 3_300_000, "rent-k-0004"),
      /already paid/,
    );

    const shares = new Map(
      (
        await db.query<{ user_id: string; a: string }>(
          `select user_id, amount_paise::text a from public.rent_charge_shares where charge_id = $1`,
          [charge],
        )
      ).rows.map((r) => [r.user_id, Number(r.a)]),
    );
    const [p, o1, o2] = H.members;
    expect(await balances(H)).toEqual([
      shares.get(o1)! + shares.get(o2)!,
      -shares.get(o1)!,
      -shares.get(o2)!,
    ]);
    const j = await db.query<{ kind: string }>(
      `select kind::text from public.ledger_journals where household_id = $1`,
      [H.id],
    );
    expect(j.rows).toEqual([{ kind: "rent" }]);
    void p;

    // Reversal: only the recorder, with a reason; balances return to zero; the original stays.
    await expectError(
      as(db, H.members[1], (tx) =>
        tx.query(
          `select public.reverse_rent_payment($1, 'Wrong', 'rent-rev-01')`,
          [id],
        ),
      ),
      /only the person who recorded/,
    );
    await as(db, H.members[0], (tx) =>
      tx.query(
        `select public.reverse_rent_payment($1, 'Bank bounced it', 'rent-rev-01')`,
        [id],
      ),
    );
    expect(await balances(H)).toEqual([0, 0, 0]);
    const kinds = await db.query<{ kind: string }>(
      `select kind::text from public.ledger_journals where household_id = $1 order by created_at`,
      [H.id],
    );
    expect(kinds.rows.map((r) => r.kind).sort()).toEqual(["rent", "reversal"]);
    // Paid again after the reversal.
    await pay(H.members[0], charge, 3_300_000, "rent-k-0005");
  });

  it("direct: each resident pays up to their own share, in parts; no ledger entries", async () => {
    const H = await seedHousehold(db, "RentDirect");
    const charge = await activePlan(H, "direct");
    const share = Number(
      (
        await db.query<{ a: string }>(
          `select amount_paise::text a from public.rent_charge_shares where charge_id = $1 and user_id = $2`,
          [charge, H.members[1]],
        )
      ).rows[0].a,
    );
    await pay(H.members[1], charge, 100_000, "rent-d-0001");
    await expectError(
      pay(H.members[1], charge, share, "rent-d-0002"),
      /more than what is left/,
    );
    await pay(H.members[1], charge, share - 100_000, "rent-d-0003");
    expect(await balances(H)).toEqual([0, 0, 0]);
    const j = await db.query(
      `select 1 from public.ledger_journals where household_id = $1`,
      [H.id],
    );
    expect(j.rows).toEqual([]);
    const d = await today();
    const future = (
      await db.query<{ d: string }>(`select ($1::date + 1)::text d`, [d])
    ).rows[0].d;
    await expectError(
      pay(H.members[2], charge, 100, "rent-d-0004", future),
      /not in the future/,
    );
  });
});

describe("rent isolation and privileges", () => {
  it("another household, a logged-out caller and direct writes are all refused", async () => {
    const H = await seedHousehold(db, "RentIso");
    const X = await seedHousehold(db, "RentIsoOther");
    const now = await currentPeriod();
    const pid = await propose(
      H.members[0],
      H,
      payload(H, { effectiveFrom: now }),
    );
    await vote(H.members[1], pid, "approve");
    await vote(H.members[2], pid, "approve");
    const charge = (await charges(H.id))[0].id;

    // Other household sees nothing.
    const seen = await as(
      db,
      X.members[0],
      async (tx) =>
        (
          await tx.query<{ n: number }>(`select (
      (select count(*) from public.rent_allocations) + (select count(*) from public.rent_allocation_lines) +
      (select count(*) from public.rent_charges) + (select count(*) from public.rent_charge_shares))::int n`)
        ).rows[0].n,
    );
    expect(seen).toBe(0);
    await expectError(
      as(db, X.members[0], (tx) =>
        tx.query(
          `select public.record_rent_payment($1, 100, current_date, 'upi', null, 'rent-x-0001')`,
          [charge],
        ),
      ),
      /not a member/,
    );
    await expectError(
      as(db, X.members[0], (tx) =>
        tx.query(`select public.refresh_rent($1)`, [H.id]),
      ),
      /not a member/,
    );
    await expectError(
      as(db, null, (tx) =>
        tx.query(
          `select public.propose_rent_allocation($1, '{}'::jsonb, 'x', null, now())`,
          [H.id],
        ),
      ),
      /permission denied/,
    );
    // Members can't write the tables directly, even in their own household.
    await expectError(
      as(db, H.members[0], (tx) =>
        tx.query(
          `update public.rent_allocations set total_paise = 1 where household_id = $1`,
          [H.id],
        ),
      ),
      /permission denied/,
    );
    await expectError(
      as(db, H.members[0], (tx) =>
        tx.query(
          `insert into public.rooms (household_id, name, created_by) values ($1, 'x', $2)`,
          [H.id, H.members[0]],
        ),
      ),
      /permission denied/,
    );
    // Frozen charge shares can't change, even for the database owner.
    await expectError(
      db.query(
        `update public.rent_charge_shares set amount_paise = 0 where charge_id = $1`,
        [charge],
      ),
      /frozen/,
    );
  });
});
