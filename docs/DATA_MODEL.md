# Data Model

Source of truth: `supabase/migrations/*.sql`. This doc explains intent; if they disagree, the migration wins and this doc must be fixed.

## Conventions
- UUID PKs (`gen_random_uuid()`), `timestamptz` UTC, business dates as `date` in Asia/Kolkata (D-018).
- Money: `bigint` paise, `_paise` suffix; rates in basis points (`_bp`) (D-002).
- Every household-scoped table has `household_id`; owner-private tables also `user_id`. RLS on every table (asserted by `tests/db/migrations.test.ts`).
- Visibility classes: **shared** (`is_member(household_id)`), **shared-historical** (also `visible_to_former_member(household_id, created_at)` for final settlement/export), **owner-private** (`user_id = auth.uid()`), **server-only** (no client grants).
- Writes to money/governance tables go only through `SECURITY DEFINER` RPCs that re-check membership, validate invariants and write audit rows. Explicit GRANTs; `anon` has no table or function access.
- Append-only (trigger `forbid_mutation`): `ledger_journals`, `ledger_entries`, `audit_events`, `tool_audit`; `proposal_votes` cannot be deleted.

## Implemented (migrations 0001–0003)
| Domain | Table | Visibility | Notes |
|---|---|---|---|
| Identity | households | shared-historical | `status` forming→active→archived; `is_demo` |
| | profiles | self + co-members | display name, plain-language, reduced-motion |
| | memberships | shared | single role; `status` active/departing/left — no admin column exists |
| | invitations | shared | `token_hash` only (sha256); founding flag; non-founding needs approved proposal |
| | consent_records | governance kinds shared; ai/notifications private | versioned, withdrawable |
| Governance | house_rules | shared | versioned, enacted by proposal |
| | proposals / proposal_votes | shared | `required_approvers` must include all active members for sensitive kinds; any reject → rejected; expiry ≠ approval; votes bound to `payload_hash` |
| | audit_events | shared-historical | no private content |
| Finance | expense_categories | shared | |
| | ledger_periods | shared | closed periods drive `cashback_adjustment` |
| | ledger_journals / ledger_entries | shared-historical | balanced (deferred constraint trigger), idempotency key unique per household, one reversal per journal |
| | expenses / expense_payers / expense_splits | shared(-historical) | `split_spec` persisted for repeatability; status posted/reversed |
| | cashback_rewards / cashback_events | shared | expected vs credited; only credited hits ledger |
| | settlements | shared-historical | recorded → confirmed by recipient (journal booked once) / disputed |
| | member_balances (view) | security_invoker | |
| Comms | event_outbox | server-only | dedupe_key unique |
| | notifications | owner-private | privacy-safe `push_title/push_body`; internal deep links only |
| | notification_preferences / notification_settings / push_subscriptions / delivery_attempts | owner-private | quiet-hour columns unused since D-084 |
| Occasions (D-087) | holidays / holiday_answers / holiday_ideas / holiday_idea_votes / holiday_wishes | household read; writes through RPCs | entries can't overlap; one answer, vote and wish each |
| Away (D-089) | away_periods | household read; own rows through RPCs | no overlaps per person; up to 90 days; deleted the day after they're back |
| | birthdays | household read; own row written through `set_my_birthday` | day and month only |
| | birthday_ideas / birthday_idea_votes | everyone but the birthday person; never AI agents | deleted 30 days after the day |
| | birthday_plans / birthday_notes | same, and opens to the person from the day for 7 days | no audit entries, on purpose |
| AI | ai_threads / ai_messages | owner-private | 90-day `expires_at` (proposed) |
| | action_proposals | owner read; server writes | 5-minute expiry |
| | tool_audit | owner read; append-only | `proposal_id` unique → replay cannot double-execute |
| | usage_counters | owner read | per-user/day quotas |

## RPCs
`accept_invitation`, `create_proposal`, `respond_to_proposal`, `post_expense`, `reverse_expense`, `register_cashback`, `book_cashback`, `record_settlement`, `confirm_settlement`, `mark_notifications_read`. Internal (no client execute): `post_journal`, `assert_member`, `period_is_closed`.

Accepted risk (documented in SECURITY_MODEL): split arithmetic lives in `src/domain/finance`; RPCs validate sums, membership, balance and direction but cannot prove a custom split matches what the UI showed. Members are allowed to enter custom splits anyway; every posting is visible and audited, and reversible.

## Planned (BRD §8.1, next migrations)
rooms, room_assignments, lease_terms, rent_allocations (versioned, activated by approved proposal), recurring_bills, budgets, deposit_entries, move_in_tasks · meal_plans, meal_slots, meal_participation, food_preferences (owner-private unless shared) · grocery_items, grocery_purchase_links, pantry_items · guest_notices (30-day retention after end, proposed), service_providers, service_schedules, service_absences, service_payments · maintenance_requests, household_events · assets, asset_owners, warranties, documents (private bucket, signed URLs) · movie_watchlist, movie_events · exit_cases · receipts.
