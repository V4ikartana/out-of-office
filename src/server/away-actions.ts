"use server";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { checkAway, nextMeal } from "@/domain/away";
import { requireMember } from "@/server/auth";
import { createSupabaseServerClient } from "@/server/supabase/server";

/** What went wrong, in words, or null. The database checks everything again (migration 0059). */
type Said = string | null;

function why(message: string): string {
  if (/overlaps/.test(message)) return "You've already said you're away for part of that. Change that one instead.";
  if (/plenty/.test(message)) return "That's 10 already. Cancel one first.";
  if (/too long/.test(message)) return "That's longer than 90 days. Add it in two parts.";
  if (/back comes after away/.test(message)) return "The meal you're back for has to come after the first one you'll miss.";
  if (/out of range/.test(message)) return "That meal is already over, or more than a year ahead.";
  if (/already back|not found/.test(message)) return "That one is already over.";
  return "That didn't work. Nothing changed; please try again.";
}
const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

export async function addAway(_: Said, form: FormData): Promise<Said> {
  const me = await requireMember();
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return "This form couldn't be read. Reload and try again.";
  const c = checkAway(
    { firstDate: text(form, "firstDate"), firstMeal: text(form, "firstMeal"), backDate: text(form, "backDate"), backMeal: text(form, "backMeal") },
    nextMeal(new Date()),
  );
  if (!c.ok) return c.error;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("add_away", {
    p_household: me.householdId,
    p_id: id.data,
    p_first: c.first.date,
    p_first_meal: c.first.meal,
    p_back: c.back.date,
    p_back_meal: c.back.meal,
  });
  if (error) return why(error.message);
  refresh();
  redirect("/household/away?saved=added");
}

/** "I'm back", "Cancel", or a new return. No date means from the next meal. */
export async function changeBack(_: Said, form: FormData): Promise<Said> {
  await requireMember();
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return "This form couldn't be read. Reload and try again.";
  const pick = z.object({ date: z.iso.date(), meal: z.enum(["breakfast", "lunch", "dinner"]) }).safeParse({ date: text(form, "backDate"), meal: text(form, "backMeal") });
  const now = form.get("now") === "1";
  if (!now && !pick.success) return "Choose the date and the meal.";
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("change_away_back", { p_id: id.data, p_back: now ? null : pick.data!.date, p_back_meal: now ? null : pick.data!.meal });
  if (error) return why(error.message);
  refresh();
  return null;
}
