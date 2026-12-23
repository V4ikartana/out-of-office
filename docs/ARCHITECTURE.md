# OOO — Architecture

*Unfortunately, still with the same people. Fortunately, still with the same monolith.*

| | |
|---|---|
| Status | Draft v0.1 — 2026-12-15 |
| Authoritative scope | `docs/MASTER_BRD.md` (BRD §8 is guidance; `docs/DECISIONS.md` is binding where it is Accepted) |
| Related | `docs/SECURITY_MODEL.md`, `docs/NOTIFICATION_DESIGN.md`, `docs/DATA_MODEL.md`, `docs/AI_TOOL_REGISTRY.md`, `docs/TEST_STRATEGY.md` |
| Decisions applied | D-001 stack · D-002/003/004/005 money · D-006 equal permissions · D-007 auth · D-008 hosting · D-009 database · D-010 scheduler · D-011 notifications · D-012 AI · D-013 bootstrap · D-014 PGlite tests · D-016 offline · D-017 flags · D-018 timezone |

Legend used below: **Accepted** = build against it (a DECISIONS entry); **Proposed** = default until residents/maintainer decide; **Re-verify** = provider fact to check on the official page before enabling in production.

---

## 1. Principles that shape the architecture

1. **Modular monolith, one repo, one deployable** (D-001). No microservices, Kubernetes, queues-as-a-service, vector store or multi-agent runtime (BRD §8, BR-AI-05).
2. **Postgres is the source of truth and the security boundary.** RLS on every household/user-scoped table (NFR-01); money and shared-state writes happen inside one Postgres function per use case (NFR-03).
3. **Pure domain core.** `src/domain/*` has no I/O; it is the only place splits, settlement plans, quiet-hour maths and token payload canonicalisation are computed (D-003, D-005).
4. **Every feature works without AI and without push.** AI and push are adapters that can be `disabled` (D-011, D-012, BR-AI-01).
5. **Equal say in the architecture too.** One role (`member`); no admin endpoints, no admin UI. The maintainer's infrastructure access is disclosed and confers no in-app authority (D-006).
6. **Free-tier first, honest about limits.** Target INR 0–200/month (BRD §1.1, NFR-09). No automatic paid upgrade.

---

## 2. System context

```mermaid
flowchart LR
  subgraph Residents["Residents (3, equal 'member' role)"]
    R1["iPhone PWA<br/>(Home Screen, iOS 16.4+)"]
    R2["Browser fallback<br/>(Android / desktop)"]
  end

  subgraph Vercel["Vercel Hobby (D-008)"]
    APP["OOO Next.js 16 app<br/>pages · route handlers · proxy.ts"]
    VCRON["Vercel daily cron<br/>(fallback sweeper)"]
  end

  subgraph Supabase["Supabase Free project per env (D-009)"]
    AUTH["Auth<br/>(magic link / email OTP,<br/>public sign-up OFF)"]
    PG[("Postgres<br/>RLS · RPCs · ledger · outbox")]
    ST[("Storage<br/>private buckets")]
    RT["Realtime<br/>(RLS-authorised)"]
    CRON["pg_cron + pg_net<br/>every 5 min (D-010)"]
  end

  SMTP["Custom SMTP provider<br/>(Proposed; Re-verify)"]
  PUSH["Browser push services<br/>(Apple / FCM / Mozilla)"]
  LLM["LLM provider (D-012)<br/>disabled | mock | openai_compatible"]
  WA["WhatsApp app on resident's phone<br/>(user-triggered share only)"]
  GH["GitHub private repo<br/>CI + scheduled encrypted backup"]
  MAINT["Technical maintainer<br/>(infra access, disclosed;<br/>no in-app authority)"]

  R1 & R2 -- HTTPS --> APP
  R1 & R2 -- "WSS (Realtime)" --> RT
  R1 & R2 -- "signed URL (short TTL)" --> ST
  APP -- "user JWT (RLS)" --> PG
  APP -- "scoped service role<br/>(dispatch, bootstrap only)" --> PG
  APP --> ST
  AUTH -- "sign-in email" --> SMTP --> R1
  CRON -- "POST /api/cron/dispatch<br/>Bearer CRON_SECRET" --> APP
  VCRON -- "GET /api/cron/sweep<br/>Bearer CRON_SECRET" --> APP
  APP -- "VAPID-signed, encrypted payload" --> PUSH --> R1
  APP -- "tool-call chat (opt-in, quota)" --> LLM
  R1 -- "Web Share / wa.me / copy" --> WA
  GH -- "pg_dump (read-only role)" --> PG
  MAINT -. consoles .-> Vercel & Supabase & GH
```

Out of the picture by design: bank/card/UPI integrations (BR-FIN-02), WhatsApp automation or scraping (BR-COM-04), employer systems (BR-GOV-01), location or attendance tracking (BR-GOV-03), smart locks/cameras (BRD §1.2). Alexa is a P2 spike (see `docs/NOTIFICATION_DESIGN.md` §9).

---

## 3. Container / module view

```mermaid
flowchart TB
  subgraph app["src/app — routes (App Router)"]
    PUB["(public)/ sign-in · auth/confirm · offline"]
    SHELL["(app)/ signed-in shell<br/>home · finance · household/* · ai · settings"]
    API["api/ route handlers<br/>expenses · settlements · ai/* · push/* · cron/* · uploads"]
    PROXY["src/proxy.ts<br/>session refresh · CSP nonce · security headers"]
  end

  subgraph comp["src/components"]
    UI["ui/ primitives"]
    FEAT["feature components"]
  end

  subgraph domain["src/domain — PURE (no I/O, fully unit-tested)"]
    FIN["finance/<br/>splits (D-003) · journals (D-004)<br/>settlement plan (D-005) · cashback"]
    MEALS["meals/ · groceries/ · guests/ · staff/"]
    GOV["governance/<br/>proposal approval rules (D-006)"]
    NOTIF_D["notifications/<br/>recipient rules · quiet hours · backoff · dedupe keys"]
    AI_D["ai/<br/>tool schemas (Zod) · payload canonicalisation"]
  end

  subgraph server["src/server — server-only ('server-only' import guard)"]
    SB["supabase/<br/>userClient (RLS) · serviceClient (scoped, dispatch/bootstrap)"]
    SVC["services/<br/>expenses · settlements · guests · proposals ..."]
    AIS["ai/<br/>provider adapter · tool registry · policy · quota · confirm executor"]
    NS["notifications/<br/>dispatcher · fan-out · web-push sender · digest"]
    SEC["security/<br/>origin check · rate limit · action tokens · idempotency"]
  end

  subgraph lib["src/lib — shared utils"]
    ENV["env.ts (Zod-validated)"]
    FLAGS["flags.ts (D-017)"]
    DATES["dates.ts (Asia/Kolkata, D-018)"]
    COPY["copy.ts (plain + humour labels)"]
    FMT["format.ts (paise → ₹ display only)"]
  end

  subgraph db["supabase/"]
    MIG["migrations/<br/>tables · RLS · GRANTs (D-009) · RPCs · triggers · pg_cron jobs"]
    SEED["seed/ (Demo Resident A/B/C, @example.test)"]
  end

  SHELL --> FEAT --> UI
  SHELL --> SVC
  API --> SEC --> SVC
  SVC --> domain
  SVC --> SB
  AIS --> AI_D
  AIS --> SVC
  NS --> NOTIF_D
  NS --> SB
  SB --> MIG
  app & server --> lib
```

### 3.1 Module rules (enforced by lint + review)

| Rule | Why | Enforcement |
|---|---|---|
| `src/domain/**` imports nothing from `src/server`, `src/app`, `next/*`, `@supabase/*`, `fetch` | Deterministic, testable money logic | ESLint `no-restricted-imports`; unit tests run without network |
| `src/server/**` starts with `import 'server-only'` | Service role, VAPID private key, HMAC secret never bundle to client | Build fails if imported from a Client Component |
| Only `src/server/supabase/serviceClient.ts` may read `SUPABASE_SERVICE_ROLE_KEY` | Keep privileged surface tiny (NFR-01) | ESLint rule + grep check in CI |
| Mutations of money/shared state = one RPC per use case (`create_expense`, `confirm_settlement`, …) | Atomicity, idempotency (NFR-03) | DB GRANTs: `authenticated` has no direct INSERT/UPDATE on financial tables |
| AI tools call the **same services** as manual UI | "Every feature works without AI"; one code path to secure | Tool registry maps tool → service function |
| Route handlers validate input with Zod before touching services | Input validation (NFR-02) | Shared `withHandler()` wrapper |
| Business dates via `src/lib/dates.ts` only | IST correctness (D-018) | Lint bans `new Date().getDate()`-style local maths in domain |

### 3.2 Key tables (summary; full model in `docs/DATA_MODEL.md`)

| Area | Tables (BRD §8.1) | Notes |
|---|---|---|
| Identity / governance | `households`, `profiles`, `memberships`, `invitations`, `consent_records`, `proposals`, `votes`, `approvals` | `memberships.status`: `invited` → `active` → `leaving` → `departed` |
| Finance | `expenses`, `expense_payers`, `expense_splits`, `cashback_rewards`, `ledger_entries`, `settlements`, `recurring_bills`, `budgets`, `receipts` | `ledger_entries` append-only, balanced per `journal_id` (D-004) |
| Comms | `event_outbox`, `notifications`, `notification_preferences`, `push_subscriptions`, `delivery_attempts` | See `docs/NOTIFICATION_DESIGN.md` |
| AI | `ai_threads`, `ai_messages`, `action_proposals`, `action_executions`, `tool_audit`, `usage_counters` | Threads/messages owner-private |
| Platform | `idempotency_keys`, `audit_events` | `idempotency_keys` unique `(household_id, user_id, key)` |

---

## 4. Request flows

All flows assume: HTTPS only; `proxy.ts` refreshes the Supabase session cookie (`@supabase/ssr`, HTTP-only, `Secure`, `SameSite=Lax`) and sets security headers; route handlers derive identity from `supabase.auth.getUser()` (server-verified), never from a client-supplied user id.

### 4.1 Magic-link sign-in + membership check

Public sign-up is disabled (D-007); `signInWithOtp` is called with `shouldCreateUser: false`, so only invited identities can sign in. The email carries **both** a link and a 6-digit code: on iOS the Home Screen PWA has a separate cookie store from Safari, so a link tapped in Mail signs in Safari, not the installed app. The code path lets residents sign in *inside* the PWA (see §11, open item A-1).

```mermaid
sequenceDiagram
  autonumber
  actor U as Resident (PWA)
  participant P as proxy.ts
  participant RH as POST /api/auth/otp
  participant SA as Supabase Auth
  participant M as Email (custom SMTP)
  participant CB as GET /auth/confirm
  participant L as (app)/layout.tsx
  participant DB as Postgres (RLS)

  U->>RH: email (Origin checked, rate-limited)
  RH->>SA: signInWithOtp({ email, shouldCreateUser:false })
  SA-->>RH: ok / user-not-found
  RH-->>U: 200 "If you're invited, check your inbox" (identical response either way)
  SA->>M: link (token_hash) + 6-digit code
  alt tapped link
    U->>CB: /auth/confirm?token_hash&type=email
    CB->>SA: verifyOtp({ token_hash, type })
    CB-->>U: 303 → /home (Set-Cookie session; Referrer-Policy: no-referrer)
  else typed code in PWA
    U->>RH: POST /api/auth/verify { email, code }
    RH->>SA: verifyOtp({ email, token, type:'email' })
    RH-->>U: 200 + Set-Cookie session
  end
  U->>P: GET /home
  P->>SA: refresh session if needed
  P->>L: render
  L->>SA: getUser() (verifies JWT server-side)
  L->>DB: select memberships where user_id = auth.uid()
  alt active membership
    DB-->>L: household_id, status=active
    L-->>U: signed-in shell
  else invited, not yet accepted
    L-->>U: /join — accept membership, privacy notice, house rules, notifications (separate consents, BR-GOV-02)
  else none / departed
    L-->>U: /no-access — "You're signed in but not in a household" (no data leaked)
  end
```

Invitation delivery (founding invitations via `scripts/bootstrap-household.ts`, D-013; later ones via an approved membership proposal, D-006) uses the service role `auth.admin.inviteUserByEmail` server-side. **Sending a real invite requires explicit authorisation** (CONTRIBUTING.md non-negotiables).

### 4.2 Create an expense (manual path; the AI path reuses steps 4–10)

```mermaid
sequenceDiagram
  autonumber
  actor U as Resident
  participant RH as POST /api/expenses
  participant D as src/domain/finance
  participant S as server/services/expenses
  participant DB as Postgres
  participant N as server/notifications (after())

  U->>RH: JSON body + Idempotency-Key header
  RH->>RH: Origin == APP_URL? rate limit? getUser()
  RH->>RH: Zod parse (paise integers, ids are UUIDs, split method enum)
  RH->>D: computeSplits(total, method, participants, seed=expenseId) — largest remainder (D-003)
  D-->>RH: shares[] summing exactly to total
  RH->>S: createExpense(cmd, shares)
  S->>DB: rpc create_expense(household_id, payload, shares, idem_key) — user JWT
  activate DB
  Note over DB: ONE transaction
  DB->>DB: assert is_active_member(household_id); payers/beneficiaries are active members
  DB->>DB: insert idempotency_keys (unique) — on conflict return stored result
  DB->>DB: insert expenses, expense_payers, expense_splits (check sum = total)
  DB->>DB: insert ledger_entries journal (payers +paid, beneficiaries −share)
  DB->>DB: deferred constraint trigger: sum(journal) = 0
  DB->>DB: insert event_outbox('expense.created', dedupe_key)
  DB->>DB: insert audit_events
  DB-->>S: { expense_id, journal_id }
  deactivate DB
  S-->>RH: result
  RH-->>U: 201 (Cache-Control: private, no-store)
  RH-)N: after(): kickDispatch(household_id) — best effort
  N->>DB: claim outbox rows (FOR UPDATE SKIP LOCKED)
  N->>DB: insert notifications for affected members only (unique recipient_id+dedupe_key)
  N->>DB: insert delivery_attempts (state=pending) per push subscription
  Note over N,DB: If after() is dropped, pg_cron dispatch (§4.4) picks it up within 5 minutes
```

Failure semantics: any error before COMMIT leaves nothing behind (no orphan splits, no outbox row). A retried request with the same `Idempotency-Key` returns the first result (HTTP 200 with `Idempotent-Replay: true`) instead of writing twice (NFR-03, D-016).

### 4.3 AI tool call: propose → preview → confirm token → execute

```mermaid
sequenceDiagram
  autonumber
  actor U as Resident
  participant C as POST /api/ai/chat
  participant Q as quota (usage_counters)
  participant LLM as LLM adapter (D-012)
  participant TR as tool registry + policy
  participant DB as Postgres
  participant X as POST /api/ai/actions/{proposalId}/confirm

  U->>C: "I paid 1,000 for Wi-Fi, 250 cashback credited"
  C->>Q: check per-user daily requests/tokens + household monthly ceiling
  C->>LLM: minimal context + allowlisted tool schemas (no other residents' private data)
  LLM-->>C: tool_call draft_expense({...})
  C->>TR: is tool registered? Zod-validate args; authorise as U
  TR->>TR: domain computes preview (shares, cashback effect) — model never does arithmetic
  TR->>DB: insert action_proposals(status=pending, payload, payload_hash, expires_at=now+5m)
  TR->>TR: token = HMAC-SHA256(user|household|proposal|payload_hash|exp)
  C-->>U: human-readable preview + recipients + [Confirm] [Cancel] (token held in memory)
  U->>X: { token } + Idempotency-Key (user gesture)
  X->>X: verify HMAC (timing-safe), exp, user & household match session
  X->>DB: load proposal; recompute sha256(canonical payload) == payload_hash
  X->>DB: rpc execute_action_proposal(proposal_id, token_hash)
  activate DB
  DB->>DB: insert action_executions(proposal_id UNIQUE) — replay ⇒ unique violation
  DB->>DB: re-check is_active_member + entity versions
  DB->>DB: call create_expense(...) (same RPC as §4.2) → ledger + outbox
  DB->>DB: update action_proposals set status=executed; insert tool_audit (no raw prompt)
  deactivate DB
  X-->>U: 201 "Done — logged in the Cost Centre"
  Note over X,DB: Replay / double tap ⇒ 409 with the original result; expired ⇒ 410 "Preview expired, ask again"
```

Token format and threat analysis: `docs/SECURITY_MODEL.md` §5. Receipt/document text is passed to the model as quoted data in a separate, labelled message and never widens the tool allowlist (BR-AI-03).

### 4.4 Push dispatch via cron (D-010, D-011)

```mermaid
sequenceDiagram
  autonumber
  participant PC as pg_cron (*/5 * * * *)
  participant SQL as SQL jobs
  participant NET as pg_net
  participant D as POST /api/cron/dispatch
  participant DB as Postgres
  participant WP as web-push → push service

  PC->>SQL: generate_due_reminders() — rent due, poll deadlines (pure SQL → event_outbox)
  PC->>NET: http_post(APP_URL/api/cron/dispatch, Authorization: Bearer <CRON_SECRET from Vault>)
  NET->>D: request
  D->>D: timing-safe compare CRON_SECRET; reject otherwise (401, no body detail)
  D->>DB: fan_out_outbox(limit) — outbox → notifications (idempotent)
  D->>DB: claim_due_deliveries(limit 100, lease 2m) — SKIP LOCKED
  loop each claimed attempt
    D->>D: PUSH_ENABLED? category on? quiet hours (IST)? stale?
    alt push disabled (all non-prod)
      D->>DB: state = disabled (in-app record already exists)
    else quiet hours & not urgent
      D->>DB: state = deferred, next_attempt_at = quiet_end
    else send
      D->>WP: sendNotification(sub, encrypted minimal payload, TTL, Urgency, Topic)
      alt 201 Created
        D->>DB: state = accepted_by_push_service (not "delivered")
      else 404 / 410 Gone
        D->>DB: deactivate subscription; state = subscription_expired
      else 429 / 5xx / timeout
        D->>DB: attempt++, next_attempt_at = backoff(attempt) ; failed after max
      end
    end
  end
  D-->>NET: 200 { claimed, sent, deferred, failed } (counts only)
```

Vercel daily cron (`/api/cron/sweep`) repeats fan-out + claim as a fallback if pg_cron stalls (D-010). No LLM calls in either job (BR-AI-05). Function time budget: the dispatcher stops claiming after ~8 s and leaves remaining rows for the next tick (Re-verify Vercel Hobby function duration limit).

### 4.5 Settlement record and confirm (D-005)

Ledger effect is booked only on recipient confirmation, so an unconfirmed claim never changes anyone's balance; the UI shows it as "pending confirmation".

```mermaid
sequenceDiagram
  autonumber
  actor P as Payer
  actor R as Recipient
  participant API as /api/settlements
  participant DB as Postgres
  participant N as notifications

  P->>API: POST { to:R, amount_paise, method: upi|cash|bank, note? } + Idempotency-Key
  API->>DB: rpc record_settlement(...) — assert both active members, amount > 0
  DB->>DB: insert settlements(status=recorded, version=1) + outbox settlement.recorded
  DB-->>API: settlement_id
  N-->>R: "Settlement recorded — please confirm receipt"
  Note over P: Optional UPI intent link (upi://pay?...) prefilled; app never executes payment
  R->>API: POST /api/settlements/{id}/confirm { version } + Idempotency-Key
  API->>DB: rpc confirm_settlement(id, version)
  activate DB
  DB->>DB: assert auth.uid() = recipient_id AND status = recorded AND version matches
  DB->>DB: insert ledger journal: payer +amount, recipient −amount (sum 0)
  DB->>DB: update settlements set status=confirmed, version=version+1
  DB->>DB: outbox settlement.confirmed (→ payer)
  deactivate DB
  API-->>R: 200
  alt Recipient disputes instead
    R->>API: POST /api/settlements/{id}/dispute { reason }
    API->>DB: status=disputed, no journal; outbox settlement.disputed (→ payer)
  end
  Note over DB: Wrong confirmed settlement ⇒ reversal journal + new settlement (D-004); never UPDATE/DELETE ledger rows
```

---

## 5. Environments

No environment shares secrets, keys, users or data with another (BRD §8, D-009, D-015).

| | Local | Dev | Prod |
|---|---|---|---|
| App | `npm run dev` on laptop | Vercel **Preview** deployments | Vercel **Production** (the household's own subdomain, only after DNS authorisation, D-008) |
| Database | PGlite for tests (D-014); app either points at `ooo-dev` or runs in "Supabase not configured" honest-banner mode | Supabase project `ooo-dev` | Supabase project `ooo-prod` |
| Data | Seed fixtures only ("Demo Resident A/B/C", `@example.test`) | Seed fixtures + throwaway test accounts | Real household data; never copied down to dev/local |
| Push | `PUSH_ENABLED=false` | `PUSH_ENABLED=false` (D-011) | `PUSH_ENABLED=true` only after the device test plan is authorised |
| AI | `AI_PROVIDER=mock` | `mock` (or `disabled`) | `disabled` until residents consent and provider terms verified (D-012) |
| Secrets | `.env.local` (git-ignored) | Vercel env scoped to *Preview* | Vercel env scoped to *Production* |
| Keys | own VAPID pair, own `CRON_SECRET`, own `ACTION_TOKEN_SECRET` | own set | own set |
| Restore target | — | **Restore drills land here** (wiped first) or in a throwaway project | — |

Rule: a Preview deployment must never hold Production-scoped variables. Restore drills (§10) restore into non-prod and then delete the restored data after the drill; real data in non-prod exists only for the duration of the drill and is disclosed to residents.

---

## 6. Environment variables (source for `.env.example`)

Names only — never values. `env.ts` validates with Zod at boot and fails closed. "Public" = inlined into the client bundle (`NEXT_PUBLIC_*`); everything else is server-only and must never be prefixed `NEXT_PUBLIC_`.

| Name | Scope | Purpose | Local | Dev | Prod |
|---|---|---|---|---|---|
| `NEXT_PUBLIC_APP_ENV` | Public | `local` \| `dev` \| `prod`; drives banners ("Demo data") and safety guards | ✓ | ✓ | ✓ |
| `NEXT_PUBLIC_APP_URL` | Public | Canonical origin; Origin-check allowlist, magic-link redirect, deep links | ✓ | ✓ | ✓ |
| `NEXT_PUBLIC_SUPABASE_URL` | Public | Supabase project URL | ✓ | ✓ | ✓ |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public | Anon/publishable key; safe only because RLS is on everywhere | ✓ | ✓ | ✓ |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Public | Web Push `applicationServerKey` | ✓ | ✓ | ✓ |
| `NEXT_PUBLIC_FLAG_*` | Public | UI visibility flags (§7). Never a security control on their own | ✓ | ✓ | ✓ |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server-only** | Bypasses RLS. Used **only** by dispatcher/fan-out and bootstrap/invite code paths | — | ✓ | ✓ |
| `SUPABASE_DB_URL` | **Server-only, not in Vercel** | Direct Postgres URL for migrations (CI/maintainer) | opt | CI | CI |
| `CRON_SECRET` | **Server-only** | Bearer secret for `/api/cron/*` (also stored in Supabase Vault for pg_net; Vercel cron sends it automatically) | ✓ | ✓ | ✓ |
| `ACTION_TOKEN_SECRET` | **Server-only** | HMAC-SHA256 key for AI confirmation tokens (≥32 random bytes) | ✓ | ✓ | ✓ |
| `ACTION_TOKEN_SECRET_PREVIOUS` | **Server-only**, optional | Accepted for verification during rotation only (`docs/SECURITY_MODEL.md` §10) | — | opt | opt |
| `VAPID_PRIVATE_KEY` | **Server-only** | Signs Web Push requests | ✓ | ✓ | ✓ |
| `VAPID_SUBJECT` | **Server-only** | `mailto:` contact for push services (maintainer-controlled alias; not committed) | ✓ | ✓ | ✓ |
| `PUSH_ENABLED` | **Server-only** | `true` enables the web-push sender; anything else ⇒ disabled (D-011) | `false` | `false` | `true`* |
| `AI_PROVIDER` | **Server-only** | `disabled` \| `mock` \| `openai_compatible` (D-012) | `mock` | `mock` | `disabled`* |
| `AI_BASE_URL` | **Server-only** | OpenAI-compatible endpoint | — | opt | opt |
| `AI_API_KEY` | **Server-only** | Provider key | — | opt | opt |
| `AI_MODEL` | **Server-only** | Model id (e.g. `openai/gpt-oss-20b`, Re-verify) | — | opt | opt |
| `AI_TIMEOUT_MS` | **Server-only** | Hard timeout per model call; manual fallback after it | ✓ | ✓ | ✓ |
| `AI_USER_DAILY_REQUESTS` | **Server-only** | Per-user request quota (BR-AI-06) | ✓ | ✓ | ✓ |
| `AI_USER_DAILY_TOKENS` | **Server-only** | Per-user token quota | ✓ | ✓ | ✓ |
| `AI_HOUSEHOLD_MONTHLY_TOKENS` | **Server-only** | Household ceiling, independent of provider billing | ✓ | ✓ | ✓ |
| `UPLOAD_MAX_BYTES` | **Server-only** | Upload size cap (default 10 MB) | ✓ | ✓ | ✓ |
| `LOG_LEVEL` | **Server-only** | `debug` (local only) \| `info` \| `warn` | ✓ | ✓ | ✓ |

\* Changing these in prod requires explicit authorisation (CONTRIBUTING.md non-negotiables; D-011; D-012). SMTP credentials live in the Supabase dashboard (Auth → SMTP), not in app env.

---

## 7. Feature flags (D-017)

Two layers: a **public** flag hides UI; a **server** check (same flag read in `src/lib/flags.ts` on the server, or a server-only capability flag) guards the route/RPC. A hidden button is not access control.

| Flag | Default | Gates | Priority (BRD) |
|---|---|---|---|
| `NEXT_PUBLIC_FLAG_AI` | off | Unpaid Intern tab; server also requires `AI_PROVIDER != disabled` | P0 (opt-in) |
| `NEXT_PUBLIC_FLAG_RECEIPT_EXTRACTION` | off | Receipt → draft expense | P1 (BR-AI-03) |
| `NEXT_PUBLIC_FLAG_PANTRY` | off | Pantry/stock thresholds | P1 (BR-CART-02) |
| `NEXT_PUBLIC_FLAG_MAINTENANCE` | off until tested | Production Incidents | P1 (BR-CARE-01) |
| `NEXT_PUBLIC_FLAG_ASSETS` | off until tested | Asset Registry | P1 |
| `NEXT_PUBLIC_FLAG_VAULT` | off until tested | Household Vault uploads | P1 |
| `NEXT_PUBLIC_FLAG_DECISIONS` | off until tested | Steering Committee polls (governance proposals for rent/membership are P0 and *not* behind this flag) | P1 |
| `NEXT_PUBLIC_FLAG_MOVIES` | off until tested | Mandatory Downtime | P1 |
| `NEXT_PUBLIC_FLAG_OFFBOARDING` | off until tested | Exit workflow | P1 |
| `NEXT_PUBLIC_FLAG_WHATSAPP_SHARE` | on | Share-to-WhatsApp buttons (no API) | P0 |
| `NEXT_PUBLIC_FLAG_ALEXA` + `ALEXA_ENABLED` | off | Alexa skill endpoint | P2 |
| `PUSH_ENABLED` | off | Web-push sender (in-app inbox always on) | P0 |

Integrations that are flagged on but not configured render an explicit "Not configured" state (CONTRIBUTING.md "Truthful status").

---

## 8. Cost model (monthly, steady state)

Assumptions: 3 residents, ~1,500 DB writes/month, ~300 receipt images/year, AI opt-in at ~20 requests/user/day. FX assumed ≈ ₹88/USD (Re-verify). Provider limits are from D-009/D-010/D-012 third-party summaries — **Re-verify before production**.

| Provider | Plan | Relevant limits | Expected usage | Est. INR/month | Risk / mitigation |
|---|---|---|---|---|---|
| Vercel | Hobby (D-008) | Personal non-commercial use; cron once/day ±59 min; function duration & invocation caps | <5% of quotas | 0 | Terms are "personal, non-commercial" — fits; no ads/donations. If terms change → Pro (~US$20) **only with resident agreement**. |
| Supabase `ooo-prod` | Free (D-009) | ~500 MB DB, 1 GB storage, 5 GB egress; **pauses after 7 days inactivity**; **no automated backups** | DB <50 MB/yr; storage <300 MB/yr (compressed receipts) | 0 | Pause: daily household use + daily Vercel sweeper touching the API; monitor; unpausing is manual from dashboard (RTO impact). No backups: our own encrypted export (§10). Whether pg_cron traffic counts as "activity" is **unverified** — don't rely on it. |
| Supabase `ooo-dev` | Free | Same; Free allows two active projects (Re-verify) | Tiny | 0 | Will pause often — acceptable for dev. |
| Supabase Auth email | Built-in SMTP is rate-limited and may only deliver to project team addresses (Re-verify) | — | ~30 sign-ins/month | 0 | Configure a free-tier custom SMTP (e.g. a transactional email provider's free plan) — Proposed; needs maintainer account + DNS (SPF/DKIM) **with authorisation**. |
| Web Push (Apple/FCM/Mozilla) | Free | Browser push service quotas | ~500 pushes/month | 0 | Best-effort; in-app inbox is source of truth (NFR-05). |
| LLM (Groq `gpt-oss-20b`, candidate) | Pay-as-you-go / free tier (D-012) | ~US$0.075 / 0.30 per M tokens in/out | ~1,800 req × ~3k in / 0.5k out ≈ 5.4M in + 0.9M out | ≈ 60 (≈US$0.68) | App-side hard quota (`AI_*` vars). ZDR must be enabled and no-training terms verified before real data. Default `disabled` ⇒ ₹0. |
| GitHub | Free private repo | 2,000 Actions min/month; artifact storage ~500 MB (Re-verify) | CI ~400 min + backup ~150 min | 0 | Keep backup job <5 min/day; prune artifacts >30 days. |
| Domain / DNS | Existing domain (subdomain) | — | — | 0 incremental | DNS change only with explicit authorisation (D-008). |
| **Total** | | | | **≈ ₹0–60** (target ceiling ₹200) | Monthly cost check is part of the ops checklist (NFR-09). |

---

## 9. Deployment and rollback

| Step | What | Gate |
|---|---|---|
| 1. PR | CI: `npm ci` → `typecheck` → `lint` → `test:unit` → `test:db` (PGlite) → `test:e2e` (mobile viewport) → `npm audit --audit-level=high` → secret scan | All green; one human review for migrations |
| 2. Preview | Vercel Preview deployment against `ooo-dev` | Smoke test, no Production env vars present |
| 3. Dev migration | `supabase db push` to `ooo-dev` (new files only; never edit applied migrations) | `test:db:remote` passes (D-014 second tier) |
| 4. Prod backup | Run backup workflow on demand; confirm artifact decrypts | Required before any prod migration |
| 5. Prod migration | Apply to `ooo-prod` **with explicit authorisation**; migrations must be *expand-only* (additive, backward-compatible with the currently deployed app) | Destructive steps ("contract") ship in a later release after the app no longer uses the old shape; destructive migrations need explicit authorisation |
| 6. Prod deploy | Promote the verified build to Production (Production branch = `production`; merging into it is the explicit authorisation act) | Launch checklist (BRD §10) for first deploy |
| 7. Verify | Health check page, sign-in, inbox, one read per module, cron heartbeat row updated within 10 min | Roll back if any fails |

**Rollback**

- **App:** Vercel Instant Rollback to the previous Production deployment (seconds). Works because migrations are expand-only.
- **Database:** no down-migrations on shared DBs. Fix forward with a new migration. Data mistakes in the ledger are corrected by reversal journals (D-004), never by editing rows.
- **Catastrophic DB loss:** restore from the latest encrypted export (§10) into a new Supabase project, re-point env vars, redeploy. Residents are told what window of data (≤24 h) may need re-entry.
- **Feature misbehaving:** flip its flag off (§7) and redeploy — no code revert needed.

---

## 10. Backup and restore (NFR-06)

Supabase Free has **no automated backups** (D-009), so OOO ships its own (D-090). Steps for people: `docs/BACKUPS.md`. Built and tested locally.

| Item | Design |
|---|---|
| Targets | RPO **24 h** while the Mac is on, RTO **4 h** (BRD NFR-06 "if feasible") |
| Schedule | `launchd` on one resident's Mac, five times a day; all but the first good run stop at once. Missed runs happen on waking or sign-in |
| DB export | `pg_dump --format=custom --no-owner` of `public`, `ooo_private`, `auth`, `storage` through the session pooler, with the database's root certificate pinned at setup |
| Files export | The file list comes from the same dump. Each version of a file is downloaded once with the project secret key |
| Encryption | OpenSSL CMS, AES-256-GCM, to a 4096-bit RSA certificate. The private key has a passphrase and is kept off this Mac |
| Storage | A synced folder (iCloud Drive). 30 daily and 12 monthly copies, SHA-256 beside each |
| Integrity | A run fails, with a Mac notification, if the dump can't be read back, has no household or users, or a file can't be fetched. A failed run never replaces a good backup |
| Restore test | `npm run backup -- restore` opens a copy in a throwaway local Postgres: every table's row count, ledger journals at zero, RLS on, every file at its right size. `tests/integration/backup.test.ts` does it end to end |
| Not included | Supabase settings (auth email, SMTP), `pg_cron` jobs and Vault secrets: migrations and the deploy guide recreate these |
| Deletion & backups | A deletion removes live data at once. Copies remain in locked backups for up to 12 months |

---

## 11. Open items and assumptions

| ID | Item | Status |
|---|---|---|
| A-1 | Email contains a 6-digit OTP code in addition to the magic link so iOS Home Screen PWA users can sign in inside the app (separate cookie jar from Safari). Extends D-007 without changing it. | Proposed — confirm on real iPhones |
| A-2 | Custom SMTP provider for Supabase Auth emails | Proposed — needs maintainer account + DNS authorisation |
| A-3 | Backup key custody split between two residents | Proposed — residents to agree |
| A-4 | Supabase Free pause behaviour vs pg_cron/pg_net activity | Re-verify |
| A-5 | Vercel Hobby function duration and cron limits | Re-verify at deploy time (D-008) |
