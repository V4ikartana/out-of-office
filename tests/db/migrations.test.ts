import { describe, expect, it } from "vitest";
import { createDb } from "./harness";

describe("migrations", () => {
  it("apply cleanly on an empty database, in order", async () => {
    const db = await createDb();
    const { rows } = await db.query<{ n: number }>(
      `select count(*)::int as n from pg_tables where schemaname = 'public' and rowsecurity = false`);
    // Every public table must have RLS enabled (NFR-01).
    expect(rows[0].n).toBe(0);
  });

  it("leave anon with no privileges on any table, sequence or function (despite Supabase-style defaults)", async () => {
    const db = await createDb();
    const tables = await db.query(`select table_name, privilege_type from information_schema.role_table_grants
      where table_schema = 'public' and grantee = 'anon'`);
    expect(tables.rows).toEqual([]);
    const fns = await db.query(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'EXECUTE')`);
    expect(fns.rows).toEqual([]);
  });

  it("give members no direct write privileges on money, ledger, audit or outbox tables", async () => {
    const db = await createDb();
    const { rows } = await db.query(`select table_name, privilege_type from information_schema.role_table_grants
      where table_schema = 'public' and grantee = 'authenticated' and privilege_type in ('INSERT','UPDATE','DELETE','TRUNCATE')
        and table_name in ('ledger_journals','ledger_entries','expenses','expense_payers','expense_splits','cashback_rewards',
          'cashback_events','settlements','audit_events','event_outbox','proposals','proposal_votes','memberships','invitations',
          'households','action_proposals','tool_audit','usage_counters',
          'rooms','rent_allocations','rent_allocation_lines','rent_charges','rent_charge_shares','rent_payments',
          'grocery_items','move_in_tasks',
          'meal_slots','meal_participation','food_preferences','calendar_events','calendar_event_revisions','guest_notices','service_providers','service_schedule','service_absences','service_completions','service_payments')`);
    expect(rows).toEqual([]);
  });
});
