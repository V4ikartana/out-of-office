<p align="center">
  <img src="docs/images/hero.png" alt="Out of Office: the home screen draws the flat as four rooms, and the rooms that need you have their lights on" width="100%">
</p>

# Out of Office

**A private home for the flat you share.** Rent, shared bills, groceries, meals, guests, repairs and house decisions in one app that installs on your phone. You run your own copy, and your flat's data stays in your own database.

*Unfortunately, still with the same people.*

[![CI](https://github.com/V4ikartana/out-of-office/actions/workflows/ci.yml/badge.svg)](https://github.com/V4ikartana/out-of-office/actions/workflows/ci.yml)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-3c7a00)](LICENSE)

[Deploy it](docs/DEPLOYMENT.md) · [Try it on your computer](#try-it-on-your-computer) · [Features](#what-it-does) · [Architecture](#architecture) · [Security](#security-and-privacy) · [Limitations](#known-limitations)

> **Status:** early. One household uses it every day. Expect rough edges. Built for India: rupees, IST and UPI hand-off links.

https://github.com/user-attachments/assets/705eacaa-7036-4dde-9e39-f5f59b46a901

<p align="center"><sub>The launch film, 76 seconds, best with sound. <a href="https://github.com/V4ikartana/out-of-office/releases/tag/v0.1.0">Full quality and captions</a>. Voice and sound effects made with <a href="https://elevenlabs.io">ElevenLabs</a>.</sub></p>

## See it

| When a room needs you, its light is on | Everyone agrees, or nothing happens | Your own AI drafts, you confirm |
|---|---|---|
| <img src="docs/images/home.png" alt="Home screen: a cutaway of the flat with four lit rooms, each saying what is waiting" width="260"> | <img src="docs/images/decision.png" alt="A decision to buy a dishwasher: two of three residents have agreed, with an I agree button" width="260"> | <img src="docs/images/draft.png" alt="A draft from a resident's AI app, two grocery items, waiting for the resident to press Confirm" width="260"> |

The names and amounts are invented.

## What it does

- **Money without arguments.** Rent shares, shared expenses with equal, fixed, percentage, weighted or item splits, and a "who pays whom" plan. Money is stored in whole paise, so a ₹1,249 bill split three ways still adds up to ₹1,249. Mistakes are reversed, never edited away.
- **Equal say.** Every resident has the same single role. Rent, splits, membership, house rules and budgets change only when every affected resident approves. Silence is not consent.
- **A home screen that is a home.** The flat is drawn as a cutaway: rooms light up when something needs you, and it dresses up for festivals and birthdays. Sounds, motion and decorations can each be switched off.
- **The house, organised.** Groceries and pantry, meal plans, guest notices, household staff, repairs with photos, service contacts, emergency numbers, polls, an asset register, a document vault, movie night, and a move-out flow with deposit settlement.
- **Knows when you're out.** "I'm away" takes you out of every meal between two dates. Days off suggest long weekends, and birthdays get a planning space the birthday person can't see until the day.
- **Private by default.** Shared and owner-only records are explicit. There is no location, attendance or productivity tracking of residents, and no rankings.
- **AI is optional and never writes on its own.** Use the built-in "Unpaid Intern", or connect Claude, ChatGPT or another app that supports MCP. It sees only what you can see, and changes nothing until you confirm. Every feature works with AI off.

## Put it online

You need a Supabase account, a Vercel account and an email sender. The **[deployment guide](docs/DEPLOYMENT.md)** covers every step, with a checklist and a troubleshooting table. In short:

1. Create a Supabase project and copy its three keys into `.env.local`.
2. Create the database: `npx supabase db push --remote="$DB_URL"`.
3. Import your copy into Vercel and add five environment variables.
4. Turn off public sign-up, add your address, and connect your email sender.
5. Run `npm run doctor`, then `npm run bootstrap` for one invite link per flatmate.

## Try it on your computer

You need Node.js 22 or newer and a free [Supabase](https://supabase.com) project that you don't mind deleting.

```bash
git clone https://github.com/V4ikartana/out-of-office.git
cd out-of-office
npm install
cp .env.example .env.local
```

1. Copy the project's URL, publishable key and secret key (Supabase → Project Settings → API keys) into `.env.local`.
2. Create the database, using the connection string from Supabase → **Connect → Session pooler**. The first command waits for you to paste it and shows nothing:

   ```bash
   read -rs DB_URL
   ```

   ```bash
   npx supabase db push --remote="$DB_URL"
   ```

3. In Supabase → Authentication, turn off "Allow new users to sign up", and set the Site URL to `http://localhost:3000` with `http://localhost:3000/**` as a Redirect URL.
4. Check the setup, then create a demo household with yourself as its only founder:

   ```bash
   npm run doctor
   ```

   ```bash
   npm run bootstrap -- --household "Demo Flat" --founder you@example.com
   ```

   Use the email address of your Supabase account. Supabase's built-in sender writes only to members of your Supabase team.

5. Start the app, open the invite link it printed, and sign in with the emailed link in the same browser:

   ```bash
   npm run dev
   ```

6. Once you have accepted the invite, add two pretend flatmates so there is someone to split a bill with:

   ```bash
   npm run demo:residents -- --household "Demo Flat"
   ```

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

## Architecture

AI is one way in, not a shortcut past the rules. An assistant can read what its resident can read, and draft. Only a person's yes turns a draft into a change.

```mermaid
flowchart TB
    R(["Resident"])
    A["Resident's own AI app<br/>Claude, ChatGPT, other MCP apps"]

    subgraph APP["Next.js 16 app on Vercel"]
        UI["Phone app (PWA)<br/>screens and forms"]
        INT["Unpaid Intern<br/>built-in assistant, optional"]
        MCP["MCP server<br/>/api/mcp"]
        T["30 allowlisted tools<br/>14 read, 16 only draft"]
        D["Draft with an exact preview"]
        OK{"Does the<br/>resident confirm?"}
    end

    subgraph DB["Supabase"]
        RLS["Row-level security<br/>on every table"]
        FN["Postgres functions<br/>one transaction per change"]
        VOTE["Proposals<br/>everyone affected must agree"]
        PG[("Postgres<br/>append-only money ledger, audit log")]
    end

    R --> UI
    R --> A
    UI --> INT
    A -- "OAuth, as that resident" --> MCP
    INT --> T
    MCP --> T
    T -- "read" --> RLS
    T -- "draft" --> D
    D --> OK
    OK -- "yes: signed, short-lived, one use" --> FN
    OK -- "no" --> X["Nothing changes"]
    UI -- "read" --> RLS
    UI -- "write" --> FN
    UI -- "rent, splits, rules, members" --> VOTE
    VOTE -- "all agreed" --> FN
    RLS --> PG
    FN --> PG
```

- **One set of tools.** The Intern and outside AI apps run the same code with the same checks, signed in as the resident. Neither can approve a proposal, vote or make a payment.
- **Consent is per person.** Each resident switches AI on for themselves, and can disconnect an app at any time.
- **The database enforces the rules.** Membership checks, row-level security and money rules live in Postgres, so a bug in a screen can't skip them.
- **Business logic is plain TypeScript.** Splits, balances and dates live in `src/domain`, with no input or output, and are unit tested.

Go deeper: [architecture](docs/ARCHITECTURE.md), [AI tools](docs/AI_TOOL_REGISTRY.md), [security model](docs/SECURITY_MODEL.md), [decisions](docs/DECISIONS.md). There is also an [interactive diagram](docs/diagrams/ooo-architecture.html) to download and open in a browser.

## Update an install

Back up, pull, `npm install`, then run `npx supabase db push --remote="$DB_URL"` again: it applies only the new migrations. Details, and the route for installs made in the SQL editor, are in the [deployment guide](docs/DEPLOYMENT.md#update-an-install).

## Development

```bash
npm run dev          # local app on http://localhost:3000
npm run check        # typecheck + lint + unit and database tests
npm run test:db      # migrations and row-level security on an in-memory Postgres (PGlite)
npm run test:e2e     # Playwright on a phone-sized screen; needs a dev Supabase project with demo residents
```

The database tests need no Supabase account: they apply every migration to an in-memory Postgres. Schema changes go in new files under `supabase/migrations`; never edit one that has been applied. Read [`CONTRIBUTING.md`](CONTRIBUTING.md) for the project's rules (equal permissions, money in paise, no hard-coded household data).

## Security and privacy

To report a problem, see [`SECURITY.md`](SECURITY.md).

- Keys live only in `.env.local` and your hosting settings. `.env*` files are ignored by git.
- The publishable key is meant for the browser; row-level security protects every table. The secret key is used only by server code and the maintainer scripts.
- Private files are stored in private buckets and served through short-lived signed links.
- There is no admin role and no admin screen. Whoever runs the infrastructure can reach the database, so tell your housemates who that is.

## Known limitations

- Built for one household per deployment, in India (rupees, IST). Other currencies and time zones are not supported.
- Each person who runs a copy looks after their own hosting, email sender, backups and updates.
- The backup script runs on macOS only. Restoring into a new Supabase project is documented but has not been rehearsed.
- Connecting AI apps uses Supabase's OAuth server, which is in beta.
- Push notifications on iPhone need iOS 16.4 or newer, with the app added to the Home Screen.

## Contributing

Bug reports with steps to repeat them, and small focused pull requests, are welcome. Bring feature ideas and integration requests to [Discussions](https://github.com/V4ikartana/out-of-office/discussions/categories/ideas). Start with [`CONTRIBUTING.md`](CONTRIBUTING.md). Two rules never bend: every resident is equal, and money is never a float.

## Licence

[MIT](LICENSE) © 2026 Vaikartana. The licence covers the code and documentation. The launch film is not included in it. What changed in each version is in the [changelog](CHANGELOG.md).
