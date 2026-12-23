/**
 * Schema-wide security invariants (security review 2026-12-17, D-066). These hold for every table and
 * function, including ones added later, so a new migration that forgets a guard fails here.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { as, createDb, seedHousehold, type Db } from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});
const names = async (sql: string) => (await db.query<{ n: string }>(sql)).rows.map((r) => r.n).sort();

// Per-person or system tables: scoped by user_id or a parent row, each with owner-only or no member access.
const NO_HOUSEHOLD_ID = [
  "ai_messages", // via its owner-only thread
  "delivery_attempts", // via its notification; no member grants
  "households", // the household itself
  "notification_settings", // owner-only
  "profiles", // one per person
  "push_digests", // owner-only
  "push_ping_state", // owner-only
  "push_subscriptions", // owner-only
  "scheduler_runs", // system log
];
// Privileged functions members may call that don't need their own caller check, with the reason.
const NO_CALLER_CHECK = [
  "scheduler_last_run", // only the time the shared scheduler last ran
  "vault_object_readable", // checks through can_read_document
];

describe("security invariants (D-066)", () => {
  it("RLS is on for every public table", async () => {
    expect(await names(`select c.relname n from pg_class c join pg_namespace s on s.oid = c.relnamespace
      where s.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity`)).toEqual([]);
  });

  it("every table carries household_id, apart from the reviewed per-person and system tables", async () => {
    expect(await names(`select c.relname n from pg_class c join pg_namespace s on s.oid = c.relnamespace
      where s.nspname = 'public' and c.relkind = 'r'
        and not exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'household_id' and not a.attisdropped)`)).toEqual(NO_HOUSEHOLD_ID);
  });

  it("every SECURITY DEFINER function pins its search_path", async () => {
    expect(await names(`select p.proname n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
      where s.nspname = 'public' and p.prosecdef
        and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`)).toEqual([]);
  });

  it("no public function is executable by PUBLIC", async () => {
    expect(await names(`select p.proname n from pg_proc p join pg_namespace s on s.oid = p.pronamespace,
      aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      where s.nspname = 'public' and a.grantee = 0 and a.privilege_type = 'EXECUTE'`)).toEqual([]);
  });

  it("members have no TRUNCATE, TRIGGER or REFERENCES on any table", async () => {
    expect(await names(`select table_name || '/' || privilege_type n from information_schema.role_table_grants
      where table_schema = 'public' and grantee = 'authenticated'
        and privilege_type in ('TRUNCATE', 'TRIGGER', 'REFERENCES')`)).toEqual([]);
  });

  it("every privileged function members can call checks the caller, apart from the reviewed ones", async () => {
    expect(await names(`select p.proname n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
      where s.nspname = 'public' and p.prosecdef and has_function_privilege('authenticated', p.oid, 'EXECUTE')
        and p.prosrc !~ '(auth\\.uid\\(\\)|assert_member|is_member|assert_)'`)).toEqual(NO_CALLER_CHECK);
  });

  it("another household's member ids and rent refresh are out of reach", async () => {
    const H = await seedHousehold(db, "SecTarget");
    const outsider = (await seedHousehold(db, "SecOutsider")).members[0];
    const ids = await as(db, outsider, async (tx) =>
      (await tx.query<{ ids: string[] }>(`select public.active_member_ids($1) ids`, [H.id])).rows[0].ids);
    expect(ids).toEqual([]);
    const own = await as(db, H.members[0], async (tx) =>
      (await tx.query<{ ids: string[] }>(`select public.active_member_ids($1) ids`, [H.id])).rows[0].ids);
    expect(own).toHaveLength(H.members.length);
    const system = (await db.query<{ ids: string[] }>(`select public.active_member_ids($1) ids`, [H.id])).rows[0].ids;
    expect(system).toHaveLength(H.members.length); // scheduler and service jobs still see the household
    await expect(as(db, outsider, (tx) => tx.query(`select public.refresh_rent($1)`, [H.id]))).rejects.toThrow();
  });
});
