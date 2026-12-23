"use server";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  buildGroceryItem,
  findDuplicate,
  quantityLabel,
  type GroceryField,
} from "@/domain/groceries";
import { requireMember } from "@/server/auth";
import { groceryItems } from "@/server/household/queries";
import { createSupabaseServerClient } from "@/server/supabase/server";

export interface AddGroceryState {
  status: "idle" | "error" | "duplicate" | "added";
  errors?: { field: GroceryField; message: string }[];
  /** Set when the item is already on the list: offer to add to it or keep separate (FSD-CART-01-AC2). */
  duplicate?: { id: string; label: string };
  /** Bumped on every success so the form can clear itself. */
  addedAt?: number;
}

const AddInput = z.object({
  name: z.string().max(200),
  quantity: z.string().max(16),
  unit: z.string().max(10),
  category: z.string().max(20),
  note: z.string().max(400),
  private: z.boolean(),
  mergeInto: z.union([z.uuid(), z.literal("")]),
  keepSeparate: z.boolean(),
});

export async function addGrocery(
  _prev: AddGroceryState,
  form: FormData,
): Promise<AddGroceryState> {
  const me = await requireMember();
  const parsed = AddInput.safeParse({
    name: form.get("name") ?? "",
    quantity: form.get("quantity") ?? "",
    unit: form.get("unit") ?? "pcs",
    category: form.get("category") ?? "other",
    note: form.get("note") ?? "",
    private: form.get("private") === "on",
    mergeInto: form.get("mergeInto") ?? "",
    keepSeparate: form.get("keepSeparate") === "1",
  });
  if (!parsed.success)
    return {
      status: "error",
      errors: [
        {
          field: "form",
          message: "This form couldn't be read. Reload and try again.",
        },
      ],
    };
  const result = buildGroceryItem(parsed.data);
  if (!result.ok) return { status: "error", errors: result.errors };

  if (!parsed.data.mergeInto && !parsed.data.keepSeparate) {
    const dup = findDuplicate(result.item, await groceryItems(me.householdId));
    if (dup)
      return {
        status: "duplicate",
        duplicate: {
          id: dup.id,
          label: `${dup.name} (${quantityLabel(dup.quantity, dup.unit)})`,
        },
      };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("add_grocery_item", {
    p_household: me.householdId,
    p_name: result.item.name,
    p_quantity: result.item.quantity,
    p_unit: result.item.unit,
    p_category: result.item.category,
    p_note: result.item.note,
    p_private: result.item.private,
    p_merge_into: parsed.data.mergeInto || null,
  });
  if (error) {
    const message = /can no longer be merged/.test(error.message)
      ? "That item changed meanwhile. Add it again."
      : /could not find the function|schema cache/i.test(error.message)
        ? "Groceries aren't set up in this database yet (migration 0008 hasn't been applied)."
        : "We couldn't add that. Nothing was saved; please try again.";
    return { status: "error", errors: [{ field: "form", message }] };
  }
  // The form stays on the list, so re-render it with the new item (it otherwise appeared only after a reload).
  refresh();
  return { status: "added", addedAt: Date.now() };
}

const MoveInput = z.object({
  itemId: z.uuid(),
  to: z.enum(["needed", "in_cart", "bought", "removed"]),
});

/** One tap on the list. Errors come back as a short code in the URL; the page explains it. */
export async function moveGrocery(form: FormData): Promise<void> {
  await requireMember();
  const parsed = MoveInput.safeParse({
    itemId: form.get("itemId"),
    to: form.get("to"),
  });
  if (!parsed.success) redirect("/household/groceries?error=form");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("move_grocery_item", {
    p_item: parsed.data.itemId,
    p_to: parsed.data.to,
  });
  if (error) {
    const code = /reverse the expense/.test(error.message)
      ? "linked"
      : /7 days/.test(error.message)
        ? "old"
        : "failed";
    redirect(`/household/groceries?error=${code}`);
  }
  redirect(
    `/household/groceries${parsed.data.to === "removed" ? `?removed=${parsed.data.itemId}` : ""}`,
  );
}

/** "Add to pantry" on a bought shared item: tops up the pantry item with the same name and unit, once. */
export async function restockPantry(form: FormData): Promise<void> {
  await requireMember();
  const id = z.uuid().safeParse(form.get("itemId"));
  if (!id.success) redirect("/household/groceries?error=form");
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("restock_pantry_from_grocery", { p_grocery: id.data });
  if (error) redirect(`/household/groceries?error=${/already/.test(error.message) ? "restocked" : "failed"}`);
  if (!data) redirect("/household/groceries?error=nopantry");
  redirect("/household/pantry?restocked=1");
}
