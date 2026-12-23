/**
 * Slice 8 part 1: outbox → inbox (BR-COM-02) and guest notices (BR-GUEST-01). Demo fixtures only (D-015).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { isOvernight, visitEnd } from "@/domain/guests";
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

const inHours = (h: number) =>
  new Date(Date.now() + h * 3_600_000).toISOString();

async function inbox(userId: string) {
  return as(
    db,
    userId,
    async (tx) =>
      (
        await tx.query<{
          event_type: string;
          entity_id: string;
          deep_link: string;
          push_body: string;
          payload: Record<string, unknown>;
          read_at: string | null;
        }>(
          `select event_type, entity_id, deep_link, push_body, payload, read_at from public.notifications order by created_at, event_type`,
        )
      ).rows,
  );
}
async function post(
  by: string,
  H: Household,
  arrival = inHours(5),
  opts: {
    id?: string;
    departure?: string | null;
    count?: number;
    description?: string | null;
  } = {},
) {
  return as(
    db,
    by,
    async (tx) =>
      (
        await tx.query<{ id: string }>(
          `select public.save_guest_notice($1, $2, $3, $4, $5, null, $6) id`,
          [
            H.id,
            opts.id ?? null,
            arrival,
            opts.departure ?? null,
            opts.count ?? 2,
            opts.description ?? null,
          ],
        )
      ).rows[0].id,
  );
}

describe("guest notices (FSD §6.4)", () => {
  it("the database visit rules match the domain", async () => {
    const cases: [string, string | null][] = [
      ["2026-12-17T13:30:00.000Z", null],
      ["2026-12-17T13:30:00.000Z", "2026-12-17T22:29:00.000Z"],
      ["2026-12-17T13:30:00.000Z", "2026-12-17T22:31:00.000Z"],
      ["2026-12-17T20:00:00.000Z", "2026-12-18T23:00:00.000Z"], // arrives 01:30 IST on the 18th
    ];
    for (const [a, d] of cases) {
      const { rows } = await db.query<{ e: Date; o: boolean }>(
        `select public.guest_visit_end($1, $2) e, public.guest_overnight($1, $2) o`,
        [a, d],
      );
      expect(new Date(rows[0].e).toISOString()).toBe(visitEnd(a, d));
      expect(rows[0].o).toBe(isOvernight(a, d));
    }
  });

  it("notifies each of the other two residents and not the host (AC1)", async () => {
    const H = await seedHousehold(db, "GuestNotify");
    const [host, b, c] = H.members;
    const id = await post(host, H);
    expect(await inbox(host)).toEqual([]);
    for (const m of [b, c]) {
      const items = await inbox(m);
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({
        event_type: "guest.created",
        entity_id: id,
        deep_link: `/household/guests/${id}`,
        push_body: "New guest notice in OOO.",
      });
      expect(items[0].payload).toMatchObject({ guest_count: 2 });
    }
  });

  it("only the host updates or cancels; others can read (AC3); cancel notifies the others (AC2)", async () => {
    const H = await seedHousehold(db, "GuestHost");
    const [host, b, c] = H.members;
    const id = await post(host, H, inHours(5), {
      description: "No names needed",
    });
    await expectError(post(b, H, inHours(6), { id }), /only the host/);
    await expectError(
      as(db, b, (tx) =>
        tx.query(`select public.cancel_guest_notice($1)`, [id]),
      ),
      /only the host/,
    );
    await expectError(
      as(db, b, (tx) =>
        tx.query(
          `update public.guest_notices set guest_count = 5 where id = $1`,
          [id],
        ),
      ),
      /permission denied/,
    );
    const seen = await as(
      db,
      b,
      async (tx) =>
        (
          await tx.query<{ host_id: string; description: string }>(
            `select host_id, description from public.guest_notices where id = $1`,
            [id],
          )
        ).rows,
    );
    expect(seen).toEqual([{ host_id: host, description: "No names needed" }]);

    await post(host, H, inHours(6), { id, count: 3 });
    await as(db, host, (tx) =>
      tx.query(`select public.cancel_guest_notice($1)`, [id]),
    );
    await as(db, host, (tx) =>
      tx.query(`select public.cancel_guest_notice($1)`, [id]),
    ); // a second tap is harmless
    const row = (
      await db.query<{ status: string; version: number; n: number }>(
        `select status::text, version, (select count(*)::int from public.guest_notices where household_id = $2) n from public.guest_notices where id = $1`,
        [id, H.id],
      )
    ).rows[0];
    expect(row).toEqual({ status: "cancelled", version: 3, n: 1 }); // the same notice, not a new one
    for (const m of [b, c])
      expect((await inbox(m)).map((i) => i.event_type)).toEqual([
        "guest.created",
        "guest.updated",
        "guest.cancelled",
      ]);
    expect(await inbox(host)).toEqual([]);
    await expectError(post(host, H, inHours(7), { id }), /cancelled/);
  });

  it("refuses bad times and other households; past notices drop off after 30 days", async () => {
    const H = await seedHousehold(db, "GuestBad");
    const X = await seedHousehold(db, "GuestBadOther");
    await expectError(post(H.members[0], H, inHours(-2)), /an hour ago/);
    await expectError(
      post(H.members[0], H, inHours(5), { departure: inHours(4) }),
      /check constraint|violates/,
    );
    await expectError(post(X.members[0], H), /not a member/);
    const id = await post(H.members[0], H);
    expect(
      await as(
        db,
        X.members[0],
        async (tx) =>
          (
            await tx.query(`select 1 from public.guest_notices where id = $1`, [
              id,
            ])
          ).rows,
      ),
    ).toEqual([]);
    expect(await inbox(X.members[0])).toEqual([]);
    await db.query(
      `update public.guest_notices set arrival_at = now() - interval '40 days', departure_at = now() - interval '31 days' where id = $1`,
      [id],
    );
    expect(
      await as(
        db,
        H.members[1],
        async (tx) =>
          (
            await tx.query(`select 1 from public.guest_notices where id = $1`, [
              id,
            ])
          ).rows,
      ),
    ).toEqual([]);
  });
});

describe("inbox (NOTIFICATION_DESIGN §0)", () => {
  it("is owner-only and marks read for yourself only", async () => {
    const H = await seedHousehold(db, "InboxPriv");
    const [a, b, c] = H.members;
    await post(a, H);
    const peek = await as(
      db,
      c,
      async (tx) =>
        (
          await tx.query(
            `select 1 from public.notifications where user_id = $1`,
            [b],
          )
        ).rows,
    );
    expect(peek).toEqual([]);
    const n = await as(
      db,
      b,
      async (tx) =>
        (
          await tx.query<{ n: number }>(
            `select public.mark_all_notifications_read() n`,
          )
        ).rows[0].n,
    );
    expect(n).toBe(1);
    expect((await inbox(b))[0].read_at).not.toBeNull();
    expect((await inbox(c))[0].read_at).toBeNull();
    await expectError(
      as(db, b, (tx) => tx.query(`select * from public.event_outbox`)),
      /permission denied/,
    );
    await expectError(
      as(db, b, (tx) =>
        tx.query(
          `select public.enqueue_event($1, 'guest.created', null, null, '{}', '{}', 'x')`,
          [H.id],
        ),
      ),
      /permission denied/,
    );
  });

  it("tells the recipient about a recorded payment, then the payer about the answer", async () => {
    const H = await seedHousehold(db, "InboxPay");
    const [a, b] = H.members;
    const sid = await as(
      db,
      b,
      async (tx) =>
        (
          await tx.query<{ id: string }>(
            `select public.record_settlement($1, $2, 25000, 'upi', null, 'inbox-pay-1') id`,
            [H.id, a],
          )
        ).rows[0].id,
    );
    expect(
      (await inbox(a)).map((i) => [i.event_type, i.payload.amount_paise]),
    ).toEqual([["settlement.recorded", 25000]]);
    expect(await inbox(b)).toEqual([]);
    await as(db, a, (tx) =>
      tx.query(`select public.confirm_settlement($1, true)`, [sid]),
    );
    expect((await inbox(b)).map((i) => i.event_type)).toEqual([
      "settlement.confirmed",
    ]);
    expect(await inbox(H.members[2])).toEqual([]); // not involved, not notified
  });

  it("asks the other residents to vote on a proposal, and tells everyone once it's decided", async () => {
    const H = await seedHousehold(db, "InboxVote");
    const [a, b, c] = H.members;
    const pid = await as(
      db,
      a,
      async (tx) =>
        (
          await tx.query<{ id: string }>(
            `select public.create_proposal($1, 'general', 'Quiet after 11', null, '{}'::jsonb, now() + interval '3 days', null) id`,
            [H.id],
          )
        ).rows[0].id,
    );
    for (const m of [b, c])
      expect((await inbox(m)).map((i) => i.event_type)).toEqual([
        "proposal.created",
      ]);
    expect(await inbox(a)).toEqual([]);
    const hash = (
      await db.query<{ h: string }>(
        `select payload_hash h from public.proposals where id = $1`,
        [pid],
      )
    ).rows[0].h;
    await as(db, b, (tx) =>
      tx.query(`select public.respond_to_proposal($1, 'approve', $2)`, [
        pid,
        hash,
      ]),
    );
    await as(db, c, (tx) =>
      tx.query(
        `select public.respond_to_proposal($1, 'reject', $2, 'Too early')`,
        [pid, hash],
      ),
    );
    expect(
      (await inbox(a)).map((i) => [i.event_type, i.payload.status]),
    ).toEqual([["proposal.decided", "rejected"]]);
    expect((await inbox(b)).map((i) => i.event_type)).toEqual([
      "proposal.created",
      "proposal.decided",
    ]);
    expect((await inbox(c)).map((i) => i.event_type)).toEqual([
      "proposal.created",
    ]); // c decided it
  });
});
