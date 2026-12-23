/**
 * PGlite test harness (D-014). Applies the real migrations on top of a minimal stub of the
 * Supabase `auth` schema and roles, then lets tests act as a specific user under RLS.
 * Limitations vs real Supabase: no PostgREST/Realtime/Storage, Postgres version differs.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite, type Transaction } from "@electric-sql/pglite";

const MIGRATIONS_DIR = join(process.cwd(), "supabase", "migrations");

export const AUTH_STUB = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text unique not null);
create function auth.uid() returns uuid language sql stable as $$
  -- Like Supabase's own auth.uid(): an empty or missing claim (system jobs, after a request ends) is null.
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::json->>'sub', '')::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
-- Mimic Supabase: new objects in public get broad default grants. Migrations must undo this.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

export type Db = PGlite;
export type Tx = Transaction;

export async function createDb(): Promise<Db> {
  const db = new PGlite();
  await db.exec(AUTH_STUB);
  for (const file of readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort()) {
    try {
      await db.exec(readFileSync(join(MIGRATIONS_DIR, file), "utf8"));
    } catch (e) {
      throw new Error(`Migration ${file} failed: ${(e as Error).message}`);
    }
  }
  return db;
}

/** Run `fn` as an authenticated user (or anon when userId is null) inside a transaction. */
export async function as<T>(db: Db, userId: string | null, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${userId ? "authenticated" : "anon"}`);
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify(userId ? { sub: userId, role: "authenticated" } : { role: "anon" }),
    ]);
    return fn(tx);
  });
}

let counter = 0;
export function uuid(prefix: number): string {
  counter++;
  const n = (prefix * 1_000_000 + counter).toString(16).padStart(12, "0");
  return `00000000-0000-4000-8000-${n}`;
}

export interface Household {
  id: string;
  members: string[];
}

/** Superuser seed: demo users + an active household. Fake data only (D-015). */
export async function seedHousehold(db: Db, label: string, size = 3): Promise<Household> {
  const id = uuid(1);
  await db.query(`insert into public.households (id, name, status, is_demo) values ($1, $2, 'active', true)`, [id, `Demo ${label}`]);
  const members: string[] = [];
  for (let i = 0; i < size; i++) {
    const u = uuid(2);
    members.push(u);
    await db.query(`insert into auth.users (id, email) values ($1, $2)`, [u, `demo-${label.toLowerCase()}-${i}@example.test`]);
    await db.query(`insert into public.profiles (id, display_name) values ($1, $2)`, [u, `Demo Resident ${String.fromCharCode(65 + i)}`]);
    await db.query(`insert into public.memberships (household_id, user_id) values ($1, $2)`, [id, u]);
  }
  return { id, members };
}

export async function expectError(p: Promise<unknown>, pattern: RegExp): Promise<void> {
  try {
    await p;
  } catch (e) {
    const msg = (e as Error).message;
    if (!pattern.test(msg)) throw new Error(`Expected error matching ${pattern}, got: ${msg}`);
    return;
  }
  throw new Error(`Expected error matching ${pattern}, but the call succeeded`);
}
