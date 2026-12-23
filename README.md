# Out of Office (OOO)

*Unfortunately, still with the same people.*

A private, invite-only, mobile-first web app (PWA) that runs a shared flat for a small group of housemates: rent and shared expenses, settling up, groceries and pantry, meals, guests, household staff, repairs and service contacts, house decisions, movie nights, days off and birthdays, and an optional AI "Unpaid Intern". Built for India: money in rupees (stored as whole paise), dates in IST, UPI hand-off links.

> **Status:** early. One household runs it every day. Expect rough edges, and read the setup below before you invite anyone.

## What it does

- **Money without arguments.** Rent allocations, shared expenses with equal, fixed, percentage, weighted or item splits, card cashback that belongs to the shared bill, a running ledger and a "who pays whom" plan. The ledger is append-only: mistakes are reversed, never edited away.
- **Equal say.** Every resident has the same single role. Rent, splits, membership, house rules and budgets change only when every affected resident approves; silence is not consent.
- **The house, organised.** Groceries and pantry, meal plans and opt-outs, guest notices, staff and attendance, repairs with photos, service contacts and an emergency page, polls, an asset register, a private document vault, movie night, and a move-out flow with deposit settlement.
- **A home screen that is a home.** The flat is drawn as a cutaway: rooms light up when something needs you, and it dresses up for festivals and birthdays. Sounds, motion and decorations can each be switched off.
- **Knows when you're out.** "I'm away" takes you out of every meal between two dates. Days off suggest long weekends, and birthdays get a planning space the birthday person can't see until the day.
- **Private by default.** Shared and owner-only records are explicit. No location, attendance or productivity tracking; no rankings.
- **AI is optional and never writes on its own.** The Intern drafts a change; a resident sees a preview and confirms it. Every feature works with AI switched off.
- **Bring your own AI app.** Each resident can connect Claude, ChatGPT or another MCP app. It sees only what that resident can see, and changes nothing until they confirm.

## How it is built

Next.js 16 (App Router) on Vercel, with Supabase for sign-in, Postgres and file storage. Every table has row-level security, and every write that touches money or shared state runs inside one Postgres function. Business rules live in `src/domain` as pure, unit-tested TypeScript.

Diagrams: [system architecture](docs/diagrams/ooo-architecture.html) and [adding a service contact](docs/diagrams/ooo-add-contact.html) (download and open in a browser). The full design is in [`docs/`](docs).

## What you need

- Node.js 22 or newer, and npm
- A free [Supabase](https://supabase.com) account: one project for trying it out, a second one for your real household
- Optional: a [Vercel](https://vercel.com) account to put it online, an OpenAI-compatible AI key, a TMDB token for movie posters

## Quick start (local)

**1. Get the code**

```bash
git clone https://github.com/V4ikartana/out-of-office.git
cd out-of-office
npm install
cp .env.example .env.local
```

**2. Create a Supabase project** and copy its URL, publishable key and secret key (Project Settings → API keys) into the REQUIRED block of `.env.local`.

**3. Set up the database.** Build one SQL file from the migrations:

```bash
npm run db:sql
```

Open your Supabase project → SQL Editor, paste the contents of `supabase/setup.sql` and run it once on the empty project. If the editor struggles with the size, run it with `psql` and your project's connection string instead: `psql "<connection string>" -f supabase/setup.sql`.

**4. Set up sign-in** in Supabase → Authentication:

- **Sign In / Providers:** keep Email on, and turn **off** "Allow new users to sign up". OOO is invite-only.
- **URL Configuration:** set Site URL to your `NEXT_PUBLIC_APP_URL` and add `<NEXT_PUBLIC_APP_URL>/**` to the Redirect URLs.
- **Emails → Magic Link:** include `{{ .Token }}` in the template so residents get a code they can type on a phone. Supabase's built-in sender is only for testing (a few emails an hour, project members only); add a custom SMTP sender before inviting housemates.

**5. Check everything**

```bash
npm run doctor
```

It reports what is missing, one line per item, and never prints your keys.

**6. Create your household and run the app**

```bash
npm run bootstrap -- --household "Our Flat" --founder you@example.com --founder housemate@example.com
npm run dev
```

The bootstrap script sends no email. It creates the household, prints one invite link per founder for you to share yourself, and each person signs in at `http://localhost:3000` with their own email and accepts their own invite. Add `--dry-run` first to see what it will do.

To try shared features alone, mark nothing as real (the default is a demo household) and add two demo housemates: `npm run demo:residents -- --household "Our Flat"`.

## Put it online (Vercel)

1. Import the repository into Vercel (Next.js is detected).
2. Add the same settings from `.env.local` as Vercel environment variables, with `NEXT_PUBLIC_APP_URL` set to your `https://` address and `NEXT_PUBLIC_APP_ENV=prod`.
3. Use a **separate** Supabase project for the live household and repeat steps 3 and 4 there.
4. For the live household, create it with `npm run bootstrap -- --household "…" --founder … --production` from a `.env.local` that points at the live project. The script refuses to touch production without `--production`.

## Optional features

| Feature | Turn on with | Notes |
|---|---|---|
| AI Unpaid Intern | `AI_PROVIDER=openai_compatible`, `AI_API_KEY`, `AI_MODEL`, `AI_ACTION_SECRET` | Any OpenAI-compatible endpoint; defaults point at Google Gemini. Each resident opts in separately. `AI_PROVIDER=mock` tries it without a key. |
| Push notifications | `PUSH_ENABLED=true`, VAPID keys (`npx web-push generate-vapid-keys`) | In Supabase, turn on the `pg_net` extension (Database → Extensions) and add two Vault secrets: `ooo_push_sweep_url` = `<your https address>/api/push/sweep` and `ooo_push_sweep_secret` = 32+ random characters. `pg_cron` then calls the sweep every 5 minutes. |
| Residents' own AI apps (MCP) | `MCP_GATEWAY_KEY`, `AI_ACTION_SECRET` | Needs an `https://` address and a few steps in Supabase: see [Connect AI apps](#connect-ai-apps-mcp). Works without the Intern. |
| Daily backups | `npm run backup -- setup …` | Encrypted copies made by a Mac you own. Supabase's free plan has no automatic backups. See [`docs/BACKUPS.md`](docs/BACKUPS.md). |
| Movie posters | `TMDB_READ_TOKEN` | Free for non-commercial use, with attribution. |
| Hide a module | `NEXT_PUBLIC_FLAG_<MODULE>=false` | Pantry, maintenance, assets, vault, decisions, movies, offboarding. |

### Connect AI apps (MCP)

1. Make two different secrets with `openssl rand -base64 48`. Set them as `MCP_GATEWAY_KEY` and `AI_ACTION_SECRET` where the app runs. If the Intern is already on, keep its `AI_ACTION_SECRET`.
2. The database stores only a fingerprint of the gateway key. Work it out on your computer (it asks for the key without showing it):

   ```bash
   node -e 'const r=require("readline").createInterface({input:process.stdin,output:process.stderr,terminal:true});process.stderr.write("Gateway key: ");r._writeToOutput=()=>{};r.question("",k=>{r.close();console.log("\n"+require("crypto").createHash("sha256").update(k.trim()).digest("hex"))})'
   ```

   Then run this in the Supabase SQL Editor with the result: `insert into ooo_private.agent_gateway_keys (key_hash) values ('<fingerprint>');`
3. In Supabase → Authentication, open OAuth Server (beta), enable it, turn on "Allow Dynamic OAuth Apps", and set the Authorization Path to `/oauth/consent`. Tokens must use asymmetric signing keys, the default on new projects.
4. Redeploy. Each resident then goes to Profile → AI agents, switches it on for themselves and copies the address into their AI app.

Anyone can register an app under a trusted-looking name, so residents should allow only connections they started. The AI app's company sees whatever the app reads. To turn the feature off, remove `MCP_GATEWAY_KEY` and redeploy.

## Update an existing install

1. Back up first.
2. Note the last file in `supabase/migrations` that you have applied, then pull the new code and run `npm install`.
3. In the SQL Editor, run each newer migration file in order, one at a time. Don't paste `setup.sql` again: it is only for an empty project. Run `0051`, `0052` and `0053` straight after each other, because server requests fail between the last two.
4. Compare `.env.example` with your settings, run `npm run doctor`, and redeploy.

## Development

```bash
npm run dev          # local app on http://localhost:3000
npm run check        # typecheck + lint + unit and database tests
npm run test:db      # migrations and row-level security on an in-memory Postgres (PGlite)
npm run test:e2e     # Playwright on a phone-sized screen; needs a dev Supabase project with demo residents
```

The database tests need no Supabase account: they apply every migration to an in-memory Postgres. Schema changes go in new files under `supabase/migrations`; never edit one that has been applied. Read [`CONTRIBUTING.md`](CONTRIBUTING.md) for the project's rules (equal permissions, money in paise, no hard-coded household data).

## Security and privacy

- Keys live only in `.env.local` and your hosting settings. `.env*` files are ignored by git.
- The publishable key is meant for the browser; row-level security protects every table. The secret key is used only by server code and the maintainer scripts.
- Private files are stored in private buckets and served through short-lived signed links.
- There is no admin role and no admin screen. Whoever runs the infrastructure can reach the database, so tell your housemates who that is.

## Known limitations

- Built for one household per deployment, in India (rupees, IST). Other currencies and time zones are not supported.
- The database setup is a one-time paste. Updates are applied by hand, one migration file at a time.
- The backup script runs on macOS only. Restoring into a new Supabase project is documented but has not been rehearsed.
- Connecting AI apps uses Supabase's OAuth server, which is in beta.
- Push notifications on iPhone need iOS 16.4 or newer, with the app added to the Home Screen.

## Licence

[MIT](LICENSE) © 2026 Vaikartana
