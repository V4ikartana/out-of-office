-- OOO migration 0004: privilege hardening (NFR-01, D-009).
-- Found on the live dev project: Supabase's default privileges grant ALL on every new table in
-- `public` to anon and authenticated. Migration 0001 revoked them only for tables existing at
-- that point, so tables from 0002/0003 kept broad grants (RLS still denied every row).
-- This migration resets all grants to exactly what the design intends and stops future tables,
-- sequences and functions from inheriting broad defaults.

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- ── Table grants for signed-in members (RLS decides which rows) ─────────────
grant select on
  public.households, public.memberships, public.invitations, public.house_rules,
  public.proposals, public.proposal_votes, public.audit_events,
  public.expense_categories, public.ledger_periods, public.ledger_journals, public.ledger_entries,
  public.expenses, public.expense_payers, public.expense_splits, public.cashback_rewards,
  public.cashback_events, public.settlements, public.member_balances,
  public.delivery_attempts, public.action_proposals, public.tool_audit, public.usage_counters
  to authenticated;

grant select, update (display_name, plain_language, reduced_motion, updated_at) on public.profiles to authenticated;
grant select, insert on public.consent_records to authenticated;
grant update (withdrawn_at) on public.consent_records to authenticated;
grant insert on public.expense_categories to authenticated;
grant select, update (read_at) on public.notifications to authenticated;
grant select, insert, update, delete on public.notification_preferences, public.notification_settings,
  public.push_subscriptions, public.ai_threads to authenticated;
grant select, delete on public.ai_messages to authenticated;
-- event_outbox: no client grants at all (server dispatcher only).

-- ── Function grants ──────────────────────────────────────────────────────────
grant execute on function
  public.is_member(uuid), public.was_member(uuid), public.visible_to_former_member(uuid, timestamptz),
  public.active_member_ids(uuid), public.accept_invitation(text, text),
  public.respond_to_proposal(uuid, public.proposal_response, text, text),
  public.create_proposal(uuid, text, text, text, jsonb, timestamptz, uuid[]),
  public.post_expense(uuid, jsonb, text), public.reverse_expense(uuid, text, text),
  public.register_cashback(uuid, uuid, text, int, bigint), public.book_cashback(uuid, bigint, jsonb, text, text),
  public.record_settlement(uuid, uuid, bigint, public.payment_method, text, text),
  public.confirm_settlement(uuid, boolean, text), public.current_ist_period(), public.ist_period(date),
  public.mark_notifications_read(uuid[])
  to authenticated;
