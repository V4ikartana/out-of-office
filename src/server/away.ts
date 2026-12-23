import "server-only";
import { cache } from "react";
import { isOver, nextMeal, type Away } from "@/domain/away";
import type { Meal } from "@/domain/meals";
import { createSupabaseServerClient } from "@/server/supabase/server";

/** Who has said they'll be away, now or later, soonest first (D-089). Every resident sees this. */
export const awayPeriods = cache(async (householdId: string): Promise<Away[]> => {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("away_periods")
    .select("id, user_id, first_date, first_meal, back_date, back_meal")
    .eq("household_id", householdId)
    .order("first_date");
  if (error) throw new Error(`Could not load who's away: ${error.message}`);
  const now = nextMeal(new Date());
  return (data ?? [])
    .map((r) => ({
      id: r.id as string,
      userId: r.user_id as string,
      first: { date: r.first_date as string, meal: r.first_meal as Meal },
      back: { date: r.back_date as string, meal: r.back_meal as Meal },
    }))
    .filter((a) => !isOver(a, now));
});
