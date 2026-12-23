"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { buildPantryItem } from "@/domain/pantry";
import { istToday } from "@/lib/dates";
import { flags } from "@/lib/flags";
import { requireMember } from "@/server/auth";
import { createSupabaseServerClient } from "@/server/supabase/server";

const s = (form: FormData, k: string) => String(form.get(k) ?? "").slice(0, 100);
const Id = z.uuid();

export async function savePantryItem(form: FormData): Promise<void> {
  const me = await requireMember();
  if (!flags.pantry()) redirect("/household");
  const itemId = s(form, "itemId");
  const built = buildPantryItem(
    { name: s(form, "name"), quantity: s(form, "quantity"), unit: s(form, "unit"), lowThreshold: s(form, "lowThreshold"), expiryDate: s(form, "expiryDate"), location: s(form, "location") },
    istToday(new Date()),
  );
  if (!built.ok) redirect(`/household/pantry?error=${built.field}`);
  if (itemId && !Id.safeParse(itemId).success) redirect("/household/pantry?error=failed");
  const i = (built as Extract<typeof built, { ok: true }>).item;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("save_pantry_item", {
    p_household: me.householdId,
    p_item: itemId || null,
    p_name: i.name,
    p_quantity: i.quantity,
    p_unit: i.unit,
    p_low_threshold: i.lowThreshold,
    p_expiry: i.expiryDate,
    p_location: i.location,
  });
  if (error) redirect(`/household/pantry?error=${/already/.test(error.message) ? "duplicate" : "failed"}`);
  redirect("/household/pantry?saved=1");
}

const Step = z.object({ itemId: z.uuid(), op: z.enum(["plus", "minus", "archive", "restore", "groceries"]) });

export async function pantryStep(form: FormData): Promise<void> {
  await requireMember();
  const p = Step.safeParse({ itemId: form.get("itemId"), op: form.get("op") });
  if (!p.success) redirect("/household/pantry?error=failed");
  const { itemId, op } = p.data;
  const supabase = await createSupabaseServerClient();
  const { error } =
    op === "plus" || op === "minus"
      ? await supabase.rpc("adjust_pantry_quantity", { p_item: itemId, p_delta: op === "plus" ? 1 : -1 })
      : op === "groceries"
        ? await supabase.rpc("add_pantry_to_groceries", { p_item: itemId, p_quantity: 1 })
        : await supabase.rpc("set_pantry_archived", { p_item: itemId, p_archived: op === "archive" });
  if (error) redirect(`/household/pantry?error=${/already/.test(error.message) ? "duplicate" : "failed"}`);
  redirect(op === "groceries" ? "/household/pantry?listed=1" : "/household/pantry");
}
