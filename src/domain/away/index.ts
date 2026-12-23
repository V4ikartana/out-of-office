/**
 * "I'm away" (D-089). Pure. A stay away runs from the first meal missed to the first meal back for.
 * There is no reason and no place anywhere in it. The database applies the same rules (migration 0059).
 */
import { MEALS, nextThreeMeals, type Meal } from "@/domain/meals";
import { addDays, formatWeekday, isIsoDate } from "@/lib/dates";

export interface MealPoint {
  date: string;
  meal: Meal;
}
export interface Away {
  id: string;
  userId: string;
  first: MealPoint;
  back: MealPoint;
}

export const MAX_AWAY_DAYS = 90;
const order = (m: Meal) => MEALS.findIndex((x) => x.meal === m);
/** Negative when `a` comes before `b`. */
export const compareMeals = (a: MealPoint, b: MealPoint): number => (a.date === b.date ? order(a.meal) - order(b.meal) : a.date < b.date ? -1 : 1);

/** The next meal that isn't over. */
export const nextMeal = (now: Date): MealPoint => {
  const [m] = nextThreeMeals(now);
  return { date: m.date, meal: m.meal };
};

export const covers = (a: Pick<Away, "first" | "back">, at: MealPoint): boolean => compareMeals(a.first, at) <= 0 && compareMeals(at, a.back) < 0;
export const isOver = (a: Pick<Away, "back">, now: MealPoint): boolean => compareMeals(a.back, now) <= 0;

/** Worth a line on Home: away now, or leaving within three days. */
export const onHome = (a: Away, now: MealPoint): boolean => !isOver(a, now) && a.first.date <= addDays(now.date, 3);

/** "today's lunch", "Monday lunch" within a week, else "Monday, 4 Jan, lunch". */
export function mealPoint(p: MealPoint, today: string): string {
  if (p.date === today) return `today's ${p.meal}`;
  if (p.date === addDays(today, 1)) return `tomorrow's ${p.meal}`;
  const day = formatWeekday(p.date);
  return p.date > today && p.date < addDays(today, 7) ? `${day.split(",")[0]} ${p.meal}` : `${day}, ${p.meal}`;
}

/** What follows a name or "You": "away until Monday lunch". */
export function awayWords(a: Away, now: MealPoint): string {
  const until = `until ${mealPoint(a.back, now.date)}`;
  return covers(a, now) ? `away ${until}` : `away from ${mealPoint(a.first, now.date)} ${until}`;
}

export type AwayCheck = { ok: true; first: MealPoint; back: MealPoint } | { ok: false; error: string };
const isMeal = (v: string): v is Meal => MEALS.some((m) => m.meal === v);

/** Checks the form. The database checks it all again. */
export function checkAway(raw: { firstDate: string; firstMeal: string; backDate: string; backMeal: string }, now: MealPoint): AwayCheck {
  if (!isIsoDate(raw.firstDate) || !isIsoDate(raw.backDate) || !isMeal(raw.firstMeal) || !isMeal(raw.backMeal)) return { ok: false, error: "Choose both dates and both meals." };
  const first = { date: raw.firstDate, meal: raw.firstMeal }, back = { date: raw.backDate, meal: raw.backMeal };
  if (compareMeals(first, now) < 0) return { ok: false, error: "That first meal is already over. Pick a later one." };
  if (first.date > addDays(now.date, 366)) return { ok: false, error: "That's more than a year ahead." };
  if (compareMeals(back, first) <= 0) return { ok: false, error: "The meal you're back for has to come after the first one you'll miss." };
  if (back.date > addDays(first.date, MAX_AWAY_DAYS)) return { ok: false, error: `That's longer than ${MAX_AWAY_DAYS} days. Add it in two parts.` };
  return { ok: true, first, back };
}
