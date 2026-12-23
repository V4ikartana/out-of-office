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
});
