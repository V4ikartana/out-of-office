/**
 * Slice 10 part 2: confirmed money, meal and staff drafts run through the manual-form functions
 * (D-030). Payloads come from the same domain builders the gateway uses. Demo fixtures only (D-015).
 */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import {
  AI_CONSENT_VERSION,
  draftExpense,
  draftMealChoice,
  draftServiceAbsence,
  draftSettlement,
} from "@/domain/ai";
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

const one = <T>(r: { ok: true; payload: T } | { ok: false; message: string }): T => {
  if (!r.ok) throw new Error(r.message);
  return r.payload;
};

describe("Intern household drafts (D-030)", () => {
  it("posts a confirmed expense once, through post_expense, marked as AI-confirmed", async () => {
    const { H, t, roster, me } = await ready("AiExpense");
    const id = randomUUID();
    const payload = one(
      draftExpense(
        { description: "Wi-Fi bill", category: "wifi", date: today, totalPaise: 90000, split: { method: "equal", people: ["everyone"] } },
        { meId: me, roster, today, expenseId: id },
      ),
    );
    const { first, again } = await confirm(me, H, t, "draft_expense", payload);
    expect(first).toEqual({ status: "executed", entity_id: id, error: null });
    expect(again.entity_id).toBe(id);
    const seen = await as(db, H.members[2], (tx) =>
      tx.query<{ total_paise: string }>(`select total_paise from public.expenses where id = $1`, [id]),
    );
    expect(seen.rows.map((r) => Number(r.total_paise))).toEqual([90000]);
    const audit = await as(db, me, (tx) =>
      tx.query<{ via: string }>(`select via from public.audit_events where entity_id = $1 and action = 'expense.posted'`, [id]),
    );
    expect(audit.rows).toEqual([{ via: "ai_confirmed" }]);
  });

  it("records a payment from the confirmer only, waiting for the recipient", async () => {
    const { H, t, roster, me } = await ready("AiSettle");
    const payload = one(
      draftSettlement({ to: "Demo Resident B", amountPaise: 50000, method: "upi" }, { meId: me, roster, plan: [], settlementId: randomUUID() }),
    );
    const { first } = await confirm(me, H, t, "draft_settlement", payload);
    expect(first.status).toBe("executed");
    const s = await as(db, H.members[1], (tx) =>
      tx.query(`select from_user, to_user, amount_paise::int amount, status from public.settlements where id = $1`, [first.entity_id]),
    );
    expect(s.rows).toEqual([{ from_user: me, to_user: H.members[1], amount: 50000, status: "recorded" }]);
  });

  it("marks only the confirmer's own meal", async () => {
    const { H, t, me } = await ready("AiMeal");
    const date = addDays(today, 1);
    const payload = one(draftMealChoice({ date, meal: "dinner", state: "out" }, { now: new Date(), today }));
    const { first } = await confirm(me, H, t, "draft_meal_choice", payload);
    expect(first.status).toBe("executed");
    const rows = await as(db, me, (tx) =>
      tx.query(`select user_id, state from public.meal_participation where household_id = $1 and slot_date = $2`, [H.id, date]),
    );
    expect(rows.rows).toEqual([{ user_id: me, state: "out" }]);
  });

  it("reports a staff absence with no reason or note", async () => {
    const { H, t, me } = await ready("AiAbsence");
    const providerId = await as(
      db,
      H.members[1],
      async (tx) =>
        (
          await tx.query<{ id: string }>(
            `select public.save_service_provider($1, null, 'Demo Cook', 'cook', null, false, 'monthly', null) id`,
            [H.id],
          )
        ).rows[0].id,
    );
    const payload = one(
      draftServiceAbsence(
        { who: "cook", from: addDays(today, 1) },
        { today, providers: [{ id: providerId, displayName: "Demo Cook", role: "cook", status: "active" }], otherNames: [] },
      ),
    );
    const { first } = await confirm(me, H, t, "draft_service_absence", payload);
    expect(first.status).toBe("executed");
    const a = await as(db, me, (tx) =>
      tx.query(`select reason, replacement_note, reported_by from public.service_absences where id = $1`, [first.entity_id]),
    );
    expect(a.rows).toEqual([{ reason: null, replacement_note: null, reported_by: me }]);
  });

  it("fails cleanly, writing nothing, when a hand-made payload breaks the manual rules", async () => {
    const { H, t, me } = await ready("AiTamper");
    const other = await seedHousehold(db, "AiTamperOther");
    // A payment to yourself, and a payment to someone outside the household.
    for (const to of [me, other.members[0]]) {
      const { first } = await confirm(me, H, t, "draft_settlement", { id: randomUUID(), to, amount: 100, method: "cash", reference: null });
      expect(first.status).toBe("failed");
    }
    const n = await as(db, me, (tx) => tx.query(`select count(*)::int n from public.settlements where household_id = $1`, [H.id]));
    expect(n.rows[0]).toEqual({ n: 0 });
    // An unknown tool is still refused at draft time.
    await expectError(
      as(db, me, (tx) =>
        tx.query(`select * from public.create_action_proposal($1, $2, 'post_expense', '{}'::jsonb, '{}'::jsonb, $3)`, [H.id, t, V]),
      ),
      /tool/,
    );
  });
});
