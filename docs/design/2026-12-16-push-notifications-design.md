# Push notifications: design

Status: approved 2026-12-16 and built (D-050), with one change: the database pings the sender through `pg_net` instead of each action calling `after()`. Builds on `docs/NOTIFICATION_DESIGN.md`, which stays the reference for the event catalogue, lock-screen wording and the iPhone test plan. This spec decides how sending works.

## Decisions taken with the household (2026-12-16)

| Question | Decision |
|---|---|
| Which events buzz phones | **B:** every event the catalogue marks essential: urgent repairs, money to confirm, rent and bills due, votes, guest notices, staff absences. Everything else is inbox only unless a resident turns its category on. |
| Where it runs | The live app at the household's own address (D-048). |
| How sending works | **A:** the app sends right after the action that caused it; the database timer retries failures and sends what it creates on its own. |
| Quiet hours default | 23:00–07:00 IST; urgent bypasses. Each resident can change or turn it off. |
| Daily digest default | 20:00 IST, count-only text, for low-priority events. Each resident can turn it off. |

## What already exists

- Tables `notifications` (with privacy-safe `push_title`/`push_body`), `notification_preferences` (per category), `notification_settings` (quiet hours, digest, lock-screen detail), `push_subscriptions`, `delivery_attempts` with statuses `pending, sent, failed, gave_up, suppressed` (migration 0003).
- The fan-out trigger that turns `event_outbox` rows into one `notifications` row per recipient, never the actor, and `notification_meta` with each type's category and priority.
- Profile → Notifications: a toggle that subscribes this phone (refused while push is off), and `public/sw.js` with a `push` handler that shows the notification and opens its deep link.
- The `web-push` library, the `PUSH_ENABLED` kill switch and `pushConfig()`.
- The 15-minute `pg_cron` job (D-047).

Missing: deciding whether each notification should push, sending it, recording the result, retrying, quiet hours, the digest, the test button and the VAPID keys.

## Architecture

```
action (server action / RPC)
  └─ enqueue_event → event_outbox → fan-out trigger → notifications rows
                                                    └─ push_plan() → delivery_attempts (pending, maybe later | suppressed)
  └─ after() in the same request → sendDue(householdId)           ← fast path, seconds
pg_cron every 15 min → pg_net POST /api/push/sweep (secret)       ← retries, deferred, digest, timer-made events
sendDue: claim due attempts (FOR UPDATE SKIP LOCKED) → web-push → mark sent / failed / gave_up
```

1. **Planning happens in the database.** A new function `push_plan(notification)` runs from the fan-out trigger. For each recipient it reads their category preference, quiet hours and digest setting, and writes one `delivery_attempts` row per subscription:
   - `pending` now, if push is on for the category and it's outside quiet hours, or the priority is `urgent`;
   - `pending` with `next_attempt_at` = the end of quiet hours, if inside them (a new `defer_reason` column records why, e.g. `quiet_hours`);
   - `suppressed`, if the category is off for push, the event is low priority with digest on, or the person has no subscription.
   Quiet-hours arithmetic sits in `src/domain/notifications` (pure, unit-tested) and is mirrored in SQL with a parity test, as the invite hash already is.
2. **Sending happens in the app.** `src/server/push/send.ts` exposes `sendDue(householdId?)`. It claims due `pending` attempts with `for update skip locked` through a security-definer RPC (`claim_push_attempts`), sends each with `web-push` using the VAPID keys, and reports back through `finish_push_attempt(id, outcome)`:
   - 2xx → `sent`, subscription `last_success_at` updated;
   - 404 or 410 → subscription deleted, attempt `gave_up` (the phone unsubscribed or reinstalled);
   - 429, 5xx, timeout → `failed`, `next_attempt_at` by backoff 1, 5, 30, 120 minutes, `gave_up` after 4 tries.
   Server actions that enqueue events call `after(() => sendDue(householdId))`, so the response is never slowed by sending.
3. **The timer covers the rest.** `run_scheduled_jobs()` gains a final step that calls `net.http_post` (Supabase `pg_net`, free) to `/api/push/sweep` with a secret header. The route checks the secret in constant time and calls `sendDue()` for all households. This delivers retries, quiet-hours deferrals, events the timer itself creates (bills due, poll closed, pantry expiring) and, at 20:00 IST, builds one digest notification per resident with pending low-priority items. If the app is unreachable, the attempts simply stay due for the next run.
4. **Deduplication.** Each push uses the Web Push `Topic` header and the notification `tag` `{entity_type}-{entity_id}`, so a guest notice edited twice shows once on the lock screen. Stale deferred items (the entity was cancelled or resolved meanwhile) are marked `suppressed` instead of sent.

## Privacy and safety

- Lock screens get only `push_title`/`push_body`, which never contain amounts, guest descriptions, staff names, document names or AI content. `lock_screen_detail` stays off and is not offered in this slice.
- Urgent text is plain, never humorous.
- Subscriptions and delivery records are owner-only by RLS; no resident sees another's devices or delivery history. No read receipts, no "seen" tracking.
- `PUSH_ENABLED=false` stops all sending at once; planning still records attempts, so turning it back on resumes cleanly.
- The VAPID private key lives only in Vercel (sensitive). The sweep secret lives in Vercel and in Supabase Vault, where the timer reads it to call the sweep. Neither is in Git.

## UI

- Profile → Notifications gains: per-category push toggles (essential ones default on), quiet hours with the 23:00–07:00 default, the digest switch, and **Send a test notification**, which goes through the same pipeline as a `system.push_test` event.
- In Safari but not installed: the existing install card. Denied permission: the existing "blocked" explanation. The inbox works the same either way.

## What needs authorisation before it goes live

1. Generating VAPID keys and storing them in Vercel production (no cost).
2. Enabling `pg_net` on `ooo-prod` and storing the sweep secret in Vault.
3. Setting `PUSH_ENABLED=true` on production, which sends real notifications to residents' phones.

Steps 1–2 can be done with the build; step 3 is a separate yes after the iPhone test plan (NOTIFICATION_DESIGN §3.3) passes on your phone.

## Testing

- Unit: quiet-hours windows crossing midnight, backoff schedule, the outcome mapping for each HTTP status, digest text.
- DB (PGlite): `push_plan` for each preference combination; claiming is exclusive under two concurrent claimers; `finish_push_attempt` transitions; RLS keeps subscriptions and attempts owner-only and household-scoped; SQL/TS quiet-hours parity.
- Route: the sweep refuses a missing or wrong secret.
- Live, on your iPhone, before step 3: P1–P11 from NOTIFICATION_DESIGN §3.3.

## Out of scope

Email or WhatsApp delivery, lock-screen detail, per-device preferences, Alexa.
