import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { bundleMigrations } from "../../scripts/db-sql.mts";
import { AUTH_STUB } from "./harness";

describe("npm run db:sql", () => {
  it("joins every migration in order into one file that builds a fresh database", async () => {
    const { sql, files } = bundleMigrations(join(process.cwd(), "supabase", "migrations"));
    expect(files.length).toBeGreaterThan(40);
    expect([...files].sort()).toEqual(files);
    // Each migration appears once, in order.
    const at = files.map((f) => sql.indexOf(`-- ─── ${f}`));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);

    const db = new PGlite();
    await db.exec(AUTH_STUB);
    await db.exec(sql);
    const fns = await db.query<{ n: number }>(
      "select count(*)::int as n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname in ('save_contact', 'assert_member', 'create_expense')",
    );
    expect(fns.rows[0].n).toBeGreaterThanOrEqual(2);
    const rls = await db.query<{ n: number }>(
      "select count(*)::int as n from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity",
    );
    expect(rls.rows[0].n).toBe(0);
    await db.close();
  }, 120_000);

  it("lets the setup scripts work on a new Supabase project, where the server key gets no table access by default", async () => {
    const { sql } = bundleMigrations(join(process.cwd(), "supabase", "migrations"));
    const db = new PGlite();
    await db.exec(AUTH_STUB.replace(/^alter default privileges.*$/gm, ""));
    await db.exec(sql);
    const [a, b] = ["00000000-0000-4000-8000-0000000000a1", "00000000-0000-4000-8000-0000000000b2"];
    await db.query("insert into auth.users (id, email) values ($1, 'a@example.test'), ($2, 'b@example.test')", [a, b]);
    await db.exec("set role service_role");
    // What `npm run bootstrap` does.
    const { rows } = await db.query<{ id: string }>("insert into households (name, status, is_demo) values ('Demo Flat', 'forming', true) returning id");
    const hh = rows[0].id;
    expect((await db.query("select id, status from households where name = 'Demo Flat'")).rows).toHaveLength(1);
    await db.query("update invitations set status = 'revoked' where household_id = $1 and email = 'a@example.test' and status = 'pending'", [hh]);
    await db.query("insert into invitations (household_id, email, token_hash, founding) values ($1, 'a@example.test', repeat('a', 64), true)", [hh]);
    // What `npm run demo:residents` does.
    await db.query("insert into profiles (id, display_name) values ($1, 'Demo Resident B') on conflict (id) do update set display_name = excluded.display_name returning id", [b]);
    await db.query("insert into memberships (household_id, user_id, status) values ($1, $2, 'active') returning id", [hh, b]);
    await db.query("update memberships set status = 'active', left_at = null where household_id = $1 and user_id = $2", [hh, b]);
    await db.query("insert into audit_events (household_id, action, entity_type, summary, via) values ($1, 'membership.demo_added', 'membership', 'Demo Resident B added', 'system')", [hh]);
    // And nothing beyond that: money stays out of the server key's direct reach.
    await expect(db.query("select 1 from ledger_entries")).rejects.toThrow(/permission denied/);
    await db.close();
  }, 120_000);
});
