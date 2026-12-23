/**
 * The real backup script, end to end, against a real local Postgres and a stand-in file store (D-090): back up,
 * then restore into another throwaway database. Skipped where PostgreSQL 17 or OpenSSL 3+ isn't installed. Demo data only.
 */
import { execFileSync, spawn } from "node:child_process";
import { createServer, type Server } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeKey } from "../../scripts/backup.mts";
import { AUTH_STUB } from "../db/harness";

const pgBin = "/opt/homebrew/opt/postgresql@17/bin", openssl = "/opt/homebrew/bin/openssl";
const ready = existsSync(join(pgBin, "initdb")) && existsSync(openssl);
const PASS = "demo passphrase for tests", KEY = "demo-key";
const photo = Buffer.from("demo photo bytes ".repeat(500));

describe.skipIf(!ready)("backup and restore (D-090)", () => {
  let root = "", home = "", folder = "", store: Server;
  let mode: "ok" | "deny" = "ok", hits = 0;
  const env = () => ({ ...process.env, OOO_BACKUP_HOME: home, OOO_BACKUP_DB_PASSWORD: "x", OOO_BACKUP_SECRET_KEY: KEY, OOO_BACKUP_PASSPHRASE: PASS, OOO_BACKUP_QUIET: "1" });
  // Not execFileSync: the stand-in store answers from this same process.
  const script = (args: string[], over: Record<string, string> = {}) =>
    new Promise<{ code: number | null; out: string }>((done) => {
      const p = spawn(process.execPath, ["--no-warnings", "scripts/backup.mts", ...args], { env: { ...env(), ...over } });
      let out = "";
      for (const s of [p.stdout, p.stderr]) s.on("data", (d: Buffer) => (out += d));
      p.on("close", (code) => done({ code, out }));
    });
  const sql = (q: string) => execFileSync(join(pgBin, "psql"), ["-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-h", root, "-U", "postgres", "-f", "-"], { input: q, maxBuffer: 1 << 26, stdio: ["pipe", "pipe", "pipe"] }).toString().trim();

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), "ooo-bt-"));
    home = join(root, "home");
    folder = join(root, "Backups & more");
    mkdirSync(home);
    store = createServer((q, r) => {
      hits++;
      if (q.url === "/") return r.end("ok");
      if (mode === "deny" || q.headers.apikey !== KEY) return r.writeHead(403).end("{}");
      if (q.url === "/storage/v1/object/authenticated/receipts/demo%20folder/photo.jpg") return r.end(photo);
      r.writeHead(400).end('{"statusCode":"404","error":"not_found"}');
    });
    await new Promise<void>((ok) => store.listen(0, "127.0.0.1", ok));
    const E = { ...process.env, LC_ALL: "C" };
    execFileSync(join(pgBin, "initdb"), ["-D", join(root, "pg"), "-U", "postgres", "--auth=trust", "--encoding=UTF8", "--no-sync"], { stdio: "ignore", env: E });
    execFileSync(join(pgBin, "pg_ctl"), ["-D", join(root, "pg"), "-w", "-l", join(root, "pg.log"), "-o", `-c listen_addresses='' -k '${root}' -c fsync=off`, "start"], { stdio: "ignore", env: E });
    const dir = "supabase/migrations";
    sql(`${AUTH_STUB}
      create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
      create schema storage;
      create table storage.buckets (id text primary key, name text not null, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets, name text, version text, updated_at timestamptz default now(), metadata jsonb);
      alter table storage.objects enable row level security;
      ${readdirSync(dir).sort().map((f) => readFileSync(join(dir, f), "utf8")).join("\n")}`);
    sql(`insert into auth.users (id, email) values ('00000000-0000-4000-8000-00000000000a', 'demo-a@example.test');
      insert into public.profiles (id, display_name) values ('00000000-0000-4000-8000-00000000000a', E'Demo\\tResident \\\\ A') on conflict (id) do update set display_name = excluded.display_name;
      insert into public.households (id, name) values ('00000000-0000-4000-8000-0000000000b1', 'Demo');
      insert into public.memberships (household_id, user_id, status) values ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-00000000000a', 'active');
      insert into storage.objects (bucket_id, name, version, metadata) values ('receipts', 'demo folder/photo.jpg', 'v1', '{"size": ${photo.length}}'), ('receipts', 'gone.jpg', 'v1', '{"size": 5}');`);
    makeKey({ openssl }, join(root, "key.pem"), join(home, "recovery-public.pem"), PASS);
    writeFileSync(join(home, "config.json"), JSON.stringify({ storageUrl: `http://127.0.0.1:${(store.address() as AddressInfo).port}`, db: { host: root, port: 5432, user: "postgres", name: "postgres" }, folder, pgBin, openssl, tls: false }));
  }, 60_000);
  afterAll(() => {
    store?.close();
    if (root) {
      try {
        execFileSync(join(pgBin, "pg_ctl"), ["-D", join(root, "pg"), "-m", "immediate", "-w", "stop"], { stdio: "ignore" });
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  });
  const made = () => readdirSync(folder).filter((f) => f.endsWith(".backup"));

  it("a refused file store fails and leaves no backup behind", async () => {
    mode = "deny";
    const r = await script(["run"]);
    mode = "ok";
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAILED: A stored file couldn't be downloaded \(403\)/);
    expect(made()).toEqual([]);
  });
  it("backs up the database and files, encrypted, and only once a day when asked", async () => {
    const r = await script(["run"]);
    expect(r.out).toMatch(/2 files \(1 new\), 1 listed but gone/);
    expect(r.code).toBe(0);
    expect(made()).toHaveLength(1);
    for (const f of [join(folder, made()[0]), ...readdirSync(join(folder, "files")).map((x) => join(folder, "files", x))]) {
      const raw = readFileSync(f);
      for (const word of ["demo photo", "example.test", "PGDMP", "memberships"]) expect(raw.includes(word), word).toBe(false);
    }
    hits = 0;
    expect((await script(["run", "--if-due"])).out).toBe("");
    expect(hits).toBe(0);
    expect((await script(["run"])).out).toMatch(/\(0 new\)/); // the stored photo isn't downloaded twice
  });
  it("restores into a throwaway database, checks it, and can leave an unlocked copy", async () => {
    const keep = join(root, "opened");
    const r = await script(["restore", "--key", join(root, "key.pem"), "--keep", keep]);
    expect(r.out).toMatch(/The backup from .* works\./);
    expect(r.out).toMatch(/Files: 1 of 2 opened/);
    expect(r.out).not.toMatch(/didn't apply here/);
    expect(r.code).toBe(0);
    expect(readFileSync(join(keep, "files/receipts/demo folder/photo.jpg")).equals(photo)).toBe(true);
  }, 60_000);
  it("a wrong passphrase, a damaged backup or an empty database is refused", async () => {
    expect((await script(["restore", "--key", join(root, "key.pem")], { OOO_BACKUP_PASSPHRASE: "nope" })).out).toMatch(/didn't open/);
    const before = readFileSync(join(folder, made()[0]));
    sql("begin; set local session_replication_role = replica; delete from public.households; commit;");
    const r = await script(["run"]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/nothing in public\.households/);
    expect(readFileSync(join(folder, made()[0])).equals(before)).toBe(true); // the good one is still there
    writeFileSync(join(folder, made()[0]), Buffer.concat([before.subarray(0, -1), Buffer.from([before.at(-1)! ^ 1])]));
    expect((await script(["restore", "--key", join(root, "key.pem")])).out).toMatch(/has changed since/);
  }, 60_000);
  it("no secret is written anywhere", () => {
    for (const f of readdirSync(home)) expect(readFileSync(join(home, f), "utf8")).not.toMatch(new RegExp(`${KEY}|${PASS}`));
  });
});
