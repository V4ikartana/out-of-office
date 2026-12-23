# Decision Log (ADR-lite)

Status keys: **Accepted** (build against it) · **Proposed** (default until a resident decides) · **Open** (needs residents/maintainer) · **Superseded**.
Every entry: context → decision → consequences. Never delete an entry; supersede it.

Provider facts below were checked on **2026-12-15** via public docs/third-party summaries. Re-verify on the official pages before enabling anything in production (see "Re-verify" notes).

---

## D-001 Stack — Accepted
Next.js 16.5 (App Router, React 19.3, TypeScript 5.9 — not TS 7, to stay inside Next's tested toolchain), Tailwind CSS 4, Zod 4, Supabase (Auth, Postgres, Storage, Realtime), npm. Modular monolith in one repo. No microservices, no Kubernetes, no vector store, no multi-agent runtime.
Note: Next 16 has breaking changes vs. older training data. Read `node_modules/next/dist/docs/` before using an unfamiliar API (see `AGENTS.md`).

## D-002 Money representation — Accepted
All amounts are **integer paise** (`bigint` in Postgres, `number` guarded by `Number.isSafeInteger` in TS; max safe ≈ ₹90 trillion). No floats anywhere in money paths. Percentages/weights are stored as integer basis points (1% = 100 bp) or integer weights. Display formatting is the only place paise become rupees.

## D-003 Deterministic rounding — Accepted
Splits use the **largest-remainder method**: everyone gets `floor(exact share)`; leftover paise go one each to participants with the largest fractional remainder; ties are broken by a deterministic key `fnv1a32(tieBreakSeed + ':' + userId) (pure, portable 32-bit FNV-1a so browser previews and server agree)` ascending, where `tieBreakSeed` is the expense id. Consequences: totals always match exactly; ₹1,000 / 3 → 333.34 / 333.33 / 333.33; the extra paisa does not systematically favour the same resident across expenses; the same expense always produces the same result.

## D-004 Ledger model — Accepted
Append-only `ledger_entries` (per member, signed paise; positive = household owes the member). Every financial transaction (expense, cashback confirmation, settlement, reversal, adjustment) writes a **balanced journal**: entries sharing a `journal_id` sum to exactly 0 (DB constraint trigger + engine test).
- Expense: each payer `+paid`; each beneficiary `−share`.
- Confirmed cashback (expense not yet settled): booked as a cashback journal: payer `−cashback`, beneficiaries `+share of cashback` (same rounding rule). Net effect equals splitting the net amount (BRD §3 example: Wi-Fi 1,000 − 250 → 250 each; payer net +500).
- Cashback confirmed **after** the period was settled: identical journal, marked `kind = cashback_adjustment` in the new period; the settled period is never rewritten.
- Only `status = credited` rewards hit the ledger. Expected/pending rewards are stored on `cashback_rewards` and shown as provisional only.
- Corrections = reversal journal (exact negation) + new journal. No UPDATE/DELETE on ledger rows (trigger-enforced).

## D-005 Settlement plan — Accepted
Net balances → greedy match of largest debtor to largest creditor. For n members this yields ≤ n−1 transfers (≤ 2 for three residents). Settlements are recorded manually (UPI/cash/bank), confirmed by the recipient, idempotent via a client-supplied idempotency key. UPI intent link (`upi://pay?...`) is a convenience prefill only; the app never executes payments.

## D-006 Equal permissions & governance — Accepted
One role only: `member`. No admin/owner/superuser role in the data model or UI. The technical maintainer's infrastructure access is disclosed in-app (Settings → "Who can see what") and confers no in-app authority. Sensitive shared configuration (rent allocation, recurring split, membership, house rules, budget commitments) changes only through a `proposal` that requires explicit `approve` from **every affected active member**; expiry = rejection, silence ≠ approval.
Bootstrap exception (Proposed, see D-013): a household in `forming` state.

## D-007 Auth — Accepted
Supabase Auth, email magic link (Google OAuth optional later). **Public sign-up disabled** in the Supabase project settings; accounts exist only through invitations. Membership in a household is checked server-side and by RLS on every query. Sessions via `@supabase/ssr` HTTP-only cookies.

## D-008 Hosting — Accepted (2026-12-16, see D-048)
Vercel **Hobby** for the Next.js app. Hobby is restricted to personal, non-commercial use — a private household tool with no ads/donations fits that. Custom domain `the household's subdomain` via CNAME **only after explicit authorisation** (no DNS changes made). Re-verify Vercel fair-use terms at deploy time.

## D-009 Database provider — Proposed
Supabase **Free** plan: two projects (`ooo-dev`, `ooo-prod`), never sharing secrets or data. Known limits (third-party summaries, 2026): ~500 MB DB, 1 GB storage, 5 GB egress, **projects pause after 7 days of inactivity**, **no automated backups on Free** → we ship our own encrypted scheduled export (NFR-06, see docs/OPERATIONS.md once written). Supabase now requires **explicit Postgres GRANTs** for PostgREST access on new projects; all migrations include explicit grants. Re-verify on supabase.com/pricing before creating prod.

## D-010 Scheduler — Superseded by D-047
Vercel Hobby cron is once-per-day with ±59 min precision — too coarse for reminders and push retries. Plan: Supabase `pg_cron` + `pg_net` calls `POST /api/cron/dispatch` (shared secret) every 5 minutes; Vercel daily cron as a fallback sweeper. Rejected: GitHub Actions every 15 min (≈2,880 min/month exceeds the 2,000 free private-repo minutes). Pure-SQL reminders (rent due, poll deadlines) are generated inside Postgres without the app. No LLM calls in cron (BR-AI-05).

## D-011 Notifications — Accepted
Transactional outbox (`event_outbox`) written in the same DB transaction as the domain change → fan-out to `notifications` (durable in-app inbox, recipients = affected members only) → web-push via VAPID (`web-push` lib) with retry/backoff and `delivery_attempts` log. Lock-screen text is privacy-safe by default. WhatsApp = user-triggered Web Share API / `wa.me` link / copy-text; we never claim delivery. Alexa = P2 spike, never a release blocker. **No real notifications are sent from dev**; the push sender is disabled unless `PUSH_ENABLED=true`.

## D-012 AI provider — Open (default: disabled)
Provider-independent adapter speaking the OpenAI-compatible Chat Completions + tools format (covers Groq, OpenRouter, Cerebras, local Ollama). Shipped providers: `disabled` (default), `mock` (deterministic, for tests/dev), `openai_compatible` (configured by env).
Candidate: **Groq `openai/gpt-oss-20b`** — cheap (third-party pricing ≈ $0.075/$0.30 per M tokens in/out), free tier exists without card; Groq docs say Zero Data Retention can be enabled by any customer. Must enable ZDR and verify the Services Agreement no-training clause before real household data is sent.
Rejected for real data: **Gemini API unpaid tier** — current terms allow Google to use unpaid-tier content to improve products (except EEA/CH/UK). India is not exempt.
Hard app-side quota (requests/tokens per user per day, monthly household ceiling) independent of provider billing. Residents must consent before enabling.

## D-013 Household bootstrap — Proposed
A household is created by a maintainer CLI script (`scripts/bootstrap-household.mts`, server-side, never in UI) in `forming` state with N founding invitations listed at creation. While `forming`, founding invitations can be accepted without a proposal; once all founders accept (or the founders unanimously vote to activate) the household becomes `active` and all membership changes require proposals. This avoids a hidden superuser while solving the chicken-and-egg of the first member.

## D-014 RLS testing without Docker — Accepted
Docker and the Supabase CLI local stack are not installed on the dev machine. Migrations and RLS policies are tested against **PGlite** (Postgres compiled to WASM) with a minimal `auth` schema stub (`auth.uid()` reading `request.jwt.claims`) and the `authenticated`/`anon` roles. Same SQL files as production. A second test tier against a real Supabase dev project runs once credentials exist (`npm run test:db:remote`). Limitations recorded in docs/TEST_STRATEGY.md.

## D-015 Fixtures & personal data — Accepted
Dev/demo fixtures use obviously fake identities ("Demo Resident A/B/C", `@example.test` emails) and rent figures that are *not* the BRD proposals. No real emails, addresses, receipts, keys or allocations in Git. The BRD in `docs/MASTER_BRD.md` uses placeholders.

## D-016 Offline — Accepted
Offline shell + read-only cached app shell. Private API responses and receipts are **never** cached by the service worker (`Cache-Control: private, no-store`; SW only caches hashed static assets and the offline page). Writes are not queued offline at launch; forms show "You're offline — nothing was saved" instead of pretending. Duplicate submission protection via idempotency keys.

## D-017 Feature flags — Accepted
Env-driven flags (`NEXT_PUBLIC_FLAG_*` for UI visibility, server flags for capability) defined in `src/lib/flags.ts`. P1 modules ship behind flags until their tests pass; P2 (Alexa, WhatsApp API) default off.

## D-018 Timezone — Accepted
All timestamps stored as `timestamptz` UTC; all business dates (due dates, meal days, "today") computed in `Asia/Kolkata`. Meal days and bill due dates are `date` columns interpreted in IST.

## D-019 AI provider: Gemini API free tier — Accepted (2026-12-16, supersedes the "rejected" note in D-012)
The household accepted the Gemini API unpaid tier. Recorded trade-off: under the current Gemini API Additional Terms, unpaid-tier prompts and responses may be used by Google to improve its products (the EEA/CH/UK exemption does not apply in India). Mitigations we keep regardless: data minimisation in context (only the fields a tool needs; no receipts/lease/ID documents unless the user attaches them; card/account numbers redacted), first-names-or-initials only, private chats owner-only, and the per-resident AI consent record (`consent_records.kind = ai_assistant`) must disclose this term before first use. Integration: the existing `openai_compatible` adapter against `https://generativelanguage.googleapis.com/v1beta/openai/` (function calling supported). Model id is configuration (`AI_MODEL`, candidate a current Flash-Lite model) and is verified via the provider's model list when the key is added; free-tier rate limits are read from AI Studio, not hardcoded. App-side quotas (BR-AI-06) still apply. Switching to a paid/ZDR provider later is an env change.

## D-020 Supabase API keys — Accepted
The dev project uses Supabase's newer key format: `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`, browser-safe; replaces the legacy anon key) and `SUPABASE_SECRET_KEY` (`sb_secret_…`, server-only; replaces service_role). Secret key is imported only from `src/server/**` modules guarded by `server-only`. Dev project ref is configuration, not code.

## D-021 Grants are reset after every schema change — Accepted (2026-12-16)
Supabase's default privileges give `anon`/`authenticated` ALL on new `public` tables. Each migration that adds tables or functions must end by revoking from `anon` and granting `authenticated` exactly what the design needs (pattern: migration 0004). The PGlite harness applies Supabase-style default grants first, and `tests/db/migrations.test.ts` fails if `anon` holds any privilege or members hold write privileges on money/ledger/audit/outbox tables.

## D-022 Only the cashback's recipient changes it, for now — Accepted (2026-12-16)
Registering, crediting, clawing back or rejecting a cashback reward is limited to the resident who received it (a payer of the expense), enforced in the RPCs (migration 0006) and the forms. FSD A-07 lets any member confirm with evidence attached; that waits for private receipt storage, and OD-21 stays open for the residents. Also from 0006: credited cashback is capped across all rewards on one expense (FSD-FIN-03-AC4), with the expense row locked while booking. Revisit when evidence upload ships.

## D-023 Rent plans: what the first version does and doesn't do — Accepted (2026-12-16)
Slice 6 (migration 0007) choices, each enforced in the database and the domain module `src/domain/finance/rent.ts`:
- **Approval applies the stored payload.** `propose_rent_allocation` validates the plan, rebuilds the payload from the validated values (so extra fields are dropped and the hash residents approve is what's applied) and records the proposer's own yes (A-04). The last approving vote activates it in the same transaction through a trigger on `proposals.status`. The generic `create_proposal` now refuses `rent_allocation`, so no rent proposal exists without the rows the approval applies (FSD-GOV-02-AC5).
- **Membership changes block activation.** If someone joined or left after a plan was proposed, the last vote fails with "residents changed"; the proposer withdraws and proposes again. Nobody is silently left out of a plan.
- **Plans start on the 1st of a month**, after any month that already has a rent charge and after the current plan's first month. The previous plan is superseded the day before.
- **No saved drafts.** Scenarios (up to three, side by side) live only in the builder screen. An allocation row exists from the moment it's proposed (`proposed → active → superseded`, or `rejected` on reject, expiry or withdrawal). The FSD's `draft`/`discarded` states aren't stored.
- **Charge status is derived** from payments (due, partly paid, paid, plus an overdue flag), not stored. Charges and their shares are frozen once written.
- **Single payer records the full rent in one payment.** That books a `rent` journal: the payer is owed everyone else's share. Part payments are only for "each pays the landlord", which records status only and changes no balances. A payment is corrected by reversing it (a negation journal for single payer), never by editing.
- **No scheduler yet (D-010 still Proposed).** Expiring overdue proposals and creating each month's charge run idempotently when a resident opens a rent screen (`refresh_rent`). A pg_cron job can call the same functions later. Rent reminders wait for notifications (slice 8); receipts wait for private storage.

### D-019 addendum — model selection evidence (2026-12-16)
Key verified against the OpenAI-compatible `/models` endpoint (70 models listed). Smoke test with synthetic prompts only (no household data), one `draft_expense` tool:
| Model | "I paid 1000 for wifi for all three of us and got 250 cashback" | "kal 500 diye" (ambiguous) |
|---|---|---|
| gemini-3.5-flash-lite | ✅ correct tool call, 1.6 s (100000 paise, 25000 cashback, equal, 3 beneficiaries) | ❌ guessed beneficiaries and called the tool, 4.7 s |
| gemini-flash-lite-latest | ✅ correct, 1.6 s | ❌ guessed beneficiaries, 4.3 s |
| gemini-3.8-flash | HTTP 503 "high demand" (×2); first attempt hung > 2 min | — |
| gemma-4-26b-a4b-it | HTTP 503 | answered with text (no clarifying question), 10 s |
Decision: primary `gemini-3.5-flash-lite` (pinned id), fallback `gemini-flash-lite-latest` (moving alias). Consequences: (1) every call needs a hard client timeout (20 s) because a request hung for minutes; (2) 503s are normal on the free tier → one retry on the fallback model, then the manual form; (3) **the model guesses missing beneficiaries**, so the BR-AI acceptance "ambiguous 'paid 500 yesterday' asks for missing details" must be enforced by deterministic server policy, not the prompt: a `draft_expense` whose user message doesn't state who shares it is converted into a clarifying question instead of a proposal card, and the preview always labels inferred fields. To be implemented and tested in slice 9 (see AI_TOOL_REGISTRY).

## D-024 Groceries and move-in checklist: first-version choices — Accepted (2026-12-16)
Slice 7 part 1 (migration 0008), enforced in the database and in `src/domain/groceries`, `src/domain/move-in`:
- **Duplicates are matched on a normalised name plus the unit**: lower-case, single spaces, a simple singular ("Tomatoes" → "tomato"). Matching only applies to items still needed or in the cart, on the same list (shared or my private list). The resident chooses to add to the existing item or keep it separate. The DB key `grocery_key()` and `groceryKey()` are tested to match.
- **Private grocery items are owner-only** (RLS) and can never be put on a shared expense.
- **Bought items become an expense through the normal expense form**, prefilled with an item split and paid by the purchaser. `post_grocery_expense` posts the expense and links the items in one transaction, so an item is on at most one posted expense. Reversing the expense unlinks them (trigger) and they stay bought.
- **Removed items can be put back for 7 days.** Bought and removed items drop off the list after 7 days; nothing is deleted.
- **Nobody assigns a task to someone else.** You volunteer yourself or step back yourself (`volunteer_for_task`). Progress shows for the whole household and per area, never per person. Overdue unowned tasks show "Needs a volunteer", with no notification.
- **The starter checklist** (13 generic tasks covering all 11 areas, no amounts, names or dates) is created once when a household becomes active. Households that were already active get it the first time a member opens the checklist (`ensure_move_in_checklist`). The FSD's link from a task to an expense has a column (`linked_expense_id`) but no screen yet.
- **Not in this version:** editing an item or task after it's added, recipe/pantry sources, AI grocery suggestions.

## D-025 Meals and calendar: first-version choices — Accepted (2026-12-16)
Slice 7 part 2 (migration 0009), enforced in the database and in `src/domain/meals`, `src/domain/calendar`:
- **Nobody sees who is in or out.** Meal choices are owner-only (RLS). The household and the cook sheet get totals from `meal_counts`, which returns counts and never names. This goes beyond the FSD, which doesn't say, because the BRD rules out attendance tracking.
- **The default is "in" until you choose otherwise.** That's a personal setting (A-10). The meals screen asks anyone who hasn't chosen yet, and any single meal can still be changed.
- **Cut-offs use the FSD's example times until residents agree their own (OD-14 stays open):** breakfast 21:00 IST the night before, lunch 09:00, dinner 15:00. Changes after a cut-off are allowed, counted as late, and shown on the cook sheet as "changed after the cut-off", with no name and no reason. The late-change notification waits for slice 8.
- **No meal_plans table.** A week is a range of `meal_slots` rows; a slot with no row is "not planned". Anyone can plan, cancel or restore a slot, from today up to 8 weeks ahead. Recipes, polls, AI menus and "add ingredients to groceries" are P1 and not built.
- **Food preferences need consent before the first save** (health-adjacent) and can be removed from the same page. Dislikes are never shared. Sharing is two opt-in boxes: on the cook sheet without a name (the screen says that's easy to guess with three people), or with the household with your name. No audit event carries their content.
- **Calendar events from other records aren't copied.** Rent due dates, open decision deadlines, move-in due dates and planned meals (an optional layer) are read from their own tables each time, so an edit or cancellation there is the edit on the calendar (FSD-CAL-01-AC1). Only manual social events are stored. Any member edits or cancels them, and every change keeps the previous version in `calendar_event_revisions`.
- **Export is a signed-in .ics download** of the next 90 days (no meals, no public feed URL, A-11), sent `private, no-store`, with stable UIDs so re-importing updates events instead of duplicating them. Guests, staff, repairs and movie nights join the calendar when those parts are built.

## D-026 Notification pipeline and guest notices: first-version choices — Accepted (2026-12-16)
Slice 8 part 1 (migration 0010), enforced in the database and in `src/domain/notifications`, `src/domain/guests`:
- **Events go to the outbox in the same transaction as the change**, from the RPC (guests) or a trigger (proposals, settlements), with a dedupe key so a retry never notifies twice. Without a scheduler yet (D-010), a trigger fans each event out to the inbox straight away. Push delivery will read the same rows later; nothing is sent today.
- **You're never told about your own action.** Recipients are only current residents (active or departing) the event affects: the other residents for a guest notice or a new proposal, everyone involved once a proposal is decided (except the person whose vote decided it; nobody is excluded on expiry), the receiver of a recorded payment, and the payer when it's confirmed or flagged.
- **Stored text is generic and lock-screen safe** ("New guest notice in OOO."). The inbox words items on screen from the event type, the actor's current display name and a minimal payload (time and count, amount, proposal title). Links are only internal paths; anything else falls back to `/inbox`.
- **Guest notices are a courtesy, not a request.** Anyone posts one, there's no approval and no names; only the host can change or cancel it, before the visit ends. Cancelling keeps the same notice (status "cancelled") so the calendar and the `.ics` update in place (STATUS:CANCELLED). Descriptions stay off the calendar and the export.
- **Retention:** notices are hidden 30 days after the visit ended or the notice was cancelled (RLS). Deleting them needs a scheduled job, which waits for D-010.
- **WhatsApp share is manual.** The share sheet (or wa.me on desktop) gets plain text with no description; the app never says the message was sent.

## D-027 Staff and push setup: first-version choices — Accepted (2026-12-16)
Slice 8 part 2 (migration 0011), enforced in the database and in `src/domain/staff`:
- **Minimum data.** A first name or alias, role, pay cycle, notes. A phone is stored only with the "They agreed we can store this" box, and removing it removes the consent record. Aadhaar-like 12-digit numbers and PAN patterns are refused in every staff text field, by the app and by database checks. No photos, location, ratings or scores, and no column for them.
- **Pay is agreed by everyone.** `agreed_salary_paise` is never written directly: only an approved `staff_terms` proposal sets it, and it carries the salary it replaces so an older proposal can't overwrite a newer change. The generic proposal path refuses `staff_terms`, because it would let a proposer pick fewer approvers. Once pay is agreed, the pay cycle moves with it. Votes happen on the provider's page until the decisions screen exists (slice 9).
- **Paying them** posts one shared expense, category `staff`, split equally among current residents and paid by the person recording it, linked to provider + period (a month, an ISO week, or a day for per-visit). A second payment for a paid period is refused unless the person confirms it after the warning. Reversing the expense frees the period, and the link stays as history. The app records the payment; it never moves money.
- **Absences** notify every other current resident and can be cancelled ("they're coming after all"), which notifies them too. Cook absences mark those days on the meals screen and cook sheet, read from the absence each time rather than copied. The calendar shows role only, never the reason.
- **Push stays off.** `/profile/notifications` shows "not switched on" unless `PUSH_ENABLED=true` and VAPID keys are set. Even then it only stores this phone's subscription (validated, owner-only). The service worker shows generic text and opens internal links only. Nothing sends a push yet; delivery needs explicit authorisation.

## D-028 Decisions and house rules; slice reorder — Accepted (2026-12-16)
Slice 9 (migrations 0012 and 0013), enforced in the database and in `src/domain/governance`:
- **House rules change only through a proposal every active resident approves** (FSD-GOV-02-AC5). `propose_house_rules` stores the canonical text, start date, next version number and the version it replaces; the proposer's own yes is recorded (A-04). One open house rules proposal at a time. On approval the new version is inserted in the same transaction; if the rules changed in the meantime it isn't applied and must be proposed again. The generic proposal path refuses `house_rules`, so nobody can pick fewer approvers or skip validation. There is no direct insert.
- **Acceptance is per resident and per version** (FSD-GOV-02-AC2): a `consent_records` row (`house_rules`, `v<n>`), visible to the household. Only the newest version can be accepted; tapping twice is harmless. A banner on Rules and Home asks for it; nothing is locked meanwhile (A-05).
- **Decisions screen** lists every proposal (waiting on you / open / decided), with each resident's answer and comment, attributed. A "no" needs a short comment. Votes are bound to the payload hash. Rent proposals are answered on the rent plan page (full preview); staff pay can be answered on either page. Expired proposals are marked on view; silence is never approval.
- **Proposal notifications open the decision** (`/household/decisions/{id}`), for every kind.
- **Apply functions are approved-only** (0013, defence in depth): `activate_rent_allocation`, `apply_staff_terms` and `apply_house_rules` refuse unless their proposal is approved, and neither residents nor the server's admin role can call them or the internal notification functions directly. Only the proposals trigger runs them.
- **Slice reorder.** Decisions and house rules were built as slice 9 (agreed with the user). The AI gateway moves to slice 10, P1 modules to 11, hardening to 12 and launch to 13.

## D-029 The Intern gateway, part 1 — Accepted (2026-12-16)
Slice 10 part 1 (migration 0014), in `src/domain/ai`, `src/server/ai` and `/intern`:
- **Everyone switches it on, or it stays off.** It reads shared records, so no request goes to a provider until every current resident has an un-withdrawn `ai_assistant` consent for the current text (`intern-gemini-free-v1`, which states the Gemini free-tier term from D-019). Residents see only counts ("2 of 3"), never who. Switching off cancels that resident's waiting drafts. With `AI_PROVIDER=disabled`, or no `AI_ACTION_SECRET` (at least 32 characters), the screen says it's off and links the manual forms.
- **Tools in part 1:** `get_my_balance`, `list_groceries`, `get_house_rules` (queries, run with the resident's own session so RLS applies) and `draft_add_items`, `draft_guest_notice` (drafts). Arguments are re-validated with strict Zod schemas, and drafts are rebuilt with the same domain builders the forms use. Digit strings are accepted where a number is expected, because Gemini sent `"4"`. The model only sees the requester's name; other names come from tools that need them.
- **Confirmation.** A draft is an `action_proposals` row (hash computed in the database, 5-minute expiry, at most 10 waiting). The card carries an HMAC token bound to user, household, draft and payload hash. `execute_action_proposal` re-checks owner, status, expiry and hash under a row lock, then calls the manual-form functions (`add_grocery_item`, `save_guest_notice`) in one subtransaction: all or nothing. A replay returns the first result. Executions are recorded in `tool_audit` (unique per draft) and `audit_events` (`via = ai_confirmed`, fixed summary, no prompt text).
- **Quotas.** Counted per resident per IST day (requests, tokens) and per household per IST month (tokens), from env limits, before any provider call. A refused request isn't counted.
- **Privacy.** Card, Aadhaar-like and PAN-like numbers are masked before sending, and what's stored is the masked text. Replies have web links stripped. Chats, messages, drafts and usage are owner-only. Chats older than 90 days are deleted when you next open the Intern (no scheduler yet, D-010). "Delete all my Intern history" removes them at once.
- **Gemini specifics (checked 2026-12-16 with synthetic prompts only):** the tool schemas are accepted. Tool calls carry a thought signature that must be sent back on the next turn (HTTP 400 without it), so the adapter passes `extra_content` through untouched. One retry on the fallback model on 429/5xx, and a 20 s timeout per call.
- **Not in part 1:** expenses, payments, meals and staff tools; the server rule that refuses guessed beneficiaries (D-019 addendum, needed for `draft_expense`); golden-set evals; circuit breaker; 80% budget notice; cost in rupees.

## D-030 The Intern, part 2: money, meals and staff tools — Accepted (2026-12-16)
Slice 10 part 2 (migration 0015), in `src/domain/ai/household-drafts.ts`, `src/server/ai/gateway.ts`:
- **New tools.** Queries: `get_shared_expenses` (posted expenses, last 1–92 days), `get_menu` (dishes and in-counts only, never who is in or out, D-025), `get_service_schedule` (names, roles, visit times, absences; never pay, phone or reasons). Drafts: `draft_expense`, `draft_settlement`, `draft_meal_choice`, `draft_service_absence`. Each draft is rebuilt with the manual form's builder (`buildExpenseDraft`, `buildSettlement`, meal cut-off rules, `buildAbsence`) and, once confirmed, runs through the manual function (`post_expense`, `record_settlement`, `set_meal_participation`, `report_absence`), all in the existing one-shot, all-or-nothing `execute_action_proposal`.
- **No guessed money (FSD-AI-02-AC2).** Before a money draft is made, the server checks the resident's own last few messages: the amount must appear as a number they wrote, and each person must be named or covered by "everyone"/"teeno"/"all three" (their own name counts as "me" when they said "me", "us", "we" and so on). Otherwise the draft isn't made and the model is told to ask. The Gemini smoke test showed why: for "paid 500 yesterday" it invented `people: ["everyone"]`, which this rule refuses.
- **Residents' display names go to the model** (changes D-029, which sent only the requester's name), so it can name who shares an expense or who was paid. Nothing else about anyone: no emails, balances or private records unless a tool returns them for the requester.
- **Payments are always from the requester** (`record_settlement` uses the caller); the recipient confirms in the app as usual. The preview says the app moves no money.
- **Staff absences from the Intern carry no reason and no note.** Meal choices are only the requester's own, with a late-change warning after the cut-off.
- **Not built:** cashback on AI-drafted expenses (FSD-AI-02-AC1: needs the "credited" confirmation flow), multi-payer and item splits via the Intern, `list_shared_events`, `draft_meal_preference` (diet/allergies stay manual), notifications for new expenses.

## D-031 Repairs and emergency numbers — Accepted (2026-12-16)
Slice 11 part 1 (migration 0016), in `src/domain/repairs`, `/household/issues`, `/household/emergency`:
- **Anyone can report, volunteer or move an issue on**; volunteering is self-assignment only, so nobody is given a job. Status follows FSD §6.7 in the app and in `set_issue_status`. "Fixed" needs a note on how; "not fixing" needs a reason. `closed` is never stored: a fixed issue reads as closed 7 days after the fix and can no longer be reopened, so no scheduled job is needed.
- **Notifications:** urgent reports notify every other resident at once with neutral text and `urgent` priority (AC1); high ones notify them normally; low and medium don't. "Fixed" tells the reporter and the volunteer.
- **Repair cost (AC3)** is one shared expense (category maintenance), paid by the person recording it and split equally among current residents, linked to the issue. A second one needs the first reversed.
- **Emergency page is always on** (A-12): India's national numbers (112 first, plus 101, 102, 108 and the 1906 LPG line, which are public numbers, not household data) and the flat's own contacts. Home links to it at all times, so a call is two taps from Home (AC2), and shows an urgent-repair card while one is open. Emergency wording is plain and never humorous.
- **Contacts** (building desk, landlord, plumber and so on) are shared with the household, refuse ID numbers, and are archived rather than removed so old repairs keep the link.
- **Flags:** `src/lib/flags.ts` now exists. `NEXT_PUBLIC_FLAG_MAINTENANCE` (D-017) defaults on now that its tests pass; `false` hides Repairs (not the emergency page).
- **Not built:** photos on issues (need private storage), weekly reminders to volunteers (need the scheduler, D-010), editing an issue's details after reporting.

## D-032 Asset registry — Accepted (2026-12-16)
Slice 11 part 2 (migration 0017), in `src/domain/assets`, `/household/assets`:
- **No presumed transfer.** Recording something you alone own takes effect at once. Naming anyone else as an owner creates the asset with no owners and an `asset_change` proposal those people must approve. After that, owners and the asset's end (sold, given away, thrown out, taken by an owner) change only through an `asset_change` proposal that every current owner approves, plus every new owner for an owner change (AC2). Residents who aren't affected can vote, but their votes don't count. The generic proposal path refuses this kind, and the apply function only runs from the approval trigger. If the owners changed while a proposal was open, it isn't applied and must be proposed again.
- **Shares total 100.00%** (AC1), checked by a constraint trigger when the transaction commits, so even a direct change by the database owner is refused.
- **Sale money (AC3).** The app splits it by share with the D-003 allocation, seeded by the asset id. The database checks every share is floor(total × share) or one paisa more and that they add up, then posts one balanced `adjustment` journal when the proposal passes: whoever holds the money owes each other owner their share. No journal when nothing was received or the holder owns all of it.
- **Details** (name, condition, location, warranty, "due for replacing") any resident can keep up to date; they never change ownership. Assets in someone's room are listed as "in a room", without more detail.
- **Warranty reminders** show on the asset list to owners, 30 days before the end. They aren't pushed (no scheduler yet).
- **Limits:** owners must be current residents. If a former resident owns part of something, it can't be changed in the app (settle it outside and record it by hand). Not built: creating an asset from an expense, warranty documents (vault), "bought out" as an outcome (do it as an owner change plus a payment).

## D-033 Polls and movies — Accepted (2026-12-16)
Slice 11 part 3 (migration 0018), in `src/domain/polls`, `src/domain/movies`, `/household/polls`, `/household/movies`:
- **A poll is advice** (FSD-DEC-01-AC1). Nothing a poll does touches proposals, rent, rules or money, and the screens say so. Binding changes still need a proposal.
- **Votes are attributed** (who chose what is shown once results show) and can be changed until close. Results show after you vote or only at close, as the asker chose, enforced by RLS. Nobody is listed as "didn't vote" (AC3), and there are no reminders.
- **Closing.** A poll reads as closed once its deadline passes, with no job needed. Only whoever asked can close it early or cancel it. `poll.closed` is sent only on an early close; a deadline close sends nothing until the scheduler exists (D-010).
- **Comments** are one optional comment per vote (≤280 characters), not a thread.
- **Movies.** Titles are user-entered only, with no metadata provider (OD-17 stays open). Links are refused in titles, "where to watch" and snack lists, by the same rule in the app and the database (AC2). Ratings are visible only to the rater; the household sees an average and a count.
- **Movie night** is a poll over 2–8 watchlist films. Once it closes, any resident confirms the film (the most chosen is preselected, and a tie is theirs to settle), and only then is a calendar event created (AC3), once per poll. The snack list is a note on the event; pushing snacks to groceries is not built.

## D-034 Household vault — Accepted (2026-12-16)
Slice 11 part 4 (migration 0019), in `src/domain/vault`, `/household/vault`, `/api/vault/[versionId]`:
- **Storage.** There is one private Supabase Storage bucket, `vault` (10 MB limit, PDF/JPEG/PNG/WebP/HEIC only, no public URLs), with each version at `<household>/<document>/<version>`. Files are uploaded with the resident's own session; the secret key is not used.
  - Storage policies allow reading an object only when its version is finished and the reader can see the document.
  - Writing is allowed only into an upload slot the database opened for that resident in the last hour.
  - Files open through a server route that checks access and redirects to a 60-second signed URL marked `no-store`. The service worker never caches Supabase traffic (AC1).
- **File type (AC2).** The server decides the type from the file's first bytes, not its name or the browser's claim. HTML, SVG, archives and executables are refused. The database and the bucket also limit types and size.
- **Quarantine.** A version is `uploaded` until the server confirms the file reached storage, then becomes `available`. Others never see it before that.
- **Scope.** Each document is visible to everyone, "some of us" (the uploader plus at least one other current resident), or only the uploader. Former residents see nothing. Scope can't be changed after upload yet.
- **Identity documents** default to "only me" unless the uploader ticks a second box to share them.
- **Versions (AC3).** Anyone who can see a document can add a version; earlier versions are kept and can be opened.
- **Archiving.** Anyone who can see a document can archive it and restore it within 30 days. Purging after 30 days needs the scheduler (D-010); until then archived files stay in storage.
- **The Intern** has no tool that reads documents (AC4).
- **Not built:** a separate service-contacts screen (contacts stay on the emergency numbers page), bulk export, changing scope, receipt or evidence links from expenses.

## D-035 Moving out — Accepted (2026-12-16)
Slice 11 part 5 (migration 0020), in `src/domain/exit`, `/profile/offboarding`, `/household/exit/[id]`:
- **Only the person leaving can start it** (AC1). `start_exit` always uses the caller, and the generic proposal path refuses `membership_exit`.
- **Agreeing the date.** The move-out date goes through a `membership_exit` proposal that every current resident approves, the leaver included (they approve when proposing).
  - If it's rejected or expires, the leaver can propose another date.
  - Once it's approved, the membership becomes `departing`.
  - The leaver can withdraw until settling starts, which makes them `active` again.
- **Settling.** Settling is a shared checklist that anyone can tick: final bills, deposit, shared things, keys, utilities, room plan. It can be marked settled only when all of these hold (the same rule in the app and the database):
  - the leaver's ledger balance is zero (AC4);
  - every item is ticked;
  - they part-own no active asset;
  - the active rent plan no longer includes them.
- **Closing.** The leaver can close as soon as it's settled; the others can close from the move-out date. Closing:
  - makes them `left`, so `is_member` drops them and they see no new household data (AC2). Records from before they left stay visible to them where `visible_to_former_member` applies, and they can still see their own exit case;
  - deletes their private data in this household (AC3): private vault documents, Intern chats, food preferences, notification choices and inbox, usage counters and movie ratings. Push subscriptions and notification settings are deleted too when they have no other household;
  - keeps money records, settlements, shared documents and the audit trail.
- **Private vault files** are removed from storage after closing with the privileged client. Storage policies don't let the remaining residents touch them, and only the paths the database returned (after its own checks) are removed. This is the one place the vault uses the secret key.
- **Not built:**
  - automatic pro-rating of bills that span the move-out date (the checklist says to use a fixed split by days);
  - deposit deductions as data (a checklist note);
  - after closing, a screen where the former resident can open their final statement (the page offers the money-history download before closing);
  - the replacement-flatmate workflow (invitations aren't in the app yet).

## D-036 Budgets — Accepted (2026-12-16)
Slice 11 part 6 (migration 0021), in `src/domain/finance/budgets.ts`, `/finance/budgets`:
- **One monthly amount per expense category**, applying to every month until changed. Budgets aren't stored per month, and there's no history beyond the audit trail.
- **Two kinds of budget.**
  - A *tracking* budget is a target any resident sets or clears at once.
  - An *agreed* budget is set, changed or ended only through a `budget_commitment` proposal that every current resident approves (G-PERM-5, FSD-GOV-02-AC5). It is applied only if it hasn't changed since the proposal. The generic proposal path refuses this kind.
  - "Implies contributions" is not modelled beyond requiring everyone's agreement.
- **Spending** = posted shared expenses dated in the month, in that category, minus credited cashback on them. Reversed expenses drop out.
- **Notices.** When an expense pushes a budgeted category across 80% or 100%, every current resident (the payer included) gets one in-app notice per category, month and level.
  - The notice uses the existing outbox and dedupe key, with no push by default.
  - Cashback or reversals that lower spending send nothing.
- **Test fixes.** Two older governance tests used `budget_commitment` as a stand-in kind on the generic path. They now use `general` and `recurring_split`, which keep the same intent.
- **Not built:** recurring bill templates, the deposit ledger, the monthly digest, personal and household summaries against a baseline, meter readings (the rest of BR-FIN-05).

## D-037 Pantry — Accepted (2026-12-16)
Slice 11 part 7 (migration 0022), in `src/domain/pantry`, `/household/pantry`, flag `pantry` (on by default):
- **Optional stock list.** Name, quantity (0 or more), unit (the grocery units), optional "running low at" threshold, optional expiry, where it's kept. One live item per name and unit (same name key as groceries); archiving frees the name.
- **Status is derived**, never stored: out at 0, low at or under the threshold, otherwise in stock.
- **Running low only suggests.** Low and out items show "Add to groceries", a resident's tap that adds a shared item with source `pantry`, or returns the one already needed or in the cart (FSD-CART-02-AC1).
- **"Update pantry" after buying** is an "Add to pantry" button on each bought shared grocery item, not a tick box on the Bought button. It adds the bought quantity to the pantry item with the same name and unit, once per grocery item (`grocery_items.pantry_restocked_at`). Undoing the purchase doesn't take it back out; adjust with −.
- **Groceries never read the pantry**, so turning the flag off leaves groceries working (FSD-CART-02-AC2).
- **Not built:** expiry reminder notifications (they need the scheduler, D-010); expiring items show on the pantry page instead. The Intern's read access to the pantry isn't wired.

## D-038 Receipt reading — Accepted (2026-12-16)
Slice 11 part 8, in `src/domain/ai/receipt.ts`, `src/server/ai/receipt.ts`, `/finance/expenses/receipt`, flag `aiReceipts` (on by default, but it works only when the Intern is configured and every resident has switched it on, same as the chat):
- **Input:** a JPEG or PNG photo up to 5 MB, checked by its bytes. PDFs and HEIC are refused with an honest message for now.
- **Before sending:** EXIF/XMP/comment segments (JPEG) and eXIf/text/time chunks (PNG) are removed on the server. Card numbers can't be masked inside an image; the screen asks people not to send them, and card-like numbers in the reply are replaced.
- **Receipt text is data (FSD-AI-03-AC1).** One request with no tools and no tool choice; the reply must be a single JSON object matching a strict schema, or the result is "couldn't read it". Nothing in a reply can start an action.
- **Nothing is invented or saved.** Line items are filled in only when they add up to the total (FSD-AI-03-AC2). Warnings cover no total, no items, items not matching, non-INR, low confidence (< 0.7), an implausible date, and a shared expense with the same amount within a day. The result prefills the normal expense form, which the resident still saves (FSD-AI-03-AC3). The image and the reply are not stored; each read counts against the Intern's daily and monthly limits.
- **The guard test** that keeps AI code out of ordinary screens now also allows this route. The manual expense form only links to it.
- **Checked live** once on 2026-12-16 with a made-up demo receipt that contained an injection line: the model returned the right figures, no tool calls, no warnings. The dev app itself still runs the mock provider, which can't read images and says so.

## D-039 Recurring bills, deposit ledger, monthly digest — Accepted (2026-12-16)
Slice 11 part 9 (migration 0023), `/finance/bills`, `/finance/deposits`, `/finance/digest`:
- **Recurring bills.** A template has a name, category, optional usual amount, cadence (monthly, every two months, quarterly, yearly), due day 1–28, first month, optional usual payer, reminder days, and who shares it.
  - Shared by every current resident → active at once.
  - Shared by only some → status `proposed` and a `recurring_split` proposal everyone approves; rejected or expired → ended.
  - Changing who shares an active bill is also a proposal, applied only if the bill hasn't changed meanwhile. Other fields change at once and are audited. The generic proposal path refuses this kind.
  - Any resident can pause, resume or end a bill; everyone else gets an inbox notice.
- **Due dates.** Instances for this month and next are made when someone opens Money or Bills, with one inbox reminder per instance to the people sharing it. This is the same "refresh on open" approach as rent (D-010: still no scheduler).
  - **Pay** opens the normal expense form pre-filled. The database refuses the payment unless exactly the agreed people have a share. Reversing that expense reopens the bill.
  - **Skip** needs a reason.
- **Deposit ledger.** Contributions, refunds and deductions per resident, kept apart from the shared balances. Append-only: a mistake is reversed with a reason, never edited or deleted. Former residents can still read their own entries.
- **Monthly digest.** Household totals only: spending, by category, cashback received, budgets used up or near, bills paid, plus what's still open now (overdue bills, open proposals, payments to confirm). No per-person figures. The first time anyone opens Money in a new month, everyone gets one inbox notice for last month, if there was any spending. No push, no AI narrative.
- **Test changes.** The governance test that used `recurring_split` as a generic stand-in now uses `membership_add`.
- **Not built (rest of BR-FIN-05):** personal and household summaries against a baseline, meter readings, brokerage and reimbursements as their own flows, deposit deductions allocated at exit (§6.12).

## D-040 Dark-only brand look, new tabs and a data-led Home — Accepted (2026-12-16)
Following the household's mockups ("ui inspo"). No migration.
- **Dark only.** The app is now one dark theme: canvas `#0B0C0E`, cards `#15171A` with a hairline and a soft top-down gradient, lime `#C5F25A` for actions and selection with near-black text on lime. The light theme and the `prefers-color-scheme` switch are gone, so there is one set of contrast pairs to keep correct. Every pairing passes WCAG AA, most AAA (DESIGN_SYSTEM §2.3). `theme-color` and the manifest colours follow.
- **Header:** the door mark, "out of office." in lower case, the household name in lime, an inbox bell with an unread count, and a people button that opens Profile.
- **Tabs:** After Hours, Cost Centre, Downtime (movies and polls), Intern, Operations. Profile moved to the header button (and the desktop rail). The tab that owns a path is the longest matching prefix, so `/household/movies` lights Downtime and the rest of `/household` lights Operations. Every resident still sees the same tabs.
- **Brand titles** on the five main screens: the brand name large with a lime underline stroke, the plain word read first as a small kicker, and a one-line tagline ("Because adulthood comes with invoices.", "All production activities are suspended."). Money gets Expenses / Settlements / Insights links (Insights is the household-only monthly digest).
- **Home** is built from real data only: this month's shared spend against last month so far and the budgets, top categories; the next confirmed movie night or an open movie vote; the next five days of planned dishes; an honest Intern line (off in this environment / waiting for everyone's go-ahead / what it can do); then inbox, guests, emergency numbers and the footer line. Home may read the Intern's on/off status; the read is wrapped so a failure shows a plain line and never breaks the page (the AI-import guard test allows this one file).
- **Left out of the mockups on purpose:** real first names and photos (display names from the database are shown), film or TV imagery (an original robot mascot and an abstract glow instead), "Attendance 3/3" (no attendance tracking), per-person comparisons in Insights, and any Intern message claiming work it didn't do.

## D-041 Logo: the open door with an exit arrow; concept-board palette and Sora — Accepted (2026-12-16)
Chosen from the four logo concept boards the household shared, without asking again (standing instruction to proceed).
- **Concept 1** (a door swung open with an arrow heading out) is the mark. It continues the earlier door mark and the header in the mockups, and it stays legible at 16px. Not chosen: three heads in speech bubbles (concept 2), a couch under a clapperboard with popcorn (concept 3; too detailed and only about movies), three faces in a house with a calendar (concept 4; faces don't survive at icon size, and drawn faces of the three residents could read as portraits).
- **One source.** The mark lives in `src/lib/brand-mark.ts` as 48×48 paths. `DoorMark` and `scripts/generate-icons.mts` both use it, so the app, the PWA icons, the SVG tab icon and `favicon.ico` (it replaces the default Next.js icon) match.
- **Palette** from the boards: electric lime `#C6FF00`, cloud `#F8F9F4`, charcoal `#0E1114`; cards are a lifted charcoal. All pairs pass WCAG AA (DESIGN_SYSTEM §2.0).
- **Type:** Sora (SIL Open Font License) for the wordmark and h1/h2, through `next/font`, which downloads it at build time and serves it from the app, so readers' browsers never contact a font host. Body text stays on the system face.
- **Wordmark:** "out of office" in lower case, the full stop in lime.

## D-042 Meter readings, "My month" and savings against agreed budgets — Accepted (2026-12-16); meter readings withdrawn by D-043
Slice 11 part 10 (migration 0024), `/finance/meters`, `/finance/me`, the digest. Completes most of BR-FIN-05.
- **Meter readings.** Electricity, water, gas or other, with a name ("Main"), typed in by hand when someone reads the meter. They belong to the household, never to a person, and are never collected automatically.
  - A reading lower than the last one is refused unless it is marked "new or reset meter".
  - Saving is idempotent on a request id.
  - A wrong reading is crossed out with a reason, never edited or deleted.
  - Usage between consecutive live readings is shown with a per-day average. Values are kept in thousandths as integers, so the arithmetic is exact.
  - No notifications: readings are not worth anyone's attention.
- **My month.** `my_month_summary` returns only the caller's own figures for one IST month: share of posted shared expenses (total and by category), what they paid, cashback credited to them, and confirmed settlements out and in. The page is shown only to that person. It has no score, no ranking and no comparison with anyone else.
- **Savings only against agreed baselines.** The digest's "Under the agreed budgets" counts only budgets everyone agreed (`committed`). Tracking-only budgets and categories without a budget never count. With none agreed, it says there's nothing to measure against.
- **Already covered, no new code:** brokerage is an expense category; a reimbursement is an expense one person paid and another shares; jointly owned purchases are the asset registry (D-032).
- **Still not built:** deposit deductions allocated at exit (§6.12), and personal summaries against a personal baseline (left out on purpose until someone asks: it would need a private baseline nobody else sees).

## D-043 Bill photos on expenses; no meter readings — Accepted (2026-12-16)
The household said nobody will read meters: one person reads the bill, splits it, or attaches the bill photo. Migration 0025:
- **Meter readings removed** (table and functions from 0024 dropped, screen and code deleted). "My month" and savings against agreed budgets from D-042 stay.
- **Reading the bill** is the existing receipt reading (D-038) into a prefilled expense, or typing it in.
- **Bill photos.** On any expense, any resident can attach up to five photos or PDFs of the bill, and any resident can open them.
  - Stored in a private Storage bucket `receipts` at `<household>/<expense>/<photo>`. They open through a 60-second signed link after an RLS check (`/api/bills/[id]`), and storage policies check again.
  - Only PDF, JPEG and PNG, checked from the bytes. Camera and location data is stripped from photos before storing. WebP and HEIC are refused because their metadata can't be stripped reliably.
  - Expenses stay immutable: photos are a side table. A wrong photo is removed by any resident; the row stays as "removed" for the record and the file is deleted.
  - After saving an expense, its page suggests attaching the bill.
  - **Deleting the file** uses the server's privileged client, limited to the one path `remove_expense_attachment` returns after its membership check. Storage only deletes files the caller can read, and a removed photo is unreadable on purpose, so the resident's own client silently deleted nothing (found in the live check). The `receipts_delete` storage policy from 0025 is therefore unused but harmless.

## D-044 Deposit settled at move-out by an agreed plan — Accepted (2026-12-16)
FSD §6.12 says deposit deductions are allocated "as agreed", never assumed equal. Migration 0026:
- **One plan, everyone approves.** Any resident proposes, on the move-out page, what the landlord kept from each person (blank means nothing) and the refund to the leaver. It is a `membership_exit` proposal with payload step `deposit`, so every current resident, the leaver included, must approve. Nothing is written to the deposit ledger until then.
- **Rules (checked in the domain and again in the database):** no deduction above what that person has in; the leaver's refund plus their own deduction equals everything they have in, so they leave with nothing held; a reason is required when anything is deducted (no ID numbers).
- **On approval** the deductions and the refund are appended to the deposit ledger (append-only, D-004), the checklist's "deposit" item is ticked, and the case records when the deposit was settled. If anyone's deposit changed between proposing and the last approval, the plan is set aside unapplied and logged, and a new one can be proposed.
- **Final settlement** now also requires the leaver to have nothing held with the landlord.

## D-045 Photos on repair issues — Accepted (2026-12-16)
FSD §6.7 allows up to three photos per issue. Migration 0027 follows the bill-photo pattern (D-043):
- `issue_photos` side table with upload slot → finish → available; any resident can add or remove; removed rows stay on record and the file is deleted by the server's privileged client, limited to the path `remove_issue_photo` returns.
- Photos only (JPEG or PNG, ≤ 10 MB), type checked from the bytes, location and camera data stripped before storing. A separate private bucket `issue-photos` so repair photos and bills don't share storage policies.
- No storage delete policy: residents never delete files directly.
- Opened through `/api/issue-photos/[id]`, a 60-second signed link after the RLS check, never cached.

## D-046 Inviting a new resident — Accepted (2026-12-16)
FSD §4.2.2 requires an approved membership proposal before anyone joins an active household; §6.12 makes this the replacement step when someone moves out. Migration 0028:
- **Propose:** any resident enters an email (lower-cased) and an optional note on `/household/residents`. It becomes a `membership_add` proposal that everyone living here must approve. Refused for a current resident's email or one already waiting.
- **Invite link:** once approved, any resident creates a one-time link. Only its hash is stored; the link is shown once, to copy or share by hand. **The app sends no email** (CONTRIBUTING.md). A new link replaces the earlier one, so a lost link can be reissued; once the person joins, no more links. Links last 7 days and work only for that email (`accept_invitation`, 0001).
- **Account:** sign-in never creates accounts (D-007), so creating the link also creates a sign-in account for that one email with the server's privileged client, limited to the email the database returned from the approved proposal. No email is sent by that either.
- Rent is not changed here: the rent plan is agreed separately.

## D-047 Scheduler inside Postgres, inbox only — Accepted (2026-12-16)
The household asked for the scheduler now and push notifications later. Migration 0029:
- **One entry point**, `run_scheduled_jobs()`, which a pg_cron timer calls every 15 minutes. Pure SQL: no app endpoint, no pg_net, no secret, **no push** (D-011 kill switch unchanged). Every job is idempotent through dedupe keys, and each household runs on its own, so a failure in one doesn't stop the rest. Runs are logged in `scheduler_runs` (no client access), kept 30 days; `scheduler_last_run()` lets the app show a "may be delayed" note later.
- **Jobs:** expire overdue proposals (silence is not consent); create rent charges; bill due dates, reminders and the monthly digest notice; poll closed at its deadline (same key as an early close, so never twice); pantry items to use within two days (once per item per day, all residents, low priority); a weekly nudge only to whoever volunteered for a repair open a week; delete Intern chats past their 90-day expiry.
- The screens keep their own refresh calls, now thin wrappers that check membership and call the same internal functions.
- Not in this round: purging archived vault files after 30 days (needs storage deletion from the app), guest-notice deletion, and push.
- **Push (decided 2026-12-16):** when push is built, the essential events from the spec buzz phones (urgent repairs, money to confirm, bills due, votes, guest notices, staff absences); everything else stays inbox only. Design continues with the household.

## D-048 Hosting: Vercel, and a separate Supabase project for the live household — Accepted (2026-12-16)
- The live household has its own Supabase project, with no demo data and no secrets shared with development. Public sign-up is off.
- App functions run in the region next to the database (`vercel.json`). Change the region to match your own project.
- `scripts/bootstrap-household.mts` needs `--production` to touch a live project, and always makes a real (non-demo) household there.

## D-049 Sign in with a typed code; Google sign-in ready but off — Accepted (2026-12-17)
Asked for by the household after sign-in links failed in the iPhone Home Screen app and Supabase's built-in email hit its limit ("try after some time").
- **Why links fail on iPhone:** an email link (and any Google/OAuth redirect) opens in Safari, and Safari and the Home Screen app keep separate sign-ins, so the session lands in Safari. A code typed into the app never leaves it.
- **Built:** after "Email me a sign-in code", the page asks for the code and signs in with `verifyOtp` (6–10 digits, spaces and dashes ignored; dev sends 8). Wrong or expired codes get one message that doesn't reveal whether the address has an account. The iPhone app shows a note pointing to the code. The link in the email still works in a browser.
- **Still needed for the code to arrive:** a custom email sender (U-8). Supabase's built-in sender allows 2 emails an hour and only to the project team, and the code (`{{ .Token }}`) has to be added to the Magic Link email template.
- **SMS/WhatsApp codes:** not used. SMS needs a paid provider; connecting a personal WhatsApp is off-limits.
- **Google sign-in:** "Continue with Google" is built behind `NEXT_PUBLIC_FLAG_GOOGLE_SIGNIN` (off). It only signs in existing residents (public sign-ups stay off; Supabase links the Google identity by verified email), refuses any provider URL that isn't Supabase's authorize endpoint, and errors return to /login without echoing provider text. It needs a Google Cloud OAuth client entered in Supabase, and on the iPhone app it has the same Safari hand-off problem as links.

## D-050 Push delivery: planned in Postgres, sent by the app — Accepted (2026-12-17)
Design: `docs/design/2026-12-16-push-notifications-design.md` (household choices: B, A, quiet 23:00–07:00, digest 20:00 IST).
- **Planning (migration 0031):** a trigger on new inbox items creates one delivery attempt per subscribed phone for essential events, deferred to the end of quiet hours unless urgent or a test. Category switches are honoured except for urgent. Non-essential items wait for one count-only digest per India day from 20:00. Missing settings mean the defaults.
- **Sending:** `/api/push/sweep` (secret header, constant-time check, 404 otherwise) claims due attempts under a 2-minute lease, sends with `web-push` (VAPID subject is the app URL, no Topic header (Apple answers 400 BadWebPushTopic; the notification tag replaces older ones on the phone), 12 h TTL), and reports `sent / retry / gone / drop`. Retries wait 1, 5, 30, 120 minutes, then give up. Gone phones are forgotten. Attempts older than a day are never sent.
- **Change from the spec:** instead of each server action calling `after()`, the database pings the sweep through `pg_net` when it plans a push (debounced to one call per 3 s), so every action is covered without touching each one. A `pg_cron` job every 5 minutes calls it only when something is due. Both are skipped where `pg_net`/Vault aren't set up. The test button also calls the sender directly.
- **Settings:** Profile → Notifications gains category switches, quiet hours, the digest switch and "Send a test notification" (one a minute).

## D-051 Sign-in emails through a custom sender — Accepted (2026-12-17)
- Supabase's built-in sender allows a few emails an hour and only to project members. Set up any SMTP provider on a subdomain you own.
- The "Magic link or OTP" template leads with the code (`{{ .Token }}`, also in the subject), keeps the link as a fallback for computers, and says the link opens Safari on iPhone.

## D-052 Google sign-in removed — Accepted (2026-12-17)
The household no longer wants it: the emailed code works in the iPhone Home Screen app, which Google sign-in couldn't (it opens Safari). The button, the `signInWithGoogle` action, the provider-URL check and the `NEXT_PUBLIC_FLAG_GOOGLE_SIGNIN` flag are gone; nothing was ever configured in Supabase. The link-error check stays (`src/lib/sign-in.ts`), and a failed link now shows the expired-link message. Supersedes the Google part of D-049.


## D-053 The app gets a soul: illustrations, motion and a louder brand voice — Accepted (2026-12-17), every screen
The household found the screens blank next to the concept mockups and asked for something "intuitive, quirky, funny, full of self-deprecating corporate humour", with animation. Builds on D-040/D-041 rather than replacing them.
- **Illustrations** (`src/components/fun/art.tsx`): original inline SVGs in the board palette: a couch scene with lamp and popcorn, the Intern robot (blinks, bobs, looks sleepy while it is switched off), a laptop sticker reading "EXPENSES SELECT * FROM HOME;", popcorn, a curry bowl, a coffee mug and a thumbs-up doodle. They are decorative and aria-hidden, with no film or TV imagery and no people. They add no image files and no download beyond the markup.
- **Second accent:** popcorn gold `#FFD67A` (`--gold`), used for illustrations, badges and pills only, never for body text on light backgrounds.
- **Motion** (CSS only, `globals.css`):
  - every page's sections rise in one after another;
  - cards and buttons give a little when pressed;
  - title underlines draw themselves and the "ta-da" lines wiggle;
  - bars fill from the left;
  - loading placeholders shimmer;
  - the greeting waves twice.
  `prefers-reduced-motion` stops all of it, including loops and delays.
- **Voice** (`FUN_COPY` in `src/lib/copy.ts`): corporate section names and empty-state jokes, with the plain fact always first: "Financial Reconciliation", "Infrastructure Overheads", "Back Office", "No pending approvals: the household is (temporarily) in sync", "Inbox zero: frame this moment". Jokes carry no numbers and never appear on urgent, emergency or safety text. There are no hierarchy jokes.
- **Residents** are shown as initials in tints derived from their user id: no photos, no drawn faces, and nothing ordered by amount.

  **Emergency numbers deliberately gets no sticker and no joke.** Checked on a 375 px viewport.

## D-054 The Intern works per resident; no household-wide switch-on — Accepted (2026-12-17)
Supersedes the "everyone switches it on, or it stays off" rule in D-029. The household wants to use and test the Intern now, even with one resident.
- Each resident switches the Intern on for themselves and can use it at once. Nobody waits for the others, and nobody can switch it on for anyone else. Migration 0033 changes `ai_enabled_for` to check the caller's own consent, and `create_action_proposal` now says "switch the Intern on for yourself first".
- The consent text moved to `intern-gemini-free-v2`, so earlier switch-ons have to be given again. It now states plainly that the Intern may read shared records, including other residents' names, to answer you. The old claim that only your own name is sent was dropped, because D-030's tools send the residents' display names.
- **Trade-off, accepted by the household:** a resident who hasn't switched it on can still have shared records (names, balances, lists) sent to Gemini when another resident asks about them. Everything else from D-029 still holds: drafts and confirmation, owner-only chats, masking and quotas.

## D-055 Film posters from TMDB — Accepted (2026-12-17)
The household are film buffs and asked for the film they pick to show up as real artwork. This amends D-040's "no film or TV imagery": the app's own illustrations stay original, and film pictures appear only as the official TMDB artwork of films the household added.
- **Source:** TMDB's API, which is free for non-commercial use with credit. Only the typed title (or a TMDB id) is sent, never anything about residents. The read token sits server-only in `TMDB_READ_TOKEN`, in `.env.local` and Vercel. Without it, films are added by hand with an original typographic poster, as before.
- **Adding a film:** "Add a film" asks "Which one did you mean?" and offers up to six matches with posters, plus "None of these: add as typed". The server re-fetches the picked film by id, so title, year, genres and pictures from a form are never trusted.
- **Customisable:** any resident can pick a film's picture from TMDB's posters and scenes, or choose none. The server accepts only paths TMDB lists for that film, and the database only accepts TMDB-style paths, never URLs (migration 0034, `set_movie_artwork`).
- **Where it shows:**
  - posters on the watchlist, in the movie-night planner and in "Watched";
  - vote cards show the candidates, with the film in the lead glowing ("Leading the vote"), worked out only from votes the viewer is allowed to see;
  - a confirmed night becomes "Tonight's feature presentation" on Downtime and on Home, using the chosen scene.
- **Network:** TMDB connections drop often from Indian networks. Lookups retry, and pictures are served through a signed-in `/api/poster/[size]/[file]` route (fixed sizes, TMDB paths only, cached in the browser for a year), so phones never contact TMDB.
- **Credit:** a text credit with the required disclaimer sits under the Downtime page. TMDB also asks for their logo; it isn't added yet, because its approved image would need downloading. That's a follow-up.

## D-056 Display and accessibility settings, privacy page and data export — Accepted (2026-12-17)
These were on Profile as "Not built yet" (slices 10–11). Built now:
- **Display and accessibility** (`/profile/display`), per device and never sent to the server: plain-language mode, text size (standard, +12%, +25%), reduce motion (on top of the phone's own setting) and higher contrast. They're stored in `localStorage` and applied to `<html>` by a tiny inline script before the page draws, so nothing flickers.
- **Plain-language mode:** brand labels ("Cost Centre", "Mandatory Downtime") become their plain names ("Money", "Movies"), and jokes are hidden. Jokes are marked with `.joke` and brand-only text with `.fun-only` / `.plain-only`, so no feature or fact sits only in a joke. New jokes must follow this.
- **Privacy and your data** (`/profile/privacy`) says what is shared and what is yours alone, in words that match the code, and links to the existing deletion paths (Intern history, food preferences, moving out). Money can't be deleted (D-004).
- **Download my data** (`/api/profile/export`): one JSON file with every record that names you across 38 tables. It's read with your own session, so RLS decides what's included. Push keys, token hashes and storage paths are left out. `private, no-store`, nothing kept.
- Still open: an automated axe check. (Quiet hours already exist under Notifications.)

## D-057 Downtime like the mockup: now showing, vote in place, who's in — Accepted (2026-12-17)
The household asked for the Downtime screen in their mockup, not only a poster grid.
- **Now showing** carousel (swipe, or tap the dots): the booked night first ("Scheduled Downtime"), then films up for a vote, then the watchlist. Each card shows the film's scene. Wide spaces now prefer the chosen scene over a cropped poster.
- A **"Movie night Sun at 9 PM"** badge under the title (India time).
- **Vote for the next movie** right on Downtime, with each film's scene behind its row, the time left, and counts only once the poll lets you see them (`visibleTally`). It uses the same `vote_poll` RPC as the poll page.
- **Who's in (n/3)**, migration 0035. The mockup's "Attendance 3/3" with faces and names was left out in D-040. This version is optional and self-reported, like meals (D-025): your answer is visible only to you (RLS), and the household sees counts from `movie_night_counts`, never names. Not answering is never shown as "out". "Full house!" shows when everyone said yes. Only for confirmed movie nights; you can take your answer back.

## D-058 Pay with UPI — Accepted (2026-12-17)
- Any resident may add their own UPI ID in Profile → Get paid by UPI (migration 0036, `set_my_upi_id`). It's optional, set only by its owner, and visible to their household, like their name. Ill-formed IDs are refused by the database and the form.
- When the settle-up suggestion says you owe someone with a UPI ID, a **Pay with UPI** button opens `upi://pay` with their ID, name, the amount in rupees and the note "OOO settlement"; hidden on desktop (FSD §5.4.2) (`src/domain/finance/upi.ts`).
- The app never moves money (BR-FIN-04). After paying in your UPI app you still record the payment, and the payee confirms it. No automatic recording, because the app can't see whether the UPI payment went through.

## D-059 Edit an expense — Accepted (2026-12-17)
- **Edit this expense** on an expense page opens the add-expense form, filled in from the original (every split method and several payers round-trip exactly; `src/domain/finance/amend.ts`) and asking "What changed?".
- Saving runs `amend_expense` (migration 0037): in one transaction it reverses the original with "Edited: <reason>" and posts the corrected expense. The two are linked both ways (`replaces_expense_id` / `replaced_by_expense_id`) and shown on both pages. The ledger is still never edited (D-004), and a retry returns the same correction.
- Same rule as reversing: only someone who paid for or shares the original may edit it. Expenses linked to groceries, a bill, staff, a repair or move-in are refused; reverse them where they came from. Credited cashback must be reversed first. Bill photos stay on the original, which the new expense links to.
- The form is keyed to each visit, so moving between pages never shows a previous visit's blank form.

## D-060 Private expenses — Accepted (2026-12-17)
FSD-FIN-02-AC5. Under Money → My month → Private expenses (`/finance/me#private`), a resident logs spending on themselves: amount, what it was, category, date and notes. These are owner-only by RLS (`private_expenses`, migration 0038). They never create ledger entries and never appear in household totals, digests or the Intern's shared reads. The owner deletes one with one tap (soft delete, hidden at once). They're included in "Download my data". "Add expense" links here, and the "only the payer benefits" error points here too.

## D-061 Ledger screen and issued statements — Accepted (2026-12-17)
- **Ledger** (`/finance/ledger`, Money → Back Office): every journal for a month, newest first, filtered by kind and by who's involved. Each one opens to its lines, which add to zero, and links to its expense, payment or cashback. Read-only.
- **Issuing a statement** (FSD §5.4.3, FSD-FIN-04-AC5): once a month is over, any resident may tap "Issue this statement".
  - The server builds the statement from the ledger, puts it in a canonical, ordered form (`statementSnapshot`, `canonicalJson`) and hashes it with SHA-256.
  - `issue_statement` (migration 0039) stores the snapshot once, closes that month's ledger period, and audits it. A second issue changes nothing.
  - The page then shows who issued it and when, its fingerprint, and whether rebuilding from today's ledger still gives the same hash. It should, because corrections are booked in the current month.
  - "Settled" is worked out on viewing: confirmed settlements booked after the month cover every closing debt and credit.
- The 1st-of-month "statement ready" notification and automatic issuing by the scheduler aren't built; issuing is a tap for now.

## D-062 Calendar week view and 24-hour vote reminders — Accepted (2026-12-17)
- **Week view:** the calendar has an Agenda / Week switch. The week runs Monday to Sunday in IST, with every day shown (a free day says "Free"). The arrows step a week at a time, and "Show meals" still applies. It uses the same events as the agenda and the .ics feed; nothing new is stored.
- **Vote reminders** (FSD §4 `proposal.vote_reminder`, §6.10): the scheduler's `reminders_tick` (migration 0040) sends one reminder 24 hours before a closing time:
  - for an open decision, to affected residents who haven't answered its current version;
  - for an open poll, to eligible residents who haven't voted. Voting stays optional.
  - Dedupe keys make each reminder a one-off. Nobody is ever shown who didn't vote.
  - The wording carries no detail ("A decision closes in 24 hours"). Push follows each resident's own settings, the same as for every other event.

## D-063 Meal polls, recipes, ingredients to groceries, Intern menu ideas — Accepted (2026-12-17)
- FSD §6.1 P1 (BR-MEAL-02), built behind no flag: each part is optional and changes nothing on its own.
- **Recipe:** a planned meal can carry a recipe link (https only, up to 500 characters) and/or text (up to 4,000).
  - `save_meal_recipe` sets them (migration 0041); the cook sheet shows them.
  - Changing the dish clears its recipe, so the cook never sees the old dish's recipe (migration 0042).
- **Meal polls:** a single-choice poll between 2 and 8 dishes, run on the poll engine (§6.10), closing by the end of that meal's day.
  - The result never changes the plan (FSD-MEAL-02-AC2). Once voting has ended, any resident may "Put it on the meal plan" (`apply_meal_poll`), which keeps the meal's notes and extra servings.
- **Ingredients to groceries:** lines are pasted, cleaned (`ingredientLines`) and previewed, with anything already on the list marked.
  - Only the ticked items are added, by `add_grocery_items`, as shared "needed" items (1 piece, "Other", noted "For <dish>"). Repeats are skipped.
- **Intern menu ideas:** `get_menu` now also returns the diets and allergies residents chose to share, with no names (the same anonymous view as the cook sheet).
  - The prompt asks for suggestions only, kept to the stated budget and avoiding those notes. It tells people to check allergens themselves and never calls a dish allergen-free.
  - No calorie counts or health advice (FSD-MEAL-02-AC1). Applying an idea is a normal edit on Plan meals.
- Not built: a draft tool that writes Intern suggestions straight into the plan. Saving an idea is a manual edit for now.

## D-064 Receipt reading switched on — Accepted (2026-12-17)
- The Intern's receipt reader (FSD §8.3, built in slice 11) can be switched on (`NEXT_PUBLIC_FLAG_AI_RECEIPTS=true`).
- It was checked against a real model with a synthetic demo receipt drawn in the browser. Total, date and all four items with prices came back right and prefilled a by-item expense. Nothing was saved.
- **Safeguards (unchanged):**
  - Nothing is sent unless the resident has switched the Intern on. The consent screen names Google's free-tier terms.
  - It counts against the same daily and monthly quotas.
  - The image is checked and stripped of metadata. Neither image nor reply is stored or logged.
  - The result only prefills the form, and the resident checks it and taps Save.
- Dev keeps the scripted stand-in, which can't see images. Real reading there needs `AI_PROVIDER=openai_compatible` for the run.

## D-065 Signed-in tap-through tests with an axe scan — Accepted (2026-12-17)
- **Sign-in for tests:** `tests/e2e/auth.setup.ts` signs in a dev demo resident (`demo-resident-*@example.test` only; it refuses production). It uses a one-time link from the Supabase admin API, so no email is sent, and saves the session to the gitignored `tests/e2e/.auth/`.
- **What runs:** `tests/e2e/tap-through.spec.ts` opens all 55 signed-in screens (plus the calendar week view) and taps through the bottom navigation. It runs axe for WCAG 2.1 A/AA and fails on serious or critical findings. It is read-only and submits nothing.
- **Fixes from the first scan:**
  - The header home link is now named by its visible text, not "OOO home".
  - The rent scenario switcher is a button group with `aria-pressed`, not tabs without tab behaviour.
  - Finished move-in tasks use a sunken background instead of 70% opacity, which failed contrast.
  - The Movies carousel can be focused and scrolled from the keyboard.
  - The New poll page checks the session before reading the time; Next.js had logged it as an error.

## D-066 Security review, 2026-12-17 — Accepted
- **Automated, and kept as tests** (`tests/db/security-invariants.test.ts`), so later migrations are checked too:
  - RLS is on for every table.
  - Every table has `household_id`, except nine reviewed per-person or system tables (listed with reasons).
  - Every SECURITY DEFINER function pins `search_path`.
  - No function is executable by PUBLIC.
  - Members have no TRUNCATE, TRIGGER or REFERENCES rights.
  - Every privileged function members can call checks the caller, except two reviewed ones.
- **Fixed** (migration 0043):
  - `active_member_ids` listed another household's member ids to any signed-in caller who had its id (a UUID). It now answers only the system (scheduler, service jobs) and the household's own members.
  - `refresh_rent` could be triggered for another household. It is now members only.
- **Test harness:** the stand-in `auth.uid()` now treats an empty claim as null, like Supabase's own. The scheduler tests depend on this.
- **Also checked:**
  - `npm audit --omit=dev` found 0 vulnerabilities.
  - No secret-shaped strings are in tracked files, and `.env.example` holds no values.
  - The e2e tests still check security headers and that signed-out requests redirect.
- **Not done:** the backup/restore drill. `SUPABASE_DB_URL` is empty in `.env.local`, so there is no direct database connection to dump from. The scheduled encrypted backup (ARCHITECTURE §10) also needs a GitHub remote and the residents' decision on who holds the key; both are still open.

## D-067 Rent, meal and statement reminders — Accepted (2026-12-17)
- Built on the scheduler's `reminders_tick` (migration 0044), following NOTIFICATION_DESIGN §1.3 and §1.6.
- Every reminder has a dedupe key and generic wording: no amounts, names or reasons. Push follows each resident's own settings.
- **`rent.due`:** sent 3 days before and on the due date, only to residents whose share isn't fully paid (unreversed payments counted).
- **`meal.cutoff_reminder`:** opt-in and owner-only ("Reminders before the cut-off" on `/profile/food`; off by default, since it could come daily).
  - Sent within two hours of a planned meal's cut-off.
  - Only to residents who haven't said in or out.
- **`meal.late_change`:** a change after the cut-off tells the others, once per meal per person. The note doesn't say who or why.
- **`meal.plan_published`:** "Share this week's menu" on Plan meals, once per week. It needs at least one planned dish.
- **`settlement.month_ready`:** once a month, to residents with a non-zero balance at the end of last month. It links to that month's statement.
  - Issuing the statement (D-061) is still a tap, because its fingerprint is computed by the app, not the database.
- Not built: the grocery batch digest (§1.6) and the `service.cook_unavailable` wording split. Staff absences still use `service.absence`.

## D-068 Duplicate-expense warning — Accepted (2026-12-17)
- Implements FSD §5.2. Before a new shared expense is saved, the server looks for a posted expense with the same amount, the same category and the same payers, dated within 2 days.
  - The check is `likelyDuplicate`, a pure function with unit tests.
- **On a match:** nothing is saved. The form says "Looks like a duplicate of …", with a link that opens in a new tab, and offers "It's a different expense: save anyway".
- Reversed expenses don't count. Edits skip the check, since an edit replaces an expense on purpose.
- Tried on dev: the second ₹123 entry was stopped, and the demo expense was then reversed.

## D-069 Proof of payment on rent payments — Accepted (2026-12-17)
- Expenses already take bill photos (D-043). Rent payments now take up to three proof files each (a JPEG, PNG or PDF up to 10 MB, such as a UPI screenshot or the landlord's receipt). Migration 0045.
- **Who can see it:** every resident, because rent is shared.
- **Who can attach or remove it:** only the resident who made the payment. Reversed payments take no new files.
- **Storage:** files go in the same private `receipts` bucket at `<household>/rent/<payment>/<file>`. The storage read/write/delete checks now cover both kinds of file, and `/api/bills/[id]` opens either with a 60-second signed link.
- Camera and location data are removed; the form asks residents to cover card or account numbers first.
- Removing a file deletes it, but its row stays and the audit log records both the attach and the removal.
- **Cashback evidence (OD-21) is unchanged.** Confirming a cashback stays limited to the resident who received it until the residents decide otherwise.
- **Verification:** db tests only. Dev has no agreed rent plan, so the upload wasn't tried in the browser.

## D-070 Usual-month comparison, brokerage and paying someone back — Accepted (2026-12-17)
- **Usual month (FSD §5.5 household summary vs baseline):** `/finance/summary` shows shared spending by category, net of credited cashback (the same `category_spend` budgets use).
  - It sits next to the rounded average of the months residents marked as usual.
  - Any resident can mark or unmark a finished month. This changes no money, so it needs no proposal; the audit log records it.
  - **No invented savings.** With no usual months marked, the page says there's nothing to compare. Within 2% reads as "about usual". A month marked usual is left out of its own average.
  - Household totals only, with no per-person comparison (FSD-GOV-03). Migration 0046 adds `usual_months`, `set_usual_month` and `usual_month_comparison`.
- **Brokerage:** it's one-time and not refundable, so it's a shared expense in the existing `brokerage` category, not a deposit entry.
  - `/finance/expenses/new?kind=brokerage` pre-fills it, and the deposit page links there. Unequal agreed shares use Fixed or Percent.
- **Reimbursements (paying for someone else):** already possible as an expense whose split leaves the payer out.
  - `/finance/expenses/new?kind=payback` pre-fills that, with everyone except you ticked, and Add expense links to it. They owe you their part, and it settles like any balance.
  - No separate table: one ledger, one way to settle.

## D-071 Intern gaps: split payers, item splits, cashback, events, menus into the plan, preferences, budget notice, rupee cost, circuit breaker — Accepted (2026-12-17)
- **`draft_expense`** now takes several payers (each with their amount) and an item split (each line with its amount and people), through the same `buildExpenseDraft` the form uses.
  - Every payer and item amount must appear in the resident's own words, like the total (D-030).
- **`draft_cashback`** notes *expected* cashback on an expense the requester paid (`register_cashback`, recipient = requester).
  - Marking it credited stays on the Cashback screen: that books a ledger journal with exact entries, and OD-21 (who may credit) is still the residents' call.
- **`list_shared_events`** (query): the shared calendar for up to 62 days. Titles, dates and times only; no descriptions or locations.
- **`draft_meal_plan`** writes dishes the resident agreed to into the plan (at most 21).
  - The draft carries each slot's dish at draft time. The database refuses the whole draft if any slot changed since, and refuses cancelled meals.
  - Notes for the cook and extra servings are kept. The system prompt says: never draft a plan the resident didn't agree to.
- **`draft_meal_preference`**: the requester's own dislikes, allergies and whether allergies are shared. Diet and cook-sheet sharing are unchanged. Confirming the card is the consent.
- **80% notice:** the Intern page tells every resident when the household has used 80% of the monthly token limit (100% was already a hard stop). It shows the household's tokens and percentage this month (`ai_month_usage`; household aggregate only).
- **Cost in rupees:** shown only when `AI_PRICE_IN/OUT_USD_PER_MTOK`, `AI_USD_INR_RATE` and `AI_USD_INR_AS_OF` are set.
  - Integer maths (micro-USD and paise), rounded up, labelled as list price ("on a free tier nothing is billed"). Otherwise it honestly says no prices are set.
- **Circuit breaker:** 3 provider failures (timeout, rate limit, server error) within 5 minutes pause the Intern for 5 minutes. It is per household, in `ai_breaker`, reachable only through two RPCs.
  - While paused, no provider call is made and the composer is hidden. Waiting drafts can still be confirmed. A success resets the count.
- Migration 0047. Registry version 2026.12.17-1, prompt version 2026.12.17-1.
- **Not done:** crediting or reversing cashback through the Intern, `suggest_menu`/movie tools, and `get_budget_summary`/`get_confirmed_savings`.

## D-072 Assets from an expense, warranty documents and reminders — Accepted (2026-12-17)
- **From an expense (FSD §6.8):** posted expenses get a link, "Add it to the asset register".
  - The new-asset form starts with the expense's title, cost and date.
  - Owner shares start at each active resident's share of the cost, using largest remainder to exactly 100.00% (`ownerPercentsFromSplit`).
  - Shares stay editable, and anyone named other than you still has to agree (no presumed transfer, unchanged).
  - The asset keeps `source_expense_id`, checked to be a posted expense in the same household. The asset page links back to it.
- **Warranty document:** any resident can link a vault document as an asset's warranty card, or clear it (`set_asset_warranty_doc`, audited).
  - Only household-wide, unarchived documents with a file qualify, so nobody sees the title of a document they can't open.
  - The upload link opens the vault form with the Warranties folder chosen (the vault form now honours `?folder=`).
- **Reminder:** `asset.warranty_expiring` goes to the asset's current owners 30 days before `warranty_until`. Low priority, once per asset and date, with a generic text.
- Migration 0048 (adds two nullable columns; replaces `save_asset_details`, `reminders_tick` and `notification_meta`).
- **Verification:** the prefill, saving with an expense link and linking a warranty document were all tried on dev (a demo PDF was uploaded to the dev vault for this).

## D-073 Service-contacts screen and vault zip export — Accepted (2026-12-17)
- **Contacts:** `/household/vault/contacts` (FSD §6.9) shows the same household contacts as the emergency page, plus editing (`save_contact` already took an id). The list is one shared component, and actions return only to one of those two pages. No migration.
- **Export (closes OD-15):** `/household/vault/export` builds one zip in the browser:
  - the latest version of every document the resident can already open (RLS), with archived ones optional;
  - `Contacts.csv` (formula-safe cells);
  - `README.txt`, which lists any file that failed.
- **How the export works:**
  - Each file comes through the existing `/api/vault/[versionId]` check and its 60-second signed URL.
  - Nothing new is stored. Building on the device avoids Vercel's ~4.5 MB function-response limit.
  - The zip is "stored" (vault files are already-compressed PDFs and photos), written by `src/lib/zip.ts` with no new dependency.
  - The zip is not encrypted; the page says to keep it private.
- **Tests:** the unit test checks the zip with Python's `zipfile` (CRCs, UTF-8 names, dates). On dev, `unzip -t` passed on a real export containing a demo PDF from Storage.

## D-074 Vault purge after 30 days, and changing who can see a document — Accepted (2026-12-17)
- **Purge:** a document archived more than 30 days ago is deleted for good, with every version's file. An audit entry records it ("Archived document deleted after 30 days", no actor).
  - The database can't delete Storage files, so the existing push sweep (`/api/push/sweep`, called by pg_cron/pg_net with the Vault secret, D-050) also runs `purgeArchivedDocuments`.
  - The sweep asks `claim_vault_purge` for due documents, removes their files with the service role, and only then calls `finish_vault_purge`, which checks the 30 days again and deletes the rows.
  - A failed file removal keeps the row for the next sweep, so no file is left without a record.
  - `push_work_due()` now also wakes the sweep when a purge is due.
  - Any warranty links to a purged document are cleared. Both functions are service-role only.
- **Scope change:** `set_document_scope`, shown as "Change who can see it" on the document page.
  - Only the uploader can change it: anyone else would be hiding or exposing someone else's upload.
  - The document must not be archived.
  - Identity documents need the same explicit confirmation as at upload before being shared.
  - "Some of us" must list current residents, include the uploader, and name at least two people.
  - Audited. A document no longer visible to everyone stops being an asset's warranty card.
- Migration 0049. Supabase warns it's destructive because of the `delete` statements inside the functions; applying it deletes nothing.
- **Tests:** db tests (5) and a unit test for the order of file and row deletion.
- **Tried on dev:**
  - Narrowing a document cleared its warranty link.
  - A demo document archived and backdated 31 days was purged: the purge calls ran once by hand with the service key, the file was gone from Storage and the row deleted.
  - The timer-driven run isn't observed yet.

## D-075 Copy matched to the BRD, and light mode — Accepted (2026-12-17)
Brings the UI wording back to BRD §7 and restores the dark/light modes BR-UX-01 asks for. D-040's dark look stays the default. Earlier wording is kept here for history:

| Where | Before | Now (BRD) |
|---|---|---|
| Rent page, joke label | "Occupancy charges" | "Another financial tragedy" (BR-UX-02) |
| Assets page, joke label and empty state | "Asset register" | "Asset Registry" (BR-ASSET-01 module name) |
| Household tab, Home tile, page title, pantry back link | "Operations" | "Household". BRD §7 gives this tab no joke label, so it has none |
| Home | no joke metrics | "Quarterly results" card with the BRD's fictional metrics |

- **Joke metrics:** the card holds household revenue ₹0, EBITDA aggressively negative, AI adoption unnecessarily high, and business value realised: at least we're eating at home.
  - It carries a "Joke" badge and "A joke. None of these are real numbers.", never sits next to real figures, and is hidden in plain-language mode.
  - All four are shown together rather than rotated: rotation is optional in the BRD and would need today's date in the cached Home page.
- **Unchanged:** the palette (D-041; the BRD's palette is "proposed") and the other labels, which already match the BRD.
- **Light mode:** Profile → Display → Appearance offers Dark (default), Light, or Match my phone. It's kept on the device like the other display settings (D-056).
  - It's a second set of tokens on `html[data-theme]`: warm neutral canvas `#F5F4EE`, white cards, the BRD's ink `#191C24` for text, lime kept as a fill with dark text on it, and dark olive `#4A6500` wherever lime was used as text.
  - Contrast: body text is 14–17:1 and secondary text, links and status colours are 5.8:1 or more. Gold text becomes `#7A5200` on light. Higher contrast works in light mode too.
  - The status bar stays the brand's dark in light mode.
- **Tests:** every signed-in screen is now scanned with axe in both themes (118 e2e tests), and the light runs assert that the light theme is on.

## D-076 The Intern's last twelve tools, and leftovers — Accepted (2026-12-17)
Completes the BRD §6 tool list (AI_TOOL_REGISTRY §6.7, 6.12, 6.13, 6.15, 6.16, 6.19, 6.20, 6.23–6.27) and the leftovers part of BR-MEAL-01. Migration 0050.

- **Read tools:**
  - `suggest_menu`: servings (the meal's in-count unless given), budget, shared diets and allergies (never whose), the last 14 days' dishes and leftovers to use up. Prices are unknown, so costs are estimates. Nothing is saved; `draft_meal_plan` saves.
  - `suggest_shopping_list`: planned dishes with saved recipe ingredients, what's already on the list, and the pantry (null means unknown).
  - `suggest_movies`: the watchlist with ids, and what was watched. Other titles are only ideas, with no links.
  - `get_budget_summary`: budget against ledger spending; categories with no agreed budget are labelled as unknown.
  - `get_confirmed_savings`: credited cashback is confirmed and expected cashback is provisional. There is no agreed baseline, so no other savings are claimed.
- **Drafts.** Each runs the manual screen's builder and the same database function:
  - `draft_purchase` marks list items bought by the requester and can add one equal-split expense they paid. It uses the grocery-expense function, so one item links to one expense. The amount and people must be in the resident's own words (D-030). It is refused if an item was bought in the meantime.
  - `draft_guest_update` and `draft_guest_cancel` find **the requester's own** notice by its arrival date, rather than taking an id from the model. Someone else's notice can't be drafted. The draft carries the notice's version and is refused if the notice changed since.
  - `draft_issue` uses the app's severities (low, medium, high, urgent), not the registry's sketch. Urgent and dangerous ones show the 112 line first. Volunteering is only ever the requester. For danger (gas, fire, smoke, flooding, injury) the Intern says to call 112 and the emergency contacts first, with no jokes.
  - `draft_poll` says on the card that a poll is advice only: spending or rule changes still need everyone affected (D-006). Its result creates no proposal.
  - `draft_watchlist_item` refuses a film already on the watchlist.
  - `draft_movie_poll` only accepts watchlist films. Voting closes 24 hours out or when the night starts, as on the manual screen.
- **Leftovers:** a shared list of what's left, how many portions and a use-by date (default the day after cooking, at most 5 days on; leftovers from the last 3 days only).
  - Anyone can log leftovers, take a portion or mark them all gone. Who ate what is never recorded, and nobody is notified.
  - Anything past its use-by says so plainly, with no jokes, and offers "Thrown out".
  - Leftovers show on the meals screen, on the cook sheet (today and tomorrow) and to the Intern (`get_menu`, `suggest_menu`).
- **Scripted Intern:** the test-mode Intern routes the registry's golden prompts G14–G32 to these tools, so they can be tried without a provider.

## D-077 Multi-step requests and proactive suggestions — Accepted (2026-12-17)
Builds BR-AI-04 and BR-AI-05 (FSD §8.4, §8.5; AI_TOOL_REGISTRY §10). No migration.

- **Multi-step requests:**
  - The Intern may now take a look-up round, a drafting round and a reply: up to 4 rounds and 8 tool calls per message, up from 3 and 6.
  - Its instructions say: one draft per change; state assumptions (for example "7 servings = 4 guests + residents"); ask about anything ambiguous; never say who guests are or where anyone is.
  - Each card keeps its own Confirm and Cancel. Confirming one never touches another (db test).
  - **Confirm all** appears only when at least two cards from one reply are still waiting and every waiting one is quiet: a grocery, meal-plan, meal-choice, food-preference or watchlist draft, or marking items bought without an expense, and none notifies anyone.
  - The server re-checks quietness for each card and verifies each signed token; it never trusts the page. Guest notices, expenses, payments, cashback, repairs and polls always need their own tap.
- **Proactive suggestions:** an "Ideas for you" list on the Intern screen, worked out by plain rules with no AI call. Only you see it; it saves nothing and tells nobody.
  - Plan the week's meals: 3 or more unplanned meals in the next 7 days.
  - Last month in money: days 1–10 of the month. It uses a new read tool, `get_month_summary`, with ledger figures against the month before.
  - Tidy the grocery list: the same item on the list twice.
  - Spending above usual: at least 1.5 times the usual months (or last month, if none are marked) and at least ₹1,000 more. Facts only, no guessing why.
  - Use it up: leftovers and pantry items to use soon.
  - Cards that ask the Intern appear only when it's on for you, and send their question only when tapped. The list and spending cards work without AI.
- **Static tests:** the scheduled sweep has no import path to the AI provider (FSD-AI-05-AC1), and the suggestion code makes no writes, RPC calls or notifications (FSD-AI-05-AC2).
- The scripted test-mode Intern runs the BRD's example ("Four friends are coming Saturday…") as three cards. Without an arrival time, it asks for one rather than drafting the notice.

## D-078 Instant tab switches — Reversed by D-079 (2026-12-17)
Switching tabs showed the header at once, then a placeholder for about a second while the server read the database (the app and database are in London; the household is in India).

- **What's cached:** the data on the five bottom-tab screens (After Hours, Cost Centre, Downtime, Intern; Household needs no data). It uses Next.js `"use cache: private"` with a five-minute browser stale time (`src/lib/page-cache.ts`). The tab links prefetch each screen with its data, so a tap shows it in about 70 ms instead of about 1 s.
- **Where it's kept:** the cached data lives only in that browser tab's memory, for that signed-in resident. It is never kept on the server and is gone on reload or sign-out. Privacy is unchanged.
- **Your own changes:** every server action calls `revalidateAfterChange()` first, which clears all cached screens, so a change you just made always shows. A test enforces this for every action.
- **Other residents' changes:** `KeepFresh` refreshes the current screen in the background after a tab switch, or when the app returns to the foreground, if the last refresh was over 30 seconds ago. New data replaces old in place, without a blank screen. While a screen sits idle, it sends no requests.
- **What isn't cached:** other screens stay as they were. Caching all 70 made every screen prefetch the data of every page it links to: about 20 server renders per screen, too much for a free plan.
- **URL banners:** the Intern's outcome banners ("Done", "Cancelled") moved out of the cached part, because a cached part can't read the URL.

## D-079 Undo the tab data caching — Accepted (2026-12-17)
D-078 is reversed on the household's feedback. On a phone, opening the app started background fetches of every tab's data. A tap then waited up to a second for that fetch before anything happened, which felt worse than before. Tabs are back to the earlier behaviour: the tap responds at once with the screen's layout, and the data streams in. The code from D-078 is removed (`use cache: private` on tab screens, `revalidateAfterChange` in server actions, `KeepFresh`, and the Intern's separate URL banners).

## D-080 Forms show what was actually submitted; feature flows in Playwright — Accepted (2026-12-17)
A full Playwright pass found two bugs that unit and db tests could not see.

- **Forms reset to their defaults after an error or warning.** After a server action returns (for example the duplicate-expense warning), React 19 resets the form. Controlled checkboxes, radios and selects kept their state in React but showed the defaults on screen. The expense form showed a resident ticked in "Split between" while the split left them out. Each form that keeps state across an action now gets `key={formKey(state)}` (`src/lib/form-key.ts`). That remounts it with the state React holds, so the screen and the submission agree. Applied to the expense, payment, rent payment, rent plan, room, cashback (three), calendar and grocery forms.
- **A grocery item didn't appear until a reload.** Adding one is the only action that stays on its screen instead of redirecting. It now calls `refresh()` from `next/cache` so the list re-renders with the new item. Nothing is cached.
- **Copy:** the asset form's share label read "You's share in percent"; it now reads "Your share in percent".
- **Feature flows:** `tests/e2e/flows/*.spec.ts` (Playwright project `flows`) save real records on the dev database as Demo Residents B and C, and check what the other resident sees. Afterwards, `flows-cleanup` withdraws the proposals they opened. They never sign in as a real account, never submit the invite form, and refuse to run against production (auth setup guard).

## D-081 Residents' own AI agents over MCP — Accepted (2026-12-17)
Each resident can connect their own AI app (Claude, or a developer tool) to OOO. The app works through the same tools as the Intern, with the same rules. Only part A was built: OOO serving MCP. OOO calling other MCP servers (part B) was not wanted.

- **Endpoint:** `/api/mcp`, MCP protocol 2026-07-28 (stateless; `@modelcontextprotocol/server` 2.5.0), with the older protocol served statelessly as a fallback. Every Intern tool is offered (`src/server/ai/tool-runner.ts` is shared, so the checks are identical). Reads answer straight away, wrapped as `<untrusted-data>`.
- **Sign-in:** Supabase's OAuth 2.1 server (beta; free during the beta), with dynamic client registration. Agents find it through `/.well-known/oauth-protected-resource`. The consent screen is `/oauth/consent`: it names the app and where it sends you back to, and Allow needs AI agents switched on. Access tokens are ordinary Supabase JWTs plus a `client_id` claim, so RLS applies exactly as for the resident.
- **Per resident, opt-in:** Profile → AI agents (`mcp_agent` consent, version `mcp-agent-v1`, migration 0051–0052). Switching off revokes every app's grant and drops waiting agent drafts. `/api/mcp` checks the consent and a call limit (60 an hour, 300 a day) on every request.
- **Writes need the resident's yes.** A draft tool saves an action proposal in the resident's own agent thread (`create_agent_proposal`). The resident confirms it either in the agent's chat (MCP elicitation: a form with confirm or cancel), or, when the app can't show forms, on `/profile/agents/drafts/[id]`. Confirming runs the shared `confirmDraft` (signed token, one execution). The answer round's `requestState` is HMAC-signed, bound to the resident and app, and expires in 10 minutes. It carries only the draft id, the tool and the resident, because the agent's app can read it.
- **No other way to write.** A PostgREST pre-request guard (`ooo_private.guard_agent_request`) refuses any non-GET request made with an agent token, unless it carries OOO's own gateway key (`x-ooo-gateway`; only its SHA-256 is stored, in `ooo_private.agent_gateway_keys`). Restrictive Storage policies refuse agent tokens too. Supabase itself refuses agent tokens on `/auth/v1/user`, so an agent can't change the resident's email or password (checked on dev).
- **What is different from the Intern:** the "only amounts and people you typed" check (D-030) can't apply, because an agent's calls carry no words of the resident's. The resident confirms the exact preview instead.
- **Disconnect works at once (fixed 2026-12-23).** `/api/mcp` used to check only the token's signature, so after **Disconnect** an app kept its access until the token expired, up to an hour. Each request now also asks Supabase whether the connection still exists (`agentConnection`, the OAuth userinfo endpoint). Ended gives 401 `invalid_token`; if Supabase can't answer, the request is refused with 503. Not closed: a token already issued can still read the database directly, as that resident, until it expires. Closing that needs a migration.
- **Trust in the agent's app:** the in-chat confirm relies on the app showing the form to the resident, not answering it itself. A resident should connect only apps they trust, and can disconnect any app at once. The drafts page is the path that doesn't depend on the app.
- **While it is off (no `MCP_GATEWAY_KEY`):** the Profile link is hidden, `/api/mcp` answers 503 and the sign-in address 404. The code can therefore be released before the migrations (2026-12-23).
- **Any app may register (2026-12-23):** the resident chose open (dynamic) client registration over registering only Claude, after being told that anyone could then register an app under a trusted-looking name. What still protects residents: AI agents are off until each switches them on, and `/oauth/consent` names the app and where it sends you back to.
- **Switching off in production:** remove `MCP_GATEWAY_KEY` and redeploy, turn off the OAuth server, then `alter role authenticator reset pgrst.db_pre_request`, drop the three `agents_no_storage_*` policies and delete the row in `ooo_private.agent_gateway_keys`. The tables can stay.

## D-082 Housemates are told about changes that affect them — Accepted (2026-12-23)
The household found that adding money in the Cost Centre notified nobody. `expense.created` was in the notification design but never built, and most other shared changes were silent too.

- **Where:** migration 0054 puts triggers on the tables, so forms, the Intern and linked flows are all covered in the same transaction. The person who made the change is never told. Changes with no signed-in person stay silent here.
- **New notices:** expense added, corrected or reversed; rent paid by one person for everyone, or undone; cashback credited or reversed; payment withdrawn; deposit entries; bills added, changed or skipped; tracking budgets changed; calendar events added, changed or cancelled; meals cancelled or back on; repairs taken, dropped, reopened or closed without a fix; household help added, paused, resumed or ended; polls cancelled; residents joining or leaving; an agreed move-out withdrawn, or settled; documents shared.
- **Who:** only the people on the expense, bill, rent or document. House-wide things go to every other resident.
- **One change, one notice.** Expense notices run at commit, so an edit is one "corrected" notice (not a reversal plus a new expense) and a staff payment sends only its staff notice. Rent plans, splits, rules, membership and move-out dates are already announced by their proposals.
- **Phone or round-up:** this extends household choice B (D-050). Money and shared plans now buzz the phone, staff payments included. Bills added/changed/skipped, budgets, cashback, repair updates, new help, cancelled polls, move-out status and shared documents wait for the 8 pm round-up. Notifications settings gain switches for Calendar and Meals.
- **Differs from FSD §FIN-02:** no ₹1 minimum and no batching after three expenses in an hour. Each expense is its own notice.
- **Deliberately silent:** grocery list edits (FSD-CART-01-AC4), pantry, leftovers, dish planning, film suggestions, contacts, move-in tasks, meter readings, private expenses, and a resident paying only their own rent share.
- **Privacy:** lock-screen text has no names, titles or amounts. Staff names and document titles are not in the notice at all.

## D-083 A phone that drops off puts itself back — Accepted (2026-12-23)
The code had a silent way to lose one: when a push service says an address has expired, the server deletes it (the 8 pm round-up leaves no record at all), and the phone still said "on" because the screens asked only the phone.

- **Repair:** each time OOO opens, a phone whose resident turned notifications on there checks that the server still has its address. If not, it gets a new address and saves it (`src/lib/phone-push.ts`, `PhoneKeeper`). An unknown address is never reused, because it may be dead.
- **Consent:** the choice is remembered on the phone, per resident. Turning off clears it. A resident who never opted in on a phone is never signed up, including on a shared phone.
- **Honest status:** the Notifications and Inbox screens show "on" only when the server knows the phone. If the server can't be reached, nothing changes.
- **Test message:** a test skips quiet hours, so its answer now says when other alerts are being held and until when.
- **Limit:** a phone that dropped off before this release has no remembered choice, so its resident taps "Turn on for this phone" once.

## D-084 No quiet hours — Accepted (2026-12-23)
Quiet hours are removed for everyone. This replaces the quiet-hours part of D-050 and the quiet-hours wording in D-083, and departs from BRD BR-COM-02, which lists quiet hours.

- **Now:** alerts that buzz a phone go out straight away at any hour. Everything else still waits for the 8 pm round-up. Category switches still work.
- **Gone:** the quiet-hours section in Profile → Notifications, the quiet-hours note after a test notification, and the time calculation in the app and database (migration 0055).
- **Kept:** times residents had saved stay in `notification_settings`, unread, so this can be undone. Pushes already held when 0055 runs keep their time.
- The house rule about quiet hours is about noise, and is unchanged.

## D-085 The living flat — Accepted (2026-12-23)
The household found the UI basic and approved a prototype ("this looks perfect"), then asked for sound effects. Home becomes a cutaway drawing of the flat, and moving around the app moves through it. This replaces the sticker and hero-art parts of D-053. No route, form, permission or action was removed.

- **Rooms:** money, downtime, food, household and the Intern on the roof. `src/domain/flat` gives every page a place; a unit test fails if a page has none or if a room list drops a link.
- **Camera:** one drawing sits in the signed-in layout and a spring moves it between pages. React view transitions were rejected: they don't animate the back gesture and would redraw the scene on each page.
- **Lights:** a room is lit only when something in it needs the viewer. They never show who is home or what another resident has or hasn't done.
- **Words first:** each room lists its screens by name. Emergency numbers are a plain red button on Home; that page has no drawing and no sound.
- **Props:** a saved expense prints a receipt that tears into the shares, votes are tickets, answers are stamped, dinners sit under lids. All are decorative, with the same facts in plain text beside them. The receipt shows only after the server has saved.
- **Sound:** six short effects (print, tear, punch, stamp, lid, switch) made on the phone with Web Audio, so no files or licences. On by default, off per device in Display and accessibility.
- **Calmer settings:** reduced motion shows end states and no receipt. Plain language and light mode still work.
- **Next three meals (asked for after the iPhone trial, 2026-12-23):** the lids, Home's list and the kitchen's line show the next three meals, each with its own dish. A meal drops off at 11:00, 16:00 or 23:00 IST and tomorrow's joins the end. They used to show one dish a day, dinner first, which hid planned lunches. The full week stays on the Meals page.

## D-087 Days off, festivals and birthdays — Accepted (2026-12-23)
Residents keep a list of office holidays and festivals in the app. The flat dresses up for each, reminders suggest making plans, and people say whether they're up for them. Birthdays get their own look and a planning space the birthday person can't see. Design: `docs/design/2026-12-23-days-off-and-birthdays-design.md`.

- **The list is data, not code.** Residents paste or type it; the app never looks up festival dates, because many depend on the moon or region. Saturday and Sunday off is a constant in `src/domain/occasions`.
- **A festival is not a day off.** Only entries marked "office closed" say so, count towards long weekends or send "No office today".
- **Answers are visible to everyone, and silence is never shown.** Nobody who hasn't answered is named or counted.
- **Birthday secrecy lives in the database.** Row-level policies refuse the person their own space until the day, then open only the plan and notes. They also refuse connected AI agents. Planning writes no activity record. Changing or removing a birthday clears its space, so the date can't be moved to peek. The space goes 30 days after the day.
- **Known limit:** shared expenses are visible to everyone, so the page asks people to add the gift afterwards.
- **Drawings are code, one file per look, loaded only on the day.** Each phone can turn them off. Quiet days have no jokes or movement.

## D-088 Decorations only appear on the day — Accepted (2026-12-23)
The first release of D-087 had a "See the flat dressed up" button on every day's page, so anyone could look early. A resident pointed out that this spoils the surprise. The button and the preview behind it are gone: the flat only dresses up on the day itself, for everyone at once. New looks are checked on dev instead.

## D-089 "I'm away" — Accepted (2026-12-23)
A resident says once which meal is the first they'll miss and which is the first they're back for, and they're out of every meal in between. Design: `docs/design/2026-12-23-away-and-backups-design.md`. Migration 0059.

- **Shared by choice.** Flatmates see the name and dates, because the resident chose to say so and the form tells them. This doesn't change D-025: meals and the cook sheet still show totals, never names.
- **No reason, no place, no history.** There is no field for either. The dates and their notices are deleted the day after the resident is back, and nothing goes in the activity record.
- **Order:** a choice for one meal, then away, then the usual default. Saying "away" clears earlier "in" answers inside the dates; one made afterwards wins.
- **Late meals** change too and are marked late on the cook sheet.
- **Everyone away for the same meals** sends all residents one reminder to tell the cook and other help.
- **Never touches** expenses, splits, rent, polls or decisions.

## D-090 Backups run on a resident's Mac — Accepted (2026-12-23)
Supabase Free has no automatic backups. A script on one resident's Mac makes an encrypted copy of the production database and files every day. This replaces the GitHub Actions plan in ARCHITECTURE §10. How to use it: `docs/BACKUPS.md`.

- **Why not GitHub:** production's secret key would sit with one more company, and reports conflict on whether schedules run reliably on free private repositories.
- **The Mac can lock but not open.** Each copy is encrypted to a public certificate. Opening one needs the recovery key and passphrase, kept elsewhere.
- **Each stored file is downloaded once** and kept encrypted, so daily backups stay far inside the 5 GB monthly transfer limit.
- **Kept:** 30 daily and 12 monthly copies. Something a resident deletes can therefore remain in a locked backup for up to a year.
- **Trade-off accepted:** nothing is backed up while the Mac is off. It catches up when the Mac wakes or its owner signs in.
- **Residents must know:** a backup holds everyone's private records, and whoever has the recovery key and passphrase could read them.

## D-091 New installs use the Supabase CLI, and the server key gets explicit table grants — Accepted (2026-12-24)
- **The problem found:** Supabase projects created since mid-2026 give the server key no access to new public tables. Residents were unaffected, because every migration already grants them exactly what they need. `npm run bootstrap` and `npm run demo:residents` would have failed on every new install.
- **Migration 0060** grants the server key only what those two scripts touch: households, invitations, memberships, profiles and adding audit entries. It gets no direct access to money tables. A test builds the whole database under the new defaults and runs the scripts' statements.
- **Install and update with `supabase db push`.** It records which migrations ran, so an update applies only the new ones. Rehearsed on a local PostgreSQL 17 with a stand-in for Supabase's sign-in tables: 60 migrations, then a second run that changed nothing. Not rehearsed on a brand-new hosted project.
- Installs made by pasting `setup.sql` keep updating by hand, because nothing recorded what they ran.
