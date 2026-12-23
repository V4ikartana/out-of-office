"use server";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { parsePushSubscription } from "@/domain/notifications";
import { PUSH_CATEGORIES } from "@/domain/notifications/push";
import { requireMember } from "@/server/auth";
import { pushConfig, sendDuePushes } from "@/server/push";
import { createSupabaseServerClient } from "@/server/supabase/server";

/** Save or forget this phone's push subscription. Owner-only by RLS. Refused while push is off. */
export async function savePushSubscription(
  raw: unknown,
  userAgent: string,
): Promise<{ ok: boolean }> {
  const me = await requireMember();
  if (!pushConfig().enabled) return { ok: false };
  const sub = parsePushSubscription(raw);
  if (!sub) return { ok: false };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("push_subscriptions")
    .upsert(
      {
        user_id: me.userId,
        endpoint: sub.endpoint,
        p256dh: sub.p256dh,
        auth_secret: sub.auth,
        user_agent: userAgent.slice(0, 200) || null,
      },
      { onConflict: "endpoint" },
    );
  return { ok: !error };
}

/** Whether our server still has this phone's address for this resident; null if that couldn't be read. */
export async function isPhoneRegistered(endpoint: string): Promise<{ known: boolean | null }> {
  const me = await requireMember();
  if (typeof endpoint !== "string" || endpoint.length > 1000) return { known: false };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("push_subscriptions")
    .select("id")
    .eq("user_id", me.userId)
    .eq("endpoint", endpoint)
    .maybeSingle();
  return { known: error ? null : data !== null };
}

export async function forgetPushSubscription(
  endpoint: string,
): Promise<{ ok: boolean }> {
  const me = await requireMember();
  if (typeof endpoint !== "string" || endpoint.length > 1000)
    return { ok: false };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("push_subscriptions")
    .delete()
    .eq("user_id", me.userId)
    .eq("endpoint", endpoint);
  return { ok: !error };
}

/** The evening digest and category switches. Owner-only by RLS (BR-GOV-03). */
export async function savePushPreferences(form: FormData): Promise<void> {
  const me = await requireMember();
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("notification_settings").upsert(
    {
      user_id: me.userId,
      digest: form.get("digest") === "on",
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" },
  );
  const { error: prefError } = await supabase.from("notification_preferences").upsert(
    PUSH_CATEGORIES.map((c) => ({
      user_id: me.userId,
      household_id: me.householdId,
      category: c.id,
      push_enabled: form.get(`cat_${c.id}`) === "on",
    })),
    { onConflict: "user_id,household_id,category" },
  );
  redirect(`/profile/notifications?${error || prefError ? "error=save" : "saved=1"}`);
}

/** Send a test push to this resident's own phones, through the same pipeline as everything else. */
export async function sendTestPush(): Promise<{ ok: boolean; message: string }> {
  await requireMember();
  if (!pushConfig().enabled) return { ok: false, message: "Phone notifications aren't switched on yet." };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("push_test");
  if (error) {
    return {
      ok: false,
      message: /one test a minute/.test(error.message) ? "One test a minute, please." : "That didn't work. Please try again.",
    };
  }
  after(() => sendDuePushes()); // the database also pings the sender; this covers setups without pg_net
  return {
    ok: true,
    message: data === 0 ? "No phones are turned on yet." : "Sent. It should arrive in a few seconds.",
  };
}
