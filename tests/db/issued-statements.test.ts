/** Issued statements (D-061, migration 0039). Demo fixtures only. */
import { beforeAll, describe, expect, it } from "vitest";
import { as, createDb, expectError, seedHousehold, type Db } from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});
const hash = (c: string) => c.repeat(64);
const lastMonth = () => {
  const d = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

describe("issued statements (D-061)", () => {
  it("are stored once, readable by the household, and close the month", async () => {
    const H = await seedHousehold(db, "Stmt");
    const [a, b] = H.members;
    const m = lastMonth();
    const issue = (by: string, h: string) =>
      as(db, by, async (tx) => (await tx.query<{ h: string }>(`select public.issue_statement($1, $2::date, $3::jsonb, $4) h`, [H.id, `${m}-01`, JSON.stringify({ v: 1, month: m }), h])).rows[0].h);
    expect(await issue(a, hash("a"))).toBe(hash("a"));
    expect(await issue(b, hash("b"))).toBe(hash("a")); // never replaced
    const seen = await as(db, b, (tx) => tx.query(`select hash from public.statement_snapshots where household_id = $1`, [H.id]));
    expect(seen.rows).toEqual([{ hash: hash("a") }]);
    const closed = await as(db, b, (tx) => tx.query(`select closed_at is not null c from public.ledger_periods where household_id = $1 and period = $2::date`, [H.id, `${m}-01`]));
    expect(closed.rows).toEqual([{ c: true }]);
  });

  it("refuses this month, a mismatched body, other households and direct writes", async () => {
    const H = await seedHousehold(db, "StmtGuard");
    const other = await seedHousehold(db, "StmtOther");
    const [a] = H.members;
    const now = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
    const call = (by: string, period: string, month: string) =>
      as(db, by, (tx) => tx.query(`select public.issue_statement($1, $2::date, $3::jsonb, $4)`, [H.id, `${period}-01`, JSON.stringify({ month }), hash("c")]));
    await expectError(call(a, now, now), /once it is over/);
    await expectError(call(a, lastMonth(), "2001-01"), /different month/);
    await expectError(call(other.members[0], lastMonth(), lastMonth()), /not a member|42501/i);
    await expectError(as(db, a, (tx) => tx.query(`delete from public.statement_snapshots`)), /permission denied/);
  });
});
