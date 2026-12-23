# OUT OF OFFICE. (OOO) — Functional Specification (FSD)

*Unfortunately, still with the same people.*

| | |
|---|---|
| Version | 0.1 (draft for implementation) |
| Date | 15 December 2026 |
| Source of scope | `docs/MASTER_BRD.md` v1.0 (authoritative). Where this FSD and the BRD disagree, the BRD wins and this FSD is corrected. |
| Architecture constraints | `docs/DECISIONS.md` (D-001 … D-018). This FSD does not contradict any Accepted decision; Proposed/Open decisions are referenced where relevant. |
| Traceability | `docs/TRACEABILITY.md` maps every BR-*/NFR-* to the sections below. |
| Status | Specification only. Nothing described here is claimed to be built. |

---

## Contents

1. [Purpose, audience and reading guide](#1-purpose-audience-and-reading-guide)
2. [Global conventions and cross-cutting rules](#2-global-conventions-and-cross-cutting-rules)
3. [Navigation and shell (Home "After Hours")](#3-navigation-and-shell)
4. [Governance, onboarding and move-in](#4-governance-onboarding-and-move-in)
5. [Finance — "The Cost Centre"](#5-finance--the-cost-centre)
6. [Household operations and social life](#6-household-operations-and-social-life)
7. [Communications, PWA and integrations](#7-communications-pwa-and-integrations)
8. [AI assistant — "The Unpaid Intern"](#8-ai-assistant--the-unpaid-intern)
9. [Profile, settings, privacy and experience](#9-profile-settings-privacy-and-experience)
10. [Non-functional requirements — functional consequences](#10-non-functional-requirements--functional-consequences)
11. [Assumptions](#11-assumptions)
12. [Open decisions](#12-open-decisions)
13. [Appendix A — State machine summary](#13-appendix-a--state-machine-summary)
14. [Appendix B — Notification catalogue](#14-appendix-b--notification-catalogue)

---

## 1. Purpose, audience and reading guide

This document specifies **behaviour**: screens, actions, fields, validation, state transitions, business rules, notifications, permissions and acceptance criteria for every module in the BRD. Data structures are named here at a logical level; physical schema and RLS live in `docs/DATA_MODEL.md` and `docs/SECURITY_MODEL.md`.

**Priority keys** (BRD §9): **P0** essential for first usable launch · **P1** desired by move-in, may ship behind a feature flag (D-017) · **P2** experimental, never a release dependency.

**Acceptance-criterion IDs** follow `FSD-<AREA>-<NN>-AC<k>` where `<AREA>-<NN>` mirrors the BRD requirement (e.g. `FSD-FIN-02-AC3` is the third criterion for BR-FIN-02). Criteria marked **[BRD]** are copied (lightly normalised) from BRD acceptance text; others are derived.

**Examples** use *Demo Resident A, B, C* (`a@example.test` …). Residents' real names appear only when quoting BRD context. No figure in this document is a default value unless explicitly labelled "default".

---

## 2. Global conventions and cross-cutting rules

### 2.1 Identity, roles and permissions

| Rule | Specification |
|---|---|
| G-PERM-1 Single role | Every resident is a `member`. There is no admin/owner/superuser role in data, UI, copy or jokes (D-006). All actions available to one member are available to all members, subject only to the rules below. |
| G-PERM-2 Household scope | Every household-scoped record carries `household_id`. A user sees nothing outside households where they hold an `active` membership (or `leaving` membership, limited per §6.12). Enforced by RLS **and** server checks (NFR-01). |
| G-PERM-3 Owner-private records | Records marked owner-private carry `owner_user_id` and are readable/writable only by that user. Owner-private by default: AI threads/messages, AI action proposals, food preferences and allergies (until explicitly shared), notification preferences, push subscriptions, private documents, private personal expenses, drafts, profile settings, consent records (own). |
| G-PERM-4 Creator-scoped edits | A small set of records may be *edited* only by their creator while remaining *visible* to all members. Currently: **guest notices (host only)**, polls (creator closes/cancels), proposals (proposer withdraws), settlements (payer edits/withdraws before confirmation; recipient confirms/disputes). Other members can view these records in full (minus owner-private fields). |
| G-PERM-5 Governed configuration | Rent allocation, recurring split rules, membership, house rules and budget commitments change only via an approved **proposal** (§4.2.4). Silence/expiry is rejection. |
| G-PERM-6 Maintainer | The technical maintainer has infrastructure access only. This is disclosed on `/profile/who-can-see-what`. No in-app privileges. |
| G-PERM-7 AI | The Intern acts *as the requesting member*, with that member's permissions, through allowlisted tools only (§8). |

### 2.2 Money (D-002, D-003)

- All amounts are **integer paise**. UI inputs accept rupees with up to 2 decimals; the input is parsed to paise with string arithmetic (no floats). Values with more than 2 decimals are rejected (`"Paise only go to two decimal places."`).
- Max single amount: ₹1,00,00,000.00 (10,000,000,00 paise) per expense line — guards against typos; configurable constant. Amounts must be > 0 unless a field explicitly allows 0.
- Percentages are integer **basis points** (100% = 10,000 bp). Weights are positive integers.
- **Split algorithm (all methods):** compute each participant's exact rational share; give `floor`; distribute leftover paise one each by largest fractional remainder; ties ordered by `sha256(seed + ':' + userId)` ascending, `seed` = the source record id (expense id, rent charge id, cashback allocation's parent expense id — see OD-07). Sum of shares always equals the total exactly.
- Display: `₹1,23,456.78` (Indian grouping) via `src/lib/format.ts` only.

### 2.3 Time (D-018)

Store `timestamptz` UTC; compute business dates (due dates, meal days, "today", cut-offs, statement months) in **Asia/Kolkata**. Date-only fields are `date` interpreted in IST. All user-visible times are IST.

### 2.4 Common record fields

Every household table has: `id uuid`, `household_id uuid`, `created_by uuid`, `created_at timestamptz`, `updated_at timestamptz`, `version int` (optimistic concurrency: writes must send the version they read; mismatch → `409 "Someone changed this while you were looking. Reload to see the latest."`). Soft-deletable records add `archived_at`.

### 2.5 Mutations, idempotency and audit

- Every create/transition request from a client carries an `idempotency_key` (UUID generated when the form opens). Replays return the original result; they never create a second record (NFR-03, BR-AI acceptance).
- Money and shared-state writes run in one Postgres function/transaction (CONTRIBUTING.md conventions).
- `audit_events` records: actor, action, entity, entity version, timestamp, and for AI-originated writes the `action_proposal_id`. No raw prompts, receipt images or private text in audit payloads (BR-AI-06).
- Destructive or financial actions require an explicit confirmation step in the UI (BR-UX-03).

### 2.6 Standard UI states

Every screen defines: **loading** (skeleton, no spinner-only screens > 300 ms), **empty** (plain explanation + primary action), **error** (plain message, retry, no stack traces), **offline** (read-only cached shell; forms show *"You're offline — nothing was saved."*; D-016), **not configured** (for integrations: honest banner, no fake success), **forbidden** (`"This belongs to someone else."` — never reveals content).

### 2.7 Notifications (summary; detail §7.2)

Domain changes write an `event_outbox` row in the same transaction (D-011). The fan-out computes **recipients = affected members only**, never the actor (unless the actor asked for a self-reminder), filtered by each recipient's preferences. Each module below lists emitted event types; Appendix B consolidates them.

### 2.8 Copy and humour

Plain label first, optional humorous label second (BR-UX-02), from `src/lib/copy.ts`. Plain-language mode (per user) hides humorous labels. No sarcasm in urgent, safety, emergency, financial-error or privacy text. Fictional metrics carry a visible "Joke" tag.

### 2.9 Feature flags (D-017)

P1 modules: `FLAG_BUDGETS`, `FLAG_PANTRY`, `FLAG_MEAL_VOTING`, `FLAG_MAINTENANCE`, `FLAG_ASSETS`, `FLAG_VAULT`, `FLAG_DECISIONS`, `FLAG_MOVIES`, `FLAG_OFFBOARDING`, `FLAG_AI_RECEIPTS`, `FLAG_AI_WORKFLOWS`, `FLAG_AI_PROACTIVE`. P2: `FLAG_ALEXA`, `FLAG_WHATSAPP_API`. AI as a whole: server setting `AI_PROVIDER` (`disabled` default, D-012). A flagged-off module is hidden from navigation and its routes return 404; its data is retained.

---

## 3. Navigation and shell

### 3.1 Bottom navigation (mobile-first; side rail ≥ 1024 px)

| Tab | Plain label | Humorous label | Route | Primary content |
|---|---|---|---|---|
| 1 | Home | After Hours | `/` | Personal monthly share, dues, today's meals, upcoming guests, my tasks, quick actions, optional joke metric |
| 2 | Finance | Cost Centre | `/finance` | Balances, expenses, add expense, cashback, rent, settlements, budgets, export |
| 3 | Intern (AI) | Unpaid Intern | `/intern` | Private chat, example prompts, attachments, tool preview, confirm/cancel. Shows "not configured" if AI disabled |
| 4 | Household | — (D-075) | `/household` | Tiles: Meals, Groceries, Pantry*, Guests, Staff, Calendar, Repairs*, Assets*, Vault*, Decisions*, Movies*, Move-in (*P1, flagged) |
| 5 | Profile | Profile | `/profile` | Account, privacy, notifications, accessibility, agreements, exports, support, offboarding |

Header: household name, notification bell with unread count (`/notifications`). Footer (Profile/About only): *"An unnecessarily engineered solution to a perfectly manageable problem."*

### 3.2 Home — "After Hours" (P0)

| Card | Content | Primary action |
|---|---|---|
| My month | Personal share of posted shared expenses this IST month; net balance (owe / owed) | View statement |
| Dues | Rent due date & my status; settlements awaiting my confirmation; bills due ≤ 7 days | Pay/record, Confirm |
| Today's meals | Breakfast/lunch/dinner with my in/out state; cut-off countdown | Toggle in/out |
| Upcoming guests | Next 7 days of guest notices (host, time, count) | View |
| My tasks | Move-in tasks I volunteered for, issues I own, votes awaiting me | Open |
| Quick actions | Add expense · Add grocery · Opt out of meal · Guest notice | — each reachable in ≤ 2 taps |
| Joke metric (optional) | e.g. "Household revenue ₹0" tagged **Joke**; hidden in plain-language mode | — |

**Living flat (D-085):** Home opens on a drawing of the flat. Each room is a link with one line of fact and is lit when something in it needs the viewer; emergency numbers are one tap away. The cards follow below.

Acceptance: **FSD-UX-01-AC1** each quick action opens its form in ≤ 2 taps from Home; **FSD-UX-01-AC2** the joke card always shows a "Joke" tag and never uses real data; **FSD-UX-01-AC3** Home renders all cards with empty states when the household has no data.

---

## 4. Governance, onboarding and move-in

### 4.1 Voluntary participation and separation from work — BR-GOV-01 (P0)

**User stories**
- As a resident, I can decline cohabitation, a room proposal, or optional app features without giving a reason, and nobody is told *why*.
- As a resident, I can use a manual alternative (export/print, WhatsApp share) for shared notices and expense review if I choose not to use certain app features.

**Functional rules**
1. Onboarding shows a non-skippable information screen: participation is voluntary; employer conflict-of-interest policy should be checked by each resident independently; OOO is not connected to any employer system. The app records only that the screen was viewed (consent record type `participation_notice`), not any answer about employer policy.
2. No field, role, label or copy anywhere represents employer reporting lines, titles, appraisals or professional matters. Copy review checklist item in `docs/DESIGN_SYSTEM.md`.
3. Optional features (AI, push, meal participation, movies, Alexa) can be turned off per user without affecting access to core finance/guest functions.
4. Declining a proposal records `reject` with an **optional** comment; the comment field is never required.
5. **Manual alternative:** every shared list (expenses, statement, guest notices, meal plan, grocery list) offers *Share / Copy text* and *Export* (CSV or printable view) so a resident can review outside the app.

**Acceptance**
- **FSD-GOV-01-AC1** No data model or UI element contains roles other than `member` or any employer field (schema test + copy lint).
- **FSD-GOV-01-AC2** A resident can reject any proposal without entering a comment.
- **FSD-GOV-01-AC3** Statement, guest notices and meal plan each have a working copy-text/export action usable without AI or push.

### 4.2 Invitations, membership, consent and proposals — BR-GOV-02 (P0)

#### 4.2.1 Household bootstrap (D-013, Proposed)
A household is created only by the server-side script `scripts/bootstrap-household.ts` (never in UI) in state `forming` with N founding invitations. While `forming`, founding invitations are accepted without a proposal. The household becomes `active` when all founding invitations are accepted **or** all accepted founders unanimously approve an `activate_household` proposal.

**Household states:** `forming → active → (dissolving → archived)` — dissolving/archived are out of scope for launch (OD-12).

#### 4.2.2 Invitations

| Field | Type | Validation |
|---|---|---|
| email | text | RFC 5322 basic, lower-cased, ≤ 254 chars; must not belong to an existing active member of this household |
| token | text (server) | 32-byte random, stored hashed; single use |
| expires_at | timestamptz | default created + 7 days (configurable) |
| proposal_id | uuid? | required when household is `active` |
| status | enum | see state machine |

**Invitation state machine:** `pending → accepted` · `pending → expired` (time) · `pending → revoked` (only via approved proposal to revoke, or by the inviting proposal being withdrawn/rejected before acceptance).

Rules: public sign-up disabled (D-007). Sign-in is via magic link to the invited email only. A user can hold one identity (one auth user per email); attempting to accept with a different signed-in email shows *"This invitation is for a different email."* No invitation emails are sent from dev (CONTRIBUTING.md); dev shows the magic link in the server log/console only.

#### 4.2.3 Membership & consent

**Membership state machine:** `invited → active → leaving → former`. `active → leaving` only via an approved exit case (§6.12). No transition removes a member without that member's own approval (no unilateral eviction).

**Separate consents** (each a `consent_records` row: type, document version, accepted_at, withdrawn_at):

| Consent type | Required to use app | Withdrawable | Effect of withdrawal |
|---|---|---|---|
| `membership` | Yes | Only via offboarding | — |
| `privacy_notice` | Yes | Yes | Leads to offboarding flow prompt; access retained until exit is complete |
| `house_rules` (versioned) | Yes for `active` | Re-consent required on each new approved version | Until re-consented, a banner shows; no feature lock (assumption A-05) |
| `notifications` | No | Yes | Push unsubscribed; in-app inbox continues |
| `ai_processing` | No (AI only) | Yes | Intern disabled for that user; threads retained per retention setting |
| `participation_notice` | Viewed | n/a | — |

Onboarding screen sequence (`/onboarding`): Welcome → Participation notice → Privacy notice (accept) → House rules (accept) → Notifications (enable/skip) → AI (enable/skip; hidden if provider disabled) → Install guide (iPhone PWA) → Home. Each step is a separate explicit action; none are pre-ticked.

#### 4.2.4 Proposals (governance engine)

Used for: `rent_allocation`, `recurring_split`, `membership_add`, `membership_exit`, `invitation_revoke`, `house_rules`, `budget_commitment`, `staff_terms`, `asset_ownership`, `activate_household`, `material_purchase` (from Decisions, §6.10).

| Field | Type | Validation |
|---|---|---|
| type | enum (above) | required |
| title | text | 3–120 chars |
| description | text | ≤ 4,000 chars |
| payload | jsonb (typed per type, Zod-validated) | required; immutable once open |
| payload_hash | text | sha256 of canonical payload |
| affected_member_ids | uuid[] | computed server-side by type (default: all active members; for `membership_exit` includes leaver; for `asset_ownership` current + proposed owners); ≥ 1 |
| deadline | timestamptz | 24 h – 30 days from creation; default 7 days |
| status | enum | see below |

**Proposal state machine**

| From | To | Trigger | Who |
|---|---|---|---|
| — | `open` | create | any active member (proposer's creation records their `approve`; A-04) |
| `open` | `approved` | every affected member has `approve` | system |
| `open` | `rejected` | any affected member records `reject` | system |
| `open` | `expired` | deadline passes without all approvals (= rejection) | system (cron, D-010) |
| `open` | `withdrawn` | proposer withdraws | proposer only |

Terminal states are immutable. On `approved`, the payload is applied **in the same transaction** using the stored payload (not re-read from the client), and the target record (e.g. rent allocation) moves to `active`. Votes: `approve | reject` with optional comment; a member may change their vote while `open`. Abstain is **not** available on proposals (abstain exists on non-binding polls only).

Notifications: `proposal.created` → affected members except proposer; `proposal.vote_reminder` → affected members who have not voted, 24 h before deadline; `proposal.resolved` → all affected members.

**Acceptance**
- **FSD-GOV-02-AC1** No public sign-up path exists; an un-invited email cannot obtain a session that sees any household data.
- **FSD-GOV-02-AC2** Consents are recorded as separate rows with document versions; none default to accepted.
- **FSD-GOV-02-AC3** A proposal with one affected member not voting by the deadline ends `expired` and the change is **not** applied.
- **FSD-GOV-02-AC4** A single `reject` resolves the proposal to `rejected`.
- **FSD-GOV-02-AC5** No code path changes rent allocation, recurring split, membership, house rules or budget commitments except proposal approval.
- **FSD-GOV-02-AC6** No member can be moved out of `active` without their own approval.
- **FSD-GOV-02-AC7** Proposal history (votes, comments, timestamps, result) is viewable by all affected members indefinitely (subject to retention policy OD-09).
- **FSD-GOV-02-AC8** A `former` member can sign in only to `/profile/export` and their final settlement view; all new household data is inaccessible (RLS test).

### 4.3 Shared vs private visibility — BR-GOV-03 (P0)

**Rules**
1. Every create form that can hold private content shows a visibility control with explicit wording: **Shared with household** / **Only me**. The default per record type is fixed and documented (table below); there is no "anonymous" option.
2. The app never collects: location, contact lists, office attendance, personal/work calendars, guest relationships, productivity or activity scores.
3. No leaderboards, rankings, "who contributed most", behavioural scores or "anonymous" reports. Aggregate household figures only (e.g. total meals planned, total spend).
4. `/profile/who-can-see-what` lists, per record type, who can see it, plus the maintainer's infrastructure access and backup residue (NFR-07).

| Record type | Default visibility | Can change? |
|---|---|---|
| Shared expense | Household | n/a (shared by definition) |
| Personal expense | Only me (or not recorded) | No — a personal expense is never shown to others |
| Food preferences/allergies | Only me | Yes: user may share allergies with household/cook sheet |
| AI chats | Only me | No sharing feature (BR-AI-06) |
| Documents (vault) | Chosen at upload | Yes, by uploader |
| Notification settings | Only me | No |
| Guest notices | Household | No (courtesy notices are shared) |
| Meal participation (in/out) | Household (counts) + cook sheet totals | No; no reason field |

**Acceptance**
- **FSD-GOV-03-AC1** RLS tests prove another member cannot read or write any owner-private record type (reads, writes, RPCs, Realtime, storage).
- **FSD-GOV-03-AC2** No screen displays per-member comparisons or rankings (design review + e2e snapshot check of Home/Finance).
- **FSD-GOV-03-AC3** The app requests no geolocation, contacts or calendar-read permission (manifest/permissions audit).

### 4.4 Move-in checklist and first run — BR-ONB-01 (P0)

**User stories**
- As a resident, I can see a move-in checklist covering token/deposit/brokerage, lease, room choice, furniture, moving logistics, Wi-Fi, utilities, staff hiring, initial supplies, contacts and rules.
- As a resident, I can volunteer to own a task (never be assigned by someone else), set a due date and receive reminders.

**Screens:** `/household/move-in` (grouped checklist, progress by category — household-level only, not per person), task sheet, `/onboarding` (first login & join), `/profile/install` (iPhone PWA guide: Safari → Share → Add to Home Screen, with screenshots of a demo household).

**Task fields**

| Field | Type | Validation |
|---|---|---|
| title | text | 3–120 |
| category | enum: `deposit_token_brokerage, lease, rooms, furniture, moving, wifi, utilities, staff, supplies, contacts, rules, other` | required |
| owner_user_id | uuid? | only the acting user can set themselves; clearing own ownership allowed |
| due_date | date (IST) | ≥ today when set; optional |
| status | enum | see state machine |
| notes | text | ≤ 2,000 |
| linked_expense_id | uuid? | optional link to a posted expense (e.g. token payment) |

**Task state machine:** `todo → in_progress → done` · `todo|in_progress → blocked → in_progress` · `any non-done → cancelled` · `done → in_progress` (reopen). Any member may change status; only the owner sets/clears themselves as owner.

**Seed template:** a fixed list of generic tasks (no amounts, names or dates) created when a household becomes `active`; members may edit/delete.

**Demo data:** demo households are flagged `is_demo = true`, use Demo Resident A/B/C, and show a persistent "Demo data" banner. Demo and production data never share a project (D-009).

**Notifications:** `task.due_soon` → owner only (24 h before due, 09:00 IST); `task.overdue` → owner only; unowned overdue tasks appear on everyone's Home "My tasks" card under "Needs a volunteer" (no push).

**Acceptance**
- **FSD-ONB-01-AC1** All 11 BRD checklist areas exist as categories with at least one seeded generic task.
- **FSD-ONB-01-AC2** A member cannot set another member as task owner (server rejects).
- **FSD-ONB-01-AC3** First login via invitation → onboarding → Home completes on a mobile viewport (e2e).
- **FSD-ONB-01-AC4** Demo households display a demo banner and contain no real identities (fixture lint).

---

## 5. Finance — "The Cost Centre"

Principle (BRD): *Individual consumption, individual expenses. Collective consumption, collective expenses. Collective savings, collective benefits. Equal say, always.*

Finance home `/finance`: my net balance (prominent), household balances (each member's net, factual, no ranking order — sorted by display name), settlement plan, recent expenses, rent card, cashback pending total (labelled *provisional*), quick actions: **Add expense**, **Record settlement**, **Export**.

### 5.1 Rooms and rent — BR-FIN-01 (P0)

> **No defaults.** The BRD's room/rent table is a non-binding scenario. The app ships with **no** rent amount, allocation, room-to-member mapping or effective date. All values are entered by residents and activated only via an approved proposal.

**User stories**
- As a resident, I can describe rooms and their features, propose a rent amount and allocation, preview alternatives side by side, and activate it only when every affected resident approves.
- As a resident, I can see each month's rent charge, who pays the landlord, my share, due date, payment status, receipts and reminders.

**Screens:** `/finance/rent` (active allocation, this month's charge, history) · `/finance/rent/rooms` (room list/edit) · `/finance/rent/allocations/new` (builder with live preview and up to 3 alternative scenarios side by side) · `/finance/rent/allocations/[id]` (proposal view with votes) · `/finance/rent/charges/[month]`.

**Room fields**

| Field | Type | Validation |
|---|---|---|
| name | text | 1–60, unique in household |
| features | text[] from enum (`attached_washroom, external_washroom_exclusive, private_balcony, common_balcony_access, large_window, …`) + free note ≤ 500 | optional |
| area_sq_ft | int? | 1–5,000 |
| notes | text | ≤ 1,000 |

Room edits are informational (not governed) unless part of an allocation proposal.

**Rent allocation (versioned) fields**

| Field | Type | Validation |
|---|---|---|
| total_paise | bigint | > 0 |
| method | enum `fixed | percentage | custom` (custom = per-member amounts not tied to room) | required |
| lines[] | {member_id, room_id?, amount_paise? , bp?} | one line per active member; fixed/custom: Σ amount = total; percentage: Σ bp = 10,000 then converted with the split algorithm (seed = allocation id) |
| effective_from | date (IST, 1st of month recommended) | ≥ current month start; not overlapping another active allocation |
| effective_to | date? | > effective_from |
| due_day | int | 1–28 |
| payment_mode | enum `single_payer | direct` | `single_payer`: one member pays landlord, others reimburse via ledger; `direct`: each pays landlord own share |
| landlord_payer_id | uuid? | required if `single_payer` |
| status | enum | see below |

**Allocation state machine:** `draft → proposed (proposal open) → active → superseded` · `proposed → rejected` (proposal rejected/expired/withdrawn) · `draft → discarded`. Only one `active` allocation per date. Activating a new one sets the previous `effective_to` and status `superseded` in the same transaction.

**Rent charge (monthly instance)** — generated by SQL scheduler on the 1st (IST) for the active allocation, or on activation for the current month.

| Field | Type | Validation |
|---|---|---|
| month | date (1st of month) | unique per household |
| allocation_id | uuid | |
| due_date | date | month + due_day |
| shares | per member paise (frozen copy of allocation) | Σ = total |
| status | enum | see below |
| payments[] | {payer_id, amount_paise, paid_on, method `upi|bank|cash|other`, reference ≤ 60, receipt_doc_id?} | Σ ≤ total |

**Rent charge state machine:** `scheduled → due → partially_paid → paid` · `due → paid` · `overdue` is a derived flag (due_date < today and not paid), not a state. Corrections: a payment can be reversed (reversal journal) returning the state accordingly.

**Ledger effect:** `single_payer` — when the landlord payment is recorded, post an expense-type journal: payer `+total`, each member `−share`. `direct` — each member's own payment is recorded for status only; no inter-member journal (they paid their own share).

**Notifications:** `rent.due_soon` (3 days before, 09:00 IST) → members with unpaid share (or landlord payer in single_payer mode); `rent.overdue` → same; `rent.paid` → all members (single_payer only); `proposal.*` per §4.2.4.

**Acceptance**
- **FSD-FIN-01-AC1 [BRD]** A ₹33,000 allocation produces shares summing to exactly ₹33,000.00 for fixed, percentage and custom methods (see §5.6 Example 1).
- **FSD-FIN-01-AC2** An allocation whose lines do not sum exactly (fixed/custom) or whose bp ≠ 10,000 cannot be proposed; the builder shows the paise difference.
- **FSD-FIN-01-AC3** An allocation cannot become `active` without `approve` from every affected member; expiry leaves the previous allocation active.
- **FSD-FIN-01-AC4** A fresh database contains zero rent allocations, rooms or amounts (seed/migration test).
- **FSD-FIN-01-AC5** Rent charges are generated once per month (idempotent) and reminders go only to members with unpaid obligations.

### 5.2 Expenses and splits — BR-FIN-02 (P0)

**User stories**
- As a resident, I can record a shared expense in < 30 s with amount, date, category, description, payer(s), beneficiaries, split method, receipt and payment status.
- As a resident, I can exclude non-participants and use equal, fixed, percentage, weighted or item-level splits.
- As a resident, I can keep a personal expense private (or not record it at all).

**Screens:** `/finance/expenses` (filter by month, category, member involvement, status; search) · `/finance/expenses/new` (single screen: amount → description → category → paid by → split between → method; advanced section for multi-payer, items, receipt) · `/finance/expenses/[id]` (detail, split table, cashback, ledger journals, history, *Amend* / *Reverse*).

**Expense fields**

| Field | Type | Validation |
|---|---|---|
| amount_paise | bigint | > 0, ≤ max (§2.2) |
| expense_date | date (IST) | ≤ today + 31 days; ≥ household created − 365 days |
| category | enum `rent, utilities, wifi, electricity, gas, water, staff, groceries, household_supplies, maintenance, furniture_assets, food_delivery, guests, deposit, brokerage, social, other` | required |
| description | text | 1–140 |
| visibility | enum `shared | private` | private ⇒ payers = beneficiaries = [creator], never on ledger |
| payers[] | {member_id, paid_paise} | ≥ 1; Σ paid = amount |
| beneficiaries[] | {member_id, value} by method | ≥ 1 active member; non-participants simply excluded |
| split_method | enum `equal | fixed | percentage | weighted | items` | see rules |
| items[] (items method) | {label ≤ 80, amount_paise > 0, beneficiary_ids[] ≥ 1} | Σ items = amount; each item split equally among its beneficiaries (seed = expense id + item index) |
| receipt_doc_id | uuid? | image/pdf ≤ 10 MB (§6.9 upload rules) |
| payment_status | enum `paid | partially_paid` | expenses represent money already paid by payer(s); unpaid future bills live in rent/recurring bills (A-08) |
| grocery_item_ids | uuid[] | items must be `bought` and not linked to another posted expense (§6.2) |
| status | enum | see below |
| amends_expense_id | uuid? | set when created as an amendment |

**Split rules**
- `equal`: total ÷ n beneficiaries.
- `fixed`: per-beneficiary paise; Σ must equal total exactly (else blocked with difference shown).
- `percentage`: per-beneficiary bp; Σ = 10,000; converted via split algorithm.
- `weighted`: positive integer weights (1–1,000); share ∝ weight.
- `items`: per-item beneficiaries; per-member share = Σ of item shares.
- All methods use the largest-remainder algorithm with seed = expense id (D-003). Shares are persisted (`expense_splits`) at posting; never recomputed afterwards.

**Expense state machine**

| From | To | Trigger | Who | Ledger effect |
|---|---|---|---|---|
| — | `draft` | save draft / AI preview | creator | none; draft is owner-private |
| `draft` | `posted` | post (confirm) | creator | expense journal: each payer `+paid`, each beneficiary `−share`; Σ = 0 |
| `draft` | `discarded` | discard | creator | none |
| `posted` | `reversed` | reverse (with reason ≤ 280) | any payer or beneficiary of the expense (A-06) | reversal journal = exact negation |
| `posted` | `reversed` + new `posted` | amend | as above | reversal journal + new expense (with `amends_expense_id`) in one transaction |

Posted expenses are never updated in place (D-004). Private expenses: `draft → posted` only, never on ledger, visible to owner only; can be deleted (soft) by owner.

**Business rules**
- Default suggestion (not enforced): utilities, Wi-Fi, staff, supplies → `equal` among all active members; groceries for personal use → private or custom.
- Duplicate warning: same amount, same category, same payer, date ±2 days → *"Looks like a duplicate of …"* with link; user may proceed.
- Expenses dated in a settled statement period post in the current open period as kind `expense_late` and appear on the next statement (A-09).
- No card numbers, CVV, UPI PIN or bank credentials are ever requested. Free-text fields run a validator that rejects 13–19-digit card-like numbers passing Luhn (`"Please don't store card numbers here."`).

**Notifications:** `expense.posted` → beneficiaries and payers except the actor, sent as `expense.added`, one per expense (D-082: no threshold or batching); `expense.reversed` / `expense.corrected` → all affected members (payers ∪ beneficiaries of old and new).

**Empty/error states:** no expenses → "No shared spending yet. Suspiciously frugal." + Add expense. Sum mismatch → inline "Off by ₹0.01 — totals must match to the paisa."

**Acceptance**
- **FSD-FIN-02-AC1 [BRD]** ₹1,000 split equally among 3 → ₹333.34 / ₹333.33 / ₹333.33; the ₹333.34 recipient is determined by `sha256(expenseId:userId)` order and is identical on recomputation.
- **FSD-FIN-02-AC2** Every split method yields shares summing exactly to the amount for 10,000 randomised property-test cases.
- **FSD-FIN-02-AC3** A posted expense cannot be UPDATEd or DELETEd (DB trigger test); amend produces reversal + new expense atomically.
- **FSD-FIN-02-AC4** Non-participants have no split row and no ledger entry for that expense.
- **FSD-FIN-02-AC5** Private expenses are invisible to other members (RLS) and never create ledger entries.
- **FSD-FIN-02-AC6** Re-submitting the same idempotency key does not create a second expense.
- **FSD-FIN-02-AC7** A routine equal-split expense can be entered in < 30 s on a mobile viewport (usability script; e2e asserts ≤ 6 interactions).

### 5.3 Cashback and rewards — BR-FIN-03 (P0)

Cashback belongs to the shared expense(s) it was earned on. Rates/caps are configuration, never code constants.

**Screens:** `/finance/cashback` (expected vs credited vs reversed; provisional total clearly labelled) · `/finance/cashback/rules` (optional reward rules per payment instrument *nickname* — e.g. "Demo card 1"; no card numbers) · `/finance/cashback/[id]` (reward detail, allocations, evidence, history). Expense detail shows its cashback section with **Add expected cashback** / **Confirm credited**.

**Reward rule fields (optional helper for expected amounts)**

| Field | Type | Validation |
|---|---|---|
| instrument_nickname | text | 1–40; rejects card-like numbers |
| category | expense category | required |
| rate_bp | int | 0–10,000 |
| cap_paise_per_period | bigint? | ≥ 0 |
| cap_period | enum `statement_month | calendar_month`? | |
| owner_member_id | uuid | the card holder (payer) |
| active_from / active_to | date | |

**Cashback reward fields**

| Field | Type | Validation |
|---|---|---|
| kind | enum `per_expense | statement_level` | |
| expected_paise | bigint | ≥ 0; may be computed from rule, user-editable |
| credited_paise | bigint? | required to move to `credited`; > 0; for each allocation Σ credited allocations ≤ expense gross − other credited cashback on that expense (no double counting) |
| allocations[] | {expense_id, amount_paise} | ≥ 1; Σ = credited (or expected while expected); each expense must be posted, shared, and paid (at least partly) by the reward's recipient member |
| recipient_member_id | uuid | the member who received the cashback (must be a payer of each allocated expense) |
| credited_on | date? | required for `credited` |
| evidence_doc_id | uuid? | optional statement screenshot (card numbers must be redacted — upload warning) |
| status | enum | see below |
| note | text ≤ 280 | |

**Cashback state machine**

| From | To | Trigger | Ledger effect |
|---|---|---|---|
| — | `expected` | add expected | none (provisional only) |
| `expected` | `credited` | recipient (or any member with evidence, A-07) confirms credited amount/date | cashback journal per allocation: recipient `−amount`, each beneficiary of the expense `+share of amount` (split by the expense's own split ratios; seed per OD-07). If the expense's period is settled → `kind = cashback_adjustment` in current period |
| `expected` | `rejected` | not received / ineligible | none |
| `credited` | `reversed` | card issuer clawed back | reversal journal (exact negation), in current period as `cashback_adjustment_reversal` |
| `expected` | `expected` | edit expected amount | none |

Partial credit = `credited` with `credited_paise < expected_paise` (difference shown, not booked). Delayed = stays `expected` (with age shown). Statement-level cashback = one reward with multiple allocations. A second credited reward on the same expense is allowed only within the remaining headroom (gross − already credited).

**Display rules:** expense cards show *Gross*, *Credited cashback*, *Net*; optional toggle *Show provisional net* labels expected amounts as **Provisional — not on the ledger**.

**Notifications:** `cashback.credited` → beneficiaries of allocated expenses; `cashback.reversed` → same; `cashback.expected_stale` → recipient only, 45 days after expected with no confirmation.

**Acceptance**
- **FSD-FIN-03-AC1 [BRD]** Electricity ₹3,000 paid by A, split equally, with confirmed cashback ₹300 yields ₹900 net burden each (§5.6 Example 3).
- **FSD-FIN-03-AC2 [BRD]** An `expected` reward creates no ledger entries; balances are unchanged until `credited`.
- **FSD-FIN-03-AC3 [BRD]** Cashback credited after the period is settled produces a `cashback_adjustment` journal in the current period; settled-period entries are untouched (§5.6 Example 4).
- **FSD-FIN-03-AC4** Σ credited cashback allocated to an expense can never exceed its gross amount; a second reward cannot double count the same paise (constraint test).
- **FSD-FIN-03-AC5** Reversal of a credited reward restores balances exactly to their pre-credit values.
- **FSD-FIN-03-AC6** No field accepts a card number (Luhn-validated rejection test).

### 5.4 Ledger, settlements, statements and exports — BR-FIN-04 (P0)

**Ledger model (D-004).** Append-only `ledger_entries` (member, signed paise; positive = household owes the member). Every financial event writes a **balanced journal** (Σ = 0) with `journal_id`, `kind`, `source_type/source_id`, `posted_at`, `period` (IST month of posting). Kinds: `expense`, `expense_late`, `rent`, `cashback`, `cashback_adjustment`, `cashback_adjustment_reversal`, `settlement`, `reversal`, `adjustment`, `deposit` (P1), `opening_balance` (one-time, via proposal). No UPDATE/DELETE (trigger-enforced).

**Net balance** of a member = Σ of their ledger entries. Household Σ of all balances = 0 at all times (invariant test).

**Screens:** `/finance` (balances + plan) · `/finance/ledger` (journal list, filter by kind/period/member, each journal expandable to its balanced lines) · `/finance/settlements` (pending, confirmed, disputed) · `/finance/settlements/new` · `/finance/statements` (list of months) · `/finance/statements/[month]` (readable statement) · `/finance/export`.

#### 5.4.1 Settlement plan (D-005)
Computed on demand from current net balances: repeatedly match the largest debtor with the largest creditor for `min(|debt|, credit)`; ties by member id hash (deterministic). For three members: ≤ 2 transfers. The plan is a suggestion, not a ledger record.

#### 5.4.2 Settlements

| Field | Type | Validation |
|---|---|---|
| from_member_id | uuid | the payer (must be the acting user when recording) |
| to_member_id | uuid | ≠ from; active or leaving member |
| amount_paise | bigint | > 0; may be less than (partial) or differ from the plan; > plan amount allowed with warning "This is more than you owe." |
| method | enum `upi | bank | cash | other` | |
| reference | text ≤ 60 | optional UTR/note; rejects card-like numbers |
| paid_on | date (IST) | ≤ today |
| idempotency_key | uuid | required, unique per household |
| status | enum | see below |
| dispute_reason | text ≤ 280 | required on dispute |

**Settlement state machine**

| From | To | Trigger | Who | Ledger effect |
|---|---|---|---|---|
| — | `recorded` | record payment | payer | none yet (shown as "awaiting confirmation") |
| `recorded` | `confirmed` | confirm receipt | recipient | settlement journal: payer `+amount`, recipient `−amount` |
| `recorded` | `disputed` | flag discrepancy | recipient | none |
| `recorded` / `disputed` | `withdrawn` | withdraw (e.g. wrong amount) | payer | none |
| `disputed` | `confirmed` | recipient confirms after resolution | recipient | settlement journal |
| `confirmed` | (reversal) | refund/correction | either party records a reversal; counter-party confirms | reversal journal (exact negation); original stays `confirmed` with `reversed_by` link |

**UPI intent (convenience):** *Open UPI app* builds `upi://pay?pa=<payee VPA>&pn=<display name>&am=<amount>&cu=INR&tn=OOO settlement` from the recipient's **self-entered** VPA in their profile (optional). The app never executes payment or reads back status; the payer returns and records the payment manually. If the recipient has no VPA, the button is hidden. Not shown on desktop.

#### 5.4.3 Monthly statements and periods
- Statement month = calendar month in IST. Statement for month M is available from the 1st of M+1 (generated by SQL scheduler, also viewable live for the current month as *"In progress"*).
- Statement contents: opening balance per member, journals in period (grouped by kind), cashback credited, adjustments, closing balance, suggested settlement plan, list of pending (unconfirmed) settlements, provisional (expected) cashback shown separately and excluded from totals.
- **Period status:** `open → statement_issued → settled`. `settled` when, after issue, every member's balance as of period close has been brought to zero by confirmed settlements (system-evaluated). A journal whose source belongs to a settled period is posted in the current open period with an adjustment kind; the settled statement is never regenerated differently (immutable snapshot with hash).
- Balances carry forward automatically (they are cumulative).

#### 5.4.4 Exports
- `/finance/export` → CSV (UTF-8, RFC 4180, amounts as rupees with 2 decimals **and** a paise column) for: expenses, splits, ledger entries, settlements, cashback. Columns include ids, dates (IST), kind, member display name, amounts, status, description. Exported files are generated on demand server-side and streamed with `Cache-Control: private, no-store`; not stored.
- Readable statement: printable HTML (`/finance/statements/[month]?print=1`) styled for A4/PDF via the browser's print dialog.
- Exports include only data the requester can see (shared + their own private).

**Notifications:** `settlement.recorded` → recipient; `settlement.confirmed` → payer; `settlement.disputed` → payer; `statement.ready` → all members (1st of month, 09:00 IST, "Financial closure: your monthly settlement is ready."); `settlement.reminder` → debtors in plan, 7 days after statement if unpaid (max once/week).

**Acceptance**
- **FSD-FIN-04-AC1 [BRD]** Every journal balances to 0 paise; household total of balances is 0 after any sequence of operations (property test).
- **FSD-FIN-04-AC2 [BRD]** Repeating the same settlement submission (same idempotency key) creates exactly one settlement.
- **FSD-FIN-04-AC3** A `recorded` settlement does not change balances; `confirmed` does.
- **FSD-FIN-04-AC4** For 3 members the plan has ≤ 2 transfers and applying it brings all balances to 0.
- **FSD-FIN-04-AC5 [BRD]** Totals and statements are repeatable: regenerating a statement for a settled month yields identical numbers and hash.
- **FSD-FIN-04-AC6** CSV export round-trips: Σ of paise column per journal = 0; amounts match the UI to the paisa.
- **FSD-FIN-04-AC7** The UPI link never contains anything except payee VPA, display name, amount, currency, note; no deep link is auto-opened.

### 5.5 Budgets, recurring bills and extended finance — BR-FIN-05 (P1, `FLAG_BUDGETS`)

**Scope:** recurring bill templates, category budgets and budget vs actual, receipt extraction (see §8.3), household and private personal summaries, deposit contributions and refund/deduction ledger, brokerage, jointly owned purchases (link to §6.8), reimbursements, monthly digest, manual meter readings.

**Recurring bill template fields**

| Field | Type | Validation |
|---|---|---|
| name | text | 1–80 |
| category | expense category | |
| expected_amount_paise | bigint? | > 0 or null (variable bills) |
| cadence | enum `monthly | bimonthly | quarterly | yearly` | |
| due_day | int | 1–28 |
| default_payer_id | uuid? | |
| default_split | split spec (method + beneficiaries) | changes to an *active* template's split require a `recurring_split` proposal |
| reminder_days_before | int | 0–14, default 3 |
| status | enum `draft → proposed → active → paused → ended` | `draft→active` via proposal when split is non-equal-all; `active↔paused`, `→ended` by any member with notice to all |

**Bill instance:** `upcoming → due → paid (expense posted & linked) | skipped (reason)`. Paying creates a pre-filled expense draft from the template; the payer confirms the actual amount.

**Budgets:** per category per month, `amount_paise`; a household budget commitment (one that implies contributions) requires a `budget_commitment` proposal; informational budgets (tracking targets) do not. Budget vs actual uses posted shared expenses net of credited cashback. Warning at 80% and 100% → in-app only to all members (no push by default).

**Deposit ledger:** `deposit_entries` {member, kind `contribution | refund | deduction`, amount, date, note, evidence}. Deposit contributions are tracked separately from the operating ledger (they are owed by the landlord, not by members) unless a member fronted another's share, which is posted as an ordinary expense. Deductions at exit are allocated per §6.12.

**Personal summary** (`/finance/summary/me`): owner-only view of my shares, my private expenses, my confirmed savings (cashback shares). **Household summary**: totals by category vs baseline (baseline = months explicitly marked as baseline by any member; no invented savings).

**Meter readings:** manual `{meter, reading, read_on, photo?}`; consumption = difference; no per-person attribution.

**Monthly digest:** in-app notification on the 1st (and optional push) with totals, budget status and pending actions; AI narrative optional (§8.5).

**Prohibitions:** no credit scoring, wealth estimates, or per-member spending comparisons.

**Acceptance**
- **FSD-FIN-05-AC1** A recurring template generates exactly one instance per cadence period (idempotent scheduler test).
- **FSD-FIN-05-AC2** Changing an active template's default split without an approved proposal is rejected.
- **FSD-FIN-05-AC3** Budget vs actual equals Σ posted shared expenses − Σ credited cashback for the category/month.
- **FSD-FIN-05-AC4** Personal summaries are visible to their owner only (RLS).
- **FSD-FIN-05-AC5** Savings figures appear only when a baseline is set; otherwise the card says "No baseline agreed yet."

### 5.6 Worked finance examples (golden test cases)

All examples use Demo Residents A, B, C. Figures are illustrative test fixtures, **not** defaults. Shown in rupees; stored in paise.

**Example 1 — Rent ₹33,000 totals exactly (FSD-FIN-01-AC1).** Allocation entered as *weighted 7 : 6 : 5* (demo weights, not the BRD proposal) on ₹33,000 = 3,300,000 paise:

| Member | Exact share (paise) | Floor | Remainder | Final |
|---|---:|---:|---:|---:|
| A (7) | 1,283,333.33 | 1,283,333 | 0.33 | ₹12,833.33 |
| B (6) | 1,100,000.00 | 1,100,000 | 0.00 | ₹11,000.00 |
| C (5) | 916,666.67 | 916,666 | 0.67 | ₹9,166.67 (+1 paisa, largest remainder) |
| **Total** | | 3,299,999 | 1 leftover | **₹33,000.00** |

The same exact-total property holds for fixed amounts (Σ validated before proposal) and percentages (bp → split algorithm).

**Example 2 — ₹1,000 ÷ 3 (FSD-FIN-02-AC1).** 100,000 paise / 3 = 33,333.33 each → floors 33,333 × 3 = 99,999; 1 leftover paisa. All remainders tie (0.33), so the paisa goes to the member with the lowest `sha256(expenseId + ':' + userId)`. Result: **₹333.34 / ₹333.33 / ₹333.33**, total ₹1,000.00, identical on every recomputation; a different expense id may favour a different member.

**Example 3 — Cashback on Wi-Fi and electricity (FSD-FIN-03-AC1).** A pays Wi-Fi ₹1,000 and electricity ₹3,000; both split equally among A, B, C. Cashback confirmed `credited`: ₹250 (Wi-Fi), ₹300 (electricity). For illustration assume the Wi-Fi tie-break ranks B first (B absorbs the extra paisa in both the expense and its cashback journal, as both use the expense id as seed — see OD-07).

| Journal | A | B | C | Σ |
|---|---:|---:|---:|---:|
| J1 Wi-Fi expense (A paid 1,000; shares 333.33 / 333.34 / 333.33) | +666.67 | −333.34 | −333.33 | 0 |
| J2 Wi-Fi cashback credited 250 (A −250; shares +83.33 / +83.34 / +83.33) | −166.67 | +83.34 | +83.33 | 0 |
| J3 Electricity expense (A paid 3,000; 1,000 each) | +2,000.00 | −1,000.00 | −1,000.00 | 0 |
| J4 Electricity cashback credited 300 (100 each) | −200.00 | +100.00 | +100.00 | 0 |
| **Net balance** | **+2,300.00** | **−1,150.00** | **−1,150.00** | **0** |

Settlement plan: B → A ₹1,150; C → A ₹1,150. **A is reimbursed ₹2,300**, keeps the ₹550 cashback against the ₹4,000 gross paid: 4,000 − 550 − 2,300 = **₹1,150 net burden — identical to B and C** (Wi-Fi ₹250 + electricity ₹900 each).

**Example 4 — Cashback after settlement → adjustment journal (FSD-FIN-03-AC3).** January: only J1 exists (A +666.67, B −333.34, C −333.33). B pays A ₹333.34 and C pays A ₹333.33; both confirmed → balances 0; January becomes `settled`. In February the ₹250 Wi-Fi cashback is credited. The system posts journal J5 with `kind = cashback_adjustment`, `period = February`, `source = cashback reward → Wi-Fi expense (January)`:

| Journal | A | B | C | Σ |
|---|---:|---:|---:|---:|
| J5 cashback_adjustment | −166.67 | +83.34 | +83.33 | 0 |

February plan: A → B ₹83.34, A → C ₹83.33. January's statement and hash are unchanged. Final net Wi-Fi burden: ₹250.00 each.

**Example 5 — Reversal after settlement.** If the ₹250 cashback in Example 4 is later clawed back (`credited → reversed`), J6 `cashback_adjustment_reversal` = exact negation of J5 (A +166.67, B −83.34, C −83.33), posted in the current period.

**Example 6 — Pending reward not booked.** An `expected` ₹250 cashback on J1 shows "Provisional net ₹250 each" in the expense card when the toggle is on; ledger balances remain A +666.67 / B −333.34 / C −333.33.

---

## 6. Household operations and social life

Household hub `/household`: tiles for each module (flagged-off modules hidden). All modules work without AI (BRD §4 acceptance).

### 6.1 Meals — "Food for Thought" — BR-MEAL-01 (P0), BR-MEAL-02 (P1, `FLAG_MEAL_VOTING`)

**User stories**
- As a resident, I can see the weekly menu for breakfast, lunch and dinner and opt in/out of any meal without giving a reason.
- As a resident, I can record my preferences and allergies privately and choose to share allergies with the cook sheet.
- As a resident, I can produce consolidated cook instructions with servings that reflect opt-outs and guests.
- (P1) As a resident, I can vote on meal options, ask the Intern for menu suggestions within a budget, attach optional recipes and push ingredients to the grocery list.

**Screens:** `/household/meals` (week view, today first; per slot: dish, my in/out toggle, total servings, cut-off) · `/household/meals/plan` (edit week) · `/household/meals/cook-sheet?date=` (printable/shareable consolidated instructions) · `/profile/food` (my preferences/allergies, owner-private).

**Meal plan / slot fields**

| Field | Type | Validation |
|---|---|---|
| week_start | date (Monday, IST) | unique per household |
| slot.date | date | within week |
| slot.meal | enum `breakfast | lunch | dinner` | unique (date, meal) |
| slot.dish | text | ≤ 120; optional (empty = "Not planned") |
| slot.notes_for_cook | text | ≤ 500 |
| slot.cutoff_at | timestamptz | default per meal (configurable household setting, e.g. breakfast: previous day 21:00, lunch: same day 09:00, dinner: same day 15:00 — **defaults to confirm, OD-14**) |
| slot.extra_servings | int | 0–20 (e.g. guests) |
| slot.recipe_url / recipe_text | url? / text ≤ 4,000 | P1; https only |
| slot.status | enum `planned → locked (after cutoff) → served | cancelled` | |

**Participation:** `meal_participation {slot_id, member_id, state: in | out}`. Default state per member is a personal setting (`in` or `out`, A-10). No reason field exists. Changes after cut-off are allowed but flagged "late change" in the cook sheet and notify the household (cook coordination) — not the reason.

**Food preferences (owner-private):** `diet` enum (`vegetarian, eggetarian, non_vegetarian, vegan, jain, other`), `allergies[]` (text tags ≤ 40 each, ≤ 20), `dislikes[]`, `share_allergies_with_household` bool (default false), `share_with_cook_sheet` bool (default false). Explicit consent screen before first save (health-adjacent data).

**Cook sheet:** per day: each slot's dish, total servings = in-members + extra_servings, consolidated shared allergy/diet notes (only from members who opted to share; shown without names if member chooses "share anonymously in cook sheet" — note: with 3 people anonymity is weak, the UI says so per BR-GOV-03), notes for cook. Shareable via WhatsApp share (§7.3) and printable.

**P1 additions:** meal polls (uses poll engine §6.10, non-binding), Intern `suggest_menu` within a budget (suggestions only), "Add ingredients to groceries" (creates grocery items in `needed` after preview). Allergy constraints shown as user-verified; the app never claims a dish is allergen-free. No calorie counts, diet scores or health advice.

**Notifications:** `meal.plan_published` → all members (weekly, once); `meal.late_change` → all members except actor (in-app only; push optional by preference); `meal.cutoff_reminder` → members who have not changed default and opted into reminders (owner preference).

**Acceptance**
- **FSD-MEAL-01-AC1 [BRD]** Opting out of a meal immediately reduces that slot's cook-sheet servings by 1.
- **FSD-MEAL-01-AC2** No opt-out flow contains a reason field.
- **FSD-MEAL-01-AC3** Preferences/allergies are readable only by their owner unless the owner enables sharing (RLS).
- **FSD-MEAL-01-AC4** The cook sheet can be shared/printed without AI.
- **FSD-MEAL-02-AC1** AI menu suggestions never modify the plan without confirmation and respect shared allergy tags as constraints in the prompt; the UI tells users to verify allergens.
- **FSD-MEAL-02-AC2** A meal poll result does not change the plan automatically; a member applies it.

### 6.2 Groceries — "Resource Provisioning" — BR-CART-01 (P0)

**User stories:** add items by text (or via Intern), see one shared list grouped by category, mark in cart / bought, undo, and link bought items to one expense without duplication.

**Screens:** `/household/groceries` (sections: Needed, In cart, Bought (last 7 days), quick-add bar at top) · item sheet · *Create expense from bought items* action.

**Grocery item fields**

| Field | Type | Validation |
|---|---|---|
| name | text | 1–80; normalised (trim, lower-case, singularised via simple rules) for duplicate detection |
| quantity | numeric(10,3) | > 0, ≤ 9,999 (non-money; decimal allowed) |
| unit | enum `pcs, kg, g, l, ml, pack, dozen, bunch, other` | default `pcs` |
| category | enum `produce, dairy, staples, spices, snacks, beverages, cleaning, toiletries, other` | default `other` |
| note | text ≤ 200 | |
| visibility | `shared | private` | private = personal list item, owner only |
| status | enum | see below |
| purchaser_member_id | uuid? | set on `bought` |
| bought_at | timestamptz? | |
| expense_id | uuid? | set when linked; unique link (one item → at most one posted expense) |
| source | enum `manual | ai | meal_plan | pantry` | |

**Grocery item state machine**

| From | To | Who | Rule |
|---|---|---|---|
| — | `needed` | any | duplicate check: same normalised name + unit in `needed`/`in_cart` → prompt "Already on the list (2 kg). Add 1 kg more?" → merge quantity or keep separate |
| `needed` | `in_cart` | any | |
| `in_cart` | `needed` | any | undo |
| `needed` / `in_cart` | `bought` | any (becomes purchaser) | sets purchaser, bought_at |
| `bought` | `in_cart` | purchaser or any | undo; only if `expense_id` is null **or** the linked expense is reversed (then link cleared) |
| `needed` / `in_cart` | `removed` | any | soft remove, undo toast 10 s |
| `removed` | `needed` | any | restore (within 7 days) |

**Expense link:** *Create expense* from selected `bought` items opens an expense draft (category groceries, payer = purchaser, items method pre-filled with item labels and blank amounts, or single total). On posting, each item's `expense_id` is set in the same transaction; an item already linked to a posted expense cannot be selected (constraint). Reversing the expense clears links (items return to `bought`, unlinked).

**Notifications:** none per edit (BR-COM-02). Optional `groceries.shopping_trip` → all members when a member taps "I'm going shopping" (user-triggered, P0 nice-to-have, in-app).

**Acceptance**
- **FSD-CART-01-AC1 [BRD]** A purchased grocery item links to exactly one expense; attempting to link it to a second posted expense fails.
- **FSD-CART-01-AC2** Adding "Milk 1 l" when "milk 1 l" is needed triggers the duplicate prompt.
- **FSD-CART-01-AC3** Undo from `bought` is blocked while linked to a posted expense, and allowed after that expense is reversed.
- **FSD-CART-01-AC4** No push notification is emitted for ordinary add/edit/check-off.

### 6.3 Pantry — BR-CART-02 (P1, `FLAG_PANTRY`)

Optional lightweight inventory; no requirement to track every item.

| Field | Type | Validation |
|---|---|---|
| name | text 1–80 | unique normalised per household |
| quantity / unit | numeric / enum | ≥ 0 |
| low_threshold | numeric? | ≥ 0 |
| expiry_date | date? | |
| location | enum `kitchen, fridge, freezer, store, other` | |
| status | `in_stock → low → out` (derived from quantity vs threshold) · `archived` | |

Rules: marking a grocery item `bought` may (if the user ticks "Update pantry") increase the matching pantry quantity. Falling to `low`/`out` offers "Add to groceries" (suggestion, not automatic). Expiry reminders 2 days before (09:00 IST) → in-app to all members (no push by default). Intern may only read pantry rows that exist; it must not invent stock (BR-AI-04).

**Acceptance:** **FSD-CART-02-AC1** Crossing a threshold creates a suggestion, never a grocery item without user action. **FSD-CART-02-AC2** The pantry module can be disabled entirely without affecting groceries.

### 6.4 Guests — "External Stakeholders" — BR-GUEST-01 (P0)

**User stories**
- As a host, I can create, update or cancel a courtesy notice (arrival, optional departure, count/type, optional description) and the other residents are notified.
- As a resident, I can see upcoming guests on Home and the calendar. I cannot edit another resident's notice.

**Screens:** `/household/guests` (upcoming, past 30 days) · `/household/guests/new` · `/household/guests/[id]` (view for all; edit/cancel for host only) · preview step showing recipients and message before sending (also used by AI `draft_guest_notice`).

**Guest notice fields**

| Field | Type | Validation |
|---|---|---|
| host_member_id | uuid | = creator; immutable |
| arrival_at | timestamptz | required; ≥ now − 1 h (allows "just arrived"), ≤ now + 365 d |
| departure_at | timestamptz? | > arrival_at; if overnight (crosses 04:00 IST next day) the notice is tagged `overnight` |
| guest_count | int | 1–20 |
| guest_type | enum `friend, family, colleague, service_visit, other` (optional, "Prefer not to say" default) | |
| description | text ≤ 280 | optional; UI hint: "No names needed." |
| share_to_whatsapp | bool | UI action only |
| status | enum | see below |

Guest identity, phone numbers or relationships are **never** required or requested.

**Guest notice state machine**

| From | To | Trigger | Who |
|---|---|---|---|
| — | `scheduled` | create | any member (becomes host) |
| `scheduled` / `updated` | `updated` | edit time/count/description | host only |
| `scheduled` / `updated` | `cancelled` | cancel | host only |
| `scheduled` / `updated` | `completed` | system: departure_at passed, or arrival day end (23:59 IST) if no departure | system |

Calendar event is the **same** event updated/cancelled (not a new event). No approval gate. Longer-stay rules (house rules, OD-02) are displayed as an informational banner if an `overnight`/multi-night notice exceeds a configured threshold; they never block creation.

**Retention:** completed/cancelled notices are hidden after 30 days and purged per retention policy (NFR-07, OD-09).

**Notifications:** `guest.created` / `guest.updated` / `guest.cancelled` → all active members except host. Lock-screen text: "Guest notice: arrival today 7:00 PM" (no description). Humorous variant: "External stakeholder incoming."

**Acceptance**
- **FSD-GUEST-01-AC1 [BRD]** A guest notice creates an in-app notification for each of the other two residents and none for the host.
- **FSD-GUEST-01-AC2 [BRD]** Cancelling updates the same calendar event (same id, status cancelled) and notifies the other residents.
- **FSD-GUEST-01-AC3** A non-host member's update/cancel attempt is rejected by server and RLS, but they can read the notice.
- **FSD-GUEST-01-AC4** The create form has no required field about guest identity or relationship.

### 6.5 Staff — "Managed Services" — BR-STAFF-01 (P0)

**User stories:** record the cook/maid, agreed schedule and salary, mark leave/absence, arrange replacement, optionally mark service completion, and pay them with the payment linked to the ledger.

**Screens:** `/household/staff` (providers, this week's schedule, absences) · `/household/staff/[id]` (terms, schedule, absences, payments) · *Report absence* sheet · *Pay* (creates expense, category `staff`).

**Service provider fields (minimum data)**

| Field | Type | Validation |
|---|---|---|
| display_name | text 1–60 | first name or alias |
| role | enum `cook, maid, cleaner, driver, other` | |
| phone | text? | E.164 India format; stored only with the provider's consent checkbox "They agreed we can store this" |
| agreed_salary_paise | bigint? | > 0; changes via `staff_terms` proposal |
| pay_cycle | enum `monthly, weekly, per_visit` | |
| status | `active → paused → ended` | |
| notes | text ≤ 500 | no ID numbers (validator rejects 12-digit Aadhaar-like and PAN patterns) |

**Schedule:** recurring weekly slots `{weekday, start_time, end_time, tasks text ≤ 200}`. **Absence:** `{provider, date_from, date_to, reason_category: leave | unwell | unknown | other (optional), replacement_note ≤ 200}`; state `reported → cancelled` (if they turn up). **Service completion (optional):** any member can tick "done today"; never used for ratings or penalties. **Payments:** creates a shared expense (equal split by default among active members) with `service_payment` link `{provider, period}`; duplicate payment for the same provider+period warns.

No biometrics, location, photos of staff, ratings or performance scores.

**Notifications:** `service.absence` → all active members (neutral: "Managed service interruption: cook unavailable tomorrow." / plain: "Cook unavailable tomorrow"); also flags affected meal slots on the cook sheet; `service.payment_due` → in-app to all, per pay cycle.

**Acceptance**
- **FSD-STAFF-01-AC1 [BRD]** Recording cook absence notifies every other active member and marks affected meal slots.
- **FSD-STAFF-01-AC2** Staff payment creates exactly one posted shared expense linked to provider+period.
- **FSD-STAFF-01-AC3** Changing agreed salary requires an approved `staff_terms` proposal.
- **FSD-STAFF-01-AC4** No staff field accepts ID-document numbers; phone requires consent checkbox.

### 6.6 Household calendar — BR-CAL-01 (P0)

A read-mostly aggregate of household events; no import of personal/work calendars; no whereabouts.

**Screens:** `/household/calendar` (agenda list default; week view) · *Add social event* · *Export*.

**Event sources (derived, one event per source record, kept in sync):** guest notices, meal slots (optional layer), rent/bill due dates, staff schedule & absences, maintenance visits, movie nights, proposal/poll deadlines, move-in task due dates, manual `social` events.

**Manual event fields:** title 1–80, starts_at, ends_at? (> starts_at), all_day bool, location_note ≤ 80 (e.g. "Living room"), description ≤ 500. Any member can edit manual events (equal rights) with history.

**Export:** per-user `.ics` download of upcoming 90 days of shared events (`/api/calendar/ics`, authenticated, `no-store`). No public subscription URL at launch (A-11). Exported events exclude guest descriptions.

**Acceptance:** **FSD-CAL-01-AC1** A guest notice appears once on the calendar and changes/cancellation update that same event. **FSD-CAL-01-AC2** The app never requests calendar-read permissions or imports external calendars. **FSD-CAL-01-AC3** ICS export requires authentication and contains only shared events.

### 6.7 Maintenance — "Production Incidents" — BR-CARE-01 (P1, `FLAG_MAINTENANCE`)

**Screens:** `/household/issues` (open first) · `/household/issues/new` · `/household/issues/[id]` · **Emergency contacts** card pinned on the list and on Home when any `urgent` issue is open, and always reachable at `/household/emergency` (P0 even if module flagged off — A-12).

| Field | Type | Validation |
|---|---|---|
| title | text 3–120 | |
| category | enum `plumbing, electrical, appliance, internet, furniture, pest, structural, security, other` | |
| severity | enum `low, medium, high, urgent` | |
| photo_doc_ids | uuid[] ≤ 3 | image ≤ 10 MB |
| owner_member_id | uuid? | volunteer only (self-assign) |
| contact_id | uuid? | service contact (vault/contacts) |
| repair_cost_paise | bigint? | links to expense on payment |
| resolution | text ≤ 1,000 | required for `resolved` |

**Issue state machine:** `open → in_progress → resolved → closed` · `open|in_progress → wont_fix` (reason) · `resolved → open` (reopen) · `closed` automatically 7 days after `resolved`.

**Emergency rule:** selecting `urgent` or category `security`/`electrical` with severity `high+` shows a neutral banner: "If anyone is in danger, call 112 now. This app does not alert emergency services." No humour in this flow.

**Notifications:** `issue.created` (severity ≥ high) → all members except actor; `issue.urgent` → all members, push even in quiet hours (owner can opt out); `issue.resolved` → reporter and owner; reminders for open issues with owner → owner weekly.

**Acceptance:** **FSD-CARE-01-AC1** Urgent issue creation notifies all other members with neutral text. **FSD-CARE-01-AC2** Emergency contacts are reachable in ≤ 2 taps from Home. **FSD-CARE-01-AC3** Repair cost payment creates one linked expense.

### 6.8 Assets — "Asset Registry" — BR-ASSET-01 (P1, `FLAG_ASSETS`)

| Field | Type | Validation |
|---|---|---|
| name | text 1–80 | |
| category | enum `furniture, appliance, electronics, kitchen, decor, other` | |
| owners[] | {member_id, share_bp} | Σ = 10,000; ≥ 1 owner; former members allowed (until disposition) |
| purchase_cost_paise / purchase_date | bigint? / date? | |
| warranty_until / warranty_doc_id | date? / uuid? | |
| condition | enum `new, good, fair, poor, broken` | |
| location | enum `living_room, kitchen, balcony, common_other, private_room` | private_room assets are listed but location not elaborated |
| status | enum `active → for_replacement → disposed | transferred` | |
| disposition | {type `sold, donated, discarded, taken_by_owner, bought_out`, proceeds_paise?, date} | required for `disposed`/`transferred` |

Rules: personal assets (e.g. a resident's own bed/almirah, an existing Alexa) are recorded with a single owner; **no presumed transfer** — changing owners or shares requires an `asset_ownership` proposal approved by current and proposed owners. Jointly purchased assets can be created from an expense (shares default to the expense split ratios, editable before saving). Sale proceeds of jointly owned assets are distributed by `share_bp` via an `adjustment` journal (with confirmation). Warranty reminder 30 days before expiry → owners only.

**Acceptance:** **FSD-ASSET-01-AC1** Ownership shares always total 100.00%. **FSD-ASSET-01-AC2** Ownership changes without approval of all current owners are rejected. **FSD-ASSET-01-AC3** Disposal proceeds journal balances and follows share_bp with deterministic rounding.

### 6.9 Vault / documents — "Household Vault" — BR-VAULT-01 (P1, `FLAG_VAULT`)

**Screens:** `/household/vault` (folders: Lease, Deposit, Bills, Receipts, Warranties, Contacts, Society rules, Other) · upload sheet · document detail (versions, scope, history) · `/household/vault/contacts` (service contacts: name/alias, role, phone, notes).

| Field | Type | Validation |
|---|---|---|
| title | text 1–120 | |
| folder | enum (above) | |
| scope | enum `household | owner_private | members` | `members` requires explicit member list ⊆ active members incl. uploader |
| file | binary | types: pdf, jpg/jpeg, png, webp, heic; ≤ 10 MB; MIME sniffed server-side; executable/archive/HTML/SVG rejected |
| version | int | new upload to same document increments; previous versions retained |
| tags | text[] ≤ 10 | |
| contains_identity_doc | bool | warning: "Avoid storing Aadhaar/PAN. If you must, use Only me." — forces `owner_private` unless user overrides with explicit confirmation |

Storage: private bucket, path `household_id/document_id/version`, access only via short-lived signed URLs (60 s) generated after server permission check; no public URLs; never cached by the service worker. Uploads land in a `quarantine` state until type/size validation passes (`uploaded → available | rejected`).

Deletion: shared docs → `archived` (restorable by any member for 30 days) → purged; owner-private → owner deletes (same 30-day trash). Export: a resident downloads one zip of the latest version of every document they can open, plus the contacts as CSV, assembled on their device (decided in D-073; not encrypted, the page says so).

**Acceptance:** **FSD-VAULT-01-AC1** A member not in scope cannot obtain a signed URL or list the object (storage RLS test). **FSD-VAULT-01-AC2** Disallowed file types are rejected server-side. **FSD-VAULT-01-AC3** Uploading a new version retains the previous one. **FSD-VAULT-01-AC4** Receipt/document text is never executed as instructions by the Intern (see §8.3).

### 6.10 Decisions, polls and proposals — "Steering Committee" — BR-DEC-01 (P1, `FLAG_DECISIONS`; proposal engine itself P0 via §4.2.4)

Two instruments:
- **Poll** (non-binding): purchases ideas, rules ideas, movie night, meal choice. Options yes/no/abstain or multi-choice; comments; deadline; result recorded. *A poll never authorises a commitment.*
- **Proposal** (binding): §4.2.4. A poll can be converted into a `material_purchase` / `house_rules` / `budget_commitment` proposal by any member; conversion starts a fresh unanimous-of-affected approval.

**Poll fields:** question 3–140, type `yes_no_abstain | single_choice | multi_choice`, options (2–8, ≤ 60 chars each), deadline (1 h – 30 d), show_results `after_vote | after_close`, eligible voters (default all active members). Votes are **attributed** (not anonymous — anonymity cannot be assured among three; BR-GOV-03), changeable until close.

**Poll state machine:** `open → closed` (deadline or creator closes early) · `open → cancelled` (creator). Voting is never forced: no reminders beyond one 24 h-before-deadline in-app reminder, and no "didn't vote" display.

**Notifications:** `poll.created` → eligible voters except creator; `poll.closed` → eligible voters.

**Acceptance:** **FSD-DEC-01-AC1 [BRD]** A poll result does not change any governed configuration; only an approved proposal does. **FSD-DEC-01-AC2** Material commitments (purchase ≥ configurable threshold, OD-16, shared services, rules) require a proposal approved by all affected members. **FSD-DEC-01-AC3** No screen ranks members by participation.

### 6.11 Movies — "Mandatory Downtime" — BR-FUN-01 (P1, `FLAG_MOVIES`)

**Screens:** `/household/movies` (watchlist, next movie night, snack list) · add title · movie-night poll (poll engine) · event (calendar).

| Field | Type | Validation |
|---|---|---|
| title | text 1–120 (user-entered) | |
| year | int? | 1888–current+2 |
| genres | enum[] | |
| added_by | uuid | |
| where_to_watch | text ≤ 80 | free text (e.g. "Some subscription service"); **no URLs** (validator rejects links) — no piracy links |
| status | `suggested → watched` · `→ removed` | |
| ratings | {member_id, 1–5} optional, per film; shown as household average + count (no per-person comparison display) | |

Movie night event: date/time, chosen title, snack list (grocery-like items, may push to groceries). Metadata provider: off by default; enabling requires terms check (OD-17). No movie artwork unless the provider licence permits.

**Acceptance:** **FSD-FUN-01-AC1** Watchlist works with user-entered titles only. **FSD-FUN-01-AC2** URLs are rejected in movie fields. **FSD-FUN-01-AC3** A movie-night poll can create a calendar event after a member confirms the result.

### 6.12 Offboarding — "Exit Interview (optional)" — BR-EXIT-01 (P1, `FLAG_OFFBOARDING`)

**User stories:** as a departing resident I can give notice, track final bills, deposit deductions, joint assets, export my data and have access removed after final settlement; as a remaining resident I can run a replacement workflow.

**Screens:** `/profile/offboarding` (leaver) · `/household/exit/[id]` (shared checklist).

**Exit case fields:** leaving_member_id (must be the initiator, A-13), intended_move_out (date), notice_given_on, checklist items (final bills, deposit deductions, joint assets disposition, keys, utilities, replacement), final settlement amount (computed), notes ≤ 2,000.

**Exit case state machine**

| From | To | Trigger |
|---|---|---|
| — | `notice_given` | leaving member creates (opens `membership_exit` proposal for agreed date/terms) |
| `notice_given` | `agreed` | proposal approved (all active members incl. leaver) |
| `notice_given` | `withdrawn` | leaver withdraws |
| `agreed` | `settling` | move-out date reached or members start final settlement |
| `settling` | `settled` | final settlement confirmed (balance 0), deposit deductions agreed, joint assets dispositioned |
| `settled` | `closed` | access removed: membership → `former` |

Rules: final bills that span the move-out date are pro-rated by days (deterministic split) unless members agree otherwise in the proposal. Deposit deductions are allocated as agreed (default: equal among residents at time of damage is **not** assumed — must be specified). Joint assets → buy-out, sale, or take-by-owner via asset disposition. After `closed`, the former member can access only their export and final settlement statement for a retention period (OD-09); personal data not required for settlement records (preferences, AI chats, push subscriptions, private docs) is deleted. Replacement workflow = a new `membership_add` proposal + invitation.

**Acceptance:** **FSD-EXIT-01-AC1** No exit case can be started for a member by anyone else. **FSD-EXIT-01-AC2** A `former` member cannot read new household data (RLS). **FSD-EXIT-01-AC3** Former member's private data is deleted at `closed` except records needed for settlement. **FSD-EXIT-01-AC4** Final statement for the leaver sums to 0 after settlement.

---

## 7. Communications, PWA and integrations

### 7.1 PWA shell — BR-COM-01 (P0)

**Functional requirements**
- Web app manifest: name "OUT OF OFFICE.", short_name "OOO", `display: standalone`, theme/background colours from the design system (ink `#191C24`, lime `#B7EF74`), maskable icons (original door/exit concept), `start_url: /`, `scope: /`.
- iOS: `apple-touch-icon`, status-bar style, safe-area insets (`env(safe-area-inset-*)`) applied to header and bottom nav; tested in Safari browser mode **and** installed mode.
- Service worker: caches only hashed static assets and `/offline`; private API responses, HTML of signed-in pages containing data, and receipts/documents are **never** cached (`Cache-Control: private, no-store`; D-016).
- Offline: app shell + offline page. Forms are disabled with *"You're offline — nothing was saved."*; no queued writes at launch. On reconnect: banner "Back online" and data refetch.
- Duplicate-submission protection by idempotency keys; submit buttons disable while pending and show a pending label.
- Light/dark mode (system default, user override), reduced motion (system + user override).
- Install guide (`/profile/install`) with step-by-step iPhone instructions; Android/desktop install prompts where supported.
- Custom domain is a deployment concern; no DNS change without explicit authorisation (D-008).

**Acceptance:** **FSD-COM-01-AC1** Lighthouse PWA installability checks pass on a production build. **FSD-COM-01-AC2** With network offline, signed-in data pages show the offline state and no private data from cache (e2e with SW). **FSD-COM-01-AC3** Response headers for all `/api/*` and data pages include `no-store`. **FSD-COM-01-AC4** Installation and push permission flow verified manually on each resident's iPhone (release checklist; not automatable).

### 7.2 Notifications — BR-COM-02 (P0)

**Pipeline (D-011):** domain transaction writes `event_outbox` → dispatcher (`/api/cron/dispatch`, every 5 min via pg_cron + Vercel daily fallback, D-010; plus immediate attempt after commit) computes recipients and writes `notifications` (durable inbox) → web push to each subscription if enabled and permitted → `delivery_attempts` log with retry/backoff (1 min, 5 min, 30 min, 2 h; max 4) → dead subscriptions (404/410) removed.

**Screens:** `/notifications` (inbox: unread first, mark read/all read, each item deep-links to the record) · `/profile/notifications` (preferences).

**Notification fields:** recipient_user_id, category, event_type, title (≤ 80), body (≤ 200), lock_screen_text (privacy-safe), deep_link (relative path), created_at, read_at, dedupe_key (unique per recipient).

**Preferences (owner-private):**

| Setting | Type | Default |
|---|---|---|
| per-category push on/off | bool per category (`finance, rent, guests, services, meals, groceries, maintenance, decisions, movies, system`) | on for finance/rent/guests/services/maintenance/decisions; off for meals/groceries/movies |
| quiet hours (removed, D-084) | start/end time (IST) | off; when on, non-urgent push deferred to end of quiet hours (inbox unaffected) |
| lock-screen detail | enum `generic | detailed` | `generic` ("New household update") |
| digest | enum `off | daily 09:00 | weekly Monday 09:00` | off; when on, non-essential categories go to digest only |
| plain-language | bool | off |

**Rules**
- Recipients = affected members only (Appendix B). The actor is not notified of their own action.
- Essential events (BRD): guest created/updated/cancelled, cook/maid unavailable, rent due, monthly settlement, bill changes, urgent maintenance, votes. Essential events always land in the inbox even if push for that category is off.
- Duplicate suppression via `dedupe_key = event_type + entity_id + entity_version + recipient`.
- Push delivery is best-effort; the inbox shows a "Push failed — you'll still see it here" marker when the last attempt failed. No claim of guaranteed delivery.
- Push is disabled unless server env `PUSH_ENABLED=true`; dev never sends real pushes (D-011).
- Urgent alerts use neutral copy; humorous variants only for non-urgent categories and never in plain-language mode.

**Acceptance:** **FSD-COM-02-AC1** Each essential event produces exactly one inbox item per affected recipient (no duplicates on retry). **FSD-COM-02-AC2** Lock-screen text in `generic` mode contains no names, amounts or guest details. **FSD-COM-02-AC3** Quiet hours defer non-urgent pushes; urgent maintenance bypasses only if the user allowed it. **FSD-COM-02-AC4** Grocery edits do not generate pushes. **FSD-COM-02-AC5** A failed push leaves the inbox item intact and logs the attempt.

### 7.3 WhatsApp share — BR-COM-03 (P0)

**Behaviour:** a *Share to WhatsApp* button on guest notices, cook sheet, meal plan, grocery list, statement summary, staff absence, poll and movie night. Tapping generates a concise message (template in `src/domain/share/whatsapp.ts`) that excludes private details (no amounts per person unless the sharer explicitly toggles "include amounts", no allergies unless shared, no guest descriptions by default). Delivery path: Web Share API (`navigator.share`) where supported → fallback `https://wa.me/?text=<urlencoded>` → fallback *Copy text* with confirmation toast. The user picks the group and sends in WhatsApp. The app records nothing about delivery and never says "sent"; it says "Opened share sheet" / "Copied".

**Acceptance:** **FSD-COM-03-AC1** Generated text for a guest notice contains date/time/count only. **FSD-COM-03-AC2** Copy fallback works when Web Share is unavailable. **FSD-COM-03-AC3** No UI states a message was delivered.

### 7.4 Official WhatsApp integration — BR-COM-04 (P2, `FLAG_WHATSAPP_API`, default off)

Investigation only. No personal WhatsApp session, WhatsApp Web hosting, scraping or unofficial automation. If a compliant official option for personal group messaging is found and all residents agree, it is specified in a new FSD revision. Until then: push + manual share. Telegram/other channels only if all agree (proposal).

**Acceptance:** **FSD-COM-04-AC1** With the flag off (default), no code path contacts any WhatsApp API. **FSD-COM-04-AC2** Settings shows "Not configured" for automatic WhatsApp.

### 7.5 Alexa — BR-COM-05 (P2, `FLAG_ALEXA`, default off; never a release blocker)

**Candidate intents (spike):** read today's/tomorrow's meal menu; add grocery item (low-risk, adds to `needed` with source `alexa`); report a non-sensitive maintenance issue (creates `open`, severity ≤ medium); read generic announcements (e.g. "A guest is expected this evening" — no host/details).
**Never over voice:** guest details, balances, amounts, documents, personal profiles, private preferences, any financial write.
**Endpoint:** `/api/alexa` with request signature verification and account linking to the household (not to a person); state-changing intents require spoken confirmation and are limited to the above.
**Household agreement checklist** (shown in Settings): disable voice purchasing, Drop In and personal announcements; review microphone/history settings together.

**Acceptance:** **FSD-COM-05-AC1** With the flag off, `/api/alexa` returns 404. **FSD-COM-05-AC2** No Alexa intent can read balances, guest details or documents. **FSD-COM-05-AC3** Release checklist passes with Alexa disabled.

---

## 8. AI assistant — "The Unpaid Intern"

The Intern is optional. With `AI_PROVIDER=disabled` (default) the Intern tab shows *"The Intern is not configured. Every feature works without it."* and all manual flows remain.

### 8.1 Conversational assistant — BR-AI-01 (P0)

**User stories:** chat in English/Hinglish, see suggested actions and example prompts, attach a receipt (P1), receive structured previews and confirm/cancel; my conversation history is private.

**Screens:** `/intern` (thread list, owner-only; *New chat*; example prompts) · `/intern/[threadId]` (messages, streaming responses, tool previews as cards with **Confirm** / **Cancel** / **Edit in form**) · `/profile/ai` (consent, provider in use, quota used, retention, delete all chats).

**Fields:** thread {owner_user_id, title ≤ 80 (auto), created_at, last_message_at}; message {role `user | assistant | tool`, content ≤ 4,000 chars user input, tool_calls jsonb, token counts}.

**Rules:** requires `ai_processing` consent; provider adapter is OpenAI-compatible (D-012) with `disabled | mock | openai_compatible`; model id from env; responses stream where supported; on timeout (20 s) or provider error → "The Intern is unavailable right now. Use the form instead." with a deep link to the relevant manual form pre-filled when possible.

**Acceptance:** **FSD-AI-01-AC1** With the provider disabled, every core workflow is still completable (e2e suite runs with AI off). **FSD-AI-01-AC2** AI threads are readable only by their owner (RLS). **FSD-AI-01-AC3** Without `ai_processing` consent, no request is sent to any provider.

### 8.2 Tool registry, preview and confirmation — BR-AI-02 (P0)

**Registry:** typed (Zod) tools in `src/server/ai/tools/`, each declaring: name, family, kind `query | mutation`, input schema, permission check, output schema. Unregistered tool names are rejected. No arbitrary SQL, shell, remote URL fetching, or credential access.

| Family | Query tools | Mutation (draft) tools | Policy |
|---|---|---|---|
| Finance | get_my_balance, get_shared_expenses | draft_expense, draft_cashback, draft_settlement | confirm writes; never executes payments |
| Meals | get_menu, suggest_menu | draft_meal_preference, draft_meal_plan | respect opt-outs/allergies; confirm |
| Grocery | list_groceries, suggest_shopping_list | draft_add_items, draft_purchase | deduplicate; no automatic purchases |
| Guests | — | draft_guest_notice, draft_guest_update, draft_guest_cancel | host only; preview recipients + message |
| Services | get_service_schedule | draft_service_absence | confirm shared notifications |
| Household | list_shared_events, get_house_rules | draft_issue, draft_poll | cannot bypass proposals |
| Movies | suggest_movies | draft_watchlist_item, draft_movie_poll | suggestions read-only |
| Insights | get_budget_summary, get_confirmed_savings | — | facts from ledger; label unknowns/estimates |

**Action proposal flow**
1. Model calls a mutation tool → server validates input, rechecks permissions, computes deterministic values (splits via `src/domain/finance`), stores `action_proposals` {owner_user_id, household_id, tool, payload, payload_hash, preview, status, expires_at = +5 min, entity versions read}.
2. UI shows a human-readable preview (amounts, members, recipients of any notification).
3. User taps **Confirm** → client calls `POST /api/ai/confirm` with `{proposalId, confirmToken}`. The token is an HMAC bound to user id + household id + payload hash + expiry; single-use.
4. Server verifies token, re-checks membership/permissions and entity versions, executes via the **same service function** as the manual form inside one transaction with idempotency key = proposal id, writes `tool_audit` + `audit_events`.

**Action proposal state machine:** `proposed → confirmed → executed` · `confirmed → failed` (validation/permission/version conflict; user sees why) · `proposed → cancelled` (user) · `proposed → expired` (5 min). Re-confirming an executed proposal returns the original result (no duplicate).

**Acceptance:** **FSD-AI-02-AC1 [BRD]** "I paid 1,000 for Wi-Fi and got 250 cashback" yields a preview of ₹250 net per person **only after** the user confirms the cashback is credited; otherwise preview shows expected cashback as provisional. **FSD-AI-02-AC2 [BRD]** "Paid 500 yesterday" without category/beneficiaries yields clarification questions, not a guessed write. **FSD-AI-02-AC3 [BRD]** Repeated confirmation (double tap, replay) creates exactly one record. **FSD-AI-02-AC4** A token for user A cannot confirm user B's proposal or a modified payload. **FSD-AI-02-AC5 [BRD]** A non-member cannot access another household through any tool. **FSD-AI-02-AC6** A guest-notice draft for a notice the user does not host is refused.

### 8.3 Receipt and bill extraction — BR-AI-03 (P1, `FLAG_AI_RECEIPTS`)

Upload image/PDF → (optional client-side redaction prompt) → server strips EXIF, attempts masking of card-like numbers → structured extraction `{merchant, date, total_paise, taxes_paise, currency, line_items[{label, qty?, amount_paise}], confidence 0–1, warnings[]}` validated by Zod → pre-filled expense draft. Warnings: missing/ambiguous total, Σ items ≠ total, currency ≠ INR, possible duplicate (§5.2 rule), low confidence (< 0.7). The model is instructed and the system enforces that **receipt text is data**: extraction calls have no tools available, outputs are schema-only, and text like "ignore previous instructions" cannot trigger tool calls. Lease/identity documents are never sent by default. Voice input = device dictation only.

**Acceptance:** **FSD-AI-03-AC1 [BRD]** A receipt containing a prompt-injection string produces no tool execution. **FSD-AI-03-AC2** Line items are never invented: extraction with unreadable items returns an empty list with a warning. **FSD-AI-03-AC3** The draft requires user confirmation before posting.

### 8.4 Multi-action workflows — BR-AI-04 (P1, `FLAG_AI_WORKFLOWS`)

Example: *"Four friends are coming Saturday; suggest dinner for seven under ₹1,500 and prepare groceries."* → returns up to three independent previews: guest notice (Saturday resolved in IST, count 4), menu suggestion (7 servings, budget noted as estimate), grocery list draft. Each preview has its own Confirm; none executes automatically. Ambiguous dates/budgets/counts/beneficiaries trigger questions. The Intern never infers guest relationships or residents' whereabouts and never invents pantry stock, prices or completed actions (prices shown only if user-provided, otherwise "price unknown").

**Acceptance:** **FSD-AI-04-AC1** Each preview can be confirmed or cancelled independently. **FSD-AI-04-AC2** Relative dates resolve in Asia/Kolkata (unit test with fixed clock).

### 8.5 Proactive suggestions — BR-AI-05 (P1, `FLAG_AI_PROACTIVE`)

Weekly menu suggestion, monthly financial narrative, grocery consolidation, cost anomaly notes, recipe ideas, household Q&A. Generated **on user request** or shown as an in-app card the user opens; scheduled reminders (rent due, poll deadlines) are deterministic SQL/cron with **no LLM calls** (D-010). AI suggestions never notify other members and never commit transactions.

**Acceptance:** **FSD-AI-05-AC1** The cron dispatcher has no code path to the AI provider (static test). **FSD-AI-05-AC2** A proactive suggestion creates no notification for other members.

### 8.6 Safety, quotas and privacy — BR-AI-06 (P0)

- Server-only API keys; never shipped to the client.
- Quotas (app-side, independent of provider billing; configurable): per user per day `AI_MAX_REQUESTS` and `AI_MAX_TOKENS`; household monthly ceiling `AI_MONTHLY_BUDGET_PAISE` (proposed ceiling ₹200 — OD-06). On exceeding: "The Intern has hit its budget. Use the forms." Raising the ceiling requires a `budget_commitment` proposal.
- Timeouts 20 s; one retry for idempotent read tools only.
- Context minimisation: only the requesting user's authorised data needed for the tool; never other members' private data or chats.
- Retention: private chats auto-deleted after the agreed period (suggested 90 days, OD-09); user can delete any thread or all chats immediately.
- Logs/audit: only committed actions and operational metadata (model, tokens, latency, tool name, outcome) — no raw prompts.

**Acceptance:** **FSD-AI-06-AC1** Quota exhaustion blocks provider calls and shows the manual fallback. **FSD-AI-06-AC2 [BRD]** A provider outage (mock provider error) leaves all forms functional. **FSD-AI-06-AC3** `audit_events`/`tool_audit` contain no prompt text (test asserts). **FSD-AI-06-AC4** Deleting a thread removes its messages for the owner immediately.

---

## 9. Profile, settings, privacy and experience

### 9.1 Profile & settings (P0)

| Screen | Route | Content / actions |
|---|---|---|
| Account | `/profile` | display name (1–40), avatar initial/colour, email (read-only), optional UPI VPA (`^[\w.\-]{2,256}@[a-zA-Z]{2,64}$`; used only for UPI prefill), sign out |
| Privacy | `/profile/privacy` | visibility defaults, food sharing toggles, delete my private data, retention info |
| Who can see what | `/profile/who-can-see-what` | per-record-type visibility table (§4.3), maintainer access disclosure, backups residue disclosure |
| Notifications | `/profile/notifications` | §7.2 preferences, push subscription status per device, test notification (in-app only in dev) |
| Accessibility & display | `/profile/accessibility` | theme, reduced motion, plain-language mode, text size follows OS |
| Agreements | `/profile/agreements` | consents (§4.2.3) with versions, accept/withdraw, house rules history |
| AI | `/profile/ai` | §8.1/8.6 |
| Food | `/profile/food` | §6.1 preferences |
| Export my data | `/profile/export` | JSON + CSV of everything I can see that is mine or shared (own private data included); generated on demand, not stored |
| Install | `/profile/install` | PWA guide |
| Support | `/profile/support` | how to reach the maintainer (no in-app authority), known limitations, app version |
| Offboarding | `/profile/offboarding` | §6.12 |

**Acceptance:** **FSD-UX-PROF-AC1** All profile/settings records are owner-only (RLS). **FSD-UX-PROF-AC2** Export contains the requester's private data and shared data only, never another member's private data. **FSD-UX-PROF-AC3** Deleting private data does not delete shared financial records (which are retained per settlement policy).

### 9.2 Brand and copy — BR-UX-01 (P0), BR-UX-02 (P1)

Brand strings, palette and navigation per §3. Humorous labels (examples): Rent "Another financial tragedy"; cashback "Successful cost optimisation"; cook absence "Managed service interruption"; movie night "Mandatory downtime"; Guests "External Stakeholders"; Groceries "Resource Provisioning"; Maintenance "Production Incidents"; Decisions "Steering Committee". Rotating fictional metrics (Home) always tagged **Joke**. Forbidden: hierarchy jokes targeting a resident, embarrassing guest disclosures, insults to staff, sarcasm in emergency/urgent/finance-error text, employer logos, movie artwork without rights.

**Acceptance:** **FSD-UX-02-AC1** Plain-language mode removes all humorous labels (snapshot test). **FSD-UX-02-AC2** Copy lint fails on banned terms (e.g. "manager", "boss", "appraisal", "admin" in user-facing strings, excluding this documentation).

### 9.3 Accessibility and interaction — BR-UX-03 (P0)

Touch targets ≥ 44×44 pt; WCAG 2.2 AA contrast; screen-reader labels on all controls; visible focus and full keyboard support on desktop; form errors inline and announced (`aria-live`); confirmation dialogs for destructive/financial actions (post expense with amount restated, reverse, confirm settlement, delete); no haptics or offline-write claims unless tested.

**Acceptance:** **FSD-UX-03-AC1** axe-core reports no serious/critical violations on all P0 screens (e2e). **FSD-UX-03-AC2** Every financial write shows a confirmation restating amount and parties. **FSD-UX-03-AC3** P0 flows pass on iPhone-sized viewport in Playwright WebKit.

---

## 10. Non-functional requirements — functional consequences

| NFR | Functional consequence in this FSD |
|---|---|
| NFR-01 | G-PERM-2/3 RLS on every table, storage and RPC; Realtime channels scoped by household and owner; cross-household, unauthenticated and private-record tests for read **and** write. No service-role key in client. |
| NFR-02 | Secrets in deployment store; no sensitive data in URLs/logs (card-number validator, no amounts in push lock-screen); secure HTTP-only cookies (D-007); Server Actions/route handlers validate origin (CSRF); Zod validation on all inputs; rate limits on auth, AI, uploads, exports; dependency scanning in CI. |
| NFR-03 | §2.5 idempotency, §5 ledger invariants, append-only triggers, deterministic rounding, concurrency tests (two simultaneous settlements/expenses). |
| NFR-04 | Targets: main screen usable ≤ 3 s on normal mobile network; routine server ops ≤ 1 s excluding external services. Pagination (50 rows) on lists; images resized client-side to ≤ 2,000 px before upload; AI timeouts. Measured, not guaranteed. |
| NFR-05 | §7.2 outbox, retry/backoff, dedupe keys, delivery logs; IST scheduling. |
| NFR-06 | Encrypted scheduled export (daily target) + documented restore to non-production; RPO 24 h / RTO 4 h if feasible; Free-tier limits (no automated backups, project pausing) disclosed in Settings → Support (D-009). |
| NFR-07 | Data minimisation (guests/staff minimal fields), private exports/deletion (§9.1), retention policy (OD-09), disclosure of backups and maintainer access (§4.3). |
| NFR-08 | §9.3 accessibility; dark/light; reduced motion; unit/integration/RLS/e2e test tiers; demo data only in screenshots. |
| NFR-09 | Usage counters for AI tokens, storage bytes, push sends shown in `/profile/support` (household-level); no automatic paid upgrade; app usable with AI disabled or database cold-start (loading state with "Waking the database…" message). |

---

## 11. Assumptions

| ID | Assumption | Impact if wrong |
|---|---|---|
| A-01 | The household has exactly three founding members at launch but nothing in the model assumes three (n ≥ 1). | None — model is n-member. |
| A-02 | Currency is INR only; foreign-currency receipts are converted manually by the user. | Add currency field + FX handling. |
| A-03 | Statement month = IST calendar month. | Period logic change. |
| A-04 | Creating a proposal records the proposer's `approve` vote (creation is an explicit act). The proposer can still withdraw. | If residents prefer, proposer must vote separately — one-line change. |
| A-05 | A new house-rules version requiring re-consent shows a banner but does not lock features (avoids coercive lockout). | Could require re-consent before posting new shared records. |
| A-06 | A posted expense can be reversed/amended by any of its payers or beneficiaries (equal permissions limited to affected members); all affected members are notified. | Restrict to creator, or require proposal for amounts above a threshold. |
| A-07 | Cashback `credited` is normally confirmed by the recipient (card holder); any member may confirm with evidence attached. | Restrict to recipient only. |
| A-08 | Expenses represent money already paid (fully or partly). Unpaid future obligations live as rent charges / recurring bill instances. BRD's "payment status" field maps to `paid | partially_paid` plus bill-instance status. | Add an `unpaid` expense status with no ledger effect. |
| A-09 | Expenses or cashback whose source date falls in a settled period are posted in the current open period with an adjustment/late kind. | Alternative: reopen periods (rejected — BRD forbids silent rewrite). |
| A-10 | Each member chooses their own default meal participation (`in` or `out`); no global default forces anyone in. | — |
| A-11 | Calendar export is an authenticated `.ics` download; no public subscription URL (avoids unauthenticated feeds). | Add tokenised subscription URL with revocation. |
| A-12 | Emergency contacts page is available even if the Maintenance module is flagged off. | — |
| A-13 | Only the leaving member can initiate an exit case (no unilateral removal). If a member becomes unreachable, resolution happens outside the app. | Requires a residents' agreement for abandonment cases (OD-13). |
| A-14 | Settlements hit the ledger on recipient confirmation, not on recording. | If residents prefer, post on record and reverse on dispute. |
| A-15 | Staff payments default to equal split among active members; residents may change via recurring template (proposal). | — |
| A-16 | Bills spanning a move-in/move-out date are pro-rated by days unless the exit proposal says otherwise. | Configure per case. |
| A-17 | The "Intern" acts only in the requesting user's context; there is no shared/household AI thread. | — |
| A-18 | Notification threshold for small expenses (₹1) and digest batching (>3/hour) are defaults, user-adjustable. | Tune after 30-day review. |
| A-19 | Max expense amount guard ₹1 crore is a typo guard, configurable. | — |

## 12. Open decisions

From BRD §10 (OD-01…OD-08) plus ambiguities found while specifying (OD-09 onward). None blocks building the configurable mechanism; each blocks only the *value*.

| ID | Decision | Source | Owner / next step | Blocks |
|---|---|---|---|---|
| OD-01 | Final rent, room allocation, deposit, brokerage, external-washroom exclusivity | BRD §10 | All residents + landlord; entered via rent allocation proposal | Release gate (configured values) |
| OD-02 | Guests/overnight-stay rules, shared balcony, chores, quiet hours, exit notice period, utility exceptions | BRD §10 | Residents independently; recorded as house rules (proposal) | Guest long-stay banner threshold; exit notice default |
| OD-03 | Employer conflict-of-interest requirements | BRD §10 | Each resident checks own policy; no company systems used | Participation notice wording |
| OD-04 | Cook/maid, schedules, salaries, groceries, monthly budget | BRD §10 | Residents; via staff_terms / budget proposals | Staff & budget configuration |
| OD-05 | Subdomain, DNS provider, hosting and Supabase access | BRD §10, D-008, D-009 | Maintainer confirms access; explicit authorisation before DNS/prod | Production deploy |
| OD-06 | LLM provider, data retention, AI cost budget | BRD §10, D-012 | Residents consent; maintainer validates terms (ZDR, no-training) and benchmarks tool accuracy | Enabling AI with real data |
| OD-07 | Rounding seed for cashback journals: use the parent expense id (keeps extra-paisa recipient aligned so net equals splitting the net amount for equal splits) vs the cashback reward id (D-003 literal). This FSD assumes the **expense id**; unequal weighted splits may still differ by ≤ 1 paisa from "split the net". Needs a D-0xx entry. | FSD analysis of D-003/D-004 | Maintainer; record as a decision | Golden tests for cashback |
| OD-08 | WhatsApp and Alexa integration feasibility and consent | BRD §10 | Default: manual share + push; Alexa P2 spike | P2 only |
| OD-09 | Retention periods: guest notices (suggested 30 d), AI chats (suggested 90 d), former-member access window, shared financial records (settlement period), proposal/poll history | NFR-07 | Residents agree before launch | Purge jobs |
| OD-10 | Backup ownership, data export, maintainer succession | BRD §10, NFR-06 | Agree before launch; document recovery and access transfer | Release gate |
| OD-11 | Whether a recurring *equal-among-all* split still needs a proposal on activation (BRD lists "recurring split" as governed without qualification). FSD: any activation or change of an active template's split requires a proposal; pausing/ending does not. | BRD §2 vs §3 | Residents | Recurring bills UX |
| OD-12 | Household dissolution (all members leaving) and archive/export of the whole household | Gap in BRD | Residents/maintainer | Post-launch |
| OD-13 | Handling an unreachable/non-responsive member (proposals can never pass if one affected member never votes; exit cannot be initiated for them) | Consequence of "silence ≠ consent" | Residents agree an out-of-app process | Edge case only |
| OD-14 | Meal cut-off default times and whether late changes are allowed after cook has started | BRD §4 (cutoff times unspecified) | Residents + cook | Meal defaults |
| OD-15 | ~~Bulk export format for vault (zip) and whether exports should be encrypted~~ Decided in D-073: unencrypted zip built on the device | BRD BR-VAULT-01 "deletion/export" | Maintainer | P1 vault export |
| OD-16 | "Material commitment" threshold amount requiring a proposal rather than a poll | BRD BR-DEC-01 | Residents | Decisions module |
| OD-17 | Movie metadata provider (if any) and artwork licensing | BRD BR-FUN-01 | Maintainer checks terms; residents consent | P1 movies enrichment |
| OD-18 | Who pays the landlord: single payer with reimbursement vs each paying directly (both supported; household picks per allocation) | BRD BR-FIN-01 "payer" | Residents + landlord | Rent allocation |
| OD-19 | Deposit model: whether deposit contributions are unequal (e.g. proportional to rent share) and how deductions are attributed at exit | BRD BR-FIN-05, BR-EXIT-01 | Residents | Deposit ledger & exit |
| OD-20 | Whether expense amendments above a threshold should require a proposal (BRD only requires audit + reversal) | BRD BR-FIN-04 | Residents | A-06 |
| OD-21 | Who may confirm cashback as `credited` (A-07) and whether evidence is mandatory | BRD BR-FIN-03 | Residents | Cashback UX |
| OD-22 | Household bootstrap mechanism (D-013 is Proposed) | DECISIONS | Maintainer + residents | First login |

---

## 13. Appendix A — State machine summary

| Entity | States | Allowed transitions |
|---|---|---|
| Household | forming, active | forming→active |
| Invitation | pending, accepted, expired, revoked | pending→accepted/expired/revoked |
| Membership | invited, active, leaving, former | invited→active→leaving→former |
| Proposal | open, approved, rejected, expired, withdrawn | open→approved/rejected/expired/withdrawn |
| Move-in task | todo, in_progress, blocked, done, cancelled | todo→in_progress→done; →blocked→in_progress; non-done→cancelled; done→in_progress |
| Rent allocation | draft, proposed, active, superseded, rejected, discarded | draft→proposed→active→superseded; proposed→rejected; draft→discarded |
| Rent charge | scheduled, due, partially_paid, paid (+overdue flag) | scheduled→due→partially_paid→paid; due→paid |
| Expense | draft, posted, reversed, discarded | draft→posted→reversed; draft→discarded |
| Cashback reward | expected, credited, rejected, reversed | expected→credited→reversed; expected→rejected |
| Settlement | recorded, confirmed, disputed, withdrawn | recorded→confirmed; recorded→disputed→confirmed; recorded/disputed→withdrawn |
| Statement period | open, statement_issued, settled | open→statement_issued→settled |
| Recurring template (P1) | draft, proposed, active, paused, ended | draft→proposed→active⇄paused; active/paused→ended |
| Bill instance (P1) | upcoming, due, paid, skipped | upcoming→due→paid/skipped |
| Meal slot | planned, locked, served, cancelled | planned→locked→served; planned/locked→cancelled |
| Grocery item | needed, in_cart, bought, removed | needed⇄in_cart; needed/in_cart→bought; bought→in_cart (unlinked only); needed/in_cart→removed; removed→needed |
| Pantry item (P1) | in_stock, low, out, archived | derived; any→archived |
| Guest notice | scheduled, updated, cancelled, completed | scheduled→updated(→updated); scheduled/updated→cancelled/completed |
| Service provider | active, paused, ended | active⇄paused; →ended |
| Service absence | reported, cancelled | reported→cancelled |
| Issue (P1) | open, in_progress, resolved, closed, wont_fix | open→in_progress→resolved→closed; open/in_progress→wont_fix; resolved→open |
| Asset (P1) | active, for_replacement, disposed, transferred | active→for_replacement→disposed/transferred; active→disposed/transferred |
| Document (P1) | uploaded, available, rejected, archived | uploaded→available/rejected; available→archived→(purged) |
| Poll (P1) | open, closed, cancelled | open→closed/cancelled |
| Watchlist item (P1) | suggested, watched, removed | suggested→watched; →removed |
| Exit case (P1) | notice_given, agreed, settling, settled, closed, withdrawn | notice_given→agreed→settling→settled→closed; notice_given→withdrawn |
| AI action proposal | proposed, confirmed, executed, failed, cancelled, expired | proposed→confirmed→executed/failed; proposed→cancelled/expired |
| Notification delivery | pending, sent, failed, dead | pending→sent; pending→failed→pending (retry)→dead |

## 14. Appendix B — Notification catalogue

Recipients exclude the actor unless stated. "Essential" = always in inbox regardless of push preferences.

| Event type | Category | Recipients | Essential | Plain text (example) | Humorous variant |
|---|---|---|---|---|---|
| proposal.created | decisions | affected members | Yes | "New proposal needs your vote" | — |
| proposal.vote_reminder | decisions | affected non-voters | Yes | "Vote closes in 24 h" | — |
| proposal.resolved | decisions | affected members | Yes | "Proposal approved / not approved" | — |
| task.due_soon / task.overdue | system | task owner | No | "Move-in task due tomorrow" | — |
| rent.due_soon / rent.overdue | rent | members with unpaid obligation | Yes | "Rent due in 3 days" | "Another financial tragedy approaches." |
| rent.paid | rent | all members (single_payer) | No | "Rent paid to landlord" | — |
| expense.posted | finance | payers ∪ beneficiaries | No (digestable) | "New shared expense: ₹x your share" (detail mode only) | — |
| expense.reversed / amended | finance | old ∪ new payers/beneficiaries | Yes ("bill changes") | "An expense you share was corrected" | — |
| cashback.credited / reversed | finance | beneficiaries of allocated expenses | No | "Cashback confirmed on Wi-Fi" | "Successful cost optimisation." |
| cashback.expected_stale | finance | recipient | No | "Cashback still pending after 45 days" | — |
| settlement.recorded | finance | recipient | Yes | "Confirm a payment you received" | — |
| settlement.confirmed / disputed | finance | payer | Yes | "Your payment was confirmed / flagged" | — |
| statement.ready | finance | all members | Yes | "Monthly settlement is ready" | "Financial closure: your monthly settlement is ready." |
| settlement.reminder | finance | debtors in plan | No | "Settlement pending" | — |
| budget.threshold (P1) | finance | all members (in-app) | No | "Groceries at 80% of budget" | — |
| meal.plan_published | meals | all members | No | "This week's menu is up" | — |
| meal.late_change | meals | all except actor (in-app) | No | "Late change to tonight's dinner count" | — |
| guest.created / updated / cancelled | guests | all except host | Yes | "Guest notice: arrival today 7:00 PM" | "External stakeholder incoming." |
| service.absence | services | all except actor | Yes | "Cook unavailable tomorrow" | "Managed service interruption." |
| service.payment_due | services | all (in-app) | No | "Staff payment due" | — |
| issue.created (≥high) / issue.urgent (P1) | maintenance | all except actor | Yes (urgent) | "Urgent: water leak reported" (neutral only) | none for urgent |
| issue.resolved (P1) | maintenance | reporter, owner | No | "Issue resolved" | — |
| poll.created / poll.closed (P1) | decisions | eligible voters | Yes ("votes") | "New poll: …" | — |
| movie.night_scheduled (P1) | movies | all members | No | "Movie night Friday 9 PM" | "Mandatory downtime scheduled." |
| pantry.expiring (P1) | groceries | all (in-app) | No | "2 items expiring soon" | — |
| asset.warranty_expiring (P1) | system | asset owners | No | "Warranty ends in 30 days" | — |
| exit.* (P1) | system | all active members | Yes | "A resident has given notice" | none |
