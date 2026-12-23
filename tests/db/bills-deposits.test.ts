/**
 * Recurring bills, deposits and the monthly digest (FSD §6.2, migration 0023). Demo fixtures only (D-015).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { buildExpenseDraft, expenseRpcPayload, type ExpenseFormInput } from "@/domain/finance";
import { istToday } from "@/lib/dates";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
const today = istToday(new Date());
const month = `${today.slice(0, 7)}-01`;
const deadline = () => new Date(Date.now() + 3 * 86_400_000).toISOString();
beforeAll(async () => {
  db = await createDb();
});

const saveBill = (by: string, H: Household, people: string[], template: string | null = null, name = "Wi-Fi") =>
  as(db, by, async (tx) =>
    (await tx.query<{ r: { id: string; proposal_id: string | null } }>(
      `select public.save_bill_template($1, $2, $3, 'wifi', 117900, 'monthly', 28, $4, null, $5::uuid[], 3, $6) r`,
      [H.id, template, name, month, people, deadline()])).rows[0].r);
const refresh = (by: string, H: Household) => as(db, by, (tx) => tx.query(`select public.refresh_bills($1)`, [H.id]));
const instances = (by: string, H: Household) =>
  as(db, by, async (tx) =>
    (await tx.query<{ id: string; status: string; due_date: string }>(
      `select id, status, due_date::text from public.bill_instances where household_id = $1 order by due_date`, [H.id])).rows);
const vote = (by: string, proposal: string) =>
  as(db, by, async (tx) => {
    const h = (await tx.query<{ h: string }>(`select payload_hash h from public.proposals where id = $1`, [proposal])).rows[0].h;
    return (await tx.query<{ s: string }>(`select public.respond_to_proposal($1, 'approve', $2, null) s`, [proposal, h])).rows[0].s;
  });
function payload(H: Household, people: string[], amount = "1179") {
  const input: ExpenseFormInput = {
    id: crypto.randomUUID(), title: "Wi-Fi", category: "wifi", expenseDate: today, amount, payerId: H.members[0],
    multiPayer: false, payerAmounts: {}, method: "equal", participants: people, values: {}, items: [], notes: "",
  };
  const r = buildExpenseDraft(input, { memberIds: H.members, today });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.draft;
}

describe("recurring bills (FSD §6.2)", () => {
  it("is active at once when everyone shares it, and makes this and next month's due dates once", async () => {
    const H = await seedHousehold(db, "BillsAll");
    const r = await saveBill(H.members[0], H, H.members);
    expect(r.proposal_id).toBeNull();
    await refresh(H.members[1], H);
    await refresh(H.members[2], H);
    const rows = await instances(H.members[2], H);
    expect(rows.map((i) => i.due_date)).toEqual([`${today.slice(0, 7)}-28`, expect.stringMatching(/-28$/)]);
  });

  it("needs everyone's approval when only some share it (G-PERM-5)", async () => {
    const H = await seedHousehold(db, "BillsSome");
    const [a, b, c] = H.members;
    const r = await saveBill(a, H, [a, b]);
    expect(r.proposal_id).not.toBeNull();
    await refresh(a, H);
    expect(await instances(a, H)).toEqual([]);
    expect(await vote(b, r.proposal_id!)).toBe("open");
    expect(await vote(c, r.proposal_id!)).toBe("approved");
    const status = await db.query<{ status: string }>(`select status from public.bill_templates where id = $1`, [r.id]);
    expect(status.rows[0].status).toBe("active");
    // Changing who shares an active bill is a proposal too; other fields change at once.
    const change = await saveBill(c, H, [a, b, c], r.id, "Broadband");
    expect(change.proposal_id).not.toBeNull();
    const t = await db.query<{ name: string; participants: string[] }>(`select name, participants from public.bill_templates where id = $1`, [r.id]);
    expect(t.rows[0].name).toBe("Broadband");
    expect(t.rows[0].participants).toHaveLength(2);
    await expectError(
      as(db, a, (tx) => tx.query(`select public.create_proposal($1, 'recurring_split', 'x', null, '{}'::jsonb, now() + interval '1 day')`, [H.id])),
      /bills page/,
    );
  });

  it("pays a bill with an expense split between exactly the agreed people; reversing reopens it", async () => {
    const H = await seedHousehold(db, "BillsPay");
    await saveBill(H.members[0], H, H.members);
    await refresh(H.members[0], H);
    const [first] = await instances(H.members[0], H);
    const wrong = payload(H, [H.members[0], H.members[1]]);
    await expectError(
      as(db, H.members[0], (tx) => tx.query(`select public.post_bill_expense($1, $2::jsonb, $3, $4)`,
        [H.id, JSON.stringify(expenseRpcPayload(wrong)), `expense:${wrong.id}`, first.id])),
      /agreed/,
    );
    const right = payload(H, H.members);
    const x = await as(db, H.members[0], async (tx) =>
      (await tx.query<{ x: string }>(`select public.post_bill_expense($1, $2::jsonb, $3, $4) x`,
        [H.id, JSON.stringify(expenseRpcPayload(right)), `expense:${right.id}`, first.id])).rows[0].x);
    expect((await instances(H.members[1], H))[0].status).toBe("paid");
    await as(db, H.members[1], (tx) => tx.query(`select public.reverse_expense($1, 'Wrong amount', 'reverse:demo')`, [x]));
    expect((await instances(H.members[1], H))[0].status).toBe("open");
    await expectError(as(db, H.members[2], (tx) => tx.query(`select public.skip_bill($1, '')`, [first.id])), /why/);
    await as(db, H.members[2], (tx) => tx.query(`select public.skip_bill($1, 'Provider waived it')`, [first.id]));
    expect((await instances(H.members[1], H))[0].status).toBe("skipped");
  });
});

describe("deposits and the digest", () => {
  it("keeps an append-only deposit ledger that only the household sees", async () => {
    const H = await seedHousehold(db, "Deposits");
    const other = await seedHousehold(db, "DepositsOther");
    const e = await as(db, H.members[0], async (tx) =>
      (await tx.query<{ id: string }>(`select public.record_deposit_entry($1, $2, 'contribution', 5000000, $3, null) id`, [H.id, H.members[1], today])).rows[0].id);
    await as(db, H.members[2], (tx) => tx.query(`select public.reverse_deposit_entry($1, 'Typed the wrong person')`, [e]));
    await expectError(as(db, H.members[2], (tx) => tx.query(`select public.reverse_deposit_entry($1, 'again')`, [e])), /already/);
    await expectError(
      as(db, H.members[0], (tx) => tx.query(`select public.record_deposit_entry($1, $2, 'refund', 100, $3, null)`, [H.id, other.members[0], today])),
      /household/,
    );
    const seen = await as(db, other.members[0], (tx) => tx.query(`select count(*)::int n from public.deposit_entries where household_id = $1`, [H.id]));
    expect(seen.rows[0]).toEqual({ n: 0 });
    await expectError(as(db, H.members[0], (tx) => tx.query(`delete from public.deposit_entries where id = $1`, [e])), /permission/);
  });

  it("sums the month for the household without per-person figures", async () => {
    const H = await seedHousehold(db, "Digest");
    const d = payload(H, H.members, "300");
    await as(db, H.members[0], (tx) => tx.query(`select public.post_expense($1, $2::jsonb, $3)`, [H.id, JSON.stringify(expenseRpcPayload(d)), `expense:${d.id}`]));
    const r = await as(db, H.members[1], async (tx) =>
      (await tx.query<{ r: Record<string, unknown> }>(`select public.monthly_digest($1, $2) r`, [H.id, month])).rows[0].r);
    expect(r).toMatchObject({ spent_paise: 30000, expense_count: 1, by_category: [{ category: "wifi", paise: 30000 }], open_proposals: 0 });
    expect(JSON.stringify(r)).not.toContain(H.members[0]);
    const other = await seedHousehold(db, "DigestOther");
    await expectError(as(db, other.members[0], (tx) => tx.query(`select public.monthly_digest($1, $2)`, [H.id, month])), /member/);
  });
});
