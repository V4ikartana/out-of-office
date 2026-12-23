"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { safeDeepLink } from "@/domain/notifications";
import { requireMember } from "@/server/auth";
import { createSupabaseServerClient } from "@/server/supabase/server";

/** Open an inbox item: mark it read, then go where it points (internal paths only). */
export async function openNotification(form: FormData): Promise<void> {
  const me = await requireMember();
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) redirect("/inbox");
  const supabase = await createSupabaseServerClient();
  await supabase.rpc("mark_notifications_read", { p_ids: [id.data] });
  // The link is read back from my own row, never taken from the form.
  const { data } = await supabase
    .from("notifications")
    .select("deep_link")
    .eq("id", id.data)
    .eq("household_id", me.householdId)
    .maybeSingle();
  redirect(safeDeepLink((data?.deep_link as string | undefined) ?? "/inbox"));
}

export async function markAllRead(): Promise<void> {
  await requireMember();
  const supabase = await createSupabaseServerClient();
  await supabase.rpc("mark_all_notifications_read");
  redirect("/inbox");
}
