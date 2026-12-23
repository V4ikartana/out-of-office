/**
 * D-076: the Intern's last seven drafts run through the manual-screen functions, and leftovers.
 * Payloads come from the same domain builders the gateway uses. Demo fixtures only (D-015).
 */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import {
  AI_CONSENT_VERSION,
  draftGuestCancel,
  draftGuestUpdate,
  draftIssue,
  draftMoviePoll,
  draftPoll,
  draftPurchase,
  draftWatchlistItem,
  type MyNotice,
} from "@/domain/ai";
import { addDays, istToday } from "@/lib/dates";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});

const V = AI_CONSENT_VERSION;
const today = istToday(new Date());
const tomorrow = addDays(today, 1);

async function ready(label: string) {
  const H = await seedHousehold(db, label);
  for (const m of H.members)
    await as(db, m, (tx) => tx.query(`select public.set_ai_consent($1, true, $2)`, [H.id, V]));
  const t = await as(
    db,
    H.members[0],
    async (tx) =>
      (
        await tx.query<{ id: string }>(
          `insert into public.ai_threads (household_id, user_id) values ($1, $2) returning id`,
          [H.id, H.members[0]],
        )
      ).rows[0].id,
  );
  const roster = H.members.map((userId, i) => ({ userId, displayName: `Demo Resident ${"ABC"[i]}` }));
  return { H, t, roster, me: H.members[0] };
}

async function confirm(u: string, H: Household, t: string, tool: string, payload: object) {
  return as(db, u, async (tx) => {
    const d = (
      await tx.query<{ id: string; payload_hash: string }>(
        `select * from public.create_action_proposal($1, $2, $3, $4::jsonb, $5::jsonb, $6)`,
        [H.id, t, tool, JSON.stringify(payload), JSON.stringify({ title: "Preview", lines: [], notifies: [] }), V],
      )
    ).rows[0];
    const run = async () =>
      (
        await tx.query<{ status: string; entity_id: string | null; error: string | null }>(
          `select * from public.execute_action_proposal($1, $2)`,
          [d.id, d.payload_hash],
        )
      ).rows[0];
    return { first: await run(), again: await run() };
  });
}

const one = <T,>(r: { ok: true; payload: T } | { ok: false; message: string }): T => {
  if (!r.ok) throw new Error(r.message);
  return r.payload;
};

const q = async <T,>(u: string, sql: string, params: unknown[] = []) =>
  as(db, u, async (tx) => (await tx.query<T & Record<string, unknown>>(sql, params)).rows);

async function addItem(u: string, H: Household, name: string, priv = false) {
  return (
    await q<{ id: string }>(u, `select public.add_grocery_item($1, $2, 1, 'pcs', 'other', null, $3, null) as id`, [H.id, name, priv])
  )[0].id;
}

async function notices(u: string, H: Household): Promise<MyNotice[]> {
  const rows = await q<{ id: string; host_id: string; arrival_at: Date; departure_at: Date | null; guest_count: number; description: string | null; status: string; version: number }>(
    u,
    `select id, host_id, arrival_at, departure_at, guest_count, description, status, version from public.guest_notices where household_id = $1`,
    [H.id],
  );
  return rows.map((r) => ({
    id: r.id,
    hostId: r.host_id,
    arrivalAt: new Date(r.arrival_at).toISOString(),
    departureAt: r.departure_at ? new Date(r.departure_at).toISOString() : null,
    guestCount: r.guest_count,
    description: r.description,
    status: r.status,
    version: r.version,
  }));
}

describe("Intern drafts, D-076", () => {
  it("records a purchase and its expense once, linking every item", async () => {
    const { H, t, roster, me } = await ready("AiBuy");
    const milk = await addItem(me, H, "Milk");
    const eggs = await addItem(me, H, "Eggs");
    const list = [milk, eggs].map((id, i) => ({ id, name: ["Milk", "Eggs"][i], quantity: "1", unit: "pcs", status: "needed", private: false }));
    const expenseId = randomUUID();
    const payload = one(
      draftPurchase({ itemIds: [milk, eggs], expense: { totalPaise: 18000, people: ["everyone"] } }, { list, meId: me, roster, today, expenseId }),
    );
    const { first, again } = await confirm(me, H, t, "draft_purchase", payload);
    expect(first).toEqual({ status: "executed", entity_id: expenseId, error: null });
    expect(again.entity_id).toBe(expenseId);
    const items = await q<{ status: string; expense_id: string; purchaser_id: string }>(
      me,
      `select status, expense_id, purchaser_id from public.grocery_items where id = any($1::uuid[])`,
      [[milk, eggs]],
    );
    expect(items.every((i) => i.status === "bought" && i.expense_id === expenseId && i.purchaser_id === me)).toBe(true);
    const n = await q<{ n: number }>(me, `select count(*)::int as n from public.expenses where household_id = $1`, [H.id]);
    expect(n[0].n).toBe(1);
  });

  it("refuses a purchase draft when an item was bought in the meantime", async () => {
    const { H, t, roster, me } = await ready("AiBuyStale");
    const bread = await addItem(me, H, "Bread");
    const payload = one(
      draftPurchase({ itemIds: [bread] }, { list: [{ id: bread, name: "Bread", quantity: "1", unit: "pcs", status: "needed", private: false }], meId: me, roster, today, expenseId: randomUUID() }),
    );
    await q(H.members[1], `select public.move_grocery_item($1, 'bought')`, [bread]);
    const { first } = await confirm(me, H, t, "draft_purchase", payload);
    expect(first.status).toBe("failed");
    expect(first.error).toMatch(/already bought/);
  });

  it("updates and cancels only the host's own guest notice, refusing a stale draft", async () => {
    const { H, t, me } = await ready("AiGuest");
    const arrival = new Date(`${tomorrow}T18:00:00+05:30`).toISOString();
    await q(me, `select public.save_guest_notice($1, null, $2, null, 2, null, null)`, [H.id, arrival]);
    const now = new Date();
    const ctx = async () => ({ meId: me, now, notices: await notices(me, H), otherNames: ["Demo Resident B", "Demo Resident C"] });

    const update = one(draftGuestUpdate({ noticeDate: tomorrow, changes: { guestCount: 4 } }, await ctx()));
    const { first } = await confirm(me, H, t, "draft_guest_update", update);
    expect(first.status).toBe("executed");
    const [g] = await notices(me, H);
    expect(g.guestCount).toBe(4);
    expect(g.version).toBe(2);

    // The same draft again (version 1) is refused: the notice changed since.
    const stale = await confirm(me, H, t, "draft_guest_update", { ...update, count: 5 });
    expect(stale.first.error).toMatch(/changed since this draft/);

    // Another resident can't even get a draft for it.
    const other = draftGuestCancel({ noticeDate: tomorrow }, { ...(await ctx()), meId: H.members[1] });
    expect(other.ok).toBe(false);
    // And a hand-made payload for it fails at the database.
    const t2 = await as(db, H.members[1], async (tx) => {
      await tx.query(`select public.set_ai_consent($1, true, $2)`, [H.id, V]);
      return (await tx.query<{ id: string }>(`insert into public.ai_threads (household_id, user_id) values ($1, $2) returning id`, [H.id, H.members[1]])).rows[0].id;
    });
    const forged = await confirm(H.members[1], H, t2, "draft_guest_cancel", { id: g.id, version: 2 });
    expect(forged.first.error).toMatch(/only the host/);

    const cancel = one(draftGuestCancel({ noticeDate: tomorrow }, await ctx()));
    const done = await confirm(me, H, t, "draft_guest_cancel", cancel);
    expect(done.first.status).toBe("executed");
    expect((await notices(me, H))[0].status).toBe("cancelled");
  });

  it("reports a repair, volunteering only the requester", async () => {
    const { H, t, me } = await ready("AiIssue");
    const payload = one(draftIssue({ title: "Kitchen tap leaking", category: "plumbing", severity: "high", volunteer: true }, { otherNames: [] }));
    const { first } = await confirm(me, H, t, "draft_issue", payload);
    expect(first.status).toBe("executed");
    const [r] = await q<{ severity: string; volunteer_id: string; reported_by: string }>(
      me,
      `select severity, volunteer_id, reported_by from public.repair_issues where id = $1`,
      [first.entity_id],
    );
    expect(r).toEqual({ severity: "high", volunteer_id: me, reported_by: me });
  });

  it("starts a poll that approves nothing, and a movie-night vote from the watchlist", async () => {
    const { H, t, me } = await ready("AiPoll");
    const now = new Date();
    const poll = one(draftPoll({ question: "Buy a water purifier?", deadlineDate: addDays(today, 3), commitmentPaise: 800000 }, { now, otherNames: [] }));
    const p = await confirm(me, H, t, "draft_poll", poll);
    expect(p.first.status).toBe("executed");
    const [row] = await q<{ type: string; options: string[] }>(me, `select type, options from public.polls where id = $1`, [p.first.entity_id]);
    expect(row).toEqual({ type: "yes_no_abstain", options: ["Yes", "No", "Abstain"] });
    const proposals = await q<{ n: number }>(me, `select count(*)::int as n from public.proposals where household_id = $1`, [H.id]);
    expect(proposals[0].n).toBe(0);

    const ids: string[] = [];
    for (const title of ["Demo Film One", "Demo Film Two"]) {
      const w = one(draftWatchlistItem({ title, year: 2001, genres: ["comedy"] }, { thisYear: 2026, films: [] }));
      const r = await confirm(me, H, t, "draft_watchlist_item", w);
      expect(r.first.status).toBe("executed");
      ids.push(r.first.entity_id!);
    }
    const films = ids.map((id, i) => ({ id, title: `Demo Film ${["One", "Two"][i]}`, year: 2001, status: "suggested" as const }));
    const mp = one(draftMoviePoll({ filmIds: ids, nightDate: addDays(today, 4), nightTime: "21:00" }, { now, films, otherNames: [] }));
    const m = await confirm(me, H, t, "draft_movie_poll", mp);
    expect(m.first.status).toBe("executed");
    const [mrow] = await q<{ options: string[]; movie_ids: string[] }>(me, `select options, movie_ids from public.polls where id = $1`, [m.first.entity_id]);
    expect(mrow.options).toEqual(["Demo Film One", "Demo Film Two"]);
    expect(mrow.movie_ids).toEqual(ids);
  });
});

describe("Multi-step replies, D-077 (FSD-AI-04-AC1)", () => {
  it("confirming one draft from a reply leaves the others waiting", async () => {
    const { H, t, me } = await ready("AiFlow");
    const ids = await as(db, me, async (tx) => {
      const make = async (tool: string, payload: object) =>
        (
          await tx.query<{ id: string; payload_hash: string }>(
            `select * from public.create_action_proposal($1, $2, $3, $4::jsonb, $5::jsonb, $6)`,
            [H.id, t, tool, JSON.stringify(payload), JSON.stringify({ title: "Preview", lines: [], notifies: [] }), V],
          )
        ).rows[0];
      const a = await make("draft_watchlist_item", { title: "Demo Film Flow", year: null, genres: [], where: null });
      const b = await make("draft_meal_plan", { entries: [{ date: tomorrow, meal: "dinner", dish: "Demo pulao", basis: "", notes: "" }] });
      await tx.query(`select * from public.execute_action_proposal($1, $2)`, [a.id, a.payload_hash]);
      return [a.id, b.id];
    });
    const rows = await q<{ id: string; status: string }>(me, `select id, status from public.action_proposals where id = any($1::uuid[])`, [ids]);
    expect(Object.fromEntries(rows.map((r) => [r.id, r.status]))).toEqual({ [ids[0]]: "executed", [ids[1]]: "pending" });
  });
});

describe("Leftovers, D-076", () => {
  it("logs, takes portions until gone, and clears", async () => {
    const H = await seedHousehold(db, "Leftover");
    const [a, b] = H.members;
    const id = (await q<{ id: string }>(a, `select public.add_leftover($1, 'Dal makhani', 2, $2, 'dinner', null, 'Top shelf') as id`, [H.id, today]))[0].id;
    const [row] = await q<{ use_by: string; portions: number }>(b, `select use_by::text, portions from public.meal_leftovers where id = $1`, [id]);
    expect(row).toEqual({ use_by: tomorrow, portions: 2 });
    expect((await q<{ n: number }>(b, `select public.take_leftover($1, 1) as n`, [id]))[0].n).toBe(1);
    expect((await q<{ n: number }>(b, `select public.take_leftover($1, 1) as n`, [id]))[0].n).toBe(0);
    const [gone] = await q<{ gone: boolean }>(a, `select gone_at is not null as gone from public.meal_leftovers where id = $1`, [id]);
    expect(gone.gone).toBe(true);
    await expectError(q(a, `select public.take_leftover($1, 1)`, [id]), /already finished/);

    const id2 = (await q<{ id: string }>(a, `select public.add_leftover($1, 'Rice', 1, $2, null, null, null) as id`, [H.id, today]))[0].id;
    await q(b, `select public.clear_leftover($1)`, [id2]);
    await q(b, `select public.clear_leftover($1)`, [id2]); // twice is harmless
  });

  it("refuses bad dates and portions, and stays inside the household", async () => {
    const H = await seedHousehold(db, "LeftoverRules");
    const other = await seedHousehold(db, "LeftoverOther");
    const a = H.members[0];
    await expectError(q(a, `select public.add_leftover($1, 'Old curry', 2, $2, null, null, null)`, [H.id, addDays(today, -4)]), /last 3 days/);
    await expectError(q(a, `select public.add_leftover($1, 'Curry', 2, $2, null, $3, null)`, [H.id, today, addDays(today, 6)]), /within 5 days/);
    await expectError(q(a, `select public.add_leftover($1, 'Curry', 0, $2, null, null, null)`, [H.id, today]), /1 to 30/);
    const id = (await q<{ id: string }>(a, `select public.add_leftover($1, 'Curry', 2, $2, null, null, null) as id`, [H.id, today]))[0].id;
    const outsider = other.members[0];
    expect(await q(outsider, `select id from public.meal_leftovers where id = $1`, [id])).toEqual([]);
    await expectError(q(outsider, `select public.take_leftover($1, 1)`, [id]), /not found/);
    await expectError(q(outsider, `select public.add_leftover($1, 'Curry', 2, $2, null, null, null)`, [H.id, today]), /member|not found|denied/i);
    await expectError(q(a, `insert into public.meal_leftovers (household_id, dish, portions, cooked_on, use_by, added_by) values ($1, 'x', 1, $2, $2, $3)`, [H.id, today, a]), /permission denied/);
  });
});
