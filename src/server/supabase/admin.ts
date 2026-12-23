import "server-only";
import { createClient } from "@supabase/supabase-js";
import { requirePublicEnv } from "@/lib/env";

/**
 * Privileged client (secret key, bypasses RLS). Only for tightly-scoped server operations
 * that cannot run as the user (e.g. creating auth users for approved invitations, the
 * notification dispatcher). Every caller must perform its own authorisation first and say
 * why it needs this in a comment. Never import from client components (server-only guard).
 */
export function createSupabaseAdminClient() {
  const env = requirePublicEnv();
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error("SUPABASE_SECRET_KEY is not configured");
  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, secret, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
