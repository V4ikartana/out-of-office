/**
 * Daily encrypted backup of the production database and files, on one resident's Mac (D-090, docs/BACKUPS.md).
 * No dependencies: setup copies this one file out of the repository, so changing branches can't break the job.
 *
 *   setup     ask for the secrets (kept in the macOS Keychain), make the recovery key, start the daily job
 *   run       make today's backup now (--if-due: only if today's isn't there yet)
 *   status    what's there and how old it is
 *   restore   open a backup in a throwaway local database and check it (--key FILE, --keep FOLDER to keep the contents)
 *   remove    stop the daily job; backups and secrets stay
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { basename, dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

const LABEL = "com.ooo.backup";
const KEYCHAIN = "OOO backup";
const HOME = process.env.OOO_BACKUP_HOME ?? join(homedir(), "Library/Application Support/OOO Backup");
const SCHEMAS = ["public", "ooo_private", "auth", "storage"];
/** A dump without any rows in these isn't a backup of a household. */
const MUST_HAVE = ["public.households", "public.memberships", "auth.users"];

interface Config {
  storageUrl: string;
  db: { host: string; port: number; user: string; name: string };
  folder: string;
  pgBin: string;
  openssl: string;
  tls: boolean;
}
interface StoredFile { id: string; bucket: string; name: string; size: number }
interface Manifest { madeAt: string; rows: Record<string, number>; files: StoredFile[]; missing: string[] }
/** Kept in the clear beside each backup, so old files can be tidied without the key. Says nothing about the household. */
interface Sidecar { sha256: string; bytes: number; files: string[] }

const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const load = <T,>(file: string): T => JSON.parse(readFileSync(file, "utf8")) as T;
const config = () => {
  if (!existsSync(join(HOME, "config.json"))) throw new Error("Not set up yet. Run: npm run backup -- setup");
  return load<Config>(join(HOME, "config.json"));
};

// ── Pure rules (tests/unit/backup) ───────────────────────────────────────────
/** The newest 30 days, plus the last backup of each of the newest 12 months. */
export function toKeep(days: string[], daily = 30, monthly = 12): string[] {
  const sorted = [...new Set(days)].sort().reverse();
  const months = new Map<string, string>();
  for (const d of sorted) if (!months.has(d.slice(0, 7))) months.set(d.slice(0, 7), d);
  return [...new Set([...sorted.slice(0, daily), ...[...months.values()].slice(0, monthly)])].sort();
}

/** One field of COPY's text format. */
export const copyField = (v: string): string | null =>
  v === "\\N" ? null : v.replace(/\\([bfnrtv\\])/g, (_, c: string) => ({ b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v", "\\": "\\" })[c]!);

/** Reads `pg_restore --data-only` output: how many rows each table has, and the stored files. */
export function readDump() {
  const rows: Record<string, number> = {};
  const files: StoredFile[] = [];
  let table: string | null = null;
  let cols: string[] = [];
  return {
    rows,
    files,
    line(l: string) {
      if (!table) {
        const m = /^COPY (\S+) \((.*)\) FROM stdin;$/.exec(l);
        if (!m) return;
        table = m[1].replaceAll('"', "");
        cols = m[2].split(", ").map((c) => c.replaceAll('"', ""));
        rows[table] = 0;
      } else if (l === "\\.") table = null;
      else {
        rows[table]++;
        if (table !== "storage.objects") return;
        const v = l.split("\t").map(copyField);
        const at = (c: string) => v[cols.indexOf(c)] ?? "";
        const size = Number((JSON.parse(at("metadata") || "{}") as { size?: number }).size ?? -1);
        // A folder placeholder has no metadata and no content.
        if (size >= 0) files.push({ id: sha256([at("bucket_id"), at("name"), at("version"), at("updated_at")].join("\n")), bucket: at("bucket_id"), name: at("name"), size });
      }
    },
  };
}

// ── Secrets ──────────────────────────────────────────────────────────────────
function secret(name: "db-password" | "secret-key"): string {
  const fromEnv = process.env[`OOO_BACKUP_${name.toUpperCase().replace("-", "_")}`]; // tests only
  if (fromEnv) return fromEnv;
  const r = spawnSync("/usr/bin/security", ["find-generic-password", "-s", KEYCHAIN, "-a", name, "-w"], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`The ${name} isn't in the Keychain. Run setup again.`);
  return r.stdout.replace(/\n$/, "");
}
function keepSecret(name: string, value: string) {
  // Through stdin, never on a command line, where other programs could read it.
  const hex = Buffer.from(value).toString("hex");
  const r = spawnSync("/usr/bin/security", ["-i"], { input: `add-generic-password -U -s "${KEYCHAIN}" -a ${name} -X ${hex}\n`, encoding: "utf8" });
  if (r.status !== 0 || secret(name as "db-password") !== value) throw new Error("The Keychain didn't save it.");
}
/** Asks without showing what's typed. */
function askHidden(question: string): Promise<string> {
  if (!process.stdin.isTTY) throw new Error("Run this in a terminal window: it asks for secrets.");
  process.stdout.write(question);
  process.stdin.setRawMode(true).setEncoding("utf8").resume();
  return new Promise((done, fail) => {
    let typed = "";
    const finish = () => {
      process.stdin.off("data", onData).setRawMode(false).pause();
      process.stdout.write("\n");
    };
    const onData = (chunk: string) => {
      for (const ch of chunk.replace(/\u001b\[20[01]~/g, "")) {
        if (ch === "\r" || ch === "\n") return finish(), done(typed.trim());
        if (ch === "\u0003") return finish(), fail(new Error("Stopped. Nothing was changed."));
        typed = ch === "\u007f" ? typed.slice(0, -1) : typed + ch;
      }
    };
    process.stdin.on("data", onData);
  });
}

// ── Backing up ───────────────────────────────────────────────────────────────
/** A private folder that is always emptied, even when something fails. */
async function inPrivateFolder<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), "ooo-backup-"));
  chmodSync(dir, 0o700);
  try {
    return await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const run = (cmd: string, args: string[], env: Record<string, string> = {}) =>
  execFileSync(cmd, args, { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 });

/** Encrypts to the public certificate. This Mac can lock backups every day without being able to open them. */
function encrypt(c: Config, from: string, to: string) {
  run(c.openssl, ["cms", "-encrypt", "-binary", "-stream", "-aes-256-gcm", "-in", from, "-outform", "DER", "-out", `${to}.part`,
    "-recip", join(HOME, "recovery-public.pem"), "-keyopt", "rsa_padding_mode:oaep"]);
  if (statSync(`${to}.part`).size < statSync(from).size) throw new Error("The encrypted copy is too small.");
  renameSync(`${to}.part`, to);
}

async function readRows(c: Config, dump: string) {
  const seen = readDump();
  const p = spawn(join(c.pgBin, "pg_restore"), ["--data-only", "-f", "-", dump], { stdio: ["ignore", "pipe", "inherit"] });
  const ended = new Promise<number | null>((ok, no) => p.on("close", ok).on("error", no));
  for await (const l of createInterface({ input: p.stdout, crlfDelay: Infinity })) seen.line(l);
  if ((await ended) !== 0) throw new Error("The database copy can't be read back.");
  return seen;
}

/** The file's contents, or null when it's gone from the store. */
async function download(c: Config, f: StoredFile, key: string): Promise<Buffer | null> {
  const path = [f.bucket, ...f.name.split("/")].map(encodeURIComponent).join("/");
  const res = await fetch(`${c.storageUrl}/storage/v1/object/authenticated/${path}`, { headers: { apikey: key, authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(120_000) });
  if (!res.ok) {
    if (/not_found|"404"/i.test(await res.text())) return null;
    throw new Error(`A stored file couldn't be downloaded (${res.status}).`);
  }
  const body = Buffer.from(await res.arrayBuffer());
  if (body.length !== f.size) throw new Error("A stored file came down incomplete.");
  return body;
}

const backups = (c: Config) =>
  existsSync(c.folder)
    ? readdirSync(c.folder).filter((f) => /^\d{4}-\d{2}-\d{2}\.backup$/.test(f) && existsSync(join(c.folder, f.replace(".backup", ".json")))).map((f) => f.slice(0, 10)).sort()
    : [];

async function backUp(c: Config, today: string): Promise<string> {
  mkdirSync(join(c.folder, "files"), { recursive: true });
  return inPrivateFolder(async (dir) => {
    const dump = join(dir, "database.dump");
    try {
      run(join(c.pgBin, "pg_dump"), ["--format=custom", "--no-owner", ...SCHEMAS.map((s) => `--schema=${s}`), "-f", dump, "-h", c.db.host, "-p", String(c.db.port), "-U", c.db.user, "-d", c.db.name], {
        PGPASSWORD: secret("db-password"),
        PGCONNECT_TIMEOUT: "30",
        ...(c.tls ? { PGSSLMODE: "verify-full", PGSSLROOTCERT: join(HOME, "database-ca.pem") } : { PGSSLMODE: "disable" }),
      });
    } catch (e) {
      throw new Error(`The database couldn't be copied: ${String((e as { stderr?: Buffer }).stderr ?? e).trim().split("\n")[0].slice(0, 200)}`);
    }
    const { rows, files } = await readRows(c, dump);
    const empty = MUST_HAVE.filter((t) => !rows[t]);
    if (empty.length) throw new Error(`The copy has nothing in ${empty.join(", ")}.`);

    const key = files.length ? secret("secret-key") : "";
    const missing: string[] = [];
    let added = 0;
    for (const f of files) {
      const to = join(c.folder, "files", f.id);
      if (existsSync(to)) continue; // each version of a file is downloaded and locked once
      const body = await download(c, f, key);
      if (!body) {
        missing.push(f.id);
        continue;
      }
      const plain = join(dir, "file");
      writeFileSync(plain, body, { mode: 0o600 });
      encrypt(c, plain, to);
      added++;
    }
    const manifest: Manifest = { madeAt: new Date().toISOString(), rows, files, missing };
    writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest));
    run("/usr/bin/tar", ["-cf", join(dir, "backup.tar"), "-C", dir, "database.dump", "manifest.json"]);
    const out = join(c.folder, `${today}.backup`);
    encrypt(c, join(dir, "backup.tar"), out);
    const locked = readFileSync(out);
    const sidecar: Sidecar = { sha256: sha256(locked), bytes: locked.length, files: files.map((f) => f.id).filter((id) => !missing.includes(id)) };
    writeFileSync(join(c.folder, `${today}.json`), JSON.stringify(sidecar));
    tidy(c);
    const total = Object.values(rows).reduce((a, b) => a + b, 0);
    return `${today}: ${total} rows in ${Object.keys(rows).length} tables, ${files.length} files (${added} new)${missing.length ? `, ${missing.length} listed but gone from the store` : ""}.`;
  });
}

/** Removes backups past their time, and stored files that no kept backup uses. Only touches names this script makes. */
function tidy(c: Config) {
  const all = backups(c);
  const keep = toKeep(all);
  const used = new Set(keep.flatMap((d) => load<Sidecar>(join(c.folder, `${d}.json`)).files));
  for (const d of all) if (!keep.includes(d)) for (const x of ["backup", "json"]) rmSync(join(c.folder, `${d}.${x}`), { force: true });
  for (const f of readdirSync(join(c.folder, "files"))) if (/^[0-9a-f]{64}(\.part)?$/.test(f) && !used.has(f)) rmSync(join(c.folder, "files", f));
}

function tell(message: string) {
  if (process.env.OOO_BACKUP_QUIET) return;
  spawnSync("/usr/bin/osascript", ["-e", "on run a", "-e", 'display notification (item 1 of a) with title "OOO backup"', "-e", "end run", message]);
}
const hoursOld = (c: Config, d: string) => (Date.now() - statSync(join(c.folder, `${d}.backup`)).mtimeMs) / 3600_000;

async function online(c: Config): Promise<boolean> {
  for (let i = 0; i < 4; i++) {
    try {
      await fetch(c.storageUrl, { signal: AbortSignal.timeout(10_000) });
      return true;
    } catch {
      if (i < 3) await new Promise((r) => setTimeout(r, process.env.OOO_BACKUP_QUIET ? 10 : 15_000)); // Wi-Fi takes a moment after waking
    }
  }
  return false;
}

async function runCommand(ifDue: boolean) {
  const c = config();
  const today = day(new Date());
  const newest = backups(c).at(-1);
  if (ifDue && newest === today) return;
  try {
    if (!(await online(c))) throw new Error("No connection to the database's address.");
    console.log(new Date().toISOString(), await backUp(c, today));
  } catch (e) {
    const why = (e as Error).message;
    console.error(new Date().toISOString(), "FAILED:", why);
    // The job tries again a few hours later, so being offline briefly isn't worth an alert.
    if (!/^No connection/.test(why) || !newest || hoursOld(c, newest) > 48) tell(`Today's backup didn't work. ${why}`);
    process.exitCode = 1;
  }
}

// ── Restoring ────────────────────────────────────────────────────────────────
async function restoreCommand(which: string | undefined, keyFile: string, keepIn: string | undefined) {
  const c = config();
  const date = which ?? backups(c).at(-1);
  if (!date || !existsSync(join(c.folder, `${date}.backup`))) throw new Error("There's no backup for that day.");
  if (!existsSync(keyFile)) throw new Error(`The recovery key isn't at ${keyFile}. Pass its place with --key.`);
  const pass = process.env.OOO_BACKUP_PASSPHRASE ?? (await askHidden("Recovery passphrase: "));
  const started = Date.now();
  await inPrivateFolder(async (dir) => {
    const open = (from: string, to: string) => {
      try {
        run(c.openssl, ["cms", "-decrypt", "-binary", "-inform", "DER", "-in", from, "-out", to, "-inkey", keyFile, "-passin", "env:OOO_PASS"], { OOO_PASS: pass });
      } catch {
        throw new Error("It didn't open. The key or passphrase is wrong, or the file is damaged.");
      }
    };
    const locked = readFileSync(join(c.folder, `${date}.backup`));
    if (sha256(locked) !== load<Sidecar>(join(c.folder, `${date}.json`)).sha256) throw new Error("This backup has changed since it was made.");
    open(join(c.folder, `${date}.backup`), join(dir, "backup.tar"));
    run("/usr/bin/tar", ["-xf", join(dir, "backup.tar"), "-C", dir]);
    const m = load<Manifest>(join(dir, "manifest.json"));

    // Files: every one opens and is the right size.
    let good = 0;
    for (const f of m.files.filter((x) => !m.missing.includes(x.id))) {
      const plain = join(dir, "file");
      open(join(c.folder, "files", f.id), plain);
      if (statSync(plain).size !== f.size) throw new Error("A stored file is the wrong size.");
      if (keepIn) {
        const to = join(keepIn, "files", f.bucket, f.name);
        if (!to.startsWith(join(keepIn, "files"))) throw new Error("A stored file has an unsafe name.");
        mkdirSync(dirname(to), { recursive: true });
        copyFileSync(plain, to);
      }
      good++;
    }

    // Database: a throwaway Postgres that listens only on a private socket.
    const data = join(dir, "pg");
    const pg = (tool: string, args: string[]) => run(join(c.pgBin, tool), args, { PGHOST: dir, PGUSER: "postgres", PGDATABASE: "postgres", LC_ALL: "C" });
    pg("initdb", ["-D", data, "-U", "postgres", "--auth=trust", "--encoding=UTF8", "--no-sync"]);
    execFileSync(join(c.pgBin, "pg_ctl"), ["-D", data, "-w", "-l", join(dir, "pg.log"), "-o", `-c listen_addresses='' -k '${dir}' -c fsync=off`, "start"], { stdio: "ignore", env: { ...process.env, LC_ALL: "C" } });
    try {
      const sql = (q: string) => pg("psql", ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", q]).toString().trim();
      sql(`create role anon; create role authenticated; create role service_role; drop schema public; create schema extensions;
           create extension if not exists pgcrypto schema extensions; create extension if not exists "uuid-ossp" schema extensions;`);
      const r = spawnSync(join(c.pgBin, "pg_restore"), ["--no-owner", "--no-privileges", "-h", dir, "-U", "postgres", "-d", "postgres", join(dir, "database.dump")], { encoding: "utf8", maxBuffer: 1 << 28 });
      const complaints = (r.stderr.match(/^pg_restore: error: (?!could not execute query: ERROR: {2}schema "public" already exists).*/gm) ?? []);
      const wrong = Object.entries(m.rows).filter(([t, n]) => {
        const [schema, table] = t.split(".");
        try {
          return Number(sql(`select count(*) from "${schema}"."${table}"`)) !== n;
        } catch {
          return true;
        }
      });
      if (wrong.length) throw new Error(`These tables didn't come back whole: ${wrong.map(([t]) => t).join(", ")}.`);
      const off = Number(sql(`select count(*) from (select journal_id from public.ledger_entries group by journal_id having sum(amount_paise) <> 0) x`));
      if (off) throw new Error(`${off} ledger journals don't add up to zero.`);
      const noRls = Number(sql(`select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`));
      if (noRls) throw new Error(`${noRls} tables came back without their access rules.`);
      console.log(`The backup from ${date} works.`);
      console.log(`  Database: ${Object.values(m.rows).reduce((a, b) => a + b, 0)} rows in ${Object.keys(m.rows).length} tables, all there. The ledger adds up to zero.`);
      console.log(`  Files: ${good} of ${m.files.length} opened at the right size.${m.missing.length ? ` ${m.missing.length} were already gone when it was made.` : ""}`);
      console.log(`  Took ${Math.round((Date.now() - started) / 1000)} seconds.`);
      if (complaints.length) console.log(`  ${complaints.length} non-data steps didn't apply here:\n${complaints.slice(0, 5).map((x) => `    ${x.slice(0, 160)}`).join("\n")}`);
      if (keepIn) {
        copyFileSync(join(dir, "database.dump"), join(keepIn, "database.dump"));
        console.log(`  Unlocked copy left in ${keepIn}. It holds everyone's private records: delete it when you're done.`);
      }
    } finally {
      spawnSync(join(c.pgBin, "pg_ctl"), ["-D", data, "-m", "immediate", "-w", "stop"]);
    }
  });
}

// ── Setting up ───────────────────────────────────────────────────────────────
const xml = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
/** macOS runs this five times a day; all but the first good run stop straight away. A missed time runs on waking. */
export function plist(node: string, script: string, log: string): string {
  // If Node moves after an upgrade the job must say so, not go quiet.
  const sh = `if [ -x "$1" ]; then exec "$1" --disable-warning=ExperimentalWarning "$2" run --if-due; else /usr/bin/osascript -e 'display notification "Node has moved, so backups have stopped. Run the setup again." with title "OOO backup"'; exit 1; fi`;
  const args = ["/bin/sh", "-c", sh, "ooo-backup", node, script].map((a) => `    <string>${xml(a)}</string>`).join("\n");
  const times = [9, 12, 15, 18, 21].map((h) => `    <dict><key>Hour</key><integer>${h}</integer><key>Minute</key><integer>10</integer></dict>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array>
${args}
  </array>
  <key>RunAtLoad</key><true/>
  <key>StartCalendarInterval</key><array>
${times}
  </array>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>${xml(log)}</string>
  <key>StandardErrorPath</key><string>${xml(log)}</string>
</dict></plist>
`;
}
const agentFile = join(homedir(), "Library/LaunchAgents", `${LABEL}.plist`);
const domain = `gui/${userInfo().uid}`;

function find(places: string[], what: string): string {
  const p = places.find((x) => existsSync(x));
  if (!p) throw new Error(`${what} isn't on this Mac.`);
  return p;
}

async function setupCommand(opts: Record<string, string | undefined>) {
  if (!opts.project || !opts.host) throw new Error("Pass the project and its session pooler: --project REF --host aws-N-REGION.pooler.supabase.com");
  if (!/^[a-z]{20}$/.test(opts.project) || !/^[a-z0-9-]+\.pooler\.supabase\.com$/.test(opts.host)) throw new Error("That project or host doesn't look right.");
  const cloud = join(homedir(), "Library/Mobile Documents/com~apple~CloudDocs");
  const folder = opts.folder ?? (existsSync(cloud) ? join(cloud, "OOO Backups") : undefined);
  if (!folder) throw new Error("iCloud Drive isn't on. Turn it on, or pass another synced folder with --folder.");
  const c: Config = {
    storageUrl: `https://${opts.project}.supabase.co`,
    db: { host: opts.host, port: 5432, user: `postgres.${opts.project}`, name: "postgres" },
    folder,
    pgBin: find(["/opt/homebrew/opt/postgresql@17/bin", "/usr/local/opt/postgresql@17/bin"], "PostgreSQL 17"),
    openssl: find(["/opt/homebrew/opt/openssl@4/bin/openssl", "/opt/homebrew/bin/openssl", "/usr/local/bin/openssl"], "OpenSSL"),
    tls: true,
  };
  mkdirSync(HOME, { recursive: true, mode: 0o700 });
  console.log("Nothing you type here is shown, logged or sent anywhere except to your own database.\n");
  keepSecret("db-password", await askHidden("1. Production database password: "));
  keepSecret("secret-key", await askHidden("2. Production secret key (starts with sb_secret_): "));

  const pub = join(HOME, "recovery-public.pem");
  const key = join(homedir(), "OOO recovery key.pem");
  if (existsSync(pub)) console.log("3. Keeping the recovery key you already have.");
  else {
    if (existsSync(key)) throw new Error(`There's already a file at ${key}. Move it first.`);
    const pass = await askHidden("3. Choose a recovery passphrase, 16 characters or more: ");
    if (pass.length < 16) throw new Error("That's under 16 characters. Run setup again.");
    if ((await askHidden("   Once more: ")) !== pass) throw new Error("Those two don't match. Run setup again.");
    makeKey(c, key, pub, pass);
  }

  // Pin the database's root certificate now; every later run refuses a different one.
  const chain = spawnSync(c.openssl, ["s_client", "-starttls", "postgres", "-connect", `${c.db.host}:5432`, "-showcerts"], { input: "", encoding: "utf8", timeout: 30_000 }).stdout ?? "";
  const root = chain.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g)?.at(-1);
  if (!root) throw new Error("Couldn't reach the database.");
  writeFileSync(join(HOME, "database-ca.pem"), `${root}\n`);

  writeFileSync(join(HOME, "config.json"), JSON.stringify(c, null, 2), { mode: 0o600 });
  console.log("\nMaking the first backup…");
  console.log(await backUp(c, day(new Date())));

  const script = join(HOME, "backup.mts");
  copyFileSync(realpathSync(process.argv[1]), script);
  mkdirSync(dirname(agentFile), { recursive: true });
  writeFileSync(agentFile, plist(realpathSync(process.execPath), script, join(HOME, "backup.log")));
  spawnSync("/bin/launchctl", ["bootout", `${domain}/${LABEL}`]);
  run("/bin/launchctl", ["bootstrap", domain, agentFile]);
  console.log(`\nDone. Backups go to ${c.folder} every day.`);
  if (existsSync(key)) console.log(`Now move "${basename(key)}" from your home folder into your password manager, with the passphrase, and give one flatmate a copy of both. Without them no backup can ever be opened.`);
}
export function makeKey(c: Pick<Config, "openssl">, key: string, pub: string, pass: string) {
  run(c.openssl, ["req", "-x509", "-newkey", "rsa:4096", "-keyout", key, "-out", pub, "-days", "36500", "-subj", "/CN=OOO backup recovery", "-passout", "env:OOO_PASS"], { OOO_PASS: pass });
  chmodSync(key, 0o600);
}

function statusCommand() {
  const c = config();
  const all = backups(c);
  const newest = all.at(-1);
  if (!newest) return console.log("No backups yet.");
  const files = readdirSync(join(c.folder, "files")).length;
  const bytes = [...all.map((d) => join(c.folder, `${d}.backup`)), ...readdirSync(join(c.folder, "files")).map((f) => join(c.folder, "files", f))].reduce((n, f) => n + statSync(f).size, 0);
  console.log(`Newest: ${newest} (${Math.round(hoursOld(c, newest))} hours ago). ${all.length} backups and ${files} files, ${(bytes / 1e6).toFixed(1)} MB, in ${c.folder}.`);
  const on = spawnSync("/bin/launchctl", ["print", `${domain}/${LABEL}`]).status === 0;
  console.log(on ? "The daily job is on." : "The daily job is OFF.");
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const opts: Record<string, string | undefined> = {};
  const plain: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === "--if-due") opts.ifDue = "1";
    else if (rest[i].startsWith("--")) opts[rest[i].slice(2)] = rest[++i];
    else plain.push(rest[i]);
  }
  if (cmd === "setup") return setupCommand(opts);
  if (cmd === "run") return runCommand(!!opts.ifDue);
  if (cmd === "status") return statusCommand();
  if (cmd === "restore") return restoreCommand(plain[0], opts.key ?? join(homedir(), "OOO recovery key.pem"), opts.keep);
  if (cmd === "remove") {
    spawnSync("/bin/launchctl", ["bootout", `${domain}/${LABEL}`]);
    rmSync(agentFile, { force: true });
    return console.log("The daily job is off. Your backups are still there.");
  }
  console.log("Use one of: setup, run, status, restore, remove. See docs/BACKUPS.md.");
}
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href)
  main().catch((e: Error) => {
    console.error(e.message);
    process.exitCode = 1;
  });
