import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { io } from "next/cache";
import { createSupabaseServerClient } from "@/server/supabase/server";

export interface Member {
  userId: string;
  email: string | null;
  householdId: string;
  householdName: string;
  displayName: string;
}

/** Verified user id (JWT checked via JWKS) or null. Cached per request. */
export const currentUser = cache(async () => {
  // Token expiry checks read the clock; keep them out of the prerendered shell (Next 16 cacheComponents).
  await io();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  return { userId: data.claims.sub as string, email: (data.claims.email as string | undefined) ?? null };
});

/**
 * The signed-in resident's active household membership. Every (app) page calls this;
 * RLS enforces the same rule again in the database.
 * Redirects: signed out → /login; signed in without a household → /welcome.
 */
export const requireMember = cache(async (): Promise<Member> => {
  const user = await currentUser();
  if (!user) redirect("/login");
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("memberships")
    .select("household_id, households(name), status")
    .eq("user_id", user.userId)
    .in("status", ["active", "departing"])
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Could not load membership: ${error.message}`);
  if (!data) redirect("/welcome");
  const { data: profile } = await supabase.from("profiles").select("display_name").eq("id", user.userId).maybeSingle();
  const hh = data.households as unknown as { name: string } | null;
  return {
    userId: user.userId,
    email: user.email,
    householdId: data.household_id,
    householdName: hh?.name ?? "Household",
    displayName: profile?.display_name ?? "Resident",
  };
});
