/**
 * Slice 9: decisions and house rules (BR-GOV-02, FSD §4.2.3–4.2.4). Demo fixtures only (D-015).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { RULES_TEMPLATE } from "@/domain/governance";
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

const today = () =>
  new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

async function propose(
  by: string,
  H: Household,
  body = RULES_TEMPLATE,
  days = 3,
) {
  return as(
    db,
    by,
    async (tx) =>
      (
        await tx.query<{ id: string }>(
          `select public.propose_house_rules($1, $2::jsonb, null, now() + ($3 || ' days')::interval) id`,
          [
            H.id,
            JSON.stringify({ body_md: body, effective_from: today() }),
            String(days),
          ],
        )
      ).rows[0].id,
  );
}
async function vote(by: string, pid: string, response: "approve" | "reject") {
  const h = (
    await db.query<{ h: string }>(
      `select payload_hash h from public.proposals where id = $1`,
      [pid],
    )
  ).rows[0].h;
  return as(db, by, (tx) =>
    tx.query(`select public.respond_to_proposal($1, $2, $3, $4)`, [
      pid,
      response,
      h,
      response === "reject" ? "Not yet" : null,
    ]),
  );
}
const versions = async (H: Household) =>
  (
    await db.query<{ version: number }>(
      `select version from public.house_rules where household_id = $1 order by version`,
      [H.id],
    )
  ).rows.map((r) => r.version);
const status = async (pid: string) =>
  (
    await db.query<{ s: string }>(
      `select status::text s from public.proposals where id = $1`,
      [pid],
    )
  ).rows[0].s;

describe("house rules (FSD-GOV-02)", () => {
  it("enact a version only once every resident approves, as the stored payload (AC5)", async () => {
    const H = await seedHousehold(db, "RulesEnact");
    const [a, b, c] = H.members;
    const pid = await propose(a, H);
    await vote(b, pid, "approve");
    expect(await versions(H)).toEqual([]); // silence is not consent
    await vote(c, pid, "approve");
    expect(await versions(H)).toEqual([1]);
    const row = (
      await db.query<{ body_md: string; proposal_id: string }>(
        `select body_md, proposal_id from public.house_rules where household_id = $1`,
        [H.id],
      )
    ).rows[0];
    expect(row).toEqual({ body_md: RULES_TEMPLATE.trim(), proposal_id: pid });
    expect(await status(pid)).toBe("approved");
  });

  it("can't be changed any other way (AC5)", async () => {
    const H = await seedHousehold(db, "RulesNoBypass");
    const [a] = H.members;
    await expectError(
      as(db, a, (tx) =>
        tx.query(
          `insert into public.house_rules (household_id, version, body_md, effective_from) values ($1, 1, 'x', current_date)`,
          [H.id],
        ),
      ),
      /permission denied/,
    );
    await expectError(
      as(db, a, (tx) =>
        tx.query(
          `select public.create_proposal($1, 'house_rules', 'Sneaky', null, '{}'::jsonb, now() + interval '1 day', array[$2::uuid])`,
          [H.id, a],
        ),
      ),
      /house rules page/,
    );
    await expectError(
      as(db, a, (tx) =>
        tx.query(`select public.apply_house_rules(gen_random_uuid())`),
      ),
      /permission denied/,
    );
  });

  it("one reject closes it (AC4); a missed deadline is not approval (AC3)", async () => {
    const H = await seedHousehold(db, "RulesReject");
    const [a, b, c] = H.members;
    const p1 = await propose(a, H);
    await vote(b, p1, "reject");
    expect(await status(p1)).toBe("rejected");
    const p2 = await propose(b, H);
    await vote(c, p2, "approve");
    await db.query(
      `update public.proposals set expires_at = now() - interval '1 minute' where id = $1`,
      [p2],
    );
    await as(db, a, (tx) =>
      tx.query(`select public.expire_due_proposals($1)`, [H.id]),
    );
    expect(await status(p2)).toBe("expired");
    await expectError(vote(a, p2, "approve"), /expired|not open|deadline/);
    expect(await versions(H)).toEqual([]);
  });

  it("allows one open proposal at a time and numbers versions in order", async () => {
    const H = await seedHousehold(db, "RulesVersions");
    const [a, b, c] = H.members;
    const p1 = await propose(a, H);
    await expectError(
      propose(b, H, `${RULES_TEMPLATE}\nExtra line.`),
      /already an open/,
    );
    for (const m of [b, c]) await vote(m, p1, "approve");
    await expectError(propose(b, H), /already the current version/);
    const p2 = await propose(
      b,
      H,
      `${RULES_TEMPLATE}\n- Recycling goes out on Thursdays.`,
    );
    const payload = (
      await db.query<{ p: { version: number; previous_version: number } }>(
        `select payload p from public.proposals where id = $1`,
        [p2],
      )
    ).rows[0].p;
    expect([payload.version, payload.previous_version]).toEqual([2, 1]);
    for (const m of [a, c]) await vote(m, p2, "approve");
    expect(await versions(H)).toEqual([1, 2]);
    await expectError(propose(a, H, "too short"), /50 to 20000/);
    await expectError(
      propose(a, H, `${RULES_TEMPLATE}\nPAN ABCDE1234F`),
      /ID numbers/,
    );
  });

  it("each resident accepts each version as a separate consent (AC2)", async () => {
    const H = await seedHousehold(db, "RulesAccept");
    const [a, b, c] = H.members;
    await expectError(
      as(db, a, (tx) =>
        tx.query(`select public.accept_house_rules($1, 1)`, [H.id]),
      ),
      /newest version/,
    );
    const p1 = await propose(a, H);
    for (const m of [b, c]) await vote(m, p1, "approve");
    await expectError(
      as(db, a, (tx) =>
        tx.query(`select public.accept_house_rules($1, 2)`, [H.id]),
      ),
      /newest version/,
    );
    await as(db, a, (tx) =>
      tx.query(`select public.accept_house_rules($1, 1)`, [H.id]),
    );
    await as(db, a, (tx) =>
      tx.query(`select public.accept_house_rules($1, 1)`, [H.id]),
    ); // a second tap is harmless
    const rows = (
      await db.query<{ user_id: string; document_version: string }>(
        `select user_id, document_version from public.consent_records where household_id = $1 and kind = 'house_rules'`,
        [H.id],
      )
    ).rows;
    expect(rows).toEqual([{ user_id: a, document_version: "v1" }]); // nobody else is accepted for them
    // Others can see who has accepted the shared rules (governance consents are household-visible).
    const seen = await as(
      db,
      b,
      async (tx) =>
        (
          await tx.query(
            `select 1 from public.consent_records where household_id = $1 and kind = 'house_rules'`,
            [H.id],
          )
        ).rows,
    );
    expect(seen).toHaveLength(1);
  });

  it("links proposal notifications to the decision", async () => {
    const H = await seedHousehold(db, "RulesInbox");
    const [a, b] = H.members;
    const pid = await propose(a, H);
    const items = await as(
      db,
      b,
      async (tx) =>
        (
          await tx.query<{ deep_link: string }>(
            `select deep_link from public.notifications where event_type = 'proposal.created'`,
          )
        ).rows,
    );
    expect(items).toEqual([{ deep_link: `/household/decisions/${pid}` }]);
  });
});

describe("apply functions (migration 0013)", () => {
  it("refuse anything but an approved proposal, and the admin role can't call them", async () => {
    const H = await seedHousehold(db, "ApplyGuard");
    const pid = await propose(H.members[0], H);
    // Even the database owner can't apply an open proposal.
    await expectError(db.query(`select public.apply_house_rules($1)`, [pid]), /only an approved proposal/);
    await expectError(db.query(`select public.apply_staff_terms($1)`, [pid]), /only an approved proposal/);
    await expectError(db.query(`select public.activate_rent_allocation($1)`, [pid]), /missing|only an approved/);
    for (const fn of ["apply_house_rules(gen_random_uuid())", "apply_staff_terms(gen_random_uuid())", "activate_rent_allocation(gen_random_uuid())"]) {
      await expectError(
        db.transaction(async (tx) => {
          await tx.exec(`set local role service_role`);
          await tx.query(`select public.${fn}`);
        }),
        /permission denied/,
      );
    }
    expect(await versions(H)).toEqual([]);
  });
});
