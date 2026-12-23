/** Intern gaps (D-071, migration 0047): confirmed drafts, breaker and month usage. Demo fixtures only. */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { AI_CONSENT_VERSION, draftCashback, draftExpense, draftMealPlan, draftMealPreference } from "@/domain/ai";
import { addDays, istToday } from "@/lib/dates";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});
const V = AI_CONSENT_VERSION;
const today = istToday(new Date());

async function ready(label: string) {
  const H = await seedHousehold(db, label);
  for (const m of H.members) await as(db, m, (tx) => tx.query(`select public.set_ai_consent($1, true, $2)`, [H.id, V]));
  const t = await as(db, H.members[0], async (tx) =>
    (await tx.query<{ id: string }>(`insert into public.ai_threads (household_id, user_id) values ($1, $2) returning id`, [H.id, H.members[0]])).rows[0].id);
  const roster = H.members.map((userId, i) => ({ userId, displayName: `Demo Resident ${"ABC"[i]}` }));
  return { H, t, roster, me: H.members[0] };
}
async function confirm(u: string, H: Household, t: string, tool: string, payload: object) {
  return as(db, u, async (tx) => {
    const d = (await tx.query<{ id: string; payload_hash: string }>(
      `select * from public.create_action_proposal($1, $2, $3, $4::jsonb, $5::jsonb, $6)`,
      [H.id, t, tool, JSON.stringify(payload), JSON.stringify({ title: "Preview", lines: [], notifies: [] }), V],
    )).rows[0];
    return (await tx.query<{ status: string; entity_id: string | null; error: string | null }>(`select * from public.execute_action_proposal($1, $2)`, [d.id, d.payload_hash])).rows[0];
  });
}
const one = <T>(r: { ok: true; payload: T } | { ok: false; message: string }): T => {
  if (!r.ok) throw new Error(r.message);
  return r.payload;
};

describe("Intern gaps (D-071)", () => {
  it("posts a two-payer, item-split expense and notes expected cashback with no ledger change", async () => {
    const { H, t, roster, me } = await ready("AiGapsMoney");
    const id = randomUUID();
    const exp = one(draftExpense(
      { description: "Demo dinner", category: "food_delivery", date: today, totalPaise: 90000,
        payers: [{ who: "me", amountPaise: 50000 }, { who: "Demo Resident B", amountPaise: 40000 }],
        split: { method: "item", items: [{ name: "Pizza", amountPaise: 60000, people: ["everyone"] }, { name: "Beer", amountPaise: 30000, people: ["me", "Demo Resident C"] }] } },
      { meId: me, roster, today, expenseId: id },
    ));
    expect((await confirm(me, H, t, "draft_expense", exp)).status).toBe("executed");
    const payers = await db.query<{ amount_paise: string }>(`select user_id, amount_paise from public.expense_payers where expense_id = $1 order by amount_paise desc`, [id]);
    expect(payers.rows.map((r) => Number(r.amount_paise))).toEqual([50000, 40000]);

    const ledgerBefore = (await db.query<{ n: number }>(`select count(*)::int n from public.ledger_journals where household_id = $1`, [H.id])).rows[0].n;
    const cb = one(draftCashback({ expenseId: id, expectedPaise: 4500 }, { meId: me, expense: { id, title: "Demo dinner", totalPaise: 90000, status: "posted", payerIds: [me, H.members[1]] } }));
    const r = await confirm(me, H, t, "draft_cashback", cb);
    expect(r.status).toBe("executed");
    const reward = await db.query<{ recipient_id: string; expected_paise: number }>(`select recipient_id, expected_paise from public.cashback_rewards where id = $1`, [r.entity_id]);
    expect(reward.rows[0]).toMatchObject({ recipient_id: me, expected_paise: 4500 });
    expect((await db.query<{ n: number }>(`select count(*)::int n from public.ledger_journals where household_id = $1`, [H.id])).rows[0].n).toBe(ledgerBefore);
    // A non-payer's draft fails in the database too, even if a payload were forged.
    const forged = await confirm(H.members[2], H, (await as(db, H.members[2], async (tx) =>
      (await tx.query<{ id: string }>(`insert into public.ai_threads (household_id, user_id) values ($1, $2) returning id`, [H.id, H.members[2]])).rows[0].id)), "draft_cashback", cb);
    expect(forged.status).toBe("failed");
  });

  it("writes dishes into the plan, and refuses when a slot changed since the draft", async () => {
    const { H, t, me } = await ready("AiGapsMeals");
    const d1 = addDays(today, 1);
    const d2 = addDays(today, 2);
    await as(db, me, (tx) => tx.query(`select public.save_meal_slot($1, $2, 'dinner', 'Demo rajma', 'Less oil', 1)`, [H.id, d1]));
    const plan = one(draftMealPlan(
      { entries: [{ date: d1, meal: "dinner", dish: "Demo paneer" }, { date: d2, meal: "lunch", dish: "Demo dal" }] },
      { today, current: [{ date: d1, meal: "dinner", dish: "Demo rajma", cancelled: false }] },
    ));
    expect((await confirm(me, H, t, "draft_meal_plan", plan)).status).toBe("executed");
    const slots = await db.query(`select slot_date::text d, meal::text, dish, notes_for_cook, extra_servings from public.meal_slots where household_id = $1 order by slot_date`, [H.id]);
    expect(slots.rows).toEqual([
      { d: d1, meal: "dinner", dish: "Demo paneer", notes_for_cook: "Less oil", extra_servings: 1 }, // notes and extras kept
      { d: d2, meal: "lunch", dish: "Demo dal", notes_for_cook: null, extra_servings: 0 },
    ]);
    // Someone changed the dish after the draft was made: the stale draft fails and changes nothing.
    const stale = one(draftMealPlan({ entries: [{ date: d1, meal: "dinner", dish: "Demo biryani" }] }, { today, current: [{ date: d1, meal: "dinner", dish: "Demo paneer", cancelled: false }] }));
    await as(db, H.members[1], (tx) => tx.query(`select public.save_meal_slot($1, $2, 'dinner', 'Demo pulao', null, 0)`, [H.id, d1]));
    const r = await confirm(me, H, t, "draft_meal_plan", stale);
    expect(r).toMatchObject({ status: "failed", error: expect.stringMatching(/changed since/) });
    expect((await db.query<{ dish: string }>(`select dish from public.meal_slots where household_id = $1 and slot_date = $2`, [H.id, d1])).rows[0].dish).toBe("Demo pulao");
  });

  it("saves the requester's own food preferences, private to them", async () => {
    const { H, t, me } = await ready("AiGapsPrefs");
    const p = one(draftMealPreference({ dislikes: ["Karela"], allergies: ["Peanut"] }, { current: { diet: null, allergies: [], dislikes: [], shareWithHousehold: false, shareWithCookSheet: false } }));
    expect((await confirm(me, H, t, "draft_meal_preference", p)).status).toBe("executed");
    const mine = await as(db, me, async (tx) => (await tx.query(`select allergies, dislikes, share_with_household from public.food_preferences where household_id = $1`, [H.id])).rows);
    expect(mine).toEqual([{ allergies: ["peanut"], dislikes: ["karela"], share_with_household: false }]);
    const theirs = await as(db, H.members[1], async (tx) => (await tx.query(`select 1 from public.food_preferences where household_id = $1`, [H.id])).rows);
    expect(theirs).toEqual([]);
  });

  it("pauses after three failures in five minutes, resets on success, and reports month usage", async () => {
    const H = await seedHousehold(db, "AiBreaker");
    const [a, b] = H.members;
    const note = (by: string, ok: boolean) => as(db, by, async (tx) => (await tx.query<{ t: string | null }>(`select public.ai_breaker_note($1, $2) t`, [H.id, ok])).rows[0].t);
    const state = (by: string) => as(db, by, async (tx) => (await tx.query<{ t: string | null }>(`select public.ai_breaker_state($1) t`, [H.id])).rows[0].t);
    expect(await note(a, false)).toBeNull();
    expect(await note(a, true)).toBeNull(); // success resets
    expect(await note(a, false)).toBeNull();
    expect(await note(b, false)).toBeNull();
    expect(await note(a, false)).not.toBeNull(); // third in a row opens it
    expect(await state(b)).not.toBeNull();
    await expectError(as(db, (await seedHousehold(db, "AiBreakerOther")).members[0], (tx) => tx.query(`select public.ai_breaker_state($1)`, [H.id])), /member|42501/);
    await expectError(as(db, a, (tx) => tx.query(`select * from public.ai_breaker`)), /permission|denied/);

    await as(db, a, (tx) => tx.query(`select public.add_ai_tokens($1, 1000, 200)`, [H.id]));
    await as(db, b, (tx) => tx.query(`select public.add_ai_tokens($1, 500, 100)`, [H.id]));
    const u = await as(db, a, async (tx) => (await tx.query<{ input_tokens: string; output_tokens: string }>(`select * from public.ai_month_usage($1)`, [H.id])).rows[0]);
    expect([Number(u.input_tokens), Number(u.output_tokens)]).toEqual([1500, 300]);
  });
});
