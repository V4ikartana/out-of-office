import "server-only";
import { cache } from "react";
import type { GuestStatus, GuestType } from "@/domain/guests";
import { createSupabaseServerClient } from "@/server/supabase/server";

export interface GuestNotice {
  id: string;
  hostId: string;
  arrivalAt: string;
  departureAt: string | null;
  guestCount: number;
  guestType: GuestType | null;
  description: string | null;
  overnight: boolean;
  status: GuestStatus;
  createdAt: string;
  /** Bumped on every change; an Intern draft is refused if it changed since (D-076). */
  version: number;
}

/** Upcoming notices and those from the last 30 days (older ones are hidden by RLS). */
export const guestNotices = cache(
  async (householdId: string): Promise<GuestNotice[]> => {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("guest_notices")
      .select(
        "id, host_id, arrival_at, departure_at, guest_count, guest_type, description, overnight, status, created_at, version",
      )
      .eq("household_id", householdId)
      .order("arrival_at", { ascending: true })
      .limit(200);
    if (error)
      throw new Error(`Could not load guest notices: ${error.message}`);
    return (data ?? []).map((r) => ({
      id: r.id as string,
      hostId: r.host_id as string,
      arrivalAt: r.arrival_at as string,
      departureAt: (r.departure_at as string | null) ?? null,
      guestCount: r.guest_count as number,
      guestType: (r.guest_type as GuestType | null) ?? null,
      description: (r.description as string | null) ?? null,
      overnight: r.overnight as boolean,
      status: r.status as GuestStatus,
      createdAt: r.created_at as string,
      version: r.version as number,
    }));
  },
);
