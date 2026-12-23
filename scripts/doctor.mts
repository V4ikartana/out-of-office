/**
 * Checks a new setup and says what is missing, one line per item. Prints no secret values.
 *
 * Usage:  npm run doctor            (reads .env.local)
 */
type Level = "ok" | "warn" | "fail";
const marks: Record<Level, string> = { ok: "✔", warn: "!", fail: "✖" };
const lines: { level: Level; text: string }[] = [];
const say = (level: Level, text: string) => lines.push({ level, text });
const env = process.env;
const set = (k: string) => (env[k] ?? "").trim().length > 0;

// 1. Node
const major = Number(process.versions.node.split(".")[0]);
say(major >= 22 ? "ok" : "fail", `Node ${process.versions.node}${major >= 22 ? "" : " (need 22 or newer)"}`);

// 2. Required settings
const required = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY", "NEXT_PUBLIC_APP_URL"];
const missing = required.filter((k) => !set(k));
say(missing.length ? "fail" : "ok", missing.length ? `Missing in .env.local: ${missing.join(", ")} (copy .env.example)` : "Required settings are present");
if (set("SUPABASE_SECRET_KEY") && env.SUPABASE_SECRET_KEY === env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)
  say("fail", "SUPABASE_SECRET_KEY must be the secret key, not the publishable one");

// 3. Supabase reachable, sign-up closed, database set up
const url = (env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "");
async function get(path: string, key: string) {
  return fetch(`${url}${path}`, { headers: { apikey: key, authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000) });
}
if (url && set("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY")) {
  try {
    const r = await get("/auth/v1/settings", env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
    if (!r.ok) say("fail", `Supabase Auth answered ${r.status}: check the URL and publishable key`);
    else {
      const s = (await r.json()) as { disable_signup?: boolean; external?: { email?: boolean } };
      say("ok", "Supabase is reachable");
      say(s.external?.email === false ? "fail" : "ok", s.external?.email === false ? "Email sign-in is off: turn on the Email provider in Supabase Auth" : "Email sign-in is on");
      say(s.disable_signup ? "ok" : "warn", s.disable_signup ? "Public sign-up is off (invite-only)" : "Public sign-up is ON: turn off \"Allow new users to sign up\" in Supabase Auth, OOO is invite-only");
    }
  } catch (e) {
    say("fail", `Could not reach Supabase: ${(e as Error).message}`);
  }
}
if (url && set("SUPABASE_SECRET_KEY")) {
  try {
    // Only "table not found" means an empty database. A permission error still proves the table exists, but
    // then the setup scripts can't use it: that is a database without migration 0060.
    const r = await get("/rest/v1/households?select=id&limit=1", env.SUPABASE_SECRET_KEY!);
    const body = r.ok ? null : ((await r.json().catch(() => ({}))) as { code?: string; message?: string });
    if (r.status === 401) say("fail", "Supabase refused SUPABASE_SECRET_KEY: copy the secret key again");
    else if (body?.code === "PGRST205" || r.status === 404) say("fail", "Database is empty: run `npm run db:sql` and paste supabase/setup.sql into the SQL editor");
    else if (r.ok) say("ok", "Database is set up (households table found)");
    else if (body?.code === "42501") say("warn", "Database is set up, but the server key can't read it, so `npm run bootstrap` would fail: run supabase/migrations/20261224006000_server_key_tables.sql in the SQL editor");
    else say("fail", `Database check answered ${r.status}: ${body?.message ?? "unknown error"}`);
  } catch (e) {
    say("fail", `Database check failed: ${(e as Error).message}`);
  }
}

// 4. Optional features (each works off; the app says "not configured" honestly)
const ai = env.AI_PROVIDER ?? "disabled";
if (ai === "disabled") say("ok", "AI Intern: off (optional)");
else {
  const aiMissing = ["AI_API_KEY", "AI_MODEL", "AI_BASE_URL"].filter((k) => ai === "openai_compatible" && !set(k));
  if ((env.AI_ACTION_SECRET ?? "").length < 32) aiMissing.push("AI_ACTION_SECRET (32+ characters)");
  say(aiMissing.length ? "fail" : "ok", aiMissing.length ? `AI Intern (${ai}) needs: ${aiMissing.join(", ")}` : `AI Intern: ${ai}`);
}
if (env.PUSH_ENABLED === "true") {
  const p = ["NEXT_PUBLIC_VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"].filter((k) => !set(k));
  say(p.length ? "fail" : "ok", p.length ? `Push needs: ${p.join(", ")} (npx web-push generate-vapid-keys)` : "Push: on (also needs the two Vault secrets, see README)");
} else say("ok", "Push notifications: off (optional)");
if (set("MCP_GATEWAY_KEY")) {
  const m = ["MCP_GATEWAY_KEY", "AI_ACTION_SECRET"].filter((k) => (env[k] ?? "").length < 32);
  say(m.length ? "fail" : "ok", m.length ? `AI apps (MCP) need 32+ characters in: ${m.join(", ")}` : "AI apps (MCP): on (also needs Supabase's OAuth server and the key's fingerprint, see README)");
} else say("ok", "AI apps (MCP): off (optional)");
say("ok", set("TMDB_READ_TOKEN") ? "Movie posters (TMDB): on" : "Movie posters (TMDB): off (optional)");

for (const l of lines) console.log(`${marks[l.level]} ${l.text}`);
const fails = lines.filter((l) => l.level === "fail").length;
const warns = lines.filter((l) => l.level === "warn").length;
console.log(fails ? `\n${fails} thing(s) to fix before OOO will work.` : warns ? `\nReady, with ${warns} warning(s).` : "\nAll set. Next: npm run dev");
process.exit(fails ? 1 : 0);
