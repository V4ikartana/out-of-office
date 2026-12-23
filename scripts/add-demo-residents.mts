/**
 * Dev-only: add demo residents to a DEMO household so shared features can be tried by one person.
 * Server-side only, uses the secret key. Never available in the UI.
 *
 * Guards: refuses NEXT_PUBLIC_APP_ENV=prod, refuses households not marked is_demo, and only creates
 * `demo-resident-<letter>@example.test` accounts (a reserved domain: no email can ever reach anyone).
 * Accounts are created pre-confirmed via the admin API, so NO email is sent.
 *
 * These residents skip the invitation and consent flow on purpose: they are fixtures, not people.
 * Each membership is written to the audit log with via = 'system' so this stays visible.
 *
 * Usage:
 *   npm run demo:residents -- --household "OOO Dev" [--count 2] [--dry-run]
 */
import { createClient } from "@supabase/supabase-js";
import { parseArgs } from "node:util";

function fail(msg: string): never {
  console.error(`✖ ${msg}`);
  process.exit(1);
}

const { values } = parseArgs({
  options: {
    household: { type: "string" },
    count: { type: "string", default: "2" },
    "dry-run": { type: "boolean", default: false },
  },
});

const env = process.env.NEXT_PUBLIC_APP_ENV ?? "local";
if (env === "prod") fail("Refusing to run with NEXT_PUBLIC_APP_ENV=prod. Demo residents never go into production.");

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? fail("NEXT_PUBLIC_SUPABASE_URL is not set (use --env-file=.env.local)");
const secret = process.env.SUPABASE_SECRET_KEY ?? fail("SUPABASE_SECRET_KEY is not set");

const name = (values.household ?? "").trim();
if (!name) fail("--household is required");
const count = Number(values.count);
if (!Number.isInteger(count) || count < 1 || count > 5) fail("--count must be 1–5");
const dryRun = values["dry-run"];

const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

async function findUserId(email: string): Promise<string | null> {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) fail(`Could not list users: ${error.message}`);
    const hit = data.users.find((u) => u.email?.toLowerCase() === email);
    if (hit) return hit.id;
    if (data.users.length < 200) return null;
  }
  return null;
}

async function main() {
  console.log(`\nOOO demo residents — ${env} — ${new URL(url).host}${dryRun ? " — DRY RUN (no writes)" : ""}`);
  const { data: hh, error } = await db.from("households").select("id, status, is_demo").eq("name", name).maybeSingle();
  if (error) fail(`Could not query households: ${error.message}`);
  if (!hh) fail(`No household named "${name}"`);
  if (!hh.is_demo) fail(`"${name}" is a real household. Demo residents only go into demo households.`);
  if (hh.status !== "active") fail(`"${name}" is ${hh.status}; add demo residents once it's active.`);

  // Letters start at B: the person running this is resident A.
  const plan = await Promise.all(
    Array.from({ length: count }, async (_, i) => {
      const letter = String.fromCharCode(66 + i);
      const email = `demo-resident-${letter.toLowerCase()}@example.test`;
      return { letter, email, userId: await findUserId(email) };
    }),
  );
  for (const p of plan) console.log(`  Demo Resident ${p.letter} <${p.email}>: ${p.userId ? "account exists" : "account will be created (no email sent)"}`);
  if (dryRun) {
    console.log(`  would add them to household ${hh.id}`);
    console.log("✔ Dry run complete. Nothing was written.\n");
    return;
  }

  for (const p of plan) {
    if (!p.userId) {
      const { data, error: cErr } = await db.auth.admin.createUser({
        email: p.email,
        email_confirm: true,
        user_metadata: { demo: true },
      });
      if (cErr) fail(`Could not create ${p.email}: ${cErr.message}`);
      p.userId = data.user.id;
    }
    const displayName = `Demo Resident ${p.letter}`;
    const { error: pErr } = await db.from("profiles").upsert({ id: p.userId, display_name: displayName }, { onConflict: "id" });
    if (pErr) fail(`Could not save profile for ${p.email}: ${pErr.message}`);

    const { data: existing } = await db.from("memberships").select("id, status").eq("household_id", hh.id).eq("user_id", p.userId).maybeSingle();
    if (existing?.status === "active") {
      console.log(`  ${displayName}: already a resident`);
      continue;
    }
    const { error: mErr } = existing
      ? await db.from("memberships").update({ status: "active", left_at: null }).eq("id", existing.id)
      : await db.from("memberships").insert({ household_id: hh.id, user_id: p.userId, status: "active" });
    if (mErr) fail(`Could not add ${displayName}: ${mErr.message}`);
    const { error: aErr } = await db.from("audit_events").insert({
      household_id: hh.id,
      actor_id: null,
      action: "membership.demo_added",
      entity_type: "membership",
      entity_id: p.userId,
      summary: `${displayName} added as a demo fixture (no invitation, no consent: not a real person)`,
      via: "system",
    });
    if (aErr) fail(`Added ${displayName}, but the audit entry failed: ${aErr.message}`);
    console.log(`  ${displayName}: added`);
  }
  console.log(`✔ Done. Nobody was emailed. These accounts can't sign in unless someone requests a link for them.\n`);
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
