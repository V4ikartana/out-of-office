import "server-only";
import { roleLabel } from "@/domain/staff";
import { cache } from "react";
import type { CalendarEvent } from "@/domain/calendar";
import { mealLabel, type Meal, type MealState } from "@/domain/meals";
import { moveInCategoryLabel } from "@/domain/move-in";
import { addDays } from "@/lib/dates";
import { createSupabaseServerClient } from "@/server/supabase/server";

/** Meals and calendar reads. RLS keeps my choices and preferences to me; totals come from meal_counts. */

export interface MealSlotView {
  date: string;
  meal: Meal;
  dish: string | null;
  notesForCook: string | null;
  recipeUrl: string | null;
  recipeText: string | null;
  extraServings: number;
  cancelled: boolean;
  inCount: number;
  lateChanges: number;
  myChoice: MealState | null;
}

export interface FoodPrefs {
  defaultState: MealState;
  /** Owner-only opt-in for cut-off reminders (D-067). */
  mealReminders: boolean;
  diet: string | null;
  allergies: string[];
  dislikes: string[];
  shareWithHousehold: boolean;
  shareWithCookSheet: boolean;
  consented: boolean;
  /** False until I've saved anything: then I'm counted "in" by default and the meals screen asks. */
  saved: boolean;
}

export const myFoodPrefs = cache(
  async (householdId: string, userId: string): Promise<FoodPrefs> => {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("food_preferences")
      .select(
        "default_meal_state, diet, allergies, dislikes, share_with_household, share_with_cook_sheet, consented_at, meal_reminders",
      )
      .eq("household_id", householdId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error)
      throw new Error(`Could not load food preferences: ${error.message}`);
    return {
      mealReminders: (data?.meal_reminders as boolean | undefined) ?? false,
      defaultState: ((data?.default_meal_state as MealState | undefined) ??
        "in") as MealState,
      diet: (data?.diet as string | null) ?? null,
      allergies: (data?.allergies as string[] | undefined) ?? [],
      dislikes: (data?.dislikes as string[] | undefined) ?? [],
      shareWithHousehold:
        (data?.share_with_household as boolean | undefined) ?? false,
      shareWithCookSheet:
        (data?.share_with_cook_sheet as boolean | undefined) ?? false,
      consented: !!data?.consented_at,
      saved: !!data,
    };
  },
);

/** Every slot from `from` to `to` (planned or not), with totals and my own choice. */
export async function mealDays(
  householdId: string,
  userId: string,
  from: string,
  to: string,
): Promise<MealSlotView[]> {
  const supabase = await createSupabaseServerClient();
  const [slots, counts, mine] = await Promise.all([
    supabase
      .from("meal_slots")
      .select(
        "slot_date, meal, dish, notes_for_cook, extra_servings, cancelled_at, recipe_url, recipe_text",
      )
      .eq("household_id", householdId)
      .gte("slot_date", from)
      .lte("slot_date", to),
    supabase.rpc("meal_counts", {
      p_household: householdId,
      p_from: from,
      p_to: to,
    }),
    supabase
      .from("meal_participation")
      .select("slot_date, meal, state")
      .eq("household_id", householdId)
      .eq("user_id", userId)
      .gte("slot_date", from)
      .lte("slot_date", to),
  ]);
  for (const r of [slots, counts, mine])
    if (r.error) throw new Error(`Could not load meals: ${r.error.message}`);
  const key = (d: string, m: string) => `${d}|${m}`;
  const slotBy = new Map(
    (slots.data ?? []).map((s) => [
      key(s.slot_date as string, s.meal as string),
      s,
    ]),
  );
  const mineBy = new Map(
    (mine.data ?? []).map((p) => [
      key(p.slot_date as string, p.meal as string),
      p.state as MealState,
    ]),
  );
  return (
    (counts.data ?? []) as {
      slot_date: string;
      meal: Meal;
      in_count: number;
      late_changes: number;
    }[]
  ).map((c) => {
    const s = slotBy.get(key(c.slot_date, c.meal));
    return {
      date: c.slot_date,
      meal: c.meal,
      dish: (s?.dish as string | null) ?? null,
      notesForCook: (s?.notes_for_cook as string | null) ?? null,
      recipeUrl: (s?.recipe_url as string | null) ?? null,
      recipeText: (s?.recipe_text as string | null) ?? null,
      extraServings: (s?.extra_servings as number | undefined) ?? 0,
      cancelled: !!s?.cancelled_at,
      inCount: c.in_count,
      lateChanges: c.late_changes,
      myChoice: mineBy.get(key(c.slot_date, c.meal)) ?? null,
    };
  });
}

export interface SharedFoodNote {
  userId: string | null;
  diet: string | null;
  allergies: string[];
  onCookSheet: boolean;
}

export const sharedFoodNotes = cache(
  async (householdId: string): Promise<SharedFoodNote[]> => {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("shared_food_notes", {
      p_household: householdId,
    });
    if (error) throw new Error(`Could not load shared notes: ${error.message}`);
    return (
      (data ?? []) as {
        user_id: string | null;
        diet: string | null;
        allergies: string[];
        on_cook_sheet: boolean;
      }[]
    ).map((r) => ({
      userId: r.user_id,
      diet: r.diet,
      allergies: r.allergies ?? [],
      onCookSheet: r.on_cook_sheet,
    }));
  },
);

export interface SocialEventRow {
  id: string;
  title: string;
  allDay: boolean;
  startsAt: string;
  endsAt: string | null;
  location: string | null;
  description: string | null;
}

/**
 * Every shared calendar event between two IST dates, derived from the records themselves
 * (FSD-CAL-01-AC1): social events, rent due dates, open decision deadlines, move-in due dates,
 * and planned meals when asked for.
 */
export async function calendarEvents(
  householdId: string,
  range: { from: string; to: string },
  opts: { meals: boolean },
): Promise<{ events: CalendarEvent[]; social: SocialEventRow[] }> {
  const supabase = await createSupabaseServerClient();
  const fromTs = new Date(`${range.from}T00:00:00+05:30`).toISOString();
  const toTs = new Date(`${addDays(range.to, 1)}T00:00:00+05:30`).toISOString();
  const [social, rent, proposals, tasks, guests, absences] = await Promise.all([
    supabase
      .from("calendar_events")
      .select(
        "id, title, all_day, starts_at, ends_at, location_note, description",
      )
      .eq("household_id", householdId)
      .is("cancelled_at", null)
      .gte("starts_at", fromTs)
      .lt("starts_at", toTs)
      .order("starts_at"),
    supabase
      .from("rent_charges")
      .select("id, month, due_date")
      .eq("household_id", householdId)
      .gte("due_date", range.from)
      .lte("due_date", range.to),
    supabase
      .from("proposals")
      .select("id, title, expires_at")
      .eq("household_id", householdId)
      .eq("status", "open")
      .gte("expires_at", fromTs)
      .lt("expires_at", toTs),
    supabase
      .from("move_in_tasks")
      .select("id, title, category, due_date")
      .eq("household_id", householdId)
      .not("status", "in", "(done,cancelled)")
      .gte("due_date", range.from)
      .lte("due_date", range.to),
    // Cancelled notices stay as the same event, marked cancelled (FSD-GUEST-01-AC2).
    supabase
      .from("guest_notices")
      .select("id, arrival_at, departure_at, guest_count, status")
      .eq("household_id", householdId)
      .gte("arrival_at", fromTs)
      .lt("arrival_at", toTs),
    // Staff absences: role only, never the reason (FSD §6.5).
    supabase
      .from("service_absences")
      .select("id, provider_id, date_from, date_to, service_providers(role)")
      .eq("household_id", householdId)
      .eq("status", "reported")
      .lte("date_from", range.to)
      .gte("date_to", range.from),
  ]);
  for (const r of [social, rent, proposals, tasks, guests, absences])
    if (r.error)
      throw new Error(`Could not load the calendar: ${r.error.message}`);

  const socialRows: SocialEventRow[] = (social.data ?? []).map((e) => ({
    id: e.id as string,
    title: e.title as string,
    allDay: e.all_day as boolean,
    startsAt: e.starts_at as string,
    endsAt: (e.ends_at as string | null) ?? null,
    location: (e.location_note as string | null) ?? null,
    description: (e.description as string | null) ?? null,
  }));
  const events: CalendarEvent[] = [
    ...socialRows.map((e) => ({
      uid: `social:${e.id}`,
      source: "social" as const,
      title: e.title,
      allDay: e.allDay,
      // All-day events are stored as midnight IST; show them on that IST date.
      start: e.allDay
        ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
            new Date(e.startsAt),
          )
        : e.startsAt,
      end: e.endsAt,
      location: e.location,
      description: e.description,
      href: `/household/calendar?edit=${e.id}`,
    })),
    // Guest descriptions never go on the calendar or into exports.
    ...(guests.data ?? []).map((g) => ({
      uid: `guest:${g.id as string}`,
      source: "guest" as const,
      title: `Guest notice: ${(g.guest_count as number) === 1 ? "1 guest" : `${g.guest_count as number} guests`}`,
      allDay: false,
      start: g.arrival_at as string,
      end: (g.departure_at as string | null) ?? null,
      location: null,
      description: null,
      href: `/household/guests/${g.id as string}`,
      cancelled: g.status === "cancelled",
    })),
    ...(absences.data ?? []).map((a) => ({
      uid: `staff-absence:${a.id as string}`,
      source: "staff" as const,
      title: `${roleLabel(((a.service_providers as unknown as { role: string } | null)?.role ?? "other"))} unavailable`,
      allDay: true,
      start: a.date_from as string,
      end: a.date_to === a.date_from ? null : (a.date_to as string),
      location: null,
      description: null,
      href: `/household/staff/${a.provider_id as string}`,
    })),
    ...(rent.data ?? []).map((c) => ({
      uid: `rent:${c.id as string}`,
      source: "rent" as const,
      title: "Rent due",
      allDay: true,
      start: c.due_date as string,
      end: null,
      location: null,
      description: null,
      href: `/finance/rent/charges/${String(c.month).slice(0, 7)}`,
    })),
    ...(proposals.data ?? []).map((p) => ({
      uid: `proposal:${p.id as string}`,
      source: "proposal" as const,
      title: `Decision closes: ${p.title as string}`,
      allDay: false,
      start: p.expires_at as string,
      end: null,
      location: null,
      description: null,
      href: null,
    })),
    ...(tasks.data ?? []).map((t) => ({
      uid: `move_in:${t.id as string}`,
      source: "move_in" as const,
      title: `${t.title as string}`,
      allDay: true,
      start: t.due_date as string,
      end: null,
      location: null,
      description: moveInCategoryLabel(t.category as string),
      href: "/household/move-in",
    })),
  ];

  if (opts.meals) {
    // Optional meal layer: planned dishes only.
    const { data, error } = await supabase
      .from("meal_slots")
      .select("id, slot_date, meal, dish")
      .eq("household_id", householdId)
      .is("cancelled_at", null)
      .not("dish", "is", null)
      .gte("slot_date", range.from)
      .lte("slot_date", range.to);
    if (error) throw new Error(`Could not load meals: ${error.message}`);
    for (const s of data ?? []) {
      events.push({
        uid: `meal:${s.id as string}`,
        source: "meal",
        title: `${mealLabel(s.meal as string)}: ${s.dish as string}`,
        allDay: true,
        start: s.slot_date as string,
        end: null,
        location: null,
        description: null,
        href: `/household/meals?week=${s.slot_date as string}`,
      });
    }
  }
  return { events, social: socialRows };
}

export interface Leftover {
  id: string;
  dish: string;
  portions: number;
  cookedOn: string;
  meal: Meal | null;
  useBy: string;
  note: string | null;
}

/** Leftovers nobody has finished yet (D-076). Who added or took them isn't shown. */
export const householdLeftovers = cache(async (householdId: string): Promise<Leftover[]> => {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("meal_leftovers")
    .select("id, dish, portions, cooked_on, meal, use_by, note")
    .eq("household_id", householdId)
    .is("gone_at", null)
    .order("use_by")
    .order("created_at")
    .limit(50);
  if (error) throw new Error(`Could not load leftovers: ${error.message}`);
  return (data ?? []).map((r) => ({
    id: r.id as string,
    dish: r.dish as string,
    portions: r.portions as number,
    cookedOn: r.cooked_on as string,
    meal: (r.meal as Meal | null) ?? null,
    useBy: r.use_by as string,
    note: (r.note as string | null) ?? null,
  }));
});
