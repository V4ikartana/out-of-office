/**
 * Asset registry (BR-ASSET-01, migration 0017). Demo fixtures only (D-015).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { proceedsShares } from "@/domain/assets";
import { istToday } from "@/lib/dates";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});

const details = { name: "Sofa", category: "furniture", condition: "good", location: "living_room" };
const deadline = () => new Date(Date.now() + 3 * 86_400_000).toISOString();

const add = (by: string, H: Household, owners: { user_id: string; share_bp: number }[]) =>
  as(db, by, async (tx) =>
    (await tx.query<{ asset_id: string; proposal_id: string | null }>(
      `select * from public.add_asset($1, $2::jsonb, $3::jsonb, $4)`,
      [H.id, JSON.stringify(details), JSON.stringify(owners), deadline()],
    )).rows[0]);
const propose = (by: string, H: Household, payload: object) =>
  as(db, by, async (tx) =>
    (await tx.query<{ id: string }>(`select public.propose_asset_change($1, $2::jsonb, null, $3) id`, [H.id, JSON.stringify(payload), deadline()])).rows[0].id);
const vote = (by: string, proposal: string, response = "approve") =>
  as(db, by, async (tx) => {
    const h = (await tx.query<{ h: string }>(`select payload_hash h from public.proposals where id = $1`, [proposal])).rows[0].h;
    return (await tx.query<{ s: string }>(`select public.respond_to_proposal($1, $2, $3, null) s`, [proposal, response, h])).rows[0].s;
  });
const owners = (by: string, asset: string) =>
  as(db, by, async (tx) =>
    (await tx.query<{ user_id: string; share_bp: number }>(`select user_id, share_bp from public.asset_owners where asset_id = $1 order by share_bp desc, user_id`, [asset])).rows);
const status = (by: string, asset: string) =>
  as(db, by, async (tx) => (await tx.query(`select status, disposition_type, proceeds_paise::int proceeds from public.assets where id = $1`, [asset])).rows[0]);

describe("asset registry (FSD §6.8)", () => {
  it("records your own asset at once, but anyone else named as owner must agree (no presumed transfer)", async () => {
    const H = await seedHousehold(db, "AssetAdd");
    const [a, b] = H.members;
    const mine = await add(a, H, [{ user_id: a, share_bp: 10000 }]);
    expect(mine.proposal_id).toBeNull();
    expect(await owners(b, mine.asset_id)).toEqual([{ user_id: a, share_bp: 10000 }]);

    const theirs = await add(a, H, [{ user_id: b, share_bp: 10000 }]);
    expect(await owners(a, theirs.asset_id)).toEqual([]); // nothing until B agrees
    expect(await vote(b, theirs.proposal_id!)).toBe("approved");
    expect(await owners(a, theirs.asset_id)).toEqual([{ user_id: b, share_bp: 10000 }]);
  });

  it("keeps shares at 100.00% (AC1), even for direct writes by the database owner", async () => {
    const H = await seedHousehold(db, "AssetTotal");
    const [a, b] = H.members;
    await expectError(add(a, H, [{ user_id: a, share_bp: 6000 }, { user_id: b, share_bp: 3000 }]), /100%/);
    const { asset_id } = await add(a, H, [{ user_id: a, share_bp: 10000 }]);
    await expectError(db.query(`update public.asset_owners set share_bp = 9000 where asset_id = $1`, [asset_id]), /100%/);
  });

  it("changes owners only when every current and proposed owner approves (AC2)", async () => {
    const H = await seedHousehold(db, "AssetOwners");
    const [a, b, c] = H.members;
    const { asset_id } = await add(a, H, [{ user_id: a, share_bp: 10000 }]);
    // C (not an owner) proposes moving it to C: A and C must both agree.
    const p = await propose(c, H, { asset_id, change: "owners", owners: [{ user_id: c, share_bp: 10000 }] });
    expect(await vote(b, p)).toBe("open"); // B's vote doesn't count: not affected
    expect(await owners(a, asset_id)).toEqual([{ user_id: a, share_bp: 10000 }]);
    expect(await vote(a, p, "reject")).toBe("rejected");
    expect(await owners(a, asset_id)).toEqual([{ user_id: a, share_bp: 10000 }]);
    // A proposes sharing it with B; B approves.
    const q = await propose(a, H, { asset_id, change: "owners", owners: [{ user_id: a, share_bp: 5000 }, { user_id: b, share_bp: 5000 }] });
    expect(await vote(b, q)).toBe("approved");
    expect(await owners(c, asset_id)).toEqual([{ user_id: a, share_bp: 5000 }, { user_id: b, share_bp: 5000 }].sort((x, y) => (x.user_id < y.user_id ? -1 : 1)));
    // The generic path and the apply function are closed.
    await expectError(
      as(db, a, (tx) => tx.query(`select public.create_proposal($1, 'asset_change', 'x', null, '{}'::jsonb, now() + interval '1 day')`, [H.id])),
      /asset page/,
    );
    await expectError(as(db, a, (tx) => tx.query(`select public.apply_asset_change($1)`, [q])), /permission/);
  });

  it("splits sale money by share in one balanced journal once every owner agrees (AC3)", async () => {
    const H = await seedHousehold(db, "AssetSale");
    const [a, b, c] = H.members;
    const first = await add(a, H, [
      { user_id: a, share_bp: 3334 },
      { user_id: b, share_bp: 3333 },
      { user_id: c, share_bp: 3333 },
    ]);
    await vote(b, first.proposal_id!);
    expect(await vote(c, first.proposal_id!)).toBe("approved");
    const current = (await owners(a, first.asset_id)).map((o) => ({ userId: o.user_id, shareBp: o.share_bp }));
    const total = 100001; // ₹1,000.01: forces a spare paisa
    const shares = [...proceedsShares(first.asset_id, total, current)].map(([user_id, share_paise]) => ({ user_id, share_paise }));
    // A tampered split is refused.
    await expectError(
      propose(a, H, { asset_id: first.asset_id, change: "disposal", type: "sold", date: istToday(new Date()), proceeds_paise: total, holder_id: b,
        shares: shares.map((s, i) => ({ ...s, share_paise: s.share_paise + (i === 0 ? 2 : i === 1 ? -2 : 0) })) }),
      /follow the shares/,
    );
    const p = await propose(a, H, { asset_id: first.asset_id, change: "disposal", type: "sold", date: istToday(new Date()), proceeds_paise: total, holder_id: b, shares });
    await vote(b, p);
    expect(await status(a, first.asset_id)).toMatchObject({ status: "active" }); // C hasn't agreed
    expect(await vote(c, p)).toBe("approved");
    expect(await status(a, first.asset_id)).toEqual({ status: "disposed", disposition_type: "sold", proceeds: total });
    const entries = await as(db, a, async (tx) =>
      (await tx.query<{ user_id: string; amount: number }>(
        `select e.user_id, e.amount_paise::int amount from public.ledger_entries e join public.assets s on s.proceeds_journal_id = e.journal_id where s.id = $1`,
        [first.asset_id])).rows);
    const by = Object.fromEntries(entries.map((e) => [e.user_id, e.amount]));
    expect(entries.reduce((n, e) => n + e.amount, 0)).toBe(0);
    expect(by[a]).toBe(shares.find((s) => s.user_id === a)!.share_paise);
    expect(by[c]).toBe(shares.find((s) => s.user_id === c)!.share_paise);
    expect(by[b]).toBe(-(by[a] + by[c]));
    await expectError(propose(a, H, { asset_id: first.asset_id, change: "owners", owners: [{ user_id: a, share_bp: 10000 }] }), /already gone/);
  });

  it("lets a sole owner retire their own asset at once, with no journal when nothing was received", async () => {
    const H = await seedHousehold(db, "AssetDonate");
    const [a] = H.members;
    const { asset_id } = await add(a, H, [{ user_id: a, share_bp: 10000 }]);
    await propose(a, H, { asset_id, change: "disposal", type: "taken_by_owner", date: istToday(new Date()) });
    expect(await status(a, asset_id)).toEqual({ status: "transferred", disposition_type: "taken_by_owner", proceeds: 0 });
  });

  it("is shared with the household only and can't be written directly", async () => {
    const H = await seedHousehold(db, "AssetIso");
    const other = await seedHousehold(db, "AssetIsoOther");
    const { asset_id } = await add(H.members[0], H, [{ user_id: H.members[0], share_bp: 10000 }]);
    const seen = await as(db, other.members[0], (tx) => tx.query(`select count(*)::int n from public.assets where id = $1`, [asset_id]));
    expect(seen.rows[0]).toEqual({ n: 0 });
    await expectError(as(db, other.members[0], (tx) =>
      tx.query(`select public.propose_asset_change($1, $2::jsonb, null, now() + interval '2 days')`, [H.id, JSON.stringify({ asset_id, change: "owners", owners: [] })])), /member/);
    await expectError(as(db, H.members[1], (tx) => tx.query(`insert into public.asset_owners values ($1, $2, $3, 10000)`, [asset_id, H.id, H.members[1]])), /permission/);
    await expectError(add(H.members[0], H, [{ user_id: other.members[0], share_bp: 10000 }]), /active residents/);
  });
});
