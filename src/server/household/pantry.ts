import "server-only";
import { createSupabaseServerClient } from "@/server/supabase/server";

export interface PantryRow {
  id: string;
  name: string;
  quantity: string;
  unit: string;
  lowThreshold: string | null;
  expiryDate: string | null;
  location: string;
  archived: boolean;
}

export async function pantryItems(householdId: string): Promise<PantryRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("pantry_items")
    .select("id, name, quantity::text, unit, low_threshold::text, expiry_date, location, archived_at")
    .eq("household_id", householdId)
    .order("name");
  if (error) throw new Error(`Could not load the pantry: ${error.message}`);
  return (data ?? []).map((r) => ({
    id: r.id as string,
    name: r.name as string,
    quantity: String(r.quantity),
    unit: r.unit as string,
    lowThreshold: (r.low_threshold as string | null) ?? null,
    expiryDate: (r.expiry_date as string | null) ?? null,
    location: r.location as string,
    archived: r.archived_at != null,
  }));
}
