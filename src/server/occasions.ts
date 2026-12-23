import "server-only";
import { cache } from "react";
import { addDays, istToday } from "@/lib/dates";
import { NOTES_DAYS, PLAN_DAYS, birthdayOn, covers, daysBetween, nextBirthday, occasionLine, todaysLook, type Answer, type Holiday, type Wearing } from "@/domain/occasions";
import { activeResidents, householdResidents } from "@/server/finance/queries";
import { createSupabaseServerClient } from "@/server/supabase/server";

/** Days off and festivals from last month on (D-087). Older ones stay in the database but nothing needs them. */
export const holidays = cache(async (householdId: string): Promise<Holiday[]> => {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("holidays")
    .select("id, name, first_day, last_day, look, office_closed")
    .eq("household_id", householdId)
    .gte("last_day", addDays(istToday(new Date()), -31))
    .order("first_day")
    .limit(300);
  if (error) throw new Error(`Could not load days off: ${error.message}`);
  return (data ?? []).map((h) => ({ id: h.id, name: h.name, firstDay: h.first_day, lastDay: h.last_day, look: h.look, officeClosed: h.office_closed }));
});

export interface Birthday {
  userId: string;
  name: string;
  month: number;
  day: number;
}
export const birthdays = cache(async (householdId: string): Promise<Birthday[]> => {
  const supabase = await createSupabaseServerClient();
  const [{ data, error }, residents] = await Promise.all([
    supabase.from("birthdays").select("user_id, month, day").eq("household_id", householdId),
    householdResidents(householdId),
  ]);
  if (error) throw new Error(`Could not load birthdays: ${error.message}`);
  const names = new Map(activeResidents(residents).map((r) => [r.userId, r.displayName]));
  return (data ?? []).filter((b) => names.has(b.user_id)).map((b) => ({ userId: b.user_id, name: names.get(b.user_id)!, month: b.month, day: b.day }));
});

/** The name as it fits on the bunting. */
const short = (name: string) => (name.length <= 12 ? name : name.split(" ")[0]);

/** What the flat wears today and tomorrow, so an app left open changes at midnight. Never stops the app loading. */
export async function wardrobe(householdId: string): Promise<Record<string, Wearing | null>> {
  try {
    const [hs, bs] = await Promise.all([holidays(householdId), birthdays(householdId)]);
    const today = istToday(new Date());
    return Object.fromEntries(
      [today, addDays(today, 1)].map((d) => [d, todaysLook(d, hs, bs.filter((b) => nextBirthday(b.month, b.day, d) === d).map((b) => short(b.name)))]),
    );
  } catch (e) {
    console.error("occasions: wardrobe", e);
    return {};
  }
}

/** What Home's greeting says on a birthday, holiday or festival. Null on an ordinary day, or if it can't be read. */
export async function todaysWords(householdId: string, me: string): Promise<{ greeting: string | null; line: string } | null> {
  try {
    const [hs, bs] = await Promise.all([holidays(householdId), birthdays(householdId)]);
    const today = istToday(new Date());
    const born = bs.filter((b) => nextBirthday(b.month, b.day, today) === today);
    const h = hs.find((x) => covers(x, today));
    if (born.some((b) => b.userId === me)) return { greeting: "Happy birthday", line: "The whole flat dressed up for you." };
    if (born.length) return { greeting: null, line: `It's ${new Intl.ListFormat("en-IN").format(born.map((b) => `${b.name}'s`))} birthday.` };
    return h ? occasionLine(h, today) : null;
  } catch (e) {
    console.error("occasions: greeting", e);
    return null;
  }
}

export interface HolidayPeople {
  answers: { userId: string; answer: Answer }[];
  ideas: { id: string; body: string; createdBy: string; in: string[] }[];
  wishes: string[];
}
export const holidayPeople = cache(async (holidayId: string): Promise<HolidayPeople> => {
  const supabase = await createSupabaseServerClient();
  const [answers, ideas, wishes] = await Promise.all([
    supabase.from("holiday_answers").select("user_id, answer").eq("holiday_id", holidayId).order("updated_at"),
    supabase.from("holiday_ideas").select("id, body, created_by, holiday_idea_votes(user_id)").eq("holiday_id", holidayId).order("created_at"),
    supabase.from("holiday_wishes").select("user_id").eq("holiday_id", holidayId).order("created_at"),
  ]);
  for (const r of [answers, ideas, wishes]) if (r.error) throw new Error(`Could not load the plans: ${r.error.message}`);
  return {
    answers: (answers.data ?? []).map((a) => ({ userId: a.user_id, answer: a.answer as Answer })),
    ideas: (ideas.data ?? []).map((i) => ({ id: i.id, body: i.body, createdBy: i.created_by, in: (i.holiday_idea_votes as { user_id: string }[]).map((v) => v.user_id) })),
    wishes: (wishes.data ?? []).map((w) => w.user_id),
  };
});

/** The birthday this page is about: the coming one, or the last one while its notes can still be read. */
export function birthdayInView(b: Pick<Birthday, "month" | "day">, today: string): { date: string; away: number } {
  const next = nextBirthday(b.month, b.day, today);
  const year = Number(today.slice(0, 4));
  const last = [year, year - 1].map((y) => birthdayOn(b.month, b.day, y)).find((d) => d < today)!;
  const date = next !== today && daysBetween(last, today) <= NOTES_DAYS ? last : next;
  return { date, away: daysBetween(today, date) };
}
export const planningOpen = (away: number) => away <= PLAN_DAYS;

export interface BirthdaySpace {
  ideas: HolidayPeople["ideas"];
  plan: { what: string; time: string | null; place: string | null; by: string } | null;
  notes: { authorId: string; body: string }[];
}
/** Read with the resident's own session: the database refuses the birthday person's own space (D-087). */
export async function birthdaySpace(householdId: string, personId: string, date: string): Promise<BirthdaySpace> {
  const supabase = await createSupabaseServerClient();
  const at = { household_id: householdId, person_id: personId, on_day: date };
  const [ideas, plan, notes] = await Promise.all([
    supabase.from("birthday_ideas").select("id, body, created_by, birthday_idea_votes(user_id)").match(at).order("created_at"),
    supabase.from("birthday_plans").select("what, at_time, at_place, updated_by").match(at).maybeSingle(),
    supabase.from("birthday_notes").select("author_id, body").match(at).order("updated_at"),
  ]);
  for (const r of [ideas, plan, notes]) if (r.error) throw new Error(`Could not load the birthday page: ${r.error.message}`);
  return {
    ideas: (ideas.data ?? []).map((i) => ({ id: i.id, body: i.body, createdBy: i.created_by, in: (i.birthday_idea_votes as { user_id: string }[]).map((v) => v.user_id) })),
    plan: plan.data ? { what: plan.data.what, time: plan.data.at_time, place: plan.data.at_place, by: plan.data.updated_by } : null,
    notes: (notes.data ?? []).map((n) => ({ authorId: n.author_id, body: n.body })),
  };
}
