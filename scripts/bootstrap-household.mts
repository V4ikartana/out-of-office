/**
 * Maintainer bootstrap (D-013): create a household in `forming` state with founding invitations.
 * Server-side only, uses the secret key. Never available in the UI — no hidden superuser.
 *
 * Sends NO email. Auth users are created pre-confirmed via the admin API, and invite links are
 * printed to this terminal for the maintainer to share personally. Each founder signs in with a
 * magic link (requested by themselves) and accepts their own invitation in the app.
 *
 * Usage:
 *   npm run bootstrap:dev -- --household "Dev Household" --founder a@example.com [--founder b@...] [--dry-run]
 * Options:
 *   --household <name>   household display name (1–80 chars)
 *   --founder <email>    repeat 1–6 times; personal emails of founding residents
 *   --real               mark as a real (non-demo) household; default is demo
 *   --dry-run            validate and print the plan; write nothing
 *   --production         required to run against production (NEXT_PUBLIC_APP_ENV=prod); only with the
 *                        household's explicit authorisation, and only for a real household (implies --real)
 */
import { createClient } from "@supabase/supabase-js";
import { parseArgs } from "node:util";
import { generateInviteToken, hashInviteToken, inviteUrl } from "../src/server/invitations/token.ts";

function fail(msg: string): never {
  console.error(`✖ ${msg}`);
  process.exit(1);
}

const { values } = parseArgs({
  options: {
    household: { type: "string" },
    founder: { type: "string", multiple: true },
    real: { type: "boolean", default: false },
    "dry-run": { type: "boolean", default: false },
    production: { type: "boolean", default: false },
  },
});

const env = process.env.NEXT_PUBLIC_APP_ENV ?? "local";
if (env === "prod" && !values.production) fail("Refusing to run with NEXT_PUBLIC_APP_ENV=prod without --production. Production bootstrap needs the household's explicit authorisation.");
if (values.production && env !== "prod") fail("--production was given but NEXT_PUBLIC_APP_ENV is not prod: check which project these settings point at.");
if (values.production) values.real = true; // never a demo household on production

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? fail("NEXT_PUBLIC_SUPABASE_URL is not set (use --env-file=.env.local)");
const secret = process.env.SUPABASE_SECRET_KEY ?? fail("SUPABASE_SECRET_KEY is not set");
const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

const name = (values.household ?? "").trim();
if (name.length < 1 || name.length > 80) fail("--household is required (1–80 characters)");
const founders = [...new Set((values.founder ?? []).map((e) => e.trim().toLowerCase()))];
if (founders.length < 1 || founders.length > 6) fail("Give between 1 and 6 --founder emails");
for (const e of founders) if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) fail(`Not an email address: ${e}`);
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
  console.log(`\nOOO bootstrap — ${env} — ${new URL(url).host}${dryRun ? " — DRY RUN (no writes)" : ""}`);
  console.log(`Household: "${name}" (${values.real ? "real" : "demo"})`);

  // Reuse an existing household with the same name, so re-running only adds what's missing.
  const { data: existing, error: hhErr } = await db.from("households").select("id, status").eq("name", name).maybeSingle();
  if (hhErr) fail(`Could not query households: ${hhErr.message}`);
  if (existing && existing.status !== "forming") {
    fail(`"${name}" is already ${existing.status}. New members of an active household need an approved proposal, not this script.`);
  }

  const plan = await Promise.all(founders.map(async (email) => ({ email, userId: await findUserId(email) })));
  for (const p of plan) console.log(`  founder ${p.email}: ${p.userId ? "account exists" : "account will be created (no email sent)"}`);
  if (dryRun) {
    console.log(existing ? `  would reuse household ${existing.id}` : "  would create household (status: forming)");
    console.log("✔ Dry run complete. Nothing was written.\n");
    return;
  }

  let householdId = existing?.id as string | undefined;
  if (!householdId) {
    const { data, error } = await db.from("households").insert({ name, status: "forming", is_demo: !values.real }).select("id").single();
    if (error) fail(`Could not create household: ${error.message}`);
    householdId = data.id as string;
  }

  console.log("\nInvite links (one-time, expire in 7 days). Share each one personally with its owner:\n");
  for (const p of plan) {
    if (!p.userId) {
      // email_confirm: true → no confirmation email is sent; the account can only sign in by magic link.
      const { data, error } = await db.auth.admin.createUser({ email: p.email, email_confirm: true });
      if (error) fail(`Could not create account for ${p.email}: ${error.message}`);
      p.userId = data.user.id;
    }
    // Withdraw any earlier pending invite for this email so only the newest link works.
    await db.from("invitations").update({ status: "revoked" })
      .eq("household_id", householdId).eq("email", p.email).eq("status", "pending");
    const token = generateInviteToken();
    const { error } = await db.from("invitations").insert({
      household_id: householdId, email: p.email, token_hash: hashInviteToken(token), founding: true,
    });
    if (error) fail(`Could not create invitation for ${p.email}: ${error.message}`);
    console.log(`  ${p.email}\n    ${inviteUrl(appUrl, token)}\n`);
  }
  console.log(`✔ Household ${householdId} is forming. It becomes active once every founding invitation is accepted.\n`);
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
