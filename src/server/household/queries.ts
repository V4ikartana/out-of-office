import "server-only";
import { cache } from "react";
import type { GroceryStatus } from "@/domain/groceries";
import type { TaskStatus } from "@/domain/move-in";
import { createSupabaseServerClient } from "@/server/supabase/server";

/** Household operations reads. RLS decides visibility (private grocery items: owner only). */

export interface GroceryRow {
  id: string;
  name: string;
  /** numeric(10,3) as text, never parsed into a float. */
  quantity: string;
  unit: string;
  category: string;
  note: string | null;
  private: boolean;
  status: GroceryStatus;
  purchaserId: string | null;
  boughtAt: string | null;
  removedAt: string | null;
  expenseId: string | null;
  /** Already added to the pantry (migration 0022). */
  pantryRestocked: boolean;
  createdBy: string;
  createdAt: string;
}

export const groceryItems = cache(
  async (householdId: string): Promise<GroceryRow[]> => {
    const supabase = await createSupabaseServerClient();
    const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
    // Needed and in-cart items always; bought and removed ones from the last 7 days.
    const { data, error } = await supabase
      .from("grocery_items")
      .select(
        "id, name, quantity::text, unit, category, note, is_private, status, purchaser_id, bought_at, removed_at, expense_id, pantry_restocked_at, created_by, created_at",
      )
      .eq("household_id", householdId)
      .or(
        `status.in.(needed,in_cart),bought_at.gte.${since},removed_at.gte.${since}`,
      )
      .order("created_at", { ascending: true })
      .limit(500);
    if (error) throw new Error(`Could not load groceries: ${error.message}`);
    return (data ?? []).map((r) => ({
      id: r.id as string,
      name: r.name as string,
      quantity: String(r.quantity),
      unit: r.unit as string,
      category: r.category as string,
      note: (r.note as string | null) ?? null,
      private: r.is_private as boolean,
      status: r.status as GroceryStatus,
      purchaserId: (r.purchaser_id as string | null) ?? null,
      boughtAt: (r.bought_at as string | null) ?? null,
      removedAt: (r.removed_at as string | null) ?? null,
      expenseId: (r.expense_id as string | null) ?? null,
    pantryRestocked: r.pantry_restocked_at != null,
      createdBy: r.created_by as string,
      createdAt: r.created_at as string,
    }));
  },
);

/** Specific items by id (for the expense prefill), whatever their age. */
export async function groceryItemsById(
  householdId: string,
  ids: string[],
): Promise<GroceryRow[]> {
  if (ids.length === 0) return [];
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("grocery_items")
    .select(
      "id, name, quantity::text, unit, category, note, is_private, status, purchaser_id, bought_at, removed_at, expense_id, pantry_restocked_at, created_by, created_at",
    )
    .eq("household_id", householdId)
    .in("id", ids);
  if (error) throw new Error(`Could not load groceries: ${error.message}`);
  return (data ?? []).map((r) => ({
    id: r.id as string,
    name: r.name as string,
    quantity: String(r.quantity),
    unit: r.unit as string,
    category: r.category as string,
    note: (r.note as string | null) ?? null,
    private: r.is_private as boolean,
    status: r.status as GroceryStatus,
    purchaserId: (r.purchaser_id as string | null) ?? null,
    boughtAt: (r.bought_at as string | null) ?? null,
    removedAt: (r.removed_at as string | null) ?? null,
    expenseId: (r.expense_id as string | null) ?? null,
    pantryRestocked: r.pantry_restocked_at != null,
    createdBy: r.created_by as string,
    createdAt: r.created_at as string,
  }));
}

export interface MoveInTask {
  id: string;
  title: string;
  category: string;
  ownerId: string | null;
  dueDate: string | null;
  status: TaskStatus;
  notes: string | null;
  fromTemplate: boolean;
  createdAt: string;
}

/** Creates the starter list once for households that were active before it existed, then reads tasks. */
export async function moveInTasks(householdId: string): Promise<MoveInTask[]> {
  const supabase = await createSupabaseServerClient();
  const seed = await supabase.rpc("ensure_move_in_checklist", {
    p_household: householdId,
  });
  if (seed.error)
    throw new Error(`Could not prepare the checklist: ${seed.error.message}`);
  const { data, error } = await supabase
    .from("move_in_tasks")
    .select(
      "id, title, category, owner_id, due_date, status, notes, from_template, created_at",
    )
    .eq("household_id", householdId)
    .order("created_at", { ascending: true })
    .limit(500);
  if (error) throw new Error(`Could not load the checklist: ${error.message}`);
  return (data ?? []).map((r) => ({
    id: r.id as string,
    title: r.title as string,
    category: r.category as string,
    ownerId: (r.owner_id as string | null) ?? null,
    dueDate: (r.due_date as string | null) ?? null,
    status: r.status as TaskStatus,
    notes: (r.notes as string | null) ?? null,
    fromTemplate: r.from_template as boolean,
    createdAt: r.created_at as string,
  }));
}
