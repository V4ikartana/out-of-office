/**
 * Meals (FSD §6.1, BR-MEAL-01). Pure. Opting in or out never asks for a reason (FSD-MEAL-01-AC2),
 * and nobody sees who else is in or out: the household sees totals only (D-025).
 */
import { CARD_NUMBER_MESSAGE, containsCardNumber } from "@/lib/sensitive";
import { addDays, formatWeekday, isIsoDate, istToday } from "@/lib/dates";
import { groceryKey } from "@/domain/groceries";

export const MEALS = [
  { meal: "breakfast", label: "Breakfast" },
  { meal: "lunch", label: "Lunch" },
  { meal: "dinner", label: "Dinner" },
] as const;
export type Meal = (typeof MEALS)[number]["meal"];
export type MealState = "in" | "out";

export function mealLabel(meal: string): string {
  return MEALS.find((m) => m.meal === meal)?.label ?? meal;
}

/**
 * Default cut-offs in IST until residents agree their own (OD-14 open): breakfast the evening
 * before at 21:00, lunch at 09:00, dinner at 15:00 the same day. The database uses the same rule.
 */
export const CUTOFFS: Record<Meal, { dayOffset: number; time: string }> = {
  breakfast: { dayOffset: -1, time: "21:00" },
  lunch: { dayOffset: 0, time: "09:00" },
  dinner: { dayOffset: 0, time: "15:00" },
};

/** Cut-off instant (UTC ISO string) for a meal on an IST date. IST has no daylight saving: +05:30. */
export function mealCutoff(date: string, meal: Meal): string {
  const c = CUTOFFS[meal];
  return new Date(
    `${addDays(date, c.dayOffset)}T${c.time}:00+05:30`,
  ).toISOString();
}

export function isPastCutoff(date: string, meal: Meal, now: Date): boolean {
  return now.getTime() >= new Date(mealCutoff(date, meal)).getTime();
}

/** When each meal is over (IST), so it stops being "next". Only for display: opting in and out uses the cut-offs. */
const OVER: Record<Meal, string> = { breakfast: "11:00", lunch: "16:00", dinner: "23:00" };

/** The next three meals from now. In the morning that's all of today; later it runs on into tomorrow. */
export function nextThreeMeals(now: Date): { date: string; meal: Meal; label: string; day: "Today" | "Tomorrow" }[] {
  const today = istToday(now);
  return (["Today", "Tomorrow"] as const)
    .flatMap((day, i) => MEALS.map((m) => ({ ...m, date: addDays(today, i), day })))
    .filter((m) => now.getTime() < new Date(`${m.date}T${OVER[m.meal]}:00+05:30`).getTime())
    .slice(0, 3);
}

/** Monday of the IST week containing `date`. */
export function weekStart(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return addDays(date, -((dow + 6) % 7));
}

export function weekDates(monday: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** My state for a slot: what I chose for it, else my default. */
export function effectiveState(
  choice: MealState | null | undefined,
  myDefault: MealState,
): MealState {
  return choice ?? myDefault;
}

/** Cook-sheet servings = residents in + extra servings (FSD-MEAL-01-AC1). Cancelled slots serve 0. */
export function servings(slot: {
  inCount: number;
  extraServings: number;
  cancelled?: boolean;
}): number {
  return slot.cancelled ? 0 : slot.inCount + slot.extraServings;
}

export interface SlotInput {
  date: string;
  meal: string;
  dish: string;
  notesForCook: string;
  extraServings: string;
}
export type SlotField =
  "date" | "meal" | "dish" | "notesForCook" | "extraServings" | "form";
export type SlotResult =
  | {
      ok: true;
      slot: {
        date: string;
        meal: Meal;
        dish: string | null;
        notesForCook: string | null;
        extraServings: number;
      };
    }
  | { ok: false; errors: { field: SlotField; message: string }[] };

/** Planning is allowed from today up to 8 weeks ahead. */
export function buildSlot(
  input: SlotInput,
  ctx: { today: string },
): SlotResult {
  const errors: { field: SlotField; message: string }[] = [];
  if (!isIsoDate(input.date))
    errors.push({ field: "date", message: "Choose a day." });
  else if (input.date < ctx.today)
    errors.push({ field: "date", message: "That day has passed." });
  else if (input.date > addDays(ctx.today, 56))
    errors.push({ field: "date", message: "Plan up to 8 weeks ahead." });
  const meal = MEALS.find((m) => m.meal === input.meal)?.meal ?? null;
  if (!meal) errors.push({ field: "meal", message: "Choose a meal." });
  const dish = input.dish.trim().replace(/\s+/g, " ");
  if (dish.length > 120)
    errors.push({
      field: "dish",
      message: "Keep the dish under 120 characters.",
    });
  const notes = input.notesForCook.trim();
  if (notes.length > 500)
    errors.push({
      field: "notesForCook",
      message: "Keep notes for the cook under 500 characters.",
    });
  const extraText = input.extraServings.trim() || "0";
  const extra = /^\d{1,2}$/.test(extraText) ? Number(extraText) : NaN;
  if (!(extra >= 0 && extra <= 20))
    errors.push({
      field: "extraServings",
      message: "Extra servings is a whole number from 0 to 20.",
    });
  for (const [field, text] of [
    ["dish", dish],
    ["notesForCook", notes],
  ] as const) {
    if (containsCardNumber(text))
      errors.push({ field, message: CARD_NUMBER_MESSAGE });
  }
  if (errors.length || !meal) return { ok: false, errors };
  return {
    ok: true,
    slot: {
      date: input.date,
      meal,
      dish: dish || null,
      notesForCook: notes || null,
      extraServings: extra,
    },
  };
}

// ── Food preferences (owner-private, FSD-MEAL-01-AC3) ───────────────────────
export const DIETS = [
  { diet: "vegetarian", label: "Vegetarian" },
  { diet: "eggetarian", label: "Eggetarian" },
  { diet: "non_vegetarian", label: "Non-vegetarian" },
  { diet: "vegan", label: "Vegan" },
  { diet: "jain", label: "Jain" },
  { diet: "other", label: "Other" },
] as const;
export type Diet = (typeof DIETS)[number]["diet"];

export function dietLabel(diet: string | null): string {
  return DIETS.find((d) => d.diet === diet)?.label ?? "Not given";
}

/** "peanuts, Shellfish ,, peanuts" → ["peanuts", "shellfish"]: trimmed, lower-case, unique, in order. */
export function parseTags(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(",")) {
    const t = raw.trim().replace(/\s+/g, " ").toLowerCase();
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

export interface FoodPrefsInput {
  diet: string;
  allergies: string;
  dislikes: string;
  shareWithHousehold: boolean;
  shareWithCookSheet: boolean;
  consent: boolean;
  alreadyConsented: boolean;
}
export type FoodField = "diet" | "allergies" | "dislikes" | "consent" | "form";
export type FoodResult =
  | {
      ok: true;
      prefs: {
        diet: Diet | null;
        allergies: string[];
        dislikes: string[];
        shareWithHousehold: boolean;
        shareWithCookSheet: boolean;
      };
    }
  | { ok: false; errors: { field: FoodField; message: string }[] };

export function buildFoodPrefs(input: FoodPrefsInput): FoodResult {
  const errors: { field: FoodField; message: string }[] = [];
  const diet = input.diet
    ? (DIETS.find((d) => d.diet === input.diet)?.diet ?? null)
    : null;
  if (input.diet && !diet)
    errors.push({ field: "diet", message: "Choose a diet from the list." });
  const allergies = parseTags(input.allergies);
  const dislikes = parseTags(input.dislikes);
  for (const [field, tags, what] of [
    ["allergies", allergies, "allergies"],
    ["dislikes", dislikes, "dislikes"],
  ] as const) {
    if (tags.length > 20)
      errors.push({ field, message: `List up to 20 ${what}.` });
    if (tags.some((t) => t.length > 40))
      errors.push({ field, message: "Keep each one under 40 characters." });
  }
  if (!input.consent && !input.alreadyConsented) {
    errors.push({
      field: "consent",
      message:
        "Tick the box to confirm you're happy for the app to store this.",
    });
  }
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    prefs: {
      diet,
      allergies,
      dislikes,
      shareWithHousehold: input.shareWithHousehold,
      shareWithCookSheet: input.shareWithCookSheet,
    },
  };
}

// ── Cook sheet (FSD §6.1) ───────────────────────────────────────────────────
export interface CookSheetSlot {
  meal: Meal;
  dish: string | null;
  notesForCook: string | null;
  inCount: number;
  extraServings: number;
  lateChanges: number;
  cancelled: boolean;
}
export interface CookSheetNote {
  diet: string | null;
  allergies: string[];
}

/** Diet counts and the union of allergies, without names (FSD §6.1). */
export function consolidateNotes(notes: readonly CookSheetNote[]): {
  diets: { label: string; count: number }[];
  allergies: string[];
} {
  const diets = new Map<string, number>();
  const allergies: string[] = [];
  for (const n of notes) {
    if (n.diet)
      diets.set(dietLabel(n.diet), (diets.get(dietLabel(n.diet)) ?? 0) + 1);
    for (const a of n.allergies) if (!allergies.includes(a)) allergies.push(a);
  }
  return {
    diets: [...diets].map(([label, count]) => ({ label, count })),
    allergies: allergies.sort(),
  };
}

/** Plain text for sharing or printing. Works with no AI (FSD-MEAL-01-AC4). */
export function cookSheetText(
  dateLabel: string,
  slots: readonly CookSheetSlot[],
  notes: readonly CookSheetNote[],
  leftovers: readonly { dish: string; portions: number }[] = [],
): string {
  const lines = [`Meals for ${dateLabel}`, ""];
  for (const m of MEALS) {
    const s = slots.find((x) => x.meal === m.meal);
    if (!s) {
      lines.push(`${m.label}: not planned`);
      continue;
    }
    if (s.cancelled) {
      lines.push(`${m.label}: cancelled`);
      continue;
    }
    const serve = servings(s);
    lines.push(
      `${m.label}: ${s.dish ?? "not planned"} · ${serve} ${serve === 1 ? "serving" : "servings"}`,
    );
    if (s.notesForCook) lines.push(`  Note: ${s.notesForCook}`);
    if (s.lateChanges > 0) lines.push(`  Changed after the cut-off`);
  }
  if (leftovers.length)
    lines.push("", `Leftovers to use first: ${leftovers.map((l) => `${l.dish} (${l.portions})`).join(", ")}`);
  const c = consolidateNotes(notes);
  if (c.diets.length || c.allergies.length) {
    lines.push("");
    if (c.diets.length)
      lines.push(
        `Diets: ${c.diets.map((d) => `${d.label} × ${d.count}`).join(", ")}`,
      );
    if (c.allergies.length)
      lines.push(
        `Allergies: ${c.allergies.join(", ")} (please check ingredients)`,
      );
  }
  return lines.join("\n");
}

/**
 * Pasted ingredient lines → grocery names for the preview (D-063). Splits on new lines and commas, drops bullets and
 * numbering, keeps each name under 60 characters, removes repeats by the grocery duplicate key, at most 30.
 */
export function ingredientLines(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[\n,;]+/)) {
    const name = raw
      .replace(/^\s*(?:[-*•·]+|\d+[.)])\s*/, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60)
      .trim();
    if (!name) continue;
    const k = groceryKey(name);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(name);
    if (out.length === 30) break;
  }
  return out;
}

// ── Leftovers (BR-MEAL-01, D-076) ────────────────────────────────────────────

export interface LeftoverInput {
  dish: string;
  portions: string;
  cookedOn: string;
  meal: string;
  useBy: string;
  note: string;
}
export type LeftoverField = "dish" | "portions" | "cookedOn" | "meal" | "useBy" | "note";
export interface LeftoverDraft {
  dish: string;
  portions: number;
  cookedOn: string;
  meal: Meal | null;
  useBy: string;
  note: string | null;
}

/** The same rules the database applies: last 3 days, 1–30 portions, use-by within 5 days of cooking. */
export function buildLeftover(
  input: LeftoverInput,
  { today }: { today: string },
): { ok: true; leftover: LeftoverDraft } | { ok: false; field: LeftoverField; message: string } {
  const dish = input.dish.replace(/\s+/g, " ").trim();
  if (dish.length < 1 || dish.length > 80) return { ok: false, field: "dish", message: "Say what the dish is, up to 80 characters." };
  const portions = /^\d{1,2}$/.test(input.portions.trim()) ? Number(input.portions.trim()) : NaN;
  if (!(portions >= 1 && portions <= 30)) return { ok: false, field: "portions", message: "Portions are 1 to 30." };
  const cookedOn = input.cookedOn || today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cookedOn) || cookedOn > today || cookedOn < addDays(today, -3))
    return { ok: false, field: "cookedOn", message: "Leftovers from the last 3 days only." };
  const meal = input.meal ? (MEALS.find((m) => m.meal === input.meal)?.meal ?? null) : null;
  if (input.meal && !meal) return { ok: false, field: "meal", message: "Choose a meal, or leave it empty." };
  const useBy = input.useBy || addDays(cookedOn, 1);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(useBy) || useBy < cookedOn || useBy > addDays(cookedOn, 5))
    return { ok: false, field: "useBy", message: "Use-by has to be within 5 days of cooking." };
  const note = input.note.trim();
  if (note.length > 140) return { ok: false, field: "note", message: "Keep the note under 140 characters." };
  return { ok: true, leftover: { dish, portions, cookedOn, meal, useBy, note: note || null } };
}

/** Food-safety wording stays plain: no jokes on anything past its use-by. */
export function leftoverState(useBy: string, today: string): { state: "fresh" | "today" | "past"; label: string } {
  if (useBy < today) return { state: "past", label: "Past its use-by. Check it before eating, or throw it out." };
  if (useBy === today) return { state: "today", label: "Use today" };
  return { state: "fresh", label: `Use by ${useBy === addDays(today, 1) ? "tomorrow" : formatWeekday(useBy)}` };
}
