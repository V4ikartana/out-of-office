"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  buildFoodPrefs,
  buildLeftover,
  buildSlot,
  weekStart,
  type FoodField,
} from "@/domain/meals";
import { istToday } from "@/lib/dates";
import { istInstant } from "@/domain/polls";
import { requireMember } from "@/server/auth";
import { createSupabaseServerClient } from "@/server/supabase/server";

const Meal = z.enum(["breakfast", "lunch", "dinner"]);
const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const ParticipationInput = z.object({
  date: IsoDate,
  meal: Meal,
  state: z.enum(["in", "out"]),
});

/** In or out for one meal: yourself only, no reason (FSD-MEAL-01-AC2). */
export async function setParticipation(form: FormData): Promise<void> {
  const me = await requireMember();
  const parsed = ParticipationInput.safeParse({
    date: form.get("date"),
    meal: form.get("meal"),
    state: form.get("state"),
  });
  if (!parsed.success) redirect("/household/meals?error=form");
  const week = weekStart(parsed.data.date);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("set_meal_participation", {
    p_household: me.householdId,
    p_date: parsed.data.date,
    p_meal: parsed.data.meal,
    p_state: parsed.data.state,
  });
  if (error)
    redirect(
      `/household/meals?week=${week}&error=${/from today/.test(error.message) ? "past" : "failed"}`,
    );
  redirect(`/household/meals?week=${week}${data === true ? "&late=1" : ""}`);
}

const SlotForm = z.object({
  date: z.string().max(10),
  meal: z.string().max(12),
  dish: z.string().max(400),
  notesForCook: z.string().max(1000),
  extraServings: z.string().max(4),
});

export async function saveSlot(form: FormData): Promise<void> {
  const me = await requireMember();
  const raw = SlotForm.safeParse({
    date: form.get("date") ?? "",
    meal: form.get("meal") ?? "",
    dish: form.get("dish") ?? "",
    notesForCook: form.get("notesForCook") ?? "",
    extraServings: form.get("extraServings") ?? "",
  });
  if (!raw.success) redirect("/household/meals/plan?error=form");
  const result = buildSlot(raw.data, { today: istToday(new Date()) });
  const back = `/household/meals/plan?week=${/^\d{4}-\d{2}-\d{2}$/.test(raw.data.date) ? weekStart(raw.data.date) : ""}`;
  // Fixed codes only in the URL; the page owns the wording.
  if (!result.ok)
    redirect(`${back}&error=${result.errors[0]?.field ?? "form"}`);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("save_meal_slot", {
    p_household: me.householdId,
    p_date: result.slot.date,
    p_meal: result.slot.meal,
    p_dish: result.slot.dish,
    p_notes: result.slot.notesForCook,
    p_extra: result.slot.extraServings,
  });
  if (error) redirect(`${back}&error=failed`);
  redirect(`${back}&saved=${result.slot.date}-${result.slot.meal}`);
}

const CancelInput = z.object({
  date: IsoDate,
  meal: Meal,
  cancel: z.enum(["1", "0"]),
});

export async function cancelSlot(form: FormData): Promise<void> {
  const me = await requireMember();
  const parsed = CancelInput.safeParse({
    date: form.get("date"),
    meal: form.get("meal"),
    cancel: form.get("cancel"),
  });
  if (!parsed.success) redirect("/household/meals/plan?error=form");
  const back = `/household/meals/plan?week=${weekStart(parsed.data.date)}`;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("cancel_meal_slot", {
    p_household: me.householdId,
    p_date: parsed.data.date,
    p_meal: parsed.data.meal,
    p_cancel: parsed.data.cancel === "1",
  });
  if (error) redirect(`${back}&error=failed`);
  redirect(back);
}

// ── My food preferences (owner-private) ─────────────────────────────────────

export async function setMealDefault(form: FormData): Promise<void> {
  const me = await requireMember();
  const state = z.enum(["in", "out"]).safeParse(form.get("state"));
  if (!state.success) redirect("/profile/food?error=form");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_meal_default", {
    p_household: me.householdId,
    p_state: state.data,
  });
  if (error) redirect("/profile/food?error=failed");
  const back = form.get("back");
  redirect(
    back === "meals" ? "/household/meals" : "/profile/food?saved=default",
  );
}

export interface FoodState {
  status: "idle" | "error";
  errors?: { field: FoodField; message: string }[];
}

export async function saveFoodPrefs(
  _prev: FoodState,
  form: FormData,
): Promise<FoodState> {
  const me = await requireMember();
  const text = (k: string, max: number) =>
    String(form.get(k) ?? "").slice(0, max);
  const result = buildFoodPrefs({
    diet: text("diet", 20),
    allergies: text("allergies", 1200),
    dislikes: text("dislikes", 1200),
    shareWithHousehold: form.get("shareWithHousehold") === "on",
    shareWithCookSheet: form.get("shareWithCookSheet") === "on",
    consent: form.get("consent") === "on",
    alreadyConsented: form.get("alreadyConsented") === "1",
  });
  if (!result.ok) return { status: "error", errors: result.errors };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("save_food_preferences", {
    p_household: me.householdId,
    p_diet: result.prefs.diet,
    p_allergies: result.prefs.allergies,
    p_dislikes: result.prefs.dislikes,
    p_share_household: result.prefs.shareWithHousehold,
    p_share_cook: result.prefs.shareWithCookSheet,
    p_consent: form.get("consent") === "on",
  });
  if (error) {
    const message = /consent/.test(error.message)
      ? "Tick the box to confirm you're happy for the app to store this."
      : "We couldn't save that. Nothing changed; please try again.";
    return { status: "error", errors: [{ field: "form", message }] };
  }
  redirect("/profile/food?saved=prefs");
}

export async function clearFoodPrefs(): Promise<void> {
  const me = await requireMember();
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("clear_food_preferences", {
    p_household: me.householdId,
  });
  if (error) redirect("/profile/food?error=failed");
  redirect("/profile/food?saved=cleared");
}

const SlotKey = z.object({ date: IsoDate, meal: Meal });
const str = (form: FormData, key: string, max: number) => String(form.get(key) ?? "").slice(0, max);
const planBack = (date: string) => `/household/meals/plan?week=${weekStart(date)}`;

/** Recipe link (https only) and/or text for a planned dish (FSD §6.1 P1). Blank clears it. */
export async function saveRecipe(form: FormData): Promise<void> {
  const me = await requireMember();
  const key = SlotKey.safeParse({ date: form.get("date"), meal: form.get("meal") });
  if (!key.success) redirect("/household/meals/plan?error=form");
  const back = planBack(key.data.date);
  const url = str(form, "recipeUrl", 600).trim();
  const text = str(form, "recipeText", 4200).trim();
  if (url && !/^https:\/\/\S+$/.test(url)) redirect(`${back}&error=recipeUrl`);
  if (url.length > 500 || text.length > 4000) redirect(`${back}&error=recipeText`);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("save_meal_recipe", {
    p_household: me.householdId,
    p_date: key.data.date,
    p_meal: key.data.meal,
    p_url: url || null,
    p_text: text || null,
  });
  if (error) redirect(`${back}&error=${/plan the dish/.test(error.message) ? "nodish" : "failed"}`);
  redirect(`${back}&saved=${key.data.date}-${key.data.meal}`);
}

/** A non-binding poll between dishes for one meal (uses the poll engine, §6.10). */
export async function startMealPoll(form: FormData): Promise<void> {
  const me = await requireMember();
  const key = SlotKey.safeParse({ date: form.get("date"), meal: form.get("meal") });
  if (!key.success) redirect("/household/meals/plan?error=form");
  const back = planBack(key.data.date);
  const dishes = str(form, "dishes", 1000)
    .split("\n")
    .map((d) => d.trim())
    .filter(Boolean);
  const deadline = istInstant(str(form, "closesDate", 10), str(form, "closesTime", 5));
  if (!deadline) redirect(`${back}&error=pollWhen`);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_meal_poll", {
    p_household: me.householdId,
    p_date: key.data.date,
    p_meal: key.data.meal,
    p_dishes: dishes,
    p_deadline: deadline,
  });
  if (error)
    redirect(
      `${back}&error=${/deadline|end of that day/.test(error.message) ? "pollWhen" : /option/.test(error.message) ? "pollDishes" : "failed"}`,
    );
  redirect(`/household/polls/${data as string}`);
}

/** Ingredients the resident ticked in the preview go on the shared list as "needed". */
export async function addIngredients(form: FormData): Promise<void> {
  const me = await requireMember();
  const key = SlotKey.safeParse({ date: form.get("date"), meal: form.get("meal") });
  if (!key.success) redirect("/household/meals/plan?error=form");
  const names = form
    .getAll("item")
    .map((v) => String(v).trim().slice(0, 60))
    .filter(Boolean)
    .slice(0, 30);
  const here = `/household/meals/ingredients?date=${key.data.date}&meal=${key.data.meal}`;
  if (!names.length) redirect(`${here}&error=none`);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("add_grocery_items", {
    p_household: me.householdId,
    p_names: names,
    p_note: str(form, "note", 120) || null,
  });
  if (error) redirect(`${here}&error=failed`);
  redirect(`/household/groceries?added=${Number(data)}`);
}

/** Owner-only opt-in for meal cut-off reminders (D-067). */
export async function setMealReminders(form: FormData): Promise<void> {
  const me = await requireMember();
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_meal_reminders", { p_household: me.householdId, p_on: form.get("on") === "1" });
  if (error) redirect("/profile/food?error=failed");
  redirect("/profile/food?saved=reminders");
}

/** "Share this week's menu": tells the others once per week (D-067). */
export async function publishWeek(form: FormData): Promise<void> {
  const me = await requireMember();
  const monday = IsoDate.safeParse(form.get("week"));
  if (!monday.success) redirect("/household/meals/plan?error=form");
  const back = `/household/meals/plan?week=${monday.data}`;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("publish_meal_week", { p_household: me.householdId, p_monday: monday.data });
  if (error) redirect(`${back}&error=${/plan at least one/.test(error.message) ? "nomenu" : "failed"}`);
  redirect(`${back}&shared=1`);
}

const LeftoverForm = z.object({
  dish: z.string().max(200),
  portions: z.string().max(4),
  cookedOn: z.string().max(10),
  meal: z.string().max(12),
  useBy: z.string().max(10),
  note: z.string().max(400),
});

/** Log leftovers (D-076). Anyone can; nobody is notified. */
export async function addLeftover(form: FormData): Promise<void> {
  const me = await requireMember();
  const raw = LeftoverForm.safeParse({
    dish: form.get("dish") ?? "",
    portions: form.get("portions") ?? "",
    cookedOn: form.get("cookedOn") ?? "",
    meal: form.get("meal") ?? "",
    useBy: form.get("useBy") ?? "",
    note: form.get("note") ?? "",
  });
  if (!raw.success) redirect("/household/meals?leftover=form#leftovers");
  const result = buildLeftover(raw.data, { today: istToday(new Date()) });
  if (!result.ok) redirect(`/household/meals?leftover=${result.field}#leftovers`);
  const l = result.leftover;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("add_leftover", {
    p_household: me.householdId,
    p_dish: l.dish,
    p_portions: l.portions,
    p_cooked_on: l.cookedOn,
    p_meal: l.meal,
    p_use_by: l.useBy,
    p_note: l.note,
  });
  if (error) redirect("/household/meals?leftover=failed#leftovers");
  redirect("/household/meals?leftover=added#leftovers");
}

const LeftoverMove = z.object({ id: z.uuid(), take: z.enum(["one", "all"]) });

/** "I had a portion" or "All gone". Who took it isn't recorded. */
export async function updateLeftover(form: FormData): Promise<void> {
  await requireMember();
  const parsed = LeftoverMove.safeParse({ id: form.get("id"), take: form.get("take") });
  if (!parsed.success) redirect("/household/meals?leftover=form#leftovers");
  const supabase = await createSupabaseServerClient();
  const { error } =
    parsed.data.take === "one"
      ? await supabase.rpc("take_leftover", { p_id: parsed.data.id, p_portions: 1 })
      : await supabase.rpc("clear_leftover", { p_id: parsed.data.id });
  if (error) redirect("/household/meals?leftover=failed#leftovers");
  redirect("/household/meals#leftovers");
}
