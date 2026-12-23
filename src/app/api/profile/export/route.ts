import { requireMember } from "@/server/auth";
import { createSupabaseServerClient } from "@/server/supabase/server";

/**
 * "Download my data" (D-056). Everything in the database that names you, read with your own session, so
 * row-level security decides exactly what you may see (shared records involving you, plus your private
 * ones). Secrets are dropped: push keys, invitation hashes, confirmation tokens. Nothing is stored.
 */
const TABLES: Record<string, string[]> = {
  profiles: ["id"],
  memberships: ["user_id"],
  consent_records: ["user_id"],
  notification_preferences: ["user_id"],
  notification_settings: ["user_id"],
  notifications: ["user_id"],
  push_subscriptions: ["user_id"],
  ai_threads: ["user_id"],
  ai_messages: ["user_id"],
  action_proposals: ["user_id"],
  usage_counters: ["user_id"],
  food_preferences: ["user_id"],
  meal_participation: ["user_id"],
  away_periods: ["user_id"],
  ledger_entries: ["user_id"],
  expenses: ["created_by"],
  private_expenses: ["owner_id"],
  expense_payers: ["user_id"],
  expense_splits: ["user_id"],
  settlements: ["from_user", "to_user", "recorded_by"],
  cashback_rewards: ["recipient_id", "created_by"],
  rent_allocation_lines: ["user_id"],
  rent_charge_shares: ["user_id"],
  rent_payments: ["payer_id"],
  deposit_entries: ["member_id", "created_by"],
  proposals: ["created_by"],
  proposal_votes: ["user_id"],
  poll_votes: ["user_id"],
  polls: ["created_by"],
  movies: ["added_by"],
  movie_ratings: ["user_id"],
  grocery_items: ["created_by", "purchaser_id"],
  move_in_tasks: ["owner_id", "created_by"],
  calendar_events: ["created_by"],
  guest_notices: ["host_id"],
  repair_issues: ["reported_by", "volunteer_id"],
  asset_owners: ["user_id"],
  documents: ["created_by"],
  pantry_items: ["created_by"],
  holiday_answers: ["user_id"],
  holiday_ideas: ["created_by"],
  holiday_idea_votes: ["user_id"],
  holiday_wishes: ["user_id"],
  birthdays: ["user_id"],
  // Only notes you wrote. Ideas and plans for someone else's birthday stay out of every export (D-087).
  birthday_notes: ["author_id"],
  audit_events: ["actor_id"],
};
const DROP = new Set(["endpoint", "p256dh", "auth", "token_hash", "payload_hash", "confirm_token", "storage_path"]);
const LIMIT = 5000;

export async function GET() {
  const me = await requireMember();
  const supabase = await createSupabaseServerClient();
  const data: Record<string, unknown> = {};
  const notes: string[] = [];
  await Promise.all(
    Object.entries(TABLES).map(async ([table, cols]) => {
      const { data: rows, error } = await supabase
        .from(table)
        .select("*")
        .or(cols.map((c) => `${c}.eq.${me.userId}`).join(","))
        .limit(LIMIT);
      if (error) {
        notes.push(`${table}: not readable with your access`);
        return;
      }
      data[table] = (rows ?? []).map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !DROP.has(k))));
      if ((rows ?? []).length === LIMIT) notes.push(`${table}: first ${LIMIT} rows only`);
    }),
  );
  const body = {
    exported_at: new Date().toISOString(),
    about: "Your data in OOO: shared records that involve you and your private records. Money is in paise (1/100 rupee).",
    you: { user_id: me.userId, display_name: me.displayName, household: me.householdName },
    notes: notes.sort(),
    data: Object.fromEntries(Object.entries(data).sort(([a], [b]) => a.localeCompare(b))),
  };
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  return new Response(JSON.stringify(body, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="ooo-my-data-${day}.json"`,
      "Cache-Control": "private, no-store",
    },
  });
}
