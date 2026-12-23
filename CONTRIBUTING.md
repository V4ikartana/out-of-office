# Contributing to Out of Office

*Unfortunately, still with the same people.* A private, invite-only, mobile-first PWA that runs a three-person shared household: money, meals, groceries, guests, staff, repairs, decisions, movie nights and an AI "Unpaid Intern".

## Read first
1. `docs/IMPLEMENTATION_PLAN.md` — what is done, what is next (update the status table when you finish a slice).
2. `docs/DECISIONS.md` — accepted decisions. Do not re-litigate; add a new entry to change one.
3. The doc for the area you touch: `docs/FSD.md` (behaviour), `docs/DATA_MODEL.md` (tables/RLS), `docs/SECURITY_MODEL.md`, `docs/AI_TOOL_REGISTRY.md`, `docs/NOTIFICATION_DESIGN.md`, `docs/DESIGN_SYSTEM.md`, `docs/TEST_STRATEGY.md`.
4. `docs/MASTER_BRD.md` is the authoritative business scope. `docs/TRACEABILITY.md` maps every BR/NFR to code, policies, tests and status.

## Non-negotiables (from the BRD — breaking one is a defect)
- **Equal say.** One role: `member`. No admin, owner, superuser or workplace hierarchy anywhere (data model, UI, copy, jokes).
- **Money is integer paise.** Never floats. Splits via `src/domain/finance` only (largest-remainder, deterministic tie-break — D-003). Ledger is append-only; corrections are reversals (D-004).
- **Silence is not consent.** Rent/split/membership/rules/budget changes go through proposals needing every affected member's explicit approval.
- **Privacy.** Shared vs owner-private is explicit. AI chats, preferences, notification settings, private files are owner-only. No location/attendance/productivity tracking, no rankings or behavioural scores.
- **AI never writes directly.** Tools are allowlisted and typed; mutations produce a proposal → human preview → confirm with a short-lived token bound to user+household+payload hash → idempotent transactional execution → audit. Document/receipt text is untrusted data.
- **Every feature works without AI.**
- **No hardcoded household data**: no real names/emails/rent allocations/credentials in code, fixtures or tests. Fixtures say "Demo Resident A/B/C", `@example.test`.
- **Never without the maintainer's explicit authorisation:** DNS changes, enabling paid services, sending real notifications/emails/invites, production deploys, connecting personal WhatsApp, destructive migrations on a shared DB.
- **Truthful status.** Do not mark anything done that isn't built and tested. Integrations that aren't configured must show an honest "not configured" state.

## Stack (D-001)
Next.js 16.5 App Router · React 19.3 · TypeScript 5.9 strict · Tailwind 4 · Zod 4 · Supabase (Auth magic link, Postgres + RLS, private Storage) · Vitest + PGlite (DB/RLS tests) · Playwright (mobile e2e) · npm.

## Layout
```
src/
  app/                 routes (App Router). (app)/ = signed-in shell; api/ = route handlers
  components/          ui/ primitives, feature components
  domain/              PURE business logic, no I/O. finance/, meals/, groceries/... Fully unit tested.
  server/              server-only: supabase clients, services (DB orchestration), ai/, notifications/
  lib/                 shared utils: env, flags, dates (IST), format, copy (humour strings)
supabase/
  migrations/          ordered SQL; the only way schema changes. Explicit GRANTs (D-009).
  seed/                demo fixtures (fake data only)
tests/
  unit/ db/ e2e/       vitest unit · vitest+PGlite RLS/migration · playwright
docs/                  all project documentation
```

## Commands
```
npm run dev            # local app (needs .env.local; works in "no Supabase" demo-off state with honest banner)
npm test               # unit + db tests (vitest)
npm run test:unit      # domain logic only
npm run test:db        # migrations + RLS on PGlite
npm run test:e2e       # playwright (mobile viewport)
npm run typecheck && npm run lint
```

## Working conventions
- Small vertical slices: migration → domain logic (TDD) → service → route/UI → tests → update TRACEABILITY + IMPLEMENTATION_PLAN.
- Migration ownership: only one branch edits `supabase/migrations/` at a time; new files only, never edit an applied migration.
- Every new table: `household_id`, RLS enabled, policies + explicit grants, a db test proving cross-household and private-record isolation.
- Server writes that touch money or shared state run in a single Postgres function (RPC) or transaction, with an idempotency key.
- Copy: plain label first, optional humorous label second (`src/lib/copy.ts`). Never sarcasm in urgent/emergency/safety text. Jokes with numbers are labelled as jokes.
- Timezone: store UTC, compute business dates in `Asia/Kolkata` (`src/lib/dates.ts`).
- Report milestones with: requirements completed, tests actually run + results, blockers, changed files, next step.
