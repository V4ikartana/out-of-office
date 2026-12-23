/** "Pay with UPI" (D-058, migration 0036). Demo fixtures only. */
import { beforeAll, describe, expect, it } from "vitest";
import { as, createDb, expectError, seedHousehold, type Db } from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});

describe("UPI ID (D-058)", () => {
  it("is set by its owner only and visible to their household, not to others", async () => {
    const H = await seedHousehold(db, "UpiSee");
    const other = await seedHousehold(db, "UpiOther");
    const [a, b] = H.members;
    await as(db, a, (tx) => tx.query(`select public.set_my_upi_id(' Demo.Resident@okdemo ')`));
    const seen = await as(db, b, (tx) => tx.query(`select upi_id from public.profiles where id = $1`, [a]));
    expect(seen.rows).toEqual([{ upi_id: "demo.resident@okdemo" }]);
    const stranger = await as(db, other.members[0], (tx) => tx.query(`select upi_id from public.profiles where id = $1`, [a]));
    expect(stranger.rows).toEqual([]);
    await expectError(as(db, b, (tx) => tx.query(`update public.profiles set upi_id = 'x@y' where id = $1`, [a])), /permission denied/);
    await as(db, a, (tx) => tx.query(`select public.set_my_upi_id('')`));
    const cleared = await as(db, b, (tx) => tx.query(`select upi_id from public.profiles where id = $1`, [a]));
    expect(cleared.rows).toEqual([{ upi_id: null }]);
  });

  it("refuses things that aren't UPI IDs", async () => {
    const H = await seedHousehold(db, "UpiBad");
    for (const bad of ["no-at-sign", "https://x.test/@pay", "a@b", "a b@okdemo"])
      await expectError(as(db, H.members[0], (tx) => tx.query(`select public.set_my_upi_id($1)`, [bad])), /check/);
  });
});
