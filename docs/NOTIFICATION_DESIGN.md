# OOO — Notification Design

*Reply-all, but only to the people it actually concerns.*

| | |
|---|---|
| Status | Draft v0.1 — 2026-12-15 |
| Scope | BR-COM-02 (inbox, push, quiet hours, digest), BR-COM-03 (WhatsApp share), BR-COM-04 (no automation), BR-COM-05 (Alexa P2), NFR-05, BR-UX-02 (humour rules) |
| Decisions applied | D-006 equal say · D-010 scheduler · **D-011 notifications** · D-016 offline · D-017 flags · D-018 Asia/Kolkata |
| Related | `docs/ARCHITECTURE.md` §4.4 (dispatch sequence), `docs/SECURITY_MODEL.md` T13/T14/T17, `src/lib/copy.ts` |

## 0. Rules (summary)

1. **In-app inbox is the source of truth.** Every notification is a durable `notifications` row. Push is a best-effort copy (NFR-05).
2. **Affected members only.** The actor is never notified of their own action. No "everyone gets every grocery edit" (BR-COM-02).
3. **Lock screens are privacy-safe by default.** Push text never contains amounts, guest descriptions, staff names, document names, private notes or AI content.
4. **Never claim delivery.** Push status tops out at "accepted by push service"; WhatsApp status is "shared by you (unverified)".
5. **Humour is optional and never in urgent/emergency/safety messages.** Plain label first, humour second (BR-UX-02, CONTRIBUTING.md). Per-user "Plain language" setting disables all humour.
6. **No real notifications from non-prod.** Sender disabled unless `PUSH_ENABLED=true` (D-011).
7. **Deterministic, no LLM.** Notification text comes from `src/lib/copy.ts` templates; AI suggestions never notify others (BR-AI-05).

---

## 1. Event catalogue

> **As built:** this catalogue is the original design. The events that exist, who gets them and what buzzes a phone are in D-050, D-082, D-087 (days off and birthdays) and D-089 (being away), `notification_meta` / `push_essential` (latest migration) and `src/domain/notifications`.

Columns: **Priority** — `urgent` (bypasses quiet hours, no humour, push Urgency `high`), `high` (respects quiet hours, Urgency `high`), `normal`, `low` (digest-eligible). **Default** — push default per category for recipients; in-app record is *always* created regardless of preferences, except where noted.

Placeholders: `{actor}` = display name of the acting resident (in-app only), `{when}` = IST date/time, `{n}` = count. Amounts render from paise via `format.ts`.

### 1.1 Guests — category `guests`

| Event type | Trigger | Recipients | In-app text (plain) | Push text (privacy-safe) | Humour variant | Deep link | Priority | Default push |
|---|---|---|---|---|---|---|---|---|
| `guest.created` | Host saves a guest notice | All active members except host | "{actor} posted a guest notice: {n} guest(s), arriving {when}." | "New guest notice in OOO." | ✓ "External stakeholder incoming: a guest is expected at {time}." (BRD §5) | `/household/guests/{id}` | high | On |
| `guest.updated` | Host changes arrival/departure/count | Same as created | "Guest notice updated: now arriving {when}." | "A guest notice was updated." | ✓ "Stakeholder timeline revised." | `/household/guests/{id}` | high | On |
| `guest.cancelled` | Host cancels | Same as created | "Guest notice for {when} was cancelled." | "A guest notice was cancelled." | ✓ "Stakeholder meeting cancelled. Calendar restored." | `/household/guests/{id}` | normal | On |

Updates and cancellation reuse the **same** push `Topic`/notification `tag` (`guest-{id}`) so a pending or displayed notification is replaced, not stacked (BRD §4 acceptance: "cancellation updates the same event").

### 1.2 Staff / services — category `services`

| Event type | Trigger | Recipients | In-app text | Push text | Humour variant | Deep link | Priority | Default push |
|---|---|---|---|---|---|---|---|---|
| `service.cook_unavailable` | Any member records cook absence | All active members except reporter | "Cook unavailable {date}. Meals for {date} need a plan." | "Meal plan update for {day}." | ✓ "Managed service interruption: cook unavailable {day}." (BRD §5) | `/household/meals?date={date}` | high | On |
| `service.maid_unavailable` | Any member records maid absence | All active members except reporter | "Maid unavailable {date}." | "Household service update for {day}." | ✓ "Managed service interruption: cleaning SLA breached." | `/household/staff` | normal | On |
| `service.absence_resolved` | Absence removed / replacement set | Same | "Service update: {service} back on {date}." | "Household service update." | ✓ "Service restored. Post-mortem not required." | `/household/staff` | low | Off (digest) |

Staff names never appear in push. Notices are about the household's plan, not about rating staff (BR-STAFF-01).

### 1.3 Money — category `finance`

| Event type | Trigger | Recipients | In-app text | Push text | Humour variant | Deep link | Priority | Default push |
|---|---|---|---|---|---|---|---|---|
| `rent.due` | Pure-SQL reminder (D-010): T−3 days and due date, IST | Each member with a rent share for the period | "Rent for {month} is due {date}. Your share: {amount}." | "Rent reminder from OOO." | ✓ "Another financial tragedy: rent is due {date}." (BR-UX-02) | `/finance/rent` | high | On |
| `settlement.month_ready` | Monthly close job (1st of month, IST) after statement computed | All active members with a non-zero balance | "Your {month} settlement is ready: you {owe/are owed} {amount}." | "Your monthly settlement is ready." | ✓ "Financial closure: your monthly settlement is ready." (BRD §5) | `/finance/settlements?period={yyyy-mm}` | high | On |
| `settlement.recorded` | Payer records a payment (D-005) | Recipient only | "{actor} recorded paying you {amount} via {method}. Please confirm or flag it." | "A payment needs your confirmation." | ✓ "Funds allegedly transferred. Please reconcile." | `/finance/settlements/{id}` | high | On |
| `settlement.confirmed` | Recipient confirms | Payer only | "{actor} confirmed receiving {amount}." | "Your payment was confirmed." | ✓ "Reconciliation complete. Auditors satisfied." | `/finance/settlements/{id}` | normal | On |
| `settlement.disputed` | Recipient flags discrepancy | Payer only | "{actor} flagged your recorded payment of {amount}: \"{reason}\"" | "A recorded payment was flagged." | ✗ (disputes stay neutral) | `/finance/settlements/{id}` | high | On |
| `bill.changed` | Recurring bill amount/due date/split template changed, or a new bill instance posted | Beneficiaries of that bill except actor | "{bill} changed: {field} {old} → {new}." | "A household bill was updated." | ✓ "Vendor pricing revised. Nobody was consulted." | `/finance/bills/{id}` | normal | On |
| `cashback.credited` | Cashback status → credited (D-004 journal booked) | Beneficiaries of the linked expense except actor | "Cashback of {amount} credited on {expense}; your share went down by {share}." | "A shared expense got cheaper." | ✓ "Successful cost optimisation." (BR-UX-02) | `/finance/expenses/{expenseId}` | normal | On |
| `cashback.reversed` | Credited cashback reversed (adjustment journal) | Same | "Cashback on {expense} was reversed; your share is back to {share}." | "A shared expense was adjusted." | ✗ | `/finance/expenses/{expenseId}` | normal | On |
| `expense.created` | Shared expense saved (manual or AI-confirmed) | Payers + beneficiaries except actor | "{actor} added {description}: {amount}, your share {share}." | "New shared expense added." | ✓ "New line item in the Cost Centre." | `/finance/expenses/{id}` | low | Off (in-app + digest) |
| `expense.reversed` | Correction via reversal (D-004) | Payers + beneficiaries except actor | "{actor} reversed {description}. Balances updated." | "A shared expense was corrected." | ✗ | `/finance/expenses/{id}` | normal | On |

Rent/split **changes** go through proposals (§1.5), not `bill.changed`.

### 1.4 Maintenance — category `maintenance`

| Event type | Trigger | Recipients | In-app text | Push text | Humour variant | Deep link | Priority | Default push |
|---|---|---|---|---|---|---|---|---|
| `maintenance.urgent` | Issue created/escalated with severity `urgent` (water leak, power, gas smell, security) | All active members except reporter | "Urgent: {category} issue reported — {short title}. Emergency contacts are in the app." | "Urgent household issue reported. Open OOO." | ✗ **Never** | `/household/repairs/{id}` | **urgent** | On (cannot be disabled; can only be set to in-app + push) |
| `maintenance.created` | Non-urgent issue created | All active members except reporter | "{actor} reported: {short title}." | "New household issue reported." | ✓ "Production incident logged. Severity: mildly annoying." | `/household/repairs/{id}` | low | Off (digest) |
| `maintenance.resolved` | Status → resolved | Reporter + voluntary owner, except actor | "Resolved: {short title}." | "A household issue was resolved." | ✓ "Incident closed. Root cause: entropy." | `/household/repairs/{id}` | low | Off (digest) |

For real emergencies the in-app screen tells residents to call emergency services/contacts directly rather than relying on the app (BR-CARE-01).

### 1.5 Decisions — category `decisions`

| Event type | Trigger | Recipients | In-app text | Push text | Humour variant | Deep link | Priority | Default push |
|---|---|---|---|---|---|---|---|---|
| `proposal.created` | Proposal (rent, split, membership, rules, budget, purchase) or poll opened | Affected active members except proposer | "{actor} proposed: {title}. Your approval is needed by {deadline}. Silence is not approval." | "A household proposal needs your vote." | ✓ "Steering Committee convened. Attendance optional, opinions mandatory-ish." | `/household/decisions/{id}` | high | On |
| `proposal.reminder` | 24 h before deadline, only to members who have not voted (sent privately to each; nobody else sees who hasn't voted) | That member only | "Reminder: {title} closes {deadline}." | "A household vote closes soon." | ✓ "Gentle nudge. Not a performance review." | `/household/decisions/{id}` | normal | On |
| `proposal.decided` | All affected approved / any rejected / expired | All affected members | "{title}: {approved/rejected/expired — not applied}." | "A household proposal was decided." | ✓ (approved only) "Motion carried. Minutes filed." | `/household/decisions/{id}` | normal | On |
| `poll.created` | Movie-night or general poll | Active members except creator | "New poll: {title}, closes {deadline}." | "New household poll." | ✓ "Mandatory downtime: vote on tonight's film." (BR-UX-02) | `/household/movies/{id}` or `/household/decisions/{id}` | low | On |

### 1.6 Groceries & meals — category `kitchen`

| Event type | Trigger | Recipients | In-app text | Push text | Humour variant | Deep link | Priority | Default push |
|---|---|---|---|---|---|---|---|---|
| `grocery.batch_digest` | **Batched**: grocery adds/edits/marks-bought collected per household in a 3-hour window (or into the daily digest); never per edit | Active members who did **not** make every change in the batch | "Grocery list: {n_added} added, {n_bought} bought since {time}." | "Grocery list updated." | ✓ "Resource provisioning backlog: {n_added} new tickets." | `/household/groceries` | low | Off (digest) |
| `meal.cutoff_reminder` | Pure-SQL at configured cutoff, only if the member has not set participation for tomorrow | That member only | "Meal plan for {date} closes at {time}. Opting out needs no reason." | "Meal plan closes soon." | ✓ "Food for Thought: RSVP window closing." | `/household/meals?date={date}` | low | Off |
| `meal.plan_published` | Weekly menu saved | Active members except actor | "Menu for week of {date} is up." | "This week's menu is up." | ✓ "Business value realised: at least we're eating at home." (BR-UX-02) | `/household/meals` | low | Off (digest) |

### 1.7 Account / system — category `system` (not user-disableable)

| Event type | Trigger | Recipients | In-app text | Push text | Humour | Deep link | Priority | Default push |
|---|---|---|---|---|---|---|---|---|
| `push.test` | Member taps "Send test notification" | That member only | "Test notification sent to this device." | "OOO test notification. You're all set." | ✓ "If you can read this, the pipeline works. Unlike some pipelines." | `/settings/notifications` | normal | n/a (explicit) |
| `membership.changed` | Membership activated/departed (after proposal) | All active members | "{name} is now {active/no longer a member}." | "Household membership changed." | ✗ | `/settings/household` | normal | On |
| `security.sign_in_new_device` | New session on a new device | That member only | "New sign-in on {device type} at {when}." | "New sign-in to your OOO account." | ✗ | `/settings/security` | high | On |

---

## 2. Pipeline

```mermaid
flowchart LR
  A["Domain RPC<br/>(create_expense, cancel_guest, …)"] -->|same transaction| O[("event_outbox<br/>dedupe_key UNIQUE")]
  SQL["pg_cron SQL jobs<br/>(rent due, cutoffs, deadlines)"] -->|insert| O
  O -->|"fan_out_outbox()<br/>(dispatcher, idempotent)"| N[("notifications<br/>UNIQUE(recipient_id, dedupe_key)")]
  N -->|"realtime (RLS)"| INBOX["In-app inbox<br/>badge + list"]
  N -->|"per active push_subscription<br/>if category push on"| DA[("delivery_attempts<br/>state machine")]
  DA -->|"claim_due_deliveries()<br/>SKIP LOCKED, lease"| S["web-push sender<br/>(PUSH_ENABLED)"]
  S --> PS["Push service<br/>(APNs web / FCM / Mozilla)"]
  N -->|"low priority + digest on"| DG["digest builder<br/>(daily, IST)"]
```

### 2.1 Tables (summary; full DDL in `docs/DATA_MODEL.md`)

| Table | Key columns | Visibility |
|---|---|---|
| `event_outbox` | `id`, `household_id`, `event_type`, `entity_type`, `entity_id`, `entity_version`, `actor_id`, `payload jsonb` (ids + minimal facts, no free text), `dedupe_key` UNIQUE per household, `created_at`, `processed_at` | No client access (service only) |
| `notifications` | `id`, `household_id`, `recipient_id`, `event_type`, `category`, `priority`, `title`, `body`, `push_title`, `push_body`, `deep_link`, `dedupe_key`, `read_at`, `push_status`, `push_expires_at`, `created_at` · UNIQUE `(recipient_id, dedupe_key)` | Owner-private (`recipient_id = auth.uid()`) |
| `notification_preferences` | `user_id`, `household_id`, `category`, `push_enabled`, `digest_enabled`, `quiet_start` `time`, `quiet_end` `time`, `plain_language`, `detailed_previews` | Owner-private |
| `push_subscriptions` | `id`, `user_id`, `endpoint` (allowlisted host), `p256dh`, `auth`, `user_agent_family`, `created_at`, `last_success_at`, `disabled_at`, `disabled_reason` | Owner-private |
| `delivery_attempts` | `id`, `notification_id`, `subscription_id`, `attempt_no`, `state`, `next_attempt_at`, `lease_until`, `http_status`, `error_code`, `sent_at` · UNIQUE `(notification_id, subscription_id, attempt_no)` | Owner-private (read), service writes |

### 2.2 Duplicate suppression

| Layer | Key | Effect |
|---|---|---|
| Outbox | `dedupe_key = {event_type}:{entity_id}:{entity_version}` (scheduled reminders: `{event_type}:{entity_id}:{ist_date}:{offset}`) | Retried RPC or re-run cron cannot enqueue twice |
| Notifications | `(recipient_id, dedupe_key)` UNIQUE, `on conflict do nothing` | Dispatcher crash/re-run cannot double-notify |
| Delivery | `(notification_id, subscription_id, attempt_no)` UNIQUE + lease | Two concurrent dispatchers cannot send the same attempt |
| Device | Web Push `Topic` header + SW `tag` = `{entity_type}-{entity_id}` | Rapid edits replace, not stack, on the lock screen |
| Coalescing | Grocery and expense `low` events aggregated per window | One summary instead of N pings |

### 2.3 Delivery state machine

`pending → sending → accepted` (HTTP 201 from push service; **not** "delivered")
`pending → deferred` (quiet hours) `→ pending` at `quiet_end`
`sending → retry_wait → pending` (429, 5xx, timeout, network)
`sending → subscription_expired` (404/410 → subscription `disabled_at` set)
`* → failed` (max attempts reached or 400/403/413 permanent error)
`* → disabled` (`PUSH_ENABLED != true`) · `* → skipped` (category off, no subscription, or stale)

### 2.4 Retry with exponential backoff

| Attempt | Delay after failure (± 20% jitter) |
|---|---|
| 1 | immediate (first dispatch tick) |
| 2 | 1 min |
| 3 | 5 min |
| 4 | 30 min |
| 5 | 2 h |
| — | **Max 5 attempts** → `failed` |

Effective granularity is the 5-minute pg_cron tick (D-010). `Retry-After` from the push service overrides the schedule if longer. A notification whose `push_expires_at` has passed (e.g. "cook unavailable today" after the day ends, guest arrival already past) is `skipped` rather than sent late. Push `TTL`: urgent 1 h, high 6 h, normal/low 24 h.

### 2.5 Quiet hours (per user, Asia/Kolkata)

> **Removed by D-084 (2026-12-23).** Kept here as the original design; other mentions of quiet hours in this document no longer apply.

- Each member sets `quiet_start`/`quiet_end` as IST wall-clock times (default **23:00–07:00, Proposed**; can be off). Windows crossing midnight supported; computed by `src/domain/notifications/quietHours.ts` using `src/lib/dates.ts` (D-018).
- During quiet hours, `normal`/`high`/`low` push attempts become `deferred` with `next_attempt_at = next quiet_end`. **The in-app notification is created immediately — quiet hours never delay or hide the inbox record.**
- `urgent` bypasses quiet hours. Deferred items that become stale are skipped.
- On wake-up, several deferred items for the same member are merged into one push ("3 updates while you were offline-ish") to avoid a burst.

### 2.6 Digest

- Per-user per-category `digest_enabled`. `low` events in digest categories produce in-app records immediately but **no individual push**; a daily digest push at **20:00 IST (Proposed)** summarises counts per category: "Today in OOO: 2 expenses, grocery list updated, 1 issue resolved."
- Digest text is count-only on the lock screen; details are in the inbox.
- Empty digest ⇒ nothing sent.

### 2.7 Per-user category preferences

Settings → Notifications (owner-private, BRD BR-GOV-03): toggles per category (`guests`, `services`, `finance`, `maintenance`, `decisions`, `kitchen`) for push and digest; quiet hours; "Plain language" (no humour anywhere); "Detailed lock-screen previews" (off by default; when on, push may include times and counts but still never amounts, names of guests/staff, descriptions, document names or AI content). `system` and `maintenance.urgent` cannot be fully disabled. Preferences never stop the in-app record.

### 2.8 Failure display in UI

| Where | What the user sees |
|---|---|
| Inbox item (recipient) | Small status line only on their own items when push wasn't accepted: "Push not sent — notifications are off on this device" / "Device subscription expired — re-enable" / "Push failed after 5 tries". Never "delivered". |
| Settings → Notifications → This device | Permission state, subscription status, last accepted push time, **Send test notification**, **Re-enable**. |
| Actor's confirmation toast | "Guest notice posted. Your housemates will see it in their inbox." No per-person push status (recipients' notification settings and device state are private). |
| Environment banner (dev/local) | "Push is disabled in this environment — inbox only." |
| Service outage | If the dispatcher heartbeat is older than 15 min, a neutral banner: "Notifications may be delayed. Your inbox is up to date." |

---

## 3. Web Push on iOS

### 3.1 Platform facts (Re-verify against Apple/WebKit docs before launch)

- Web Push on iPhone/iPad works **only for web apps added to the Home Screen**, on **iOS/iPadOS 16.4+**. It does not work in Safari tabs or in other browsers' tabs on iOS.
- The permission request (`Notification.requestPermission()` / `pushManager.subscribe()`) **must be called from a user gesture** (tap handler) inside the installed web app.
- `userVisibleOnly: true` is mandatory: every push must show a notification. The service worker must always call `showNotification()`; silent pushes risk the subscription being revoked.
- Removing the app from the Home Screen invalidates the subscription (→ 410 handled as `subscription_expired`).
- The Home Screen app has **separate storage and cookies from Safari** — sign-in must happen inside the installed app (OTP code path, `docs/ARCHITECTURE.md` §4.1, A-1).
- Badging (`navigator.setAppBadge`) is supported for Home Screen web apps once notification permission is granted; used for unread inbox count.
- Focus modes and Notification Summary may delay or group notifications — another reason the inbox is the source of truth.

### 3.2 Install + permission UX

1. **Detect context.** `display-mode: standalone` (or `navigator.standalone`) + iOS UA family.
2. **In Safari (not installed)** — Home shows a dismissible card: "Install OOO for notifications: tap Share → Add to Home Screen." With a 3-step illustration. Never a blocking modal. Inbox works without installing.
3. **First launch from Home Screen** — sign in with the 6-digit code from the email.
4. **Explain before asking.** Onboarding step "Notifications" (BR-GOV-02 asks for separate acceptance of notifications): what categories exist, privacy-safe lock-screen text, quiet hours default. Button: **"Turn on notifications"**. Secondary: "Not now" (no nagging; re-offer from Settings only).
5. **On tap** (same handler, no `await` of unrelated work first): `Notification.requestPermission()` → if `granted`, `registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: NEXT_PUBLIC_VAPID_PUBLIC_KEY })` → `POST /api/push/subscriptions`.
6. **Result screen.** Granted → "Send a test notification" button (`push.test`). Denied → "Notifications are blocked. To change: iPhone Settings → Notifications → OOO." The inbox remains fully functional.
7. **Health check on each app open.** Compare `pushManager.getSubscription()` with the server record; if missing/changed, show "Re-enable notifications on this device" (tap ⇒ step 5).

### 3.3 Real-iPhone test plan (release gate, BRD §10)

Run on **each resident's own iPhone** (plus one Android/desktop fallback). Use the prod environment only with explicit authorisation to enable `PUSH_ENABLED=true`; otherwise use a dev deployment with a temporarily authorised push flag for the maintainer's device only. Record results in `docs/TEST_STRATEGY.md` device checklist (no screenshots containing real household data, NFR-08).

| # | Case | Expected |
|---|---|---|
| P1 | Record iOS version, device model | ≥ 16.4; else document "inbox only" |
| P2 | Install via Share → Add to Home Screen | Standalone launch, correct icon/name, safe areas OK |
| P3 | Sign in inside the PWA with the email code | Signed in within the PWA (not only Safari) |
| P4 | Tap "Turn on notifications" | System prompt appears only after tap; subscription saved |
| P5 | Send test notification | Arrives on lock screen with privacy-safe text; tap opens `/settings/notifications` in the PWA |
| P6 | Real event from another resident's phone (guest created) | Recipient gets push; actor does not; inbox shows item |
| P7 | Guest updated then cancelled within 2 min | Lock screen shows one replaced notification (tag/topic), inbox shows history |
| P8 | Quiet hours set to now | Push deferred until window ends; inbox item immediate |
| P9 | `maintenance.urgent` during quiet hours | Push arrives immediately, neutral text, no humour |
| P10 | Deny permission (fresh install) | Helpful denied state; inbox works |
| P11 | Phone locked / app killed / after reboot | Push still arrives |
| P12 | Remove from Home Screen, reinstall | Old subscription → 410 → marked expired; re-enable flow works |
| P13 | Focus / Low Power Mode | Document observed behaviour (may delay) |
| P14 | Two devices for one resident | Both receive; disabling one doesn't affect the other |
| P15 | Badge count | Matches unread inbox count; clears on read |
| P16 | Airplane mode during event, then online | Inbox correct on reconnect; push may or may not arrive later (document) |

### 3.4 VAPID key handling

- One VAPID key pair **per environment**, generated with `npx web-push generate-vapid-keys` on the maintainer's machine; never committed.
- `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` are **server-only** env vars read only by `src/server/notifications/webPushSender.ts` (`server-only`). `NEXT_PUBLIC_VAPID_PUBLIC_KEY` is public.
- Subscriptions are tied to the public key; rotating keys invalidates all subscriptions (runbook in `docs/SECURITY_MODEL.md` §10.2).
- Payload is encrypted per RFC 8291 by `web-push`; the payload itself is minimal: `{ id, title, body, url, tag, priority }` using the privacy-safe push text.

### 3.5 Kill switch

`PUSH_ENABLED` must equal the string `true` for the sender to call `web-push`; any other value marks attempts `disabled`. Defaults: local/dev `false`, prod `false` until the device test is authorised (D-011). The subscribe UI still works in dev (so flows can be tested) but shows "Push disabled in this environment".

---

## 4. WhatsApp (BR-COM-03, BR-COM-04)

The household WhatsApp group stays the place for discussion. OOO only **helps a resident share**; it never sends.

### 4.1 Flow

1. User taps **"Share to WhatsApp"** on a guest notice, cook absence, settlement-ready, maintenance or poll screen.
2. App builds text from a template (§4.2) — no private details.
3. If `navigator.share` exists → `navigator.share({ text, url })` (native share sheet; user picks WhatsApp and the group, then sends in WhatsApp).
4. Else → open `https://wa.me/?text={encodeURIComponent(text)}` in a new tab (WhatsApp's own chooser), **and** show **Copy text** button (`navigator.clipboard.writeText`).
5. After returning: toast "Shared? We can't check — WhatsApp doesn't tell us." The record shows "Shared by you via share sheet (unverified)" visible only to the sharer. **Never** "Sent" or "Delivered".

### 4.2 Message templates (no amounts, no guest/staff names, no descriptions)

| Context | Template |
|---|---|
| Guest notice | "OOO: Guest notice — {n} guest(s) expected {day} around {time}. Details in the app: {link}" |
| Guest cancelled | "OOO: The guest notice for {day} is cancelled. {link}" |
| Cook unavailable | "OOO: Cook unavailable {day}. Meal plan in the app: {link}" |
| Settlement ready | "OOO: {month} settlement is ready in the app. {link}" |
| Urgent maintenance | "OOO: Urgent household issue reported ({category}). Check the app: {link}" (no humour) |
| Poll / proposal | "OOO: New household vote — closes {deadline}. {link}" |
| Movie night | "OOO: Mandatory downtime poll is open. {link}" (humour allowed if sharer hasn't chosen Plain language) |

`{link}` is a deep link requiring sign-in; it reveals nothing without a session. No official WhatsApp API, no automation, no personal session connection, no scraping (BR-COM-04).

---

## 5. Alexa — P2 spike outline (BR-COM-05)

Never a release blocker. Behind `NEXT_PUBLIC_FLAG_ALEXA` + `ALEXA_ENABLED` (default off, D-017). Any account creation, skill registration or device setting change needs residents' consent and explicit authorisation.

| Step | Content |
|---|---|
| 0. Consent | All three residents agree; review together and disable voice purchasing, Drop In, personal announcements; review microphone and voice-history settings on the shared living-room device. |
| 1. Feasibility | Verify current Alexa Skills Kit: custom skill registration for India (`en-IN`), account linking support, hosting endpoint requirements (HTTPS, request signature verification), cost (expected ₹0), developer account terms. Record findings in DECISIONS (new entry). |
| 2. Identity model | The shared device is linked to a **household-scoped, least-privilege "shared voice" integration**, not to any one resident's identity (a shared speaker cannot know who is speaking). Disclosed in "Who can see what". It is not a member and has no vote. |
| 3. Allowed intents | Read **public** meal menu ("What's for dinner?"); add grocery items (low risk, deduplicated, attributed "via living-room Alexa"); report **non-sensitive** maintenance issue (non-urgent only; urgent ⇒ "Please call directly / use the app"); read generic household announcements. |
| 4. Forbidden over voice | Guest details, balances or any amount, settlements, documents, personal profiles/preferences/allergies, AI chat, votes, rent/split/membership changes, purchases. |
| 5. Confirmation | Spoken confirmation before each write ("Add milk, 2 litres, to the grocery list?"); anything else routes to "Open OOO on your phone". |
| 6. Security | Verify Alexa request signatures/timestamps; separate endpoint `/api/alexa` with its own rate limits; no service-role access — calls dedicated RPCs scoped to the four intents. |
| 7. Exit criteria | Works for 4 intents in a demo household; privacy restrictions proven by tests; residents agree to enable in prod — or spike closed with a written "not now". |

---

## 6. Humour vs plain copy (examples)

All strings live in `src/lib/copy.ts` as `{ plain, humour? }`. Humour is shown only if the template allows it **and** the recipient hasn't enabled Plain language. Numbers in jokes are labelled as jokes; factual details are always accurate (BRD §5).

| Context | Plain | Humour (BRD-sourced where marked) |
|---|---|---|
| Guest | "A guest is expected at 7 PM." | "External stakeholder incoming: a guest is expected at 7 PM." *(BRD §5)* |
| Cook absent | "Cook unavailable tomorrow." | "Managed service interruption: cook unavailable tomorrow." *(BRD §5)* |
| Settlement | "Your monthly settlement is ready." | "Financial closure: your monthly settlement is ready." *(BRD §5)* |
| Rent due | "Rent is due on the 5th." | "Another financial tragedy: rent is due on the 5th." *(BR-UX-02)* |
| Cashback | "Cashback credited; your share went down." | "Successful cost optimisation." *(BR-UX-02)* |
| Movie poll | "Movie-night poll is open." | "Mandatory downtime: vote on tonight's film." *(BR-UX-02)* |
| Meal plan | "This week's menu is up." | "Business value realised: at least we're eating at home." *(BR-UX-02)* |
| Urgent maintenance | "Urgent: water leak reported in the kitchen." | — *(never; urgent text is neutral)* |
| Settlement disputed | "A recorded payment was flagged." | — *(never; disputes stay neutral)* |

Never: jokes about a resident's workplace seniority, embarrassing guest disclosures, insults to staff, or sarcasm in emergency/safety text (BR-UX-02).

---

## 7. Tests (pointer; detail in `docs/TEST_STRATEGY.md`)

| Area | Test |
|---|---|
| Recipients | `tests/unit/notifications/recipients.test.ts` — each event type: affected members only, actor excluded |
| Dedupe | `tests/db/outbox.dedupe.test.ts` — replayed RPC / double fan-out ⇒ one notification per recipient |
| Quiet hours | `tests/unit/notifications/quietHours.test.ts` — IST windows across midnight, urgent bypass, inbox not delayed |
| Backoff | `tests/unit/notifications/backoff.test.ts` — schedule, jitter bounds, max attempts, Retry-After |
| Privacy | `tests/unit/notifications/copy.privacy.test.ts` — no push template contains amount/name/description placeholders; urgent templates have no humour variant |
| RLS | `tests/db/rls.private-records.test.ts` — notifications, preferences, subscriptions, delivery attempts owner-only |
| Kill switch | `tests/unit/notifications/sender.test.ts` — `PUSH_ENABLED` unset/`false`/`TRUE` ⇒ no network call |
| E2E | `tests/e2e/notifications.spec.ts` — guest create/update/cancel appears in other residents' inbox; WhatsApp share falls back to copy |
| Devices | §3.3 manual checklist on real iPhones |
