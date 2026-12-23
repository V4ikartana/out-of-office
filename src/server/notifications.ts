import "server-only";
import { cache } from "react";
import { createSupabaseServerClient } from "@/server/supabase/server";

/** My inbox (owner-only by RLS). */

export interface InboxRow {
  id: string;
  eventType: string;
  category: string;
  title: string;
  body: string;
  deepLink: string;
  actorId: string | null;
  payload: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
}

export const myInbox = cache(
  async (householdId: string): Promise<InboxRow[]> => {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("notifications")
      .select(
        "id, event_type, category, title, body, deep_link, actor_id, payload, read_at, created_at",
      )
      .eq("household_id", householdId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw new Error(`Could not load the inbox: ${error.message}`);
    return (data ?? []).map((r) => ({
      id: r.id as string,
      eventType: (r.event_type as string | null) ?? "",
      category: r.category as string,
      title: r.title as string,
      body: r.body as string,
      deepLink: r.deep_link as string,
      actorId: (r.actor_id as string | null) ?? null,
      payload: (r.payload as Record<string, unknown> | null) ?? {},
      readAt: (r.read_at as string | null) ?? null,
      createdAt: r.created_at as string,
    }));
  },
);

export const unreadCount = cache(
  async (householdId: string): Promise<number> => {
    const supabase = await createSupabaseServerClient();
    const { count, error } = await supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("household_id", householdId)
      .is("read_at", null);
    if (error) return 0; // the badge is a convenience; the inbox itself shows errors
    return count ?? 0;
  },
);
